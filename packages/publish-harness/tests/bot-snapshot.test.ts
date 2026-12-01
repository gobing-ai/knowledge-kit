import { afterEach, describe, expect, test } from 'bun:test';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BrowserContext, Frame, Page } from 'playwright';
import { BotError } from '../src/bot';
import {
    captureStructuredSnapshot,
    PageRefRegistry,
    parseRef,
    RefMap,
    resolveSnapshotRef,
    type SnapshotRefIdentity,
} from '../src/bot-snapshot';

/**
 * Structured snapshots and frame-scoped refs (0467, A25). The CDP sessions are fakes, so what is
 * asserted is precisely what the browser is asked for and what the caller is handed; the one real
 * Chromium case at the end proves the cross-origin (OOPIF) path end to end and skips where no
 * browser binary is installed.
 */

const identity = (overrides: Partial<SnapshotRefIdentity> = {}): SnapshotRefIdentity => ({
    frameId: 'F1',
    backendNodeId: 7,
    documentId: 'F1:L1',
    ...overrides,
});

describe('parseRef (0467 R2.1)', () => {
    test('accepts every documented spelling', () => {
        for (const input of ['@3', 'ref=3', 'ref = 3', 'e3', 'E3', '3', ' 3 ']) {
            expect(parseRef(input)).toBe(3);
        }
        expect(parseRef(7)).toBe(7);
    });

    test('rejects a guess instead of addressing the wrong element', () => {
        for (const input of ['', '@', 'ref=', 'x3', '@0', '0', '-1', '3.5', '3a']) {
            expect(() => parseRef(input)).toThrow(BotError);
        }
        expect(() => parseRef(0)).toThrow('positive integer');
        expect(() => parseRef('nope')).toThrow('@3, ref=3, e3 or 3');
    });
});

describe('RefMap / PageRefRegistry (0467 R2.1)', () => {
    test('one identity keeps one ref across snapshots and new nodes take the next number', () => {
        const map = new RefMap();
        expect(map.add(identity())).toBe(1);
        expect(map.add(identity({ backendNodeId: 8 }))).toBe(2);
        // Re-adding a known identity returns its original ref: stable numbering.
        expect(map.add(identity())).toBe(1);
        expect(map.get(1)).toEqual(identity());
        expect(map.refOf(identity({ backendNodeId: 8 }))).toBe(2);
        expect(map.size).toBe(2);
        expect(map.entries().map(([ref]) => ref)).toEqual([1, 2]);
    });

    test('a deleted ref is never recycled, so a stale number stays dead', () => {
        const map = new RefMap();
        map.add(identity());
        expect(map.delete(1)).toBe(true);
        expect(map.delete(1)).toBe(false);
        expect(map.get(1)).toBeUndefined();
        expect(map.add(identity({ backendNodeId: 9 }))).toBe(2);
        map.clear();
        expect(map.size).toBe(0);
        expect(map.add(identity({ backendNodeId: 10 }))).toBe(3);
    });

    test('retainDocuments retires exactly the refs whose document was replaced', () => {
        const registry = new PageRefRegistry();
        registry.register(identity({ backendNodeId: 1, documentId: 'F1:L1' }));
        registry.register(identity({ backendNodeId: 2, documentId: 'F1:L1' }));
        registry.register(identity({ frameId: 'F2', backendNodeId: 3, documentId: 'F2:L9' }));

        // Frame F2 navigated (new loaderId); F1 is unchanged.
        expect(registry.retainDocuments(['F1:L1'])).toBe(1);
        expect(registry.size).toBe(2);
        expect(registry.get(3)).toBeUndefined();
        expect(registry.get(1)).toBeDefined();
        expect(registry.retainDocuments(['F1:L1'])).toBe(0);
    });

    test('the frame map is what resolution needs and clear() drops it', () => {
        const registry = new PageRefRegistry();
        const frame = { tag: 'frame' } as unknown as Frame;
        registry.recordFrame('F1', frame);
        expect(registry.frameFor('F1')).toBe(frame);
        expect(registry.frameFor('F2')).toBeUndefined();
        registry.clear();
        expect(registry.frameFor('F1')).toBeUndefined();
    });
});

