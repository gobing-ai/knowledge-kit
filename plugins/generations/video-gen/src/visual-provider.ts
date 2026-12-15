import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import type { RenderProvenance, VideoRenderProvider, VideoVisualMode } from '@gobing-ai/kk-core';
import type { ColabGpu } from './ccu-ledger';
import type { ColabJob, ColabJobResult } from './colab-runner';

/**
 * The pluggable visual layer (design §3 step 4). `local-ken-burns` ships here; 0451 adds
 * `wan21-i2v` returning `kind: 'clips'`, and 0452 adds the avatar providers — this interface is the
 * seam they extend, never fork.
 */

/** What a provider gets to work with: the ordered stills resolved from the daily run. */
export interface VisualContext {
    images: string[];
}

/** A stills reel (Ken-Burns animates each image) or pre-rendered clips composited beneath the shell. */
export type VisualLayer =
    | { kind: 'stills'; images: string[] }
    // `provenance` is set by Colab providers that report it (H3); renderers ignore it.
    | { kind: 'clips'; clips: string[]; provenance?: RenderProvenance };

/** One visual provider: an id matching the shared enum, and a prepare step. */
export interface VisualProvider {
    readonly id: VideoRenderProvider;
    prepare(ctx: VisualContext): Promise<VisualLayer>;
}

/**
 * 100% local provider: hands the shell the cover + card stills and lets Remotion pan/zoom them.
 * No network, no GPU, no child process (R5).
 */
export const localKenBurns: VisualProvider = {
    id: 'local-ken-burns',
    prepare: async (ctx) => {
        if (ctx.images.length === 0) {
            throw new Error('video-gen: editorial mode needs at least one still (cover or card image)');
        }
        return { kind: 'stills', images: [...ctx.images] };
    },
};

/** Pick the provider for a mode. Only `editorial` is wired in this milestone (fail closed otherwise). */
export function resolveVisualProvider(mode: VideoVisualMode): VisualProvider {
    if (mode === 'editorial') return localKenBurns;
    throw new Error(`video-gen: no local provider for visualMode "${mode}" (0451/0452 own the Colab providers)`);
}

/** Options for the `wan21-i2v` provider: the runner seam plus where the clips land. */
export interface Wan21ProviderOptions {
    /** Runs one Colab job (injected in tests, real in production). */
    runJob: (job: ColabJob) => Promise<ColabJobResult>;
    /** Local directory the downloaded clips land in. */
    outputDir: string;
    /** Episode run date, used in the session name and the clip names. */
    runDate: string;
    /** Worker script path on disk. */
    script: string;
    /** Remote directory the worker writes into. */
    remoteDir: string;
    /** Existence probe for the downloaded clips (R5: a missing output is a fallback cause). */
    exists?: (path: string) => Promise<boolean>;
    gpu?: ColabGpu;
    timeoutMs?: number;
    env?: Record<string, string>;
}

/** Wan2.1 I2V ships 14B checkpoints only, which do not fit a 16 GB T4 (0451 refine). */
export const WAN21_REFUSED_GPUS: readonly ColabGpu[] = ['T4'];
/** 14B on an A100 is the default; L4 is allowed with CPU offload. */
export const WAN21_DEFAULT_GPU: ColabGpu = 'A100';
export const WAN21_DEFAULT_TIMEOUT_MS = 600_000;
/** Siblings `colab_wan21_i2v.py` imports or reads on the VM (it restores the pinned snapshot through 0458's cache, 0453 R2). */
export const WAN21_SUPPORT_FILES = [
    'wan21-i2v-models.json',
    'comfyui_model_cache.py',
    'drive_client.py',
    'wan21-i2v-distill-lora.json', // the step-distill LoRA's own manifest (0492 R2)
] as const;

/**
 * The `wan21-i2v` provider (0451 R4): one Colab job turns the cover/card stills into 3–5s 9:16
 * motion loops, which the Remotion shell then composites.
 */
