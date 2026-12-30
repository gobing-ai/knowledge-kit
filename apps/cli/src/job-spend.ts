/**
 * Agent-mode job spending cap and estimates (B81 / 0589, ADR-076, design
 * `generation-jobs-over-mcp.md` §3.3).
 *
 * `jobs.spend` holds the 30-day USD cap and the provider prices. Only paid agent-mode jobs reserve;
 * local voice engines and an `h3-local` primary image provider are free, and an
 * agent video job uses the local renderer and is free. Daily-run spending is never counted.
 */

import type { Store } from '@gobing-ai/kk-store';
import type { FileSystem } from '@gobing-ai/ts-runtime';
import type { ContentConfigDocument } from './commands/content';
import { JobUsageError } from './job';
import { needsLocalSlot } from './local-slot';

/** Validated `jobs.spend` config. */
export interface SpendConfig {
    capUsd30d?: number;
    imageUsd: Record<string, number>;
    voiceUsdPer1kChars: Record<string, number>;
}

/** The local image provider; it costs nothing. */
const FREE_IMAGE_PROVIDER = 'h3-local';

const DAILY_NOTE = '; daily-run spending is not counted';

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function nonNegative(value: unknown, key: string): number {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
        throw new JobUsageError(`${key} must be a non-negative number${DAILY_NOTE}`);
    }
    return value;
}

function priceMap(value: unknown, key: string): Record<string, number> {
    if (value === undefined || value === null) return {};
    if (!isRecord(value)) throw new JobUsageError(`${key} must be an object of provider prices${DAILY_NOTE}`);
    const out: Record<string, number> = {};
    for (const [provider, raw] of Object.entries(value)) {
        out[provider] = nonNegative(raw, `${key}.${provider}`);
    }
    return out;
}

/** Validate `jobs.spend`; a wrong type or negative number is exit 2 (JobUsageError) naming the key. */
export function parseSpendConfig(config: ContentConfigDocument): SpendConfig {
    const jobs = isRecord(config.jobs) ? config.jobs : {};
    const raw = jobs.spend;
    if (raw === undefined || raw === null) return { imageUsd: {}, voiceUsdPer1kChars: {} };
    if (!isRecord(raw)) throw new JobUsageError(`jobs.spend must be an object${DAILY_NOTE}`);
    return {
        ...(raw.cap_usd_30d === undefined ? {} : { capUsd30d: nonNegative(raw.cap_usd_30d, 'jobs.spend.cap_usd_30d') }),
        imageUsd: priceMap(raw.image_usd, 'jobs.spend.image_usd'),
        voiceUsdPer1kChars: priceMap(raw.voice_usd_per_1k_chars, 'jobs.spend.voice_usd_per_1k_chars'),
    };
}

/** The first request Doc's `metadata.imageGen` (undefined when absent). */
export function requestImageGen(parsedRequest: unknown): unknown {
    if (!Array.isArray(parsedRequest) || parsedRequest.length === 0) return undefined;
    const doc = parsedRequest[0];
    if (doc === null || typeof doc !== 'object') return undefined;
    const metadata = (doc as { metadata?: unknown }).metadata;
    if (metadata === null || typeof metadata !== 'object') return undefined;
    return (metadata as { imageGen?: unknown }).imageGen;
}

/** Total characters of the request's Doc bodies. */
function requestChars(parsedRequest: unknown): number {
    if (!Array.isArray(parsedRequest)) return 0;
    let chars = 0;
    for (const doc of parsedRequest) {
        if (doc !== null && typeof doc === 'object' && typeof (doc as { body?: unknown }).body === 'string') {
            chars += (doc as { body: string }).body.length;
        }
    }
    return chars;
}

/** What a paid agent job reserves; a free job needs no reservation and no cap. */
export type SpendPlan = { free: true } | { free: false; provider: string; estimateUsd: number; capUsd30d: number };

/**
 * Price a job for agent mode. Free jobs (local voice/h3-local image, video-gen) skip the cap.
 * A paid provider with no price, a missing cap, an image request with no explicit provider or a
 * `fallback: true` is refused with a message naming the setting (exit 2).
 */
