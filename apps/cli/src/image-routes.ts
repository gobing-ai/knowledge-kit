/**
 * The `image_routes` config resolver (B9 / task 0575, design `media-provider-registries.md` §3.2).
 *
 * One resolver in the CLI: the stages and the H3 time budget need the resolved provider before
 * image-gen runs. Validation happens here for the whole block at once, naming the offending key,
 * so a bad route stops the launch before anything is spent.
 */
import { IMAGE_PROVIDER_NAMES, PINNED_IMAGE_MODELS } from '@gobing-ai/kk-core';
import type { ContentConfigDocument } from './commands/content';

/** The four image uses a route may name. */
export const IMAGE_ROUTE_USES = ['cover', 'card', 'figure', 'desk'] as const;
/** One image route key: cover, card, figure or desk. */
export type ImageRouteUse = (typeof IMAGE_ROUTE_USES)[number];

/** A model that reaches a shell command (design §4). */
export const IMAGE_ROUTE_MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]*$/;

/** One resolved image route: today's string forms (`''`, `'true'`, or a comma list for fallback). */
export interface ImageRoute {
    provider: string;
    model: string;
    fallback: string;
}

/** The validated `image_routes` block. */
export interface ImageRoutes {
    cover?: ImageRoute;
    card?: ImageRoute;
    figure?: ImageRoute;
    desk?: ImageRoute;
}

/** A route block failure, carrying the offending config key for the exit-2 message. */
export class ImageRoutesConfigError extends Error {
    readonly key: string;

    constructor(key: string, message: string) {
        super(message);
        this.name = 'ImageRoutesConfigError';
        this.key = key;
    }
}

/** Today's defaults per use; `desk` has none (image-gen chooses its own provider). */
const USE_DEFAULTS: Readonly<Partial<Record<ImageRouteUse, ImageRoute>>> = {
    cover: { provider: 'minimax', model: 'image-01', fallback: '' },
    card: { provider: 'minimax', model: 'image-01', fallback: 'true' },
    figure: { provider: 'minimax', model: 'image-01', fallback: '' },
};

const ROUTE_KEYS = new Set(['provider', 'model', 'fallback']);

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function fail(key: string, message: string): never {
    throw new ImageRoutesConfigError(key, `${key}: ${message}`);
}

function isProviderName(value: string): boolean {
    return (IMAGE_PROVIDER_NAMES as readonly string[]).includes(value);
}

/** The pinned model of a provider, or undefined when the provider runs its requested model. */
export function pinnedImageModel(provider: string): string | undefined {
    return Object.hasOwn(PINNED_IMAGE_MODELS, provider)
        ? PINNED_IMAGE_MODELS[provider as keyof typeof PINNED_IMAGE_MODELS]
        : undefined;
}

/** Apply the pinned-model rule: a pinned provider runs its own model with no fallback. */
function applyPin(route: ImageRoute): ImageRoute {
    const pinned = pinnedImageModel(route.provider);
    return pinned === undefined ? route : { provider: route.provider, model: pinned, fallback: '' };
}

function parseRoute(use: ImageRouteUse, value: unknown): ImageRoute {
    const base = `image_routes.${use}`;
    if (!isRecord(value)) fail(base, 'expected an object with provider, optional model and fallback');
    for (const key of Object.keys(value)) {
        if (!ROUTE_KEYS.has(key)) fail(`${base}.${key}`, `unknown field '${key}'`);
    }
    const provider = value.provider;
    if (typeof provider !== 'string' || provider === '') fail(`${base}.provider`, 'a provider is required');
    if (!isProviderName(provider)) {
        fail(
            `${base}.provider`,
            `unknown image provider '${provider}' (expected one of ${IMAGE_PROVIDER_NAMES.join(', ')})`,
        );
    }
    let model = '';
    if (value.model !== undefined) {
        if (typeof value.model !== 'string' || !IMAGE_ROUTE_MODEL_PATTERN.test(value.model)) {
            fail(`${base}.model`, `model '${String(value.model)}' is not a safe model name`);
        }
        model = value.model;
    }
    let fallback = '';
    if (value.fallback !== undefined) {
        if (value.fallback === true) {
            fallback = 'true';
        } else if (Array.isArray(value.fallback)) {
            for (const name of value.fallback) {
                if (typeof name !== 'string' || !isProviderName(name)) {
                    fail(`${base}.fallback`, `unknown fallback provider '${String(name)}'`);
                }
            }
            fallback = value.fallback.join(',');
        } else {
            fail(`${base}.fallback`, 'expected true or a list of provider names');
        }
    }
    return applyPin({ provider, model, fallback });
}

