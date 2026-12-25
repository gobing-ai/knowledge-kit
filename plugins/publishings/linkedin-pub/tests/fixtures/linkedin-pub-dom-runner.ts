/**
 * Named real-Chromium fixture runner for the LinkedIn feed post (task 0437 R3), modeled on the
 * cnblogs/bilibili runners: the PRODUCTION `LinkedinBrowserTransport` posts against a headless
 * Chromium whose only reachable page is a synthetic feed fulfilled by route interception ON the real
 * https://www.linkedin.com origin. A catch-all route aborts every other request — zero live calls.
 *
 * The feed reproduces the shape measured live on 2026-11-25 (`.spur/run/dogfood/2026-11-25-linkedin/`,
 * sanitized: tags, roles and aria only — no text, cookie or token): the share trigger is
 * `div[role=button][aria-label="Start a post"]` wrapping a `<p>` label, and its click mounts a tiptap
 * `div[role=textbox][contenteditable=true].tiptap.ProseMirror` that is NOT inside a `[role=dialog]`.
 *
 * Scenarios:
 * - `recorded` — the measured shape; the Post click inserts a fresh activity card + success toast.
 * - `hidden-duplicate` — H1: a hidden `<button>Start a post</button>` precedes the real trigger.
 * - `pre-recon` — the trigger swapped for a `<button>Start a post</button>` that opens nothing.
 *
 * Usage: bun tests/fixtures/linkedin-pub-dom-runner.ts <scenario>
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser } from 'playwright';
import { chromium } from 'playwright';
import { LinkedinBrowserTransport } from '../../src/index';

export const RECOVERY_HINT = 'bunx playwright install chromium';
export const POST_URL = 'https://www.linkedin.com/feed/update/urn:li:activity:7400000000000000001/';
export const POST_TEXT = 'Hello from the linkedin real-DOM fixture';
/** Fixed measurement text (task 0572 R5). */
export const MEASURE_TEXT = 'kk image step measurement';
/** Private marker strings seeded into the fixture page and content; the probe must hold none of them. */
export const PRIVATE_MARKERS = {
    postText: 'PRIVATE-POST-BODY-MARKER',
    account: 'PRIVATE-ACCOUNT-NAME',
    imageUrl: 'https://www.linkedin.com/media/PRIVATE-IMAGE-PATH.jpg?token=PRIVATE-QUERY-STRING',
    controlLabel: 'PRIVATE-CONTROL-LABEL',
} as const;
/** Route the media-scenario Post button navigates to, so the runner counts clicks (task 0572 AC2). */
export const POST_CLICK_PATH = '/__kk-post-clicked__';
export type LinkedinScenario =
    | 'recorded'
    | 'hidden-duplicate'
    | 'pre-recon'
    | 'preview-never-lands'
    | 'probe-throws'
    | 'probe-timeout'
    | 'measure-confirmed'
    | 'measure-refused'
    | LinkedinRepairScenario;
export type LinkedinRepairScenario =
    | 'measured-image'
    | 'late-media-editor'
    | 'image-preview-never-appears'
    | 'media-editor-never-closes'
    | 'feed-images-dialog'
    | 'feed-images-no-dialog';
export const SCENARIOS: readonly LinkedinScenario[] = [
    'recorded',
    'hidden-duplicate',
    'pre-recon',
    'preview-never-lands',
    'probe-throws',
    'probe-timeout',
    'measure-confirmed',
    'measure-refused',
    'measured-image',
    'late-media-editor',
    'image-preview-never-appears',
    'media-editor-never-closes',
    'feed-images-dialog',
    'feed-images-no-dialog',
];
export const IMAGE_SCENARIOS: readonly LinkedinScenario[] = [
    'preview-never-lands',
    'probe-throws',
    'probe-timeout',
    'measure-confirmed',
    'measure-refused',
    'measured-image',
    'late-media-editor',
    'image-preview-never-appears',
    'media-editor-never-closes',
    'feed-images-dialog',
    'feed-images-no-dialog',
];
export const REPAIR_SCENARIOS: readonly LinkedinRepairScenario[] = [
    'measured-image',
    'late-media-editor',
    'image-preview-never-appears',
    'media-editor-never-closes',
    'feed-images-dialog',
    'feed-images-no-dialog',
];
export const MEASURE_SCENARIOS: readonly LinkedinScenario[] = ['measure-confirmed', 'measure-refused'];

