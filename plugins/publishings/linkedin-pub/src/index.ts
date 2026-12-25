/**
 * linkedin-pub — LinkedIn feed-post publisher (task 0328).
 *
 * Browser controls follow the jike-pub live-only shape: one headless session preflight, one headed
 * flow, and success only from an observed site signal. Every selector and signal regex below is
 * **provisional** — never yet measured against a live logged-in LinkedIn session — so the
 * operator's live gate (0328 plan step 5: login, then one manual post) must re-measure them before
 * any live flip; each stage fails loud by name when a selector has drifted. Live-only: LinkedIn's
 * drafts are not addressable, so an absent or `draft` `publishStatus` refuses before any browser
 * opens (0328 R1).
 */
import { tmpdir } from 'node:os';
import { dirname, extname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { type Content, ContentSchema, type Result, ResultSchema } from '@gobing-ai/kk-core';
import {
    type BrowserDriver,
    FakeBrowserTransport,
    type PublishTransport,
    type PublishTransportPayload,
    trySelectors,
} from '@gobing-ai/publish-harness';
import {
    type ChannelBrowserConfig,
    checkChannelSession,
    expectOutcome,
    kkBrowserLauncher,
    persistChannelSessionState,
    resolveChannelProfileDir,
    resolveSelector,
    stateRestoringLauncher,
    uploadFile,
} from '@gobing-ai/publish-harness/browser';
import { prepareMermaidImages } from '@gobing-ai/publish-harness/mermaid-images';
import {
    type BrowserLauncher,
    BrowserProfileMissingError,
    type IsAuthenticatedPredicate,
    LoginTimeoutError,
    withProfilePage,
} from '@gobing-ai/ts-browser-automation';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';
import { echoError } from '@gobing-ai/ts-utils';
import type { Page } from 'playwright';
import { composeLinkedinBody, resolveLinkedinImagePath, splitLinkedinBodySegments } from './article-blocks';

/** Site-owned target slug; also the profile channel key (`browser-profiles/linkedin`, ADR-042). */
const TARGET = 'linkedin';
/** Home entry: the feed, where the share box and the fresh posts live. */
export const LINKEDIN_HOME_URL = 'https://www.linkedin.com/feed/';
/**
 * Login/redirect markers. **Provisional**: LinkedIn shows an `/authwall` interstitial for logged-out
 * feed visits and `/checkpoint` for challenge flows; no redirect URL is source-grounded yet. The
 * composer probe below carries the real gate.
 */
export const LINKEDIN_LOGIN_URL_RE = /(\/authwall|\/login|\/checkpoint)/;

/** Declared operations (ADR-029 dispatch): the feed post, plus the long-form article editor. */
export const LINKEDIN_OPERATIONS = ['post', 'article'] as const;
export type LinkedinOperation = (typeof LINKEDIN_OPERATIONS)[number];

/** LinkedIn's native long-form article editor (R2). */
export const LINKEDIN_ARTICLE_URL = 'https://www.linkedin.com/article/new/';

/**
 * LinkedIn's own hard cap on one feed post: 3000 characters. Counted in code points; overlong text
 * is refused, never truncated (the social-write stage's backstop is the only truncation, 0327 R3).
 */
export const MAX_TEXT_CHARS = 3000;
/** One image per post (0328 R1 "text plus one image"); excess is refused, not sliced. */
const MAX_IMAGES = 1;
/**
 * Image extensions this channel accepts. **Provisional**: the peer-parity set (jike-pub), not a
 * measured LinkedIn limit; the live gate must confirm.
 */
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);

/**
 * Post-composer selectors. **All provisional** — LinkedIn's share box, the modal editor, the file
 * input and the Post control are named from the publicly known DOM, never measured live:
 * - share box trigger on the feed (the "Start a post" button);
 * - the modal's rich-text editor;
 * - the composer-scoped file input (visible only once the modal is open);
 * - the Post submit control inside the same dialog.
 * A drifted selector is a loud typed refusal at its stage, never a silent skip or a text-only post.
 */
export const LINKEDIN_POST_SELECTORS = {
    // 2026-11-16 live measurement of the redesigned feed: the share trigger is a classless div and the
    // share surface is NOT a `[role="dialog"]`, so controls are page-scoped by text, with the old
    // class-based ladder kept as a fallback for accounts still on the previous UI.
    shareTrigger: [
        // Measured 2026-11-20: `text="Start a post"` resolves to the inner text node's element, and
        // clicking THAT does not open the composer (the run then timed out in the composer stage and
        // reported "composer did not open … selector drift"). The has-text forms hit the clickable
        // ancestor; the text form stays last for the previous UI.
        // Measured 2026-11-25 (0437 recon, `.spur/run/dogfood/2026-11-25-linkedin/`): no `<button>` carries
        // the text any more — the one visible trigger is `div[role=button][aria-label="Start a post"]`
        // with obfuscated classes. The exact aria form leads so no descendant-text match can win.
        'div[role="button"][aria-label="Start a post"]',
        'button:has-text("Start a post")',
        'div[role="button"]:has-text("Start a post")',
        'text="Start a post"',
        'button.share-box-feed-entry__trigger',
        'button[aria-label*="Start a post" i]',
    ],
    composer: [
        // Measured 2026-11-20: the editor IS the ProseMirror element (`div[role=textbox]
        // [contenteditable=true].tiptap.ProseMirror`), not a descendant of it.
        'div.ProseMirror[contenteditable="true"]',
        'div[role="textbox"][contenteditable="true"]',
        '.tiptap.ProseMirror div[role="textbox"]',
        'div[role="textbox"].tiptap',
        '.tiptap.ProseMirror',
        '[role="dialog"] div[role="textbox"]',
        'div.editor-content[contenteditable="true"]',
    ],
    mediaButton: [
        // Measured 2026-12-24 (0572 live run): the visible media-step controls are Media and Photo;
        // the Media button opens the media editor and its file input.
        'button[aria-label="Media"]',
        'button[aria-label*="Media" i]',
        '[role="dialog"] button[aria-label*="Media" i]',
    ],
    // Measured 2026-12-24 (0572 live run): the main-frame file input carries
    // `accept="image/jpeg,image/png,image/gif,image/webp,image/avif,image/bmp,video/*"`, appears after
    // the Media click (files 1) and sits outside the composer and every dialog element.
    fileInput: ['input[type="file"][accept*="image"]', 'input[type="file"]', '[role="dialog"] input[type="file"]'],
    send: [
        // Measured 2026-11-20: a plain `<button>` whose text is exactly Post, inside a composer that
        // carries NO dialog role — the dialog-scoped forms below could never match.
        'button:text-is("Post")',
        'div[role="button"]:text-is("Post")',
        '[role="dialog"] button:text-is("Post")',
        '[role="dialog"] button.share-actions__primary-action',
    ],
} as const;

/** Failure toast words. **Provisional** (LinkedIn's artdeco toast wording). */
const FAILURE_TOAST_RE = /post failed|couldn't post|something went wrong/i;

/**
 * Article-editor controls (task 0528 R2). **All provisional** — the long-form editor was never
 * measured live from this checkout — so every control is an ordered ladder and every stage fails
 * loud by name when none resolves; a drifted selector can never become a half-filled article.
 */
// Selector ladders: the first entry of each was pinned from the live editor on 2026-12-10 (task 0528
// verify); later entries are fallbacks for markup drift.
export const LINKEDIN_ARTICLE_SELECTORS = {
    title: [
        'textarea#article-editor-headline__textarea',
        'input[placeholder*="Title" i]',
        'input[aria-label*="Title" i]',
        'textarea[placeholder*="Title" i]',
        'div[role="textbox"][aria-label*="Title" i]',
        'h1[contenteditable="true"]',
    ],
    body: [
        'div.ProseMirror[aria-label="Article editor content"]',
        'div.ProseMirror[contenteditable="true"]',
        'div[role="textbox"][contenteditable="true"]',
        '.tiptap.ProseMirror',
        'div.editor-content[contenteditable="true"]',
    ],
    // Each media trigger opens a native file chooser, then a media modal whose Next places the file.
    coverButton: [
        'button[aria-label="Upload from computer"]',
        'button[aria-label*="cover" i]',
        'button:has-text("Add a cover image")',
        'div[role="button"]:has-text("Add a cover image")',
        'button:has-text("Change cover")',
    ],
    insertMediaButton: [
        'button:has(svg[data-test-icon="image-medium"])',
        'button[aria-label*="Insert media" i]',
        'button[aria-label*="Add media" i]',
        'button[aria-label*="Image" i]',
        'button:has-text("Insert media")',
        'button[aria-label*="Media" i]',
    ],
    mediaModalNext: [
        '.article-editor__media-editor-modal button.share-box-footer__primary-btn',
        '[role="dialog"] button.share-box-footer__primary-btn',
    ],
    /** Placed-media evidence, counted before and after each upload. */
    coverPlaced: 'img.article-editor-cover-image-v2__image',
    inlinePlaced: 'figure.article-editor-figure-image',
    // The editor's own entry is "Next" (opens the publish dialog); the confirm ladder is unproven
    // live — a public run never reports success without the /pulse/ URL either way.
    publishButton: [
        'button.article-editor-nav__publish',
        'button:text-is("Publish")',
        'button:has-text("Publish")',
        'div[role="button"]:has-text("Publish")',
        'button[aria-label*="Publish" i]',
    ],
    publishConfirm: [
        '[role="dialog"] button:text-is("Publish")',
        '[role="dialog"] button:has-text("Publish")',
        '[role="dialog"] div[role="button"]:has-text("Publish")',
    ],
    savedIndicator: [
        '.article-editor-article-status__message',
        '[class*="save-status" i]',
        '[aria-label*="saved" i]',
        '[class*="saved" i]',
    ],
} as const;

/** Draft URL the editor auto-saves to (`/article/edit/<id>`); publishing rewrites it to `/pulse/`. */
const ARTICLE_EDIT_URL_RE = /\/article\/edit\/([A-Za-z0-9_-]+)/;
/** Published article URL shape (R3). */
const ARTICLE_PULSE_URL_RE = /\/pulse\/[^/]+-activity-(\d{6,})/;
/** Success toast words. **Provisional** ("Post successful"). */
const SUCCESS_TOAST_RE = /post successful/i;
/** Toast/notice containers — artdeco toasts. **Provisional**. */
const TOAST_CONTAINERS = '[role="alert"], [role="status"], [class*="toast" i]';
/** Fresh-post href shapes — the activity permalink LinkedIn inserts into the feed. **Provisional**. */
const POST_LINK_SELECTOR = 'a[href*="/feed/update/"], a[href*="/posts/"]';
/**
 * Image upload preview wait: the 2026-12-24 live measurement (0572) first observed the preview at
 * 2774 ms; twice that is 5.5 s, raised to 6 s here and capped by `stepTimeoutMs` at each wait.
 */
const PREVIEW_TIMEOUT_MS = 6_000;
const PREVIEW_POLL_MS = 250;
/** Best-effort async OG link-preview unfurl wait (measured 2026-11-21: ~1s live). */
const LINK_PREVIEW_TIMEOUT_MS = 10_000;

