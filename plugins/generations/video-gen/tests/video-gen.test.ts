import { describe, expect, it } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { videoGenContentSchema } from '@gobing-ai/kk-core';
import { main, OUTPUT_DIR_NAME } from '../src/index';
import type { RunProcess } from '../src/process';
import type { RenderVideo } from '../src/render';
import { docListInput, fakeBudgetLock, fixtureRequest, makeFixtureRun, makeStandaloneBrief } from './fixtures';

/**
 * AC4 (R5) + AC5 (R6) — the end-to-end plugin path with an injected process runner and renderer:
 * a successful editorial render spawns no `colab`, and every invalid input exits nonzero before an
 * expensive spawn is recorded.
 */

const WORDS = {
    waveform: [0.2, 0.7, 0.1],
    words: [
        { word: 'OpenAI', startSec: 0, endSec: 0.4 },
        { word: '发布', startSec: 0.4, endSec: 0.9 },
        { word: '新一代推理模型。', startSec: 0.9, endSec: 1.6 },
    ],
};

interface Harness {
    calls: string[][];
    runProcess: RunProcess;
    render: RenderVideo;
    renderCalls: Parameters<RenderVideo>[0][];
}

/** Fake runner: answers ffprobe, writes the sliced wav, writes the caption track. */
function harness(
    options: { duration?: string; ffmpegCode?: number; uvCode?: number; renderError?: Error; silence?: string } = {},
): Harness {
    const calls: string[][] = [];
    const renderCalls: Parameters<RenderVideo>[0][] = [];
    const runProcess: RunProcess = async (argv) => {
        calls.push(argv);
        if (argv[0] === 'ffprobe') return { code: 0, stdout: `${options.duration ?? '52.5'}\n`, stderr: '' };
        if (argv[0] === 'ffmpeg') {
            if (options.ffmpegCode !== undefined && options.ffmpegCode !== 0) {
                return { code: options.ffmpegCode, stdout: '', stderr: 'Invalid data found when processing input' };
            }
            if (argv.some((arg) => arg.includes('silencedetect'))) {
                return { code: 0, stdout: '', stderr: options.silence ?? '' };
            }
            writeFileSync(argv[argv.length - 1] as string, 'WAV');
            return { code: 0, stdout: '', stderr: '' };
        }
        if (argv[0] === 'uv') {
            if (options.uvCode !== undefined && options.uvCode !== 0) {
                return { code: options.uvCode, stdout: '', stderr: 'no model cache' };
            }
            writeFileSync(argv[argv.indexOf('--out') + 1] as string, JSON.stringify(WORDS));
            return { code: 0, stdout: '', stderr: '' };
        }
        throw new Error(`unexpected spawn: ${argv.join(' ')}`);
    };
    const render: RenderVideo = async (args) => {
        renderCalls.push(args);
        if (options.renderError) throw options.renderError;
        writeFileSync(args.outputPath, 'MP4DATA');
    };
    return { calls, runProcess, render, renderCalls };
}

/** Materialise a request file and return the argv the plugin entry would receive. */
function argvFor(payload: Record<string, unknown>): { argv: string[]; outPath: string } {
    const dir = mkdtempSync(join(tmpdir(), 'kk-video-req-'));
    const inPath = join(dir, 'request.json');
    const outPath = join(dir, 'content.json');
    writeFileSync(inPath, JSON.stringify(docListInput(payload)));
    return { argv: ['--in', inPath, '--out', outPath], outPath };
}

const expensiveSpawns = (calls: string[][]): string[] =>
    calls.map((argv) => argv[0] as string).filter((program) => program !== 'ffprobe');

