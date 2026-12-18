import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';
import { createDeskBoardHandler, type DeskBoardOptions } from '../../src/board/desk';
import {
    ALLOWED_ARTIFACT_EXTENSIONS,
    classifyRetrySafety,
    DeskRunInspectorError,
    inspectDeskRun,
    listDeskRuns,
    MAX_ARTIFACT_BYTES,
    type RunInspectorDeps,
    readRunArtifact,
} from '../../src/desk/run-inspector';
import { DeskRunRetrySchema } from '../../src/desk/schemas';
import { cleanupEnv, type DeskEnv, openEnv } from './helpers';

const fs = createNodeFileSystem();
const ORIGIN = 'http://127.0.0.1:4319';

afterAll(async () => {
    await cleanupEnv();
});

function write(path: string, content: string): void {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
}

function writeJson(path: string, value: unknown): void {
    write(path, `${JSON.stringify(value)}\n`);
}

function timingLine(step: string, startedAt: string, endedAt?: string, exitCode?: number): string {
    return JSON.stringify({
        step,
        startedAt,
        ...(endedAt === undefined ? {} : { endedAt }),
        ...(exitCode === undefined ? {} : { exitCode }),
    });
}

/** One schema-valid publish receipt, failed/effect:none by default. */
function receipt(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        schemaVersion: 1,
        parentRunId: 'run-publish-1',
        planDigest: 'sha256:plan',
        plugin: 'xhs',
        profile: 'default',
        mode: 'live',
        attemptId: 'attempt-1',
        status: 'failed',
        effect: 'none',
        ...overrides,
    };
}

interface Fixture extends DeskEnv {
    deps: RunInspectorDeps;
    ideasRoot: string;
}

async function setup(): Promise<Fixture> {
    const env = await openEnv();
    return {
        ...env,
        ideasRoot: join(env.projectPath, 'ideas'),
        deps: { fs, store: env.store, worksDir: env.worksDir, projectPath: env.projectPath },
    };
}

async function inspectorError(promise: Promise<unknown>): Promise<DeskRunInspectorError> {
    try {
        await promise;
    } catch (error) {
        if (error instanceof DeskRunInspectorError) return error;
        throw error;
    }
    throw new Error('expected a DeskRunInspectorError');
}

/** Create a publish production for an item and point it at a run id; returns the article dir. */
async function publishRun(
    f: Fixture,
    runId: string,
    options: { slug?: string; workDir?: string | null; outputJson?: string } = {},
): Promise<string> {
    const slug = options.slug ?? `slug-${runId}`;
    const item = await f.store.createItem({ title: `Item ${slug}`, slug });
    const articleDir = join(f.worksDir, 'kk-desk', 'articles', slug);
    mkdirSync(articleDir, { recursive: true });
    const production = await f.store.createProduction(item.id, 'publish');
    await f.store.setProductionRunId(production.id, runId);
    if (options.outputJson !== undefined) {
        await f.store.completeProduction(production.id, options.outputJson);
    } else if (options.workDir !== null) {
        await f.store.completeProduction(
            production.id,
            JSON.stringify({ runId, workDir: options.workDir ?? articleDir }),
        );
    }
    return articleDir;
}

