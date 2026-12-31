import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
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