/** Media-probe limits frozen in task 0572 Design. */
const MEDIA_PROBE_MAX_FRAMES = 5;
const MEDIA_PROBE_MAX_LAYERS = 8;
const MEDIA_PROBE_MAX_FILE_INPUTS = 8;
const MEDIA_PROBE_ACCEPT_MAX_CHARS = 80;
const MEDIA_PROBE_MAX_JSON_CHARS = 8_192;
const MEDIA_PROBE_TIMEOUT_MS = 2_000;
/** Measurement sampling cadence and ceiling (task 0572 Design). */
const MEASURE_SAMPLE_INTERVAL_MS = 500;
const MEASURE_MAX_MS = 30_000;
/** Media-step control labels recorded by the probe (trimmed, whole label, case-insensitive). */
const MEDIA_CONTROL_LABELS = [
    'Add media',
    'Add a photo',
    'Photo',
    'Media',
    'Upload from computer',
    'Next',
    'Done',
    'Back',
    'Edit',
    'Post',
    'Dismiss',
    'Discard',
    'Save as draft',
] as const;

/** Media-node counts by kind inside one probe scope. */
export interface MediaProbeMediaCounts {
    img: number;
    video: number;
    canvas: number;
    background: number;
    blob: number;
}

/** One visible dialog/layer in a probed document. */
export interface MediaProbeLayer {
    role: 'dialog' | 'alertdialog' | 'aria-modal';
    containsComposer: boolean;
    media: MediaProbeMediaCounts;
}

/** One file input in a probed document (`accept` cut to 80 characters). */
export interface MediaProbeFileInput {
    accept: string;
    files: number;
    inComposer: boolean;
    inDialog: boolean;
}

/** One inspected frame's page-structure facts (no text, URL path, query or cookie). */
export interface MediaProbeFrame {
    host: string;
    main: boolean;
    composerFound: boolean;
    layers: MediaProbeLayer[];
    fileInputs: MediaProbeFileInput[];
    media: MediaProbeMediaCounts;
    shadowHosts: number;
    controls: Record<string, number>;
    unknownControls: number;
}

/** One refusal's bounded media probe (task 0572 R1-R4). */
export type LinkedinMediaProbe =
    | { schemaVersion: 1; frames: MediaProbeFrame[]; framesOmitted: number }
    | { schemaVersion: 1; error: 'timeout' | 'unavailable' };

/** One measurement sample passed to the optional `measureMedia` dependency (task 0572 R5). */
export interface LinkedinMediaSample {
    phase: 'before' | 'during' | 'end';
    atMs: number;
    probe: LinkedinMediaProbe;
}

const STEP_TIMEOUT_MS = 30_000;
/**
 * Default budget for the read-only session preflight. The harness subtracts a print margin and a
 * launch reserve from whatever it is given, so the 30 s STEP_TIMEOUT_MS became an ~18 s pass — and on
 * 2026-11-24 that was short enough that a freshly signed-in profile reported "not confirmed", after
 * which LinkedIn cleared `li_at` and the sign-in was lost. 90 s covers a cold headed feed load.
 * An explicit `stepTimeoutMs` dep overrides it, so tests and callers that tune the step budget also
 * tune the preflight.
 */
const PREFLIGHT_TIMEOUT_MS = 90_000;
const LOGIN_TIMEOUT_MS = 180_000;
/** Operator recovery command every session failure names — never a cookie, DOM dump or stack. */
export const LINKEDIN_LOGIN_INSTRUCTION = 'bun plugins/publishings/linkedin-pub/src/profile-check.ts login';
/** Body excerpt length compared on readback and on the fresh-post-link signal. */
const EXCERPT_CHARS = 30;

function fail(error: string): Result {
    return ResultSchema.parse({ ok: false, target: TARGET, error: boundedDetail(error) });
}

/** A browser-stage failure: `ok: false` with `stage` (and optional evidence) in the Result metadata. */
function stageFail(error: string, stage: string, metadata: Record<string, unknown>, evidence?: string): Result {
    return ResultSchema.parse({
        ok: false,
        target: TARGET,
        error: boundedDetail(error),
        metadata: { ...metadata, stage, ...(evidence === undefined ? {} : { evidence: boundedDetail(evidence) }) },
    });
}

/**
 * A stage failure raised before the Post click: nothing reached LinkedIn, so the receipt is
 * `failed/none` and `--retry` resends without `--confirm-none` (0437 R4; same marker as
 * `weibo-pub`'s `refuse`). Never used at or after the Post click — those stay `effect: unknown`.
 */
function preSubmitFail(error: string, stage: string, metadata: Record<string, unknown>): Result {
    return stageFail(error, stage, { ...metadata, itcDelivery: { schemaVersion: 1, effect: 'none' } });
}

/**
 * What the page held when the composer never opened (0437 R2): match counts of the trigger that was
 * clicked, every composer candidate's count, the url and the frame count — so the next drift is
 * diagnosable from the receipt alone. Counts only: no DOM text ever leaves the page.
 */
async function probeComposer(
    page: Page,
    trigger: string,
): Promise<{
    trigger: string;
    triggerMatches: number;
    triggerVisible: number;
    candidates: Record<string, number>;
    url: string;
    frames: number;
}> {
    const count = (locator: { count(): Promise<number> }) => locator.count().catch(() => -1);
    const triggerLocator = page.locator(trigger);
    const candidates: Record<string, number> = {};
    for (const selector of LINKEDIN_POST_SELECTORS.composer) candidates[selector] = await count(page.locator(selector));
    return {
        trigger,
        triggerMatches: await count(triggerLocator),
        triggerVisible: await count(triggerLocator.filter({ visible: true })),
        candidates,
        url: page.url(),
        frames: typeof page.frames === 'function' ? page.frames().length : 0,
    };
}

/**
 * Returns the media-step probe script for one document (marker `// kk-linkedin-media-probe`):
 * visible dialogs/layers with media-node counts, file inputs, open shadow hosts, strict counts of
 * allow-listed media-step control labels and an unknown-controls count. It records no post text,
 * account name, image URL, URL path/query or cookie. The composer selector is embedded.
 */
export function mediaProbeScript(composerSelector: string): string {
    const allow = Object.fromEntries(MEDIA_CONTROL_LABELS.map((label) => [label.toLowerCase(), label]));
    return `(() => { // kk-linkedin-media-probe
    window.__kkMediaProbeActive = true;
    try {
    const composerSelector = ${JSON.stringify(composerSelector)};
    const ALLOW = ${JSON.stringify(allow)};
    const ACCEPT_MAX = ${MEDIA_PROBE_ACCEPT_MAX_CHARS};
    const MAX_LAYERS = ${MEDIA_PROBE_MAX_LAYERS};
    const MAX_INPUTS = ${MEDIA_PROBE_MAX_FILE_INPUTS};
    const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 || r.height > 0; };
    const mediaCounts = (scope) => {
        const out = { img: 0, video: 0, canvas: 0, background: 0, blob: 0 };
        out.img = scope.querySelectorAll('img').length;
        out.video = scope.querySelectorAll('video').length;
        out.canvas = scope.querySelectorAll('canvas').length;
        for (const el of scope.querySelectorAll('[style]')) {
            const bg = el.style && el.style.backgroundImage ? String(el.style.backgroundImage) : '';
            if (bg !== '' && bg !== 'none') out.background += 1;
            if (bg.includes('blob:') || bg.includes('data:')) out.blob += 1;
        }
        for (const el of scope.querySelectorAll('[src]')) {
            const raw = el.getAttribute('src') || '';
            if (raw.startsWith('blob:') || raw.startsWith('data:')) out.blob += 1;
        }
        return out;
    };
    const composer = document.querySelector(composerSelector);
    const layers = [];
    const seen = new Set();
    for (const el of document.querySelectorAll('[role="dialog"], dialog, [aria-modal="true"]')) {
        if (seen.has(el) || !visible(el)) continue;
        seen.add(el);
        if (layers.length >= MAX_LAYERS) break;
        const roleAttr = (el.getAttribute('role') || '').toLowerCase();
        const role = roleAttr === 'alertdialog' ? 'alertdialog' : roleAttr === 'dialog' || el.tagName.toLowerCase() === 'dialog' ? 'dialog' : 'aria-modal';
        layers.push({ role, containsComposer: composer !== null && (el === composer || el.contains(composer)), media: mediaCounts(el) });
    }
    const fileInputs = [];
    for (const el of document.querySelectorAll('input[type="file"]')) {
        if (fileInputs.length >= MAX_INPUTS) break;
        const accept = (el.getAttribute('accept') || '').slice(0, ACCEPT_MAX);
        const files = el.files ? el.files.length : 0;
        const dialog = el.closest('[role="dialog"], dialog, [aria-modal="true"]');
        fileInputs.push({ accept, files, inComposer: composer !== null && (composer === el || composer.contains(el)), inDialog: dialog !== null });
    }
    const controls = {};
    let unknownControls = 0;
    for (const el of document.querySelectorAll('button, [role="button"], input[type="button"], input[type="submit"]')) {
        if (!visible(el)) continue;
        let label = el.getAttribute('aria-label');
        if (label === null || label.trim() === '') label = el.tagName.toLowerCase() === 'input' ? String(el.value || '') : String(el.textContent || '');
        label = String(label).replace(/\\s+/g, ' ').trim();
        if (label === '') continue;
        const canonical = ALLOW[label.toLowerCase()];
        if (canonical !== undefined) controls[canonical] = (controls[canonical] || 0) + 1;
        else unknownControls += 1;
    }
    let shadowHosts = 0;
    for (const el of document.querySelectorAll('*')) if (el.shadowRoot) shadowHosts += 1;
    return JSON.stringify({
        host: location.hostname || '',
        main: window === window.top,
        composerFound: composer !== null,
        layers,
        fileInputs,
        media: mediaCounts(document),
        shadowHosts,
        controls,
        unknownControls,
    });
    } finally {
        window.__kkMediaProbeActive = false;
    }
})()`;
}

function probeNumber(value: unknown): number {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
}

function probeString(value: unknown, max: number): string {
    return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

function probeMediaCounts(value: unknown): MediaProbeMediaCounts {
    const raw = value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};
    return {
        img: probeNumber(raw.img),
        video: probeNumber(raw.video),
        canvas: probeNumber(raw.canvas),
        background: probeNumber(raw.background),
        blob: probeNumber(raw.blob),
    };
}