describe('run inspector service — indexing', () => {
    it('indexes generation, publish and fetch runs and applies every filter', async () => {
        const f = await setup();
        const publish = await f.store.createItem({ title: 'Launch', slug: 'launch' });
        const articleDir = join(f.worksDir, 'kk-desk', 'articles', 'launch');
        writeJson(join(articleDir, '4-publish', 'bundle.json'), { id: 'bundle' });
        write(join(articleDir, 'step-timing.json'), `${timingLine('publish', '2026-12-17T10:00:00.000Z')}\n`);
        const publishProduction = await f.store.createProduction(publish.id, 'publish');
        await f.store.setProductionRunId(publishProduction.id, 'run-publish-1');
        await f.store.completeProduction(publishProduction.id, JSON.stringify({ workDir: articleDir }));

        const song = await f.store.createItem({ title: 'Song', slug: 'song' });
        write(
            join(f.worksDir, 'kk-desk', 'articles', 'song', 'step-timing.json'),
            `${timingLine('mix', '2026-12-17T11:00:00.000Z')}\n`,
        );
        const songProduction = await f.store.createProduction(song.id, 'generate', 'song');
        await f.store.setProductionRunId(songProduction.id, 'run-gen-1');

        writeJson(join(f.worksDir, 'kk-desk', 'readback-runs', 'fetch-1', 'run.json'), {
            runId: 'fetch-1',
            status: 'failed',
            startedAt: '2026-12-17T12:00:00.000Z',
            itemTitle: 'Fetch one',
            platforms: ['xhs'],
        });

        const runs = await listDeskRuns(f.deps);
        expect(runs).toHaveLength(3);
        const byId = new Map(runs.map((run) => [run.runId, run]));
        expect(byId.get('run-publish-1')).toMatchObject({
            category: 'publish',
            workflow: 'kk-publish',
            status: 'succeeded',
            itemId: publish.id,
            itemTitle: 'Launch',
            workDir: articleDir,
        });
        expect(byId.get('run-gen-1')).toMatchObject({
            category: 'generation',
            workflow: 'kk-desk-generate',
            status: 'running',
            itemId: song.id,
            workDir: join(f.worksDir, 'kk-desk', 'articles', 'song'),
        });
        expect(byId.get('fetch-1')).toMatchObject({
            category: 'fetch',
            workflow: 'kk-bot-readback',
            status: 'failed',
            itemTitle: 'Fetch one',
            platforms: ['xhs'],
        });

        expect((await listDeskRuns(f.deps, { category: 'publish' })).map((run) => run.runId)).toEqual([
            'run-publish-1',
        ]);
        expect((await listDeskRuns(f.deps, { status: 'failed' })).map((run) => run.runId)).toEqual(['fetch-1']);
        expect((await listDeskRuns(f.deps, { itemId: publish.id })).map((run) => run.runId)).toEqual(['run-publish-1']);
        expect(await listDeskRuns(f.deps, { limit: 1 })).toHaveLength(1);
        expect(await listDeskRuns(f.deps, { limit: 0 })).toHaveLength(1);
    });

    it('merges matching Spur run states and fills a workDir from .spur/run/<runId>', async () => {
        const f = await setup();
        const stateDir = join(f.projectPath, '.spur', 'memory', 'runs');
        writeJson(join(stateDir, 'spur-pub.state.json'), {
            runId: 'spur-pub',
            workflowName: 'kk-publish',
            status: 'done',
            startedAt: '2026-12-17T09:00:00.000Z',
            updatedAt: '2026-12-17T09:01:00.000Z',
            finalizedAt: '2026-12-17T09:01:00.000Z',
        });
        write(join(f.projectPath, '.spur', 'run', 'spur-pub', 'notes.txt'), 'hello');
        writeJson(join(stateDir, 'spur-gen.state.json'), {
            runId: 'spur-gen',
            workflowName: 'kk-music',
            status: 'paused',
        });
        writeJson(join(stateDir, 'task.state.json'), {
            runId: 'task',
            workflowName: 'task-pipeline',
            status: 'paused',
        });
        write(join(stateDir, 'ignore.md'), 'not a state file');

        const runs = await listDeskRuns(f.deps);
        expect(runs.map((run) => run.runId)).toEqual(['spur-pub', 'spur-gen']);
        const pub = runs.find((run) => run.runId === 'spur-pub');
        expect(pub).toMatchObject({
            category: 'publish',
            workflow: 'kk-publish',
            status: 'succeeded',
            workDir: join(f.projectPath, '.spur', 'run', 'spur-pub'),
            durationMs: 60_000,
        });
        const gen = runs.find((run) => run.runId === 'spur-gen');
        expect(gen).toMatchObject({ category: 'generation', workflow: 'kk-music', status: 'paused' });
        expect(gen?.workDir).toBeUndefined();

        // An existing production row is enriched by its Spur state instead of duplicated.
        const item = await f.store.createItem({ title: 'Music', slug: 'music' });
        const production = await f.store.createProduction(item.id, 'generate', 'song');
        await f.store.setProductionRunId(production.id, 'spur-gen');
        const enriched = (await listDeskRuns(f.deps)).find((run) => run.runId === 'spur-gen');
        expect(enriched).toMatchObject({ itemId: item.id, status: 'paused', workflow: 'kk-desk-generate' });
    });

    it('yields zero fetch runs when readback-runs does not exist and skips non-directories', async () => {
        const f = await setup();
        expect(await listDeskRuns(f.deps)).toEqual([]);
        const readbackDir = join(f.worksDir, 'kk-desk', 'readback-runs');
        write(join(readbackDir, 'stray.txt'), 'not a run dir');
        mkdirSync(join(readbackDir, 'fetch-bare'), { recursive: true });
        const runs = await listDeskRuns(f.deps);
        expect(runs).toHaveLength(1);
        expect(runs[0]).toMatchObject({
            runId: 'fetch-bare',
            category: 'fetch',
            workflow: 'kk-bot-readback',
            status: 'running',
            workDir: join(readbackDir, 'fetch-bare'),
        });
    });
});

