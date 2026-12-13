/**
 * The 音频 form's own intake contract (console hint, read 2026-12-12):
 * `上传WAV、MP3格式的音频，时长不低于10s，码率不低于64kbps，文件大小不超过1GB，音乐内容请在音乐入口上传。`
 *
 * WHY this exists: the form's refusal for a bad file arrives only after a full headed run — measured
 * 90-160 s per attempt, and the platform's message names no limit. The envelope is cheap to measure
 * offline, so a file that breaks it is refused before the browser opens, with both numbers in the
 * message. Music content is the operator's call (the pipeline posts news audio), so it is not
 * machine-checked here.
 *
 * `ffprobe` is spawned through the sanctioned ts-runtime process seam and is injectable, so the
 * parsers and the verdicts are testable without ffmpeg. A host without ffprobe degrades to a WARNING
 * — a missing dev tool must not block a publish — but a tool that ran and failed is a refusal: an
 * unmeasured file is not a compliant file.
 */
import { createNodeFileSystem, NodeProcessExecutor } from '@gobing-ai/ts-runtime';

/** The form's limits, verbatim from the console hint. */
export const SHP_AUDIO_ENVELOPE = {
    /** Containers the form takes (`WAV、MP3格式`). */
    containers: ['mp3', 'wav'] as readonly string[],
    minSeconds: 10,
    minBitrateKbps: 64,
    maxBytes: 1024 ** 3,
} as const;

/** What the file measures, in the units the limits are stated in. */
export interface AudioEnvelopeFacts {
    /** ffprobe `format_name` (`mp3`, `wav`, …). */
    container: string;
    durationSeconds: number;
    bitrateKbps: number;
    bytes: number;
}

/** One tool invocation's captured result. */
export interface ProbeOutput {
    exitCode: number;
    stdout: string;
    stderr: string;
}

/** Injectable seams: file size, and the ffprobe spawn. */
export interface EnvelopeDeps {
    statBytes?: (path: string) => Promise<number>;
    runProbe?: (path: string) => Promise<ProbeOutput>;
}

export type EnvelopeOutcome = { ok: true; facts: AudioEnvelopeFacts; warning?: string } | { ok: false; error: string };

/** `ffprobe -v error -print_format json -show_format -show_streams <file>`. */
const PROBE_ARGS = (path: string): string[] => [
    'ffprobe',
    '-v',
    'error',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    path,
];

const defaultRunProbe = async (path: string): Promise<ProbeOutput> => {
    const result = await new NodeProcessExecutor().run({ command: 'ffprobe', args: PROBE_ARGS(path).slice(1) });
    return { exitCode: result.exitCode ?? 1, stdout: result.stdout, stderr: result.stderr };
};

/** The numbers out of ffprobe's JSON, or an error naming what could not be read. */
export function parseEnvelopeProbe(stdout: string): AudioEnvelopeFacts {
    const parsed = JSON.parse(stdout) as {
        streams?: Array<{ codec_type?: string; codec_name?: string }>;
        format?: { format_name?: string; codec_name?: string; duration?: string; bit_rate?: string; size?: string };
    };
    const format = parsed.format ?? {};
    const audio = (parsed.streams ?? []).find((stream) => stream.codec_type === 'audio');
    const container = format.format_name ?? audio?.codec_name ?? '';
    const durationSeconds = Number(format.duration);
    const bytes = Number(format.size);
    if (container === '') throw new Error('ffprobe reported no container');
    if (!Number.isFinite(durationSeconds)) throw new Error('ffprobe reported no duration');
    // A short file is allowed to omit bit_rate (the muxer writes the average only when it is known);
    // fall back to size × 8 / duration, which is the same number for a constant-rate file.
    const declaredBps = Number(format.bit_rate);
    const derivedBps = Number.isFinite(bytes) && durationSeconds > 0 ? (bytes * 8) / durationSeconds : Number.NaN;
    const bps = Number.isFinite(declaredBps) && declaredBps > 0 ? declaredBps : derivedBps;
    if (!Number.isFinite(bps)) throw new Error('ffprobe reported no bit rate');
    return {
        container,
        durationSeconds,
        bitrateKbps: bps / 1000,
        bytes: Number.isFinite(bytes) ? bytes : 0,
    };
}

