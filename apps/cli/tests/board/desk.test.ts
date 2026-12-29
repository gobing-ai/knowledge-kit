import { afterAll, describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { openDeskStore } from '@gobing-ai/kk-store';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';
import { createDeskBoardHandler } from '../../src/board/desk';
import type { DeskAccountImporter } from '../../src/desk/importers';
import type { DeskImageRequest } from '../../src/desk/produce';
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
        ideasRoot: join(projectPath, 'ideas'),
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
                dataBase64: Buffer.concat([
                    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
                    Buffer.from('png-bytes'),
                ]).toString('base64'),
            }),
        );
        expect(upload?.status).toBe(201);
        const stored = (await body<{ path: string }>(upload)).path;
        expect(stored).toBe(`files/${item.id}/evil.png`);

        const served = await handler.handleRequest(get(`/api/desk/files/${item.id}/evil.png`));
        expect(served?.status).toBe(200);
        expect((await (served as Response).arrayBuffer()).byteLength).toBeGreaterThan(8);

        // The declared kind and the bytes must agree: a text blob declared as an image is refused.
        const spoofed = await handler.handleRequest(
            post('/api/desk/upload', {
                id: item.id,
                name: 'spoof.png',
                kind: 'image',
                dataBase64: Buffer.from('not an image').toString('base64'),
            }),
        );
        expect(spoofed?.status).toBe(400);
        expect((await body<{ code: string }>(spoofed)).code).toBe('desk.upload.invalid');

        // `articles/...` is served through the same jail.
        mkdirSync(join(worksDir, 'kk-desk', 'articles', 'slug', '4-publish'), { recursive: true });
        writeFileSync(join(worksDir, 'kk-desk', 'articles', 'slug', '4-publish', 'bundle.json'), '{}');
        const bundle = await handler.handleRequest(get('/api/desk/files/articles/slug/4-publish/bundle.json'));
        expect(await (bundle as Response).text()).toBe('{}');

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
            ideasRoot: join(projectPath, 'ideas'),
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

    it('regenerates the cover from a custom prompt, the stored cover prompt, or the title (0558 R3)', async () => {
        const projectPath = tempDir();
        const worksDir = join(projectPath, '.works');
        const imageRequests: DeskImageRequest[] = [];
        const handler = createDeskBoardHandler({
            projectPath,
            worksDir,
            ideasRoot: join(projectPath, 'ideas'),
            configPath: join(projectPath, 'config.yaml'),
            boardOrigin: ORIGIN,
            allowActions: true,
            fs,
            runners: {
                produce: {
                    plan: async () => ({
                        title: 't',
                        coverText: 'c',
                        facts: [],
                        outline: [],
                        cover: 'x',
                        images: [],
                    }),
                    draft: async () => '',
                    image: async (input) => {
                        imageRequests.push(input);
                        return new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
                    },
                },
            },
        });
        const created = await body<{ item: { id: string } }>(
            await handler.handleRequest(post('/api/desk/ops', { op: 'item.create', title: 'Desk lamp' })),
        );
        const itemId = created.item.id;

        const custom = await handler.handleRequest(
            post('/api/desk/produce/regen', {
                id: itemId,
                target: 'cover',
                prompt: 'warm desk lamp',
                format: 'article',
                style: 'ink',
            }),
        );
        expect((custom as Response).status).toBe(202);
        expect(await body<{ regenerated: string; target: string; prompt: string }>(custom as Response)).toEqual({
            regenerated: 'cover-raw.png',
            target: 'cover',
            prompt: 'warm desk lamp',
        });
        expect(imageRequests[imageRequests.length - 1]).toMatchObject({
            prompt: 'warm desk lamp',
            filename: 'cover-raw.png',
            format: 'article',
            style: 'ink',
            job: 'cover',
        });
        expect(existsSync(join(worksDir, 'kk-desk', 'files', itemId, 'cover-raw.png'))).toBe(true);

        // 0558: the regenerated cover is persisted (coverJson, with the picked presets) and recorded as a
        // `cover` production carrying the same format/style.
        const afterRegen = await body<{
            item: { coverJson: string | null };
            productions: { kind: string; status: string; outputJson: string | null }[];
        }>(await handler.handleRequest(get(`/api/desk/items/${itemId}`)));
        const savedCover = JSON.parse(afterRegen.item.coverJson ?? '{}') as {
            cover?: string;
            coverFilename?: string;
            format?: string;
            style?: string;
        };
        expect(savedCover.cover).toBe('warm desk lamp');
        expect(savedCover.coverFilename).toBe('cover-raw.png');
        expect(savedCover.format).toBe('article');
        expect(savedCover.style).toBe('ink');
        const coverProduction = afterRegen.productions.find((row) => row.kind === 'cover');
        expect(coverProduction?.status).toBe('done');
        expect(JSON.parse(coverProduction?.outputJson ?? '{}')).toMatchObject({
            images: ['cover-raw.png'],
            job: { kind: 'cover', prompt: 'warm desk lamp', format: 'article', style: 'ink' },
        });

        // No request prompt and no stored cover prompt: the item title is the fallback.
        // The previous regen persisted `cover: 'warm desk lamp'`, so clear the cover first.
        await handler.handleRequest(post('/api/desk/ops', { op: 'item.update', id: itemId, patch: { cover: null } }));
        const byTitle = await handler.handleRequest(post('/api/desk/produce/regen', { id: itemId, target: 'cover' }));
        expect((byTitle as Response).status).toBe(202);
        expect(imageRequests[imageRequests.length - 1]?.prompt).toBe('Desk lamp');

        // A stored cover prompt beats the title.
        await handler.handleRequest(
            post('/api/desk/ops', {
                op: 'item.update',
                id: itemId,
                patch: { cover: { cover: 'stored cover prompt', coverText: 'Overlay' } },
            }),
        );
        const stored = await handler.handleRequest(post('/api/desk/produce/regen', { id: itemId, target: 'cover' }));
        expect((stored as Response).status).toBe(202);
        // With no request presets, the recorded cover job's format/style still reach the runner.
        expect(imageRequests[imageRequests.length - 1]).toMatchObject({
            prompt: 'stored cover prompt',
            format: 'article',
            style: 'ink',
        });

        const badTarget = await handler.handleRequest(
            post('/api/desk/produce/regen', { id: itemId, target: 'gallery' }),
        );
        expect((badTarget as Response).status).toBe(400);
        const longPrompt = await handler.handleRequest(
            post('/api/desk/produce/regen', { id: itemId, target: 'cover', prompt: 'x'.repeat(4001) }),
        );
        expect((longPrompt as Response).status).toBe(400);

        // No request prompt, no stored cover prompt and no title: genuinely nothing to render.
        await handler.handleRequest(
            post('/api/desk/ops', { op: 'item.update', id: itemId, patch: { title: '', cover: null } }),
        );
        const empty = await handler.handleRequest(post('/api/desk/produce/regen', { id: itemId, target: 'cover' }));
        expect((empty as Response).status).toBe(400);
        expect(await body<{ code: string }>(empty as Response)).toMatchObject({ code: 'desk.regen.invalid' });
    });

    it('re-renders one named asset in place from its recorded job (0558 R4)', async () => {
        const projectPath = tempDir();
        const worksDir = join(projectPath, '.works');
        const imageRequests: DeskImageRequest[] = [];
        const handler = createDeskBoardHandler({
            projectPath,
            worksDir,
            ideasRoot: join(projectPath, 'ideas'),
            configPath: join(projectPath, 'config.yaml'),
            boardOrigin: ORIGIN,
            allowActions: true,
            fs,
            runners: {
                produce: {
                    plan: async () => ({
                        title: 't',
                        coverText: 'c',
                        facts: [],
                        outline: [],
                        cover: 'x',
                        images: [],
                    }),
                    draft: async () => '',
                    image: async (input) => {
                        imageRequests.push(input);
                        return new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
                    },
                },
            },
        });
        const created = await body<{ item: { id: string } }>(
            await handler.handleRequest(post('/api/desk/ops', { op: 'item.create', title: 'Desk lamp' })),
        );
        const itemId = created.item.id;

        // Produce a two-card series: card-1.png and card-2.png with a recorded job.
        const produced = await handler.handleRequest(
            post('/api/desk/produce', {
                id: itemId,
                mode: 'image',
                imageJob: { kind: 'cards', prompt: 'two checks', format: 'xhs-card', style: 'ink', count: 2 },
            }),
        );
        expect((produced as Response).status).toBe(200);
        expect(existsSync(join(worksDir, 'kk-desk', 'files', itemId, 'card-2.png'))).toBe(true);

        // Re-render the SECOND card: the seeded prompt is reused and the named file is the one written.
        const before = imageRequests.length;
        const regen = await handler.handleRequest(
            post('/api/desk/produce/regen', { id: itemId, target: 'asset', filename: 'card-2.png' }),
        );
        expect((regen as Response).status).toBe(202);
        expect(await body<{ regenerated: string; target: string; prompt: string }>(regen as Response)).toEqual({
            regenerated: 'card-2.png',
            target: 'asset',
            prompt: 'two checks',
        });
        expect(imageRequests.length).toBe(before + 1);
        // The recorded preset, style and cards kind survive: cards renders through the illustration
        // job with the same format/style, and the new production keeps the cards kind.
        expect(imageRequests[imageRequests.length - 1]).toMatchObject({
            filename: 'card-2.png',
            prompt: 'two checks',
            format: 'xhs-card',
            style: 'ink',
            job: 'illustration',
        });
        const afterAsset = await body<{
            productions: { kind: string; outputJson: string | null }[];
        }>(await handler.handleRequest(get(`/api/desk/items/${itemId}`)));
        const regenRow = afterAsset.productions.find((row) => {
            if (row.outputJson === null) return false;
            const parsed = JSON.parse(row.outputJson) as { images?: unknown };
            return Array.isArray(parsed.images) && parsed.images.includes('card-2.png') && row.kind === 'image';
        });
        expect(regenRow).toBeDefined();
        const regenJob = (JSON.parse(regenRow?.outputJson ?? '{}') as { job?: unknown }).job;
        expect(regenJob).toMatchObject({ kind: 'cards', prompt: 'two checks', format: 'xhs-card', style: 'ink' });

        // A request prompt overrides the recorded one; an unknown asset is 404; a path is 400.
        const override = await handler.handleRequest(
            post('/api/desk/produce/regen', {
                id: itemId,
                target: 'asset',
                filename: 'card-2.png',
                prompt: 'brighter',
            }),
        );
        expect((override as Response).status).toBe(202);
        expect(imageRequests[imageRequests.length - 1]?.prompt).toBe('brighter');
        const unknown = await handler.handleRequest(
            post('/api/desk/produce/regen', { id: itemId, target: 'asset', filename: 'nope.png' }),
        );
        expect((unknown as Response).status).toBe(404);
        const bad = await handler.handleRequest(
            post('/api/desk/produce/regen', { id: itemId, target: 'asset', filename: '../escape.png' }),
        );
        expect((bad as Response).status).toBe(400);
        const missing = await handler.handleRequest(post('/api/desk/produce/regen', { id: itemId, target: 'asset' }));
        expect((missing as Response).status).toBe(400);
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
            ideasRoot: join(projectPath, 'ideas'),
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
            ideasRoot: join(projectPath, 'ideas'),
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

    it('collects through the operator readback.json and probes the account platform (G867 R3)', async () => {
        const { handler, configPath } = harness();
        const deskDir = join(dirname(configPath), 'desk');
        await fs.ensureDir(deskDir);
        await fs.writeFile(join(deskDir, 'readback.json'), JSON.stringify({ plans: { xhs: 'plans/xhs.json' } }));

        // xhs has a source; juejin does not — the answer names the account's own platform.
        const juejin = await handler.handleRequest(
            post('/api/desk/accounts/connect', { platform: 'juejin', handle: 'robin', importer: 'bot-readback' }),
        );
        expect((juejin as Response).status).toBe(201);
        const unwired = await body<{ available: boolean; reason: string }>(juejin as Response);
        expect(unwired.available).toBe(false);
        expect(unwired.reason).toContain("'juejin'");
        expect(unwired.reason).toContain('readback.json');

        // A broken file is a reported reason, not a dead handler.
        await fs.writeFile(join(deskDir, 'readback.json'), '{ not json');
        const broken = await handler.handleRequest(
            post('/api/desk/accounts/connect', { platform: 'xhs', handle: 'robin', importer: 'bot-readback' }),
        );
        expect((broken as Response).status).toBe(201);
        expect(await body<{ reason: string }>(broken as Response)).toMatchObject({
            available: false,
            reason: 'kk.desk.config.invalid: readback.json is not valid JSON',
        });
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

describe('desk output types, templates and image production (0513)', () => {
    it('lists the six templates and creates an item from its type template', async () => {
        const { handler } = harness();
        const templates = (
            await body<{ templates: { id: string; outputType: string }[] }>(
                await handler.handleRequest(get('/api/desk/templates')),
            )
        ).templates;
        expect(templates.map((template) => template.outputType).sort()).toEqual([
            'article',
            'image',
            'podcast',
            'song',
            'storyboard',
            'video',
        ]);

        const created = await body<{
            item: { id: string; outputType: string; body: string; refsJson: string; targetChannelsJson: string };
        }>(
            await handler.handleRequest(
                post('/api/desk/ops', {
                    op: 'item.create',
                    title: 'A cover',
                    outputType: 'image',
                    templateId: 'image',
                    refs: [{ kind: 'url', url: 'https://example.com/a' }],
                    targetChannels: ['xhs'],
                }),
            ),
        );
        expect(created.item.outputType).toBe('image');
        expect(created.item.body).toContain('Job: free');
        expect(JSON.parse(created.item.refsJson)).toEqual([{ kind: 'url', url: 'https://example.com/a' }]);
        expect(JSON.parse(created.item.targetChannelsJson)).toEqual(['xhs']);

        const patched = await body<{ item: { scheduledAt: string | null; outputType: string } }>(
            await handler.handleRequest(
                post('/api/desk/ops', {
                    op: 'item.update',
                    id: created.item.id,
                    patch: { scheduledAt: '2026-12-09T09:00:00Z', outputType: 'image' },
                }),
            ),
        );
        expect(patched.item.scheduledAt).toBe('2026-12-09T09:00:00Z');

        const deleted = await handler.handleRequest(post('/api/desk/ops', { op: 'item.delete', id: created.item.id }));
        expect((deleted as Response).status).toBe(200);
        const state = await body<{ items: unknown[] }>(await handler.handleRequest(get('/api/desk/state')));
        expect(state.items).toHaveLength(0);
    });

    it('produces an image item through the image job and records the artefacts', async () => {
        const { handler, worksDir } = harness();
        const created = await body<{ item: { id: string; slug: string } }>(
            await handler.handleRequest(
                post('/api/desk/ops', { op: 'item.create', title: 'Card', outputType: 'image' }),
            ),
        );

        // A dedicated handler with an image seam: no provider is ever called.
        const imageRequests: DeskImageRequest[] = [];
        const withRunner = createDeskBoardHandler({
            projectPath: worksDir.replace('/.works', ''),
            worksDir,
            ideasRoot: join(worksDir.replace('/.works', ''), 'ideas'),
            configPath: join(worksDir.replace('/.works', ''), 'config.yaml'),
            boardOrigin: ORIGIN,
            allowActions: true,
            fs,
            runners: {
                produce: {
                    plan: async () => ({
                        title: 'Card',
                        coverText: 'Card',
                        facts: [],
                        outline: [],
                        cover: 'x',
                        images: [],
                    }),
                    draft: async () => 'body',
                    image: async (input) => {
                        imageRequests.push(input);
                        return new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
                    },
                },
            },
        });
        const produced = await withRunner.handleRequest(
            post('/api/desk/produce', {
                id: created.item.id,
                mode: 'image',
                imageJob: { kind: 'cards', count: 2, format: 'xhs-card', style: 'ink' },
            }),
        );
        expect((produced as Response).status).toBe(200);
        const result = await body<{ mode: string; images: { filename: string }[] }>(produced as Response);
        expect(result.mode).toBe('image');
        expect(result.images.map((image) => image.filename)).toEqual(['card-1.png', 'card-2.png']);
        expect(existsSync(join(worksDir, 'kk-desk', 'files', created.item.id, 'card-1.png'))).toBe(true);
        // The chosen image presets must reach image-gen, not just the stored coverJson (0513 R2).
        expect(imageRequests.map(({ job, format, style }) => ({ job, format, style }))).toEqual([
            { job: 'illustration', format: 'xhs-card', style: 'ink' },
            { job: 'illustration', format: 'xhs-card', style: 'ink' },
        ]);
    });
});

describe('async workflow launches and the guarded continue route (G866 R4/R5)', () => {
    function launchHarness(
        options: {
            allowActions?: boolean;
            runId?: string;
            workflowRunner?: {
                continue(input: {
                    runId: string;
                    answer?: string;
                    answerText?: string;
                }): Promise<{ runId: string; status: string }>;
            };
        } = {},
    ) {
        const projectPath = tempDir();
        const handled: { runId: string; answer?: string; answerText?: string }[] = [];
        const launched: { workflow: string; vars: Record<string, string> }[] = [];
        const handler = createDeskBoardHandler({
            projectPath,
            worksDir: join(projectPath, '.works'),
            ideasRoot: join(projectPath, 'ideas'),
            configPath: join(projectPath, 'config.yaml'),
            boardOrigin: ORIGIN,
            allowActions: options.allowActions ?? true,
            fs,
            publishLauncher: {
                launch: async () => ({ runId: options.runId ?? 'run-9', status: 'launched' }),
            },
            generationLauncher: {
                launch: async (input) => {
                    launched.push(input);
                    return { runId: options.runId ?? 'run-9', status: 'launched' };
                },
            },
            workflowRunner: options.workflowRunner ?? {
                continue: async (input) => {
                    handled.push(input);
                    return { runId: input.runId, status: 'running' };
                },
            },
        });
        return { handler, handled, launched };
    }

    /** Create an item, give it an article, and publish it so a production carries a run id. */
    async function publishedItem(handler: ReturnType<typeof launchHarness>['handler']): Promise<string> {
        const created = await handler.handleRequest(post('/api/desk/ops', { op: 'item.create', title: 'async' }));
        const item = await body<{ item: { id: string } }>(created);
        await handler.handleRequest(
            post('/api/desk/ops', { op: 'item.update', id: item.item.id, patch: { body: '# t\n\nbody\n' } }),
        );
        await handler.handleRequest(post('/api/desk/freeze', { id: item.item.id }));
        await handler.handleRequest(post('/api/desk/publish', { id: item.item.id }));
        return item.item.id;
    }

    it('persists the launched run id on the production row and surfaces it on the item detail', async () => {
        const { handler } = launchHarness({ runId: 'run-async-1' });
        const id = await publishedItem(handler);

        const detail = await body<{
            productions: { kind: string; status: string; workflowRunId: string | null }[];
            workflowRuns: { runId: string; kind: string; status: string }[];
        }>((await handler.handleRequest(get(`/api/desk/items/${id}`))) as Response);
        const publish = detail.productions.find((row) => row.kind === 'publish');
        expect(publish?.workflowRunId).toBe('run-async-1');
        expect(detail.workflowRuns).toEqual([{ runId: 'run-async-1', kind: 'publish', status: 'done' }]);
    });

    it('resumes a tracked run with the answer payload and returns the updated status', async () => {
        const { handler, handled } = launchHarness({ runId: 'run-async-2' });
        await publishedItem(handler);

        const resumed = await handler.handleRequest(post('/api/desk/runs/run-async-2/continue', { answer: 'yes' }));
        expect((resumed as Response).status).toBe(200);
        expect(await body<{ runId: string; status: string }>(resumed as Response)).toMatchObject({
            runId: 'run-async-2',
            status: 'running',
        });
        expect(handled).toEqual([{ runId: 'run-async-2', answer: 'yes', answerText: undefined }]);

        const texted = await handler.handleRequest(
            post('/api/desk/runs/run-async-2/continue', { answerText: 'use the shorter take' }),
        );
        expect((texted as Response).status).toBe(200);
        expect(handled.at(-1)).toMatchObject({ answerText: 'use the shorter take' });
    });

    it('launches a song generation async, links its run, and lets the continue route resume it', async () => {
        const { handler, handled, launched } = launchHarness({ runId: 'run-gen-1' });
        const created = await handler.handleRequest(
            post('/api/desk/ops', { op: 'item.create', title: 'rain', outputType: 'song' }),
        );
        const { item } = await body<{ item: { id: string } }>(created);

        const started = await handler.handleRequest(post('/api/desk/generate', { id: item.id }));
        expect((started as Response).status).toBe(202);
        expect(await body<{ runId: string; workflow: string }>(started as Response)).toMatchObject({
            runId: 'run-gen-1',
            workflow: 'kk-music',
        });
        expect(launched.map((call) => call.workflow)).toEqual(['kk-music']);
        // The write-through gave the idea a durable Markdown file, so the run starts from it.
        expect(launched[0]?.vars.idea_file).toMatch(/\.md$/);

        const detail = await body<{ workflowRuns: { runId: string; kind: string; status: string }[] }>(
            (await handler.handleRequest(get(`/api/desk/items/${item.id}`))) as Response,
        );
        expect(detail.workflowRuns).toEqual([{ runId: 'run-gen-1', kind: 'generate', status: 'queued' }]);

        const resumed = await handler.handleRequest(post('/api/desk/runs/run-gen-1/continue', { answer: 'yes' }));
        expect((resumed as Response).status).toBe(200);
        expect(handled).toEqual([{ runId: 'run-gen-1', answer: 'yes', answerText: undefined }]);

        const article = await handler.handleRequest(post('/api/desk/ops', { op: 'item.create', title: 'a' }));
        const refused = await handler.handleRequest(
            post('/api/desk/generate', { id: (await body<{ item: { id: string } }>(article)).item.id }),
        );
        expect((refused as Response).status).toBe(400);
        expect(await body<{ code: string }>(refused as Response)).toMatchObject({ code: 'desk.generate.refused' });
        const extra = await handler.handleRequest(post('/api/desk/generate', { id: item.id, workflow: 'kk-x' }));
        expect((extra as Response).status).toBe(400);
        expect(launched).toHaveLength(1);
    });

    it('answers 404 for an untracked run and 400 for an empty or malformed payload', async () => {
        const { handler, handled } = launchHarness({ runId: 'run-async-3' });
        await publishedItem(handler);

        const unknown = await handler.handleRequest(post('/api/desk/runs/nope/continue', { answer: 'yes' }));
        expect((unknown as Response).status).toBe(404);
        expect(await body<{ code: string }>(unknown as Response)).toMatchObject({ code: 'desk.run.unknown' });

        const empty = await handler.handleRequest(post('/api/desk/runs/run-async-3/continue', {}));
        expect((empty as Response).status).toBe(400);
        const bad = await handler.handleRequest(post('/api/desk/runs/run-async-3/continue', { answer: 'maybe' }));
        expect((bad as Response).status).toBe(400);
        expect(handled).toEqual([]);
    });

    it('answers 400 for a malformed percent-escape instead of throwing out of the handler', async () => {
        const { handler } = launchHarness({ runId: 'run-async-6' });
        const created = await handler.handleRequest(post('/api/desk/ops', { op: 'item.create', title: 'x' }));
        const item = await body<{ item: { id: string } }>(created);

        const badRun = await handler.handleRequest(post('/api/desk/runs/%E0%A4%A/continue', { answer: 'yes' }));
        expect((badRun as Response).status).toBe(400);
        expect(await body<{ code: string }>(badRun as Response)).toMatchObject({ code: 'desk.path.invalid' });

        const badItem = await handler.handleRequest(get('/api/desk/items/%E0%A4%A'));
        expect((badItem as Response).status).toBe(400);
        // A well-formed id still resolves.
        const ok = await handler.handleRequest(get(`/api/desk/items/${item.item.id}`));
        expect((ok as Response).status).toBe(200);
    });

    it('fails closed without X-KK-Action, from another origin, or with actions disabled', async () => {
        const { handler, handled } = launchHarness({ runId: 'run-async-4' });
        await publishedItem(handler);

        const noHeader = await handler.handleRequest(
            new Request(`${ORIGIN}/api/desk/runs/run-async-4/continue`, {
                method: 'POST',
                headers: { origin: ORIGIN, 'content-type': 'application/json' },
                body: JSON.stringify({ answer: 'yes' }),
            }),
        );
        expect((noHeader as Response).status).toBe(403);

        const foreign = await handler.handleRequest(
            post('/api/desk/runs/run-async-4/continue', { answer: 'yes' }, { origin: 'https://evil.example' }),
        );
        expect((foreign as Response).status).toBe(403);

        const disabled = launchHarness({ runId: 'run-async-5', allowActions: false });
        const created = await disabled.handler.handleRequest(post('/api/desk/ops', { op: 'item.create' }));
        expect((created as Response).status).toBe(403);
        const off = await disabled.handler.handleRequest(
            new Request(`${ORIGIN}/api/desk/runs/run-async-5/continue`, {
                method: 'POST',
                headers: { origin: ORIGIN, 'x-kk-action': '1', 'content-type': 'application/json' },
                body: JSON.stringify({ answer: 'yes' }),
            }),
        );
        expect((off as Response).status).toBe(403);
        expect(handled).toEqual([]);
    });
});

describe('storyboard promote-video route and generation params (0559 R1)', () => {
    function promoteHarness(options: { allowActions?: boolean } = {}) {
        const projectPath = tempDir();
        const worksDir = join(projectPath, '.works');
        const launched: { workflow: string; vars: Record<string, string> }[] = [];
        const handler = createDeskBoardHandler({
            projectPath,
            worksDir,
            ideasRoot: join(projectPath, 'ideas'),
            configPath: join(projectPath, 'config.yaml'),
            boardOrigin: ORIGIN,
            allowActions: options.allowActions ?? true,
            fs,
            generationLauncher: {
                launch: async (input) => {
                    launched.push(input);
                    return { runId: 'run-vid-1', status: 'launched' };
                },
            },
        });
        return { handler, worksDir, launched };
    }

    async function storyboardWithAudio(handler: ReturnType<typeof promoteHarness>['handler']) {
        const created = await handler.handleRequest(
            post('/api/desk/ops', {
                op: 'item.create',
                title: '雨夜',
                slug: 'rainy',
                outputType: 'storyboard',
                body: '# 雨夜\n\n## Logline\nRain on the Bund.\n',
            }),
        );
        const item = (await body<{ item: { id: string } }>(created)).item;
        // RIFF/WAVE magic so the upload passes the declared-vs-actual audio check.
        const wav = Buffer.from('RIFF\0\0\0\0WAVEfmt ').toString('base64');
        const uploaded = await handler.handleRequest(
            post('/api/desk/upload', { id: item.id, name: 'take.wav', kind: 'audio', dataBase64: wav }),
        );
        expect((uploaded as Response).status).toBe(201);
        const media = await body<{ path: string }>(uploaded as Response);
        return { item, audioPath: media.path };
    }

    it('promotes a storyboard into brief.yaml + optional runtime.yaml and forwards strict generate params', async () => {
        const { handler, worksDir, launched } = promoteHarness();
        const { item, audioPath } = await storyboardWithAudio(handler);

        const promoted = await handler.handleRequest(
            post('/api/desk/storyboard/promote-video', { id: item.id, audioPath }),
        );
        expect((promoted as Response).status).toBe(201);
        const result = await body<{ briefFile: string; runtimeFile: string | null; targetItemId: string }>(
            promoted as Response,
        );
        expect(result.targetItemId).toBe(item.id);
        expect(result.runtimeFile).toBeNull();
        expect(result.briefFile).toBe(join(worksDir, 'kk-video-generate', 'rainy', 'brief.yaml'));
        expect(existsSync(result.briefFile)).toBe(true);

        // createVideoItem + provider gives a video target item and a sibling runtime.yaml.
        const promotedVideo = await handler.handleRequest(
            post('/api/desk/storyboard/promote-video', {
                id: item.id,
                audioPath,
                format: 'avatar',
                provider: 'musetalk',
                createVideoItem: true,
            }),
        );
        expect((promotedVideo as Response).status).toBe(201);
        const video = await body<{ briefFile: string; runtimeFile: string | null; targetItemId: string }>(
            promotedVideo as Response,
        );
        expect(video.targetItemId).not.toBe(item.id);
        expect(video.runtimeFile).toBe(join(worksDir, 'kk-video-generate', 'rainy', 'runtime.yaml'));
        expect(existsSync(video.runtimeFile as string)).toBe(true);

        // The promoted video item launches kk-video-generate without brief_required.
        const launchedResponse = await handler.handleRequest(post('/api/desk/generate', { id: video.targetItemId }));
        expect((launchedResponse as Response).status).toBe(202);
        expect(await body<{ workflow: string }>(launchedResponse as Response)).toMatchObject({
            workflow: 'kk-video-generate',
        });
        expect(launched[0]).toEqual({
            workflow: 'kk-video-generate',
            vars: {
                brief_file: video.briefFile,
                run_dir: join(worksDir, 'kk-video-generate', 'rainy'),
                works_root: worksDir,
                runtime_file: video.runtimeFile as string,
            },
        });

        // Song generate forwards strict per-format params (and rejects unknown keys / bad ranges).
        const song = await handler.handleRequest(
            post('/api/desk/ops', { op: 'item.create', title: 'rain', outputType: 'song' }),
        );
        const songId = (await body<{ item: { id: string } }>(song)).item.id;
        const started = await handler.handleRequest(
            post('/api/desk/generate', {
                id: songId,
                params: { theme: 'rainy', directions: 3, deliveryProfile: 'loud', dryRun: true },
            }),
        );
        expect((started as Response).status).toBe(202);
        expect(launched[1]?.vars).toMatchObject({
            format: 'song',
            theme: 'rainy',
            directions: '3',
            delivery_profile: 'loud',
            dry_run: 'true',
        });
        const unknownParam = await handler.handleRequest(
            post('/api/desk/generate', { id: songId, params: { nope: 1 } }),
        );
        expect((unknownParam as Response).status).toBe(400);
        const badRange = await handler.handleRequest(
            post('/api/desk/generate', { id: songId, params: { directions: 9 } }),
        );
        expect((badRange as Response).status).toBe(400);
    });

    it('guards promote-video with the action plane and refuses missing/escaping audio and unknown items', async () => {
        const { handler } = promoteHarness();
        const { item, audioPath } = await storyboardWithAudio(handler);

        const noHeader = await handler.handleRequest(
            new Request(`${ORIGIN}/api/desk/storyboard/promote-video`, {
                method: 'POST',
                headers: { origin: ORIGIN, 'content-type': 'application/json' },
                body: JSON.stringify({ id: item.id, audioPath }),
            }),
        );
        expect((noHeader as Response).status).toBe(403);
        const foreign = await handler.handleRequest(
            post('/api/desk/storyboard/promote-video', { id: item.id, audioPath }, { origin: 'https://evil.example' }),
        );
        expect((foreign as Response).status).toBe(403);
        const disabled = promoteHarness({ allowActions: false });
        const off = await disabled.handler.handleRequest(
            post('/api/desk/storyboard/promote-video', { id: item.id, audioPath }),
        );
        expect((off as Response).status).toBe(403);

        const missingAudio = await handler.handleRequest(
            post('/api/desk/storyboard/promote-video', { id: item.id, audioPath: 'files/nope/missing.wav' }),
        );
        expect((missingAudio as Response).status).toBe(400);
        expect(await body<{ code: string }>(missingAudio as Response)).toMatchObject({
            code: 'desk.video.audio_required',
        });
        const traversal = await handler.handleRequest(
            post('/api/desk/storyboard/promote-video', { id: item.id, audioPath: '../../outside.wav' }),
        );
        expect((traversal as Response).status).toBe(403);
        expect(await body<{ code: string }>(traversal as Response)).toMatchObject({
            code: 'desk.video.audio_refused',
        });
        const unknown = await handler.handleRequest(
            post('/api/desk/storyboard/promote-video', { id: 'missing', audioPath }),
        );
        expect((unknown as Response).status).toBe(404);
        expect(await body<{ code: string }>(unknown as Response)).toMatchObject({ code: 'desk.item.unknown' });
        const extraKey = await handler.handleRequest(
            post('/api/desk/storyboard/promote-video', { id: item.id, audioPath, nope: true }),
        );
        expect((extraKey as Response).status).toBe(400);
    });
});

describe('channel readiness routes (G867 R1/R2)', () => {
    function channelHarness(
        options: {
            allowActions?: boolean;
            bots?: { name: string; state: 'cached' }[];
            pluginCheck?: (plugin: { name: string }) => Promise<{ ok: boolean; detail?: string }>;
        } = {},
    ) {
        const projectPath = tempDir();
        const probes: string[] = [];
        const handler = createDeskBoardHandler({
            projectPath,
            worksDir: join(projectPath, '.works'),
            ideasRoot: join(projectPath, 'ideas'),
            configPath: join(projectPath, 'config.yaml'),
            boardOrigin: ORIGIN,
            allowActions: options.allowActions ?? true,
            fs,
            listBots: async () =>
                (options.bots ?? [{ name: 'xhs', state: 'cached' }]).map((entry) => ({
                    ...entry,
                    defaultUrl: 'https://example.test',
                    metadata: null,
                    lastLoginAt: null,
                    expiresAt: null,
                    identity: null,
                })),
            pluginCheck:
                options.pluginCheck ??
                (async (plugin) => {
                    probes.push(plugin.name);
                    return { ok: true };
                }),
        });
        return { handler, probes };
    }

    it('answers the manifest-driven channel catalog with bot readiness', async () => {
        const { handler } = channelHarness();
        const answer = await handler.handleRequest(get('/api/desk/channels'));
        expect((answer as Response).status).toBe(200);
        const payload = await body<{
            schemaVersion: number;
            platforms: string[];
            channels: {
                platform: string;
                plugin: string;
                defaultProfile: string;
                bot: { name: string; exists: boolean } | null;
                readiness: { status: string };
            }[];
        }>(answer as Response);
        expect(payload.schemaVersion).toBe(1);
        // The catalog is every discovered publish plugin, canonically named, plus `manual`.
        expect(payload.platforms).toContain('wechatmp');
        expect(payload.platforms).toContain('manual');
        expect(payload.platforms).not.toContain('wechat');
        const xhs = payload.channels.find((row) => row.plugin === 'xhs-pub');
        expect(xhs).toMatchObject({
            platform: 'xhs',
            defaultProfile: 'note',
            bot: { name: 'xhs', exists: true },
            readiness: { status: 'ready' },
        });
    });

    it('caches the probe between reads and refreshes one bot when asked', async () => {
        const { handler, probes } = channelHarness();
        await handler.handleRequest(get('/api/desk/channels'));
        const first = probes.length;
        await handler.handleRequest(get('/api/desk/channels'));
        expect(probes.length).toBe(first); // TTL cache: no re-probe on a second read

        const refreshed = await handler.handleRequest(post('/api/desk/bots/xhs/refresh', {}));
        expect((refreshed as Response).status).toBe(200);
        const row = await body<{ platform: string; bot: { name: string } }>(refreshed as Response);
        expect(row).toMatchObject({ platform: 'xhs', bot: { name: 'xhs' } });
        expect(probes.length).toBeGreaterThan(first);
    });

    it('re-probes every channel that binds the refreshed bot, not only the first', async () => {
        // No two shipped manifests share a profile, so a second xhs-bound publish plugin rides in
        // through KK_PLUGIN_PATH (discovery root 4).
        const extra = tempDir();
        const mirror = join(extra, 'publishings', 'xhs-mirror-pub');
        mkdirSync(join(mirror, 'src'), { recursive: true });
        writeFileSync(join(mirror, 'src', 'index.ts'), 'export default {};\n');
        writeFileSync(join(mirror, 'src', 'profile-check.ts'), 'export default {};\n');
        writeFileSync(
            join(mirror, 'plugin.json'),
            JSON.stringify({
                name: 'xhs-mirror-pub',
                kind: 'publish',
                entry: './src/index.ts',
                check: './src/profile-check.ts',
                version: '1.0.0',
                description: 'fixture: a second channel bound to the xhs bot',
                browserSession: { profileName: 'xhs', homeUrl: 'https://example.test' },
            }),
        );
        const saved = process.env.KK_PLUGIN_PATH;
        process.env.KK_PLUGIN_PATH = extra;
        try {
            const { handler, probes } = channelHarness();
            const catalog = await body<{ channels: { plugin: string; bot: { name: string } | null }[] }>(
                (await handler.handleRequest(get('/api/desk/channels'))) as Response,
            );
            const bound = catalog.channels.filter((row) => row.bot?.name === 'xhs').map((row) => row.plugin);
            expect(bound.sort()).toEqual(['xhs-mirror-pub', 'xhs-pub']);

            probes.length = 0;
            const refreshed = await handler.handleRequest(post('/api/desk/bots/xhs/refresh', {}));
            expect((refreshed as Response).status).toBe(200);
            expect([...probes].sort()).toEqual(['xhs-mirror-pub', 'xhs-pub']);
        } finally {
            if (saved === undefined) delete process.env.KK_PLUGIN_PATH;
            else process.env.KK_PLUGIN_PATH = saved;
        }
    });

    it('answers 404 for an unknown bot and 400 for a malformed bot name', async () => {
        const { handler } = channelHarness();
        const unknown = await handler.handleRequest(post('/api/desk/bots/nosuch/refresh', {}));
        expect((unknown as Response).status).toBe(404);
        expect(await body<{ code: string }>(unknown as Response)).toMatchObject({ code: 'desk.bot.unknown' });

        const malformed = await handler.handleRequest(post('/api/desk/bots/%2E%2E%2Fetc/refresh', {}));
        expect((malformed as Response).status).toBe(400);
    });

    it('fails the refresh closed without the action plane, header or same origin', async () => {
        const disabled = channelHarness({ allowActions: false });
        const off = await disabled.handler.handleRequest(post('/api/desk/bots/xhs/refresh', {}));
        expect((off as Response).status).toBe(403);

        const { handler } = channelHarness();
        const noHeader = await handler.handleRequest(
            new Request(`${ORIGIN}/api/desk/bots/xhs/refresh`, {
                method: 'POST',
                headers: { origin: ORIGIN, 'content-type': 'application/json' },
                body: '{}',
            }),
        );
        expect((noHeader as Response).status).toBe(403);

        const foreign = await handler.handleRequest(
            post('/api/desk/bots/xhs/refresh', {}, { origin: 'https://evil.example' }),
        );
        expect(foreign as Response).toBeTruthy();
        expect((foreign as Response).status).toBe(403);
    });

    it('accepts the legacy wechat account platform and stores it canonically', async () => {
        const { handler } = channelHarness();
        const connected = await handler.handleRequest(
            post('/api/desk/accounts/connect', { platform: 'wechat', handle: 'media', importer: 'bot-readback' }),
        );
        expect((connected as Response).status).toBe(201);
        const payload = await body<{ account: { platform: string } }>(connected as Response);
        expect(payload.account.platform).toBe('wechatmp');

        // A value that is not a canonical slug is still refused.
        const refused = await handler.handleRequest(
            post('/api/desk/accounts/connect', { platform: 'not a platform', handle: 'media' }),
        );
        expect((refused as Response).status).toBe(400);
    });
});

describe('styles, rules and presets (G868 R5)', () => {
    function styleHarness() {
        const projectPath = tempDir();
        const handler = createDeskBoardHandler({
            projectPath,
            worksDir: join(projectPath, '.works'),
            ideasRoot: join(projectPath, 'ideas'),
            configPath: join(projectPath, 'config.yaml'),
            boardOrigin: ORIGIN,
            allowActions: true,
            fs,
        });
        return { handler };
    }

    it('creates, toggles and deletes a writing rule', async () => {
        const { handler } = styleHarness();
        const created = await handler.handleRequest(
            post('/api/desk/ops', { op: 'rule.upsert', text: 'never open with “in today’s fast-paced”', active: true }),
        );
        expect((created as Response).status).toBe(200);
        const afterCreate = await body<{ rules: { id: string; text: string; active: boolean }[] }>(created as Response);
        const rule = afterCreate.rules.find((row) => row.text.includes('fast-paced'));
        expect(rule).toBeDefined();
        const id = rule?.id ?? '';

        const toggled = await handler.handleRequest(
            post('/api/desk/ops', { op: 'rule.upsert', id, text: rule?.text ?? '', active: false }),
        );
        expect(
            (await body<{ rules: { id: string; active: boolean }[] }>(toggled as Response)).rules.find(
                (row) => row.id === id,
            )?.active,
        ).toBe(false);

        const deleted = await handler.handleRequest(post('/api/desk/ops', { op: 'rule.delete', id }));
        expect((deleted as Response).status).toBe(200);
        expect((await body<{ rules: { id: string }[] }>(deleted as Response)).rules.some((row) => row.id === id)).toBe(
            false,
        );

        // Deleting an unknown rule is a refusal, not a silent success.
        const missing = await handler.handleRequest(post('/api/desk/ops', { op: 'rule.delete', id: 'nope' }));
        expect((missing as Response).status).toBe(400);
    });

    it('creates, edits and deletes a user style card but refuses to touch a builtin', async () => {
        const { handler } = styleHarness();
        const created = await handler.handleRequest(
            post('/api/desk/ops', {
                op: 'style.upsert',
                name: 'My Voice',
                locale: 'en',
                tone: 'dry',
                directives: ['no preamble'],
            }),
        );
        expect((created as Response).status).toBe(200);
        const styles = (
            await body<{ styles: { id: string; name: string; builtin: boolean; tone: string }[] }>(created as Response)
        ).styles;
        const mine = styles.find((card) => card.name === 'My Voice');
        expect(mine).toMatchObject({ builtin: false, tone: 'dry' });

        const edited = await handler.handleRequest(
            post('/api/desk/ops', {
                op: 'style.upsert',
                id: mine?.id,
                name: 'My Voice',
                locale: 'en',
                tone: 'warm',
                directives: ['no preamble', 'short sentences'],
            }),
        );
        expect(
            (await body<{ styles: { id: string; tone: string }[] }>(edited as Response)).styles.find(
                (card) => card.id === mine?.id,
            )?.tone,
        ).toBe('warm');

        const builtinId = styles.find((card) => card.builtin)?.id ?? '';
        const refusedBuiltin = await handler.handleRequest(
            post('/api/desk/ops', {
                op: 'style.delete',
                id: builtinId,
            }),
        );
        expect((refusedBuiltin as Response).status).toBe(400);
        expect(await body<{ code: string }>(refusedBuiltin as Response)).toMatchObject({ code: 'desk.style.builtin' });

        const deleted = await handler.handleRequest(post('/api/desk/ops', { op: 'style.delete', id: mine?.id }));
        expect((deleted as Response).status).toBe(200);
        expect(
            (await body<{ styles: { id: string }[] }>(deleted as Response)).styles.some((card) => card.id === mine?.id),
        ).toBe(false);
    });

    it('answers the read-only preset catalog', async () => {
        const { handler } = styleHarness();
        const answer = await handler.handleRequest(get('/api/desk/presets'));
        expect((answer as Response).status).toBe(200);
        const payload = await body<{
            schemaVersion: number;
            image: { name: string; source: string }[];
            voice: unknown[];
            music: unknown[];
            video: unknown[];
        }>(answer as Response);
        expect(payload.schemaVersion).toBe(1);
        // The checkout ships image/music/video presets, so the catalog is non-empty for those.
        expect(payload.image.length).toBeGreaterThan(0);
        expect(Array.isArray(payload.voice)).toBe(true);
        expect(payload.image[0]).toHaveProperty('source');
    });

    it('fails every style mutation closed when the action plane is off', async () => {
        const projectPath = tempDir();
        const handler = createDeskBoardHandler({
            projectPath,
            worksDir: join(projectPath, '.works'),
            ideasRoot: join(projectPath, 'ideas'),
            configPath: join(projectPath, 'config.yaml'),
            boardOrigin: ORIGIN,
            allowActions: false,
            fs,
        });
        const refused = await handler.handleRequest(post('/api/desk/ops', { op: 'rule.delete', id: 'x' }));
        expect((refused as Response).status).toBe(403);
    });
});

describe('publish center backend projections (0560 R1)', () => {
    function publishHarness() {
        const projectPath = tempDir();
        const launched: Parameters<
            NonNullable<Parameters<typeof createDeskBoardHandler>[0]['publishLauncher']>['launch']
        >[0][] = [];
        const handler = createDeskBoardHandler({
            projectPath,
            worksDir: join(projectPath, '.works'),
            ideasRoot: join(projectPath, 'ideas'),
            configPath: join(projectPath, 'config.yaml'),
            boardOrigin: ORIGIN,
            allowActions: true,
            fs,
            listBots: async () => [],
            pluginCheck: async () => ({ ok: true }),
            publishLauncher: {
                launch: async (input) => {
                    launched.push(input);
                    return { runId: 'run-1', status: 'launched' };
                },
            },
        });
        return { handler, worksDir: join(projectPath, '.works'), launched };
    }

    it('includes the shipped publish presets on GET /api/desk/channels', async () => {
        const { handler } = publishHarness();
        const answer = await handler.handleRequest(get('/api/desk/channels'));
        expect((answer as Response).status).toBe(200);
        const payload = await body<{
            schemaVersion: number;
            platforms: string[];
            presets: {
                name: string;
                digest: string;
                targets: { id: string; plugin: string; tier: number; mode: string; transport: string }[];
            }[];
        }>(answer as Response);
        expect(payload.schemaVersion).toBe(1);
        expect(payload.platforms.length).toBeGreaterThan(0);
        expect(payload.presets.map((preset) => preset.name)).toEqual([
            'itc-main',
            'desk-article',
            'desk-image',
            'desk-music',
            'desk-podcast',
            'desk-video',
        ]);
        for (const preset of payload.presets) expect(preset.digest).toMatch(/^[0-9a-f]{64}$/);
        const music = payload.presets.find((preset) => preset.name === 'desk-music');
        expect(music?.targets).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ plugin: 'bilibili-pub', tier: 2, mode: 'draft', transport: 'browser' }),
            ]),
        );
    });

    it('accepts mode on POST /api/desk/publish and forwards it with the legacy live flag', async () => {
        const { handler, launched } = publishHarness();
        const created = await handler.handleRequest(post('/api/desk/ops', { op: 'item.create', title: 'modes' }));
        const item = await body<{ item: { id: string } }>(created);
        await handler.handleRequest(
            post('/api/desk/ops', { op: 'item.update', id: item.item.id, patch: { body: '# t\n\nbody\n' } }),
        );
        const freeze = await handler.handleRequest(post('/api/desk/freeze', { id: item.item.id }));
        expect((freeze as Response).status).toBe(201);

        const draft = await handler.handleRequest(
            post('/api/desk/publish', { id: item.item.id, mode: 'draft', channels: 'xhs' }),
        );
        expect((draft as Response).status).toBe(202);
        expect(await body<{ mode: string; dummy: boolean }>(draft as Response)).toMatchObject({
            mode: 'draft',
            dummy: false,
        });
        expect(launched[0]).toMatchObject({ dummy: '', liveChannels: '', liveConfirm: false });

        const live = await handler.handleRequest(
            post('/api/desk/publish', { id: item.item.id, mode: 'live', channels: 'xhs' }),
        );
        expect(await body<{ mode: string }>(live as Response)).toMatchObject({ mode: 'live' });
        expect(launched[1]).toMatchObject({ dummy: '', liveChannels: 'xhs', liveConfirm: true });

        const rejected = await handler.handleRequest(post('/api/desk/publish', { id: item.item.id, mode: 'nonsense' }));
        expect((rejected as Response).status).toBe(400);
    });

    it('projects frozen bundle status and validated receipts on GET /api/desk/items/:id', async () => {
        const { handler, worksDir } = publishHarness();
        const created = await handler.handleRequest(post('/api/desk/ops', { op: 'item.create', title: 'summary' }));
        const item = await body<{ item: { id: string; slug: string } }>(created);
        const id = item.item.id;
        const slug = item.item.slug === '' ? id : item.item.slug;

        const unfrozen = await handler.handleRequest(get(`/api/desk/items/${id}`));
        const unfrozenBody = await body<{
            publishSummary: {
                bundle: { exists: boolean; variants: string[] };
                receipts: unknown[];
                artwork: { state: string; source: string };
            };
        }>(unfrozen as Response);
        expect(unfrozenBody.publishSummary).toEqual({
            bundle: { exists: false, variants: [] },
            receipts: [],
            artwork: expect.objectContaining({ state: 'unknown', source: 'missing', nextAction: 'none' }),
        });

        const workDir = join(worksDir, 'kk-desk', 'articles', slug);
        const receiptsDir = join(workDir, '4-publish', 'receipts');
        await fs.ensureDir(receiptsDir);
        const bundleText = `${JSON.stringify(
            {
                schemaVersion: 1,
                runId: id,
                runDate: '20261207',
                contentType: 'article',
                variants: {
                    article: { path: 'variants/article.json', sha256: 'a'.repeat(64) },
                    'en-article': { path: 'variants/en-article.json', sha256: 'b'.repeat(64) },
                },
                safety: {
                    status: 'pass',
                    digest: 'c'.repeat(64),
                    excludedPlatforms: [],
                    variants: { article: 'a'.repeat(64) },
                },
            },
            null,
            2,
        )}\n`;
        await fs.writeFile(join(workDir, '4-publish', 'bundle.json'), bundleText);
        await fs.writeFile(
            join(receiptsDir, 'surfdash-pub.json'),
            JSON.stringify({
                schemaVersion: 1,
                parentRunId: 'run-1',
                planDigest: 'd'.repeat(64),
                plugin: 'surfdash-pub',
                profile: 'article',
                mode: 'live',
                attemptId: 'attempt-1',
                status: 'succeeded',
                effect: 'confirmed',
                url: 'https://example.com/post-1',
                target: 'surfdash-pub',
                finishedAt: '2026-12-17T00:00:00Z',
            }),
        );
        await fs.writeFile(
            join(receiptsDir, 'xhs-pub.json'),
            JSON.stringify({
                schemaVersion: 1,
                parentRunId: 'run-1',
                planDigest: 'd'.repeat(64),
                plugin: 'xhs-pub',
                profile: 'note',
                mode: 'draft',
                attemptId: 'attempt-1',
                status: 'failed',
                effect: 'none',
                url: 'http://127.0.0.1:4319/local',
                error: 'refused',
            }),
        );
        await fs.writeFile(
            join(receiptsDir, 'medium-pub.json'),
            JSON.stringify({
                schemaVersion: 1,
                parentRunId: 'run-1',
                planDigest: 'd'.repeat(64),
                plugin: 'medium-pub',
                profile: 'article',
                mode: 'live',
                attemptId: 'attempt-1',
                status: 'succeeded',
                effect: 'confirmed',
                url: 'javascript:alert(1)',
            }),
        );
        await fs.writeFile(
            join(receiptsDir, 'substack-pub.json'),
            JSON.stringify({
                schemaVersion: 1,
                parentRunId: 'run-1',
                planDigest: 'd'.repeat(64),
                plugin: 'substack-pub',
                profile: 'article',
                mode: 'live',
                attemptId: 'attempt-1',
                status: 'succeeded',
                effect: 'confirmed',
                url: 'not a url',
            }),
        );
        await fs.writeFile(join(receiptsDir, 'bad.json'), '{"not":"a receipt"}');
        await fs.writeFile(join(receiptsDir, 'broken.json'), '{not json');

        const frozen = await handler.handleRequest(get(`/api/desk/items/${id}`));
        const frozenBody = await body<{
            item: { id: string };
            publishSummary: {
                bundle: { exists: boolean; path: string; sha256: string; safetyStatus: string; variants: string[] };
                receipts: {
                    key: string;
                    target: string;
                    status: string;
                    effect: string;
                    url?: string;
                    error?: string;
                }[];
            };
        }>(frozen as Response);
        expect(frozenBody.item.id).toBe(id);
        expect(frozenBody.publishSummary.bundle).toMatchObject({
            exists: true,
            path: '4-publish/bundle.json',
            sha256: createHash('sha256').update(bundleText).digest('hex'),
            safetyStatus: 'pass',
            variants: ['article', 'en-article'],
        });
        expect(frozenBody.publishSummary.receipts.map((receipt) => receipt.key)).toEqual([
            'medium-pub',
            'substack-pub',
            'surfdash-pub',
            'xhs-pub',
        ]);
        const byKey = new Map(frozenBody.publishSummary.receipts.map((receipt) => [receipt.key, receipt]));
        expect(byKey.get('surfdash-pub')).toMatchObject({
            target: 'surfdash-pub',
            status: 'succeeded',
            effect: 'confirmed',
            url: 'https://example.com/post-1',
        });
        expect(byKey.get('xhs-pub')).toMatchObject({
            target: 'xhs-pub',
            status: 'failed',
            effect: 'none',
            error: 'refused',
        });
        expect(byKey.get('xhs-pub')?.url).toBeUndefined();
        expect(byKey.get('medium-pub')?.url).toBeUndefined();
        expect(byKey.get('substack-pub')?.url).toBeUndefined();

        // A malformed bundle still reports existence + digest rather than failing the item detail.
        await fs.writeFile(join(workDir, '4-publish', 'bundle.json'), '{not json');
        const broken = await handler.handleRequest(get(`/api/desk/items/${id}`));
        const brokenBody = await body<{
            publishSummary: { bundle: { exists: boolean; sha256?: string; variants: string[] } };
        }>(broken as Response);
        expect(brokenBody.publishSummary.bundle.exists).toBe(true);
        expect(brokenBody.publishSummary.bundle.sha256).toMatch(/^[0-9a-f]{64}$/);
        expect(brokenBody.publishSummary.bundle.variants).toEqual([]);

        // Task 0579: the item detail surfaces the artwork delivery status for Publish Center.
        await fs.writeFile(
            join(workDir, '4-publish', 'artwork-status.json'),
            JSON.stringify({
                schemaVersion: 1,
                runDate: '2026-12-07',
                parentRunId: 'run-1',
                bundleDigest: 'f'.repeat(64),
                reviewerRevision: 'rev-1',
                deliveryIdentity: { runDate: '2026-12-07', episodeIdentity: null },
                intent: { cover: true, social: true, cards: ['card-01'] },
                assets: [{ group: 'cover', key: 'cover', path: '23-cover/c.png', accepted: false, reason: 'pending' }],
                state: 'partial',
                attempt: 1,
                maxAttempts: 3,
                nextAction: 'reconcile-artwork',
                dueAt: '2026-12-17T01:00:00.000Z',
                createdAt: '2026-12-17T00:00:00.000Z',
                updatedAt: '2026-12-17T00:00:00.000Z',
            }),
        );
        const artwork = await handler.handleRequest(get(`/api/desk/items/${id}`));
        const artworkBody = await body<{
            publishSummary: {
                artwork: { state: string; retryState: string; nextAction: string; reasons: { reason: string }[] };
            };
        }>(artwork as Response);
        expect(artworkBody.publishSummary.artwork).toMatchObject({
            state: 'partial',
            retryState: 'retryable',
            nextAction: 'reconcile-artwork',
            reasons: [{ group: 'cover', asset: 'cover', reason: 'pending' }],
        });
    });
});

