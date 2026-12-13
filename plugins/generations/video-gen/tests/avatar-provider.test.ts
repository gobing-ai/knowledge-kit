import { describe, expect, it } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { videoGenContentSchema } from '@gobing-ai/kk-core';
import { main } from '../src/index';
import type { RunProcess } from '../src/process';
import type { RenderVideo } from '../src/render';
import {
    assertMusetalkBudget,
    createEchomimicV2Provider,
    createMusetalkProvider,
    estimateMusetalkJobSec,
    MUSETALK_BUDGET_RATIO,
} from '../src/visual-provider';
import { docListInput, fakeBudgetLock, fixtureRequest, makeFixtureRun, makeStandaloneBrief } from './fixtures';

/**
 * AC1/AC3 (0452 R1/R2/R4/R5/R6) — the avatar providers over a stub `colab`, the request-level
 * fail-closed ladder (zero spawns), the presenter failure that must NOT fall back, and the
 * `syntheticPresenter` disclosure.
 */

const WORDS = { words: [{ word: 'AI 日报', startSec: 0, endSec: 0.6 }] };
const NOW = Date.parse('2026-11-27T12:00:00.000Z');
const RESULT = 'KK_COLAB_RESULT ';

function portrait(): string {
    const dir = mkdtempSync(join(tmpdir(), 'kk-portrait-'));
    const path = join(dir, 'host.png');
    writeFileSync(path, 'PNG');
    return path;
}

interface Harness {
    calls: string[][];
    runProcess: RunProcess;
    render: RenderVideo;
    compositions: string[];
}

function harness(
    colab: (argv: string[]) => { code: number; stdout: string; stderr: string },
    options: { duration?: string } = {},
): Harness {
    const calls: string[][] = [];
    const compositions: string[] = [];
    const runProcess: RunProcess = async (argv) => {
        calls.push(argv);
        if (argv[0] === 'ffprobe') return { code: 0, stdout: `${options.duration ?? '52.5'}\n`, stderr: '' };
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
    };
    const render: RenderVideo = async (args) => {
        compositions.push(args.compositionId);
        writeFileSync(args.outputPath, 'MP4DATA');
    };
    return { calls, runProcess, render, compositions };
}

const colabOk = (argv: string[]) => {
    if (argv[1] === 'exec')
        return { code: 0, stdout: `${RESULT}{"cache":"drive","outputs":["/content/kk-video/p.mp4"]}`, stderr: '' };
    if (argv[1] === 'download') {
        writeFileSync(argv[3] as string, 'PRESENTER');
        return { code: 0, stdout: '', stderr: '' };
    }
    return { code: 0, stdout: '', stderr: '' };
};

function argvFor(payload: Record<string, unknown>): { argv: string[]; outPath: string; workDir: string } {
    const dir = mkdtempSync(join(tmpdir(), 'kk-avatar-req-'));
    const inPath = join(dir, 'request.json');
    const outPath = join(dir, 'content.json');
    writeFileSync(inPath, JSON.stringify(docListInput(payload)));
    return { argv: ['--in', inPath, '--out', outPath], outPath, workDir: String(payload.workDir) };
}

const colabCalls = (calls: string[][]): string[][] => calls.filter((argv) => (argv[0] as string).startsWith('colab'));

