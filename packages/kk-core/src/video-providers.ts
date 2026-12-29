/**
 * The video render provider names (B9 / task 0576).
 *
 * Names only, in today's schema order. This module imports nothing so the Board can bundle it
 * through the `@gobing-ai/kk-core/video-providers` subpath without pulling in Zod; the schema, the
 * CLI, the Media Desk, the Board and video-gen all read this one list.
 */

/** The five video render providers, in schema order. */
export const VIDEO_RENDER_PROVIDERS = [
    'local-ken-burns',
    'wan21-i2v',
    'comfyui-minimax-h3',
    'musetalk',
    'echomimic-v2',
] as const;

/** One accepted video render provider name. */
export type VideoRenderProviderName = (typeof VIDEO_RENDER_PROVIDERS)[number];