export function priceAgentJob(args: {
    kind: string;
    target: string | null;
    parsedRequest: unknown;
    config: ContentConfigDocument;
    env: Record<string, string | undefined>;
}): SpendPlan {
    const fail = (message: string): never => {
        throw new JobUsageError(`${message}${DAILY_NOTE}`);
    };
    if (args.kind === 'video-gen') return { free: true };
    const imageGen = args.kind === 'image' ? requestImageGen(args.parsedRequest) : undefined;
    // `h3-local` pins itself and never falls back, so only an h3-local *primary* makes an image job
    // free; a paid provider that merely falls back to it still spends.
    const pricedGen =
        isRecord(imageGen) && Array.isArray(imageGen.fallback)
            ? { ...imageGen, fallback: imageGen.fallback.filter((name) => name !== FREE_IMAGE_PROVIDER) }
            : imageGen;
    if (needsLocalSlot(args.kind, args.target, pricedGen, args.env)) return { free: true };
    const prices = parseSpendConfig(args.config);
    let estimateUsd: number;
    let providerLabel: string;
    if (args.kind === 'voice') {
        const engine = args.target ?? '';
        const price = prices.voiceUsdPer1kChars[engine];
        if (price === undefined) {
            fail(`paid voice provider '${engine}' has no price; add jobs.spend.voice_usd_per_1k_chars.${engine}`);
        }
        // Same parse as voice-gen: the setting counts retries, so syntheses = 1 + retries.
        const retries = Number.parseInt(args.env.VOICEBOX_MAX_VERIFY_ATTEMPTS ?? '2', 10) || 0;
        const syntheses = Math.max(0, retries) + 1;
        estimateUsd = ((price as number) * requestChars(args.parsedRequest) * syntheses) / 1000;
        providerLabel = engine;
    } else if (args.kind === 'image') {
        if (!isRecord(imageGen)) {
            fail('an agent image job needs a route with an explicit provider; configure image_routes.<use>');
        }
        const gen = pricedGen as Record<string, unknown>;
        const provider = typeof gen.provider === 'string' ? gen.provider : '';
        if (provider === '') {
            fail('an agent image job needs an explicit provider from image_routes.<use>');
        }
        if (gen.fallback === true) {
            fail('an agent image job cannot use fallback: true; list explicit providers with prices in image_routes');
        }
        const fallback = Array.isArray(gen.fallback)
            ? gen.fallback.filter((name): name is string => typeof name === 'string')
            : [];
        const providers = [provider as string, ...fallback];
        let highest = -1;
        let highestProvider = provider as string;
        for (const name of providers) {
            const price = prices.imageUsd[name];
            if (price === undefined) {
                fail(`paid image provider '${name}' has no price; add jobs.spend.image_usd.${name}`);
            }
            if ((price as number) > highest) {
                highest = price as number;
                highestProvider = name;
            }
        }
        const rawCount = gen.count;
        const count = typeof rawCount === 'number' && Number.isInteger(rawCount) && rawCount > 0 ? rawCount : 1;
        estimateUsd = highest * count;
        providerLabel = highestProvider;
    } else {
        return { free: true };
    }
    if (prices.capUsd30d === undefined) {
        fail(
            `jobs.spend.cap_usd_30d is not configured; a paid agent job needs a 30-day cap (estimate $${estimateUsd.toFixed(4)})`,
        );
    }
    return { free: false, provider: providerLabel, estimateUsd, capUsd30d: prices.capUsd30d as number };
}

/** The growing-cap refusal: names estimate, recorded spend, cap and the daily-run exclusion. */
export function overCapError(estimateUsd: number, spentUsd: number, capUsd: number): JobUsageError {
    return new JobUsageError(
        `agent job estimate $${estimateUsd.toFixed(4)} would exceed the spending cap $${capUsd.toFixed(2)}: recorded spend $${spentUsd.toFixed(4)} over the last 30 days${DAILY_NOTE}`,
    );
}

/**
 * Settle a finished job's reservation (R5): voice settles to its estimate; an image job settles
 * to the sum of priced `Content.metadata.images[].provider` (an unpriced provider keeps the
 * estimate). No row exists for free or operator jobs, so those are untouched no-ops.
 */
export async function settleSucceededJob(args: {
    store: Store;
    key: string;
    kind: string;
    outputPath: string;
    fs: FileSystem;
    config: ContentConfigDocument;
}): Promise<void> {
    if (args.kind === 'voice') {
        await args.store.jobSpend.settleToEstimate(args.key);
        return;
    }
    if (args.kind !== 'image') return;
    const prices = parseSpendConfig(args.config).imageUsd;
    let parsed: { metadata?: { images?: unknown } };
    try {
        parsed = JSON.parse(await args.fs.readFile(args.outputPath)) as { metadata?: { images?: unknown } };
    } catch {
        return;
    }
    const images = parsed.metadata?.images;
    if (!Array.isArray(images)) return;
    let total = 0;
    for (const image of images) {
        const provider =
            image !== null && typeof image === 'object' ? (image as { provider?: unknown }).provider : undefined;
        if (typeof provider !== 'string') return;
        const price = prices[provider] ?? (provider === FREE_IMAGE_PROVIDER ? 0 : undefined);
        if (price === undefined) return;
        total += price;
    }
    await args.store.jobSpend.settle(args.key, total);
}