describe('run inspector service — inspection', () => {
    it('builds the publish waterfall from step-timing and receipts with availability and diagnostics', async () => {
        const f = await setup();
        const articleDir = await publishRun(f, 'run-publish-1', { slug: 'launch' });
        write(
            join(articleDir, 'step-timing.json'),
            `${timingLine('publish', '2026-12-17T10:00:00.000Z', '2026-12-17T10:00:05.000Z')}\n`,
        );
        write(join(articleDir, 'brief.yaml'), 'title: Launch\n');
        write(join(articleDir, 'run.log'), 'log line\n');
        write(join(articleDir, 'notes.txt'), 'note\n');
        write(join(articleDir, '4-publish', 'bundle.json'), '{"id":"bundle"}');
        writeJson(join(articleDir, '4-publish', 'publish-plan.json'), { plan: true });
        writeJson(
            join(articleDir, '4-publish', 'receipts', 'xhs.json'),
            receipt({
                status: 'failed',
                effect: 'none',
                error: 'timeout',
                durationMs: 1200,
                startedAt: '2026-12-17T10:00:01.000Z',
                finishedAt: '2026-12-17T10:00:02.200Z',
            }),
        );
        writeJson(
            join(articleDir, '4-publish', 'receipts', 'wx.json'),
            receipt({ plugin: 'wechatmp', status: 'succeeded', effect: 'confirmed', url: 'https://e.test/1' }),
        );
        write(join(articleDir, '.env'), 'SECRET=1');

        const detail = await inspectDeskRun(f.deps, 'run-publish-1');
        expect(detail.workDir).toBe(articleDir);
        expect(detail.run).toMatchObject({ runId: 'run-publish-1', status: 'failed', failedStep: 'publish:xhs' });
        expect(detail.timeline.map((step) => [step.id, step.status])).toEqual([
            ['publish', 'succeeded'],
            ['publish:wx', 'succeeded'],
            ['publish:xhs', 'failed'],
        ]);
        const failed = detail.timeline.find((step) => step.id === 'publish:xhs');
        expect(failed).toMatchObject({
            error: 'timeout',
            durationMs: 1200,
            startedAt: '2026-12-17T10:00:01.000Z',
            finishedAt: '2026-12-17T10:00:02.200Z',
            artifacts: ['4-publish/receipts/xhs.json'],
        });
        const timingStep = detail.timeline.find((step) => step.id === 'publish');
        expect(timingStep?.durationMs).toBe(5000);
        expect(timingStep?.artifacts).toContain('4-publish/bundle.json');

        const artifacts = new Map(detail.artifacts.map((entry) => [entry.path, entry]));
        expect(artifacts.get('4-publish/bundle.json')).toMatchObject({
            kind: 'json',
            availability: 'available',
            stepId: 'publish',
        });
        expect(artifacts.get('brief.yaml')).toMatchObject({ kind: 'yaml', availability: 'available' });
        expect(artifacts.get('run.log')).toMatchObject({ kind: 'log', availability: 'available' });
        expect(artifacts.get('notes.txt')).toMatchObject({ kind: 'text', availability: 'available' });
        expect(artifacts.get('4-publish/receipts/xhs.json')).toMatchObject({ stepId: 'publish:xhs' });
        expect(artifacts.has('.env')).toBe(false);

        const codes = detail.diagnostics.map((diagnostic) => diagnostic.code);
        expect(codes).toContain('desk.retry.available');
        expect(detail.diagnostics.find((d) => d.stepId === 'publish:xhs')).toMatchObject({
            severity: 'info',
            message: expect.stringContaining('safe to retry'),
        });
        expect(detail.retry).toMatchObject({ safe: true, category: 'publish' });
    });

    it('marks a missing publish bundle and missing step-timing explicitly and never synthesizes them', async () => {
        const f = await setup();
        const articleDir = await publishRun(f, 'run-publish-empty', { slug: 'empty' });
        writeJson(
            join(articleDir, '4-publish', 'receipts', 'wx.json'),
            receipt({ status: 'succeeded', effect: 'confirmed' }),
        );
        const detail = await inspectDeskRun(f.deps, 'run-publish-empty');
        const artifacts = new Map(detail.artifacts.map((entry) => [entry.path, entry]));
        expect(artifacts.get('4-publish/bundle.json')).toMatchObject({ availability: 'missing', stepId: 'publish' });
        expect(artifacts.get('step-timing.json')).toMatchObject({ availability: 'missing', kind: 'json' });
        const missing = detail.diagnostics.filter((diagnostic) => diagnostic.code === 'desk.run.artifact_missing');
        expect(missing.map((diagnostic) => diagnostic.message).join('\n')).toContain('4-publish/bundle.json');
        expect(detail.timeline.map((step) => [step.id, step.status])).toEqual([['publish:wx', 'succeeded']]);
        expect(detail.run.status).toBe('succeeded');
        expect(detail.retry).toMatchObject({ safe: false, code: 'desk.retry.unsafe' });
    });

    it('synthesizes the publish step from artifacts alone and marks it failed when a receipt failed', async () => {
        const f = await setup();
        const okDir = await publishRun(f, 'run-bundle-only', { slug: 'bundle-only' });
        writeJson(join(okDir, '4-publish', 'bundle.json'), { id: 'bundle' });
        const okDetail = await inspectDeskRun(f.deps, 'run-bundle-only');
        expect(okDetail.timeline.map((step) => [step.id, step.status])).toEqual([['publish', 'succeeded']]);

        const badDir = await publishRun(f, 'run-bundle-failed', { slug: 'bundle-failed' });
        writeJson(join(badDir, '4-publish', 'bundle.json'), { id: 'bundle' });
        writeJson(join(badDir, '4-publish', 'receipts', 'xhs.json'), receipt({ status: 'failed', effect: 'none' }));
        const badDetail = await inspectDeskRun(f.deps, 'run-bundle-failed');
        expect(badDetail.timeline.map((step) => [step.id, step.status])).toEqual([
            ['publish:xhs', 'failed'],
            ['publish', 'failed'],
        ]);
    });

    it('derives a failed generation run from a non-zero step exit code', async () => {
        const f = await setup();
        const item = await f.store.createItem({ title: 'Song', slug: 'song' });
        const articleDir = join(f.worksDir, 'kk-desk', 'articles', 'song');
        write(
            join(articleDir, 'step-timing.json'),
            [
                timingLine('render', '2026-12-17T11:00:00.000Z', '2026-12-17T11:00:02.000Z', 1),
                timingLine('mix', '2026-12-17T11:00:02.000Z'),
                'not json',
                '',
                '{"nope":1}',
            ].join('\n'),
        );
        const production = await f.store.createProduction(item.id, 'generate', 'song');
        await f.store.setProductionRunId(production.id, 'run-gen-1');

        const detail = await inspectDeskRun(f.deps, 'run-gen-1');
        expect(detail.run).toMatchObject({ category: 'generation', status: 'failed', failedStep: 'render' });
        expect(detail.timeline.map((step) => [step.id, step.status])).toEqual([
            ['render', 'failed'],
            ['mix', 'running'],
        ]);
        expect(detail.timeline[0]).toMatchObject({ error: 'exit code 1', durationMs: 2000 });
        expect(detail.diagnostics.map((diagnostic) => diagnostic.code)).toContain('desk.step.failed');
        expect(detail.retry).toMatchObject({ safe: false, code: 'desk.retry.use_resume' });
    });

    it('inspects fetch runs from run.json and step-timing with profile and failure diagnostics', async () => {
        const f = await setup();
        const readbackDir = join(f.worksDir, 'kk-desk', 'readback-runs');
        writeJson(join(readbackDir, 'fetch-bot', 'run.json'), {
            runId: 'fetch-bot',
            status: 'failed',
            failedStep: 'readback',
            startedAt: '2026-12-17T12:00:00.000Z',
            finishedAt: '2026-12-17T12:00:03.000Z',
            error: 'bot profile expired',
        });
        write(
            join(readbackDir, 'fetch-bot', 'step-timing.json'),
            `${timingLine('readback', '2026-12-17T12:00:00.000Z', '2026-12-17T12:00:03.000Z')}\n`,
        );
        writeJson(join(readbackDir, 'fetch-net', 'run.json'), { status: 'failed', error: 'HTTP 502 from site' });
        write(join(readbackDir, 'fetch-bad', 'run.json'), '{not json');

        const bot = await inspectDeskRun(f.deps, 'fetch-bot');
        expect(bot.run).toMatchObject({ status: 'failed', failedStep: 'readback', durationMs: 3000 });
        expect(bot.timeline.map((step) => [step.id, step.status])).toEqual([['readback', 'failed']]);
        expect(bot.diagnostics.map((diagnostic) => diagnostic.code)).toContain('desk.fetch.bot_profile');
        expect(bot.retry).toMatchObject({ safe: true, category: 'fetch', targets: [] });

        const net = await inspectDeskRun(f.deps, 'fetch-net');
        expect(net.diagnostics.map((diagnostic) => diagnostic.code)).toContain('desk.fetch.failed');
        expect(net.artifacts.map((entry) => [entry.path, entry.availability])).toEqual([
            ['run.json', 'available'],
            ['step-timing.json', 'missing'],
        ]);

        const bad = await inspectDeskRun(f.deps, 'fetch-bad');
        expect(bad.run.status).toBe('running');
        expect(bad.artifacts.map((entry) => [entry.path, entry.availability])).toEqual([
            ['run.json', 'available'],
            ['step-timing.json', 'missing'],
        ]);
    });

    it('flags a kk-video-generate run without brief.yaml until the brief is written', async () => {
        const f = await setup();
        writeJson(join(f.projectPath, '.spur', 'memory', 'runs', 'video-1.state.json'), {
            runId: 'video-1',
            workflowName: 'kk-video-generate',
            status: 'failed',
            startedAt: '2026-12-17T08:00:00.000Z',
            updatedAt: '2026-12-17T08:05:00.000Z',
        });
        const runDir = join(f.projectPath, '.spur', 'run', 'video-1');
        mkdirSync(runDir, { recursive: true });

        const before = await inspectDeskRun(f.deps, 'video-1');
        expect(before.workDir).toBe(runDir);
        expect(before.diagnostics.map((diagnostic) => diagnostic.code)).toContain('desk.run.brief_missing');

        write(join(runDir, 'brief.yaml'), 'title: video\n');
        const after = await inspectDeskRun(f.deps, 'video-1');
        expect(after.diagnostics.map((diagnostic) => diagnostic.code)).not.toContain('desk.run.brief_missing');
        expect(after.artifacts.find((entry) => entry.path === 'brief.yaml')?.availability).toBe('available');
    });

    it('answers 404 for an unknown run and 403 for a workDir outside the allowlisted roots', async () => {
        const f = await setup();
        const unknown = await inspectorError(inspectDeskRun(f.deps, 'missing-run'));
        expect([unknown.code, unknown.status]).toEqual(['desk.run.unknown', 404]);

        const outside = join(f.projectPath, 'elsewhere');
        mkdirSync(outside, { recursive: true });
        const item = await f.store.createItem({ title: 'Escape', slug: 'escape' });
        const production = await f.store.createProduction(item.id, 'publish');
        await f.store.setProductionRunId(production.id, 'run-outside');
        await f.store.completeProduction(production.id, JSON.stringify({ workDir: outside }));

        const refusal = await inspectorError(inspectDeskRun(f.deps, 'run-outside'));
        expect([refusal.code, refusal.status]).toEqual(['desk.artifact.outside_root', 403]);
        expect(await classifyRetrySafety(f.deps, 'run-outside')).toMatchObject({
            safe: false,
            code: 'desk.artifact.outside_root',
        });
        const read = await inspectorError(readRunArtifact(f.deps, 'run-outside', 'bundle.json'));
        expect([read.code, read.status]).toEqual(['desk.artifact.outside_root', 403]);
    });

    it('inspects a run with no recorded workDir and handles malformed production output', async () => {
        const f = await setup();
        const item = await f.store.createItem({ title: 'Nowhere', slug: 'nowhere' });
        const production = await f.store.createProduction(item.id, 'publish');
        await f.store.setProductionRunId(production.id, 'run-nodir');
        await f.store.completeProduction(production.id, '{not json');
        const detail = await inspectDeskRun(f.deps, 'run-nodir');
        expect(detail.workDir).toBeUndefined();
        expect(detail.timeline).toEqual([]);
        expect(detail.artifacts).toEqual([]);
        expect(await classifyRetrySafety(f.deps, 'run-nodir')).toMatchObject({
            safe: false,
            code: 'desk.retry.unsafe',
            reason: expect.stringContaining('no recorded work directory'),
        });
        const read = await inspectorError(readRunArtifact(f.deps, 'run-nodir', 'bundle.json'));
        expect([read.code, read.status]).toEqual(['desk.artifact.outside_root', 403]);
    });

    it('uses an injected async realpath seam for jail checks', async () => {
        const f = await setup();
        const articleDir = await publishRun(f, 'run-seam', { slug: 'seam' });
        write(join(articleDir, '4-publish', 'bundle.json'), '{"id":"bundle"}');
        const calls: string[] = [];
        const deps: RunInspectorDeps = {
            ...f.deps,
            realpath: async (path: string) => {
                calls.push(path);
                return fs.realPath === undefined ? path : fs.realPath(path);
            },
        };
        const content = await readRunArtifact(deps, 'run-seam', '4-publish/bundle.json');
        expect(content.parsedJson).toEqual({ id: 'bundle' });
        expect(calls.length).toBeGreaterThan(0);
    });
});

