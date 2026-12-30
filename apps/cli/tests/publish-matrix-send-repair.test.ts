import { describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sendPublishMatrix } from '../src/publish-matrix';
import { captureOutput } from './capture';

/**
 * 0347 F7 (2026-11-10) — the publish3 repair node sends `--retry` on every gated-miss day, but a
 * gated miss never plans (the plan node is conditioned on the rss-gate hit), so "no plan" there is
 * a vacuous repair. `--retry` with no plan settles as a clean no-op; a non-retry send still fails
 * loud pointing at publish-matrix-plan.
 */
describe('publish-matrix-send vacuous repair (0347 F7)', () => {
    it('returns 0 with a no-op notice when --retry finds no plan', async () => {
        const root = mkdtempSync(join(tmpdir(), 'kk-send-repair-'));
        const workDir = join(root, 'work');
        mkdirSync(join(workDir, '4-publish'), { recursive: true });
        const out = captureOutput();
        let code = 1;
        try {
            code = await sendPublishMatrix([workDir, '--window', 'after-generate', '--retry', '--tier', '0']);
        } finally {
            out.restore();
        }
        expect(code).toBe(0);
        expect(out.read()).toContain('nothing was planned, nothing to resend');
        rmSync(root, { recursive: true, force: true });
    });

    it('still fails loud without --retry when no plan exists', async () => {
        const root = mkdtempSync(join(tmpdir(), 'kk-send-loud-'));
        const workDir = join(root, 'work');
        mkdirSync(join(workDir, '4-publish'), { recursive: true });
        const out = captureOutput();
        let code = 0;
        try {
            code = await sendPublishMatrix([workDir, '--window', 'after-generate']);
        } finally {
            out.restore();
        }
        expect(code).toBe(1);
        expect(out.readErr()).toContain('run publish-matrix-plan first');
        rmSync(root, { recursive: true, force: true });
    });
});

import { describe as describeSuite, spyOn } from 'bun:test';
// ---------------------------------------------------------------------------
// 0580 — reconcile only the bound podcast episode after late review (AC1 R9)
// ---------------------------------------------------------------------------
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { openStore } from '@gobing-ai/kk-store';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';
import { PodcastPubTransport } from '../../../plugins/publishings/podcast-pub/src/index';
import {
    ARTWORK_REPAIR_MAX_ATTEMPTS,
    ARTWORK_REPAIR_RETRY_DELAYS_MS,
    ARTWORK_REPAIR_STATE_REL,
    readArtworkRepairState,
    reconcileArtworkQueue,
    writeArtworkRepairQueue,
} from '../src/artwork-reconcile';
import { ARTWORK_STATUS_REL, buildArtworkStatusRecord } from '../src/artwork-status';

const FIX_FS = createNodeFileSystem();
const ART_DATE = '20261121';
const ART_PARENT = 'parent-0580';
const ART_REV = 'rev-0580';
const ART_TITLE = '第261121期 · 测试标题';
const ART_NOW = Date.parse('2026-12-29T12:00:00.000Z');
const ART_ARTICLE_LINK =
    '<p class="kk-tl-more">完整图文版：<a href="https://surfing.salty.vip/zh/posts/20261121-meta" target="_blank" rel="noopener">本期完整文章</a></p>';
const ART_OLD_REGION =
    '<div class="kk-cards"><figure class="kk-card"><figcaption><span class="kk-card-n">1</span>旧卡片</figcaption></figure></div>';

function shaHex(value: Uint8Array | string): string {
    return createHash('sha256').update(value).digest('hex');
}

function artPng(width: number, height: number, tag: number): Uint8Array {
    const bytes = new Uint8Array(25);
    bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    const view = new DataView(bytes.buffer);
    view.setUint32(8, 13);
    bytes.set([0x49, 0x48, 0x44, 0x52], 12);
    view.setUint32(16, width);
    view.setUint32(20, height);
    bytes[24] = tag;
    return bytes;
}

function artEpisodeHtml(): string {
    return `<p>intro</p>\n<p>editorial note</p>\n<div class="kk-tl">timeline</div>\n${ART_ARTICLE_LINK}\n${ART_OLD_REGION}\n<p>after notes</p>`;
}

function artEpisodeItem(over: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        id: 'EP1',
        guid: 'EP1',
        url: 'https://feed.example.com/i/ep1/',
        title: ART_TITLE,
        content_html: artEpisodeHtml(),
        attachments: [
            {
                category: 'audio',
                url: 'https://media.example.test/audio/ep1.mp3',
                mime_type: 'audio/mpeg',
                size_in_bytes: 99,
            },
        ],
        date_published_ms: 1725475200000,
        image: 'https://cdn.example.test/default-cover.png',
        status: 'published',
        _microfeed: {
            'itunes:title': '第261121期',
            'itunes:season': 3,
            'itunes:episode': 42,
            'itunes:episodeType': 'full',
            seo: {
                title: 'SEO title preserved',
                description: 'SEO description preserved',
                social_image: {
                    url: 'https://cdn.example.test/default-social.png',
                    width: 1200,
                    height: 630,
                    mime_type: 'image/png',
                    alt: 'old',
                },
            },
        },
        ...over,
    };
}

class ArtFakeFeed {
    readonly items: Record<string, Record<string, unknown>>;
    readonly requests: Array<{ url: string; method: string; body: unknown }> = [];
    readonly putBodies: Array<{ itemId: string; body: Record<string, unknown> }> = [];
    putCount = 0;

    constructor(episode: Record<string, unknown>, control: Record<string, unknown>) {
        this.items = { EP1: episode, CONTROL: control };
    }

    applyPatch(item: Record<string, unknown>, body: Record<string, unknown>): Record<string, unknown> {
        const next = { ...item };
        if (typeof body.content_html === 'string') next.content_html = body.content_html;
        if (typeof body.image === 'string') next.image = body.image;
        const incomingMicro = body._microfeed as Record<string, unknown> | undefined;
        if (incomingMicro !== undefined) {
            const existing = (item._microfeed as Record<string, unknown> | undefined) ?? {};
            const incomingSeo = incomingMicro.seo as Record<string, unknown> | undefined;
            const existingSeo = (existing.seo as Record<string, unknown> | undefined) ?? {};
            next._microfeed = {
                ...existing,
                ...incomingMicro,
                ...(incomingSeo === undefined ? {} : { seo: { ...existingSeo, ...incomingSeo } }),
            };
        }
        return next;
    }

