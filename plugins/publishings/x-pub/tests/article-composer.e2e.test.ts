import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Content } from '@gobing-ai/kk-core';
import type { BrowserLauncher, ProfileLaunchRequest } from '@gobing-ai/ts-browser-automation';
import { type Browser, type BrowserContext, chromium } from 'playwright';
import { XArticleBrowserTransport } from '../src/index';

const DRAFT_URL = 'https://x.com/compose/articles/edit/123456';

interface FixtureOptions {
    /** 0-based clipboard paste whose rendered blocks are dropped entirely. */
    dropPaste?: number;
    /** 0-based clipboard paste whose last rendered block is dropped. */
    dropLastBlockOfPaste?: number;
    /** Reverse the cumulative composer blocks once this 0-based paste has landed. */
    reverseBlocksAtPaste?: number;
}

interface FixtureSnapshot {
    pastes: { html: string; plain: string }[];
    images: string[];
    tables: string[];
    publishClicks: number;
    editorBlocks: string[];
}

/**
 * Offline X article composer fixture: a real Chromium page with the measured article controls
 * (`Write` → edit URL, two-step title, Draft.js-shaped block editor, Insert → Media/Table
 * dialogs, Publish) that records the real clipboard payload and appends it as composer blocks.
 */
function fixtureHtml(options: FixtureOptions): string {
    return `<!doctype html>
<html><head><meta charset="utf-8"><style>
#editor { display: none; }
#body-editor { min-height: 80px; border: 1px solid #ccc; }
[data-block="true"] { min-height: 1.2em; }
#publishButton { width: 80px; height: 24px; }
</style></head>
<body>
<button data-testid="empty_state_button_text">Write</button>
<div id="editor">
  <div data-testid="twitter-article-title">(Needs title)</div>
  <div id="title-host"></div>
  <div data-testid="composer">
    <div class="DraftEditor-editorContainer">
      <div contenteditable="true" id="body-editor"></div>
    </div>
    <button aria-label="Add Media">Insert</button>
  </div>
  <button data-testid="publishButton">Publish</button>
</div>
<script>
(() => {
    const fixtureOptions = ${JSON.stringify(options)};
    const fixture = { pastes: [], images: [], tables: [], publishClicks: 0, pasteCount: 0 };
    window.__fixtureSnapshot = () => ({
        pastes: fixture.pastes,
        images: fixture.images,
        tables: fixture.tables,
        publishClicks: fixture.publishClicks,
        editorBlocks: Array.from(document.querySelectorAll('[data-block="true"]'))
            .map((block) => String(block.textContent || '').trim())
            .filter((text) => text !== ''),
    });

    class FixtureClipboardItem {
        constructor(data) { this.data = data; }
        async getType(type) {
            const value = this.data[type] ?? '';
            return new Blob([value], { type });
        }
    }
    Object.defineProperty(window, 'ClipboardItem', { configurable: true, writable: true, value: FixtureClipboardItem });
    const fakeClipboard = {
        write: async (items) => {
            const item = items[0];
            const html = await (await item.getType('text/html')).text();
            const plain = await (await item.getType('text/plain')).text();
            fixture.pastes.push({ html, plain });
            window.__pendingClipboard = { html, plain };
        },
    };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: fakeClipboard });

    const SKIP = new Set(['IMG', 'TABLE', 'SVG', 'VIDEO', 'PICTURE', 'IFRAME', 'NOSCRIPT', 'STYLE', 'SCRIPT']);
    const BLOCK = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'UL', 'OL', 'BLOCKQUOTE', 'PRE', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'FIGURE', 'FIGCAPTION', 'HR']);
    const extractBlocks = (rootNode) => {
        const blocks = [];
        let buffer = '';
        const flush = () => {
            const text = buffer;
            buffer = '';
            if (text.trim() !== '') blocks.push(text);
        };
        const walk = (node) => {
            if (node.nodeType === 3) { buffer += node.nodeValue ?? ''; return; }
            if (node.nodeType !== 1) return;
            const tag = node.tagName;
            if (SKIP.has(tag)) return;
            if (tag === 'BR') { buffer += ' '; return; }
            if (BLOCK.has(tag)) {
                flush();
                for (const child of node.childNodes) walk(child);
                flush();
                return;
            }
            for (const child of node.childNodes) walk(child);
        };
        walk(rootNode);
        flush();
        return blocks;
    };
    const blocksFromHtml = (html) => {
        const doc = document.implementation.createHTMLDocument('');
        const holder = doc.createElement('div');
        holder.innerHTML = html;
        return extractBlocks(holder);
    };
    const editor = () => document.getElementById('body-editor');
    const appendBlock = (text) => {
        const block = document.createElement('div');
        block.setAttribute('data-block', 'true');
        block.textContent = text;
        editor().appendChild(block);
    };
    const reverseEditorBlocks = () => {
        const parent = editor();
        const blocks = Array.from(parent.children);
        blocks.reverse().forEach((child) => parent.appendChild(child));
    };
    const appendPaste = (html) => {
        const index = fixture.pasteCount;
        fixture.pasteCount += 1;
        let blocks = blocksFromHtml(html);
        if (fixtureOptions.dropPaste === index) blocks = [];
        else if (fixtureOptions.dropLastBlockOfPaste === index) blocks = blocks.slice(0, -1);
        for (const text of blocks) appendBlock(text);
        if (fixtureOptions.reverseBlocksAtPaste === index) reverseEditorBlocks();
    };

    document.addEventListener('keydown', (event) => {
        const key = String(event.key || '').toLowerCase();
        if ((event.metaKey || event.ctrlKey) && key === 'v') {
            if (window.__pendingClipboard) {
                event.preventDefault();
                const html = window.__pendingClipboard.html;
                window.__pendingClipboard = null;
                appendPaste(html);
            }
            return;
        }
        if (event.key === 'Enter' && editor().contains(event.target)) {
            event.preventDefault();
            appendBlock('');
        }
    });

    document.querySelector('[data-testid="empty_state_button_text"]').addEventListener('click', () => {
        document.getElementById('editor').style.display = 'block';
        history.pushState({}, '', '/compose/articles/edit/123456');
    });
    document.querySelector('[data-testid="twitter-article-title"]').addEventListener('click', () => {
        if (document.querySelector('textarea[placeholder="Add a title"]') !== null) return;
        const textarea = document.createElement('textarea');
        textarea.setAttribute('placeholder', 'Add a title');
        document.getElementById('title-host').appendChild(textarea);
    });
    document.querySelector('[data-testid="publishButton"]').addEventListener('click', () => {
        fixture.publishClicks += 1;
        history.pushState({}, '', '/i/articles/123456');
    });

    const openMediaDialog = () => {
        const dialog = document.createElement('div');
        dialog.setAttribute('role', 'dialog');
        const input = document.createElement('input');
        input.type = 'file';
        input.setAttribute('data-testid', 'fileInput');
        input.addEventListener('change', () => {
            const file = input.files && input.files[0];
            fixture.images.push(file ? file.name : 'file');
            const block = document.createElement('div');
            block.setAttribute('data-block', 'true');
            block.setAttribute('contenteditable', 'false');
            const img = document.createElement('img');
            img.src = file ? URL.createObjectURL(file) : 'data:image/png;base64,';
            block.appendChild(img);
            editor().appendChild(block);
            dialog.remove();
        });
        dialog.appendChild(input);
        document.body.appendChild(dialog);
    };
    const openTableDialog = (block) => {
        document.querySelectorAll('[role="dialog"]').forEach((el) => el.remove());
        const dialog = document.createElement('div');
        dialog.setAttribute('role', 'dialog');
        const textarea = document.createElement('textarea');
        const update = document.createElement('button');
        update.textContent = 'Update';
        update.addEventListener('click', () => {
            fixture.tables.push(textarea.value);
            block.setAttribute('data-table-markdown', textarea.value);
            dialog.remove();
        });
        dialog.appendChild(textarea);
        dialog.appendChild(update);
        document.body.appendChild(dialog);
    };
    const addTableBlock = (rows, cols) => {
        const block = document.createElement('div');
        block.setAttribute('data-block', 'true');
        block.setAttribute('contenteditable', 'false');
        const table = document.createElement('table');
        const tbody = document.createElement('tbody');
        for (let r = 0; r < rows; r += 1) {
            const tr = document.createElement('tr');
            for (let c = 0; c < cols; c += 1) {
                tr.appendChild(document.createElement('td'));
            }
            tbody.appendChild(tr);
        }
        table.appendChild(tbody);
        const edit = document.createElement('button');
        edit.setAttribute('aria-label', 'Edit block');
        edit.style.width = '12px';
        edit.style.height = '12px';
        edit.addEventListener('click', () => openTableDialog(block));
        block.appendChild(table);
        block.appendChild(edit);
        editor().appendChild(block);
    };
    const openTableGrid = () => {
        const grid = document.createElement('div');
        for (let r = 1; r <= 10; r += 1) {
            for (let c = 1; c <= 10; c += 1) {
                const button = document.createElement('button');
                button.setAttribute('aria-label', 'Insert a ' + r + ' by ' + c + ' table');
                button.style.width = '12px';
                button.style.height = '12px';
                button.addEventListener('click', () => {
                    grid.remove();
                    addTableBlock(r, c);
                });
                grid.appendChild(button);
            }
        }
        document.body.appendChild(grid);
    };
    document.querySelector('button[aria-label="Add Media"]').addEventListener('click', () => {
        document.querySelectorAll('[data-media-menu]').forEach((el) => el.remove());
        const menu = document.createElement('div');
        menu.setAttribute('data-media-menu', 'true');
        const media = document.createElement('button');
        media.setAttribute('role', 'menuitem');
        media.textContent = 'Media';
        media.addEventListener('click', () => {
            menu.remove();
            openMediaDialog();
        });
        const table = document.createElement('button');
        table.setAttribute('role', 'menuitem');
        table.textContent = 'Table';
        table.addEventListener('click', () => {
            menu.remove();
            openTableGrid();
        });
        menu.appendChild(media);
        menu.appendChild(table);
        document.body.appendChild(menu);
    });
})();
</script>
</body></html>`;
}