/** One fake frame: URL, parent chain and the iframe element it lives in. */
interface FakeFrameOptions {
    id: string;
    loaderId: string;
    url: string;
    parent?: FakeFrameOptions;
    /** Box of this frame's iframe element inside its parent. */
    box?: { x: number; y: number; width: number; height: number };
}

interface FakeFrame {
    options: FakeFrameOptions;
    url(): string;
    parentFrame(): Frame | null;
    frameElement(): Promise<{
        boundingBox(): Promise<{ x: number; y: number; width: number; height: number } | null>;
        dispose(): Promise<void>;
    } | null>;
}

function makeFrame(options: FakeFrameOptions): FakeFrame {
    return {
        options,
        url: () => options.url,
        parentFrame: () => (options.parent === undefined ? null : (makeFrame(options.parent) as unknown as Frame)),
        frameElement: async () =>
            options.box === undefined
                ? null
                : {
                      boundingBox: async () => options.box ?? null,
                      dispose: async () => undefined,
                  },
    };
}

interface FakeAxNode {
    ignored?: boolean;
    role?: string;
    name?: string;
    value?: string;
    backendDOMNodeId?: number;
}

/** Fake page whose per-frame CDP sessions answer `getFrameTree`/`getDocument`/AX/box-model. */
function makeSnapshotPage(config: {
    frames: Array<{ options: FakeFrameOptions; nodes: FakeAxNode[] }>;
    /** Override the loaderId a resolution session reports (simulates a navigation). */
    navigateAtResolve?: string;
    resolveNodeThrows?: boolean;
    boxModelQuad?: number[];
}) {
    const detached: string[] = [];
    const sent: string[] = [];
    const frames = config.frames.map((entry) => makeFrame(entry.options));
    const sessions = new Map<
        string,
        { send: (method: string, params?: unknown) => Promise<unknown>; detach: () => Promise<void> }
    >();
    for (const entry of config.frames) {
        const frameId = entry.options.id;
        sessions.set(frameId, {
            send: async (method: string, params?: unknown) => {
                sent.push(`${frameId}:${method}`);
                if (method === 'Page.getFrameTree') {
                    const loaderId = config.navigateAtResolve ?? entry.options.loaderId;
                    return { frameTree: { frame: { id: frameId, loaderId } } };
                }
                if (method === 'DOM.getDocument') return { root: { nodeId: 1 } };
                if (method === 'Accessibility.getFullAXTree') {
                    return {
                        nodes: entry.nodes.map((node) => ({
                            ignored: node.ignored === true,
                            role: { value: node.role },
                            name: { value: node.name },
                            ...(node.value === undefined ? {} : { value: { value: node.value } }),
                            ...(node.backendDOMNodeId === undefined ? {} : { backendDOMNodeId: node.backendDOMNodeId }),
                        })),
                    };
                }
                if (method === 'DOM.resolveNode') {
                    if (config.resolveNodeThrows === true) throw new Error('Could not find node');
                    void params;
                    return { object: { objectId: 'obj-1' } };
                }
                if (method === 'DOM.getBoxModel') {
                    return { model: { content: config.boxModelQuad ?? [10, 20, 110, 20, 110, 60, 10, 60] } };
                }
                throw new Error(`unexpected CDP method ${method}`);
            },
            detach: async () => {
                detached.push(frameId);
            },
        });
    }
    const page = {
        frames: () => frames as unknown as Frame[],
        context: () => ({
            newCDPSession: async (frame: unknown) => {
                const target = frames.find((candidate) => (candidate as unknown as Frame) === frame);
                const session = target === undefined ? undefined : sessions.get(target.options.id);
                if (session === undefined) throw new Error('no such frame');
                return session;
            },
        }),
    };
    return { page: page as unknown as Page, frames, detached, sent };
}

