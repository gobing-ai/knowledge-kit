import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { type BotTranscript, emptyTranscript } from '../src/bot-record';
import { selectorFor } from '../src/bot-record-normalize';
import { replayBot, replayBotSession } from '../src/bot-replay';
import { captureStructuredSnapshot } from '../src/bot-snapshot';

/**
 * The real-Chromium half of the replay suite, split from `bot-replay.test.ts` (2026-12-05).
 *
 * WHY: these cases launch a browser per case and one waits on a live page, so they are wall-clock
 * heavy and load-sensitive. In the fast tier (`--parallel=8` over the whole repo) every one of them
 * crossed its 30s/60s budget and bun killed the hung processes. The browser-free half covers the
 * same module in the fast tier; this file runs serially in `bun run test:heavy`.
 */

const testid = (value: string) => ({ selector: `[data-testid="${value}"]`, rank: 'testid' as const });

describe('replay in real headless Chromium', () => {
    const PAGE = `<!doctype html>
<button data-testid="go" style="display:none" onclick="document.title='hidden'">Go</button>
<button data-testid="go" onclick="document.title='visible'">Go</button>
<button data-testid="ghost" style="display:none">Ghost</button>`;

    function steps(selector: string): BotTranscript {
        const t = {
            ...emptyTranscript({ bot: 'fixture', startUrl: 'about:blank', redacted: true }),
            startUrl: 'about:blank',
        };
        t.steps.push({ i: 0, t: 0, kind: 'click', url: 'about:blank', target: { selector, rank: 'testid' } } as never);
        return t;
    }

    test('a hidden duplicate does not fail the step, and the click lands on the visible node', async () => {
        const { chromium } = await import('playwright');
        const browser = await chromium.launch({ headless: true });
        try {
            const page = await browser.newPage();
            await page.setContent(PAGE);

            const result = await replayBotSession('fixture', steps('[data-testid="go"]'), { page, submit: true });

            expect(result.rows[0]).toMatchObject({ ok: true, selectorCount: 1 });
            expect(await page.title()).toBe('visible');
        } finally {
            await browser.close();
        }
    }, 30_000);

    test('a target that only exists hidden fails the step instead of passing', async () => {
        const { chromium } = await import('playwright');
        const browser = await chromium.launch({ headless: true });
        try {
            const page = await browser.newPage();
            await page.setContent(PAGE);

            const result = await replayBotSession('fixture', steps('[data-testid="ghost"]'), {
                page,
                submit: true,
                stepTimeoutMs: 500,
            });

            expect(result.rows[0]).toMatchObject({ ok: false, selectorCount: 0 });
        } finally {
            await browser.close();
        }
    }, 30_000);
});

