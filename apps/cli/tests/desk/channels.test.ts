/**
 * G867 R1/R2 — the manifest-driven channel catalog behind `GET /api/desk/channels`.
 *
 * Failure list first:
 * 1. a platform id hardcoded outside the manifests — `wechatmp-pub` must yield `wechatmp`, not `wechat`
 *    and not a closed six-name enum;
 * 2. the legacy alias `wechat` stops being accepted, so existing desk.db accounts become unreadable;
 * 3. a channel whose bot profile is missing/expired still reports `ready` because the plugin probe
 *    passed (or the reverse: a probe failure hides a logged-in bot);
 * 4. opening Studio re-probes every plugin on every request instead of reusing a short TTL cache,
 *    and a refresh does not invalidate it.
 */
import { describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PluginRecord } from '@gobing-ai/kk-core';
import type { BotInventoryEntry } from '@gobing-ai/publish-harness/browser';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';
import {
    canonicalPlatformId,
    collectChannelReadiness,
    collectPublishPresets,
    createChannelProbeCache,
    discoverPlatformIds,
    isCanonicalPlatformId,
} from '../../src/desk/channels';
import { resolvePackageRoot } from '../../src/package-root';

function plugin(name: string, extra: Record<string, unknown> = {}): PluginRecord {
    return {
        name,
        kind: 'publish',
        entry: './src/index.ts',
        version: '1.0.0',
        publishDir: '/tmp',
        publishing: {
            defaultProfile: 'article',
            profiles: {
                article: {
                    format: 'article',
                    locale: 'zh',
                    modes: { draft: { metadata: {} }, live: { metadata: {} } },
                },
            },
        },
        ...extra,
    } as unknown as PluginRecord;
}

function bot(name: string, extra: Partial<BotInventoryEntry> = {}): BotInventoryEntry {
    return {
        name,
        state: 'cached',
        defaultUrl: 'https://example.test',
        metadata: { schemaVersion: 1, defaultUrl: 'https://example.test', lastLoginAt: '2026-12-01T00:00:00Z' },
        lastLoginAt: '2026-12-01T00:00:00Z',
        expiresAt: null,
        identity: null,
        ...extra,
    } as BotInventoryEntry;
}

describe('canonical platform ids (G867 R1)', () => {
    it('derives the id from the manifest name and normalizes the legacy alias', () => {
        expect(canonicalPlatformId('wechatmp-pub')).toBe('wechatmp');
        expect(canonicalPlatformId('xhs-pub')).toBe('xhs');
        expect(canonicalPlatformId('x-pub')).toBe('x');
        expect(canonicalPlatformId('surfdash-pub')).toBe('surfdash');
        expect(canonicalPlatformId('wechat')).toBe('wechatmp');
        expect(canonicalPlatformId('WeChatMP-Pub')).toBe('wechatmp');
        expect(canonicalPlatformId('manual')).toBe('manual');
    });

    it('accepts canonical ids and refuses anything that is not a slug', () => {
        expect(isCanonicalPlatformId('wechatmp')).toBe(true);
        expect(isCanonicalPlatformId('wechat')).toBe(true);
        expect(isCanonicalPlatformId('not a platform')).toBe(false);
        expect(isCanonicalPlatformId('-lead')).toBe(false);
        expect(isCanonicalPlatformId('')).toBe(false);
        expect(() => canonicalPlatformId('not a platform')).toThrow(/platform/);
    });

    it('lists every publish plugin plus manual, sorted and deduped', () => {
        const ids = discoverPlatformIds([
            plugin('wechatmp-pub'),
            plugin('xhs-pub'),
            plugin('wechat-pub'),
            { name: 'aihot-ingest', kind: 'ingestion', entry: './e.ts' } as unknown as PluginRecord,
        ]);
        // `wechat` and `wechatmp` both canonicalize to `wechatmp`, so the duplicate collapses.
        expect(ids).toEqual(['manual', 'wechatmp', 'xhs']);
        expect(discoverPlatformIds([])).toEqual(['manual']);
    });
});