export function createWan21Provider(options: Wan21ProviderOptions): VisualProvider {
    const gpu = options.gpu ?? WAN21_DEFAULT_GPU;
    return {
        id: 'wan21-i2v',
        prepare: async (ctx) => {
            if (ctx.images.length === 0) {
                throw new Error('video-gen: wan21-i2v needs at least one still (cover or card image)');
            }
            if (WAN21_REFUSED_GPUS.includes(gpu)) {
                throw new Error(
                    `video-gen: wan21-i2v cannot run on ${gpu} (14B checkpoints need an A100, or an L4 with CPU offload)`,
                );
            }
            // Unlike H3, a missing token is no refusal (0453 R2): without one the worker downloads from
            // the hub and reports `cache: "local"`, so the daily run never depends on the Drive cache.
            const tokenPath = process.env.KK_DRIVE_TOKEN_FILE || join(homedir(), '.config', 'kk', 'drive-token.json');
            const driveTokenPath = (await Bun.file(tokenPath).exists()) ? tokenPath : undefined;
            const folderId = options.env?.KK_DRIVE_CACHE_FOLDER_ID ?? process.env.KK_DRIVE_CACHE_FOLDER_ID ?? '';
            const outputNames = ctx.images.map((_, index) => `${options.runDate}_clip-${index}.mp4`);
            const result = await options.runJob({
                jobType: 'wan21-i2v',
                gpu,
                script: options.script,
                inputPaths: ctx.images,
                supportPaths: WAN21_SUPPORT_FILES.map((name) => join(dirname(options.script), name)),
                ...(driveTokenPath === undefined ? {} : { driveTokenPath }),
                outputNames,
                remoteDir: options.remoteDir,
                runDate: options.runDate,
                timeoutMs: options.timeoutMs ?? WAN21_DEFAULT_TIMEOUT_MS,
                env: { ...options.env, ...(folderId.trim() === '' ? {} : { KK_DRIVE_CACHE_FOLDER_ID: folderId }) },
            });
            if (!result.ok) {
                throw new Error(result.error ?? 'wan21-i2v job failed');
            }
            if (result.outputs.length === 0) {
                throw new Error('wan21-i2v job produced no clips');
            }
            if (options.exists !== undefined) {
                for (const clip of result.outputs) {
                    if (!(await options.exists(clip))) {
                        throw new Error(`wan21-i2v reported ${clip} but the file is not on disk`);
                    }
                }
            }
            return { kind: 'clips', clips: result.outputs };
        },
    };
}

/**
 * The `comfyui-minimax-h3` provider (D91 R7, 0459): first-frame → motion clips through the pinned
 * ComfyUI API graph, executed on Colab by the shared budgeted runner.
 *
 * Same seam as Wan — it returns a `clips` layer — but it names its own worker (`colab_comfyui_h3.py`),
 * its own pinned graph (`python/comfyui-h3-i2v-api.json`) and its own GPU policy (A100 or L4; the
 * pruned int8 checkpoint does not fit a 16 GB T4 with the text encoder resident).
 */
export const H3_DEFAULT_GPU: ColabGpu = 'A100';
export const H3_REFUSED_GPUS: readonly ColabGpu[] = ['T4'];
export const H3_DEFAULT_TIMEOUT_MS = 1_800_000;
/** Siblings `colab_comfyui_h3.py` imports or reads on the VM (it restores weights through 0458's cache). */
export const H3_SUPPORT_FILES = [
    'drive_client.py',
    'comfyui_model_cache.py',
    'comfyui-h3-i2v-api.json',
    'comfyui-h3-models.json',
] as const;