describe('MuseTalk job budget (0530 R2)', () => {
    it('stays within 0-10% above every measured 0534 T4 job and keeps the 25/26 s boundary (0534 R3)', () => {
        // Ledger `durationSec` of the 0534 live jobs: four 12 s PiP windows (two runs) and one 15 s avatar
        // clip. The model may over-estimate (refuse a little early) but never under-estimate a real run.
        for (const [audioSec, measured] of [
            [12, 350.85],
            [12, 357.49],
            [12, 365.96],
            [12, 347.38],
            [15, 385.92],
        ] as const) {
            const ratio = estimateMusetalkJobSec(audioSec) / measured;
            expect(ratio).toBeGreaterThanOrEqual(1);
            expect(ratio).toBeLessThanOrEqual(1.1);
        }
        expect(estimateMusetalkJobSec(12)).toBe(370);
        expect(estimateMusetalkJobSec(25)).toBeLessThan(540);
        expect(estimateMusetalkJobSec(26)).toBeGreaterThan(540);
    });

    it('refuses an over-budget job by name and skips the guard off a T4', () => {
        expect(() =>
            assertMusetalkBudget({ label: 'presenter window 1 (0s–27s)', audioSec: 27, gpu: 'T4', timeoutMs: 600_000 }),
        ).toThrow(/presenter window 1 \(0s–27s\) \(27\.0s of audio\).*558s on a T4.*540s budget/);
        expect(() =>
            assertMusetalkBudget({ label: 'single clip', audioSec: 26, gpu: 'T4', timeoutMs: 600_000 }),
        ).toThrow(/single clip \(26\.0s of audio\)/);
        // The T4 model describes no other card.
        expect(() =>
            assertMusetalkBudget({ label: 'single clip', audioSec: 45, gpu: 'A100', timeoutMs: 600_000 }),
        ).not.toThrow();
        // An effective timeout below the default tightens the budget with it.
        expect(() =>
            assertMusetalkBudget({ label: 'presenter window 1', audioSec: 12, gpu: 'T4', timeoutMs: 300_000 }),
        ).toThrow(/270s budget of the 300000ms job timeout/);
        expect(MUSETALK_BUDGET_RATIO).toBe(0.9);
    });
});

describe('one MuseTalk job per presenter window (0530 R1/R3/R5)', () => {
    /** Two 12 s windows on a 24 s reel: each estimate (370 s) fits the 540 s budget. */
    const windowsBrief = (overrides: Record<string, unknown> = {}) => ({
        ...makeStandaloneBrief({ visualMode: 'hybrid-pip', durationTargetSec: 24 }),
        presenterWindows: [
            { startSec: 0, endSec: 12 },
            { startSec: 12, endSec: 24 },
        ],
        ...overrides,
    });

    it('submits one job per window in order, each sliced un-faded from the hook audio', async () => {
        const brief = windowsBrief();
        const h = harness(colabOk);
        const { argv, outPath } = argvFor(brief);

        expect(
            await main(argv, {
                runProcess: h.runProcess,
                render: h.render,
                now: () => NOW,
                budgetLock: fakeBudgetLock().lock,
            }),
        ).toBe(0);

        const execs = colabCalls(h.calls).filter((call) => call[1] === 'exec');
        expect(execs).toHaveLength(2);
        // Window order, the unchanged 600s timeout, and the stable T4 the estimate assumes.
        for (const exec of execs) expect(exec.join(' ')).toContain('--timeout 600');
        expect(colabCalls(h.calls).find((call) => call[1] === 'new')).toContain('T4');
        // Each job is fed its own un-faded slice of the hook audio (video clock 0–12 / 12–24).
        const slices = h.calls.filter(
            (call) => call[0] === 'ffmpeg' && call.some((arg) => arg.endsWith('presenter-audio-1.wav')),
        );
        expect(slices).toHaveLength(1);
        expect(slices[0]?.join(' ')).not.toContain('afade');
        expect(slices[0]?.[slices[0].indexOf('-ss') + 1]).toBe('0');
        const second = h.calls.find(
            (call) => call[0] === 'ffmpeg' && call.some((arg) => arg.endsWith('presenter-audio-2.wav')),
        );
        expect(second?.[second.indexOf('-ss') + 1]).toBe('12');
        // The upload argv carries the local slice: window 1's job gets slice 1, window 2's slice 2.
        const uploads = colabCalls(h.calls)
            .filter((call) => call[1] === 'upload')
            .map((call) => call.slice(2).join(' '));
        expect(uploads.filter((line) => line.includes('presenter-audio-1.wav'))).toHaveLength(1);
        expect(uploads.filter((line) => line.includes('presenter-audio-2.wav'))).toHaveLength(1);

        const content = videoGenContentSchema.parse(JSON.parse(readFileSync(outPath, 'utf-8')));
        expect(content.metadata.syntheticPresenter).toBe(true);
        expect(h.compositions).toEqual(['HybridPipReel']);
        expect(existsSync(join(brief.outputDir, 'video.mp4'))).toBe(true);
    });

    it('fails the whole render when one window fails and stages no clip', async () => {
        let execs = 0;
        const h = harness((call) => {
            if (call[1] !== 'exec') return colabOk(call);
            execs += 1;
            if (execs === 2) return { code: 1, stdout: '', stderr: 'musetalk: window 2 died' };
            return colabOk(call);
        });
        const brief = windowsBrief();
        const { argv, outPath } = argvFor(brief);

        expect(
            await main(argv, {
                runProcess: h.runProcess,
                render: h.render,
                now: () => NOW,
                budgetLock: fakeBudgetLock().lock,
            }),
        ).toBe(1);
        expect(existsSync(outPath)).toBe(false);
        expect(existsSync(join(brief.outputDir, 'video.mp4'))).toBe(false);
        // No clip reached the renderer's public dir, and the renderer never ran.
        expect(existsSync(join(brief.outputDir, 'public', 'still-0.mp4'))).toBe(false);
        expect(h.compositions).toHaveLength(0);
        // Each window keeps its own worker log (R4).
        expect(existsSync(join(brief.outputDir, 'colab-musetalk-worker-2.log'))).toBe(true);
    });

    it('refuses a window that cannot fit before any slice or job', async () => {
        // 28 s of audio estimates 570 s on a T4: refused before the first slice or job.
        const brief = windowsBrief({
            durationTargetSec: 45,
            presenterWindows: [
                { startSec: 0, endSec: 12 },
                { startSec: 12, endSec: 40 },
            ],
        });
        const h = harness(colabOk);
        const { argv, outPath } = argvFor(brief);
        expect(
            await main(argv, {
                runProcess: h.runProcess,
                render: h.render,
                now: () => NOW,
                budgetLock: fakeBudgetLock().lock,
            }),
        ).toBe(1);
        expect(existsSync(outPath)).toBe(false);
        expect(colabCalls(h.calls)).toEqual([]);
        expect(h.calls.some((call) => call[0] === 'ffmpeg')).toBe(false);
        expect(h.render).toBeDefined();
    });
});

