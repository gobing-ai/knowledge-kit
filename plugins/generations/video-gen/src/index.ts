import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { type RenderProvenance, videoGenContentSchema } from '@gobing-ai/kk-core';
import type { FileSystem } from '@gobing-ai/ts-runtime';
import { echoError } from '@gobing-ai/ts-utils';
import { transcribeWords } from './captions';
import { type BudgetLock, type ColabGpu, resolveLedgerPath } from './ccu-ledger';
import {
    type ColabJob,
    type ColabJobResult,
    type ColabStageSec,
    parseMusetalkTiming,
    runColabJob,
} from './colab-runner';
import { nodeFileSystem } from './fs';
import { probeAudioDuration, sliceHookAudio } from './hook-slicer';
import { OUTPUT_DIR_NAME, type RenderInput, resolveRenderInput } from './inputs';
import {
    AVATAR_COMPOSITION_ID,
    assertPresenterWindows,
    COMPOSITION_ID,
    chunkCaptions,
    type HookWindow,
    HYBRID_PIP_COMPOSITION_ID,
    type PresenterWindow,
    resolveHookWindow,
    resolveImageCutFrames,
    resolveStandaloneWindow,
    VIDEO,
} from './layout';
import {
    cutsSidecarPath,
    detectSilenceCuts,
    MUSETALK_BATCH_THRESHOLD_SEC,
    MUSETALK_MAX_CHUNK_SEC,
    parseCutsSidecar,
    planMusetalkChunkWindows,
    stitchMusetalkClips,
} from './musetalk-segments';
import { type RunProcess, runtimeRunProcess } from './process';
import { buildAvatarProps, buildEditorialProps, buildHybridPipProps } from './props';
import { type RenderVideo, renderReel, stageAssets, stageAudio } from './render';
import { parseVideoGenRequestInput } from './request';
import {
    assertMusetalkBudget,
    estimateMusetalkJobSec,
    MUSETALK_BUDGET_RATIO,
    MUSETALK_DEFAULT_GPU,
    MUSETALK_DEFAULT_TIMEOUT_MS,
    prepareVisualLayer,
    resolveAvatarProvider,
} from './visual-provider';

export { OUTPUT_DIR_NAME };

/** Injected dependencies: the process seam, the filesystem seam and the Remotion renderer. */
export interface VideoGenDeps {
    runProcess: RunProcess;
    render: RenderVideo;
    fs: FileSystem;
    /** Clock for the CCU ledger's rolling window and job durations (tests pin it). */
    now: () => number;
    /** Admission claim seam; production uses `kk lock` against the works-root store. */
    budgetLock?: BudgetLock;
}

const DEFAULT_PLUGIN_ROOT = fileURLToPath(new URL('..', import.meta.url));

function resolveOutputOutPath(values: { out?: string | undefined }): string {
    if (values.out === undefined || values.out === '') {
        throw new Error('video-gen: missing --out <content.json>');
    }
    return values.out;
}

// Bind the pixels before rendering. An old MP4 next to a newly approved cover is not proof of its inputs.
async function snapshotArtwork(input: RenderInput) {
    const images = [];
    for (const path of input.imagePaths)
        images.push({ path: resolve(path), sha256: Bun.SHA256.hash(await Bun.file(path).bytes(), 'hex') });
    return images;
}

