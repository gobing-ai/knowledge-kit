/**
 * shipinhao 音频 (audio) post flow — the dedicated `/platform/post/createAudio` surface.
 *
 * WHY this file exists (2026-11-16, the "shipinhao audio never publishes" failure): the audio
 * operation used to drive the VIDEO create surface (`/platform/post/create`, reached from the
 * dashboard's 发表视频), feeding the .mp3 to the video intake. The platform then transcodes it as a
 * video — the cover sits at 封面预览 生成中 forever — so the post never persisted and the receipt
 * stage could only report `uncertain / effect unknown` (2026-11-15 run:
 * `kk-news-generate-20261115-1794799176832`, receipt status `uncertain`).
 *
 * Live recon 2026-11-16 pinned the real surface: dashboard → `内容管理` → `音频` (`音频管理`,
 * `/platform/post/audioManager`, which also carries the 音频 | 合集 tabs) → `发表音频`
 * (`/platform/post/createAudio`) with, in order: 音频 (上传文件 / 从视频选音频), 文件
 * (drag-drop zone, WAV/MP3, ≥10 s, ≥64 kbps, ≤1 GB), 封面 (1:1, jpg/png, ≤8 MB), 标题 (≤40),
 * 描述 (textarea, ≤3000), 合集 (`选择合集`, per-kind list: 不加合集 / <collections> / 创建新合集),
 * 定时发表, and ONE submit rail — `发表音频`. There is no 保存草稿 on this surface, which is why a
 * `publishStatus: 'draft'` request is refused here instead of being approximated.
 *
 * The receipt is the audio LIST, not a URL shape: the site returns to `/platform/post/audioManager`
 * and the new row (title + 发布时间 + status) is the works record. A submit whose row never appears
 * is `unknown`, never `published`.
 */

import { type Result, ResultSchema } from '@gobing-ai/kk-core';
import { echoError } from '@gobing-ai/ts-utils';
import type { Page } from 'playwright';
import { probeAudioEnvelope } from './audio-envelope';
import { SHP_COVER_SAVE_WAIT_MS, SHP_TARGET, type ShipinhaoOperationName } from './selectors';

/** The 音频 manager and create routes (recon-Grounded 2026-11-16). */
export const SHP_AUDIO_MANAGER_PATH = '/platform/post/audioManager';
export const SHP_AUDIO_CREATE_PATH = '/platform/post/createAudio';

/** 标题 hard cap on the audio form (0/40 counter, live recon 2026-11-16). */
export const SHP_AUDIO_TITLE_MAX = 40;
/** 描述 hard cap on the audio form (0/3000 counter, live recon 2026-11-16). */
export const SHP_AUDIO_DESCRIPTION_MAX = 3000;
/** Budget for the fresh-row receipt in 音频管理 after 发表音频 (recon: the list re-renders in seconds). */
export const SHP_AUDIO_RECEIPT_MS = 30_000;

/** Test seam for the receipt clock: the 30 s production value made the suite unrunnable. */
let receiptBudgetMs: number | null = null;
export function setAudioReceiptBudgetForTests(ms: number | null): void {
    receiptBudgetMs = ms;
}

/** Test seam for the post-refusal 封面 commit clock (the vendor's 60 s ceiling makes a refusal slow). */
let coverCommitBudgetMs: number | null = null;
export function setAudioCoverCommitBudgetForTests(ms: number | null): void {
    coverCommitBudgetMs = ms;
}

/** Everything the audio flow needs; the caller owns the pre-browser ladder and the session check. */
export interface AudioFlowInput {
    page: Page;
    title: string;
    body: string;
    tags: readonly string[];
    /** One local audio file (the episode mp3). */
    media: readonly string[];
    coverPath?: string;
    collection?: string;
    publishPublic: boolean;
    operation: ShipinhaoOperationName;
    profileDir: string;
    stepTimeoutMs: number;
}