describe('replay waits for a target a live page renders late', () => {
    test('a button that appears after the step starts still resolves within the step timeout', async () => {
        const { chromium } = await import('playwright');
        const browser = await chromium.launch({ headless: true });
        try {
            const page = await browser.newPage();
            await page.setContent(
                `<!doctype html><script>setTimeout(() => { const b = document.createElement('button'); b.dataset.testid = 'late'; b.onclick = () => { document.title = 'clicked'; }; b.textContent = 'Late'; document.body.append(b); }, 400);</script>`,
            );
            const t = {
                ...emptyTranscript({ bot: 'fixture', startUrl: 'about:blank', redacted: true }),
                startUrl: 'about:blank',
            };
            t.steps.push({ i: 0, t: 0, kind: 'click', url: 'about:blank', target: testid('late') });

            const result = await replayBotSession('fixture', t, { page, submit: true, stepTimeoutMs: 5_000 });

            expect(result.rows[0]).toMatchObject({ ok: true, selectorCount: 1 });
            expect(await page.title()).toBe('clicked');
        } finally {
            await browser.close();
        }
    }, 30_000);

    test('a visible aria-hidden twin does not end the wait before the reachable target renders', async () => {
        // X: the background composer is visible under aria-hidden while the compose modal is still
        // mounting; waiting on the first visible match counted before the modal editor existed (2026-11-17).
        const { chromium } = await import('playwright');
        const browser = await chromium.launch({ headless: true });
        try {
            const page = await browser.newPage();
            await page.setContent(
                `<!doctype html><main aria-hidden="true"><button data-testid="editor">bg</button></main><script>setTimeout(() => { const d = document.createElement('div'); d.setAttribute('role', 'dialog'); d.innerHTML = '<button data-testid="editor" onclick="document.title=\\'modal\\'">modal</button>'; document.body.append(d); }, 400);</script>`,
            );
            const t = {
                ...emptyTranscript({ bot: 'fixture', startUrl: 'about:blank', redacted: true }),
                startUrl: 'about:blank',
            };
            t.steps.push({ i: 0, t: 0, kind: 'click', url: 'about:blank', target: testid('editor') });

            const result = await replayBotSession('fixture', t, { page, submit: true, stepTimeoutMs: 5_000 });

            expect(result.rows[0]).toMatchObject({ ok: true, selectorCount: 1 });
            expect(await page.title()).toBe('modal');
        } finally {
            await browser.close();
        }
    }, 30_000);

    test('a role-text selector resolves a control whose label sits in a child span', async () => {
        // Threads wraps every button label in spans; a `:text-is` role selector resolved 0 (2026-11-17).
        const { chromium } = await import('playwright');
        const browser = await chromium.launch({ headless: true });
        try {
            const page = await browser.newPage();
            await page.setContent(
                `<!doctype html><div role="button" onclick="document.title='post'"><div><span>Post</span></div></div><div role="button"><span>Post</span> Options</div>`,
            );
            const target = selectorFor('div[role="button"]', 'Post');
            const t = {
                ...emptyTranscript({ bot: 'fixture', startUrl: 'about:blank', redacted: true }),
                startUrl: 'about:blank',
            };
            if (!('selector' in target)) throw new Error('expected a resolved selector');
            t.steps.push({ i: 0, t: 0, kind: 'click', url: 'about:blank', target });

            const result = await replayBotSession('fixture', t, { page, submit: true, stepTimeoutMs: 1_000 });

            expect(target.rank).toBe('role-text');
            expect(result.rows[0]).toMatchObject({ ok: true, selectorCount: 1 });
            expect(await page.title()).toBe('post');
        } finally {
            await browser.close();
        }
    }, 30_000);

    test('a twin under aria-hidden or inert does not count, and the reachable node is the one clicked', async () => {
        // X keeps its background composer under aria-hidden behind the compose modal (2026-11-17).
        const { chromium } = await import('playwright');
        const browser = await chromium.launch({ headless: true });
        try {
            const page = await browser.newPage();
            await page.setContent(
                `<!doctype html><main aria-hidden="true"><button data-testid="editor" onclick="document.title='hidden'">E</button></main><section inert><button data-testid="editor" onclick="document.title='inert'">E</button></section><div role="dialog"><button data-testid="editor" onclick="document.title='modal'">E</button></div>`,
            );
            const t = {
                ...emptyTranscript({ bot: 'fixture', startUrl: 'about:blank', redacted: true }),
                startUrl: 'about:blank',
            };
            t.steps.push({ i: 0, t: 0, kind: 'click', url: 'about:blank', target: testid('editor') });

            const result = await replayBotSession('fixture', t, { page, submit: true, stepTimeoutMs: 1_000 });

            expect(result.rows[0]).toMatchObject({ ok: true, selectorCount: 1 });
            expect(await page.title()).toBe('modal');
        } finally {
            await browser.close();
        }
    }, 30_000);
});