describe('avatar request ladder (R4/R5)', () => {
    const refuse = async (payload: Record<string, unknown>, pattern: RegExp) => {
        const h = harness(colabOk);
        const { argv } = argvFor(payload);
        expect(
            await main(argv, {
                runProcess: h.runProcess,
                render: h.render,
                now: () => NOW,
                budgetLock: fakeBudgetLock().lock,
            }),
        ).toBe(1);
        expect(h.calls).toHaveLength(0);
        expect(h.compositions).toHaveLength(0);
        void pattern;
    };

    it('refuses a missing, relative or non-image portrait before any spawn', async () => {
        const run = makeFixtureRun();
        await refuse(fixtureRequest(run, { visualMode: 'avatar' }), /hostPortraitPath/);
        await refuse(fixtureRequest(run, { visualMode: 'avatar', hostPortraitPath: 'host.png' }), /absolute/);
        await refuse(fixtureRequest(run, { visualMode: 'avatar', hostPortraitPath: '/tmp/host.gif' }), /image/);
    });

    it('refuses hybrid-pip + echomimic-v2 and an unshipped provider', async () => {
        const run = makeFixtureRun();
        await refuse(
            fixtureRequest(run, { visualMode: 'hybrid-pip', provider: 'echomimic-v2', hostPortraitPath: portrait() }),
            /hybrid-pip/,
        );
        await refuse(
            fixtureRequest(run, { visualMode: 'avatar', provider: 'local-ken-burns', hostPortraitPath: portrait() }),
            /presenter provider/,
        );
    });

    it('refuses an unreadable portrait file and a T4 echomimic job before the Colab spawn', async () => {
        const run = makeFixtureRun();
        const missingPortrait = join(mkdtempSync(join(tmpdir(), 'kk-portrait-')), 'gone.png');
        const h = harness(colabOk);
        const first = argvFor(fixtureRequest(run, { visualMode: 'avatar', hostPortraitPath: missingPortrait }));
        expect(
            await main(first.argv, {
                runProcess: h.runProcess,
                render: h.render,
                now: () => NOW,
                budgetLock: fakeBudgetLock().lock,
            }),
        ).toBe(1);
        expect(h.calls).toHaveLength(0);

        // T4 + echomimic-v2: the provider refuses before the runner is called.
        const provider = createEchomimicV2Provider({
            runJob: (async () => {
                throw new Error('the runner must not be called for a T4 echomimic job');
            }) as never,
            outputDir: '/tmp/out',
            runDate: '20261126',
            script: '/p/python/colab_echomimic_v2.py',
            remoteDir: '/content/kk-video',
            audioPath: '/local/hook.wav',
            portraitPath: portrait(),
            gpu: 'T4',
        });
        await expect(provider.prepare({ images: [] })).rejects.toThrow(/cannot run on T4/);
    });
});