interface FixtureLauncher {
    launcher: BrowserLauncher;
    snapshots: FixtureSnapshot[];
}

function makeFixtureLauncher(browser: Browser, options: FixtureOptions = {}): FixtureLauncher {
    const snapshots: FixtureSnapshot[] = [];
    const launcher = {
        async launch(_request: ProfileLaunchRequest) {
            const context = await browser.newContext();
            await context.route('**/*', async (route) => {
                await route.fulfill({ status: 200, contentType: 'text/html', body: fixtureHtml(options) });
            });
            const page = await context.newPage();
            let saved = false;
            const close = async (): Promise<void> => {
                if (!saved) {
                    saved = true;
                    try {
                        const raw = String(
                            await page.evaluate(
                                'JSON.stringify(window.__fixtureSnapshot ? window.__fixtureSnapshot() : null)',
                            ),
                        );
                        const parsed = JSON.parse(raw) as FixtureSnapshot | null;
                        if (parsed !== null) snapshots.push(parsed);
                    } catch {
                        // A closed or navigated page has no snapshot; the test assertions catch that.
                    }
                }
                await context.close();
            };
            const fakeContext = {
                pages: () => [page],
                newPage: async () => page,
                close,
            };
            return fakeContext as unknown as BrowserContext;
        },
    };
    return { launcher: launcher as unknown as BrowserLauncher, snapshots };
}