describe('replayBot in real headless Chromium against the local-post page (AC6)', () => {
    test('a snapshot target hidden before replay stops with a failed row and screenshot (0468)', async () => {
        const { chromium } = await import('playwright');
        const browser = await chromium.launch({ headless: true });
        try {
            const page = await browser.newPage();
            await page.setContent('<button onclick="document.title = \'clicked\'">Target</button>');
            const snapshot = await captureStructuredSnapshot(page);
            const ref = snapshot.nodes.find((node) => node.name === 'Target')?.ref;
            expect(ref).toBeDefined();
            await page.locator('button').evaluate((button) => {
                button.style.display = 'none';
            });
            const transcript = emptyTranscript({ bot: 'fixture', startUrl: page.url(), redacted: true });
            transcript.startUrl = page.url();
            transcript.steps.push({ i: 0, t: 0, kind: 'click', url: page.url(), target: testid('unused') });
            const screenshots: number[] = [];
            const result = await replayBotSession('fixture', transcript, {
                page,
                submit: true,
                refTarget: { registry: snapshot.registry, refs: { 0: ref ?? 0 } },
                screenshot: async (step) => {
                    screenshots.push(step);
                    await page.screenshot({ path: '.spur/run/0468-boxless-replay.png' });
                },
            });
            expect(result.rows).toEqual([
                { step: 0, kind: 'click', url: page.url(), ref, ok: false, detail: `ref ${ref} has no clickable box` },
            ]);
            expect(screenshots).toEqual([0]);
            expect(await page.title()).toBe('');
            await Bun.write('.spur/run/0468-boxless-replay.json', `${JSON.stringify(result, null, 2)}\n`);
        } finally {
            await browser.close();
        }
    });

    const fixture = JSON.parse(
        readFileSync(join(import.meta.dir, 'fixtures', 'bot-record', 'local-post.json'), 'utf8'),
    ) as BotTranscript;

    /** Serve the page local-post.json was recorded on; `submit: false` drops the Publish button. */
    function serve(options: { submit: boolean }) {
        const posts: string[] = [];
        const server = Bun.serve({
            port: 0,
            hostname: '127.0.0.1',
            fetch(request) {
                const url = new URL(request.url);
                if (request.method === 'POST') {
                    posts.push(url.pathname);
                    return Response.json({ data: { id: 'p-123' } }, { status: 201 });
                }
                const body =
                    url.pathname === '/compose'
                        ? `<textarea data-testid="editor"></textarea>${
                              options.submit
                                  ? `<button data-testid="submit" onclick="fetch('/api/posts?draft=1',{method:'POST'})">Publish</button>`
                                  : ''
                          }`
                        : `<button data-testid="compose" onclick="location.href='/compose'">Compose</button>`;
                return new Response(`<!doctype html>${body}`, { headers: { 'content-type': 'text/html' } });
            },
        });
        // The fixture was recorded on :4319; point it at this run's port.
        const transcript = JSON.parse(
            JSON.stringify(fixture).replaceAll('http://127.0.0.1:4319', `http://127.0.0.1:${server.port}`),
        ) as BotTranscript;
        return { posts, server, transcript };
    }

    async function run(options: { submit: boolean; withSubmit?: boolean; stepTimeoutMs?: number }) {
        const { chromium } = await import('playwright');
        const dir = mkdtempSync(join(tmpdir(), 'kk-bot-replay-live-'));
        const root = join(dir, 'profiles');
        mkdirSync(join(root, 'local-post'), { recursive: true });
        const site = serve({ submit: options.submit });
        try {
            const replay = await replayBot('local-post', site.transcript, {
                root,
                leaseRoot: join(dir, 'leases'),
                outDir: join(dir, 'evidence'),
                submit: options.withSubmit === true,
                ...(options.stepTimeoutMs === undefined ? {} : { stepTimeoutMs: options.stepTimeoutMs }),
                launcher: {
                    launch: ({ profileDir }: { profileDir: string }) =>
                        chromium.launchPersistentContext(profileDir, { headless: true }),
                } as never,
            });
            // Give a stray submit a moment to reach the server before counting.
            await Bun.sleep(200);
            return { ...replay, posts: [...site.posts], dir };
        } finally {
            site.server.stop(true);
        }
    }

    test('stops before Publish: no POST reaches the page, one ok row and one screenshot per executed step', async () => {
        const { result, replayPath, posts, dir } = await run({ submit: true });
        try {
            expect(posts).toEqual([]);
            expect(result.stoppedBeforeSubmit).toBe(true);
            expect(result.rows.map((row) => [row.step, row.kind, row.ok])).toEqual([
                [0, 'navigate', true],
                [1, 'click', true],
                [2, 'type', true],
                [4, 'click', false],
            ]);
            const written = JSON.parse(readFileSync(replayPath, 'utf8')) as { screenshots: string[] };
            expect(written.screenshots.map((path) => basename(path))).toEqual(['00.png', '01.png', '02.png']);
            for (const shot of written.screenshots) expect(readFileSync(shot).subarray(1, 4).toString()).toBe('PNG');
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    }, 60_000);

    test('a removed button stops the run on that step with a failed row', async () => {
        const { result, posts, dir } = await run({ submit: false, withSubmit: true, stepTimeoutMs: 1_000 });
        try {
            expect(posts).toEqual([]);
            expect(result.stoppedBeforeSubmit).toBe(false);
            expect(result.rows.at(-1)).toMatchObject({ step: 4, ok: false, selectorCount: 0 });
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    }, 60_000);
});