/** Write the video Content (shared by the daily and standalone paths). */
async function emitContent(args: {
    fs: FileSystem;
    outPath: string;
    input: RenderInput;
    artwork: Awaited<ReturnType<typeof snapshotArtwork>> | undefined;
    durationSec: number;
    providerId: string;
    renderProvenance?: RenderProvenance;
    fallbackUsed?: boolean;
    warnings?: string[];
    syntheticPresenter?: boolean;
    /** 0531 R5: per-presenter-job totals, so the pilot can compare estimate against reality. */
    presenterTiming?: PresenterTimingEntry[];
}): Promise<number> {
    const content = videoGenContentSchema.parse({
        title: args.input.title,
        body: args.input.body,
        format: 'video',
        metadata: {
            generator: 'kk:video-gen',
            videoPath: args.input.artifacts.videoPath,
            ...(args.input.coverPath === undefined ? {} : { coverPath: args.input.coverPath }),
            width: VIDEO.width,
            height: VIDEO.height,
            fps: VIDEO.fps,
            durationSec: args.durationSec,
            visualMode: args.input.visualMode,
            renderProvider: args.providerId,
            ...(args.renderProvenance === undefined ? {} : { renderProvenance: args.renderProvenance }),
            ...(args.fallbackUsed === true ? { fallbackUsed: true } : {}),
            ...(args.warnings === undefined || args.warnings.length === 0 ? {} : { warnings: args.warnings }),
            // Captions ship under every layout, including `captionStyle: off`.
            captionsPath: args.input.artifacts.wordsPath,
            ...(args.syntheticPresenter === true ? { syntheticPresenter: true } : {}),
            ...(args.input.clipId === undefined ? {} : { clipId: args.input.clipId }),
            ...(args.presenterTiming === undefined || args.presenterTiming.length === 0
                ? {}
                : {
                      presenterTiming: args.presenterTiming.map((entry) => ({
                          window: entry.window,
                          totalSec: entry.totalSec,
                          estimateSec: entry.estimateSec,
                      })),
                  }),
            ...(args.input.tags.length > 0 ? { tags: args.input.tags } : {}),
        },
    });
    if (args.artwork) {
        if (JSON.stringify(await snapshotArtwork(args.input)) !== JSON.stringify(args.artwork))
            throw new Error('video-gen: artwork changed during rendering');
        const videoPath = args.input.artifacts.videoPath;
        const videoSha256 = Bun.SHA256.hash(await Bun.file(videoPath).bytes(), 'hex');
        await args.fs.writeFile(
            `${videoPath}.artwork.json`,
            JSON.stringify({ version: 1, videoSha256, images: args.artwork }),
        );
    }
    await args.fs.ensureDir(dirname(args.outPath));
    await args.fs.writeFile(args.outPath, `${JSON.stringify(content, null, 4)}\n`);
    return 0;
}

/** One presenter job's timing, as written to `presenter-timing.jsonl` and the Content (0531). */
export interface PresenterTimingEntry {
    /** 1-based presenter window; 0 for the legacy single clip. */
    window: number;
    startSec: number;
    endSec: number;
    /** Audio seconds the job was given. */
    audioSec: number;
    /** 0530's pre-flight estimate for those audio seconds (null when the provider has no model). */
    estimateSec: number | null;
    /** The ledger's own total for the job. */
    totalSec: number;
    stageSec: Partial<ColabStageSec>;
    bootstrapSec: number | null;
    inferenceSec: number | null;
}

/**
 * 0531 R4: append one JSON line per presenter job to `<outputDir>/presenter-timing.jsonl`. A run
 * artifact beside `video.mp4`, never inside the daily `<date>_*` names; a failed job still records
 * what was measured, which is what makes an over-budget window diagnosable.
 */
async function appendPresenterTiming(args: {
    fs: FileSystem;
    outputDir: string;
    clipId: string | undefined;
    entry: PresenterTimingEntry;
}): Promise<void> {
    const path = join(args.outputDir, 'presenter-timing.jsonl');
    const line = JSON.stringify({ ...args.entry, clipId: args.clipId ?? null });
    await args.fs.ensureDir(args.outputDir);
    await args.fs.appendFile(path, `${line}\n`);
}

/**
 * 0530 R2: refuse a MuseTalk job that cannot fit its timeout, before ffmpeg or a GPU session. The
 * guard covers every presenter window and the single clip an avatar (or no-window PiP) brief renders.
 * A non-T4 card is not judged by the T4 cost model, and an EchoMimic job is not modelled at all.
 */
function assertAvatarBudget(input: RenderInput, videoDurationSec: number, batched = false): void {
    if (input.visualMode === 'editorial') return;
    if ((input.provider ?? 'musetalk') !== 'musetalk') return;
    // A batched full-screen avatar budgets each <=15s segment instead of the whole span (0549 R4).
    if (batched) return;
    const gpu = input.colab?.gpu ?? MUSETALK_DEFAULT_GPU;
    const timeoutMs = input.colab?.timeoutMs ?? MUSETALK_DEFAULT_TIMEOUT_MS;
    const windows = input.presenterWindows;
    if (windows === undefined || windows.length === 0) {
        assertMusetalkBudget({ label: 'single clip', audioSec: videoDurationSec, gpu, timeoutMs });
        return;
    }
    for (const [index, window] of windows.entries()) {
        assertMusetalkBudget({
            label: `presenter window ${index + 1} (${window.startSec}s–${window.endSec}s)`,
            audioSec: window.endSec - window.startSec,
            gpu,
            timeoutMs,
        });
    }
}