describe('run inspector service — artifact reading', () => {
    it('reads an available JSON artifact with parsedJson and reports a missing one explicitly', async () => {
        const f = await setup();
        const articleDir = await publishRun(f, 'run-read', { slug: 'read' });
        write(join(articleDir, '4-publish', 'bundle.json'), '{"id":"bundle"}');
        write(join(articleDir, 'notes.md'), '# notes\n');
        write(join(articleDir, 'broken.json'), '{oops');

        const bundle = await readRunArtifact(f.deps, 'run-read', '4-publish/bundle.json');
        expect(bundle).toMatchObject({
            path: '4-publish/bundle.json',
            availability: 'available',
            truncated: false,
            parsedJson: { id: 'bundle' },
            content: '{"id":"bundle"}',
        });
        expect(bundle.sizeBytes).toBe('{"id":"bundle"}'.length);

        const missing = await readRunArtifact(f.deps, 'run-read', '4-publish/plan.json');
        expect(missing).toEqual({
            path: '4-publish/plan.json',
            availability: 'missing',
            sizeBytes: 0,
            truncated: false,
        });

        const broken = await readRunArtifact(f.deps, 'run-read', 'broken.json');
        expect(broken.availability).toBe('available');
        expect(broken.parsedJson).toBeUndefined();
        expect(broken.content).toBe('{oops');

        const markdown = await readRunArtifact(f.deps, 'run-read', 'notes.md');
        expect(markdown.parsedJson).toBeUndefined();
        expect(markdown.content).toBe('# notes\n');
    });

    it('refuses traversal, absolute paths and NUL bytes with 400 invalid_path', async () => {
        const f = await setup();
        await publishRun(f, 'run-paths', { slug: 'paths' });
        for (const bad of [
            '',
            '../secret.json',
            '4-publish/../../x.json',
            '/etc/passwd.json',
            'a\\b.json',
            'a//b.json',
            './b.json',
        ]) {
            const error = await inspectorError(readRunArtifact(f.deps, 'run-paths', bad));
            expect([error.code, error.status]).toEqual(['desk.artifact.invalid_path', 400]);
        }
        const nul = await inspectorError(readRunArtifact(f.deps, 'run-paths', 'notes\u0000.json'));
        expect([nul.code, nul.status]).toEqual(['desk.artifact.invalid_path', 400]);
    });

    it('refuses disallowed extensions such as .env and .db with 403 forbidden', async () => {
        const f = await setup();
        const articleDir = await publishRun(f, 'run-ext', { slug: 'ext' });
        write(join(articleDir, '.env'), 'SECRET=1');
        write(join(articleDir, 'kk.db'), 'sqlite');
        for (const bad of ['.env', 'kk.db', 'image.png']) {
            const error = await inspectorError(readRunArtifact(f.deps, 'run-ext', bad));
            expect([error.code, error.status]).toEqual(['desk.artifact.forbidden', 403]);
        }
        expect([...ALLOWED_ARTIFACT_EXTENSIONS].sort()).toEqual([
            '.json',
            '.log',
            '.md',
            '.txt',
            '.vtt',
            '.yaml',
            '.yml',
        ]);
    });

    it('refuses a symlink escaping the run directory with 403 outside_root and hides it from listings', async () => {
        const f = await setup();
        const articleDir = await publishRun(f, 'run-link', { slug: 'link' });
        const secret = join(f.projectPath, 'secret.txt');
        write(secret, 'top secret');
        symlinkSync(secret, join(articleDir, 'escape.txt'));

        const error = await inspectorError(readRunArtifact(f.deps, 'run-link', 'escape.txt'));
        expect([error.code, error.status]).toEqual(['desk.artifact.outside_root', 403]);

        const detail = await inspectDeskRun(f.deps, 'run-link');
        expect(detail.artifacts.some((entry) => entry.path === 'escape.txt')).toBe(false);
    });

    it('truncates a file over 256 KB without parsing JSON and keeps the byte cap', async () => {
        const f = await setup();
        const articleDir = await publishRun(f, 'run-big', { slug: 'big' });
        const large = JSON.stringify({ data: 'x'.repeat(MAX_ARTIFACT_BYTES + 10_000) });
        write(join(articleDir, 'big.json'), large);

        const content = await readRunArtifact(f.deps, 'run-big', 'big.json');
        expect(content.availability).toBe('available');
        expect(content.truncated).toBe(true);
        expect(content.sizeBytes).toBeGreaterThan(MAX_ARTIFACT_BYTES);
        expect(content.parsedJson).toBeUndefined();
        expect(content.content).toBeDefined();
        expect(Buffer.byteLength(content.content ?? '', 'utf8')).toBeLessThanOrEqual(MAX_ARTIFACT_BYTES);
        expect(large.startsWith(content.content ?? '')).toBe(true);
    });

    it('bounds the read itself when an artifact exceeds the cap', async () => {
        const f = await setup();
        const articleDir = await publishRun(f, 'run-cap', { slug: 'cap' });
        const large = 'y'.repeat(MAX_ARTIFACT_BYTES + 5_000);
        write(join(articleDir, 'big.log'), large);
        const seen: number[] = [];
        const deps = {
            ...f.deps,
            // The whole-file reader must never be reached for an oversized artifact.
            fs: {
                ...f.deps.fs,
                readFile: () => {
                    throw new Error('readFile must not be called for an oversized artifact');
                },
            },
            readPrefix: async (_path: string, maxBytes: number) => {
                seen.push(maxBytes);
                return new TextEncoder().encode(large).subarray(0, maxBytes);
            },
        };

        const content = await readRunArtifact(deps, 'run-cap', 'big.log');
        expect(seen).toEqual([MAX_ARTIFACT_BYTES]);
        expect(content.truncated).toBe(true);
        expect(content.sizeBytes).toBe(large.length);
        expect(content.content?.length).toBe(MAX_ARTIFACT_BYTES);
    });

    it('reads an oversized artifact from disk through the default bounded reader', async () => {
        const f = await setup();
        const articleDir = await publishRun(f, 'run-cap-disk', { slug: 'capdisk' });
        write(join(articleDir, 'big.log'), 'z'.repeat(MAX_ARTIFACT_BYTES + 1_000));

        const content = await readRunArtifact(f.deps, 'run-cap-disk', 'big.log');
        expect(content.truncated).toBe(true);
        expect(content.content?.length).toBe(MAX_ARTIFACT_BYTES);
    });

    it('answers 404 for an unknown run', async () => {
        const f = await setup();
        const error = await inspectorError(readRunArtifact(f.deps, 'missing-run', 'notes.md'));
        expect([error.code, error.status]).toEqual(['desk.run.unknown', 404]);
    });
});

