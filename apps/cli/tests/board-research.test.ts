import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import {
    mkdirSync,
    mkdtempSync,
    readFileSync,
    renameSync,
    rmSync,
    symlinkSync,
    utimesSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ResearchDetail, ResearchPage } from '@gobing-ai/kk-board/contracts';
import { fetchTestReader, registerTestReader } from './board/test-reader';

const UUID_1 = '11111111-1111-4111-8111-111111111111';
const UUID_2 = '22222222-2222-4222-8222-222222222222';
const UUID_3 = '33333333-3333-4333-8333-333333333333';

function legacyId(dirName: string): string {
    return `legacy-${createHash('sha256').update(dirName).digest('hex')}`;
}

function sha256(path: string): string {
    return createHash('sha256').update(readFileSync(path)).digest('hex');
}

describe('GET /api/research (task 0591)', () => {
    let rootDir = '';
    let worksDir = '';
    let researchRoot = '';
    let outsideDir = '';
    let server: { url: string; stop: () => void } | null = null;

    beforeEach(() => {
        rootDir = mkdtempSync(join(tmpdir(), 'kk-research-test-'));
        worksDir = join(rootDir, 'works');
        researchRoot = join(worksDir, 'kk-storm-research');
        outsideDir = join(rootDir, 'outside');
        mkdirSync(outsideDir, { recursive: true });
        writeFileSync(join(outsideDir, 'secret.txt'), 'TOP_SECRET_OUTSIDE_DATA');
        server = registerTestReader({
            projectPath: rootDir,
            worksDir,
        });
    });

    afterEach(() => {
        server?.stop();
        server = null;
        if (rootDir) rmSync(rootDir, { recursive: true, force: true });
    });

    function url(path: string): string {
        if (server === null) throw new Error('test reader not initialized');
        return `${server.url}${path}`;
    }

    it('returns an empty page when the kk-storm-research root does not exist', async () => {
        const res = await fetchTestReader(url('/api/research/requests'));
        expect(res.status).toBe(200);
        const body = (await res.json()) as ResearchPage;
        expect(body.items).toEqual([]);
        expect(body.nextCursor).toBeNull();
        expect(typeof body.actionsEnabled).toBe('boolean');
    });

    it('rejects malformed query parameters and cursor with 400 and unknown IDs with 404', async () => {
        mkdirSync(researchRoot, { recursive: true });

        expect((await fetchTestReader(url('/api/research/requests?status=bogus'))).status).toBe(400);
        expect((await fetchTestReader(url('/api/research/requests?cursor=not-valid-base64!!!'))).status).toBe(400);
        expect((await fetchTestReader(url('/api/research/requests?extra=1'))).status).toBe(400);
        expect((await fetchTestReader(url('/api/research/requests/does-not-exist'))).status).toBe(404);
        expect((await fetchTestReader(url('/api/research/requests/..%2Foutside%2Fsecret.txt'))).status).toBe(404);
    });

    it('lists legacy and Board entries newest first, filters case-insensitively, and never mutates legacy files', async () => {
        mkdirSync(researchRoot, { recursive: true });
        const legacyName = 'resumable-storage-legacy';
        const legacyDir = join(researchRoot, legacyName);
        mkdirSync(legacyDir, { recursive: true });
        const topicPath = join(legacyDir, 'topic.json');
        const contentPath = join(legacyDir, 'content.md');
        writeFileSync(topicPath, JSON.stringify({ topic: 'Which storage engines support resumable imports?' }));
        writeFileSync(contentPath, '# Legacy Report\n\nDetails about SQLite and Postgres.\n');
        const legacyTime = new Date('2026-11-12T09:20:00.000Z');
        utimesSync(topicPath, legacyTime, legacyTime);
        utimesSync(contentPath, legacyTime, legacyTime);

        const beforeTopic = sha256(topicPath);
        const beforeContent = sha256(contentPath);

        const boardDir = join(researchRoot, `board-${UUID_1}`);
        mkdirSync(join(boardDir, 'output'), { recursive: true });
        writeFileSync(
            join(boardDir, 'request.json'),
            JSON.stringify({
                requestId: UUID_1,
                question: 'Which STORAGE engines support resumable imports?',
                createdAt: '2026-12-01T10:00:00.000Z',
                mode: 'live',
                launchState: 'launched',
                runId: 'run-abc',
            }),
        );
        // Output topic.json fixture: true must override request.json mode: 'live'.
        writeFileSync(
            join(boardDir, 'output', 'topic.json'),
            JSON.stringify({ topic: 'Which STORAGE engines support resumable imports?', fixture: true }),
        );
        writeFileSync(join(boardDir, 'output', 'content.md'), '# Board Report\n\nNewer result.\n');

        const listRes = await fetchTestReader(url('/api/research/requests?q=resumable%20imports'));
        expect(listRes.status).toBe(200);
        const page = (await listRes.json()) as ResearchPage;
        expect(page.items.length).toBe(2);
        expect(page.items[0]?.id).toBe(`board-${UUID_1}`);
        expect(page.items[0]?.origin).toBe('board');
        expect(page.items[0]?.mode).toBe('fixture');
        expect(page.items[0]?.status).toBe('unknown');
        expect(page.items[0]?.runId).toBe('run-abc');

        expect(page.items[1]?.id).toBe(legacyId(legacyName));
        expect(page.items[1]?.origin).toBe('legacy');
        expect(page.items[1]?.mode).toBe('unknown');
        expect(page.items[1]?.status).toBe('complete');
        expect(page.items[1]?.createdAtEstimated).toBe(true);
        expect(page.items[1]?.createdAt).toBe(legacyTime.toISOString());

        const boardDetailRes = await fetchTestReader(url(`/api/research/requests/board-${UUID_1}`));
        expect(boardDetailRes.status).toBe(200);
        const boardDetail = (await boardDetailRes.json()) as ResearchDetail;
        expect(boardDetail.mode).toBe('fixture');

        const legacyDetailRes = await fetchTestReader(url(`/api/research/requests/${legacyId(legacyName)}`));
        expect(legacyDetailRes.status).toBe(200);
        const legacyDetail = (await legacyDetailRes.json()) as ResearchDetail;
        expect(legacyDetail.report).toContain('# Legacy Report');
        expect(legacyDetail.warnings.length).toBeGreaterThan(0);

        expect(sha256(topicPath)).toBe(beforeTopic);
        expect(sha256(contentPath)).toBe(beforeContent);
    });

    it('paginates 26 equal-timestamp items deterministically across two pages', async () => {
        mkdirSync(researchRoot, { recursive: true });
        const fixedTime = new Date('2026-12-01T12:00:00.000Z');
        for (let i = 0; i < 26; i++) {
            const dir = join(researchRoot, `topic-${String(i).padStart(2, '0')}`);
            mkdirSync(dir, { recursive: true });
            const topicPath = join(dir, 'topic.json');
            const contentPath = join(dir, 'content.md');
            writeFileSync(topicPath, JSON.stringify({ topic: `Equal timestamp query ${i}` }));
            writeFileSync(contentPath, `Report ${i}`);
            utimesSync(topicPath, fixedTime, fixedTime);
            utimesSync(contentPath, fixedTime, fixedTime);
        }

        const p1Res = await fetchTestReader(url('/api/research/requests'));
        expect(p1Res.status).toBe(200);
        const p1 = (await p1Res.json()) as ResearchPage;
        expect(p1.items.length).toBe(25);
        expect(p1.nextCursor).not.toBeNull();

        const p2Res = await fetchTestReader(
            url(`/api/research/requests?cursor=${encodeURIComponent(p1.nextCursor as string)}`),
        );
        expect(p2Res.status).toBe(200);
        const p2 = (await p2Res.json()) as ResearchPage;
        expect(p2.items.length).toBe(1);
        expect(p2.nextCursor).toBeNull();

        const allIds = [...p1.items, ...p2.items].map((item) => item.id);
        expect(new Set(allIds).size).toBe(26);
        const sorted = [...allIds].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
        expect(allIds).toEqual(sorted);
    });

    it('projects safe sources, redacts file URIs, isolates malformed docs, and preserves inert report text', async () => {
        mkdirSync(researchRoot, { recursive: true });
        const dir = join(researchRoot, 'sources-topic');
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, 'topic.json'), JSON.stringify({ topic: 'Sources safety test', fixture: false }));
        const htmlReport = '# Report\n\n<script>alert(1)</script>\n\nBody text.';
        writeFileSync(join(dir, 'content.md'), htmlReport);
        const longBody = 'A'.repeat(400);
        writeFileSync(
            join(dir, 'docs.json'),
            JSON.stringify([
                {
                    id: 'web-1',
                    title: 'Valid Web Source',
                    body: longBody,
                    sourceUri: 'https://example.com/docs/page?a=1',
                },
                {
                    id: 'cred-1',
                    title: 'Credentialed URL',
                    body: 'Should strip url with credentials',
                    sourceUri: 'https://user:pass@example.com/private',
                },
                {
                    id: 'local-1',
                    title: 'file:///secret/question.md',
                    body: 'Input from file:///secret/question.md with user question',
                    sourceUri: 'file:///secret/question.md',
                    metadata: { rank: -1, position: 0 },
                },
                {
                    notADoc: true,
                },
            ]),
        );

        const res = await fetchTestReader(url(`/api/research/requests/${legacyId('sources-topic')}`));
        expect(res.status).toBe(200);
        const detail = (await res.json()) as ResearchDetail;
        expect(detail.mode).toBe('live');
        expect(detail.report).toBe(htmlReport);
        expect(detail.webSourceCount).toBe(2);
        expect(detail.localSourceCount).toBe(1);
        expect(detail.sources.length).toBe(3);

        const web = detail.sources.find((s) => s.id === 'web-1');
        expect(web?.url).toBe('https://example.com/docs/page?a=1');
        expect(web?.host).toBe('example.com');
        expect(web?.excerpt.length).toBe(300);
        expect(web?.isLocal).toBe(false);

        const cred = detail.sources.find((s) => s.id === 'cred-1');
        expect(cred?.url).toBeNull();
        expect(cred?.host).toBeNull();

        const local = detail.sources.find((s) => s.id === 'local-1');
        expect(local?.isLocal).toBe(true);
        expect(local?.url).toBeNull();
        expect(local?.title).toBe('Your question');
        expect(JSON.stringify(detail)).not.toContain('file://');
        expect(
            detail.warnings.some((w) => w.toLowerCase().includes('malformed') || w.toLowerCase().includes('invalid')),
        ).toBe(true);
    });

    it('isolates escaping symlinks, internal symlinks, and broken siblings while keeping intact siblings readable', async () => {
        mkdirSync(researchRoot, { recursive: true });

        // Intact sibling
        const goodDir = join(researchRoot, 'good-sibling');
        mkdirSync(goodDir, { recursive: true });
        writeFileSync(join(goodDir, 'topic.json'), JSON.stringify({ topic: 'Intact sibling question' }));
        writeFileSync(join(goodDir, 'content.md'), 'Intact sibling content.');

        // Escaping symlink directory
        symlinkSync(outsideDir, join(researchRoot, 'escape-dir'));

        // Internal symlink for content.md
        const linkedContentDir = join(researchRoot, 'linked-content');
        mkdirSync(linkedContentDir, { recursive: true });
        writeFileSync(join(linkedContentDir, 'topic.json'), JSON.stringify({ topic: 'Linked content question' }));
        writeFileSync(join(linkedContentDir, 'target.md'), 'INTERNAL_LINK_SECRET');
        symlinkSync(join(linkedContentDir, 'target.md'), join(linkedContentDir, 'content.md'));

        // Symlink topic.json
        const linkedMetaDir = join(researchRoot, 'linked-meta');
        mkdirSync(linkedMetaDir, { recursive: true });
        symlinkSync(join(outsideDir, 'secret.txt'), join(linkedMetaDir, 'topic.json'));

        // Broken JSON sibling
        const brokenDir = join(researchRoot, 'broken-json');
        mkdirSync(brokenDir, { recursive: true });
        writeFileSync(join(brokenDir, 'topic.json'), '{not-json');

        const listRes = await fetchTestReader(url('/api/research/requests'));
        expect(listRes.status).toBe(200);
        const page = (await listRes.json()) as ResearchPage;
        const rawList = JSON.stringify(page);
        expect(rawList).not.toContain('TOP_SECRET_OUTSIDE_DATA');
        expect(rawList).not.toContain('INTERNAL_LINK_SECRET');
        expect(page.items.some((i) => i.id === legacyId('good-sibling'))).toBe(true);

        const linkedDetailRes = await fetchTestReader(url(`/api/research/requests/${legacyId('linked-content')}`));
        expect(linkedDetailRes.status).toBe(200);
        const linkedDetail = (await linkedDetailRes.json()) as ResearchDetail;
        expect(linkedDetail.report).toBeNull();
        expect(linkedDetail.status).toBe('incomplete');
        expect(JSON.stringify(linkedDetail)).not.toContain('INTERNAL_LINK_SECRET');

        const goodDetailRes = await fetchTestReader(url(`/api/research/requests/${legacyId('good-sibling')}`));
        expect(goodDetailRes.status).toBe(200);
        const goodDetail = (await goodDetailRes.json()) as ResearchDetail;
        expect(goodDetail.report).toBe('Intact sibling content.');
    });

    it('enforces 16 KiB metadata, 2 MiB report, and 8 MiB docs size boundaries', async () => {
        mkdirSync(researchRoot, { recursive: true });

        // Metadata over 16 KiB -> ignored/rejected
        const overMetaDir = join(researchRoot, `board-${UUID_2}`);
        mkdirSync(overMetaDir, { recursive: true });
        const overMeta = JSON.stringify({
            requestId: UUID_2,
            question: 'Over metadata cap',
            createdAt: '2026-12-01T10:00:00.000Z',
            mode: 'live',
            launchState: 'launched',
            pad: 'x'.repeat(16 * 1024),
        });
        expect(Buffer.byteLength(overMeta)).toBeGreaterThan(16 * 1024);
        writeFileSync(join(overMetaDir, 'request.json'), overMeta);

        // Report over 2 MiB -> report null + oversized availability
        const overReportDir = join(researchRoot, 'over-report');
        mkdirSync(overReportDir, { recursive: true });
        writeFileSync(join(overReportDir, 'topic.json'), JSON.stringify({ topic: 'Over report cap' }));
        writeFileSync(join(overReportDir, 'content.md'), 'r'.repeat(2 * 1024 * 1024 + 1));

        // Docs over 8 MiB -> sources empty + warning
        const overDocsDir = join(researchRoot, 'over-docs');
        mkdirSync(overDocsDir, { recursive: true });
        writeFileSync(join(overDocsDir, 'topic.json'), JSON.stringify({ topic: 'Over docs cap' }));
        writeFileSync(join(overDocsDir, 'content.md'), 'Valid short report.');
        writeFileSync(
            join(overDocsDir, 'docs.json'),
            `[${JSON.stringify({ id: 'd1', body: 'd'.repeat(8 * 1024 * 1024) })}]`,
        );

        // Exact metadata boundary (16 KiB) -> accepted
        const exactMetaDir = join(researchRoot, `board-${UUID_3}`);
        mkdirSync(exactMetaDir, { recursive: true });
        const baseObj = {
            requestId: UUID_3,
            question: 'Exact metadata cap',
            createdAt: '2026-12-01T11:00:00.000Z',
            mode: 'unknown',
            launchState: 'launched',
            pad: '',
        };
        const baseLen = Buffer.byteLength(JSON.stringify(baseObj));
        baseObj.pad = 'p'.repeat(16 * 1024 - baseLen);
        const exactMeta = JSON.stringify(baseObj);
        expect(Buffer.byteLength(exactMeta)).toBe(16 * 1024);
        writeFileSync(join(exactMetaDir, 'request.json'), exactMeta);

        const listRes = await fetchTestReader(url('/api/research/requests'));
        expect(listRes.status).toBe(200);
        const page = (await listRes.json()) as ResearchPage;
        expect(page.items.some((i) => i.id === `board-${UUID_2}`)).toBe(false);
        expect(page.items.some((i) => i.id === `board-${UUID_3}`)).toBe(true);

        const overReportRes = await fetchTestReader(url(`/api/research/requests/${legacyId('over-report')}`));
        expect(overReportRes.status).toBe(200);
        const overReport = (await overReportRes.json()) as ResearchDetail;
        expect(overReport.report).toBeNull();
        expect(overReport.reportAvailability).toBe('oversized');

        const overDocsRes = await fetchTestReader(url(`/api/research/requests/${legacyId('over-docs')}`));
        expect(overDocsRes.status).toBe(200);
        const overDocs = (await overDocsRes.json()) as ResearchDetail;
        expect(overDocs.sources).toEqual([]);
        expect(
            overDocs.warnings.some(
                (w) =>
                    w.toLowerCase().includes('size') ||
                    w.toLowerCase().includes('limit') ||
                    w.toLowerCase().includes('oversized'),
            ),
        ).toBe(true);
    });
});

