import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Doc } from '@gobing-ai/kk-core';
import { createBufferTarget, setDefaultOutputTargets } from '@gobing-ai/ts-utils';
import { PodcastPubTransport } from '../src/index';
import { renderShowNotesHtml, TIMELINE_STYLE } from '../src/show-notes';
import {
    ARTICLE_PLACEHOLDER,
    CARDS_STYLE,
    planCards,
    renderBriefShowNotes,
    stripArticlePlaceholderHtml,
    upsertArticleLinkHtml,
} from '../src/show-notes-brief';

let restoreOutputTargets: (() => void) | undefined;
beforeEach(() => {
    restoreOutputTargets = setDefaultOutputTargets({ stderr: createBufferTarget() });
});
afterEach(() => {
    restoreOutputTargets?.();
    restoreOutputTargets = undefined;
});

const VALID_ENV = { MICROFEED_BASE_URL: 'https://feed.example.com', MICROFEED_API_KEY: 'mf_test_key' };

async function withEnv<T>(env: Record<string, string | undefined>, fn: () => Promise<T>): Promise<T> {
    const keys = ['MICROFEED_BASE_URL', 'MICROFEED_API_KEY', 'PODCAST_PUB_SEO'];
    const saved: Record<string, string | undefined> = {};
    for (const key of keys) {
        saved[key] = process.env[key];
        if (env[key] === undefined) delete process.env[key];
        else process.env[key] = env[key];
    }
    try {
        return await fn();
    } finally {
        for (const [key, value] of Object.entries(saved)) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
    }
}

interface CapturedRequest {
    url: string;
    method: string;
    body: unknown;
}

function installFakeApi(
    routes: Array<{
        match: (req: { url: string; method: string }) => boolean;
        respond: (req: { url: string; method: string; body: unknown }) => Response;
    }>,
): { requests: CapturedRequest[]; restore: () => void } {
    const requests: CapturedRequest[] = [];
    const spy = spyOn(globalThis, 'fetch').mockImplementation((async (
        input: Parameters<typeof fetch>[0],
        init?: Parameters<typeof fetch>[1],
    ): Promise<Response> => {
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
        const captured: CapturedRequest = {
            url: String(input),
            method: init?.method ?? 'GET',
            body: parsedBody,
        };
        requests.push(captured);
        const route = routes.find((r) => r.match({ url: captured.url, method: captured.method }));
        if (!route) throw new Error(`fake API has no route for ${captured.method} ${captured.url}`);
        return route.respond({ url: captured.url, method: captured.method, body: parsedBody });
    }) as typeof fetch);
    return { requests, restore: () => spy.mockRestore() };
}

function doc(over: Partial<Doc> = {}): Doc {
    return {
        id: 'x:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        title: 'Meta 评估 2030 净零目标',
        body: 'AI 数据中心用电推高排放增幅。第二句。',
        sourceUri: 'https://arstechnica.com/story',
        mediaType: 'text/markdown',
        metadata: { brief: 'AI 数据中心用电推高排放增幅。', sourceName: 'arstechnica.com' },
        ...over,
    } as Doc;
}

describe('vertical timeline layout & non-http source round-trip', () => {
    test('renderBriefShowNotes emits vertical axis TIMELINE_STYLE with theme tokens after .kk-tl', () => {
        const { markdown } = renderBriefShowNotes({
            docs: [doc(), doc({ id: 'y:b', title: '第二条' })],
            audioSegments: [
                { duration: 15, transcription: '开场' },
                { duration: 40, transcription: 'Meta 评估 2030 净零目标' },
                { duration: 30, transcription: '第二条' },
            ],
        });
        expect(markdown).toContain(TIMELINE_STYLE);
        expect(TIMELINE_STYLE).toContain('border-left:');
        expect(TIMELINE_STYLE).toContain('.kk-tl-body::before');
        expect(TIMELINE_STYLE).toContain('text-align:right');
        expect(TIMELINE_STYLE).toContain('--mf-accent');
        expect(TIMELINE_STYLE).toContain('--mf-border');
        expect(TIMELINE_STYLE).toContain('--mf-background');
        expect(markdown.indexOf('<style>')).toBeGreaterThan(markdown.indexOf('</div>'));

        const html = renderShowNotesHtml(markdown);
        expect(html).toContain(TIMELINE_STYLE);
        expect(html).not.toContain('&lt;style');
    });

    test('non-http sourceUri keeps <span class="kk-tl-src"> intact through renderShowNotesHtml', () => {
        const { markdown } = renderBriefShowNotes({
            docs: [doc({ sourceUri: 'javascript:alert(1)' })],
        });
        const html = renderShowNotesHtml(markdown);
        expect(html).toContain('<div class="kk-tl">');
        expect(html).toContain('<span class="kk-tl-src">来源：arstechnica.com</span>');
        expect(html).not.toContain('&lt;div class="kk-tl"&gt;');
        expect(html).not.toContain('javascript:');
    });
});

describe('article placeholder stripping & idempotent link patching', () => {
    test('stripArticlePlaceholderHtml drops 待文章发布回执 while keeping timeline and cards', () => {
        const { markdown } = renderBriefShowNotes({
            docs: [doc()],
            cards: {
                cards: [{ index: 1, copy: '卡片一', status: 'rendered', url: 'https://cdn.example/c1.png' }],
            },
        });
        const html = renderShowNotesHtml(markdown);
        expect(html).toContain(ARTICLE_PLACEHOLDER);
        const stripped = stripArticlePlaceholderHtml(html);
        expect(stripped).not.toContain('待文章发布回执');
        expect(stripped).toContain('<div class="kk-tl">');
        expect(stripped).toContain('<div class="kk-cards">');
    });

    test('upsertArticleLinkHtml replaces placeholder, inserts before cards when stripped, and is idempotent', () => {
        const url = 'https://surfing.salty.vip/zh/posts/20261121-meta-2030';
        const withPlaceholder = `<div class="kk-tl"></div>\n${TIMELINE_STYLE}\n${ARTICLE_PLACEHOLDER}\n${CARDS_STYLE}\n<div class="kk-cards"></div>`;
        const replaced = upsertArticleLinkHtml(withPlaceholder, url);
        expect(replaced.changed).toBe(true);
        expect(replaced.html).not.toContain('待文章发布回执');
        expect(replaced.html).toContain(`<a href="${url}"`);
        expect(replaced.html.indexOf('完整图文版')).toBeLessThan(replaced.html.indexOf('kk-cards'));

        const noPlaceholderWithCards = stripArticlePlaceholderHtml(withPlaceholder);
        const inserted = upsertArticleLinkHtml(noPlaceholderWithCards, url);
        expect(inserted.changed).toBe(true);
        expect(inserted.html).toContain(`<a href="${url}"`);
        expect(inserted.html.indexOf('完整图文版')).toBeLessThan(inserted.html.indexOf('kk-cards'));

        const second = upsertArticleLinkHtml(inserted.html, url);
        expect(second.changed).toBe(false);
        expect(second.html).toBe(inserted.html);

        const noCards = '<div class="kk-tl"></div>';
        const appended = upsertArticleLinkHtml(noCards, url);
        expect(appended.changed).toBe(true);
        expect(appended.html).toContain(`<a href="${url}"`);
    });
});

