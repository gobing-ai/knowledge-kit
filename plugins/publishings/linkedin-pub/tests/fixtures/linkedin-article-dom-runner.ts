/**
 * Named real-Chromium fixture runner for the LinkedIn long-form article (task 0528 AC2), modeled on
 * `linkedin-pub-dom-runner.ts`: the PRODUCTION `LinkedinBrowserTransport` drives a headless Chromium
 * whose only reachable origin is `https://www.linkedin.com`, served by route interception. A
 * catch-all route aborts every other request — zero live calls.
 *
 * The editor shape mirrors the live editor's markup as observed on 2026-12-10 (headline textarea,
 * ProseMirror body, "Upload from computer" cover trigger, image-icon insert trigger, each opening a
 * native file chooser and then a media modal whose Next places the file, the status message, the
 * "Next" publish entry and its dialog) and it reproduces the three
 * behaviours the flow must observe rather than assume: the paste has to land in the editor, the
 * title's first auto-save moves the URL to `/article/edit/<id>` and wipes the body (live 2026-12-10, so
 * the body must be composed after it), and publishing has to move the URL to `/pulse/`.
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
  <button id="cover-btn" type="button" aria-label="Upload from computer">Upload from computer</button>
  <div id="cover-slot"></div>
  <textarea id="article-editor-headline__textarea" placeholder="Title" maxlength="150"></textarea>
  <div id="body" role="textbox" contenteditable="true" class="ProseMirror" aria-label="Article editor content"></div>
  <button id="media-btn" type="button" class="scaffold-formatted-text-editor-icon-button"><svg data-test-icon="image-medium" width="24" height="24"></svg></button>
  <div id="media-slot"></div>
  <span id="save" class="article-editor-article-status__message">Draft - saved</span>
  <button id="publish" type="button" class="article-editor-nav__publish">Next</button>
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

  const title = document.getElementById('article-editor-headline__textarea');
  const body = document.getElementById('body');
  let typedTitle = '';
  let pasted = '';
  let saved = false;
  let mediaCount = 0;

  // The first auto-save creates the draft a beat after the title, re-initialising the body editor.
  function maybeSave() {
    if (saved || typedTitle.length === 0) return;
    saved = true;
    setTimeout(() => {
      history.pushState({}, '', '/article/edit/${ARTICLE_ID}');
      pasted = '';
      body.textContent = '';
    }, 300);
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
  });

  // Live rail: the trigger opens a native chooser; the file previews in a modal; only Next places it.
  function mountPicker(slot) {
    const input = document.createElement('input');
    input.type = 'file';
    input.className = 'visually-hidden';
    input.accept = 'image/jpeg,image/png';
    input.addEventListener('change', () => {
      const src = URL.createObjectURL(input.files[0]);
      input.remove();
      const modal = document.createElement('div');
      modal.setAttribute('role', 'dialog');
      modal.className = 'artdeco-modal article-editor__media-editor-modal';
      const preview = document.createElement('img');
      preview.src = src;
      const next = document.createElement('button');
      next.type = 'button';
      next.className = 'share-box-footer__primary-btn';
      next.textContent = 'Next';
      next.addEventListener('click', () => {
        const img = document.createElement('img');
        img.src = src;
        if (slot === 'cover-slot') {
          img.className = 'article-editor-cover-image-v2__image';
          document.getElementById(slot).appendChild(img);
          step('cover');
        } else {
          const figure = document.createElement('figure');
          figure.className = 'article-editor-figure-image';
          figure.appendChild(img);
          document.getElementById(slot).appendChild(figure);
          step('media-' + (mediaCount += 1));
        }
        modal.remove();
      });
      modal.append(preview, next);
      document.body.appendChild(modal);
    });
    document.body.appendChild(input);
    input.click();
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