describe('video-gen happy path', () => {
    it('renders the teaser, emits a valid video Content and spawns no colab', async () => {
        const run = makeFixtureRun({ withCards: true });
        const { argv, outPath } = argvFor(fixtureRequest(run));
        const h = harness();

        expect(await main(argv, { runProcess: h.runProcess, render: h.render })).toBe(0);

        const content = videoGenContentSchema.parse(JSON.parse(readFileSync(outPath, 'utf-8')));
        expect(content.title).toBe('AI 日报 1126');
        expect(content.body).toContain('OpenAI 发布新一代推理模型');
        expect(content.metadata.renderProvider).toBe('local-ken-burns');
        expect(content.metadata.visualMode).toBe('editorial');
        expect(content.metadata.durationSec).toBe(52.5);
        expect(content.metadata.videoPath.endsWith(`_video.mp4`)).toBe(true);
        expect(content.metadata.coverPath).toBe(run.coverPath);
        expect(content.metadata.captionsPath?.endsWith('_words.json')).toBe(true);
        expect(content.metadata.tags).toEqual(['ai', 'daily']);

        // R5 (AC4): 100% local — nothing named colab, and the provider is the local Ken-Burns one.
        expect(h.calls.some((call) => call.some((token) => token.includes('colab')))).toBe(false);
        expect(h.calls.map((call) => call[0])).toEqual(['ffprobe', 'ffmpeg', 'uv']);
        expect(h.renderCalls).toHaveLength(1);
        const renderArgs = h.renderCalls[0];
        expect(renderArgs?.props.images).toEqual(['still-0.png', 'still-1.png']);
        expect(renderArgs?.props.durationSec).toBe(52.5);
        expect(renderArgs?.props.waveform.map((bar) => bar.height)).toEqual(WORDS.waveform);

        const outputDir = join(run.workDir, OUTPUT_DIR_NAME);
        for (const name of ['_hook.wav', '_words.json', '_video.mp4']) {
            expect(existsSync(join(outputDir, `${run.runDate}${name}`))).toBe(true);
        }
        expect(existsSync(join(outputDir, 'public', 'teaser.wav'))).toBe(true);
    });

    it('honours an explicit 45–60s hook window', async () => {
        const run = makeFixtureRun();
        const { argv, outPath } = argvFor(fixtureRequest(run, { hook: { startSec: 5, endSec: 55 } }));
        const h = harness({ duration: '900' });

        expect(await main(argv, { runProcess: h.runProcess, render: h.render })).toBe(0);
        const content = videoGenContentSchema.parse(JSON.parse(readFileSync(outPath, 'utf-8')));
        expect(content.metadata.durationSec).toBe(50);
        const ffmpeg = h.calls.find((call) => call[0] === 'ffmpeg');
        expect(ffmpeg?.[ffmpeg.indexOf('-ss') + 1]).toBe('5');
    });
});

describe('video-gen standalone brief (D91 R1)', () => {
    it('renders a brief through the same renderer with its own artifact names', async () => {
        const brief = makeStandaloneBrief({ durationTargetSec: 20 });
        const { argv, outPath } = argvFor(brief);
        const h = harness({ duration: '90' });

        expect(await main(argv, { runProcess: h.runProcess, render: h.render })).toBe(0);

        const content = videoGenContentSchema.parse(JSON.parse(readFileSync(outPath, 'utf-8')));
        expect(content.title).toBe('A short reel');
        expect(content.body).toBe('A short reel');
        expect(content.metadata.visualMode).toBe('editorial');
        expect(content.metadata.renderProvider).toBe('local-ken-burns');
        expect(content.metadata.durationSec).toBe(20);
        expect(content.metadata.videoPath).toBe(join(brief.outputDir, 'video.mp4'));
        expect(content.metadata.coverPath).toBe(brief.imagePaths[0] as string);
        // Captions still ship in the metadata even though the brief turned the display off.
        expect(content.metadata.captionsPath).toBe(join(brief.outputDir, 'words.json'));
        expect(content.metadata.tags).toBeUndefined();

        for (const name of ['hook.wav', 'words.json', 'video.mp4']) {
            expect(existsSync(join(brief.outputDir, name))).toBe(true);
        }
        // The clip is the first 20s of the source: no 45–60s daily cadence on a standalone brief.
        const ffmpeg = h.calls.find((call) => call[0] === 'ffmpeg');
        expect(ffmpeg?.[ffmpeg.indexOf('-t') + 1]).toBe('20');
        expect(h.renderCalls[0]?.props.captionStyle).toBe('off');
        expect(h.renderCalls[0]?.props.brandLabel).toBe('KK');
        expect(h.renderCalls[0]?.props.captions.length).toBeGreaterThan(0);
    });

    it('honours an explicit brief hook window over the duration target', async () => {
        const brief = makeStandaloneBrief({ durationTargetSec: 60, hook: { startSec: 5, endSec: 15 } });
        const { argv, outPath } = argvFor(brief);
        const h = harness({ duration: '90' });
        expect(await main(argv, { runProcess: h.runProcess, render: h.render })).toBe(0);
        const content = videoGenContentSchema.parse(JSON.parse(readFileSync(outPath, 'utf-8')));
        expect(content.metadata.durationSec).toBe(10);
    });

    it('forces the AI生成 chip onto an editorial reel when the brief asks for it (0532)', async () => {
        const brief = makeStandaloneBrief();
        const labeled = { ...brief, presentation: { ...brief.presentation, aiLabel: 'always' as const } };
        const { argv } = argvFor(labeled);
        const h = harness({ duration: '90' });
        expect(await main(argv, { runProcess: h.runProcess, render: h.render })).toBe(0);
        expect(h.renderCalls[0]?.props.aiLabel).toBe(true);
        // Without the key the editorial frame is unchanged: no chip.
        const plain = argvFor(makeStandaloneBrief());
        const plainHarness = harness({ duration: '90' });
        expect(await main(plain.argv, { runProcess: plainHarness.runProcess, render: plainHarness.render })).toBe(0);
        expect(plainHarness.renderCalls[0]?.props.aiLabel).toBe(false);
    });

    it('refuses an out-of-bounds brief window with zero spawns', async () => {
        const brief = makeStandaloneBrief({ hook: { startSec: 0, endSec: 300 } });
        const { argv, outPath } = argvFor(brief);
        const h = harness({ duration: '90' });
        expect(await main(argv, { runProcess: h.runProcess, render: h.render })).toBe(1);
        expect(existsSync(outPath)).toBe(false);
        expect(expensiveSpawns(h.calls)).toEqual([]);
        expect(h.renderCalls).toHaveLength(0);
    });
});

