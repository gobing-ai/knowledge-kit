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
        // The platform is canonicalized at the boundary; a non-slug is rejected, not thrown.
        expect(ImportedPostSchema.parse({ ...POST, platform: 'WeChat' }).platform).toBe('wechatmp');
        expect(ImportedPostSchema.safeParse({ ...POST, platform: 'Not An Id' }).success).toBe(false);
        expect(ExternalCliOutputSchema.safeParse({ platform: 'x', handle: 'h', posts: [POST] }).success).toBe(true);
    });

    it('keeps the integer comments count and validates optional commentItems', () => {
        const comment = { id: 'c1', author: 'reader', text: 'great post', createdAt: '2026-12-17', likes: 2 };
        const parsed = ImportedPostSchema.parse({ ...POST, commentItems: [comment] });
        expect(parsed.comments).toBe(1);
        expect(parsed.commentItems).toEqual([comment]);
        // A post without captured comments keeps the integer count and leaves commentItems absent.
        expect(ImportedPostSchema.parse(POST).commentItems).toBeUndefined();
        expect(ImportedPostSchema.safeParse({ ...POST, commentItems: [{ text: '' }] }).success).toBe(false);
        expect(ImportedPostSchema.safeParse({ ...POST, commentItems: [{ text: 'ok', extra: 1 }] }).success).toBe(false);
        expect(
            ImportedPostSchema.safeParse({
                ...POST,
                commentItems: Array.from({ length: 201 }, () => ({ text: 'x' })),
            }).success,
        ).toBe(false);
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

    it('stores posts under the canonical platform id, so a legacy alias never splits a dedupe key (G867 R1)', async () => {
        const env = await openEnv();
        const legacy = botReadbackImporter({ readPosts: async () => [{ ...POST, platform: 'wechat' }] });
        const canonical = botReadbackImporter({ readPosts: async () => [{ ...POST, platform: 'wechatmp' }] });
        expect(await syncAccount(env.store, { importer: legacy, platform: 'wechatmp', handle: 'robin' })).toMatchObject(
            {
                inserted: 1,
            },
        );
        expect(
            await syncAccount(env.store, { importer: canonical, platform: 'wechatmp', handle: 'robin' }),
        ).toMatchObject({ inserted: 0, updated: 1 });
        const posts = await env.store.listAccountPosts();
        expect(posts).toHaveLength(1);
        expect(posts[0]?.platform).toBe('wechatmp');
    });

    it('persists captured reader commentItems into comments_json and defaults it to [] otherwise', async () => {
        const env = await openEnv();
        const commentItems = [{ id: 'c1', author: 'reader', text: 'great post', createdAt: '2026-12-17', likes: 2 }];
        const withComments = botReadbackImporter({ readPosts: async () => [{ ...POST, commentItems }] });
        await syncAccount(env.store, { importer: withComments, platform: 'xhs', handle: 'robin' });
        const bare = botReadbackImporter({
            readPosts: async () => [{ ...POST, platform: 'juejin', externalId: 'j1' }],
        });
        await syncAccount(env.store, { importer: bare, platform: 'juejin', handle: 'robin' });

        const rows = await env.store.listAccountPosts();
        const xhs = rows.find((row) => row.platform === 'xhs');
        expect(JSON.parse(xhs?.commentsJson ?? 'null')).toEqual(commentItems);
        // The cumulative integer count is untouched by the captured comment entries.
        expect(xhs?.comments).toBe(1);
        expect(rows.find((row) => row.platform === 'juejin')?.commentsJson).toBe('[]');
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

describe('first-party bot readback over kk bot plan / kk bot exec (G867 R3)', () => {
    const readyBot = {
        name: 'xhs',
        state: 'cached',
        defaultUrl: 'https://www.xiaohongshu.com',
        metadata: null,
        lastLoginAt: null,
        expiresAt: null,
        identity: null,
    } as const;

    /** A no-shell executor fake: records argv, answers by the first two tokens. */
    function fakeExecutor(answers: Record<string, { exitCode: number; stdout: string; stderr: string }>) {
        const calls: string[][] = [];
        return {
            calls,
            executor: {
                run: async (input: { command: string; args: string[] }) => {
                    calls.push([input.command, ...input.args]);
                    const key = input.args.slice(0, 2).join(' ');
                    const answer = answers[key];
                    if (answer === undefined) throw new Error(`unexpected argv: ${key}`);
                    return answer;
                },
            } as never,
        };
    }

    it('collects posts through kk bot plan and validates them with ImportedPostSchema', async () => {
        const fake = fakeExecutor({
            'bot plan': {
                exitCode: 0,
                stdout: JSON.stringify({
                    ok: true,
                    steps: [],
                    artifacts: [
                        { id: 'notes', kind: 'text', body: 'not json' },
                        {
                            id: 'posts',
                            kind: 'text',
                            body: JSON.stringify({ posts: [{ ...POST, externalId: 'xhs-1', platform: 'xhs' }] }),
                        },
                    ],
                }),
                stderr: '',
            },
        });
        const importer = botReadbackImporter({
            plans: { xhs: '/plans/xhs.json' },
            bin: 'kk-test',
            executor: fake.executor,
            listBots: async () => [readyBot],
        });
        expect((await importer.probe()).available).toBe(true);
        const posts = await importer.fetchAccount('robin', 'xhs');
        expect(posts).toHaveLength(1);
        expect(posts[0]).toMatchObject({ externalId: 'xhs-1', platform: 'xhs', views: 120 });
        // No shell string: one argv array, the plan path passed verbatim.
        expect(fake.calls[0]).toEqual(['kk-test', 'bot', 'plan', 'xhs', '/plans/xhs.json']);
    });

    it('collects posts through kk bot exec for a platform with a JSON endpoint', async () => {
        const fake = fakeExecutor({
            'bot exec': {
                exitCode: 0,
                stdout: JSON.stringify({ posts: [{ ...POST, externalId: 'juejin-1', platform: 'juejin' }] }),
                stderr: '',
            },
        });
        const importer = botReadbackImporter({
            endpoints: { juejin: 'https://api.juejin.cn/feed/{handle}' },
            bin: 'kk-test',
            executor: fake.executor,
            listBots: async () => [{ ...readyBot, name: 'juejin' }],
        });
        const posts = await importer.fetchAccount('robin', 'juejin');
        expect(posts[0]?.externalId).toBe('juejin-1');
        expect(fake.calls[0]).toEqual(['kk-test', 'bot', 'exec', 'juejin', 'https://api.juejin.cn/feed/robin']);
    });

    it('degrades to unavailable with login guidance when the bound bot profile is missing or expired', async () => {
        const missing = botReadbackImporter({
            plans: { xhs: '/plans/xhs.json' },
            executor: fakeExecutor({}).executor,
            listBots: async () => [],
        });
        const probe = await missing.probe();
        expect(probe.available).toBe(false);
        expect(probe.reason).toContain('kk bot login');

        const expired = botReadbackImporter({
            plans: { xhs: '/plans/xhs.json' },
            executor: fakeExecutor({}).executor,
            listBots: async () => [{ ...readyBot, expiresAt: '2020-01-01T00:00:00Z' }],
            now: () => new Date('2026-12-07T00:00:00Z'),
        });
        expect((await expired.probe()).available).toBe(false);
    });

    it('throws an actionable error for a platform with no configured source', async () => {
        const importer = botReadbackImporter({
            plans: { xhs: '/plans/xhs.json' },
            executor: fakeExecutor({}).executor,
            listBots: async () => [readyBot],
        });
        await expect(importer.fetchAccount('robin', 'wechatmp')).rejects.toThrow(/no collection plan or endpoint/);
    });

    it('serves the four bot-backed channels by their canonical ids', () => {
        const importer = botReadbackImporter();
        for (const platform of ['xhs', 'wechatmp', 'juejin', 'x']) expect(importer.platforms).toContain(platform);
        expect(importer.platforms).not.toContain('wechat');
        expect(externalCliImporter({ bin: 'vendor', args: ['{handle}'] }).platforms).toContain('juejin');
    });

    it('probes the account platform, so a ready xhs bot never masks a missing juejin bot', async () => {
        const env = await openEnv();
        const fake = fakeExecutor({});
        const importer = botReadbackImporter({
            plans: { xhs: '/plans/xhs.json', juejin: '/plans/juejin.json' },
            executor: fake.executor,
            listBots: async () => [readyBot],
        });
        expect((await importer.probe('xhs')).available).toBe(true);
        const juejin = await importer.probe('juejin');
        expect(juejin.available).toBe(false);
        expect(juejin.reason).toContain('kk bot login <url> --save juejin');

        const result = await syncAccount(env.store, { importer, platform: 'juejin', handle: 'robin' });
        expect(result).toMatchObject({ available: false, inserted: 0, posts: 0 });
        expect(result.reason).toContain('juejin');
        expect(fake.calls).toEqual([]);
    });

    it('reads its collection sources lazily and reports a broken source file as unavailable', async () => {
        const fake = fakeExecutor({
            'bot exec': {
                exitCode: 0,
                stdout: JSON.stringify({ posts: [{ ...POST, externalId: 'x-1', platform: 'x' }] }),
                stderr: '',
            },
        });
        let loads = 0;
        const importer = botReadbackImporter({
            bin: 'kk-test',
            executor: fake.executor,
            listBots: async () => [{ ...readyBot, name: 'x-main' }],
            loadSources: async () => {
                loads += 1;
                return { botProfiles: { x: 'x-main' }, endpoints: { x: 'https://x.test/{handle}' } };
            },
        });
        expect(loads).toBe(0);
        expect((await importer.probe('x')).available).toBe(true);
        const posts = await importer.fetchAccount('robin', 'x');
        expect(posts[0]?.externalId).toBe('x-1');
        expect(fake.calls[0]).toEqual(['kk-test', 'bot', 'exec', 'x-main', 'https://x.test/robin']);

        const broken = botReadbackImporter({
            listBots: async () => [readyBot],
            loadSources: async () => {
                throw new Error('kk.desk.config.invalid: readback.json is not valid JSON');
            },
        });
        const probe = await broken.probe('xhs');
        expect(probe).toEqual({ available: false, reason: 'kk.desk.config.invalid: readback.json is not valid JSON' });
    });

    it('dedupes on (platform, external_id) and keeps imported counters cumulative', async () => {
        const env = await openEnv();
        let views = 100;
        const importer = botReadbackImporter({
            plans: { xhs: '/plans/xhs.json' },
            executor: fakeExecutor({
                'bot plan': { exitCode: 0, stdout: '', stderr: '' },
            }).executor,
            listBots: async () => [readyBot],
        });
        // Drive the same post through two syncs with the in-process seam so the counters are the
        // only thing changing; the bot-plan path is covered above.
        const live = botReadbackImporter({ readPosts: async () => [{ ...POST, views }] });
        const first = await syncAccount(env.store, { importer: live, platform: 'xhs', handle: 'robin' });
        expect(first).toMatchObject({ available: true, inserted: 1, updated: 0 });
        views = 260;
        const second = await syncAccount(env.store, { importer: live, platform: 'xhs', handle: 'robin' });
        expect(second).toMatchObject({ available: true, inserted: 0, updated: 1 });
        const rows = await env.store.listAccountPosts();
        expect(rows).toHaveLength(1);
        expect(rows[0]?.views).toBe(260);
        // The import stays cumulative (newest snapshot wins), never additive.
        const summary = computeInsights([{ platform: 'xhs', day: '2026-12-06', views: 260, source: 'import' }]);
        expect(summary[0]).toMatchObject({ platform: 'xhs', cumulative: 260, additive: 0 });
        expect(importer.id).toBe('bot-readback');
    });
});
