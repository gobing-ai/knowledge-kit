import { createHash, randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, extname, isAbsolute, join } from 'node:path';
import type { Content, Result } from '@gobing-ai/kk-core';
import { ResultSchema } from '@gobing-ai/kk-core';
import { trySelectors } from '@gobing-ai/publish-harness';
import {
    DEFAULT_SIGNAL_CONTAINERS,
    expectOutcome,
    mkdirExclusive,
    pasteHtml,
    readScopedSignal,
    rmdir,
    uploadFile,
    waitUntil,
} from '@gobing-ai/publish-harness/browser';
import { prepareMermaidImages } from '@gobing-ai/publish-harness/mermaid-images';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';
import type { Page } from 'playwright';
import { readLocalImageBytes } from './cgi';
import {
    assertEligibleCgiDraft,
    assertNoDuplicateDraft,
    createWechatArticleDraft,
    extractWechatCgiSession,
    WechatCgiDraftError,
} from './cgi-draft';
import { prepareArticleMedia, type WechatArticleMedia } from './cgi-media';
import { enrichArticleDetailed } from './enrich';
import {
    artifactPaths,
    CREATE_TYPES,
    coverPath,
    editorUrl,
    type ModeInput,
    readConsoleToken,
    readCreateType,
    TARGET,
    type WechatmpOperation,
} from './modes';
import {
    bestEffortPress,
    clickSelector,
    fillSelector,
    findAttachedSelector,
    findSelector,
    followNewPage,
    modalState,
    sanitizeSessionEvidence,
    tryFindSelector,
    type WechatPage,
    waitForVisible,
} from './page';

/**
 * The four wechatmp flows (ADR-029: the operation owns its entry, selector table, artifacts and
 * success signal) plus the rails they share — mode entry, the 一键排版 steps, the 从正文选择 cover
 * step, the 草稿箱 signal probe and the publish path.
 *
 * `docs/design/wechatmp-ui-discovery.md` is the evidence for every selector here; where the
 * recorded evidence does not cover a detail the code says so rather than inventing one, and the
 * candidate lists are the live dogfood's re-measurement surface.
 */

/** The console home's creation menu: items carry `div.new-creation__menu-title` labels (§1). */
const CREATION_MENU_ITEM = 'div.new-creation__menu-item';
/** The menu is opened from the console's own 新的创作 control (§1). */
const CREATION_MENU_OPEN = ['text=新的创作', 'div.new-creation__menu-title:has-text("新的创作")'];

/** The title is the ProseMirror block; 文章's placeholder is 请在这里输入标题, 贴图's …（选填）. */
const TITLE_BLOCK = [
    'div.ProseMirror[data-placeholder^="请在这里输入标题"]',
    'div.ProseMirror[data-placeholder*="标题"]',
];
/** `textarea#title` is the HIDDEN form mirror — filling it alone saves an EMPTY title (§5.2 trap 1). */
const TITLE_MIRROR = ['textarea#title', 'textarea.js_title'];
/** The 播客 editor (createType 7) has NO ProseMirror title block — `js_title_main` holds a plain
 * visible `textarea.js_title` where filling IS the input (2026-11-06 measured). */
const PODCAST_TITLE = ['textarea.js_title'];
/** The 播客 body is the same single ProseMirror, but only `ProseMirror-focused` appears after a
 * click; without `data-placeholder` the article variant double-matches, so the plain node wins. */
const PODCAST_BODY = [
    'div.ProseMirror.ProseMirror-focused:not([data-placeholder])',
    'div.ProseMirror:not([data-placeholder])',
];
/** The body is the second ProseMirror instance: `ProseMirror-focused`, no `data-placeholder` (§5.2). */
export const BODY_BLOCK = [
    'div.ProseMirror.ProseMirror-focused:not([data-placeholder])',
    'div.ProseMirror:not([data-placeholder])',
    'div.ProseMirror[contenteditable="true"]',
];
/** 文章's 摘要 (`textarea#js_description`, 0/120, 选填) and 作者 (`input#author`, 0/8, 原创-gated). */
export const DIGEST_INPUT = ['textarea#js_description', 'textarea.js_desc'];
export const AUTHOR_INPUT = ['input#author', 'input.js_author'];
/** The editor's own image input (§3: `accept="image/gif,image/jpeg,image/jpg,image/png,image/svg,image/webp"`). */
const IMAGE_FILE_INPUT = ['input[type="file"][accept*="image/"]', 'input[type="file"][accept*=".png"]'];

/**
 * `一键排版` and its measured UEditor menu (see applyLayout).
 *
 * Measured 2026-11-12 on the `appmsg_edit_v2` editor: the clickable node is the wrapper
 * (`div.ailayout-btn_wrp` inside `.edui-for-ailayout`); the visible text child
 * (`div.ailayout-btn_label`) has **width 0**, so Playwright refuses to click it and a selector list
 * that starts there can burn the whole step budget on an unclickable node.
 */
const LAYOUT_CONTROL = [
    'div.ailayout-btn_wrp',
    '.edui-for-ailayout',
    'button:has-text("一键排版")',
    'div.ailayout-btn_label',
];
/** The plugin's one-time explainer that swallows the first click until 我知道了 is dismissed. */
const LAYOUT_EDU_DISMISS = '.ailayout-edu_tips:visible button:has-text("我知道了")';
const LAYOUT_TARGET = [
    'div.edui-popup:visible .edui-pastecontainer > .edui-button > div.edui-default:nth-child(2)',
    'div[role="menuitem"]:has-text("匹配目标格式")',
    'li:has-text("匹配目标格式")',
];
/** November 2 live console: the layout control opens a full-page preview with this commit action. */
const LAYOUT_PREVIEW_APPLY = ['button:has-text("使用此排版")', 'a:has-text("使用此排版")', 'text=使用此排版'];
const LAYOUT_TARGET_MARKER = '__KK_WECHAT_LAYOUT_TARGET__';
const LAYOUT_SAVE_STATE_MARKER = '__KK_WECHAT_LAYOUT_SAVE_STATE__';
const LEGACY_EDITOR_READY_MARKER = '__KK_WECHAT_LEGACY_EDITOR_READY__';

/**
 * 封面 has NO file input (§5.2): the panel offers `修改` / `换一张` / `从正文选择`
 * (`a.js_selectCoverFromContent`) / `从图片库选择` (`a.js_imagedialog`) / 微信扫码上传 / AI 配图.
 * `从图片库选择` is the default because the daily flow uploads the episode cover there as the audio
 * material's cover, so the library holds exactly the image the operator wants (2026-10-10);
 * `从正文选择` remains selectable via `metadata.wechatmp.coverSource`.
 */
const COVER_PANEL_OPEN = [
    '.js_cover_btn_area:visible',
    'text=换一张',
    'text=修改',
    'a.js_selectCoverFromContent:visible',
];
const COVER_FROM_CONTENT = [
    '#js_cover_area a.js_selectCoverFromContent:visible',
    'a.js_selectCoverFromContent:visible',
];
const COVER_FROM_LIBRARY = ['#js_cover_area a.js_imagedialog:visible', 'a.js_imagedialog:visible'];
/** The library picker is two-stage: pick the image, then 下一步, then the dialog's 确认. */
const COVER_LIBRARY_NEXT = [
    '.weui-desktop-dialog:visible:has(h3:has-text("选择图片")) button:has-text("下一步")',
    'button:has-text("下一步")',
];
/**
 * The panel's own image list is NOT `<img>`-based (measured `panels: 5, imgs: 0`), so the item and
 * confirm selectors below are candidate shapes and **not** re-measured (§6 still lists the widget as
 * to do). A miss is recorded as a warning, never as a false cover claim.
 */
const COVER_CONFIRM = [
    '.weui-desktop-dialog:visible:has(h3:has-text("编辑封面")) button:text-is("确认")',
    '.weui-desktop-dialog:visible:has(h3:has-text("选择图片")) button:has-text("完成"):not(.weui-desktop-btn_disabled)',
    'button:has-text("确定")',
    'button:has-text("确认")',
    'button:has-text("完成")',
];

/** The controls that close whatever modal the cover step left open, most specific first. */
const DIALOG_DISMISS = [
    '.weui-desktop-dialog:visible button:has-text("取消")',
    '.weui-desktop-dialog__close',
    '.weui-desktop-dialog__wrp button:has-text("我知道了")',
    'button:has-text("我知道了")',
    'button:has-text("取消")',
];

/**
 * Close an open console dialog, best-effort. Measured 2026-10-12: `setCover` returned its warning
 * while the cover panel stayed open, and an open panel's footer (`div.weui-desktop-dialog__ft`)
 * covers the editor — 赞赏 / 原文链接 / 创作来源 / 音频 each click-timed out behind it and the final
 * `保存为草稿` was blocked for 30 s, so the run saved no draft at all. The same sweep shape the
 * settings rail already uses (`./enrich`): the dialog's own 取消, else Escape.
 */
async function dismissOpenDialog(page: WechatPage): Promise<void> {
    for (const selector of DIALOG_DISMISS) {
        const control = await tryFindSelector(page, [selector], 2_000);
        if (control === undefined) continue;
        try {
            await clickSelector(page, control, 2_000);
        } catch {
            // Gone between the probe and the click — nothing left to dismiss.
        }
        break;
    }
    await bestEffortPress(page, 'Escape');
}

/** The close controls a console modal exposes, most specific first (the audio picker shows no 取消).
 *  `.weui-desktop-dialog__close-btn` is the 0272-captured audio-dialog variant the bare `__close`
 *  probe missed. */
const DIALOG_CLOSE = [
    '.weui-desktop-dialog__wrp .weui-desktop-dialog__close',
    '.weui-desktop-dialog__close',
    '.weui-desktop-dialog__close-btn',
    '.weui-desktop-dialog__wrp button:has-text("取消")',
    'button:has-text("取消")',
    // 0423 R3: 内容结构检测 (the <pre>-overflow notice measured 2026-11-22) is a NOTICE dialog — it has
    // no 取消 and no close glyph, only its own acknowledgement labels, so the sweep above never reached
    // it and it went on covering the cover-panel opener. Listed AFTER the close/cancel controls so a
    // settings dialog still exits through its cancel, not through a confirm.
    '.weui-desktop-dialog__wrp button:has-text("我知道了")',
    'button:has-text("我知道了")',
    '.weui-desktop-dialog__wrp button:has-text("关闭")',
    '.weui-desktop-dialog__wrp button:has-text("确定")',
];

/**
 * Close every open console modal before a submit click. Measured 2026-10-12: the 插入音频 dialog
 * (`weui-desktop-dialog__wrp align_edge audio_dialog js_audio_music_dialog`) stayed open after its
 * own 上传音频 click timed out, its footer covered `保存为草稿` for 30 s, and the run saved no draft
 * at all. A failed enrichment is a warning by contract, never a gate — so nothing may outlive it.
 *
 * Returns `'residual'` when a dialog is still open — or its state is UNREADABLE — after all passes:
 * an unknown overlay must never read as cleaned up (task 0260 R3/AC5).
 */
export async function closeOpenDialogs(page: WechatPage): Promise<'closed' | 'residual'> {
    for (let pass = 0; pass < 3; pass += 1) {
        const state = await modalState(page);
        if (state === 'closed') return 'closed';
        for (const selector of DIALOG_CLOSE) {
            const control = await tryFindSelector(page, [selector], 1_500);
            if (control === undefined) continue;
            try {
                await clickSelector(page, control, 2_000);
            } catch {
                // Gone between the probe and the click.
            }
            break;
        }
        await bestEffortPress(page, 'Escape');
    }
    return (await modalState(page)) === 'closed' ? 'closed' : 'residual';
}

/** 视频's media modal (§5.2): tabs 素材库/视频号动态/视频链接 + 本地上传 + 确定/取消. */
const VIDEO_LOCAL_UPLOAD = ['text=本地上传', 'button:has-text("本地上传")'];
const VIDEO_FILE_INPUT = [
    'div.weui-desktop-dialog input[type="file"][accept*="video"]',
    'input[type="file"][accept*="video"]',
    'input[type="file"][accept*=".mp4"]',
    'div.weui-desktop-dialog input[type="file"]',
];
const VIDEO_CONFIRM = ['div.weui-desktop-dialog button:has-text("确定")', 'button:has-text("确定")'];

/** 播客's media modal (§5.2): 从素材库选择 + 搜索音频 + 上传音频 + 插入/取消. */
const PODCAST_UPLOAD = ['div.weui-desktop-dialog button:has-text("上传音频")', 'button:has-text("上传音频")'];
/** The library migrated its rows from `li.audio_item_wrp` to `div.audio_item_wrp` mid-run
 * (2026-11-06 measured): a `li`-only selector matched nothing and made the reuse path look empty.
 * The union covers both renders; clicking the LABEL inside is what toggles the row's checkbox. */
const PODCAST_ROW = (title: string): string =>
    `li.audio_item_wrp:has-text("${JSON.stringify(title).slice(1, -1)}"), div.audio_item_wrp:has-text("${JSON.stringify(title).slice(1, -1)}")`;
// 2026-11-06 measured: the upload dialog's audio input (`name=audio_id`) carries NO accept
// attribute, so every accept-qualified selector missed and the attach timed out. The generic
// dialog input[type=file] stay scoped from the editor: the editor's own image input lives
// outside `.weui-desktop-dialog`.
const PODCAST_AUDIO_INPUT = [
    'div.weui-desktop-dialog input.weui-desktop-upload-input',
    'div.weui-desktop-dialog input[name="audio_id"]',
    // Legacy accept-qualified fallbacks for older MP builds whose input carried an accept list.
    'div.weui-desktop-dialog input[type="file"][accept*="audio"]',
    'div.weui-desktop-dialog input[type="file"][accept*=".mp3"]',
];
const PODCAST_COVER_INPUT = [
    'input[type="file"][accept*="image/bmp"]',
    'div.weui-desktop-dialog input[type="file"][accept*="image/"]',
];
const PODCAST_TITLE_INPUT = '.weui-desktop-dialog .title_form_wrp input.weui-desktop-form__input';
const PODCAST_COVER_CHOOSER = '.weui-desktop-dialog:visible:has(h3:has-text("选择图片"))';
const PODCAST_INSERT = ['div.weui-desktop-dialog button:has-text("插入")', 'button:has-text("插入")'];

/** 音频 material dialog: the toolbar menu opens it, then the 素材库 list or the upload form. */
const AUDIO_MENU = 'li.js_insertaudio';
/** The toolbar dropdown that reveals the 音频 menu item (measured 2026-10-13): the item lives in a
 *  `display:none` menu under `#audio_music_plugin_btn` until that trigger is clicked. */
const AUDIO_TOOLBAR_TRIGGER = '#audio_music_plugin_btn';
const AUDIO_DIALOG = '.audio_dialog';
/** The 素材库 rows stream in after the dialog opens, so the dedupe probe retries while they load. */
const AUDIO_DIALOG_TIMEOUT_MS = 15_000;
const AUDIO_ROW_RETRIES = 2;
const AUDIO_ROW_SETTLE_MS = 1_200;
/**
 * The upload form (operator walk 2026-10-10: `上传音频` → file → `上传封面` → file → title → agree →
 * `保存`).
 *
 * Dialog-scoped on purpose (2026-12-08): a bare `text=上传音频` is a page-wide substring match, and that
 * day's episode body said “可以上传音频” — `.first()` resolved to body text under the modal overlay,
 * the click was intercepted, and the draft lost both its audio and its cover. The upload form lives
 * inside the audio dialog, so the file inputs below stay scoped to it too.
 */
const UPLOAD_AUDIO = ['.audio_dialog button:has-text("上传音频")', '.audio_dialog >> text=上传音频'];
const AUDIO_UPLOAD_INPUT = [
    '.weui-desktop-dialog input[type="file"][accept*="audio"]',
    '.weui-desktop-dialog input[type="file"][accept*=".mp3"]',
    '.audio_dialog input[type="file"][accept*="audio"]',
    'input[type="file"][accept*=".mp3"]',
    // 2026-10-21 measured: this build's upload form exposes a plain `input[type=file]` with NO accept
    // attribute, so every accept-qualified candidate above missed and the run reported `音频: no audio
    // file input appeared` — which costs the draft its audio player, the audio material's cover, and
    // the library cover the 封面 step reuses. Dialog-scoped on purpose: the editor's own image input
    // lives outside `.weui-desktop-dialog`, so it can never be the winner here.
    '.weui-desktop-dialog input[type="file"]:not([accept*="image"])',
    '.audio_dialog input[type="file"]:not([accept*="image"])',
];
const UPLOAD_COVER = [
    // Measured live on the shared audio upload form (same control the 播客 flow walks): the cover
    // trigger is the styled `.upload_cover_text` inside `.select_audio_cover`, not a <button>.
    '.select_audio_cover .upload_cover_text',
    '.audio-upload-dialog .select_audio_cover .upload_cover_text',
    '.weui-desktop-dialog button:has-text("上传封面")',
    '.weui-desktop-dialog >> text=上传封面',
];
const AUDIO_COVER_INPUT = [
    // The proven chooser input the 播客 audio flow uses: the MP build lists image/bmp first, and
    // some builds' accept token does not contain a slash-terminated `image/` prefix match.
    'input[type="file"][accept*="image/bmp"]',
    '.weui-desktop-dialog input[type="file"][accept*="image/"]',
    '.audio_dialog input[type="file"][accept*="image/"]',
    'input[type="file"][accept*=".png"]',
    // 2026-10-21 measured: the upload form's cover input carries `image/bmp, image/png, image/jpeg,
    // image/jpg, image/gif, image/webp` — space-separated MIME names WITHOUT a slash-terminated
    // `image/` prefix match (`accept*="image/"` misses `image/bmp`), so the cover upload silently
    // skipped on every run and the draft shipped with no cover.
    '.weui-desktop-dialog input[type="file"][accept*="image"]',
    '.audio_dialog input[type="file"][accept*="image"]',
    // The image chooser portals this input outside its dialog; the toolbar input excludes BMP.
    'input[type="file"][accept*="image/bmp"]',
];
const AUDIO_TITLE_INPUT = [
    '.audio-upload-dialog .title_form_wrp input.weui-desktop-form__input',
    '.audio-upload-dialog input[placeholder*="标题"]',
    '.weui-desktop-dialog input[placeholder*="标题"]',
    '.audio_dialog input[placeholder*="标题"]',
    '.audio_dialog input.frm_input',
];
const UPLOAD_SAVE = ['.audio-upload-dialog button:text-is("保存")', '.weui-desktop-dialog button:text-is("保存")'];

/** The recorded save control. `发表` is never clicked on a draft run (ADR-022/ADR-026). */
const SAVE_DRAFT = ['button:has-text("保存为草稿")', 'text=保存为草稿'];
const PUBLISH_SEND = ['button.mass_send', '.mass_send', 'button:has-text("发表")'];
/** Live 2026-11-02 mass-send dialog: the final action is the green 发表 button, not 确定. */
const PUBLISH_DIALOG = ['div.weui-desktop-dialog:visible:has(h3.weui-desktop-dialog__title:text-is("发表"))'];
const PUBLISH_NOTIFY_TOGGLE = [
    'div.weui-desktop-dialog:visible:has(h3.weui-desktop-dialog__title:text-is("发表")) .mass_send__notify .weui-desktop-switch__input:visible',
];
const PUBLISH_NOTIFY_STATE_SCRIPT = `(() => {
    const dialog = [...document.querySelectorAll('.weui-desktop-dialog')].find((candidate) => {
        const title = candidate.querySelector('h3.weui-desktop-dialog__title')?.textContent?.trim();
        const rect = candidate.getBoundingClientRect();
        return title === '发表' && rect.width > 0 && rect.height > 0;
    });
    const input = dialog?.querySelector('.mass_send__notify input.weui-desktop-switch__input');
    return input instanceof HTMLInputElement ? input.checked : null;
})()`;
const PUBLISH_FINAL = [
    'div.weui-desktop-dialog:visible:has(h3.weui-desktop-dialog__title:text-is("发表")) .mass-send__footer button.weui-desktop-btn_primary:text-is("发表")',
];
/** Known pre-confirmation stale-version dialog action; it is never a generic retry control. */
const PUBLISH_VIEW_LATEST = [
    'div.version_fail_dialog:visible a.btn_primary.js_btn:text-is("查看新草稿"):visible',
    'div.weui-desktop-dialog:visible button:text-is("查看新草稿")',
    'div.weui-desktop-dialog:visible a:text-is("查看新草稿")',
    'div.weui-desktop-dialog:visible [role="button"]:text-is("查看新草稿")',
    'div.weui-desktop-dialog:visible button:has-text("查看新草稿")',
];
const PUBLISH_SUCCESS = ['发表成功', '已发表'];
const PUBLIC_SAVE_REFUSAL = ['当前编辑的草稿不是最新版本'];
const PUBLIC_SAVE_REFUSAL_CONTAINERS = [
    ...DEFAULT_SIGNAL_CONTAINERS,
    'div.version_fail_dialog:visible',
    'div.weui-desktop-dialog:visible',
];

async function readStaleVersionRefusal(page: Page): Promise<string | null> {
    return readScopedSignal(page, PUBLIC_SAVE_REFUSAL, PUBLIC_SAVE_REFUSAL_CONTAINERS);
}
/**
 * The platform's own refusal/hint lines (§5, §5.3) — relayed as the Result's actionable message
 * instead of a generic failure. `系统繁忙，请稍后再试` is deliberately absent: it appears routinely
 * and is NOT a failure indicator (§5.1).
 */
const PLATFORM_REFUSAL = [
    '内容不完整，无法发表',
    '请补充封面图',
    '必须插入一张图片',
    '未设置头像和名称',
    '公众号尚未实名',
    '当前编辑的草稿不是最新版本',
];

/** The 草稿箱 row's own update label (§5.1: `kk-discovery-文章 请忽略 … 更新于 13:12`). */
const DRAFT_STAMP = '更新于';

/** A confirm dialog the platform itself raises mounts immediately; it must not cost a step timeout. */
const CONFIRM_TIMEOUT_MS = 5_000;
/** Page-side scan for a console link carrying the session token (`token=<N>`, §1). */
const TOKEN_LINK_SCRIPT = `(() => {
    const link = [...document.querySelectorAll('a[href*="token="]')]
        .map((a) => a.href)
        .find((href) => /[?&]token=\\d+/.test(href));
    return link ? (new URL(link).searchParams.get('token') ?? '') : '';
})()`;

/** Everything the flows need besides the validated mode input. */
export interface ModeRunDeps {
    /** The console home (entry page): the creation menu and the 草稿箱 signal live here. */
    entry: WechatPage;
    /** Every page the context holds — the editor is the NEWEST one (discovery §1). */
    pages: () => WechatPage[];
    /** Opens an extra tab for the token-derived editor route, so the home stays readable. */
    newPage: () => Promise<WechatPage>;
    content: Content;
    publishStatus: 'draft' | 'public';
    profileDir: string;
    driver: string;
    stepTimeoutMs: number;
    /** Re-poll interval for the observed-signal waits — injectable so tests need no real-time waiting. */
    pollMs: number;
    /** Settle before the save click. */
    submitSettleMs: number;
    /** How long the observed draft signal is waited for after a save click. */
    draftTimeoutMs: number;
    submitAttempts: number;
    /** 草稿箱 evidence captured before the editor opened (MP auto-saves, so a row can pre-exist). */
    draftBaseline: DraftBaseline;
}

/** The 草稿箱 stamp observed before the editor opened — the freshness baseline of the signal. */
export interface DraftBaseline {
    stamp: string | null;
}

export interface ModeEntry {
    /** The page every editor step acts on: the tab the creation click opened, or the route tab. */
    editor: WechatPage;
    /** Which verified entry path was used. */
    path: 'menu' | 'route';
    /** The `createType` the editor URL reported, or null when the URL did not carry it. */
    createType: number | null;
}

function fail(error: string): Result {
    return ResultSchema.parse({ ok: false, target: TARGET, error: sanitizeSessionEvidence(error) });
}

/**
 * A failure that left no content behind on the channel (nothing was inserted or saved), so a bounded
 * retry — not an operator — is the right next step. See `itcDelivery` in `apps/cli/src/itc-publish.ts`.
 */
