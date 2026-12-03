import { describe, expect, it } from 'bun:test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { videoGenContentSchema } from '@gobing-ai/kk-core';
import { assertTransferableArtifact, buildColabArgv, type ColabJob, remoteArtifactName } from '../src/colab-runner';
import { main } from '../src/index';
import { parseVideoGenRequest } from '../src/request';
import {
    createComfyuiH3Provider,
    H3_DEFAULT_GPU,
    H3_DEFAULT_TIMEOUT_MS,
    H3_REFUSED_GPUS,
    localKenBurns,
    prepareVisualLayer,
} from '../src/visual-provider';
import { docListInput, fakeBudgetLock, fixtureRequest, makeFixtureRun } from './fixtures';

/**
 * D91 R7 (0459) — the opt-in MiniMax H3 editorial provider and the runner's artifact routing.
 *
 * The GPU transport is faked (no Colab, no ComfyUI): what is asserted is the seam — which provider
 * runs, which remote artifact is fetched, that the narration is untouched, and which provenance the
 * Content carries. The live cold/warm rehearsal belongs to the acceptance evidence in the task.
 */

const WORDS = { words: [{ word: 'AI 日报', startSec: 0, endSec: 0.6 }] };
const NOW = Date.parse('2026-11-28T12:00:00.000Z');
const RESULT = 'KK_COLAB_RESULT ';

function job(overrides: Partial<ColabJob> = {}): ColabJob {
    return {
        jobType: 'comfyui-minimax-h3',
        gpu: 'A100',
        script: '/plugins/video-gen/python/colab_comfyui_h3.py',
        inputPaths: ['/local/cover.png'],
        outputNames: ['20261128_clip-0.mp4'],
        remoteDir: '/content/kk-video',
        runDate: '20261128',
        timeoutMs: H3_DEFAULT_TIMEOUT_MS,
        ...overrides,
    };
}

interface Harness {
    calls: string[][];
    runProcess: Parameters<typeof main>[1] extends { runProcess?: infer R } ? R : never;
    render: Parameters<typeof main>[1] extends { render?: infer R } ? R : never;
    compositions: string[];
}

function harness(colab: (argv: string[]) => { code: number; stdout: string; stderr: string }): Harness {
    const calls: string[][] = [];
    const compositions: string[] = [];
    const runProcess = (async (argv: string[]) => {
        calls.push(argv);
        if (argv[0] === 'ffprobe') return { code: 0, stdout: '52.5\n', stderr: '' };
        if (argv[0] === 'ffmpeg') {
            writeFileSync(argv[argv.length - 1] as string, 'WAV');
            return { code: 0, stdout: '', stderr: '' };
        }
        if (argv[0] === 'uv') {
            writeFileSync(argv[argv.indexOf('--out') + 1] as string, JSON.stringify(WORDS));
            return { code: 0, stdout: '', stderr: '' };
        }
        if ((argv[0] as string).startsWith('colab')) return colab(argv);
        throw new Error(`unexpected spawn: ${argv.join(' ')}`);
    }) as Harness['runProcess'];
    const render = (async (args: { compositionId: string; outputPath: string }) => {
        compositions.push(args.compositionId);
        writeFileSync(args.outputPath, 'MP4DATA');
    }) as Harness['render'];
    return { calls, runProcess, render, compositions };
}

const colabOk = (argv: string[]) => {
    if (argv[1] === 'exec') {
        return {
            code: 0,
            stdout: `${RESULT}{"cache":"drive","outputs":["/content/kk-video/clip-0.mp4"],"provider":"comfyui-minimax-h3","comfyuiCommit":"5f0d863aa0c52425ff27d48747bc45f9ab83c454","comfyuiRuntimeCommit":"5f0d863aa0c52425ff27d48747bc45f9ab83c454","modelCache":{"verified":true,"restored":0}}\n`,
            stderr: '',
        };
    }
    if (argv[1] === 'download') {
        writeFileSync(argv[3] as string, 'CLIP');
        return { code: 0, stdout: '', stderr: '' };
    }
    return { code: 0, stdout: '', stderr: '' };
};

function requestFor(run: ReturnType<typeof makeFixtureRun>, overrides: Record<string, unknown> = {}) {
    return fixtureRequest(run, { provider: 'comfyui-minimax-h3', colab: { gpu: 'A100' }, ...overrides });
}

