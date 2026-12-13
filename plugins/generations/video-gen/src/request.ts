import { extname, isAbsolute, resolve } from 'node:path';
import {
    type VideoRenderProvider,
    VideoRenderProviderSchema,
    type VideoVisualMode,
    VideoVisualModeSchema,
} from '@gobing-ai/kk-core';
import { z } from 'zod';

/**
 * Visual modes this milestone actually renders. `avatar` and `hybrid-pip` are declared in the
 * shared contract but ship with 0452, so naming one here fails closed instead of rendering a
 * silent editorial fallback the operator did not ask for.
 */
/** Visual modes this build renders (0452 lifts the editorial-only guard). */
export const SHIPPED_VISUAL_MODES = ['editorial', 'avatar', 'hybrid-pip'] as const;

/** Visual providers this build can actually produce. */
export const SHIPPED_PROVIDERS = [
    'local-ken-burns',
    'wan21-i2v',
    'comfyui-minimax-h3',
    'musetalk',
    'echomimic-v2',
] as const;

/** Providers an editorial reel can render. */
export const EDITORIAL_PROVIDERS = ['local-ken-burns', 'wan21-i2v', 'comfyui-minimax-h3'] as const;

/** Providers an avatar request may name; `hybrid-pip` overlays a MuseTalk bubble only. */
export const AVATAR_PROVIDERS = ['musetalk', 'echomimic-v2'] as const;

/** Image extensions an accepted host portrait may carry. */
export const PORTRAIT_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp'] as const;

/** The operator's tracking-ledger id shape: `C<episode>-<seq>` (0531). */
export const CLIP_ID_PATTERN = /^C\d{4}-\d{2}$/;

/** Explicit teaser window; both bounds are seconds into the episode audio. */
export const HookWindowSchema = z.strictObject({
    startSec: z.number().min(0),
    endSec: z.number().positive(),
});

/**
 * A window on the **video** clock (t = 0 is the first rendered frame) where the host bubble shows
 * (0529). Order, overlap and the render-length bound are judged by `assertPresenterWindows`.
 */
export const PresenterWindowSchema = z.strictObject({
    startSec: z.number().nonnegative(),
    endSec: z.number().positive(),
});

/** Colab GPU options (0451); ignored unless `provider` is `wan21-i2v`. */
export const ColabRequestSchema = z.strictObject({
    gpu: z.enum(['T4', 'L4', 'A100']).optional(),
    timeoutMs: z.number().int().positive().optional(),
    maxMonthlyCcu: z.number().positive().optional(),
    cacheDir: z.string().min(1).optional(),
});

/**
 * Plugin-local generator request (`--in`). The output contract is shared in `@gobing-ai/kk-core`;
 * the request stays here because generators own their own input shape (no `Brief` schema in core).
 *
 * This is the **legacy daily** shape: it carries no discriminator and resolves its own work-dir
 * artifacts. A standalone brief sends `inputKind: "explicit"` instead (D91/0454).
 */
export const VideoGenRequestSchema = z.strictObject({
    workDir: z.string().min(1),
    runDate: z.string().regex(/^\d{8}$/),
    visualMode: VideoVisualModeSchema,
    hook: HookWindowSchema.optional(),
    /** Visual provider; absent means the local Ken-Burns reel (editorial) or `musetalk` (avatar). */
    provider: VideoRenderProviderSchema.optional(),
    colab: ColabRequestSchema.optional(),
    /** The operator's own (or consented) portrait for `avatar`/`hybrid-pip`; never discovered. */
    hostPortraitPath: z.string().min(1).optional(),
});

/** Parsed {@link VideoGenRequestSchema} payload. */
export type VideoGenRequest = z.infer<typeof VideoGenRequestSchema>;

/** Parsed {@link ColabRequestSchema} payload. */
export type ColabRequest = z.infer<typeof ColabRequestSchema>;

/** Parsed explicit hook window from {@link HookWindowSchema}. */
export type RequestedHookWindow = z.infer<typeof HookWindowSchema>;

/**
 * Copy overrides a standalone brief may carry. Daily runs keep the shipped kinetic captions and the
 * podcast CTA, so nothing here can leak into the legacy path.
 */
export const VideoPresentationSchema = z.strictObject({
    captionStyle: z.enum(['kinetic', 'off']),
    brandLabel: z.string().min(1).optional(),
    cta: z.string().min(1).optional(),
    /** Synthetic-media disclosure chip; optional so a pre-0532 standalone request still parses. */
    aiLabel: z.enum(['always', 'off']).optional(),
});

/** Parsed {@link VideoPresentationSchema} payload. */
export type VideoPresentation = z.infer<typeof VideoPresentationSchema>;