/**
 * 0549 R4: refuse a batched MuseTalk avatar that cannot fit its session timeout before any spend.
 * Each chunk is judged by the T4 cost model, and the sum must stay inside 90% of the session.
 */
function assertAvatarBatchBudget(args: { chunks: readonly HookWindow[]; gpu: ColabGpu; timeoutMs: number }): void {
    for (const [index, chunk] of args.chunks.entries()) {
        assertMusetalkBudget({
            label: `avatar segment ${index + 1}/${args.chunks.length} (${chunk.startSec.toFixed(1)}s–${chunk.endSec.toFixed(1)}s)`,
            audioSec: chunk.endSec - chunk.startSec,
            gpu: args.gpu,
            timeoutMs: args.timeoutMs,
        });
    }
    if (args.gpu !== 'T4') return;
    const total = args.chunks.reduce((sum, chunk) => sum + estimateMusetalkJobSec(chunk.endSec - chunk.startSec), 0);
    const limit = (args.timeoutMs / 1000) * MUSETALK_BUDGET_RATIO;
    if (total > limit) {
        const neededMs = Math.ceil(total / MUSETALK_BUDGET_RATIO) * 1000;
        throw new Error(
            `video-gen: batched MuseTalk avatar (${args.chunks.length} segments) is estimated at ${total.toFixed(0)}s on a T4, over the ${limit.toFixed(0)}s budget of the ${args.timeoutMs}ms session timeout; set an explicit runtime colab.timeoutMs of at least ${neededMs} (2400000 for three 15s chunks)`,
        );
    }
}

/**
 * Plan a full-screen MuseTalk avatar longer than 18s into <=15s segments on the hook clock (0549 R4).
 * Returns `undefined` for every other brief (PiP windows, EchoMimic, editorial, <=18s single pass), so
 * the existing single-clip path is untouched. Cuts come from a digest-matching WAV-adjacent sidecar
 * rebased to the hook, else from ffmpeg silence detection; an unsplittable span refuses here.
 */
async function planFullScreenMusetalkBatch(args: {
    input: RenderInput;
    window: HookWindow & { durationSec: number };
    portraitPath: string | undefined;
    runProcess: RunProcess;
    fs: FileSystem;
}): Promise<HookWindow[] | undefined> {
    const { input, window, portraitPath } = args;
    if (portraitPath === undefined) return undefined;
    if (input.visualMode !== 'avatar') return undefined;
    if ((input.provider ?? 'musetalk') !== 'musetalk') return undefined;
    if ((input.presenterWindows ?? []).length > 0) return undefined;
    if (window.durationSec <= MUSETALK_BATCH_THRESHOLD_SEC) return undefined;
    const digest = Bun.SHA256.hash(await Bun.file(input.audioPath).bytes(), 'hex');
    let sourceCuts: number[] | undefined;
    const sidecarPath = cutsSidecarPath(input.audioPath);
    if (await args.fs.exists(sidecarPath)) {
        sourceCuts = parseCutsSidecar(await args.fs.readFile(sidecarPath), digest) ?? undefined;
    }
    const rebase = (cuts: number[]) =>
        cuts
            .map((cut) => Number((cut - window.startSec).toFixed(3)))
            .filter((cut) => cut > 0 && cut < window.durationSec);
    const hookCuts = rebase(sourceCuts ?? []);
    // A valid sidecar can contain a single long sentence or no cuts inside this hook.
    const ends = [...hookCuts, window.durationSec];
    if (ends.some((end, i) => end - (hookCuts[i - 1] ?? 0) > MUSETALK_MAX_CHUNK_SEC)) {
        hookCuts.push(...rebase(await detectSilenceCuts({ audioPath: input.audioPath, runProcess: args.runProcess })));
    }
    const chunks = planMusetalkChunkWindows(window.durationSec, hookCuts);
    assertAvatarBatchBudget({
        chunks,
        gpu: input.colab?.gpu ?? MUSETALK_DEFAULT_GPU,
        timeoutMs: input.colab?.timeoutMs ?? MUSETALK_DEFAULT_TIMEOUT_MS,
    });
    return chunks;
}

/**
 * 0530 R1: cut each presenter window out of the already-sliced hook audio (video clock), without the
 * teaser fades. An empty window list is the legacy single-clip path: no slice, the hook audio is the
 * job input.
 */