/** Sanitizes one frame's raw JSON answer into the frozen probe shape; null means unusable. */
function probeFrame(value: unknown): MediaProbeFrame | null {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
    const raw = value as Record<string, unknown>;
    if (typeof raw.composerFound !== 'boolean') return null;
    const layers: MediaProbeLayer[] = [];
    for (const entry of (Array.isArray(raw.layers) ? raw.layers : []).slice(0, MEDIA_PROBE_MAX_LAYERS)) {
        if (entry === null || typeof entry !== 'object') continue;
        const layer = entry as Record<string, unknown>;
        const role = layer.role === 'alertdialog' || layer.role === 'dialog' ? layer.role : 'aria-modal';
        layers.push({ role, containsComposer: layer.containsComposer === true, media: probeMediaCounts(layer.media) });
    }
    const fileInputs: MediaProbeFileInput[] = [];
    for (const entry of (Array.isArray(raw.fileInputs) ? raw.fileInputs : []).slice(0, MEDIA_PROBE_MAX_FILE_INPUTS)) {
        if (entry === null || typeof entry !== 'object') continue;
        const input = entry as Record<string, unknown>;
        fileInputs.push({
            accept: probeString(input.accept, MEDIA_PROBE_ACCEPT_MAX_CHARS),
            files: probeNumber(input.files),
            inComposer: input.inComposer === true,
            inDialog: input.inDialog === true,
        });
    }
    const controls: Record<string, number> = {};
    if (raw.controls !== null && typeof raw.controls === 'object' && !Array.isArray(raw.controls)) {
        for (const [label, count] of Object.entries(raw.controls as Record<string, unknown>)) {
            if ((MEDIA_CONTROL_LABELS as readonly string[]).includes(label)) controls[label] = probeNumber(count);
        }
    }
    return {
        host: probeString(raw.host, 120),
        main: raw.main === true,
        composerFound: raw.composerFound,
        layers,
        fileInputs,
        media: probeMediaCounts(raw.media),
        shadowHosts: probeNumber(raw.shadowHosts),
        controls,
        unknownControls: probeNumber(raw.unknownControls),
    };
}

/**
 * Bounded media-step probe across the inspected frames of `page` (task 0572 R1-R4). Never rejects:
 * an all-empty/non-JSON frame set answers `unavailable`, and the whole probe is capped at 2 s
 * (`timeout`). Trailing frames dropped by the 8 KB JSON cap are counted in `framesOmitted`.
 * Open shadow roots are counted; closed shadow roots cannot be read and are not counted.
 */
export async function probeMediaStep(page: Page, composerSelector: string): Promise<LinkedinMediaProbe> {
    const unavailable: LinkedinMediaProbe = { schemaVersion: 1, error: 'unavailable' };
    const timeout: LinkedinMediaProbe = { schemaVersion: 1, error: 'timeout' };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<LinkedinMediaProbe>((resolve) => {
        timer = setTimeout(() => resolve(timeout), MEDIA_PROBE_TIMEOUT_MS);
    });
    const script = mediaProbeScript(composerSelector);
    const work = (async (): Promise<LinkedinMediaProbe> => {
        try {
            type ProbeFrameLike = { url?: () => string; evaluate?: (expression: string) => Promise<unknown> };
            const candidate = page as unknown as {
                frames?: () => ProbeFrameLike[];
                mainFrame?: () => ProbeFrameLike;
                url?: () => string;
                evaluate?: (expression: string) => Promise<unknown>;
            };
            const allFrames: ProbeFrameLike[] =
                typeof candidate.frames === 'function' ? candidate.frames() : [candidate as ProbeFrameLike];
            let mainFrame: ProbeFrameLike | undefined;
            try {
                mainFrame = typeof candidate.mainFrame === 'function' ? candidate.mainFrame() : allFrames[0];
            } catch {
                mainFrame = allFrames[0];
            }
            const inspected = allFrames.slice(0, MEDIA_PROBE_MAX_FRAMES);
            let framesOmitted = allFrames.length - inspected.length;
            const frames: MediaProbeFrame[] = [];
            for (const frame of inspected) {
                if (typeof frame.evaluate !== 'function') continue;
                let raw: unknown;
                try {
                    raw = await frame.evaluate(script);
                } catch {
                    continue;
                }
                if (typeof raw !== 'string' || raw.trim() === '') continue;
                let parsed: unknown;
                try {
                    parsed = JSON.parse(raw);
                } catch {
                    continue;
                }
                const record = probeFrame(parsed);
                if (record === null) continue;
                let host = '';
                try {
                    host = new URL(typeof frame.url === 'function' ? frame.url() : '').hostname.toLowerCase();
                } catch {
                    host = '';
                }
                frames.push({ ...record, host: host || record.host, main: frame === mainFrame });
            }
            if (frames.length === 0) return unavailable;
            let probe: LinkedinMediaProbe = { schemaVersion: 1, frames, framesOmitted };
            while (frames.length > 0 && JSON.stringify(probe).length > MEDIA_PROBE_MAX_JSON_CHARS) {
                frames.pop();
                framesOmitted += 1;
                probe = { schemaVersion: 1, frames, framesOmitted };
            }
            return probe;
        } catch {
            return unavailable;
        }
    })();
    try {
        return await Promise.race([work, deadline]);
    } finally {
        if (timer !== undefined) clearTimeout(timer);
    }
}

/** Shared delay helper for the measurement sampler. */
function delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/** One short line, bounded: no DOM dump, cookie, token or stack ever reaches the Result. */
function boundedDetail(detail: string): string {
    return detail.replace(/\s+/g, ' ').trim().slice(0, 300);
}

/** A bounded, single-line rendering of an operator-supplied value for a refusal message. */
function bounded(value: unknown): string {
    if (Array.isArray(value)) return `${value.length} entr${value.length === 1 ? 'y' : 'ies'}`;
    return String(value).replace(/\s+/g, ' ').slice(0, 100);
}

function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/** Whitespace-insensitive comparison: the contenteditable editor normalizes runs of spaces/newlines. */
function normalizeText(value: string): string {
    return value.replace(/\s+/g, '');
}

function excerpt(text: string): string {
    return normalizeText(text).slice(0, EXCERPT_CHARS);
}

/**
 * Resolves the requested operation and refuses unknown names before any transport — and therefore
 * before any browser — is resolved (0328 R1: `options.operation ?? content.metadata.operation`).
 * @param options - Per-call publish options (`operation`).
 * @param content - Content whose `metadata.operation` is the fallback source.
 * @returns The resolved operation, or the refusal message.
 */
export function resolveOperation(
    options?: Record<string, unknown>,
    content?: Content,
): { operation: LinkedinOperation; error?: undefined } | { operation?: undefined; error: string } {
    const raw = options?.operation ?? content?.metadata?.operation ?? 'post';
    if (typeof raw !== 'string' || !(LINKEDIN_OPERATIONS as readonly string[]).includes(raw)) {
        return {
            error: `unsupported operation '${bounded(raw)}' for linkedin: expected one of ${LINKEDIN_OPERATIONS.join(', ')}`,
        };
    }
    return { operation: raw as LinkedinOperation };
}

/**
 * Resolves the driver from `options.driver ?? 'script'`. This channel ships one driver and no
 * `agent` path, so anything else — including a wrong type — is refused by name before a transport
 * is built.
 */
function resolveDriver(options?: Record<string, unknown>): BrowserDriver | { error: string } {
    const raw = options?.driver ?? 'script';
    if (raw !== 'script') {
        return { error: `unsupported driver '${bounded(raw)}' for linkedin: expected one of script` };
    }
    return 'script';
}

/**
 * LinkedIn-owned readiness predicate: no login redirect and the share box reachable. Shared by the
 * publish preflight and the operator profile CLI, so both apply one gate (0328 R2). The
 * login-redirect regex is provisional (see `LINKEDIN_LOGIN_URL_RE`); the share box carries the real
 * gate — a drifted selector fails the probe loud.
 */
export const isLinkedinAuthenticated: IsAuthenticatedPredicate = async (page) => {
    if (LINKEDIN_LOGIN_URL_RE.test(page.url())) return false;
    if ((await trySelectors(page, LINKEDIN_POST_SELECTORS.shareTrigger.slice(1), { visible: false })).found) {
        return true;
    }
    try {
        return (await page.getByText('Start a post', { exact: true }).count()) > 0;
    } catch {
        return false;
    }
};

/**
 * LinkedIn's session ticket. The readiness predicate only sees the rendered page, so a profile can
 * pass it and still carry no session at all — the measured 2026-11-24 shape was `li_at` at 0 rows
 * (`select count(*) from cookies where name='li_at'`) after two separate operator sign-ins. Name
 * only: this module never reads, logs or returns the value.
 */
export const LINKEDIN_AUTH_COOKIE = 'li_at';

/** The cookie facts this assertion reads — everything but the value. */
export interface StoredCookie {
    name: string;
    value?: string;
    /** Seconds since the epoch; Playwright reports a session cookie as `-1`. */
    expires?: number;
}

/**
 * `true` when the jar holds a usable {@link LINKEDIN_AUTH_COOKIE} (0436 R4). A non-empty value that
 * has not expired is the whole test: an expired or empty ticket cannot authenticate anything, so
 * reporting a login from it would leave exactly the profile every later check calls "expired".
 */
export function hasLinkedinAuthCookie(cookies: readonly StoredCookie[], nowMs: number = Date.now()): boolean {
    return cookies.some(
        (cookie) =>
            cookie.name === LINKEDIN_AUTH_COOKIE &&
            (cookie.value ?? '') !== '' &&
            (cookie.expires === undefined || cookie.expires <= 0 || cookie.expires * 1000 > nowMs),
    );
}

/**
 * Site-owned config for the shared session check and operator CLI (ADR-032). The publish preflight
 * never forwards a headed fallback: it is the operator CLI's setting, and a refusal must never
 * escalate to a headed window on its own.
 */
export const LINKEDIN_CONFIG: ChannelBrowserConfig = {
    channel: TARGET,
    homeUrl: LINKEDIN_HOME_URL,
    isAuthenticated: isLinkedinAuthenticated,
    loginTimeoutMs: LOGIN_TIMEOUT_MS,
    // Headless with a SIGNED-IN profile lands on the login wall (measured 2026-11-24: `check`
    // refused in 68 s while `check --headed` verified on the same profile, and the same pair of
    // launches repeated after two operator sign-ins). A headless preflight pass is therefore a
    // guaranteed burn, and the post flow is headed anyway — so the preflight probes headed, the
    // same shape medium-pub carries for its Cloudflare interstitial.
    checkHeadedOnly: true,
    // 2026-12-12: the hook both ASSERTS the ticket (0436 R4: a sign-in the page predicate accepted
    // but that stored no auth ticket fails here, at the login that produced it, rather than leaving a
    // profile every later `check` refuses) and CAPTURES the storageState artifact, because the
    // verified ticket was gone by the next launch. A hook throw already fails the verb and suppresses
    // the `verified` verdict, so the bot parent promotes nothing. No cookie name/value pair is ever
    // logged: the message names the cookie only.
    sessionState: {
        onAuthenticated: async ({ context, profileDir }) => {
            const cookies = await context.cookies(LINKEDIN_HOME_URL).catch(() => [] as StoredCookie[]);
            if (!hasLinkedinAuthCookie(cookies)) {
                throw new Error(
                    `the sign-in stored no ${LINKEDIN_AUTH_COOKIE} session cookie in this profile, so no session was ` +
                        `saved — confirm the browser shows your own feed after signing in, then run ${LINKEDIN_LOGIN_INSTRUCTION} again`,
                );
            }
            // 2026-12-12: the ticket passes the assertion above and is gone by the next launch — the
            // 20:34 sign-in stored it in the context, and the 21:05 preflight read a profile with no
            // li_at row at all, so the cookie store never reached disk. Capture the session as the
            // storageState artifact every open replays (same rail as shipinhao-pub 2026-11-26). The
            // assertion above already proved the ticket is live in this context, so no settle delay.
            try {
                await persistChannelSessionState(context, profileDir);
            } catch {
                // Storage-state errors can carry cookie values: never relay the exception.
                throw new Error('linkedin authenticated session snapshot failed');
            }
        },
    },
};

