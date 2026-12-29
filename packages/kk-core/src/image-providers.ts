/**
 * The image provider registry names (B9 / task 0575).
 *
 * `plugins/generations/image-gen` types its `PROVIDERS` table by these names, so a missing or
 * misspelled row fails typecheck; the CLI validates `image_routes` against the same list without
 * importing the plugin. The order is the registry's order (alphabetical keys).
 */

/** The 14 image provider names, in the registry's order. */
export const IMAGE_PROVIDER_NAMES = [
    'agnes',
    'azure',
    'codex-cli',
    'dashscope',
    'google',
    'h3-local',
    'huggingface',
    'jimeng',
    'minimax',
    'openai',
    'openrouter',
    'replicate',
    'seedream',
    'zai',
] as const;

/** One accepted image provider name. */
export type ImageProviderName = (typeof IMAGE_PROVIDER_NAMES)[number];

/**
 * Providers that always run one fixed model with no fallback (B9 R10 / 0575 R4).
 * `h3-local` is a local MLX runtime: it runs model `h3` and never another.
 */
export const PINNED_IMAGE_MODELS: Readonly<Partial<Record<ImageProviderName, string>>> = {
    'h3-local': 'h3',
};