/** A typed failure Result, matching the flow's `stageFail` shape without importing the video flow. */
function stageFail(
    message: string,
    stage: string,
    metadata: Record<string, unknown>,
    evidence?: string,
    effect: 'none' | 'unknown' = 'unknown',
): Result {
    return ResultSchema.parse({
        ok: false,
        target: SHP_TARGET,
        error: message,
        effect,
        metadata: {
            ...metadata,
            stage,
            ...(evidence === undefined ? {} : { evidence }),
            ...(effect === 'none' ? { itcDelivery: { schemaVersion: 1, effect: 'none' } } : {}),
        },
    });
}

/** Poll `probe` until it returns a non-null value, or the budget runs out. */
export async function expectOutcome<T>(
    probe: () => Promise<T | null>,
    timeoutMs: number,
    label: string,
): Promise<{ ok: true; evidence: T } | { ok: false; error: string }> {
    const deadline = Date.now() + timeoutMs;
    let last = `${label} never observed`;
    for (;;) {
        try {
            const value = await probe();
            if (value !== null) return { ok: true, evidence: value };
        } catch (error) {
            last = `${label}: ${error instanceof Error ? error.message : String(error)}`;
        }
        if (Date.now() >= deadline) return { ok: false, error: last };
        await new Promise((resolve) => setTimeout(resolve, 500));
    }
}

/** The 描述 text: the body's trimmed plain text plus the topic tags, clipped to the form's cap. */
export function buildAudioDescription(body: string, tags: readonly string[]): string {
    const topicLine = tags.map((tag) => `#${tag.replace(/^#/, '')}`).join(' ');
    const combined = topicLine.length > 0 ? `${body.trim()}\n\n${topicLine}` : body.trim();
    return combined.slice(0, SHP_AUDIO_DESCRIPTION_MAX);
}

/** The 标题: clipped to 40 by code point so a long title is a clipped title, never a failed fill. */
export function clipAudioTitle(title: string): string {
    return Array.from(title.trim()).slice(0, SHP_AUDIO_TITLE_MAX).join('');
}

/**
 * Navigate dashboard → 内容管理 → 音频 → 发表音频 and confirm the create surface, returning a typed
 * failure instead of throwing when any hop is missing (the SPA's submenu only exists while hovered,
 * so the click is dispatched on the anchor once the menu is open).
 */
async function openAudioCreate(page: Page, stepTimeoutMs: number): Promise<string | null> {
    await page.goto('https://channels.weixin.qq.com/platform', {
        waitUntil: 'domcontentloaded',
        timeout: stepTimeoutMs,
    });
    await page.waitForTimeout(8_000);
    const menu = page.locator('a:has-text("内容管理")').first();
    await menu.hover({ timeout: stepTimeoutMs });
    await page.waitForTimeout(2_000);
    // The submenu exists only while 内容管理 is hovered, and the anchor is an SPA link: click it
    // through the DOM (a Playwright click rejects the item once the hover moves).
    const clicked = await page.evaluate(`(() => {
        const anchor = Array.from(document.querySelectorAll('a')).find((el) => (el.textContent || '').trim() === '音频');
        if (!anchor) return false;
        anchor.click();
        return true;
    })()`);
    if (!clicked) return '音频 submenu entry not found under 内容管理';
    const manager = await expectOutcome(
        async () => (page.url().includes(SHP_AUDIO_MANAGER_PATH) ? page.url() : null),
        stepTimeoutMs,
        '音频管理 page',
    );
    if (!manager.ok) return `音频管理 page never opened: ${manager.error}`;
    const entry = page.locator('button:has-text("发表音频")').first();
    // The URL flips before the manager renders its header button — poll, do not count once.
    const ready = await expectOutcome(
        async () => ((await entry.count()) > 0 ? '发表音频 entry rendered' : null),
        stepTimeoutMs,
        '音频管理 发表音频 entry',
    );
    if (!ready.ok) return `发表音频 entry never rendered on 音频管理: ${ready.error}`;
    await entry.click({ timeout: stepTimeoutMs });
    const create = await expectOutcome(
        async () => (page.url().includes(SHP_AUDIO_CREATE_PATH) ? page.url() : null),
        stepTimeoutMs,
        '发表音频 form',
    );
    if (!create.ok) return `发表音频 form never opened: ${create.error}`;
    return null;
}