describe('channel readiness aggregation (G867 R2)', () => {
    const now = () => new Date('2026-12-07T00:00:00Z');

    it('reports a ready channel with its bot, profiles and probe result', async () => {
        const rows = await collectChannelReadiness({
            plugins: [plugin('xhs-pub', { browserSession: { profileName: 'xhs', homeUrl: 'https://xhs.test' } })],
            listBots: async () => [bot('xhs')],
            pluginCheck: async () => ({ ok: true }),
            now,
        });
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({
            platform: 'xhs',
            plugin: 'xhs-pub',
            defaultProfile: 'article',
            profiles: ['article'],
            bot: { name: 'xhs', exists: true, loggedIn: true },
            readiness: { status: 'ready' },
        });
    });

    it('reports needs-login for a missing or expired bot profile', async () => {
        const missing = await collectChannelReadiness({
            plugins: [plugin('xhs-pub', { browserSession: { profileName: 'xhs', homeUrl: 'https://xhs.test' } })],
            listBots: async () => [],
            pluginCheck: async () => ({ ok: true }),
            now,
        });
        expect(missing[0]?.bot).toMatchObject({ name: 'xhs', exists: false, loggedIn: null });
        expect(missing[0]?.readiness.status).toBe('needs-login');
        expect(missing[0]?.readiness.reason).toContain('kk bot login');

        const expired = await collectChannelReadiness({
            plugins: [plugin('xhs-pub', { browserSession: { profileName: 'xhs', homeUrl: 'https://xhs.test' } })],
            listBots: async () => [bot('xhs', { expiresAt: '2026-01-01T00:00:00Z' })],
            pluginCheck: async () => ({ ok: true }),
            now,
        });
        expect(expired[0]?.bot).toMatchObject({ exists: true, loggedIn: false });
        expect(expired[0]?.readiness.status).toBe('needs-login');
    });

    it('reports unavailable when the plugin probe refuses, and unknown when it throws', async () => {
        const refused = await collectChannelReadiness({
            plugins: [plugin('medium-pub')],
            listBots: async () => [],
            pluginCheck: async () => ({ ok: false, detail: 'token expired' }),
            now,
        });
        expect(refused[0]?.bot).toBeNull();
        expect(refused[0]?.readiness).toEqual({ status: 'unavailable', reason: 'token expired' });

        const threw = await collectChannelReadiness({
            plugins: [plugin('medium-pub')],
            listBots: async () => [],
            pluginCheck: async () => {
                throw new Error('probe crashed');
            },
            now,
        });
        expect(threw[0]?.readiness).toEqual({ status: 'unknown', reason: 'probe crashed' });
    });

    it('uses the shipped probe and clock defaults when seams are omitted', async () => {
        const rows = await collectChannelReadiness({
            plugins: [plugin('medium-pub')],
            listBots: async () => [],
        });
        expect(rows[0]?.readiness).toEqual({ status: 'ready' });
        const cache = createChannelProbeCache({ ttlMs: 5_000 });
        expect(await cache.probe('a-pub', async () => ({ ok: true }))).toEqual({ ok: true });
    });

    it('degrades a bot inventory failure to no bot rather than failing the route', async () => {
        const rows = await collectChannelReadiness({
            plugins: [plugin('xhs-pub', { browserSession: { profileName: 'xhs', homeUrl: 'https://xhs.test' } })],
            listBots: async () => {
                throw new Error('profile root unreadable');
            },
            pluginCheck: async () => ({ ok: true }),
            now,
        });
        expect(rows[0]?.bot).toMatchObject({ name: 'xhs', exists: false });
        expect(rows[0]?.readiness.status).toBe('needs-login');
    });
});

describe('channel probe cache (G867 R2)', () => {
    it('reuses a probe inside the TTL, re-probes after it, and honours invalidation', async () => {
        let clock = 1_000;
        let calls = 0;
        const cache = createChannelProbeCache({ ttlMs: 5_000, now: () => clock });
        const probe = async () => {
            calls += 1;
            return { ok: true };
        };
        await cache.probe('xhs-pub', probe);
        await cache.probe('xhs-pub', probe);
        expect(calls).toBe(1);

        clock += 6_000;
        await cache.probe('xhs-pub', probe);
        expect(calls).toBe(2);

        await cache.invalidate('xhs-pub');
        await cache.probe('xhs-pub', probe);
        expect(calls).toBe(3);
    });

    it('never shares one plugin result with another, and keeps a rejection out of the cache', async () => {
        const cache = createChannelProbeCache({ ttlMs: 5_000, now: () => 0 });
        await cache.probe('a-pub', async () => ({ ok: true }));
        expect(await cache.probe('b-pub', async () => ({ ok: false, detail: 'nope' }))).toEqual({
            ok: false,
            detail: 'nope',
        });
        await expect(
            cache.probe('c-pub', async () => {
                throw new Error('boom');
            }),
        ).rejects.toThrow('boom');
        // A thrown probe is not cached: the next call runs again.
        expect(await cache.probe('c-pub', async () => ({ ok: true }))).toEqual({ ok: true });
    });
});