/**
 * Resolves the optional single image (`options.images ?? metadata.images ?? metadata.coverImage`)
 * without uploading: a payload of at most one existing local image file, so a bad path is a fast
 * pre-browser refusal (0328 R1 "text plus one image").
 */
async function resolveImages(
    options?: Record<string, unknown>,
    content?: Content,
): Promise<{ paths: string[] } | { error: string }> {
    const rawImages = options?.images ?? content?.metadata?.images;
    const raw =
        rawImages !== undefined
            ? rawImages
            : content?.metadata?.coverImage !== undefined
              ? [content.metadata.coverImage]
              : undefined;
    if (raw === undefined) return { paths: [] };
    if (!Array.isArray(raw)) {
        return { error: `metadata.images must be an array of local image paths, got '${bounded(raw)}'` };
    }
    if (raw.length > MAX_IMAGES) {
        return {
            error: `metadata.images requests ${raw.length} images, over the LinkedIn cap of ${MAX_IMAGES} image per post; refusing rather than truncating`,
        };
    }
    const paths: string[] = [];
    for (const entry of raw) {
        if (typeof entry !== 'string' || entry.trim().length === 0) {
            return { error: `metadata.images entries must be non-empty local image paths, got '${bounded(entry)}'` };
        }
        if (!IMAGE_EXTS.has(extname(entry).toLowerCase())) {
            return { error: `metadata.images entry must be one of ${[...IMAGE_EXTS].join(', ')}, got '${entry}'` };
        }
        if (!(await createNodeFileSystem().exists(entry))) {
            return { error: `metadata.images file does not exist: '${entry}'` };
        }
        paths.push(entry);
    }
    return { paths };
}

/**
 * LinkedIn browser transport on the shared rails (ADR-027): a headless session preflight, one
 * headed flow, and success only from an observed signal. Live-only (0328 R1): `publishStatus` must
 * be `public` — LinkedIn's drafts are not addressable, so absent and `draft` refuse before the
 * browser.
 */
export class LinkedinBrowserTransport implements PublishTransport {
    public readonly kind = 'browser';
    public readonly driver: BrowserDriver;
    private readonly operation: LinkedinOperation;
    private readonly launcher: BrowserLauncher;
    private readonly stepTimeoutMs: number;
    private readonly preflightTimeoutMs: number;
    private readonly measureMedia: ((sample: LinkedinMediaSample) => void) | undefined;
    constructor(
        operation: LinkedinOperation = 'post',
        driver: BrowserDriver = 'script',
        deps: {
            launcher?: BrowserLauncher;
            stepTimeoutMs?: number;
            measureMedia?: (sample: LinkedinMediaSample) => void;
        } = {},
    ) {
        this.operation = operation;
        this.driver = driver;
        this.launcher = stateRestoringLauncher(deps.launcher ?? kkBrowserLauncher);
        this.stepTimeoutMs = deps.stepTimeoutMs ?? STEP_TIMEOUT_MS;
        this.preflightTimeoutMs = deps.stepTimeoutMs ?? PREFLIGHT_TIMEOUT_MS;
        this.measureMedia = deps.measureMedia;
    }

    /**
     * Publishes one Content as a live feed post.
     * @param payload - Target content plus per-call options.
     * @returns The publish `Result`, `ok: true` only from an observed site signal.
     */
    public async publish(payload: PublishTransportPayload): Promise<Result> {
        // Refusal order (all pre-browser): driver → publishStatus → body text → images → session
        // preflight. (The operation is resolved and refused in `resolveOperation` before any
        // transport exists.)
        if (this.driver !== 'script') {
            return fail(`unsupported driver '${bounded(this.driver)}' for linkedin: expected one of script`);
        }
        if (this.operation === 'article') {
            if (this.measureMedia !== undefined) {
                return fail('linkedin media measurement runs only the feed-post image step, not the article operation');
            }
            return this.publishArticle(payload);
        }
        const requested = payload.content.metadata?.publishStatus;
        if (requested === undefined || requested === 'draft') {
            return fail(
                `linkedin has no draft mode: publishStatus ${requested === undefined ? 'is absent' : "'draft'"} refuses before the browser — LinkedIn drafts are not addressable, set publishStatus: public to publish live`,
            );
        }
        if (requested !== 'public') {
            return fail(`unknown publishStatus '${bounded(requested)}' for linkedin: only 'public' publishes`);
        }
        const text = payload.content.body.trim();
        if (text.length === 0) {
            return fail('linkedin post requires non-empty Content.body text (the composer has no title field)');
        }
        const length = [...text].length;
        if (length > MAX_TEXT_CHARS) {
            return fail(
                `linkedin post text is ${length} code points, over the ${MAX_TEXT_CHARS}-character limit: linkedin-pub never truncates`,
            );
        }
        const images = await resolveImages(payload.options, payload.content);
        if ('error' in images) return fail(images.error);
        if (this.measureMedia !== undefined && images.paths.length === 0) {
            return fail(
                'linkedin media measurement requires one image (options.images, metadata.images or metadata.coverImage)',
            );
        }

        const override = typeof payload.options?.profileDir === 'string' ? payload.options.profileDir : undefined;
        const profileDir = resolveChannelProfileDir(TARGET, override);

        // ADR-025 preflight: an unauthenticated or absent profile must never produce a headed visit,
        // so the read-only headless check runs first and a refusal stays a fast refusal.
        const session = await checkChannelSession(LINKEDIN_CONFIG, {
            profileDir,
            launcher: this.launcher,
            // Headed, not headless: see LINKEDIN_CONFIG.checkHeadedOnly (measured 2026-11-24).
            headedOnly: LINKEDIN_CONFIG.checkHeadedOnly === true,
            timeoutMs: this.preflightTimeoutMs,
        });
        if (session.status !== 'verified') {
            // The recovery command leads the message: `fail()` bounds the line, and the operator's
            // next action must never be the part that gets truncated.
            return fail(
                `${TARGET} session preflight refused — run: ${LINKEDIN_LOGIN_INSTRUCTION} — detail: ${session.detail}`,
            );
        }

        try {
            return await withProfilePage(
                {
                    profileDir,
                    url: LINKEDIN_HOME_URL,
                    isAuthenticated: isLinkedinAuthenticated,
                    // Headed by default; the headless preflight above is the unattended pass and
                    // `options.headless === true` the opt-in.
                    headless: payload.options?.headless === true,
                    launcher: this.launcher,
                    // The session is already preflight-verified, so the post-goto confirmation is a
                    // bounded step like every other one, not the 180s interactive login wait.
                    timeoutMs: this.stepTimeoutMs,
                },
                async ({ page }) => this.runPostFlow(page, text, images.paths, profileDir, this.measureMedia),
            );
        } catch (error) {
            // Same ordering rule as the preflight refusal: the recovery command is never the tail
            // that a bounded message drops.
            const detail = errorMessage(error);
            return fail(
                needsLogin(error)
                    ? `${TARGET} session failed — run: ${LINKEDIN_LOGIN_INSTRUCTION} — detail: ${detail}`
                    : detail,
            );
        }
    }

    /**
     * The long-form article flow's refusals (task 0528 R2/R3), then the browser stages.
     *
     * Unlike `post`, an absent or `draft` `publishStatus` does NOT refuse: the article editor
     * auto-saves to an addressable `/article/edit/<id>` URL, so a draft is a non-destructive success.
     * Refusal order (all pre-browser): driver → publishStatus → title → body → cover → inline images
     * → session preflight.
     */
    private async publishArticle(payload: PublishTransportPayload): Promise<Result> {
        const requested = payload.content.metadata?.publishStatus;
        if (requested !== undefined && requested !== 'draft' && requested !== 'public') {
            return fail(
                `unknown publishStatus '${bounded(requested)}' for linkedin article: expected absent, 'draft' or 'public'`,
            );
        }
        const publishStatus = requested === 'public' ? 'public' : 'draft';
        const title = payload.content.title?.trim() ?? '';
        if (title === '') {
            return fail('linkedin article requires a non-empty Content.title: the article editor has a title field');
        }
        if (payload.content.body.trim() === '') {
            return fail('linkedin article requires non-empty Content.body Markdown');
        }
        let articleContent = payload.content;
        try {
            const prepared = await prepareMermaidImages(payload.content.body, { channel: 'linkedin-pub' });
            if (prepared.markdown !== payload.content.body) {
                articleContent = { ...payload.content, body: prepared.markdown };
            }
        } catch (error) {
            return fail(errorMessage(error));
        }
        const cover = await this.resolveArticleCover(articleContent);
        if ('error' in cover) return fail(cover.error);
        for (const segment of splitLinkedinBodySegments(articleContent.body)) {
            if (segment.kind === 'image' && (await resolveLinkedinImagePath(segment.src, articleContent)) === null) {
                return fail(`linkedin article inline image is not a resolvable local file: '${bounded(segment.src)}'`);
            }
        }

        const override = typeof payload.options?.profileDir === 'string' ? payload.options.profileDir : undefined;
        const profileDir = resolveChannelProfileDir(TARGET, override);
        const session = await checkChannelSession(LINKEDIN_CONFIG, {
            profileDir,
            launcher: this.launcher,
            headedOnly: LINKEDIN_CONFIG.checkHeadedOnly === true,
            timeoutMs: this.preflightTimeoutMs,
        });
        if (session.status !== 'verified') {
            return fail(
                `${TARGET} session preflight refused — run: ${LINKEDIN_LOGIN_INSTRUCTION} — detail: ${session.detail}`,
            );
        }

        // Rendered table PNGs need a scratch dir; the FileSystem seam owns it so this plugin keeps no
        // `node:fs` import (`no-direct-fs-io`). `deleteFile` removes a directory recursively.
        const tmpDir = join(tmpdir(), `kk-linkedin-tables-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`);
        const scratch = createNodeFileSystem();
        await scratch.ensureDir(tmpDir);
        try {
            return await withProfilePage(
                {
                    profileDir,
                    // The harness navigates `url` with the default `load` wait, which the article
                    // editor never fires (live 2026-12-10: 30s timeout); open on the feed and let
                    // runArticleFlow's own domcontentloaded goto enter the editor.
                    url: LINKEDIN_HOME_URL,
                    isAuthenticated: isLinkedinAuthenticated,
                    headless: payload.options?.headless === true,
                    launcher: this.launcher,
                    timeoutMs: this.stepTimeoutMs,
                },
                async ({ page }) =>
                    this.runArticleFlow(page, articleContent, publishStatus, cover.path, profileDir, tmpDir),
            );
        } catch (error) {
            const detail = errorMessage(error);
            return fail(
                needsLogin(error)
                    ? `${TARGET} session failed — run: ${LINKEDIN_LOGIN_INSTRUCTION} — detail: ${detail}`
                    : detail,
            );
        } finally {
            await Promise.resolve(scratch.deleteFile(tmpDir)).catch(() => {});
        }
    }