describe('presenter timing record (0531 R4/R5)', () => {
    /** A PiP brief with two windows and a ledger clip id, over a fake two-job presenter runner. */
    it('writes one timing line per window and carries the clip id into the Content', async () => {
        const brief = {
            ...makeStandaloneBrief({ visualMode: 'hybrid-pip', durationTargetSec: 24 }),
            clipId: 'C0012-02',
            presenterWindows: [
                { startSec: 0, endSec: 12 },
                { startSec: 12, endSec: 24 },
            ],
        };
        const dir = mkdtempSync(join(tmpdir(), 'kk-timing-'));
        const inPath = join(dir, 'request.json');
        const outPath = join(dir, 'content.json');
        writeFileSync(inPath, JSON.stringify(docListInput(brief)));

        // The runner seam is exercised in avatar-provider.test.ts; here the job result is canned so the
        // timing record (bootstrap/inference parsing, per-window lines) is the unit under test.
        let clock = 1_000;
        const h = harness({ duration: '24' });
        const runProcess: typeof h.runProcess = async (argv) => {
            if ((argv[0] as string).startsWith('colab')) {
                clock += 30_000;
                if (argv[1] === 'exec') {
                    return {
                        code: 0,
                        stdout: `KK_COLAB_RESULT {"cache":"drive","outputs":["/content/kk-video/presenter.mp4"]}\n`,
                        stderr: 'env ready after 145.2s\ninference done after 370.4s\n',
                    };
                }
                if (argv[1] === 'download') {
                    writeFileSync(argv[3] as string, 'PRESENTER');
                    return { code: 0, stdout: '', stderr: '' };
                }
                return { code: 0, stdout: '', stderr: '' };
            }
            return h.runProcess(argv);
        };
        const code = await main(['--in', inPath, '--out', outPath], {
            runProcess,
            render: h.render,
            now: () => clock,
            budgetLock: fakeBudgetLock().lock,
        });
        expect(code).toBe(0);

        const lines = readFileSync(join(brief.outputDir, 'presenter-timing.jsonl'), 'utf-8')
            .trim()
            .split('\n')
            .map((line) => JSON.parse(line) as Record<string, unknown>);
        expect(lines).toHaveLength(2);
        expect(lines[0]).toMatchObject({
            clipId: 'C0012-02',
            window: 1,
            startSec: 0,
            endSec: 12,
            audioSec: 12,
            estimateSec: 370,
            bootstrapSec: 145.2,
            inferenceSec: 225.2,
        });
        expect(lines[1]).toMatchObject({ window: 2, startSec: 12, endSec: 24, audioSec: 12 });
        // Measured stages, not a derived duration: the recorded total is the sum of the stage clocks
        // (the exact per-stage values are pinned in colab-runner.test.ts with a controlled clock).
        const stageSec = lines[0]?.stageSec as Record<string, number>;
        expect(Object.keys(stageSec).sort()).toEqual(['allocate', 'download', 'exec', 'stop', 'upload']);
        expect(lines[0]?.totalSec).toBe(
            Number(
                Object.values(stageSec)
                    .reduce((sum, sec) => sum + sec, 0)
                    .toFixed(2),
            ),
        );

        // R5: the Content carries the same facts and still passes the unchanged schema.
        const content = videoGenContentSchema.parse(JSON.parse(readFileSync(outPath, 'utf-8')));
        expect(content.metadata.clipId).toBe('C0012-02');
        expect(content.metadata.presenterTiming).toEqual([
            { window: 1, totalSec: 180, estimateSec: 370 },
            { window: 2, totalSec: 180, estimateSec: 370 },
        ]);
    });
});

