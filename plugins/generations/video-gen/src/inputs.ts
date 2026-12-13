import { dirname, isAbsolute, join, resolve } from 'node:path';
import type { VideoRenderProvider, VideoVisualMode } from '@gobing-ai/kk-core';
import type { FileSystem } from '@gobing-ai/ts-runtime';
import { nodeFileSystem } from './fs';
import type { HookWindow, PresenterWindow } from './layout';
import type {
    ColabRequest,
    ExplicitVideoRequest,
    VideoGenRequest,
    VideoGenRequestInput,
    VideoPresentation,
} from './request';

/**
 * Input resolution for one render: the daily work-dir artifacts or a standalone brief, both
 * normalized into the single {@link RenderInput} the renderer consumes (D91 R1).
 *
 * WHY one shape: the daily path already had nine steps reading its own fields; giving the standalone
 * path a second set would fork every one of them. The adapter is the only place that knows which
 * request shape arrived, so every downstream step is shared (R1/R2).
 *
 * All IO goes through the ts-runtime FileSystem seam, which is also the tests' injection point.
 */

/** Directory the daily path writes every artifact into, relative to the daily run's work dir. */
export const OUTPUT_DIR_NAME = '32-video';

/** One curated plan item; `lead` is the fact sentence the teaser hook is cut from. */
export interface ScriptPlanItem {
    id: string;
    lead: string;
    insight?: string;
}

/** The subset of the curated script plan this plugin needs. */
export interface ScriptPlan {
    items: ScriptPlanItem[];
    headline?: string;
    tags: string[];
}

/** Everything one run renders from. */
export interface VideoInputs {
    audioPath: string;
    planPath: string;
    plan: ScriptPlan;
    coverPath: string;
    cardPaths: string[];
}

/** Where this run's artifacts land; daily keeps the run-date names, standalone uses the brief's own. */
export interface RenderArtifacts {
    hookPath: string;
    wordsPath: string;
    videoPath: string;
    publicDir: string;
}

/**
 * The normalized render input — the one shape every later step consumes, whichever request arrived.
 */
export interface RenderInput {
    inputKind: 'daily' | 'explicit';
    /** Absolute audio the teaser is cut from. */
    audioPath: string;
    /** Absolute stills in play order; the first one is the Content cover when there is one. */
    imagePaths: string[];
    imageCues?: string[];
    /** The Content cover; absent for an avatar reel rendered from a portrait alone. */
    coverPath?: string;
    title: string;
    body: string;
    tags: string[];
    outputDir: string;
    /** The daily run dir (ledger anchor) or the standalone output dir's parent. */
    ledgerWorkDir: string;
    visualMode: VideoVisualMode;
    provider?: VideoRenderProvider;
    colab?: ColabRequest;
    hostPortraitPath?: string;
    /** Standalone only: reel length when the brief names no window. */
    durationTargetSec?: number;
    hook?: HookWindow;
    /** Standalone `hybrid-pip` only: the bubble's windows on the video clock (0529). */
    presenterWindows?: PresenterWindow[];
    /** Operator tracking-ledger id, copied into the Content metadata and the timing records (0531). */
    clipId?: string;
    presentation: VideoPresentation;
    /** `false` makes a standalone editorial GPU failure fail the run instead of falling back. */
    allowEditorialFallback: boolean;
    /** Basename base for intermediate provider outputs (`<runDate>` daily, `standalone` otherwise). */
    providerNameBase: string;
    artifacts: RenderArtifacts;
}

function asRecord(value: unknown): Record<string, unknown> | null {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : null;
}

function metadataOf(value: unknown): Record<string, unknown> | null {
    return asRecord(asRecord(value)?.metadata);
}

