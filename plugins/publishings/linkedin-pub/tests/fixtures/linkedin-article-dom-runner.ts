/**
 * Named real-Chromium fixture runner for the LinkedIn long-form article (task 0528 AC2), modeled on
 * `linkedin-pub-dom-runner.ts`: the PRODUCTION `LinkedinBrowserTransport` drives a headless Chromium
 * whose only reachable origin is `https://www.linkedin.com`, served by route interception. A
 * catch-all route aborts every other request — zero live calls.
 *
 * The editor shape is a faithful double of what the article flow needs (title field, ProseMirror
 * body, cover picker, insert-media picker, save marker, publish dialog) and it reproduces the three
 * behaviours the flow must observe rather than assume: the paste has to land in the editor, the
 * auto-save has to move the URL to `/article/edit/<id>`, and publishing has to move it to `/pulse/`.
 *
 * Scenarios:
 * - `draft` — cover + title + body + table compose, auto-save rewrites the URL; the run reports ok.
 * - `readback-mismatch` — the editor keeps only a truncated paste, so the non-empty post-condition
 *   passes while the body readback does not; the run must fail with stage `article-body-readback`
 *   instead of reporting a saved article.
 * - `public` — the Publish dialog is confirmed and the `/pulse/` URL is the only success signal.
 *
 * Usage: bun tests/fixtures/linkedin-article-dom-runner.ts <scenario>
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser } from 'playwright';
import { chromium } from 'playwright';
import { LinkedinBrowserTransport } from '../../src/index';

export const RECOVERY_HINT = 'bunx playwright install chromium';
export const ARTICLE_ID = '7400000000000000123';
export const PULSE_URL = 'https://www.linkedin.com/pulse/fixture-article-activity-7400000000000000001/';
export const ARTICLE_TITLE = 'A fixture article';
export const ARTICLE_BODY = [
    'Opening paragraph for the fixture article.',
    '',
    '![inline](inline.png)',
    '',
    '| Name | Value |',
    '| --- | --- |',
    '| alpha | 1 |',
    '',
    'Closing paragraph.',
].join('\n');
export const ARTICLE_PARAGRAPH = 'Opening paragraph for the fixture article.';

export type ArticleScenario = 'draft' | 'readback-mismatch' | 'public';
export const SCENARIOS: readonly ArticleScenario[] = ['draft', 'readback-mismatch', 'public'];

/** 1×1 transparent PNG — enough for Chromium to render an `img` and raise the media node count. */
const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8AAAwAB/AL+9W6xAAAAAElFTkSuQmCC',
    'base64',
);

export async function launchChromium(): Promise<Browser> {
    try {
        return await chromium.launch({ headless: true, timeout: 20_000 });
    } catch (error) {
        throw new Error(`linkedin article real-browser fixture could not launch Chromium — run: ${RECOVERY_HINT}`, {
            cause: error,
        });
    }
}

/** The editor double; `truncatePaste` models an editor that keeps only part of the paste. */
export function articleHtml(scenario: ArticleScenario): string {
    const mode = JSON.stringify({ truncatePaste: scenario === 'readback-mismatch' });
    return `<!doctype html>
<html><body>
<button aria-label="Start a post" style="display:none">Start a post</button>
<main>
  <button id="cover-btn" type="button" aria-label="Add cover image">Add cover image</button>
  <div id="cover-slot"></div>
  <input id="title" placeholder="Title" maxlength="150">
  <div id="body" role="textbox" contenteditable="true" class="ProseMirror"></div>
  <button id="media-btn" type="button" aria-label="Insert media">Insert media</button>
  <div id="media-slot"></div>
  <span id="save" class="save-status">Saved</span>
  <button id="publish" type="button">Publish</button>
</main>
<script>
  const MODE = ${mode};
  function step(name) {
    try {
      fetch('/__step?name=' + name);
    } catch (error) {
      // The fixture's own order beacon must never break the editor it instruments.
    }
  }

  const title = document.getElementById('title');
  const body = document.getElementById('body');
  let typedTitle = '';
  let pasted = '';
  let saved = false;
  let mediaCount = 0;

  function maybeSave() {
    if (saved || typedTitle.length === 0 || pasted.length === 0) return;
    saved = true;
    history.pushState({}, '', '/article/edit/${ARTICLE_ID}');
  }

  title.addEventListener('input', () => {
    typedTitle = title.value;
    step('title');
    maybeSave();
  });

  body.addEventListener('paste', (event) => {
    event.preventDefault();
    const incoming = event.clipboardData.getData('text/plain');
    pasted += MODE.truncatePaste ? incoming.slice(0, 5) : incoming;
    body.textContent = pasted;
    step('body');
    maybeSave();
  });

  function mountPicker(slot) {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.addEventListener('change', () => {
      const file = input.files[0];
      const img = document.createElement('img');
      img.src = URL.createObjectURL(file);
      document.getElementById(slot).appendChild(img);
      step(slot === 'cover-slot' ? 'cover' : 'media-' + (mediaCount += 1));
      input.remove();
    });
    document.getElementById(slot).appendChild(input);
  }

  document.getElementById('cover-btn').addEventListener('click', () => mountPicker('cover-slot'));
  document.getElementById('media-btn').addEventListener('click', () => mountPicker('media-slot'));

  document.getElementById('publish').addEventListener('click', () => {
    step('publish');
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    const confirm = document.createElement('button');
    confirm.type = 'button';
    confirm.textContent = 'Publish';
    confirm.addEventListener('click', () => {
      step('confirm');
      history.pushState({}, '', '${new URL(PULSE_URL).pathname}');
      dialog.remove();
    });
    dialog.appendChild(confirm);
    document.body.appendChild(dialog);
  });
</script>
</body></html>`;
}