describe('captureStructuredSnapshot (0467 R1.1/R3.1)', () => {
    const MAIN = { id: 'F1', loaderId: 'L1', url: 'https://site.example.com/home?token=SEKRET' };

    test('renders a compact tree with deterministic refs and a frame header per frame', async () => {
        const { page, detached } = makeSnapshotPage({
            frames: [
                {
                    options: MAIN,
                    nodes: [
                        { role: 'RootWebArea', name: 'Home', backendDOMNodeId: 1 },
                        { role: 'button', name: 'Sign   in', backendDOMNodeId: 2 },
                        { role: 'textbox', name: 'Email', value: 'a@b.c', backendDOMNodeId: 3 },
                        { role: 'StaticText', name: 'noise', backendDOMNodeId: 4 },
                        { role: 'generic', name: '', backendDOMNodeId: 5 },
                        { ignored: true, role: 'button', name: 'hidden', backendDOMNodeId: 6 },
                        { role: 'link', name: 'Docs' },
                    ],
                },
                {
                    options: { ...MAIN, id: 'F2', url: 'https://other.example.net/embed', parent: MAIN },
                    nodes: [{ role: 'link', name: 'Inner', backendDOMNodeId: 20 }],
                },
            ],
        });

        const snapshot = await captureStructuredSnapshot(page);

        // Frame headers name the origin+pathname only: a query can carry a grant.
        expect(snapshot.text.split('\n')[0]).toBe('[frame 0] https://site.example.com/home');
        expect(snapshot.text).not.toContain('SEKRET');
        // Only addressable, meaningful roles are kept, refs are 1..n in traversal order.
        expect(snapshot.nodes.map((node) => [node.ref, node.role, node.name, node.frameDepth])).toEqual([
            [1, 'button', 'Sign in', 0],
            [2, 'textbox', 'Email', 0],
            [3, 'link', 'Inner', 1],
        ]);
        expect(snapshot.text).toContain('  3 link "Inner"');
        expect(snapshot.text).toContain('2 textbox "Email" = "a@b.c"');
        expect(snapshot.frameCount).toBe(2);
        expect(snapshot.truncated).toBe(false);
        expect(snapshot.byteLength).toBe(Buffer.byteLength(snapshot.text));
        // Every session is detached, in the order it was opened.
        expect(detached).toEqual(['F1', 'F2']);
    });

    test('a stable page keeps its refs across snapshots and a navigation retires the old ones', async () => {
        const nodes = [
            { role: 'button', name: 'A', backendDOMNodeId: 2 },
            { role: 'button', name: 'B', backendDOMNodeId: 3 },
        ];
        const first = makeSnapshotPage({ frames: [{ options: MAIN, nodes }] });
        const registry = new PageRefRegistry();
        const snapshot = await captureStructuredSnapshot(first.page, { registry });
        expect(snapshot.nodes.map((node) => node.ref)).toEqual([1, 2]);

        // Same document, same nodes: identical numbering, no growth.
        const again = await captureStructuredSnapshot(first.page, { registry });
        expect(again.nodes.map((node) => node.ref)).toEqual([1, 2]);
        expect(registry.size).toBe(2);

        // The frame navigated (new loaderId): the old refs no longer address anything.
        const navigated = makeSnapshotPage({
            frames: [{ options: { ...MAIN, loaderId: 'L2' }, nodes }],
        });
        const after = await captureStructuredSnapshot(navigated.page, { registry });
        expect(after.nodes.map((node) => node.ref)).toEqual([3, 4]);
        expect(registry.size).toBe(2);
        expect(registry.get(1)).toBeUndefined();
    });

    test('byte cap includes UTF-8 names and frame URLs', async () => {
        for (const url of [MAIN.url, `https://site.example.com/${'界'.repeat(20)}`]) {
            const built = makeSnapshotPage({
                frames: [
                    {
                        options: { ...MAIN, url },
                        nodes: [{ role: 'button', name: '界'.repeat(30), backendDOMNodeId: 2 }],
                    },
                ],
            });
            const snapshot = await captureStructuredSnapshot(built.page, { maxBytes: 100 });
            expect(snapshot.byteLength).toBeLessThanOrEqual(100);
            expect(snapshot.truncated).toBe(true);
        }
    });

    test('caps are hard stops that report truncation', async () => {
        const nodes = Array.from({ length: 10 }, (_, index) => ({
            role: 'button',
            name: `B${index}`,
            backendDOMNodeId: index + 2,
        }));
        const first = makeSnapshotPage({ frames: [{ options: MAIN, nodes }] });
        const byNodes = await captureStructuredSnapshot(first.page, { maxNodes: 3 });
        expect(byNodes.nodes).toHaveLength(3);
        expect(byNodes.truncated).toBe(true);

        const second = makeSnapshotPage({ frames: [{ options: MAIN, nodes }] });
        const byBytes = await captureStructuredSnapshot(second.page, { maxBytes: 40 });
        expect(byBytes.truncated).toBe(true);
        expect(Buffer.byteLength(byBytes.text)).toBeLessThanOrEqual(40);

        // Frame depth: an iframe-of-an-iframe is out of reach at depth 0.
        const deep = makeSnapshotPage({
            frames: [
                { options: MAIN, nodes: [{ role: 'button', name: 'top', backendDOMNodeId: 2 }] },
                {
                    options: { ...MAIN, id: 'F2', url: 'https://other.example.net/a', parent: MAIN },
                    nodes: [{ role: 'button', name: 'mid', backendDOMNodeId: 3 }],
                },
                {
                    options: {
                        ...MAIN,
                        id: 'F3',
                        url: 'https://third.example.org/b',
                        parent: { ...MAIN, id: 'F2', url: 'https://other.example.net/a', parent: MAIN },
                    },
                    nodes: [{ role: 'button', name: 'deep', backendDOMNodeId: 4 }],
                },
            ],
        });
        const shallow = await captureStructuredSnapshot(deep.page, { maxFrameDepth: 1 });
        expect(shallow.frameCount).toBe(2);
        expect(shallow.nodes.map((node) => node.name)).toEqual(['top', 'mid']);
    });

    test('a frame that cannot be read fails as a browser error, never a partial claim', async () => {
        const page = {
            frames: () => [
                {
                    url: () => 'https://site.example.com/',
                    parentFrame: () => null,
                },
            ],
            context: () => ({}),
        } as unknown as Page;
        await expect(captureStructuredSnapshot(page)).rejects.toThrow('need a CDP-capable browser context');
    });
});