function argvFor(payload: Record<string, unknown>): { argv: string[]; outPath: string } {
    const dir = mkdtempSync(join(tmpdir(), 'kk-h3-'));
    const inPath = join(dir, 'request.json');
    const outPath = join(dir, 'content.json');
    writeFileSync(inPath, JSON.stringify(docListInput(payload)));
    return { argv: ['--in', inPath, '--out', outPath], outPath };
}

const colabCalls = (calls: string[][]): string[][] => calls.filter((argv) => (argv[0] as string).startsWith('colab'));

describe('H3 provider registration (R1)', () => {
    it('accepts the provider on an editorial request and refuses it elsewhere', () => {
        const base = { workDir: '/w', runDate: '20261128', visualMode: 'editorial' };
        expect(parseVideoGenRequest({ ...base, provider: 'comfyui-minimax-h3' })).toMatchObject({
            provider: 'comfyui-minimax-h3',
        });
        // A presenter provider still cannot render an editorial reel, and H3 is not a presenter.
        expect(() => parseVideoGenRequest({ ...base, visualMode: 'avatar', provider: 'comfyui-minimax-h3' })).toThrow(
            /presenter provider/,
        );
    });

    it('defaults to A100/1800s and refuses a T4 before any allocation', async () => {
        expect(H3_DEFAULT_GPU).toBe('A100');
        expect(H3_REFUSED_GPUS).toEqual(['T4']);
        const provider = createComfyuiH3Provider({
            runJob: (async () => {
                throw new Error('the runner must not be called for a T4 H3 job');
            }) as never,
            outputDir: '/tmp/out',
            runDate: '20261128',
            script: '/p/python/colab_comfyui_h3.py',
            remoteDir: '/content/kk-video',
            gpu: 'T4',
        });
        await expect(provider.prepare({ images: ['/local/cover.png'] })).rejects.toThrow(/cannot run on T4/);
        // A first frame is mandatory: H3 is image-to-video, not text-to-video.
        await expect(provider.prepare({ images: [] })).rejects.toThrow(/needs a first frame/);
    });

    it('refuses before allocation when the Drive token file or folder ID is missing (0463 AC2)', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'kk-h3-cred-'));
        const tokenPath = join(dir, 'drive-token.json');
        writeFileSync(tokenPath, JSON.stringify({ access_token: 'ok' }));
        const savedToken = process.env.KK_DRIVE_TOKEN_FILE;
        const savedFolder = process.env.KK_DRIVE_CACHE_FOLDER_ID;
        try {
            process.env.KK_DRIVE_TOKEN_FILE = join(dir, 'missing-token.json');
            process.env.KK_DRIVE_CACHE_FOLDER_ID = 'folder-123';
            const missingTokenProvider = createComfyuiH3Provider({
                runJob: (async () => {
                    throw new Error('the runner must not be called when token is missing');
                }) as never,
                outputDir: '/tmp/out',
                runDate: '20261128',
                script: '/p/python/colab_comfyui_h3.py',
                remoteDir: '/content/kk-video',
            });
            await expect(missingTokenProvider.prepare({ images: ['/local/cover.png'] })).rejects.toThrow(
                /KK_DRIVE_TOKEN_FILE/,
            );

            process.env.KK_DRIVE_TOKEN_FILE = tokenPath;
            process.env.KK_DRIVE_CACHE_FOLDER_ID = '';
            const missingFolderProvider = createComfyuiH3Provider({
                runJob: (async () => {
                    throw new Error('the runner must not be called when folder ID is empty');
                }) as never,
                outputDir: '/tmp/out',
                runDate: '20261128',
                script: '/p/python/colab_comfyui_h3.py',
                remoteDir: '/content/kk-video',
            });
            await expect(missingFolderProvider.prepare({ images: ['/local/cover.png'] })).rejects.toThrow(
                /KK_DRIVE_CACHE_FOLDER_ID/,
            );
        } finally {
            if (savedToken === undefined) delete process.env.KK_DRIVE_TOKEN_FILE;
            else process.env.KK_DRIVE_TOKEN_FILE = savedToken;
            if (savedFolder === undefined) delete process.env.KK_DRIVE_CACHE_FOLDER_ID;
            else process.env.KK_DRIVE_CACHE_FOLDER_ID = savedFolder;
        }
    });

    it('builds the worker argv with the first frame and the bounded frame count', () => {
        const argv = buildColabArgv(job(), 'session-h3');
        expect(argv.join(' ')).toContain('KK_COLAB_ARGS');
        const envFlag = argv.find((entry) => entry.startsWith('KK_COLAB_ARGS='));
        expect(envFlag).toBeDefined();
        const args = JSON.parse((envFlag as string).slice('KK_COLAB_ARGS='.length)) as string[];
        expect(args).toEqual([
            '--first-frame',
            '/content/kk-input-0.png',
            '--out-dir',
            '/content/kk-video',
            '--frames',
            '73',
        ]);
        // Narration is never regenerated: no audio path is handed to the H3 worker.
        expect(args.join(' ')).not.toContain('.wav');
    });
});

