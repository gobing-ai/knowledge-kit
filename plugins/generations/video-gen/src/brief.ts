import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Doc, VideoVisualMode } from '@gobing-ai/kk-core';
import type { FileSystem } from '@gobing-ai/ts-runtime';
import { z } from 'zod';
import { nodeFileSystem } from './fs';
import { probeAudioDuration } from './hook-slicer';
import { type RunProcess, runtimeRunProcess } from './process';
import {
    AVATAR_PROVIDERS,
    CLIP_ID_PATTERN,
    ColabRequestSchema,
    type ExplicitVideoRequest,
    ExplicitVideoRequestSchema,
    HookWindowSchema,
    PresenterWindowSchema,
    parseExplicitVideoRequest,
    VideoPresentationSchema,
} from './request';

/**
 * Standalone video briefs (D91 R2–R3, task 0455).
 *
 * A brief is authored YAML; the shipped `presets/` are portable data; runtime settings (provider,
 * GPU, fallback) live in operator config, never in a brief or a preset. This module is the only
 * place those three layers meet, and its output is the request 0454's parser already validates —
 * so a brief cannot express anything the renderer does not accept.
 *
 * Precedence: brief → style → format → built-ins for presentation, `runtime_file` → `video:` config
 * → defaults for runtime. Media paths always resolve against the brief file's directory.
 */

const DEFAULT_PLUGIN_ROOT = fileURLToPath(new URL('..', import.meta.url));

/** Shipped format presets (one file each under `presets/formats/`). */
export const SHIPPED_FORMATS = ['editorial', 'avatar', 'hybrid-pip'] as const;
/** Shipped style presets (one file each under `presets/styles/`). */
export const SHIPPED_STYLES = ['neutral', 'daily-ai', 'salty-pilot'] as const;
export const DEFAULT_VIDEO_FORMAT = 'editorial';
export const DEFAULT_VIDEO_STYLE = 'neutral';
/** Format default when the preset names no duration: a 60s short, clamped to the source at render. */
export const DEFAULT_DURATION_TARGET_SEC = 60;

/**
 * A preset name is one path segment of portable data. Anything else (separators, `..`, uppercase,
 * dots) is refused by NAME, so a traversal never becomes a read.
 */
const PRESET_NAME_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

/** Providers whose work is a Colab GPU job, and therefore need a GPU class. */
const GPU_PROVIDERS = ['wan21-i2v', 'comfyui-minimax-h3', 'musetalk', 'echomimic-v2'] as const;

/**
 * Pilot distribution platforms (0553). A platform key only SELECTS outro copy — it never authorises
 * publishing, infers a target channel, or reaches a publisher.
 */
export const CTA_PLATFORMS = ['shipinhao', 'xhs', 'bilibili', 'youtube'] as const;
/** One platform key as a brief may name it. */
export type CtaPlatform = (typeof CTA_PLATFORMS)[number];
/** The map key selected when no platform entry matches. */
export const CTA_PLATFORM_DEFAULT = 'default';

/** Presentation overrides as any single layer may declare them: every field optional. */
export const VideoPresentationOverrideSchema = z.strictObject({
    captionStyle: z.enum(['kinetic', 'off']).optional(),
    brandLabel: z.string().min(1).optional(),
    cta: z.string().min(1).optional(),
    /** Platform-keyed outro copy (0553 R1): exact key → `default` → the layer's plain `cta`. */
    ctaByPlatform: z
        .strictObject({
            shipinhao: z.string().min(1).optional(),
            xhs: z.string().min(1).optional(),
            bilibili: z.string().min(1).optional(),
            youtube: z.string().min(1).optional(),
            default: z.string().min(1).optional(),
        })
        .optional(),
    /** `always` draws the AI生成 chip on an editorial reel; `off` is refused on a presenter mode. */
    aiLabel: z.enum(['always', 'off']).optional(),
});

/** A layer that declares presentation overrides (format, style or the brief itself). */
export type VideoPresentationOverride = z.infer<typeof VideoPresentationOverrideSchema>;

/**
 * The authored `brief.yaml`. Strict on purpose: a typo in a field name must fail the run, not be
 * silently dropped. No provider, GPU, credential or output-path key belongs here.
 */