describe('card PNG upload in publishEpisode & fail-soft degradation', () => {
    test('planCards retains rendered imagePath and publishEpisode uploads cards to microfeed R2', async () => {
        const dir = join(process.cwd(), '.works/tmp/test-podcast-cards-r2');
        await mkdir(dir, { recursive: true });
        const mp3 = join(dir, 'ep.mp3');
        const c1 = join(dir, 'card-01.png');
        const c2 = join(dir, 'card-02.png');
        await writeFile(mp3, new Uint8Array([1, 2, 3, 4]));
        await writeFile(c1, new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1]));
        await writeFile(c2, new Uint8Array([0x89, 0x50, 0x4e, 0x47, 2]));

        const cardsManifest = {
            cards: [
                { index: '01', copy: '第一张卡片', status: 'rendered', imagePath: c1 },
                { index: '02', copy: '第二张卡片失败', status: 'rendered', imagePath: c2 },
                { index: '03', copy: '第三张未渲染', status: 'pending', imagePath: join(dir, 'missing.png') },
            ],
        };
        const planned = planCards(cardsManifest);
        expect(planned.cards[0]?.imagePath).toBe(c1);

        const { markdown } = renderBriefShowNotes({
            docs: [doc()],
            cards: cardsManifest,
        });

        let putHtml = '';
        let imageUploads = 0;
        const api = installFakeApi([
            {
                match: (r) => r.method === 'POST' && r.url.endsWith('/api/v1/items'),
                respond: () => new Response(JSON.stringify({ id: 'ITEM_CARDS' }), { status: 201 }),
            },
            {
                match: (r) => r.method === 'POST' && r.url.endsWith('/api/v1/media_files/presigned_urls'),
                respond: ({ body }) => {
                    const req = body as { category?: string; full_local_file_path?: string };
                    if (req.category === 'image') {
                        imageUploads += 1;
                        if (String(req.full_local_file_path).includes('card-02')) {
                            return new Response(JSON.stringify({ error: 'upload rejected' }), { status: 500 });
                        }
                        return new Response(
                            JSON.stringify({
                                presigned_url: 'https://feed.example.com/presign/card-01',
                                media_url: 'https://podcast-media.example.test/cards/card-01.png',
                            }),
                            { status: 201 },
                        );
                    }
                    return new Response(
                        JSON.stringify({
                            presigned_url: 'https://feed.example.com/presign/audio',
                            media_url: 'https://podcast-media.example.test/audio/ep.mp3',
                        }),
                        { status: 201 },
                    );
                },
            },
            {
                match: (r) => r.method === 'PUT' && r.url.includes('/presign/'),
                respond: () => new Response(null, { status: 200 }),
            },
            {
                match: (r) => r.method === 'PUT' && r.url.endsWith('/api/v1/items/ITEM_CARDS'),
                respond: ({ body }) => {
                    putHtml = String((body as { content_html?: string }).content_html ?? '');
                    return new Response(
                        JSON.stringify({
                            id: 'ITEM_CARDS',
                            url: 'https://feed.example.com/i/test/',
                            status: 'published',
                        }),
                        { status: 200 },
                    );
                },
            },
        ]);

        try {
            const result = await withEnv({ ...VALID_ENV, PODCAST_PUB_SEO: 'false' }, async () =>
                new PodcastPubTransport().publish({
                    content: {
                        title: '第261121期 · 测试',
                        body: markdown,
                        format: 'markdown',
                        metadata: {
                            audioFile: mp3,
                            showNotes: markdown,
                            podcast: { cards: cardsManifest.cards },
                        },
                    },
                }),
            );
            expect(result.ok).toBe(true);
            expect(imageUploads).toBe(2);
            // Card 1 gets an <img> with hosted R2 URL; Card 2/3 degrade to caption-only; placeholder is stripped.
            expect(putHtml).toContain('<img src="https://podcast-media.example.test/cards/card-01.png"');
            expect(putHtml.match(/<img /g)?.length).toBe(1);
            expect(putHtml).toContain('第二张卡片失败');
            expect(putHtml).not.toContain('待文章发布回执');
            const warnings = (result.metadata?.warnings ?? []) as string[];
            expect(warnings.some((w) => w.includes('card 2'))).toBe(true);
        } finally {
            api.restore();
            await rm(dir, { recursive: true, force: true });
        }
    });
});

