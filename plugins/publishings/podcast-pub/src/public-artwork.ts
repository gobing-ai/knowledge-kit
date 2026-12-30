/**
 * Public podcast artwork verification (task 0581, ADR-075, design
 * `daily-review-recovery` § "Episode reconciliation").
 *
 * An API acknowledgment never establishes public visibility. This module fetches the canonical
 * public page and every expected hosted image with credential-free, bounded GETs restricted to
 * approved origins (including each redirect hop), then checks identity, episode cover, og:image,
 * exactly one ordered `kk-cards` region (none for zero cards), decodable image bytes and the
 * expected content hashes from 0580. Unknown transformations, placeholders, default images, HTML
 * masquerading as images and missing bytes stay `partial`.
 */
import { createHash } from 'node:crypto';
import { boundedPublicGet } from './microfeed-client';
import { extractOwnedCardRegions, type ReconcileExpectedHostedAssets } from './reconcile-artwork';
import { readImageDimensions } from './seo';
import { renderCardsRegion } from './show-notes-brief';

/** Maximum redirect hops followed for one public verification GET. */
export const PUBLIC_VERIFY_MAX_REDIRECTS = 3;
/** Per-request timeout for one public verification GET. */
export const PUBLIC_VERIFY_TIMEOUT_MS = 5_000;
/** Maximum public HTML page bytes read for verification. */
export const PUBLIC_VERIFY_MAX_PAGE_BYTES = 2 * 1024 * 1024;
/** Maximum image bytes read for one expected hosted asset. */
export const PUBLIC_VERIFY_MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** Expected hosted asset descriptor (URL + content hash from 0580 or publish upload). */
export interface VerifyExpectedAsset {
    url: string | null;
    sha256: string | null;
    mimeType?: string;
    width?: number;
    height?: number;
}

/** Expected social preview metadata (1200×630, optional alt). */
export type VerifyExpectedSocial = VerifyExpectedAsset & {
    width: number;
    height: number;
    alt?: string;
};

/** Expected ordered card asset. */
export type VerifyExpectedCard = VerifyExpectedAsset & {
    index: number;
    key: string | null;
    text?: string;
    alt?: string;
};

/** Frozen artwork expectation for one episode's public page (compatible with 0580 payload). */
export interface VerifyExpectedArtwork {
    itemId: string;
    guid: string;
    url: string;
    edition?: string;
    parentRunId?: string;
    revision?: string;
    cover: VerifyExpectedAsset | null;
    social: VerifyExpectedSocial | null;
    cards: VerifyExpectedCard[];
    cardCount: number;
    regionSha256?: string | null;
}

/** One reason the public artwork does not match the frozen expectation. */
export interface VerifyDiscrepancy {
    code: string;
    detail: string;
}

/** Observed state of one expected hosted asset. */
export interface VerifyAssetObservation {
    role: 'cover' | 'social' | 'cards';
    index?: number;
    url: string | null;
    expectedSha256: string | null;
    observedSha256: string | null;
    decoded: boolean;
    ok: boolean;
}

/** Boolean checks that feed the observation status. */
export interface VerifyChecks {
    identity: boolean;
    cover: boolean;
    social: boolean;
    cards: boolean;
    assets: boolean;
}

/** Persisted verification observation (history record handed to 0582). */
export interface VerifyArtworkObservation {
    observedAt: string;
    status: 'partial' | 'complete';
    canonicalUrl: string;
    checks: VerifyChecks;
    discrepancies: VerifyDiscrepancy[];
    assets: VerifyAssetObservation[];
}

/** Injectable bounds for one public verification observation. */
export interface VerifyPodcastArtworkOptions {
    approvedOrigins?: readonly string[];
    maxRedirects?: number;
    timeoutMs?: number;
    maxPageBytes?: number;
    maxImageBytes?: number;
    now?: () => number;
}

function sha256Hex(value: string | Uint8Array): string {
    return createHash('sha256').update(value).digest('hex');
}

function parseHttpUrl(raw: string): URL | undefined {
    try {
        const url = new URL(raw);
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
        if (url.username !== '' || url.password !== '') return undefined;
        return url;
    } catch {
        return undefined;
    }
}