export const VideoBriefSchema = z.strictObject({
    title: z.string().min(1),
    audio: z.string().min(1),
    images: z.array(z.string().min(1)).optional(),
    imageCues: ExplicitVideoRequestSchema.shape.imageCues,
    format: z.string().min(1).optional(),
    style: z.string().min(1).optional(),
    description: z.string().min(1).optional(),
    portrait: z.string().min(1).optional(),
    clip: HookWindowSchema.optional(),
    /** `hybrid-pip` only; `.min(1)` so an empty list fails instead of rendering a full-length bubble. */
    presenterWindows: z.array(PresenterWindowSchema).min(1).optional(),
    /** Operator tracking-ledger id, `C<episode>-<seq>`; the pilot joins renders to its ledger with it. */
    clipId: z.string().regex(CLIP_ID_PATTERN).optional(),
    presentation: VideoPresentationOverrideSchema.optional(),
});

/** Parsed {@link VideoBriefSchema} payload. */
export type VideoBrief = z.infer<typeof VideoBriefSchema>;

/** A format preset: the visual mode plus its default reel length and presentation. */
export const VideoFormatPresetSchema = z.strictObject({
    visualMode: z.enum(['editorial', 'avatar', 'hybrid-pip']),
    durationTargetSec: z.number().positive().optional(),
    presentation: VideoPresentationOverrideSchema.optional(),
});

/** A style preset: presentation only — the look, never the mode or the runtime. */
export const VideoStylePresetSchema = z.strictObject({
    presentation: VideoPresentationOverrideSchema.optional(),
});

/**
 * Runtime settings, from a `runtime_file` or the operator config's `video:` key. Provider choice,
 * fallback policy and GPU class are operator decisions, not portable preset data.
 */
export const VideoRuntimeSchema = z.strictObject({
    /** Which platform's outro copy this run targets (0553 R1); text selection only. */
    platform: z.enum(CTA_PLATFORMS).optional(),
    provider: z.enum(['local-ken-burns', 'wan21-i2v', 'comfyui-minimax-h3', 'musetalk', 'echomimic-v2']).optional(),
    allowEditorialFallback: z.boolean().optional(),
    colab: ColabRequestSchema.optional(),
});

/** Parsed {@link VideoRuntimeSchema} payload. */
export type VideoRuntime = z.infer<typeof VideoRuntimeSchema>;

/** Which layer supplied the runtime settings. */
export type VideoRuntimeSource = 'runtime_file' | 'config' | 'default';

/** Which layer won for each resolved presentation field. */
export interface PresentationSources {
    captionStyle: 'brief' | 'style' | 'format' | 'builtin';
    brandLabel?: 'brief' | 'style' | 'format';
    cta?: 'brief' | 'style' | 'format';
    /** `mode` = forced on because the mode synthesizes a presenter. */
    aiLabel: 'brief' | 'style' | 'format' | 'builtin' | 'mode';
    /** 0553 R2: which platform key supplied `cta`; omitted when the layer's plain `cta` won. */
    ctaPlatform?: CtaPlatform | typeof CTA_PLATFORM_DEFAULT;
}

/** Everything a caller needs after resolution: the request, the executor envelope and provenance. */
export interface ResolvedVideoBrief {
    request: ExplicitVideoRequest;
    input: Doc[];
    format: string;
    style: string;
    sources: {
        runtime: VideoRuntimeSource;
        presentation: PresentationSources;
    };
}

/** Injection points: the filesystem seam, the process seam and the environment. */
export interface ResolveVideoBriefOptions {
    fs?: FileSystem;
    runProcess?: RunProcess;
    /** Where the render writes. Defaults to `<brief dir>/output`. */
    outputDir?: string;
    /** Explicit runtime YAML; beats the operator `video:` config. */
    runtimeFile?: string;
    env?: Record<string, string | undefined>;
    /** Preset root override (tests). Defaults to the plugin's own `presets/`. */
    presetsDir?: string;
}