    install(
        interceptor?: (req: { url: string; method: string; body: unknown }) => Response | Promise<Response> | undefined,
    ): { requests: Array<{ url: string; method: string; body: unknown }>; restore: () => void } {
        const spy = spyOn(globalThis, 'fetch').mockImplementation((async (
            input: Parameters<typeof fetch>[0],
            init?: Parameters<typeof fetch>[1],
        ): Promise<Response> => {
            const url = String(input);
            const method = init?.method ?? 'GET';
            const parsedBody =
                typeof init?.body === 'string'
                    ? (() => {
                          try {
                              return JSON.parse(init.body);
                          } catch {
                              return init.body;
                          }
                      })()
                    : init?.body;
            this.requests.push({ url, method, body: parsedBody });
            const intercepted =
                interceptor === undefined ? undefined : await interceptor({ url, method, body: parsedBody });
            if (intercepted !== undefined) return intercepted;
            if (method === 'GET' && url.includes('/api/v1/items/')) {
                const itemId = url.split('/api/v1/items/')[1] ?? '';
                const item = this.items[itemId];
                if (item === undefined) return new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
                return new Response(JSON.stringify({ items: [item] }), { status: 200 });
            }
            if (method === 'POST' && url.endsWith('/api/v1/media_files/presigned_urls')) {
                const req = parsedBody as { full_local_file_path?: string };
                const fileName = String(req.full_local_file_path ?? 'asset');
                return new Response(
                    JSON.stringify({
                        presigned_url: `https://feed.example.com/presign/${fileName}`,
                        media_url: `https://podcast-media.example.test/${fileName}`,
                    }),
                    { status: 201 },
                );
            }
            if (method === 'PUT' && url.includes('/presign/')) return new Response(null, { status: 200 });
            if (method === 'PUT' && url.includes('/api/v1/items/')) {
                const itemId = url.split('/api/v1/items/')[1] ?? '';
                const item = this.items[itemId];
                if (item === undefined) return new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
                this.putCount += 1;
                const body = parsedBody as Record<string, unknown>;
                this.putBodies.push({ itemId, body });
                const updated = this.applyPatch(item, body);
                this.items[itemId] = updated;
                return new Response(JSON.stringify({ ...updated, id: itemId }), { status: 200 });
            }
            // 0581 public artwork verification reads the public page and expected hosted image bytes.
            if (method === 'GET' && url === 'https://feed.example.com/i/ep1/') {
                const item = this.items.EP1 as Record<string, unknown>;
                const micro = (item._microfeed as Record<string, unknown> | undefined) ?? {};
                const seo = (micro.seo as Record<string, unknown> | undefined) ?? {};
                const social = (seo.social_image as Record<string, unknown> | undefined) ?? {};
                const html = `<!doctype html><html><head><link rel="canonical" href="${String(item.url)}"><meta property="og:url" content="${String(item.url)}"><meta name="microfeed:item-id" content="${String(item.id)}"><meta name="microfeed:guid" content="${String(item.guid)}"><meta property="og:image" content="${String(social.url ?? '')}"></head><body><img class="episode-cover" src="${String(item.image ?? '')}">${String(item.content_html ?? '')}</body></html>`;
                return new Response(html, { status: 200, headers: { 'content-type': 'text/html' } });
            }
            if (method === 'GET' && url.startsWith('https://podcast-media.example.test/')) {
                const name = url.split('/').pop() ?? '';
                const bytes: Record<string, Uint8Array> = {
                    'cover.png': artPng(1200, 630, 1),
                    'social.png': artPng(1200, 630, 2),
                    'card-01.png': artPng(1080, 1440, 3),
                    'card-02.png': artPng(1080, 1440, 4),
                };
                const body = bytes[name];
                if (body === undefined) return new Response('missing', { status: 404 });
                return new Response(body, { status: 200, headers: { 'content-type': 'image/png' } });
            }
            return new Response(JSON.stringify({ error: `unexpected ${method} ${url}` }), { status: 500 });
        }) as typeof fetch);
        return { requests: this.requests, restore: () => spy.mockRestore() };
    }
}

function withFeedEnv<T>(fn: () => Promise<T>): Promise<T> {
    const keys = ['MICROFEED_BASE_URL', 'MICROFEED_API_KEY', 'PODCAST_PUB_SEO'];
    const saved: Record<string, string | undefined> = {};
    for (const key of keys) saved[key] = process.env[key];
    process.env.MICROFEED_BASE_URL = 'https://feed.example.com';
    process.env.MICROFEED_API_KEY = 'mf_test_key';
    delete process.env.PODCAST_PUB_SEO;
    return fn().finally(() => {
        for (const [key, value] of Object.entries(saved)) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
    });
}

interface ArtEditionFixture {
    root: string;
    workDir: string;
    queuePath: string;
    storePath: string;
    coverHash: string;
    socialHash: string;
    card1Hash: string;
    card2Hash: string;
    record: ReturnType<typeof buildArtworkStatusRecord>;
    enrollment: Record<string, unknown>;
    cleanup: () => void;
}

function seedArtEdition(
    options: {
        recordOver?: Record<string, unknown>;
        approvedOver?: Record<string, unknown>;
        enrollmentOver?: Record<string, unknown>;
        frozenExclusions?: string[];
        dueFuture?: boolean;
    } = {},
): ArtEditionFixture {
    const root = mkdtempSync(join(tmpdir(), 'kk-art-reconcile-580-'));
    const workDir = join(root, 'work');
    const queuePath = join(root, 'queue.json');
    const storePath = join(root, 'store.db');
    for (const dir of ['23-cover', '25-xhs/cards', '30-variants', '4-safety-variants', '4-publish', '31-publish']) {
        mkdirSync(join(workDir, dir), { recursive: true });
    }
    const coverBytes = artPng(1200, 630, 1);
    const socialBytes = artPng(1200, 630, 2);
    const card1Bytes = artPng(1080, 1440, 3);
    const card2Bytes = artPng(1080, 1440, 4);
    writeFileSync(join(workDir, '23-cover', 'cover.png'), coverBytes);
    writeFileSync(join(workDir, '23-cover', 'social.png'), socialBytes);
    writeFileSync(join(workDir, '25-xhs', 'cards', 'card-01.png'), card1Bytes);
    writeFileSync(join(workDir, '25-xhs', 'cards', 'card-02.png'), card2Bytes);
    writeFileSync(
        join(workDir, '25-xhs', 'cards.json'),
        JSON.stringify({
            cards: [
                { index: '01', copy: '第一张', status: 'rendered' },
                { index: '02', copy: '第二张', status: 'rendered' },
            ],
        }),
    );
    const episodeVariant = JSON.stringify({ title: ART_TITLE, body: 'episode', format: 'text', metadata: {} });
    const articleVariant = JSON.stringify({ title: 'article', body: 'article', format: 'markdown', metadata: {} });
    writeFileSync(join(workDir, '30-variants', 'episode.content.json'), episodeVariant);
    writeFileSync(join(workDir, '30-variants', 'article.content.json'), articleVariant);
    writeFileSync(
        join(workDir, '4-safety-variants', 'safety.json'),
        JSON.stringify({
            status: 'pass',
            digest: 'safety-digest',
            excludedPlatforms: [],
            variants: { episode: shaHex(episodeVariant), article: shaHex(articleVariant) },
        }),
    );
    const bundleText = `${JSON.stringify(
        {
            schemaVersion: 1,
            runId: `${ART_DATE}-${ART_PARENT}`,
            runDate: '2026-11-21',
            ...(options.frozenExclusions
                ? {
                      safety: {
                          status: 'exclude',
                          digest: 'safety-digest',
                          variants: { episode: shaHex(episodeVariant), article: shaHex(articleVariant) },
                          excludedPlatforms: options.frozenExclusions,
                      },
                  }
                : {}),
            parentRunId: ART_PARENT,
            episode: { title: ART_TITLE },
            variants: {
                episode: { path: '30-variants/episode.content.json', sha256: shaHex(episodeVariant) },
                article: { path: '30-variants/article.content.json', sha256: shaHex(articleVariant) },
            },
        },
        null,
        2,
    )}\n`;
    writeFileSync(join(workDir, 'bundle.json'), bundleText);

    const coverHash = shaHex(coverBytes);
    const socialHash = shaHex(socialBytes);
    const card1Hash = shaHex(card1Bytes);
    const card2Hash = shaHex(card2Bytes);
    const snapshot = {
        runDate: ART_DATE,
        reviewerRevision: ART_REV,
        deliveryIdentity: {
            runDate: ART_DATE,
            episodeIdentity: { version: 1, date: ART_DATE, issue: '261121', title: ART_TITLE, status: 'frozen' },
        },
        intent: { cover: true, social: true, cards: ['card-01', 'card-02'] },
        assets: [
            {
                group: 'cover' as const,
                key: 'cover',
                path: '23-cover/cover.png',
                accepted: false,
                sha256: coverHash,
                reason: 'pending',
            },
            {
                group: 'social' as const,
                key: 'social',
                path: '23-cover/social.png',
                accepted: false,
                sha256: socialHash,
                reason: 'pending',
            },
            {
                group: 'cards' as const,
                key: 'card-01',
                path: '25-xhs/cards/card-01.png',
                accepted: false,
                sha256: card1Hash,
                reason: 'pending',
            },
            {
                group: 'cards' as const,
                key: 'card-02',
                path: '25-xhs/cards/card-02.png',
                accepted: false,
                sha256: card2Hash,
                reason: 'pending',
            },
        ],
    };
    const record = {
        ...buildArtworkStatusRecord({
            snapshot,
            parentRunId: ART_PARENT,
            bundleDigest: shaHex(bundleText),
            now: ART_NOW - 30 * 60_000,
        }),
        ...(options.dueFuture === true ? { dueAt: new Date(ART_NOW + 5 * 60_000).toISOString() } : {}),
        ...(options.recordOver ?? {}),
    };
    writeFileSync(join(workDir, ARTWORK_STATUS_REL), JSON.stringify(record));
    const enrollment: Record<string, unknown> = {
        edition: ART_DATE,
        workDir: 'work',
        parentRunId: ART_PARENT,
        itemId: 'EP1',
        guid: 'EP1',
        url: 'https://feed.example.com/i/ep1/',
        revision: ART_REV,
        title: ART_TITLE,
        datePublishedMs: 1725475200000,
        approved: {
            cover: { sha256: coverHash },
            social: { sha256: socialHash, alt: 'social alt' },
            cards: [
                { key: 'card-01', sha256: card1Hash },
                { key: 'card-02', sha256: card2Hash },
            ],
            ...(options.approvedOver ?? {}),
        },
        ...(options.enrollmentOver ?? {}),
    };
    return {
        root,
        workDir,
        queuePath,
        storePath,
        coverHash,
        socialHash,
        card1Hash,
        card2Hash,
        record,
        enrollment,
        cleanup: () => rmSync(root, { recursive: true, force: true }),
    };
}

