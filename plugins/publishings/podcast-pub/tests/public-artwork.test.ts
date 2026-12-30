/**
 * Task 0581 (L6 R10, AC1) — public podcast artwork verification.
 *
 * A loopback HTTP server serves stale HTML, redirects, wrong bytes, placeholders, default covers,
 * HTML masquerading as images, missing/duplicate/wrong-order cards, then the correct fixture.
 * Verification must stay partial on every mismatch, become complete once the fixture matches, and
 * never trigger a repeated provider PUT because an edge cache lagged.
 */
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createBufferTarget, setDefaultOutputTargets } from '@gobing-ai/ts-utils';
import { PodcastPubTransport } from '../src/index';
import {
    expectedArtworkFromPublication,
    isExpectedHostedAssets,
    type VerifyExpectedArtwork,
    type VerifyExpectedCard,
    verifyPodcastArtwork,
} from '../src/public-artwork';
import { renderCardsRegion } from '../src/show-notes-brief';

let restoreOutputTargets: (() => void) | undefined;
beforeEach(() => {
    restoreOutputTargets = setDefaultOutputTargets({ stderr: createBufferTarget() });
});
afterEach(() => {
    restoreOutputTargets?.();
    restoreOutputTargets = undefined;
});

function sha256(value: string | Uint8Array): string {
    return createHash('sha256').update(value).digest('hex');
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

const COVER_BYTES = pngBytes(1200, 630, 1);
const SOCIAL_BYTES = pngBytes(1200, 630, 2);
const CARD1_BYTES = pngBytes(1080, 1440, 3);
const CARD2_BYTES = pngBytes(1080, 1440, 4);
const WRONG_BYTES = pngBytes(1200, 630, 9);
const PLACEHOLDER_BYTES = pngBytes(1, 1, 7);

interface ServedRoute {
    status?: number;
    headers?: Record<string, string>;
    body?: Uint8Array | string;
    location?: string;
    delayMs?: number;
}

interface ServedRequest {
    path: string;
    method: string;
    headers: Record<string, string>;
}

class LoopbackServer {
    readonly routes = new Map<string, ServedRoute>();
    readonly dynamic = new Map<string, () => ServedRoute>();
    readonly requests: ServedRequest[] = [];
    readonly server: ReturnType<typeof Bun.serve>;
    readonly origin: string;

    constructor() {
        this.server = Bun.serve({
            hostname: '127.0.0.1',
            port: 0,
            fetch: async (request) => {
                const url = new URL(request.url);
                this.requests.push({
                    path: `${url.pathname}${url.search}`,
                    method: request.method,
                    headers: Object.fromEntries(request.headers.entries()),
                });
                const dynamicRoute = this.dynamic.get(url.pathname);
                const route = dynamicRoute === undefined ? this.routes.get(url.pathname) : dynamicRoute();
                if (route === undefined) return new Response('missing', { status: 404 });
                if (route.delayMs !== undefined) await Bun.sleep(route.delayMs);
                if (route.location !== undefined) {
                    return new Response(null, {
                        status: route.status ?? 302,
                        headers: { location: route.location, ...(route.headers ?? {}) },
                    });
                }
                return new Response(route.body ?? 'empty', {
                    status: route.status ?? 200,
                    headers: {
                        'content-type': typeof route.body === 'string' ? 'text/html' : 'image/png',
                        ...(route.headers ?? {}),
                    },
                });
            },
        });
        this.origin = `http://127.0.0.1:${this.server.port}`;
    }

    serve(path: string, route: ServedRoute): void {
        this.routes.set(path, route);
    }

    serveDynamic(path: string, route: () => ServedRoute): void {
        this.dynamic.set(path, route);
    }

    stop(): Promise<void> {
        return this.server.stop(true);
    }
}

function cardsRegion(cards: Array<{ index: number; url: string; text: string; alt: string }>): string {
    return renderCardsRegion(
        cards.map((card) => ({
            index: card.index,
            alt: card.alt,
            imageUrl: card.url,
            text: card.text,
        })),
    )
        .replace('<!--kk:cards-->', '')
        .replace('<!--/kk:cards-->', '')
        .trim();
}

interface PageOptions {
    canonical?: string | null;
    ogUrl?: string | null;
    itemId?: string | null;
    guid?: string | null;
    ogImage?: string | null;
    coverUrl?: string | null;
    contentHtml?: string;
    extraMeta?: string;
    extraBody?: string;
}

function publicPage(origin: string, episodeUrl: string, options: PageOptions = {}): string {
    const canonical = options.canonical === undefined ? episodeUrl : options.canonical;
    const ogUrl = options.ogUrl === undefined ? episodeUrl : options.ogUrl;
    const itemId = options.itemId === undefined ? 'EP1' : options.itemId;
    const guid = options.guid === undefined ? 'EP1' : options.guid;
    const coverUrl = options.coverUrl === undefined ? `${origin}/assets/cover.png` : options.coverUrl;
    const ogImage = options.ogImage === undefined ? `${origin}/assets/social.png` : options.ogImage;
    const parts = ['<!doctype html><html><head><title>Episode</title>'];
    if (canonical !== null) parts.push(`<link rel="canonical" href="${canonical}">`);
    if (ogUrl !== null) parts.push(`<meta property="og:url" content="${ogUrl}">`);
    if (itemId !== null) parts.push(`<meta name="microfeed:item-id" content="${itemId}">`);
    if (guid !== null) parts.push(`<meta name="microfeed:guid" content="${guid}">`);
    if (ogImage !== null) parts.push(`<meta property="og:image" content="${ogImage}">`);
    if (options.extraMeta !== undefined) parts.push(options.extraMeta);
    parts.push('</head><body>');
    if (coverUrl !== null) parts.push(`<img class="episode-cover" src="${coverUrl}" alt="cover">`);
    if (options.contentHtml !== undefined) parts.push(options.contentHtml);
    if (options.extraBody !== undefined) parts.push(options.extraBody);
    parts.push('</body></html>');
    return parts.join('\n');
}

function cardUrl(expected: VerifyExpectedArtwork, index: number): string {
    const url = expected.cards[index]?.url;
    if (url === null || url === undefined) throw new Error(`fixture card ${index} has no URL`);
    return url;
}
function serveBaseAssets(server: LoopbackServer): void {
    server.serve('/assets/cover.png', { body: COVER_BYTES });
    server.serve('/assets/social.png', { body: SOCIAL_BYTES });
    server.serve('/assets/card-01.png', { body: CARD1_BYTES });
    server.serve('/assets/card-02.png', { body: CARD2_BYTES });
}

function expectedFor(
    origin: string,
    options: { cards?: boolean; extra?: Partial<VerifyExpectedArtwork> } = {},
): VerifyExpectedArtwork {
    const withCards = options.cards !== false;
    const cards: VerifyExpectedCard[] = withCards
        ? [
              {
                  index: 1,
                  key: 'card-01',
                  url: `${origin}/assets/card-01.png`,
                  sha256: sha256(CARD1_BYTES),
                  mimeType: 'image/png',
                  text: '第一张',
                  alt: '卡片一',
              },
              {
                  index: 2,
                  key: 'card-02',
                  url: `${origin}/assets/card-02.png`,
                  sha256: sha256(CARD2_BYTES),
                  mimeType: 'image/png',
                  text: '第二张',
                  alt: '卡片二',
              },
          ]
        : [];
    const region = withCards
        ? cardsRegion([
              { index: 1, url: `${origin}/assets/card-01.png`, text: '第一张', alt: '卡片一' },
              { index: 2, url: `${origin}/assets/card-02.png`, text: '第二张', alt: '卡片二' },
          ])
        : null;
    return {
        itemId: 'EP1',
        guid: 'EP1',
        url: `${origin}/i/ep1/`,
        cover: { url: `${origin}/assets/cover.png`, sha256: sha256(COVER_BYTES), mimeType: 'image/png' },
        social: {
            url: `${origin}/assets/social.png`,
            sha256: sha256(SOCIAL_BYTES),
            mimeType: 'image/png',
            width: 1200,
            height: 630,
            alt: 'social alt',
        },
        cards,
        cardCount: cards.length,
        regionSha256: region === null ? null : sha256(region),
        ...(options.extra ?? {}),
    };
}

function serveCorrectPage(server: LoopbackServer, episodeUrl: string, expected: VerifyExpectedArtwork): void {
    const contentHtml =
        expected.cards.length > 0
            ? cardsRegion(
                  expected.cards.map((card) => ({
                      index: card.index,
                      url: card.url as string,
                      text: card.text ?? '',
                      alt: card.alt ?? '',
                  })),
              )
            : '';
    server.serve('/i/ep1/', {
        body: publicPage(server.origin, episodeUrl, {
            contentHtml,
            coverUrl: expected.cover?.url ?? null,
            ogImage: expected.social?.url ?? null,
        }),
    });
}

describe('0581 verifyPodcastArtwork — public page and asset checks', () => {
    test('a matching public page with decodable expected assets is complete and credential-free', async () => {
        const server = new LoopbackServer();
        serveBaseAssets(server);
        const expected = expectedFor(server.origin);
        serveCorrectPage(server, expected.url, expected);
        try {
            const observation = await verifyPodcastArtwork(expected, { now: () => 1_700_000_000_000 });
            expect(observation).toMatchObject({
                status: 'complete',
                canonicalUrl: expected.url,
                observedAt: new Date(1_700_000_000_000).toISOString(),
                checks: { identity: true, cover: true, social: true, cards: true, assets: true },
                discrepancies: [],
            });
            expect(observation.assets).toHaveLength(4);
            expect(observation.assets.every((asset) => asset.ok && asset.decoded)).toBe(true);
            expect(observation.assets.map((asset) => asset.role)).toEqual(['cover', 'social', 'cards', 'cards']);
            expect(server.requests).toHaveLength(5);
            expect(server.requests.every((request) => request.method === 'GET')).toBe(true);
            for (const request of server.requests) {
                expect(request.headers.authorization).toBeUndefined();
                expect(request.headers.cookie).toBeUndefined();
                expect(request.headers['cache-control']).toBe('no-cache');
            }
        } finally {
            await server.stop();
        }
    });

    test('stale HTML retains partial and the correct fixture later becomes complete without writes', async () => {
        const server = new LoopbackServer();
        serveBaseAssets(server);
        const expected = expectedFor(server.origin);
        server.serve('/i/ep1/', {
            body: publicPage(server.origin, expected.url, {
                coverUrl: `${server.origin}/assets/default-cover.png`,
                ogImage: `${server.origin}/assets/default-social.png`,
                contentHtml:
                    '<div class="kk-cards"><figure class="kk-card"><img src="' +
                    `${server.origin}/assets/card-01.png` +
                    '"></figure></div>',
            }),
        });
        try {
            const stale = await verifyPodcastArtwork(expected);
            expect(stale.status).toBe('partial');
            expect(stale.checks).toMatchObject({ cover: false, social: false, cards: false });
            expect(stale.discrepancies.map((entry) => entry.code)).toEqual(
                expect.arrayContaining(['cover-mismatch', 'og-image-mismatch', 'missing-cards']),
            );
            serveCorrectPage(server, expected.url, expected);
            const fresh = await verifyPodcastArtwork(expected);
            expect(fresh.status).toBe('complete');
            expect(fresh.discrepancies).toEqual([]);
            // Another due-schedule read after caching stays read-only: only GETs, no writes.
            const counts = server.requests.reduce<Record<string, number>>((acc, request) => {
                acc[request.method] = (acc[request.method] ?? 0) + 1;
                return acc;
            }, {});
            expect(counts.GET).toBeGreaterThan(0);
            expect(counts.PUT).toBeUndefined();
            expect(counts.POST).toBeUndefined();
        } finally {
            await server.stop();
        }
    });

    test('follows an approved same-origin redirect and rejects cross-origin and excessive redirects', async () => {
        const server = new LoopbackServer();
        const other = new LoopbackServer();
        serveBaseAssets(server);
        const expected = expectedFor(server.origin);
        server.serve('/i/ep1/', { location: '/final/ep1/' });
        server.serve('/final/ep1/', {
            body: publicPage(server.origin, expected.url, {
                contentHtml: cardsRegion([
                    { index: 1, url: cardUrl(expected, 0), text: '第一张', alt: '卡片一' },
                    { index: 2, url: cardUrl(expected, 1), text: '第二张', alt: '卡片二' },
                ]),
            }),
        });
        try {
            const followed = await verifyPodcastArtwork(expected);
            expect(followed.status).toBe('complete');
            expect(server.requests.some((request) => request.path === '/final/ep1/')).toBe(true);

            // Cross-origin page redirect: the other server must never be contacted.
            server.serve('/i/ep1/', { location: `${other.origin}/page` });
            const crossOrigin = await verifyPodcastArtwork(expected);
            expect(crossOrigin.status).toBe('partial');
            expect(crossOrigin.discrepancies.map((entry) => entry.code)).toContain('page-redirect-not-approved');
            expect(other.requests).toHaveLength(0);

            // Cross-origin asset redirect is rejected through the same approved-origin rule.
            server.serve('/i/ep1/', {
                body: publicPage(server.origin, expected.url, {
                    contentHtml: cardsRegion([
                        { index: 1, url: cardUrl(expected, 0), text: '第一张', alt: '卡片一' },
                        { index: 2, url: cardUrl(expected, 1), text: '第二张', alt: '卡片二' },
                    ]),
                }),
            });
            server.serve('/assets/cover.png', { location: `${other.origin}/cover.png` });
            const assetRedirect = await verifyPodcastArtwork(expected);
            expect(assetRedirect.status).toBe('partial');
            expect(assetRedirect.discrepancies.map((entry) => entry.code)).toContain('asset-redirect-not-approved');
            expect(other.requests).toHaveLength(0);

            // Excessive redirects are bounded.
            server.serve('/i/ep1/', { location: '/loop' });
            server.serve('/loop', { location: '/loop' });
            const bounded = await verifyPodcastArtwork(expected);
            expect(bounded.status).toBe('partial');
            expect(bounded.discrepancies.map((entry) => entry.code)).toContain('page-too-many-redirects');
        } finally {
            await other.stop();
            await server.stop();
        }
    });

    test('checks canonical identity, GUID and og:url metadata', async () => {
        const server = new LoopbackServer();
        serveBaseAssets(server);
        const expected = expectedFor(server.origin);
        const contentHtml = cardsRegion([
            { index: 1, url: cardUrl(expected, 0), text: '第一张', alt: '卡片一' },
            { index: 2, url: cardUrl(expected, 1), text: '第二张', alt: '卡片二' },
        ]);
        try {
            server.serve('/i/ep1/', {
                body: publicPage(server.origin, expected.url, { canonical: null, contentHtml }),
            });
            expect((await verifyPodcastArtwork(expected)).discrepancies.map((entry) => entry.code)).toContain(
                'canonical-missing',
            );

            server.serve('/i/ep1/', {
                body: publicPage(server.origin, expected.url, {
                    canonical: `${server.origin}/i/other/`,
                    contentHtml,
                }),
            });
            expect((await verifyPodcastArtwork(expected)).discrepancies.map((entry) => entry.code)).toContain(
                'canonical-mismatch',
            );

            server.serve('/i/ep1/', {
                body: publicPage(server.origin, expected.url, {
                    ogUrl: `${server.origin}/i/other/`,
                    contentHtml,
                }),
            });
            expect((await verifyPodcastArtwork(expected)).discrepancies.map((entry) => entry.code)).toContain(
                'og-url-mismatch',
            );

            server.serve('/i/ep1/', {
                body: publicPage(server.origin, expected.url, {
                    itemId: 'EP-OTHER',
                    guid: 'EP-OTHER',
                    contentHtml,
                }),
            });
            expect((await verifyPodcastArtwork(expected)).discrepancies.map((entry) => entry.code)).toContain(
                'identity-mismatch',
            );

            // Relative canonical resolves against the final page URL; body GUID alone is evidence.
            server.serve('/i/ep1/', {
                body: publicPage(server.origin, expected.url, {
                    canonical: '/i/ep1/',
                    itemId: null,
                    guid: null,
                    contentHtml,
                    extraBody: '<p>guid EP1</p>',
                }),
            });
            expect((await verifyPodcastArtwork(expected)).status).toBe('complete');

            // Real microfeed pages expose no id/guid meta: the bound canonical URL is the identity.
            const realShape = expectedFor(server.origin, { extra: { guid: 'GUID-1', itemId: 'EP1' } });
            server.serve('/i/ep1/', {
                body: publicPage(server.origin, realShape.url, {
                    itemId: null,
                    guid: null,
                    contentHtml,
                }),
            });
            expect((await verifyPodcastArtwork(realShape)).status).toBe('complete');

            for (const slash of ['&amp;#x2F;', '&#99999999;']) {
                server.serve('/i/ep1/', {
                    body: publicPage(server.origin, realShape.url, {
                        coverUrl: `${server.origin}${slash}assets/cover.png`,
                        contentHtml,
                    }),
                });
                expect((await verifyPodcastArtwork(realShape)).checks.cover).toBe(false);
            }

            // Microfeed HTML-encodes asset URL slashes in img src attributes.
            const encodedCover = `${server.origin}/assets/cover.png`.replaceAll('/', '&#x2F;');
            server.serve('/i/ep1/', {
                body: publicPage(server.origin, realShape.url, {
                    itemId: null,
                    guid: null,
                    coverUrl: encodedCover,
                    contentHtml,
                }),
            });
            expect((await verifyPodcastArtwork(realShape)).checks.cover).toBe(true);
        } finally {
            await server.stop();
        }
    });

    test('rejects default covers, missing og:image and malformed expected metadata', async () => {
        const server = new LoopbackServer();
        serveBaseAssets(server);
        const expected = expectedFor(server.origin);
        const contentHtml = cardsRegion([
            { index: 1, url: cardUrl(expected, 0), text: '第一张', alt: '卡片一' },
            { index: 2, url: cardUrl(expected, 1), text: '第二张', alt: '卡片二' },
        ]);
        try {
            server.serve('/i/ep1/', {
                body: publicPage(server.origin, expected.url, {
                    coverUrl: `${server.origin}/assets/default-cover.png`,
                    contentHtml,
                }),
            });
            const defaultCover = await verifyPodcastArtwork(expected);
            expect(defaultCover.status).toBe('partial');
            expect(defaultCover.discrepancies.map((entry) => entry.code)).toContain('cover-mismatch');

            server.serve('/i/ep1/', {
                body: publicPage(server.origin, expected.url, { ogImage: null, contentHtml }),
            });
            const noOg = await verifyPodcastArtwork(expected);
            expect(noOg.discrepancies.map((entry) => entry.code)).toContain('og-image-missing');

            server.serve('/i/ep1/', {
                body: publicPage(server.origin, expected.url, {
                    ogImage: `${server.origin}/assets/default-social.png`,
                    contentHtml,
                }),
            });
            const wrongOg = await verifyPodcastArtwork(expected);
            expect(wrongOg.discrepancies.map((entry) => entry.code)).toContain('og-image-mismatch');

            server.serve('/i/ep1/', {
                body: publicPage(server.origin, expected.url, {
                    ogImage: null,
                    coverUrl: null,
                    contentHtml,
                }),
            });
            const noImages = await verifyPodcastArtwork(
                expectedFor(server.origin, {
                    extra: {
                        cover: { url: null, sha256: null },
                        social: { url: null, sha256: null, width: 1200, height: 630, alt: 'alt' },
                    },
                }),
            );
            expect(noImages.discrepancies.map((entry) => entry.code)).toEqual(
                expect.arrayContaining(['cover-missing-url', 'og-image-missing-url', 'missing-asset-url']),
            );

            // Assets without requested cover/social still verify cards and skip absent groups.
            const cardsOnly = expectedFor(server.origin, {
                extra: { cover: null, social: null },
            });
            server.serve('/i/ep1/', {
                body: publicPage(server.origin, expected.url, {
                    coverUrl: null,
                    ogImage: null,
                    contentHtml,
                }),
            });
            expect((await verifyPodcastArtwork(cardsOnly)).status).toBe('complete');
        } finally {
            await server.stop();
        }
    });

    test('requires exactly one ordered kk-cards region and none for a zero-card episode', async () => {
        const server = new LoopbackServer();
        serveBaseAssets(server);
        const expected = expectedFor(server.origin);
        const region = cardsRegion([
            { index: 1, url: cardUrl(expected, 0), text: '第一张', alt: '卡片一' },
            { index: 2, url: cardUrl(expected, 1), text: '第二张', alt: '卡片二' },
        ]);
        const reversed = cardsRegion([
            { index: 1, url: cardUrl(expected, 1), text: '第二张', alt: '卡片二' },
            { index: 2, url: cardUrl(expected, 0), text: '第一张', alt: '卡片一' },
        ]);
        const duplicated = cardsRegion([
            { index: 1, url: cardUrl(expected, 0), text: '第一张', alt: '卡片一' },
            { index: 2, url: cardUrl(expected, 0), text: '第一张', alt: '卡片一' },
        ]);
        const wrongCard = cardsRegion([
            { index: 1, url: `${server.origin}/assets/default-card.png`, text: '第一张', alt: '卡片一' },
            { index: 2, url: cardUrl(expected, 1), text: '第二张', alt: '卡片二' },
        ]);
        const oneCard = cardsRegion([{ index: 1, url: cardUrl(expected, 0), text: '第一张', alt: '卡片一' }]);
        const extraCard = cardsRegion([
            { index: 1, url: cardUrl(expected, 0), text: '第一张', alt: '卡片一' },
            { index: 2, url: cardUrl(expected, 1), text: '第二张', alt: '卡片二' },
            { index: 3, url: `${server.origin}/assets/card-02.png`, text: '第三张', alt: '卡片三' },
        ]);
        try {
            server.serve('/i/ep1/', { body: publicPage(server.origin, expected.url, { contentHtml: '' }) });
            expect((await verifyPodcastArtwork(expected)).discrepancies.map((entry) => entry.code)).toContain(
                'missing-cards',
            );

            server.serve('/i/ep1/', {
                body: publicPage(server.origin, expected.url, { contentHtml: `${region}\n${region}` }),
            });
            expect((await verifyPodcastArtwork(expected)).discrepancies.map((entry) => entry.code)).toContain(
                'duplicate-cards',
            );

            server.serve('/i/ep1/', { body: publicPage(server.origin, expected.url, { contentHtml: reversed }) });
            expect((await verifyPodcastArtwork(expected)).discrepancies.map((entry) => entry.code)).toContain(
                'card-order-mismatch',
            );

            server.serve('/i/ep1/', { body: publicPage(server.origin, expected.url, { contentHtml: wrongCard }) });
            expect((await verifyPodcastArtwork(expected)).discrepancies.map((entry) => entry.code)).toContain(
                'card-mismatch',
            );

            server.serve('/i/ep1/', { body: publicPage(server.origin, expected.url, { contentHtml: oneCard }) });
            expect((await verifyPodcastArtwork(expected)).discrepancies.map((entry) => entry.code)).toContain(
                'missing-cards',
            );

            server.serve('/i/ep1/', { body: publicPage(server.origin, expected.url, { contentHtml: extraCard }) });
            expect((await verifyPodcastArtwork(expected)).discrepancies.map((entry) => entry.code)).toContain(
                'unexpected-cards',
            );

            server.serve('/i/ep1/', { body: publicPage(server.origin, expected.url, { contentHtml: duplicated }) });
            expect((await verifyPodcastArtwork(expected)).discrepancies.map((entry) => entry.code)).toContain(
                'duplicate-cards',
            );

            // Same card URLs but altered captions make the canonical region hash differ.
            const altered = region.replace('第一张', '改过的文案');
            server.serve('/i/ep1/', { body: publicPage(server.origin, expected.url, { contentHtml: altered }) });
            expect((await verifyPodcastArtwork(expected)).discrepancies.map((entry) => entry.code)).toContain(
                'card-region-changed',
            );

            // Missing card URL in the frozen expectation reports both card and asset gaps.
            const missingCardUrl = expectedFor(server.origin, {
                extra: {
                    cards: [
                        {
                            index: 1,
                            key: 'card-01',
                            url: null,
                            sha256: sha256(CARD1_BYTES),
                            text: '第一张',
                            alt: '卡片一',
                        },
                        {
                            index: 2,
                            key: 'card-02',
                            url: expected.cards[1]?.url ?? null,
                            sha256: sha256(CARD2_BYTES),
                            text: '第二张',
                            alt: '卡片二',
                        },
                    ],
                },
            });
            const nullCardResult = await verifyPodcastArtwork(missingCardUrl);
            expect(nullCardResult.discrepancies.map((entry) => entry.code)).toEqual(
                expect.arrayContaining(['card-missing-url', 'missing-asset-url']),
            );

            // Zero-card episode: no region is expected; a stale region is rejected.
            const zeroCards = expectedFor(server.origin, { cards: false });
            server.serve('/i/ep1/', {
                body: publicPage(server.origin, expected.url, { contentHtml: '' }),
            });
            const zeroComplete = await verifyPodcastArtwork(zeroCards);
            expect(zeroComplete.status).toBe('complete');
            expect(zeroComplete.checks.cards).toBe(true);

            server.serve('/i/ep1/', {
                body: publicPage(server.origin, expected.url, {
                    contentHtml: cardsRegion([{ index: 1, url: cardUrl(expected, 0), text: '旧', alt: '旧' }]),
                }),
            });
            const zeroStale = await verifyPodcastArtwork(zeroCards);
            expect(zeroStale.status).toBe('partial');
            expect(zeroStale.discrepancies.map((entry) => entry.code)).toContain('unexpected-cards');
        } finally {
            await server.stop();
        }
    });

    test('rejects wrong bytes, placeholders, HTML masquerading as images and missing reachable assets', async () => {
        const server = new LoopbackServer();
        serveBaseAssets(server);
        const expected = expectedFor(server.origin);
        serveCorrectPage(server, expected.url, expected);
        try {
            server.serve('/assets/cover.png', { body: WRONG_BYTES });
            const wrong = await verifyPodcastArtwork(expected);
            expect(wrong.status).toBe('partial');
            expect(wrong.discrepancies.map((entry) => entry.code)).toContain('hash-mismatch');
            const coverObs = wrong.assets.find((asset) => asset.role === 'cover');
            expect(coverObs).toMatchObject({
                expectedSha256: sha256(COVER_BYTES),
                observedSha256: sha256(WRONG_BYTES),
                decoded: true,
                ok: false,
            });

            server.serve('/assets/cover.png', { body: PLACEHOLDER_BYTES });
            expect((await verifyPodcastArtwork(expected)).discrepancies.map((entry) => entry.code)).toContain(
                'placeholder-image',
            );

            server.serve('/assets/cover.png', { body: '<html>error page</html>' });
            expect((await verifyPodcastArtwork(expected)).discrepancies.map((entry) => entry.code)).toContain(
                'html-masquerading',
            );

            server.serve('/assets/cover.png', { body: 'Internal error, not an image' });
            expect((await verifyPodcastArtwork(expected)).discrepancies.map((entry) => entry.code)).toContain(
                'undecodable-image',
            );

            server.serve('/assets/cover.png', { status: 404, body: 'missing' });
            expect((await verifyPodcastArtwork(expected)).discrepancies.map((entry) => entry.code)).toContain(
                'asset-http-status',
            );

            server.serve('/assets/cover.png', { body: COVER_BYTES });
            server.serve('/assets/social.png', { body: pngBytes(3000, 3000, 2) });
            expect((await verifyPodcastArtwork(expected)).discrepancies.map((entry) => entry.code)).toContain(
                'dimension-mismatch',
            );

            server.serve('/assets/social.png', { body: SOCIAL_BYTES });
            const unknownHash = expectedFor(server.origin, {
                extra: { cover: { url: `${server.origin}/assets/cover.png`, sha256: null } },
            });
            expect((await verifyPodcastArtwork(unknownHash)).discrepancies.map((entry) => entry.code)).toContain(
                'expected-hash-unavailable',
            );

            const bounded = await verifyPodcastArtwork(expected, { maxImageBytes: 10 });
            expect(bounded.discrepancies.map((entry) => entry.code)).toContain('asset-too-large');

            const pageTooLarge = await verifyPodcastArtwork(expected, { maxPageBytes: 10 });
            expect(pageTooLarge.discrepancies.map((entry) => entry.code)).toContain('page-too-large');
        } finally {
            await server.stop();
        }
    });

    test('bounds origins, credentials, scheme, HTTP failures, timeouts and redirect loops', async () => {
        const server = new LoopbackServer();
        serveBaseAssets(server);
        const expected = expectedFor(server.origin);
        serveCorrectPage(server, expected.url, expected);
        try {
            const unapproved = await verifyPodcastArtwork(expected, {
                approvedOrigins: ['https://other.example.test'],
            });
            expect(unapproved.discrepancies.map((entry) => entry.code)).toContain('page-origin-not-approved');

            const credentialed = await verifyPodcastArtwork({
                ...expected,
                url: `http://user:pass@127.0.0.1:${server.server.port}/i/ep1/`,
            });
            expect(credentialed.discrepancies.map((entry) => entry.code)).toContain('page-credentials-in-url');

            const badScheme = await verifyPodcastArtwork({ ...expected, url: 'ftp://example.test/ep1' });
            expect(badScheme.discrepancies.map((entry) => entry.code)).toContain('page-invalid-url');
            expect((await verifyPodcastArtwork({ ...expected, url: 'not a url' })).status).toBe('partial');

            server.serve('/i/ep1/', { status: 500, body: 'boom' });
            const httpError = await verifyPodcastArtwork(expected);
            expect(httpError.discrepancies.map((entry) => entry.code)).toContain('page-http-status');

            server.serve('/i/ep1/', { body: publicPage(server.origin, expected.url), delayMs: 80 });
            const timedOut = await verifyPodcastArtwork(expected, { timeoutMs: 5 });
            expect(timedOut.discrepancies.map((entry) => entry.code)).toContain('page-timeout');

            server.serve('/i/ep1/', { status: 302 });
            const missingLocation = await verifyPodcastArtwork(expected);
            expect(missingLocation.discrepancies.map((entry) => entry.code)).toContain('page-redirect-invalid');

            server.serve('/i/ep1/', { status: 302, location: 'http://bad host/x' });
            const invalidLocation = await verifyPodcastArtwork(expected);
            expect(invalidLocation.discrepancies.map((entry) => entry.code)).toContain('page-redirect-invalid');

            server.serve('/i/ep1/', { location: 'https://unapproved.example.test/x' });
            const unapprovedRedirect = await verifyPodcastArtwork(expected);
            expect(unapprovedRedirect.discrepancies.map((entry) => entry.code)).toContain('page-redirect-not-approved');
        } finally {
            await server.stop();
        }
    });

    test('expectedArtworkFromPublication orders cards, hashes the region and guards metadata shape', () => {
        const origin = 'https://podcast.example.test';
        const card2: VerifyExpectedCard = {
            index: 2,
            key: 'card-02',
            url: `${origin}/card-02.png`,
            sha256: sha256(CARD2_BYTES),
            text: '第二张',
            alt: '卡片二',
        };
        const card1: VerifyExpectedCard = {
            index: 1,
            key: 'card-01',
            url: `${origin}/card-01.png`,
            sha256: sha256(CARD1_BYTES),
            text: '第一张',
            alt: '卡片一',
        };
        const built = expectedArtworkFromPublication({
            itemId: 'EP1',
            guid: 'EP1',
            url: `${origin}/i/ep1/`,
            cover: { url: `${origin}/cover.png`, sha256: null },
            social: null,
            cards: [card2, card1],
        });
        expect(built.cards.map((card) => card.index)).toEqual([1, 2]);
        expect(built.cardCount).toBe(2);
        expect(built.regionSha256).toBe(
            sha256(
                cardsRegion([
                    { index: 1, url: card1.url as string, text: '第一张', alt: '卡片一' },
                    { index: 2, url: card2.url as string, text: '第二张', alt: '卡片二' },
                ]),
            ),
        );
        const zero = expectedArtworkFromPublication({
            itemId: 'EP1',
            guid: 'EP1',
            url: `${origin}/i/ep1/`,
            cover: null,
            social: null,
            cards: [],
        });
        expect(zero).toMatchObject({ cardCount: 0, regionSha256: null, cover: null, social: null });

        expect(isExpectedHostedAssets(built)).toBe(true);
        expect(isExpectedHostedAssets(null)).toBe(false);
        expect(isExpectedHostedAssets([])).toBe(false);
        expect(isExpectedHostedAssets({ itemId: 'EP1' })).toBe(false);
    });
});

const VALID_ENV = {
    MICROFEED_BASE_URL: 'https://feed.example.com',
    MICROFEED_API_KEY: 'mf_test_key',
    PODCAST_PUB_SOCIAL_IMAGE: 'true',
};

async function withEnv<T>(env: Record<string, string | undefined>, fn: () => Promise<T>): Promise<T> {
    const keys = ['MICROFEED_BASE_URL', 'MICROFEED_API_KEY', 'PODCAST_PUB_SEO', 'PODCAST_PUB_SOCIAL_IMAGE'];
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

interface FakeProvider {
    items: Record<string, Record<string, unknown>>;
    uploads: Map<string, { bytes: Uint8Array; mimeType: string }>;
    requests: Array<{ url: string; method: string; body: unknown }>;
    putCount: number;
    restore: () => void;
}

function installFakeProvider(origin: string, realFetch: typeof fetch): FakeProvider {
    const provider: FakeProvider = {
        items: {},
        uploads: new Map(),
        requests: [],
        putCount: 0,
        restore: () => undefined,
    };
    const publicPageUrl = `${origin}/i/ep1/`;
    const spy = spyOn(globalThis, 'fetch').mockImplementation((async (
        input: Parameters<typeof fetch>[0],
        init?: Parameters<typeof fetch>[1],
    ): Promise<Response> => {
        const url = String(input);
        const parsedUrl = new URL(url);
        if (
            url.startsWith(origin) &&
            !parsedUrl.pathname.startsWith('/api/') &&
            !parsedUrl.pathname.startsWith('/presign/')
        ) {
            return realFetch(input, init);
        }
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
        provider.requests.push({ url, method, body: parsedBody });
        if (method === 'POST' && url.endsWith('/api/v1/items')) {
            return new Response(JSON.stringify({ id: 'EP1' }), { status: 201 });
        }
        if (method === 'GET' && url.includes('/api/v1/items/')) {
            const itemId = url.split('/api/v1/items/')[1] ?? '';
            const item = provider.items[itemId];
            if (item === undefined) return new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
            return new Response(JSON.stringify({ items: [item] }), { status: 200 });
        }
        if (method === 'POST' && url.endsWith('/api/v1/media_files/presigned_urls')) {
            const request = parsedBody as { full_local_file_path?: string };
            const fileName = String(request.full_local_file_path ?? 'asset');
            return new Response(
                JSON.stringify({
                    presigned_url: `https://feed.example.com/presign/${fileName}`,
                    media_url: `${origin}/assets/${fileName}`,
                }),
                { status: 201 },
            );
        }
        if (method === 'PUT' && url.includes('/presign/')) {
            const fileName = url.split('/presign/')[1] ?? '';
            const bytes = init?.body instanceof Uint8Array ? init.body : new Uint8Array();
            provider.uploads.set(fileName, { bytes, mimeType: 'image/png' });
            return new Response(null, { status: 200 });
        }
        if (method === 'PUT' && url.includes('/api/v1/items/')) {
            const itemId = url.split('/api/v1/items/')[1] ?? '';
            const body = parsedBody as Record<string, unknown>;
            provider.putCount += 1;
            const existing = provider.items[itemId] ?? {
                id: itemId,
                guid: itemId,
                url: publicPageUrl,
                title: 'Episode',
                content_html: '<p>old page</p>',
                image: `${origin}/assets/default-cover.png`,
                _microfeed: {
                    web_url: publicPageUrl,
                    seo: { social_image: { url: `${origin}/assets/default-social.png` } },
                },
            };
            const next = { ...existing };
            if (typeof body.content_html === 'string') next.content_html = body.content_html;
            if (typeof body.image === 'string') next.image = body.image;
            const micro = body._microfeed as Record<string, unknown> | undefined;
            if (micro !== undefined) {
                const current = (existing._microfeed as Record<string, unknown> | undefined) ?? {};
                const seo = micro.seo as Record<string, unknown> | undefined;
                next._microfeed = {
                    ...current,
                    ...micro,
                    ...(seo === undefined
                        ? {}
                        : {
                              seo: {
                                  ...((current.seo as Record<string, unknown> | undefined) ?? {}),
                                  ...seo,
                              },
                          }),
                };
            }
            provider.items[itemId] = next;
            return new Response(JSON.stringify(next), { status: 200 });
        }
        return new Response(JSON.stringify({ error: `unexpected ${method} ${url}` }), { status: 500 });
    }) as typeof fetch);
    provider.restore = () => spy.mockRestore();
    return provider;
}

function providerFreshHtml(server: LoopbackServer, item: Record<string, unknown>): string {
    const micro = (item._microfeed as Record<string, unknown> | undefined) ?? {};
    const seo = (micro.seo as Record<string, unknown> | undefined) ?? {};
    const social = (seo.social_image as Record<string, unknown> | undefined) ?? {};
    return publicPage(server.origin, `${server.origin}/i/ep1/`, {
        coverUrl: typeof item.image === 'string' && item.image !== '' ? item.image : null,
        ogImage: typeof social.url === 'string' && social.url !== '' ? social.url : null,
        contentHtml: typeof item.content_html === 'string' ? item.content_html : '',
    });
}

function staleProviderHtml(server: LoopbackServer): string {
    return publicPage(server.origin, `${server.origin}/i/ep1/`, {
        coverUrl: `${server.origin}/assets/default-cover.png`,
        ogImage: `${server.origin}/assets/default-social.png`,
        contentHtml: `<div class="kk-cards"><img src="${server.origin}/assets/card-01.png"></div>`,
    });
}

function seedProviderEpisode(provider: FakeProvider, origin: string): void {
    const episodeUrl = `${origin}/i/ep1/`;
    provider.items.EP1 = {
        id: 'EP1',
        guid: 'EP1',
        url: episodeUrl,
        title: 'Episode',
        content_html: '<p>old notes</p>',
        image: `${origin}/assets/default-cover.png`,
        date_published_ms: 1_725_475_200_000,
        _microfeed: {
            web_url: episodeUrl,
            seo: {
                social_image: {
                    url: `${origin}/assets/default-social.png`,
                    width: 1200,
                    height: 630,
                    mime_type: 'image/png',
                    alt: 'old',
                },
            },
        },
    };
}

interface ReconcileFixtureFiles {
    dir: string;
    coverPath: string;
    socialPath: string;
    card1Path: string;
    card2Path: string;
    cleanup: () => Promise<void>;
}

async function makeReconcileFiles(): Promise<ReconcileFixtureFiles> {
    const dir = join(process.cwd(), '.works/tmp/test-public-artwork');
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
    const coverPath = join(dir, 'cover.png');
    const socialPath = join(dir, 'social.png');
    const card1Path = join(dir, 'card-01.png');
    const card2Path = join(dir, 'card-02.png');
    await writeFile(coverPath, COVER_BYTES);
    await writeFile(socialPath, SOCIAL_BYTES);
    await writeFile(card1Path, CARD1_BYTES);
    await writeFile(card2Path, CARD2_BYTES);
    return {
        dir,
        coverPath,
        socialPath,
        card1Path,
        card2Path,
        cleanup: () => rm(dir, { recursive: true, force: true }),
    };
}

function baseReconcileOptions(fx: ReconcileFixtureFiles, over: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        operation: 'reconcile-artwork',
        itemId: 'EP1',
        guid: 'EP1',
        url: 'https://feed.example.com/i/ep1/',
        edition: '20261228',
        parentRunId: 'parent-0581',
        revision: 'rev-0581',
        claim: { itemId: 'EP1', revision: 'rev-0581', holder: 'test-holder' },
        uploads: undefined,
        cover: { path: fx.coverPath, sha256: sha256(COVER_BYTES) },
        social: { path: fx.socialPath, sha256: sha256(SOCIAL_BYTES), alt: 'social alt' },
        cards: [
            {
                key: 'card-01',
                index: 1,
                path: fx.card1Path,
                sha256: sha256(CARD1_BYTES),
                copy: '第一张',
                alt: '卡片一',
            },
            {
                key: 'card-02',
                index: 2,
                path: fx.card2Path,
                sha256: sha256(CARD2_BYTES),
                copy: '第二张',
                alt: '卡片二',
            },
        ],
        verifyPublicArtwork: true,
        ...over,
    };
}

describe('0581 AC1 — delayed repair verification and initial publication', () => {
    test('delayed repair stays partial on stale page then completes once the public fixture matches without a repeat PUT', async () => {
        const server = new LoopbackServer();
        serveBaseAssets(server);
        const fx = await makeReconcileFiles();
        const realFetch = globalThis.fetch;
        let pageMode: 'stale' | 'fresh' = 'stale';
        const provider = installFakeProvider(server.origin, realFetch);
        seedProviderEpisode(provider, server.origin);
        const episodeUrl = `${server.origin}/i/ep1/`;
        server.dynamic.set('/i/ep1/', () => ({
            body:
                pageMode === 'stale' ? staleProviderHtml(server) : providerFreshHtml(server, provider.items.EP1 ?? {}),
        }));
        try {
            const first = await withEnv({ ...VALID_ENV, MICROFEED_BASE_URL: server.origin }, () =>
                new PodcastPubTransport().publish({
                    content: { title: 't', body: 'b', format: 'markdown' },
                    options: baseReconcileOptions(fx, {
                        url: episodeUrl,
                        approvedOrigins: [server.origin],
                    }),
                }),
            );
            expect(first.ok).toBe(true);
            expect(provider.putCount).toBe(1);
            const firstVerification = first.metadata?.verification as {
                status: string;
                observedAt: string;
                discrepancies: Array<{ code: string }>;
            };
            expect(firstVerification.status).toBe('partial');
            expect(firstVerification.discrepancies.map((entry) => entry.code)).toEqual(
                expect.arrayContaining(['cover-mismatch', 'og-image-mismatch', 'missing-cards']),
            );
            expect(Date.parse(firstVerification.observedAt)).toBeFinite();

            // Edge cache catches up; the due step retries reads only (unchanged item => zero PUTs).
            pageMode = 'fresh';
            const uploaded = first.metadata?.uploads as Record<string, unknown>;
            const second = await withEnv({ ...VALID_ENV, MICROFEED_BASE_URL: server.origin }, () =>
                new PodcastPubTransport().publish({
                    content: { title: 't', body: 'b', format: 'markdown' },
                    options: baseReconcileOptions(fx, {
                        url: episodeUrl,
                        uploaded,
                        approvedOrigins: [server.origin],
                    }),
                }),
            );
            expect(second.ok).toBe(true);
            expect(second.metadata?.changed).toBe(false);
            expect(provider.putCount).toBe(1);
            const secondVerification = second.metadata?.verification as {
                status: string;
                checks: { cards: boolean; assets: boolean };
            };
            expect(secondVerification.status).toBe('complete');
            expect(secondVerification.checks).toMatchObject({ cards: true, assets: true });
            // No provider API write repeated; only the original item PUT existed.
            const itemPuts = provider.requests.filter(
                (request) => request.method === 'PUT' && request.url.includes('/api/v1/items/EP1'),
            );
            expect(itemPuts).toHaveLength(1);
        } finally {
            provider.restore();
            await server.stop();
            await fx.cleanup();
        }
    });

    test('zero-card repair expects no card region and stays partial when a stale region appears', async () => {
        const server = new LoopbackServer();
        serveBaseAssets(server);
        const fx = await makeReconcileFiles();
        const realFetch = globalThis.fetch;
        let pageMode: 'stale' | 'fresh' | 'stale-region' = 'stale';
        const provider = installFakeProvider(server.origin, realFetch);
        seedProviderEpisode(provider, server.origin);
        const episodeUrl = `${server.origin}/i/ep1/`;
        server.dynamic.set('/i/ep1/', () => {
            if (pageMode === 'stale') return { body: staleProviderHtml(server) };
            const item = provider.items.EP1 ?? {};
            const micro = (item._microfeed as Record<string, unknown> | undefined) ?? {};
            const seo = (micro.seo as Record<string, unknown> | undefined) ?? {};
            const social = (seo.social_image as Record<string, unknown> | undefined) ?? {};
            return {
                body: publicPage(server.origin, episodeUrl, {
                    coverUrl: typeof item.image === 'string' ? item.image : null,
                    ogImage: typeof social.url === 'string' ? social.url : null,
                    contentHtml:
                        pageMode === 'stale-region'
                            ? cardsRegion([
                                  { index: 1, url: `${server.origin}/assets/card-01.png`, text: '旧', alt: '旧' },
                              ])
                            : '',
                }),
            };
        });
        try {
            const first = await withEnv({ ...VALID_ENV, MICROFEED_BASE_URL: server.origin }, () =>
                new PodcastPubTransport().publish({
                    content: { title: 't', body: 'b', format: 'markdown' },
                    options: baseReconcileOptions(fx, {
                        url: episodeUrl,
                        social: null,
                        cards: [],
                        approvedOrigins: [server.origin],
                    }),
                }),
            );
            expect(first.ok).toBe(true);
            expect((first.metadata as { verification: { status: string } }).verification.status).toBe('partial');

            pageMode = 'fresh';
            const zeroCards = baseReconcileOptions(fx, {
                url: episodeUrl,
                social: null,
                cards: [],
                uploaded: first.metadata?.uploads,
                approvedOrigins: [server.origin],
            });
            const second = await withEnv({ ...VALID_ENV, MICROFEED_BASE_URL: server.origin }, () =>
                new PodcastPubTransport().publish({
                    content: { title: 't', body: 'b', format: 'markdown' },
                    options: zeroCards,
                }),
            );
            expect((second.metadata as { verification: { status: string } }).verification.status).toBe('complete');
            expect(provider.putCount).toBe(1);

            pageMode = 'stale-region';
            const third = await withEnv({ ...VALID_ENV, MICROFEED_BASE_URL: server.origin }, () =>
                new PodcastPubTransport().publish({
                    content: { title: 't', body: 'b', format: 'markdown' },
                    options: zeroCards,
                }),
            );
            const thirdVerification = third.metadata?.verification as {
                status: string;
                discrepancies: Array<{ code: string }>;
            };
            expect(thirdVerification.status).toBe('partial');
            expect(thirdVerification.discrepancies.map((entry) => entry.code)).toContain('unexpected-cards');
            expect(provider.putCount).toBe(1);
        } finally {
            provider.restore();
            await server.stop();
            await fx.cleanup();
        }
    });

    test('initial publication verifies the public page and hosted bytes before marking complete', async () => {
        const server = new LoopbackServer();
        serveBaseAssets(server);
        const fx = await makeReconcileFiles();
        const audioPath = join(fx.dir, 'episode.mp3');
        await writeFile(audioPath, new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]));
        const realFetch = globalThis.fetch;
        let pageMode: 'stale' | 'fresh' = 'fresh';
        const provider = installFakeProvider(server.origin, realFetch);
        server.dynamic.set('/i/ep1/', () => ({
            body:
                pageMode === 'stale' ? staleProviderHtml(server) : providerFreshHtml(server, provider.items.EP1 ?? {}),
        }));
        const showNotes = '前情提要。\n\n<!--kk:cards-->\n<div class="kk-cards"></div>\n<!--/kk:cards-->';
        const content = {
            title: '第261228期 · 测试标题',
            body: 'Show notes body.',
            format: 'markdown' as const,
            metadata: {
                audioFile: audioPath,
                coverImage: fx.coverPath,
                showNotes,
                podcast: {
                    socialImage: fx.socialPath,
                    cards: [
                        { index: 1, copy: '第一张', status: 'rendered', imagePath: fx.card1Path },
                        { index: 2, copy: '第二张', status: 'rendered', imagePath: fx.card2Path },
                    ],
                },
            },
        };
        try {
            const seeded = await withEnv({ ...VALID_ENV, MICROFEED_BASE_URL: server.origin }, () =>
                new PodcastPubTransport().publish({
                    content,
                    options: { verifyPublicArtwork: true },
                }),
            );
            expect(seeded.ok).toBe(true);
            const verified = seeded.metadata?.verification as {
                status: string;
                checks: { identity: boolean; cover: boolean; social: boolean; cards: boolean; assets: boolean };
            };
            expect(verified.status).toBe('complete');
            expect(verified.checks).toEqual({
                identity: true,
                cover: true,
                social: true,
                cards: true,
                assets: true,
            });
            expect(provider.putCount).toBe(1);
            const uploadedImages = [...provider.uploads.keys()].filter((name) => name.endsWith('.png')).sort();
            expect(uploadedImages).toEqual(['card-01.png', 'card-02.png', 'cover.png', 'social.png']);

            // A stale public page keeps the initial publication partial even though the API accepted.
            pageMode = 'stale';
            const staleSeeded = await withEnv({ ...VALID_ENV, MICROFEED_BASE_URL: server.origin }, () =>
                new PodcastPubTransport().publish({
                    content,
                    options: { verifyPublicArtwork: true },
                }),
            );
            expect(staleSeeded.ok).toBe(true);
            const staleVerification = staleSeeded.metadata?.verification as {
                status: string;
                discrepancies: Array<{ code: string }>;
            };
            expect(staleVerification.status).toBe('partial');
            expect(staleVerification.discrepancies.map((entry) => entry.code)).toEqual(
                expect.arrayContaining(['cover-mismatch', 'og-image-mismatch', 'missing-cards']),
            );
            // Each publication wrote its item once; stale verification performed reads only.
            expect(provider.putCount).toBe(2);
            expect(
                provider.requests.filter(
                    (request) => request.method === 'PUT' && request.url.includes('/api/v1/items/EP1'),
                ),
            ).toHaveLength(2);
        } finally {
            provider.restore();
            await server.stop();
            await fx.cleanup();
        }
    });
});
