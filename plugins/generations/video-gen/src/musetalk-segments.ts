import type { FileSystem } from '@gobing-ai/ts-runtime';
import type { HookWindow } from './layout';
import type { RunProcess } from './process';

/**
 * Multi-segment MuseTalk planning and stitching (D94 R4, task 0549).
 *
 * A full-screen avatar short longer than 18 s cannot fit one T4 job, so its audio is cut at
 * sentence/silence boundaries into <=15 s segments, rendered in one Colab session and stitched back
 * with a five-frame dissolve at each cumulative cut time. Everything here is pure argv/math except
 * the two ffmpeg calls (silence detection and the stitch), which take the injected runner.
 */

/** Audio longer than this batches; 18 s itself stays a single pass (AC4). */
export const MUSETALK_BATCH_THRESHOLD_SEC = 18;
/** Longest segment one MuseTalk T4 job may receive. */
export const MUSETALK_MAX_CHUNK_SEC = 15;
/** Cross-dissolve length between joined presenter clips, in composition frames. */
export const MUSETALK_XFADE_FRAMES = 5;
/** Suffix of the WAV-adjacent sidecar the `synth` stage writes. */
export const MUSETALK_CUTS_SUFFIX = '.cuts.json';
export const MUSETALK_SILENCE_NOISE = '-30dB';
export const MUSETALK_SILENCE_MIN_SEC = 0.3;
const SMOKE_TIMEOUT_MS = 900_000;

/** The sidecar `daily-short-cli synth` writes beside the synthesized WAV. */
export interface CutsSidecar {
    version: 1;
    wavSha256: string;
    durationSec: number;
    /** Candidate cut points in the WAV's own clock (seconds), ascending. */
    cuts: number[];
}

/** Sidecar path for one WAV (`<wav>.cuts.json`). */
export function cutsSidecarPath(wavPath: string): string {
    return `${wavPath}${MUSETALK_CUTS_SUFFIX}`;
}

/**
 * Parse a cuts sidecar and return its cuts only when it belongs to this exact WAV digest. A missing,
 * malformed or mismatched sidecar returns `null` so the planner falls back to silence detection.
 */
