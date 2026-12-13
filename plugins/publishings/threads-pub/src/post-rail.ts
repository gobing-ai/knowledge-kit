/**
 * Threads browser post rail — the `post` operation through a signed-in web session.
 *
 * WHY this exists (2026-11-16, operator decision): threads-pub shipped as the official two-step
 * Graph API only ("no browser path" in its own manifest), so publishing required
 * THREADS_ACCESS_TOKEN / THREADS_USER_ID. The operator wants the `kk bot` route for every social
 * channel, so this rail drives the web composer from the `threads` profile. The API transport stays
 * available behind `THREADS_POST_TRANSPORT=api`.
 *
 * Selector policy: Threads is a React app with no stable data-testids documented, so every control
 * is an ordered ladder that FAILS CLOSED — a composer or submit control that cannot be resolved is
 * a typed refusal, never a silent skip and never a retried click on an unknown node. The ladders
 * were measured once against the live composer; keep them ordered by how they were observed.
 */
import { extname, isAbsolute } from 'node:path';
import type { Result } from '@gobing-ai/kk-core';
import { ResultSchema } from '@gobing-ai/kk-core';
import { type PublishTransport, type PublishTransportPayload, trySelectors } from '@gobing-ai/publish-harness';
import {
    type ChannelBrowserConfig,
    checkChannelSession,
    DEFAULT_CHANNEL_STATE_SETTLE_MS,
    expectOutcome,
    kkBrowserLauncher,
    persistChannelSessionState,
    resolveChannelProfileDir,
    resolveSelector,
    stateRestoringLauncher,
    uploadFile,
} from '@gobing-ai/publish-harness/browser';
import type { BrowserLauncher, IsAuthenticatedPredicate } from '@gobing-ai/ts-browser-automation';
import { withProfilePage } from '@gobing-ai/ts-browser-automation';
import { createNodeFileSystem, type FileSystem } from '@gobing-ai/ts-runtime';
import type { Page } from 'playwright';
import { buildThreadsArticlePayload, type ThreadsArticlePayload } from './article-blocks';
import type { ThreadsOperation } from './index';

const TARGET = 'threads';
export const THREADS_HOME_URL = 'https://www.threads.com';
export const THREADS_LOGIN_INSTRUCTION = 'bun plugins/publishings/threads-pub/src/profile-check.ts login';

const STEP_TIMEOUT_MS = 30_000;
const LINK_PREVIEW_TIMEOUT_MS = 10_000;
const LOGIN_TIMEOUT_MS = 180_000;
const LOGIN_URL_RE = /(?:^|\.)threads\.(?:net|com)\/(?:login|accounts)|instagram\.com\/accounts\/login/;
const COVER_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp']);

/**
 * Threads composer controls, measured from an operator-driven session (2026-11-16, threads.com):
 * the nav `div[role="button"]` reading "New thread" opens a modal composer (it renders a Cancel
 * control), whose controls are also `div[role="button"]`s — "Attach media" then "Post" — with the
 * editor inside the dialog and the file input rendered only after "Attach media" is clicked.
 */
