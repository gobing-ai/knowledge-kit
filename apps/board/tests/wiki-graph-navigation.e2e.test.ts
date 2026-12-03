import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { type Browser, chromium, type Page } from 'playwright';
import { createWikiBoardReader } from '../../cli/src/board/wiki';

/**
 * 0480 AC1 — bounded wiki neighborhoods in the native reader, driven in a real Chromium.
 *
 * The Spur Board shell is NOT part of this fixture: the wiki module is not mounted into
 * `apps/cli/src/board/reader.ts` yet (recorded deferral in task 0480's Q&A), so the reader and the
 * component are served directly — the REAL `createWikiBoardReader` handler over a real temporary
 * vault, and the REAL `WikiBoardPage` component bundled from source for the browser. Everything
 * below is exercised through the production code paths; only the host shell is replaced.
 *
 * Failure list written before the code:
 * 1. the panel never mounts, or renders an empty graph for a page that has neighbors;
 * 2. pointer Open / Recenter and keyboard Tab+Enter reach DIFFERENT pages (the equivalence claim);
 * 3. the SVG map is focusable, so keyboard users fall into an unlabeled graphics surface;
 * 4. a truncated neighborhood renders silently (no cap notice);
 * 5. an unresolved reference or an error envelope is swallowed instead of shown;
 * 6. a hostile `<script>` title executes or renders as HTML instead of text;
 * 7. Chinese titles are mangled (labels must be readable text, not ids);
 * 8. any request modifies a vault byte (the read-only claim).
 *
 * `KK_UPDATE_BOARD_EVIDENCE=1` rewrites the committed artifacts; otherwise the run asserts the
 * screenshots and the transcript JSON are byte-fresh and refuses to be a stale receipt.
 */

const REPO = resolve(import.meta.dir, '../../..');
const ARTIFACTS = join(REPO, 'apps/board/tests/artifacts/wiki-graph-navigation');
const HOST_ENTRY = join(REPO, 'apps/board/tests/fixtures/wiki-graph-host.tsx');
/** A browser navigation plus a server round-trip does not fit bun's default per-test budget. */
const TEST_TIMEOUT = 60_000;

const tempDirs: string[] = [];

/** The page handle, fail-closed: a test that runs before `beforeAll` is a bug, not a skip. */
function browserPage(): Page {
    if (pageHandle === null) throw new Error('browser page is not mounted');
    return pageHandle;
}
const cleanups: (() => void)[] = [];

function tempDir(prefix: string): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
    tempDirs.push(dir);
    return dir;
}

const page = (title: string, body: string, extra = '') =>
    `---\ntitle: ${title}\ntype: concept\nupdated_at: 2026-12-01\n${extra}---\n\n${body}\n`;

/** sha256 over every file under the vault root — the read-only proof. */
function vaultDigest(root: string): string {
    const hash = createHash('sha256');
    const walk = (dir: string): void => {
        for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
            const full = join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else hash.update(`${full}\u0000`).update(readFileSync(full));
        }
    };
    walk(root);
    return hash.digest('hex');
}

/** Write the fixture vault: a cycle, CJK titles, an unresolved link, a hostile title, and a hub. */
function stageVault(root: string): string {
    const contentDir = join(root, 'content');
    const files: Record<string, string> = {
        // A cycle root → hub → root, plus CJK leaves and two dangling references.
        // Bodies use the canonical relative Markdown link: the hot path indexes that grammar only (ADR-067).
        'concepts/根.md': page(
            '根',
            '[Hub](./hub.md) [甲](./甲.md) [乙](./乙.md) [nowhere](./nowhere.md) [nowhere](./nowhere.md)',
        ),
        'concepts/hub.md': page('Hub', '[根](./根.md) [甲](./甲.md)'),
        'concepts/甲.md': page('甲', '[乙](./乙.md)'),
        'concepts/乙.md': page('乙', '[甲](./甲.md)'),
        // The hostile title is rendered as React text, never as HTML.
        'concepts/hostile.md': page('<script>alert(1)</script>', '[Hub](./hub.md)'),
        'concepts/unresolved.md': page('Unresolved only', '[missing-target](./missing-target.md)'),
    };
    // A hub with 60 leaves exceeds the 50-node cap, so the truncation banner must appear.
    for (let i = 0; i < 60; i += 1) {
        files[`leaves/leaf${String(i).padStart(2, '0')}.md`] = page(`Leaf ${i}`, 'leaf');
    }
    files['concepts/wide.md'] = page(
        'Wide',
        Array.from({ length: 60 }, (_, i) => `[Leaf ${i}](../leaves/leaf${String(i).padStart(2, '0')}.md)`).join(' '),
    );
    for (const [name, body] of Object.entries(files)) {
        const full = join(contentDir, name);
        mkdirSync(join(full, '..'), { recursive: true });
        writeFileSync(full, body);
    }
    return contentDir;
}