describe('patch-article-link operation', () => {
    test('patches existing item content_html idempotently without wiping attachments/status', async () => {
        let currentHtml = `<div class="kk-tl"></div>\n${TIMELINE_STYLE}\n${CARDS_STYLE}\n<div class="kk-cards"></div>`;
        let putCount = 0;
        let lastPutBody: Record<string, unknown> | undefined;
        const api = installFakeApi([
            {
                match: (r) => r.method === 'GET' && r.url.endsWith('/api/v1/items/EP1'),
                respond: () =>
                    new Response(
                        JSON.stringify({
                            items: [{ id: 'EP1', url: 'https://feed.example.com/i/ep1/', content_html: currentHtml }],
                        }),
                        { status: 200 },
                    ),
            },
            {
                match: (r) => r.method === 'PUT' && r.url.endsWith('/api/v1/items/EP1'),
                respond: ({ body }) => {
                    putCount += 1;
                    lastPutBody = body as Record<string, unknown>;
                    currentHtml = String(lastPutBody.content_html ?? '');
                    return new Response(
                        JSON.stringify({
                            id: 'EP1',
                            url: 'https://feed.example.com/i/ep1/',
                            content_html: currentHtml,
                        }),
                        { status: 200 },
                    );
                },
            },
        ]);

        try {
            const payload = {
                title: 't',
                body: 'b',
                format: 'markdown' as const,
            };
            const first = await withEnv(VALID_ENV, () =>
                new PodcastPubTransport().publish({
                    content: payload,
                    options: {
                        operation: 'patch-article-link',
                        itemId: 'EP1',
                        postPath: '/srv/surfdash/content/posts/articles/zh/20261121-261121-meta-2030/index.md',
                    },
                }),
            );
            expect(first.ok).toBe(true);
            expect(putCount).toBe(1);
            expect(Object.keys(lastPutBody ?? {})).toEqual(['content_html']);
            expect(currentHtml).toContain('https://surfing.salty.vip/zh/posts/20261121-261121-meta-2030');
            expect(first.metadata?.changed).toBe(true);

            // Second call is a no-op (no PUT).
            const second = await withEnv(VALID_ENV, () =>
                new PodcastPubTransport().publish({
                    content: payload,
                    options: {
                        operation: 'patch-article-link',
                        itemId: 'EP1',
                        postPath: '/srv/surfdash/content/posts/articles/zh/20261121-261121-meta-2030/index.md',
                    },
                }),
            );
            expect(second.ok).toBe(true);
            expect(second.metadata?.changed).toBe(false);
            expect(putCount).toBe(1);

            // Fails loud when neither articleUrl nor postPath is provided.
            const invalid = await withEnv(VALID_ENV, () =>
                new PodcastPubTransport().publish({
                    content: payload,
                    options: { operation: 'patch-article-link', itemId: 'EP1' },
                }),
            );
            expect(invalid.ok).toBe(false);
            expect(invalid.error).toContain('articleUrl');
        } finally {
            api.restore();
        }
    });
});

describe('patch-cards operation', () => {
    test('appends the card region to an already-published episode content_html idempotently', async () => {
        const dir = join(process.cwd(), '.works/tmp/test-podcast-patch-cards');
        await mkdir(dir, { recursive: true });
        const cardPng = join(dir, 'card-01.png');
        await writeFile(cardPng, new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1]));

        const cardsManifest = {
            cards: [{ index: '01', copy: '第一张卡片', status: 'rendered', imagePath: cardPng }],
        };
        let currentHtml = `<div class="kk-tl"></div>\n${TIMELINE_STYLE}\n<p class="kk-tl-more">完整图文版：<a href="https://surfing.salty.vip/zh/posts/x">本期完整文章</a></p>`;
        let putCount = 0;
        let lastPutBody: Record<string, unknown> | undefined;
        const api = installFakeApi([
            {
                match: (r) => r.method === 'GET' && r.url.endsWith('/api/v1/items/EP1'),
                respond: () =>
                    new Response(
                        JSON.stringify({
                            items: [{ id: 'EP1', url: 'https://feed.example.com/i/ep1/', content_html: currentHtml }],
                        }),
                        { status: 200 },
                    ),
            },
            {
                match: (r) => r.method === 'POST' && r.url.endsWith('/api/v1/media_files/presigned_urls'),
                respond: () =>
                    new Response(
                        JSON.stringify({
                            presigned_url: 'https://feed.example.com/presign/card-01',
                            media_url: 'https://podcast-media.example.test/cards/card-01.png',
                        }),
                        { status: 201 },
                    ),
            },
            {
                match: (r) => r.method === 'PUT' && r.url.includes('/presign/'),
                respond: () => new Response(null, { status: 200 }),
            },
            {
                match: (r) => r.method === 'PUT' && r.url.endsWith('/api/v1/items/EP1'),
                respond: ({ body }) => {
                    putCount += 1;
                    lastPutBody = body as Record<string, unknown>;
                    currentHtml = String(lastPutBody.content_html ?? '');
                    return new Response(
                        JSON.stringify({
                            id: 'EP1',
                            url: 'https://feed.example.com/i/ep1/',
                            content_html: currentHtml,
                        }),
                        { status: 200 },
                    );
                },
            },
        ]);

        const payload = { title: 't', body: 'b', format: 'markdown' as const };
        try {
            const first = await withEnv(VALID_ENV, () =>
                new PodcastPubTransport().publish({
                    content: payload,
                    options: { operation: 'patch-cards', itemId: 'EP1', cards: cardsManifest },
                }),
            );
            expect(first.ok).toBe(true);
            expect(putCount).toBe(1);
            expect(Object.keys(lastPutBody ?? {})).toEqual(['content_html']);
            expect(currentHtml).toContain('<div class="kk-cards">');
            expect(currentHtml).toContain('<img src="https://podcast-media.example.test/cards/card-01.png"');
            // The article link paragraph is preserved ahead of the card region.
            expect(currentHtml.indexOf('完整图文版')).toBeLessThan(currentHtml.indexOf('<div class="kk-cards">'));
            expect(first.metadata?.changed).toBe(true);

            // Second call is a no-op (cards already present, no PUT).
            const second = await withEnv(VALID_ENV, () =>
                new PodcastPubTransport().publish({
                    content: payload,
                    options: { operation: 'patch-cards', itemId: 'EP1', cards: cardsManifest },
                }),
            );
            expect(second.ok).toBe(true);
            expect(second.metadata?.changed).toBe(false);
            expect(putCount).toBe(1);

            // Fails loud when no renderable cards are supplied.
            const invalid = await withEnv(VALID_ENV, () =>
                new PodcastPubTransport().publish({
                    content: payload,
                    options: { operation: 'patch-cards', itemId: 'EP1' },
                }),
            );
            expect(invalid.ok).toBe(false);
            expect(invalid.error).toContain('no renderable cards');
        } finally {
            api.restore();
            await rm(dir, { recursive: true, force: true });
        }
    });
});

// ---------------------------------------------------------------------------
// 0580 — reconcile-artwork operation (ADR-075, late artwork update once)
// ---------------------------------------------------------------------------
import { createHash } from 'node:crypto';
import {
    canonicalItemDigest,
    mergeOwnedCardsRegion,
    RECONCILE_OK_STATUSES,
    resolveProviderItemUrl,
} from '../src/reconcile-artwork';
import type { PlannedCard } from '../src/show-notes-brief';