function transport(launcher: BrowserLauncher, stepTimeoutMs = 2_000): XArticleBrowserTransport {
    return new XArticleBrowserTransport('script', { launcher, stepTimeoutMs });
}

function editorSnapshot(fixture: FixtureLauncher): FixtureSnapshot {
    const snapshot = fixture.snapshots[fixture.snapshots.length - 1];
    if (snapshot === undefined) throw new Error('fixture produced no snapshot');
    return snapshot;
}

const articleContent = (body: string, metadata?: Record<string, unknown>): Content => ({
    title: 'Fixture article',
    body,
    format: 'markdown',
    ...(metadata === undefined ? {} : { metadata }),
});

/** > 2,000 UTF-16 units per block: chunk 1 is the oversized block; chunk 2 has short and repeated CJK. */
const mixedBody = `${`第一段：${'重复内容。'.repeat(420)}`}\n\n短\n\n${'重复段落。'.repeat(40)}`;

const originalChannelDir = process.env.X_PROFILE_DIR;
const originalSharedDir = process.env.KK_BROWSER_PROFILE_DIR;
const originalRest = process.env.X_ARTICLE_REST_MS;
let browser: Browser;

beforeAll(async () => {
    browser = await chromium.launch({ headless: true });
});

afterAll(async () => {
    await browser.close();
});

beforeEach(() => {
    delete process.env.X_PROFILE_DIR;
    delete process.env.KK_BROWSER_PROFILE_DIR;
    process.env.X_ARTICLE_REST_MS = '0';
});

afterEach(() => {
    if (originalChannelDir === undefined) delete process.env.X_PROFILE_DIR;
    else process.env.X_PROFILE_DIR = originalChannelDir;
    if (originalSharedDir === undefined) delete process.env.KK_BROWSER_PROFILE_DIR;
    else process.env.KK_BROWSER_PROFILE_DIR = originalSharedDir;
    if (originalRest === undefined) delete process.env.X_ARTICLE_REST_MS;
    else process.env.X_ARTICLE_REST_MS = originalRest;
});