/**
 * Standalone (non-news) render brief (D91 R1). The discriminator is what separates it from the
 * daily request: without it, the strict daily parser judges the payload. Every path is resolved
 * against the request file's directory before the value leaves this module, so no later step
 * guesses a base directory.
 */
export const ExplicitVideoRequestSchema = z.strictObject({
    inputKind: z.literal('explicit'),
    title: z.string().min(1),
    description: z.string().min(1).optional(),
    audioPath: z.string().min(1),
    /** Empty is legal only for `avatar`, which needs a portrait instead of stills (0455). */
    imagePaths: z.array(z.string().min(1)),
    imageCues: z.array(z.string().trim().min(1)).optional(),
    hostPortraitPath: z.string().min(1).optional(),
    outputDir: z.string().min(1),
    visualMode: VideoVisualModeSchema,
    /** Reel length when the brief names no hook window. */
    durationTargetSec: z.number().positive(),
    hook: HookWindowSchema.optional(),
    /**
     * `hybrid-pip` only: the bubble's windows on the video clock; one presenter clip per window.
     * `.min(1)` because an empty list reads as "no bubble" while the renderer would show one on every
     * frame — dropping the key is how a brief keeps the legacy full-length bubble.
     */
    presenterWindows: z.array(PresenterWindowSchema).min(1).optional(),
    /** Operator tracking-ledger id (`C0012-02`), copied into the Content metadata (0531). */
    clipId: z.string().regex(CLIP_ID_PATTERN, 'clipId must look like C0012-02').optional(),
    presentation: VideoPresentationSchema,
    provider: VideoRenderProviderSchema.optional(),
    /** Standalone editorial GPU failures propagate unless this is explicitly `true`. */
    allowEditorialFallback: z.boolean().optional(),
    colab: ColabRequestSchema.optional(),
});

/** Parsed {@link ExplicitVideoRequestSchema} payload (paths already absolute). */
export type ExplicitVideoRequest = z.infer<typeof ExplicitVideoRequestSchema>;

/** A normalized request plus the shape it arrived in. */
export type VideoGenRequestInput =
    | { inputKind: 'daily'; request: VideoGenRequest }
    | { inputKind: 'explicit'; request: ExplicitVideoRequest };

function describeIssues(error: z.ZodError): string {
    return error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`).join('; ');
}

/**
 * Validate the request JSON, failing closed on shape and on a mode this milestone does not ship.
 * Runs before any `ffprobe`/`ffmpeg`/`uv`/Chromium spawn (R6).
 */
/**
 * Mode/provider agreement, shared by the daily and standalone parsers so both fail closed on one
 * ladder (0452 R4). The zod enums already refuse unknown values; the checks below are about which
 * mode may name which provider, and about the portrait an avatar mode needs.
 */
function resolveModeProvider(args: {
    visualMode: VideoVisualMode;
    provider: VideoRenderProvider | undefined;
    hostPortraitPath: string | undefined;
}): VideoRenderProvider | undefined {
    const mode = args.visualMode;
    const provider = args.provider;
    if (mode === 'editorial') {
        // The avatar providers drive the presenter shells; an editorial reel cannot use them.
        if (provider !== undefined && !(EDITORIAL_PROVIDERS as readonly string[]).includes(provider)) {
            throw new Error(
                `video-gen: visualMode "editorial" renders ${EDITORIAL_PROVIDERS.join(' or ')}; "${provider}" needs visualMode "avatar"`,
            );
        }
        return provider;
    }
    // 0452 R4: avatar modes fail closed on the request before any Colab spawn.
    const avatarProvider = provider ?? 'musetalk';
    if (!(AVATAR_PROVIDERS as readonly string[]).includes(avatarProvider)) {
        throw new Error(
            `video-gen: visualMode "${mode}" needs a presenter provider (${AVATAR_PROVIDERS.join(', ')}), got "${avatarProvider}"`,
        );
    }
    if (mode === 'hybrid-pip' && avatarProvider !== 'musetalk') {
        throw new Error(`video-gen: hybrid-pip overlays a musetalk bubble only; got provider "${avatarProvider}"`);
    }
    const portrait = args.hostPortraitPath;
    if (portrait === undefined) {
        throw new Error(
            `video-gen: visualMode "${mode}" requires hostPortraitPath (the operator's own or consented portrait)`,
        );
    }
    if (!isAbsolute(portrait)) {
        throw new Error(`video-gen: hostPortraitPath must be absolute, got "${portrait}"`);
    }
    const portraitExtension = extname(portrait).toLowerCase();
    if (!(PORTRAIT_EXTENSIONS as readonly string[]).includes(portraitExtension)) {
        throw new Error(
            `video-gen: hostPortraitPath must be an image (${PORTRAIT_EXTENSIONS.join(', ')}), got "${portraitExtension || '(none)'}"`,
        );
    }
    return avatarProvider;
}