function sha256Bytes(bytes: Uint8Array): string {
    return createHash('sha256').update(bytes).digest('hex');
}

function pngBytes(width: number, height: number, tag = 0): Uint8Array {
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

interface ReconcileFixture {
    dir: string;
    coverPath: string;
    socialPath: string;
    card1Path: string;
    card2Path: string;
    coverHash: string;
    socialHash: string;
    card1Hash: string;
    card2Hash: string;
    cleanup: () => Promise<void>;
}

async function makeReconcileFixture(): Promise<ReconcileFixture> {
    const dir = join(process.cwd(), '.works/tmp/test-podcast-reconcile-artwork');
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
    const coverBytes = pngBytes(1200, 630, 1);
    const socialBytes = pngBytes(1200, 630, 2);
    const card1Bytes = pngBytes(1080, 1440, 3);
    const card2Bytes = pngBytes(1080, 1440, 4);
    const coverPath = join(dir, 'cover.png');
    const socialPath = join(dir, 'social.png');
    const card1Path = join(dir, 'card-01.png');
    const card2Path = join(dir, 'card-02.png');
    await writeFile(coverPath, coverBytes);
    await writeFile(socialPath, socialBytes);
    await writeFile(card1Path, card1Bytes);
    await writeFile(card2Path, card2Bytes);
    return {
        dir,
        coverPath,
        socialPath,
        card1Path,
        card2Path,
        coverHash: sha256Bytes(coverBytes),
        socialHash: sha256Bytes(socialBytes),
        card1Hash: sha256Bytes(card1Bytes),
        card2Hash: sha256Bytes(card2Bytes),
        cleanup: async () => {
            await rm(dir, { recursive: true, force: true });
        },
    };
}

const ARTICLE_LINK =
    '<p class="kk-tl-more">完整图文版：<a href="https://surfing.salty.vip/zh/posts/20261121-meta" target="_blank" rel="noopener">本期完整文章</a></p>';
const INCOMPLETE_REGION =
    '<div class="kk-cards"><figure class="kk-card"><figcaption><span class="kk-card-n">1</span>旧卡片</figcaption></figure></div>';

function initialEpisodeHtml(): string {
    return `<p>intro</p>\n<div class="kk-tl">timeline</div>\n${ARTICLE_LINK}\n${INCOMPLETE_REGION}\n<p>after notes</p>`;
}

function baseEpisode(over: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        id: 'EP1',
        guid: 'EP1',
        url: 'https://feed.example.com/i/ep1/',
        title: '第261121期 · 测试标题',
        content_html: initialEpisodeHtml(),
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

function baseReconcileOptions(fx: ReconcileFixture, over: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        operation: 'reconcile-artwork',
        itemId: 'EP1',
        guid: 'EP1',
        url: 'https://feed.example.com/i/ep1/',
        edition: '20261121',
        parentRunId: 'parent-0579',
        revision: 'rev-0579',
        title: '第261121期 · 测试标题',
        datePublishedMs: 1725475200000,
        claim: { itemId: 'EP1', revision: 'rev-0579', holder: 'test-holder' },
        cover: { path: fx.coverPath, sha256: fx.coverHash },
        social: { path: fx.socialPath, sha256: fx.socialHash, alt: 'social alt' },
        cards: [
            { key: 'card-01', index: 1, path: fx.card1Path, sha256: fx.card1Hash, copy: '第一张', alt: '卡片一' },
            { key: 'card-02', index: 2, path: fx.card2Path, sha256: fx.card2Hash, copy: '第二张', alt: '卡片二' },
        ],
        ...over,
    };
}

/** Stateful fake microfeed item store shared by reconcile tests. */
class FakeMicrofeedState {
    readonly items: Record<string, Record<string, unknown>>;
    readonly requests: Array<{ url: string; method: string; body: unknown }> = [];
    readonly putBodies: Array<{ itemId: string; body: Record<string, unknown> }> = [];
    putCount = 0;

    constructor(episode: Record<string, unknown>, control?: Record<string, unknown>) {
        this.items = { EP1: episode };
        if (control !== undefined) this.items.CONTROL = control;
    }

    record(url: string, method: string, body: unknown): void {
        this.requests.push({ url, method, body });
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
            this.record(url, method, parsedBody);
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
            return new Response(JSON.stringify({ error: `unexpected ${method} ${url}` }), { status: 500 });
        }) as typeof fetch);
        return { requests: this.requests, restore: () => spy.mockRestore() };
    }
}

