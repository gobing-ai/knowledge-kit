/**
 * G88/0564 — the IT Content run projection (`listArticleRuns` / `projectArticleRun` /
 * `articleArtifact`) and its reader routes (task 0563 R1–R5, AC1–AC5).
 *
 * Failure list written before the code:
 * 1. a slug that is not a lowercase slug, or a slug folder that does not exist, is `notFound`
 *    naming the path — never an empty digest, never a read outside `kk-article-generate`;
 * 2. the list skips stray files (`ledger.md`) and non-slug names, reads newest first, and the title
 *    is null (never invented) when request.json has none or is malformed;
 * 3. a malformed request.json / .itc-verdict.json / check file projects `unavailable` with a
 *    diagnostic naming the file, and never blanks the rest of the digest;
 * 4. a missing step-timing.json is an empty timeline, not a throw;
 * 5. a receipt URL that is not credential-free http(s) never renders as a link;
 * 6. an artifact id outside the allowlist is refused; a draft symlinked outside the run folder is
 *    `absent`; an oversized draft is `too-large` with no text;
 * 7. the `status` block is exactly what `kk article status` prints (one shared builder);
 * 8. recipes are built server-side (the publish check carries the server's own run folder);
 * 9. the routes answer 4xx naming the parameter without echoing it, refuse query parameters and
 *    non-GET methods.
 *
 * Real temporary directories only.
 */

import { afterAll, describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ArticleArtifactDocument, ArticleRunDigest, ArticleRunSummary } from '@gobing-ai/kk-board/contracts';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';
import { articleArtifact, listArticleRuns, projectArticleRun } from '../../src/board/article';
import { MAX_PREVIEW_BYTES } from '../../src/board/collect';
import { statusSummary } from '../../src/status-progress';
import { fetchTestReader, registerTestReader } from './test-reader';

const fs = createNodeFileSystem();
const servers: ReturnType<typeof registerTestReader>[] = [];

afterAll(() => {
    for (const server of servers) server.stop();
});

function json(path: string, value: unknown): void {
    writeFileSync(path, JSON.stringify(value));
}

function project(): string {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'kk-article-')));
    mkdirSync(join(root, '.works', 'kk-article-generate'), { recursive: true });
    return root;
}

/** One settled article run: request, timing, drafts, verdict, a published window and a report. */
function seededRun(root: string, slug: string): string {
    const dir = join(root, '.works', 'kk-article-generate', slug);
    mkdirSync(join(dir, '4-publish', 'receipts'), { recursive: true });
    mkdirSync(join(dir, '5-report'), { recursive: true });
    json(join(dir, 'request.json'), { schemaVersion: 1, slug, title: `Title of ${slug}`, locale: 'zh', tags: ['ai'] });
    json(join(dir, 'schedule-receipt.json'), {
        schemaVersion: 1,
        runId: `kk-article-generate-${slug}-1`,
        status: 'done',
    });
    writeFileSync(
        join(dir, 'step-timing.json'),
        [
            JSON.stringify({ step: 'draft', startedAt: '2026-12-01T10:00:00Z', endedAt: '2026-12-01T10:05:00Z' }),
            'not json',
            JSON.stringify({ step: 'publish', startedAt: '2026-12-01T10:06:00Z', endedAt: '2026-12-01T10:07:00Z' }),
        ].join('\n'),
    );
    writeFileSync(join(dir, '3-draft-draft-article.md'), '# Draft\n');
    writeFileSync(join(dir, '3-draft-draft-article.ja.md'), '# 下書き\n');
    json(join(dir, '.itc-verdict.json'), {
        verdict: 'PASS',
        confidence: 'MEDIUM',
        rubric: 'tech-accuracy',
        score: 0.8,
        summary: 'claims check out',
    });
    const parentRunId = `kk-content-${slug}`;
    json(join(dir, '4-publish', 'bundle.json'), {
        runId: parentRunId,
        parentRunId,
        runDate: '2026-12-01',
        contentType: 'itc',
        variants: { article: {} },
    });
    writeFileSync(join(dir, '4-publish', 'run-date.txt'), '2026-12-01\n');
    const plan = JSON.stringify({
        schemaVersion: 1,
        window: 'after-generate',
        runDate: '2026-12-01',
        parentRunId,
        bundleRunId: parentRunId,
        presetName: 'itc',
        presetDigest: 'd',
        rows: ['medium-pub', 'infoq-pub'].map((id, index) => ({
            id,
            plugin: id,
            variant: 'article',
            tier: index + 1,
            window: 'after-generate',
            mode: index === 0 ? 'live' : 'draft',
            required: index === 0,
            approval: 'none',
            status: 'planned',
            payloadPath: `4-publish/payloads/${id}.json`,
            payloadDigest: 'p',
        })),
        excluded: [],
    });
    writeFileSync(join(dir, '4-publish', 'plan.after-generate.json'), plan);
    const planDigest = createHash('sha256').update(plan).digest('hex');
    const receipt = (target: string, url: string) => ({
        schemaVersion: 1,
        target,
        plugin: target,
        window: 'after-generate',
        parentRunId,
        planDigest,
        payloadDigest: 'p',
        profile: 'article',
        mode: 'live',
        status: 'succeeded',
        effect: 'confirmed',
        url,
        attemptId: 'attempt-1',
    });
    json(join(dir, '4-publish', 'receipts', 'medium-pub.json'), receipt('medium-pub', 'https://medium.com/p/1'));
    json(join(dir, '4-publish', 'receipts', 'infoq-pub.json'), receipt('infoq-pub', 'javascript:alert(1)'));
    json(join(dir, '4-publish', 'check.after-generate.json'), {
        schemaVersion: 1,
        window: 'after-generate',
        plugins: [{ plugin: 'medium-pub', ok: true }],
    });
    writeFileSync(join(dir, '5-report', 'publish-summary.md'), '# Summary\n');
    writeFileSync(join(dir, '5-report', 'Not Allowed.md'), 'skipped\n');
    return dir;
}