/** Upload the mp3 through the drop zone's file chooser and wait for the file chip to render. */
async function attachAudio(page: Page, file: string, stepTimeoutMs: number): Promise<string | null> {
    const zone = page.locator('text=拖拽到此处上传').first();
    if ((await zone.count()) === 0) return 'audio drop zone (拖拽到此处上传) not found';
    const chooserPromise = page.waitForEvent('filechooser', { timeout: stepTimeoutMs }).catch(() => null);
    await zone.click({ timeout: stepTimeoutMs });
    const chooser = await chooserPromise;
    if (chooser === null) return 'clicking the audio drop zone opened no file chooser';
    await chooser.setFiles(file);
    const name = file.split('/').pop() ?? '';
    const attached = await expectOutcome(
        async () => ((await page.locator(`text=${name.slice(0, 12)}`).count()) > 0 ? 'file chip rendered' : null),
        60_000,
        'audio file chip',
    );
    if (!attached.ok) return `the file was handed to the form but no file chip appeared: ${attached.error}`;
    return null;
}

/** Snapshot of the 音频 cover tile slot (`div.cover-wrap`), modelled on `coverSlotEvidenceScript`. */
export interface AudioCoverSlotDescriptor {
    found: boolean;
    descriptor: string;
}

const EMPTY_COVER_SLOT_SUFFIX = '|img=|bg=|add=1|loading=0';

/**
 * Read the 音频 cover tile's committed-slot descriptor inside `wujie-app`'s shadow root or direct
 * document. Targets `div.img-upload-wrap` inside `div.cover-wrap` (or `div.cover-wrap` excluding
 * `.cover-crop-wrap`/`.common-dialog` so the hidden crop dialog's QR `<img>` is never read).
 * Captures `data-*` upload/cover attrs, `img[src]`, inline `background-image`, empty `.add-icon`
 * state, and in-flight `.loading-wrap` state.
 */
export async function audioCoverSlotDescriptor(page: Page): Promise<AudioCoverSlotDescriptor> {
    try {
        const raw = await page.evaluate(`(() => {
            const wujie = document.querySelector('wujie-app');
            const root = wujie && wujie.shadowRoot ? wujie.shadowRoot : document;
            const wraps = Array.from(root.querySelectorAll('div.cover-wrap'));
            const wrap = wraps.find((el) => (el.textContent || '').includes('封面宽高比')) || wraps[0] || null;
            const slot = (wrap && wrap.querySelector('div.img-upload-wrap'))
                || wrap
                || root.querySelector('div.cover-preview-wrap > div');
            if (slot === null) return { found: false, descriptor: '' };
            const scope = slot === wrap ? (() => {
                const clone = wrap.cloneNode(true);
                clone.querySelectorAll('.cover-crop-wrap, .common-dialog').forEach((el) => el.remove());
                return clone;
            })() : slot;
            const attrs = (slot.getAttributeNames ? slot.getAttributeNames() : [])
                .filter((name) => /^(?:data-(?:src|url))$/i.test(name) || /^data-(?:cover|upload)[-_]/i.test(name))
                .sort()
                .map((name) => name + '=' + (slot.getAttribute(name) || ''))
                .join(';');
            const img = scope.querySelector('img[src]');
            const imgSrc = img === null ? '' : String(img.getAttribute('src') || '');
            const bgCandidates = [scope, ...Array.from(scope.querySelectorAll('[style]'))];
            const bg = bgCandidates
                .map((el) => (el instanceof HTMLElement ? el.style.backgroundImage : ''))
                .find((value) => value && value !== 'none') || '';
            const addIcon = scope.querySelector('.add-icon, div.cover-svg-wrap') !== null ? '1' : '0';
            const loading = scope.querySelector('.loading-wrap, .upload-progress-text') !== null ? '1' : '0';
            return {
                found: true,
                descriptor: attrs + '|img=' + imgSrc + '|bg=' + bg + '|add=' + addIcon + '|loading=' + loading,
            };
        })()`);
        if (typeof raw === 'object' && raw !== null && 'found' in raw && 'descriptor' in raw) {
            const record = raw as { found: unknown; descriptor: unknown };
            if (typeof record.found === 'boolean' && typeof record.descriptor === 'string') {
                return { found: record.found, descriptor: record.descriptor };
            }
        }
    } catch {
        // Navigation or shadow-root replacement races read as not-found; callers poll to deadline.
    }
    return { found: false, descriptor: '' };
}

