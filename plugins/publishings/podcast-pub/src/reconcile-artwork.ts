/**
 * Owned podcast-episode artwork reconciliation (task 0580, ADR-075, design
 * `daily-review-recovery` § "Episode reconciliation").
 *
 * This module owns the provider-side merge and readback/conflict contract for one
 * explicitly enrolled, bound microfeed item. It never creates an item and never fans out:
 * it reads the current item, verifies identity, uploads missing approved assets by hash,
 * merges only `image`, `_microfeed.seo.social_image` and ONE owned `kk-cards` region, re-reads
 * fresh before PUT, and reconciles any uncertain write by reading back before any retry.
 */
import { createHash } from 'node:crypto';
import {
    type MicrofeedClient,
    type MicrofeedItem,
    type MicrofeedItemInput,
    MicrofeedRequestError,
} from './microfeed-client';
import { CARDS_STYLE, type PlannedCard, renderCardsRegion } from './show-notes-brief';

/** One approved local asset prepared for upload (bytes already read and hashed by the caller). */
export interface ReconcilePreparedAsset {
    sha256: string;
    mimeType: string;
    fileName: string;
    bytes: Uint8Array;
}

/** One approved ordered card asset with its caption/alt bound by the caller. */
export interface ReconcilePreparedCard extends ReconcilePreparedAsset {
    index: number;
    key?: string;
    text: string;
    alt: string;
}

/** Exclusive writer claim bound to one item and evidence revision. */
export interface ReconcileArtworkClaim {
    itemId: string;
    revision: string;
    holder: string;
}

/** Uploads memo keyed by asset sha256, reused across retries/attempts. */
export type ReconcileUploads = Record<string, { url: string; mimeType?: string }>;

/** Fully validated input for one reconciliation attempt. */
export interface ReconcileArtworkInput {
    itemId: string;
    guid: string;
    url: string;
    edition: string;
    parentRunId: string;
    revision: string;
    title?: string;
    datePublishedMs?: number;
    claim: ReconcileArtworkClaim;
    expectedItemRevision?: string;
    uploaded?: ReconcileUploads;
    cover?: ReconcilePreparedAsset;
    social?: ReconcilePreparedAsset & { alt?: string };
    cards?: ReconcilePreparedCard[];
}

/** Expected hosted asset descriptor handed to public verification (0581). */
export interface ReconcileExpectedAsset {
    url: string | null;
    sha256: string;
    mimeType: string;
}

/** Expected hosted assets for 0581 verification. */
export interface ReconcileExpectedHostedAssets {
    itemId: string;
    guid: string;
    url: string;
    edition: string;
    parentRunId: string;
    revision: string;
    cover: ReconcileExpectedAsset | null;
    social: (ReconcileExpectedAsset & { width: 1200; height: 630; alt: string }) | null;
    cards: Array<ReconcileExpectedAsset & { index: number; key: string | null; text: string; alt: string }>;
    cardCount: number;
    regionSha256: string | null;
}

/** Provider write confirmation evidence. */
export interface ReconcileWriteEvidence {
    performed: boolean;
    confirmed: boolean;
    confirmedBy: 'provider-response' | 'readback' | 'already-applied' | 'none';
    effect: 'confirmed' | 'none' | 'unknown';
    at: string;
}

/** API readback evidence captured after the write (or after an uncertain write). */
export interface ReconcileReadbackEvidence {
    available: boolean;
    observedAt: string;
    itemSha256: string | null;
    matchesExpected: boolean;
    item: MicrofeedItem | null;
}

/** Outcome of one reconciliation attempt. */
export interface ReconcileArtworkOutcome {
    status: 'reconciled' | 'unchanged' | 'verifying' | 'conflict' | 'retryable' | 'uncertain';
    changed: boolean;
    url: string;
    error?: string;
    metadata: Record<string, unknown>;
}

/** One owned card span in the item HTML. */
interface OwnedSpan {
    start: number;
    end: number;
    text: string;
}