export function createComfyuiH3Provider(options: Wan21ProviderOptions): VisualProvider {
    const gpu = options.gpu ?? H3_DEFAULT_GPU;
    return {
        id: 'comfyui-minimax-h3',
        prepare: async (ctx) => {
            if (ctx.images.length === 0) {
                throw new Error('video-gen: comfyui-minimax-h3 needs a first frame (one still)');
            }
            if (H3_REFUSED_GPUS.includes(gpu)) {
                throw new Error(
                    `video-gen: comfyui-minimax-h3 cannot run on ${gpu} (the pruned int8 graph plus the text encoder need an A100 or an L4)`,
                );
            }
            const tokenPath = process.env.KK_DRIVE_TOKEN_FILE || join(homedir(), '.config', 'kk', 'drive-token.json');
            if (!(await Bun.file(tokenPath).exists())) {
                throw new Error('video-gen: comfyui-minimax-h3 needs KK_DRIVE_TOKEN_FILE (README §5c)');
            }
            const folderId = options.env?.KK_DRIVE_CACHE_FOLDER_ID ?? process.env.KK_DRIVE_CACHE_FOLDER_ID ?? '';
            if (folderId.trim() === '') {
                throw new Error('video-gen: comfyui-minimax-h3 needs KK_DRIVE_CACHE_FOLDER_ID (README §5c)');
            }
            const outputNames = ctx.images.map((_, index) => `${options.runDate}_clip-${index}.mp4`);
            const result = await options.runJob({
                jobType: 'comfyui-minimax-h3',
                gpu,
                script: options.script,
                inputPaths: ctx.images,
                supportPaths: H3_SUPPORT_FILES.map((name) => join(dirname(options.script), name)),
                driveTokenPath: tokenPath,
                outputNames,
                remoteDir: options.remoteDir,
                runDate: options.runDate,
                timeoutMs: options.timeoutMs ?? H3_DEFAULT_TIMEOUT_MS,
                env: { ...options.env, KK_DRIVE_CACHE_FOLDER_ID: folderId },
            });
            if (!result.ok) {
                throw new Error(result.error ?? 'comfyui-minimax-h3 job failed');
            }
            if (result.outputs.length === 0) {
                throw new Error('comfyui-minimax-h3 job produced no clips');
            }
            if (options.exists !== undefined) {
                for (const clip of result.outputs) {
                    if (!(await options.exists(clip))) {
                        throw new Error(`comfyui-minimax-h3 reported ${clip} but the file is not on disk`);
                    }
                }
            }
            return {
                kind: 'clips',
                clips: result.outputs,
                provenance: { cache: result.cache, ...result.provenance },
            };
        },
    };
}

/** Options for the `wan21-i2v` fallback decision. */
export interface PrepareLayerArgs {
    mode: VideoVisualMode;
    providerId: VideoRenderProvider;
    images: string[];
    /**
     * `false` propagates a GPU failure instead of falling back (D91 R1, standalone briefs). The
     * daily adapter passes `true`: the cron must always get a video.
     */
    allowFallback?: boolean;
    /** Present only when the request asked for `wan21-i2v`. */
    wan21?: Wan21ProviderOptions;
}

/** The layer plus the provider actually used and any fallback warning. */
export interface PreparedLayer {
    layer: VisualLayer;
    providerId: VideoRenderProvider;
    fallbackUsed: boolean;
    warnings: string[];
}

/**
 * Resolve the visual layer (R4/R5): `wan21-i2v` when asked and available, otherwise — or on **any**
 * Colab failure, which includes a budget refusal — the local Ken-Burns reel with a named warning.
 * A fallback never fails the daily run: the cron must always get a video. A standalone brief that
 * did not ask for the fallback gets the GPU error instead (`allowFallback: false`).
 */