export const THREADS_POST_SELECTORS = {
    // Measured 2026-11-16: the nav "New thread" control is NOT visible on the web home; the real
    // entry is the INLINE composer, a contenteditable whose aria-label starts "Empty text field.
    // Type to compose a new thread". Typing there expands it and renders the Post control.
    /** The nav "New thread" control — visible only: the DOM also carries a hidden duplicate. */
    createEntry: [
        'div[role="button"]:text-is("New thread"):visible',
        'a[href="/compose"]:visible',
        '[aria-label*="Create" i]:visible',
        'div[role="button"]:has(svg[aria-label="Create"]):visible',
        'div[role="button"]:has(> div:text-is("Post")):visible',
    ],
    text: [
        'div[role="dialog"] div[role="textbox"][contenteditable="true"]',
        'div[aria-label^="Empty text field"]',
        'div[role="textbox"][contenteditable="true"]',
    ],
    // Threads renders the label as a CHILD div inside the role=button element, so `text-is` on the
    // button misses whenever the button carries more than the bare label (measured 2026-11-20: the
    // element with text "Post" was `DIV < DIV[role=button]`, and every selector below found nothing).
    // The `:has` shapes match either nesting; the direct forms stay for the plain surface.
    submit: [
        'div[role="button"]:has(> div:text-is("Post")):visible',
        'div[role="button"]:has(div:text-is("Post")):visible',
        'div[role="button"]:text-is("Post"):visible',
        'button:text-is("Post"):visible',
        'div[role="button"][aria-label="Post"]:visible',
    ],
    mediaButton: ['div[role="button"]:text-is("Attach media")', 'div[aria-label*="Attach media" i]'],
    fileInput: ['input[type="file"]'],
    mediaPreview: ['div[role="dialog"] img[src*="cdninstagram"], div[role="dialog"] img[src*="fbcdn"]'],
    // Measured 2026-11-21: Threads fetches the URL's OG card asynchronously (~1-2s after typing)
    // inside the composer dialog as an `l.threads.com` link + `fbcdn.net/emg1` image.
    linkPreview: [
        'div[role="dialog"] a[role="link"][href*="l.threads.com"]',
        'div[role="dialog"] img[src*="fbcdn.net/emg1"]',
        'div[role="dialog"] img[src*="external"]',
    ],
    /**
     * `article`'s Text Attachment control (task 0528 R4). **Provisional ladder**: the rail refuses
     * `article` loudly when none resolves — naming `THREADS_POST_TRANSPORT=api` — so a drifted
     * ladder is a typed refusal, never a hook-only post that reads as a published article.
     */
    textAttachment: [
        'div[role="dialog"] div[role="button"]:has-text("Attach text")',
        'div[role="button"]:has-text("Attach text")',
        'div[role="button"]:text-is("Text attachment")',
        'div[role="button"]:has(> div:text-is("Text attachment"))',
        'div[role="menuitem"]:text-is("Text attachment")',
        'div[role="button"][aria-label*="Text attachment" i]',
    ],
    /** Optional title textarea inside the Attach text sub-view (measured 2026-12-10). */
    textAttachmentTitle: [
        'div[role="dialog"] textarea[placeholder="Add a title"]',
        'textarea[aria-label="Add a title"]',
    ],
    /** Done button inside the Attach text sub-view that commits the attachment to the post. */
    textAttachmentDone: [
        'div[role="dialog"] div[role="button"]:has(> div:text-is("Done"))',
        'div[role="dialog"] div[role="button"]:text-is("Done")',
        'div[role="button"]:has-text("Done")',
    ],
    /** The attachment editor the control mounts; the rail fills the LAST match inside the composer. */
    textAttachmentEditor: [
        'div[role="dialog"] div[contenteditable="true"][aria-label*="ttachment" i]',
        'div[aria-label*="ttachment" i][contenteditable="true"]',
        'div[role="textbox"][contenteditable="true"]',
    ],
    profileLink: ['a[href^="/@"]'],
    /** The inline composer's placeholder — the pre-type readiness signal. */
    placeholder: 'div[aria-label^="Empty text field"]',
} as const;

/** Readiness: no login redirect and a create/compose control rendered. */
export const isThreadsAuthenticated: IsAuthenticatedPredicate = async (page) => {
    if (LOGIN_URL_RE.test(page.url())) return false;
    // Session readiness = the inline composer is rendered (the measured entry point).
    return (await trySelectors(page, THREADS_POST_SELECTORS.text, { visible: false })).found;
};

/** Session config shared by the publish preflight and the operator profile CLI. */
export const THREADS_CONFIG: ChannelBrowserConfig = {
    channel: TARGET,
    homeUrl: THREADS_HOME_URL,
    isAuthenticated: isThreadsAuthenticated,
    loginTimeoutMs: LOGIN_TIMEOUT_MS,
    checkHeadedOnly: true,
    // 2026-12-12: the sign-in lands (`?login_success=1` through Instagram OAuth) and the next launch
    // reads a logged-out profile — the cookie store never reached disk, measured as an untouched
    // `Default/Cookies` at the login and a sign-in wall 30 min later. Capture the session as the
    // storageState artifact every open replays (same rail as shipinhao-pub 2026-11-26).
    sessionState: {
        onAuthenticated: async ({ context, page, profileDir }) => {
            // Let the site finish its post-auth Set-Cookie burst before the snapshot.
            await page.waitForTimeout(DEFAULT_CHANNEL_STATE_SETTLE_MS);
            try {
                await persistChannelSessionState(context, profileDir);
            } catch {
                // Storage-state errors can carry cookie values: never relay the exception.
                throw new Error('threads authenticated session snapshot failed');
            }
        },
    },
};