/** One production run's observable outcome; assertions live in `tests/linkedin-article-dom.test.ts`. */
export interface LinkedinArticleDomFacts {
    scenario: string;
    ok: boolean;
    url?: string;
    id?: string;
    stage?: string;
    error?: string;
    segments?: { markdown: number; image: number; table: number };
    /** DOM events the editor saw, in order and de-duplicated — the fill-order evidence. */
    steps: string[];
    launches: number;
}

export async function runLinkedinArticleScenario(
    browser: Browser,
    scenario: ArticleScenario,
): Promise<LinkedinArticleDomFacts> {
    const scratch = mkdtempSync(join(tmpdir(), 'kk-linkedin-article-'));
    try {
        const profileDir = join(scratch, 'profile');
        mkdirSync(profileDir, { recursive: true });
        // The content and its inline image live side by side; `metadata.source` is how the rail finds it.
        writeFileSync(join(scratch, 'inline.png'), PNG);
        writeFileSync(join(scratch, 'cover.png'), PNG);
        const contentPath = join(scratch, 'content.json');
        writeFileSync(contentPath, '{}');

        let launches = 0;
        const steps: string[] = [];
        const transport = new LinkedinBrowserTransport('article', 'script', {
            launcher: {
                launch: async () => {
                    launches += 1;
                    const context = await browser.newContext();
                    // Registered first so the origin handler below (later registrations win) shadows it.
                    await context.route('**/*', (route) => route.abort());
                    await context.route('https://www.linkedin.com/**', async (route) => {
                        if (route.request().method() !== 'GET') return route.abort();
                        const requested = new URL(route.request().url());
                        if (requested.pathname === '/__step') {
                            const name = requested.searchParams.get('name');
                            if (name !== null) steps.push(name);
                            return route.fulfill({ contentType: 'text/plain', body: '' });
                        }
                        await route.fulfill({
                            contentType: 'text/html; charset=utf-8',
                            body: articleHtml(scenario),
                        });
                    });
                    return context;
                },
            },
            stepTimeoutMs: 3_000,
        });
        const result = await transport.publish({
            content: {
                title: ARTICLE_TITLE,
                body: ARTICLE_BODY,
                format: 'markdown',
                metadata: {
                    publishStatus: scenario === 'public' ? 'public' : 'draft',
                    coverImage: join(scratch, 'cover.png'),
                    source: contentPath,
                },
            },
            options: { profileDir },
        });
        const metadata = (result.metadata ?? {}) as Record<string, unknown>;
        return {
            scenario,
            ok: result.ok,
            ...(result.url === undefined ? {} : { url: result.url }),
            ...(result.id === undefined ? {} : { id: result.id }),
            ...(typeof metadata.stage === 'string' ? { stage: metadata.stage } : {}),
            ...(result.error === undefined ? {} : { error: result.error }),
            ...(metadata.segments === undefined
                ? {}
                : { segments: metadata.segments as { markdown: number; image: number; table: number } }),
            steps: steps.filter((name, index) => name !== steps[index - 1]),
            launches,
        };
    } finally {
        rmSync(scratch, { recursive: true, force: true });
    }
}

if (import.meta.main) {
    const scenario = (process.argv[2] ?? 'draft') as ArticleScenario;
    const browser = await launchChromium();
    try {
        process.stdout.write(`${JSON.stringify(await runLinkedinArticleScenario(browser, scenario))}\n`);
    } finally {
        await browser.close();
    }
}