export async function launchChromium(): Promise<Browser> {
    try {
        return await chromium.launch({ headless: true, timeout: 20_000 });
    } catch (error) {
        throw new Error(`linkedin real-browser fixture could not launch Chromium — run: ${RECOVERY_HINT}`, {
            cause: error,
        });
    }
}

const RECORDED_TRIGGER =
    '<div role="button" aria-label="Start a post" tabindex="0" class="ekfjic" id="trigger"><div><div><p>Start a post</p></div></div></div>';

export function feedHtml(scenario: LinkedinScenario): string {
    if ((REPAIR_SCENARIOS as readonly string[]).includes(scenario))
        return repairFeedHtml(scenario as LinkedinRepairScenario);
    if ((IMAGE_SCENARIOS as readonly string[]).includes(scenario)) return imageFeedHtml(scenario);
    const trigger =
        scenario === 'pre-recon'
            ? // The pre-recon shape: a plain button carrying the text, wired to nothing.
              '<button type="button" id="dead">Start a post</button>'
            : scenario === 'hidden-duplicate'
              ? `<button type="button" style="display:none">Start a post</button>${RECORDED_TRIGGER}`
              : RECORDED_TRIGGER;
    return `<!doctype html>
<html><body>
<main><div class="share-box">${trigger}</div><section id="feed"></section></main>
<div id="surface"></div>
<script>
  const trigger = document.getElementById('trigger');
  if (trigger !== null) trigger.addEventListener('click', () => {
    if (document.querySelector('.tiptap') !== null) return;
    document.getElementById('surface').innerHTML =
      '<div><div role="status"></div><div role="textbox" contenteditable="true" tabindex="0" class="tiptap ProseMirror" style="min-height:3em"><p><br></p></div>' +
      '<button type="button" id="post" disabled>Post</button></div>';
    const editor = document.querySelector('.tiptap');
    const post = document.getElementById('post');
    editor.addEventListener('input', () => { post.disabled = editor.textContent.trim().length === 0; });
    post.addEventListener('click', () => {
      const card = document.createElement('article');
      card.innerHTML = '<p></p><a href=${JSON.stringify(POST_URL)}>1m</a>';
      card.querySelector('p').textContent = editor.textContent;
      document.getElementById('feed').prepend(card);
      document.getElementById('surface').innerHTML = '<div role="alert">Post successful. View post</div>';
    });
  });
</script>
</body></html>`;
}

/** One production run's observable outcome; assertions live in `tests/linkedin-pub-dom.test.ts`. */
/** Media-scenario feed (task 0572): one visible dialog carrying the composer, media controls, a
 * long-accept file input, seeded media nodes, an open and a closed shadow host, and private
 * markers in the post text, account name, an image URL and an unknown control label. */
function imageFeedHtml(scenario: LinkedinScenario): string {
    const confirmed = scenario === 'measure-confirmed';
    const accept =
        'image/png,image/jpeg,image/webp,image/gif,image/bmp,image/tiff,image/avif,image/heic,image/heif,image/jxl,image/svg+xml';
    return `<!doctype html>
<html><body>
<main><div class="share-box">${RECORDED_TRIGGER}</div><section id="feed"></section>
<span class="account-name">${PRIVATE_MARKERS.account}</span>
<div id="seed-image-url" data-src="${PRIVATE_MARKERS.imageUrl}"></div>
<div style="width:4px;height:4px;background-image:url(https://www.linkedin.com/media/seed-bg.jpg)"></div>
<div id="open-shadow"></div><div id="closed-shadow"></div>
</main>
<div id="surface"></div>
<script>
  const scenario = ${JSON.stringify(scenario)};
  const confirmed = ${JSON.stringify(confirmed)};
  const clickUrl = ${JSON.stringify(POST_CLICK_PATH)};
  const markers = ${JSON.stringify(PRIVATE_MARKERS)};
  document.getElementById('open-shadow').attachShadow({ mode: 'open' });
  document.getElementById('closed-shadow').attachShadow({ mode: 'closed' });
  const nativeRect = Element.prototype.getBoundingClientRect;
  let spun = false;
  Element.prototype.getBoundingClientRect = function () {
    if (window.__kkMediaProbeActive === true) {
      if (scenario === 'probe-throws') throw new Error(markers.account);
      if (scenario === 'probe-timeout' && !spun) {
        spun = true;
        const until = Date.now() + 2500;
        while (Date.now() < until) {}
      }
    }
    return nativeRect.call(this);
  };
  const trigger = document.getElementById('trigger');
  trigger.addEventListener('click', () => {
    if (document.querySelector('.tiptap') !== null) return;
    document.getElementById('surface').innerHTML =
      '<div role="dialog" aria-modal="true" id="composer-dialog">' +
        '<div role="textbox" contenteditable="true" tabindex="0" class="tiptap ProseMirror" style="min-height:3em"><p><br></p></div>' +
        '<button type="button" aria-label="Add media">Add media</button>' +
        '<button type="button" aria-label="Upload from computer">Upload from computer</button>' +
        '<button type="button" aria-label="' + markers.controlLabel + '">' + markers.account + '</button>' +
        '<button type="button" aria-label="Next">Next</button>' +
        '<button type="button" aria-label="Done">Done</button>' +
        '<canvas id="seed-canvas" width="10" height="10"></canvas>' +
        '<input type="file" accept="${accept}" style="display:none">' +
        '<div id="preview"></div>' +
        '<button type="button" id="post" disabled>Post</button>' +
      '</div>';
    const editor = document.querySelector('.tiptap');
    const post = document.getElementById('post');
    editor.addEventListener('input', () => { post.disabled = editor.textContent.trim().length === 0; });
    post.addEventListener('click', () => { location.href = clickUrl; });
    const file = document.querySelector('input[type="file"]');
    file.addEventListener('change', () => {
      if (!confirmed) return;
      const img = document.createElement('img');
      img.setAttribute('src', 'data:image/png;base64,AAAA');
      document.getElementById('preview').appendChild(img);
    });
  });
</script>
</body></html>`;
}