/** Opt-in failure evidence (`KK_THREADS_DEBUG_DIR`): a screenshot + state dump per step, off by default. */
async function evidence(page: Page, label: string): Promise<void> {
    const dir = process.env.KK_THREADS_DEBUG_DIR;
    if (dir === undefined || dir.trim() === '') return;
    try {
        const { mkdirSync, writeFileSync } = await import('node:fs');
        mkdirSync(dir, { recursive: true });
        const safe = label.replace(/[^a-z0-9-]+/gi, '-').toLowerCase();
        writeFileSync(
            `${dir}/${safe}.json`,
            JSON.stringify({
                url: page.url(),
                editables: await page
                    .locator('div[contenteditable="true"]')
                    .count()
                    .catch(() => -1),
                posts: await page
                    .locator('div[role="button"]:text-is("Post")')
                    .count()
                    .catch(() => -1),
            }),
            'utf8',
        );
        await page.screenshot({ path: `${dir}/${safe}.png` }).catch(() => {});
    } catch {
        // evidence is diagnostics only; a failure here must never change the publish outcome
    }
}

function fail(error: string): Result {
    return ResultSchema.parse({ ok: false, target: TARGET, error, effect: 'none' });
}

/** Validates a requested cover path: absolute, existing, image extension. */
async function resolveCover(
    raw: unknown,
    fs: FileSystem = createNodeFileSystem(),
): Promise<{ path: string } | { error: string } | undefined> {
    if (raw === undefined) return undefined;
    if (typeof raw !== 'string' || raw.trim() === '') {
        return { error: `threads post cover must be a non-empty local path, got '${String(raw)}'` };
    }
    if (!isAbsolute(raw)) return { error: `threads post cover must be an absolute path, got '${raw}'` };
    if (!COVER_EXTS.has(extname(raw).toLowerCase())) {
        return { error: `threads post cover must be .png/.jpg/.jpeg/.webp, got '${extname(raw) || '(none)'}'` };
    }
    // The FileSystem seam is text-agnostic about existence, so a media path needs no read.
    if (!(await fs.exists(raw))) return { error: `threads post cover does not exist: ${raw}` };
    return { path: raw };
}

/** Browser transport for `post`. */
export class ThreadsPostBrowserTransport implements PublishTransport {
    public readonly kind = 'browser';

    private readonly launcher: BrowserLauncher;
    private readonly stepTimeoutMs: number;
    private readonly operation: ThreadsOperation;

    constructor(deps: { launcher?: BrowserLauncher; stepTimeoutMs?: number; operation?: ThreadsOperation } = {}) {
        // The harness launcher honours KK_BROWSER_CHANNEL; Playwright's bundled chromium-1187 cannot
        // launch on this machine, so never fall back to withProfilePage's plain-chromium default.
        this.launcher = stateRestoringLauncher(deps.launcher ?? kkBrowserLauncher);
        this.stepTimeoutMs = deps.stepTimeoutMs ?? STEP_TIMEOUT_MS;
        this.operation = deps.operation ?? 'post';
    }

    public async publish(payload: PublishTransportPayload): Promise<Result> {
        if (this.operation === 'article') return this.publishArticle(payload);
        const requested = payload.content.metadata?.publishStatus;
        if (requested === 'draft') {
            return fail(
                'threads post has no draft: the composer publishes immediately — plan this target dummy/off or launch it live',
            );
        }
        if (requested !== undefined && requested !== 'public') {
            return fail(`unknown publishStatus '${requested}' for threads post: expected 'public' or absent`);
        }
        const text = (payload.content.body ?? payload.content.title ?? '').trim();
        if (text === '') return fail('threads post requires non-empty Content.body or Content.title');
        const cover = await resolveCover(
            payload.content.metadata?.coverPath ?? payload.options?.coverPath ?? payload.content.metadata?.coverImage,
        );
        if (cover !== undefined && 'error' in cover) return fail(cover.error);
        const override = typeof payload.options?.profileDir === 'string' ? payload.options.profileDir : undefined;
        const profileDir = resolveChannelProfileDir(THREADS_CONFIG.channel, override);
        const session = await checkChannelSession(THREADS_CONFIG, {
            profileDir,
            launcher: this.launcher,
            headedFallback: true,
            timeoutMs: this.stepTimeoutMs,
        });
        if (session.status !== 'verified') {
            return fail(`${TARGET} session preflight refused: ${session.detail} — run: ${THREADS_LOGIN_INSTRUCTION}`);
        }
        try {
            return await withProfilePage(
                {
                    profileDir,
                    url: THREADS_HOME_URL,
                    isAuthenticated: isThreadsAuthenticated,
                    headless: payload.options?.headless === true,
                    launcher: this.launcher,
                    timeoutMs: this.stepTimeoutMs,
                },
                async ({ page }) =>
                    this.runPostFlow(
                        page,
                        text,
                        cover !== undefined && 'path' in cover ? cover.path : undefined,
                        profileDir,
                    ),
            );
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            const hint = /login|sign in/i.test(message) ? ` — run: ${THREADS_LOGIN_INSTRUCTION}` : '';
            return fail(`${message}${hint}`);
        }
    }