function nonEmptyString(value: unknown): string | undefined {
    return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

function resolveFrom(workDir: string, path: string): string {
    return isAbsolute(path) ? path : resolve(workDir, path);
}

async function exists(fs: FileSystem, path: string): Promise<boolean> {
    return (await fs.exists(path)) === true;
}

async function readJson(fs: FileSystem, path: string): Promise<unknown> {
    return JSON.parse(await fs.readFile(path)) as unknown;
}

async function readPlan(fs: FileSystem, planPath: string): Promise<ScriptPlan> {
    if (!(await exists(fs, planPath))) {
        throw new Error(`video-gen: curated script plan not found at ${planPath} (run the script stage first)`);
    }
    const raw = asRecord(await readJson(fs, planPath));
    const items = Array.isArray(raw?.items) ? raw.items : [];
    const parsed: ScriptPlanItem[] = [];
    for (const entry of items) {
        const item = asRecord(entry);
        const id = nonEmptyString(item?.id);
        const lead = nonEmptyString(item?.lead);
        if (!id || !lead) continue;
        const insight = nonEmptyString(item?.insight);
        parsed.push({ id, lead, ...(insight === undefined ? {} : { insight }) });
    }
    if (parsed.length === 0) {
        throw new Error(`video-gen: script plan at ${planPath} carries no usable items (id + lead)`);
    }
    const cover = asRecord(raw?.cover);
    const cards = asRecord(raw?.cards);
    const headline = nonEmptyString(cover?.headline) ?? nonEmptyString(cards?.title) ?? parsed[0]?.lead;
    const tags = Array.isArray(raw?.tags)
        ? raw.tags.filter((tag): tag is string => nonEmptyString(tag) !== undefined)
        : [];
    return { items: parsed, ...(headline === undefined ? {} : { headline }), tags };
}

async function readCardPaths(fs: FileSystem, cardsPath: string): Promise<string[]> {
    if (!(await exists(fs, cardsPath))) return [];
    const images = metadataOf(await readJson(fs, cardsPath))?.images;
    if (!Array.isArray(images)) return [];
    const paths: string[] = [];
    for (const entry of images) {
        const path = nonEmptyString(asRecord(entry)?.path);
        if (path !== undefined) paths.push(path);
    }
    return paths;
}

/**
 * Resolve every input for `runDate` from `workDir`, failing closed when the episode audio or the
 * cover is missing — before anything expensive is spawned (R6).
 */
export async function resolveVideoInputs(
    workDir: string,
    runDate: string,
    fs: FileSystem = nodeFileSystem,
): Promise<VideoInputs> {
    const prepPath = join(workDir, '31-publish', `${runDate}_13_publish-prep_content.json`);
    const voicePath = join(workDir, '30-audio', `${runDate}_11_generate_content.json`);
    const prepAudio = (await exists(fs, prepPath))
        ? nonEmptyString(metadataOf(await readJson(fs, prepPath))?.audioFile)
        : undefined;
    const voice = (await exists(fs, voicePath)) ? metadataOf(await readJson(fs, voicePath)) : null;
    const voiceAudio = nonEmptyString(voice?.mp3Path) ?? nonEmptyString(voice?.audioPath);
    const audioRaw = prepAudio ?? voiceAudio;
    if (audioRaw === undefined) {
        throw new Error(
            `video-gen: no episode audio recorded in ${prepPath} (metadata.audioFile) or ${voicePath} (metadata.mp3Path/audioPath)`,
        );
    }
    const audioPath = resolveFrom(workDir, audioRaw);
    try {
        const audio = await fs.stat(audioPath);
        if (
            audio === null ||
            !audio.isFile() ||
            (await Bun.file(audioPath).slice(0, 1).arrayBuffer()).byteLength === 0
        ) {
            throw new Error('no readable audio bytes');
        }
    } catch {
        throw new Error(`video-gen: episode audio ${audioPath} is missing or unreadable`);
    }

    const coverPath = join(workDir, '23-cover', `${runDate}_07_cover_cover.png`);
    if (!(await exists(fs, coverPath))) {
        throw new Error(`video-gen: cover artwork not found at ${coverPath} (run the cover stage first)`);
    }

    const planPath = join(workDir, '24-script', `${runDate}_08_script-write_plan.json`);
    const plan = await readPlan(fs, planPath);
    const candidates = await readCardPaths(fs, join(workDir, '25-xhs', 'content.json'));
    const cardPaths: string[] = [];
    for (const candidate of candidates) {
        const resolved = resolveFrom(workDir, candidate);
        if (await exists(fs, resolved)) cardPaths.push(resolved);
    }

    return { audioPath, planPath, plan, coverPath, cardPaths };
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

/**
 * Daily adapter (R2): resolve the work-dir artifacts and map them onto {@link RenderInput}, keeping
 * the run-date artifact names, the derived title/tags and the shipped kinetic presentation.
 */
async function resolveDailyRenderInput(request: VideoGenRequest, fs: FileSystem): Promise<RenderInput> {
    const inputs = await resolveVideoInputs(request.workDir, request.runDate, fs);
    if (request.hostPortraitPath !== undefined) {
        await assertReadableFile(fs, request.hostPortraitPath, 'host portrait');
    }
    const outputDir = join(request.workDir, OUTPUT_DIR_NAME);
    return {
        inputKind: 'daily',
        audioPath: inputs.audioPath,
        imagePaths: [inputs.coverPath, ...inputs.cardPaths],
        coverPath: inputs.coverPath,
        title: inputs.plan.headline ?? inputs.plan.items[0]?.lead ?? request.runDate,
        body: inputs.plan.items.map((item) => item.lead).join('\n\n'),
        tags: inputs.plan.tags,
        outputDir,
        ledgerWorkDir: request.workDir,
        visualMode: request.visualMode,
        ...(request.provider === undefined ? {} : { provider: request.provider }),
        ...(request.colab === undefined ? {} : { colab: request.colab }),
        ...(request.hostPortraitPath === undefined ? {} : { hostPortraitPath: request.hostPortraitPath }),
        ...(request.hook === undefined ? {} : { hook: request.hook }),
        presentation: { captionStyle: 'kinetic' },
        // The daily cron must always get a video, so its Wan2.1 failures keep falling back.
        allowEditorialFallback: true,
        providerNameBase: request.runDate,
        artifacts: {
            hookPath: join(outputDir, `${request.runDate}_hook.wav`),
            wordsPath: join(outputDir, `${request.runDate}_words.json`),
            videoPath: join(outputDir, `${request.runDate}_video.mp4`),
            publicDir: join(outputDir, 'public'),
        },
    };
}

/**
 * Standalone adapter (R1): validate the brief's own media before any spawn, then map it onto
 * {@link RenderInput} with the brief's artifact names (`hook.wav`, `words.json`, `video.mp4`).
 */
async function resolveExplicitRenderInput(request: ExplicitVideoRequest, fs: FileSystem): Promise<RenderInput> {
    await assertReadableFile(fs, request.audioPath, 'standalone audio');
    for (const [position, imagePath] of request.imagePaths.entries()) {
        await assertReadableFile(fs, imagePath, `standalone image ${position + 1}`);
    }
    if (request.hostPortraitPath !== undefined) {
        await assertReadableFile(fs, request.hostPortraitPath, 'host portrait');
    }
    const [coverPath] = request.imagePaths;
    return {
        inputKind: 'explicit',
        audioPath: request.audioPath,
        imagePaths: request.imagePaths,
        ...(request.imageCues === undefined ? {} : { imageCues: request.imageCues }),
        ...(coverPath === undefined ? {} : { coverPath }),
        title: request.title,
        body: request.description ?? request.title,
        tags: [],
        outputDir: request.outputDir,
        ledgerWorkDir: dirname(request.outputDir),
        visualMode: request.visualMode,
        ...(request.provider === undefined ? {} : { provider: request.provider }),
        ...(request.colab === undefined ? {} : { colab: request.colab }),
        ...(request.hostPortraitPath === undefined ? {} : { hostPortraitPath: request.hostPortraitPath }),
        durationTargetSec: request.durationTargetSec,
        ...(request.hook === undefined ? {} : { hook: request.hook }),
        ...(request.presenterWindows === undefined ? {} : { presenterWindows: request.presenterWindows }),
        ...(request.clipId === undefined ? {} : { clipId: request.clipId }),
        presentation: request.presentation,
        allowEditorialFallback: request.allowEditorialFallback === true,
        providerNameBase: 'standalone',
        artifacts: {
            hookPath: join(request.outputDir, 'hook.wav'),
            wordsPath: join(request.outputDir, 'words.json'),
            videoPath: join(request.outputDir, 'video.mp4'),
            publicDir: join(request.outputDir, 'public'),
        },
    };
}

/** Normalize either parsed request shape into the one {@link RenderInput}. */
export async function resolveRenderInput(
    input: VideoGenRequestInput,
    fs: FileSystem = nodeFileSystem,
): Promise<RenderInput> {
    return input.inputKind === 'explicit'
        ? resolveExplicitRenderInput(input.request, fs)
        : resolveDailyRenderInput(input.request, fs);
}
