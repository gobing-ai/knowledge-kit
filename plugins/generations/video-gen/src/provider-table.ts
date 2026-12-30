/**
 * The video provider behavior table (B9 / task 0586, design `media-provider-registries.md` §3.4).
 *
 * One row per `VideoRenderProviderName` (exhaustive typing: a missing row fails typecheck). Each row
 * holds the provider's modes, GPU default and refusals, timeout, worker script, support files,
 * Drive needs, failure rule and its own refusal/missing-setting messages. Limits and messages are
 * today's values, moved unchanged.
 */
import {
    type RenderProvenance,
    VIDEO_RENDER_PROVIDERS,
    type VideoRenderProviderName,
    type VideoVisualMode,
} from '@gobing-ai/kk-core';
import type { ColabGpu } from './ccu-ledger';
import type { ColabJobResult } from './colab-runner';

/** One provider's GPU policy (only Colab providers have one). */
export interface VideoProviderGpu {
    readonly default: ColabGpu;
    readonly refused: readonly ColabGpu[];
}

/** How a provider's failure is handled (ADR-060: avatar providers never fall back). */
export type VideoProviderFailureRule = 'error' | 'ken-burns';

/** One row of the table. */
export interface VideoProviderTableRow {
    readonly modes: readonly VideoVisualMode[];
    readonly gpu?: VideoProviderGpu;
    readonly timeoutMs?: number;
    /** Worker script filename under the plugin's `python/` directory. */
    readonly script?: string;
    readonly supportFiles?: readonly string[];
    readonly drive: 'none' | 'optional' | 'required';
    readonly onFailure: VideoProviderFailureRule;
    /** Receipt provenance reported by a provider's job result (H3 only). */
    readonly provenance?: (result: ColabJobResult) => RenderProvenance;
    readonly messages: {
        readonly gpuRefused?: (gpu: ColabGpu) => string;
        readonly driveTokenMissing?: string;
        readonly driveFolderMissing?: string;
        readonly needsStill: string;
        readonly missingColab: string;
        readonly noColabWarning: string;
        readonly failedWarningPrefix: string;
    };
}

/** The five providers, typed as a record over the shared name list. */
export const VIDEO_PROVIDERS: Readonly<Record<VideoRenderProviderName, VideoProviderTableRow>> = {
    'local-ken-burns': {
        modes: ['editorial'],
        drive: 'none',
        onFailure: 'error',
        messages: {
            needsStill: 'video-gen: editorial mode needs at least one still (cover or card image)',
            missingColab: 'video-gen: local-ken-burns is not a Colab provider',
            noColabWarning: '',
            failedWarningPrefix: 'local-ken-burns failed',
        },
    },
    'wan21-i2v': {
        modes: ['editorial'],
        gpu: { default: 'A100', refused: ['T4'] },
        timeoutMs: 600_000,
        script: 'colab_wan21_i2v.py',
        supportFiles: [
            'wan21-i2v-models.json',
            'comfyui_model_cache.py',
            'drive_client.py',
            'wan21-i2v-distill-lora.json',
        ],
        drive: 'optional',
        onFailure: 'ken-burns',
        messages: {
            gpuRefused: (gpu) =>
                `video-gen: wan21-i2v cannot run on ${gpu} (14B checkpoints need an A100, or an L4 with CPU offload)`,
            needsStill: 'video-gen: wan21-i2v needs at least one still (cover or card image)',
            missingColab: 'video-gen: wan21-i2v requested without Colab options, and fallback was not requested',
            noColabWarning: 'wan21-i2v requested without Colab options; used local Ken-Burns',
            failedWarningPrefix: 'wan21-i2v failed, fell back to local Ken-Burns',
        },
    },
    'comfyui-minimax-h3': {
        modes: ['editorial'],
        gpu: { default: 'A100', refused: ['T4'] },
        timeoutMs: 1_800_000,
        script: 'colab_comfyui_h3.py',
        supportFiles: [
            'drive_client.py',
            'comfyui_model_cache.py',
            'comfyui-h3-i2v-api.json',
            'comfyui-h3-models.json',
        ],
        drive: 'required',
        onFailure: 'ken-burns',
        provenance: (result) => ({ cache: result.cache, ...result.provenance }),
        messages: {
            gpuRefused: (gpu) =>
                `video-gen: comfyui-minimax-h3 cannot run on ${gpu} (the pruned int8 graph plus the text encoder need an A100 or an L4)`,
            driveTokenMissing: 'video-gen: comfyui-minimax-h3 needs KK_DRIVE_TOKEN_FILE (README §5c)',
            driveFolderMissing: 'video-gen: comfyui-minimax-h3 needs KK_DRIVE_CACHE_FOLDER_ID (README §5c)',
            needsStill: 'video-gen: comfyui-minimax-h3 needs a first frame (one still)',
            missingColab:
                'video-gen: comfyui-minimax-h3 requested without Colab options, and fallback was not requested',
            noColabWarning: 'comfyui-minimax-h3 requested without Colab options; used local Ken-Burns',
            failedWarningPrefix: 'comfyui-minimax-h3 failed, fell back to local Ken-Burns',
        },
    },
    musetalk: {
        modes: ['avatar', 'hybrid-pip'],
        gpu: { default: 'T4', refused: [] },
        timeoutMs: 600_000,
        script: 'colab_musetalk.py',
        drive: 'none',
        onFailure: 'error',
        messages: {
            needsStill: '',
            missingColab: 'video-gen: musetalk is not an editorial provider',
            noColabWarning: '',
            failedWarningPrefix: 'musetalk failed',
        },
    },
    'echomimic-v2': {
        modes: ['avatar'],
        gpu: { default: 'A100', refused: ['T4'] },
        timeoutMs: 900_000,
        script: 'colab_echomimic_v2.py',
        drive: 'none',
        onFailure: 'error',
        messages: {
            gpuRefused: (gpu) =>
                `video-gen: echomimic-v2 cannot run on ${gpu} (half-body synthesis needs an A100, or an L4)`,
            needsStill: '',
            missingColab: 'video-gen: echomimic-v2 is not an editorial provider',
            noColabWarning: '',
            failedWarningPrefix: 'echomimic-v2 failed',
        },
    },
};