export function parseVideoGenRequest(raw: unknown): VideoGenRequest {
    const parsed = VideoGenRequestSchema.safeParse(raw);
    if (!parsed.success) {
        throw new Error(`video-gen: invalid request: ${describeIssues(parsed.error)}`);
    }
    const provider = resolveModeProvider({
        visualMode: parsed.data.visualMode,
        provider: parsed.data.provider,
        hostPortraitPath: parsed.data.hostPortraitPath,
    });
    return provider === parsed.data.provider ? parsed.data : { ...parsed.data, provider };
}

/**
 * Parse a standalone brief, resolving every path against `baseDir` (the request file's directory)
 * so downstream steps never re-derive a base directory.
 */
export function parseExplicitVideoRequest(raw: unknown, baseDir: string = process.cwd()): ExplicitVideoRequest {
    const parsed = ExplicitVideoRequestSchema.safeParse(raw);
    if (!parsed.success) {
        throw new Error(`video-gen: invalid explicit request: ${describeIssues(parsed.error)}`);
    }
    const absolute = (path: string): string => (isAbsolute(path) ? path : resolve(baseDir, path));
    const request: ExplicitVideoRequest = {
        ...parsed.data,
        audioPath: absolute(parsed.data.audioPath),
        imagePaths: parsed.data.imagePaths.map((path) => absolute(path)),
        outputDir: absolute(parsed.data.outputDir),
        ...(parsed.data.hostPortraitPath === undefined
            ? {}
            : { hostPortraitPath: absolute(parsed.data.hostPortraitPath) }),
    };
    // A standalone brief names its own media, so the still requirement is checked here: only the
    // full-frame avatar format can render without one (D91 R2, 0455).
    if (request.visualMode !== 'avatar' && request.imagePaths.length === 0) {
        throw new Error(
            `video-gen: visualMode "${request.visualMode}" needs at least one image (avatar is the only mode without stills)`,
        );
    }
    // 0529: only the PiP shell has a bubble to place, so windows on any other mode are a brief bug.
    if (request.presenterWindows !== undefined && request.visualMode !== 'hybrid-pip') {
        throw new Error(`video-gen: presenterWindows need visualMode "hybrid-pip", got "${request.visualMode}"`);
    }
    const provider = resolveModeProvider({
        visualMode: request.visualMode,
        provider: request.provider,
        hostPortraitPath: request.hostPortraitPath,
    });
    if (request.imageCues !== undefined) {
        if (request.visualMode !== 'editorial' || (provider !== undefined && provider !== 'local-ken-burns')) {
            throw new Error('video-gen: imageCues require local editorial rendering');
        }
        if (request.imageCues.length !== request.imagePaths.length - 1) {
            throw new Error('video-gen: imageCues needs one phrase per image after the first');
        }
    }
    return provider === request.provider ? request : { ...request, provider };
}

/**
 * Read the request out of an executor input file.
 *
 * WHY two shapes: `kk executor run` validates a generator's `--in` against the kind contract, which
 * requires a `Doc[]` (ADR-009), so the plugin's own request rides in the first Doc's `metadata` —
 * the same way every other generator receives its work. A bare request object stays accepted for a
 * direct `bun src/index.ts --in request.json` run (dogfood/debug).
 */
export function parseVideoGenRequestInput(raw: unknown, baseDir?: string): VideoGenRequestInput {
    const payload = unwrapRequestPayload(raw);
    const record = payload as Record<string, unknown>;
    const discriminator = record.inputKind;
    if (discriminator === 'explicit') {
        return { inputKind: 'explicit', request: parseExplicitVideoRequest(record, baseDir) };
    }
    if (discriminator !== undefined) {
        throw new Error(
            `video-gen: unknown inputKind "${String(discriminator)}" (send "explicit" for a standalone brief, or no inputKind for a daily request)`,
        );
    }
    return { inputKind: 'daily', request: parseVideoGenRequest(record) };
}

/** The request payload from either a bare object or the `Doc[]` envelope `kk executor run` sends. */
function unwrapRequestPayload(raw: unknown): unknown {
    if (!Array.isArray(raw)) return raw;
    const first = raw[0];
    if (typeof first !== 'object' || first === null) {
        throw new Error('video-gen: --in must be a Doc[] whose first entry carries the request in metadata');
    }
    const metadata = (first as { metadata?: unknown }).metadata;
    if (typeof metadata !== 'object' || metadata === null) {
        throw new Error('video-gen: --in Doc[0] carries no metadata (the request rides in the first Doc)');
    }
    return metadata;
}