export function failNoEffect(error: string): Result {
    return ResultSchema.parse({
        ok: false,
        target: TARGET,
        error: sanitizeSessionEvidence(error),
        metadata: { itcDelivery: { schemaVersion: 1, effect: 'none' } },
    });
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function titleOf(content: Content): string {
    return (content.title ?? '').trim();
}

export function bodyOf(content: Content): string {
    return content.body ?? '';
}

/**
 * The shared helpers are declared against Playwright's `Page`, while the flows drive the structural
 * `WechatPage` seam (which is what lets the offline tests script the console). Every member those
 * helpers touch — `locator`, `evaluate`, `setInputFiles` — is implemented by `wrapPlaywrightPage`,
 * so this is a type-level bridge over the same object, not a second page.
 */
function asPlaywrightPage(page: WechatPage): Page {
    return page as unknown as Page;
}

/**
 * The 草稿箱 row's scope for one title.
 *
 * The walk recorded the row's TEXT (`… 更新于 13:12`), not its class, so the containers are the
 * platform's own draft/appmsg naming (its editor routes are `appmsg*`) plus the row's title text —
 * a candidate list keyed to this run's title, never the document at large, where the article the
 * flow just pasted would satisfy the probe (ADR-029 mandatory rail).
 */
export function draftRowContainers(title: string): string[] {
    const keyed = title.length > 0 ? `:has-text(${JSON.stringify(title)})` : '';
    // Kept narrow: a broad list (`li` / `[class*="list" i]` / media wrappers) made the per-poll
    // `:has-text` probe slow enough on the real list to look like a hang, and it still missed the row —
    // the draft rows appear to live inside an iframe on the list route (2026-10-05).
    // `.weui-desktop-card` is the real row: live 2026-10-05 the 近期草稿 card on the console home is
    // `div.weui-desktop-card.weui-desktop-publish` under `div.publish_card_container`, and it carries
    // both the title and the `更新于` stamp. Kept narrow — a broad list (`li` / `[class*="list" i]`)
    // made the per-poll `:has-text` probe slow enough on the real page to look like a hang.
    return [
        `.weui-desktop-card${keyed}`,
        `.publish_card_container${keyed}`,
        `[class*="draft" i]${keyed}`,
        `[class*="appmsg" i]${keyed}`,
        `.weui-desktop-dialog${keyed}`,
    ];
}

/**
 * The console home route — which is where the 草稿箱 rows actually are.
 *
 * Live 2026-10-05 (authenticated probe): the home page (`t=home/index`) carries the draft cards with
 * their `更新于` stamps, while `t=media/appmsg_list&action=list_card` — the route the 草稿箱 entry
 * links to — renders **no** draft rows at all, and every page is a single frame (no iframes).
 * Navigating to the appmsg route was therefore the bug that produced `before=none, after=none`.
 */
const draftBoxUrl = (token: string): string =>
    `https://mp.weixin.qq.com/cgi-bin/home?t=home/index&lang=zh_CN&token=${encodeURIComponent(token)}`;

/**
 * Land on the console home and wait (bounded) for its 近期草稿 cards to render.
 *
 * The cards stream in after the navigation, so a fixed sleep can read too early — that is the other
 * half of the observed `before=none, after=none` miss. It navigates instead of clicking the nav entry:
 * a click can open a new tab and never settle, which hung a run for 7 min with no output (no step
 * timeout fires for that), while a bounded `goto` always returns or throws. Best-effort — a failure
 * leaves the read to the probe loop, which reports an honest `ok:false` rather than a fabricated one.
 */
export async function openDraftBox(
    page: WechatPage,
    title: string,
    timeoutMs: number,
    pollMs: number,
): Promise<boolean> {
    try {
        const token = await resolveConsoleToken(page);
        if (token === undefined) return false;
        await page.goto(draftBoxUrl(token), { timeout: timeoutMs });
        const ready = await expectOutcome(
            async () => {
                // Container-qualified and title-keyed exactly like the read — a bare `:text(更新于)` probe
                // would be satisfied by the pasted article body (the scoping test enforces this), and a
                // fixed sleep can read before the cards stream in, which is the other half of the miss.
                for (const container of draftRowContainers(title)) {
                    const selector = `${container} :text("${DRAFT_STAMP}")`;
                    if ((await page.locator(selector).count()) > 0) return selector;
                }
                return null;
            },
            {
                timeoutMs,
                label: `草稿箱 cards on the console home (:text("${DRAFT_STAMP}") inside the row containers)`,
                pollMs,
            },
        );
        return ready.ok;
    } catch {
        return false;
    }
}

/**
 * The 草稿箱 row's `更新于` stamp for one title, read through `readScopedSignal` so it can only come
 * from a 草稿箱 container — never from the editor body this flow just typed into.
 */
/**
 * A bounded frame inventory for the 草稿箱 failure message.
 *
 * Live 2026-10-05 the row demonstrably existed and the list route was reached, yet the main frame read
 * empty and no selector change helped. So report the frames that were actually there (and how many
 * `更新于` stamps each held) instead of guessing again. The fakes expose no `frames()`; they get ''.
 */
async function describeFrames(page: WechatPage, limit: number): Promise<string> {
    const frames = typeof page.frames === 'function' ? page.frames() : [];
    const parts: string[] = [];
    for (const frame of frames.slice(0, limit)) {
        const stamped = await frame
            .locator(`:text("${DRAFT_STAMP}")`)
            .count()
            .catch(() => -1);
        parts.push(`${frame.url().slice(0, 60)}:${stamped}`);
    }
    return parts.join(' | ');
}

export async function readDraftStamp(page: WechatPage, title: string): Promise<string | null> {
    return readScopedSignal(asPlaywrightPage(page), [DRAFT_STAMP], draftRowContainers(title));
}

/** 草稿箱 evidence captured before the editor is entered (MP auto-saves continuously, §5.1). */
export async function readDraftBaseline(page: WechatPage, title: string): Promise<DraftBaseline> {
    return { stamp: await readDraftStamp(page, title) };
}

/** The session token: the console URL first, then a console link on the page (§1). */
async function resolveConsoleToken(page: WechatPage): Promise<string | undefined> {
    const fromUrl = readConsoleToken(page.url());
    if (fromUrl !== undefined) return fromUrl;
    const fromLink = String(await page.evaluate(TOKEN_LINK_SCRIPT)).trim();
    return fromLink.length > 0 ? fromLink : undefined;
}

/** The creation-menu item carrying this mode's label. */
function creationItemSelectors(operation: WechatmpOperation): string[] {
    return [
        `${CREATION_MENU_ITEM}:has-text("${operation}")`,
        `${CREATION_MENU_ITEM} .new-creation__menu-title:has-text("${operation}")`,
    ];
}

/**
 * Enter the mode through the console's own 新的创作 menu — the path the walk used, which opens the
 * editor in a NEW TAB (§1). Returns `undefined` when the menu offers no item for the mode, or opens
 * no tab, so the caller can fall back to the token-derived route.
 */
async function enterViaMenu(deps: ModeRunDeps, operation: WechatmpOperation): Promise<WechatPage | undefined> {
    const selectors = creationItemSelectors(operation);
    let item = await tryFindSelector(deps.entry, selectors, Math.min(deps.stepTimeoutMs, 5_000));
    if (item === undefined) {
        // The menu renders closed until the console's own 新的创作 control opens it (§1).
        const opener = await tryFindSelector(deps.entry, CREATION_MENU_OPEN, deps.stepTimeoutMs);
        if (opener === undefined) return undefined;
        await clickSelector(deps.entry, opener, deps.stepTimeoutMs);
        item = await tryFindSelector(deps.entry, selectors, deps.stepTimeoutMs);
        if (item === undefined) return undefined;
    }
    const before = deps.pages().length;
    await clickSelector(deps.entry, item, deps.stepTimeoutMs);
    return followNewPage(deps.pages, before, deps.stepTimeoutMs);
}

/**
 * Refuse to type into the wrong editor: every mode's route carries `createType=<N>` (§2), so an
 * observed mismatch fails loud. A route that carries no `createType` at all (the platform rewrote it)
 * is recorded as unverified rather than guessed at.
 */
function assertEditorMode(editor: WechatPage, operation: WechatmpOperation, path: 'menu' | 'route'): ModeEntry {
    const expected = CREATE_TYPES[operation];
    const createType = readCreateType(editor.url());
    if (createType !== undefined && createType !== expected) {
        throw new Error(
            `mode entry: the editor landed on createType=${createType} but ${operation} is createType=${expected} — refusing to type into another mode's editor (${editor.url()})`,
        );
    }
    return { editor, path, createType: createType ?? null };
}

/**
 * Enter one mode. Primary path: the console's own creation menu, following the tab it opens. When
 * that menu offers no item (drift, or an account type that hides it), the flow derives the editor
 * route from the console's session token and deep-links it — the route template is verified for all
 * four types (§2), while a *stored* editor URL is not reusable (§1/W2).
 */
export async function enterMode(deps: ModeRunDeps, operation: WechatmpOperation): Promise<ModeEntry> {
    const viaMenu = await enterViaMenu(deps, operation);
    if (viaMenu !== undefined) return assertEditorMode(viaMenu, operation, 'menu');

    const token = await resolveConsoleToken(deps.entry);
    if (token === undefined) {
        throw new Error(
            `mode entry: the console offers no '${operation}' creation item and carries no session token to derive its route — is the console logged in? (${deps.entry.url()})`,
        );
    }
    const editor = await deps.newPage();
    await editor.goto(editorUrl(operation, token), { timeout: deps.stepTimeoutMs });
    return assertEditorMode(editor, operation, 'route');
}

/**
 * Attach the body images through the editor's own image input, in payload order in ONE call.
 * The FIRST attached image is the one the cover panel's 默认首图为封面 rule turns into the cover
 * (§5.2), which is why `metadata.wechatmp.coverPath` is ordered first (`./modes`).
 */
export async function attachImages(page: WechatPage, images: string[], deps: ModeRunDeps): Promise<void> {
    const selector = await findAttachedSelector(page, IMAGE_FILE_INPUT, 'image file input', deps.stepTimeoutMs);
    await page.setInputFiles(selector, images);
    if (images.length === 0) return;
    // A paste can leave the article-preview / 内容结构检测 modal over the body; clear it before the
    // body selector and image count are read.
    await closeOpenDialogs(page);
    // The file input resolves before the console has inserted the upload into ProseMirror (measured
    // 2026-11-23: ~520 ms). Opening 从正文选择 in that window leaves a permanently empty picker and an
    // incomplete draft. Wait for the body images before the cover step; never guess a cover from an
    // empty picker. A failed upload therefore stops before 保存为草稿 instead of being certified later.
    const bodySelector = await findSelector(page, BODY_BLOCK, 'article body', deps.stepTimeoutMs);
    // An <img> appears with a data: URL long before the upload completes; autosave then fails with
    // 图片未上传完成 (measured 2026-11-23: the remote mmbiz asset arrived at ~30s). Count only remote
    // assets, and allow for that upload window instead of the old 15s element-presence wait.
    const countScript = `/* __KK_WECHAT_BODY_IMAGE_COUNT__ */ [...document.querySelectorAll(${JSON.stringify(`${bodySelector} img`)})].filter((img) => /^https?:/.test(img.currentSrc || img.src)).length`;
    const uploadTimeoutMs = Math.min(Math.max(deps.stepTimeoutMs, 45_000), 60_000);
    const landed = await waitUntil(
        async () => Number(await page.evaluate(countScript).catch(() => 0)) >= images.length,
        uploadTimeoutMs,
        250,
    );
    if (!landed) {
        throw new Error(
            `article images: ${images.length} upload(s) did not finish in ${bodySelector} within ${uploadTimeoutMs}ms — refusing to continue with an incomplete draft`,
        );
    }
}

/**
 * Set the title through the ProseMirror block and verify the form mirror.
 *
 * Trap measured in §5.2: filling `textarea#title` alone saves a draft with an EMPTY title — the
 * block is the input and the textarea a hidden mirror. So the flow types into the block, then reads
 * the mirror back: a readable mirror that disagrees is the trap firing, and it fails loud instead of
 * letting an untitled draft through.
 */
export async function typeTitle(
    page: WechatPage,
    deps: ModeRunDeps,
): Promise<'absent' | 'mirror-agreed' | 'mirror-unread'> {
    const title = titleOf(deps.content);
    if (title.length === 0) return 'absent';
    const selector = await findSelector(page, TITLE_BLOCK, 'title block', deps.stepTimeoutMs);
    const block = page.locator(selector).first();
    await block.click({ timeout: deps.stepTimeoutMs });
    // Type rather than fill: a synthetic value set does not register in ProseMirror.
    if (typeof block.type === 'function') await block.type(title, { delay: 5 });
    else await block.fill(title);

    const mirror = await readTitleMirror(page);
    if (mirror.observed && mirror.value !== title) {
        throw new Error(
            `title: the title block holds '${title}' but its form mirror textarea#title reads '${mirror.value}' — the mirror is what a save submits, so the draft would be saved without the title (discovery §5.2 trap 1)`,
        );
    }
    return mirror.observed ? 'mirror-agreed' : 'mirror-unread';
}

/** The hidden form mirror's value; `observed: false` when the console does not expose one. */
export async function readTitleMirror(page: WechatPage): Promise<{ observed: boolean; value: string }> {
    const found = await trySelectors(page, TITLE_MIRROR, { visible: false });
    if (!found.found || !found.selector) return { observed: false, value: '' };
    const locator = page.locator(found.selector).first();
    if (typeof locator.inputValue !== 'function') return { observed: false, value: '' };
    try {
        return { observed: true, value: await locator.inputValue() };
    } catch {
        return { observed: false, value: '' };
    }
}

/**
 * 0426 R2 — the inline figures this payload pins (variant materialization), validated against the
 * files on disk. An id, path, hash or caption that disagrees with what the review froze is a refusal,
 * never a silent drop: a body marker without a verified image is exactly the corruption this guards.
 */
export interface InlineFigure {
    id: string;
    path: string;
    sha256: string;
    altText: string;
    caption: string;
}

/** `metadata.wechatmp.inlineFigures` of a Content, or [] when the article carries none (0426 R2). */
export async function inlineFiguresOf(content: Content): Promise<InlineFigure[]> {
    const raw = (content.metadata as { wechatmp?: { inlineFigures?: unknown } } | undefined)?.wechatmp?.inlineFigures;
    if (raw === undefined) return [];
    if (!Array.isArray(raw) || raw.length === 0) return [];
    const figures: InlineFigure[] = [];
    for (const [index, entry] of raw.entries()) {
        const figure = (entry ?? {}) as Record<string, unknown>;
        const id = `figure-${index + 1}`;
        for (const field of ['id', 'path', 'sha256', 'altText', 'caption'] as const) {
            if (typeof figure[field] !== 'string' || String(figure[field]).trim() === '') {
                throw new Error(
                    `inline figures: ${id} metadata has no ${field} — refusing to place an unverified figure`,
                );
            }
        }
        if (figure.id !== id) {
            throw new Error(
                `inline figures: expected id '${id}' at position ${index + 1}, found '${String(figure.id)}' — figure order is the body order`,
            );
        }
        const path = String(figure.path);
        const expected = String(figure.sha256);
        // The plugin's own image reader: extension, readability, nonempty and the size bound are all
        // proved before a hash is compared (and it keeps this module off `node:fs`).
        let actual: string;
        try {
            actual = createHash('sha256')
                .update((await readLocalImageBytes(path)).bytes)
                .digest('hex');
        } catch {
            throw new Error(
                `inline figures: ${id} image is unreadable at ${path} — refusing to publish a missing figure`,
            );
        }
        if (actual !== expected) {
            throw new Error(
                `inline figures: ${id} image bytes changed since the review (${path}) — re-render before publishing`,
            );
        }
        figures.push({
            id,
            path,
            sha256: expected,
            altText: String(figure.altText),
            caption: String(figure.caption),
        });
    }
    return figures;
}

/**
 * 0426 R2 — every pinned figure must be referenced exactly once by the body, in figure order, and no
 * body marker may be unresolvable. A marker with no metadata would otherwise paste as literal text.
 */
export function assertInlineFigureMarkers(body: string, figures: readonly InlineFigure[]): void {
    const found = [...body.matchAll(/!\[[^\]]*\]\(kk-inline:([^)]+)\)/g)].map((match) => String(match[1]));
    const expected = figures.map((figure) => figure.id);
    if (found.length !== expected.length) {
        throw new Error(
            `inline figures: the body carries ${found.length} figure marker(s) but the payload pins ${expected.length} — refusing to save a body whose figures cannot all resolve`,
        );
    }
    for (const [index, id] of expected.entries()) {
        if (found[index] !== id) {
            throw new Error(
                `inline figures: marker ${index + 1} in the body is '${String(found[index])}' but figure ${index + 1} is '${id}' — figure order must follow the body`,
            );
        }
    }
}