    /**
     * `article` (task 0528 R4): a ≤500-code-point hook post carrying a ≤10,000-character Text
     * Attachment. Refuses before the browser on a draft (Threads publishes immediately) or an
     * underivable payload, and refuses in-composer when the web surface exposes no attachment
     * control — never a hook-only post reported as a published article.
     */
    private async publishArticle(payload: PublishTransportPayload): Promise<Result> {
        const requested = payload.content.metadata?.publishStatus;
        if (requested === 'draft') {
            return fail(
                'threads article has no draft: the composer publishes immediately — plan this target dummy/off or launch it live',
            );
        }
        if (requested !== undefined && requested !== 'public') {
            return fail(`unknown publishStatus '${requested}' for threads article: expected 'public' or absent`);
        }
        const built = buildThreadsArticlePayload(payload.content);
        if ('error' in built) return fail(built.error);
        // Text Attachments are text-only (Meta docs), so a supplied cover cannot ride this operation.
        const mediaDropped =
            payload.content.metadata?.coverPath !== undefined || payload.content.metadata?.coverImage !== undefined;

        const override = typeof payload.options?.profileDir === 'string' ? payload.options.profileDir : undefined;
        const profileDir = resolveChannelProfileDir(THREADS_CONFIG.channel, override);
        const session = await checkChannelSession(THREADS_CONFIG, {
            profileDir,
            launcher: this.launcher,
            headedFallback: true,
            timeoutMs: this.stepTimeoutMs,
        });
        if (session.status !== 'verified') {
            return fail(`${TARGET} session preflight refused: ${session.detail} — run: ${THREADS_LOGIN_INSTRUCTION}`);
        }
        try {
            return await withProfilePage(
                {
                    profileDir,
                    url: THREADS_HOME_URL,
                    isAuthenticated: isThreadsAuthenticated,
                    headless: payload.options?.headless === true,
                    launcher: this.launcher,
                    timeoutMs: this.stepTimeoutMs,
                },
                async ({ page }) => this.runArticleFlow(page, built, profileDir, mediaDropped, payload.content.title),
            );
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            const hint = /login|sign in/i.test(message) ? ` — run: ${THREADS_LOGIN_INSTRUCTION}` : '';
            return fail(`${message}${hint}`);
        }
    }