async function slicePresenterWindows(args: {
    windows: readonly PresenterWindow[];
    hookPath: string;
    outputDir: string;
    runProcess: RunProcess;
}): Promise<string[]> {
    const audios: string[] = [];
    for (const [index, window] of args.windows.entries()) {
        const outputPath = join(args.outputDir, `presenter-audio-${index + 1}.wav`);
        await sliceHookAudio({
            audioPath: args.hookPath,
            outputPath,
            window,
            runProcess: args.runProcess,
            fades: false,
        });
        audios.push(outputPath);
    }
    return audios;
}

/**
 * The teaser window for this run: a standalone brief obeys its own duration target and source
 * bounds, while the daily path keeps the 45–60s cadence in `resolveHookWindow` (D91 R2).
 */
function resolveWindow(input: RenderInput, sourceDurationSec: number) {
    if (input.inputKind === 'daily') return resolveHookWindow(input.hook, sourceDurationSec);
    const durationTargetSec = input.durationTargetSec;
    if (durationTargetSec === undefined) {
        throw new Error('video-gen: standalone brief is missing durationTargetSec');
    }
    return resolveStandaloneWindow({
        hook: input.hook,
        durationTargetSec,
        sourceDurationSec,
    });
}

/**
 * `kk executor run video-gen --in <request.json> --out <content.json>`: render a 9:16 short from
 * either a completed daily AI news run or a standalone brief, and emit `videoGenContentSchema`
 * Content.
 *
 * Order is the fail-closed contract: request → normalized inputs → teaser window → artifact dir.
 * Nothing is spawned (no ffprobe/ffmpeg/uv/Chromium) until every input that can be checked without
 * a render has been checked.
 */