describe('run inspector service — retry safety', () => {
    it('allows retry only for failed receipts with effect none and refuses unknown/confirmed/invalid', async () => {
        const f = await setup();
        const articleDir = await publishRun(f, 'run-retry', { slug: 'retry' });
        const receipts = join(articleDir, '4-publish', 'receipts');
        writeJson(join(receipts, 'xhs.json'), receipt({ status: 'failed', effect: 'none' }));
        writeJson(join(receipts, 'wx.json'), receipt({ plugin: 'wechatmp', status: 'succeeded', effect: 'confirmed' }));
        writeJson(join(receipts, 'tt.json'), receipt({ plugin: 'tiktok', status: 'failed', effect: 'unknown' }));
        writeJson(join(receipts, 'keyed.json'), receipt({ status: 'failed', effect: 'none', target: 'keyed-main' }));
        write(join(receipts, 'bad.json'), '{not json');

        const all = await classifyRetrySafety(f.deps, 'run-retry');
        expect(all).toMatchObject({ safe: true, category: 'publish', workDir: articleDir });
        if (all.safe) {
            expect(all.targets.map((target) => target.target)).toEqual(['keyed', 'xhs']);
            expect(all.targets[0]).toMatchObject({ receiptPath: '4-publish/receipts/keyed.json', mode: 'live' });
        }

        expect(await classifyRetrySafety(f.deps, 'run-retry', 'xhs')).toMatchObject({ safe: true });
        const keyed = await classifyRetrySafety(f.deps, 'run-retry', 'keyed-main');
        expect(keyed).toMatchObject({ safe: true });
        if (keyed.safe) expect(keyed.targets.map((target) => target.target)).toEqual(['keyed']);

        for (const [target, fragment] of [
            ['wx', 'status=succeeded effect=confirmed'],
            ['tt', 'status=failed effect=unknown'],
            ['bad', 'receipt is not schema-valid'],
            ['nope', "No publish receipt matches target 'nope'"],
        ] as const) {
            const verdict = await classifyRetrySafety(f.deps, 'run-retry', target);
            expect(verdict).toMatchObject({ safe: false, code: 'desk.retry.unsafe' });
            if (!verdict.safe) expect(verdict.reason).toContain(fragment);
        }

        const unknownRun = await classifyRetrySafety(f.deps, 'missing-run');
        expect(unknownRun).toMatchObject({ safe: false, code: 'desk.run.unknown' });
    });

    it('refuses a publish run with no retryable receipt and generation runs with use_resume', async () => {
        const f = await setup();
        const articleDir = await publishRun(f, 'run-none', { slug: 'none' });
        writeJson(
            join(articleDir, '4-publish', 'receipts', 'wx.json'),
            receipt({ plugin: 'wechatmp', status: 'succeeded', effect: 'confirmed' }),
        );
        expect(await classifyRetrySafety(f.deps, 'run-none')).toMatchObject({
            safe: false,
            code: 'desk.retry.unsafe',
            reason: expect.stringContaining('No publish receipt'),
        });

        const item = await f.store.createItem({ title: 'Gen', slug: 'gen' });
        const production = await f.store.createProduction(item.id, 'generate');
        await f.store.setProductionRunId(production.id, 'run-gen-only');
        expect(await classifyRetrySafety(f.deps, 'run-gen-only')).toMatchObject({
            safe: false,
            code: 'desk.retry.use_resume',
        });
    });
});