/** The row of one provider name. */
export function videoProviderRow(name: VideoRenderProviderName): VideoProviderTableRow {
    return VIDEO_PROVIDERS[name];
}

/** One provider's GPU policy, or undefined for a local provider. */
export function videoProviderGpu(name: VideoRenderProviderName): VideoProviderGpu | undefined {
    return VIDEO_PROVIDERS[name].gpu;
}

/** One provider's GPU policy; throws for a local (non-Colab) provider. */
export function requireVideoProviderGpu(name: VideoRenderProviderName): VideoProviderGpu {
    const gpu = VIDEO_PROVIDERS[name].gpu;
    if (gpu === undefined) throw new Error(`video-gen: ${name} is not a Colab GPU provider`);
    return gpu;
}

/** One provider's default job timeout; throws for a local provider without one. */
export function requireVideoProviderTimeout(name: VideoRenderProviderName): number {
    const timeout = VIDEO_PROVIDERS[name].timeoutMs;
    if (timeout === undefined) throw new Error(`video-gen: ${name} has no job timeout`);
    return timeout;
}

/** One provider's worker script filename; throws for a local provider without one. */
export function requireVideoProviderScript(name: VideoRenderProviderName): string {
    const script = VIDEO_PROVIDERS[name].script;
    if (script === undefined) throw new Error(`video-gen: ${name} has no worker script`);
    return script;
}

/** Providers whose work is a Colab GPU job (derived from the table). */
export const GPU_PROVIDERS: readonly VideoRenderProviderName[] = VIDEO_RENDER_PROVIDERS.filter(
    (name) => VIDEO_PROVIDERS[name].gpu !== undefined,
);

/** Providers an editorial reel can render (derived from the table). */
export const EDITORIAL_PROVIDERS: readonly VideoRenderProviderName[] = VIDEO_RENDER_PROVIDERS.filter((name) =>
    VIDEO_PROVIDERS[name].modes.includes('editorial'),
);

/** Providers an avatar request may name; `hybrid-pip` overlays a MuseTalk bubble only. */
export const AVATAR_PROVIDERS: readonly VideoRenderProviderName[] = VIDEO_RENDER_PROVIDERS.filter((name) =>
    VIDEO_PROVIDERS[name].modes.includes('avatar'),
);

/** Visual providers this build can produce. */
export const SHIPPED_PROVIDERS: readonly VideoRenderProviderName[] = VIDEO_RENDER_PROVIDERS;