describe('Bot feedback collector routes (0561 R2)', () => {
    function fakeImporter(overrides: Partial<DeskAccountImporter> = {}): DeskAccountImporter {
        return {
            id: 'bot-readback',
            label: 'test readback',
            platforms: ['xhs', 'wechatmp', 'juejin', 'x', 'medium'],
            probe: async () => ({ available: true }),
            fetchAccount: async (_handle, platform) => [
                {
                    externalId: 'p1',
                    platform: platform ?? 'xhs',
                    title: 'First post',
                    body: 'body',
                    views: 5,
                    likes: 0,
                    comments: 1,
                    shares: 0,
                },
            ],
            ...overrides,
        };
    }

    function collectorsHarness(
        options: {
            allowActions?: boolean;
            bots?: { name: string; state: 'cached' }[];
            accountImporter?: DeskAccountImporter;
        } = {},
    ) {
        const projectPath = tempDir();
        const worksDir = join(projectPath, '.works');
        const configPath = join(projectPath, 'config.yaml');
        const handler = createDeskBoardHandler({
            projectPath,
            worksDir,
            ideasRoot: join(projectPath, 'ideas'),
            configPath,
            boardOrigin: ORIGIN,
            allowActions: options.allowActions ?? true,
            fs,
            listBots: async () =>
                (options.bots ?? [{ name: 'xhs-main', state: 'cached' as const }]).map((entry) => ({
                    ...entry,
                    defaultUrl: 'https://example.test',
                    metadata: null,
                    lastLoginAt: null,
                    expiresAt: null,
                    identity: null,
                })),
            ...(options.accountImporter === undefined ? {} : { accountImporter: options.accountImporter }),
        });
        return { handler, projectPath, worksDir, configPath };
    }

    it('serves readback sources, bot inventory, accounts and recent fetch runs', async () => {
        const { handler, configPath } = collectorsHarness();
        const read = await handler.handleRequest(get('/api/desk/readback'));
        expect(read?.status).toBe(200);
        const payload = await body<{
            sources: Record<string, unknown>;
            bots: { name: string }[];
            accounts: unknown[];
            recentRuns: unknown[];
            configError?: string;
        }>(read);
        expect(payload.sources).toEqual({});
        expect(payload.bots.map((entry) => entry.name)).toEqual(['xhs-main']);
        expect(payload.accounts).toEqual([]);
        expect(payload.recentRuns).toEqual([]);
        expect(payload.configError).toBeUndefined();

        // A malformed readback.json is reported as data, never a 500.
        const deskDir = join(dirname(configPath), 'desk');
        await fs.ensureDir(deskDir);
        await fs.writeFile(join(deskDir, 'readback.json'), '{ not json');
        const broken = await handler.handleRequest(get('/api/desk/readback'));
        expect(broken?.status).toBe(200);
        const brokenPayload = await body<{ sources: unknown; configError?: string }>(broken);
        expect(brokenPayload.sources).toEqual({});
        expect(brokenPayload.configError).toContain('kk.desk.config.invalid');
    });

    it('guards the readback and sync POST routes with the action plane, origin and schema', async () => {
        const { handler } = collectorsHarness();
        const disabled = collectorsHarness({ allowActions: false });
        const disabledPost = await disabled.handler.handleRequest(post('/api/desk/insights/sync', { all: true }));
        expect(disabledPost?.status).toBe(403);
        expect((await body<{ code: string }>(disabledPost)).code).toBe('desk.action.disabled');

        for (const path of ['/api/desk/readback', '/api/desk/insights/sync']) {
            const noAction = await handler.handleRequest(
                new Request(`${ORIGIN}${path}`, {
                    method: 'POST',
                    headers: { origin: ORIGIN, 'content-type': 'application/json' },
                    body: '{}',
                }),
            );
            expect(noAction?.status).toBe(403);
            expect((await body<{ code: string }>(noAction)).code).toBe('desk.csrf.refused');

            const crossOrigin = await handler.handleRequest(post(path, {}, { origin: 'http://evil.test' }));
            expect(crossOrigin?.status).toBe(403);

            const unknownKey = await handler.handleRequest(post(path, { probeOnly: false, path: '/etc/passwd' }));
            expect(unknownKey?.status).toBe(400);
        }

        const badEndpoint = await handler.handleRequest(
            post('/api/desk/readback', { endpoints: { x: 'http://127.0.0.1:9000/feed' } }),
        );
        expect(badEndpoint?.status).toBe(400);
        expect((await body<{ code: string }>(badEndpoint)).code).toBe('desk.readback.invalid');
        const traversal = await handler.handleRequest(post('/api/desk/readback', { plans: { xhs: '../x.json' } }));
        expect(traversal?.status).toBe(400);
        expect((await body<{ code: string }>(traversal)).code).toBe('desk.readback.invalid');
        const badPlatform = await handler.handleRequest(
            post('/api/desk/readback', { probeOnly: true, platform: 'Not An Id' }),
        );
        expect(badPlatform?.status).toBe(400);
    });

    it('answers the Test Probe without writing disk, then saves readback.json and probes the saved map', async () => {
        const { handler, configPath } = collectorsHarness();
        const deskDir = join(dirname(configPath), 'desk');
        const readbackPath = join(deskDir, 'readback.json');

        const probe = await handler.handleRequest(
            post('/api/desk/readback', {
                probeOnly: true,
                platform: 'xhs',
                botProfiles: { xhs: 'xhs-main' },
                plans: { xhs: 'plans/xhs.json' },
            }),
        );
        expect(probe?.status).toBe(200);
        expect(await body<{ saved: boolean; probe: { available: boolean } }>(probe)).toEqual({
            saved: false,
            probe: { available: true },
        });
        expect(await fs.exists(readbackPath)).toBe(false);

        // A Probe for a platform with no configured source names that platform.
        const unwired = await handler.handleRequest(
            post('/api/desk/readback', { probeOnly: true, platform: 'juejin' }),
        );
        const unwiredBody = await body<{ saved: boolean; probe: { available: boolean; reason: string } }>(unwired);
        expect(unwiredBody.saved).toBe(false);
        expect(unwiredBody.probe.available).toBe(false);
        expect(unwiredBody.probe.reason).toContain("'juejin'");

        const saved = await handler.handleRequest(
            post('/api/desk/readback', {
                botProfiles: { 'xhs-pub': 'xhs-main' },
                plans: { xhs: 'plans/xhs.json' },
                endpoints: { x: 'https://x.test/{handle}' },
            }),
        );
        expect(saved?.status).toBe(200);
        const savedBody = await body<{
            saved: boolean;
            sources: Record<string, unknown>;
            probe: { available: boolean };
        }>(saved);
        expect(savedBody.saved).toBe(true);
        expect(savedBody.probe.available).toBe(true);
        expect(savedBody.sources).toEqual({
            botProfiles: { xhs: 'xhs-main' },
            plans: { xhs: join(deskDir, 'plans', 'xhs.json') },
            endpoints: { x: 'https://x.test/{handle}' },
        });
        const onDisk = JSON.parse(await fs.readFile(readbackPath)) as { plans: Record<string, string> };
        expect(onDisk.plans.xhs).toBe('plans/xhs.json');

        const read = await handler.handleRequest(get('/api/desk/readback'));
        const readBody = await body<{ sources: { plans: Record<string, string> } }>(read);
        expect(readBody.sources.plans.xhs).toBe(join(deskDir, 'plans', 'xhs.json'));
    });

    it('runs a Bot Fetch run through POST /api/desk/insights/sync and lists it on GET /api/desk/readback', async () => {
        const { handler, worksDir } = collectorsHarness({ accountImporter: fakeImporter() });
        const synced = await handler.handleRequest(
            post('/api/desk/insights/sync', { platform: 'xhs', handle: 'robin' }),
        );
        expect(synced?.status).toBe(200);
        const result = await body<{
            runId: string;
            status: string;
            artifactDir: string;
            results: { platform: string; handle: string; available: boolean; inserted: number }[];
        }>(synced);
        expect(result.status).toBe('succeeded');
        expect(result.runId.startsWith('readback-')).toBe(true);
        expect(result.artifactDir.startsWith(join(worksDir, 'kk-desk', 'readback-runs'))).toBe(true);
        expect(result.results[0]).toMatchObject({ platform: 'xhs', handle: 'robin', available: true, inserted: 1 });
        expect(await fs.exists(join(result.artifactDir, 'run.json'))).toBe(true);

        // `all: true` syncs the connected account the single run registered.
        const all = await handler.handleRequest(post('/api/desk/insights/sync', { all: true }));
        expect(all?.status).toBe(200);
        const allBody = await body<{ status: string; results: { platform: string }[] }>(all);
        expect(allBody.status).toBe('succeeded');
        expect(allBody.results.map((row) => row.platform)).toEqual(['xhs']);

        const read = await handler.handleRequest(get('/api/desk/readback'));
        const readBody = await body<{
            accounts: { platform: string }[];
            recentRuns: { runId: string; category: string; workflow: string }[];
        }>(read);
        expect(readBody.accounts.map((row) => row.platform)).toEqual(['xhs']);
        expect(readBody.recentRuns.length).toBeGreaterThanOrEqual(2);
        expect(readBody.recentRuns[0]).toMatchObject({ category: 'fetch', workflow: 'desk-readback' });
        expect(readBody.recentRuns.some((run) => run.runId === result.runId)).toBe(true);

        // A missing or mixed target refuses with a coded 400.
        const missingTarget = await handler.handleRequest(post('/api/desk/insights/sync', {}));
        expect(missingTarget?.status).toBe(400);
        expect((await body<{ code: string }>(missingTarget)).code).toBe('kk.desk.readback.target');
        const mixed = await handler.handleRequest(post('/api/desk/insights/sync', { all: true, platform: 'xhs' }));
        expect(mixed?.status).toBe(400);
    });
});