describe('runner artifact routing (R1 regression)', () => {
    it("names each job type's remote artifact explicitly", () => {
        expect(remoteArtifactName('wan21-i2v', 0)).toBe('clip-0.mp4');
        expect(remoteArtifactName('wan21-i2v', 2)).toBe('clip-2.mp4');
        expect(remoteArtifactName('comfyui-minimax-h3', 0)).toBe('clip-0.mp4');
        expect(remoteArtifactName('musetalk', 0)).toBe('presenter.mp4');
        expect(remoteArtifactName('echomimic-v2', 0)).toBe('presenter.mp4');
        expect(() => remoteArtifactName('wan21-i2v', -1)).toThrow(/non-negative integer/);
    });

    it('refuses an unexpected or non-basename artifact name', () => {
        expect(assertTransferableArtifact('clip-0.mp4')).toBe('clip-0.mp4');
        for (const bad of ['../etc/passwd', 'sub/clip-0.mp4', '.hidden', '', 'clip 0.mp4']) {
            expect(() => assertTransferableArtifact(bad)).toThrow(/refusing to transfer/);
        }
    });
});

describe('H3 end-to-end through main() (R1/R2)', () => {
    it('renders clips, keeps the narration and reports provider + cache provenance', async () => {
        const run = makeFixtureRun();
        const h = harness(colabOk);
        const { argv, outPath } = argvFor(requestFor(run));
        const credDir = mkdtempSync(join(tmpdir(), 'kk-h3-e2e-'));
        const tokenPath = join(credDir, 'drive-token.json');
        writeFileSync(tokenPath, JSON.stringify({ access_token: 'e2e-token' }));
        const savedToken = process.env.KK_DRIVE_TOKEN_FILE;
        const savedFolder = process.env.KK_DRIVE_CACHE_FOLDER_ID;
        process.env.KK_DRIVE_TOKEN_FILE = tokenPath;
        process.env.KK_DRIVE_CACHE_FOLDER_ID = 'folder-e2e';
        try {
            expect(
                await main(argv, {
                    runProcess: h.runProcess,
                    render: h.render,
                    now: () => NOW,
                    budgetLock: fakeBudgetLock().lock,
                }),
            ).toBe(0);
        } finally {
            if (savedToken === undefined) delete process.env.KK_DRIVE_TOKEN_FILE;
            else process.env.KK_DRIVE_TOKEN_FILE = savedToken;
            if (savedFolder === undefined) delete process.env.KK_DRIVE_CACHE_FOLDER_ID;
            else process.env.KK_DRIVE_CACHE_FOLDER_ID = savedFolder;
        }

        const content = videoGenContentSchema.parse(JSON.parse(readFileSync(outPath, 'utf-8')));
        expect(content.metadata.renderProvider).toBe('comfyui-minimax-h3');
        // Cache provenance is published typed: a warm run adopts the cached weights (restored 0).
        expect(content.metadata.renderProvenance).toEqual({
            cache: 'drive',
            comfyuiCommit: '5f0d863aa0c52425ff27d48747bc45f9ab83c454',
            comfyuiRuntimeCommit: '5f0d863aa0c52425ff27d48747bc45f9ab83c454',
            modelCache: { verified: true, restored: 0 },
        });
        expect(content.metadata.visualMode).toBe('editorial');
        // Narration and captions come from the episode audio, not from the worker.
        expect(content.metadata.captionsPath?.endsWith('_words.json')).toBe(true);
        expect(content.metadata.durationSec).toBe(52.5);
        expect(h.compositions).toEqual(['EditorialReel']);
        // The remote artifact fetched is the H3 clip, never a presenter.
        // The worker's siblings travel with it: `colab exec --file` ships only the worker source.
        const staged = colabCalls(h.calls)
            .filter((call) => call[1] === 'upload')
            .map((call) => call[3]);
        expect(staged).toEqual(
            expect.arrayContaining([
                '/content/kk-support/drive_client.py',
                '/content/kk-support/comfyui_model_cache.py',
                '/content/kk-support/comfyui-h3-i2v-api.json',
                '/content/kk-support/comfyui-h3-models.json',
            ]),
        );
        const download = colabCalls(h.calls).find((call) => call[1] === 'download');
        expect(download?.join(' ')).toContain('/content/kk-video/clip-0.mp4');
        expect(download?.join(' ')).not.toContain('presenter.mp4');
    });

    it('falls back to local Ken-Burns when the H3 job fails and the daily path allows it', async () => {
        const run = makeFixtureRun();
        const h = harness((argv) => {
            if (argv[1] === 'exec') return { code: 1, stdout: '', stderr: 'comfyui: graph error' };
            return { code: 0, stdout: '', stderr: '' };
        });
        const { argv, outPath } = argvFor(requestFor(run));
        const credDir = mkdtempSync(join(tmpdir(), 'kk-h3-fb-'));
        const tokenPath = join(credDir, 'drive-token.json');
        writeFileSync(tokenPath, JSON.stringify({ access_token: 'fb-token' }));
        const savedToken = process.env.KK_DRIVE_TOKEN_FILE;
        const savedFolder = process.env.KK_DRIVE_CACHE_FOLDER_ID;
        process.env.KK_DRIVE_TOKEN_FILE = tokenPath;
        process.env.KK_DRIVE_CACHE_FOLDER_ID = 'folder-fb';
        try {
            expect(
                await main(argv, {
                    runProcess: h.runProcess,
                    render: h.render,
                    now: () => NOW,
                    budgetLock: fakeBudgetLock().lock,
                }),
            ).toBe(0);
        } finally {
            if (savedToken === undefined) delete process.env.KK_DRIVE_TOKEN_FILE;
            else process.env.KK_DRIVE_TOKEN_FILE = savedToken;
            if (savedFolder === undefined) delete process.env.KK_DRIVE_CACHE_FOLDER_ID;
            else process.env.KK_DRIVE_CACHE_FOLDER_ID = savedFolder;
        }
        const content = videoGenContentSchema.parse(JSON.parse(readFileSync(outPath, 'utf-8')));
        expect(content.metadata.renderProvider).toBe('local-ken-burns');
        expect(content.metadata.fallbackUsed).toBe(true);
        expect(content.metadata.warnings?.join(' ')).toContain('comfyui-minimax-h3 failed');
    });

    it('propagates the failure when a standalone brief did not request the fallback', async () => {
        const credDir = mkdtempSync(join(tmpdir(), 'kk-h3-prop-'));
        const tokenPath = join(credDir, 'drive-token.json');
        writeFileSync(tokenPath, JSON.stringify({ access_token: 'prop-token' }));
        const savedToken = process.env.KK_DRIVE_TOKEN_FILE;
        const savedFolder = process.env.KK_DRIVE_CACHE_FOLDER_ID;
        process.env.KK_DRIVE_TOKEN_FILE = tokenPath;
        process.env.KK_DRIVE_CACHE_FOLDER_ID = 'folder-prop';
        try {
            const prepared = await prepareVisualLayer({
                mode: 'editorial',
                providerId: 'comfyui-minimax-h3',
                images: ['/local/cover.png'],
                allowFallback: false,
                wan21: {
                    runJob: async () => ({
                        ok: false,
                        outputs: [],
                        durationSec: 0,
                        cache: 'local' as const,
                        estimatedCcu: 0,
                        error: 'comfyui: graph error',
                    }),
                    outputDir: '/tmp/out',
                    runDate: 'standalone',
                    script: '/p/python/colab_comfyui_h3.py',
                    remoteDir: '/content/kk-video',
                },
            }).catch((error: unknown) => error as Error);
            expect(prepared).toBeInstanceOf(Error);
            expect((prepared as Error).message).toContain('graph error');
        } finally {
            if (savedToken === undefined) delete process.env.KK_DRIVE_TOKEN_FILE;
            else process.env.KK_DRIVE_TOKEN_FILE = savedToken;
            if (savedFolder === undefined) delete process.env.KK_DRIVE_CACHE_FOLDER_ID;
            else process.env.KK_DRIVE_CACHE_FOLDER_ID = savedFolder;
        }
        // The local layer is still the explicit default.
        expect((await localKenBurns.prepare({ images: ['a.png'] })).kind).toBe('stills');
    });
});