/**
 * Task 0573 fixtures serving the composer shape recorded by 0572's live run (2026-12-24): the
 * composer dialog carries a placeholder image, a visible `Media` control opens a separate visible
 * media-editor dialog whose `Next` enables only after the upload preview renders, and the
 * main-frame file input sits outside every dialog. `measured-image` also keeps two trailing empty
 * visible dialogs (the unrepaired predicate reads the last dialog), while the feed-image scenarios
 * load unrelated images outside the composing surface during the wait.
 */
function repairFeedHtml(scenario: LinkedinRepairScenario): string {
    const hasEditor =
        scenario === 'measured-image' ||
        scenario === 'late-media-editor' ||
        scenario === 'image-preview-never-appears' ||
        scenario === 'media-editor-never-closes';
    const plainComposer = scenario === 'feed-images-no-dialog';
    const trailingDialogs = scenario === 'measured-image';
    const feedInDialog = scenario === 'feed-images-dialog';
    const accept = 'image/jpeg,image/png,image/gif,image/webp,image/avif,image/bmp,video/*';
    return `<!doctype html>
<html><body>
<main><div class="share-box">${RECORDED_TRIGGER}</div><section id="feed"></section></main>
<div id="surface"></div>
<div id="portal"></div>
<script>
  const scenario = ${JSON.stringify(scenario)};
  const hasEditor = ${JSON.stringify(hasEditor)};
  const plainComposer = ${JSON.stringify(plainComposer)};
  const trailingDialogs = ${JSON.stringify(trailingDialogs)};
  const feedInDialog = ${JSON.stringify(feedInDialog)};
  const clickUrl = ${JSON.stringify(POST_CLICK_PATH)};
  const postUrl = ${JSON.stringify(POST_URL)};
  const accept = ${JSON.stringify(accept)};
  const openers = { editor: null, input: null, feedTimer: null, editorNext: null };
  const feedTarget = () => (feedInDialog ? document.getElementById('feed-dialog') : document.getElementById('feed'));
  const mediaClick = () => {
    if (openers.input !== null) return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.style.display = 'none';
    document.getElementById('portal').appendChild(input);
    openers.input = input;
    input.addEventListener('change', () => {
      if (!hasEditor || openers.editor === null) return;
      if (scenario === 'image-preview-never-appears') return;
      const preview = document.createElement('img');
      preview.setAttribute('src', 'data:image/png;base64,AAAA');
      openers.editor.querySelector('#editor-preview').appendChild(preview);
      if (openers.editorNext !== null) openers.editorNext.disabled = false;
    });
    if (hasEditor) {
      const editor = document.createElement('div');
      editor.setAttribute('role', 'dialog');
      editor.setAttribute('aria-modal', 'true');
      editor.id = 'media-editor';
      editor.style.cssText = 'position:fixed;right:240px;bottom:0;width:220px;height:160px;background:#fff';
      editor.innerHTML =
        '<button type="button" aria-label="Back">Back</button>' +
        '<button type="button" aria-label="Next" disabled>Next</button>' +
        '<div id="editor-preview"></div>';
      // The editor can render after the file is set, so one immediate look misses it.
      if (scenario === 'late-media-editor') {
        input.addEventListener('change', () => setTimeout(() => document.body.appendChild(editor), 1500));
      } else {
        document.body.appendChild(editor);
      }
      openers.editor = editor;
      const next = editor.querySelector('button[aria-label="Next"]');
      openers.editorNext = next;
      next.addEventListener('click', () => {
        if (scenario === 'media-editor-never-closes') return;
        editor.remove();
        const composerHost = document.getElementById('composer-dialog') || document.getElementById('plain-surface');
        const placed = document.createElement('img');
        placed.setAttribute('src', 'data:image/png;base64,AAAA');
        composerHost.appendChild(placed);
      });
      if (trailingDialogs) {
        for (const name of ['dummy-a', 'dummy-b']) {
          const dummy = document.createElement('div');
          dummy.setAttribute('role', 'dialog');
          dummy.id = name;
          dummy.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;pointer-events:none';
          document.body.appendChild(dummy);
        }
      }
    }
  };
  const startFeedImages = () => {
    if (openers.feedTimer !== null) return;
    let count = 0;
    openers.feedTimer = setInterval(() => {
      const target = feedTarget();
      if (target === null || count >= 30) return;
      const img = document.createElement('img');
      img.setAttribute('src', 'data:image/png;base64,AAAA');
      img.style.cssText = 'width:2px;height:2px';
      target.appendChild(img);
      count += 1;
    }, 150);
  };
  const trigger = document.getElementById('trigger');
  trigger.addEventListener('click', () => {
    if (document.querySelector('.tiptap') !== null) return;
    const host = document.getElementById('surface');
    const wrapper = document.createElement('div');
    wrapper.id = plainComposer ? 'plain-surface' : 'composer-dialog';
    if (!plainComposer) {
      wrapper.setAttribute('role', 'dialog');
      wrapper.setAttribute('aria-modal', 'true');
    }
    wrapper.innerHTML =
      '<div role="textbox" contenteditable="true" tabindex="0" class="tiptap ProseMirror" style="min-height:3em"><p><br></p></div>' +
      '<img id="placeholder" src="data:image/png;base64,AAAA" style="width:2px;height:2px">' +
      '<button type="button" aria-label="Media">Media</button>' +
      '<button type="button" id="post" disabled>Post</button>';
    host.appendChild(wrapper);
    const editor = wrapper.querySelector('.tiptap');
    const post = wrapper.querySelector('#post');
    wrapper.querySelector('button[aria-label="Media"]').addEventListener('click', () => {
      mediaClick();
      if (scenario === 'feed-images-dialog' || scenario === 'feed-images-no-dialog') startFeedImages();
    });
    editor.addEventListener('input', () => { post.disabled = editor.textContent.trim().length === 0; });
    post.addEventListener('click', () => {
      const surfaceEl = document.getElementById(plainComposer ? 'plain-surface' : 'composer-dialog');
      const hasNewImage = surfaceEl !== null && surfaceEl.querySelectorAll('img[src]').length >= 2;
      const beacon = new Image();
      beacon.src = clickUrl + (hasNewImage ? '?withImage=1' : '?withImage=0');
      const card = document.createElement('article');
      card.innerHTML = '<p></p><a href=' + JSON.stringify(postUrl) + '>1m</a>';
      card.querySelector('p').textContent = editor.textContent;
      document.getElementById('feed').prepend(card);
      const toast = document.createElement('div');
      toast.setAttribute('role', 'alert');
      toast.textContent = 'Post successful. View post';
      document.body.appendChild(toast);
    });
    if (feedInDialog) {
      const feedDialog = document.createElement('div');
      feedDialog.setAttribute('role', 'dialog');
      feedDialog.id = 'feed-dialog';
      feedDialog.style.cssText = 'position:fixed;right:0;bottom:0;width:200px;height:200px;pointer-events:none';
      document.body.appendChild(feedDialog);
    }
  });
</script>
</body></html>`;
}