/**
 * A store file replaced under the cached connection (a backup restore, a test moving `kk.db` away and
 * back) makes every later statement fail with `SQLITE_IOERR_VNODE` on macOS until the connection is
 * reopened. Failure list:
 * 1. a GET that meets the I/O error answers from a reopened store instead of failing;
 * 2. a POST that meets it is not replayed, but the next request reopens the store;
 * 3. any other error propagates and keeps the cached store.
 */
describe('kk-desk store recovery after the db file is replaced', () => {
    const ioError = () => Object.assign(new Error('disk I/O error'), { code: 'SQLITE_IOERR_VNODE' });

    function recovering(failure: () => Error) {
        const projectPath = tempDir();
        const worksDir = join(projectPath, '.works');
        let opens = 0;
        let failNext = 0;
        let closed = 0;
        const handler = createDeskBoardHandler({
            projectPath,
            worksDir,
            ideasRoot: join(projectPath, 'ideas'),
            configPath: join(projectPath, 'config.yaml'),
            boardOrigin: ORIGIN,
            allowActions: true,
            fs,
            openStore: async (path) => {
                opens += 1;
                const real = await openDeskStore({ path, legacyDeskDbPath: join(worksDir, 'kk-desk', 'desk.db') });
                return new Proxy(real, {
                    get(target, key, receiver) {
                        const value = Reflect.get(target, key, receiver) as unknown;
                        if (key === 'close') {
                            return async () => {
                                closed += 1;
                                return target.close();
                            };
                        }
                        if (typeof value !== 'function') return value;
                        return (...args: unknown[]) => {
                            if (failNext > 0) {
                                failNext -= 1;
                                throw failure();
                            }
                            return (value as (...a: unknown[]) => unknown).apply(target, args);
                        };
                    },
                });
            },
        });
        return {
            handler,
            failOnce: () => {
                failNext = 1;
            },
            opens: () => opens,
            closed: () => closed,
        };
    }

    it('answers a GET from a reopened store', async () => {
        const desk = recovering(ioError);
        expect((await desk.handler.handleRequest(get('/api/desk/accounts')))?.status).toBe(200);
        desk.failOnce();
        expect((await desk.handler.handleRequest(get('/api/desk/accounts')))?.status).toBe(200);
        expect(desk.opens()).toBe(2);
        expect(desk.closed()).toBe(1);
    });

    it('does not replay a POST, but the next request reopens', async () => {
        const desk = recovering(ioError);
        expect((await desk.handler.handleRequest(get('/api/desk/state')))?.status).toBe(200);
        desk.failOnce();
        await expect(
            desk.handler.handleRequest(post('/api/desk/ops', { op: 'item.create', title: 'x' })),
        ).rejects.toThrow('disk I/O error');
        const state = await body<{ items: unknown[] }>(await desk.handler.handleRequest(get('/api/desk/state')));
        expect(state.items).toEqual([]);
        expect(desk.opens()).toBe(2);
    });

    it('propagates any other error and keeps the cached store', async () => {
        const desk = recovering(() => new Error('boom'));
        expect((await desk.handler.handleRequest(get('/api/desk/state')))?.status).toBe(200);
        desk.failOnce();
        await expect(desk.handler.handleRequest(get('/api/desk/state'))).rejects.toThrow('boom');
        expect(desk.opens()).toBe(1);
        expect(desk.closed()).toBe(0);
    });
});
