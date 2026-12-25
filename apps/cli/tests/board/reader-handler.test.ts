/**
 * G83/0445 — the native module API handler (the routing half of 0447's R2).
 *
 * The Spur server mounts `createBoardHandler().fetch` at `/api/modules/<id>/*` and strips its own
 * prefix, so the handler answers the module-relative paths the loopback reader serves. These are the
 * in-process assertions that the mounted surface exists and is not just a wrapper around a socket; the
 * full route matrix is the loopback reader's own suite.
 *
 * Failure list: a health call must answer without any server, the day routes must resolve through the
 * project the caller passes, an unknown path must stay a 404, and a non-GET must stay refused.
 */

import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBoardHandler } from '../../src/board/reader';

const DAY = '20261125';

/**
 * The pinned env vars are process-global, so they must be restored: `bun test` runs the whole suite in
 * one process, and a leaked `KK_CONFIG` makes a later file read this temp project's config (the
 * weibo profile probe failed exactly that way).
 */
const PINNED_KEYS = ['KK_WORKS_DIR', 'KK_CONFIG', 'KK_DESK_ROOT'] as const;
const ORIGINAL_ENV = Object.fromEntries(PINNED_KEYS.map((key) => [key, process.env[key]]));

afterAll(() => {
    for (const key of PINNED_KEYS) {
        const original = ORIGINAL_ENV[key];
        if (original === undefined) delete process.env[key];
        else process.env[key] = original;
    }
});

/** A project root with one day directory whose evidence the day routes can project. */
function project(): string {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'kk-handler-')));
    const dayDir = join(root, '.works', 'kk-news-generate', DAY);
    mkdirSync(join(dayDir, '22-article'), { recursive: true });
    writeFileSync(
        join(dayDir, 'schedule-receipt.json'),
        JSON.stringify({ schemaVersion: 1, runId: 'run-1', status: 'done' }),
    );
    writeFileSync(join(dayDir, '22-article', `${DAY}_06_article-write_body.md`), 'body\n');
    // Pin every root the reader resolves from the environment: an inherited `KK_CONFIG` /
    // `works_dir` would point the desk reader (and the durable ideas root) at the OPERATOR's stores,
    // so a fresh temp project would answer with the operator's items.
    process.env.KK_WORKS_DIR = join(root, '.works');
    process.env.KK_CONFIG = join(root, 'kk-config.yaml');
    process.env.KK_DESK_ROOT = join(root, 'desk-ideas');
    return root;
}

/** A request the native mount would build: same origin, module-relative path. */
function request(path: string, origin = 'http://127.0.0.1:4310', method = 'GET'): Request {
    return new Request(`${origin}${path}`, { method, headers: { host: '127.0.0.1:4310' } });
}