    /** The optional article cover: an existing local image, refused by name when it is not one. */
    private async resolveArticleCover(content: Content): Promise<{ path?: string } | { error: string }> {
        const raw = content.metadata?.coverImage;
        if (raw === undefined) return {};
        if (typeof raw !== 'string' || raw.trim() === '') {
            return { error: `linkedin article coverImage must be a local image path, got '${bounded(raw)}'` };
        }
        if (!IMAGE_EXTS.has(extname(raw).toLowerCase())) {
            return {
                error: `linkedin article coverImage must be one of ${[...IMAGE_EXTS].join(', ')}, got '${extname(raw) || '(none)'}'`,
            };
        }
        if (!(await createNodeFileSystem().exists(raw))) {
            return { error: `linkedin article coverImage does not exist: '${raw}'` };
        }
        return { path: raw };
    }

    /**
     * The article flow (R2/R3): editor → cover → title → segmented body (markdown pasted, images and
     * rendered tables uploaded) → readback → draft URL (`/article/edit/<id>`) or published
     * `/pulse/` URL. Nothing is reported as saved or published without the observed URL transition.
     */
    private async runArticleFlow(
        page: Page,
        content: Content,
        publishStatus: 'draft' | 'public',
        coverPath: string | undefined,
        profileDir: string,
        tmpDir: string,
    ): Promise<Result> {
        const metadata = { operation: 'article', driver: this.driver, publishStatus, profileDir };
        await page.goto(LINKEDIN_ARTICLE_URL, { waitUntil: 'domcontentloaded', timeout: this.stepTimeoutMs });
        if (LINKEDIN_LOGIN_URL_RE.test(page.url())) {
            return stageFail(
                `linkedin article editor redirected to a login wall — run: ${LINKEDIN_LOGIN_INSTRUCTION}`,
                'article-entry',
                metadata,
            );
        }

        if (coverPath !== undefined) {
            const cover = await this.uploadArticleCover(page, coverPath);
            if (!cover.ok) return stageFail(cover.error, 'article-cover', metadata);
        }

        let titleSelector: string;
        try {
            titleSelector = await resolveSelector(page, LINKEDIN_ARTICLE_SELECTORS.title, {
                timeoutMs: this.stepTimeoutMs,
                label: 'linkedin article title',
            });
        } catch {
            return stageFail(
                `linkedin article title field not found on ${LINKEDIN_ARTICLE_URL} (selector drift or a logged-out session) — run: ${LINKEDIN_LOGIN_INSTRUCTION}`,
                'article-title',
                metadata,
            );
        }
        const title = content.title?.trim() ?? '';
        // Read the field's own cap (Q&A: refuse an over-long title, never truncate). Absent → no cap.
        const maxLength = await page
            .locator(titleSelector)
            .first()
            .getAttribute('maxlength')
            .catch(() => null);
        if (maxLength !== null && /^\d+$/.test(maxLength) && [...title].length > Number(maxLength)) {
            return stageFail(
                `linkedin article title is ${[...title].length} code points, over the editor's ${maxLength}-character limit: linkedin-pub never truncates`,
                'article-title',
                metadata,
            );
        }
        const titleField = page.locator(titleSelector).first();
        if (typeof titleField.pressSequentially === 'function') {
            await titleField.click();
            await titleField.pressSequentially(title, { delay: 3 });
        } else {
            await titleField.fill(title);
        }

        // The first autosave creates the draft (`/article/new/` → `/article/edit/<id>`) and re-initialises the
        // body editor, dropping anything already in it (live 2026-12-10). Compose only once the draft exists.
        const draft = await expectOutcome(
            async () => {
                const match = ARTICLE_EDIT_URL_RE.exec(page.url());
                return match === null ? null : page.url();
            },
            { timeoutMs: this.stepTimeoutMs, label: 'linkedin article draft URL' },
        );
        if (!draft.ok) {
            return stageFail(
                `linkedin article draft URL never appeared — ${draft.error}; the editor URL was ${page.url()}`,
                'article-draft',
                metadata,
            );
        }

        let editorSelector: string;
        try {
            editorSelector = await resolveSelector(page, LINKEDIN_ARTICLE_SELECTORS.body, {
                timeoutMs: this.stepTimeoutMs,
                label: 'linkedin article editor',
            });
        } catch {
            return stageFail(
                `linkedin article editor not found on ${LINKEDIN_ARTICLE_URL} — run: ${LINKEDIN_LOGIN_INSTRUCTION}`,
                'article-body',
                metadata,
            );
        }

        const segments = splitLinkedinBodySegments(content.body);
        const counts = { markdown: 0, image: 0, table: 0 };
        for (const segment of segments) counts[segment.kind] += 1;
        try {
            await page.locator(editorSelector).first().click();
            await composeLinkedinBody(page, segments, {
                editorSelector,
                timeoutMs: this.stepTimeoutMs,
                content,
                tmpDir,
                uploadMedia: async (target, imagePath) => this.uploadArticleMedia(target, imagePath),
            });
        } catch (error) {
            return stageFail(`linkedin article body composition failed — ${errorMessage(error)}`, 'article-body', {
                ...metadata,
                segments: counts,
            });
        }

        // Readback (R3): the title as stored, and the first text segment actually present in the editor.
        const wanted = excerpt(title);
        const titleReadback = await expectOutcome(
            async () => {
                const value = normalizeText(
                    String(await page.evaluate(titleTextScript(titleSelector)).catch(() => '')),
                );
                return wanted !== '' && value.includes(wanted) ? 'title retained' : null;
            },
            { timeoutMs: this.stepTimeoutMs, label: 'linkedin article title readback' },
        );
        if (!titleReadback.ok) {
            return stageFail(
                `linkedin article title was not retained — ${titleReadback.error}`,
                'article-title-readback',
                {
                    ...metadata,
                    segments: counts,
                },
            );
        }
        const firstText = segments.find((segment) => segment.kind === 'markdown');
        const lastText = [...segments].reverse().find((segment) => segment.kind === 'markdown');
        const textChecks = firstText === lastText ? [firstText] : [firstText, lastText];
        for (const textSeg of textChecks) {
            if (textSeg === undefined || textSeg.kind !== 'markdown') continue;
            const stripped = textSeg.markdown
                .replace(/^[#>*\-\s]+/gm, '')
                .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
                .replace(/[*_`]/g, '');
            const bodyExcerpt = excerpt(stripped);
            if (bodyExcerpt === '') continue;
            const bodyReadback = await expectOutcome(
                async () => {
                    const value = normalizeText(String(await page.evaluate(editorTextScript(editorSelector))));
                    return value.includes(bodyExcerpt) ? 'body retained' : null;
                },
                { timeoutMs: this.stepTimeoutMs, label: 'linkedin article body readback' },
            );
            if (!bodyReadback.ok) {
                return stageFail(
                    `linkedin article body was not retained — ${bodyReadback.error}`,
                    'article-body-readback',
                    {
                        ...metadata,
                        segments: counts,
                    },
                );
            }
        }

        // LinkedIn debounces draft autosave (~1-2s after the final paste/media edit); closing the
        // tab immediately after the last paste drops trailing segments on reload.
        const settleMs = Math.min(3_000, Math.floor(this.stepTimeoutMs / 10));
        if (settleMs > 0 && typeof page.waitForTimeout === 'function') await page.waitForTimeout(settleMs);
        await expectOutcome(
            async () => {
                const probe = await trySelectors(page, LINKEDIN_ARTICLE_SELECTORS.savedIndicator);
                if (!probe.found || probe.selector === null) return 'no-indicator';
                let statusText = '';
                try {
                    statusText = String(
                        await page.evaluate(
                            `(() => document.querySelector(${JSON.stringify(probe.selector)})?.textContent ?? '')()`,
                        ),
                    );
                } catch {
                    statusText = '';
                }
                return /saving/i.test(statusText) ? null : 'settled';
            },
            { timeoutMs: Math.min(this.stepTimeoutMs, 15_000), label: 'linkedin article autosave settle' },
        );

        if (publishStatus === 'draft') {
            return ResultSchema.parse({
                ok: true,
                target: TARGET,
                id: ARTICLE_EDIT_URL_RE.exec(draft.evidence)?.[1],
                url: draft.evidence,
                message: `linkedin article saved as a draft in profile ${profileDir}`,
                // The URL is the gate; the editor's own save marker is reported, never required.
                metadata: {
                    ...metadata,
                    segments: counts,
                    savedIndicator: (await trySelectors(page, LINKEDIN_ARTICLE_SELECTORS.savedIndicator)).found,
                },
            });
        }

        const publishButton = await resolveSelector(page, LINKEDIN_ARTICLE_SELECTORS.publishButton, {
            timeoutMs: this.stepTimeoutMs,
            label: 'linkedin article Publish button',
        }).catch(() => '');
        if (publishButton === '') {
            return stageFail('linkedin article Publish button not found', 'article-publish', {
                ...metadata,
                segments: counts,
            });
        }
        await page.locator(publishButton).filter({ visible: true }).first().click();
        const confirm = await resolveSelector(page, LINKEDIN_ARTICLE_SELECTORS.publishConfirm, {
            timeoutMs: Math.min(this.stepTimeoutMs, 15_000),
            label: 'linkedin article publish confirm',
        }).catch(() => '');
        if (confirm !== '')
            await page
                .locator(confirm)
                .filter({ visible: true })
                .first()
                .click()
                .catch(() => {});

        const published = await expectOutcome(
            async () => {
                const url = page.url();
                return ARTICLE_PULSE_URL_RE.test(url) ? url : null;
            },
            { timeoutMs: this.stepTimeoutMs, label: 'linkedin article published URL' },
        );
        if (!published.ok) {
            return stageFail(
                `linkedin article publish not confirmed — ${published.error}; the editor URL was ${page.url()}`,
                'article-publish',
                { ...metadata, segments: counts },
            );
        }
        return ResultSchema.parse({
            ok: true,
            target: TARGET,
            ...(ARTICLE_PULSE_URL_RE.exec(published.evidence)?.[1] === undefined
                ? {}
                : { id: ARTICLE_PULSE_URL_RE.exec(published.evidence)?.[1] }),
            url: published.evidence,
            message: `linkedin article published live in profile ${profileDir}`,
            metadata: { ...metadata, segments: counts },
        });
    }

    /** Uploads the article cover through the editor's cover picker and confirms it landed. */
    private async uploadArticleCover(
        page: Page,
        coverPath: string,
    ): Promise<{ ok: true; evidence: string } | { ok: false; error: string }> {
        // A bounded wait, not an instant probe: the editor renders after domcontentloaded (live 2026-12-10).
        const button = await resolveSelector(page, LINKEDIN_ARTICLE_SELECTORS.coverButton, {
            timeoutMs: this.stepTimeoutMs,
            label: 'linkedin article cover control',
        }).catch(() => '');
        if (button === '') {
            return {
                ok: false,
                error: 'linkedin article cover control not found, so a supplied coverImage cannot be placed',
            };
        }
        try {
            const evidence = await this.placeArticleMedia(
                page,
                button,
                LINKEDIN_ARTICLE_SELECTORS.coverPlaced,
                coverPath,
                'cover',
            );
            return { ok: true, evidence };
        } catch (error) {
            return { ok: false, error: `linkedin article cover upload failed — ${errorMessage(error)}` };
        }
    }

    /** Places one inline image (or a rendered table PNG) at the caret through the media picker. */
    private async uploadArticleMedia(page: Page, imagePath: string): Promise<void> {
        const button = await resolveSelector(page, LINKEDIN_ARTICLE_SELECTORS.insertMediaButton, {
            timeoutMs: this.stepTimeoutMs,
            label: 'linkedin article insert media',
        });
        await this.placeArticleMedia(page, button, LINKEDIN_ARTICLE_SELECTORS.inlinePlaced, imagePath, 'image');
    }

    /**
     * The editor's media rail (live 2026-12-10): the trigger opens a native file chooser, the chosen
     * file previews in a modal, and only the modal's Next places it. Success is a new placed node on
     * the page, never the preview alone.
     */
    private async placeArticleMedia(
        page: Page,
        trigger: string,
        placedSelector: string,
        filePath: string,
        label: string,
    ): Promise<string> {
        const before = await page.locator(placedSelector).count();
        const [chooser] = await Promise.all([
            page.waitForEvent('filechooser', { timeout: this.stepTimeoutMs }),
            page.locator(trigger).filter({ visible: true }).first().click(),
        ]);
        await chooser.setFiles(filePath);
        const next = await resolveSelector(page, LINKEDIN_ARTICLE_SELECTORS.mediaModalNext, {
            timeoutMs: this.stepTimeoutMs,
            label: `linkedin article ${label} modal Next`,
        });
        // Next stays disabled until the upload finishes; click() waits for it to enable.
        await page.locator(next).filter({ visible: true }).first().click({ timeout: this.stepTimeoutMs });
        const placed = await expectOutcome(
            async () => {
                const count = await page.locator(placedSelector).count();
                return count >= before + 1 ? `${label} nodes ${before} → ${count}` : null;
            },
            { timeoutMs: this.stepTimeoutMs, pollMs: PREVIEW_POLL_MS, label: `linkedin article ${label} placed` },
        );
        if (!placed.ok) throw new Error(`linkedin article ${label} '${filePath}' never rendered in the editor`);
        return placed.evidence;
    }

    /**
     * The feed-post flow: share box → modal editor fill → readback → image upload → baselines →
     * Post → confirmation. Success only from a fresh strong signal: a fresh post link whose card
     * read back the body, or a fresh success toast. Weak signals (editor cleared, modal closed)
     * alone never report success, and every stage failure is typed so a drifted selector is loud.
     */
    private async runPostFlow(
        page: Page,
        text: string,
        images: readonly string[],
        profileDir: string,
        measureMedia?: (sample: LinkedinMediaSample) => void,
    ): Promise<Result> {
        const metadata = { operation: this.operation, driver: this.driver, publishStatus: 'public', profileDir };

        // Share box. A missing trigger is the typed stage failure — the page never reached the
        // composer (logged-out feed or selector drift).
        let triggerSelector: string;
        try {
            triggerSelector = await resolveSelector(page, LINKEDIN_POST_SELECTORS.shareTrigger, {
                timeoutMs: this.stepTimeoutMs,
                label: 'linkedin share box',
            });
        } catch {
            return preSubmitFail(
                `linkedin share box not found on ${LINKEDIN_HOME_URL} (session may be logged out, or the selector drifted) — run: ${LINKEDIN_LOGIN_INSTRUCTION}`,
                'share-trigger',
                metadata,
            );
        }
        // Visible match only (0437 R1): `resolveSelector` resolves attached nodes, so a hidden duplicate
        // can resolve first and swallow the click while the composer never opens.
        await page.locator(triggerSelector).filter({ visible: true }).first().click();

        // Modal editor. A missing editor after the click is the same loud typed refusal family.
        // The share box is a React target that can be clicked before the feed finishes hydrating
        // (measured 2026-11-20: one run opened the composer, the next did not with the same session),
        // so the click is retried once against a freshly resolved trigger before failing.
        let composerSelector: string;
        try {
            composerSelector = await resolveSelector(page, LINKEDIN_POST_SELECTORS.composer, {
                timeoutMs: Math.min(this.stepTimeoutMs, 15_000),
                label: 'linkedin composer',
            });
        } catch {
            const retryTrigger = await resolveSelector(page, LINKEDIN_POST_SELECTORS.shareTrigger, {
                timeoutMs: 10_000,
                label: 'linkedin share box retry',
            }).catch(() => null);
            if (retryTrigger !== null)
                await page
                    .locator(retryTrigger)
                    .filter({ visible: true })
                    .first()
                    .click()
                    .catch(() => {});
            composerSelector = await resolveSelector(page, LINKEDIN_POST_SELECTORS.composer, {
                timeoutMs: this.stepTimeoutMs,
                label: 'linkedin composer (after retry)',
            }).catch(() => '');
        }
        if (composerSelector === '') {
            const probe = await probeComposer(page, triggerSelector);
            const counts = Object.values(probe.candidates);
            const found = counts.every((n) => n === 0) ? 'all 0' : counts.map((n, i) => `#${i}=${n}`).join(',');
            // Counts lead and the login hint trails inside the 300-char bound; the full selector→count
            // map rides in `metadata.composerProbe`. The screenshot is the visual twin of the send stage's.
            await Promise.resolve()
                .then(() => page.screenshot({ path: '/tmp/kk-linkedin-composer-latest.png' }))
                .catch(() => null);
            return stageFail(
                `linkedin composer did not open after the share box, twice — trigger ${probe.trigger} (matches ${probe.triggerMatches}, visible ${probe.triggerVisible}); composer candidates ${found}; url ${probe.url}; frames ${probe.frames} — run: ${LINKEDIN_LOGIN_INSTRUCTION}`,
                'composer',
                { ...metadata, composerProbe: probe, itcDelivery: { schemaVersion: 1, effect: 'none' } },
            );
        }
        const composer = page.locator(composerSelector).first();
        if (typeof composer.pressSequentially === 'function') {
            // tiptap/ProseMirror (measured 2026-11-16): `fill()` writes the DOM without the editor's
            // state, so the footer Post control never renders. Type real key events — the same trap
            // as X's Draft.js. A page stub without pressSequentially keeps the fill path.
            await composer.click();
            await composer.pressSequentially(text, { delay: 3 });
        } else {
            await composer.fill(text);
        }

        // Readback before anything else: a field the editor dropped must never be submitted.
        const readback = await this.requireReadback(page, composerSelector, text);
        if (!readback.ok) return preSubmitFail(readback.error, 'text-readback', metadata);

        // Image upload: confirmed landed; an unconfirmed upload refuses before submit — never a
        // silent text-only post while an image was requested. When posting a URL with no image,
        // wait briefly (best-effort) for LinkedIn to finish attaching the async OG link-preview card.
        const [image] = images;
        if (image !== undefined) {
            if (measureMedia !== undefined) {
                return this.measureImageStep(page, composerSelector, image, metadata, measureMedia);
            }
            const uploaded = await this.uploadImage(page, composerSelector, image);
            if (!uploaded.ok) {
                const mediaProbe = await probeMediaStep(page, composerSelector);
                return preSubmitFail(uploaded.error, 'image-upload', { ...metadata, mediaProbe });
            }
        } else {
            await this.waitForLinkPreview(page, composerSelector, text);
        }

        // Baselines before submit: only fresh toast and fresh post-link signals can confirm.
        const toastsBefore = new Set(await this.readToasts(page));
        const beforeLinks = await this.readPostLinks(page);

        // Send: the Post control inside the share dialog.
        // Prefer the role engine. The composer's Post is a plain `<button>Post</button>` that is
        // visible and enabled in the captured state (2026-11-20 screenshot) while every CSS form in
        // the list failed to resolve — the same class of miss the threads rail hit with `text-is`
        // against a styled label. `getByRole` names the control as the user sees it; the composer's
        // Post is the LAST match because the feed's own Post entry point sits above it.
        const roleEngine = page as unknown as {
            getByRole?: (
                role: string,
                options: { name: string; exact: boolean },
            ) => { count(): Promise<number>; last(): { click(options?: { timeout?: number }): Promise<unknown> } };
        };
        const rolePost = roleEngine.getByRole?.('button', { name: 'Post', exact: true });
        const roleCount = rolePost === undefined ? 0 : await rolePost.count().catch(() => 0);
        const sendSelector =
            roleCount > 0
                ? 'role:Post'
                : await resolveSelector(page, LINKEDIN_POST_SELECTORS.send, {
                      timeoutMs: this.stepTimeoutMs,
                      label: 'linkedin Post button',
                  }).catch(async (error: unknown) => {
                      // The composer is a plain overlay (no dialog role), so a selector list that matches only
                      // inside `[role="dialog"]` reads as "not attached" while Post is plainly on screen. Report
                      // what the composer actually holds — and whether it is still open — instead of the list.
                      const state = await page
                          .evaluate(`(() => {
                    const editor = document.querySelector('div.ProseMirror[contenteditable="true"], div[role="textbox"][contenteditable="true"]');
                    const buttons = [...document.querySelectorAll('button, div[role="button"]')]
                        .filter((n) => n.offsetWidth > 0)
                        .map((n) => (n.getAttribute('aria-label') || n.textContent || '').replace(/\\s+/g, ' ').trim())
                        .filter(Boolean).slice(-12);
                    return JSON.stringify({
                        composerOpen: editor !== null,
                        textLen: (editor?.textContent || '').trim().length,
                        buttons,
                    });
                })()`)
                          .catch(() => null);
                      // A screenshot is the only way to see WHICH overlay is covering Post when the DOM
                      // reports the composer open and the typed text present (2026-11-20: media step).
                      const shot = await page
                          .screenshot({ path: `/tmp/kk-linkedin-send-${Date.now()}.png` })
                          .then((buffer: unknown) =>
                              typeof buffer === 'string' ? buffer : `/tmp/kk-linkedin-send.png`,
                          )
                          .catch(() => null);
                      await page.screenshot({ path: '/tmp/kk-linkedin-send-latest.png' }).catch(() => null);
                      throw new Error(
                          `${String((error as Error)?.message ?? error)}${state ? ` — composer ${state}` : ''}${shot ? ` — screenshot /tmp/kk-linkedin-send-latest.png` : ''}`,
                      );
                  });
        const send = sendSelector === 'role:Post' ? null : page.locator(sendSelector).first();
        const enabled = await expectOutcome(
            async () => {
                if (rolePost !== undefined && sendSelector === 'role:Post') {
                    return (await rolePost.count()) > 0 ? 'enabled' : null;
                }
                return send !== null && (await send.isEnabled()) ? 'enabled' : null;
            },
            { timeoutMs: this.stepTimeoutMs, label: 'linkedin Post button enabled' },
        );
        if (!enabled.ok)
            return stageFail(
                `linkedin Post button never became clickable — ${enabled.error}`,
                'send-enabled',
                metadata,
            );
        if (rolePost !== undefined && sendSelector === 'role:Post') {
            await rolePost.last().click({ timeout: this.stepTimeoutMs });
        } else if (send !== null) {
            await send.click();
        }

        // Confirmation: a failure toast fails fast; otherwise the fresh post link is preferred so
        // the Result can carry the created post's url/id, with the fresh success toast as the
        // remaining strong receipt.
        const confirmed = await expectOutcome(() => this.probeConfirmation(page, text, beforeLinks, toastsBefore), {
            timeoutMs: this.stepTimeoutMs,
            label: 'linkedin publish confirmation',
        });
        if (!confirmed.ok) {
            return stageFail(`linkedin publish not confirmed — ${confirmed.error}`, 'confirmation', metadata);
        }
        if (confirmed.evidence.startsWith('failure-toast: ')) {
            return stageFail(
                `linkedin send failed — site reported: ${confirmed.evidence.slice('failure-toast: '.length)}`,
                'failure-toast',
                metadata,
            );
        }
        const url = confirmed.evidence.startsWith('post-url: ')
            ? confirmed.evidence.slice('post-url: '.length)
            : undefined;
        return ResultSchema.parse({
            ok: true,
            target: TARGET,
            ...(url === undefined ? {} : { id: postIdFrom(url), url }),
            message: `linkedin post published live in profile ${profileDir}${url === undefined ? ' (success-toast receipt; no post URL read back)' : ''}`,
            metadata,
        });
    }

    /**
     * Measurement mode (task 0572 R5): probes before/during/end of the production image step and
     * returns directly after it — before the toast and link baselines — so Post is never clicked.
     * `image-upload` when the step was refused (with its probe), `measurement-stop` when confirmed.
     */
    private async measureImageStep(
        page: Page,
        composerSelector: string,
        image: string,
        metadata: Record<string, unknown>,
        measureMedia: (sample: LinkedinMediaSample) => void,
    ): Promise<Result> {
        const startedAt = Date.now();
        let duringEmitted = false;
        const emit = async (phase: LinkedinMediaSample['phase']) => {
            const probe = await probeMediaStep(page, composerSelector);
            if (phase === 'during') duringEmitted = true;
            measureMedia({ phase, atMs: Date.now() - startedAt, probe });
        };
        await emit('before');
        let sampling = true;
        const sampler = (async () => {
            while (sampling) {
                await delay(MEASURE_SAMPLE_INTERVAL_MS);
                if (!sampling) break;
                await emit('during');
            }
        })();
        const uploaded = await this.uploadImage(page, composerSelector, image);
        if (!uploaded.ok) {
            // Production stops waiting at the preview budget; measurement keeps sampling to 30 s.
            const remaining = startedAt + MEASURE_MAX_MS - Date.now();
            if (remaining > 0) await delay(remaining);
        }
        sampling = false;
        await sampler;
        if (!duringEmitted) await emit('during');
        await emit('end');
        if (!uploaded.ok) {
            const mediaProbe = await probeMediaStep(page, composerSelector);
            return preSubmitFail(uploaded.error, 'image-upload', { ...metadata, mediaProbe });
        }
        return preSubmitFail(
            'linkedin measurement stopped after the image step — the image was confirmed and Post was not clicked',
            'measurement-stop',
            metadata,
        );
    }

    /** Polls until the editor shows the submitted text; a field the editor dropped is a refusal. */
    private async requireReadback(
        page: Page,
        selector: string,
        expected: string,
    ): Promise<{ ok: true; evidence: string } | { ok: false; error: string }> {
        const wanted = excerpt(expected);
        return expectOutcome(
            async () => {
                const current = normalizeText(String(await page.evaluate(editorTextScript(selector))));
                if (wanted.length === 0 || !current.includes(wanted)) return null;
                return current.slice(0, 60);
            },
            { timeoutMs: this.stepTimeoutMs, label: 'linkedin composer text readback' },
        );
    }

    /**
     * Uploads the one requested image into the composing surface and confirms it landed there
     * (task 0573, measured on 2026-12-24): the composing surface is the nearest visible dialog
     * holding the composer (smallest visible container holding editor + media control when no
     * dialog is visible); the baseline is taken before the media control is clicked; when a media
     * editor dialog opens, its confirm control is waited on, clicked once inside that editor and
     * the editor must close; the composer count must then reach baseline + 1. A missing surface
     * never falls back to the whole page.
     */
    private async uploadImage(
        page: Page,
        composerSelector: string,
        image: string,
    ): Promise<{ ok: true; evidence: string } | { ok: false; error: string }> {
        try {
            const markedSurface = String(await page.evaluate(surfaceResolveScript(composerSelector))).trim();
            if (markedSurface !== '1') {
                return { ok: false, error: 'linkedin composer surface not found for the image upload step' };
            }
            const before = Number(await page.evaluate(mediaEvidenceScript(composerSelector)));
            if (!Number.isFinite(before) || before < 0) {
                return {
                    ok: false,
                    error: 'linkedin composer surface is missing the media baseline for the uploaded image',
                };
            }
            const surface = '[data-kk-composing-surface="1"]';
            const scopedMedia = LINKEDIN_POST_SELECTORS.mediaButton.map((selector) => `${surface} ${selector}`);
            const media = await trySelectors(page, scopedMedia);
            if (media.found && media.selector !== null) {
                await page.locator(media.selector).first().click();
            }
            const inputSelector = await resolveSelector(page, LINKEDIN_POST_SELECTORS.fileInput, {
                timeoutMs: this.stepTimeoutMs,
                label: 'linkedin file input',
            });
            await uploadFile(page, inputSelector, image, { timeoutMs: this.stepTimeoutMs });
            const previewTimeoutMs = Math.min(PREVIEW_TIMEOUT_MS, this.stepTimeoutMs);
            const composerEvidence = async (): Promise<string | null> => {
                const count = Number(await page.evaluate(mediaEvidenceScript(composerSelector)));
                return Number.isFinite(count) && count >= 0 && count >= before + 1
                    ? `media nodes ${before} → ${count}`
                    : null;
            };
            // The editor may render after the file is set, so wait for it or for direct composer evidence.
            const landed = await expectOutcome(
                async () =>
                    String(await page.evaluate(mediaEditorScript())).trim() === '1'
                        ? 'media editor'
                        : await composerEvidence(),
                { timeoutMs: previewTimeoutMs, pollMs: PREVIEW_POLL_MS, label: 'linkedin media editor or preview' },
            );
            if (landed.ok && landed.evidence === 'media editor') {
                const confirmSelector = '[data-kk-media-editor="1"] [data-kk-media-editor-confirm="1"]';
                const enabled = await expectOutcome(
                    async () => ((await page.locator(confirmSelector).first().isEnabled()) ? 'enabled' : null),
                    {
                        timeoutMs: previewTimeoutMs,
                        pollMs: PREVIEW_POLL_MS,
                        label: 'linkedin media editor confirm enabled',
                    },
                );
                if (!enabled.ok) {
                    return {
                        ok: false,
                        error: `linkedin image upload was not confirmed: the media editor confirm control never enabled — ${enabled.error}`,
                    };
                }
                await page.locator(confirmSelector).first().click({ timeout: this.stepTimeoutMs });
                const closed = await expectOutcome(
                    async () =>
                        String(await page.evaluate(mediaEditorScript())).trim() === '0' ? 'media editor closed' : null,
                    { timeoutMs: previewTimeoutMs, pollMs: PREVIEW_POLL_MS, label: 'linkedin media editor close' },
                );
                if (!closed.ok) {
                    return {
                        ok: false,
                        error: `linkedin image upload was not confirmed: the media editor did not close — ${closed.error}`,
                    };
                }
            }
            const confirmed = landed.ok
                ? await expectOutcome(composerEvidence, {
                      timeoutMs: previewTimeoutMs,
                      pollMs: PREVIEW_POLL_MS,
                      label: 'linkedin composer image evidence',
                  })
                : landed;
            if (!confirmed.ok) {
                return {
                    ok: false,
                    error: `linkedin composer preview never reached ${before + 1} media nodes (baseline ${before}) for the uploaded image`,
                };
            }
            return { ok: true, evidence: confirmed.evidence };
        } catch (error) {
            return { ok: false, error: `linkedin image upload failed — ${errorMessage(error)}` };
        }
    }

    /** Best-effort wait for LinkedIn's async OG card fetch when posting a URL without an image. */
    private async waitForLinkPreview(page: Page, composerSelector: string, text: string): Promise<void> {
        const host = extractUrlHost(text);
        if (host === null) return;
        await expectOutcome(
            async () => {
                const hit = String(
                    await page.evaluate(linkPreviewScript(composerSelector, host)).catch(() => ''),
                ).trim();
                return hit.length > 0 ? 'link preview attached' : null;
            },
            {
                timeoutMs: Math.min(this.stepTimeoutMs, LINK_PREVIEW_TIMEOUT_MS),
                pollMs: PREVIEW_POLL_MS,
                label: 'linkedin link preview',
            },
        );
    }

    /** Visible toast texts (provisional containers), used as the pre-send baseline. */
    private async readToasts(page: Page): Promise<readonly string[]> {
        return parseStringArray(await page.evaluate(toastTextsScript()));
    }

    /** A toast carrying `pattern` that was not already on screen before the send. */
    private async findFreshToast(page: Page, pattern: RegExp, before: ReadonlySet<string>): Promise<string | null> {
        return (await this.readToasts(page)).find((text) => !before.has(text) && pattern.test(text)) ?? null;
    }

    /** Post-link hrefs currently on the page — the submit-time baseline. */
    private async readPostLinks(page: Page): Promise<readonly string[]> {
        return parseStringArray(await page.evaluate(postLinksScript()));
    }

    /**
     * One confirmation probe per poll: failure toast fails fast; otherwise a fresh post link whose
     * card contains the body excerpt, or a fresh success toast.
     */
    private async probeConfirmation(
        page: Page,
        text: string,
        beforeLinks: readonly string[],
        toastsBefore: ReadonlySet<string>,
    ): Promise<string | null> {
        const failure = await this.findFreshToast(page, FAILURE_TOAST_RE, toastsBefore);
        if (failure !== null) return `failure-toast: ${failure}`;
        const link = String(await page.evaluate(freshPostLinkScript(beforeLinks, excerpt(text)))).trim();
        if (link.length > 0) return `post-url: ${link}`;
        const success = await this.findFreshToast(page, SUCCESS_TOAST_RE, toastsBefore);
        return success === null ? null : `success-toast: ${success}`;
    }
}

/** Session failures whose one-liner must name the recovery command. */
function needsLogin(error: unknown): boolean {
    return error instanceof LoginTimeoutError || error instanceof BrowserProfileMissingError;
}

/** Parses a JSON string array from a page probe, tolerating anything else as "no snapshot". */
function parseStringArray(raw: unknown): readonly string[] {
    try {
        const parsed: unknown = JSON.parse(String(raw));
        return Array.isArray(parsed) ? parsed.map((entry) => String(entry)) : [];
    } catch {
        return [];
    }
}

/** Post id from an observed LinkedIn post URL (activity id; extraction is provisional). */
function postIdFrom(url: string): string | undefined {
    return /activity[:_-](\d{6,})/i.exec(url)?.[1];
}

/** Reads the composer's text back (`textContent` — the grounded control is a contenteditable div). */
function editorTextScript(selector: string): string {
    return `(() => { // kk-linkedin-editor-text
    const el = document.querySelector(${JSON.stringify(selector)});
    return el === null ? '' : String(el.textContent ?? '').trim();
})()`;
}

/** Reads a form control's value or a contenteditable's text — the title field may be either. */
function titleTextScript(selector: string): string {
    return `(() => { // kk-linkedin-title-text
    const el = document.querySelector(${JSON.stringify(selector)});
    return el === null ? '' : String(el.value ?? el.textContent ?? '').trim();
})()`;
}

/**
 * Shared page-side resolver for the composing surface (task 0573): the nearest visible dialog
 * containing the composer, else the smallest visible ancestor container holding both the composer
 * and a visible media control; null (never the whole page) when neither exists.
 */
function composingSurfacePrelude(composerSelector: string): string {
    return `const composer = document.querySelector(${JSON.stringify(composerSelector)});
    const surfaceVisible = (el) => { try { const r = el.getBoundingClientRect(); return r.width > 0 || r.height > 0; } catch (error) { return false; } };
    const mediaControlSelectors = ${JSON.stringify(LINKEDIN_POST_SELECTORS.mediaButton)};
    const hasVisibleMediaControl = (root) => mediaControlSelectors.some((sel) => { try { return [...root.querySelectorAll(sel)].some(surfaceVisible); } catch (error) { return false; } });
    const resolveComposingSurface = () => {
        if (composer === null || !surfaceVisible(composer)) return null;
        const dialog = composer.closest('[role="dialog"], dialog, [aria-modal="true"]');
        if (dialog !== null && surfaceVisible(dialog)) return dialog;
        let node = composer.parentElement;
        while (node !== null && node !== document.body && node !== document.documentElement) {
            if (surfaceVisible(node) && hasVisibleMediaControl(node)) return node;
            node = node.parentElement;
        }
        return null;
    };`;
}

/** Marks the resolving composing surface with `data-kk-composing-surface="1"`; `'0'` when missing. */
function surfaceResolveScript(composerSelector: string): string {
    return `(() => { // kk-linkedin-composing-surface
    ${composingSurfacePrelude(composerSelector)}
    document.querySelectorAll('[data-kk-composing-surface]').forEach((el) => el.removeAttribute('data-kk-composing-surface'));
    const surface = resolveComposingSurface();
    if (surface === null) return '0';
    surface.setAttribute('data-kk-composing-surface', '1');
    return '1';
})()`;
}

/**
 * Marks the visible media-editor dialog (a dialog outside the composing surface carrying a visible
 * Next/Done confirm control) with `data-kk-media-editor="1"` and its confirm with
 * `data-kk-media-editor-confirm="1"`; `'1'` when found, `'0'` when closed/absent.
 */
function mediaEditorScript(): string {
    return `(() => { // kk-linkedin-media-editor
    document.querySelectorAll('[data-kk-media-editor], [data-kk-media-editor-confirm]').forEach((el) => { el.removeAttribute('data-kk-media-editor'); el.removeAttribute('data-kk-media-editor-confirm'); });
    const surface = document.querySelector('[data-kk-composing-surface="1"]');
    const visible = (el) => { try { const r = el.getBoundingClientRect(); return r.width > 0 || r.height > 0; } catch (error) { return false; } };
    const labelOf = (el) => String(el.getAttribute('aria-label') || el.textContent || '').replace(/\\s+/g, ' ').trim().toLowerCase();
    const layers = [...document.querySelectorAll('[role="dialog"], dialog, [aria-modal="true"]')].filter((el) => el !== surface && visible(el) && (surface === null || !surface.contains(el)));
    for (const layer of layers) {
        const confirm = [...layer.querySelectorAll('button, [role="button"], input[type="button"], input[type="submit"]')].find((el) => visible(el) && /^(next|done)$/.test(labelOf(el)));
        if (confirm !== undefined) {
            layer.setAttribute('data-kk-media-editor', '1');
            confirm.setAttribute('data-kk-media-editor-confirm', '1');
            return '1';
        }
    }
    return '0';
})()`;
}

/**
 * Media-node count inside the composing surface (task 0573): `-1` when the surface is missing,
 * never a whole-page count. The composer renders in a visible dialog layer (may be none).
 */
export function mediaEvidenceScript(composerSelector: string): string {
    return `(() => { // kk-linkedin-media-evidence
    ${composingSurfacePrelude(composerSelector)}
    const surface = resolveComposingSurface();
    if (surface === null) return '-1';
    return String(surface.querySelectorAll('img[src], video[src], video source[src], [style*="background-image"]').length);
})()`;
}

/** Extracts a lowercase hostname from the first HTTP(S) URL in post text, if parseable. */
function extractUrlHost(text: string): string | null {
    const match = /https?:\/\/[^\s)>"'<>]+/i.exec(text);
    if (!match) return null;
    const cleaned = match[0].replace(/[.,;:!?。，；！？]+$/, '');
    try {
        return new URL(cleaned).hostname.toLowerCase();
    } catch {
        return null;
    }
}

/**
 * Detects an asynchronously attached OG preview card inside the share composer without matching
 * text inside the editor itself (`img[src*="articleshare"]` or a leaf node displaying the URL host).
 */
function linkPreviewScript(composerSelector: string, host: string): string {
    return `(() => { // kk-linkedin-link-preview
    const editor = document.querySelector(${JSON.stringify(composerSelector)});
    if (!editor) return '';
    let scope = editor.parentElement;
    while (scope && scope.parentElement && scope !== document.body) {
        if ([...scope.querySelectorAll('button')].some((b) => (b.textContent || '').trim() === 'Post')) break;
        scope = scope.parentElement;
    }
    scope = scope || editor.closest('[role="dialog"]') || document.body;
    if (scope.querySelector('img[src*="articleshare"]')) return '1';
    const hostLower = ${JSON.stringify(host)};
    for (const node of scope.querySelectorAll('*')) {
        if (editor.contains(node) || node.contains(editor)) continue;
        if (node.children.length === 0 && (node.textContent || '').toLowerCase().includes(hostLower)) {
            return '1';
        }
    }
    return '';
})()`;
}

/** Visible toast texts, used as the pre-send baseline and as the fresh-signal read (provisional). */
function toastTextsScript(): string {
    return `(() => { // kk-linkedin-toasts
    const nodes = document.querySelectorAll('${TOAST_CONTAINERS}');
    const texts = [];
    for (const node of nodes) {
        const text = (node.textContent || '').trim();
        if (text.length > 0) texts.push(text);
    }
    return JSON.stringify(texts);
})()`;
}

/** All post-link hrefs on the page, for the submit-time baseline. */
function postLinksScript(): string {
    return `(() => { // kk-linkedin-post-links
    return JSON.stringify(Array.from(document.querySelectorAll('${POST_LINK_SELECTOR}')).map((a) => a.href).filter(Boolean));
})()`;
}

/**
 * The first post link that was not on the page before the send and whose containing card read back
 * the body excerpt. `''` means "no signal yet".
 */
function freshPostLinkScript(before: readonly string[], wanted: string): string {
    return `(() => { // kk-linkedin-fresh-post-link
    const seen = new Set(${JSON.stringify(before)});
    const wanted = ${JSON.stringify(wanted)};
    if (wanted === '') return '';
    for (const anchor of document.querySelectorAll('${POST_LINK_SELECTOR}')) {
        if (seen.has(anchor.href)) continue;
        const card = anchor.closest('article, section, li, div');
        const cardText = (card === null ? '' : card.textContent || '').replace(/\\s+/g, '');
        if (cardText.includes(wanted)) return anchor.href;
    }
    return '';
})()`;
}

/**
 * Resolves the channel transport: the publish-harness fake under
 * `KNOWLEDGE_KIT_PUBLISH_TRANSPORT=fake` (offline, no profile, no browser), otherwise the real
 * LinkedIn browser transport.
 * @param operation - Resolved operation (`post`).
 * @param driver - Resolved driver; only `script` is declared.
 * @returns The publish transport for this channel.
 */
export function getPublishTransport(
    operation: LinkedinOperation = 'post',
    driver: BrowserDriver = 'script',
): PublishTransport {
    if (process.env.KNOWLEDGE_KIT_PUBLISH_TRANSPORT === 'fake') return new FakeBrowserTransport('script');
    return new LinkedinBrowserTransport(operation, driver);
}

/** Writes the Result to `--out`, creating its directory when the caller named a nested path. */
async function writePublishResult(outputPath: string, result: Result): Promise<void> {
    const outDir = dirname(outputPath);
    if (outDir && outDir !== '.') await createNodeFileSystem().ensureDir(outDir);
    await createNodeFileSystem().writeFile(outputPath, JSON.stringify(result, null, 2));
}

/**
 * The plugin's `--in/--out` contract: validate the Content, resolve **and refuse** the operation and
 * the driver before any transport exists, then publish through the injected or configured transport.
 * @param inputPath - Path to the Content JSON.
 * @param outputPath - Path the Result JSON is written to, on success and on refusal.
 * @param transport - Optional transport injection for tests and offline runs.
 */
export async function processPublishIO(
    inputPath: string,
    outputPath: string,
    transport?: PublishTransport,
): Promise<void> {
    await createNodeFileSystem().deleteFile(outputPath);
    let content: Content;
    let options: Record<string, unknown> | undefined;
    try {
        const raw = JSON.parse(await createNodeFileSystem().readFile(inputPath)) as Record<string, unknown>;
        content = ContentSchema.parse(raw);
        if (raw.options !== undefined && typeof raw.options === 'object' && raw.options !== null) {
            options = raw.options as Record<string, unknown>;
        }
    } catch (error: unknown) {
        const message = boundedDetail(`Invalid Content input: ${errorMessage(error)}`);
        await writePublishResult(outputPath, fail(message));
        throw new Error(message);
    }
    const mode = resolveOperation(options, content);
    if (mode.error !== undefined) {
        await writePublishResult(outputPath, fail(mode.error));
        throw new Error(mode.error);
    }
    const driverMode = resolveDriver(options);
    if (typeof driverMode !== 'string') {
        await writePublishResult(outputPath, fail(driverMode.error));
        throw new Error(driverMode.error);
    }
    const resolved = transport ?? getPublishTransport(mode.operation, driverMode);
    const result = ResultSchema.parse(await resolved.publish({ content, options }));
    await writePublishResult(outputPath, result);
    if (!result.ok) throw new Error(result.error ?? 'Publish failed');
}

/**
 * CLI entry point: `--in <content.json> --out <result.json>`.
 * @returns Process exit code (0 published, 1 refused or invalid arguments).
 */
export async function main(): Promise<number> {
    let values: { in?: string; out?: string };
    try {
        ({ values } = parseArgs({ options: { in: { type: 'string' }, out: { type: 'string' } } }));
    } catch (error: unknown) {
        echoError(`Invalid arguments: ${error instanceof Error ? error.message : String(error)}`);
        return 1;
    }
    if (!values.in || !values.out) {
        echoError('Missing required arguments: --in and --out');
        return 1;
    }
    try {
        await processPublishIO(values.in, values.out);
        return 0;
    } catch (error: unknown) {
        echoError(`linkedin-pub failed: ${boundedDetail(errorMessage(error))}`);
        return 1;
    }
}

if (import.meta.main) {
    process.exit(await main());
}