/**
 * Attach the 封面: snapshot the tile slot, click the tile above the 封面宽高比 hint, hand the
 * file to the chooser, confirm the 编辑音频封面 crop dialog (确认), then require the tile's
 * slot descriptor to change — never treating dialog closure alone as commit evidence.
 */
export async function attachAudioCover(page: Page, coverPath: string, stepTimeoutMs: number): Promise<string | null> {
    const hint = page.locator('text=封面宽高比').first();
    if ((await hint.count()) === 0) return '音频 封面 hint (封面宽高比) not found';
    await hint.scrollIntoViewIfNeeded();
    const box = await hint.boundingBox();
    if (box === null) return '音频 封面 tile has no layout box';
    const before = await audioCoverSlotDescriptor(page);
    const chooserPromise = page.waitForEvent('filechooser', { timeout: stepTimeoutMs }).catch(() => null);
    // The tile is the dashed “+” square directly above the hint text.
    await page.mouse.click(box.x + 40, box.y - 70);
    const chooser = await chooserPromise;
    if (chooser === null) return 'clicking the 封面 tile opened no file chooser';
    await chooser.setFiles(coverPath);
    // 2026-11-18 (the "shipinhao audio never publishes" leaf cause): choosing the file was treated as
    // a committed cover. The tile then shows an upload percentage (25% measured) for as long as the
    // file is in flight, and a submit clicked in that window fails client-side with 「请上传封面」
    // while the page stays on the form — so no works row ever appeared and every run ended
    // `uncertain`. The percentage token is the only pre-submit signal that the cover is NOT committed.
    const settled = await expectOutcome(
        async () => ((await coverUploadPending(page)) ? null : 'cover upload settled'),
        stepTimeoutMs,
        '音频 封面 upload',
    );
    if (!settled.ok) return `the 封面 file was chosen but its upload never settled: ${settled.error}`;
    // 2026-11-18 (measured): the crop dialog renders inside the `WUJIE-APP` shadow root, and it mounts
    // BEFORE its cropper initializes — a single 确认 click fired in that window is swallowed, the
    // dialog stays open, and the form then refuses the submit with 「请上传封面」. So the click is
    // retried while the dialog is still there, and success is the dialog CLOSING, not the click call
    // returning. `page.locator` pierces the open shadow root natively; `document.*` text reads do not
    // (that is why the older probe believed an uncommitted cover had been accepted).
    let cropSeen = false;
    // Open, then wait for the cropper IMAGE: clicking 确认 while the cropper is still mounting closes
    // the dialog without committing the cover (measured 2026-11-18 — the form then refuses the
    // submit with 「请上传封面」 and no works row is ever created).
    const cropReady = await expectOutcome(
        async () => {
            const dialog = page.locator(CROP_DIALOG).first();
            const open = (await dialog.count()) > 0 && (await dialog.isVisible().catch(() => false));
            if (!open) return cropSeen ? 'crop dialog closed before it was ready' : null;
            cropSeen = true;
            const cropper = page.locator(CROP_IMAGE).first();
            return (await cropper.count()) > 0 && (await cropper.isVisible().catch(() => false))
                ? 'cropper ready'
                : null;
        },
        stepTimeoutMs,
        '编辑音频封面 crop dialog',
    );
    if (!cropReady.ok) return `the 封面 crop dialog never appeared or its cropper never mounted: ${cropReady.error}`;
    // Give the croppie canvas a brief settle after mounting before clicking 确认.
    await page.waitForTimeout(1_000);
    const cropped = await expectOutcome(
        async () => {
            const dialog = page.locator(CROP_DIALOG).first();
            if ((await dialog.count()) === 0 || !(await dialog.isVisible().catch(() => false))) {
                return 'crop dialog closed';
            }
            // The dialog can survive the first click while the cropper settles, so each pass clicks.
            await page
                .locator(`${CROP_DIALOG} button:text-is("确认")`)
                .last()
                .click({ timeout: 4_000 })
                .catch(() => {});
            return null;
        },
        stepTimeoutMs,
        '编辑音频封面 crop confirm',
    );
    if (!cropped.ok) return `the 封面 crop dialog never closed: ${cropped.error}`;
    const committed = await expectOutcome(
        async () => {
            const after = await audioCoverSlotDescriptor(page);
            if (!after.found) return null;
            if (after.descriptor.endsWith('|loading=1')) return null;
            // An empty tile is never a commit, even when an upload attr flipped on it.
            if (after.descriptor.endsWith(EMPTY_COVER_SLOT_SUFFIX)) return null;
            if (before.found && after.descriptor === before.descriptor) return null;
            return after.descriptor;
        },
        coverCommitBudgetMs ?? SHP_COVER_SAVE_WAIT_MS,
        '音频 封面 tile commit',
    );
    if (!committed.ok) {
        return `the 封面 crop dialog closed but the 封面 tile never committed a cover (missing committed slot descriptor: ${committed.error})`;
    }
    return null;
}