describe('resolveSnapshotRef (0467 R2.1/R3.1)', () => {
    const MAIN = { id: 'F1', loaderId: 'L1', url: 'https://site.example.com/home' };
    const CHILD = {
        id: 'F2',
        loaderId: 'L9',
        url: 'https://other.example.net/embed',
        parent: MAIN,
        box: { x: 100, y: 50, width: 400, height: 300 },
    };

    async function snapshotted(overrides: Parameters<typeof makeSnapshotPage>[0] = { frames: [] }) {
        const built =
            overrides.frames.length === 0
                ? makeSnapshotPage({
                      ...overrides,
                      frames: [{ options: CHILD, nodes: [{ role: 'button', name: 'Inner', backendDOMNodeId: 42 }] }],
                  })
                : makeSnapshotPage(overrides);
        const snapshot = await captureStructuredSnapshot(built.page);
        return { ...built, snapshot };
    }

    test('resolves a frame-scoped ref to page coordinates through the iframe offset', async () => {
        const { page, snapshot } = await snapshotted();
        const ref = snapshot.nodes[0]?.ref ?? 0;
        expect(ref).toBe(1);

        const resolved = await resolveSnapshotRef(page, '@1', { registry: snapshot.registry });

        expect(resolved.ref).toBe(1);
        expect(resolved.frameId).toBe('F2');
        expect(resolved.documentId).toBe('F2:L9');
        expect(resolved.backendNodeId).toBe(42);
        // Box centre (60,40) inside the frame plus the iframe element's own offset (100,50).
        expect(resolved.center).toEqual({ x: 160, y: 90 });
    });

    test('missing iframe geometry refuses resolution instead of using main-frame coordinates', async () => {
        const built = await snapshotted({
            frames: [
                {
                    options: { ...CHILD, box: undefined },
                    nodes: [{ role: 'button', name: 'Inner', backendDOMNodeId: 42 }],
                },
            ],
        });
        await expect(resolveSnapshotRef(built.page, 1, { registry: built.snapshot.registry })).rejects.toThrow(
            'iframe',
        );
    });

    test('an unknown ref or a frame the registry lost is a usage error', async () => {
        const { page, snapshot } = await snapshotted();
        await expect(resolveSnapshotRef(page, '9', { registry: snapshot.registry })).rejects.toThrow(
            'unknown or stale',
        );

        const empty = new PageRefRegistry();
        empty.register({ frameId: 'F9', backendNodeId: 1, documentId: 'F9:L1' });
        await expect(resolveSnapshotRef(page, '1', { registry: empty })).rejects.toThrow('does not know');
    });

    test('a frame that navigated since the snapshot fails closed', async () => {
        const built = makeSnapshotPage({
            frames: [{ options: MAIN, nodes: [{ role: 'button', name: 'A', backendDOMNodeId: 2 }] }],
        });
        const snapshot = await captureStructuredSnapshot(built.page);
        // The same frame, but its loader moved on: the recorded document is gone.
        const frame = built.frames[0] as unknown as Frame;
        const navigated = {
            frames: () => [frame],
            context: () => ({
                newCDPSession: async () => ({
                    send: async (method: string) =>
                        method === 'Page.getFrameTree'
                            ? { frameTree: { frame: { id: 'F1', loaderId: 'L2' } } }
                            : { root: { nodeId: 1 } },
                    detach: async () => undefined,
                }),
            }),
        } as unknown as Page;

        await expect(resolveSnapshotRef(navigated, '1', { registry: snapshot.registry })).rejects.toThrow('is stale');
    });

    test('a node the browser can no longer resolve, or a missing box, never invents a target', async () => {
        const gone = await snapshotted({ frames: [], resolveNodeThrows: true });
        await expect(resolveSnapshotRef(gone.page, '1', { registry: gone.snapshot.registry })).rejects.toThrow(
            'no longer addresses a live element',
        );

        const boxless = await snapshotted({ frames: [], boxModelQuad: [1, 2] });
        const resolved = await resolveSnapshotRef(boxless.page, '1', { registry: boxless.snapshot.registry });
        expect(resolved.center).toBeNull();
    });
});

