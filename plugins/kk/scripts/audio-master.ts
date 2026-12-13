/**
 * One pinned delivery master for the daily audio episode (2026-12-12).
 *
 * WHY: the same show shipped CBR 64 kbps on days without an intro merge (`voice-gen/src/mp3.ts`
 * `-b:a 64k`, and `daily-stages.ts ensurePublishMp3` with the same setting) and VBR V2 on days with
 * one (`daily-intro` re-encodes the merged WAV, `-qscale:a 2`), so 29 episodes measured 64.0 / 73.0
 * / 73.9 / 100.8 / 101.6 kbps — and every one of them measured -19.4 to -20.0 LUFS with a true peak
 * of -0.76 to **+0.02 dBTP**, i.e. four times over the loudness the platform expects and at/over the
 * peak ceiling where lossy encoding clips. The bitrate was never chosen for length; it was two
 * different encoders writing the same filename.
 *
 * WHAT: one two-pass `loudnorm` (Apple Podcasts: around -16 LKFS ±1, true peak ≤ -1 dBFS, applied
 * BEFORE encoding, ITU-R BS.1770-5) followed by exactly one CBR 96 kbps mono encode — Apple's
 * recommended mono window is 96-128 kbps at 44.1/48 kHz (minimum 64), and 96k mono is the spoken-word
 * industry default. 48 kHz is kept because it is the TTS native rate: no resample, and 48 kHz sits
 * inside every published spec.
 *
 * This module is the single owner of those numbers. Nothing here reads the episode duration: length
 * is the script floor gate's job, and a content-adaptive bitrate cannot "ensure" it.
 */
import { existsSync, renameSync, rmSync } from 'node:fs';

/** The pinned delivery envelope. One place, so no encoder can drift again. */
export const MASTER_ENVELOPE = {
    channels: 1,
    sampleRate: 48_000,
    bitrateKbps: 96,
    /** Apple Podcasts' published loudness target, ITU-R BS.1770-5. */
    loudnessLufs: -16,
    /** 0.5 dB tighter than Apple's -1 ceiling: the lossy encode that follows can add a peak. */
    truePeakDbtp: -1.5,
    loudnessRangeLu: 11,
    /** ±1 dB, Apple's tolerance. */
    loudnessToleranceLu: 1,
    /** The floor this master must clear — the strictest platform (WeChat Channels wants 64). */
    minBitrateKbps: 96,
} as const;

/** The measured values the second `loudnorm` pass needs from the first. */
export interface LoudnormMeasurement {
    integratedLufs: number;
    truePeakDbtp: number;
    loudnessRangeLu: number;
    thresholdLufs: number;
    targetOffsetDb: number;
}

/** What a finished master measures, in the units the envelope is stated in. */
export interface MasterFacts {
    integratedLufs: number;
    truePeakDbtp: number;
    bitrateKbps: number;
    channels: number;
    sampleRate: number;
}

/** One tool invocation's captured result. */
export interface MasterToolOutput {
    exitCode: number;
    stdout: string;
    stderr: string;
}

/**
 * Injectable spawn seam (`argv[0]` is the binary), so tests need no ffmpeg. SYNCHRONOUS on purpose:
 * the stage bodies that own this (`daily-stages.ts`) are sync throughout and their dispatcher does
 * not await, so an async master would be dropped mid-flight.
 */
export type MasterRunner = (argv: readonly string[]) => MasterToolOutput;

const defaultRunner: MasterRunner = (argv) => {
    const [command = 'ffmpeg', ...args] = argv;
    const result = Bun.spawnSync([command, ...args], { stdout: 'pipe', stderr: 'pipe' });
    return {
        exitCode: result.exitCode ?? 1,
        stdout: result.stdout?.toString() ?? '',
        stderr: result.stderr?.toString() ?? '',
    };
};

/** The 0.1 dB formatting ffmpeg's own loudnorm output uses, so the filter string round-trips. */
const fixed = (value: number): string => value.toFixed(2);

/** Measurement pass: decode the whole file through `loudnorm` and write nothing. */
export function masterLoudnormArgs(input: string, bin = 'ffmpeg'): string[] {
    return [
        bin,
        '-hide_banner',
        '-nostats',
        '-i',
        input,
        '-af',
        `loudnorm=I=${MASTER_ENVELOPE.loudnessLufs}:TP=${MASTER_ENVELOPE.truePeakDbtp}:LRA=${MASTER_ENVELOPE.loudnessRangeLu}:print_format=json`,
        '-f',
        'null',
        '-',
    ];
}