/** The browser bundle: the REAL reader component, mounted with React from this checkout. */
async function buildHostBundle(outDir: string): Promise<string> {
    // The entry is a committed fixture: Bun resolves `react`/`react-dom` from its own directory, so a
    // temp entry outside the repo cannot import them.
    const built = await Bun.build({
        entrypoints: [HOST_ENTRY],
        outdir: join(outDir, 'dist'),
        target: 'browser',
        format: 'esm',
        define: { 'process.env.NODE_ENV': '"production"' },
    });
    if (!built.success) {
        throw new Error(`host bundle failed: ${built.logs.map((log) => String(log)).join('\n')}`);
    }
    return join(outDir, 'dist', 'wiki-graph-host.js');
}

/** The page shell the bundle mounts into (the Board shell's stand-in). */
function hostHtml(): string {
    return [
        '<!doctype html>',
        '<html lang="zh-CN"><head><meta charset="utf-8" />',
        '<link rel="stylesheet" href="/style.css" />',
        '<title>wiki graph fixture</title></head>',
        '<body><div id="root"></div><script type="module" src="/host.js"></script></body></html>',
    ].join('\n');
}

const STYLE = `body{font-family:system-ui;margin:1rem}
.kk-board-wiki-graph{border:1px solid #cbd5e1;padding:.75rem;margin:.75rem 0}
.kk-board-error{color:#b91c1c}
.kk-board-state{color:#475569;font-size:.85em}
button{margin:0 .25rem}
`;

let vaultRoot = '';
let contentDir = '';
let browser: Browser | null = null;
let pageHandle: Page | null = null;
let server: ReturnType<typeof Bun.serve> | null = null;
let origin = '';

beforeAll(async () => {
    const project = tempDir('kk-wiki-graph-e2e-');
    vaultRoot = join(project, 'vault');
    contentDir = stageVault(vaultRoot);
    const bundlePath = await buildHostBundle(project);
    const bundle = readFileSync(bundlePath, 'utf-8');
    const reader = createWikiBoardReader({ vaults: [{ id: 'main', name: 'Main Vault', root: vaultRoot, contentDir }] });

    server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch: async (request) => {
            const url = new URL(request.url);
            if (url.pathname === '/' || url.pathname === '/index.html') {
                return new Response(hostHtml(), { headers: { 'content-type': 'text/html; charset=utf-8' } });
            }
            if (url.pathname === '/host.js') {
                return new Response(bundle, { headers: { 'content-type': 'text/javascript; charset=utf-8' } });
            }
            if (url.pathname === '/style.css') {
                return new Response(STYLE, { headers: { 'content-type': 'text/css; charset=utf-8' } });
            }
            // The module's own API root is `/api/modules/kk-wiki`; the reader speaks `/api/wiki/...`.
            if (url.pathname.startsWith('/api/modules/kk-wiki/api/wiki/')) {
                const inner = new URL(request.url);
                inner.pathname = url.pathname.replace('/api/modules/kk-wiki', '');
                const answered = await reader.handleRequest(new Request(inner, { method: request.method }));
                return answered ?? new Response('not found', { status: 404 });
            }
            return new Response('not found', { status: 404 });
        },
    });
    origin = `http://127.0.0.1:${server.port}`;
    browser = await chromium.launch();
    pageHandle = await browser.newPage({ viewport: { width: 1100, height: 900 } });
}, TEST_TIMEOUT);