export interface LinkedinDomFacts {
    scenario: string;
    ok: boolean;
    url?: string;
    id?: string;
    stage?: string;
    effect?: string;
    error?: string;
    probe?: { trigger?: string; triggerMatches?: number; candidates?: Record<string, number> };
    mediaProbe?: unknown;
    samples?: Array<{ phase: string; atMs: number; probe: unknown }>;
    postClicks?: number;
    postWithImage?: boolean;
    openContexts?: number;
    launches: number;
}

export async function runLinkedinScenario(browser: Browser, scenario: LinkedinScenario): Promise<LinkedinDomFacts> {
    const scratch = mkdtempSync(join(tmpdir(), 'kk-linkedin-fixture-'));
    try {
        const profileDir = join(scratch, 'profile');
        mkdirSync(profileDir, { recursive: true });
        const imageScenario = (IMAGE_SCENARIOS as readonly string[]).includes(scenario);
        const measureScenario = (MEASURE_SCENARIOS as readonly string[]).includes(scenario);
        const imagePath = join(scratch, 'probe-image.png');
        if (imageScenario) writeFileSync(imagePath, 'png');
        const body = measureScenario ? MEASURE_TEXT : imageScenario ? `${POST_TEXT} ${PRIVATE_MARKERS.postText}` : POST_TEXT;
        let launches = 0;
        let postClicks = 0;
        let postWithImage = false;
        const samples: Array<{ phase: string; atMs: number; probe: unknown }> = [];
        const transport = new LinkedinBrowserTransport('post', 'script', {
            launcher: {
                launch: async () => {
                    launches += 1;
                    const context = await browser.newContext();
                    // Registered first so the origin handler below (later registrations win) shadows it.
                    await context.route('**/*', (route) => route.abort());
                    await context.route('https://www.linkedin.com/**', async (route) => {
                        const url = new URL(route.request().url());
                        if (url.pathname === POST_CLICK_PATH) {
                            postClicks += 1;
                            if (url.searchParams.get('withImage') === '1') postWithImage = true;
                            return route.fulfill({
                                contentType: 'text/html; charset=utf-8',
                                body: '<!doctype html><html><body>post clicked</body></html>',
                            });
                        }
                        if (route.request().method() !== 'GET') return route.abort();
                        await route.fulfill({ contentType: 'text/html; charset=utf-8', body: feedHtml(scenario) });
                    });
                    return context;
                },
            },
            stepTimeoutMs: 3_000,
            ...(measureScenario
                ? {
                      measureMedia: (sample: { phase: string; atMs: number; probe: unknown }) => {
                          samples.push({ phase: sample.phase, atMs: sample.atMs, probe: sample.probe });
                      },
                  }
                : {}),
        } as ConstructorParameters<typeof LinkedinBrowserTransport>[2]);
        const result = await transport.publish({
            content: { title: 'fixture', body, format: 'markdown', metadata: { publishStatus: 'public' } },
            options: { profileDir, ...(imageScenario ? { images: [imagePath] } : {}) },
        });
        const metadata = (result.metadata ?? {}) as Record<string, unknown>;
        const effect = (metadata.itcDelivery as { effect?: string } | undefined)?.effect;
        return {
            scenario,
            ok: result.ok,
            ...(result.url === undefined ? {} : { url: result.url }),
            ...(result.id === undefined ? {} : { id: result.id }),
            ...(typeof metadata.stage === 'string' ? { stage: metadata.stage } : {}),
            ...(effect === undefined ? {} : { effect }),
            ...(result.ok ? {} : { error: result.error }),
            ...(metadata.composerProbe === undefined
                ? {}
                : { probe: metadata.composerProbe as LinkedinDomFacts['probe'] }),
            ...(metadata.mediaProbe === undefined ? {} : { mediaProbe: metadata.mediaProbe }),
            ...(measureScenario ? { samples } : {}),
            ...(imageScenario ? { postClicks, postWithImage, openContexts: browser.contexts().length } : {}),
            launches,
        };
    } finally {
        rmSync(scratch, { recursive: true, force: true });
    }
}

if (import.meta.main) {
    const scenario = process.argv[2] ?? '';
    if (!(SCENARIOS as readonly string[]).includes(scenario)) {
        console.error(`unknown scenario '${scenario}' — expected one of: ${SCENARIOS.join(', ')}`);
        process.exit(1);
    }
    launchChromium()
        .then(async (browser) => {
            try {
                // Last line of stdout is the machine contract for the bun:test guard.
                console.log(JSON.stringify(await runLinkedinScenario(browser, scenario as LinkedinScenario)));
            } finally {
                await browser.close();
            }
        })
        .catch((error: unknown) => {
            console.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
            process.exit(1);
        });
}