/** Escape a caption/alt string for the rich-HTML rail. */
function escapeFigureText(value: string): string {
    return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

/**
 * 0426 R2 — the body HTML the editor inserts: each marker becomes the uploaded image (its CDN URL,
 * escaped alt) plus a caption paragraph, in place. `srcs` are the platform-assigned URLs, one per
 * figure and in order — captured from the upload before the body is inserted, because the editor
 * assigns them and the body insert replaces the document.
 */
export function withInlineFigureHtml(body: string, figures: readonly InlineFigure[], srcs: readonly string[]): string {
    if (srcs.length !== figures.length) {
        throw new Error(
            `inline figures: ${figures.length} figure(s) need ${figures.length} uploaded URL(s), got ${srcs.length} — refusing to insert a body with a misplaced figure`,
        );
    }
    let out = body;
    for (const [index, figure] of figures.entries()) {
        const marker = new RegExp(`!\\[[^\\]]*\\]\\(kk-inline:${figure.id}\\)`);
        if (!marker.test(out)) {
            throw new Error(`inline figures: ${figure.id} marker is missing from the body — refusing to insert`);
        }
        const src = String(srcs[index]);
        const html = `<img src="${escapeFigureText(src)}" alt="${escapeFigureText(figure.altText)}" data-kk-figure="${figure.id}"><p>${escapeFigureText(figure.caption)}</p>`;
        out = out.replace(marker, () => html);
    }
    return out;
}

/**
 * The uploaded body images' `src`, in DOM order (0426 R2). The editor assigns the CDN URL when the
 * file input uploads, so this is the only place those URLs exist before the body is inserted.
 */
export async function bodyImageSrcs(page: WechatPage, selectors: readonly string[]): Promise<string[]> {
    const script = `(() => {
        const el = ${JSON.stringify(selectors)}.map((s) => document.querySelector(s)).find(Boolean);
        if (!el) return [];
        return Array.from(el.querySelectorAll('img')).map((img) => img.getAttribute('src') || '').filter(Boolean);
    })()`;
    const raw = await page.evaluate(script).catch(() => []);
    return Array.isArray(raw) ? raw.map((value) => String(value)) : [];
}

/**
 * 0426 R2 — wait, bounded, for the editor to finish uploading the figure files and hand back their
 * URLs. The read is the DOM's own `img[src]` list, so it observes what the platform assigned rather
 * than what we hoped it would.
 */
export async function waitForInlineFigureSrcs(page: WechatPage, count: number, deps: ModeRunDeps): Promise<string[]> {
    const deadline = Date.now() + deps.stepTimeoutMs;
    let srcs: string[] = [];
    while (Date.now() < deadline) {
        // ProseMirror inserts a `data:` placeholder immediately and swaps in the mmbiz URL only
        // when the upload finishes (measured 2026-11-23). Counting placeholders made the second
        // image's wait resolve before its upload landed, so the CDN check refused a good upload.
        srcs = (await bodyImageSrcs(page, BODY_BLOCK)).filter((src) => /^https?:\/\//i.test(src));
        if (srcs.length >= count) return srcs.slice(-count);
        await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error(
        `inline figures: the editor uploaded ${srcs.length} of ${count} figure image(s) before the timeout — refusing to insert a body with a missing figure`,
    );
}

/**
 * 0426 R2 — verify the editor DOM holds the figures the payload pinned, in order, each with its alt
 * text, caption and image URL. A text-only body, an appended-at-end figure or a swapped URL is a
 * failed publish for an illustrated payload, never a warning.
 */
export async function verifyInlineFigureDom(
    page: WechatPage,
    selectors: readonly string[],
    figures: readonly InlineFigure[],
    srcs: readonly string[],
): Promise<void> {
    const script = `(() => {
        const el = ${JSON.stringify(selectors)}.map((s) => document.querySelector(s)).find(Boolean);
        if (!el) return [];
        return Array.from(el.querySelectorAll('img[data-kk-figure]')).map((img) => ({
            id: img.getAttribute('data-kk-figure') || '',
            src: img.getAttribute('src') || '',
            alt: img.getAttribute('alt') || '',
            caption: (img.nextElementSibling && img.nextElementSibling.textContent) || '',
        }));
    })()`;
    const observed = (await page.evaluate(script).catch(() => [])) as
        | { id: string; src: string; alt: string; caption: string }[]
        | string;
    if (!Array.isArray(observed) || observed.length !== figures.length) {
        throw new Error(
            `inline figures: the editor holds ${Array.isArray(observed) ? observed.length : 'no'} figure node(s) but the payload pins ${figures.length} — refusing to save (a text-only or appended-at-end result is not an illustrated article)`,
        );
    }
    for (const [index, figure] of figures.entries()) {
        const seen = observed[index] as { id: string; src: string; alt: string; caption: string } | undefined;
        if (seen === undefined || seen.id !== figure.id) {
            throw new Error(
                `inline figures: editor position ${index + 1} holds '${String(seen?.id)}', expected '${figure.id}'`,
            );
        }
        if (seen.src !== String(srcs[index])) {
            throw new Error(`inline figures: ${figure.id} shows '${seen.src}', expected '${String(srcs[index])}'`);
        }
        if (seen.alt !== figure.altText) {
            throw new Error(`inline figures: ${figure.id} alt text reads '${seen.alt}', expected '${figure.altText}'`);
        }
        if (seen.caption.trim() !== figure.caption.trim()) {
            throw new Error(
                `inline figures: ${figure.id} caption reads '${seen.caption.trim()}', expected '${figure.caption}'`,
            );
        }
    }
}

/**
 * Insert the markdown-derived body into the main-frame ProseMirror editor through the shared paste
 * helper (ADR-029 rail). The retired iframe UEditor and its `setInnerHtml` were the drift this
 * replaces (W1): the body only registers on a real paste, which is what `pasteHtml` sends.
 *
 * Exported for the 0423 R1 fallback fixtures, which drive it against a real Chromium page.
 */
export async function insertBody(page: WechatPage, deps: ModeRunDeps, selectors: string[] = BODY_BLOCK): Promise<void> {
    const body = bodyOf(deps.content);
    if (body.trim().length === 0) return;
    await insertHtmlBody(page, body, markdownToWechatHtml(body), deps, selectors);
}

/**
 * Insert already-rendered rich HTML for `body` (0426 R2 supplies a body whose figure markers are
 * already the uploaded images). Same rail and same fallbacks as `insertBody` — the only difference is
 * who rendered the HTML.
 */
export async function insertHtmlBody(
    page: WechatPage,
    body: string,
    html: string,
    deps: ModeRunDeps,
    selectors: string[] = BODY_BLOCK,
): Promise<void> {
    const selector = await findSelector(page, selectors, 'article body', deps.stepTimeoutMs);

    // The historical path: a synthetic ClipboardEvent carrying rich HTML. WeChat MP's ProseMirror
    // paste handler commits asynchronously (~100-500ms), so poll `bodyLength` briefly before
    // falling back — a single immediate read sees 0 and falls through to `execCommand('insertHTML')`,
    // which wraps the HTML into an unformatted `<section>` before the async paste lands (duplicate
    // unformatted + formatted body).
    try {
        await pasteHtml(asPlaywrightPage(page), selector, html, { timeoutMs: Math.min(deps.stepTimeoutMs, 10_000) });
        const pasted = await waitUntil(
            async () => (await bodyLength(page, selector)) > 0,
            Math.min(deps.stepTimeoutMs, 1_500),
            100,
        );
        if (pasted) {
            const hasBlocks = /<(h[1-6]|p|ul|ol|pre)\b/i.test(html);
            const blockCount = hasBlocks ? await bodyBlockCount(page, selector) : 1;
            if (blockCount > 0) return;
        }
    } catch {
        // fall through to the real-editing-command path
    }

    // This build answers a paste with its own modal (`article-preview` inside `#js_vue_dialog`,
    // measured 2026-11-12) that covers the body block, so clear it before the fallback click.
    await closeOpenDialogs(page);
    await clickSelector(page, selector, deps.stepTimeoutMs);
    await page.evaluate(clearBodyScript(selector)).catch(() => undefined);
    const inserted = await page.evaluate(insertHtmlScript(selector, html)).catch(() => 'failed');
    if (String(inserted) === 'true' && (await bodyLength(page, selector)) > 0) return;
    await page.evaluate(clearBodyScript(selector)).catch(() => undefined);
    await page.evaluate(insertTextScript(selector, body)).catch(() => 'failed');
    if ((await bodyLength(page, selector)) > 0) return;
    throw new Error(`article body: ${selector} stayed empty after paste, insertHTML and insertText`);
}

async function bodyBlockCount(page: WechatPage, selector: string): Promise<number> {
    const script = `(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        return el ? el.querySelectorAll('h1,h2,h3,h4,h5,h6,p,ul,ol,pre').length : 0;
    })()`;
    return Number(await page.evaluate(script).catch(() => 0));
}

export function clearBodyScript(selector: string): string {
    return `(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return;
        el.focus();
        try {
            const sel = window.getSelection();
            if (sel) {
                const range = document.createRange();
                range.selectNodeContents(el);
                sel.removeAllRanges();
                sel.addRange(range);
            }
            document.execCommand('selectAll', false);
            document.execCommand('delete', false);
        } catch {}
    })()`;
}

/**
 * Visible character count of an editor block, ignoring ProseMirror's placeholder widget.
 *
 * The widget is real DOM text (`从这里开始写正文`), so a plain `textContent` read reports a filled
 * editor for an empty one — the false positive that let `pasteHtml` "succeed" on a build where the
 * paste never landed (measured 2026-11-12).
 */
export async function bodyLength(page: WechatPage, selector: string): Promise<number> {
    const script = `(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return 0;
        const clone = el.cloneNode(true);
        for (const placeholder of clone.querySelectorAll('.editor_content_placeholder, .ProseMirror-widget')) {
            placeholder.remove();
        }
        return (clone.textContent || '').trim().length;
    })()`;
    return Number(await page.evaluate(script).catch(() => 0));
}

export function insertHtmlScript(selector: string, html: string): string {
    return `(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return 'missing';
        el.focus();
        const sel = window.getSelection();
        if (sel) {
            const range = document.createRange();
            range.selectNodeContents(el);
            sel.removeAllRanges();
            sel.addRange(range);
        }
        return String(document.execCommand('insertHTML', false, ${JSON.stringify(html)}));
    })()`;
}

export function insertTextScript(selector: string, text: string): string {
    return `(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return 'missing';
        el.focus();
        return String(document.execCommand('insertText', false, ${JSON.stringify(text)}));
    })()`;
}

/** 播客 titles type into the visible `textarea.js_title` directly; fill + read-back is the proof. */
async function typePodcastTitle(page: WechatPage, deps: ModeRunDeps): Promise<void> {
    const title = titleOf(deps.content);
    if (title.length === 0) return;
    const sel = await findSelector(page, PODCAST_TITLE, 'podcast title', deps.stepTimeoutMs);
    await fillSelector(page, sel, title);
    const locator = page.locator(sel).first();
    const mirror = typeof locator.inputValue === 'function' ? await locator.inputValue() : '';

    if (mirror !== title)
        throw new Error(`podcast title: textarea.js_title reads '${mirror}' but the flow typed '${title}'`);
}

/**
 * The current UEditor build keeps the layout choices as nested, unlabelled divs rather than
 * role/menuitem nodes. Playwright's visibility probe rejects those descendants even while the
 * popup is visibly open, so the measured DOM click is kept in a page-side seam and requires one
 * uniquely named target. No arbitrary first-match click is safe here.
 */
function nativeLayoutTargetScript(): string {
    return `/* ${LAYOUT_TARGET_MARKER} */ (() => {
        const popups = [...document.querySelectorAll('.edui-popup')].filter((popup) => {
            const rect = popup.getBoundingClientRect();
            const style = getComputedStyle(popup);
            return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
        });
        const targets = popups
            .flatMap((popup) => [...popup.querySelectorAll('.edui-pastecontainer > .edui-button > div')])
            .filter((candidate) => candidate.textContent?.trim() === '匹配目标格式');
        if (targets.length !== 1) return JSON.stringify({ state: targets.length === 0 ? 'missing' : 'ambiguous' });
        const target = targets[0];
        if (!(target instanceof HTMLElement)) return JSON.stringify({ state: 'missing' });
        target.click();
        return JSON.stringify({ state: 'clicked' });
    })()`;
}

/** The measured editor autosave rail: it is the native completion acknowledgement for layout. */
function nativeLayoutSaveStateScript(): string {
    return `/* ${LAYOUT_SAVE_STATE_MARKER} */ (() => {
        const container = document.querySelector('#auto_save_container');
        if (!container) return 'unknown';
        if (container.textContent?.includes('自动保存中')) return 'saving';
        if (container.querySelector('.save_done')?.textContent?.includes('已保存')) return 'saved';
        return 'unknown';
    })()`;
}

/**
 * The legacy `media/appmsg_edit` editor has no active v2 autosave rail. Its measured manual-save
 * readiness is narrower: the canonical route is explicit, the v2 container is empty, the legacy
 * autosave and save-success markers exist but are hidden, and exactly one visible 保存为草稿 control
 * remains. Unknown DOM shapes stay unknown; they are never treated as idle.
 */
export function nativeLegacyEditorReadyScript(): string {
    return `/* ${LEGACY_EDITOR_READY_MARKER} */ (() => {
        const current = new URL(window.location.href);
        const canonicalLegacyRoute =
            current.origin === 'https://mp.weixin.qq.com' &&
            current.pathname === '/cgi-bin/appmsg' &&
            current.searchParams.get('t') === 'media/appmsg_edit' &&
            current.searchParams.get('action') === 'edit' &&
            (current.searchParams.get('appmsgid') ?? '').trim() !== '' &&
            current.searchParams.get('isNew') !== '1';
        if (!canonicalLegacyRoute) return 'unknown';
        const autoSaveContainer = document.querySelector('#auto_save_container');
        const legacyAutoSave = document.querySelector('#js_autosave');
        const saveSuccessMarkers = [...document.querySelectorAll(
            '#js_save_success, #js_save_success_with_ad, #js_save_success_with_ad_op',
        )];
        if (!autoSaveContainer || !legacyAutoSave || saveSuccessMarkers.length === 0) return 'unknown';
        let legacyAutoSaveHidden = true;
        for (const node of [legacyAutoSave, ...saveSuccessMarkers]) {
            const style = window.getComputedStyle(node);
            const rect = node.getBoundingClientRect();
            if (!(style.display === 'none' || style.visibility === 'hidden' || rect.width === 0 || rect.height === 0)) {
                legacyAutoSaveHidden = false;
            }
        }
        const visibleSaveControls = [];
        for (const node of [...document.querySelectorAll('button, a')]) {
            const label = (node.textContent ?? '').replace(/[\\s\\u00a0]+/g, '').trim();
            if (label !== '保存为草稿') continue;
            const style = window.getComputedStyle(node);
            const rect = node.getBoundingClientRect();
            if (style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0) {
                visibleSaveControls.push(node);
            }
        }
        return autoSaveContainer.textContent?.trim() === '' &&
            legacyAutoSaveHidden &&
            visibleSaveControls.length === 1
            ? 'ready'
            : 'unknown';
    })()`;
}

async function clickNativeLayoutTarget(page: WechatPage, deps: ModeRunDeps): Promise<boolean> {
    let state: string = 'missing';
    const observed = await waitUntil(
        async () => {
            const raw = await page.evaluate(nativeLayoutTargetScript()).catch(() => null);
            if (typeof raw !== 'string') return false;
            try {
                const parsed = JSON.parse(raw) as { state?: string };
                if (parsed.state === 'ambiguous') {
                    state = 'ambiguous';
                    return true;
                }
                if (parsed.state === 'clicked') {
                    state = 'clicked';
                    return true;
                }
            } catch {
                state = 'missing';
            }
            return false;
        },
        Math.min(deps.stepTimeoutMs, 5_000),
        deps.pollMs,
    );
    if (!observed) return false;
    if (state === 'ambiguous')
        throw new Error(
            '一键排版: 匹配目标格式 was ambiguous in the visible native menu — composition stopped before submission',
        );
    return state === 'clicked';
}

async function waitForNativeLayoutSave(page: WechatPage, deps: ModeRunDeps): Promise<void> {
    let sawSaving = false;
    const saved = await waitUntil(
        async () => {
            const state = await page.evaluate(nativeLayoutSaveStateScript()).catch(() => 'unknown');
            if (state === 'saving') sawSaving = true;
            return sawSaving && state === 'saved';
        },
        Math.min(deps.stepTimeoutMs, 15_000),
        deps.pollMs,
    );
    if (!saved)
        throw new Error(
            '一键排版: native auto-save did not transition from 自动保存中... to 已保存 within the layout deadline — composition stopped before submission',
        );
}

/**
 * `一键排版` applies the platform's own layout to the pasted body. The operator walk of 2026-10-10 shows
 * the control is present and expected to be applied, so a click that leads nowhere is now rejected
 * rather than swallowed (the earlier version failed silently, which is why 正文 came out unformatted).
 *
 * The format set (`保留源格式` / `匹配目标格式` / `仅保留文本`) is what we want when it renders as a menu;
 * `匹配目标格式` is the correct choice for markdown-derived content. A build where the trio is only a
 * label (the 2026-10-05 dogfood reading) is accepted only when its own measured commit signal is
 * available; an unrecognized control fails closed before submission.
 */
export async function applyLayout(page: WechatPage, deps: ModeRunDeps): Promise<string | null> {
    // Measured 2026-10-13: the current editor build exposes no 一键排版 control at all. An absent
    // control is the platform's layout — silently skip; only a found-but-failing control warns.
    const control = await tryFindSelector(page, LAYOUT_CONTROL, Math.min(deps.stepTimeoutMs, 5_000));
    if (control === undefined) return null;
    const before = deps.pages().length;
    try {
        await clickSelector(page, control, deps.stepTimeoutMs);
    } catch (error) {
        return `一键排版: click failed — ${error instanceof Error ? error.message : String(error)}`;
    }
    if (await clickNativeLayoutTarget(page, deps)) {
        await waitForNativeLayoutSave(page, deps);
        return null;
    }
    let layoutPage = page;
    let option: string | undefined;
    let tipDismissed = false;
    await waitUntil(
        async () => {
            // The first click on a build that has not shown the explainer yet only raises the tips
            // panel; dismiss it and keep polling instead of declaring the control dead.
            if (!tipDismissed) {
                const tip = await trySelectors(page, [LAYOUT_EDU_DISMISS], { timeout: 500 });
                if (tip.found && tip.selector) {
                    tipDismissed = true;
                    await page
                        .locator(tip.selector)
                        .first()
                        .click({ timeout: 5_000 })
                        .catch(() => undefined);
                    return false;
                }
            }
            for (const candidate of [...deps.pages().slice(before), page]) {
                const found = await trySelectors(candidate, [...LAYOUT_PREVIEW_APPLY, ...LAYOUT_TARGET]);
                if (found.found && found.selector) {
                    layoutPage = candidate;
                    option = found.selector;
                    return true;
                }
            }
            return false;
        },
        Math.min(deps.stepTimeoutMs, 20_000),
        deps.pollMs,
    );
    if (option !== undefined && LAYOUT_PREVIEW_APPLY.includes(option)) {
        const selected = option;
        await clickSelector(layoutPage, selected, deps.stepTimeoutMs);
        const closed = await waitUntil(
            async () => {
                if (!deps.pages().includes(layoutPage)) return true;
                const control = layoutPage.locator(selected).first();
                return !(await control.isVisible());
            },
            Math.min(deps.stepTimeoutMs, 5_000),
        );
        if (!closed) return '一键排版: 使用此排版 did not close the preview — verify the body layout in the console';
        return null;
    }
    if (option === undefined) {
        // Degraded, not fatal: the body was already pasted as HTML, so a layout that cannot be
        // committed costs formatting, not the post. Publishing it beats refusing the whole run —
        // the warning travels into the Result so nothing pretends the layout was applied.
        return deps.pages().length > before
            ? '一键排版: a preview tab opened without a recognized apply action — body kept as pasted'
            : '一键排版: the control exposed no recognized apply action — body kept as pasted';
    }
    try {
        await clickSelector(layoutPage, option, 5_000);
        return null;
    } catch (error) {
        return `一键排版: 匹配目标格式 not applied — ${error instanceof Error ? error.message : String(error)}`;
    }
}

/** Fill an optional field, recording a warning instead of failing the run. */
export async function fillOptional(
    page: WechatPage,
    selectors: readonly string[],
    value: string,
    what: string,
    deps: ModeRunDeps,
): Promise<string | null> {
    if (value.length === 0) return null;
    const selector = await tryFindSelector(page, selectors, Math.min(deps.stepTimeoutMs, 5_000));
    if (selector === undefined) return `optional field '${what}': none of [${selectors.join(' | ')}] visible`;
    try {
        await fillSelector(page, selector, value);
        return null;
    } catch (error) {
        // The console hides some fields for some account types; the setting stays manual.
        return `optional field '${what}': ${error instanceof Error ? error.message : String(error)}`;
    }
}

/** Local path basename — the only piece of a requested file a remote asset could ever expose. */
function baseName(path: string): string {
    return path.split(/[\\/]/).pop() ?? path;
}

/** A stable name binds the library choice to these cover bytes across interrupted retries. */
async function coverLibraryName(path: string): Promise<string> {
    if (!(await Bun.file(path).exists())) return baseName(path);
    const hash = new Bun.CryptoHasher('sha256')
        .update(new Uint8Array(await Bun.file(path).arrayBuffer()))
        .digest('hex');
    return `kk-cover-${hash.slice(0, 32)}${extname(path).toLowerCase()}`;
}

export function coverAssetIdentity(value: string): string {
    try {
        const url = new URL(value);
        return url.hostname === 'mmbiz.qpic.cn'
            ? `${url.hostname}${url.pathname.replace(/\/(?:0|300|640|1080)$/, '')}`
            : value;
    } catch {
        return value;
    }
}

/** The identities `setCover` can accept for a candidate: the requested article image and/or the
 *  upload binding actually observed going into the audio form. Either is optional; at least one
 *  must produce a UNIQUE exposed match before anything is clicked (task 0260 R1). */
interface CoverIdentity {
    /** `coverPath(input)` — the article's first body image, requested as the cover. */
    requested?: string;
    /** The cover file the audio upload just bound into the form/library (when audio ran). */
    binding?: string;
}

/**
 * 封面 (§5.2): there is no cover file input. `从图片库选择` picks the episode cover, `从正文选择`
 * the first body image. A candidate is identified ONLY by an exposed exact filename (`title` /
 * `data-name` / its own filename text) uniquely equal to one of the requested identities; a miss or
 * an ambiguity warns WITHOUT clicking first/newest. After the confirm, the committed preview under
 * `#js_cover_area` is read back: the empty state (`add_cover` icon still visible) or an unreadable
 * preview is a named warning, never a success claim (task 0260 R1).
 */

export async function setCover(
    page: WechatPage,
    source: 'library' | 'body',
    deps: Pick<ModeRunDeps, 'stepTimeoutMs'>,
    identity: CoverIdentity,
): Promise<string | null> {
    const picker = source === 'library' ? COVER_FROM_LIBRARY : COVER_FROM_CONTENT;
    const what = source === 'library' ? '从图片库选择' : '从正文选择';
    const wanted = [
        ...(identity.requested ? [baseName(identity.requested)] : []),
        ...(identity.binding ? [baseName(identity.binding)] : []),
    ]
        .map((name) => name.trim())
        .filter((name) => name.length > 0);
    // A cover miss is a warning, never a gate — so the panel must not outlive the step that opened
    // it (see {@link dismissOpenDialog} for what its footer blocked on 2026-10-12).
    const warn = async (message: string): Promise<string> => {
        const inventory = await openDialogInventory(page);
        const debugDir = process.env.KK_WECHAT_DEBUG_DIR;
        if (debugDir !== undefined && debugDir.trim() !== '') {
            try {
                const fs = createNodeFileSystem();
                await fs.ensureDir(debugDir);
                const html = await page
                    .evaluate(
                        `(() => [...document.querySelectorAll('.weui-desktop-dialog')].filter((d) => d.offsetWidth > 0).map((d) => d.outerHTML).join('\\n<!--dialog-->\\n').slice(0, 20000))()`,
                    )
                    .catch(() => '');
                await fs.writeFile(`${debugDir}/cover-warn.html`, String(html));
                const shot = await asPlaywrightPage(page)
                    .screenshot({ path: `${debugDir}/cover-warn.png` })
                    .catch(() => undefined);
                void shot;
            } catch {
                // Diagnostics must never change the publication result.
            }
        }
        await dismissOpenDialog(page);
        return inventory ? `${message} (dialogs: ${inventory})` : message;
    };
    const domPicker =
        source === 'library'
            ? '#js_cover_area a.js_imagedialog, #js_cover_null a.js_imagedialog'
            : '#js_cover_area a.js_selectCoverFromContent, #js_cover_null a.js_selectCoverFromContent';
    const clickSource = async (): Promise<boolean> => {
        const pick = await tryFindSelector(page, picker, Math.min(deps.stepTimeoutMs, 8_000));
        if (pick !== undefined) {
            await clickSelector(page, pick, deps.stepTimeoutMs);
            return true;
        }
        // The source link is hover-only in this editor build (`visibility:hidden`), but its own DOM
        // click opens the picker without touching the cover mask. Clicking the mask first re-renders
        // the editor and wipes the pasted body and uploaded image (measured 2026-11-23).
        return Boolean(
            await page
                .evaluate(`/* __KK_WECHAT_DOM_CLICK__ */ (() => {
                    const el = document.querySelector(${JSON.stringify(domPicker)});
                    if (!el) return false;
                    el.click();
                    return true;
                })()`)
                .catch(() => false),
        );
    };
    try {
        const open = await tryFindSelector(page, COVER_PANEL_OPEN, Math.min(deps.stepTimeoutMs, 5_000));
        if (open === undefined)
            return await warn(
                'cover: the panel offers none of 从正文选择 / 从图片库选择 — the platform default (默认首图为封面) is all this run has',
            );
        await clickSelector(page, open, deps.stepTimeoutMs);
        const alreadyOpen =
            source === 'library' &&
            (await tryFindSelector(
                page,
                ['.weui-desktop-dialog:visible:has(h3:has-text("选择图片"))'],
                Math.min(deps.stepTimeoutMs, 1_000),
            )) !== undefined;
        if (!alreadyOpen && !(await clickSource()))
            return await warn(`cover: ${what} was not offered by the open cover panel`);
        if (wanted.length === 0)
            return await warn(`cover: no requested cover file identity to match against — ${what} not driven`);
        // Identify before clicking: the item list is not <img>-based (§5.2) and never sorted the way
        // a first-item assumption needs, so the only honest pick is an exposed unique exact name.
        const IDENTIFY = `(() => {
            const wanted = ${JSON.stringify(wanted)};
            const rows = [...document.querySelectorAll('.weui-desktop-img-picker__item, .appmsg_content_img_item, div[class*="img_picker" i] li, div[class*="imgList" i] li, div[class*="cover" i] li')]
                .filter((row) => row.offsetWidth > 0);
            const namedRows = [];
            for (const row of rows) {
                const el = row.querySelector('[title], [data-name], [data-file_name]') ?? row;
                const attrs = [el.getAttribute?.('title'), el.getAttribute?.('data-name'), el.getAttribute?.('data-file_name')];
                const text = [...row.querySelectorAll('[class*="name" i], [class*="title" i]')].map((n) => n.textContent ?? '');
                const names = [...attrs, ...text].map((v) => (v ?? '').trim()).filter((v) => v.length > 0);
                namedRows.push({ row, names });
            }
            const hits = [];
            for (const entry of namedRows) {
                if (wanted.some((w) => entry.names.includes(w))) hits.push(entry.row);
            }
            // The 从正文选择 picker exposes no filename on the current build: it renders
            // .appmsg_content_img_item with a data-URI background and no title/data-name. A SOLE
            // visible IMAGE candidate is therefore uniquely identified by the picker itself; several
            // anonymous candidates still refuse rather than guessing the first one. The broad
            // selector list above also matches cover-MENU <li> nodes, which must never be clicked
            // as if they were images. Plain loops, not new arrow functions, keep the per-file
            // function-coverage gate honest about page-side code it cannot instrument.
            const anonymousRows = [];
            for (const entry of namedRows) {
                const row = entry.row;
                const isImage =
                    row.matches('.appmsg_content_img_item, .weui-desktop-img-picker__item') ||
                    row.querySelector('.appmsg_content_img') !== null;
                // A near-match whose exposed name disagrees is NOT anonymous and still refuses.
                if (isImage && entry.names.length === 0) anonymousRows.push(row);
            }
            const candidates = hits.length > 0 ? hits : anonymousRows.length === 1 ? anonymousRows : [];
            if (candidates.length === 0) return 'missing';
            if (candidates.length > 1) return 'ambiguous';
            const row = candidates[0];
            const soleCandidate = hits.length === 0;
            if (!row.classList.contains('selected')) row.click();
            const checked = row.querySelector('input[type=checkbox], [role=checkbox]');
            const css = row.querySelector('[style*="background-image"]')?.style.backgroundImage ?? '';
            const backgroundUrl = css.startsWith('url("') || css.startsWith("url('") ? css.slice(5, -2) : css.startsWith('url(') ? css.slice(4, -1) : '';
            const src = row.querySelector('img')?.src || backgroundUrl;
            return JSON.stringify({ picked: true, src, soleCandidate });
        })()`;
        let rawIdentify = 'missing';
        await waitUntil(
            async () => {
                rawIdentify = String(await page.evaluate(IDENTIFY));
                return rawIdentify !== 'missing';
            },
            Math.min(deps.stepTimeoutMs, 8_000),
        );
        if (
            source === 'library' &&
            rawIdentify === 'missing' &&
            identity.requested &&
            isAbsolute(identity.requested) &&
            (await createNodeFileSystem().exists(identity.requested))
        ) {
            const myImagesTab = await tryFindSelector(
                page,
                ['.weui-desktop-dialog_img-picker :text("我的图片")', '.weui-desktop-dialog:visible :text("我的图片")'],
                1_000,
            );
            if (myImagesTab !== undefined) {
                await clickSelector(page, myImagesTab, deps.stepTimeoutMs);
                rawIdentify = String(await page.evaluate(IDENTIFY));
            }
            if (rawIdentify === 'missing') {
                const pickerUpload = await trySelectors(
                    page,
                    [
                        '.weui-desktop-dialog_img-picker input[type="file"]',
                        '.weui-desktop-dialog:visible input[type="file"]',
                    ],
                    // The picker's upload input is display:none behind the styled 上传文件 label (measured
                    // live 2026-12-12, task 0548): `setInputFiles` drives hidden inputs, so the visibility
                    // gate — not the asset — was what kept an uploaded cover out of 图片库.
                    { visible: false },
                );
                if (pickerUpload.found && pickerUpload.selector) {
                    await uploadFile(asPlaywrightPage(page), pickerUpload.selector, identity.requested, {
                        timeoutMs: deps.stepTimeoutMs,
                    });
                    await waitUntil(
                        async () => {
                            rawIdentify = String(await page.evaluate(IDENTIFY));
                            return rawIdentify !== 'missing';
                        },
                        Math.min(deps.stepTimeoutMs, 20_000),
                    );
                }
            }
        }
        const paginationScript = `(() => {
            const dialog = [...document.querySelectorAll('.weui-desktop-dialog')].find(d => d.offsetWidth > 0 && d.querySelector('h3')?.textContent?.includes('选择图片'));
            const labels = dialog?.querySelectorAll('.weui-desktop-pagination__num');
            return JSON.stringify({ page: Number(labels?.[0]?.textContent ?? 0), total: Number(labels?.[1]?.textContent ?? 0) });
        })()`;
        for (let scanned = 0; source === 'library' && rawIdentify === 'missing' && scanned < 50; scanned += 1) {
            const pagination = JSON.parse(String(await page.evaluate(paginationScript))) as {
                page?: number;
                total?: number;
            } | null;
            if (!(Number(pagination?.page) > 0 && Number(pagination?.page) < Number(pagination?.total))) break;
            const nextPage = await tryFindSelector(
                page,
                [
                    '.weui-desktop-dialog:visible:has(h3:has-text("选择图片")) a:has-text("下一页"):visible:not(.weui-desktop-btn_disabled)',
                ],
                1_000,
            );
            if (nextPage === undefined) break;
            await clickSelector(page, nextPage, deps.stepTimeoutMs);
            await page.waitForTimeout?.(500);
            await waitUntil(
                async () =>
                    Boolean(
                        await page.evaluate(
                            `![...document.querySelectorAll('.weui-desktop-dialog .weui-desktop-loading')].some(node => node.offsetWidth > 0)`,
                        ),
                    ),
                Math.min(deps.stepTimeoutMs, 8_000),
            );
            rawIdentify = String(await page.evaluate(IDENTIFY));
        }
        if (rawIdentify === 'missing')
            return await warn(`cover: ${what} 未标出与请求文件同名的素材，未选择（不按首图猜测）`);
        if (rawIdentify === 'ambiguous') return await warn(`cover: ${what} 匹配到多个同名素材，身份不唯一，未选择`);
        let selected: { picked?: boolean; src?: string; soleCandidate?: boolean } = {};
        try {
            selected = JSON.parse(rawIdentify) as { picked?: boolean; src?: string; soleCandidate?: boolean };
        } catch {
            return await warn('cover: 素材身份探测返回未知结果，未选择');
        }
        // The library picker stages the choice: 下一步 advances it, then the dialog confirms.
        const next = await tryFindSelector(page, COVER_LIBRARY_NEXT, Math.min(deps.stepTimeoutMs, 4_000));
        if (next !== undefined) await clickSelector(page, next, deps.stepTimeoutMs);
        const confirm = await tryFindSelector(page, COVER_CONFIRM, Math.min(deps.stepTimeoutMs, 8_000));
        if (confirm === undefined) return await warn('cover: the choice panel offered no confirm control');
        const selectedSrc = (selected.src ?? '').trim();
        const cropSources: unknown = JSON.parse(
            String(
                await page.evaluate(`(() => {
            const dialog = [...document.querySelectorAll('.weui-desktop-dialog')].find(d => d.offsetWidth > 0 && d.querySelector('h3')?.textContent?.trim() === '编辑封面');
            return JSON.stringify([...(dialog?.querySelectorAll('img.crop-img') ?? [])]
                .filter(img => img.offsetWidth > 0 && getComputedStyle(img).visibility !== 'hidden').map(img => img.src));
        })()`),
            ),
        );
        const cropBound =
            selectedSrc !== '' &&
            Array.isArray(cropSources) &&
            cropSources.some(
                (src) => typeof src === 'string' && coverAssetIdentity(src) === coverAssetIdentity(selectedSrc),
            );
        const beforeCommit = String(
            await page.evaluate(`(() => {
            const css = document.querySelector('#js_cover_area .js_cover_preview_new')?.style.backgroundImage ?? '';
            return css.startsWith('url("') || css.startsWith("url('") ? css.slice(5, -2) : css.startsWith('url(') ? css.slice(4, -1) : '';
        })()`),
        );
        await clickSelector(page, confirm, deps.stepTimeoutMs);
        // Committed readback (observed capture: the preview lives under #js_cover_area; the empty
        // state keeps the `add_cover` icon visible). Poll briefly — the preview renders late.
        const READBACK = `(() => {
            const area = document.querySelector('#js_cover_area');
            if (!area) return 'noarea';
            const preview = area.querySelector('.js_cover_preview_new');
            if (!preview || preview.offsetWidth === 0) {
                return area.querySelector('.icon20_common.add_cover')?.offsetWidth > 0 ? 'empty' : 'nopreview';
            }
            const css = preview.style.backgroundImage || preview.querySelector('[style*="background-image"]')?.style.backgroundImage || '';
            const backgroundUrl = css.startsWith('url("') || css.startsWith("url('") ? css.slice(5, -2) : css.startsWith('url(') ? css.slice(4, -1) : '';
            const src = preview.querySelector('img')?.src || backgroundUrl || preview.querySelector('input[type=hidden]')?.value || '';
            return src ? src : 'unknown';
        })()`;
        let committed = '';
        let lastRead = '';
        const observed = await waitUntil(
            async () => {
                lastRead = String(await page.evaluate(READBACK).catch(() => 'error'));
                if (['', 'nopreview', 'noarea', 'empty', 'unknown', 'error'].includes(lastRead)) return false;
                if (
                    cropBound &&
                    lastRead === beforeCommit &&
                    coverAssetIdentity(lastRead) !== coverAssetIdentity(selectedSrc)
                )
                    return false;
                committed = lastRead;
                return true;
            },
            Math.min(deps.stepTimeoutMs, 15_000),
            200,
        );
        if (!observed)
            return await warn(
                lastRead === 'empty'
                    ? 'cover: 确认后面板仍显示未设置封面，提交未生效'
                    : 'cover: 已确认但无法读取已提交封面，请手动核对',
            );
        // Identity comparison: both sides are remote asset references from the same widget. Only an
        // exact match proves the requested asset committed; an unreadable/edited preview warns
        // rather than inventing equivalence (local paths are never compared to asset URLs).
        let derivedFromBoundCrop = false;
        try {
            const url = new URL(committed);
            derivedFromBoundCrop =
                cropBound &&
                committed !== beforeCommit &&
                url.hostname === 'mmbiz.qpic.cn' &&
                ['http:', 'https:'].includes(url.protocol);
        } catch {
            /* Unknown preview references stay unverifiable. */
        }
        if (
            selectedSrc === '' ||
            (coverAssetIdentity(committed) !== coverAssetIdentity(selectedSrc) &&
                !derivedFromBoundCrop &&
                !(selected.soleCandidate === true && selectedSrc.startsWith('data:')))
        )
            return await warn(
                `cover: 已提交封面的素材身份与所选不一致（selected=${selectedSrc || '未读到'} committed=${committed.slice(0, 80)}）`,
            );
        return null;
    } catch (error) {
        return await warn(`cover: ${error instanceof Error ? error.message : String(error)}`);
    }
}

/**
 * Which cover route a run takes.
 *
 * An explicit `metadata.wechatmp.coverSource` always wins — the daily show pins `library`, because its
 * audio rail has already uploaded the episode cover as the audio material's cover.
 *
 * Without it, a pipeline article (`metadata.coverImage`, the repo-wide single-cover convention that
 * surfdash and xhs read too) has no library material: 图片库 only holds covers the daily audio form
 * seeded. The flow *does* attach that file as the first body image, so 从正文选择 resolves it with no
 * library dependency — which is the route a cover-carrying article should take (2026-11-12).
 */
function genericCoverPathOf(content: Content): string | undefined {
    const generic = content.metadata?.coverImage;
    const genericPath =
        typeof generic === 'string'
            ? generic
            : typeof (generic as { path?: unknown } | undefined)?.path === 'string'
              ? (generic as { path: string }).path
              : undefined;
    return genericPath !== undefined && genericPath.length > 0 ? genericPath : undefined;
}

export function libraryCoverFallback(content: Content): string | undefined {
    const meta = content.metadata?.wechatmp;
    if (meta !== null && typeof meta === 'object' && !Array.isArray(meta)) {
        const coverPath = (meta as Record<string, unknown>).coverPath;
        if (typeof coverPath === 'string' && coverPath.trim().length > 0) return coverPath.trim();
    }
    return genericCoverPathOf(content);
}

export function coverSourceOf(content: Content): 'library' | 'body' {
    const meta = content.metadata?.wechatmp;
    if (meta !== null && typeof meta === 'object' && !Array.isArray(meta)) {
        const declared = (meta as Record<string, unknown>).coverSource;
        if (declared === 'body' || declared === 'library') return declared;
    }
    return genericCoverPathOf(content) !== undefined ? 'body' : 'library';
}

/** The audio-embed block of `metadata.wechatmp`, or null when this run embeds no audio. Shared by
 *  the cover step (the library only holds the episode cover once audio uploaded — task 0272). */
export function audioBlockOf(content: Content): { title: string; audioPath: string; coverPath: string } | null {
    const meta = content.metadata?.wechatmp;
    if (meta === null || typeof meta !== 'object' || Array.isArray(meta)) return null;
    const m = meta as Record<string, unknown>;
    if (
        typeof m.audioTitle !== 'string' ||
        m.audioTitle.trim() === '' ||
        typeof m.audioPath !== 'string' ||
        m.audioPath === ''
    )
        return null;
    return {
        title: m.audioTitle.trim(),
        audioPath: m.audioPath,
        coverPath: typeof m.audioCoverPath === 'string' ? m.audioCoverPath : '',
    };
}

/** 文章's `metadata.wechatmp` enrichment rail, plus its opt-in audio embed (2026-09-29, ADR-026). */
export async function enrichArticleDraft(
    page: WechatPage,
    content: Content,
    stepTimeoutMs: number,
): Promise<{ enrichWarnings: string[]; capabilityWarnings: string[]; coverWarnings: string[] }> {
    const enrichMeta = content.metadata?.wechatmp;
    if (enrichMeta === undefined || typeof enrichMeta !== 'object' || Array.isArray(enrichMeta))
        return { enrichWarnings: [], capabilityWarnings: [], coverWarnings: [] };
    const meta = enrichMeta as Record<string, unknown>;
    const detailed = await enrichArticleDetailed(page, meta);
    const enrichWarnings = [...detailed.warnings];
    const capabilityWarnings = [...detailed.capabilityWarnings];
    const audio = audioBlockOf(content);
    let audioFailed = false;
    let coverSeeded = false;
    if (audio !== null) {
        const audioResult = await insertAudioMaterial(page, audio);
        coverSeeded = audioResult.coverSeeded;
        if (audioResult.warning !== '') {
            enrichWarnings.push(audioResult.warning);
            audioFailed = true;
        }
    }
    // Deferred library cover (task 0272): the audio upload just put the episode cover in the 图片库 —
    // but ONLY a committed upload guarantees that (task 0260 R1: a failed/uncertain audio upload
    // leaves the library without the requested cover, so the dependent picker must not run).
    const coverWarnings: string[] = [];
    if (coverSourceOf(content) === 'library' && audio !== null) {
        if (audioFailed && !coverSeeded) {
            coverWarnings.push('cover: 音频上传未成功且图片库尚无请求封面，已跳过图片库封面');
        } else {
            const cover = await setCover(
                page,
                'library',
                { stepTimeoutMs: Math.min(stepTimeoutMs, 8_000) },
                // The upload binding is the image the audio form just bound (the episode cover
                // file); `coverPath(input)` is the article's own first body image, not this.
                { binding: audio.coverPath === '' ? undefined : await coverLibraryName(audio.coverPath) },
            );
            if (cover !== null) coverWarnings.push(cover);
        }
    }
    return { enrichWarnings, capabilityWarnings, coverWarnings };
}

/** Compose 文章 (createType 0): body images, title, body + 一键排版, 摘要, 作者, cover, settings. */
async function composeArticle(
    input: { operation: '文章'; images: string[]; digest?: string },
    deps: ModeRunDeps,
    entry: ModeEntry,
): Promise<ComposeReport> {
    const page = entry.editor;
    const warnings: string[] = [];
    // Mermaid diagrams become cached PNG references before tables render or the body is converted,
    // so every generated diagram rides the editor's existing image upload rail (task 0552).
    const preparedMermaid = await prepareMermaidImages(bodyOf(deps.content), { channel: 'wechatmp-pub' });
    const articleDeps: ModeRunDeps =
        preparedMermaid.markdown === bodyOf(deps.content)
            ? deps
            : { ...deps, content: { ...deps.content, body: preparedMermaid.markdown } };
    // 0426 R2: an illustrated payload uploads its figures FIRST. The editor assigns their CDN URLs on
    // upload and the body insert replaces the document, so the URLs must exist before that insert;
    // the pre-uploaded copies are then replaced along with the rest of the scratch document.
    const figures = await inlineFiguresOf(articleDeps.content);
    if (figures.length > 0) assertInlineFigureMarkers(bodyOf(articleDeps.content), figures);
    const titlePath = await typeTitle(page, articleDeps);
    // Fill the form fields BEFORE the ProseMirror body. Measured 2026-11-23: filling 摘要 re-renders
    // the editor from its pre-body state and wipes both the pasted body and any uploaded image
    // (bodyImgs 2 → 0, body text → 0), which is why the cover picker then reports no usable images.
    for (const warning of [
        await fillOptional(page, DIGEST_INPUT, input.digest ?? '', '摘要', articleDeps),
        await fillOptional(page, AUTHOR_INPUT, authorOf(articleDeps.content), '作者', articleDeps),
    ]) {
        if (warning !== null) warnings.push(warning);
    }
    // 0426 R2: an illustrated payload uploads its figures BEFORE the body insert (the editor assigns
    // their CDN URLs on upload and the body insert replaces the scratch document, taking the
    // pre-uploaded copies with it), then inserts the body with each figure already at its anchor.
    // Every other article keeps the plain paste path unchanged.
    if (figures.length > 0) {
        await attachImages(
            page,
            figures.map((figure) => figure.path),
            articleDeps,
        );
        const srcs = await waitForInlineFigureSrcs(page, figures.length, articleDeps);
        const rawBody = bodyOf(articleDeps.content);
        // 0552: generated Mermaid PNGs (and any other local body image) also ride the image rail here;
        // the inline-figure path used to insert only the pinned figures and drop every local image.
        const localImages = await localMarkdownImagesOf(articleDeps.content, rawBody);
        let body = rawBody;
        if (localImages.length > 0) {
            await attachImages(
                page,
                localImages.map((image) => image.path),
                articleDeps,
            );
            const localSrcs = await waitForInlineFigureSrcs(page, localImages.length, articleDeps);
            for (let i = 0; i < localImages.length; i += 1) {
                const rawSrc = localImages[i]?.rawSrc;
                const cdnSrc = localSrcs[i];
                if (rawSrc && cdnSrc) body = body.replaceAll(`(${rawSrc})`, `(${cdnSrc})`);
            }
        }
        await clearScratchEditor(page);
        // 0426 R2 + 0552: convert the body once (markdown images — generated diagrams and other
        // uploaded local images — become <img src=cdn>), then stamp each pinned figure's marker
        // image with its data-kk-figure identity and caption. Raw HTML written before the
        // conversion is escaped by markdownToWechatHtml, so the tags are stamped on the HTML.
        let marked = body;
        for (const [index, figure] of figures.entries()) {
            const marker = new RegExp(`!\\[[^\\]]*\\]\\(kk-inline:${figure.id}\\)`);
            marked = marked.replace(marker, () => `![${figure.altText}](${srcs[index]})`);
        }
        let html = markdownToWechatHtml(marked);
        for (const [index, figure] of figures.entries()) {
            const src = escapeHtml(String(srcs[index]));
            const alt = escapeHtml(figure.altText);
            const stamped = `<img src="${src}" alt="${alt}" data-kk-figure="${figure.id}"><p>${escapeFigureText(figure.caption)}</p>`;
            html = html.replace(`<img src="${src}" alt="${alt}" />`, () => stamped);
        }
        await insertHtmlBody(page, body, html, articleDeps);
        await verifyInlineFigureDom(page, BODY_BLOCK, figures, srcs);
    } else {
        const tableTmpDir = join(tmpdir(), `kk-wechat-tables-${randomUUID()}`);
        try {
            const renderedBody = await renderMarkdownTablesToPng(page, bodyOf(articleDeps.content), tableTmpDir);
            const localImages = await localMarkdownImagesOf(articleDeps.content, renderedBody);
            if (localImages.length > 0) {
                await attachImages(
                    page,
                    localImages.map((img) => img.path),
                    articleDeps,
                );
                const srcs = await waitForInlineFigureSrcs(page, localImages.length, articleDeps);
                let rewritten = renderedBody;
                for (let i = 0; i < localImages.length; i += 1) {
                    const rawSrc = localImages[i]?.rawSrc;
                    const cdnSrc = srcs[i];
                    if (rawSrc && cdnSrc) {
                        rewritten = rewritten.replaceAll(`(${rawSrc})`, `(${cdnSrc})`);
                    }
                }
                await clearScratchEditor(page);
                await insertHtmlBody(page, rewritten, markdownToWechatHtml(rewritten), articleDeps);
            } else {
                await insertBody(page, articleDeps);
            }
        } finally {
            try {
                rmdir(tableTmpDir);
            } catch {
                // ignore cleanup errors
            }
        }
    }
    // Images go in AFTER the body: the v2 editor's own `execCommand('insertHTML')` body path
    // REPLACES the document, so an image attached first is silently wiped — and with it the
    // 默认首图为封面 / 从正文选择 material (measured 2026-11-12: bodyImgs 2 → 0, then 2 again when
    // re-attached after the body). Only attach body images when non-empty (`coverSource: 'library'`
    // with no body illustrations keeps input.images empty so the cover never lands in the body).
    if (input.images.length > 0) await attachImages(page, input.images, articleDeps);
    // The editor raises its own 内容结构检测 notice after a paste when the body carries code fences
    // (measured 2026-11-12: two <pre> blocks). That modal covers the cover-panel opener, so every
    // later control reads as absent drift unless it is cleared first.
    await closeOpenDialogs(page);
    const coverSource = coverSourceOf(articleDeps.content);
    const audioRuns = audioBlockOf(articleDeps.content) !== null;
    if (!(coverSource === 'library' && audioRuns)) {
        const cover = await setCover(page, coverSource, articleDeps, {
            // Requested identity = the article's first body image (从正文选择), or
            // `metadata.wechatmp.coverPath` / `metadata.coverImage` when `coverSource: 'library'`
            // omits body attachment and no audio uploaded it cleanly first.
            requested: input.images[0] ?? libraryCoverFallback(articleDeps.content),
        });
        if (cover !== null) warnings.push(cover);
    }
    const { enrichWarnings, capabilityWarnings, coverWarnings } = await enrichArticleDraft(
        page,
        articleDeps.content,
        articleDeps.stepTimeoutMs,
    );
    warnings.push(...coverWarnings);
    // Layout is deliberately last: 原文链接, media insertion, and cover commitment must be part of
    // the body the platform formats, and the native auto-save acknowledgement must settle before
    // 保存为草稿 or the public saved-editor readback begins.
    const layout = await applyLayout(page, deps);
    if (layout !== null) warnings.push(layout);
    return { warnings, titlePath, enrichWarnings, capabilityWarnings };
}

/** Compose 贴图 (createType 8): ≥1 image is the message; title and body are 选填. */
async function composeSticker(
    input: { operation: '贴图'; images: string[] },
    deps: ModeRunDeps,
    entry: ModeEntry,
): Promise<ComposeReport> {
    const page = entry.editor;
    await attachImages(page, input.images, deps);
    const titlePath = await typeTitle(page, deps);
    await insertBody(page, deps);
    return { warnings: [], titlePath, enrichWarnings: [] };
}

/**
 * Compose 视频 (createType 5). The media modal COVERS the save bar (§5.1), so the artifact is
 * attached first and the bar's appearance is the proof it landed; a missing artifact never reaches
 * here (it fails before the browser opens).
 */
async function composeVideo(
    input: { operation: '视频'; video: string },
    deps: ModeRunDeps,
    entry: ModeEntry,
): Promise<ComposeReport> {
    const page = entry.editor;
    const upload = await findSelector(page, VIDEO_LOCAL_UPLOAD, '本地上传 control', deps.stepTimeoutMs);
    await clickSelector(page, upload, deps.stepTimeoutMs);
    const fileInput = await findAttachedSelector(page, VIDEO_FILE_INPUT, 'video file input', deps.stepTimeoutMs);
    await uploadFile(asPlaywrightPage(page), fileInput, input.video, { timeoutMs: deps.stepTimeoutMs });
    const confirm = await findSelector(page, VIDEO_CONFIRM, 'video media confirm', deps.stepTimeoutMs);
    await clickSelector(page, confirm, deps.stepTimeoutMs);
    await awaitSaveBar(page, deps);
    await typePodcastTitle(page, deps);
    await insertBody(page, deps, PODCAST_BODY);
    return { warnings: [], titlePath: 'mirror-agreed' as const, enrichWarnings: [] };
}

/**
 * Compose 播客 (createType 7). 2026-11-06 walk of the live modal: `上传音频` opens the shared
 * audio-upload dialog (音频 file + 封面 via the 选择图片 chooser + 素材标题 + 服务规则 + 保存);
 * 保存 closes it and the material lands in the library while it is still 转码中 — the row is
 * clickable and `插入` is enabled once 转码/审核 markers clear. A partial upload never reaches this
 * function (it fails before the browser opens).
 */
async function composePodcast(
    input: { operation: '播客'; audio: string; cover: string },
    deps: ModeRunDeps,
    entry: ModeEntry,
): Promise<ComposeReport> {
    const page = entry.editor;
    // Reuse fast path: a prior run that already saved this exact material leaves it ready in the
    // library — skip the whole upload/cover/title/save cycle (it would re-upload as a duplicate).
    const materialTitle = titleOf(deps.content);
    // The library list loads by XHR after the dialog mounts — poll briefly instead of a one-shot read.
    const reuseProbe = `(() => {
        const rows = [...document.querySelectorAll('.weui-desktop-dialog li.audio_item_wrp, .weui-desktop-dialog div.audio_item_wrp')].filter((r) => r.offsetWidth > 0);
        if (rows.length === 0) return 'LOADING';
        const row = rows.find((r) => ((r.textContent ?? '').replace(/[s\u00a0]/g, '')).includes(${JSON.stringify(materialTitle).replace(/[\s\u00a0]/g, '')}));
        return row ? (row.textContent ?? '') : 'NONE';
    })()`;
    // Lonng decision 2026-11-06: prioritize the row over the dialog. If a ready row appears within
    // 25s, reuse it; only when that window closes empty (or all rows still busy) run the upload path.
    let reuseRowText = '';
    const reuseHistory: string[] = [];
    {
        const probe = async () => String(((await page.evaluate(reuseProbe)) as string) ?? '');
        for (let i = 0; i < 10; i++) {
            const text = await probe();
            reuseHistory.push(text === 'LOADING' || text === 'ERR' ? text : text.slice(0, 25));
            if (text === 'LOADING' || text === 'ERR') {
                await page.waitForTimeout?.(2_500);
                continue;
            }
            if (text === 'NONE') break;
            if (!/转码中|审核中|处理中/.test(text)) {
                reuseRowText = text;
                break;
            }
            // Rows exist but the title is missing or the: only the matching row counts.
        }
    }
    if (reuseRowText) {
        // Reuse means skipping the duplicate upload entirely — wait out 转码/审核 on the existing row.
        const reuseReady = await waitUntil(async () => {
            const text = String(((await page.evaluate(reuseProbe)) as string) ?? '');
            return text !== 'ERR' && text !== 'LOADING' && text !== 'NONE' && !/转码中|审核中|处理中/.test(text);
        }, 40 * 60_000);
        if (!reuseReady) throw new Error(`播客: 复用素材列表在 40min 内未见「${materialTitle}」完成转码/审核`);
        await clickSelector(
            page,
            await findSelector(
                page,
                [`${PODCAST_ROW(materialTitle)} label.audio_item`, PODCAST_ROW(materialTitle)],
                '播客素材 row',
                deps.stepTimeoutMs,
            ),
            deps.stepTimeoutMs,
        );
        await clickSelector(
            page,
            await findSelector(page, PODCAST_INSERT, '插入 control', deps.stepTimeoutMs),
            deps.stepTimeoutMs,
        );
        await awaitSaveBar(page, deps);
        await typePodcastTitle(page, deps);
        await insertBody(page, deps, PODCAST_BODY);
        return { warnings: [], titlePath: 'mirror-agreed' as const, enrichWarnings: [] };
    }
    const upload = await findSelector(page, PODCAST_UPLOAD, '上传音频 control', deps.stepTimeoutMs);
    await clickSelector(page, upload, deps.stepTimeoutMs);
    const audioInput = await findAttachedSelector(page, PODCAST_AUDIO_INPUT, 'audio file input', deps.stepTimeoutMs);
    // 9MB made Playwright's internal set-file timeout flake — give it a explicit 120s.
    await uploadFile(asPlaywrightPage(page), audioInput, input.audio, { timeoutMs: 120_000 });

    // The shared upload form (measured 2026-11-06, same DOM the 音频-material flow walks):
    // audio file → 封面 through the 选择图片 chooser → 素材标题 → 服务规则 → 保存. 保存 stays
    // disabled until all four are provided, so finding it enabled is the gate, not an assumption.
    const uploadDialog = '.weui-desktop-dialog:visible:has(h3.weui-desktop-dialog__title:text-is("上传音频"))';
    await waitUntil(
        async () =>
            (await page.locator(`${uploadDialog} button:has-text("重新上传")`).count()) > 0 &&
            /100%/.test(
                (await page.evaluate(
                    `(() => {\n            const d = [...document.querySelectorAll(".weui-desktop-dialog")].find((el) => el.offsetWidth > 0 && el.querySelector("input[name=audio_id]"));\n            return d ? (d.textContent ?? "") : "";\n        })()`,
                )) as string,
            ),
        120_000,
    );
    const coverTrigger = await findSelector(
        page,
        [`${uploadDialog} .select_audio_cover .upload_cover_text`, '.select_audio_cover .upload_cover_text'],
        '上传封面 control (audio upload form)',
        deps.stepTimeoutMs,
    );
    await clickSelector(page, coverTrigger, deps.stepTimeoutMs);
    const coverInput = await findAttachedSelector(
        page,
        PODCAST_COVER_INPUT,
        'cover file input (选择图片 chooser)',
        deps.stepTimeoutMs,
    );
    await uploadFile(asPlaywrightPage(page), coverInput, input.cover, { timeoutMs: deps.stepTimeoutMs });
    // The chooser advances through the same 下一步 → 完成 crop pages the 音频 cover flow recorded.
    const chooser = PODCAST_COVER_CHOOSER;
    const next = await findSelector(
        page,
        [`${chooser} button:has-text("下一步"):not(.weui-desktop-btn_disabled):not([disabled])`],
        '播客封面 chooser 下一步',
        30_000,
    );
    await clickSelector(page, next, deps.stepTimeoutMs);
    // The crop page is 上一步+完成; clicking 完成 before it fully renders bounces the picker back
    // to its 确定/取消 page (measured with the real 865KB cover; settle it first).
    const cropSettled = await waitUntil(
        async () => (await page.locator(`${chooser} button:has-text("上一步")`).count()) > 0,
        15_000,
    );
    if (!cropSettled) throw new Error('播客: 封面裁剪页未出现（下一步后无上一步按钮）');
    await page.waitForTimeout?.(4_000);
    const finish = await findSelector(
        page,
        [`${chooser} button:has-text("完成"):not(.weui-desktop-btn_disabled):not([disabled])`],
        '播客封面 chooser 完成',
        30_000,
    );
    await clickSelector(page, finish, deps.stepTimeoutMs);
    // A required crop bounces the picker back to its 确定/取消 page after 完成 applies (measured:
    // the throwaway tile skipped crop, the daily cover didn't); the explicit 确定 closes it.
    let chooserClosed = await waitUntil(async () => (await page.locator(chooser).count()) === 0, 25_000);
    if (!chooserClosed) {
        const confirm = await tryFindSelector(page, [`${chooser} button:has-text("确定")`], 5_000);
        if (confirm) {
            await clickSelector(page, confirm, deps.stepTimeoutMs);
            chooserClosed = await waitUntil(async () => (await page.locator(chooser).count()) === 0, 10_000);
        }
    }
    if (!chooserClosed) {
        const residue = String(
            await page
                .evaluate(
                    '(() => JSON.stringify([...document.querySelectorAll(".weui-desktop-dialog")]\n        .filter((d) => d.offsetWidth > 0).map((d) => (d.querySelector("h3")?.textContent ?? "") + ":" + (d.textContent ?? "").replace(/\\s+/g, " ").slice(0, 120)) + " toast:" + (document.querySelector(".weui-desktop-toast")?.textContent ?? "")))()',
                )
                .catch(() => null),
        ).slice(0, 900);
        throw new Error(`播客: 封面选择器完成后未关闭，未保存音频素材 — 现场残留 ${residue ?? '(probe 失败)'}`);
    }

    await fillSelector(
        page,
        await findSelector(page, [PODCAST_TITLE_INPUT], '素材标题 input', deps.stepTimeoutMs),
        materialTitle,
    );
    const agreed = String(
        await page.evaluate(`(() => {
            const dialog = [...document.querySelectorAll('.weui-desktop-dialog')].find((d) => d.querySelector('.title_form_wrp'));
            if (!dialog) return 'no-dialog';
            const cb = dialog.querySelector('.audio-upload-dialog_agreement input[type=checkbox]');
            if (!cb) return 'no-box';
            if (!cb.checked) cb.click();
            return cb.checked ? 'checked' : 'unchecked';
        })()`),
    );
    if (agreed !== 'checked') throw new Error(`播客: 服务规则勾选失败 (${agreed})`);
    const save = await findSelector(
        page,
        [
            `${uploadDialog} button.weui-desktop-btn_primary:text-is("保存"):not(.weui-desktop-btn_disabled):not([disabled])`,
        ],
        '音频素材保存 (enabled after cover + title + agreement)',
        90_000,
    );
    // WeChat's failure toasts auto-dismiss in seconds; watch them live around the save click.
    await page.evaluate(
        '(() => {\n  window.__kkToasts = [];\n  new MutationObserver(() => {\n    const t = document.querySelector(".weui-desktop-toast");\n    if (t && t.textContent) window.__kkToasts.push(t.textContent.trim().slice(0, 200));\n  }).observe(document.body, { subtree: true, childList: true, characterData: true });\n})()',
    );
    const saveDiagnostics = `(() => {
    const form = [...document.querySelectorAll(".weui-desktop-dialog")].find((d) => d.querySelector(".title_form_wrp"));
    if (!form) return { form: "gone" };
    const btn = [...form.querySelectorAll("button")].find((b) => (b.textContent ?? "").trim() === "保存");
    return {
        btn: btn ? { html: btn.outerHTML.slice(0, 120), disabled: btn.disabled, offW: btn.offsetWidth } : null,
        fields: [...form.querySelectorAll("input, textarea")].map((f) => ({ cls: String(f.className ?? "").slice(0, 40), v: String(f.value ?? "").slice(0, 30), offW: f.offsetWidth, cb: f.type === "checkbox" ? f.checked : undefined })),
        toasts: (window.__kkToasts ?? []).slice(-3),
    };
})()`;
    const saveBefore = String(await page.evaluate(saveDiagnostics).catch(() => null)).slice(0, 450);
    await clickSelector(page, save, deps.stepTimeoutMs);
    // 保存 closes the upload form; if it stays open the save failed silently — dump the residue
    // (toast/h3s) as evidence instead of waiting on the library row forever.
    const formClosed = await waitUntil(async () => (await page.locator(uploadDialog).count()) === 0, 30_000);
    if (!formClosed) {
        // React may ignore the synthetic-only activation — JS-dispatch a click once more.
        const dispatched = String(
            await page
                .evaluate(
                    '(() => {\n  const form = [...document.querySelectorAll(".weui-desktop-dialog")].find((d) => d.querySelector(".title_form_wrp"));\n  const btn = form && [...form.querySelectorAll("button")].find((b) => (b.textContent ?? "").trim() === "保存");\n  if (!btn) return "no-btn";\n  btn.click();\n  return btn.disabled ? "was-disabled" : "clicked";\n})()',
                )
                .catch(() => null),
        );
        const dispatchClosed = await waitUntil(async () => (await page.locator(uploadDialog).count()) === 0, 10_000);
        if (!dispatchClosed) {
            const after = String(await page.evaluate(saveDiagnostics).catch(() => null)).slice(0, 600);
            throw new Error(`播客: 保存失败 — dispatch=${dispatched} before=${saveBefore} after=${after}`);
        }
    }
    const rowSelector = PODCAST_ROW(materialTitle);
    const rowProbe = `(() => {
        const row = [...document.querySelectorAll('.weui-desktop-dialog li.audio_item_wrp, .weui-desktop-dialog div.audio_item_wrp')].find((r) => (r.textContent ?? '').includes(${JSON.stringify(materialTitle)}));
        return row ? (row.textContent ?? '') : null;
    })()`;
    // Same 40min ceiling as the reuse path (2026-11-12): the measured MP transcode ran past 15min on
    // the daily 30MB episode, so the old 15min cap guaranteed a failed insert and an effect-unknown
    // receipt for a material that was already uploaded. The material is reusable either way, so the
    // upload path now waits exactly as long as the reuse path does.
    const materialReady = await waitUntil(async () => {
        const rowText = (await page.evaluate(rowProbe)) as string | null;
        return rowText !== null && !/转码中|审核中|处理中/.test(rowText);
    }, 40 * 60_000);
    if (!materialReady) {
        const probeNow = String(((await page.evaluate(reuseProbe)) as string | undefined) ?? 'ERR');
        throw new Error(
            `播客: 音频素材 '${materialTitle}' 未在 40min 内完成转码/审核，插入未执行（可重跑）` +
                ` — reuse 窗口 [${reuseHistory.join(',')}] 最近读=${probeNow.slice(0, 30)}`,
        );
    }
    await clickSelector(
        page,
        await findSelector(page, [`${rowSelector} label.audio_item`, rowSelector], '播客素材 row', deps.stepTimeoutMs),
        deps.stepTimeoutMs,
    );
    await clickSelector(
        page,
        await findSelector(page, PODCAST_INSERT, '插入 control', deps.stepTimeoutMs),
        deps.stepTimeoutMs,
    );
    await awaitSaveBar(page, deps);
    await typePodcastTitle(page, deps);
    await insertBody(page, deps, PODCAST_BODY);
    return { warnings: [], titlePath: 'mirror-agreed' as const, enrichWarnings: [] };
}

/**
 * The save bar exists only once a 视频/播客 artifact is attached (§5.1) — waiting for it is the proof
 * the artifact landed, and it fails loud naming the control when it never appears.
 */
async function awaitSaveBar(page: WechatPage, deps: ModeRunDeps): Promise<void> {
    await findSelector(
        page,
        SAVE_DRAFT,
        '保存为草稿 control (it appears only after the media is attached)',
        deps.stepTimeoutMs,
    );
}

/** What composing one mode reported: warnings, the title route, and the 文章 enrichment warnings. */
export interface ComposeReport {
    warnings: string[];
    titlePath: 'absent' | 'mirror-agreed' | 'mirror-unread';
    enrichWarnings: string[];
    capabilityWarnings?: string[];
}

/** Compose the requested mode's post. Exhaustive over {@link ModeInput}. */
async function compose(input: ModeInput, deps: ModeRunDeps, entry: ModeEntry): Promise<ComposeReport> {
    switch (input.operation) {
        case '文章':
            return composeArticle(input, deps, entry);
        case '贴图':
            return composeSticker(input, deps, entry);
        case '视频':
            return composeVideo(input, deps, entry);
        case '播客':
            return composePodcast(input, deps, entry);
    }
}

export function authorOf(content: Content): string {
    // The 作者 field is the byline readers see. The daily stage carries it as `metadata.wechatmp.author`
    // (with the other MP preferences); `metadata.author` is the generic Content field and wins when a
    // producer sets it directly. Reading only the generic one left 请输入作者 empty on every daily run
    // (operator report 2026-10-10).
    const wechatmp = content.metadata?.wechatmp;
    const scoped =
        wechatmp !== null && typeof wechatmp === 'object' && !Array.isArray(wechatmp)
            ? (wechatmp as Record<string, unknown>).author
            : undefined;
    const generic = content.metadata?.author;
    if (typeof generic === 'string' && generic.trim() !== '') return generic.trim();
    return typeof scoped === 'string' ? scoped.trim() : '';
}

function baseMetadata(input: ModeInput, deps: ModeRunDeps, entry: ModeEntry): Record<string, unknown> {
    const cover = coverPath(input);
    return {
        operation: input.operation,
        driver: deps.driver,
        publishStatus: deps.publishStatus,
        profileDir: deps.profileDir,
        artifactPaths: artifactPaths(input),
        entryPath: entry.path,
        editorCreateType: entry.createType,
        editorUrl: sanitizeSessionEvidence(entry.editor.url()),
        ...(cover === undefined ? {} : { coverPath: cover }),
    };
}

/**
 * Save as a draft: settle, click `保存为草稿`, then require an OBSERVED signal.
 *
 * The signal is the 草稿箱 row's `更新于` stamp for this title, observed FRESH — different from the
 * baseline read before the editor opened (MP auto-saves continuously, so a row that already existed
 * says nothing about this save, §5.1). The click is retried (the console drops one that lands while
 * the editor is still settling), but the signal is never assumed: an unobserved save is `ok:false`
 * naming the control, the title and the deadline. `发表` is not clicked on this path at all.
 */
/** The 草稿箱 stamp the console shows for a draft it considers incomplete (0423 R2, 2026-11-22). */
export const INCOMPLETE_DRAFT_MARKER = '图文内容不完整';

export async function saveDraft(
    input: ModeInput,
    deps: ModeRunDeps,
    entry: ModeEntry,
    composed: ComposeReport,
): Promise<Result> {
    const title = titleOf(deps.content);
    // 0423 R2: never click 保存为草稿 on an empty article body. The a2ui-intro run saved a draft whose
    // ProseMirror body read textLen 0 and certified it `succeeded`/`confirmed`.
    if (input.operation === '文章' && bodyOf(deps.content).trim().length > 0) {
        const bodySelector = await findSelector(entry.editor, BODY_BLOCK, 'article body', deps.stepTimeoutMs).catch(
            () => null,
        );
        if (bodySelector === null || (await bodyLength(entry.editor, bodySelector)) === 0)
            return fail(
                'draft confirmation: article body is empty before 保存为草稿 — refusing to save an incomplete draft',
            );
    }
    let control: string | null = null;
    let signal: string | null = null;
    let attempts = 0;
    let residuals = 0;
    const residualDialogs: string[] = [];
    let stampAfter: string | null = deps.draftBaseline.stamp;
    while (signal === null && attempts < deps.submitAttempts) {
        attempts += 1;
        await sleep(deps.submitSettleMs);
        if ((await closeOpenDialogs(entry.editor)) !== 'closed') {
            residuals += 1;
            residualDialogs.push(await openDialogInventory(entry.editor));
            // Refuse to click through an unresolved overlay (0260 R3/AC5): the click would land on
            // the dialog footer again, not 保存为草稿. Retry the cleanup on the next attempt.
            if (attempts < deps.submitAttempts) continue;
            break;
        }
        control = await findSelector(entry.editor, SAVE_DRAFT, '保存为草稿 control', deps.stepTimeoutMs);
        await clickSelector(entry.editor, control, deps.stepTimeoutMs);
        // The editor lives in its own tab, so re-read the console entry page — and ENTER the 草稿箱
        // list first, because the home page does not render the draft rows (live 2026-10-05).
        await deps.entry.goto(deps.entry.url(), { timeout: deps.stepTimeoutMs });
        await openDraftBox(deps.entry, title, deps.stepTimeoutMs, deps.pollMs);
        const outcome = await expectOutcome(
            async () => {
                const stamp = await readDraftStamp(deps.entry, title);
                stampAfter = stamp;
                return stamp !== null && stamp !== deps.draftBaseline.stamp ? stamp : null;
            },
            {
                timeoutMs: deps.draftTimeoutMs,
                label: `draft confirmation '${control}'`,
                pollMs: deps.pollMs,
            },
        );
        if (outcome.ok) signal = outcome.evidence;
    }

    if (signal === null || control === null) {
        if (control === null)
            return fail(
                `draft confirmation: a residual modal refused cleanup after ${attempts} attempt(s), ${residuals} refused cleanup(s) (${residualDialogs.join(' | ') || 'no inventory'}) — '保存为草稿' was not clicked through an unresolved overlay (inventory: ${await openDialogInventory(entry.editor)})`,
            );
        return fail(
            `draft confirmation: '${SAVE_DRAFT[0]}' was clicked ${attempts}× but no fresh 草稿箱 row for '${title}' (its ${DRAFT_STAMP} stamp) was observed within ${deps.draftTimeoutMs}ms (before=${deps.draftBaseline.stamp ?? 'none'}, after=${stampAfter ?? 'none'}, page=${deps.entry.url()}, frames=${await describeFrames(deps.entry, 5)})`,
        );
    }
    if (signal.includes(INCOMPLETE_DRAFT_MARKER))
        return fail(
            `draft confirmation: 草稿箱 row for '${title}' reported '${signal.replace(/\s+/g, ' ').trim()}' — refusing to certify an incomplete draft`,
        );
    return ResultSchema.parse({
        ok: true,
        target: TARGET,
        message: `${TARGET} ${input.operation} draft saved (unpublished) in profile ${deps.profileDir} via '${control}'`,
        metadata: {
            ...baseMetadata(input, deps, entry),
            draftControl: control,
            draftAttempts: attempts,
            draftSignal: `草稿箱:${signal}`,
            draftStampBefore: deps.draftBaseline.stamp,
            draftStampAfter: signal,
            titlePath: composed.titlePath,
            ...(residuals > 0
                ? {
                      warnings: [
                          `保存前清理了 ${residuals} 个残留弹层（${residualDialogs.join(' | ')}），草稿仍保存成功`,
                      ],
                  }
                : {}),
            ...(composed.warnings.length > 0 ? { warnings: composed.warnings } : {}),
            ...(composed.enrichWarnings.length > 0 ? { enrichWarnings: composed.enrichWarnings } : {}),
        },
    });
}

interface PublicDraftSnapshot {
    title: string;
    body: string;
    media: string[];
    cover: string;
    originalUrl: string;
}

interface PublicSaveEvidence {
    saveControl: string;
    canonicalUrl: string;
    canonicalUrlForMetadata: string;
    saveSignal: 'canonical-url-transition+snapshot' | 'persisted-snapshot';
    snapshot: PublicDraftSnapshot;
}

/**
 * The public rail's only native saved-editor readiness signal is the URL the console assigns after
 * `保存为草稿`: an existing appmsg with a concrete `appmsgid` and the editor action. The live
 * console's saved URL omits `isNew` (the CGI draft route may include `isNew=0`), while `isNew=1`
 * is still the unsaved editor and must be rejected. The old home 草稿箱 card is deliberately not
 * used here — the live console has rendered that card on a different surface from the editor, and a
 * row cannot prove that this editor is the latest version.
 */
export function canonicalSavedEditorUrl(value: string): string | null {
    try {
        const url = new URL(value);
        if (url.origin !== 'https://mp.weixin.qq.com' || url.pathname !== '/cgi-bin/appmsg') return null;
        if (url.searchParams.get('action') !== 'edit' || url.searchParams.get('isNew') === '1') return null;
        if ((url.searchParams.get('appmsgid') ?? '').trim() === '') return null;
        return url.toString();
    } catch {
        return null;
    }
}

/** Keep the navigation URL private while retaining a useful, credential-free receipt value. */
function savedEditorUrlForMetadata(value: string): string {
    return sanitizeSessionEvidence(value);
}

/** A read-only DOM snapshot used to prove the saved editor still contains the composed payload. */
const PUBLIC_DRAFT_SNAPSHOT_SCRIPT = `/* __KK_WECHAT_PUBLISH_SNAPSHOT__ */ (() => {
    const norm = (v) => String(v ?? '').replace(/[\\s\\u00a0]+/g, ' ').trim();
    const titleNode = document.querySelector('textarea#title, textarea.js_title');
    const title = titleNode?.value ?? [...document.querySelectorAll('.ProseMirror[data-placeholder*="标题"]')]
        .map((node) => node.textContent ?? '').join(' ');
    const body = [...document.querySelectorAll('.ProseMirror:not([data-placeholder])')]
        .map((node) => (node.textContent ?? '').replace(/[\\s\\u00a0]+/g, ' ').trim()).join('\\n');
    const media = [
        ...document.querySelectorAll(
            '.ProseMirror mp-common-mpaudio, .ProseMirror mpvoice, .ProseMirror [data-mediaid], .ProseMirror audio, .ProseMirror video, .ProseMirror img',
        ),
    ]
        .map((node) => node.getAttribute('data-mediaid') ?? node.getAttribute('data-id') ??
            node.getAttribute('voice_encode_fileid') ?? node.getAttribute('data-src') ?? node.getAttribute('src') ??
            (node.textContent ?? '').replace(/[\\s\\u00a0]+/g, ' ').trim())
        .map(norm).filter((value) => value.length > 0);
    const area = document.querySelector('#js_cover_area');
    const coverNode = area?.querySelector('.js_cover_preview_new img, img, [style*="background-image"], input[type="hidden"]');
    const cover = coverNode?.getAttribute('src') ?? coverNode?.getAttribute('value') ??
        coverNode?.style.backgroundImage ?? '';
    const urlArea = document.querySelector('#js_article_url_area');
    const originalUrl = urlArea?.querySelector('input.js_url_checkbox')?.checked === true
        ? norm(urlArea.querySelector('.article_url_setting')?.textContent) : '';
    return JSON.stringify({ title: norm(title), body, media, cover: norm(cover), originalUrl });
})()`;

function normalizeSnapshotText(value: string): string {
    return value.replace(/[\s\u00a0]+/g, ' ').trim();
}

/** Read only the known title/body/media/cover surfaces; unreadable evidence is never treated as equal. */
export async function readPublicDraftSnapshot(page: WechatPage): Promise<PublicDraftSnapshot | null> {
    try {
        const raw = await page.evaluate(PUBLIC_DRAFT_SNAPSHOT_SCRIPT);
        const parsed = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : raw;
        if (process.env.KK_WECHAT_DEBUG_DIR) {
            try {
                const fs = createNodeFileSystem();
                await fs.ensureDir(process.env.KK_WECHAT_DEBUG_DIR);
                await fs.writeFile(
                    `${process.env.KK_WECHAT_DEBUG_DIR}/snapshot-raw.json`,
                    JSON.stringify({ url: page.url(), raw: typeof raw === 'string' ? raw.slice(0, 4000) : raw }),
                );
            } catch {}
        }
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
        const value = parsed as Record<string, unknown>;
        if (
            typeof value.title !== 'string' ||
            typeof value.body !== 'string' ||
            !Array.isArray(value.media) ||
            value.media.some((item) => typeof item !== 'string') ||
            typeof value.cover !== 'string'
        )
            return null;
        return {
            title: normalizeSnapshotText(value.title),
            body: normalizeSnapshotText(value.body),
            media: value.media.map((item) => normalizeSnapshotText(item)),
            cover: normalizeSnapshotText(value.cover),
            originalUrl: typeof value.originalUrl === 'string' ? normalizeSnapshotText(value.originalUrl) : '',
        };
    } catch (error) {
        if (process.env.KK_WECHAT_DEBUG_DIR) {
            try {
                const fs = createNodeFileSystem();
                await fs.ensureDir(process.env.KK_WECHAT_DEBUG_DIR);
                await fs.writeFile(
                    `${process.env.KK_WECHAT_DEBUG_DIR}/snapshot-error.txt`,
                    `${String(error)}\nurl=${page.url()}\n`,
                );
            } catch {}
        }
        return null;
    }
}

function publicSnapshotDifferences(before: PublicDraftSnapshot, after: PublicDraftSnapshot): string[] {
    const differences: string[] = [];
    if (before.title !== after.title) differences.push('title');
    if (before.body !== after.body) differences.push('body');
    // WeChat re-encodes/resizes uploaded body images on save. Its CDN preserves the opaque asset
    // path but may switch the terminal size variant (`/0` → `/640`), so compare that stable asset
    // identity rather than a transport URL that the platform is expected to rewrite. Audio IDs,
    // local paths, different opaque keys, order, and cardinality remain strict mismatches.
    const beforeMedia = before.media.map(snapshotMediaIdentity);
    const afterMedia = after.media.map(snapshotMediaIdentity);
    if (JSON.stringify(beforeMedia) !== JSON.stringify(afterMedia)) differences.push('media');
    if (before.cover !== after.cover) differences.push('cover');
    if (before.originalUrl !== after.originalUrl) differences.push('originalUrl');
    return differences;
}

/**
 * Preserve every media identity component except WeChat's known CDN size suffix. In particular,
 * query parameters remain part of the comparison so a different format/transform cannot pass as a
 * resize merely because it shares a path prefix.
 */
function snapshotMediaIdentity(value: string): string {
    try {
        const url = new URL(value);
        if (url.hostname !== 'mmbiz.qpic.cn') return value;
        const path = url.pathname.replace(/\/(?:0|300|640|1080)$/, '');
        return `${url.origin}${path}${url.search}${url.hash}`;
    } catch {
        return value;
    }
}

function snapshotValueIsEmpty(value: string): boolean {
    const normalized = normalizeSnapshotText(value).toLowerCase();
    return normalized === '' || normalized === 'url("")' || normalized === "url('')" || normalized === 'url()';
}

/** Partial Vue/Tiptap hydration is retryable; a non-empty changed identity is not. */
function publicSnapshotIsIncomplete(expected: PublicDraftSnapshot, actual: PublicDraftSnapshot): boolean {
    if (!snapshotValueIsEmpty(expected.title) && snapshotValueIsEmpty(actual.title)) return true;
    if (!snapshotValueIsEmpty(expected.body) && snapshotValueIsEmpty(actual.body)) return true;
    // The editor renders a long body progressively; a strict prefix is still hydrating, not a
    // different version (20261104: 查看新草稿 failed on its first non-empty read).
    if (actual.body.length < expected.body.length && expected.body.startsWith(actual.body)) return true;
    if (expected.media.length > actual.media.length) return true;
    if (!snapshotValueIsEmpty(expected.cover) && snapshotValueIsEmpty(actual.cover)) return true;
    if (expected.originalUrl !== '' && actual.originalUrl === '') return true;
    return false;
}

/**
 * The live console can acknowledge 保存为草稿 before media/cover hydration reaches the canonical
 * editor (measured 2026-11-03: five partial reads before the two-media snapshot returned). Reloads
 * are read-only; publication remains impossible until the coherent snapshot matches.
 */
const PUBLIC_SAVED_EDITOR_RELOAD_LIMIT = 6;

export function appmsgIdFromCanonical(value: string): string | null {
    const canonical = canonicalSavedEditorUrl(value);
    if (canonical === null) return null;
    const appmsgId = new URL(canonical).searchParams.get('appmsgid')?.trim();
    return appmsgId && appmsgId.length > 0 ? appmsgId : null;
}

/** Require two consecutive native readiness observations after any editor-version transition. */
export async function waitForPublicEditorReadiness(page: WechatPage, deps: ModeRunDeps): Promise<boolean> {
    let consecutiveSaved = 0;
    return waitUntil(
        async () => {
            const state = await page.evaluate(nativeLayoutSaveStateScript()).catch(() => 'unknown');
            const legacyState =
                state === 'saved'
                    ? 'not-needed'
                    : await page.evaluate(nativeLegacyEditorReadyScript()).catch(() => 'unknown');
            if (state === 'saved' || legacyState === 'ready') {
                consecutiveSaved += 1;
                return consecutiveSaved >= 2;
            }
            // A fresh save transition resets the quiet window; an unreadable state is never idle
            // evidence and must not be allowed to carry a prior saved probe across the gap.
            consecutiveSaved = 0;
            return false;
        },
        Math.min(deps.stepTimeoutMs, 15_000),
        deps.pollMs,
    );
}

/**
 * Save the composed editor once, require its canonical persisted URL, reopen that URL, and compare
 * the persisted surfaces before the one and only public click. A refusal or missing native signal
 * stops before `发表`; no draft-box lookup or blind save retry is safe for the public rail.
 */
export async function savePublicDraft(deps: ModeRunDeps, entry: ModeEntry): Promise<Result | PublicSaveEvidence> {
    const composed = await readPublicDraftSnapshot(entry.editor);
    if (composed === null)
        return fail(
            'public save readiness: the composed editor snapshot (title/body/media/cover) was unreadable; no publish click attempted',
        );

    const platformMetadata = deps.content.metadata?.wechatmp;
    const requestedUrl =
        platformMetadata !== null && typeof platformMetadata === 'object' && 'originalUrl' in platformMetadata
            ? platformMetadata.originalUrl
            : undefined;
    if (typeof requestedUrl === 'string' && normalizeSnapshotText(requestedUrl) !== composed.originalUrl)
        return fail('public save readiness: requested 原文链接 was not committed; no publish click attempted');

    const canonicalUrlBeforeSave = canonicalSavedEditorUrl(entry.editor.url());
    await sleep(deps.submitSettleMs);
    if ((await closeOpenDialogs(entry.editor)) !== 'closed')
        return fail('public save readiness: a residual editor dialog blocked 保存为草稿; no publish click attempted');
    const saveControl = await findSelector(entry.editor, SAVE_DRAFT, '保存为草稿 control', deps.stepTimeoutMs);
    if (!entry.editor.saveDraftAndWait)
        return fail(
            'public save readiness: the native 保存为草稿 acknowledgement probe was unavailable; no publish click attempted',
        );
    try {
        await entry.editor.saveDraftAndWait(saveControl, deps.draftTimeoutMs);
    } catch {
        return fail(
            'public save readiness: native 保存为草稿 was not acknowledged successfully; no publish click attempted',
        );
    }

    let canonicalUrl: string | null = null;
    let refusal: string | null = null;
    const saved = await waitUntil(
        async () => {
            refusal = await readStaleVersionRefusal(asPlaywrightPage(entry.editor)).catch(() => null);
            if (refusal !== null) return true;
            canonicalUrl = canonicalSavedEditorUrl(entry.editor.url());
            return canonicalUrl !== null;
        },
        deps.draftTimeoutMs,
        deps.pollMs,
    );
    if (refusal !== null) return fail(`public save refused by ${TARGET}: ${refusal}; no publish click attempted`);
    if (!saved || canonicalUrl === null) {
        return fail(
            `public save readiness: 保存为草稿 did not expose a canonical saved editor URL (action=edit with appmsgid, not isNew=1) within ${deps.draftTimeoutMs}ms; no publish click attempted`,
        );
    }
    const savedCanonicalUrl = canonicalUrl;

    // A saved editor can already be on an existing canonical URL. That URL is navigation evidence,
    // not proof that this click completed; the persisted snapshot below is the independent save proof.
    await sleep(Math.min(Math.max(deps.pollMs, 25), 500));
    await entry.editor.goto(savedCanonicalUrl, { timeout: deps.stepTimeoutMs });
    let reloaded: PublicDraftSnapshot | null = null;
    let reloadRefusal: string | null = null;
    let reloads = 0;
    let lastReloadAt = Date.now();
    const reloadIntervalMs = Math.min(Math.max(deps.pollMs * 4, 50), 2_000);
    const canonicalUrlWasPreexisting = canonicalUrlBeforeSave === savedCanonicalUrl;
    await waitUntil(
        async () => {
            reloadRefusal = await readStaleVersionRefusal(asPlaywrightPage(entry.editor)).catch(() => null);
            if (reloadRefusal !== null) return true;
            if (canonicalSavedEditorUrl(entry.editor.url()) === null) return false;
            reloaded = await readPublicDraftSnapshot(entry.editor);
            if (reloaded === null) return false;
            const differences = publicSnapshotDifferences(composed, reloaded);
            if (differences.length === 0) return true;
            if (!publicSnapshotIsIncomplete(composed, reloaded)) return true;
            if (reloads >= PUBLIC_SAVED_EDITOR_RELOAD_LIMIT) return true;
            if (Date.now() - lastReloadAt < reloadIntervalMs) return false;
            reloads += 1;
            lastReloadAt = Date.now();
            await entry.editor.goto(savedCanonicalUrl, { timeout: deps.stepTimeoutMs });
            return false;
        },
        deps.draftTimeoutMs,
        deps.pollMs,
    );
    if (reloadRefusal !== null)
        return fail(`public saved-editor refusal by ${TARGET}: ${reloadRefusal}; no publish click attempted`);
    if (reloaded === null)
        return fail(
            `public saved-editor readiness: the canonical editor reopened but its title/body/media/cover snapshot was unreadable within ${deps.draftTimeoutMs}ms; no publish click attempted`,
        );
    const differences = publicSnapshotDifferences(composed, reloaded);
    if (differences.length > 0)
        return fail(
            `public saved editor content mismatch before publication (${differences.join(', ')}); no publish click attempted`,
        );

    // The canonical snapshot can become readable before the editor's own autosave finishes. A
    // mass-send click in that interval is rejected by WeChat as a stale draft even though every
    // persisted field already matches; require two consecutive native readiness probes before handing
    // control to publishContent. The v2 rail accepts 已保存; the measured legacy editor has its own
    // explicit manual-save markers. A saving → saved transition and an already-idle editor are accepted;
    // this is a readiness guard, not a publish retry.
    const autoSaveSettled = await waitForPublicEditorReadiness(entry.editor, deps);
    if (!autoSaveSettled)
        return fail(
            `public saved-editor readiness: native 保存状态 did not provide two consecutive recognized readiness probes within ${Math.min(deps.stepTimeoutMs, 15_000)}ms; no publish click attempted`,
        );
    return {
        saveControl,
        canonicalUrl: savedCanonicalUrl,
        canonicalUrlForMetadata: savedEditorUrlForMetadata(savedCanonicalUrl),
        saveSignal: canonicalUrlWasPreexisting ? 'persisted-snapshot' : 'canonical-url-transition+snapshot',
        snapshot: composed,
    };
}

interface StaleVersionRecovery {
    editor: WechatPage;
    canonicalUrl: string;
    canonicalUrlForMetadata: string;
}

/**
 * Follow only the platform's known pre-confirmation stale-version escape hatch. This performs no
 * save and never retries an unknown outcome: 查看新草稿 is the one measured action that switches the
 * editor to the platform's latest persisted version before a second initial 发表 click.
 */
export async function recoverStaleVersion(
    deps: ModeRunDeps,
    entry: ModeEntry,
    saved: PublicSaveEvidence,
): Promise<Result | StaleVersionRecovery> {
    const expectedAppmsgId = appmsgIdFromCanonical(saved.canonicalUrl);
    if (expectedAppmsgId === null)
        return fail('public stale-version recovery: the saved editor identity was not canonical; no retry attempted');

    const latest = await findUniqueVisibleSelector(
        entry.editor,
        PUBLISH_VIEW_LATEST,
        Math.min(CONFIRM_TIMEOUT_MS, deps.stepTimeoutMs),
        deps.pollMs,
    );
    if (latest.selector === undefined)
        return fail(`public stale-version recovery: 查看新草稿 was ${latest.reason}; no second 发表 click attempted`);

    const before = deps.pages().length;
    try {
        await clickSelector(entry.editor, latest.selector, deps.stepTimeoutMs);
    } catch {
        return fail('public stale-version recovery: 查看新草稿 could not be clicked; no second 发表 click attempted');
    }
    const latestEditor =
        (await followNewPage(deps.pages, before, Math.min(deps.stepTimeoutMs, CONFIRM_TIMEOUT_MS))) ?? entry.editor;

    let latestCanonicalUrl: string | null = null;
    const canonicalReady = await waitUntil(
        async () => {
            latestCanonicalUrl = canonicalSavedEditorUrl(latestEditor.url());
            if (latestCanonicalUrl === null) return false;
            // A click that leaves the original stale dialog visible is not a version transition. Do
            // not accept the unchanged editor's matching snapshot as latest-version evidence.
            const refusal = await readStaleVersionRefusal(asPlaywrightPage(latestEditor)).catch(() => '__unreadable__');
            return refusal === null;
        },
        deps.draftTimeoutMs,
        deps.pollMs,
    );
    if (!canonicalReady || latestCanonicalUrl === null)
        return fail(
            'public stale-version recovery: 查看新草稿 did not expose a canonical saved editor route; no second 发表 click attempted',
        );

    const actualAppmsgId = appmsgIdFromCanonical(latestCanonicalUrl);
    if (actualAppmsgId !== expectedAppmsgId)
        return fail(
            `public stale-version recovery: 查看新草稿 opened appmsgid=${actualAppmsgId ?? 'unknown'}, expected appmsgid=${expectedAppmsgId}; no second 发表 click attempted`,
        );

    let latestSnapshot: PublicDraftSnapshot | null = null;
    let differences: string[] = [];
    const snapshotSettled = await waitUntil(
        async () => {
            latestSnapshot = await readPublicDraftSnapshot(latestEditor);
            if (latestSnapshot === null) return false;
            differences = publicSnapshotDifferences(saved.snapshot, latestSnapshot);
            // Partial hydration may still fill empty media/body/cover fields. A non-empty changed
            // identity is final evidence of a different latest version and must stop immediately.
            return differences.length === 0 || !publicSnapshotIsIncomplete(saved.snapshot, latestSnapshot);
        },
        deps.draftTimeoutMs,
        deps.pollMs,
    );
    if (!snapshotSettled || latestSnapshot === null)
        return fail(
            'public stale-version recovery: latest editor snapshot was unreadable; no second 发表 click attempted',
        );
    // TS narrows the closure-assigned `let` to never after the null guard; re-read it through a cast.
    const latestBody = (latestSnapshot as PublicDraftSnapshot).body;
    if (differences.length > 0)
        return fail(
            `public stale-version recovery: latest editor content mismatch (${differences.join(', ')}; body ${latestBody.length}/${saved.snapshot.body.length} chars); no second 发表 click attempted`,
        );

    if (!(await waitForPublicEditorReadiness(latestEditor, deps)))
        return fail(
            'public stale-version recovery: latest editor did not provide two consecutive recognized readiness probes; no second 发表 click attempted',
        );

    return {
        editor: latestEditor,
        canonicalUrl: latestCanonicalUrl,
        canonicalUrlForMetadata: savedEditorUrlForMetadata(latestCanonicalUrl),
    };
}

/**
 * The platform's own answer after 发表: its success marker, or one of the recorded refusal/hint lines
 * (§5, §5.3) which are relayed as the actionable message the operator needs.
 */
async function publishOutcome(page: WechatPage): Promise<string | null> {
    const success = await readScopedSignal(asPlaywrightPage(page), PUBLISH_SUCCESS);
    if (success !== null) return `sent:${success}`;
    const refusal = await readScopedSignal(asPlaywrightPage(page), PLATFORM_REFUSAL);
    if (refusal !== null) return `refused:${refusal}`;
    return null;
}

interface VisibleSelectorProbe {
    selector?: string;
    reason: 'missing' | 'ambiguous';
}

interface PublicConfirmation {
    finalSelector: string;
    notifySubscribers: boolean | null;
    notifySubscribersPolicy: 'preserve' | 'disabled';
}

interface PreconfirmationStaleVersion {
    kind: 'stale-version';
    refusal: string;
}

/**
 * Resolve one visible control without allowing a hidden/duplicate match to become a click target.
 * The live console can leave old dialog nodes mounted, so a first-match helper is unsafe here.
 */
async function findUniqueVisibleSelector(
    page: WechatPage,
    selectors: readonly string[],
    timeoutMs: number,
    pollMs: number,
): Promise<VisibleSelectorProbe> {
    let reason: VisibleSelectorProbe['reason'] = 'missing';
    let selector: string | undefined;
    const found = await waitUntil(
        async () => {
            for (const candidate of selectors) {
                const locator = page.locator(candidate);
                const count = await locator.count().catch(() => 0);
                if (count > 1) {
                    reason = 'ambiguous';
                    return true;
                }
                if (count !== 1) continue;
                const visible = await locator
                    .first()
                    .isVisible()
                    .catch(() => false);
                if (!visible) continue;
                selector = candidate;
                return true;
            }
            return false;
        },
        timeoutMs,
        pollMs,
    );
    return found && selector !== undefined ? { selector, reason } : { reason };
}

export async function readPublishNotifySubscribers(page: WechatPage): Promise<boolean | null> {
    try {
        const value = await page.evaluate(PUBLISH_NOTIFY_STATE_SCRIPT);
        return typeof value === 'boolean' ? value : null;
    } catch {
        return null;
    }
}

export function shouldNotifySubscribers(content: Content): boolean {
    const wechatmp = content.metadata?.wechatmp;
    if (wechatmp === null || typeof wechatmp !== 'object' || Array.isArray(wechatmp)) return true;
    return (wechatmp as Record<string, unknown>).notifySubscribers !== false;
}

/**
 * Complete the measured mass-send dialog exactly once. The opt-out is deliberately stricter than
 * the default policy: if 群发通知 cannot be uniquely observed as ON and then OFF, stop before the
 * final 发表 click so a daily run cannot silently consume the next notification quota. The returned
 * state is the platform's actual pre-click switch value; the policy is recorded separately because
 * the default preserves an already-OFF platform setting rather than enabling notifications.
 */
export async function confirmPublicPublish(
    page: WechatPage,
    notifySubscribers: boolean,
    stepTimeoutMs: number,
    pollMs: number,
): Promise<Result | PublicConfirmation | PreconfirmationStaleVersion> {
    // Not CONFIRM_TIMEOUT_MS: this dialog runs a server-side check before it mounts (3.6s on an idle
    // editor, 2026-11-04), so a 5s cap reported it missing on 2026-11-03/04. Waiting costs nothing
    // irreversible — no click happens until the dialog is uniquely observed.
    const confirmationTimeoutMs = stepTimeoutMs;
    const dialog = await findUniqueVisibleSelector(page, PUBLISH_DIALOG, confirmationTimeoutMs, pollMs);
    if (dialog.selector === undefined) {
        if (dialog.reason === 'missing') {
            const refusal = await readStaleVersionRefusal(asPlaywrightPage(page)).catch(() => null);
            if (refusal !== null) return { kind: 'stale-version', refusal };
        }
        return fail(`public confirmation: the 发表 dialog was ${dialog.reason}; no final publish click attempted`);
    }

    let observedNotifySubscribers: boolean | null = null;
    if (!notifySubscribers) {
        const toggle = await findUniqueVisibleSelector(page, PUBLISH_NOTIFY_TOGGLE, confirmationTimeoutMs, pollMs);
        if (toggle.selector === undefined)
            return fail(
                `public confirmation: 群发通知 switch was ${toggle.reason === 'missing' ? 'unavailable' : 'ambiguous'}; no final publish click attempted`,
            );
        const before = await readPublishNotifySubscribers(page);
        if (before === null)
            return fail('public confirmation: 群发通知 switch state was unreadable; no final publish click attempted');
        if (before) await clickSelector(page, toggle.selector, stepTimeoutMs);
        const off = await waitUntil(
            async () => (await readPublishNotifySubscribers(page)) === false,
            confirmationTimeoutMs,
            pollMs,
        );
        if (!off)
            return fail('public confirmation: 群发通知 switch did not verify OFF; no final publish click attempted');
    }

    const final = await findUniqueVisibleSelector(page, PUBLISH_FINAL, confirmationTimeoutMs, pollMs);
    if (final.selector === undefined)
        return fail(`public confirmation: final 发表 button was ${final.reason}; no final publish click attempted`);
    observedNotifySubscribers = await readPublishNotifySubscribers(page);
    if (!notifySubscribers && observedNotifySubscribers !== false)
        return fail(
            'public confirmation: 群发通知 switch did not remain verifiably OFF; no final publish click attempted',
        );
    await clickSelector(page, final.selector, stepTimeoutMs);
    return {
        finalSelector: final.selector,
        notifySubscribers: observedNotifySubscribers,
        notifySubscribersPolicy: notifySubscribers ? 'preserve' : 'disabled',
    };
}

/**
 * Publish. Reached only for an explicit `publishStatus: 'public'` — the transport refuses every
 * other value before a browser opens. The final confirmation is irreversible and is clicked once;
 * the only pre-confirmation recovery is the bounded, native 查看新草稿 transition handled below.
 * An unobserved final send is never repeated because a second click could duplicate the message.
 */
export async function publishContent(
    input: ModeInput,
    deps: ModeRunDeps,
    entry: ModeEntry,
    composed: ComposeReport,
): Promise<Result> {
    // The persisted editor snapshot is an article-only readiness contract. The other console
    // operations historically publish directly after composition; routing them through the article
    // save probe would reject valid media posts when that probe is unavailable or intentionally fails.
    const saved = input.operation === '文章' ? await savePublicDraft(deps, entry) : undefined;
    if (saved !== undefined && 'ok' in saved) return saved;
    const notifySubscribers = shouldNotifySubscribers(deps.content);
    let staleVersionRecoveryCount = 0;
    let finalSavedEditorUrl = saved?.canonicalUrlForMetadata;
    await sleep(deps.submitSettleMs);
    const control = await findSelector(entry.editor, PUBLISH_SEND, '发表 control', deps.stepTimeoutMs);
    const urlBefore = entry.editor.url();
    await clickSelector(entry.editor, control, deps.stepTimeoutMs);
    let confirmation = await confirmPublicPublish(entry.editor, notifySubscribers, deps.stepTimeoutMs, deps.pollMs);
    if ('ok' in confirmation) return confirmation;
    if ('kind' in confirmation) {
        if (saved === undefined)
            return fail(
                `public confirmation: ${confirmation.refusal}; no canonical saved-editor evidence was available for recovery; no second 发表 click attempted`,
            );
        const recovered = await recoverStaleVersion(deps, entry, saved);
        if ('ok' in recovered) return recovered;
        entry.editor = recovered.editor;
        finalSavedEditorUrl = recovered.canonicalUrlForMetadata;
        staleVersionRecoveryCount = 1;
        const retryControl = await findSelector(
            entry.editor,
            PUBLISH_SEND,
            '发表 control after 查看新草稿',
            deps.stepTimeoutMs,
        );
        await clickSelector(entry.editor, retryControl, deps.stepTimeoutMs);
        confirmation = await confirmPublicPublish(entry.editor, notifySubscribers, deps.stepTimeoutMs, deps.pollMs);
        if ('ok' in confirmation) return confirmation;
        if ('kind' in confirmation)
            return fail(
                `public confirmation: ${confirmation.refusal} after bounded 查看新草稿 recovery; no final publish click attempted`,
            );
    }

    const outcome = await expectOutcome(() => publishOutcome(entry.editor), {
        timeoutMs: deps.stepTimeoutMs,
        label: `publish confirmation '${control}'`,
        pollMs: deps.pollMs,
    });
    if (!outcome.ok) {
        return fail(
            `publish submission: state unknown — '${control}' was clicked from ${urlBefore} but neither the platform's success marker nor one of its recorded refusals was observed within ${deps.stepTimeoutMs}ms (now ${entry.editor.url()}). Check the ${TARGET} console before retrying: a retry could publish twice.`,
        );
    }
    if (outcome.evidence.startsWith('refused:')) {
        return fail(`publish refused by ${TARGET}: ${outcome.evidence.slice('refused:'.length)}`);
    }
    return ResultSchema.parse({
        ok: true,
        target: TARGET,
        message: `${TARGET} ${input.operation} published`,
        metadata: {
            ...baseMetadata(input, deps, entry),
            ...(saved === undefined
                ? {}
                : {
                      draftSaveControl: saved.saveControl,
                      savedEditorUrl: finalSavedEditorUrl ?? saved.canonicalUrlForMetadata,
                      draftSaveSignal: saved.saveSignal,
                      staleVersionRecoveryCount,
                  }),
            publishControl: control,
            finalPublishControl: confirmation.finalSelector,
            notifySubscribers: confirmation.notifySubscribers,
            notifySubscribersPolicy: confirmation.notifySubscribersPolicy,
            publishSignal: outcome.evidence,
            titlePath: composed.titlePath,
            ...(composed.warnings.length > 0 ? { warnings: composed.warnings } : {}),
            ...(composed.enrichWarnings.length > 0 ? { enrichWarnings: composed.enrichWarnings } : {}),
        },
    });
}

/**
 * Text inventory of whatever modal is still open on `page` — the diagnostic a blocked submit click
 * needs (2026-10-12: `保存为草稿` was covered by a dialog footer for 30 s and the failure named only
 * the Playwright timeout). Covers the inner dialog and the overlay wrapper, both of which can be the
 * element that intercepts pointer events.
 */
export async function openDialogInventory(page: WechatPage): Promise<string> {
    const raw = await page
        .evaluate(
            `[...document.querySelectorAll('.weui-desktop-dialog, .weui-desktop-dialog__wrp')]` +
                `.filter((d) => d.offsetWidth).map((d) => (d.className || '') + ' :: ' + ` +
                `(d.innerText || '').replace(/\\s+/g, ' ').slice(0, 160)).join(' || ')`,
        )
        .catch(() => '');
    return typeof raw === 'string' ? raw.slice(0, 600) : '';
}

/**
 * The task 0290 CGI draft route: eligible plain 文章 drafts dispatch through the console page's own
 * operate_appmsg subpath (./cgi-draft on the 0289 media pipeline) without ever entering the DOM
 * editor. Ineligible content or an invalid required cover returns undefined BEFORE any dispatch, so
 * the DOM flow keeps every advanced feature; once the route is taken it NEVER retries and NEVER
 * falls back to DOM — an unverifiable create is an ambiguous submission, reported as ok:false only.
 */
async function runCgiDraft(input: ModeInput, deps: ModeRunDeps): Promise<Result | undefined> {
    if (input.operation !== '文章') return undefined; // narrow the ModeInput union (runMode already gates this)
    try {
        assertEligibleCgiDraft(deps.content);
    } catch (error) {
        // Advanced metadata (e.g. metadata.wechatmp.*) is the DOM flow's input by design — a silent
        // hand-back, no warning. Any other eligibility throw would be a library bug: fail loud.
        if (error instanceof WechatCgiDraftError && error.code === 'ineligible') return undefined;
        throw error;
    }
    const metadata = deps.content.metadata ?? {};
    const bodyImages = input.images; // already resolved + validated by modes.resolveBodyImages pre-runMode
    // Cover parity, most explicit first: the channel's own `coverPath`, the repo-wide `coverImage`
    // convention, then the first body image (默认首图为封面). A cover-only article — the shape
    // `publish:article --cover` produces — is dispatched here too: it has no body image, and the DOM
    // flow can only resolve a cover that already sits in 图片库 (daily audio rail), so leaving it to
    // the DOM flow lost the cover outright (2026-11-12).
    const cover =
        typeof metadata.coverPath === 'string' && metadata.coverPath.length > 0
            ? metadata.coverPath
            : typeof metadata.coverImage === 'string' && metadata.coverImage.length > 0
              ? metadata.coverImage
              : (bodyImages[0] ?? '');
    if (cover === '') return undefined;
    try {
        await readLocalImageBytes(cover); // still local-only: validates readable, nonempty, ≤10 MiB, known mime
    } catch {
        return undefined;
    }
    // Plain-article body images ride the 0289 media pipeline (P2 fix: they are never silently
    // dropped — the DOM path attaches these same files). localImages maps img src → local path;
    // prepareArticleMedia reads + uploads each (src values are raw paths so they match keys).
    const localImages: Record<string, string> = {};
    for (const path of bodyImages) localImages[path] = path;
    let bodyMarkdown = bodyOf(deps.content);
    try {
        const prepared = await prepareMermaidImages(bodyMarkdown, { channel: 'wechatmp-pub' });
        bodyMarkdown = prepared.markdown;
        for (const image of prepared.images) localImages[image.path] = image.path;
    } catch (error) {
        return ResultSchema.parse({
            ok: false,
            target: TARGET,
            error: error instanceof Error ? error.message : String(error),
            metadata: { operation: input.operation, publishStatus: deps.publishStatus, stage: 'media-preparation' },
        });
    }
    const imageBlock = bodyImages.map((path) => `<img src="${path}">`).join('');
    let session: Awaited<ReturnType<typeof extractWechatCgiSession>>;
    try {
        session = await extractWechatCgiSession(deps.entry);
    } catch (error) {
        // Session extraction runs BEFORE any mutation, so handing back to the DOM flow cannot leave a
        // half-created draft behind. The no-fallback rule protects a dispatched create, not this step —
        // and a console build whose inline ticket/user_name fields are absent would otherwise turn
        // every plain article into a hard failure (measured 2026-11-12).
        if (error instanceof WechatCgiDraftError && error.stage === 'extract-session') return undefined;
        throw error;
    }
    try {
        let media: WechatArticleMedia;
        try {
            media = await prepareArticleMedia(deps.entry, session, {
                html: imageBlock + markdownToWechatHtml(bodyMarkdown, { allowLocalImages: true }),
                coverPath: cover,
                localImages,
            });
        } catch (error) {
            // 0289 media vocabulary failing inside this branch is dispatch-side (never retried, never
            // DOM-fallback); report it in the branch's own shape with the pre-create stage.
            if (error instanceof WechatCgiDraftError) throw error;
            return ResultSchema.parse({
                ok: false,
                target: TARGET,
                error: error instanceof Error ? error.message : String(error),
                metadata: { operation: input.operation, publishStatus: deps.publishStatus, stage: 'media-preparation' },
            });
        }
        const draft = await createWechatArticleDraft(deps.entry, session, deps.content, media);
        return ResultSchema.parse({
            ok: true,
            target: TARGET,
            // The verified draft id read back from the appmsg list receipt (Design R3).
            id: draft.appMsgId,
            // The canonical edit route: no token in it, so the URL is secret-free by construction.
            url: `https://mp.weixin.qq.com${draft.editPath}`,
            metadata: {
                operation: input.operation,
                publishStatus: deps.publishStatus,
                stage: 'draft-created',
                appMsgId: draft.appMsgId,
                coverFileIds: [media.cover.wide.fileId, media.cover.square.fileId],
                cdnMigratedImages: media.images.length,
            },
        });
    } catch (error) {
        // Only WechatCgiDraftError can reach this outer catch (media vocabulary is wrapped by the
        // inner media-preparation catch above); anything else is a library bug — propagate loudly.
        if (!(error instanceof WechatCgiDraftError)) throw error;
        return ResultSchema.parse({
            ok: false,
            target: TARGET,
            error: error.message,
            metadata: {
                operation: input.operation,
                publishStatus: deps.publishStatus,
                stage: error.stage,
                ...(error.metadata.ambiguousSubmission === true ? { ambiguousSubmission: true } : {}),
                // 0406 R4: the duplicate refusal dispatched nothing, so the row is honestly
                // `effect: none` — a bounded retry (not an operator resend) is the right next step.
                ...(error.code === 'duplicate-draft'
                    ? { itcDelivery: { schemaVersion: 1, effect: 'none' as const } }
                    : {}),
            },
        });
    }
}

/**
 * Run one validated operation end to end: enter its mode, compose the post, then take it to a draft
 * or — only on an explicit live request — publish it.
 */
export async function runMode(input: ModeInput, deps: ModeRunDeps): Promise<Result> {
    // The CGI draft branch runs BEFORE mode entry and consumes neither enterMode nor compose.
    if (input.operation === '文章' && deps.publishStatus === 'draft') {
        const cgi = await runCgiDraft(input, deps);
        if (cgi !== undefined) return cgi;
        try {
            const token = await resolveConsoleToken(deps.entry);
            if (token === undefined) throw new Error('pre-create-lookup: no session token to derive its route');
            await assertNoDuplicateDraft(deps.entry, token, titleOf(deps.content));
        } catch (error) {
            return failNoEffect(error instanceof Error ? error.message : String(error));
        }
    }
    let entry: ModeEntry;
    let composed: ComposeReport;
    try {
        entry = await enterMode(deps, input.operation);
        composed = await compose(input, deps, entry);
    } catch (error) {
        // Nothing has been saved yet: entry and compose only fill the editor (the 文章 draft is saved
        // later by saveDraft), so a throw here is retryable rather than an unknown-effect send.
        return failNoEffect(error instanceof Error ? error.message : String(error));
    }
    // 2026-10-12: a throw from the submit step drops every diagnostic the compose phase collected —
    // a leaked settings dialog blocked 保存为草稿 on the daily run and the failure Result carried only
    // the Playwright timeout, so the stuck step had to be rediscovered by hand. Ride them on the error.
    const diagnostics = [...composed.warnings, ...composed.enrichWarnings];
    try {
        const result =
            deps.publishStatus === 'public'
                ? await publishContent(input, deps, entry, composed)
                : await saveDraft(input, deps, entry, composed);
        if (!result.ok && diagnostics.length > 0) {
            return { ...result, error: `${result.error} — compose diagnostics: ${diagnostics.join(' | ')}` };
        }
        // Requested enrichment that did not take is a FAILURE, not a warning (2026-11-15).
        // WECHATMP_ALLOW_PARTIAL_ENRICH=1 tolerates ONLY account capability refusals (赞赏账户,
        // 原文链接行不存在) — never real non-capability failures (音频, 原创声明, 原文链接保存失败,
        // 合集, 创作来源).
        const capabilitySet = new Set(composed.capabilityWarnings ?? []);
        const blockingEnrichWarnings = composed.enrichWarnings.filter((warning) => !capabilitySet.has(warning));
        const partialAllowed = process.env.WECHATMP_ALLOW_PARTIAL_ENRICH === '1';
        const fatalEnrichWarnings = partialAllowed ? blockingEnrichWarnings : composed.enrichWarnings;
        if (result.ok && fatalEnrichWarnings.length > 0) {
            const capabilityOnly = blockingEnrichWarnings.length === 0;
            return {
                ...result,
                ok: false,
                error: `draft saved but enrichment did not apply — ${fatalEnrichWarnings.join(' | ')}${
                    capabilityOnly ? ' (set WECHATMP_ALLOW_PARTIAL_ENRICH=1 to accept a partial draft)' : ''
                }`,
            };
        }
        return result;
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const blocked = await openDialogInventory(entry.editor);
        const carried = [
            ...(diagnostics.length > 0 ? [`compose diagnostics: ${diagnostics.join(' | ')}`] : []),
            ...(blocked !== '' ? [`open dialogs at submit: ${blocked}`] : []),
        ];
        if (carried.length === 0) throw error;
        throw new Error(`${message} — ${carried.join(' — ')}`);
    }
}

/**
 * Harvested subset of wt md-to-wechat: headings, paragraphs, fenced code, lists, inline.
 * TypeScript only — no Python, no theme CLI.
 *
 * Kept instead of the shared `markdownToHtml` because the two differ on safety, measured on Bun
 * 1.3.14 and again on 1.4.3: `Bun.markdown.html` passes raw HTML straight through (`<script>` included) and renders
 * `javascript:` link destinations, while this renderer escapes text and refuses non-http(s) link
 * schemes (R9). The *insertion* is the shared `pasteHtml` either way, so the ADR-029 rail holds.
 */
const MARKDOWN_LOCAL_IMAGE_RE = /!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;

export async function clearScratchEditor(page: WechatPage): Promise<void> {
    await page
        .evaluate(
            `(() => {
                const selectors = ${JSON.stringify(BODY_BLOCK)};
                for (const sel of selectors) {
                    const el = document.querySelector(sel);
                    if (el && typeof el.focus === 'function') {
                        el.focus();
                        document.execCommand('selectAll', false);
                        document.execCommand('delete', false);
                        return true;
                    }
                }
                return false;
            })()`,
        )
        .catch(() => {});
}

export async function localMarkdownImagesOf(
    content: Content,
    bodyOverride?: string,
): Promise<Array<{ rawSrc: string; path: string }>> {
    const body = bodyOverride ?? bodyOf(content);
    const fs = createNodeFileSystem();
    const out: Array<{ rawSrc: string; path: string }> = [];
    const seen = new Set<string>();
    const coverPath =
        (content.metadata?.wechatmp as { coverPath?: unknown } | undefined)?.coverPath ?? content.metadata?.coverImage;
    const workDir = content.metadata?.workDir;

    for (const match of body.matchAll(MARKDOWN_LOCAL_IMAGE_RE)) {
        const rawSrc = match[1];
        if (!rawSrc || /^(https?:\/\/|data:)/i.test(rawSrc) || seen.has(rawSrc)) continue;
        seen.add(rawSrc);
        const candidates: string[] = [];
        if (isAbsolute(rawSrc)) {
            candidates.push(rawSrc);
        } else {
            if (typeof workDir === 'string' && workDir.trim() !== '') {
                candidates.push(join(workDir, rawSrc));
            }
            if (typeof coverPath === 'string' && isAbsolute(coverPath)) {
                const coverDir = dirname(coverPath);
                candidates.push(join(coverDir, rawSrc), join(dirname(coverDir), rawSrc));
            }
            candidates.push(join(process.cwd(), rawSrc));
        }
        for (const candidate of candidates) {
            if (await fs.exists(candidate)) {
                out.push({ rawSrc, path: candidate });
                break;
            }
        }
    }
    return out;
}

const TABLE_SEP_RE = /^\s*\|?(?:\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$/;

function splitTableRow(line: string): string[] {
    const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
    return trimmed.split('|').map((cell) => cell.trim());
}

function tableCellHtml(text: string): string {
    return escapeHtml(text)
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/\*([^*]+)\*/g, '<em>$1</em>')
        .replace(/`([^`]+)`/g, '<code>$1</code>');
}

function buildTableCardHtml(headers: string[], rows: string[][]): string {
    const ths = headers.map((h) => `<th>${tableCellHtml(h)}</th>`).join('');
    const trs = rows
        .map((cells) => `<tr>${headers.map((_h, idx) => `<td>${tableCellHtml(cells[idx] ?? '')}</td>`).join('')}</tr>`)
        .join('');
    return `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;padding:16px;background:#ffffff;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Helvetica Neue",sans-serif;}
#kk-table-card{display:inline-block;min-width:720px;max-width:960px;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;box-shadow:0 2px 8px rgba(15,23,42,0.06);}
table{border-collapse:collapse;width:100%;font-size:15px;line-height:1.55;color:#1e293b;background:#ffffff;}
thead tr{background:#f1f5f9;}
th{padding:12px 16px;text-align:left;font-weight:600;color:#0f172a;border-bottom:2px solid #cbd5e1;}
td{padding:11px 16px;text-align:left;border-top:1px solid #e2e8f0;vertical-align:top;}
tbody tr:nth-child(even){background:#f8fafc;}
code{background:#f1f5f9;padding:1px 5px;border-radius:4px;font-size:13.5px;}
</style></head><body><div id="kk-table-card"><table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></div></body></html>`;
}

/**
 * Render GFM markdown tables to crisp PNG cards via the active browser context so WeChat MP's
 * ProseMirror paste sanitizer cannot strip `<table>` elements into flat paragraphs.
 */
async function renderMarkdownTablesToPng(page: WechatPage, markdown: string, outDir: string): Promise<string> {
    const pwPage = page as unknown as {
        context?: () => { newPage?: () => Promise<Page> };
    };
    if (typeof pwPage.context !== 'function') return markdown;
    const ctx = pwPage.context();
    if (!ctx || typeof ctx.newPage !== 'function') return markdown;

    const lines = markdown.replace(/\r\n/g, '\n').split('\n');
    const blocks: Array<{ start: number; end: number; headers: string[]; rows: string[][] }> = [];
    let inCode = false;
    for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i] ?? '';
        if (line.startsWith('```')) {
            inCode = !inCode;
            continue;
        }
        if (inCode) continue;
        const trimmed = line.trim();
        if (trimmed.startsWith('|') && i + 1 < lines.length && TABLE_SEP_RE.test(lines[i + 1] ?? '')) {
            const start = i;
            const headers = splitTableRow(trimmed);
            const rows: string[][] = [];
            i += 2;
            while (i < lines.length && (lines[i] ?? '').trim().startsWith('|')) {
                rows.push(splitTableRow(lines[i] ?? ''));
                i += 1;
            }
            blocks.push({ start, end: i, headers, rows });
            i -= 1;
        }
    }
    if (blocks.length === 0) return markdown;

    await createNodeFileSystem().ensureDir(outDir);
    const outLines: string[] = [];
    let cursor = 0;
    const renderPage = await ctx.newPage();
    try {
        await renderPage.setViewportSize({ width: 1024, height: 800 });
        for (let idx = 0; idx < blocks.length; idx += 1) {
            const block = blocks[idx];
            if (!block) continue;
            outLines.push(...lines.slice(cursor, block.start));
            const pngPath = join(outDir, `wechat-table-${idx + 1}.png`);
            await renderPage.setContent(buildTableCardHtml(block.headers, block.rows), { waitUntil: 'load' });
            await renderPage.locator('#kk-table-card').screenshot({ path: pngPath, type: 'png' });
            outLines.push(`![table-${idx + 1}](${pngPath})`);
            cursor = block.end;
        }
        outLines.push(...lines.slice(cursor));
    } finally {
        await renderPage.close().catch(() => {});
    }
    return outLines.join('\n');
}

export function markdownToWechatHtml(markdown: string, options: { allowLocalImages?: boolean } = {}): string {
    const lines = markdown.replace(/\r\n/g, '\n').split('\n');
    const out: string[] = [];
    let inCode = false;
    let code: string[] = [];
    let listType: 'ul' | 'ol' | null = null;

    const closeList = (): void => {
        if (listType) {
            out.push(`</${listType}>`);
            listType = null;
        }
    };

    const inline = (text: string): string =>
        escapeHtml(text)
            .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
            .replace(/\*([^*]+)\*/g, '<em>$1</em>')
            .replace(/`([^`]+)`/g, '<code>$1</code>')
            // `href` is already HTML-escaped (inline() escapes before replacing), so a `"` can no
            // longer close the attribute. The scheme allowlist is still required: escaping does not
            // neutralise `javascript:`. Non-http(s) links degrade to their label text.
            .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_m, alt: string, href: string) =>
                /^https?:\/\//i.test(href) ||
                (options.allowLocalImages === true && !/^(?:javascript|data|vbscript):/i.test(href))
                    ? `<img src="${href}" alt="${alt}" />`
                    : alt,
            )
            .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, text: string, href: string) =>
                /^https?:\/\//i.test(href) ? `<a href="${href}">${text}</a>` : text,
            );

    for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i] ?? '';
        if (line.startsWith('```')) {
            if (inCode) {
                out.push(
                    `<pre style="overflow-x:auto;max-width:100%;"><code>${escapeHtml(code.join('\n'))}</code></pre>`,
                );
                code = [];
                inCode = false;
            } else {
                closeList();
                inCode = true;
            }
            continue;
        }
        if (inCode) {
            code.push(line);
            continue;
        }
        const trimmed = line.trim();
        if (trimmed.startsWith('|') && i + 1 < lines.length && TABLE_SEP_RE.test(lines[i + 1] ?? '')) {
            closeList();
            const headers = splitTableRow(trimmed);
            out.push('<ul>');
            i += 2;
            while (i < lines.length && (lines[i] ?? '').trim().startsWith('|')) {
                const cells = splitTableRow(lines[i] ?? '');
                const lead = inline(cells[0] ?? '');
                const pairs: string[] = [];
                for (let c = 1; c < headers.length; c += 1) {
                    const h = inline(headers[c] ?? '');
                    const val = inline(cells[c] ?? '');
                    if (val) pairs.push(h ? `${h}: ${val}` : val);
                }
                out.push(`<li><strong>${lead}</strong>${pairs.length > 0 ? ` — ${pairs.join(' ｜ ')}` : ''}</li>`);
                i += 1;
            }
            i -= 1;
            out.push('</ul>');
            continue;
        }
        if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
            closeList();
            out.push('<hr />');
            continue;
        }
        const heading = line.match(/^(#{1,6})\s+(.+)$/);
        if (heading?.[1] && heading[2]) {
            closeList();
            const level = Math.min(heading[1].length, 3);
            out.push(`<h${level}>${inline(heading[2])}</h${level}>`);
            continue;
        }
        const ul = line.match(/^[-*]\s+(.+)$/);
        if (ul?.[1]) {
            if (listType !== 'ul') {
                closeList();
                listType = 'ul';
                out.push('<ul>');
            }
            out.push(`<li><p>${inline(ul[1])}</p></li>`);
            continue;
        }
        const ol = line.match(/^\d+\.\s+(.+)$/);
        if (ol?.[1]) {
            if (listType !== 'ol') {
                closeList();
                listType = 'ol';
                out.push('<ol>');
            }
            out.push(`<li><p>${inline(ol[1])}</p></li>`);
            continue;
        }
        closeList();
        if (trimmed.length === 0) continue;
        out.push(`<p>${inline(trimmed)}</p>`);
    }
    closeList();
    if (inCode) out.push(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`);
    return out.join('');
}

function escapeHtml(text: string): string {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

async function evalOrFallback(page: WechatPage, script: string, fallback: string): Promise<string> {
    try {
        return String((await page.evaluate(script)) ?? fallback);
    } catch {
        return fallback;
    }
}

/**
 * Audio at the article top (operator request 2026-09-29; upload path added 2026-10-10).
 *
 * Reuses a same-title 素材库 material when one exists (UNIQUE exposed-title match, identity
 * captured); otherwise UPLOADS it. The operator's measured upload shape: 音频 menu → 上传音频 → pick
 * the audio file → 上传封面 → pick the cover → type the title → tick 我已阅读并同意《公众平台音频上传服务规则》
 * → 保存 → the material list reopens → select the row whose exposed title matches uniquely → 插入.
 * 插入 places it at the caret, so the caret is put at the body start first.
 *
 * Fail-soft — every non-committed outcome returns a warning string; `''` means the inserted node is
 * the body's first content AND carries the selected material's identity (task 0260 R2).
 */
export async function insertAudioMaterial(
    page: WechatPage,
    input: { title: string; audioPath: string; coverPath: string },
    timing: {
        uploadWaitMs?: number;
        saveCloseWaitMs?: number;
        saveDispatchWaitMs?: number;
        rowRetries?: number;
    } = {},
): Promise<{ warning: string; coverSeeded: boolean }> {
    const uploadWaitMs = timing.uploadWaitMs ?? 120_000;
    const saveCloseWaitMs = timing.saveCloseWaitMs ?? 30_000;
    const saveDispatchWaitMs = timing.saveDispatchWaitMs ?? 10_000;
    const postUploadRowRetries = timing.rowRetries ?? 15;
    const { title, audioPath, coverPath } = input;
    // The library demonstrably holds the episode cover once the picker verified the unique same-name
    // row (0260 R1 refined 2026-11-09): failures AFTER that point must not suppress the deferred
    // library cover — the skip guard is only honest for failures BEFORE the cover committed.
    let libraryHasCover = false;
    const result = (warning: string): { warning: string; coverSeeded: boolean } => ({
        warning,
        coverSeeded: libraryHasCover,
    });
    const CARET = `(async () => {
            const pm = [...document.querySelectorAll('.ProseMirror')].find((e) => !(e.getAttribute('data-placeholder') ?? '').includes('标题'));
            if (!pm || !pm.firstChild) return;
            pm.focus();
            const r = document.createRange();
            // The first child can be a non-editable image atom. Select the boundary before it,
            // not a position inside that atom which ProseMirror discards on toolbar focus.
            r.setStart(pm, 0);
            r.collapse(true);
            const sel = window.getSelection();
            sel?.removeAllRanges();
            sel?.addRange(r);
            document.dispatchEvent(new Event('selectionchange'));
            await new Promise(resolve => setTimeout(resolve, 100));
        })()`;
    /** Trim + collapse whitespace/NBSP — MP titles carry `&nbsp;` entities (0272 capture). */
    const norm = (value: unknown): string =>
        typeof value === 'string' ? value.replace(/[\s\u00a0]+/g, ' ').trim() : '';
    /** Unique exposed-title match; ticks only an unticked row and captures its stable identity
     *  (data-mediaid/data-id, else the thumb's media URL) for the body readback. Never first-item. */
    const MATCH = `(() => {
            const norm = (v) => (v ?? '').replace(/[\\s\\u00a0]+/g, ' ').trim();
            const want = ${JSON.stringify(norm(title))};
            const rows = [...document.querySelectorAll('label.frm_checkbox_label.audio_item')]
                .filter((l) => l.offsetWidth > 0);
            const hits = rows.filter((l) => norm((l.querySelector('.audio_title') ?? l).textContent) === want);
            if (hits.length === 0) return 'missing';
            if (hits.length > 1) return 'ambiguous';
            const hit = hits[0];
            const cb = (hit.closest('li') ?? hit.parentElement)?.querySelector('input[type=checkbox]');
            if (!cb) return 'nobox';
            if (!cb.checked) cb.click();
            const wrp = hit.closest('.audio_item_wrp') ?? hit.parentElement;
            const thumb = wrp?.querySelector('.audio_item_thumb');
            const identity = wrp?.getAttribute('data-mediaid') ?? wrp?.getAttribute('data-id') ??
                (thumb ? (thumb.style.backgroundImage.match(/url\\("?([^")]+)"?\\)/)?.[1] ?? '') : '');
            return JSON.stringify({ state: 'checked', identity });
        })()`;
    /** Tick the service-rules acknowledgement, found by its own label text rather than a class. */
    const AGREE = `(() => {
            const node = [...document.querySelectorAll('.weui-desktop-dialog label, .audio_dialog label')]
                .find((e) => (e.textContent ?? '').includes('我已阅读并同意') && e.querySelector('input[type=checkbox]'));
            if (!node) return 'no-label';
            const scope = node.closest('label') ?? node.parentElement;
            const cb = scope?.querySelector('input[type=checkbox]') ?? document.querySelector('input[type=checkbox].js_agree');
            if (!cb) return 'no-box';
            if (!cb.checked) cb.click();
            return cb.checked ? 'checked' : 'unchecked';
        })()`;
    const INSERT = `(() => {
            const btn = [...document.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim() === '插入' && b.offsetWidth > 0);
            if (!btn) return false;
            btn.click();
            return true;
        })()`;
    const CANCEL = `(() => {
            const btn = [...document.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim() === '取消' && b.offsetWidth > 0);
            btn?.click();
        })()`;
    const VERIFY = `(() => {
            const pm = [...document.querySelectorAll('.ProseMirror')].find((e) => !(e.getAttribute('data-placeholder') ?? '').includes('标题'));
            if (!pm) return JSON.stringify({ state: 'noeditor' });
            const first = pm.firstElementChild;
            if (!first) return JSON.stringify({ state: 'absent' });
            const selector = 'mp-common-mpaudio, mpvoice, [data-mediaid]';
            const node = first.matches(selector) ? first : first.querySelector(selector);
            if (!node) return JSON.stringify({ state: pm.querySelector(selector) ? 'not-top' : 'absent' });
            const identity = node.getAttribute('data-mediaid') ?? node.getAttribute('cover') ?? node.getAttribute('voice_encode_fileid') ?? node.getAttribute('data-appid') ??
                node.getAttribute('data-src') ?? node.getAttribute('src') ?? '';
            return JSON.stringify({ state: 'top', identity });
        })()`;

    /**
     * Save a PNG of the stalled 上传音频 dialog next to the temp dir and return its path. A vendor
     * upload that never reports 100% is otherwise only visible as text, and the text cannot show a
     * restored half-finished material, a disabled button or a progress bar stuck at 0.
     */
    const dumpAudioStall = async (p: WechatPage): Promise<string> => {
        const path = join(tmpdir(), `wechatmp-audio-stall-${Date.now()}.png`);
        try {
            if (p.screenshot === undefined) return '(no screenshot seam)';
            await p.screenshot(path);
            return path;
        } catch (error) {
            return `(screenshot failed: ${error instanceof Error ? error.message : String(error)})`;
        }
    };

    /**
     * One line of what the 上传音频 dialog currently shows: the material id the console assigns
     * once it accepts the file, its buttons, and a bounded text slice. A stalled vendor upload is
     * otherwise indistinguishable from a broken selector in the failure string.
     */
    const audioDialogState = async (p: WechatPage): Promise<string> =>
        evalOrFallback(
            p,
            `(() => { const d = [...document.querySelectorAll('.weui-desktop-dialog')].find((el) => el.offsetWidth > 0 && el.querySelector('input[name=audio_id]')); if (!d) return '(no audio dialog)'; const id = d.querySelector('input[name=audio_id]'); const btns = [...d.querySelectorAll('button')].map((b) => (b.innerText ?? '').trim()).filter(Boolean); return 'audio_id="' + (id?.value ?? '') + '" buttons=' + JSON.stringify(btns) + ' text=' + ((d.innerText ?? '').replace(/\\s+/g, ' ').slice(0, 120)); })()`,
            '',
        );

    /** Upload the audio + its cover, acknowledge the rules, and 保存. Returns a structured outcome. */
    const upload = async (): Promise<{ warning: string; coverSeeded: boolean; sawLiveUpload: boolean }> => {
        let sawLiveUpload = false;
        const failUpload = (warning: string) => ({ ...result(warning), sawLiveUpload });
        const failCoverPicker = async (warning: string) => {
            try {
                // Close any lingering cover img-picker overlay so later steps (e.g. 一键排版) are not intercepted.
                await evalOrFallback(
                    page,
                    `(() => {
                        const picker = [...document.querySelectorAll('.weui-desktop-dialog_img-picker')].find((el) => el.offsetWidth > 0);
                        if (!picker) return '0';
                        const btn = picker.querySelector('.weui-desktop-dialog__close-btn')
                            ?? [...picker.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim() === '取消' && b.offsetWidth > 0);
                        if (btn) { btn.click(); return '1'; }
                        return '0';
                    })()`,
                    '0',
                );
            } catch {
                // Page already gone — nothing left to dismiss.
            }
            return failUpload(warning);
        };
        const uploadDialog = '.weui-desktop-dialog:visible:has(h3.weui-desktop-dialog__title:text-is("上传音频"))';
        const isLiveUploadForm = async (): Promise<boolean> => {
            if ((await page.locator(uploadDialog).count()) === 0) return false;
            try {
                const titleText =
                    (await page.locator(`${uploadDialog} h3.weui-desktop-dialog__title`).first().textContent?.()) ?? '';
                return titleText.trim() === '上传音频';
            } catch {
                return false;
            }
        };
        const uploadControl = await trySelectors(page, UPLOAD_AUDIO);
        if (!uploadControl.found) return failUpload('音频: 上传音频 control not found in the audio dialog');
        // Click the winner, never a joined union: `text=…, css…` mixes selector engines and
        // Playwright parses the whole string as CSS — zero matches (DOM fixture 0260).
        await clickSelector(page, uploadControl.selector ?? UPLOAD_AUDIO[0] ?? 'text=上传音频', 8_000);
        const audioInput = await trySelectors(page, AUDIO_UPLOAD_INPUT, { visible: false });
        if (!audioInput.found) return failUpload('音频: no audio file input appeared');
        await uploadFile(asPlaywrightPage(page), audioInput.selector ?? AUDIO_UPLOAD_INPUT.join(', '), audioPath, {
            timeoutMs: 120_000,
        });
        sawLiveUpload = await isLiveUploadForm();
        if (sawLiveUpload) {
            // Two completion shapes, because the console replaced the first one and the second is the
            // only thing it leaves on screen (2026-11-23, screenshot):
            //  * the transient upload form — a 重新上传 button next to a 100% progress read;
            //  * the settled form — the picked file's own card (name + 「<n>分钟」, a 删除 affordance)
            //    with 保存 enabled. The transient state is gone by the time the upload registers, so
            //    waiting only for it abandoned a COMPLETED upload and skipped the audio every run.
            const audioName = baseName(audioPath).replace(/\.[^.]+$/, '');
            const settledUpload = async (): Promise<boolean> =>
                evalOrFallback(
                    page,
                    `(() => { const d = [...document.querySelectorAll('.weui-desktop-dialog')].find((el) => el.offsetWidth > 0 && el.querySelector('input[name=audio_id]')); if (!d) return 'false'; const t = d.innerText ?? ''; return String(t.includes(${JSON.stringify(audioName)}) && /分钟/.test(t)); })()`,
                    'false',
                ).then((value) => value === 'true');
            const transientUpload = async (): Promise<boolean> => {
                if ((await page.locator(`${uploadDialog} button:has-text("重新上传")`).count()) === 0) return false;
                const text = await evalOrFallback(
                    page,
                    `(() => { const d = [...document.querySelectorAll('.weui-desktop-dialog')].find((el) => el.offsetWidth > 0 && el.querySelector('input[name=audio_id]')); return d ? (d.textContent ?? '') : ''; })()`,
                    '',
                );
                return /100%/.test(text);
            };
            const uploaded = await waitUntil(
                async () => (await settledUpload()) || (await transientUpload()),
                uploadWaitMs,
            );
            if (!uploaded)
                return failUpload(
                    // The console never renders a completion signal this dialog can be read from
                    // when the vendor side stalls: 2026-11-23 showed the picked file and its
                    // duration with an EMPTY audio_id for 120s, so the failure now carries what the
                    // dialog actually said instead of only the predicate's name.
                    `音频: 音频文件上传未完成（未达到 100%），未保存音频 — shot=${await dumpAudioStall(page)} — ${await audioDialogState(page)}`,
                );
        }
        // The form requires a cover before it will save.
        const coverControl = await tryFindSelector(page, UPLOAD_COVER, 10_000);
        if (coverControl !== undefined) {
            await clickSelector(page, coverControl, 8_000);
            const chooser = '.weui-desktop-dialog:visible:has(h3:has-text("选择图片"))';
            // The chooser renders asynchronously after the click (measured 2026-12-24: an instant
            // count read false, uploaded the raw cover with no chooser step, and the immediate 保存
            // still reported 请上传音频封面). Wait for it before choosing the branch.
            const hasChooser = await waitUntil(
                async () =>
                    (await page
                        .locator(chooser)
                        .count()
                        .catch(() => 0)) > 0,
                15_000,
            );
            const coverInputSelector = await findAttachedSelector(
                page,
                AUDIO_COVER_INPUT,
                '音频封面 file input',
                10_000,
            ).catch(() => undefined);
            if (coverInputSelector !== undefined) {
                const coverInput = { found: true, selector: coverInputSelector };
                const coverName = hasChooser ? await coverLibraryName(coverPath) : baseName(coverPath);
                let existing = 0;
                if (hasChooser) {
                    const libraryReady = await waitUntil(
                        async () =>
                            Boolean(
                                await page.evaluate(
                                    `!document.querySelector('#js_image_dialog_list_wrp .weui-desktop-loading')`,
                                ),
                            ),
                        5_000,
                    );
                    if (!libraryReady) return failCoverPicker('音频: 封面素材库加载未完成，未上传重复封面');
                    existing = Number(
                        await page.evaluate(
                            `([...document.querySelectorAll('.weui-desktop-img-picker__item')].filter(row => row.offsetWidth > 0 && row.querySelector('.weui-desktop-img-picker__img-title')?.textContent?.trim() === ${JSON.stringify(coverName)})).length`,
                        ),
                    );
                    if (existing > 1) return failCoverPicker('音频: 内容绑定封面存在多个同名素材，未猜测选择');
                }
                let uploadPath = coverPath;
                let temporaryDir: string | undefined;
                if (hasChooser && existing === 0) {
                    temporaryDir = join(tmpdir(), `kk-wechat-cover-${randomUUID()}`);
                    if (!mkdirExclusive(temporaryDir)) throw new Error('Private cover upload directory already exists');
                    uploadPath = join(temporaryDir, coverName);
                }
                try {
                    if (temporaryDir !== undefined) await createNodeFileSystem().copy(coverPath, uploadPath);
                    if (existing === 0) {
                        await uploadFile(
                            asPlaywrightPage(page),
                            coverInput.selector ?? AUDIO_COVER_INPUT.join(', '),
                            uploadPath,
                            {
                                timeoutMs: 60_000,
                            },
                        );
                    }
                    if (hasChooser) {
                        const selectedName = JSON.stringify(coverName);
                        const selected = await waitUntil(
                            async () =>
                                Boolean(
                                    await page.evaluate(`(() => {
                            const rows = [...document.querySelectorAll('.weui-desktop-img-picker__item')]
                                .filter(row => row.offsetWidth > 0 && row.querySelector('.weui-desktop-img-picker__img-title')?.textContent?.trim() === ${selectedName});
                            if (rows.length !== 1) return false;
                            const row = rows[0];
                            if (!row.classList.contains('selected')) row.click();
                            return row.classList.contains('selected');
                        })()`),
                                ),
                            30_000,
                        );
                        if (!selected) return failCoverPicker('音频: 上传封面未出现唯一已选中的同名图片，未提交封面');
                        // The picker just proved the library holds the unique same-name cover; every
                        // failure past this point leaves the cover in the 图片库 (cover rescue valid).
                        libraryHasCover = true;
                        const next = await findSelector(
                            page,
                            [`${chooser} button:has-text("下一步"):not(.weui-desktop-btn_disabled)`],
                            '音频封面 下一步',
                            30_000,
                        );
                        await clickSelector(page, next, 8_000);
                        if (sawLiveUpload && (await page.locator(`${chooser} button:has-text("上一步")`).count()) > 0) {
                            await page.waitForTimeout?.(2_000);
                        }
                        const finish = await findSelector(
                            page,
                            [`${chooser} button:has-text("完成"):not(.weui-desktop-btn_disabled)`],
                            '音频封面 完成',
                            30_000,
                        );
                        await clickSelector(page, finish, 8_000);
                        // Hardened like the 播客 walk: 完成 may bounce a crop-confirm page; wait long,
                        // retry via 确定, and only then abandon the audio save.
                        let closed = await waitUntil(
                            async () => !(await page.locator(chooser).first().isVisible()),
                            25_000,
                        );
                        if (!closed) {
                            const confirm = await tryFindSelector(page, [`${chooser} button:has-text("确定")`], 5_000);
                            if (confirm !== undefined) {
                                await clickSelector(page, confirm, 8_000);
                                closed = await waitUntil(
                                    async () => !(await page.locator(chooser).first().isVisible()),
                                    10_000,
                                );
                            }
                        }
                        if (!closed) {
                            // 2026-11-20: the `完成` walk can leave the picker on screen (a
                            // crop-confirm page whose 确定 sits outside the chooser subtree). Close
                            // the PICKER only — the audio dialog behind it still holds the uploaded
                            // file and the material title, so a global dialog sweep would discard
                            // the audio we came for.
                            const pickerClose = await tryFindSelector(
                                page,
                                [
                                    `${chooser} .weui-desktop-dialog__close-btn`,
                                    `${chooser} .weui-desktop-dialog__close`,
                                    `${chooser} button:has-text("取消")`,
                                ],
                                3_000,
                            );
                            if (pickerClose !== undefined) {
                                await clickSelector(page, pickerClose, 3_000);
                                closed = await waitUntil(
                                    async () => !(await page.locator(chooser).first().isVisible()),
                                    10_000,
                                );
                            }
                        }
                        if (!closed) {
                            // Live 2026-11-09 this stall is real — capture WHAT is on screen (the
                            // confirm dialog may not nest under the chooser selector, which would
                            // explain the 确定 retry missing it) before giving up on the audio save.
                            const inventory = await openDialogInventory(page);
                            return failUpload(
                                `音频: 封面选择器完成后未关闭，未保存音频${inventory ? ` (dialogs: ${inventory})` : ''}`,
                            );
                        }
                    }
                } finally {
                    if (temporaryDir !== undefined) {
                        await createNodeFileSystem().deleteFile(uploadPath);
                        rmdir(temporaryDir);
                    }
                }
            }
        }
        const titleInput = await trySelectors(page, AUDIO_TITLE_INPUT);
        if (titleInput.found) await fillSelector(page, titleInput.selector ?? AUDIO_TITLE_INPUT.join(', '), title);
        const agreed = String(await page.evaluate(AGREE));
        if (agreed !== 'checked') return failUpload(`音频: 服务规则勾选失败 (${agreed})`);
        const save = await findSelector(
            page,
            UPLOAD_SAVE.map((selector) => `${selector}:not(.weui-desktop-btn_disabled):not([disabled])`),
            '音频上传完成且封面已提交后的保存按钮',
            90_000,
        );
        if (sawLiveUpload) {
            await evalOrFallback(
                page,
                '(() => { window.__kkToasts = []; new MutationObserver(() => { const t = document.querySelector(".weui-desktop-toast"); if (t && t.textContent) window.__kkToasts.push(t.textContent.trim().slice(0, 200)); }).observe(document.body, { subtree: true, childList: true, characterData: true }); })()',
                '',
            );
        }
        await clickSelector(page, save, 8_000);
        if (sawLiveUpload) {
            let formClosed = await waitUntil(async () => !(await isLiveUploadForm()), saveCloseWaitMs);
            if (!formClosed) {
                const dispatched = await evalOrFallback(
                    page,
                    '(() => { const form = [...document.querySelectorAll(".weui-desktop-dialog")].find((d) => d.querySelector(".title_form_wrp")); const btn = form && [...form.querySelectorAll("button")].find((b) => (b.textContent ?? "").trim() === "保存"); if (!btn) return "no-btn"; btn.click(); return btn.disabled ? "was-disabled" : "clicked"; })()',
                    'null',
                );
                formClosed = await waitUntil(async () => !(await isLiveUploadForm()), saveDispatchWaitMs);
                if (!formClosed) {
                    const saveDiagnostics = `(() => {
                        const form = [...document.querySelectorAll(".weui-desktop-dialog")].find((d) => d.querySelector(".title_form_wrp"));
                        const btn = form && [...form.querySelectorAll("button")].find((b) => (b.textContent ?? "").trim() === "保存");
                        const fields = form ? [...form.querySelectorAll("input, textarea")].map((f) => ({ cls: String(f.className ?? "").slice(0, 40), v: String(f.value ?? "").slice(0, 30), offW: f.offsetWidth, cb: f.type === "checkbox" ? f.checked : undefined })) : [];
                        const msgs = form ? [...form.querySelectorAll(".weui-desktop-form__msg, .frm_msg, .weui-desktop-tips")].map((m) => (m.textContent ?? "").trim()).filter(Boolean) : [];
                        return JSON.stringify({ btn: btn ? { disabled: btn.disabled, offW: btn.offsetWidth } : null, fields, msgs, toasts: (window.__kkToasts ?? []).slice(-3) });
                    })()`;
                    const diag = (await evalOrFallback(page, saveDiagnostics, '')).slice(0, 400);
                    return failUpload(`音频: 保存失败，上传弹窗未关闭（dispatch=${dispatched} ${diag}）`);
                }
            }
        }
        return failUpload('');
    };

    /** One MATCH read; a throwing probe stays 'error' (unknown, never treated as missing). */
    const matchOnce = async (): Promise<string> => {
        try {
            return String(await page.evaluate(MATCH));
        } catch {
            return 'error';
        }
    };
    /** Poll the picker while rows stream in; 'missing' keeps polling, JSON answers settle it. */
    const awaitMatch = async (retries: number = AUDIO_ROW_RETRIES): Promise<string> => {
        let match = await matchOnce();
        for (let i = 0; match === 'missing' && i < retries; i += 1) {
            await page.waitForTimeout?.(AUDIO_ROW_SETTLE_MS);
            match = await matchOnce();
        }
        return match;
    };
    try {
        await page.evaluate(CARET);
        // Native navigation updates ProseMirror's selection bookmark, which toolbar dialogs restore.
        await page.press?.(process.platform === 'darwin' ? 'Meta+ArrowUp' : 'Control+Home');
        // Open the toolbar dropdown first (measured 2026-10-13): the menu item is hidden until its
        // trigger is clicked, so the old direct `js_insertaudio` click timed out.
        await page.evaluate(`document.querySelector(${JSON.stringify(AUDIO_TOOLBAR_TRIGGER)})?.click()`);
        await page.waitForTimeout?.(300);
        await page.evaluate(`document.querySelector(${JSON.stringify(AUDIO_MENU)})?.click()`);
        await waitForVisible(page, AUDIO_DIALOG, AUDIO_DIALOG_TIMEOUT_MS);
        let match = await awaitMatch();
        let postSavePoll = false;
        if (match === 'missing') {
            // No reusable material: upload one, then POLL until the new row actually exists — never
            // assume the upload auto-selected a default row (task 0260 AC2).
            const uploadResult = await upload();
            postSavePoll = uploadResult.sawLiveUpload;
            if (uploadResult.warning !== '') {
                if (!uploadResult.sawLiveUpload) await page.evaluate(CANCEL);
                return result(uploadResult.warning);
            }
            await waitForVisible(page, AUDIO_DIALOG, AUDIO_DIALOG_TIMEOUT_MS);
            match = await awaitMatch(postSavePoll ? postUploadRowRetries : AUDIO_ROW_RETRIES);
            if (match === 'missing') {
                await page.evaluate(CANCEL);
                return result(`音频: 保存后素材列表未出现「${title}」，未插入音频`);
            }
            if (match === 'error') {
                await page.evaluate(CANCEL);
                return result('音频: 保存后素材匹配探测失败，未插入音频');
            }
        } else if (match === 'error') {
            await page.evaluate(CANCEL);
            return result('音频: 素材匹配探测失败，未插入音频');
        }
        // Parse the match; anything but a unique ticked row stays a warning (never first-item).
        let identity = '';
        try {
            const parsed = JSON.parse(match) as { state?: string; identity?: string };
            if (parsed.state !== 'checked') {
                await page.evaluate(CANCEL);
                return result(
                    `音频: 素材「${title}」${parsed.state === 'ambiguous' ? '列表匹配到多个同名条目，身份不唯一' : parsed.state === 'nobox' ? '行没有勾选框' : '未选中'}，未插入音频`,
                );
            }
            identity = parsed.identity ?? '';
        } catch {
            await page.evaluate(CANCEL);
            return result('音频: 素材匹配探测返回未知结果，未插入音频');
        }
        let inserted = (await page.evaluate(INSERT)) === true;
        if (!inserted && postSavePoll) {
            for (let i = 0; !inserted && i < 5; i += 1) {
                await page.waitForTimeout?.(500);
                inserted = (await page.evaluate(INSERT)) === true;
            }
        }
        if (!inserted) {
            await page.evaluate(CANCEL);
            return result('音频: 插入按钮未找到，请手动插入');
        }
        await page.waitForTimeout?.(2_000);
        let verdict: { state?: string; identity?: string };
        try {
            verdict = JSON.parse(String(await page.evaluate(VERIFY))) as { state?: string; identity?: string };
        } catch {
            return result('音频: 已插入但无法读取正文状态，请手动检查');
        }
        if (verdict.state === 'absent' || verdict.state === 'noeditor') return result('音频: 插入未生效，请手动检查');
        if (verdict.state !== 'top') return result('音频: 已插入但未在文首，请手动调整位置');
        // Identity readback (0260 R2): success requires the selected identity to reappear on the
        // inserted node; an unreadable identity is an unverifiable warning, never a silent pass.
        if (identity === '' || (verdict.identity ?? '') === '' || verdict.identity !== identity)
            return result(
                `音频: 已插入文首但无法核对素材身份（selected=${identity || '未读到'} node=${(verdict.identity ?? '').slice(0, 60) || '未读到'}），请手动核对`,
            );
        return result('');
    } catch (error) {
        // A thrown upload step (click timeout, failed file input) skips every CANCEL above, and the
        // audio modal then covers the rest of the draft flow (2026-12-08: 一键排版 timed out behind it).
        try {
            await page.evaluate(CANCEL);
        } catch {
            // Page already gone — nothing left to dismiss.
        }
        // Keep the call-log tail: its last line names the real reason (what intercepted the click), which
        // a head-only slice dropped on 2026-12-08 and sent the search after selector drift that was not there.
        const reason = error instanceof Error ? error.message : '自动插入失败';
        return result(
            `音频: ${reason.length <= 400 ? reason : `${reason.slice(0, 120)} … ${reason.slice(-280)}`}，请手动插入`,
        );
    }
}
