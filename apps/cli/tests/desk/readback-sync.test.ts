/**
 * 0561 R2 — the batch readback runner: one Bot Fetch run directory per sync, discoverable by the Run
 * Inspector (`run.json`, `step-timing.json`, `<platform>-<handle>.raw.json`).
 *
 * Failure list first:
 * 1. a sync writes no run.json / step-timing.json, or drops the per-account raw artifact;
 * 2. `all: true` syncs only the first account, or a failing account stops the others;
 * 3. a failed account still reports the run as succeeded (Run Inspector would hide the failure);
 * 4. a missing target or an invalid platform slips through instead of refusing;
 * 5. the importer seam is bypassed (the fake importer must be the one called).
 */
import { afterAll, describe, expect, it } from 'bun:test';
import { join } from 'node:path';
import type { DeskAccountImporter, ImportedPost } from '../../src/desk/importers';
import {
    MAX_READBACK_REASON_CHARS,
    probeDeskReadback,
    READBACK_WORKFLOW,
    ReadbackSyncError,
    syncDeskReadback,
} from '../../src/desk/readback-sync';
import { cleanupEnv, fs, openEnv } from './helpers';

afterAll(cleanupEnv);

/** The fixed clock every run uses; `tick` advances one second per call so durations are visible. */
function clock(start = '2026-12-17T12:00:00.000Z'): () => Date {
    let at = Date.parse(start);
    return () => {
        at += 1000;
        return new Date(at);
    };
}

function post(overrides: Partial<ImportedPost> = {}): ImportedPost {
    return {
        externalId: 'p1',
        platform: 'xhs',
        title: 'First post',
        body: 'body',
        views: 12,
        likes: 1,
        comments: 2,
        shares: 0,
        ...overrides,
    };
}

function fakeImporter(overrides: Partial<DeskAccountImporter> = {}): DeskAccountImporter {
    return {
        id: 'bot-readback',
        label: 'test readback',
        platforms: ['xhs', 'juejin', 'wechatmp'],
        probe: async () => ({ available: true }),
        fetchAccount: async (_handle, platform) => [post(platform === undefined ? {} : { platform })],
        ...overrides,
    };
}

async function readJson<T>(path: string): Promise<T> {
    return JSON.parse(await fs.readFile(path)) as T;
}