/** Every limit the facts break, as messages that name the limit and the measured value. */
export function audioEnvelopeProblems(facts: AudioEnvelopeFacts): string[] {
    const problems: string[] = [];
    if (!SHP_AUDIO_ENVELOPE.containers.includes(facts.container))
        problems.push(
            `container is ${facts.container || '(unknown)'}: the 音频 form takes ${SHP_AUDIO_ENVELOPE.containers
                .map((one) => one.toUpperCase())
                .join('/')} only`,
        );
    if (facts.durationSeconds < SHP_AUDIO_ENVELOPE.minSeconds)
        problems.push(
            `duration is ${facts.durationSeconds.toFixed(1)} s: the 音频 form requires at least ${SHP_AUDIO_ENVELOPE.minSeconds} s`,
        );
    if (facts.bitrateKbps < SHP_AUDIO_ENVELOPE.minBitrateKbps)
        problems.push(
            `bitrate is ${facts.bitrateKbps.toFixed(1)} kbps: the 音频 form requires at least ${SHP_AUDIO_ENVELOPE.minBitrateKbps} kbps`,
        );
    if (facts.bytes > SHP_AUDIO_ENVELOPE.maxBytes)
        problems.push(
            `file is ${(facts.bytes / 1024 ** 3).toFixed(2)} GiB: the 音频 form takes at most ${SHP_AUDIO_ENVELOPE.maxBytes / 1024 ** 3} GB`,
        );
    return problems;
}

/**
 * Measure one audio file against the form's intake contract. Size is checked first (a file over the
 * ceiling needs no probe); a spawn-less host degrades to a warning; a failed or unparseable probe is
 * a refusal, because "could not measure" must never read as "compliant".
 */
export async function probeAudioEnvelope(path: string, deps: EnvelopeDeps = {}): Promise<EnvelopeOutcome> {
    const statBytes =
        deps.statBytes ??
        (async (target: string) => {
            const info = await createNodeFileSystem().stat(target);
            if (info === null) throw new Error('file unavailable');
            return info.size;
        });
    const runProbe = deps.runProbe ?? defaultRunProbe;

    // A media file this process cannot stat is not an envelope question: the upload step already
    // fails loud on a missing file (`no file chip appeared`), so the guard warns and stays out of
    // the way rather than turning one problem into two.
    let bytes: number;
    try {
        bytes = await statBytes(path);
    } catch (error) {
        return {
            ok: true,
            facts: { container: '', durationSeconds: 0, bitrateKbps: 0, bytes: 0 },
            warning: `could not stat ${path} (${error instanceof Error ? error.message : String(error)}) — the 音频 intake envelope was NOT verified`,
        };
    }
    if (bytes > SHP_AUDIO_ENVELOPE.maxBytes)
        return {
            ok: false,
            error: `音频 ${path} is ${(bytes / 1024 ** 3).toFixed(2)} GiB — over the form's 1 GB ceiling`,
        };

    let output: ProbeOutput;
    try {
        output = await runProbe(path);
    } catch (error) {
        return {
            ok: true,
            facts: { container: '', durationSeconds: 0, bitrateKbps: 0, bytes },
            warning: `ffprobe could not be spawned (${error instanceof Error ? error.message : String(error)}) — the 音频 intake envelope (WAV/MP3, >=10 s, >=64 kbps, <=1 GB) was NOT verified for ${path}`,
        };
    }
    if (output.exitCode !== 0)
        return {
            ok: false,
            error: `音频 ffprobe failed on ${path} (exit ${output.exitCode}): ${(output.stderr || '').trim().slice(0, 200)} — an unmeasured file is never treated as compliant`,
        };

    let facts: AudioEnvelopeFacts;
    try {
        facts = parseEnvelopeProbe(output.stdout);
    } catch (error) {
        return {
            ok: false,
            error: `音频 ffprobe output on ${path} could not be read (${error instanceof Error ? error.message : String(error)}) — an unmeasured file is never treated as compliant`,
        };
    }
    const problems = audioEnvelopeProblems(facts);
    if (problems.length > 0)
        return { ok: false, error: `音频 ${path} breaks the form's intake contract — ${problems.join('; ')}` };
    return { ok: true, facts };
}