export async function prepareVisualLayer(args: PrepareLayerArgs): Promise<PreparedLayer> {
    const allowFallback = args.allowFallback ?? true;
    if (args.providerId === 'comfyui-minimax-h3') {
        // Opt-in provider (D91 R7): the same fallback rule as Wan — daily keeps rendering, a
        // standalone brief without the switch fails.
        if (args.wan21 === undefined) {
            if (!allowFallback) {
                throw new Error(
                    'video-gen: comfyui-minimax-h3 requested without Colab options, and fallback was not requested',
                );
            }
            return {
                layer: await localKenBurns.prepare({ images: args.images }),
                providerId: 'local-ken-burns',
                fallbackUsed: true,
                warnings: ['comfyui-minimax-h3 requested without Colab options; used local Ken-Burns'],
            };
        }
        try {
            const layer = await createComfyuiH3Provider(args.wan21).prepare({ images: args.images });
            return { layer, providerId: 'comfyui-minimax-h3', fallbackUsed: false, warnings: [] };
        } catch (error: unknown) {
            if (!allowFallback) throw error;
            return {
                layer: await localKenBurns.prepare({ images: args.images }),
                providerId: 'local-ken-burns',
                fallbackUsed: true,
                warnings: [
                    `comfyui-minimax-h3 failed, fell back to local Ken-Burns: ${error instanceof Error ? error.message : String(error)}`,
                ],
            };
        }
    }
    if (args.providerId === 'wan21-i2v') {
        if (args.wan21 === undefined) {
            if (!allowFallback) {
                throw new Error('video-gen: wan21-i2v requested without Colab options, and fallback was not requested');
            }
            return {
                layer: await localKenBurns.prepare({ images: args.images }),
                providerId: 'local-ken-burns',
                fallbackUsed: true,
                warnings: ['wan21-i2v requested without Colab options; used local Ken-Burns'],
            };
        }
        try {
            const layer = await createWan21Provider(args.wan21).prepare({ images: args.images });
            return { layer, providerId: 'wan21-i2v', fallbackUsed: false, warnings: [] };
        } catch (error: unknown) {
            if (!allowFallback) throw error;
            return {
                layer: await localKenBurns.prepare({ images: args.images }),
                providerId: 'local-ken-burns',
                fallbackUsed: true,
                warnings: [
                    `wan21-i2v failed, fell back to local Ken-Burns: ${error instanceof Error ? error.message : String(error)}`,
                ],
            };
        }
    }
    return {
        layer: await resolveVisualProvider(args.mode).prepare({ images: args.images }),
        providerId: 'local-ken-burns',
        fallbackUsed: false,
        warnings: [],
    };
}

/** Options shared by the two avatar providers. */
export interface AvatarProviderOptions extends Wan21ProviderOptions {
    /** Absolute path of the operator's (or consented) portrait. */
    portraitPath: string;
    audioPath: string;
    /** Ordered segment WAVs for one batched session (0549); defaults to `[audioPath]`. */
    audioPaths?: string[];
    /** Output clip name; a presenter window names its own (0530). Defaults to `<runDate>_presenter.mp4`. */
    outputName?: string;
    /** Worker-log suffix, so one window's failure log does not overwrite the next (0530). */
    logSuffix?: string;
    /** Called with every job's result (success or failure) so the caller can record its timing (0531). */
    onJobResult?: (result: import('./colab-runner').ColabJobResult) => void;
}

/** GPU defaults and deadlines from design §4 / 0452 refine. */
export const MUSETALK_DEFAULT_GPU: ColabGpu = 'T4';
export const MUSETALK_DEFAULT_TIMEOUT_MS = 600_000;
export const ECHOMIMIC_DEFAULT_GPU: ColabGpu = 'A100';
export const ECHOMIMIC_DEFAULT_TIMEOUT_MS = 900_000;
/** EchoMimicV2 (half-body, 14B-class) does not fit a 16 GB T4. */
export const ECHOMIMIC_REFUSED_GPUS: readonly ColabGpu[] = ['T4'];

/**
 * MuseTalk T4 cost model (0530), retuned from the 0534 live jobs (ledger `durationSec` 347.38-365.96
 * over four 12 s windows, 385.92 for a 15 s clip; the 0530 model over-estimated them by 10-17%). Fitted
 * to sit 1-7% ABOVE every measurement, never below: an under-estimate lets a job run into the hard kill.
 * The slope (12.5 s/s) stays above the measured ~10.7 s/s so extrapolating past 15 s errs high.
 * Each job pays a fresh VM bootstrap (~160 s), so two 12 s windows cost about twice one 24 s job.
 */
export const MUSETALK_FIXED_SEC = 220;
export const MUSETALK_SEC_PER_AUDIO_SEC = 12.5;
/** Submit only while the estimate stays under this share of the job timeout. */
export const MUSETALK_BUDGET_RATIO = 0.9;

/** Estimated wall-clock seconds for one MuseTalk job over `audioSec` seconds of audio. */
export function estimateMusetalkJobSec(audioSec: number): number {
    return MUSETALK_FIXED_SEC + MUSETALK_SEC_PER_AUDIO_SEC * audioSec;
}

/**
 * Refuse a MuseTalk job that cannot finish inside the (effective) timeout before it is submitted:
 * a job that overruns burns the GPU session and still exits nonzero. Only T4 is modelled — the
 * constants describe no other card, so an L4/A100 job is not judged by them.
 */