describe('syncDeskReadback', () => {
    it('writes run.json, step-timing.json and the raw artifact for a single account', async () => {
        const env = await openEnv();
        const result = await syncDeskReadback({
            store: env.store,
            worksDir: env.worksDir,
            fs,
            importer: fakeImporter(),
            platform: 'xhs',
            handle: 'robin',
            now: clock(),
            shortId: () => 'abcd1234',
        });
        expect(result.runId).toBe('readback-20261217T120001Z-abcd1234');
        expect(result.status).toBe('succeeded');
        expect(result.artifactDir).toBe(join(env.worksDir, 'kk-desk', 'readback-runs', result.runId));
        expect(result.results).toHaveLength(1);
        const entry = result.results[0];
        expect(entry).toMatchObject({
            platform: 'xhs',
            handle: 'robin',
            importer: 'bot-readback',
            available: true,
            inserted: 1,
            updated: 0,
            posts: 1,
            step: 'fetch:xhs:robin',
            artifact: 'xhs-robin.raw.json',
        });
        expect(entry?.error).toBeUndefined();
        expect(entry?.durationMs).toBe(1000);

        const run = await readJson<{
            runId: string;
            category: string;
            workflow: string;
            status: string;
            startedAt: string;
            finishedAt: string;
            accounts: { platform: string }[];
            platforms: string[];
            failedStep?: string;
            error?: string;
        }>(join(result.artifactDir, 'run.json'));
        expect(run).toMatchObject({
            runId: result.runId,
            category: 'fetch',
            workflow: READBACK_WORKFLOW,
            status: 'succeeded',
            startedAt: '2026-12-17T12:00:01.000Z',
            finishedAt: '2026-12-17T12:00:04.000Z',
        });
        expect(run.accounts).toHaveLength(1);
        expect(run.platforms).toEqual(['xhs']);
        expect(run.failedStep).toBeUndefined();
        expect(run.error).toBeUndefined();

        const raw = await readJson<Record<string, unknown>>(join(result.artifactDir, 'xhs-robin.raw.json'));
        expect(raw).toMatchObject({ runId: result.runId, step: 'fetch:xhs:robin', platform: 'xhs', available: true });

        const timing = (await fs.readFile(join(result.artifactDir, 'step-timing.json')))
            .trim()
            .split('\n')
            .map((line) => JSON.parse(line) as Record<string, unknown>);
        expect(timing).toEqual([
            {
                step: 'fetch:xhs:robin',
                startedAt: '2026-12-17T12:00:02.000Z',
                endedAt: '2026-12-17T12:00:03.000Z',
                exitCode: 0,
            },
        ]);

        // The importer seam really persisted the post through the store.
        const posts = await env.store.listAccountPosts();
        expect(posts).toHaveLength(1);
        expect(posts[0]?.externalId).toBe('p1');
    });

    it('syncs every connected account under all: true and marks the run failed when one fails', async () => {
        const env = await openEnv();
        await env.store.upsertAccount({ platform: 'xhs', handle: 'robin', importer: 'bot-readback' });
        await env.store.upsertAccount({ platform: 'juejin', handle: 'robin', importer: 'bot-readback' });
        const importer = fakeImporter({
            fetchAccount: async (_handle, platform) => {
                if (platform === 'juejin') throw new Error('net down while reading juejin');
                return [post()];
            },
        });
        const result = await syncDeskReadback({
            store: env.store,
            worksDir: env.worksDir,
            fs,
            importer,
            all: true,
            now: clock(),
            shortId: () => 'all00001',
        });
        expect(result.status).toBe('failed');
        // `listAccounts` orders by `updated_at`; two accounts written in the same millisecond tie.
        expect(result.results.map((entry) => [entry.platform, entry.available]).sort()).toEqual([
            ['juejin', false],
            ['xhs', true],
        ]);
        const failed = result.results.find((entry) => entry.platform === 'juejin');
        expect(failed).toMatchObject({ error: true, inserted: 0, posts: 0, step: 'fetch:juejin:robin' });
        expect(failed?.reason).toContain('net down while reading juejin');

        const run = await readJson<{ status: string; failedStep: string; error: string }>(
            join(result.artifactDir, 'run.json'),
        );
        expect(run).toMatchObject({
            status: 'failed',
            failedStep: 'fetch:juejin:robin',
            error: 'net down while reading juejin',
        });
        const raw = await readJson<{ error: boolean; available: boolean; reason: string }>(
            join(result.artifactDir, 'juejin-robin.raw.json'),
        );
        expect(raw).toMatchObject({ error: true, available: false, reason: 'net down while reading juejin' });
        const timing = (await fs.readFile(join(result.artifactDir, 'step-timing.json')))
            .trim()
            .split('\n')
            .map((line) => JSON.parse(line) as { step: string; exitCode: number });
        expect(timing).toHaveLength(2);
        const exitCodes = new Map(timing.map((row) => [row.step, row.exitCode]));
        expect(exitCodes.get('fetch:xhs:robin')).toBe(0);
        expect(exitCodes.get('fetch:juejin:robin')).toBe(1);
        // The healthy account still synced despite its sibling failing.
        expect(await env.store.listAccountPosts()).toHaveLength(1);
    });

    it('records an unavailable probe as a failed run and bounds a long reason', async () => {
        const env = await openEnv();
        const longReason = `kk.desk.import.unconfigured: ${'x'.repeat(MAX_READBACK_REASON_CHARS + 50)}`;
        const result = await syncDeskReadback({
            store: env.store,
            worksDir: env.worksDir,
            fs,
            importer: fakeImporter({ probe: async () => ({ available: false, reason: longReason }) }),
            platform: 'WeChat',
            handle: 'robin',
            now: clock(),
            shortId: () => 'unavail1',
        });
        expect(result.status).toBe('failed');
        const entry = result.results[0];
        // The legacy alias resolves to the canonical id before the artifact is named.
        expect(entry).toMatchObject({ platform: 'wechatmp', artifact: 'wechatmp-robin.raw.json', available: false });
        expect(entry?.reason).toBe(`${longReason.slice(0, MAX_READBACK_REASON_CHARS)}…`);
        expect(entry?.error).toBeUndefined();
        const raw = await readJson<{ reason: string }>(join(result.artifactDir, 'wechatmp-robin.raw.json'));
        expect(raw.reason.length).toBe(MAX_READBACK_REASON_CHARS + 1);
        expect(await env.store.listAccountPosts()).toEqual([]);
    });

    it('sanitizes a handle into one artifact filename segment and tolerates zero connected accounts', async () => {
        const env = await openEnv();
        // Defaults for fs/now/shortId, and an `all` run with no connected account is a valid empty run.
        const empty = await syncDeskReadback({
            store: env.store,
            worksDir: env.worksDir,
            importer: fakeImporter(),
            all: true,
        });
        expect(empty.status).toBe('succeeded');
        expect(empty.results).toEqual([]);
        expect(empty.runId.startsWith('readback-')).toBe(true);
        expect(await fs.readFile(join(empty.artifactDir, 'step-timing.json'))).toBe('');
        const run = await readJson<{ accounts: unknown[]; status: string }>(join(empty.artifactDir, 'run.json'));
        expect(run).toMatchObject({ accounts: [], status: 'succeeded' });

        const single = await syncDeskReadback({
            store: env.store,
            worksDir: env.worksDir,
            fs,
            importer: fakeImporter(),
            platform: 'xhs',
            handle: 'a/b c',
            now: clock(),
            shortId: () => 'sanitize',
        });
        expect(single.results[0]?.artifact).toBe('xhs-a_b_c.raw.json');
        expect(await fs.exists(join(single.artifactDir, 'xhs-a_b_c.raw.json'))).toBe(true);
    });

    it('refuses a missing target, a mixed --all/--platform request and an invalid platform', async () => {
        const env = await openEnv();
        const base = { store: env.store, worksDir: env.worksDir, fs, importer: fakeImporter() };
        const expectRefusal = async (options: Parameters<typeof syncDeskReadback>[0], code: string) => {
            await expect(syncDeskReadback(options)).rejects.toBeInstanceOf(ReadbackSyncError);
            await expect(syncDeskReadback(options)).rejects.toMatchObject({ code });
        };
        await expectRefusal({ ...base }, 'kk.desk.readback.target');
        await expectRefusal({ ...base, platform: 'xhs' }, 'kk.desk.readback.target');
        await expectRefusal({ ...base, all: true, platform: 'xhs' }, 'kk.desk.readback.target');
        await expectRefusal({ ...base, all: true, handle: 'robin' }, 'kk.desk.readback.target');
        await expectRefusal({ ...base, platform: 'xhs', handle: '   ' }, 'kk.desk.readback.target');
        await expectRefusal({ ...base, platform: 'Not An Id', handle: 'robin' }, 'kk.desk.platform.invalid');
    });
});

describe('probeDeskReadback', () => {
    it('runs the importer probe for the requested platform without touching disk', async () => {
        const seen: (string | undefined)[] = [];
        const importer = fakeImporter({
            probe: async (platform) => {
                seen.push(platform);
                return { available: platform === 'xhs', ...(platform === 'xhs' ? {} : { reason: 'not configured' }) };
            },
        });
        expect(await probeDeskReadback({ importer, platform: 'xhs' })).toEqual({ available: true });
        expect(await probeDeskReadback({ importer, platform: 'juejin' })).toEqual({
            available: false,
            reason: 'not configured',
        });
        expect(await probeDeskReadback({ importer })).toEqual({ available: false, reason: 'not configured' });
        expect(seen).toEqual(['xhs', 'juejin', undefined]);
    });
});