function describeIssues(error: z.ZodError): string {
    return error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`).join('; ');
}

function asRecord(value: unknown): Record<string, unknown> | null {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : null;
}

/** Read + decode one YAML file through the fs seam, naming the file on every failure. */
async function readYaml(fs: FileSystem, path: string, label: string): Promise<unknown> {
    let text: string;
    try {
        text = await fs.readFile(path);
    } catch {
        throw new Error(`video-gen: ${label} ${path} is missing or unreadable`);
    }
    try {
        return Bun.YAML.parse(text);
    } catch {
        throw new Error(`video-gen: ${label} ${path} is not readable YAML`);
    }
}

/** Throw unless `path` is a readable, non-empty file. */
async function assertReadableFile(fs: FileSystem, path: string, label: string): Promise<void> {
    try {
        const stat = await fs.stat(path);
        if (stat === null || !stat.isFile() || (await Bun.file(path).slice(0, 1).arrayBuffer()).byteLength === 0) {
            throw new Error('no readable bytes');
        }
    } catch {
        throw new Error(`video-gen: ${label} ${path} is missing or unreadable`);
    }
}

/** Refuse a preset name that is not one portable path segment. */
function assertPresetName(name: string, kind: 'format' | 'style', shipped: readonly string[]): void {
    if (!PRESET_NAME_PATTERN.test(name)) {
        throw new Error(
            `video-gen: "${name}" is not a valid preset name for a ${kind} (lowercase letters, digits and dashes)`,
        );
    }
    if (!shipped.includes(name)) {
        throw new Error(
            `video-gen: unknown ${kind} preset "${name}" (shipped: ${[...shipped].sort().join(', ')}; add a preset file to use another)`,
        );
    }
}

/** Load one shipped preset file by name; the name check runs before any read. */
async function readPreset(
    fs: FileSystem,
    presetsDir: string,
    kind: 'format' | 'style',
    name: string,
): Promise<unknown> {
    const path = join(presetsDir, `${kind}s`, `${name}.yaml`);
    return readYaml(fs, path, `shipped ${kind} preset`);
}

/** Load a shipped format preset by name. */
export async function findShippedFormat(
    name: string,
    presetsDir = join(DEFAULT_PLUGIN_ROOT, 'presets'),
    fs: FileSystem = nodeFileSystem,
): Promise<z.infer<typeof VideoFormatPresetSchema>> {
    assertPresetName(name, 'format', SHIPPED_FORMATS);
    const parsed = VideoFormatPresetSchema.safeParse(await readPreset(fs, presetsDir, 'format', name));
    if (!parsed.success) {
        throw new Error(`video-gen: shipped format preset "${name}" is invalid: ${describeIssues(parsed.error)}`);
    }
    return parsed.data;
}

/** Load a shipped style preset by name. */
export async function findShippedStyle(
    name: string,
    presetsDir = join(DEFAULT_PLUGIN_ROOT, 'presets'),
    fs: FileSystem = nodeFileSystem,
): Promise<z.infer<typeof VideoStylePresetSchema>> {
    assertPresetName(name, 'style', SHIPPED_STYLES);
    const parsed = VideoStylePresetSchema.safeParse(await readPreset(fs, presetsDir, 'style', name));
    if (!parsed.success) {
        throw new Error(`video-gen: shipped style preset "${name}" is invalid: ${describeIssues(parsed.error)}`);
    }
    return parsed.data;
}

/** Resolve one presentation field across the layers (brief wins over style over format over builtin). */
function resolvePresentationField<K extends 'captionStyle' | 'brandLabel' | 'cta' | 'aiLabel'>(
    key: K,
    layers: {
        brief?: VideoPresentationOverride;
        style?: VideoPresentationOverride;
        format?: VideoPresentationOverride;
    },
): { value: VideoPresentationOverride[K] | undefined; source: PresentationSources[K] | undefined } {
    if (layers.brief?.[key] !== undefined) return { value: layers.brief[key], source: 'brief' };
    if (layers.style?.[key] !== undefined) return { value: layers.style[key], source: 'style' };
    if (layers.format?.[key] !== undefined) return { value: layers.format[key], source: 'format' };
    return { value: undefined, source: undefined };
}

/**
 * One layer's CTA for a platform (0553 R1): the exact key, then the map's `default`, then the layer's
 * plain `cta`. The winning key travels with the text so an operator can see which selector fired.
 */
function resolveLayerCta(
    layer: VideoPresentationOverride | undefined,
    platform: CtaPlatform | undefined,
): { value: string; ctaPlatform: CtaPlatform | typeof CTA_PLATFORM_DEFAULT } | undefined {
    const map = layer?.ctaByPlatform;
    if (map !== undefined) {
        if (platform !== undefined && map[platform] !== undefined) {
            return { value: map[platform] as string, ctaPlatform: platform };
        }
        if (map.default !== undefined) return { value: map.default, ctaPlatform: CTA_PLATFORM_DEFAULT };
    }
    if (layer?.cta !== undefined) return { value: layer.cta, ctaPlatform: CTA_PLATFORM_DEFAULT };
    return undefined;
}

/** The CTA across layers, brief → style → format, preserving an explicit brief CTA over any preset. */
function resolveCta(
    layers: {
        brief?: VideoPresentationOverride;
        style?: VideoPresentationOverride;
        format?: VideoPresentationOverride;
    },
    platform: CtaPlatform | undefined,
): {
    value: string | undefined;
    source: 'brief' | 'style' | 'format' | undefined;
    platform: PresentationSources['ctaPlatform'];
} {
    for (const name of ['brief', 'style', 'format'] as const) {
        const resolved = resolveLayerCta(layers[name], platform);
        if (resolved !== undefined) {
            return {
                value: resolved.value,
                source: name,
                platform: resolved.ctaPlatform === CTA_PLATFORM_DEFAULT ? undefined : resolved.ctaPlatform,
            };
        }
    }
    return { value: undefined, source: undefined, platform: undefined };
}

/**
 * Merge presentation with the documented precedence and record which layer won each field, so an
 * operator can see why a CTA or a brand label appeared without re-reading three files.
 *
 * `platform` (0553) selects a platform-keyed CTA and changes no other field.
 */
export function mergePresentation(
    layers: {
        brief?: VideoPresentationOverride;
        style?: VideoPresentationOverride;
        format?: VideoPresentationOverride;
    },
    visualMode: VideoVisualMode,
    platform?: CtaPlatform | undefined,
): { presentation: z.infer<typeof VideoPresentationSchema>; sources: PresentationSources } {
    const captionStyle = resolvePresentationField('captionStyle', layers);
    const brandLabel = resolvePresentationField('brandLabel', layers);
    const cta = resolveCta(layers, platform);
    const aiLabel = resolvePresentationField('aiLabel', layers);
    // A presenter mode is synthesized media: the disclosure chip is not the operator's choice, so a
    // layer asking for `off` fails the run by name instead of quietly dropping a legal notice.
    const presenterMode = visualMode !== 'editorial';
    if (presenterMode && aiLabel.value === 'off') {
        throw new Error(
            `video-gen: presentation.aiLabel "off" cannot hide the AI生成 label on visualMode "${visualMode}" (synthetic media must be labelled)`,
        );
    }
    const presentation = VideoPresentationSchema.parse({
        // Built-in: kinetic captions, the shell's own default; `cta` falls through to PODCAST_CTA.
        captionStyle: captionStyle.value ?? 'kinetic',
        ...(brandLabel.value === undefined ? {} : { brandLabel: brandLabel.value }),
        ...(cta.value === undefined ? {} : { cta: cta.value }),
        aiLabel: presenterMode ? 'always' : (aiLabel.value ?? 'off'),
    });
    return {
        presentation,
        sources: {
            captionStyle: captionStyle.source ?? 'builtin',
            ...(brandLabel.source === undefined ? {} : { brandLabel: brandLabel.source }),
            ...(cta.source === undefined ? {} : { cta: cta.source }),
            // 0553 R2: which selector supplied the text; absent for a plain layered CTA.
            ...(cta.platform === undefined ? {} : { ctaPlatform: cta.platform }),
            aiLabel: presenterMode ? 'mode' : (aiLabel.source ?? 'builtin'),
        },
    };
}

/** The operator config path: `KK_CONFIG`, else `~/.config/kk/config.yaml` (ADR-042). */
function resolveConfigPath(env: Record<string, string | undefined>): string {
    const configured = env.KK_CONFIG;
    if (typeof configured === 'string' && configured.trim() !== '') return resolve(configured.trim());
    const home = env.HOME ?? '';
    return join(home, '.config', 'kk', 'config.yaml');
}

/** Read and validate runtime settings from one source; a missing file is `null`, not an error. */
async function readRuntimeLayer(fs: FileSystem, path: string, label: string): Promise<VideoRuntime | null> {
    if (!(await fs.exists(path))) return null;
    const parsed = VideoRuntimeSchema.safeParse(await readYaml(fs, path, label));
    if (!parsed.success) {
        throw new Error(`video-gen: invalid video runtime ${path}: ${describeIssues(parsed.error)}`);
    }
    return parsed.data;
}

/**
 * Resolve the runtime layer: explicit `runtime_file` > the operator config's `video:` key > defaults.
 * A runtime file always wins whole — merging objects across layers would make the effective GPU
 * class depend on a file the operator did not edit.
 */
async function resolveRuntime(
    fs: FileSystem,
    env: Record<string, string | undefined>,
    runtimeFile: string | undefined,
): Promise<{ runtime: VideoRuntime; source: VideoRuntimeSource }> {
    if (runtimeFile !== undefined) {
        const runtime = await readRuntimeLayer(fs, resolve(runtimeFile), 'video runtime');
        if (runtime === null) throw new Error(`video-gen: video runtime ${runtimeFile} is missing or unreadable`);
        return { runtime, source: 'runtime_file' };
    }
    const configPath = resolveConfigPath(env);
    if (await fs.exists(configPath)) {
        const document = asRecord(await readYaml(fs, configPath, 'video config'));
        const section = document?.video;
        if (section !== undefined) {
            const parsed = VideoRuntimeSchema.safeParse(section);
            if (!parsed.success) {
                throw new Error(
                    `video-gen: invalid video config (video:) in ${configPath}: ${describeIssues(parsed.error)}`,
                );
            }
            return { runtime: parsed.data, source: 'config' };
        }
    }
    return { runtime: {}, source: 'default' };
}

/**
 * Refuse a provider/mode/GPU combination before any GPU allocation: avatar and PiP need a named
 * presenter provider, and every GPU provider needs an explicit GPU class.
 */
function assertRuntimeForMode(mode: ExplicitVideoRequest['visualMode'], runtime: VideoRuntime): void {
    const provider = runtime.provider;
    if (mode !== 'editorial') {
        if (provider === undefined) {
            throw new Error(
                `video-gen: format "${mode}" needs a named GPU provider in the video runtime (${AVATAR_PROVIDERS.join(' or ')})`,
            );
        }
        if (!(AVATAR_PROVIDERS as readonly string[]).includes(provider)) {
            throw new Error(
                `video-gen: format "${mode}" needs a presenter provider (${AVATAR_PROVIDERS.join(', ')}), got "${provider}"`,
            );
        }
    }
    if (provider !== undefined && (GPU_PROVIDERS as readonly string[]).includes(provider)) {
        if (runtime.colab?.gpu === undefined) {
            throw new Error(
                `video-gen: provider "${provider}" runs on Colab and needs colab.gpu (T4, L4 or A100) in the video runtime`,
            );
        }
    }
}

/** Validate a brief clip against the probed source length (the renderer would otherwise fail late). */
async function resolveClip(
    clip: { startSec: number; endSec: number } | undefined,
    audioPath: string,
    runProcess: RunProcess,
): Promise<{ startSec: number; endSec: number } | undefined> {
    if (clip === undefined) return undefined;
    // `HookWindowSchema` already forces non-negative bounds; the ordering and the source bound are
    // what a brief can still get wrong.
    if (!Number.isFinite(clip.endSec) || clip.endSec <= clip.startSec) {
        throw new Error(
            `video-gen: brief clip must end after it starts (start ${clip.startSec}s, end ${clip.endSec}s)`,
        );
    }
    const durationSec = await probeAudioDuration(audioPath, runProcess);
    if (clip.endSec > durationSec) {
        throw new Error(
            `video-gen: brief clip ends at ${clip.endSec}s but the brief audio is only ${durationSec.toFixed(1)}s`,
        );
    }
    return { startSec: clip.startSec, endSec: clip.endSec };
}

/**
 * Resolve a brief file into the request `kk executor run video-gen` consumes.
 *
 * Order is the fail-closed contract for R2: brief → presets → media readability → mode/provider/GPU
 * policy → clip bounds. Nothing here touches a renderer or a GPU, and the caller's next step is
 * either the executor or a diagnostic.
 */
export async function resolveVideoBrief(
    briefPath: string,
    options: ResolveVideoBriefOptions = {},
): Promise<ResolvedVideoBrief> {
    const fs = options.fs ?? nodeFileSystem;
    const runProcess = options.runProcess ?? runtimeRunProcess;
    const env = options.env ?? process.env;
    const presetRoot = options.presetsDir ?? join(DEFAULT_PLUGIN_ROOT, 'presets');
    const absoluteBrief = resolve(briefPath);
    const briefDir = dirname(absoluteBrief);

    const parsed = VideoBriefSchema.safeParse(await readYaml(fs, absoluteBrief, 'brief'));
    if (!parsed.success) {
        throw new Error(`video-gen: invalid brief ${absoluteBrief}: ${describeIssues(parsed.error)}`);
    }
    const brief = parsed.data;

    const formatName = brief.format ?? DEFAULT_VIDEO_FORMAT;
    const styleName = brief.style ?? DEFAULT_VIDEO_STYLE;
    const format = await findShippedFormat(formatName, presetRoot, fs);
    const style = await findShippedStyle(styleName, presetRoot, fs);
    // 0553 R1: the runtime layer is resolved before presentation so its `platform` selector can pick
    // the CTA. It reads one operator file and depends on no media, so the order changes nothing else.
    const { runtime, source: runtimeSource } = await resolveRuntime(fs, env, options.runtimeFile);
    const { presentation, sources: presentationSources } = mergePresentation(
        {
            format: format.presentation,
            style: style.presentation,
            brief: brief.presentation,
        },
        format.visualMode,
        runtime.platform,
    );

    // Media: brief-relative, absolute on output, readable before anything else happens.
    const absolute = (path: string): string => (isAbsolute(path) ? path : resolve(briefDir, path));
    const audioPath = absolute(brief.audio);
    const imagePaths = (brief.images ?? []).map(absolute);
    const portraitPath = brief.portrait === undefined ? undefined : absolute(brief.portrait);

    await assertReadableFile(fs, audioPath, 'brief audio');
    for (const [position, imagePath] of imagePaths.entries()) {
        await assertReadableFile(fs, imagePath, `brief image ${position + 1}`);
    }
    if (portraitPath !== undefined) await assertReadableFile(fs, portraitPath, 'brief portrait');

    // Mode requirements: a still for anything that composites slides, a portrait for a presenter.
    if (format.visualMode !== 'avatar' && imagePaths.length === 0) {
        throw new Error(
            `video-gen: format "${formatName}" needs at least one image (avatar is the only format with a presenter-only frame)`,
        );
    }
    if (format.visualMode !== 'editorial' && portraitPath === undefined) {
        throw new Error(`video-gen: format "${formatName}" needs a portrait (the operator's own or consented image)`);
    }

    assertRuntimeForMode(format.visualMode, runtime);
    const hook = await resolveClip(brief.clip, audioPath, runProcess);

    const outputDir = options.outputDir === undefined ? join(briefDir, 'output') : resolve(options.outputDir);
    const request = parseExplicitVideoRequest(
        {
            inputKind: 'explicit',
            title: brief.title,
            ...(brief.description === undefined ? {} : { description: brief.description }),
            audioPath,
            imagePaths,
            imageCues: brief.imageCues,
            ...(portraitPath === undefined ? {} : { hostPortraitPath: portraitPath }),
            outputDir,
            visualMode: format.visualMode,
            durationTargetSec: format.durationTargetSec ?? DEFAULT_DURATION_TARGET_SEC,
            ...(hook === undefined ? {} : { hook }),
            ...(brief.presenterWindows === undefined ? {} : { presenterWindows: brief.presenterWindows }),
            ...(brief.clipId === undefined ? {} : { clipId: brief.clipId }),
            presentation,
            ...(runtime.provider === undefined ? {} : { provider: runtime.provider }),
            // Explicit, not implied: a standalone brief propagates editorial GPU failures unless
            // the runtime asked for the fallback.
            allowEditorialFallback: runtime.allowEditorialFallback === true,
            ...(runtime.colab === undefined ? {} : { colab: runtime.colab }),
        },
        briefDir,
    );

    return {
        request,
        // The executor validates a generator's `--in` against the kind contract, so the request
        // rides in the first Doc's metadata (ADR-009) — the same envelope the daily stage writes.
        input: [{ id: 'video-gen-request', body: '', metadata: request }],
        format: formatName,
        style: styleName,
        sources: { runtime: runtimeSource, presentation: presentationSources },
    };
}