describe('0580 reconcile-artwork — owned merge helpers', () => {
    test('resolveProviderItemUrl prefers web_url, then url, then fallback', () => {
        expect(resolveProviderItemUrl({ _microfeed: { web_url: 'https://w' }, url: 'https://u' }, 'https://fb')).toBe(
            'https://w',
        );
        expect(resolveProviderItemUrl({ url: 'https://u' }, 'https://fb')).toBe('https://u');
        expect(resolveProviderItemUrl({}, 'https://fb')).toBe('https://fb');
        expect(resolveProviderItemUrl(undefined, 'https://fb')).toBe('https://fb');
    });

    test('canonicalItemDigest is key-order stable and RECONCILE_OK_STATUSES names successes', () => {
        expect(canonicalItemDigest({ b: 2, a: 1 })).toBe(canonicalItemDigest({ a: 1, b: 2 }));
        expect(canonicalItemDigest({ a: 1 })).not.toBe(canonicalItemDigest({ a: 2 }));
        expect(RECONCILE_OK_STATUSES).toEqual(['reconciled', 'unchanged', 'verifying']);
    });

    test('mergeOwnedCardsRegion replaces an incomplete region explicitly and keeps surrounding HTML', () => {
        const cards: PlannedCard[] = [
            { index: 1, alt: 'a1', imageUrl: 'https://media/c1.png', text: '一' },
            { index: 2, alt: 'a2', imageUrl: 'https://media/c2.png', text: '二' },
        ];
        const first = mergeOwnedCardsRegion(initialEpisodeHtml(), cards);
        expect(first.changed).toBe(true);
        expect(first.regions).toBe(1);
        expect(first.incomplete).toBe(true);
        expect(first.html).toContain('<p>intro</p>');
        expect(first.html).toContain(ARTICLE_LINK);
        expect(first.html).toContain('<p>after notes</p>');
        expect(first.html).toContain('https://media/c1.png');
        expect(first.html).toContain('https://media/c2.png');
        expect(first.html.indexOf('https://media/c1.png')).toBeLessThan(first.html.indexOf('https://media/c2.png'));
        expect(first.html).not.toContain('旧卡片');
        expect(first.html.match(/<div class="kk-cards">/g)?.length).toBe(1);

        const second = mergeOwnedCardsRegion(first.html, cards);
        expect(second.changed).toBe(false);
        expect(second.incomplete).toBe(false);
        expect(second.html).toBe(first.html);
    });

    test('mergeOwnedCardsRegion appends to empty notes, dedupes duplicate regions, and leaves zero cards alone', () => {
        const cards: PlannedCard[] = [{ index: 1, alt: 'a1', imageUrl: 'https://media/c1.png', text: '一' }];
        const appended = mergeOwnedCardsRegion(`${ARTICLE_LINK}`, cards);
        expect(appended.changed).toBe(true);
        expect(appended.regions).toBe(0);
        expect(appended.html.indexOf('完整图文版')).toBeLessThan(appended.html.indexOf('<div class="kk-cards">'));
        expect(appended.html).toContain(TIMELINE_STYLE.length > 0 ? 'kk-cards' : '');
        expect(mergeOwnedCardsRegion('', cards).html.startsWith(CARDS_STYLE)).toBe(true);

        const duplicate = `${appended.html}\n${appended.html.slice(appended.html.indexOf(CARDS_STYLE))}`;
        const deduped = mergeOwnedCardsRegion(duplicate, cards);
        expect(deduped.changed).toBe(true);
        expect(deduped.regions).toBe(2);
        expect(deduped.html.match(/<div class="kk-cards">/g)?.length).toBe(1);

        const markerRegion = `<p>x</p>\n<!--kk:cards-->\n${CARDS_STYLE}\n<div class="kk-cards">stale</div>\n<!--/kk:cards-->`;
        const marker = mergeOwnedCardsRegion(markerRegion, cards);
        expect(marker.changed).toBe(true);
        expect(marker.html).not.toContain('<!--kk:cards-->');
        expect(marker.html).toContain('https://media/c1.png');

        const unchanged = mergeOwnedCardsRegion('<p>no cards</p>', []);
        expect(unchanged).toEqual({ html: '<p>no cards</p>', changed: false, regions: 0, incomplete: false });
    });
});