describe('desk board routes — run inspector', () => {
    function harness(env: Fixture, options: Partial<DeskBoardOptions> = {}) {
        return createDeskBoardHandler({
            projectPath: env.projectPath,
            worksDir: env.worksDir,
            configPath: env.configPath,
            ideasRoot: env.ideasRoot,
            boardOrigin: ORIGIN,
            allowActions: true,
            fs,
            openStore: async () => env.store,
            ...options,
        });
    }

    function get(path: string, headers: Record<string, string> = {}): Request {
        return new Request(`${ORIGIN}${path}`, { method: 'GET', headers: { origin: ORIGIN, ...headers } });
    }

    function post(path: string, body: unknown, headers: Record<string, string> = {}): Request {
        return new Request(`${ORIGIN}${path}`, {
            method: 'POST',
            headers: { origin: ORIGIN, 'x-kk-action': '1', 'content-type': 'application/json', ...headers },
            body: JSON.stringify(body),
        });
    }

    async function jsonBody<T>(response: Response | null): Promise<T> {
        if (response === null) throw new Error('handler answered no response');
        return (await response.json()) as T;
    }

    it('serves GET /api/desk/runs with filters and rejects out-of-domain query values', async () => {
        const f = await setup();
        const articleDir = await publishRun(f, 'run-listed', { slug: 'listed' });
        writeJson(join(articleDir, '4-publish', 'bundle.json'), { id: 'bundle' });
        const handler = harness(f);

        const listed = await handler.handleRequest(get('/api/desk/runs'));
        expect(listed?.status).toBe(200);
        const runs = await jsonBody<{ runs: { runId: string; category: string }[] }>(listed);
        expect(runs.runs.map((run) => run.runId)).toEqual(['run-listed']);

        const filtered = await handler.handleRequest(get('/api/desk/runs?category=publish&status=succeeded&limit=5'));
        expect(filtered?.status).toBe(200);
        expect((await jsonBody<{ runs: unknown[] }>(filtered)).runs).toHaveLength(1);
        const byItem = await handler.handleRequest(get(`/api/desk/runs?itemId=${encodeURIComponent('x')}`));
        expect((await jsonBody<{ runs: unknown[] }>(byItem)).runs).toEqual([]);

        for (const query of ['category=bogus', 'status=bogus', 'limit=0', 'limit=101', 'limit=abc']) {
            const bad = await handler.handleRequest(get(`/api/desk/runs?${query}`));
            expect(bad?.status).toBe(400);
            expect((await jsonBody<{ code: string }>(bad)).code).toBe('desk.runs.filter_invalid');
        }
    });

    it('serves the run detail and artifact file over GET /api/desk/runs/:runId/artifacts', async () => {
        const f = await setup();
        const articleDir = await publishRun(f, 'run-api', { slug: 'api' });
        write(join(articleDir, '4-publish', 'bundle.json'), '{"id":"bundle"}');
        write(join(articleDir, '.env'), 'SECRET=1');
        const handler = harness(f);

        const detail = await handler.handleRequest(get('/api/desk/runs/run-api/artifacts'));
        expect(detail?.status).toBe(200);
        const parsed = await jsonBody<{ run: { runId: string }; artifacts: { path: string }[] }>(detail);
        expect(parsed.run.runId).toBe('run-api');
        expect(parsed.artifacts.map((entry) => entry.path)).toContain('4-publish/bundle.json');

        const file = await handler.handleRequest(get('/api/desk/runs/run-api/artifacts?file=4-publish/bundle.json'));
        expect(file?.status).toBe(200);
        expect(await jsonBody<{ parsedJson: { id: string } }>(file)).toMatchObject({
            availability: 'available',
            parsedJson: { id: 'bundle' },
        });

        const traversal = await handler.handleRequest(get('/api/desk/runs/run-api/artifacts?file=../secret.json'));
        expect(traversal?.status).toBe(400);
        expect((await jsonBody<{ code: string }>(traversal)).code).toBe('desk.artifact.invalid_path');

        const forbidden = await handler.handleRequest(get('/api/desk/runs/run-api/artifacts?file=.env'));
        expect(forbidden?.status).toBe(403);
        expect((await jsonBody<{ code: string }>(forbidden)).code).toBe('desk.artifact.forbidden');

        const missingRun = await handler.handleRequest(get('/api/desk/runs/nope/artifacts'));
        expect(missingRun?.status).toBe(404);
        expect((await jsonBody<{ code: string }>(missingRun)).code).toBe('desk.run.unknown');

        const badId = await handler.handleRequest(get('/api/desk/runs/%E0%A4%A/artifacts'));
        expect(badId?.status).toBe(400);
        expect((await jsonBody<{ code: string }>(badId)).code).toBe('desk.path.invalid');
    });

    it('guards POST /api/desk/runs/:runId/retry with the action plane and a strict schema', async () => {
        const f = await setup();
        const articleDir = await publishRun(f, 'run-guard', { slug: 'guard' });
        writeJson(join(articleDir, '4-publish', 'receipts', 'xhs.json'), receipt({ status: 'failed', effect: 'none' }));

        const disabled = harness(f, { allowActions: false });
        const locked = await disabled.handleRequest(post('/api/desk/runs/run-guard/retry', {}));
        expect(locked?.status).toBe(403);
        expect((await jsonBody<{ code: string }>(locked)).code).toBe('desk.action.disabled');

        const handler = harness(f, { retryPublish: async () => ({ runId: 'next', status: 'launched' }) });
        const noHeader = await handler.handleRequest(
            new Request(`${ORIGIN}/api/desk/runs/run-guard/retry`, {
                method: 'POST',
                headers: { origin: ORIGIN, 'content-type': 'application/json' },
                body: '{}',
            }),
        );
        expect(noHeader?.status).toBe(403);
        expect((await jsonBody<{ code: string }>(noHeader)).code).toBe('desk.csrf.refused');

        const crossOrigin = await handler.handleRequest(
            post('/api/desk/runs/run-guard/retry', {}, { origin: 'http://evil.test' }),
        );
        expect(crossOrigin?.status).toBe(403);

        const extraKey = await handler.handleRequest(
            post('/api/desk/runs/run-guard/retry', { target: 'xhs', path: '/x' }),
        );
        expect(extraKey?.status).toBe(400);
        expect((await jsonBody<{ code: string }>(extraKey)).code).toBe('desk.body.rejected');
    });

    it('retries a failed effect:none publish target through the injectable seam', async () => {
        const f = await setup();
        const articleDir = await publishRun(f, 'run-retry-route', { slug: 'retry-route' });
        writeJson(
            join(articleDir, '4-publish', 'receipts', 'xhs.json'),
            receipt({ status: 'failed', effect: 'none', mode: 'live' }),
        );
        writeJson(
            join(articleDir, '4-publish', 'receipts', 'wx.json'),
            receipt({ plugin: 'wechatmp', status: 'succeeded', effect: 'confirmed' }),
        );
        const calls: unknown[] = [];
        const handler = harness(f, {
            retryPublish: async (input) => {
                calls.push(input);
                return { runId: 'retry-run-1', status: 'launched' };
            },
        });

        const response = await handler.handleRequest(post('/api/desk/runs/run-retry-route/retry', {}));
        expect(response?.status).toBe(202);
        expect(await jsonBody(response)).toEqual({
            runId: 'run-retry-route',
            category: 'publish',
            attempts: [{ target: 'xhs', runId: 'retry-run-1', status: 'launched' }],
        });
        expect(calls).toEqual([{ runId: 'run-retry-route', workDir: articleDir, target: 'xhs', mode: 'live' }]);

        const targeted = await handler.handleRequest(post('/api/desk/runs/run-retry-route/retry', { target: 'xhs' }));
        expect(targeted?.status).toBe(202);

        const unsafe = await handler.handleRequest(post('/api/desk/runs/run-retry-route/retry', { target: 'wx' }));
        expect(unsafe?.status).toBe(409);
        expect((await jsonBody<{ code: string }>(unsafe)).code).toBe('desk.retry.unsafe');
    });

    it('refuses an effect:unknown target with 409, generation runs with use_resume and unknown runs with 404', async () => {
        const f = await setup();
        const articleDir = await publishRun(f, 'run-unknown-eff', { slug: 'unknown-eff' });
        writeJson(
            join(articleDir, '4-publish', 'receipts', 'tt.json'),
            receipt({ plugin: 'tiktok', status: 'uncertain', effect: 'unknown' }),
        );
        const item = await f.store.createItem({ title: 'Gen', slug: 'gen-route' });
        const production = await f.store.createProduction(item.id, 'generate');
        await f.store.setProductionRunId(production.id, 'run-gen-route');
        const handler = harness(f, { retryPublish: async () => ({ runId: 'x', status: 'launched' }) });

        const unsafe = await handler.handleRequest(post('/api/desk/runs/run-unknown-eff/retry', {}));
        expect(unsafe?.status).toBe(409);
        expect((await jsonBody<{ code: string }>(unsafe)).code).toBe('desk.retry.unsafe');

        const generation = await handler.handleRequest(post('/api/desk/runs/run-gen-route/retry', {}));
        expect(generation?.status).toBe(409);
        expect((await jsonBody<{ code: string }>(generation)).code).toBe('desk.retry.use_resume');

        const unknown = await handler.handleRequest(post('/api/desk/runs/nope/retry', {}));
        expect(unknown?.status).toBe(404);
        expect((await jsonBody<{ code: string }>(unknown)).code).toBe('desk.run.unknown');

        const badId = await handler.handleRequest(post('/api/desk/runs/%E0%A4%A/retry', {}));
        expect(badId?.status).toBe(400);
        expect((await jsonBody<{ code: string }>(badId)).code).toBe('desk.path.invalid');
    });

    it('retries a fetch run through retryFetch and answers 503 when the seam is missing', async () => {
        const f = await setup();
        const runDir = join(f.worksDir, 'kk-desk', 'readback-runs', 'fetch-retry');
        writeJson(join(runDir, 'run.json'), { runId: 'fetch-retry', status: 'failed' });

        const withSeam = harness(f, {
            retryFetch: async (input) => ({ runId: `${input.runId}-2`, status: 'running' }),
        });
        const response = await withSeam.handleRequest(post('/api/desk/runs/fetch-retry/retry', {}));
        expect(response?.status).toBe(202);
        expect(await jsonBody(response)).toEqual({
            runId: 'fetch-retry-2',
            category: 'fetch',
            attempts: [{ target: 'fetch', runId: 'fetch-retry-2', status: 'running' }],
        });

        const withoutSeam = harness(f);
        const unavailable = await withoutSeam.handleRequest(post('/api/desk/runs/fetch-retry/retry', {}));
        expect(unavailable?.status).toBe(503);
        expect((await jsonBody<{ code: string }>(unavailable)).code).toBe('desk.runner.unavailable');
    });

    it('falls back to publishLauncher for a publish retry and maps seam failures to 502/503', async () => {
        const f = await setup();
        const articleDir = await publishRun(f, 'run-launch', { slug: 'launch-retry' });
        writeJson(
            join(articleDir, '4-publish', 'receipts', 'xhs.json'),
            receipt({ status: 'failed', effect: 'none', mode: 'live' }),
        );
        const launched: unknown[] = [];
        const withLauncher = harness(f, {
            publishLauncher: {
                launch: async (input) => {
                    launched.push(input);
                    return { runId: 'relaunch-1', status: 'launched' };
                },
            },
        });
        const ok = await withLauncher.handleRequest(post('/api/desk/runs/run-launch/retry', {}));
        expect(ok?.status).toBe(202);
        expect(launched).toEqual([
            {
                workDir: articleDir,
                noun: 'article',
                preset: 'desk-article',
                channels: 'xhs',
                dummy: '',
            },
        ]);

        const noSeam = harness(f);
        const unavailable = await noSeam.handleRequest(post('/api/desk/runs/run-launch/retry', {}));
        expect(unavailable?.status).toBe(503);

        const failing = harness(f, {
            retryPublish: async () => {
                throw new Error('spur exited 1');
            },
        });
        const failed = await failing.handleRequest(post('/api/desk/runs/run-launch/retry', {}));
        expect(failed?.status).toBe(502);
        expect((await jsonBody<{ code: string }>(failed)).code).toBe('desk.run.retry_failed');

        const failingFetch = harness(f, {
            retryFetch: async () => {
                throw new Error('bot exec failed');
            },
        });
        writeJson(join(f.worksDir, 'kk-desk', 'readback-runs', 'fetch-fail', 'run.json'), { status: 'failed' });
        const fetchFailed = await failingFetch.handleRequest(post('/api/desk/runs/fetch-fail/retry', {}));
        expect(fetchFailed?.status).toBe(502);
        expect((await jsonBody<{ code: string }>(fetchFailed)).code).toBe('desk.run.retry_failed');
    });

    it('keeps DeskRunRetrySchema strict', () => {
        expect(DeskRunRetrySchema.safeParse({}).success).toBe(true);
        expect(DeskRunRetrySchema.safeParse({ target: 'xhs' }).success).toBe(true);
        expect(DeskRunRetrySchema.safeParse({ target: '' }).success).toBe(false);
        expect(DeskRunRetrySchema.safeParse({ target: 'x'.repeat(121) }).success).toBe(false);
        expect(DeskRunRetrySchema.safeParse({ target: 'xhs', url: 'https://evil.test' }).success).toBe(false);
    });
});