describe('single-clip MuseTalk budget (0530 R2)', () => {
    const avatarBrief = (audioSec: number, extra: Record<string, unknown> = {}) => ({
        ...makeStandaloneBrief({ visualMode: 'avatar', durationTargetSec: audioSec }),
        ...extra,
    });

    it('keeps the <=18s single pass and refuses an unsplittable >18s avatar before colab', async () => {
        // 18 s estimates 445 s on a T4: inside the 540 s budget of the default 600 s timeout.
        const submitted = argvFor(avatarBrief(18));
        const ok = harness({ duration: '18' });
        expect(await main(submitted.argv, { runProcess: ok.runProcess, render: ok.render })).toBe(1);
        // The fake runner has no `colab`, so the job fails — the point is that the guard let it run.
        expect(ok.calls.some((call) => call[0] === 'ffmpeg')).toBe(true);

        // 26 s is past the 18 s single-pass threshold (0549 R4): the planner needs a cut within 15 s
        // before any Colab allocation, and this silent fixture has none.
        const refused = argvFor(avatarBrief(26));
        const h = harness({ duration: '26' });
        expect(await main(refused.argv, { runProcess: h.runProcess, render: h.render })).toBe(1);
        expect(existsSync(refused.outPath)).toBe(false);
        expect(h.calls.some((call) => call.some((arg) => arg.includes('colab')))).toBe(false);
        expect(h.renderCalls).toHaveLength(0);
    });

    it('guards the no-window hybrid-pip clip and skips the model off a T4', async () => {
        const daily = makeFixtureRun();
        const pip = argvFor(fixtureRequest(daily, { visualMode: 'hybrid-pip', hostPortraitPath: daily.coverPath }));
        const h = harness({ duration: '52.5' });
        expect(await main(pip.argv, { runProcess: h.runProcess, render: h.render })).toBe(1);
        expect(h.calls.some((call) => call[0] !== 'ffprobe')).toBe(false);

        // The T4 constants describe no other card: an A100 job is not refused by the T4 budget.
        const brief = makeStandaloneBrief({ visualMode: 'avatar', durationTargetSec: 45 });
        const a100 = argvFor({ ...brief, colab: { gpu: 'A100' } });
        const ok = harness({
            duration: '45',
            silence: 'silence_start: 14.8\nsilence_end: 15.2\nsilence_start: 29.8\nsilence_end: 30.2',
        });
        expect(await main(a100.argv, { runProcess: ok.runProcess, render: ok.render })).toBe(1);
        // Not the guard's refusal: the job itself fails after the three chunks were planned.
        expect(ok.calls.filter((call) => call[0] === 'ffmpeg').length).toBeGreaterThan(1);
    });
});

describe('video-gen presenter windows (0529 R2)', () => {
    /** A PiP brief whose windows are judged against the reel the hook window resolves to. */
    const pipBrief = (durationTargetSec: number, presenterWindows: { startSec: number; endSec: number }[]) =>
        makeStandaloneBrief({ visualMode: 'hybrid-pip', durationTargetSec, presenterWindows });

    it('refuses a window that ends after the rendered video, before any slice or job', async () => {
        // 20 s video, second window ends at 50 s: the length is known only after `resolveWindow()`, so
        // this is the render-start check (`assertPresenterWindows`), not the brief parse.
        const { argv, outPath } = argvFor(
            pipBrief(20, [
                { startSec: 0, endSec: 12 },
                { startSec: 33, endSec: 50 },
            ]),
        );
        const h = harness({ duration: '90' });
        expect(await main(argv, { runProcess: h.runProcess, render: h.render })).toBe(1);
        expect(existsSync(outPath)).toBe(false);
        expect(expensiveSpawns(h.calls)).toEqual([]);
        expect(h.renderCalls).toHaveLength(0);
    });

    it('refuses overlapping and zero-length windows before any slice or job', async () => {
        for (const windows of [
            [
                { startSec: 0, endSec: 12 },
                { startSec: 8, endSec: 20 },
            ],
            [{ startSec: 5, endSec: 5 }],
        ]) {
            const { argv, outPath } = argvFor(pipBrief(45, windows));
            const h = harness({ duration: '90' });
            expect(await main(argv, { runProcess: h.runProcess, render: h.render })).toBe(1);
            expect(existsSync(outPath)).toBe(false);
            expect(expensiveSpawns(h.calls)).toEqual([]);
            expect(h.renderCalls).toHaveLength(0);
        }
    });
});