export function assertMusetalkBudget(args: {
    label: string;
    audioSec: number;
    gpu: ColabGpu;
    timeoutMs: number;
}): void {
    if (args.gpu !== 'T4') return;
    const estimate = estimateMusetalkJobSec(args.audioSec);
    // The timeout arrives in milliseconds, the cost model is in seconds.
    const limit = (args.timeoutMs / 1000) * MUSETALK_BUDGET_RATIO;
    if (estimate > limit) {
        throw new Error(
            `video-gen: ${args.label} (${args.audioSec.toFixed(1)}s of audio) is estimated at ${estimate.toFixed(0)}s on a T4, over the ${limit.toFixed(0)}s budget of the ${args.timeoutMs}ms job timeout (${Math.round(MUSETALK_BUDGET_RATIO * 100)}%); shorten the clip or the window`,
        );
    }
}

/** `<base>-<n>.<ext>` for ordered batch outputs; the single-clip name is kept untouched elsewhere. */
export function numberedPresenterName(base: string, index: number): string {
    return base.replace(/(\.[^.]+)?$/, (extension) => `-${index + 1}${extension}`);
}

function createAvatarProvider(jobType: 'musetalk' | 'echomimic-v2', options: AvatarProviderOptions): VisualProvider {
    const gpu = options.gpu ?? (jobType === 'musetalk' ? MUSETALK_DEFAULT_GPU : ECHOMIMIC_DEFAULT_GPU);
    const timeoutMs =
        options.timeoutMs ?? (jobType === 'musetalk' ? MUSETALK_DEFAULT_TIMEOUT_MS : ECHOMIMIC_DEFAULT_TIMEOUT_MS);
    return {
        id: jobType,
        prepare: async () => {
            if (jobType === 'echomimic-v2' && ECHOMIMIC_REFUSED_GPUS.includes(gpu)) {
                throw new Error(
                    `video-gen: echomimic-v2 cannot run on ${gpu} (half-body synthesis needs an A100, or an L4)`,
                );
            }
            const audios = options.audioPaths ?? [options.audioPath];
            if (audios.length === 0) throw new Error(`${jobType} job needs at least one audio segment`);
            const baseName = options.outputName ?? `${options.runDate}_presenter.mp4`;
            // One job carries the portrait plus every numbered chunk and returns ordered outputNames.
            const outputNames =
                audios.length === 1 ? [baseName] : audios.map((_, index) => numberedPresenterName(baseName, index));
            const result = await options.runJob({
                jobType,
                gpu,
                script: options.script,
                inputPaths: [options.portraitPath, ...audios],
                outputNames,
                remoteDir: options.remoteDir,
                runDate: options.runDate,
                timeoutMs,
                env: options.env ?? {},
                ...(options.logSuffix === undefined ? {} : { logSuffix: options.logSuffix }),
            });
            options.onJobResult?.(result);
            if (!result.ok) throw new Error(result.error ?? `${jobType} job failed`);
            if (result.outputs.length !== outputNames.length) {
                throw new Error(
                    `${jobType} job produced ${result.outputs.length}/${outputNames.length} presenter clips`,
                );
            }
            if (options.exists !== undefined) {
                for (const clip of result.outputs) {
                    if (!(await options.exists(clip))) {
                        throw new Error(`${jobType} reported ${clip} but the file is not on disk`);
                    }
                }
            }
            return { kind: 'clips', clips: result.outputs };
        },
    };
}

/** MuseTalk lip-sync presenter (T4 by default) — full-frame avatar or the hybrid-PiP bubble. */
export function createMusetalkProvider(options: AvatarProviderOptions): VisualProvider {
    return createAvatarProvider('musetalk', options);
}

/** EchoMimicV2 half-body presenter (A100 by default, T4 refused). */
export function createEchomimicV2Provider(options: AvatarProviderOptions): VisualProvider {
    return createAvatarProvider('echomimic-v2', options);
}

/** Which avatar provider a (already validated) request resolves to. */
export function resolveAvatarProvider(providerId: VideoRenderProvider, options: AvatarProviderOptions): VisualProvider {
    return providerId === 'echomimic-v2' ? createEchomimicV2Provider(options) : createMusetalkProvider(options);
}