    private async runPostFlow(
        page: Page,
        text: string,
        coverPath: string | undefined,
        profileDir: string,
    ): Promise<Result> {
        const metadata = { operation: 'post', driver: 'script', publishStatus: 'public', profileDir };
        await evidence(page, '01-landing');
        const handle = await page
            .locator(THREADS_POST_SELECTORS.profileLink[0])
            .first()
            .getAttribute('href')
            .catch(() => null);
        const baselineId = handle === null ? null : await this.newestPostId(page, handle).catch(() => null);
        if (handle === null) {
            return fail('threads post could not read the profile link, so the post id cannot be confirmed');
        }

        // The baseline above left us on the profile; the inline composer lives on the HOME timeline.
        // Compare the PATH, not a URL prefix: `/@handle` also starts with the home origin, so a
        // startsWith check left the rail composing on the profile page (measured 2026-11-16).
        if (new URL(page.url()).pathname !== '/') {
            await page.goto(THREADS_HOME_URL, { waitUntil: 'domcontentloaded', timeout: this.stepTimeoutMs });
        }
        // The operator's own path opens the composer from the nav control ("New thread"); the inline
        // box stays as a fallback because some builds render only that.
        const entry = await expectOutcome(
            async () => {
                const found = await trySelectors(page, THREADS_POST_SELECTORS.createEntry);
                return found.found ? (found.selector ?? THREADS_POST_SELECTORS.createEntry[0]) : null;
            },
            // One step, capped at 12s: the nav entry is opportunistic, so it must not outlast a step.
            { timeoutMs: Math.min(12_000, this.stepTimeoutMs), label: 'threads new-thread entry' },
        );
        if (entry.ok)
            await page
                .locator(entry.evidence)
                .first()
                .click({ force: true })
                .catch(() => {});
        // Inline composer on the home timeline (the measured entry — the nav "New thread" control is
        // not visible on the web build). It expands into the thread composer once it has text.
        await evidence(page, '02-home');
        const box = await expectOutcome(
            async () => {
                const found = await trySelectors(page, THREADS_POST_SELECTORS.text);
                return found.found ? (found.selector ?? THREADS_POST_SELECTORS.text[0]) : null;
            },
            { timeoutMs: this.stepTimeoutMs, label: 'threads inline composer' },
        );
        if (!box.ok) return fail(`threads inline composer never attached: ${box.error}`);
        const editor = page.locator(box.evidence).first();
        // The composer is server-rendered before it is interactive: wait until it is visibly the
        // inline composer (placeholder "What's new?") and only then focus it.
        await expectOutcome(
            async () => {
                const visible = await editor.isVisible().catch(() => false);
                const label = await editor.getAttribute('aria-label').catch(() => null);
                return visible && label !== null ? 'composer visible' : null;
            },
            { timeoutMs: this.stepTimeoutMs, label: 'threads composer visible' },
        );
        await editor.click({ force: true }).catch(() => {});
        await page.waitForTimeout(1_200);
        await evidence(page, '03-focused');
        await page.keyboard.type(text, { delay: 12 });
        await evidence(page, '04-typed');
        const readback = await expectOutcome(
            async () => {
                const value = String(
                    await editor
                        .evaluate(
                            // Playwright hands the element to this expression as its first
                            // parameter. The arrow IIFE that read `arguments[0]` had no `arguments`
                            // binding at all, so it threw into the `.catch('')` below and every
                            // typed post read as "not retained" (measured 2026-11-20: the composer
                            // screenshot showed the full text and Post enabled).
                            `(el) => (el.innerText || el.textContent || el.value || '')`,
                        )
                        .catch(() => ''),
                );
                return value.trim().length > 0 ? 'text retained' : null;
            },
            { timeoutMs: this.stepTimeoutMs, label: 'threads post readback' },
        );
        if (!readback.ok) {
            await evidence(page, '05-readback-failed');
            return fail(`threads post text was not retained: ${readback.error}`);
        }

        if (coverPath !== undefined) {
            const media = await trySelectors(page, THREADS_POST_SELECTORS.mediaButton);
            if (media.found) {
                await page
                    .locator(media.selector ?? THREADS_POST_SELECTORS.mediaButton[0])
                    .first()
                    .click({ force: true })
                    .catch(() => {});
                const input = await resolveSelector(page, THREADS_POST_SELECTORS.fileInput, {
                    timeoutMs: this.stepTimeoutMs,
                    label: 'threads post media input',
                });
                await uploadFile(page, input, coverPath, { timeoutMs: this.stepTimeoutMs });
                await expectOutcome(
                    async () =>
                        (await page.locator(THREADS_POST_SELECTORS.mediaPreview[0]).count()) > 0
                            ? 'media attached'
                            : null,
                    { timeoutMs: this.stepTimeoutMs, label: 'threads post media' },
                );
            }
        } else if (/https?:\/\/\S+/i.test(text)) {
            // Best-effort wait so Post does not race ahead of Threads' async OG card attachment.
            await expectOutcome(
                async () => {
                    const found = await trySelectors(page, THREADS_POST_SELECTORS.linkPreview);
                    return found.found ? (found.selector ?? THREADS_POST_SELECTORS.linkPreview[0]) : null;
                },
                {
                    timeoutMs: Math.min(this.stepTimeoutMs, LINK_PREVIEW_TIMEOUT_MS),
                    label: 'threads link preview',
                },
            );
        }

        const submit = await expectOutcome(
            async () => {
                // Prefer the role engine: Threads puts the label in a CHILD div of a role=button, so a
                // CSS `:text-is` on the parent only matches when the parent holds nothing else, and a
                // selector the harness has to normalize can degrade to a bare `div[role="button"]`
                // whose FIRST match is the composer's Cancel — which is exactly the "Save to drafts?"
                // leave-guard observed on 2026-11-20. `getByRole` derives the accessible name from the
                // child text, so it names the control the user sees.
                const roleEngine = page as unknown as {
                    getByRole?: (
                        role: string,
                        options: { name: string; exact: boolean },
                    ) => { count(): Promise<number> };
                };
                const byRole = roleEngine.getByRole?.('button', { name: 'Post', exact: true });
                const roleCount = byRole === undefined ? 0 : await byRole.count().catch(() => 0);
                if (roleCount > 0) return `role:Post:${roleCount}`;
                const found = await trySelectors(page, THREADS_POST_SELECTORS.submit);
                return found.found ? (found.selector ?? THREADS_POST_SELECTORS.submit[0]) : null;
            },
            { timeoutMs: this.stepTimeoutMs, label: 'threads post submit' },
        );
        if (!submit.ok) {
            // The composer's Post control is a styled div whose text Playwright's `:text-is` must
            // match exactly; a label tweak ("Post" → "Post\u00a0" / an icon-only button) leaves the
            // selector list matching nothing while the button is plainly on screen. Report the
            // dialog's actual clickable inventory instead of the timeout.
            await evidence(page, '06-submit-missing');
            return fail(`threads post control never attached: ${submit.error}${await this.submitInventory(page)}`);
        }
        await this.clickSubmit(page, String(submit.evidence));

        await page.waitForTimeout(2_500);
        await evidence(page, '07-post-clicked');
        const receipt = await expectOutcome(
            async () => {
                const id = await this.newestPostId(page, handle);
                if (id === null) return null;
                if (baselineId !== null && id === baselineId) return null;
                return `https://www.threads.com${handle}/post/${id}`;
            },
            { timeoutMs: this.stepTimeoutMs, label: 'threads post receipt' },
        );
        if (!receipt.ok) {
            return fail(
                `threads post receipt not confirmed — Post was clicked but no new post id appeared on the profile (${receipt.error}); an unobserved submit is never reported as published`,
            );
        }
        const id = /\/post\/([0-9A-Za-z_-]+)/.exec(receipt.evidence)?.[1];
        return ResultSchema.parse({
            ok: true,
            target: TARGET,
            ...(id === undefined ? {} : { id }),
            url: receipt.evidence,
            message: `threads post published and confirmed in profile ${profileDir}`,
            metadata: { ...metadata, confirmedBy: 'profile-timeline' },
        });
    }