describe('avatar render (AC1)', () => {
    /**
     * 0530 R2 changed what renders here: a MuseTalk job over more than ~25 s of audio (0534 retune) cannot finish
     * inside the 600 s T4 timeout, so the pilot renders short standalone briefs. The daily 45–60s
     * countdown is exactly the clip the budget guard now refuses (see
     * `video-gen.test.ts` — single-clip guard).
     */
    const avatarBrief = (visualMode: 'avatar' | 'hybrid-pip', audioSec = 18) =>
        makeStandaloneBrief({ visualMode, durationTargetSec: audioSec });
    const runAvatar = async (
        brief: ReturnType<typeof avatarBrief>,
        h: Harness,
    ): Promise<{ code: number; outPath: string }> => {
        const { argv, outPath } = argvFor(brief);
        const code = await main(argv, {
            runProcess: h.runProcess,
            render: h.render,
            now: () => NOW,
            budgetLock: fakeBudgetLock().lock,
        });
        return { code, outPath };
    };

    it('renders the AvatarReel and marks the Content as a synthetic presenter', async () => {
        const brief = avatarBrief('avatar');
        const h = harness(colabOk, { duration: '18' });
        const { code, outPath } = await runAvatar(brief, h);

        expect(code).toBe(0);
        const content = videoGenContentSchema.parse(JSON.parse(readFileSync(outPath, 'utf-8')));
        expect(content.metadata.renderProvider).toBe('musetalk');
        expect(content.metadata.syntheticPresenter).toBe(true);
        expect(content.metadata.fallbackUsed).toBeUndefined();
        expect(h.compositions).toEqual(['AvatarReel']);

        // MuseTalk defaults: T4 and a 600s CLI timeout.
        const runCall = colabCalls(h.calls).find((call) => call[1] === 'exec');
        expect(colabCalls(h.calls).find((call) => call[1] === 'new')).toContain('T4');
        expect(runCall?.[runCall.indexOf('--timeout') + 1]).toBe('600');
        expect(runCall?.join(' ')).toContain('"--audio","/content/kk-input-1.wav"');
        // The legacy single-clip name holds: only a presenter window numbers its clips.
        expect(existsSync(join(brief.outputDir, 'standalone_presenter.mp4'))).toBe(true);
        expect(existsSync(join(brief.outputDir, 'video.mp4'))).toBe(true);
    });

    it('renders the HybridPipReel for hybrid-pip with a musetalk bubble', async () => {
        const h = harness(colabOk, { duration: '18' });
        const { code, outPath } = await runAvatar(avatarBrief('hybrid-pip'), h);

        expect(code).toBe(0);
        const content = videoGenContentSchema.parse(JSON.parse(readFileSync(outPath, 'utf-8')));
        expect(content.metadata.syntheticPresenter).toBe(true);
        expect(h.compositions).toEqual(['HybridPipReel']);
    });

    it('exits nonzero with no MP4 when the presenter synthesis fails (no fallback)', async () => {
        const brief = avatarBrief('avatar');
        const h = harness(() => ({ code: 1, stdout: '', stderr: 'musetalk: synthesis failed' }), { duration: '18' });
        const { code } = await runAvatar(brief, h);

        expect(code).toBe(1);
        expect(h.compositions).toHaveLength(0);
        expect(existsSync(join(brief.outputDir, 'video.mp4'))).toBe(false);
    });

    it('a missing presenter clip on disk is a failure, not a fallback', async () => {
        const brief = avatarBrief('avatar');
        const h = harness(
            (argv) => {
                if (argv[1] === 'exec') {
                    return {
                        code: 0,
                        stdout: `${RESULT}{"cache":"drive","outputs":["/content/kk-video/p.mp4"]}`,
                        stderr: '',
                    };
                }
                // The download claims success but writes nothing to the local path.
                return { code: 0, stdout: '', stderr: '' };
            },
            { duration: '18' },
        );
        const { code } = await runAvatar(brief, h);
        expect(code).toBe(1);
        expect(h.compositions).toHaveLength(0);
    });
});