/**
 * The inline validation lines the 音频 form renders when a submit is refused client-side (measured
 * 2026-11-18). Only these exact lines are read: any other text on the page is content, not a verdict.
 */
const AUDIO_FORM_REFUSALS = ['请上传封面', '请上传音频', '请填写标题', '请填写描述', '请选择合集'] as const;

/** The form's refusal line after a submit, or null when it rendered none. */
async function readSubmitRefusal(page: Page): Promise<string | null> {
    for (const text of AUDIO_FORM_REFUSALS) {
        try {
            if ((await page.locator(`text=${text}`).count()) > 0) return text;
        } catch {
            // An unreadable probe is not a refusal.
        }
    }
    return null;
}

/**
 * The 编辑音频封面 crop dialog. It lives in the `WUJIE-APP` shadow root (measured 2026-11-18), so it is
 * matched by the cropper it contains or by its own title, never by a light-DOM ancestor.
 */
const CROP_DIALOG = '.weui-desktop-dialog:has(.cropper-wrap), .weui-desktop-dialog:has-text("编辑音频封面")';
/** The cropper's own image: present only once the dialog has finished mounting (measured 2026-11-18). */
const CROP_IMAGE = `${CROP_DIALOG} canvas.cr-image, ${CROP_DIALOG} .cropper-wrap img, ${CROP_DIALOG} .croppie-container img, ${CROP_DIALOG} img`;

/**
 * Whether the 封面 tile still shows an upload percentage ("25%"), i.e. the file is in flight and the
 * cover is NOT committed yet (measured 2026-11-18). The form's own 「请上传封面」 line is useless as a
 * pre-submit check: it only renders after a refused submit.
 */
async function coverUploadPending(page: Page): Promise<boolean> {
    try {
        return (await page.locator('text=/\\d{1,3}%/').count()) > 0;
    } catch {
        // An unreadable probe is not evidence of an upload; the crop/validation checks still run.
        return false;
    }
}