    /**
     * The `article` flow (task 0528 R4): composer → attachment control (fail closed, BEFORE the hook
     * is typed) → hook → attachment → submit → profile receipt. Success comes only from a new post id
     * on the profile, exactly as `post` confirms.
     */
    private async runArticleFlow(
        page: Page,
        built: ThreadsArticlePayload,
        profileDir: string,
        mediaDropped: boolean,
        articleTitle?: string,
    ): Promise<Result> {
        const metadata = {
            operation: 'article',
            driver: 'script',
            publishStatus: 'public',
            profileDir,
            droppedLinks: built.droppedLinks,
            ...(built.truncatedFrom === undefined ? {} : { truncatedFrom: built.truncatedFrom }),
            ...(mediaDropped ? { mediaDropped: true } : {}),
        };
        const handle = await page
            .locator(THREADS_POST_SELECTORS.profileLink[0])
            .first()
            .getAttribute('href')
            .catch(() => null);
        if (handle === null) {
            return fail('threads article could not read the profile link, so the post id cannot be confirmed');
        }
        const baselineId = await this.newestPostId(page, handle).catch(() => null);
        if (new URL(page.url()).pathname !== '/') {
            await page.goto(THREADS_HOME_URL, { waitUntil: 'domcontentloaded', timeout: this.stepTimeoutMs });
        }
        const entry = await expectOutcome(
            async () => {
                const found = await trySelectors(page, THREADS_POST_SELECTORS.createEntry);
                return found.found ? (found.selector ?? THREADS_POST_SELECTORS.createEntry[0]) : null;
            },
            { timeoutMs: Math.min(12_000, this.stepTimeoutMs), label: 'threads new-thread entry' },
        );
        if (entry.ok) {
            try {
                await page.locator(entry.evidence).first().click({ force: true });
            } catch {}
            await page.waitForTimeout(800);
        }
        await evidence(page, '01-article-home');

        const box = await expectOutcome(
            async () => {
                const found = await trySelectors(page, THREADS_POST_SELECTORS.text);
                return found.found ? (found.selector ?? THREADS_POST_SELECTORS.text[0]) : null;
            },
            { timeoutMs: this.stepTimeoutMs, label: 'threads inline composer' },
        );
        if (!box.ok) return fail(`threads inline composer never attached: ${box.error}`);
        const editor = page.locator(box.evidence).first();

        // The attachment control gates the whole operation: without it a hook-only post would report
        // a published article the reader never gets (R4). Refuse before anything is typed.
        const control = await expectOutcome(
            async () => {
                const found = await trySelectors(page, THREADS_POST_SELECTORS.textAttachment);
                return found.found ? (found.selector ?? THREADS_POST_SELECTORS.textAttachment[0]) : null;
            },
            { timeoutMs: Math.min(10_000, this.stepTimeoutMs), label: 'threads text attachment control' },
        );
        if (!control.ok) {
            await evidence(page, '02-article-no-attachment');
            return fail(
                'threads web composer exposes no text attachment control — set THREADS_POST_TRANSPORT=api for article (a hook-only post is never published as an article)',
            );
        }

        await editor.click().catch(() => {});
        await page.waitForTimeout(1_200);
        if (typeof page.keyboard.insertText === 'function') {
            await page.keyboard.insertText(built.text);
        } else {
            await page.keyboard.type(built.text, { delay: 12 });
        }
        await evidence(page, '03-article-hook-typed');
        const hookReadback = await this.requireReadback(editor, built.text);
        if (!hookReadback.ok) {
            await evidence(page, '04-article-hook-readback-failed');
            return fail(`threads article hook was not retained: ${hookReadback.error}`);
        }

        const dialogBoxSelector = 'div[role="dialog"] div[role="textbox"][contenteditable="true"]';
        let beforeBoxes = 0;
        try {
            beforeBoxes = await page.locator(dialogBoxSelector).count();
        } catch {
            beforeBoxes = 0;
        }
        try {
            await page.locator(String(control.evidence)).first().click();
        } catch {}
        const attachmentEditor = await expectOutcome(
            async () => {
                const specific = await trySelectors(page, THREADS_POST_SELECTORS.textAttachmentEditor.slice(0, 2));
                if (specific.found) return specific.selector ?? THREADS_POST_SELECTORS.textAttachmentEditor[0];
                if (beforeBoxes > 0) {
                    let afterBoxes = 0;
                    try {
                        afterBoxes = await page.locator(dialogBoxSelector).count();
                    } catch {
                        afterBoxes = 0;
                    }
                    if (afterBoxes > beforeBoxes) return dialogBoxSelector;
                }
                return null;
            },
            { timeoutMs: this.stepTimeoutMs, label: 'threads text attachment editor' },
        );
        if (!attachmentEditor.ok) {
            await evidence(page, '05-article-attachment-editor-missing');
            return fail(
                `threads text attachment editor never attached after the control: ${attachmentEditor.error} — set THREADS_POST_TRANSPORT=api for article`,
            );
        }
        // Fill the optional attachment title if the Attach text sub-view exposes one.
        const attachTitle = articleTitle?.trim() ?? '';
        if (attachTitle !== '') {
            const titleProbe = await trySelectors(page, THREADS_POST_SELECTORS.textAttachmentTitle);
            if (titleProbe.found && titleProbe.selector !== null) {
                try {
                    await page.locator(titleProbe.selector).first().fill(attachTitle);
                } catch {}
            }
        }
        // The attachment editor is the last contenteditable the control mounted; the hook composer is
        // still in the DOM above it, so the LAST match is the attachment.
        const attachmentBox = page.locator(String(attachmentEditor.evidence)).last();
        try {
            await attachmentBox.click();
        } catch {}
        await page.waitForTimeout(600);
        if (typeof page.keyboard.insertText === 'function') {
            await page.keyboard.insertText(built.attachment);
        } else {
            await page.keyboard.type(built.attachment, { delay: 2 });
        }
        await evidence(page, '06-article-attachment-typed');
        const attachmentReadback = await this.requireReadback(attachmentBox, built.attachment);
        if (!attachmentReadback.ok) {
            await evidence(page, '07-article-attachment-readback-failed');
            return fail(`threads article attachment was not retained: ${attachmentReadback.error}`);
        }

        // Confirm the Attach text sub-view via Done so the attachment commits to the post.
        const doneProbe = await trySelectors(page, THREADS_POST_SELECTORS.textAttachmentDone);
        if (doneProbe.found && doneProbe.selector !== null) {
            try {
                await page.locator(doneProbe.selector).first().click({ force: true });
            } catch {}
            await page.waitForTimeout(600);
        }

        const submit = await expectOutcome(
            async () => {
                const found = await trySelectors(page, [
                    'div[role="dialog"] div[role="button"]:has(> div:text-is("Post")):visible',
                    'div[role="dialog"] div[role="button"]:has(div:text-is("Post")):visible',
                    'div[role="dialog"] div[role="button"]:text-is("Post"):visible',
                    ...THREADS_POST_SELECTORS.submit,
                ]);
                return found.found ? (found.selector ?? THREADS_POST_SELECTORS.submit[0]) : null;
            },
            { timeoutMs: this.stepTimeoutMs, label: 'threads article submit' },
        );
        if (!submit.ok) {
            await evidence(page, '08-article-submit-missing');
            return fail(`threads article control never attached: ${submit.error}${await this.submitInventory(page)}`);
        }
        await this.clickSubmit(page, String(submit.evidence));

        await page.waitForTimeout(2_500);
        await evidence(page, '09-article-post-clicked');
        const receipt = await expectOutcome(
            async () => {
                const id = await this.newestPostId(page, handle);
                if (id === null) return null;
                if (baselineId !== null && id === baselineId) return null;
                return `https://www.threads.com${handle}/post/${id}`;
            },
            { timeoutMs: this.stepTimeoutMs, label: 'threads article receipt' },
        );
        if (!receipt.ok) {
            return fail(
                `threads article receipt not confirmed — Post was clicked but no new post id appeared on the profile (${receipt.error}); an unobserved submit is never reported as published`,
            );
        }
        const id = /\/post\/([0-9A-Za-z_-]+)/.exec(receipt.evidence)?.[1];
        return ResultSchema.parse({
            ok: true,
            target: TARGET,
            ...(id === undefined ? {} : { id }),
            url: receipt.evidence,
            message: `threads article published with a text attachment and confirmed in profile ${profileDir}`,
            metadata: { ...metadata, confirmedBy: 'profile-timeline' },
        });
    }

