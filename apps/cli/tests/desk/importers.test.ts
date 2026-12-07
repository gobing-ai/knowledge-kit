/** Pluggable account importers (task 0503): dedupe, graceful degradation, cumulative vs additive. */
import { afterAll, describe, expect, it } from 'bun:test';
import {
    botReadbackImporter,
    ExternalCliOutputSchema,
    externalCliImporter,
    ImportedPostSchema,
    postsToStyleMaterial,
    syncAccount,
} from '../../src/desk/importers';
import { computeInsights } from '../../src/desk/learn';
import { cleanupEnv, openEnv } from './helpers';

afterAll(cleanupEnv);

const POST = {
    externalId: 'p1',
    platform: 'xhs',
    title: 'First post',
    body: 'body one',
    views: 120,
    likes: 4,
    comments: 1,
    shares: 0,
};

describe('importer contract', () => {
    it('validates a post and rejects an unknown key', () => {
        expect(ImportedPostSchema.safeParse(POST).success).toBe(true);
        expect(ImportedPostSchema.safeParse({ ...POST, path: '/etc/passwd' }).success).toBe(false);
        expect(ExternalCliOutputSchema.safeParse({ platform: 'x', handle: 'h', posts: [POST] }).success).toBe(true);
    });

    it('reports the first-party adapter unavailable when no readback source is wired', async () => {
        const probe = await botReadbackImporter().probe();
        expect(probe.available).toBe(false);
        expect(probe.reason).toContain('readback source');
    });

    it('reports the external CLI unavailable when its binary is missing', async () => {
        const importer = externalCliImporter({
            bin: 'definitely-not-a-real-binary-xyz',
            args: ['fetch', '{handle}'],
            executor: {
                run: async () => {
                    throw new Error('ENOENT');
                },
            } as never,
        });
        const probe = await importer.probe();
        expect(probe.available).toBe(false);
        expect(probe.reason).toContain('not runnable');
    });
});

describe('syncAccount', () => {
    it('imports once, then updates the same post on a re-import (dedupe by externalId)', async () => {
        const env = await openEnv();
        const importer = botReadbackImporter({ readPosts: async () => [POST] });
        const first = await syncAccount(env.store, { importer, platform: 'xhs', handle: 'robin' });
        expect(first).toMatchObject({ available: true, inserted: 1, updated: 0 });

        const second = await syncAccount(env.store, { importer, platform: 'xhs', handle: 'robin' });
        expect(second).toMatchObject({ available: true, inserted: 0, updated: 1 });
        expect(await env.store.listAccountPosts()).toHaveLength(1);
        expect((await env.store.listAccounts())[0]?.handle).toBe('robin');
    });

    it('reports an unavailable adapter without throwing, and refuses an unsupported platform', async () => {
        const env = await openEnv();
        const unavailable = await syncAccount(env.store, {
            importer: botReadbackImporter(),
            platform: 'xhs',
            handle: 'robin',
        });
        expect(unavailable.available).toBe(false);
        expect(unavailable.reason).toContain('readback source');

        const narrow = botReadbackImporter({ platforms: ['medium'], readPosts: async () => [POST] });
        const refused = await syncAccount(env.store, { importer: narrow, platform: 'xhs', handle: 'robin' });
        expect(refused.available).toBe(false);
        expect(refused.reason).toContain("does not support platform 'xhs'");
    });

    it('drops a malformed post instead of failing the sync', async () => {
        const env = await openEnv();
        const importer = botReadbackImporter({ readPosts: async () => [POST, { externalId: 'p2' }] });
        const result = await syncAccount(env.store, { importer, platform: 'xhs', handle: 'robin' });
        expect(result.available).toBe(true);
        expect(result.posts).toBe(1);
    });

    it('parses an external CLI answer and surfaces a non-zero exit', async () => {
        const env = await openEnv();
        const ok = externalCliImporter({
            bin: 'vendorctl',
            args: ['posts', '--handle', '{handle}'],
            executor: {
                run: async (input: { args: string[] }) =>
                    input.args[0] === '--version'
                        ? { exitCode: 0, stdout: '1.0.0', stderr: '' }
                        : {
                              exitCode: 0,
                              stdout: JSON.stringify({ platform: 'xhs', handle: 'robin', posts: [POST] }),
                              stderr: '',
                          },
            } as never,
        });
        const result = await syncAccount(env.store, { importer: ok, platform: 'xhs', handle: 'robin' });
        expect(result).toMatchObject({ available: true, inserted: 1 });

        const failing = externalCliImporter({
            bin: 'vendorctl',
            args: ['posts'],
            executor: {
                run: async (input: { args: string[] }) =>
                    input.args[0] === '--version'
                        ? { exitCode: 0, stdout: 'ok', stderr: '' }
                        : { exitCode: 3, stdout: '', stderr: 'rate limited' },
            } as never,
        });
        await expect(syncAccount(env.store, { importer: failing, platform: 'xhs', handle: 'robin' })).rejects.toThrow(
            /exited 3: rate limited/,
        );
    });
});

describe('postsToStyleMaterial', () => {
    it('takes the top posts by views, capped', async () => {
        const env = await openEnv();
        const account = await env.store.upsertAccount({ platform: 'xhs', handle: 'robin', importer: 'test' });
        await env.store.upsertAccountPosts(account.id, [
            {
                platform: 'xhs',
                externalId: 'a',
                title: 'A',
                body: 'body a',
                url: null,
                publishedAt: null,
                views: 5,
                likes: 0,
                comments: 0,
                shares: 0,
            },
            {
                platform: 'xhs',
                externalId: 'b',
                title: 'B',
                body: 'body b',
                url: null,
                publishedAt: null,
                views: 50,
                likes: 0,
                comments: 0,
                shares: 0,
            },
            {
                platform: 'xhs',
                externalId: 'c',
                title: 'C',
                body: '',
                url: null,
                publishedAt: null,
                views: 500,
                likes: 0,
                comments: 0,
                shares: 0,
            },
        ]);
        const material = await postsToStyleMaterial(env.store, account.id, 1);
        expect(material.titles).toEqual(['B']);
        expect(material.samples[0]).toContain('body b');
    });
});

describe('computeInsights', () => {
    it('keeps the newest cumulative import apart from additive manual rows', () => {
        const summary = computeInsights([
            { platform: 'xhs', day: '2026-12-05', views: 100, source: 'import' },
            { platform: 'xhs', day: '2026-12-06', views: 140, source: 'import' },
            { platform: 'xhs', day: '2026-12-06', views: 10, source: 'manual' },
            { platform: 'xhs', day: '2026-12-06', views: 5, source: 'manual' },
            { platform: 'medium', day: '2026-12-06', views: 30, source: 'import' },
        ]);
        expect(summary[0]).toEqual({ platform: 'xhs', cumulative: 140, additive: 15, rows: 4 });
        expect(summary[1]).toEqual({ platform: 'medium', cumulative: 30, additive: 0, rows: 1 });
    });

    it('is empty for no metrics', () => {
        expect(computeInsights([])).toEqual([]);
    });
});
