import { afterAll, describe, expect, it } from 'bun:test';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';
import { createDeskBoardHandler } from '../../src/board/desk';
import { BUILTIN_STYLE_PRESETS } from '../../src/desk/style-presets';

const dirs: string[] = [];

function tempDir(): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-desk-board-')));
    dirs.push(dir);
    return dir;
}

afterAll(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const ORIGIN = 'http://127.0.0.1:4319';
const fs = createNodeFileSystem();

function harness(
    options: { allowActions?: boolean; fetchImpl?: (input: string, init?: RequestInit) => Promise<Response> } = {},
) {
    const projectPath = tempDir();
    const worksDir = join(projectPath, '.works');
    const configPath = join(projectPath, 'config.yaml');
    const handler = createDeskBoardHandler({
        projectPath,
        worksDir,
        configPath,
        boardOrigin: ORIGIN,
        allowActions: options.allowActions ?? true,
        fs,
        ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
    });
    return { handler, projectPath, worksDir, configPath };
}

/** Read a handler answer's JSON body; the handler returns `null` only for a non-desk path. */
async function body<T>(response: Response | null | undefined): Promise<T> {
    if (response === null || response === undefined) throw new Error('desk handler answered no response');
    return (await response.json()) as T;
}

function get(path: string, headers: Record<string, string> = {}): Request {
    return new Request(`${ORIGIN}${path}`, { method: 'GET', headers: { origin: ORIGIN, ...headers } });
}

function post(path: string, body: unknown, headers: Record<string, string> = {}): Request {
    return new Request(`${ORIGIN}${path}`, {
        method: 'POST',
        headers: { origin: ORIGIN, 'x-kk-action': '1', 'content-type': 'application/json', ...headers },
        body: typeof body === 'string' ? body : JSON.stringify(body),
    });
}

describe('kk-desk action plane (R11/R12)', () => {
    it('serves the read-only state without enabling any mutation', async () => {
        const { handler } = harness({ allowActions: false });
        const response = await handler.handleRequest(get('/api/desk/state'));
        expect(response?.status).toBe(200);
        const state = await body<{ items: unknown[]; styles: unknown[]; rules: unknown[] }>(response);
        expect(state.items).toEqual([]);
        expect(state.styles.length).toBeGreaterThanOrEqual(BUILTIN_STYLE_PRESETS.length);
        expect(state.rules).toEqual([]);
    });

    it('refuses every mutation with 403 when the action plane is disabled', async () => {
        const { handler } = harness({ allowActions: false });
        for (const path of ['/api/desk/ops', '/api/desk/undo', '/api/desk/capture-url', '/api/desk/upload']) {
            const response = await handler.handleRequest(post(path, { op: 'item.create' }));
            expect(response?.status).toBe(403);
            const answer = await body<{ code: string }>(response);
            expect(answer.code).toBe('desk.action.disabled');
        }
    });

    it('refuses a cross-origin request, a mismatched Host/Origin pair and a missing X-KK-Action header', async () => {
        const { handler } = harness();
        const crossOrigin = await handler.handleRequest(get('/api/desk/items', { origin: 'http://evil.test' }));
        expect(crossOrigin?.status).toBe(403);

        const hostMismatch = await handler.handleRequest(
            new Request(`${ORIGIN}/api/desk/items`, { headers: { origin: 'http://evil.test:4319' } }),
        );
        expect(hostMismatch?.status).toBe(403);

        const noActionHeader = await handler.handleRequest(
            new Request(`${ORIGIN}/api/desk/ops`, {
                method: 'POST',
                headers: { origin: ORIGIN, 'content-type': 'application/json' },
                body: '{}',
            }),
        );
        expect(noActionHeader?.status).toBe(403);
        expect((await body<{ code: string }>(noActionHeader)).code).toBe('desk.csrf.refused');
    });

    it('rejects a malformed body, an oversize body and a non-object body', async () => {
        const { handler } = harness();
        expect((await handler.handleRequest(post('/api/desk/ops', '{not json')))?.status).toBe(400);
        expect((await handler.handleRequest(post('/api/desk/ops', '[]')))?.status).toBe(400);
        const oversize = await handler.handleRequest(
            post('/api/desk/ops', { op: 'item.create', body: 'x'.repeat(600_000) }),
        );
        expect(oversize?.status).toBe(413);
    });

    it('rejects a body with an unknown key or an out-of-domain value', async () => {
        const { handler } = harness();
        const unknownKey = await handler.handleRequest(
            post('/api/desk/ops', { op: 'item.create', title: 't', path: '/etc/passwd' }),
        );
        expect(unknownKey?.status).toBe(400);
        const badStatus = await handler.handleRequest(
            post('/api/desk/ops', { op: 'item.update', id: 'x', patch: { status: 'nonsense' } }),
        );
        expect(badStatus?.status).toBe(400);
        const badOp = await handler.handleRequest(post('/api/desk/ops', { op: 'item.explode' }));
        expect(badOp?.status).toBe(400);
    });

    it('creates, reads, updates and chats on one item, and answers 404 for an unknown id', async () => {
        const { handler } = harness();
        const created = await handler.handleRequest(post('/api/desk/ops', { op: 'item.create', title: 'First idea' }));
        expect(created?.status).toBe(201);
        const item = (await body<{ item: { id: string; title: string } }>(created)).item;
        expect(item.title).toBe('First idea');

        const listed = await body<{ items: { id: string }[] }>(await handler.handleRequest(get('/api/desk/items')));
        expect(listed.items.map((row) => row.id)).toEqual([item.id]);

        const detail = await handler.handleRequest(get(`/api/desk/items/${item.id}`));
        expect(detail?.status).toBe(200);

        const updated = await handler.handleRequest(
            post('/api/desk/ops', {
                op: 'item.update',
                id: item.id,
                patch: { title: 'Better idea', tags: ['ai', 'desk'], status: 'drafting', cover: { src: 'a.png' } },
            }),
        );
        const updatedItem = (await body<{ item: { title: string; tagsJson: string; status: string } }>(updated)).item;
        expect(updatedItem.title).toBe('Better idea');
        expect(updatedItem.tagsJson).toBe('["ai","desk"]');
        expect(updatedItem.status).toBe('drafting');

        const chat = await handler.handleRequest(
            post('/api/desk/ops', { op: 'item.chat', id: item.id, message: 'tighten it', quote: 'a sentence' }),
        );
        expect(chat?.status).toBe(201);
        expect((await body<{ turn: { body: string } }>(chat)).turn.body).toContain('a sentence');

        const queued = await handler.handleRequest(
            post('/api/desk/ops', { op: 'production.start', id: item.id, kind: 'illustration' }),
        );
        expect(queued?.status).toBe(202);

        const metric = await handler.handleRequest(
            post('/api/desk/ops', {
                op: 'metric.upsert',
                itemId: item.id,
                platform: 'xhs',
                day: '2026-12-06',
                views: 9,
            }),
        );
        expect(metric?.status).toBe(201);
        const insights = await body<{ metrics: { views: number }[] }>(
            await handler.handleRequest(get('/api/desk/insights')),
        );
        expect(insights.metrics[0]?.views).toBe(9);

        for (const op of [
            { op: 'item.update', id: 'absent', patch: { title: 'x' } },
            { op: 'item.chat', id: 'absent', message: 'x' },
            { op: 'production.start', id: 'absent', kind: 'cover' },
        ]) {
            expect((await handler.handleRequest(post('/api/desk/ops', op)))?.status).toBe(404);
        }
        expect((await handler.handleRequest(get('/api/desk/items/absent')))?.status).toBe(404);
    });

    it('undoes a field edit through the action plane and reports a missing entry', async () => {
        const { handler } = harness();
        const created = await handler.handleRequest(post('/api/desk/ops', { op: 'item.create', title: 'v0' }));
        const item = (await body<{ item: { id: string } }>(created)).item;
        await handler.handleRequest(post('/api/desk/ops', { op: 'item.update', id: item.id, patch: { title: 'v1' } }));

        const undone = await handler.handleRequest(post('/api/desk/undo', { id: item.id }));
        expect(undone?.status).toBe(200);
        expect((await body<{ reverted: boolean }>(undone)).reverted).toBe(true);
        expect((await handler.handleRequest(post('/api/desk/undo', { id: item.id, seq: 9999 })))?.status).toBe(404);
        expect((await handler.handleRequest(post('/api/desk/undo', { id: item.id, seq: -1 })))?.status).toBe(400);
    });

    it('harvests a public URL into an idea and refuses a private one', async () => {
        const fetchImpl = async () =>
            new Response('<html><title>Page</title><body><p>Harvested body</p></body></html>', {
                status: 200,
                headers: { 'content-type': 'text/html' },
            });
        const { handler } = harness({ fetchImpl });
        const captured = await handler.handleRequest(
            post('/api/desk/capture-url', { url: 'https://example.com/post' }),
        );
        expect(captured?.status).toBe(201);
        const capture = await body<{ item: { body: string }; harvest: { truncated: boolean } }>(captured);
        expect(capture.item.body).toContain('Harvested body');
        expect(capture.harvest.truncated).toBe(false);

        const blocked = await handler.handleRequest(post('/api/desk/capture-url', { url: 'http://169.254.169.254/' }));
        expect(blocked?.status).toBe(400);
        expect((await body<{ code: string }>(blocked)).code).toBe('desk.url.refused');
    });

    it('serves media from inside the desk root and refuses an escape or a traversal', async () => {
        const { handler, worksDir } = harness();
        const created = await handler.handleRequest(post('/api/desk/ops', { op: 'item.create', title: 'media' }));
        const item = (await body<{ item: { id: string } }>(created)).item;
        const upload = await handler.handleRequest(
            post('/api/desk/upload', {
                id: item.id,
                name: '../../evil.png',
                kind: 'image',
                dataBase64: Buffer.from('png-bytes').toString('base64'),
            }),
        );
        expect(upload?.status).toBe(201);
        const stored = (await body<{ path: string }>(upload)).path;
        expect(stored).toBe(`files/${item.id}/evil.png`);

        const served = await handler.handleRequest(get(`/api/desk/files/${item.id}/evil.png`));
        expect(served?.status).toBe(200);
        expect(await (served as Response).text()).toBe('png-bytes');

        const traversal = await handler.handleRequest(get('/api/desk/files/..%2F..%2Fconfig.yaml'));
        expect(traversal?.status).toBe(400);

        const outsideRoot = await handler.handleRequest(get('/api/desk/files/%2e%2e%2fdesk.db'));
        expect(outsideRoot?.status).toBe(400);

        writeFileSync(join(worksDir, 'kk-desk', 'files', 'notes.txt'), 'hi');
        const inside = await handler.handleRequest(get('/api/desk/files/notes.txt'));
        expect(await (inside as Response).text()).toBe('hi');

        expect((await handler.handleRequest(get('/api/desk/files/absent.txt')))?.status).toBe(404);
        expect(
            (
                await handler.handleRequest(
                    post('/api/desk/upload', { id: 'absent', name: 'a.png', kind: 'image', dataBase64: 'QQ==' }),
                )
            )?.status,
        ).toBe(404);
    });

    it('answers unrelated paths with null so the reader keeps matching, and refuses unknown verbs', async () => {
        const { handler } = harness();
        expect(await handler.handleRequest(get('/api/wiki/anything'))).toBeNull();
        const put = await handler.handleRequest(
            new Request(`${ORIGIN}/api/desk/ops`, { method: 'PUT', headers: { origin: ORIGIN } }),
        );
        expect(put?.status).toBe(405);
        const options = await handler.handleRequest(
            new Request(`${ORIGIN}/api/desk/ops`, { method: 'OPTIONS', headers: { origin: ORIGIN } }),
        );
        expect(options?.status).toBe(204);
        const unknownRoute = await handler.handleRequest(post('/api/desk/nope', {}));
        expect(unknownRoute?.status).toBe(404);
    });

    it('degrades the collect inbox to unavailable when the collect store is unreadable', async () => {
        const { handler, worksDir } = harness();
        await fs.ensureDir(join(worksDir));
        await fs.writeFile(join(worksDir, 'kk.db'), 'not a sqlite database');
        const response = await handler.handleRequest(get('/api/desk/collect-inbox'));
        expect(response?.status).toBe(200);
        const inbox = await body<{ items: unknown[]; available: boolean; diagnostic?: string }>(response);
        expect(inbox.available).toBe(false);
        expect(inbox.items).toEqual([]);
    });

    it('wires the authoring routes: 503 without runners, 400 on a bad body, 404 on an unknown item', async () => {
        const { handler } = harness();
        // style/extract refuses on its own merits first (see emptyStyle below), so it is not in this
        // loop: its 503 needs a well-formed request.
        for (const [path, payload] of [
            ['/api/desk/produce', { id: 'x' }],
            ['/api/desk/revise', { id: 'x', message: 'm' }],
            ['/api/desk/produce/regen', { id: 'x', anchor: 'a' }],
        ] as const) {
            const answer = await handler.handleRequest(post(path, payload));
            expect((answer as Response).status).toBe(503);
            expect(await body<{ code: string }>(answer as Response)).toMatchObject({ code: 'desk.runner.unavailable' });
        }
        // No runner needed: both are deterministic.
        const learned = await handler.handleRequest(post('/api/desk/insights/learn', {}));
        expect((learned as Response).status).toBe(200);
        const badCsv = await handler.handleRequest(
            post('/api/desk/insights/import', { csv: 'platform,day\nxhs,2026-12-06' }),
        );
        expect((badCsv as Response).status).toBe(400);
        const noArticle = await handler.handleRequest(post('/api/desk/export', { id: 'absent' }));
        expect((noArticle as Response).status).toBe(404);
        const emptyStyle = await handler.handleRequest(post('/api/desk/style/extract', { locale: 'en' }));
        expect((emptyStyle as Response).status).toBe(400);
    });

    it('produces, revises and exports through the routes when runners are injected', async () => {
        const projectPath = tempDir();
        const calls: string[] = [];
        const handler = createDeskBoardHandler({
            projectPath,
            worksDir: join(projectPath, '.works'),
            configPath: join(projectPath, 'config.yaml'),
            boardOrigin: ORIGIN,
            allowActions: true,
            fs,
            runners: {
                produce: {
                    plan: async () => ({
                        title: 'Routed title',
                        coverText: 'cover',
                        facts: ['a', 'b', 'c'],
                        outline: ['One', 'Two', 'Three'],
                        cover: 'lamp',
                        images: [{ anchor: 'One', caption: 'c1', prompt: 'p1' }],
                    }),
                    draft: async ({ section }) => {
                        calls.push(`draft:${section}`);
                        return `body ${section}`;
                    },
                    image: async () => new Uint8Array([1]),
                },
                revise: {
                    revise: async () => ({ patches: [{ find: 'body One', replace: 'body 1' }] }),
                },
                style: { extract: async () => ({ name: 'Routed', tone: 'dry' }) },
            },
        });

        const created = await handler.handleRequest(post('/api/desk/ops', { op: 'item.create', title: 'x' }));
        const item = await body<{ item: { id: string } }>(created);
        const produced = await handler.handleRequest(
            post('/api/desk/produce', { id: item.item.id, styleId: 'en-opinion' }),
        );
        expect((produced as Response).status).toBe(200);
        expect(calls).toEqual(['draft:One', 'draft:Two', 'draft:Three']);

        const revised = await handler.handleRequest(post('/api/desk/revise', { id: item.item.id, message: 'tighten' }));
        expect(await body<{ applied: boolean }>(revised)).toMatchObject({ applied: true });

        const exported = await handler.handleRequest(post('/api/desk/export', { id: item.item.id }));
        expect((exported as Response).status).toBe(200);
        expect((await body<{ files: { path: string }[] }>(exported)).files.map((file) => file.path)).toContain(
            'article.md',
        );

        const card = await handler.handleRequest(post('/api/desk/style/extract', { samples: ['prose'] }));
        expect((card as Response).status).toBe(201);
        const regen = await handler.handleRequest(
            post('/api/desk/produce/regen', { id: item.item.id, anchor: 'absent' }),
        );
        expect((regen as Response).status).toBe(404);
    });

    it('wires quality/freeze/publish: 503 without a seam, 400 on a refusal', async () => {
        const { handler } = harness();
        for (const [path, payload] of [
            ['/api/desk/quality', { id: 'x' }],
            ['/api/desk/publish', { id: 'x' }],
        ] as const) {
            const answer = await handler.handleRequest(post(path, payload));
            expect((answer as Response).status).toBe(503);
        }
        // Freeze needs no seam, so an unknown item is a refusal rather than an availability answer.
        const freeze = await handler.handleRequest(post('/api/desk/freeze', { id: 'absent' }));
        expect((freeze as Response).status).toBe(400);
        expect(await body<{ code: string }>(freeze as Response)).toMatchObject({ code: 'desk.freeze.refused' });
    });

    it('runs quality, freeze and publish through the routes with seams injected', async () => {
        const projectPath = tempDir();
        const launched: string[] = [];
        const handler = createDeskBoardHandler({
            projectPath,
            worksDir: join(projectPath, '.works'),
            configPath: join(projectPath, 'config.yaml'),
            boardOrigin: ORIGIN,
            allowActions: true,
            fs,
            runners: {
                judge: { judge: async ({ skill }) => ({ skill, verdict: 'PASS', findings: [] }) },
            },
            publishLauncher: {
                launch: async (input) => {
                    launched.push(`${input.noun}:${input.dummy}`);
                    return { runId: 'run-9', status: 'launched' };
                },
            },
        });
        const created = await handler.handleRequest(post('/api/desk/ops', { op: 'item.create', title: 'x' }));
        const item = await body<{ item: { id: string } }>(created);
        // Give it an article so the gates and the freeze have something to read.
        await handler.handleRequest(
            post('/api/desk/ops', { op: 'item.update', id: item.item.id, patch: { body: '# t\n\nbody\n' } }),
        );

        const quality = await handler.handleRequest(post('/api/desk/quality', { id: item.item.id }));
        expect(await body<{ status: string }>(quality as Response)).toMatchObject({ status: 'pass' });

        const freeze = await handler.handleRequest(post('/api/desk/freeze', { id: item.item.id }));
        expect((freeze as Response).status).toBe(201);

        const publish = await handler.handleRequest(post('/api/desk/publish', { id: item.item.id }));
        expect((publish as Response).status).toBe(202);
        expect(launched).toEqual(['article:--dummy']);
    });

    it('lists and connects accounts, and answers the guarded account routes', async () => {
        const projectPath = tempDir();
        const handler = createDeskBoardHandler({
            projectPath,
            worksDir: join(projectPath, '.works'),
            configPath: join(projectPath, 'config.yaml'),
            boardOrigin: ORIGIN,
            allowActions: true,
            fs,
            accountImporter: {
                id: 'bot-readback',
                label: 'test',
                platforms: ['xhs'],
                probe: async () => ({ available: false, reason: 'test: no source' }),
                fetchAccount: async () => [],
            },
        });
        const listed = await handler.handleRequest(get('/api/desk/accounts'));
        expect((listed as Response).status).toBe(200);
        expect(await body<{ accounts: unknown[] }>(listed as Response)).toMatchObject({ accounts: [] });

        const connected = await handler.handleRequest(
            post('/api/desk/accounts/connect', { platform: 'xhs', handle: 'robin' }),
        );
        expect((connected as Response).status).toBe(201);
        const account = await body<{ account: { id: string }; available: boolean }>(connected as Response);
        expect(account.available).toBe(false);

        const refreshed = await handler.handleRequest(
            post('/api/desk/accounts/refresh', { accountId: account.account.id }),
        );
        expect((refreshed as Response).status).toBe(202);
        expect(await body<{ reason: string }>(refreshed as Response)).toMatchObject({ reason: 'test: no source' });

        const missing = await handler.handleRequest(post('/api/desk/accounts/refresh', { accountId: 'absent' }));
        expect((missing as Response).status).toBe(404);

        const badCli = await handler.handleRequest(
            post('/api/desk/accounts/connect', { platform: 'xhs', handle: 'robin', importer: 'external-cli' }),
        );
        expect((badCli as Response).status).toBe(400);
    });

    it('serves the collect inbox shape even when the collect store is absent', async () => {
        const { handler } = harness();
        const response = await handler.handleRequest(get('/api/desk/collect-inbox'));
        expect(response?.status).toBe(200);
        const inbox = await body<{ items: unknown[]; available: boolean }>(response);
        expect(inbox.items).toEqual([]);
        expect(typeof inbox.available).toBe('boolean');
    });
});