/**
 * Validate and normalise the top-level `image_routes` config block.
 *
 * Throws {@link ImageRoutesConfigError} naming the offending key for an unknown route, provider,
 * field, wrong type or unsafe model string. Absent block returns `{}`.
 */
export function parseImageRoutes(config: ContentConfigDocument): ImageRoutes {
    const raw = config.image_routes;
    if (raw === undefined) return {};
    if (!isRecord(raw)) fail('image_routes', 'expected an object with cover, card, figure or desk');
    const routes: ImageRoutes = {};
    for (const [key, value] of Object.entries(raw)) {
        if (!(IMAGE_ROUTE_USES as readonly string[]).includes(key)) {
            fail(`image_routes.${key}`, `unknown image route '${key}' (expected cover, card, figure or desk)`);
        }
        const use = key as ImageRouteUse;
        routes[use] = parseRoute(use, value);
    }
    return routes;
}

/** The raw `workflows.kk-news-generate` block, which carries the existing image settings. */
function newsBlock(config: ContentConfigDocument): Record<string, unknown> {
    const workflows = isRecord(config.workflows) ? config.workflows : {};
    return isRecord(workflows['kk-news-generate']) ? (workflows['kk-news-generate'] as Record<string, unknown>) : {};
}

/** A raw news-block string setting when the key is present, else undefined. */
function blockString(block: Record<string, unknown>, key: string): string | undefined {
    const value = block[key];
    return typeof value === 'string' ? value : undefined;
}

/**
 * Resolve the values one use sends, following design §3.2:
 *
 * - **cover / card**: an existing `cover_*` / `xhs_*` provider key in the raw block wins and
 *   ignores the route (the block merged over today's defaults); otherwise the route or today's
 *   defaults apply. A present model or fallback key in the raw block replaces that field.
 * - **figure**: a figure route wins; else an h3-local cover carries over; else today's defaults.
 * - **desk**: the desk route, or `undefined` when nothing is set.
 *
 * The pinned-model rule runs last: the model is set and the fallback cleared.
 */
export function resolveImageRoute(use: ImageRouteUse, config: ContentConfigDocument): ImageRoute | undefined {
    const routes = parseImageRoutes(config);
    const block = newsBlock(config);
    if (use === 'cover' || use === 'card') {
        const keys: readonly [string, string, string] =
            use === 'cover'
                ? ['cover_provider', 'cover_model', 'cover_fallback']
                : ['xhs_provider', 'xhs_model', 'xhs_fallback'];
        const defaults = USE_DEFAULTS[use] as ImageRoute;
        const route = routes[use];
        const rawProvider = blockString(block, keys[0]);
        let provider: string;
        let model: string;
        let fallback: string;
        if (Object.hasOwn(block, keys[0])) {
            // Existing setting wins: the block merged over today's defaults; the route is ignored.
            provider = rawProvider ?? defaults.provider;
            model = blockString(block, keys[1]) ?? defaults.model;
            fallback = blockString(block, keys[2]) ?? defaults.fallback;
        } else {
            const base = route ?? defaults;
            provider = base.provider;
            model = Object.hasOwn(block, keys[1]) ? (blockString(block, keys[1]) ?? '') : base.model;
            fallback = Object.hasOwn(block, keys[2]) ? (blockString(block, keys[2]) ?? '') : base.fallback;
        }
        return applyPin({ provider, model, fallback });
    }
    if (use === 'figure') {
        if (routes.figure !== undefined) return routes.figure;
        const cover = resolveImageRoute('cover', config);
        if (cover?.provider === 'h3-local') return { provider: 'h3-local', model: 'h3', fallback: '' };
        return { ...(USE_DEFAULTS.figure as ImageRoute) };
    }
    return routes.desk;
}