/** Open the 合集 picker, click the exact collection, and verify the row reads it back. */
export async function selectAudioCollection(
    page: Page,
    collection: string,
    stepTimeoutMs: number,
): Promise<string | null> {
    const picker = page.locator('div.display-text:has-text("选择合集")').first();
    if ((await picker.count()) === 0) return '合集 picker (选择合集) not found on the audio form';
    await picker.scrollIntoViewIfNeeded();
    // The same node keeps the selection — only its text changes to the collection name — so hold it;
    // a text re-query for 选择合集 would resolve to nothing after the click.
    const row = await picker.elementHandle();
    await picker.click({ timeout: stepTimeoutMs });
    await page.waitForTimeout(2_000);
    // Exact text only: the 标题 input carries "每日AI乱炖 · 2026-11-15", so a substring match would
    // click our own title instead of the collection option.
    const option = page.getByText(collection, { exact: true });
    if ((await option.count()) === 0) return `合集 '${collection}' is not among this account's 音频 collections`;
    await option.last().click({ timeout: stepTimeoutMs });
    const readback = await expectOutcome(
        async () => {
            const text = ((await row?.textContent()) ?? '').trim();
            return text.includes(collection) ? text : null;
        },
        stepTimeoutMs,
        '合集 readback',
    );
    if (!readback.ok) return `合集 '${collection}' was clicked but the form does not show it: ${readback.error}`;
    return null;
}

/**
 * How many rows in 音频管理 carry `title`. The list is a div grid (no `<tr>`), so this counts the
 * title text nodes; a re-publish of the same title raises the count, which is what the fresh-row
 * contract needs.
 */
export async function countAudioRows(page: Page, title: string): Promise<number> {
    try {
        return await page.getByText(title, { exact: false }).count();
    } catch {
        return 0;
    }
}

/**
 * Run the audio post. Returns a `Result` — `ok: true` only when the audio list carries the new row.
 */
export async function runAudioPostFlow(input: AudioFlowInput): Promise<Result> {
    const { collection, publishPublic, operation, profileDir } = input;
    const metadata: Record<string, unknown> = {
        operation,
        driver: 'script',
        publishStatus: publishPublic ? 'public' : 'draft',
        profileDir,
        ...(collection !== undefined ? { collection } : {}),
    };
    // 发表音频 is the only submit rail on this surface: a draft request cannot be honoured.
    if (!publishPublic) {
        return stageFail(
            'shipinhao 音频 has no draft rail — the 发表音频 form offers only 发表音频 (no 保存草稿); request publishStatus: public or publish nothing',
            'draft-unsupported',
            metadata,
        );
    }
    // 封面 is MANDATORY on the audio form: submitting without one fails client-side validation with
    // 「请上传封面」 and silently produces no works row (live recon 2026-11-16 — this is what made every
    // audio publish end `uncertain`). The refusal is pre-browser; a supplied cover is attached through
    // the form's own crop dialog inside pendingAudioFlow.
    if (input.coverPath === undefined) {
        return stageFail(
            'shipinhao 音频 requires a cover (封面) — the form refuses to submit without one (「请上传封面」); pass coverPath',
            'audio-cover',
            metadata,
        );
    }
    // The form's intake contract (`WAV/MP3, >=10 s, >=64 kbps, <=1 GB`, console hint read 2026-12-12)
    // is measurable offline, so a file that breaks it is refused HERE with both numbers instead of
    // after a 90-160 s headed run. A host without ffprobe warns instead of blocking (see
    // `probeAudioEnvelope`); a file that could not be measured is never treated as compliant.
    const envelope = await probeAudioEnvelope(input.media[0] ?? '');
    if (!envelope.ok) return stageFail(envelope.error, 'audio-envelope', metadata);
    if (envelope.warning !== undefined) echoError(`[shipinhao] ${envelope.warning}`);
    return pendingAudioFlow(input, metadata);
}

/**
 * The recon-grounded steps: open 音频管理 → 发表音频, upload, 标题/描述, 封面 (crop dialog 确认),
 * 合集 by exact text, submit, then the fresh-row receipt. Exported for the stage tests, which drive
 * the steps against a fake page.
 */