/** Canonical JSON for deterministic item digests. */
function canonicalJson(value: unknown): string {
    if (value === null || value === undefined) return 'null';
    if (typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
    if (typeof value === 'number') return Number.isFinite(value) ? JSON.stringify(value) : 'null';
    if (Array.isArray(value)) return `[${value.map((entry) => canonicalJson(entry)).join(',')}]`;
    if (typeof value === 'object') {
        const entries = Object.entries(value as Record<string, unknown>)
            .filter(([, entry]) => entry !== undefined)
            .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
        return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`).join(',')}}`;
    }
    return JSON.stringify(String(value));
}

function digest(value: unknown): string {
    return createHash('sha256').update(canonicalJson(value)).digest('hex');
}

/**
 * Canonical public page URL for a microfeed item: `_microfeed.web_url` wins, then the JSON Feed
 * `url`, then the caller-supplied fallback (`/items/{id}`).
 */
export function resolveProviderItemUrl(item: MicrofeedItem | undefined, fallbackUrl: string): string {
    const microfeed = item?._microfeed as Record<string, unknown> | undefined;
    const webUrl = typeof microfeed?.web_url === 'string' ? microfeed.web_url : '';
    if (webUrl !== '') return webUrl;
    const feedUrl = typeof item?.url === 'string' ? item.url : '';
    return feedUrl !== '' ? feedUrl : fallbackUrl;
}

/** Deterministic digest of an observed provider item for fresh-read/compare checks. */
export function canonicalItemDigest(item: MicrofeedItem): string {
    return digest(item);
}

function stripMarkers(region: string): string {
    return region.replace('<!--kk:cards-->', '').replace('<!--/kk:cards-->', '').trim();
}

/** Renders the card section in the public shape patch-cards already writes (no markers). */
function renderCardsSection(cards: PlannedCard[]): string {
    if (cards.length === 0) return '';
    return stripMarkers(renderCardsRegion(cards));
}

interface OwnedRegionsResult {
    spans: OwnedSpan[];
    complete: boolean;
}

function findOwnedRegions(html: string, canonical: string): OwnedRegionsResult {
    const spans: OwnedSpan[] = [];
    const markerPattern = /<!--kk:cards-->[\s\S]*?<!--\/kk:cards-->/g;
    for (const match of html.matchAll(markerPattern)) {
        const start = match.index ?? 0;
        spans.push({ start, end: start + match[0].length, text: match[0] });
    }
    const divToken = '<div class="kk-cards">';
    let cursor = 0;
    while (cursor < html.length) {
        const divStart = html.indexOf(divToken, cursor);
        if (divStart === -1) break;
        cursor = divStart + divToken.length;
        if (spans.some((span) => divStart >= span.start && divStart < span.end)) continue;
        const tagPattern = /<div\b|<\/div>/g;
        tagPattern.lastIndex = divStart;
        let depth = 0;
        let end = -1;
        for (let match = tagPattern.exec(html); match !== null; match = tagPattern.exec(html)) {
            if (match[0] === '<div') depth += 1;
            else {
                depth -= 1;
                if (depth === 0) {
                    end = match.index + '</div>'.length;
                    break;
                }
            }
        }
        if (end === -1) continue;
        let start = divStart;
        const styleIndex = html.lastIndexOf(CARDS_STYLE, divStart);
        if (styleIndex >= 0 && html.slice(styleIndex + CARDS_STYLE.length, divStart).trim() === '') {
            start = styleIndex;
        }
        spans.push({ start, end, text: html.slice(start, end) });
        cursor = end;
    }
    spans.sort((left, right) => left.start - right.start);
    const unique: OwnedSpan[] = [];
    for (const span of spans) {
        if (unique.some((existing) => span.start < existing.end && span.end > existing.start)) continue;
        unique.push(span);
    }
    const complete = unique.length === 1 && stripMarkers(unique[0]?.text ?? '') === canonical.trim();
    return { spans: unique, complete };
}

/** Extract every owned `kk-cards` region span from public HTML for verification (0581). */
export function extractOwnedCardRegions(html: string): string[] {
    return findOwnedRegions(html, '').spans.map((span) => span.text);
}

/**
 * Merge the expected ordered cards into `content_html` as exactly ONE owned `kk-cards` region.
 *
 * An existing region is only left alone when it is the single owned region and already renders the
 * exact expected cards; an incomplete, outdated or duplicated owned region is replaced/removed
 * explicitly (patch-cards' own skip rule is never trusted as success). Surrounding HTML is preserved.
 */
export function mergeOwnedCardsRegion(
    currentHtml: string,
    cards: PlannedCard[],
): { html: string; changed: boolean; regions: number; incomplete: boolean } {
    if (cards.length === 0) return { html: currentHtml, changed: false, regions: 0, incomplete: false };
    const canonical = renderCardsSection(cards);
    const owned = findOwnedRegions(currentHtml, canonical);
    if (owned.complete) return { html: currentHtml, changed: false, regions: 1, incomplete: false };
    if (owned.spans.length > 0) {
        let result = '';
        let cursor = 0;
        owned.spans.forEach((span, position) => {
            result += currentHtml.slice(cursor, span.start);
            if (position === 0) result += canonical;
            cursor = span.end;
        });
        result += currentHtml.slice(cursor);
        return { html: result, changed: true, regions: owned.spans.length, incomplete: true };
    }
    const trimmed = currentHtml.trim();
    return {
        html: trimmed === '' ? canonical : `${trimmed}\n${canonical}`,
        changed: true,
        regions: 0,
        incomplete: false,
    };
}

function socialImageFrom(current: unknown, expected: { url: string; mime_type: string; alt?: string }): boolean {
    if (current === null || typeof current !== 'object' || Array.isArray(current)) return false;
    const record = current as Record<string, unknown>;
    return (
        record.url === expected.url &&
        record.width === 1200 &&
        record.height === 630 &&
        record.mime_type === expected.mime_type &&
        (expected.alt === undefined || record.alt === expected.alt)
    );
}

interface OwnedMergeResult {
    patch: MicrofeedItemInput;
    changed: boolean;
    needsUpload: boolean;
    coverUrl?: string;
    social?: { url: string; width: 1200; height: 630; mime_type: string; alt?: string };
    cards: PlannedCard[];
    contentChanged: boolean;
    incompleteRegion: boolean;
}

function computeOwnedMerge(
    item: MicrofeedItem,
    input: ReconcileArtworkInput,
    uploads: ReconcileUploads,
): OwnedMergeResult {
    const patch: MicrofeedItemInput = {};
    const missing = (asset: ReconcilePreparedAsset | undefined): boolean =>
        asset !== undefined && uploads[asset.sha256]?.url === undefined;
    const needsUpload =
        missing(input.cover) ||
        missing(input.social) ||
        (input.cards ?? []).some((card) => uploads[card.sha256]?.url === undefined);
    let coverUrl: string | undefined;
    let social: OwnedMergeResult['social'];
    let contentChanged = false;
    let incompleteRegion = false;
    const cards: PlannedCard[] = (input.cards ?? []).map((card) => ({
        index: card.index,
        alt: card.alt,
        imageUrl: uploads[card.sha256]?.url ?? '',
        imagePath: card.fileName,
        text: card.text,
    }));

    if (!needsUpload) {
        if (input.cover !== undefined) {
            coverUrl = uploads[input.cover.sha256]?.url;
            if (coverUrl !== undefined && item.image !== coverUrl) patch.image = coverUrl;
        }
        if (input.social !== undefined) {
            const url = uploads[input.social.sha256]?.url;
            if (url !== undefined) {
                social = {
                    url,
                    width: 1200 as const,
                    height: 630 as const,
                    mime_type: input.social.mimeType,
                    ...(input.social.alt === undefined ? {} : { alt: input.social.alt }),
                };
                const microfeed = item._microfeed;
                const seo =
                    microfeed !== null && typeof microfeed === 'object' && !Array.isArray(microfeed)
                        ? (microfeed as Record<string, unknown>).seo
                        : undefined;
                const current =
                    seo !== null && typeof seo === 'object' && !Array.isArray(seo)
                        ? (seo as Record<string, unknown>).social_image
                        : undefined;
                if (!socialImageFrom(current, social)) {
                    patch._microfeed = { seo: { social_image: social } };
                }
            }
        }
        if (cards.length > 0 && cards.every((card) => card.imageUrl !== '')) {
            const currentHtml = typeof item.content_html === 'string' ? item.content_html : '';
            const merged = mergeOwnedCardsRegion(currentHtml, cards);
            contentChanged = merged.changed;
            incompleteRegion = merged.incomplete;
            if (merged.changed) patch.content_html = merged.html;
        }
    }
    return {
        patch,
        changed: Object.keys(patch).length > 0,
        needsUpload,
        ...(coverUrl === undefined ? {} : { coverUrl }),
        ...(social === undefined ? {} : { social }),
        cards,
        contentChanged,
        incompleteRegion,
    };
}

function expectedHostedAssets(input: ReconcileArtworkInput, uploads: ReconcileUploads): ReconcileExpectedHostedAssets {
    const asset = (prepared: ReconcilePreparedAsset | undefined, mimeType?: string): ReconcileExpectedAsset | null =>
        prepared === undefined
            ? null
            : {
                  url: uploads[prepared.sha256]?.url ?? null,
                  sha256: prepared.sha256,
                  mimeType: mimeType ?? prepared.mimeType,
              };
    const cards = (input.cards ?? []).map((card) => ({
        index: card.index,
        key: card.key ?? null,
        url: uploads[card.sha256]?.url ?? null,
        sha256: card.sha256,
        mimeType: card.mimeType,
        text: card.text,
        alt: card.alt,
    }));
    let regionSha256: string | null = null;
    if (cards.length > 0 && cards.every((card) => card.url !== null)) {
        const planned: PlannedCard[] = (input.cards ?? []).map((card) => ({
            index: card.index,
            alt: card.alt,
            imageUrl: uploads[card.sha256]?.url ?? '',
            text: card.text,
        }));
        const region = renderCardsSection(planned);
        regionSha256 = createHash('sha256').update(region).digest('hex');
    }
    return {
        itemId: input.itemId,
        guid: input.guid,
        url: input.url,
        edition: input.edition,
        parentRunId: input.parentRunId,
        revision: input.revision,
        cover: asset(input.cover),
        social: input.social
            ? {
                  ...(asset(input.social) as ReconcileExpectedAsset),
                  width: 1200,
                  height: 630,
                  alt: input.social.alt ?? '',
              }
            : null,
        cards,
        cardCount: cards.length,
        regionSha256,
    };
}

function verifyIdentity(
    item: MicrofeedItem,
    input: ReconcileArtworkInput,
    client: MicrofeedClient,
): string | undefined {
    if (typeof item.id === 'string' && item.id !== input.itemId) {
        return `provider item id ${item.id} does not match bound item ${input.itemId}`;
    }
    const providerGuid =
        typeof item.guid === 'string' && item.guid !== ''
            ? item.guid
            : typeof item.id === 'string' && item.id !== ''
              ? item.id
              : '';
    if (providerGuid !== input.guid) {
        return `provider GUID ${providerGuid || 'missing'} does not match bound GUID ${input.guid}`;
    }
    const providerUrl = resolveProviderItemUrl(item, client.itemUrl(input.itemId));
    if (providerUrl !== input.url) {
        return `provider URL ${providerUrl} does not match bound canonical URL ${input.url}`;
    }
    if (input.title !== undefined && input.title !== '' && item.title !== input.title) {
        return `provider title does not match bound edition title`;
    }
    if (input.datePublishedMs !== undefined && input.datePublishedMs !== Number(item.date_published_ms ?? Number.NaN)) {
        return `provider date_published_ms does not match bound edition date`;
    }
    return undefined;
}

async function fetchProviderItem(client: MicrofeedClient, itemId: string): Promise<MicrofeedItem | undefined> {
    const feed = await client.getItem(itemId);
    const items = feed.items ?? [];
    return items.find((entry) => entry.id === itemId) ?? items[0];
}

async function uploadApprovedAssets(
    client: MicrofeedClient,
    input: ReconcileArtworkInput,
    initial: ReconcileUploads,
): Promise<{ uploads: ReconcileUploads; error?: string }> {
    const uploads: ReconcileUploads = { ...initial };
    const assets: ReconcilePreparedAsset[] = [
        ...(input.cover === undefined ? [] : [input.cover]),
        ...(input.social === undefined ? [] : [input.social]),
        ...(input.cards ?? []),
    ];
    try {
        for (const asset of assets) {
            if (uploads[asset.sha256]?.url !== undefined) continue;
            const prepared = await client.prepareUpload({
                category: 'image',
                full_local_file_path: asset.fileName,
                size: asset.bytes.byteLength,
                type: asset.mimeType,
            });
            await client.uploadBytes(prepared.presignedUrl, asset.bytes, asset.mimeType);
            uploads[asset.sha256] = { url: prepared.mediaUrl, mimeType: asset.mimeType };
        }
        return { uploads };
    } catch (error: unknown) {
        return {
            uploads,
            error: `approved asset upload failed: ${error instanceof Error ? error.message : String(error)}`,
        };
    }
}

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

function readbackOf(item: MicrofeedItem, matchesExpected: boolean): ReconcileReadbackEvidence {
    return {
        available: true,
        observedAt: new Date().toISOString(),
        itemSha256: canonicalItemDigest(item),
        matchesExpected,
        item,
    };
}

function unavailableReadback(): ReconcileReadbackEvidence {
    return {
        available: false,
        observedAt: new Date().toISOString(),
        itemSha256: null,
        matchesExpected: false,
        item: null,
    };
}

function metadataOf(
    input: ReconcileArtworkInput,
    uploads: ReconcileUploads,
    extra: Record<string, unknown>,
): Record<string, unknown> {
    return {
        itemId: input.itemId,
        guid: input.guid,
        url: input.url,
        edition: input.edition,
        parentRunId: input.parentRunId,
        revision: input.revision,
        uploads,
        expectedHostedAssets: expectedHostedAssets(input, uploads),
        ...extra,
    };
}

/**
 * Execute one owned artwork reconciliation attempt against the microfeed provider.
 *
 * Read order: GET current item → verify identity/revision → upload missing approved assets (all must
 * succeed) → fresh GET before PUT (compare digest) → PUT only changed owned keys → readback GET.
 * A failed/uncertain PUT response is reconciled by reading back before any retry; a readback that
 * already carries the expected owned state is success (never a duplicate write or region).
 */
export async function reconcileOwnedArtwork(
    client: MicrofeedClient,
    input: ReconcileArtworkInput,
    clock: () => number = () => Date.now(),
): Promise<ReconcileArtworkOutcome> {
    const uploads: ReconcileUploads = { ...(input.uploaded ?? {}) };
    const conflict = (error: string, extra: Record<string, unknown> = {}): ReconcileArtworkOutcome => ({
        status: 'conflict',
        changed: false,
        url: input.url,
        error,
        metadata: metadataOf(input, uploads, { status: 'conflict', effect: 'none', ...extra }),
    });
    const retryable = (
        error: string,
        effect: 'none' | 'unknown',
        extra: Record<string, unknown> = {},
    ): ReconcileArtworkOutcome => ({
        status: effect === 'unknown' ? 'uncertain' : 'retryable',
        changed: false,
        url: input.url,
        error,
        metadata: metadataOf(input, uploads, {
            status: effect === 'unknown' ? 'uncertain' : 'retryable',
            effect,
            ...extra,
        }),
    });
    if (
        input.claim === undefined ||
        input.claim.itemId !== input.itemId ||
        input.claim.revision !== input.revision ||
        input.claim.holder.trim() === ''
    ) {
        return conflict('exclusive per-item writer claim must match itemId and revision before mutation');
    }
    if (
        input.edition.trim() === '' ||
        input.parentRunId.trim() === '' ||
        input.guid.trim() === '' ||
        input.url.trim() === '' ||
        input.revision.trim() === ''
    ) {
        return conflict('bound edition, parent, GUID, URL and evidence revision are required');
    }

    let baseline: MicrofeedItem | undefined;
    try {
        baseline = await fetchProviderItem(client, input.itemId);
    } catch (error: unknown) {
        if (error instanceof MicrofeedRequestError && error.status === 404) {
            return conflict(`bound microfeed item ${input.itemId} was not found; repair never creates`);
        }
        return retryable(`provider read failed before repair: ${messageOf(error)}`, 'none');
    }
    if (baseline === undefined) {
        return conflict(`bound microfeed item ${input.itemId} was not found; repair never creates`);
    }
    const baselineIdentityError = verifyIdentity(baseline, input, client);
    if (baselineIdentityError !== undefined) return conflict(baselineIdentityError);
    const baselineDigest = canonicalItemDigest(baseline);

    const preUploadMerge = computeOwnedMerge(baseline, input, uploads);
    if (!preUploadMerge.needsUpload && !preUploadMerge.changed) {
        const write: ReconcileWriteEvidence = {
            performed: false,
            confirmed: true,
            confirmedBy: 'already-applied',
            effect: 'confirmed',
            at: new Date(clock()).toISOString(),
        };
        return {
            status: 'unchanged',
            changed: false,
            url: input.url,
            metadata: metadataOf(input, uploads, {
                status: 'unchanged',
                effect: 'confirmed',
                write,
                readback: readbackOf(baseline, true),
            }),
        };
    }
    if (input.expectedItemRevision !== undefined && baselineDigest !== input.expectedItemRevision) {
        return conflict('bound item changed since the enrolled revision; operator review required', {
            readback: readbackOf(baseline, false),
            write: {
                performed: false,
                confirmed: false,
                confirmedBy: 'none',
                effect: 'none',
                at: new Date(clock()).toISOString(),
            },
        });
    }

    let uploaded = uploads;
    let needsUpload = preUploadMerge.needsUpload;
    if (needsUpload) {
        const result = await uploadApprovedAssets(client, input, uploads);
        uploaded = result.uploads;
        Object.assign(uploads, result.uploads);
        const uploadError = result.error;
        if (uploadError !== undefined) {
            return retryable(uploadError, 'none', {
                uploads,
                write: {
                    performed: false,
                    confirmed: false,
                    confirmedBy: 'none',
                    effect: 'none',
                    at: new Date(clock()).toISOString(),
                },
            });
        }
        needsUpload = false;
    }
    const merge = computeOwnedMerge(baseline, input, uploaded);
    if (!merge.changed) {
        const write: ReconcileWriteEvidence = {
            performed: false,
            confirmed: true,
            confirmedBy: 'already-applied',
            effect: 'confirmed',
            at: new Date(clock()).toISOString(),
        };
        return {
            status: 'unchanged',
            changed: false,
            url: input.url,
            metadata: metadataOf(input, uploads, {
                status: 'unchanged',
                effect: 'confirmed',
                write,
                readback: readbackOf(baseline, true),
            }),
        };
    }

    let fresh: MicrofeedItem | undefined;
    try {
        fresh = await fetchProviderItem(client, input.itemId);
    } catch (error: unknown) {
        return retryable(`fresh provider read before update failed: ${messageOf(error)}`, 'none');
    }
    if (fresh === undefined) return conflict(`bound microfeed item ${input.itemId} disappeared before update`);
    const freshIdentityError = verifyIdentity(fresh, input, client);
    if (freshIdentityError !== undefined) return conflict(freshIdentityError);
    if (canonicalItemDigest(fresh) !== baselineDigest) {
        return conflict('item changed concurrently during reconciliation; operator review required', {
            readback: readbackOf(fresh, false),
            write: {
                performed: false,
                confirmed: false,
                confirmedBy: 'none',
                effect: 'none',
                at: new Date(clock()).toISOString(),
            },
        });
    }
    const finalPatch = computeOwnedMerge(fresh, input, uploaded).patch;
    const attemptedAt = new Date(clock()).toISOString();
    try {
        await client.updateItem(input.itemId, finalPatch);
    } catch (updateError: unknown) {
        // Uncertain/lost response: read back once before deciding effect; never resend blindly.
        let after: MicrofeedItem | undefined;
        try {
            after = await fetchProviderItem(client, input.itemId);
        } catch (readbackError: unknown) {
            return retryable(
                `update outcome uncertain (${messageOf(updateError)}) and readback failed (${messageOf(readbackError)}); read before retry`,
                'unknown',
                {
                    uploads,
                    write: {
                        performed: true,
                        confirmed: false,
                        confirmedBy: 'none',
                        effect: 'unknown',
                        at: attemptedAt,
                    },
                    readback: unavailableReadback(),
                },
            );
        }
        if (after === undefined) {
            return retryable(`update outcome uncertain and item disappeared on readback`, 'unknown', {
                uploads,
                write: { performed: true, confirmed: false, confirmedBy: 'none', effect: 'unknown', at: attemptedAt },
                readback: unavailableReadback(),
            });
        }
        const afterIdentityError = verifyIdentity(after, input, client);
        const afterMerge = computeOwnedMerge(after, input, uploaded);
        const matches = afterIdentityError === undefined && !afterMerge.needsUpload && !afterMerge.changed;
        if (matches) {
            const write: ReconcileWriteEvidence = {
                performed: true,
                confirmed: true,
                confirmedBy: 'readback',
                effect: 'confirmed',
                at: attemptedAt,
            };
            return {
                status: 'reconciled',
                changed: true,
                url: input.url,
                metadata: metadataOf(input, uploads, {
                    status: 'reconciled',
                    effect: 'confirmed',
                    write,
                    readback: readbackOf(after, true),
                    reconciledByReadback: true,
                }),
            };
        }
        if (canonicalItemDigest(after) === baselineDigest) {
            return retryable(`update was not applied (${messageOf(updateError)}); safe to retry`, 'none', {
                uploads,
                write: { performed: false, confirmed: false, confirmedBy: 'none', effect: 'none', at: attemptedAt },
                readback: readbackOf(after, false),
            });
        }
        return conflict('item changed after an uncertain update; operator review required', {
            uploads,
            write: { performed: true, confirmed: false, confirmedBy: 'none', effect: 'unknown', at: attemptedAt },
            readback: readbackOf(after, false),
        });
    }

    // Provider acknowledged the update; capture readback evidence for 0581 and verify owned state.
    let readback: ReconcileReadbackEvidence;
    let after: MicrofeedItem | undefined;
    try {
        after = await fetchProviderItem(client, input.itemId);
    } catch {
        after = undefined;
    }
    if (after === undefined) {
        const write: ReconcileWriteEvidence = {
            performed: true,
            confirmed: true,
            confirmedBy: 'provider-response',
            effect: 'confirmed',
            at: attemptedAt,
        };
        return {
            status: 'verifying',
            changed: true,
            url: input.url,
            metadata: metadataOf(input, uploads, {
                status: 'verifying',
                effect: 'confirmed',
                write,
                readback: unavailableReadback(),
            }),
        };
    }
    const afterIdentityError = verifyIdentity(after, input, client);
    const afterMerge = computeOwnedMerge(after, input, uploaded);
    const matches = afterIdentityError === undefined && !afterMerge.needsUpload && !afterMerge.changed;
    readback = readbackOf(after, matches);
    if (!matches) {
        return conflict('readback after update does not match the expected owned artwork', {
            uploads,
            write: {
                performed: true,
                confirmed: false,
                confirmedBy: 'none',
                effect: 'unknown',
                at: attemptedAt,
            },
            readback,
        });
    }
    const write: ReconcileWriteEvidence = {
        performed: true,
        confirmed: true,
        confirmedBy: 'provider-response',
        effect: 'confirmed',
        at: attemptedAt,
    };
    return {
        status: 'reconciled',
        changed: true,
        url: input.url,
        metadata: metadataOf(input, uploads, {
            status: 'reconciled',
            effect: 'confirmed',
            write,
            readback,
            incompleteRegionDetected: merge.incompleteRegion,
        }),
    };
}

// Keep the explicit status union close to its metadata contract for callers that narrow on it.
/** Outcome statuses that count as a confirmed/readback-reconciled repair. */
export const RECONCILE_OK_STATUSES: readonly ReconcileArtworkOutcome['status'][] = [
    'reconciled',
    'unchanged',
    'verifying',
];