describe('publish preset catalog (0560 R1a)', () => {
    const packageRoot = async (): Promise<string> => resolvePackageRoot(createNodeFileSystem());

    it('loads the shipped presets through resolvePresetFromRoots with their target matrix', async () => {
        const rows = await collectPublishPresets(
            createNodeFileSystem(),
            join(tmpdir(), 'kk-desk-no-project'),
            await packageRoot(),
        );
        expect(rows.map((row) => row.name)).toEqual([
            'itc-main',
            'desk-article',
            'desk-image',
            'desk-music',
            'desk-podcast',
            'desk-video',
        ]);
        for (const row of rows) expect(row.digest).toMatch(/^[0-9a-f]{64}$/);
        const article = rows.find((row) => row.name === 'desk-article');
        expect(article?.targets).toEqual([
            {
                id: 'surfdash-pub',
                plugin: 'surfdash-pub',
                profile: 'article',
                variant: 'article',
                tier: 0,
                mode: 'draft',
                required: false,
                transport: 'fanout',
            },
        ]);
        const music = rows.find((row) => row.name === 'desk-music');
        expect(music?.targets.map((target) => target.id)).toEqual(['surfdash-pub', 'bilibili-pub']);
        expect(music?.targets[1]).toMatchObject({ tier: 2, mode: 'draft', transport: 'browser' });
    });

    it('prefers a project override and skips missing presets without failing', async () => {
        const projectRoot = mkdtempSync(join(tmpdir(), 'kk-desk-presets-'));
        try {
            mkdirSync(join(projectRoot, '.kk', 'publish-presets'), { recursive: true });
            writeFileSync(
                join(projectRoot, '.kk', 'publish-presets', 'desk-article.json'),
                JSON.stringify({ schemaVersion: 1, name: 'custom-article', targets: [{ plugin: 'xhs-pub' }] }),
            );
            const rows = await collectPublishPresets(createNodeFileSystem(), projectRoot, await packageRoot());
            const article = rows.find((row) => row.name === 'custom-article');
            expect(article?.targets).toEqual([
                {
                    id: 'xhs-pub',
                    plugin: 'xhs-pub',
                    profile: null,
                    variant: null,
                    tier: 3,
                    mode: 'draft',
                    required: false,
                    transport: 'fanout',
                },
            ]);
        } finally {
            rmSync(projectRoot, { recursive: true, force: true });
        }

        const empty = mkdtempSync(join(tmpdir(), 'kk-desk-empty-'));
        try {
            expect(await collectPublishPresets(createNodeFileSystem(), empty, empty)).toEqual([]);
        } finally {
            rmSync(empty, { recursive: true, force: true });
        }
    });
});

describe('probe concurrency (G867 R2)', () => {
    it('never runs more than four probes at once and still returns every row', async () => {
        let inFlight = 0;
        let peak = 0;
        const plugins = ['a-pub', 'b-pub', 'c-pub', 'd-pub', 'e-pub', 'f-pub'].map((name) => plugin(name));
        const rows = await collectChannelReadiness({
            plugins,
            listBots: async () => [],
            pluginCheck: async () => {
                inFlight += 1;
                peak = Math.max(peak, inFlight);
                await new Promise((resolve) => setTimeout(resolve, 5));
                inFlight -= 1;
                return { ok: true };
            },
            now: () => new Date('2026-12-07T00:00:00Z'),
        });
        expect(rows.map((row) => row.plugin).sort()).toEqual(plugins.map((entry) => entry.name).sort());
        expect(peak).toBeLessThanOrEqual(4);
        expect(peak).toBeGreaterThan(1);
    });
});