describe('POST /api/research and live status recovery (task 0592)', () => {
    const REQ_1 = '11111111-1111-4111-8111-111111111111';
    const REQ_2 = '22222222-2222-4222-8222-222222222222';
    const REQ_3 = '33333333-3333-4333-8333-333333333333';

    let rootDir = '';
    let worksDir = '';
    let researchRoot = '';
    let launches: Array<{ workflow: string; vars: Record<string, string> }> = [];
    let launchBehavior: (input: {
        workflow: string;
        vars: Record<string, string>;
    }) => Promise<{ runId: string; status: string }>;
    let boardProjectPath = '';
    let boardRuns: Record<string, { id: string; workflowName: string; status: string }> = {};

    beforeEach(() => {
        rootDir = mkdtempSync(join(tmpdir(), 'kk-research-post-'));
        worksDir = join(rootDir, 'works with spaces');
        researchRoot = join(worksDir, 'kk-storm-research');
        boardProjectPath = rootDir;
        boardRuns = {};
        launches = [];
        launchBehavior = async (input) => {
            launches.push(input);
            return { runId: `run-${launches.length}`, status: 'launched' };
        };
    });

    afterEach(() => {
        if (rootDir) rmSync(rootDir, { recursive: true, force: true });
    });

    function makeServer(customWorksDir = worksDir, customActions = true) {
        return registerTestReader({
            projectPath: rootDir,
            worksDir: customWorksDir,
            researchActionsEnabled: customActions,
            researchLauncher: { launch: (input) => launchBehavior(input) },
            fetchImpl: async (input) => {
                const parsed = new URL(String(input));
                if (parsed.pathname === '/api/project') {
                    return new Response(JSON.stringify({ path: boardProjectPath }), {
                        status: 200,
                        headers: { 'content-type': 'application/json' },
                    });
                }
                const runMatch = /^\/api\/runs\/([^/]+)$/.exec(parsed.pathname);
                if (runMatch !== null) {
                    const id = decodeURIComponent(runMatch[1] ?? '');
                    const run = boardRuns[id];
                    if (run === undefined) return new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
                    return new Response(JSON.stringify({ run }), {
                        status: 200,
                        headers: { 'content-type': 'application/json' },
                    });
                }
                return new Response(null, { status: 404 });
            },
        });
    }

    function postReq(baseUrl: string, body: unknown, headers: Record<string, string> = {}) {
        return fetchTestReader(`${baseUrl}/api/research/requests`, {
            method: 'POST',
            headers: {
                origin: baseUrl,
                'content-type': 'application/json',
                ...headers,
            },
            body: typeof body === 'string' ? body : JSON.stringify(body),
        });
    }

    it('rejects disabled, missing/foreign origin, non-JSON, oversized, invalid JSON fields, and unsafe paths before dispatch', async () => {
        const disabled = makeServer(worksDir, false);
        try {
            const res = await postReq(disabled.url, { requestId: REQ_1, question: 'Valid question?' });
            expect(res.status).toBe(403);
        } finally {
            disabled.stop();
        }

        const server = makeServer();
        try {
            const noOrigin = await fetchTestReader(`${server.url}/api/research/requests`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ requestId: REQ_1, question: 'Valid?' }),
            });
            expect(noOrigin.status).toBe(403);

            const foreign = await postReq(
                server.url,
                { requestId: REQ_1, question: 'Valid?' },
                { origin: 'http://evil.invalid' },
            );
            expect(foreign.status).toBe(403);

            const wrongType = await postReq(
                server.url,
                { requestId: REQ_1, question: 'Valid?' },
                { 'content-type': 'text/plain' },
            );
            expect(wrongType.status).toBe(415);
            const nearMatch = await postReq(
                server.url,
                { requestId: REQ_1, question: 'Valid?' },
                { 'content-type': 'application/jsonp' },
            );
            expect(nearMatch.status).toBe(415);

            const oversized = await postReq(
                server.url,
                JSON.stringify({ requestId: REQ_1, question: 'x'.repeat(8200) }),
            );
            expect(oversized.status).toBe(413);

            const extraKey = await postReq(server.url, { requestId: REQ_1, question: 'Valid?', fixture: true });
            expect(extraKey.status).toBe(400);

            const badUuid = await postReq(server.url, {
                requestId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'.toUpperCase(),
                question: 'Valid?',
            });
            expect(badUuid.status).toBe(400);

            expect((await postReq(server.url, { requestId: REQ_1, question: '   ' })).status).toBe(400);
            expect((await postReq(server.url, { requestId: REQ_1, question: 'line1\nline2' })).status).toBe(400);
            expect((await postReq(server.url, { requestId: REQ_1, question: 'a\u0007b' })).status).toBe(400);
            expect((await postReq(server.url, { requestId: REQ_1, question: 'é'.repeat(501) })).status).toBe(400);
        } finally {
            server.stop();
        }

        const unsafe = makeServer(join(rootDir, 'bad$(id)dir'));
        try {
            const res = await postReq(unsafe.url, { requestId: REQ_1, question: 'Valid?' });
            expect(res.status).toBe(400);
        } finally {
            unsafe.stop();
        }

        expect(launches.length).toBe(0);
    });

    it('launches once per key with file-mode vars, preserves Unicode/quotes, handles concurrent/mismatch replays, and preserves first rerun bytes', async () => {
        const server = makeServer();
        try {
            const question = 'Which "resumable" engines support 中文 & 日本語?';
            const [r1, r2] = await Promise.all([
                postReq(server.url, { requestId: REQ_1, question }),
                postReq(server.url, { requestId: REQ_1, question }),
            ]);
            const statuses = [r1.status, r2.status].sort();
            expect(statuses.includes(202)).toBe(true);
            const other = statuses.find((s) => s !== 202);
            expect(other === 200 || other === 409).toBe(true);
            expect(launches.length).toBe(1);
            expect(launches[0]?.workflow).toBe('kk-storm-research');
            expect(launches[0]?.vars.topic).toBe('');
            expect(launches[0]?.vars.maxResults).toBe('8');
            expect(launches[0]?.vars.input_file).toBe(join(researchRoot, `board-${REQ_1}`, 'question.md'));
            expect(launches[0]?.vars.work_dir).toBe(join(researchRoot, `board-${REQ_1}`, 'output'));

            const replay = await postReq(server.url, { requestId: REQ_1, question });
            expect(replay.status).toBe(200);
            expect(launches.length).toBe(1);

            const mismatch = await postReq(server.url, { requestId: REQ_1, question: 'Different question?' });
            expect(mismatch.status).toBe(409);
            expect(launches.length).toBe(1);

            const firstReportPath = join(researchRoot, `board-${REQ_1}`, 'output', 'content.md');
            mkdirSync(join(researchRoot, `board-${REQ_1}`, 'output'), { recursive: true });
            writeFileSync(firstReportPath, '# First Report\n');
            const beforeDigest = sha256(firstReportPath);

            const rerun = await postReq(server.url, { requestId: REQ_2, question });
            expect(rerun.status).toBe(202);
            expect(launches.length).toBe(2);
            expect(sha256(firstReportPath)).toBe(beforeDigest);
        } finally {
            server.stop();
        }
    });

    it('keeps a lost acknowledgement unknown across restart and never dispatches the same key twice', async () => {
        const attempt = join(researchRoot, `board-${REQ_1}`);
        const offline = join(rootDir, 'offline');
        const payload = { requestId: REQ_1, question: 'Is this run still active?' };
        launchBehavior = async (input) => {
            launches.push(input);
            renameSync(attempt, offline);
            return { runId: 'lost', status: 'launched' };
        };
        const server = makeServer();
        try {
            const response = await postReq(server.url, payload);
            expect(response.status).toBe(202);
            expect(await response.json()).toMatchObject({ status: 'unknown' });
        } finally {
            server.stop();
        }
        renameSync(offline, attempt);
        const restarted = makeServer();
        try {
            const detail = await fetchTestReader(`${restarted.url}/api/research/requests/board-${REQ_1}`);
            expect(await detail.json()).toMatchObject({ status: 'unknown' });
            expect((await postReq(restarted.url, payload)).status).toBe(409);
            expect(launches).toHaveLength(1);
        } finally {
            restarted.stop();
        }
    });

    it('recovers status across handler recreation, handles empty runId as unknown, and filters after resolution', async () => {
        launchBehavior = async (input) => {
            launches.push(input);
            return { runId: '', status: 'launched' };
        };
        const s1 = makeServer();
        try {
            const res = await postReq(s1.url, { requestId: REQ_1, question: 'Lost ack question' });
            expect(res.status).toBe(202);
            const body = (await res.json()) as { status: string };
            expect(body.status).toBe('unknown');
        } finally {
            s1.stop();
        }

        launchBehavior = async (input) => {
            launches.push(input);
            return { runId: `run-${launches.length}`, status: 'launched' };
        };
        const s2 = makeServer();
        try {
            expect((await postReq(s2.url, { requestId: REQ_2, question: 'Done with report' })).status).toBe(202);
            expect((await postReq(s2.url, { requestId: REQ_3, question: 'Done without report' })).status).toBe(202);
        } finally {
            s2.stop();
        }

        mkdirSync(join(researchRoot, `board-${REQ_2}`, 'output'), { recursive: true });
        writeFileSync(join(researchRoot, `board-${REQ_2}`, 'output', 'content.md'), '# Completed\n');

        boardRuns = {
            'run-2': { id: 'run-2', workflowName: 'kk-storm-research', status: 'done' },
            'run-3': { id: 'run-3', workflowName: 'kk-storm-research', status: 'done' },
        };

        const s3 = makeServer();
        try {
            writeFileSync(join(researchRoot, `board-${REQ_2}`, 'output/topic.json'), '{"fixture":true}');
            const replay = await postReq(s3.url, { requestId: REQ_2, question: 'Done with report' });
            expect(replay.status).toBe(200);
            expect(await replay.json()).toMatchObject({ status: 'complete', mode: 'fixture', runId: 'run-2' });
            expect(launches).toHaveLength(3);
            const completePage = (await (
                await fetchTestReader(`${s3.url}/api/research/requests?status=complete`)
            ).json()) as ResearchPage;
            expect(completePage.items.map((i) => i.id)).toEqual([`board-${REQ_2}`]);

            const incompletePage = (await (
                await fetchTestReader(`${s3.url}/api/research/requests?status=incomplete`)
            ).json()) as ResearchPage;
            expect(incompletePage.items.map((i) => i.id)).toEqual([`board-${REQ_3}`]);

            boardRuns['run-2'] = { id: 'run-2', workflowName: 'kk-collect', status: 'done' };
            const wrongWf = (await (
                await fetchTestReader(`${s3.url}/api/research/requests/board-${REQ_2}`)
            ).json()) as ResearchDetail;
            expect(wrongWf.status).toBe('unknown');

            boardRuns['run-2'] = { id: 'run-2', workflowName: 'kk-storm-research', status: 'done' };
            boardProjectPath = join(rootDir, 'other-project');
            const wrongProj = (await (
                await fetchTestReader(`${s3.url}/api/research/requests/board-${REQ_2}`)
            ).json()) as ResearchDetail;
            expect(wrongProj.status).toBe('unknown');

            boardProjectPath = rootDir;
            boardRuns['run-2'] = { id: 'run-2', workflowName: 'kk-storm-research', status: 'failed' };
            const failed = (await (
                await fetchTestReader(`${s3.url}/api/research/requests/board-${REQ_2}`)
            ).json()) as ResearchDetail;
            expect(failed.status).toBe('failed');
        } finally {
            s3.stop();
        }
    });
});