    /** Polls an already-resolved editor locator for the text it was given (a dropped fill refuses). */
    private async requireReadback(
        editor: {
            evaluate(
                fn: (el: { innerText?: string; textContent?: string | null; value?: string }) => string,
            ): Promise<unknown>;
        },
        expected: string,
    ): Promise<{ ok: true; evidence: string } | { ok: false; error: string }> {
        const wanted = expected.replace(/\s+/g, '').slice(0, 30);
        return expectOutcome(
            async () => {
                const value = String(
                    await editor.evaluate((el) => el.innerText || el.textContent || el.value || '').catch(() => ''),
                );
                return value.replace(/\s+/g, '').includes(wanted) ? 'text retained' : null;
            },
            { timeoutMs: this.stepTimeoutMs, label: 'threads article readback' },
        );
    }

    /** Bounded clickable inventory for a missing Post control, so the next drift is diagnosable. */
    private async submitInventory(page: Page): Promise<string> {
        const observable = page as unknown as { evaluate?: (script: string) => Promise<unknown> };
        if (observable.evaluate === undefined) return '';
        const inventory = await observable
            .evaluate(`(() => {
                const hits = [...document.querySelectorAll('*')]
                    .filter((n) => n.children.length === 0 && (n.textContent || '').trim() === 'Post')
                    .map((n) => {
                        const p = n.parentElement;
                        return n.tagName + (n.getAttribute('role') ? '[role=' + n.getAttribute('role') + ']' : '')
                            + (n.getAttribute('aria-label') ? '[aria=' + n.getAttribute('aria-label') + ']' : '')
                            + ' < ' + (p?.tagName ?? '') + (p?.getAttribute('role') ? '[role=' + p.getAttribute('role') + ']' : '');
                    });
                return hits.slice(0, 4).join(' | ') || 'no element whose text is exactly Post';
            })()`)
            .catch(() => null);
        return inventory ? ` (dialog buttons: ${String(inventory)})` : '';
    }