describe('0580 reconcile-artwork operation', () => {
    test('repairs one bound episode exactly once, preserves all non-owned fields, and never touches a control item', async () => {
        const fx = await makeReconcileFixture();
        const control = baseEpisode({
            id: 'CONTROL',
            guid: 'CONTROL',
            url: 'https://feed.example.com/i/control/',
            title: 'control episode',
            content_html: '<p>control untouched</p>',
        });
        const state = new FakeMicrofeedState(baseEpisode(), control);
        const api = state.install();
        try {
            const first = await withEnv(VALID_ENV, () =>
                new PodcastPubTransport().publish({
                    content: { title: 't', body: 'b', format: 'markdown' },
                    options: baseReconcileOptions(fx),
                }),
            );
            expect(first.ok).toBe(true);
            expect(first.metadata?.status).toBe('reconciled');
            expect(first.metadata?.changed).toBe(true);
            expect(first.metadata?.write).toMatchObject({
                performed: true,
                confirmed: true,
                confirmedBy: 'provider-response',
            });
            expect(first.metadata?.readback).toMatchObject({ available: true, matchesExpected: true });
            const expected = first.metadata?.expectedHostedAssets as Record<string, unknown>;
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
            expect(expected.regionSha256).toMatch(/^[0-9a-f]{64}$/);

            const item = state.items.EP1 as Record<string, unknown>;
            const html = String(item.content_html);
            expect(html.match(/<div class="kk-cards">/g)?.length).toBe(1);
            expect(html).toContain('https://podcast-media.example.test/card-01.png');
            expect(html).toContain('https://podcast-media.example.test/card-02.png');
            expect(html).not.toContain('旧卡片');
            expect(html).toContain('<p>intro</p>');
            expect(html).toContain(ARTICLE_LINK);
            expect(html).toContain('<p>after notes</p>');
            expect(item.guid).toBe('EP1');
            expect(item.title).toBe('第261121期 · 测试标题');
            expect(item.date_published_ms).toBe(1725475200000);
            expect(item.attachments).toEqual([
                {
                    category: 'audio',
                    url: 'https://media.example.test/audio/ep1.mp3',
                    mime_type: 'audio/mpeg',
                    size_in_bytes: 99,
                },
            ]);
            expect(item.image).toBe('https://podcast-media.example.test/cover.png');
            const micro = item._microfeed as Record<string, unknown>;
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
            // Only owned fields were sent; nothing else was created or written.
            expect(state.putCount).toBe(1);
            expect(state.putBodies[0]?.itemId).toBe('EP1');
            expect(Object.keys(state.putBodies[0]?.body ?? {}).sort()).toEqual(['_microfeed', 'content_html', 'image']);
            const putMicrofeed = state.putBodies[0]?.body._microfeed as Record<string, unknown> | undefined;
            expect(Object.keys((putMicrofeed?.seo ?? {}) as Record<string, unknown>)).toEqual(['social_image']);
            expect(state.items.CONTROL).toEqual(control);
            expect(state.requests.filter((r) => r.method === 'POST' && r.url.endsWith('/api/v1/items'))).toEqual([]);
            expect(state.requests.filter((r) => r.url.includes('CONTROL'))).toEqual([]);
            const firstRequests = state.requests.length;
            expect(state.requests.filter((r) => r.method === 'GET').length).toBe(3);
            expect(state.requests.filter((r) => r.method === 'POST').length).toBe(4);
            expect(state.requests.filter((r) => r.method === 'PUT').length).toBe(5);

            // Repeating with the persisted uploads memo is a no-op: no uploads and no second PUT.
            const uploaded = first.metadata?.uploads as Record<string, unknown>;
            const second = await withEnv(VALID_ENV, () =>
                new PodcastPubTransport().publish({
                    content: { title: 't', body: 'b', format: 'markdown' },
                    options: baseReconcileOptions(fx, { uploaded }),
                }),
            );
            expect(second.ok).toBe(true);
            expect(second.metadata?.status).toBe('unchanged');
            expect(second.metadata?.changed).toBe(false);
            expect(second.metadata?.write).toMatchObject({ performed: false, confirmedBy: 'already-applied' });
            expect(state.putCount).toBe(1);
            expect(state.requests.length).toBe(firstRequests + 1);
            expect(state.requests.at(-1)?.method).toBe('GET');
            expect(
                String((state.items.EP1 as Record<string, unknown>).content_html).match(/<div class="kk-cards">/g)
                    ?.length,
            ).toBe(1);
        } finally {
            api.restore();
            await fx.cleanup();
        }
    });

    test('loses the update response, reconciles by readback without retry PUT, and repeats without a duplicate region', async () => {
        const fx = await makeReconcileFixture();
        const state = new FakeMicrofeedState(baseEpisode());
        let losePut = true;
        const api = state.install(({ url, method, body }) => {
            if (method === 'PUT' && url.includes('/api/v1/items/EP1') && losePut) {
                losePut = false;
                // The provider applied the write but the response was lost.
                const patch = body as Record<string, unknown>;
                state.items.EP1 = state.applyPatch(state.items.EP1 as Record<string, unknown>, patch);
                state.putBodies.push({ itemId: 'EP1', body: patch });
                state.putCount += 1;
                throw new Error('connection reset after write');
            }
            return undefined;
        });
        try {
            const first = await withEnv(VALID_ENV, () =>
                new PodcastPubTransport().publish({
                    content: { title: 't', body: 'b', format: 'markdown' },
                    options: baseReconcileOptions(fx),
                }),
            );
            expect(first.ok).toBe(true);
            expect(first.metadata?.status).toBe('reconciled');
            expect(first.metadata?.write).toMatchObject({ performed: true, confirmed: true, confirmedBy: 'readback' });
            expect(first.metadata?.readback).toMatchObject({ available: true, matchesExpected: true });
            expect(state.putCount).toBe(1);
            const html = String((state.items.EP1 as Record<string, unknown>).content_html);
            expect(html.match(/<div class="kk-cards">/g)?.length).toBe(1);
            expect(html).toContain('https://podcast-media.example.test/card-01.png');
            expect(String((state.items.EP1 as Record<string, unknown>).title)).toBe('第261121期 · 测试标题');
            expect(
                ((state.items.EP1 as Record<string, unknown>).attachments as Array<Record<string, unknown>>)[0]?.url,
            ).toBe('https://media.example.test/audio/ep1.mp3');
            expect(html).toContain('https://surfing.salty.vip/zh/posts/20261121-meta');

            const uploaded = first.metadata?.uploads as Record<string, unknown>;
            const repeat = await withEnv(VALID_ENV, () =>
                new PodcastPubTransport().publish({
                    content: { title: 't', body: 'b', format: 'markdown' },
                    options: baseReconcileOptions(fx, { uploaded }),
                }),
            );
            expect(repeat.ok).toBe(true);
            expect(repeat.metadata?.status).toBe('unchanged');
            expect(state.putCount).toBe(1);
            expect(
                String((state.items.EP1 as Record<string, unknown>).content_html).match(/<div class="kk-cards">/g)
                    ?.length,
            ).toBe(1);
        } finally {
            api.restore();
            await fx.cleanup();
        }
    });

    test('stops with conflict on a concurrent edit, never overwrites the edited episode, and leaves the control unchanged', async () => {
        const fx = await makeReconcileFixture();
        const control = baseEpisode({
            id: 'CONTROL',
            guid: 'CONTROL',
            url: 'https://feed.example.com/i/control/',
            content_html: '<p>control</p>',
        });
        const state = new FakeMicrofeedState(baseEpisode(), control);
        let episodeReads = 0;
        const api = state.install(({ url, method }) => {
            if (method === 'GET' && url.endsWith('/api/v1/items/EP1')) {
                episodeReads += 1;
                if (episodeReads === 2) {
                    // A concurrent editor changed the episode while uploads were in flight.
                    state.items.EP1 = {
                        ...(state.items.EP1 as Record<string, unknown>),
                        content_html: `${initialEpisodeHtml()}\n<p>concurrent edit</p>`,
                    };
                }
            }
            return undefined;
        });
        try {
            const result = await withEnv(VALID_ENV, () =>
                new PodcastPubTransport().publish({
                    content: { title: 't', body: 'b', format: 'markdown' },
                    options: baseReconcileOptions(fx),
                }),
            );
            expect(result.ok).toBe(false);
            expect(result.metadata?.status).toBe('conflict');
            expect(result.error).toContain('changed concurrently');
            expect(state.putCount).toBe(0);
            expect(state.items.EP1).toMatchObject({
                title: '第261121期 · 测试标题',
                image: 'https://cdn.example.test/default-cover.png',
            });
            expect(String((state.items.EP1 as Record<string, unknown>).content_html)).toContain('concurrent edit');
            expect(state.items.CONTROL).toEqual(control);
            expect(state.requests.some((r) => r.url.includes('CONTROL'))).toBe(false);
        } finally {
            api.restore();
            await fx.cleanup();
        }
    });

    test('merges owned fields onto an already-edited episode while preserving the concurrent non-owned edit', async () => {
        const fx = await makeReconcileFixture();
        const edited = baseEpisode({
            title: 'edited title before repair',
            content_html: `${initialEpisodeHtml()}\n<p>editorial note</p>`,
        });
        const state = new FakeMicrofeedState(edited);
        const api = state.install();
        try {
            const result = await withEnv(VALID_ENV, () =>
                new PodcastPubTransport().publish({
                    content: { title: 't', body: 'b', format: 'markdown' },
                    options: baseReconcileOptions(fx, { title: 'edited title before repair' }),
                }),
            );
            expect(result.ok).toBe(true);
            expect(String((state.items.EP1 as Record<string, unknown>).title)).toBe('edited title before repair');
            expect(String((state.items.EP1 as Record<string, unknown>).content_html)).toContain('editorial note');
            expect(String((state.items.EP1 as Record<string, unknown>).content_html)).toContain(
                'https://podcast-media.example.test/card-01.png',
            );
            expect(state.putCount).toBe(1);
        } finally {
            api.restore();
            await fx.cleanup();
        }
    });

    test('stops before uploading when the bound item revision no longer matches', async () => {
        const fx = await makeReconcileFixture();
        const state = new FakeMicrofeedState(baseEpisode());
        const api = state.install();
        try {
            const result = await withEnv(VALID_ENV, () =>
                new PodcastPubTransport().publish({
                    content: { title: 't', body: 'b', format: 'markdown' },
                    options: baseReconcileOptions(fx, { expectedItemRevision: 'f'.repeat(64) }),
                }),
            );
            expect(result.ok).toBe(false);
            expect(result.metadata?.status).toBe('conflict');
            expect(result.error).toContain('enrolled revision');
            expect(state.putCount).toBe(0);
            expect(state.requests.filter((r) => r.method === 'POST')).toEqual([]);
        } finally {
            api.restore();
            await fx.cleanup();
        }
    });

    test('rejects missing claim, identity mismatch and approved hash mismatch before any remote write', async () => {
        const fx = await makeReconcileFixture();
        let called = 0;
        const spy = spyOn(globalThis, 'fetch').mockImplementation((async () => {
            called += 1;
            return new Response(JSON.stringify({ items: [] }), { status: 200 });
        }) as unknown as typeof fetch);
        try {
            const noClaim = await withEnv(VALID_ENV, () =>
                new PodcastPubTransport().publish({
                    content: { title: 't', body: 'b', format: 'markdown' },
                    options: baseReconcileOptions(fx, { claim: { itemId: 'EP1', revision: 'other', holder: 'h' } }),
                }),
            );
            expect(noClaim.ok).toBe(false);
            expect(noClaim.metadata?.status).toBe('conflict');
            expect(noClaim.error).toContain('exclusive per-item writer claim');

            const badPayloads: Array<Record<string, unknown>> = [
                { guid: '' },
                { url: '' },
                { edition: '' },
                { parentRunId: '' },
                { revision: '' },
                { claim: undefined },
                { uploaded: { bad: { url: '' } } },
                { uploaded: [] },
                { cover: { path: fx.coverPath, sha256: 'not-a-hash' } },
                { cover: { path: fx.coverPath, sha256: 'a'.repeat(64) } },
                { cover: { path: join(fx.dir, 'missing.png'), sha256: fx.coverHash } },
                { cover: { path: join(fx.dir, 'asset.txt'), sha256: fx.coverHash } },
                { social: { path: fx.socialPath, sha256: 'b'.repeat(64) } },
                { cards: 'not-an-array' },
                { cards: [{ path: fx.card1Path, sha256: 'c'.repeat(64) }] },
            ];
            for (const over of badPayloads) {
                const failed = await withEnv(VALID_ENV, () =>
                    new PodcastPubTransport().publish({
                        content: { title: 't', body: 'b', format: 'markdown' },
                        options: baseReconcileOptions(fx, over),
                    }),
                );
                expect(failed.ok).toBe(false);
                expect(failed.metadata?.status).toBe('conflict');
            }
            // Unsupported extension and invalid social dimensions.
            const textPath = join(fx.dir, 'asset.txt');
            await writeFile(textPath, 'not an image');
            const textHash = sha256Bytes(new TextEncoder().encode('not an image'));
            const extFail = await withEnv(VALID_ENV, () =>
                new PodcastPubTransport().publish({
                    content: { title: 't', body: 'b', format: 'markdown' },
                    options: baseReconcileOptions(fx, { cover: { path: textPath, sha256: textHash } }),
                }),
            );
            expect(extFail.ok).toBe(false);
            const tinyPath = join(fx.dir, 'tiny.png');
            const tiny = pngBytes(10, 10);
            await writeFile(tinyPath, tiny);
            const dimsFail = await withEnv(VALID_ENV, () =>
                new PodcastPubTransport().publish({
                    content: { title: 't', body: 'b', format: 'markdown' },
                    options: baseReconcileOptions(fx, { social: { path: tinyPath, sha256: sha256Bytes(tiny) } }),
                }),
            );
            expect(dimsFail.ok).toBe(false);
            expect(dimsFail.error).toContain('1200×630');
            expect(called).toBe(0);
        } finally {
            spy.mockRestore();
            await fx.cleanup();
        }
    });

    test('rejects provider identity mismatch (GUID, URL, title, date) with conflict and no write', async () => {
        const fx = await makeReconcileFixture();
        const cases: Array<{ over: Record<string, unknown>; item: Record<string, unknown>; expect: string }> = [
            { over: {}, item: baseEpisode({ guid: 'OTHER-GUID' }), expect: 'GUID' },
            { over: {}, item: baseEpisode({ url: 'https://feed.example.com/i/other/' }), expect: 'URL' },
            { over: {}, item: baseEpisode({ title: 'other title' }), expect: 'title' },
            { over: {}, item: baseEpisode({ date_published_ms: 1 }), expect: 'date' },
            { over: {}, item: baseEpisode({ id: 'OTHER-ID' }), expect: 'item' },
        ];
        for (const testCase of cases) {
            const state = new FakeMicrofeedState(testCase.item);
            const api = state.install();
            try {
                const result = await withEnv(VALID_ENV, () =>
                    new PodcastPubTransport().publish({
                        content: { title: 't', body: 'b', format: 'markdown' },
                        options: baseReconcileOptions(fx, testCase.over),
                    }),
                );
                expect(result.ok).toBe(false);
                expect(result.metadata?.status).toBe('conflict');
                expect(result.error).toContain(testCase.expect);
                expect(state.putCount).toBe(0);
            } finally {
                api.restore();
            }
        }
        // Provider item not found never creates.
        const empty = new FakeMicrofeedState(baseEpisode());
        delete empty.items.EP1;
        const api = empty.install();
        try {
            const missing = await withEnv(VALID_ENV, () =>
                new PodcastPubTransport().publish({
                    content: { title: 't', body: 'b', format: 'markdown' },
                    options: baseReconcileOptions(fx),
                }),
            );
            expect(missing.ok).toBe(false);
            expect(missing.error).toContain('never creates');
        } finally {
            api.restore();
            await fx.cleanup();
        }
    });

    test('requires every upload to succeed before public mutation and reuses hashed uploads', async () => {
        const fx = await makeReconcileFixture();
        const state = new FakeMicrofeedState(baseEpisode());
        let failCardUpload = true;
        const api = state.install(({ url, method, body }) => {
            if (method === 'POST' && url.endsWith('/api/v1/media_files/presigned_urls')) {
                const req = body as { full_local_file_path?: string };
                if (failCardUpload && String(req.full_local_file_path).includes('card-02')) {
                    return new Response(JSON.stringify({ error: 'upload rejected' }), { status: 500 });
                }
            }
            return undefined;
        });
        try {
            const failed = await withEnv(VALID_ENV, () =>
                new PodcastPubTransport().publish({
                    content: { title: 't', body: 'b', format: 'markdown' },
                    options: baseReconcileOptions(fx),
                }),
            );
            expect(failed.ok).toBe(false);
            expect(failed.metadata?.status).toBe('retryable');
            expect(failed.metadata?.effect).toBe('none');
            expect(state.putCount).toBe(0);
            const partialUploads = failed.metadata?.uploads as Record<string, unknown>;
            expect(partialUploads[fx.coverHash]).toBeDefined();
            expect(partialUploads[fx.socialHash]).toBeDefined();
            const postsBeforeRetry = state.requests.filter(
                (r) => r.method === 'POST' && r.url.includes('presigned'),
            ).length;
            expect(postsBeforeRetry).toBe(4);

            failCardUpload = false;
            const retried = await withEnv(VALID_ENV, () =>
                new PodcastPubTransport().publish({
                    content: { title: 't', body: 'b', format: 'markdown' },
                    options: baseReconcileOptions(fx, { uploaded: partialUploads }),
                }),
            );
            expect(retried.ok).toBe(true);
            expect(state.putCount).toBe(1);
            // Only the remaining card was uploaded on retry; cover/social/card-01 were reused by hash.
            expect(state.requests.filter((r) => r.method === 'POST' && r.url.includes('presigned')).length).toBe(
                postsBeforeRetry + 1,
            );
        } finally {
            api.restore();
            await fx.cleanup();
        }
    });

    test('reconciles an uncertain update readback failure, and returns verifying when post-write readback is unavailable', async () => {
        const fx = await makeReconcileFixture();
        const state = new FakeMicrofeedState(baseEpisode());
        let episodeReads = 0;
        let mode: 'uncertain' | 'no-readback' = 'uncertain';
        const api = state.install(({ url, method }) => {
            if (method === 'GET' && url.endsWith('/api/v1/items/EP1')) {
                episodeReads += 1;
                if (mode === 'uncertain' && episodeReads === 3) throw new Error('readback unavailable');
                if (mode === 'no-readback' && episodeReads === 3)
                    throw new Error('readback unavailable after response');
            }
            if (method === 'PUT' && url.endsWith('/api/v1/items/EP1') && mode === 'uncertain') {
                throw new Error('lost write response');
            }
            return undefined;
        });
        try {
            const uncertain = await withEnv(VALID_ENV, () =>
                new PodcastPubTransport().publish({
                    content: { title: 't', body: 'b', format: 'markdown' },
                    options: baseReconcileOptions(fx),
                }),
            );
            expect(uncertain.ok).toBe(false);
            expect(uncertain.metadata?.status).toBe('uncertain');
            expect(uncertain.metadata?.effect).toBe('unknown');
            expect(uncertain.metadata?.readback).toMatchObject({ available: false, item: null });
            expect(uncertain.metadata?.write).toMatchObject({ performed: true, confirmed: false, effect: 'unknown' });
            expect(state.putCount).toBe(0);

            // Repeating with the uploads memo proves the write did not apply, then completes normally.
            mode = 'no-readback';
            episodeReads = 0;
            const uploaded = uncertain.metadata?.uploads as Record<string, unknown>;
            const completed = await withEnv(VALID_ENV, () =>
                new PodcastPubTransport().publish({
                    content: { title: 't', body: 'b', format: 'markdown' },
                    options: baseReconcileOptions(fx, { uploaded }),
                }),
            );
            expect(completed.ok).toBe(true);
            expect(completed.metadata?.status).toBe('verifying');
            expect(completed.metadata?.write).toMatchObject({ performed: true, confirmedBy: 'provider-response' });
            expect(completed.metadata?.readback).toMatchObject({ available: false, matchesExpected: false });
            expect(state.putCount).toBe(1);
        } finally {
            api.restore();
            await fx.cleanup();
        }
    });

    test('marks conflict when the provider applies something other than the expected owned artwork', async () => {
        const fx = await makeReconcileFixture();
        const state = new FakeMicrofeedState(baseEpisode());
        const api = state.install(({ url, method }) => {
            if (method === 'PUT' && url.endsWith('/api/v1/items/EP1')) {
                // Server acknowledges but ignores the merge.
                state.putCount += 1;
                return new Response(JSON.stringify({ ...(state.items.EP1 as Record<string, unknown>), id: 'EP1' }), {
                    status: 200,
                });
            }
            return undefined;
        });
        try {
            const result = await withEnv(VALID_ENV, () =>
                new PodcastPubTransport().publish({
                    content: { title: 't', body: 'b', format: 'markdown' },
                    options: baseReconcileOptions(fx),
                }),
            );
            expect(result.ok).toBe(false);
            expect(result.metadata?.status).toBe('conflict');
            expect(result.error).toContain('readback after update');
            expect(state.putCount).toBe(1);
        } finally {
            api.restore();
            await fx.cleanup();
        }
    });

    test('leaves cards untouched when only cover/social are approved and keeps an incomplete region detectable', async () => {
        const fx = await makeReconcileFixture();
        const state = new FakeMicrofeedState(baseEpisode());
        const api = state.install();
        try {
            const result = await withEnv(VALID_ENV, () =>
                new PodcastPubTransport().publish({
                    content: { title: 't', body: 'b', format: 'markdown' },
                    options: baseReconcileOptions(fx, { cards: undefined }),
                }),
            );
            expect(result.ok).toBe(true);
            expect(state.putBodies[0]?.body).not.toHaveProperty('content_html');
            expect(state.putBodies[0]?.body).toMatchObject({
                image: 'https://podcast-media.example.test/cover.png',
            });
            expect(String((state.items.EP1 as Record<string, unknown>).content_html)).toContain('旧卡片');
        } finally {
            api.restore();
            await fx.cleanup();
        }
    });
});