export async function main(argv: string[] = process.argv.slice(2), deps?: Partial<VideoGenDeps>): Promise<number> {
    const { values } = parseArgs({ args: argv, options: { in: { type: 'string' }, out: { type: 'string' } } });
    const runProcess = deps?.runProcess ?? runtimeRunProcess;
    const fs = deps?.fs ?? nodeFileSystem;
    const pluginRoot = DEFAULT_PLUGIN_ROOT;

    try {
        if (values.in === undefined || values.in === '') {
            throw new Error('video-gen: missing --in <request.json>');
        }
        const outPath = resolveOutputOutPath(values);
        // A standalone brief's relative paths resolve from the request file's own directory.
        const requestInput = parseVideoGenRequestInput(
            JSON.parse(await fs.readFile(values.in)) as unknown,
            dirname(values.in),
        );
        const input = await resolveRenderInput(requestInput, fs);
        const localArtwork =
            input.inputKind === 'daily' &&
            ((await fs.exists(join(input.ledgerWorkDir, '23-cover/review/inventory.json'))) ||
                (await fs.exists(join(input.ledgerWorkDir, '25-xhs/review/inventory.json'))));
        const artwork = localArtwork ? await snapshotArtwork(input) : undefined;
        const portraitPath = input.visualMode === 'editorial' ? undefined : input.hostPortraitPath;

        const audioDurationSec = await probeAudioDuration(input.audioPath, runProcess);
        const window = resolveWindow(input, audioDurationSec);
        // 0529 R2: the video length is known only now, and it is what bounds every presenter window.
        assertPresenterWindows(input.presenterWindows ?? [], window.durationSec);
        // 0549 R4: plan a long full-screen MuseTalk avatar into <=15s segments on the hook clock
        // before the single-clip budget guard, so an 18–45s short is admitted per segment.
        const batchWindows = await planFullScreenMusetalkBatch({ input, window, portraitPath, runProcess, fs });
        // 0530 R2: a MuseTalk job that cannot fit the job timeout is refused before any GPU spend —
        // every presenter window, plus the single clip of an avatar or no-window PiP brief.
        assertAvatarBudget(input, window.durationSec, batchWindows !== undefined);

        const { artifacts } = input;
        await fs.ensureDir(artifacts.publicDir);
        await sliceHookAudio({
            audioPath: input.audioPath,
            outputPath: artifacts.hookPath,
            window,
            runProcess,
        });
        const { words, waveform } = await transcribeWords({
            pluginRoot,
            audioPath: artifacts.hookPath,
            outputPath: artifacts.wordsPath,
            runProcess,
        });
        const captions = chunkCaptions(words);
        const imageCutFrames =
            input.imageCues === undefined
                ? undefined
                : resolveImageCutFrames(input.imageCues, words, Math.round(window.durationSec * VIDEO.fps), VIDEO.fps);

        // Loaded after the fail-closed checks: a rejected request never pays the Remotion import.
        const render = deps?.render ?? (await import('./remotion/engine')).remotionRender;
        const colabDeps = {
            runProcess,
            fs,
            // `KK_WORKS_DIR` is planted by the kk invocation boundary as an absolute path, so the
            // daily and standalone paths share one ledger; a direct caller keeps the legacy
            // `<workDir>/..` fallback (D91 R8).
            ledgerPath: resolveLedgerPath(input.ledgerWorkDir, process.env),
            outputDir: input.outputDir,
            maxMonthlyCcu: input.colab?.maxMonthlyCcu,
            now: deps?.now,
            ...(deps?.budgetLock === undefined ? {} : { budgetLock: deps.budgetLock }),
            ...(input.colab?.cacheDir === undefined ? {} : { cacheDir: input.colab.cacheDir }),
            // Managed external job (0464 R2): the supervisor plants this so every session row it
            // creates is attributable. A direct `kk executor run` has none and records a null job id.
            ...(process.env.KK_EXTERNAL_JOB_ID === undefined || process.env.KK_EXTERNAL_JOB_ID === ''
                ? {}
                : { jobId: process.env.KK_EXTERNAL_JOB_ID }),
        };
        const runJob = (job: ColabJob) => runColabJob(job, colabDeps);

        if (portraitPath !== undefined) {
            // 0452: avatar modes have NO fallback — a missing presenter is a broken video, so a
            // failure exits nonzero (the daily node's `onError: continue` keeps the episode alive).
            const providerId = input.provider ?? 'musetalk';
            const avatarFor = (
                audioPaths: string[],
                extra: { outputName?: string; logSuffix?: string; onJobResult?: (result: ColabJobResult) => void },
            ) =>
                resolveAvatarProvider(providerId, {
                    runJob,
                    outputDir: input.outputDir,
                    runDate: input.providerNameBase,
                    script: join(
                        pluginRoot,
                        'python',
                        providerId === 'echomimic-v2' ? 'colab_echomimic_v2.py' : 'colab_musetalk.py',
                    ),
                    remoteDir: '/content/kk-video',
                    portraitPath,
                    audioPath: audioPaths[0] as string,
                    audioPaths,
                    exists: async (path: string) => (await fs.exists(path)) === true,
                    ...(input.colab?.gpu === undefined ? {} : { gpu: input.colab.gpu }),
                    ...(input.colab?.timeoutMs === undefined ? {} : { timeoutMs: input.colab.timeoutMs }),
                    ...extra,
                    env: { KK_COLAB_CACHE_DIR: input.colab?.cacheDir ?? '/content/drive/MyDrive/kk-video-cache' },
                });
            // 0530 R1: one job per presenter window, sequentially — the CCU lock serialises Colab jobs
            // anyway, and concurrent T4 sessions are not safe. Each window is sliced un-faded from the
            // already-cut hook audio on the video clock, so a brief `clip` offset is never applied
            // twice and no fade closes the mouth mid-sentence.
            const presenterClips: string[] = [];
            const presenterTiming: PresenterTimingEntry[] = [];
            const timingWrites: Promise<void>[] = [];
            const providedWindows = input.presenterWindows ?? [];
            /** 0531 R4/R5: one record per job, written as soon as the job settles. */
            const recordTiming = async (
                job: { window: number; startSec: number; endSec: number },
                result: ColabJobResult,
                estimateOverride?: number,
            ) => {
                const audioSec = job.endSec - job.startSec;
                const timing =
                    result.workerLog === undefined
                        ? { bootstrapSec: null, inferenceSec: null }
                        : parseMusetalkTiming(result.workerLog);
                const entry: PresenterTimingEntry = {
                    window: job.window,
                    startSec: job.startSec,
                    endSec: job.endSec,
                    audioSec: Number(audioSec.toFixed(2)),
                    estimateSec:
                        providerId === 'musetalk'
                            ? Number((estimateOverride ?? estimateMusetalkJobSec(audioSec)).toFixed(0))
                            : null,
                    totalSec: result.durationSec,
                    stageSec: result.stageSec ?? {},
                    bootstrapSec: timing.bootstrapSec,
                    inferenceSec: timing.inferenceSec,
                };
                presenterTiming.push(entry);
                await appendPresenterTiming({ fs, outputDir: input.outputDir, clipId: input.clipId, entry });
            };
            if (batchWindows !== undefined) {
                // 0549 R4: one ColabJob carries the portrait + every numbered chunk and returns the
                // ordered clips; the joined presenter is one video-only clip for the existing shell.
                const chunkAudios = await slicePresenterWindows({
                    windows: batchWindows,
                    hookPath: artifacts.hookPath,
                    outputDir: input.outputDir,
                    runProcess,
                });
                const batchJob = { window: 0, startSec: 0, endSec: window.durationSec };
                const totalEstimate = batchWindows.reduce(
                    (sum, chunk) => sum + estimateMusetalkJobSec(chunk.endSec - chunk.startSec),
                    0,
                );
                const layer = await avatarFor(chunkAudios, {
                    onJobResult: (result) => {
                        timingWrites.push(recordTiming(batchJob, result, totalEstimate));
                    },
                }).prepare({ images: [] });
                const produced = layer.kind === 'clips' ? layer.clips : [];
                if (produced.length !== batchWindows.length) {
                    throw new Error(
                        `video-gen: batched MuseTalk job produced ${produced.length}/${batchWindows.length} segment clips`,
                    );
                }
                presenterClips.push(
                    await stitchMusetalkClips({
                        clips: produced,
                        cuts: batchWindows.slice(0, -1).map((chunk) => chunk.endSec),
                        durationSec: window.durationSec,
                        outputPath: join(input.outputDir, `${input.providerNameBase}_presenter.mp4`),
                        fps: VIDEO.fps,
                        runProcess,
                        fs,
                    }),
                );
            } else {
                const windowAudios = await slicePresenterWindows({
                    windows: providedWindows,
                    hookPath: artifacts.hookPath,
                    outputDir: input.outputDir,
                    runProcess,
                });
                for (const [position, audioPath] of windowAudios.entries()) {
                    const window = providedWindows[position] as PresenterWindow;
                    const job = { window: position + 1, startSec: window.startSec, endSec: window.endSec };
                    const layer = await avatarFor([audioPath], {
                        outputName: `${input.providerNameBase}_presenter_${position + 1}.mp4`,
                        logSuffix: `-${position + 1}`,
                        onJobResult: (result) => {
                            // Fire-and-forget would lose the line on a failed job; the promise is awaited
                            // below through `timingWrites`.
                            timingWrites.push(recordTiming(job, result));
                        },
                    }).prepare({ images: [] });
                    const produced = layer.kind === 'clips' ? layer.clips : [];
                    if (produced.length !== 1) {
                        throw new Error(
                            `video-gen: presenter window ${position + 1} produced ${produced.length} clips, expected 1`,
                        );
                    }
                    presenterClips.push(...produced);
                }
            }
            if (presenterClips.length === 0) {
                const job = { window: 0, startSec: 0, endSec: window.durationSec };
                const single = await avatarFor([artifacts.hookPath], {
                    onJobResult: (result) => {
                        timingWrites.push(recordTiming(job, result));
                    },
                }).prepare({ images: [] });
                presenterClips.push(...(single.kind === 'clips' ? single.clips : []));
            }
            await Promise.allSettled(timingWrites);
            // R3: nothing reaches `public/` until every window has succeeded, so a failed window
            // leaves no partial clip for the renderer to read.
            const stagedPresenter = await stageAssets({
                images: presenterClips,
                audioPath: artifacts.hookPath,
                publicDir: artifacts.publicDir,
                fs,
            });
            // An avatar brief may carry no stills at all; the presenter clip is the whole frame.
            const stagedEditorial =
                input.imagePaths.length === 0
                    ? {
                          imageNames: [] as string[],
                          audioName: await stageAudio({
                              audioPath: artifacts.hookPath,
                              publicDir: artifacts.publicDir,
                              fs,
                          }),
                      }
                    : await stageAssets({
                          images: input.imagePaths,
                          audioPath: artifacts.hookPath,
                          publicDir: artifacts.publicDir,
                          fs,
                      });
            const shared = {
                captions,
                waveform,
                headline: input.title,
                audioName: stagedEditorial.audioName,
                durationSec: window.durationSec,
                width: VIDEO.width,
                height: VIDEO.height,
                fps: VIDEO.fps,
                presentation: input.presentation,
            };
            const isAvatar = input.visualMode === 'avatar';
            const props = isAvatar
                ? buildAvatarProps({
                      layer: { kind: 'clips', clips: stagedPresenter.imageNames },
                      ...shared,
                  })
                : buildHybridPipProps({
                      layer: { kind: 'stills', images: stagedEditorial.imageNames },
                      presenterLayer: { kind: 'clips', clips: stagedPresenter.imageNames },
                      ...(input.presenterWindows === undefined ? {} : { presenterWindows: input.presenterWindows }),
                      ...shared,
                  });
            await renderReel({
                compositionId: isAvatar ? AVATAR_COMPOSITION_ID : HYBRID_PIP_COMPOSITION_ID,
                props,
                publicDir: artifacts.publicDir,
                outputPath: artifacts.videoPath,
                entryPoint: join(pluginRoot, 'src', 'remotion', 'index.tsx'),
                render,
                fs,
            });
            return await emitContent({
                fs,
                outPath,
                input,
                artwork,
                durationSec: window.durationSec,
                providerId: input.provider ?? 'musetalk',
                syntheticPresenter: true,
                presenterTiming,
            });
        }

        const wantedProvider = input.provider ?? 'local-ken-burns';
        // Both GPU editorial providers take the same seam: a worker script, its output dir and the
        // job runner. Only the script differs (D91 R7).
        const gpuEditorial = wantedProvider === 'wan21-i2v' || wantedProvider === 'comfyui-minimax-h3';
        const prepared = await prepareVisualLayer({
            mode: input.visualMode,
            providerId: wantedProvider,
            images: input.imagePaths,
            allowFallback: input.allowEditorialFallback,
            ...(gpuEditorial
                ? {
                      wan21: {
                          runJob,
                          outputDir: input.outputDir,
                          runDate: input.providerNameBase,
                          script: join(
                              pluginRoot,
                              'python',
                              wantedProvider === 'comfyui-minimax-h3' ? 'colab_comfyui_h3.py' : 'colab_wan21_i2v.py',
                          ),
                          remoteDir: '/content/kk-video',
                          exists: async (path: string) => (await fs.exists(path)) === true,
                          ...(input.colab?.gpu === undefined ? {} : { gpu: input.colab.gpu }),
                          ...(input.colab?.timeoutMs === undefined ? {} : { timeoutMs: input.colab.timeoutMs }),
                          env: {
                              KK_COLAB_CACHE_DIR: input.colab?.cacheDir ?? '/content/drive/MyDrive/kk-video-cache',
                          },
                      },
                  }
                : {}),
        });
        const layer = prepared.layer;
        const staged = await stageAssets({
            images: layer.kind === 'stills' ? layer.images : layer.clips,
            audioPath: artifacts.hookPath,
            publicDir: artifacts.publicDir,
            fs,
        });

        const props = buildEditorialProps({
            // The shell renders the staged names, not the source paths the provider resolved.
            layer:
                layer.kind === 'stills'
                    ? { kind: 'stills', images: staged.imageNames }
                    : { kind: 'clips', clips: staged.imageNames },
            captions,
            waveform,
            headline: input.title,
            audioName: staged.audioName,
            imageCutFrames,
            durationSec: window.durationSec,
            width: VIDEO.width,
            height: VIDEO.height,
            fps: VIDEO.fps,
            presentation: input.presentation,
        });

        await renderReel({
            compositionId: COMPOSITION_ID,
            props,
            publicDir: artifacts.publicDir,
            outputPath: artifacts.videoPath,
            entryPoint: join(pluginRoot, 'src', 'remotion', 'index.tsx'),
            render,
            fs,
        });

        return await emitContent({
            fs,
            outPath,
            input,
            artwork,
            durationSec: window.durationSec,
            providerId: prepared.providerId,
            ...(layer.kind === 'clips' && layer.provenance !== undefined ? { renderProvenance: layer.provenance } : {}),
            fallbackUsed: prepared.fallbackUsed,
            warnings: prepared.warnings,
        });
    } catch (error: unknown) {
        echoError(`video-gen failed: ${error instanceof Error ? error.message : String(error)}`);
        return 1;
    }
}

if (import.meta.main) {
    process.exit(await main());
}
