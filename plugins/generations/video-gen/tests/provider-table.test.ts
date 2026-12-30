/**
 * B9 / 0586 — the video provider behavior table and its one editorial path.
 *
 * Failure list first:
 * 1. a provider row's limits, failover rule or message drifts from today's values;
 * 2. the Wan or H3 GPU refusal / Drive refusal message changes or a fallback warning loses its text;
 * 3. the two editorial factories diverge (one path must produce the same job for both);
 * 4. avatar providers gain a fallback or accept a refused GPU.
 */
import { afterEach, describe, expect, it } from 'bun:test';
import { rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { VIDEO_RENDER_PROVIDERS } from '@gobing-ai/kk-core';
import type { ColabJob, ColabJobResult } from '../src/colab-runner';
import {
    AVATAR_PROVIDERS,
    EDITORIAL_PROVIDERS,
    GPU_PROVIDERS,
    SHIPPED_PROVIDERS,
    VIDEO_PROVIDERS,
} from '../src/provider-table';
import { prepareVisualLayer } from '../src/visual-provider';

const okResult = (over: Partial<ColabJobResult> = {}): ColabJobResult => ({
    ok: true,
    outputs: ['/tmp/clip-0.mp4'],
    durationSec: 1,
    cache: 'drive',
    estimatedCcu: 0,
    ...over,
});

const failResult = (error: string): ColabJobResult => ({
    ok: false,
    outputs: [],
    durationSec: 0,
    cache: 'local',
    estimatedCcu: 0,
    error,
});

afterEach(() => {
    delete process.env.KK_DRIVE_TOKEN_FILE;
    delete process.env.KK_DRIVE_CACHE_FOLDER_ID;
});

describe('provider-table (0586 R1)', () => {
    it('has one exhaustive row per shared provider name with today’s values', () => {
        expect(Object.keys(VIDEO_PROVIDERS)).toEqual([...VIDEO_RENDER_PROVIDERS]);
        expect(SHIPPED_PROVIDERS).toEqual(VIDEO_RENDER_PROVIDERS);
        expect(EDITORIAL_PROVIDERS).toEqual(['local-ken-burns', 'wan21-i2v', 'comfyui-minimax-h3']);
        expect(AVATAR_PROVIDERS).toEqual(['musetalk', 'echomimic-v2']);
        expect(GPU_PROVIDERS).toEqual(['wan21-i2v', 'comfyui-minimax-h3', 'musetalk', 'echomimic-v2']);

        const row = (name: keyof typeof VIDEO_PROVIDERS) => VIDEO_PROVIDERS[name];
        expect(row('local-ken-burns')).toEqual({
            modes: ['editorial'],
            drive: 'none',
            onFailure: 'error',
            messages: {
                needsStill: 'video-gen: editorial mode needs at least one still (cover or card image)',
                missingColab: 'video-gen: local-ken-burns is not a Colab provider',
                noColabWarning: '',
                failedWarningPrefix: 'local-ken-burns failed',
            },
        });
        expect(row('wan21-i2v')).toMatchObject({
            modes: ['editorial'],
            gpu: { default: 'A100', refused: ['T4'] },
            timeoutMs: 600_000,
            script: 'colab_wan21_i2v.py',
            drive: 'optional',
            onFailure: 'ken-burns',
        });
        expect(row('wan21-i2v').supportFiles).toEqual([
            'wan21-i2v-models.json',
            'comfyui_model_cache.py',
            'drive_client.py',
            'wan21-i2v-distill-lora.json',
        ]);
        expect(row('comfyui-minimax-h3')).toMatchObject({
            modes: ['editorial'],
            gpu: { default: 'A100', refused: ['T4'] },
            timeoutMs: 1_800_000,
            script: 'colab_comfyui_h3.py',
            drive: 'required',
            onFailure: 'ken-burns',
        });
        expect(row('comfyui-minimax-h3').supportFiles).toEqual([
            'drive_client.py',
            'comfyui_model_cache.py',
            'comfyui-h3-i2v-api.json',
            'comfyui-h3-models.json',
        ]);
        expect(row('musetalk')).toMatchObject({
            modes: ['avatar', 'hybrid-pip'],
            gpu: { default: 'T4', refused: [] },
            timeoutMs: 600_000,
            script: 'colab_musetalk.py',
            drive: 'none',
            onFailure: 'error',
        });
        expect(row('echomimic-v2')).toMatchObject({
            modes: ['avatar'],
            gpu: { default: 'A100', refused: ['T4'] },
            timeoutMs: 900_000,
            script: 'colab_echomimic_v2.py',
            drive: 'none',
            onFailure: 'error',
        });
    });

    it('keeps the Wan and H3 refusal and fallback messages unchanged', async () => {
        const images = ['/tmp/cover.png'];
        // No Colab options: daily falls back to Ken-Burns with the named warning; standalone fails.
        const wanFallback = await prepareVisualLayer({ mode: 'editorial', providerId: 'wan21-i2v', images });
        expect(wanFallback.providerId).toBe('local-ken-burns');
        expect(wanFallback.fallbackUsed).toBe(true);
        expect(wanFallback.warnings).toEqual(['wan21-i2v requested without Colab options; used local Ken-Burns']);
        await expect(
            prepareVisualLayer({ mode: 'editorial', providerId: 'wan21-i2v', images, allowFallback: false }),
        ).rejects.toThrow('video-gen: wan21-i2v requested without Colab options, and fallback was not requested');

        const h3Fallback = await prepareVisualLayer({ mode: 'editorial', providerId: 'comfyui-minimax-h3', images });
        expect(h3Fallback.warnings).toEqual([
            'comfyui-minimax-h3 requested without Colab options; used local Ken-Burns',
        ]);
        await expect(
            prepareVisualLayer({ mode: 'editorial', providerId: 'comfyui-minimax-h3', images, allowFallback: false }),
        ).rejects.toThrow(
            'video-gen: comfyui-minimax-h3 requested without Colab options, and fallback was not requested',
        );

        // A failed job: the warning prefix keeps each provider's own wording.
        const failed = await prepareVisualLayer({
            mode: 'editorial',
            providerId: 'wan21-i2v',
            images,
            wan21: {
                runJob: async () => failResult('boom'),
                outputDir: '/tmp/out',
                runDate: '20260101',
                script: '/plugins/python/colab_wan21_i2v.py',
                remoteDir: '/content/kk-video',
            },
        });
        expect(failed.providerId).toBe('local-ken-burns');
        expect(failed.warnings).toEqual(['wan21-i2v failed, fell back to local Ken-Burns: boom']);
    });

    it('sends the table job fields and refusal messages for GPU/Drive policy', async () => {
        const token = join(tmpdir(), `kk-drive-token-${Date.now()}.json`);
        writeFileSync(token, '{}');
        try {
            process.env.KK_DRIVE_TOKEN_FILE = token;
            const jobs: ColabJob[] = [];
            const base = {
                runJob: async (job: ColabJob) => {
                    jobs.push(job);
                    return okResult({ outputs: job.outputNames, cache: 'drive' as const });
                },
                outputDir: '/tmp/out',
                runDate: '20260101',
                remoteDir: '/content/kk-video',
                exists: async () => true,
            };
            const wan = await prepareVisualLayer({
                mode: 'editorial',
                providerId: 'wan21-i2v',
                images: ['/tmp/a.png'],
                wan21: {
                    ...base,
                    script: '/plugins/python/colab_wan21_i2v.py',
                    env: { KK_DRIVE_CACHE_FOLDER_ID: 'folder-1' },
                },
            });
            expect(wan.fallbackUsed).toBe(false);
            expect(jobs[0]).toMatchObject({
                jobType: 'wan21-i2v',
                gpu: 'A100',
                script: '/plugins/python/colab_wan21_i2v.py',
                timeoutMs: 600_000,
                driveTokenPath: token,
                env: { KK_DRIVE_CACHE_FOLDER_ID: 'folder-1' },
            });
            expect(jobs[0]?.supportPaths).toContain('/plugins/python/drive_client.py');

            const h3 = await prepareVisualLayer({
                mode: 'editorial',
                providerId: 'comfyui-minimax-h3',
                images: ['/tmp/a.png'],
                wan21: {
                    ...base,
                    script: '/plugins/python/colab_comfyui_h3.py',
                    env: { KK_DRIVE_CACHE_FOLDER_ID: 'folder-1' },
                },
            });
            expect(h3.fallbackUsed).toBe(false);
            expect(jobs[1]).toMatchObject({
                jobType: 'comfyui-minimax-h3',
                gpu: 'A100',
                timeoutMs: 1_800_000,
                driveTokenPath: token,
                env: { KK_DRIVE_CACHE_FOLDER_ID: 'folder-1' },
            });
            expect(h3.layer.kind).toBe('clips');

            // GPU refusals keep each provider's own sentence.
            await expect(
                prepareVisualLayer({
                    mode: 'editorial',
                    providerId: 'wan21-i2v',
                    images: ['/tmp/a.png'],
                    allowFallback: false,
                    wan21: { ...base, script: '/p/colab_wan21_i2v.py', gpu: 'T4' },
                }),
            ).rejects.toThrow(
                'video-gen: wan21-i2v cannot run on T4 (14B checkpoints need an A100, or an L4 with CPU offload)',
            );
            await expect(
                prepareVisualLayer({
                    mode: 'editorial',
                    providerId: 'comfyui-minimax-h3',
                    images: ['/tmp/a.png'],
                    allowFallback: false,
                    wan21: { ...base, script: '/p/colab_comfyui_h3.py', gpu: 'T4' },
                }),
            ).rejects.toThrow(
                'video-gen: comfyui-minimax-h3 cannot run on T4 (the pruned int8 graph plus the text encoder need an A100 or an L4)',
            );

            // H3 needs the Drive cache folder; Wan does not.
            process.env.KK_DRIVE_CACHE_FOLDER_ID = '';
            await expect(
                prepareVisualLayer({
                    mode: 'editorial',
                    providerId: 'comfyui-minimax-h3',
                    images: ['/tmp/a.png'],
                    allowFallback: false,
                    wan21: { ...base, script: '/p/colab_comfyui_h3.py' },
                }),
            ).rejects.toThrow('video-gen: comfyui-minimax-h3 needs KK_DRIVE_CACHE_FOLDER_ID (README §5c)');
            // Missing token refuses H3.
            process.env.KK_DRIVE_TOKEN_FILE = join(tmpdir(), 'definitely-missing-drive-token.json');
            await expect(
                prepareVisualLayer({
                    mode: 'editorial',
                    providerId: 'comfyui-minimax-h3',
                    images: ['/tmp/a.png'],
                    allowFallback: false,
                    wan21: {
                        ...base,
                        script: '/p/colab_comfyui_h3.py',
                        env: { KK_DRIVE_CACHE_FOLDER_ID: 'folder-1' },
                    },
                }),
            ).rejects.toThrow('video-gen: comfyui-minimax-h3 needs KK_DRIVE_TOKEN_FILE (README §5c)');
        } finally {
            rmSync(token, { force: true });
        }
    });
});