/** Encode pass: the measured `loudnorm` values, then one CBR mono encode. */
export function masterEncodeArgs(
    input: string,
    output: string,
    measurement: LoudnormMeasurement,
    bin = 'ffmpeg',
): string[] {
    // `linear=true` applies a single gain when the peak allows it (no pumping); loudnorm falls back
    // to dynamic normalisation by itself when the gain would breach TP — which is our case, because
    // the source already peaks at the ceiling.
    const filter =
        `loudnorm=I=${MASTER_ENVELOPE.loudnessLufs}:TP=${MASTER_ENVELOPE.truePeakDbtp}:LRA=${MASTER_ENVELOPE.loudnessRangeLu}` +
        `:measured_I=${fixed(measurement.integratedLufs)}:measured_TP=${fixed(measurement.truePeakDbtp)}` +
        `:measured_LRA=${fixed(measurement.loudnessRangeLu)}:measured_thresh=${fixed(measurement.thresholdLufs)}` +
        `:offset=${fixed(measurement.targetOffsetDb)}:linear=true:print_format=summary`;
    return [
        bin,
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        input,
        '-af',
        filter,
        '-c:a',
        'libmp3lame',
        '-b:a',
        `${MASTER_ENVELOPE.bitrateKbps}k`,
        '-ar',
        String(MASTER_ENVELOPE.sampleRate),
        '-ac',
        String(MASTER_ENVELOPE.channels),
        output,
    ];
}

/** The `loudnorm` JSON block, or a thrown error naming what could not be read. */
export function masterParseLoudnorm(stderr: string): LoudnormMeasurement {
    const match = /\{[^{}]*"input_i"[^{}]*\}/s.exec(stderr);
    if (match === null) throw new Error(`loudnorm reported no measurable block: ${stderr.trim().slice(0, 200)}`);
    const raw = JSON.parse(match[0]) as Record<string, string>;
    const read = (key: string): number => {
        const value = Number(raw[key]);
        if (!Number.isFinite(value)) throw new Error(`loudnorm reported no ${key}: ${String(raw[key])}`);
        return value;
    };
    return {
        integratedLufs: read('input_i'),
        truePeakDbtp: read('input_tp'),
        loudnessRangeLu: read('input_lra'),
        thresholdLufs: read('input_thresh'),
        targetOffsetDb: Number(raw.target_offset ?? 0),
    };
}

/** Every envelope miss, each naming the measured value and the target. */
export function masterProblems(facts: MasterFacts): string[] {
    const problems: string[] = [];
    if (Math.abs(facts.integratedLufs - MASTER_ENVELOPE.loudnessLufs) > MASTER_ENVELOPE.loudnessToleranceLu)
        problems.push(
            `integrated loudness is ${facts.integratedLufs.toFixed(2)} LUFS: the master target is ${MASTER_ENVELOPE.loudnessLufs} ±${MASTER_ENVELOPE.loudnessToleranceLu} (Apple Podcasts)`,
        );
    if (facts.truePeakDbtp > -1)
        problems.push(
            `true peak is ${facts.truePeakDbtp.toFixed(2)} dBTP: the ceiling is -1 dBTP, the master targets ${MASTER_ENVELOPE.truePeakDbtp}`,
        );
    if (facts.bitrateKbps < MASTER_ENVELOPE.minBitrateKbps)
        problems.push(
            `bitrate is ${facts.bitrateKbps.toFixed(1)} kbps: the master floor is ${MASTER_ENVELOPE.minBitrateKbps} kbps CBR (Apple recommends 96-128 for mono)`,
        );
    if (facts.channels !== MASTER_ENVELOPE.channels)
        problems.push(
            `channels are ${facts.channels}: the master is mono (spoken word, half the bytes for equal fidelity)`,
        );
    if (facts.sampleRate !== MASTER_ENVELOPE.sampleRate)
        problems.push(
            `sample rate is ${facts.sampleRate} Hz: the master is ${MASTER_ENVELOPE.sampleRate} Hz (the TTS native rate, no resample)`,
        );
    return problems;
}

export type MasterOutcome = { ok: true; path: string; measurement: LoudnormMeasurement } | { ok: false; error: string };

/**
 * Measure, normalise, encode once. `input` may be the engine's WAV or an already-encoded MP3: the
 * second pass re-encodes from it, so a merged intro track and a plain episode take one path.
 */