function pluginRunner(): (inputPath: string, outputPath: string) => Promise<number> {
    return async (inputPath, outputPath) => {
        const payload = JSON.parse(readFileSync(inputPath, 'utf-8')) as {
            title: string;
            body: string;
            format: 'markdown';
            options: Record<string, unknown>;
        };
        const result = await new PodcastPubTransport().publish({
            content: { title: payload.title, body: payload.body, format: payload.format },
            options: payload.options,
        });
        writeFileSync(outputPath, JSON.stringify(result));
        return result.ok ? 0 : 1;
    };
}

describeSuite('0580 reconcile-artwork due step — AC1 R9', () => {
    it('repairs one explicitly enrolled bound episode once, preserves non-owned fields, and writes no other episode or channel', async () => {
        const fx = seedArtEdition();
        await writeArtworkRepairQueue(FIX_FS, fx.queuePath, { schemaVersion: 1, records: [fx.enrollment as never] });
        const control = artEpisodeItem({
            id: 'CONTROL',
            guid: 'CONTROL',
            url: 'https://feed.example.com/i/control/',
            title: 'control episode',
            content_html: '<p>control untouched</p>',
        });
        const feed = new ArtFakeFeed(artEpisodeItem(), control);
        const api = feed.install();
        try {
            const first = await withFeedEnv(() =>
                reconcileArtworkQueue({
                    fs: FIX_FS,
                    queuePath: fx.queuePath,
                    storePath: fx.storePath,
                    now: () => ART_NOW,
                    holder: 'test-runner',
                    runInvoke: pluginRunner(),
                }),
            );
            expect(first.processed).toHaveLength(1);
            expect(first.processed[0]).toMatchObject({
                edition: ART_DATE,
                itemId: 'EP1',
                revision: ART_REV,
                status: 'reconciled',
                changed: true,
                recordState: 'complete',
                attempt: 1,
                dueAt: null,
            });
            const expected = first.processed[0]?.expectedHostedAssets as Record<string, unknown>;
            expect(expected.cover).toMatchObject({
                url: 'https://podcast-media.example.test/cover.png',
                sha256: fx.coverHash,
            });
            expect(expected.social).toMatchObject({
                url: 'https://podcast-media.example.test/social.png',
                sha256: fx.socialHash,
                width: 1200,
                height: 630,
                alt: 'social alt',
            });
            expect(expected.cards).toEqual([
                expect.objectContaining({
                    index: 1,
                    key: 'card-01',
                    url: 'https://podcast-media.example.test/card-01.png',
                    sha256: fx.card1Hash,
                }),
                expect.objectContaining({
                    index: 2,
                    key: 'card-02',
                    url: 'https://podcast-media.example.test/card-02.png',
                    sha256: fx.card2Hash,
                }),
            ]);
            expect(first.processed[0]?.write).toMatchObject({ performed: true, confirmed: true });
            expect(first.processed[0]?.readback).toMatchObject({ available: true, matchesExpected: true });

            const episode = feed.items.EP1 as Record<string, unknown>;
            const html = String(episode.content_html);
            expect(html.match(/<div class="kk-cards">/g)?.length).toBe(1);
            expect(html).toContain('https://podcast-media.example.test/card-01.png');
            expect(html).toContain('https://podcast-media.example.test/card-02.png');
            expect(html.indexOf('card-01.png')).toBeLessThan(html.indexOf('card-02.png'));
            expect(html).not.toContain('旧卡片');
            expect(html).toContain('<p>intro</p>');
            expect(html).toContain('<p>editorial note</p>');
            expect(html).toContain(ART_ARTICLE_LINK);
            expect(html).toContain('<p>after notes</p>');
            expect(episode.guid).toBe('EP1');
            expect(episode.title).toBe(ART_TITLE);
            expect(episode.date_published_ms).toBe(1725475200000);
            expect(episode.attachments).toEqual([
                {
                    category: 'audio',
                    url: 'https://media.example.test/audio/ep1.mp3',
                    mime_type: 'audio/mpeg',
                    size_in_bytes: 99,
                },
            ]);
            expect(episode.image).toBe('https://podcast-media.example.test/cover.png');
            const micro = episode._microfeed as Record<string, unknown>;
            expect(micro['itunes:title']).toBe('第261121期');
            expect(micro['itunes:season']).toBe(3);
            expect(micro['itunes:episode']).toBe(42);
            const seo = micro.seo as Record<string, unknown>;
            expect(seo.title).toBe('SEO title preserved');
            expect(seo.description).toBe('SEO description preserved');
            expect(seo.social_image).toEqual({
                url: 'https://podcast-media.example.test/social.png',
                width: 1200,
                height: 630,
                mime_type: 'image/png',
                alt: 'social alt',
            });
            expect(feed.putCount).toBe(1);
            expect(Object.keys(feed.putBodies[0]?.body ?? {}).sort()).toEqual(['_microfeed', 'content_html', 'image']);
            expect(feed.items.CONTROL).toEqual(control);
            expect(feed.requests.filter((r) => r.url.includes('CONTROL'))).toEqual([]);
            expect(feed.requests.filter((r) => r.method === 'POST' && r.url.endsWith('/api/v1/items'))).toEqual([]);
            expect(feed.requests.filter((r) => r.method === 'GET' && r.url.includes('/api/v1/items/')).length).toBe(3);
            expect(feed.requests.filter((r) => r.method === 'GET').length).toBe(8);
            expect(feed.requests.filter((r) => r.method === 'POST').length).toBe(4);
            expect(feed.requests.filter((r) => r.method === 'PUT').length).toBe(5);

            const statusRecord = JSON.parse(readFileSync(join(fx.workDir, ARTWORK_STATUS_REL), 'utf-8')) as {
                state: string;
                attempt: number;
                maxAttempts: number;
                nextAction: string;
                dueAt: string | null;
                reviewerRevision: string;
                assets: Array<{ accepted: boolean; reason?: string }>;
            };
            expect(statusRecord).toMatchObject({
                state: 'complete',
                attempt: 1,
                maxAttempts: ARTWORK_REPAIR_MAX_ATTEMPTS,
                nextAction: 'none',
                dueAt: null,
                reviewerRevision: ART_REV,
            });
            expect(statusRecord.assets.every((asset) => asset.accepted)).toBe(true);
            const repairState = await readArtworkRepairState(FIX_FS, fx.workDir);
            expect(repairState).toMatchObject({
                state: 'complete',
                attempt: 1,
                revision: ART_REV,
            });
            expect(repairState?.expectedHostedAssets).toBeDefined();
            expect(repairState?.write).toMatchObject({ confirmed: true });
            expect(repairState?.readback).toMatchObject({ matchesExpected: true });
            expect(repairState?.uploads).toBeDefined();
            expect(repairState?.verification).toMatchObject({ status: 'complete' });
            expect(repairState?.verificationHistory ?? []).toHaveLength(1);
            expect(repairState?.verificationHistory?.[0]?.observedAt).toBe(repairState?.verification?.observedAt);

            // Repeated run over the same explicit enrollment is a no-op: complete skips before any call.
            const requestsBefore = feed.requests.length;
            const repeat = await withFeedEnv(() =>
                reconcileArtworkQueue({
                    fs: FIX_FS,
                    queuePath: fx.queuePath,
                    storePath: fx.storePath,
                    now: () => ART_NOW + 60_000,
                    runInvoke: async () => {
                        throw new Error('must not invoke plugin for a complete record');
                    },
                }),
            );
            expect(repeat.processed[0]).toMatchObject({ status: 'skipped', reason: 'already-complete' });
            expect(feed.requests.length).toBe(requestsBefore);
            expect(feed.putCount).toBe(1);
            expect(
                String((feed.items.EP1 as Record<string, unknown>).content_html).match(/<div class="kk-cards">/g)
                    ?.length,
            ).toBe(1);
        } finally {
            api.restore();
            fx.cleanup();
        }
    });

    it('admits exclude safety evidence with no excluded platforms as the publish path does', async () => {
        const fx = seedArtEdition();
        const safetyPath = join(fx.workDir, '4-safety-variants', 'safety.json');
        writeFileSync(
            safetyPath,
            JSON.stringify({ ...JSON.parse(readFileSync(safetyPath, 'utf-8')), status: 'exclude' }),
        );
        await writeArtworkRepairQueue(FIX_FS, fx.queuePath, { schemaVersion: 1, records: [fx.enrollment as never] });
        const control = artEpisodeItem({ id: 'CONTROL', guid: 'CONTROL', url: 'https://feed.example.com/i/control/' });
        const feed = new ArtFakeFeed(artEpisodeItem(), control);
        const api = feed.install();
        try {
            const first = await withFeedEnv(() =>
                reconcileArtworkQueue({
                    fs: FIX_FS,
                    queuePath: fx.queuePath,
                    storePath: fx.storePath,
                    now: () => ART_NOW,
                    holder: 'test-runner',
                    runInvoke: pluginRunner(),
                }),
            );
            expect(first.processed[0]).toMatchObject({ status: 'reconciled', changed: true, recordState: 'complete' });
        } finally {
            api.restore();
            fx.cleanup();
        }
    });

    it('retains verifying partial on stale public artwork, then completes on the existing due schedule without a repeat PUT', async () => {
        const retryDelay = ARTWORK_REPAIR_RETRY_DELAYS_MS[0] ?? 60_000;
        const fx = seedArtEdition();
        await writeArtworkRepairQueue(FIX_FS, fx.queuePath, { schemaVersion: 1, records: [fx.enrollment as never] });
        const feed = new ArtFakeFeed(artEpisodeItem(), artEpisodeItem());
        let stale = true;
        const api = feed.install(({ url, method }) => {
            if (method === 'GET' && url === 'https://feed.example.com/i/ep1/' && stale) {
                return new Response(
                    '<!doctype html><html><head><link rel="canonical" href="https://feed.example.com/i/ep1/"><meta name="microfeed:item-id" content="EP1"><meta name="microfeed:guid" content="EP1"><meta property="og:image" content="https://podcast-media.example.test/default-social.png"></head><body><img class="episode-cover" src="https://podcast-media.example.test/default-cover.png"><div class="kk-cards"><img src="https://podcast-media.example.test/card-01.png"></div></body></html>',
                    { status: 200, headers: { 'content-type': 'text/html' } },
                );
            }
            return undefined;
        });
        try {
            const partial = await withFeedEnv(() =>
                reconcileArtworkQueue({
                    fs: FIX_FS,
                    queuePath: fx.queuePath,
                    storePath: fx.storePath,
                    now: () => ART_NOW,
                    runInvoke: pluginRunner(),
                }),
            );
            expect(partial.processed[0]).toMatchObject({
                status: 'reconciled',
                changed: true,
                recordState: 'verifying',
                attempt: 1,
                dueAt: new Date(ART_NOW + retryDelay).toISOString(),
            });
            expect(partial.processed[0]?.verification).toMatchObject({ status: 'partial' });
            expect(partial.processed[0]?.reason).toContain('cover-mismatch');
            expect(feed.putCount).toBe(1);
            const recordAfterPartial = JSON.parse(readFileSync(join(fx.workDir, ARTWORK_STATUS_REL), 'utf-8')) as {
                state: string;
                nextAction: string;
                dueAt: string | null;
                attempt: number;
            };
            expect(recordAfterPartial).toMatchObject({
                state: 'verifying',
                nextAction: 'verify-artwork',
                attempt: 1,
            });
            const repairAfterPartial = await readArtworkRepairState(FIX_FS, fx.workDir);
            expect(repairAfterPartial).toMatchObject({ state: 'verifying', attempt: 1 });
            expect(repairAfterPartial?.verificationHistory).toHaveLength(1);
            expect(repairAfterPartial?.verification?.discrepancies.map((entry) => entry.code)).toEqual(
                expect.arrayContaining(['cover-mismatch', 'og-image-mismatch', 'missing-cards']),
            );
            const payload = JSON.parse(
                readFileSync(join(fx.workDir, '4-publish', 'artwork-repair.payload.json'), 'utf-8'),
            ) as { options: { verifyPublicArtwork?: boolean } };
            expect(payload.options.verifyPublicArtwork).toBe(true);

            const early = await withFeedEnv(() =>
                reconcileArtworkQueue({
                    fs: FIX_FS,
                    queuePath: fx.queuePath,
                    storePath: fx.storePath,
                    now: () => ART_NOW + 30_000,
                    runInvoke: async () => {
                        throw new Error('must not invoke before the verification retry is due');
                    },
                }),
            );
            expect(early.processed[0]).toMatchObject({ status: 'skipped', reason: 'verifying' });

            stale = false;
            const complete = await withFeedEnv(() =>
                reconcileArtworkQueue({
                    fs: FIX_FS,
                    queuePath: fx.queuePath,
                    storePath: fx.storePath,
                    now: () => ART_NOW + retryDelay,
                    runInvoke: pluginRunner(),
                }),
            );
            expect(complete.processed[0]).toMatchObject({
                status: 'unchanged',
                changed: false,
                recordState: 'complete',
                attempt: 2,
                dueAt: null,
            });
            expect(complete.processed[0]?.verification).toMatchObject({ status: 'complete' });
            // Re-reading the page never repeated the confirmed PUT or asset upload.
            expect(feed.putCount).toBe(1);
            expect(feed.putBodies).toHaveLength(1);
            const recordAfterComplete = JSON.parse(readFileSync(join(fx.workDir, ARTWORK_STATUS_REL), 'utf-8')) as {
                state: string;
                nextAction: string;
                dueAt: string | null;
                attempt: number;
            };
            expect(recordAfterComplete).toMatchObject({
                state: 'complete',
                nextAction: 'none',
                dueAt: null,
                attempt: 2,
            });
            const repairAfterComplete = await readArtworkRepairState(FIX_FS, fx.workDir);
            expect(repairAfterComplete).toMatchObject({ state: 'complete', attempt: 2 });
            expect(repairAfterComplete?.verificationHistory).toHaveLength(2);
            expect(repairAfterComplete?.verificationHistory?.[0]?.status).toBe('partial');
            expect(repairAfterComplete?.verificationHistory?.[1]?.status).toBe('complete');
            expect(Date.parse(repairAfterComplete?.verificationHistory?.[0]?.observedAt ?? '')).toBeLessThan(
                Date.parse(repairAfterComplete?.verificationHistory?.[1]?.observedAt ?? ''),
            );
        } finally {
            api.restore();
            fx.cleanup();
        }
    });

    it('schedules bounded retries after 1, 5 and 15 minutes, then surfaces exhaustion requiring operator action', async () => {
        const fx = seedArtEdition();
        await writeArtworkRepairQueue(FIX_FS, fx.queuePath, { schemaVersion: 1, records: [fx.enrollment as never] });
        let runnerCalls = 0;
        const failingRunner = async (_inputPath: string, outputPath: string): Promise<number> => {
            runnerCalls += 1;
            writeFileSync(
                outputPath,
                JSON.stringify({
                    ok: false,
                    target: 'podcast-pub',
                    error: 'transient',
                    metadata: { status: 'retryable', effect: 'none' },
                }),
            );
            return 1;
        };
        const times: number[] = [];
        let cursor = ART_NOW;
        try {
            for (const step of [1, 2, 3, 4]) {
                const run = await reconcileArtworkQueue({
                    fs: FIX_FS,
                    queuePath: fx.queuePath,
                    storePath: fx.storePath,
                    now: () => cursor,
                    runInvoke: failingRunner,
                });
                const processed = run.processed[0];
                times.push(cursor);
                if (step < 4) {
                    expect(processed).toMatchObject({
                        status: 'retryable',
                        recordState: 'partial',
                        attempt: step,
                    });
                    const expectedDelay = ARTWORK_REPAIR_RETRY_DELAYS_MS[step - 1] as number;
                    expect(processed?.dueAt).toBe(new Date(cursor + expectedDelay).toISOString());
                    cursor = Date.parse(processed?.dueAt ?? '');
                } else {
                    expect(processed).toMatchObject({
                        status: 'retryable',
                        recordState: 'exhausted',
                        attempt: ARTWORK_REPAIR_MAX_ATTEMPTS,
                        dueAt: null,
                    });
                }
            }
            expect((times[1] as number) - (times[0] as number)).toBe(60_000);
            expect((times[2] as number) - (times[1] as number)).toBe(300_000);
            expect((times[3] as number) - (times[2] as number)).toBe(900_000);
            expect(runnerCalls).toBe(4);
            const statusRecord = JSON.parse(readFileSync(join(fx.workDir, ARTWORK_STATUS_REL), 'utf-8')) as {
                state: string;
                nextAction: string;
                dueAt: string | null;
            };
            expect(statusRecord).toMatchObject({ state: 'exhausted', nextAction: 'operator-action', dueAt: null });
            const skipped = await reconcileArtworkQueue({
                fs: FIX_FS,
                queuePath: fx.queuePath,
                storePath: fx.storePath,
                now: () => cursor + 60_000,
                runInvoke: failingRunner,
            });
            expect(skipped.processed[0]).toMatchObject({ status: 'skipped', reason: 'exhausted-operator-action' });
            expect(runnerCalls).toBe(4);
            const repairState = await readArtworkRepairState(FIX_FS, fx.workDir);
            expect(repairState).toMatchObject({
                state: 'exhausted',
                attempt: ARTWORK_REPAIR_MAX_ATTEMPTS,
                dueAt: null,
            });
        } finally {
            fx.cleanup();
        }
    });

    it('reuses uploads by hash after a failed attempt and stays not-due until the scheduled retry', async () => {
        const fx = seedArtEdition();
        await writeArtworkRepairQueue(FIX_FS, fx.queuePath, { schemaVersion: 1, records: [fx.enrollment as never] });
        const feed = new ArtFakeFeed(
            artEpisodeItem(),
            artEpisodeItem({
                id: 'CONTROL',
                guid: 'CONTROL',
                url: 'https://feed.example.com/i/control/',
                title: 'control',
                content_html: '<p>control</p>',
            }),
        );
        let failCardUpload = true;
        let runnerCalls = 0;
        const api = feed.install(({ url, method, body }) => {
            if (method === 'POST' && url.endsWith('/api/v1/media_files/presigned_urls')) {
                const req = body as { full_local_file_path?: string };
                if (failCardUpload && String(req.full_local_file_path).includes('card-02')) {
                    return new Response(JSON.stringify({ error: 'upload rejected' }), { status: 500 });
                }
            }
            return undefined;
        });
        const runner = pluginRunner();
        const countingRunner = async (inputPath: string, outputPath: string): Promise<number> => {
            runnerCalls += 1;
            return runner(inputPath, outputPath);
        };
        try {
            const failed = await withFeedEnv(() =>
                reconcileArtworkQueue({
                    fs: FIX_FS,
                    queuePath: fx.queuePath,
                    storePath: fx.storePath,
                    now: () => ART_NOW,
                    runInvoke: countingRunner,
                }),
            );
            expect(failed.processed[0]).toMatchObject({
                status: 'retryable',
                recordState: 'partial',
                attempt: 1,
                dueAt: new Date(ART_NOW + 60_000).toISOString(),
            });
            expect(feed.putCount).toBe(0);
            const postsFirst = feed.requests.filter((r) => r.method === 'POST' && r.url.includes('presigned')).length;
            expect(postsFirst).toBe(4);
            const stateAfterFail = await readArtworkRepairState(FIX_FS, fx.workDir);
            expect(Object.keys(stateAfterFail?.uploads ?? {}).length).toBe(3);

            const early = await withFeedEnv(() =>
                reconcileArtworkQueue({
                    fs: FIX_FS,
                    queuePath: fx.queuePath,
                    storePath: fx.storePath,
                    now: () => ART_NOW + 30_000,
                    runInvoke: countingRunner,
                }),
            );
            expect(early.processed[0]).toMatchObject({ status: 'skipped', reason: 'not-due' });
            expect(runnerCalls).toBe(1);

            failCardUpload = false;
            const retried = await withFeedEnv(() =>
                reconcileArtworkQueue({
                    fs: FIX_FS,
                    queuePath: fx.queuePath,
                    storePath: fx.storePath,
                    now: () => ART_NOW + 60_000,
                    runInvoke: countingRunner,
                }),
            );
            expect(retried.processed[0]).toMatchObject({ status: 'reconciled', recordState: 'complete', attempt: 2 });
            expect(feed.putCount).toBe(1);
            const postsAfter = feed.requests.filter((r) => r.method === 'POST' && r.url.includes('presigned')).length;
            // Only the one missing card upload ran again: cover/social/card-01 reused by hash.
            expect(postsAfter - postsFirst).toBe(1);
            const html = String((feed.items.EP1 as Record<string, unknown>).content_html);
            expect(html.match(/<div class="kk-cards">/g)?.length).toBe(1);
        } finally {
            api.restore();
            fx.cleanup();
        }
    });

    it('stops on a concurrent edit with conflict for operator review, and refusing a second writer lease prevents mutation', async () => {
        const fx = seedArtEdition();
        await writeArtworkRepairQueue(FIX_FS, fx.queuePath, { schemaVersion: 1, records: [fx.enrollment as never] });
        const control = artEpisodeItem({
            id: 'CONTROL',
            guid: 'CONTROL',
            url: 'https://feed.example.com/i/control/',
            title: 'control',
            content_html: '<p>control</p>',
        });
        const feed = new ArtFakeFeed(artEpisodeItem(), control);
        let reads = 0;
        const api = feed.install(({ url, method }) => {
            if (method === 'GET' && url.endsWith('/api/v1/items/EP1')) {
                reads += 1;
                if (reads === 2) {
                    feed.items.EP1 = {
                        ...(feed.items.EP1 as Record<string, unknown>),
                        content_html: `${artEpisodeHtml()}\n<p>concurrent edit</p>`,
                    };
                }
            }
            return undefined;
        });
        try {
            const raced = await withFeedEnv(() =>
                reconcileArtworkQueue({
                    fs: FIX_FS,
                    queuePath: fx.queuePath,
                    storePath: fx.storePath,
                    now: () => ART_NOW,
                    runInvoke: pluginRunner(),
                }),
            );
            expect(raced.processed[0]).toMatchObject({
                status: 'conflict',
                recordState: 'exhausted',
                attempt: 1,
                dueAt: null,
            });
            expect(feed.putCount).toBe(0);
            expect(String((feed.items.EP1 as Record<string, unknown>).content_html)).toContain('concurrent edit');
            expect(feed.items.CONTROL).toEqual(control);
            expect(feed.requests.some((r) => r.url.includes('CONTROL'))).toBe(false);
            const statusRecord = JSON.parse(readFileSync(join(fx.workDir, ARTWORK_STATUS_REL), 'utf-8')) as {
                state: string;
                nextAction: string;
            };
            expect(statusRecord).toMatchObject({ state: 'exhausted', nextAction: 'operator-action' });
            const repairState = await readArtworkRepairState(FIX_FS, fx.workDir);
            expect(repairState).toMatchObject({ state: 'conflict' });

            const again = await withFeedEnv(() =>
                reconcileArtworkQueue({
                    fs: FIX_FS,
                    queuePath: fx.queuePath,
                    storePath: fx.storePath,
                    now: () => ART_NOW + 60_000,
                    runInvoke: async () => {
                        throw new Error('must not invoke for exhausted record');
                    },
                }),
            );
            expect(again.processed[0]).toMatchObject({ status: 'skipped', reason: 'exhausted-operator-action' });
        } finally {
            api.restore();
            fx.cleanup();
        }

        // Lease held by the same item + revision: deduped skip; different revision: conflict; no provider calls.
        const dedupeFx = seedArtEdition();
        await writeArtworkRepairQueue(FIX_FS, dedupeFx.queuePath, {
            schemaVersion: 1,
            records: [dedupeFx.enrollment as never],
        });
        const store = await openStore({ path: dedupeFx.storePath });
        const sameOwner = JSON.stringify({
            kind: 'artwork-repair',
            itemId: 'EP1',
            revision: ART_REV,
            holder: 'another-worker',
        });
        expect(await store.locks.acquire('artwork-repair:EP1', sameOwner, 300_000, ART_NOW)).toBe(true);
        const heldSame = await reconcileArtworkQueue({
            fs: FIX_FS,
            queuePath: dedupeFx.queuePath,
            storePath: dedupeFx.storePath,
            now: () => ART_NOW,
            runInvoke: async () => {
                throw new Error('must not invoke while lease held');
            },
        });
        expect(heldSame.processed[0]).toMatchObject({ status: 'skipped', reason: 'already-claimed' });

        const otherOwner = JSON.stringify({
            kind: 'artwork-repair',
            itemId: 'EP1',
            revision: 'rev-other',
            holder: 'another-worker',
        });
        expect(await store.locks.acquire('artwork-repair:EP1', otherOwner, 300_000, ART_NOW + 1_000_000)).toBe(true);
        await store.close();
        const heldOther = await reconcileArtworkQueue({
            fs: FIX_FS,
            queuePath: dedupeFx.queuePath,
            storePath: dedupeFx.storePath,
            now: () => ART_NOW + 1_000_000,
            runInvoke: async () => {
                throw new Error('must not invoke while lease held by another revision');
            },
        });
        expect(heldOther.processed[0]).toMatchObject({ status: 'conflict' });
        expect(heldOther.processed[0]?.reason).toContain('per-item lease');
        const statusAfterLease = JSON.parse(readFileSync(join(dedupeFx.workDir, ARTWORK_STATUS_REL), 'utf-8')) as {
            state: string;
        };
        expect(statusAfterLease.state).toBe('partial');
        dedupeFx.cleanup();
    });

    it('stops preflight conflicts and skips non-eligible records without touching the provider', async () => {
        const scenarios: Array<{
            name: string;
            seed: () => ArtEditionFixture;
            expectStatus: string;
            expectReason?: string;
            mutate?: (fx: ArtEditionFixture) => void;
        }> = [
            {
                name: 'frozen exclusion survives replacement of the safety file',
                seed: () => seedArtEdition({ frozenExclusions: ['xiaoyuzhou'] }),
                expectStatus: 'conflict',
                expectReason: 'excludes podcast-pub',
            },
            ...['xiaoyuzhou', 'apple-podcasts', 'podcast-pub'].map((platform) => ({
                name: `podcast excluded via ${platform}`,
                seed: () => seedArtEdition(),
                mutate: (fx: ArtEditionFixture) => {
                    const path = join(fx.workDir, '4-safety-variants', 'safety.json');
                    const prior = JSON.parse(readFileSync(path, 'utf8'));
                    writeFileSync(path, JSON.stringify({ ...prior, status: 'exclude', excludedPlatforms: [platform] }));
                },
                expectStatus: 'conflict',
                expectReason: 'excludes podcast-pub',
            })),
            {
                name: 'safety block',
                seed: () => seedArtEdition(),
                mutate: (fx) => {
                    writeFileSync(
                        join(fx.workDir, '4-safety-variants', 'safety.json'),
                        JSON.stringify({ status: 'block', digest: 'x', excludedPlatforms: [], variants: {} }),
                    );
                },
                expectStatus: 'conflict',
                expectReason: 'not pass',
            },
            {
                name: 'safety missing',
                seed: () => seedArtEdition(),
                mutate: (fx) => {
                    rmSync(join(fx.workDir, '4-safety-variants', 'safety.json'));
                },
                expectStatus: 'conflict',
                expectReason: 'safety evidence is missing',
            },
            {
                name: 'revision mismatch without reapproval',
                seed: () => seedArtEdition({ recordOver: { reviewerRevision: 'rev-old' } }),
                expectStatus: 'conflict',
                expectReason: 'explicit reapproval required',
            },
            {
                name: 'policy state revision mismatch',
                seed: () => seedArtEdition(),
                mutate: (fx) => {
                    writeFileSync(join(fx.workDir, '.review-policy.json'), JSON.stringify({ revision: 'rev-other' }));
                },
                expectStatus: 'conflict',
                expectReason: 'visual review policy state revision',
            },
            {
                name: 'approved hash differs from frozen snapshot',
                seed: () => seedArtEdition({ approvedOver: { cover: { sha256: 'b'.repeat(64) } } }),
                expectStatus: 'conflict',
                expectReason: 'approved hash differs',
            },
            {
                name: 'frozen bundle changed',
                seed: () => seedArtEdition(),
                mutate: (fx) => {
                    writeFileSync(join(fx.workDir, 'bundle.json'), '{"changed":true}\n');
                },
                expectStatus: 'conflict',
                expectReason: 'frozen bundle changed',
            },
            {
                name: 'frozen bundle missing',
                seed: () => seedArtEdition(),
                mutate: (fx) => {
                    rmSync(join(fx.workDir, 'bundle.json'));
                },
                expectStatus: 'conflict',
                expectReason: 'frozen bundle is missing',
            },
            {
                name: 'no approved assets',
                seed: () => seedArtEdition({ approvedOver: { cover: null, social: null, cards: [] } }),
                expectStatus: 'conflict',
                expectReason: 'no approved artwork assets',
            },
            {
                name: 'approved asset not requested by intent',
                seed: () =>
                    seedArtEdition({
                        approvedOver: { cards: [{ key: 'card-99', sha256: 'c'.repeat(64) }] },
                    }),
                expectStatus: 'conflict',
                expectReason: 'not requested by the frozen intent',
            },
            {
                name: 'approved card missing from record',
                seed: () =>
                    seedArtEdition({
                        approvedOver: { cards: [{ key: 'card-03', sha256: 'd'.repeat(64) }] },
                        recordOver: {
                            intent: { cover: true, social: true, cards: ['card-01', 'card-02', 'card-03'] },
                        },
                    }),
                expectStatus: 'conflict',
                expectReason: 'is not a requested asset in the 0579 record',
            },
            {
                name: 'edition mismatch does not mutate the status record',
                seed: () => seedArtEdition({ enrollmentOver: { edition: '20261122' } }),
                expectStatus: 'conflict',
                expectReason: 'enrolled edition',
            },
            {
                name: 'parent mismatch does not mutate the status record',
                seed: () => seedArtEdition({ enrollmentOver: { parentRunId: 'parent-other' } }),
                expectStatus: 'conflict',
                expectReason: 'enrolled parent',
            },
            {
                name: 'not due',
                seed: () => seedArtEdition({ dueFuture: true }),
                expectStatus: 'skipped',
                expectReason: 'not-due',
            },
            {
                name: 'complete record',
                seed: () => {
                    const fx = seedArtEdition();
                    const rec = JSON.parse(readFileSync(join(fx.workDir, ARTWORK_STATUS_REL), 'utf-8')) as {
                        assets: Array<{ accepted: boolean }>;
                    };
                    writeFileSync(
                        join(fx.workDir, ARTWORK_STATUS_REL),
                        JSON.stringify({
                            ...rec,
                            state: 'complete',
                            nextAction: 'none',
                            dueAt: null,
                            assets: rec.assets.map((asset) => ({ ...asset, accepted: true })),
                        }),
                    );
                    return fx;
                },
                expectStatus: 'skipped',
                expectReason: 'already-complete',
            },
            {
                name: 'verifying record not yet due',
                seed: () => seedArtEdition({ recordOver: { state: 'verifying', dueAt: null } }),
                expectStatus: 'skipped',
                expectReason: 'verifying',
            },
            {
                name: 'invalid status record',
                seed: () => seedArtEdition(),
                mutate: (fx) => {
                    writeFileSync(join(fx.workDir, ARTWORK_STATUS_REL), '{broken');
                },
                expectStatus: 'skipped',
                expectReason: 'status-invalid',
            },
            {
                name: 'missing status record',
                seed: () => seedArtEdition(),
                mutate: (fx) => {
                    rmSync(join(fx.workDir, ARTWORK_STATUS_REL));
                },
                expectStatus: 'skipped',
                expectReason: 'no-status-record',
            },
        ];
        for (const scenario of scenarios) {
            const fx = scenario.seed();
            await writeArtworkRepairQueue(FIX_FS, fx.queuePath, {
                schemaVersion: 1,
                records: [fx.enrollment as never],
            });
            scenario.mutate?.(fx);
            const result = await reconcileArtworkQueue({
                fs: FIX_FS,
                queuePath: fx.queuePath,
                storePath: fx.storePath,
                now: () => ART_NOW,
                runInvoke: async () => {
                    throw new Error(`must not invoke plugin for ${scenario.name}`);
                },
            });
            expect(`${scenario.name}:${result.processed[0]?.status}`).toBe(`${scenario.name}:${scenario.expectStatus}`);
            if (scenario.expectReason !== undefined) {
                expect(result.processed[0]?.reason ?? '').toContain(scenario.expectReason);
            }
            if (scenario.name === 'edition mismatch does not mutate the status record') {
                const record = JSON.parse(readFileSync(join(fx.workDir, ARTWORK_STATUS_REL), 'utf-8')) as {
                    state: string;
                };
                expect(record.state).toBe('partial');
            }
            fx.cleanup();
        }
    });

    it('revalidates an explicit new revision when the review policy approval marker authorizes it, and reports a partial approval as partial', async () => {
        const fx = seedArtEdition({
            recordOver: { reviewerRevision: 'rev-old' },
            approvedOver: { social: { sha256: 'f'.repeat(64) } },
        });
        // A mismatched approved hash still fails; then authorize the new revision with a valid hash.
        await writeFileSyncContent(join(fx.workDir, '.review-policy.json'), JSON.stringify({ revision: ART_REV }));
        await writeFileSyncContent(
            join(fx.workDir, 'review-policy-approval.json'),
            JSON.stringify({ revision: ART_REV }),
        );
        await writeArtworkRepairQueue(FIX_FS, fx.queuePath, {
            schemaVersion: 1,
            records: [fx.enrollment as never],
        });
        const bad = await reconcileArtworkQueue({
            fs: FIX_FS,
            queuePath: fx.queuePath,
            storePath: fx.storePath,
            now: () => ART_NOW,
            runInvoke: async () => {
                throw new Error('must not invoke');
            },
        });
        expect(bad.processed[0]?.status).toBe('conflict');
        fx.cleanup();

        // Partial approval (cover only): the record stays partial and the approved asset is marked accepted.
        const partial = seedArtEdition({
            recordOver: { reviewerRevision: 'rev-old', dueAt: new Date(ART_NOW - 1000).toISOString() },
            approvedOver: { social: null, cards: [], cover: { sha256: 'a'.repeat(64) } },
        });
        // Use the real cover hash: rewrite enrollment with the fixture's hash and only cover approved.
        partial.enrollment = {
            ...partial.enrollment,
            approved: { cover: { sha256: partial.coverHash } },
        };
        await writeArtworkRepairQueue(FIX_FS, partial.queuePath, {
            schemaVersion: 1,
            records: [partial.enrollment as never],
        });
        writeFileSync(join(partial.workDir, '.review-policy.json'), JSON.stringify({ revision: ART_REV }));
        writeFileSync(join(partial.workDir, 'review-policy-approval.json'), JSON.stringify({ revision: ART_REV }));
        const store = await openStore({ path: partial.storePath });
        await store.close();
        const record = JSON.parse(readFileSync(join(partial.workDir, ARTWORK_STATUS_REL), 'utf-8')) as {
            assets: Array<{ group: string; key: string; accepted: boolean }>;
        };
        expect(record.assets).toBeDefined();
        const okRunner = async (_inputPath: string, outputPath: string): Promise<number> => {
            writeFileSync(
                outputPath,
                JSON.stringify({
                    ok: true,
                    target: 'podcast-pub',
                    id: 'EP1',
                    metadata: {
                        status: 'unchanged',
                        changed: false,
                        write: {
                            performed: false,
                            confirmed: true,
                            confirmedBy: 'already-applied',
                            effect: 'confirmed',
                            at: new Date().toISOString(),
                        },
                        readback: {
                            available: true,
                            observedAt: new Date().toISOString(),
                            itemSha256: 'f'.repeat(64),
                            matchesExpected: true,
                            item: null,
                        },
                    },
                }),
            );
            return 0;
        };
        const result = await reconcileArtworkQueue({
            fs: FIX_FS,
            queuePath: partial.queuePath,
            storePath: partial.storePath,
            now: () => ART_NOW,
            runInvoke: okRunner,
        });
        expect(result.processed[0]).toMatchObject({ status: 'unchanged', recordState: 'partial', attempt: 1 });
        const updatedRecord = JSON.parse(readFileSync(join(partial.workDir, ARTWORK_STATUS_REL), 'utf-8')) as {
            state: string;
            reviewerRevision: string;
            assets: Array<{ group: string; key: string; accepted: boolean }>;
        };
        expect(updatedRecord.state).toBe('partial');
        expect(updatedRecord.reviewerRevision).toBe(ART_REV);
        expect(updatedRecord.assets.find((asset) => asset.group === 'cover' && asset.key === 'cover')?.accepted).toBe(
            true,
        );
        expect(updatedRecord.assets.find((asset) => asset.group === 'social')?.accepted).toBe(false);
        partial.cleanup();
    });

    it('treats a missing plugin result as an uncertain outcome and exposes the durable state', async () => {
        const fx = seedArtEdition();
        await writeArtworkRepairQueue(FIX_FS, fx.queuePath, { schemaVersion: 1, records: [fx.enrollment as never] });
        try {
            const result = await reconcileArtworkQueue({
                fs: FIX_FS,
                queuePath: fx.queuePath,
                storePath: fx.storePath,
                now: () => ART_NOW,
                runInvoke: async (_inputPath, outputPath) => {
                    writeFileSync(outputPath, '{not json');
                    return 1;
                },
            });
            expect(result.processed[0]).toMatchObject({
                status: 'uncertain',
                recordState: 'partial',
                attempt: 1,
                dueAt: new Date(ART_NOW + 60_000).toISOString(),
            });
            expect(result.processed[0]?.reason).toContain('outcome uncertain');
            const payloadPath = join(fx.workDir, '4-publish', 'artwork-repair.payload.json');
            expect(existsSync(payloadPath)).toBe(true);
            const payload = JSON.parse(readFileSync(payloadPath, 'utf-8')) as {
                options: { operation: string; claim: { itemId: string; revision: string; holder: string } };
            };
            expect(payload.options.operation).toBe('reconcile-artwork');
            expect(payload.options.claim).toEqual({ itemId: 'EP1', revision: ART_REV, holder: expect.any(String) });
            expect(existsSync(join(fx.workDir, ARTWORK_REPAIR_STATE_REL))).toBe(true);
        } finally {
            fx.cleanup();
        }
    });

    it('persists all-upload-success before mutation and handles a durable state with uploads memo from a crash', async () => {
        const fx = seedArtEdition();
        await writeArtworkRepairQueue(FIX_FS, fx.queuePath, { schemaVersion: 1, records: [fx.enrollment as never] });
        // Pre-seed a repair state with an uploads memo (as if a crash happened after uploads).
        await FIX_FS.ensureDir(join(fx.workDir, '4-publish'));
        await FIX_FS.writeFile(
            join(fx.workDir, ARTWORK_REPAIR_STATE_REL),
            JSON.stringify({
                schemaVersion: 1,
                edition: ART_DATE,
                parentRunId: ART_PARENT,
                itemId: 'EP1',
                guid: 'EP1',
                url: 'https://feed.example.com/i/ep1/',
                revision: ART_REV,
                state: 'partial',
                attempt: 0,
                maxAttempts: ARTWORK_REPAIR_MAX_ATTEMPTS,
                dueAt: new Date(ART_NOW - 1000).toISOString(),
                updatedAt: new Date(ART_NOW - 2000).toISOString(),
                uploads: {
                    [fx.coverHash]: { url: 'https://podcast-media.example.test/cover.png', mimeType: 'image/png' },
                    [fx.socialHash]: { url: 'https://podcast-media.example.test/social.png', mimeType: 'image/png' },
                    [fx.card1Hash]: { url: 'https://podcast-media.example.test/card-01.png', mimeType: 'image/png' },
                    [fx.card2Hash]: { url: 'https://podcast-media.example.test/card-02.png', mimeType: 'image/png' },
                },
            }),
        );
        const feed = new ArtFakeFeed(artEpisodeItem(), artEpisodeItem());
        // The item already carries the memoized cover/social URLs from the crashed run; only the
        // incomplete card region changes, with no re-upload and a single content_html PUT.
        feed.items.EP1 = {
            ...(feed.items.EP1 as Record<string, unknown>),
            image: 'https://podcast-media.example.test/cover.png',
            _microfeed: {
                ...((feed.items.EP1 as Record<string, unknown>)._microfeed as Record<string, unknown>),
                seo: {
                    title: 'SEO title preserved',
                    description: 'SEO description preserved',
                    social_image: {
                        url: 'https://podcast-media.example.test/social.png',
                        width: 1200,
                        height: 630,
                        mime_type: 'image/png',
                        alt: 'social alt',
                    },
                },
            },
        };
        // Build the exact expected card region so the fresh read is already reconciled.
        const api = feed.install();
        try {
            const first = await withFeedEnv(() =>
                reconcileArtworkQueue({
                    fs: FIX_FS,
                    queuePath: fx.queuePath,
                    storePath: fx.storePath,
                    now: () => ART_NOW,
                    runInvoke: pluginRunner(),
                }),
            );
            // The item still has the old incomplete card region, so it changes only HTML once; uploads stay memoized.
            expect(first.processed[0]?.status).toBe('reconciled');
            expect(feed.requests.filter((r) => r.method === 'POST').length).toBe(0);
            expect(feed.putCount).toBe(1);
            expect(Object.keys(feed.putBodies[0]?.body ?? {})).toEqual(['content_html']);
        } finally {
            api.restore();
            fx.cleanup();
        }
    });
});

async function writeFileSyncContent(path: string, content: string): Promise<void> {
    await FIX_FS.writeFile(path, content);
}