/**
 * Real Chromium: the cross-origin path is the whole point of this task, and only a real browser
 * puts an iframe in its own site-isolated renderer. Skips where no browser binary is installed.
 */
function chromiumMissing(): boolean {
    try {
        const { chromium } = require('playwright') as typeof import('playwright');
        const executable = chromium.executablePath();
        return executable === '' || !existsSync(executable);
    } catch {
        return true;
    }
}

const realSnapshot = test.skipIf(chromiumMissing());

describe('structured snapshots on real Chromium (0467 R3.1)', () => {
    let profileDir = '';

    afterEach(() => {
        if (profileDir !== '') rmSync(profileDir, { recursive: true, force: true });
        profileDir = '';
    });

    realSnapshot(
        'walks nested and cross-origin iframes and resolves a ref inside the OOPIF',
        async () => {
            const inner = Bun.serve({
                hostname: '127.0.0.1',
                port: 0,
                fetch: (request): Response =>
                    new URL(request.url).pathname === '/nested'
                        ? new Response(
                              `<iframe src="http://localhost:${inner.port}/deep" width="300" height="100" style="margin: 20px"></iframe>`,
                              { headers: { 'content-type': 'text/html' } },
                          )
                        : new Response(
                              '<html><body><a href="/docs">Inner Docs</a><button onclick="this.textContent = \'Paid\'">Pay now</button></body></html>',
                              {
                                  headers: { 'content-type': 'text/html' },
                              },
                          ),
            });
            const outer = Bun.serve({
                hostname: '127.0.0.1',
                port: 0,
                fetch: () =>
                    new Response(
                        `<html><body><h1>Outer</h1><button id="go">Sign in</button>` +
                            // Same site (port only): shares the parent's renderer → the fallback path.
                            `<iframe src="http://127.0.0.1:${inner.port}/same" width="400" height="200"></iframe>` +
                            // Different site (host): site-isolated, so it gets its own CDP session (OOPIF).
                            `<iframe src="http://localhost:${inner.port}/oopif" width="400" height="200"></iframe>` +
                            `<iframe src="http://127.0.0.1:${inner.port}/nested" width="400" height="200"></iframe>` +
                            '</body></html>',
                        { headers: { 'content-type': 'text/html' } },
                    ),
            });
            const { chromium } = require('playwright') as typeof import('playwright');
            profileDir = mkdtempSync(join(tmpdir(), 'kk-bot-snapshot-'));
            chmodSync(profileDir, 0o700);
            const context: BrowserContext = await chromium.launchPersistentContext(profileDir, {
                headless: true,
                viewport: { width: 1400, height: 1000 },
                channel: 'chromium',
                args: ['--disable-blink-features=AutomationControlled'],
                ignoreDefaultArgs: ['--enable-automation'],
            });
            try {
                const page = context.pages()[0] ?? (await context.newPage());
                await page.goto(`http://127.0.0.1:${outer.port}/start`, { waitUntil: 'load' });
                // Both iframes must be loaded before their AX trees are worth reading.
                for (let index = 0; index < 2; index += 1) {
                    await page.frameLocator('iframe').nth(index).locator('button').first().waitFor({ timeout: 15_000 });
                }
                await page.frameLocator('iframe').nth(2).frameLocator('iframe').locator('button').waitFor();

                const snapshot = await captureStructuredSnapshot(page);
                expect(snapshot.frameCount).toBeGreaterThanOrEqual(2);
                // Both the same-process iframe and the OOPIF contribute nodes, at depth 1.
                const payNow = snapshot.nodes.filter((node) => node.name === 'Pay now');
                expect(payNow).toHaveLength(3);
                const inner = payNow.at(-1);
                expect(inner?.frameDepth).toBe(2);

                for (const node of payNow) {
                    const resolved = await resolveSnapshotRef(page, node.ref, { registry: snapshot.registry });
                    expect(resolved.frameId).toBe(node.frameId);
                    expect(resolved.center).not.toBeNull();
                    await page.mouse.click(resolved.center?.x ?? 0, resolved.center?.y ?? 0);
                    expect(await resolved.frame.locator('button').first().textContent()).toBe('Paid');
                }

                // A navigation replaces the document, so the old ref stops resolving.
                await page.goto(`http://127.0.0.1:${outer.port}/next`, { waitUntil: 'load' });
                await expect(
                    resolveSnapshotRef(page, `@${inner?.ref ?? 1}`, { registry: snapshot.registry }),
                ).rejects.toThrow();
                const refreshed = await captureStructuredSnapshot(page, { registry: snapshot.registry });
                expect(refreshed.truncated).toBe(false);
                const lastRef = Math.max(...refreshed.nodes.map((node) => node.ref));
                snapshot.registry.clear();
                expect(snapshot.registry.size).toBe(0);
                expect(snapshot.registry.frameFor(inner?.frameId ?? '')).toBeUndefined();
                const reset = await captureStructuredSnapshot(page, { registry: snapshot.registry });
                expect(reset.nodes.every((node) => node.ref > lastRef)).toBe(true);
            } finally {
                await context.close();
                outer.stop(true);
                inner.stop(true);
                if (profileDir !== '') mkdirSync(profileDir, { recursive: true });
            }
        },
        120_000,
    );
});