export async function pendingAudioFlow(input: AudioFlowInput, metadata: Record<string, unknown>): Promise<Result> {
    const { page, title, body, tags, media, collection, profileDir, stepTimeoutMs } = input;
    const audio = media[0];
    if (audio === undefined) return stageFail('shipinhao 音频 requires one audio file', 'media', metadata);

    const opened = await openAudioCreate(page, stepTimeoutMs);
    if (opened !== null) return stageFail(opened, 'audio-open', metadata);

    const attached = await attachAudio(page, audio, stepTimeoutMs);
    if (attached !== null) return stageFail(attached, 'audio-upload', metadata);

    const clipped = clipAudioTitle(title);
    const description = buildAudioDescription(body, tags);
    const titleInput = page.locator('input[placeholder="请填写标题"]').first();
    if ((await titleInput.count()) === 0) return stageFail('音频 标题 input not found', 'audio-title', metadata);
    await titleInput.fill(clipped);
    const titleOk = await expectOutcome(
        async () => ((await titleInput.inputValue()) === clipped ? 'title retained' : null),
        stepTimeoutMs,
        '音频 标题 readback',
    );
    if (!titleOk.ok) return stageFail(`音频 标题 readback failed: ${titleOk.error}`, 'audio-title', metadata);

    const descriptionBox = page.locator('textarea[placeholder="请填写描述"]').first();
    if ((await descriptionBox.count()) === 0)
        return stageFail('音频 描述 textarea not found', 'audio-description', metadata);
    await descriptionBox.fill(description);
    const descriptionOk = await expectOutcome(
        async () => ((await descriptionBox.inputValue()).length > 0 ? 'description retained' : null),
        stepTimeoutMs,
        '音频 描述 readback',
    );
    if (!descriptionOk.ok) {
        return stageFail(`音频 描述 readback failed: ${descriptionOk.error}`, 'audio-description', metadata);
    }

    const coverPath = input.coverPath;
    if (coverPath !== undefined) {
        const cover = await attachAudioCover(page, coverPath, stepTimeoutMs);
        if (cover !== null) return stageFail(cover, 'audio-cover', metadata, undefined, 'none');
    }

    if (collection !== undefined) {
        const selected = await selectAudioCollection(page, collection, stepTimeoutMs);
        if (selected !== null) return stageFail(selected, 'collection-select', metadata);
    } else {
        // Absence is explicit: 不加合集 is the form's default, and a post must never inherit a
        // previously chosen collection silently.
        const readback = await page.locator('div.display-text:has-text("选择合集")').count();
        if (readback === 0) {
            return stageFail('合集 row missing before submit', 'collection-select', metadata);
        }
    }

    // Fresh-row contract: record how many 音频 rows already carry this title, submit, then require
    // the count to INCREASE. A count that only holds steady means the submit restored an existing
    // row, never that it published ours (the video rail's fresh-receipt rule, restated for a list).
    const baseline = await countAudioRows(page, clipped);

    const submit = page.locator('button:has-text("发表音频")').first();
    if ((await submit.count()) === 0) return stageFail('发表音频 submit control not found', 'audio-submit', metadata);
    if (await submit.isDisabled()) return stageFail('发表音频 submit control is disabled', 'audio-submit', metadata);
    // Some submissions raise a confirmation; click it once when it appears.
    const clickSubmit = async () => {
        await submit.click({ timeout: stepTimeoutMs });
        await page.waitForTimeout(3_000);
        for (const label of ['确认发表', '确定']) {
            const confirm = page.locator(`button:text-is("${label}")`).first();
            if ((await confirm.count()) > 0 && (await confirm.isVisible().catch(() => false))) {
                await confirm.click({ timeout: 5_000 }).catch(() => {});
                break;
            }
        }
    };
    await clickSubmit();

    // A form that stays on the create route after the submit did not submit: the platform renders its
    // client-side validation inline (measured 2026-11-18: 「请上传封面」 under the cover tile while the
    // page never left /platform/post/createAudio). Reading it turns an opaque `unknown` into the one
    // line that names the fix — the 2026-11-15/17/18 runs all died as "no works row ever observed".
    const refusalNow = async () => (page.url().includes(SHP_AUDIO_CREATE_PATH) ? await readSubmitRefusal(page) : null);
    let refusal = await refusalNow();
    // 2026-12-06 (intermittent since 11/30): the crop dialog had closed and the collection was
    // selected, yet the submit was refused with 「请上传封面」. The cropped image is its own upload, and
    // the form's validation line only renders once a submit asks for the cover — so no check before
    // this click could see it in flight. The line clears when the form re-validates on commit: wait
    // for that and submit once more. A client-side refusal publishes nothing, so the fresh-row
    // baseline taken above still guards against a double post.
    if (refusal === '请上传封面') {
        // 2026-12-06 (intermittent since 11/30): the crop dialog had closed and the collection was
        // selected, yet the submit was refused with 「请上传封面」. The cropped image is its own upload,
        // and the form's validation line only renders once a submit asks for the cover — so no check
        // before this click could see it in flight. The line clears when the form re-validates on
        // commit: wait for that and submit once more.
        // 2026-12-12: twice in a row the line never cleared — the vendor's own ceiling for a cover
        // commit is COVER_SAVE_WAIT_MS (60 s), not the generic 30 s step budget, and even 60 s is not
        // enough when the crop closed without committing at all (the mount race this file documents
        // twice). So the pass now re-attaches the cover from scratch, which is cheap once the cropper
        // is warm, and submits again. A client-side refusal publishes nothing, so the fresh-row
        // baseline taken above still guards against a double post.
        for (let attempt = 0; attempt < 2 && refusal === '请上传封面'; attempt++) {
            const committed = await expectOutcome(
                async () => ((await page.locator('text=请上传封面').count()) === 0 ? 'cover committed' : null),
                coverCommitBudgetMs ?? SHP_COVER_SAVE_WAIT_MS,
                '音频 封面 commit after a refused submit',
            );
            if (!committed.ok) {
                if (input.coverPath === undefined) break;
                if ((await attachAudioCover(page, input.coverPath, stepTimeoutMs)) !== null) break;
            }
            const retried = await expectOutcome(
                async () => ((await page.locator('text=请上传封面').count()) === 0 ? 'cover committed' : null),
                stepTimeoutMs,
                '音频 封面 commit after the re-attach',
            );
            if (!retried.ok) break;
            await clickSubmit();
            refusal = await refusalNow();
        }
    }
    if (refusal !== null) {
        return stageFail(
            `shipinhao 音频 submit was refused by the form: 「${refusal}」 — nothing was published`,
            'audio-submit-validation',
            metadata,
            `inline validation: ${refusal}`,
        );
    }

    // Receipt: the 音频 list row. The site returns to /platform/post/audioManager and renders the
    // new row there; the table is div-based, so the row is found by its title text, never by `tr`.
    const receipt = await expectOutcome(
        async () => {
            if (!page.url().includes(SHP_AUDIO_MANAGER_PATH)) return null;
            const count = await countAudioRows(page, clipped);
            if (count <= baseline) return null;
            return { url: page.url(), rows: count };
        },
        // The site's own list pagination settles in well under a minute; the submit click already
        // proved the form accepted the post, so a longer wait only delays a truthful `unknown`.
        receiptBudgetMs ?? SHP_AUDIO_RECEIPT_MS,
        '音频 list row',
    );
    if (!receipt.ok) {
        return stageFail(
            'shipinhao 音频 publish-receipt not confirmed — 发表音频 was clicked but no new row carrying the title appeared in 音频管理; a submit without a works row is unknown and is never reported as published',
            'audio-receipt',
            metadata,
            receipt.error,
        );
    }
    return ResultSchema.parse({
        ok: true,
        target: SHP_TARGET,
        url: receipt.evidence.url,
        message: `shipinhao audio published and confirmed in the 音频 list (${profileDir})`,
        metadata: { ...metadata, confirmedBy: 'audio-list-row', rowsWithTitle: receipt.evidence.rows },
    });
}