describe('listArticleRuns (R2, AC1)', () => {
    it('lists slug folders newest first, skipping stray files and non-slug names', async () => {
        const root = project();
        const older = seededRun(root, 'older-run');
        const newer = seededRun(root, 'newer-run');
        utimesSync(older, new Date('2026-11-01T00:00:00Z'), new Date('2026-11-01T00:00:00Z'));
        utimesSync(newer, new Date('2026-12-01T00:00:00Z'), new Date('2026-12-01T00:00:00Z'));
        writeFileSync(join(root, '.works', 'kk-article-generate', 'ledger.md'), '# ledger\n');
        mkdirSync(join(root, '.works', 'kk-article-generate', 'Bad_Name'));
        const runs: ArticleRunSummary[] = await listArticleRuns({ projectPath: root, fs });
        expect(runs.map((run) => run.slug)).toEqual(['newer-run', 'older-run']);
        expect(runs[0]).toMatchObject({
            title: 'Title of newer-run',
            runId: 'kk-article-generate-newer-run-1',
            launchStatus: 'done',
            state: 'settled',
        });
        expect(runs[0]?.updatedAt).toBe('2026-12-01T00:00:00.000Z');
    });

    it('reads a malformed request.json as no title and a missing root as no runs', async () => {
        const root = project();
        const dir = seededRun(root, 'broken-request');
        writeFileSync(join(dir, 'request.json'), '{not json');
        const runs = await listArticleRuns({ projectPath: root, fs });
        expect(runs[0]?.title).toBeNull();
        expect(await listArticleRuns({ projectPath: join(root, 'nowhere'), fs })).toEqual([]);
    });
});