    /**
     * Clicks the resolved Post control. The composer rides under a suggestions layer that intercepts
     * pointer events (measured 2026-11-20: a forced click dispatched onto that layer and posted
     * NOTHING), so the layer is dismissed first and the click is real; the forced form stays as a
     * fallback for a surface that reports a transient overlay.
     */
    private async clickSubmit(page: Page, submitEvidence: string): Promise<void> {
        const dismiss = await page
            .locator(
                'div[role="button"]:text-is("Dismiss suggestions"), div[role="button"]:has(> div:text-is("Dismiss suggestions"))',
            )
            .first()
            .click({ timeout: 3_000 })
            .then(() => true)
            .catch(() => false);
        if (dismiss) await page.waitForTimeout(500);
        if (submitEvidence.startsWith('role:Post:')) {
            // The composer's Post is the LAST match (the feed's inline composer sits behind it).
            const rolePost = (
                page as unknown as {
                    getByRole: (
                        role: string,
                        options: { name: string; exact: boolean },
                    ) => {
                        last(): { click(options: { timeout: number }): Promise<unknown> };
                    };
                }
            ).getByRole('button', { name: 'Post', exact: true });
            await rolePost.last().click({ timeout: this.stepTimeoutMs });
            return;
        }
        await page
            .locator(submitEvidence)
            .first()
            .click({ timeout: this.stepTimeoutMs })
            .catch(async () => {
                await page.locator(submitEvidence).first().click({ force: true });
            });
    }

    /** Newest `/post/<id>` on the account's profile page (null when it carries none). */
    private async newestPostId(page: Page, handle: string): Promise<string | null> {
        const target = `https://www.threads.com${handle}`;
        if (!page.url().startsWith(target)) {
            await page.goto(target, { waitUntil: 'domcontentloaded', timeout: this.stepTimeoutMs });
        } else {
            await page.reload({ waitUntil: 'domcontentloaded', timeout: this.stepTimeoutMs }).catch(() => {});
        }
        const link = page.locator('a[href*="/post/"]').first();
        if ((await link.count()) === 0) return null;
        const href = await link.getAttribute('href').catch(() => null);
        return href === null ? null : (/\/post\/([0-9A-Za-z_-]+)/.exec(href)?.[1] ?? null);
    }
}