export function parseCutsSidecar(rawText: string, wavSha256: string): number[] | null {
    let parsed: unknown;
    try {
        parsed = JSON.parse(rawText) as unknown;
    } catch {
        return null;
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const record = parsed as Record<string, unknown>;
    if (record.version !== 1 || record.wavSha256 !== wavSha256 || !Array.isArray(record.cuts)) return null;
    const cuts = record.cuts.filter((cut): cut is number => typeof cut === 'number' && Number.isFinite(cut));
    if (cuts.length !== record.cuts.length) return null;
    for (let index = 1; index < cuts.length; index += 1) {
        if ((cuts[index] as number) <= (cuts[index - 1] as number)) return null;
    }
    return cuts;
}

/**
 * Partition one audio span into `<= MUSETALK_MAX_CHUNK_SEC` windows: from each position take the
 * latest available cut no more than 15 s ahead, so segments stay as long as the sentence breaks
 * allow. A span with no cut inside its first 15 s is unsplittable and refused before allocation.
 */
export function planMusetalkChunkWindows(durationSec: number, cuts: readonly number[]): HookWindow[] {
    if (!(durationSec > 0) || !Number.isFinite(durationSec)) {
        throw new Error(`video-gen: MuseTalk span must have a positive duration (got ${durationSec})`);
    }
    const usable = [...new Set(cuts.filter((cut) => Number.isFinite(cut) && cut > 0 && cut < durationSec))].sort(
        (a, b) => a - b,
    );
    const windows: HookWindow[] = [];
    let startSec = 0;
    while (durationSec - startSec > MUSETALK_MAX_CHUNK_SEC + 1e-9) {
        const limit = startSec + MUSETALK_MAX_CHUNK_SEC + 1e-9;
        const candidate = [...usable].reverse().find((cut) => cut > startSec + 1e-9 && cut <= limit);
        if (candidate === undefined) {
            throw new Error(
                `video-gen: MuseTalk span ${startSec.toFixed(1)}s–${durationSec.toFixed(1)}s has no cut within ${MUSETALK_MAX_CHUNK_SEC}s; the clip cannot be batched into <=${MUSETALK_MAX_CHUNK_SEC}s segments`,
            );
        }
        windows.push({ startSec, endSec: candidate });
        startSec = candidate;
    }
    windows.push({ startSec, endSec: durationSec });
    return windows;
}

/** `ffmpeg` argv that prints `silence_start`/`silence_end` lines on stderr for a local audio file. */
export function buildSilenceDetectArgv(audioPath: string): string[] {
    return [
        'ffmpeg',
        '-nostdin',
        '-hide_banner',
        '-i',
        audioPath,
        '-af',
        `silencedetect=noise=${MUSETALK_SILENCE_NOISE}:d=${MUSETALK_SILENCE_MIN_SEC}`,
        '-f',
        'null',
        '-',
    ];
}

/** Midpoint of every complete silence interval ffmpeg reported, ascending. */
export function parseSilenceCuts(stderr: string): number[] {
    const cuts: number[] = [];
    let start: number | undefined;
    for (const line of stderr.split('\n')) {
        const startMatch = /silence_start:\s*(-?[\d.]+)/.exec(line);
        if (startMatch !== null) {
            const value = Number.parseFloat(startMatch[1] as string);
            start = Number.isFinite(value) && value >= 0 ? value : undefined;
            continue;
        }
        const endMatch = /silence_end:\s*(-?[\d.]+)/.exec(line);
        if (endMatch !== null && start !== undefined) {
            const end = Number.parseFloat(endMatch[1] as string);
            if (Number.isFinite(end) && end > start) cuts.push(Number(((start + end) / 2).toFixed(3)));
            start = undefined;
        }
    }
    return cuts;
}

/** Ask ffmpeg where the silences are in `audioPath`; empty means no usable cut was found. */
export async function detectSilenceCuts(args: { audioPath: string; runProcess: RunProcess }): Promise<number[]> {
    const result = await args.runProcess(buildSilenceDetectArgv(args.audioPath), { timeoutMs: SMOKE_TIMEOUT_MS });
    if (result.code !== 0) {
        throw new Error(
            `video-gen: silence detection failed on ${args.audioPath}: ${result.stderr.trim() || `exit ${result.code}`}`,
        );
    }
    return parseSilenceCuts(result.stderr);
}

/**
 * `ffmpeg` argv that joins ordered presenter clips with a five-frame dissolve at each cumulative cut
 * time: every clip is normalized to the composition fps, padded five tail frames for the dissolve,
 * and the joined timeline is trimmed back to the original duration. Video-only: the composition
 * plays the original hook soundtrack once.
 */
export function buildStitchArgv(args: {
    clips: readonly string[];
    cuts: readonly number[];
    durationSec: number;
    outputPath: string;
    fps: number;
}): string[] {
    const { clips, cuts, durationSec, outputPath, fps } = args;
    if (clips.length < 2) {
        throw new Error(`video-gen: stitching needs at least two clips (got ${clips.length})`);
    }
    if (cuts.length !== clips.length - 1) {
        throw new Error(`video-gen: stitching needs one cut per join (clips: ${clips.length}, cuts: ${cuts.length})`);
    }
    for (let index = 0; index < cuts.length; index += 1) {
        const cut = cuts[index] as number;
        const previous = index === 0 ? 0 : (cuts[index - 1] as number);
        if (!Number.isFinite(cut) || cut <= previous || cut >= durationSec) {
            throw new Error(`video-gen: stitch cut ${cut}s is not an ascending time inside ${durationSec}s`);
        }
    }
    const xfadeSec = MUSETALK_XFADE_FRAMES / fps;
    const filters: string[] = clips.map((_, index) => {
        const pad = index < clips.length - 1 ? `,tpad=stop_mode=clone:stop=${MUSETALK_XFADE_FRAMES}` : '';
        return `[${index}:v]fps=${fps},setsar=1,format=yuv420p${pad},setpts=PTS-STARTPTS[v${index}]`;
    });
    let previous = 'v0';
    for (const [index, cut] of cuts.entries()) {
        const label = `x${index + 1}`;
        filters.push(
            `[${previous}][v${index + 1}]xfade=transition=fade:duration=${xfadeSec.toFixed(6)}:offset=${(cut as number).toFixed(3)}[${label}]`,
        );
        previous = label;
    }
    filters.push(`[${previous}]trim=0:${durationSec.toFixed(3)},setpts=PTS-STARTPTS[outv]`);
    return [
        'ffmpeg',
        '-y',
        '-nostdin',
        '-loglevel',
        'error',
        ...clips.flatMap((clip) => ['-i', clip]),
        '-filter_complex',
        filters.join(';'),
        '-map',
        '[outv]',
        '-an',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        outputPath,
    ];
}

/** Stitch ordered presenter clips into one mp4 and prove the file landed. */
export async function stitchMusetalkClips(args: {
    clips: readonly string[];
    cuts: readonly number[];
    durationSec: number;
    outputPath: string;
    fps: number;
    runProcess: RunProcess;
    fs: FileSystem;
}): Promise<string> {
    const argv = buildStitchArgv({
        clips: args.clips,
        cuts: args.cuts,
        durationSec: args.durationSec,
        outputPath: args.outputPath,
        fps: args.fps,
    });
    const result = await args.runProcess(argv, { timeoutMs: SMOKE_TIMEOUT_MS });
    if (result.code !== 0) {
        throw new Error(
            `video-gen: ffmpeg failed to stitch MuseTalk segments: ${result.stderr.trim() || `exit ${result.code}`}`,
        );
    }
    const stat = await args.fs.stat(args.outputPath);
    if (stat === null || !stat.isFile() || stat.size <= 0) {
        throw new Error(`video-gen: stitched presenter clip ${args.outputPath} is missing or empty`);
    }
    return args.outputPath;
}