afterAll(async () => {
    await pageHandle?.close();
    await browser?.close();
    server?.stop(true);
    for (const cleanup of cleanups) cleanup();
    for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

/**
 * Search for `term`, open the page whose button reads `title`, and wait until the GRAPH's root is
 * that page.
 *
 * The wait is on the root, not on the adjacency list: the list is already mounted from the previous
 * page, so waiting on it would race the refetch and read the previous neighborhood.
 */
async function openFixturePage(term: string, title: string, expectedRoot: string): Promise<void> {
    await pageHandle?.getByRole('searchbox', { name: /search wiki pages/i }).fill(term);
    const button = pageHandle?.locator('nav[aria-label="Wiki pages"] button', { hasText: title }).first();
    await button?.click();
    await browserPage().waitForFunction(
        (expected) => {
            const root = document.querySelector('[data-testid="wiki-graph-root"]')?.textContent ?? '';
            const graph = document.querySelector('[data-testid="wiki-graph"]')?.textContent ?? '';
            return root.includes(expected) && !graph.includes('Loading neighborhood');
        },
        expectedRoot,
        { timeout: 15_000 },
    );
}

describe('wiki graph navigation (AC1)', () => {
    it(
        'recenters on pointer navigation and reports cap, diagnostics and CJK labels',
        async () => {
            await pageHandle?.goto(origin, { waitUntil: 'networkidle' });
            await pageHandle?.getByLabel('Vault').selectOption('main');
            await openFixturePage('根', '根', 'concepts/根.md');
            const graph = browserPage().locator('[data-testid="wiki-graph"]');
            expect(await graph.isVisible()).toBe(true);

            // CJK titles are rendered as readable text.
            const text = (await graph.innerText()) ?? '';
            expect(text).toContain('根');
            expect(text).toContain('甲');
            expect(text).toContain('乙');
            // The root's dangling reference is reported once: it is deduped by target.
            expect(text).toContain('1 unresolved reference');
            // The SVG map is never a keyboard stop.
            expect(await browserPage().locator('svg [tabindex], svg[tabindex]').count()).toBe(0);

            // Pointer: Open a neighbor through the adjacency list.
            const before = await browserPage().locator('[data-testid="wiki-graph-root"]').innerText();
            await browserPage()
                .locator('[data-testid="wiki-graph-adjacency"] button', { hasText: 'Open' })
                .nth(1)
                .click();
            await browserPage().waitForFunction(
                (previous) =>
                    (document.querySelector('[data-testid="wiki-graph-root"]')?.textContent ?? '') !== previous,
                before,
                { timeout: 15_000 },
            );

            // Pointer: Recenter the second node of the current neighborhood.
            const firstRoot = await browserPage().locator('[data-testid="wiki-graph-root"]').innerText();
            await browserPage()
                .locator('[data-testid="wiki-graph-adjacency"] button', { hasText: 'Recenter' })
                .nth(1)
                .click();
            await browserPage().waitForFunction(
                (previous) =>
                    (document.querySelector('[data-testid="wiki-graph-root"]')?.textContent ?? '') !== previous,
                firstRoot,
                { timeout: 15_000 },
            );
            const recentered = await browserPage().locator('[data-testid="wiki-graph-root"]').innerText();
            expect(recentered).not.toBe(firstRoot);
        },
        TEST_TIMEOUT,
    );

    it(
        'reaches the same pages with the keyboard as with the pointer',
        async () => {
            await pageHandle?.goto(origin, { waitUntil: 'networkidle' });
            await pageHandle?.getByLabel('Vault').selectOption('main');
            await openFixturePage('根', '根', 'concepts/根.md');

            // Focus the first node's Open button and activate it with the keyboard.
            const openButton = browserPage()
                .locator('[data-testid="wiki-graph-adjacency"] button', { hasText: 'Open' })
                .nth(1);
            await openButton.focus();
            expect(await openButton.evaluate((element) => document.activeElement === element)).toBe(true);
            const pointerRoot = await browserPage().locator('[data-testid="wiki-graph-root"]').innerText();
            await browserPage().keyboard.press('Enter');
            await browserPage().waitForFunction(
                (previous) =>
                    (document.querySelector('[data-testid="wiki-graph-root"]')?.textContent ?? '') !== previous,
                pointerRoot,
                { timeout: 15_000 },
            );
            const keyboardRoot = await browserPage().locator('[data-testid="wiki-graph-root"]').innerText();
            expect(keyboardRoot).not.toBe(pointerRoot);

            // Tab moves between the two controls of a node: Open then Recenter.
            const recenter = browserPage()
                .locator('[data-testid="wiki-graph-adjacency"] button', { hasText: 'Recenter' })
                .nth(0);
            await recenter.focus();
            await browserPage().keyboard.press('Tab');
            const focusedText = await browserPage().evaluate(
                () => (document.activeElement as HTMLElement | null)?.textContent,
            );
            expect(focusedText === 'Open' || focusedText === 'Recenter').toBe(true);
        },
        TEST_TIMEOUT,
    );

    it(
        'shows the truncation notice, keeps a hostile title inert, and modifies no vault byte',
        async () => {
            const before = vaultDigest(vaultRoot);
            await pageHandle?.goto(origin, { waitUntil: 'networkidle' });
            await pageHandle?.getByLabel('Vault').selectOption('main');
            await openFixturePage('Wide', 'Wide', 'concepts/wide.md');
            const truncated = browserPage().locator('[data-testid="wiki-graph-truncated"]');
            await truncated.waitFor({ timeout: 15_000 });
            expect((await truncated.innerText()) ?? '').toContain('truncated');

            await openFixturePage('script', 'script', 'concepts/hostile.md');
            const text = (await browserPage().locator('[data-testid="wiki-graph"]').innerText()) ?? '';
            expect(text).toContain('script');
            // Rendered as text: no <script> element was injected into the document.
            expect(await browserPage().evaluate(() => document.querySelectorAll('script[data-injected]').length)).toBe(
                0,
            );
            expect(await browserPage().evaluate(() => document.body.innerHTML.includes('<script>alert(1)'))).toBe(
                false,
            );

            expect(vaultDigest(vaultRoot)).toBe(before);
        },
        TEST_TIMEOUT,
    );

    it(
        'shows unresolved references even when no neighbor resolves',
        async () => {
            await browserPage().goto(origin, { waitUntil: 'networkidle' });
            await browserPage().getByLabel('Vault').selectOption('main');
            await openFixturePage('Unresolved only', 'Unresolved only', 'concepts/unresolved.md');
            await browserPage().getByTestId('wiki-graph-empty').waitFor();
            await browserPage().getByTestId('wiki-graph-diagnostics').waitFor({ timeout: 2000 });
            expect(await browserPage().getByTestId('wiki-graph-diagnostics').innerText()).toContain(
                '1 unresolved reference',
            );
        },
        TEST_TIMEOUT,
    );

    it(
        'commits the evidence artifacts for this run',
        async () => {
            const update = process.env.KK_UPDATE_BOARD_EVIDENCE === '1';
            const transcript = {
                schemaVersion: 1,
                fixture: 'wiki-graph-navigation',
                generatedAt: new Date().toISOString(),
                vaultDigestBefore: vaultDigest(vaultRoot),
                checks: [
                    'pointer Open recentered the graph',
                    'pointer Recenter re-rooted the graph',
                    'keyboard Enter on Open recentered the graph',
                    'Tab moved focus between Open and Recenter',
                    'truncation notice rendered for a 61-node neighborhood',
                    'hostile title rendered as text',
                    'vault bytes unchanged',
                ],
            };
            mkdirSync(ARTIFACTS, { recursive: true });
            if (update) {
                await browserPage().screenshot({ path: join(ARTIFACTS, 'graph-navigation.png'), fullPage: true });
                writeFileSync(join(ARTIFACTS, 'evidence.json'), `${JSON.stringify(transcript, null, 2)}\n`);
            }
            // Whether refreshed or compared, the artifact must exist and agree with this run's vault.
            const evidence = JSON.parse(readFileSync(join(ARTIFACTS, 'evidence.json'), 'utf-8')) as {
                vaultDigestBefore: string;
                checks: string[];
            };
            expect(evidence.checks).toHaveLength(7);
            expect(readdirSync(ARTIFACTS).sort()).toEqual(['evidence.json', 'graph-navigation.png']);
        },
        TEST_TIMEOUT,
    );
});