describe('projectArticleRun (R2, R5, AC2–AC4)', () => {
    it('refuses a bad slug and a missing folder as notFound naming the path', async () => {
        const root = project();
        expect(await projectArticleRun({ projectPath: root, fs }, '../escape')).toMatchObject({ notFound: true });
        const missing = await projectArticleRun({ projectPath: root, fs }, 'no-such-run');
        expect(missing).toEqual({
            notFound: true,
            lookedUp: join(root, '.works', 'kk-article-generate', 'no-such-run'),
        });
    });

    it('projects the status, timeline, artifacts, verdict, windows, reports and recipes', async () => {
        const root = project();
        const dir = seededRun(root, 'a2ui-intro');
        const digest = (await projectArticleRun({ projectPath: root, fs, actionsEnabled: true }, 'a2ui-intro')) as
            | ArticleRunDigest
            | { notFound: true };
        if ('notFound' in digest) throw new Error('expected a digest');
        expect(digest.title).toBe('Title of a2ui-intro');
        expect(digest.locale).toBe('zh');
        expect(digest.runId).toBe('kk-article-generate-a2ui-intro-1');
        expect(digest.status).toEqual(await statusSummary(fs, dir, 'itc'));
        expect(digest.timeline.map((step) => [step.step, step.durationMs])).toEqual([
            ['draft', 300_000],
            ['publish', 60_000],
        ]);
        const byId = new Map(digest.artifacts.map((artifact) => [artifact.id, artifact]));
        expect(byId.get('draft')).toMatchObject({ stage: 'draft', state: 'present', path: '3-draft-draft-article.md' });
        expect(byId.get('draft-zh')?.state).toBe('absent');
        expect(byId.get('verdict')?.stage).toBe('judge');
        expect(digest.judge).toEqual({
            verdict: 'PASS',
            confidence: 'MEDIUM',
            rubric: 'tech-accuracy',
            score: 0.8,
            summary: 'claims check out',
        });
        const window = digest.windows.find((candidate) => candidate.window === 'after-generate');
        expect(window?.provenance.digestMatch).toBe(true);
        const targets = new Map(window?.targets.map((target) => [target.id, target]));
        expect(targets.get('medium-pub')).toMatchObject({ status: 'succeeded', url: 'https://medium.com/p/1' });
        expect(targets.get('infoq-pub')?.url).toBeNull();
        expect(window?.checks).toEqual([{ plugin: 'medium-pub', ok: true }]);
        expect(digest.reports).toEqual(['report.publish-summary']);
        expect(digest.actions.enabled).toBe(true);
        const check = digest.recipes.find(
            (recipe) => recipe.kind === 'article-publish-check' && recipe.params.window === 'after-generate',
        );
        expect(check?.argv).toEqual([
            'kk',
            'article',
            'publish-check',
            '--work-dir',
            dir,
            '--window',
            'after-generate',
        ]);
        expect(digest.recipes.some((recipe) => recipe.kind === 'article-generate')).toBe(true);
        expect(digest.diagnostics).toEqual([]);
    });

    it('degrades malformed files to unavailable with a diagnostic naming each file', async () => {
        const root = project();
        const dir = seededRun(root, 'half-written');
        writeFileSync(join(dir, 'request.json'), '[]');
        writeFileSync(join(dir, '.itc-verdict.json'), '{oops');
        writeFileSync(join(dir, '4-publish', 'check.after-generate.json'), '{"plugins": 3}');
        await Bun.write(join(dir, 'step-timing.json'), '');
        const digest = await projectArticleRun({ projectPath: root, fs }, 'half-written');
        if ('notFound' in digest) throw new Error('expected a digest');
        expect(digest.title).toBeNull();
        expect(digest.judge).toBeNull();
        expect(digest.timeline).toEqual([]);
        expect(digest.windows.find((window) => window.window === 'after-generate')?.checks).toBeNull();
        const messages = digest.diagnostics.map((diagnostic) => diagnostic.message).join('\n');
        expect(messages).toContain('request.json');
        expect(messages).toContain('.itc-verdict.json');
        expect(messages).toContain('4-publish/check.after-generate.json');
        // The rest of the digest still answers.
        expect(digest.runId).toBe('kk-article-generate-half-written-1');
        expect(digest.actions.enabled).toBe(false);
    });
});