export function writeMaster(
    input: string,
    output: string,
    options: { run?: MasterRunner; ffmpegBin?: string } = {},
): MasterOutcome {
    const run = options.run ?? defaultRunner;
    const bin = options.ffmpegBin ?? 'ffmpeg';
    try {
        const measured = run(masterLoudnormArgs(input, bin));
        if (measured.exitCode !== 0)
            return {
                ok: false,
                error: `master loudnorm pass failed on ${input} (exit ${measured.exitCode}): ${measured.stderr.trim().slice(0, 200)}`,
            };
        const measurement = masterParseLoudnorm(measured.stderr);
        const encoded = run(masterEncodeArgs(input, output, measurement, bin));
        if (encoded.exitCode !== 0)
            return {
                ok: false,
                error: `master encode failed for ${output} (exit ${encoded.exitCode}): ${encoded.stderr.trim().slice(0, 200)}`,
            };
        return { ok: true, path: output, measurement };
    } catch (error) {
        return { ok: false, error: `master encode failed: ${error instanceof Error ? error.message : String(error)}` };
    }
}

/** What one delivered file measures, read from the artifact itself (never from the intent). */
export function measureMaster(
    path: string,
    options: { run?: MasterRunner; ffprobeBin?: string; ffmpegBin?: string } = {},
): { ok: true; facts: MasterFacts } | { ok: false; error: string } {
    const run = options.run ?? defaultRunner;
    const probeBin = options.ffprobeBin ?? 'ffprobe';
    const ffmpegBin = options.ffmpegBin ?? 'ffmpeg';
    try {
        const probed = run([
            probeBin,
            '-v',
            'error',
            '-select_streams',
            'a:0',
            '-show_entries',
            'stream=channels,sample_rate,bit_rate',
            '-of',
            'json',
            path,
        ]);
        if (probed.exitCode !== 0)
            return { ok: false, error: `ffprobe failed on ${path}: ${probed.stderr.trim().slice(0, 200)}` };
        const stream = (JSON.parse(probed.stdout) as { streams?: Array<Record<string, unknown>> }).streams?.[0] ?? {};
        const loud = run(masterLoudnormArgs(path, ffmpegBin));
        if (loud.exitCode !== 0)
            return { ok: false, error: `loudnorm failed on ${path}: ${loud.stderr.trim().slice(0, 200)}` };
        const measurement = masterParseLoudnorm(loud.stderr);
        return {
            ok: true,
            facts: {
                integratedLufs: measurement.integratedLufs,
                truePeakDbtp: measurement.truePeakDbtp,
                bitrateKbps: Number(stream.bit_rate) / 1000,
                channels: Number(stream.channels),
                sampleRate: Number(stream.sample_rate),
            },
        };
    } catch (error) {
        return {
            ok: false,
            error: `master measurement failed for ${path}: ${error instanceof Error ? error.message : String(error)}`,
        };
    }
}

export type EnsureMasterOutcome = { ok: true; facts: MasterFacts; rewritten: boolean } | { ok: false; error: string };

/**
 * The delivery contract, enforced on the file that is about to ship: measure it, re-encode it
 * through the pinned master when it misses, re-measure the result, and refuse when it still misses.
 * This is the one seam every path passes through — merged intro or not, whichever engine spoke — so
 * the intermediate encoders can never decide what listeners get.
 */
export function ensureDeliveryMaster(
    path: string,
    options: { run?: MasterRunner; ffprobeBin?: string; ffmpegBin?: string } = {},
): EnsureMasterOutcome {
    const measured = measureMaster(path, options);
    if (!measured.ok) return measured;
    if (masterProblems(measured.facts).length === 0) return { ok: true, facts: measured.facts, rewritten: false };

    const temporary = `${path}.master.tmp.mp3`;
    const written = writeMaster(path, temporary, options);
    if (!written.ok) {
        rmSync(temporary, { force: true });
        return written;
    }
    if (!existsSync(temporary))
        return { ok: false, error: `the master encode reported success but wrote no file: ${temporary}` };
    renameSync(temporary, path);
    const after = measureMaster(path, options);
    if (!after.ok) return after;
    const problems = masterProblems(after.facts);
    if (problems.length > 0)
        return { ok: false, error: `the re-encoded master still breaks the envelope — ${problems.join('; ')}` };
    return { ok: true, facts: after.facts, rewritten: true };
}