describe('createBoardHandler (native module API)', () => {
    it('answers health without binding a socket', async () => {
        const root = project();
        const handler = createBoardHandler({ projectPath: root });
        const response = await handler.fetch(request('/api/health'));
        expect(response.status).toBe(200);
        expect(((await response.json()) as { projectPath: string }).projectPath).toBe(root);
    });

    it('answers a native LAN request without a loopback or CORS requirement', async () => {
        const root = project();
        const handler = createBoardHandler({ projectPath: root });
        const response = await handler.fetch(new Request('http://192.0.2.1:4310/api/health'));
        expect(response.status).toBe(200);
        expect(response.headers.has('access-control-allow-origin')).toBe(false);
    });

    it('answers the day digest and the editor artifact document', async () => {
        const root = project();
        const handler = createBoardHandler({ projectPath: root });
        const digest = await handler.fetch(request(`/api/days/${DAY}`));
        expect(digest.status).toBe(200);
        expect(((await digest.json()) as { day: string }).day).toBe(DAY);

        const artifact = await handler.fetch(request(`/api/days/${DAY}/artifacts/article`));
        expect(artifact.status).toBe(200);
        expect(((await artifact.json()) as { text: string }).text).toBe('body\n');
    });

    it('keeps the refusals: an unknown path is 404 and a POST there is 405', async () => {
        const root = project();
        const handler = createBoardHandler({ projectPath: root });
        expect((await handler.fetch(request('/api/nope'))).status).toBe(404);
        expect((await handler.fetch(request('/api/days', 'http://127.0.0.1:4310', 'PUT'))).status).toBe(405);
    });

    it('owns its runs when Spur serves the project through a symlinked path', async () => {
        const root = project();
        const link = `${root}-link`;
        symlinkSync(root, link);
        const runId = 'run-1';
        const handler = createBoardHandler({
            projectPath: link,
            fetchImpl: async (input) =>
                String(input).endsWith('/api/project')
                    ? Response.json({ path: root })
                    : Response.json({ run: { id: runId, workflowName: 'kk-collect', status: 'done' } }),
        });
        const response = await handler.fetch(request(`/api/workflows/kk-collect/runs/${runId}/store`));
        expect(response.status).toBe(200);
    });

    it('refuses a foreign origin even though the mount is same-origin', async () => {
        const root = project();
        const handler = createBoardHandler({ projectPath: root });
        const response = await handler.fetch(
            new Request('http://127.0.0.1:4310/api/health', {
                headers: { host: '127.0.0.1:4310', origin: 'http://evil.example' },
            }),
        );
        expect(response.status).toBe(403);
        expect(((await response.json()) as { code: string }).code).toBe('board.origin.refused');
    });

    it('mounts the kk-wiki reader and inbox on the project vault (I2 0477/0478)', async () => {
        const root = project();
        mkdirSync(join(root, 'content', 'concepts'), { recursive: true });
        writeFileSync(
            join(root, 'content', 'concepts', 'alpha.md'),
            '---\ntitle: Alpha\ntype: concept\nsources:\n  - id: s1\n    uri: raw/url/s1\nupdated_at: 2026-11-30\n---\n\n# Alpha\n\nBody.\n',
        );
        const handler = createBoardHandler({ projectPath: root });
        const vaults = await handler.fetch(request('/api/wiki/vaults'));
        expect(vaults.status).toBe(200);
        expect(((await vaults.json()) as { vaults: { id: string }[] }).vaults.map((v) => v.id)).toEqual(['default']);
        const page = await handler.fetch(request('/api/wiki/vaults/default/page?path=concepts/alpha.md'));
        expect(page.status).toBe(200);
        // The inbox POST reaches the wiki action gate (accepted or action-disabled), never the GET-only refusal.
        const capture = await handler.fetch(
            new Request('http://127.0.0.1:4310/api/wiki/vaults/default/inbox/capture', {
                method: 'POST',
                headers: { host: '127.0.0.1:4310', 'content-type': 'application/json' },
                body: JSON.stringify({ type: 'text', source: 'note' }),
            }),
        );
        expect([202, 403]).toContain(capture.status);
        if (capture.status === 403) {
            expect(((await capture.json()) as { code: string }).code).toBe('wiki.action.disabled');
        }
    });

    it('mounts the kk-desk route family beside the wiki routes', async () => {
        const root = project();
        const handler = createBoardHandler({ projectPath: root });
        // GET reaches the desk reader (state is empty on a fresh works root).
        const state = await handler.fetch(request('/api/desk/state'));
        expect(state.status).toBe(200);
        const body = (await state.json()) as { items: unknown[]; styles: unknown[] };
        expect(body.items).toEqual([]);
        expect(body.styles.length).toBeGreaterThan(0);
        // POST without X-KK-Action is refused by the desk action plane, not by the GET-only gate.
        const refused = await handler.fetch(request('/api/desk/ops', 'http://127.0.0.1:4310', 'POST'));
        expect(refused.status).toBe(403);
        expect(((await refused.json()) as { code: string }).code).toBe('desk.csrf.refused');
    });

    it('routes the Collect store views and refuses a non-collect workflow', async () => {
        const root = project();
        // A store-backed view answers from an absent `.works/kk.db` as an unavailable projection,
        // never a 404 — the route exists, the data is missing.
        mkdirSync(join(root, '.works'), { recursive: true });
        const handler = createBoardHandler({ projectPath: root });
        for (const path of [
            // `/store/channels` and `/store/selections` declare their own required parameters, so
            // only the unparameterised items route is exercised here.
            '/api/workflows/kk-collect/store/items',
            '/api/workflows/kk-collect/store/overview?runs=run-1',
        ]) {
            const response = await handler.fetch(request(path));
            expect(response.status, path).toBe(200);
        }
        const unknown = await handler.fetch(request('/api/workflows/kk-itc/store/items'));
        expect(unknown.status).toBe(404);
        expect(((await unknown.json()) as { code: string }).code).toBe('board.route.unknown');
    });

    it('serves the editable day artifact routes and their two refusals', async () => {
        const root = project();
        const handler = createBoardHandler({ projectPath: root });
        const invalid = await handler.fetch(request(`/api/days/${DAY}/artifacts/notes`));
        expect(invalid.status).toBe(400);
        expect(((await invalid.json()) as { code: string }).code).toBe('board.day.artifact.unknown');

        const missingDay = await handler.fetch(request('/api/days/20990101/artifacts/article'));
        expect(missingDay.status).toBe(404);
        expect(((await missingDay.json()) as { code: string }).code).toBe('board.day.not-found');
    });

    it('lists no wiki vault when the project has no content directory', async () => {
        const handler = createBoardHandler({ projectPath: project() });
        const vaults = await handler.fetch(request('/api/wiki/vaults'));
        expect(((await vaults.json()) as { vaults: unknown[] }).vaults).toEqual([]);
    });
});