describe('articleArtifact (R4, R5, AC2, AC5)', () => {
    it('serves an allowlisted draft with its sha and server-built edit recipe', async () => {
        const root = project();
        seededRun(root, 'a2ui-intro');
        const document = (await articleArtifact(
            { projectPath: root, fs, actionsEnabled: true },
            'a2ui-intro',
            'draft-ja',
        )) as ArticleArtifactDocument;
        const sha = createHash('sha256').update('# 下書き\n').digest('hex');
        expect(document).toMatchObject({ id: 'draft-ja', state: 'present', text: '# 下書き\n', sha256: sha });
        expect(document.recipe?.argv).toEqual([
            'kk',
            'article',
            'edit',
            '--slug',
            'a2ui-intro',
            '--artifact',
            'draft-ja',
            '--from-file',
            '-',
            '--base-sha',
            sha,
        ]);
        expect(document.revertRecipe).toBeNull();
        expect(document.editable).toBe(true);
        const report = (await articleArtifact(
            { projectPath: root, fs },
            'a2ui-intro',
            'report.publish-summary',
        )) as ArticleArtifactDocument;
        expect(report).toMatchObject({ path: '5-report/publish-summary.md', text: '# Summary\n', recipe: null });
    });

    it('refuses a foreign id, contains a symlinked draft and caps an oversized one', async () => {
        const root = project();
        const dir = seededRun(root, 'a2ui-intro');
        expect(await articleArtifact({ projectPath: root, fs }, 'a2ui-intro', '../request.json')).toBeNull();
        expect(await articleArtifact({ projectPath: root, fs }, 'a2ui-intro', 'report.Not Allowed')).toBeNull();
        const outside = join(root, 'secret.md');
        writeFileSync(outside, 'secret');
        symlinkSync(outside, join(dir, '3-draft-draft-article.zh.md'));
        const linked = (await articleArtifact(
            { projectPath: root, fs },
            'a2ui-intro',
            'draft-zh',
        )) as ArticleArtifactDocument;
        expect(linked).toMatchObject({ state: 'absent', text: null, sha256: null });
        writeFileSync(join(dir, '3-draft-draft-article.md'), 'x'.repeat(MAX_PREVIEW_BYTES + 1));
        const big = (await articleArtifact(
            { projectPath: root, fs },
            'a2ui-intro',
            'draft',
        )) as ArticleArtifactDocument;
        expect(big).toMatchObject({ state: 'too-large', text: null, recipe: null });
    });
});

describe('GET /api/articles* (R3, R4, AC1, AC5)', () => {
    function startReader(projectPath: string): string {
        const reader = registerTestReader({ boardOrigin: 'http://127.0.0.1:4340', projectPath });
        servers.push(reader);
        return reader.url;
    }

    it('answers the list, the digest and an artifact', async () => {
        const root = project();
        seededRun(root, 'a2ui-intro');
        const url = startReader(root);
        const list = await fetchTestReader(`${url}/api/articles`);
        expect(list.status).toBe(200);
        expect(((await list.json()) as ArticleRunSummary[]).map((run) => run.slug)).toEqual(['a2ui-intro']);
        const detail = await fetchTestReader(`${url}/api/articles/a2ui-intro`);
        expect(detail.status).toBe(200);
        expect(((await detail.json()) as ArticleRunDigest).slug).toBe('a2ui-intro');
        const artifact = await fetchTestReader(`${url}/api/articles/a2ui-intro/artifacts/draft`);
        expect(artifact.status).toBe(200);
        expect(((await artifact.json()) as ArticleArtifactDocument).text).toBe('# Draft\n');
    });

    it('refuses bad values with 4xx naming the parameter, never echoing it', async () => {
        const root = project();
        seededRun(root, 'a2ui-intro');
        const url = startReader(root);
        const badSlug = await fetchTestReader(`${url}/api/articles/EVIL%2E%2E`);
        expect(badSlug.status).toBe(400);
        const badSlugBody = (await badSlug.json()) as { code: string; message: string };
        expect(badSlugBody.code).toBe('board.article.slug.invalid');
        expect(badSlugBody.message).not.toContain('EVIL');
        const missing = await fetchTestReader(`${url}/api/articles/no-such-run`);
        expect(missing.status).toBe(404);
        expect(((await missing.json()) as { code: string }).code).toBe('board.article.not-found');
        const foreign = await fetchTestReader(`${url}/api/articles/a2ui-intro/artifacts/PWNED`);
        expect(foreign.status).toBe(400);
        const foreignBody = (await foreign.json()) as { code: string; message: string };
        expect(foreignBody.code).toBe('board.article.artifact.unknown');
        expect(foreignBody.message).not.toContain('PWNED');
        expect((await fetchTestReader(`${url}/api/articles?x=1`)).status).toBe(400);
        expect((await fetchTestReader(`${url}/api/articles/a2ui-intro?x=1`)).status).toBe(400);
        expect((await fetchTestReader(`${url}/api/articles/a2ui-intro`, { method: 'DELETE' })).status).toBe(405);
    });
});