describe('video-gen fails closed', () => {
    const expectRefusal = async (payload: Record<string, unknown>, pattern: RegExp, h = harness()) => {
        const { argv, outPath } = argvFor(payload);
        expect(await main(argv, { runProcess: h.runProcess, render: h.render })).toBe(1);
        expect(existsSync(outPath)).toBe(false);
        expect(h.calls).toHaveLength(0);
        expect(h.renderCalls).toHaveLength(0);
        return pattern;
    };

    it('refuses an unshipped visual mode or a malformed request with zero spawns', async () => {
        const run = makeFixtureRun();
        await expectRefusal(fixtureRequest(run, { visualMode: 'avatar' }), /not shipped yet/);
        await expectRefusal(fixtureRequest(run, { runDate: 'today' }), /runDate/);
    });

    it('refuses missing audio, a missing cover and a missing plan with zero spawns', async () => {
        const noAudio = makeFixtureRun({ withPrepContent: false });
        await expectRefusal(fixtureRequest(noAudio), /no episode audio recorded/);
        const noCover = makeFixtureRun({ withCover: false });
        await expectRefusal(fixtureRequest(noCover), /cover artwork not found/);
        const noPlan = makeFixtureRun({ withPlan: false });
        await expectRefusal(fixtureRequest(noPlan), /script plan not found/);
    });

    it('refuses a hook window outside 45–60s before ffmpeg, uv or Chromium', async () => {
        const run = makeFixtureRun();
        const h = harness();
        const { argv, outPath } = argvFor(fixtureRequest(run, { hook: { startSec: 0, endSec: 30 } }));
        expect(await main(argv, { runProcess: h.runProcess, render: h.render })).toBe(1);
        expect(existsSync(outPath)).toBe(false);
        expect(expensiveSpawns(h.calls)).toEqual([]);
        expect(h.renderCalls).toHaveLength(0);
    });

    it('refuses an episode shorter than the teaser minimum', async () => {
        const run = makeFixtureRun();
        const h = harness({ duration: '40' });
        const { argv } = argvFor(fixtureRequest(run));
        expect(await main(argv, { runProcess: h.runProcess, render: h.render })).toBe(1);
        expect(expensiveSpawns(h.calls)).toEqual([]);
    });

    it('reports an ffmpeg, worker or renderer failure as a nonzero exit', async () => {
        const run = makeFixtureRun();
        for (const h of [
            harness({ ffmpegCode: 2 }),
            harness({ uvCode: 1 }),
            harness({ renderError: new Error('chromium died') }),
        ]) {
            const { argv, outPath } = argvFor(fixtureRequest(run));
            expect(await main(argv, { runProcess: h.runProcess, render: h.render })).toBe(1);
            expect(existsSync(outPath)).toBe(false);
        }
    });

    it('requires both --in and --out', async () => {
        const h = harness();
        expect(await main([], { runProcess: h.runProcess, render: h.render })).toBe(1);
        const { argv } = argvFor({});
        expect(await main([argv[0] as string, argv[1] as string], { runProcess: h.runProcess, render: h.render })).toBe(
            1,
        );
        expect(h.calls).toHaveLength(0);
    });
});

it('0544: a daily H3 render records the ordered input image hashes and the actual output digest', async () => {
    const run = makeFixtureRun({ withCards: true });
    await Bun.write(join(run.workDir, '23-cover/review/inventory.json'), '{}');
    const { argv } = argvFor(fixtureRequest(run));
    const h = harness();
    expect(await main(argv, { runProcess: h.runProcess, render: h.render })).toBe(0);
    const receipt = await Bun.file(join(run.workDir, '32-video', `${run.runDate}_video.mp4.artwork.json`)).json();
    expect(receipt).toEqual({
        version: 1,
        videoSha256: Bun.SHA256.hash('MP4DATA', 'hex'),
        images: [run.coverPath, run.cardPath].map((path) => ({ path, sha256: Bun.SHA256.hash('PNG', 'hex') })),
    });
});