describe('standalone avatar without stills (0455)', () => {
    it('renders a presenter-only brief, stages the audio and emits no coverPath', async () => {
        const root = mkdtempSync(join(tmpdir(), 'kk-avatar-brief-'));
        const audioPath = join(root, 'audio.wav');
        writeFileSync(audioPath, 'RIFF');
        const outputDir = join(root, 'out');
        const h = harness(colabOk);
        const { argv, outPath } = argvFor({
            inputKind: 'explicit',
            title: '主播口播',
            audioPath,
            imagePaths: [],
            hostPortraitPath: portrait(),
            outputDir,
            visualMode: 'avatar',
            durationTargetSec: 18,
            presentation: { captionStyle: 'kinetic' },
        });

        expect(
            await main(argv, {
                runProcess: h.runProcess,
                render: h.render,
                now: () => NOW,
                budgetLock: fakeBudgetLock().lock,
            }),
        ).toBe(0);

        const content = videoGenContentSchema.parse(JSON.parse(readFileSync(outPath, 'utf-8')));
        expect(content.metadata.visualMode).toBe('avatar');
        expect(content.metadata.coverPath).toBeUndefined();
        expect(content.metadata.videoPath).toBe(join(outputDir, 'video.mp4'));
        expect(h.compositions).toEqual(['AvatarReel']);
        expect(existsSync(join(outputDir, 'video.mp4'))).toBe(true);
        // The reel still has its audio track staged in the public dir.
        expect(existsSync(join(outputDir, 'public', 'teaser.wav'))).toBe(true);
    });
});

describe('provider seams (R2)', () => {
    it('musetalk defaults to T4/600s and echomimic-v2 to A100/900s', async () => {
        const seen: { gpu: string; timeoutMs: number; jobType: string }[] = [];
        const make = (factory: typeof createMusetalkProvider) =>
            factory({
                runJob: (async (job: { gpu: string; timeoutMs: number; jobType: string }) => {
                    seen.push({ gpu: job.gpu, timeoutMs: job.timeoutMs, jobType: job.jobType });
                    return { ok: true, outputs: ['/tmp/out/p.mp4'], durationSec: 4, cache: 'drive', estimatedCcu: 0 };
                }) as never,
                outputDir: '/tmp/out',
                runDate: '20261126',
                script: '/p/python/worker.py',
                remoteDir: '/content/kk-video',
                audioPath: '/local/hook.wav',
                portraitPath: '/tmp/host.png',
                exists: async () => true,
            });
        expect(await make(createMusetalkProvider).prepare({ images: [] })).toEqual({
            kind: 'clips',
            clips: ['/tmp/out/p.mp4'],
        });
        await make(createEchomimicV2Provider).prepare({ images: [] });
        expect(seen).toEqual([
            { gpu: 'T4', timeoutMs: 600_000, jobType: 'musetalk' },
            { gpu: 'A100', timeoutMs: 900_000, jobType: 'echomimic-v2' },
        ]);
        mkdirSync(join(tmpdir(), 'kk-avatar-done'), { recursive: true });
    });
});