function originOf(raw: string): string | undefined {
    return parseHttpUrl(raw)?.origin;
}

function approvedOriginSet(expected: VerifyExpectedArtwork, option?: readonly string[]): Set<string> {
    const origins = new Set<string>();
    if (option !== undefined) {
        for (const raw of option) {
            const origin = originOf(raw);
            if (origin !== undefined) origins.add(origin);
        }
        return origins;
    }
    const candidates: Array<string | null> = [
        expected.url,
        expected.cover?.url ?? null,
        expected.social?.url ?? null,
        ...expected.cards.map((card) => card.url),
    ];
    for (const raw of candidates) {
        if (raw === null) continue;
        const origin = originOf(raw);
        if (origin !== undefined) origins.add(origin);
    }
    return origins;
}

const namedReferences: Readonly<Record<string, string>> = {
    '&amp;': '&',
    '&quot;': '"',
    '&lt;': '<',
    '&gt;': '>',
};

function decodeAttribute(value: string): string {
    // Decode once, like the browser. Microfeed uses &#x2F; for URL slashes.
    return value.replace(
        /&(?:amp;|quot;|lt;|gt;|#(?:[xX]([0-9a-fA-F]+)|(\d+));?)/g,
        (match, hex: string | undefined, decimal: string | undefined) => {
            if (hex === undefined && decimal === undefined) return namedReferences[match] ?? match;
            const code = hex === undefined ? Number(decimal) : Number.parseInt(hex, 16);
            if (code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return '\uFFFD';
            return String.fromCodePoint(code);
        },
    );
}

function tagAttribute(tag: string, name: string): string | undefined {
    const pattern = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
    const match = pattern.exec(tag);
    if (match === null) return undefined;
    return decodeAttribute(match[1] ?? match[2] ?? match[3] ?? '');
}

function tagsOf(html: string, tagPattern: RegExp): string[] {
    return html.match(tagPattern) ?? [];
}

function canonicalLink(html: string): string | undefined {
    for (const tag of tagsOf(html, /<link\b[^>]*>/gi)) {
        const rel = tagAttribute(tag, 'rel');
        if (rel === undefined || !rel.toLowerCase().split(/\s+/).includes('canonical')) continue;
        const href = tagAttribute(tag, 'href');
        if (href !== undefined) return href;
    }
    return undefined;
}

function metaContents(html: string, keys: readonly string[]): string[] {
    const wanted = new Set(keys.map((key) => key.toLowerCase()));
    const contents: string[] = [];
    for (const tag of tagsOf(html, /<meta\b[^>]*>/gi)) {
        const key = (tagAttribute(tag, 'property') ?? tagAttribute(tag, 'name') ?? '').toLowerCase();
        if (!wanted.has(key)) continue;
        const content = tagAttribute(tag, 'content');
        if (content !== undefined) contents.push(content);
    }
    return contents;
}

function imgSources(html: string): string[] {
    const sources: string[] = [];
    for (const tag of tagsOf(html, /<img\b[^>]*>/gi)) {
        const src = tagAttribute(tag, 'src');
        if (src !== undefined) sources.push(src);
    }
    return sources;
}

function explicitIdentityValues(html: string): string[] {
    const values: string[] = [];
    for (const tag of tagsOf(html, /<[a-z][^>]*>/gi)) {
        for (const name of ['data-item-id', 'data-guid']) {
            const value = tagAttribute(tag, name);
            if (value !== undefined && value !== '') values.push(value);
        }
    }
    values.push(...metaContents(html, ['microfeed:item-id', 'microfeed:guid', 'item-id', 'guid', 'episode-id']));
    return values;
}

function checkIdentity(
    html: string,
    expected: VerifyExpectedArtwork,
    finalPageUrl: string,
): { ok: boolean; discrepancies: VerifyDiscrepancy[] } {
    const discrepancies: VerifyDiscrepancy[] = [];
    const canonicalRaw = canonicalLink(html);
    if (canonicalRaw === undefined) {
        discrepancies.push({ code: 'canonical-missing', detail: 'public page carries no canonical link' });
    } else {
        let resolved = canonicalRaw;
        try {
            resolved = new URL(canonicalRaw, finalPageUrl).toString();
        } catch {
            resolved = canonicalRaw;
        }
        if (resolved !== expected.url) {
            discrepancies.push({
                code: 'canonical-mismatch',
                detail: `canonical ${resolved} does not match expected ${expected.url}`,
            });
        }
    }
    const ogUrls = metaContents(html, ['og:url']);
    if (ogUrls.length > 0 && ogUrls.some((url) => url !== expected.url)) {
        discrepancies.push({
            code: 'og-url-mismatch',
            detail: `og:url ${ogUrls.join(', ')} does not match expected ${expected.url}`,
        });
    }
    const explicit = explicitIdentityValues(html);
    const matchesExplicit =
        explicit.length > 0 && explicit.some((value) => value === expected.itemId || value === expected.guid);
    // A page whose canonical URL is exactly the bound episode URL is the bound episode: real
    // microfeed pages expose no item-id meta/GUID, only the canonical link and og:url.
    const matchesCanonical =
        canonicalRaw === expected.url ||
        [expected.itemId, expected.guid].some(
            (id) => id !== '' && (expected.url.includes(id) || canonicalRaw?.includes(id) === true),
        );
    const matchesBody = expected.guid !== '' && html.includes(expected.guid);
    if (explicit.length > 0 && !matchesExplicit) {
        discrepancies.push({
            code: 'identity-mismatch',
            detail: `page identity ${explicit.join(', ')} does not match ${expected.guid || expected.itemId}`,
        });
    } else if (!matchesExplicit && !matchesCanonical && !matchesBody) {
        discrepancies.push({
            code: 'identity-missing',
            detail: `page carries no identity evidence for ${expected.guid || expected.itemId}`,
        });
    }
    return { ok: discrepancies.length === 0, discrepancies };
}

function checkCover(
    html: string,
    expected: VerifyExpectedArtwork,
): { ok: boolean; discrepancies: VerifyDiscrepancy[] } {
    if (expected.cover === null) return { ok: true, discrepancies: [] };
    if (expected.cover.url === null) {
        return {
            ok: false,
            discrepancies: [{ code: 'cover-missing-url', detail: 'expected cover has no hosted URL' }],
        };
    }
    const sources = imgSources(html);
    if (!sources.includes(expected.cover.url)) {
        return {
            ok: false,
            discrepancies: [
                {
                    code: 'cover-mismatch',
                    detail:
                        sources.length === 0
                            ? `public page carries no episode cover image; expected ${expected.cover.url}`
                            : `public page uses default or wrong cover (${sources.join(', ')}); expected ${expected.cover.url}`,
                },
            ],
        };
    }
    return { ok: true, discrepancies: [] };
}

function checkSocial(
    html: string,
    expected: VerifyExpectedArtwork,
): { ok: boolean; discrepancies: VerifyDiscrepancy[] } {
    if (expected.social === null) return { ok: true, discrepancies: [] };
    if (expected.social.url === null) {
        return {
            ok: false,
            discrepancies: [{ code: 'og-image-missing-url', detail: 'expected social image has no hosted URL' }],
        };
    }
    const images = metaContents(html, ['og:image']);
    if (images.length === 0) {
        return {
            ok: false,
            discrepancies: [
                {
                    code: 'og-image-missing',
                    detail: `public page carries no og:image; expected ${expected.social.url}`,
                },
            ],
        };
    }
    if (images.length !== 1 || images[0] !== expected.social.url) {
        return {
            ok: false,
            discrepancies: [
                {
                    code: 'og-image-mismatch',
                    detail: `og:image ${images.join(', ')} does not match expected ${expected.social.url}`,
                },
            ],
        };
    }
    return { ok: true, discrepancies: [] };
}

function checkCards(
    html: string,
    expected: VerifyExpectedArtwork,
): { ok: boolean; discrepancies: VerifyDiscrepancy[] } {
    const discrepancies: VerifyDiscrepancy[] = [];
    const regions = extractOwnedCardRegions(html);
    if (expected.cardCount === 0) {
        if (regions.length > 0) {
            discrepancies.push({
                code: 'unexpected-cards',
                detail: `zero cards were requested but public page carries ${regions.length} card region(s)`,
            });
        }
        return { ok: discrepancies.length === 0, discrepancies };
    }
    if (regions.length === 0) {
        discrepancies.push({
            code: 'missing-cards',
            detail: `expected ${expected.cardCount} card(s) but public page carries no kk-cards region`,
        });
        return { ok: false, discrepancies };
    }
    if (regions.length > 1) {
        discrepancies.push({
            code: 'duplicate-cards',
            detail: `expected exactly one kk-cards region but public page carries ${regions.length}`,
        });
        return { ok: false, discrepancies };
    }
    const region = regions[0] as string;
    const expectedUrls = expected.cards.map((card) => card.url);
    if (expectedUrls.some((url) => url === null)) {
        discrepancies.push({ code: 'card-missing-url', detail: 'an expected card has no hosted URL' });
    }
    const observed = imgSources(region);
    const expectedComparable = expectedUrls.filter((url): url is string => url !== null);
    if (new Set(observed).size !== observed.length) {
        discrepancies.push({
            code: 'duplicate-cards',
            detail: `card region repeats an image: ${observed.join(', ')}`,
        });
    }
    if (observed.length < expectedComparable.length) {
        discrepancies.push({
            code: 'missing-cards',
            detail: `card region has ${observed.length} image(s); expected ${expectedComparable.length}`,
        });
    } else if (observed.length > expectedComparable.length) {
        discrepancies.push({
            code: 'unexpected-cards',
            detail: `card region has ${observed.length} image(s); expected ${expectedComparable.length}`,
        });
    } else if (
        observed.length === expectedComparable.length &&
        observed.some((url, position) => url !== expectedComparable[position])
    ) {
        const sameSet =
            expectedComparable.every((url) => observed.includes(url)) &&
            new Set(expectedComparable).size === observed.length;
        discrepancies.push({
            code: sameSet ? 'card-order-mismatch' : 'card-mismatch',
            detail: `card images ${observed.join(', ')} do not match ordered expected ${expectedComparable.join(', ')}`,
        });
    }
    if (expected.regionSha256 !== null && expected.regionSha256 !== undefined) {
        const observedRegionSha = sha256Hex(region.trim());
        if (observedRegionSha !== expected.regionSha256) {
            discrepancies.push({
                code: 'card-region-changed',
                detail: `card region hash ${observedRegionSha} does not match expected ${expected.regionSha256}`,
            });
        }
    }
    return { ok: discrepancies.length === 0, discrepancies };
}

function looksLikeHtml(bytes: Uint8Array): boolean {
    const head = new TextDecoder().decode(bytes.subarray(0, 64)).trimStart().toLowerCase();
    return head.startsWith('<!doctype') || head.startsWith('<html') || head.startsWith('<');
}

interface AssetMismatch {
    code: string;
    detail: string;
}

function checkAssetBytes(
    bytes: Uint8Array,
    label: string,
    expected: VerifyExpectedAsset,
): { decoded: boolean; mismatch: AssetMismatch | null } {
    if (looksLikeHtml(bytes)) {
        return {
            decoded: false,
            mismatch: { code: 'html-masquerading', detail: `${label} returned HTML, not image bytes` },
        };
    }
    const dimensions = readImageDimensions(bytes);
    if (dimensions === undefined) {
        return {
            decoded: false,
            mismatch: { code: 'undecodable-image', detail: `${label} bytes are not a decodable PNG or JPEG` },
        };
    }
    if (dimensions.width <= 2 || dimensions.height <= 2) {
        return {
            decoded: true,
            mismatch: {
                code: 'placeholder-image',
                detail: `${label} is a ${dimensions.width}×${dimensions.height} placeholder image`,
            },
        };
    }
    if (
        (expected.width !== undefined && dimensions.width !== expected.width) ||
        (expected.height !== undefined && dimensions.height !== expected.height)
    ) {
        return {
            decoded: true,
            mismatch: {
                code: 'dimension-mismatch',
                detail: `${label} is ${dimensions.width}×${dimensions.height}; expected ${expected.width ?? '?'}×${expected.height ?? '?'}`,
            },
        };
    }
    if (expected.sha256 === null) {
        return {
            decoded: true,
            mismatch: {
                code: 'expected-hash-unavailable',
                detail: `${label} has no expected content hash; transformation unknown`,
            },
        };
    }
    const observedHash = sha256Hex(bytes);
    if (observedHash !== expected.sha256) {
        return {
            decoded: true,
            mismatch: {
                code: 'hash-mismatch',
                detail: `${label} content hash ${observedHash} does not match expected ${expected.sha256}`,
            },
        };
    }
    return { decoded: true, mismatch: null };
}

async function checkExpectedAssets(
    expected: VerifyExpectedArtwork,
    approvedOrigins: ReadonlySet<string>,
    limits: { maxRedirects: number; timeoutMs: number; maxImageBytes: number },
): Promise<{ ok: boolean; observations: VerifyAssetObservation[]; discrepancies: VerifyDiscrepancy[] }> {
    const observations: VerifyAssetObservation[] = [];
    const discrepancies: VerifyDiscrepancy[] = [];
    const entries: Array<{
        role: VerifyAssetObservation['role'];
        index?: number;
        expected: VerifyExpectedAsset;
        label: string;
    }> = [];
    if (expected.cover !== null) entries.push({ role: 'cover', expected: expected.cover, label: 'cover image' });
    if (expected.social !== null) entries.push({ role: 'social', expected: expected.social, label: 'social image' });
    expected.cards.forEach((card) => {
        entries.push({
            role: 'cards',
            index: card.index,
            expected: card,
            label: `card ${card.index}`,
        });
    });
    for (const entry of entries) {
        const label = entry.label;
        if (entry.expected.url === null) {
            observations.push({
                role: entry.role,
                ...(entry.index === undefined ? {} : { index: entry.index }),
                url: null,
                expectedSha256: entry.expected.sha256,
                observedSha256: null,
                decoded: false,
                ok: false,
            });
            discrepancies.push({ code: 'missing-asset-url', detail: `${label} has no expected hosted URL` });
            continue;
        }
        const fetched = await boundedPublicGet(entry.expected.url, approvedOrigins, {
            maxRedirects: limits.maxRedirects,
            timeoutMs: limits.timeoutMs,
            maxBytes: limits.maxImageBytes,
            accept: 'image/png,image/jpeg,image/*;q=0.8',
        });
        if (!fetched.ok) {
            observations.push({
                role: entry.role,
                ...(entry.index === undefined ? {} : { index: entry.index }),
                url: entry.expected.url,
                expectedSha256: entry.expected.sha256,
                observedSha256: null,
                decoded: false,
                ok: false,
            });
            discrepancies.push({
                code: `asset-${fetched.code}`,
                detail: `${label} (${entry.expected.url}) fetch failed: ${fetched.detail}`,
            });
            continue;
        }
        const observedSha256 = sha256Hex(fetched.bytes);
        const checked = checkAssetBytes(fetched.bytes, label, entry.expected);
        observations.push({
            role: entry.role,
            ...(entry.index === undefined ? {} : { index: entry.index }),
            url: entry.expected.url,
            expectedSha256: entry.expected.sha256,
            observedSha256,
            decoded: checked.decoded,
            ok: checked.mismatch === null,
        });
        if (checked.mismatch !== null) {
            discrepancies.push({
                code: checked.mismatch.code,
                detail: `${checked.mismatch.detail} (${entry.expected.url})`,
            });
        }
    }
    return { ok: discrepancies.length === 0, observations, discrepancies };
}

/**
 * Verify the canonical public episode page and expected hosted artwork against the frozen plan.
 *
 * One call performs one bounded observation: the proof for deferred retries lives on the existing
 * due schedule (0580 due step), not inside this function. Every GET is credential-free, bounded by
 * timeout/bytes/redirect limits, and restricted to approved public origins on every redirect hop.
 */
export async function verifyPodcastArtwork(
    expected: VerifyExpectedArtwork,
    options: VerifyPodcastArtworkOptions = {},
): Promise<VerifyArtworkObservation> {
    const now = options.now ?? (() => Date.now());
    const maxRedirects = options.maxRedirects ?? PUBLIC_VERIFY_MAX_REDIRECTS;
    const timeoutMs = options.timeoutMs ?? PUBLIC_VERIFY_TIMEOUT_MS;
    const maxPageBytes = options.maxPageBytes ?? PUBLIC_VERIFY_MAX_PAGE_BYTES;
    const maxImageBytes = options.maxImageBytes ?? PUBLIC_VERIFY_MAX_IMAGE_BYTES;
    const approvedOrigins = approvedOriginSet(expected, options.approvedOrigins);
    const discrepancies: VerifyDiscrepancy[] = [];
    const page = await boundedPublicGet(expected.url, approvedOrigins, {
        maxRedirects,
        timeoutMs,
        maxBytes: maxPageBytes,
        accept: 'text/html,application/xhtml+xml;q=0.9',
    });
    let identityOk = false;
    let coverOk = false;
    let socialOk = false;
    let cardsOk = false;
    if (!page.ok) {
        discrepancies.push({
            code: `page-${page.code}`,
            detail: `canonical public page ${expected.url} fetch failed: ${page.detail}`,
        });
    } else {
        const html = new TextDecoder().decode(page.bytes);
        const identity = checkIdentity(html, expected, page.finalUrl);
        identityOk = identity.ok;
        discrepancies.push(...identity.discrepancies);
        const cover = checkCover(html, expected);
        coverOk = cover.ok;
        discrepancies.push(...cover.discrepancies);
        const social = checkSocial(html, expected);
        socialOk = social.ok;
        discrepancies.push(...social.discrepancies);
        const cards = checkCards(html, expected);
        cardsOk = cards.ok;
        discrepancies.push(...cards.discrepancies);
    }
    const assets = await checkExpectedAssets(expected, approvedOrigins, { maxRedirects, timeoutMs, maxImageBytes });
    discrepancies.push(...assets.discrepancies);
    const checks: VerifyChecks = {
        identity: identityOk,
        cover: coverOk,
        social: socialOk,
        cards: cardsOk,
        assets: assets.ok,
    };
    return {
        observedAt: new Date(now()).toISOString(),
        status: discrepancies.length === 0 ? 'complete' : 'partial',
        canonicalUrl: expected.url,
        checks,
        discrepancies,
        assets: assets.observations,
    };
}

/**
 * Build the verification expectation for an initial publication from approved uploaded assets.
 *
 * `cover`/`social` are expected hosted descriptors captured while publishing; cards preserve the
 * uploaded order. A zero-card episode passes `cards: []`, which expects no `kk-cards` region.
 */
export function expectedArtworkFromPublication(input: {
    itemId: string;
    guid: string;
    url: string;
    cover: VerifyExpectedAsset | null;
    social: VerifyExpectedSocial | null;
    cards: VerifyExpectedCard[];
}): VerifyExpectedArtwork {
    const cards = [...input.cards].sort((left, right) => left.index - right.index);
    let regionSha256: string | null = null;
    if (cards.length > 0 && cards.every((card) => card.url !== null)) {
        const planned = cards.map((card) => ({
            index: card.index,
            alt: card.alt ?? '',
            imageUrl: card.url as string,
            text: card.text ?? '',
        }));
        regionSha256 = sha256Hex(renderVerificationRegion(planned));
    }
    return {
        itemId: input.itemId,
        guid: input.guid,
        url: input.url,
        cover: input.cover,
        social: input.social,
        cards,
        cardCount: cards.length,
        regionSha256,
    };
}

/** Render the exact owned card region (without markers) used for `regionSha256` checks. */
function renderVerificationRegion(
    cards: Array<{ index: number; alt: string; imageUrl: string; text: string }>,
): string {
    return renderCardsRegion(cards).replace('<!--kk:cards-->', '').replace('<!--/kk:cards-->', '').trim();
}

/** Type guard for 0580's `expectedHostedAssets` metadata carried on reconcile outcomes. */
export function isExpectedHostedAssets(value: unknown): value is ReconcileExpectedHostedAssets {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
    const record = value as Record<string, unknown>;
    return (
        typeof record.itemId === 'string' &&
        typeof record.guid === 'string' &&
        typeof record.url === 'string' &&
        Array.isArray(record.cards)
    );
}