describe('offline X article composer fixture (0553)', () => {
    test('AC1/AC4: dropped tail with visible edit URL fails at first mismatch and never clicks Publish; intact paste drafts', async () => {
        const dropped = makeFixtureLauncher(browser, { dropPaste: 1 });
        const droppedResult = await transport(dropped.launcher).publish({
            content: articleContent(mixedBody, { publishStatus: 'public' }),
        });

        expect(droppedResult.ok).toBe(false);
        expect(droppedResult.error).toContain('did not land in the composer');
        expect(droppedResult.error).toContain('chunk 2/2');
        expect(droppedResult.error).toContain('block 2');
        expect(droppedResult.error).toContain("expected '短'");
        const droppedSnapshot = editorSnapshot(dropped);
        expect(droppedSnapshot.publishClicks).toBe(0);
        expect(droppedSnapshot.pastes).toHaveLength(2);

        const intact = makeFixtureLauncher(browser);
        const intactResult = await transport(intact.launcher).publish({
            content: articleContent(mixedBody),
        });

        expect(intactResult.ok).toBe(true);
        expect(intactResult.url).toBe(DRAFT_URL);
        expect(intactResult.message).toContain('draft');
        const intactSnapshot = editorSnapshot(intact);
        expect(intactSnapshot.publishClicks).toBe(0);
        expect(intactSnapshot.pastes).toHaveLength(2);
        expect(intactSnapshot.pastes[0]?.html).toContain('<p>');
        expect(intactSnapshot.pastes[1]?.html).toContain('<p>短</p>');
        expect(intactSnapshot.editorBlocks.some((block) => block.includes('第一段：'))).toBe(true);
        expect(intactSnapshot.editorBlocks).toContain('短');
    });

    test('AC2/AC3: long CRLF body with repeated and short CJK drafts with complete ordered readback', async () => {
        const paragraphs = [1, 2, 3, 4].map((index) => `第${index}段 ${'内容句子。'.repeat(120)}`);
        const body = `${paragraphs.join('\r\n\r\n')}\r\n\r\n短\r\n\r\n尾段 ${'重复。'.repeat(40)}\r\n`;
        const fixture = makeFixtureLauncher(browser);
        const result = await transport(fixture.launcher).publish({ content: articleContent(body) });

        expect(result.ok).toBe(true);
        expect(result.url).toBe(DRAFT_URL);
        const snapshot = editorSnapshot(fixture);
        expect(snapshot.publishClicks).toBe(0);
        expect(snapshot.pastes.length).toBeGreaterThan(1);
        expect(snapshot.pastes[0]?.plain).toContain('第1段');
        expect(snapshot.editorBlocks.some((block) => block.includes('第1段'))).toBe(true);
        expect(snapshot.editorBlocks).toContain('短');
        expect(snapshot.editorBlocks.some((block) => block.includes('尾段'))).toBe(true);
    });

    test('AC3: native image and table segments draft with complete ordered prose', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'x-pub-e2e-'));
        const imagePath = join(dir, 'chart.png');
        writeFileSync(imagePath, 'png');
        try {
            const table = '| Col A | Col B |\n| --- | --- |\n| 1 | 2 |';
            const body = [
                `开头段落 ${'甲乙丙丁。'.repeat(4)}`,
                '',
                `![chart](${imagePath})`,
                '',
                table,
                '',
                `结尾段落 ${'重复。'.repeat(4)}`,
            ].join('\n');
            const fixture = makeFixtureLauncher(browser);
            const result = await transport(fixture.launcher, 4_000).publish({ content: articleContent(body) });

            expect(result.ok).toBe(true);
            expect(result.url).toBe(DRAFT_URL);
            const snapshot = editorSnapshot(fixture);
            expect(snapshot.publishClicks).toBe(0);
            expect(snapshot.images).toEqual(['chart.png']);
            expect(snapshot.tables).toEqual([table]);
            expect(snapshot.pastes.length).toBe(2);
            expect(snapshot.editorBlocks.some((block) => block.includes('开头段落'))).toBe(true);
            expect(snapshot.editorBlocks.some((block) => block.includes('结尾段落'))).toBe(true);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    test('AC3: reordered previously pasted prose fails before completion', async () => {
        const fixture = makeFixtureLauncher(browser, { reverseBlocksAtPaste: 1 });
        const result = await transport(fixture.launcher).publish({ content: articleContent(mixedBody) });

        expect(result.ok).toBe(false);
        expect(result.error).toContain('chunk 2/2');
        expect(result.error).toContain('first mismatch at block 1');
        expect(editorSnapshot(fixture).publishClicks).toBe(0);
    });

    test('AC3: dropped block from a previously pasted append fails before completion', async () => {
        const body = '第一段内容。\n\n短';
        const fixture = makeFixtureLauncher(browser, { dropLastBlockOfPaste: 0 });
        const result = await transport(fixture.launcher).publish({ content: articleContent(body) });

        expect(result.ok).toBe(false);
        expect(result.error).toContain('did not land in the composer');
        expect(result.error).toContain('block 2');
        expect(result.error).toContain("expected '短'");
        expect(editorSnapshot(fixture).publishClicks).toBe(0);
    });
});
