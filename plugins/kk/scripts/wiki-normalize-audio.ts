import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, delimiter, join } from 'node:path';
import {
    findExecutableOnPath,
    type ProcessRunner,
    type ProcessRunResult,
    WIKI_JOB_DEADLINE_MS,
    WIKI_NORM_TEXT_MAX_BYTES,
} from './wiki-normalize-document';
import { NormalizeStageError, type WikiNormalizeManifest } from './wiki-normalize-stages';

export const WIKI_AUDIO_MAX_SEC = 300;
export const WIKI_AUDIO_WORDS_MAX_BYTES = 4 * 1024 * 1024;

export type AudioSourceLocator = { type: 'time'; startSec: number; endSec: number };

export interface AudioNormalizationResult {
    version: 1;
    inputId: string;
    captureId: string;
    originalSha256: string;
    mediaKind: 'audio';
    normalizer: { name: string; version: string; parametersHash: string };
    text: string;
    segments: { text: string; locator: AudioSourceLocator }[];
    warnings: string[];
}

export interface AudioCapabilities {
    videoGenDir: string;
    uv: string;
    ffmpeg: string;
    ffprobe: string;
    modelDir: string;
}

function sha256Hex(input: string | Buffer): string {
    return createHash('sha256').update(input).digest('hex');
}

function runProcessWithEnv(
    cmd: string,
    args: string[],
    timeoutMs: number,
    env?: Record<string, string | undefined>,
): Promise<ProcessRunResult> {
    return new Promise((resolve) => {
        const child = spawn(cmd, args, {
            detached: true,
            stdio: ['ignore', 'pipe', 'pipe'],
            env: env ? (env as NodeJS.ProcessEnv) : process.env,
        });
        const stdoutChunks: Buffer[] = [];
        const stderrChunks: Buffer[] = [];
        let timedOut = false;

        child.stdout?.on('data', (chunk: Buffer) => stdoutChunks.push(chunk));
        child.stderr?.on('data', (chunk: Buffer) => stderrChunks.push(chunk));

        const timer = setTimeout(() => {
            timedOut = true;
            if (child.pid !== undefined) {
                try {
                    process.kill(-child.pid, 'SIGKILL');
                } catch {
                    try {
                        child.kill('SIGKILL');
                    } catch {
                        // Ignore already-exited process.
                    }
                }
            }
        }, timeoutMs);

        child.on('error', (err) => {
            clearTimeout(timer);
            resolve({ exitCode: 127, stdout: '', stderr: err.message, timedOut });
        });

        child.on('close', (code) => {
            clearTimeout(timer);
            resolve({
                exitCode: code ?? 1,
                stdout: Buffer.concat(stdoutChunks).toString('utf8'),
                stderr: Buffer.concat(stderrChunks).toString('utf8'),
                timedOut,
            });
        });
    });
}

export function resolveVideoGenDir(env: Record<string, string | undefined> = process.env): string | undefined {
    const candidates: string[] = [];
    if (env.KK_VIDEO_GEN_DIR) candidates.push(env.KK_VIDEO_GEN_DIR);
    if (env.KK_PLUGIN_PATH) {
        for (const root of env.KK_PLUGIN_PATH.split(delimiter)) {
            if (root) candidates.push(join(root, 'generations', 'video-gen'), root);
        }
    }
    candidates.push(join(import.meta.dir, '..', '..', 'generations', 'video-gen'));
    candidates.push(join(process.cwd(), 'plugins', 'generations', 'video-gen'));
    candidates.push(join(process.cwd(), 'apps', 'cli', 'plugins', 'generations', 'video-gen'));

    for (const dir of candidates) {
        if (
            existsSync(join(dir, 'pyproject.toml')) &&
            existsSync(join(dir, 'uv.lock')) &&
            existsSync(join(dir, 'python', 'align_captions.py'))
        ) {
            return dir;
        }
    }
    return undefined;
}

export function probeAudioCapabilities(env: Record<string, string | undefined> = process.env): AudioCapabilities {
    const videoGenDir = resolveVideoGenDir(env);
    if (!videoGenDir) {
        throw new NormalizeStageError('capability.unavailable', 'video-gen caption worker');
    }
    const pathEnv = env.PATH ?? '';
    const uv = findExecutableOnPath('uv', pathEnv);
    if (!uv) throw new NormalizeStageError('capability.unavailable', 'uv');
    const ffmpeg = findExecutableOnPath('ffmpeg', pathEnv);
    if (!ffmpeg) throw new NormalizeStageError('capability.unavailable', 'ffmpeg');
    const ffprobe = findExecutableOnPath('ffprobe', pathEnv);
    if (!ffprobe) throw new NormalizeStageError('capability.unavailable', 'ffprobe');

    const modelDir = env.KK_WIKI_ASR_MODEL_DIR?.trim();
    if (!modelDir || !existsSync(modelDir) || !existsSync(join(modelDir, 'model.bin'))) {
        throw new NormalizeStageError('capability.unavailable', 'KK_WIKI_ASR_MODEL_DIR (model.bin)');
    }

    return { videoGenDir, uv, ffmpeg, ffprobe, modelDir };
}

export function readWavDataBytes(wavPath: string): number {
    const buf = readFileSync(wavPath);
    if (buf.length < 44 || buf.subarray(0, 4).toString('ascii') !== 'RIFF') {
        throw new NormalizeStageError('media.invalid', 'invalid decoded WAV header');
    }
    let offset = 12;
    while (offset + 8 <= buf.length) {
        const chunkId = buf.subarray(offset, offset + 4).toString('ascii');
        const chunkSize = buf.readUInt32LE(offset + 4);
        if (chunkId === 'data') {
            return Math.min(chunkSize, Math.max(0, buf.length - (offset + 8)));
        }
        offset += 8 + chunkSize + (chunkSize % 2);
    }
    throw new NormalizeStageError('media.invalid', 'missing WAV data chunk');
}

interface WorkerWord {
    word: string;
    startSec: number;
    endSec: number;
}

export function buildAudioSegments(
    words: WorkerWord[],
    decodedDurationSec: number,
): { text: string; segments: { text: string; locator: AudioSourceLocator }[] } {
    if (!Array.isArray(words) || words.length === 0) {
        throw new NormalizeStageError('recognition.empty', 'audio contains no recognized speech');
    }

    let prevStart = -1;
    for (const w of words) {
        if (
            typeof w?.word !== 'string' ||
            w.word.trim() === '' ||
            !Number.isFinite(w.startSec) ||
            !Number.isFinite(w.endSec) ||
            w.startSec < 0 ||
            w.endSec < w.startSec ||
            w.endSec > decodedDurationSec + 0.05 ||
            w.startSec < prevStart
        ) {
            throw new NormalizeStageError('media.invalid', 'recognition.invalid: out-of-bounds or non-monotonic word');
        }
        prevStart = w.startSec;
    }

    const segments: { text: string; locator: AudioSourceLocator }[] = [];
    let group: WorkerWord[] = [];

    const flush = () => {
        if (group.length === 0) return;
        const first = group[0];
        const last = group[group.length - 1];
        if (!first || !last) return;
        segments.push({
            text: group.map((g) => g.word.trim()).join(' '),
            locator: {
                type: 'time',
                startSec: first.startSec,
                endSec: Math.min(decodedDurationSec, last.endSec),
            },
        });
        group = [];
    };

    for (const w of words) {
        const last = group[group.length - 1];
        if (last && (w.startSec - last.endSec >= 0.8 || group.length >= 30)) {
            flush();
        }
        group.push(w);
    }
    flush();

    const text = segments.map((s) => s.text).join('\n\n');
    if (text.trim() === '') {
        throw new NormalizeStageError('recognition.empty', 'empty transcript');
    }
    if (Buffer.byteLength(text, 'utf8') > WIKI_NORM_TEXT_MAX_BYTES) {
        throw new NormalizeStageError('budget.exceeded', `transcript exceeds ${WIKI_NORM_TEXT_MAX_BYTES} bytes`);
    }
    return { text, segments };
}

export async function normalizeAudio(
    ctx: { manifest: WikiNormalizeManifest; originalPath: string },
    deps: {
        env?: Record<string, string | undefined>;
        runner?: ProcessRunner;
        deadlineMs?: number;
    } = {},
): Promise<AudioNormalizationResult> {
    const env = deps.env ?? process.env;
    const caps = probeAudioCapabilities(env);
    const runner: ProcessRunner =
        deps.runner ?? ((cmd, args, timeoutMs) => runProcessWithEnv(cmd, args, timeoutMs, env));
    const deadlineMs = deps.deadlineMs ?? WIKI_JOB_DEADLINE_MS;

    const probeRes = await runner(
        caps.ffprobe,
        [
            '-v',
            'error',
            '-protocol_whitelist',
            'file,pipe',
            '-show_entries',
            'format=format_name:stream=codec_type,sample_rate',
            '-of',
            'json',
            ctx.originalPath,
        ],
        60_000,
    );
    if (probeRes.timedOut) throw new NormalizeStageError('deadline', 'ffprobe timed out');
    if (probeRes.exitCode !== 0) {
        throw new NormalizeStageError('media.invalid', `ffprobe failed: ${probeRes.stderr.trim()}`);
    }

    let probeJson: { format?: { format_name?: string }; streams?: { codec_type?: string }[] };
    try {
        probeJson = JSON.parse(probeRes.stdout) as typeof probeJson;
    } catch {
        throw new NormalizeStageError('media.invalid', 'ffprobe output is not valid JSON');
    }
    const fmt = probeJson.format?.format_name ?? '';
    const fmtParts = fmt.split(',').map((s) => s.trim().toLowerCase());
    if (!fmtParts.includes('wav') && !fmtParts.includes('mp3')) {
        throw new NormalizeStageError('media.invalid', `unsupported audio format '${fmt}'`);
    }
    const audioStreams = (probeJson.streams ?? []).filter((s) => s.codec_type === 'audio');
    if (audioStreams.length !== 1) {
        throw new NormalizeStageError('media.invalid', `expected 1 audio stream, found ${audioStreams.length}`);
    }

    const workDir = join(tmpdir(), `kk-wiki-audio-${ctx.manifest.captureId}`);
    mkdirSync(workDir, { recursive: true });
    const pcmPath = join(workDir, 'pcm.wav');
    const wordsPath = join(workDir, 'words.json');

    try {
        const decodeRes = await runner(
            caps.ffmpeg,
            [
                '-nostdin',
                '-protocol_whitelist',
                'file,pipe',
                '-i',
                ctx.originalPath,
                '-t',
                '301',
                '-ac',
                '1',
                '-ar',
                '16000',
                '-f',
                'wav',
                pcmPath,
            ],
            deadlineMs,
        );
        if (decodeRes.timedOut) throw new NormalizeStageError('deadline', 'ffmpeg decode timed out');
        if (decodeRes.exitCode !== 0 || !existsSync(pcmPath)) {
            throw new NormalizeStageError('media.invalid', `ffmpeg decode failed: ${decodeRes.stderr.trim()}`);
        }

        const dataBytes = readWavDataBytes(pcmPath);
        const decodedDurationSec = dataBytes / (16000 * 2);
        if (dataBytes <= 0 || decodedDurationSec <= 0) {
            throw new NormalizeStageError('media.invalid', 'decoded audio has zero samples');
        }
        if (decodedDurationSec > WIKI_AUDIO_MAX_SEC) {
            throw new NormalizeStageError(
                'budget.exceeded',
                `audio duration ${decodedDurationSec.toFixed(1)}s exceeds ${WIKI_AUDIO_MAX_SEC}s`,
            );
        }

        const workerEnv: Record<string, string | undefined> = {
            ...env,
            HF_HUB_OFFLINE: '1',
            TRANSFORMERS_OFFLINE: '1',
            KK_CAPTION_MODEL: caps.modelDir,
        };
        const workerRunner: ProcessRunner =
            deps.runner ?? ((cmd, args, timeoutMs) => runProcessWithEnv(cmd, args, timeoutMs, workerEnv));

        const workerRes = await workerRunner(
            caps.uv,
            [
                'run',
                '--project',
                caps.videoGenDir,
                '--locked',
                '--offline',
                '--no-sync',
                '--no-dev',
                'python',
                join(caps.videoGenDir, 'python', 'align_captions.py'),
                '--audio',
                pcmPath,
                '--out',
                wordsPath,
                '--model',
                caps.modelDir,
            ],
            deadlineMs,
        );
        if (workerRes.timedOut) throw new NormalizeStageError('deadline', 'caption worker timed out');
        if (workerRes.exitCode !== 0 || !existsSync(wordsPath)) {
            if (workerRes.stderr.includes('transcription produced no words')) {
                throw new NormalizeStageError('recognition.empty', 'audio contains no recognized speech');
            }
            throw new NormalizeStageError('media.invalid', `caption worker failed: ${workerRes.stderr.trim()}`);
        }

        if (statSync(wordsPath).size > WIKI_AUDIO_WORDS_MAX_BYTES) {
            throw new NormalizeStageError('budget.exceeded', 'worker words.json exceeds 4 MiB');
        }

        let workerJson: { language?: unknown; words?: WorkerWord[] };
        try {
            workerJson = JSON.parse(readFileSync(wordsPath, 'utf8')) as typeof workerJson;
        } catch {
            throw new NormalizeStageError('media.invalid', 'malformed worker words.json');
        }
        const language =
            typeof workerJson.language === 'string' && workerJson.language.trim() !== ''
                ? workerJson.language.trim()
                : 'unknown';
        const { text, segments } = buildAudioSegments(workerJson.words ?? [], decodedDurationSec);

        const uvLockSha12 = sha256Hex(readFileSync(join(caps.videoGenDir, 'uv.lock'))).slice(0, 12);
        const modelBinSha = sha256Hex(readFileSync(join(caps.modelDir, 'model.bin')));
        const parametersHash = sha256Hex(`${basename(caps.modelDir)}:${modelBinSha}:${language}`);

        return {
            version: 1,
            inputId: ctx.manifest.inputId,
            captureId: ctx.manifest.captureId,
            originalSha256: ctx.manifest.sha256,
            mediaKind: 'audio',
            normalizer: {
                name: 'faster-whisper/align_captions',
                version: uvLockSha12,
                parametersHash,
            },
            text,
            segments,
            warnings: [`language:${language}`],
        };
    } finally {
        if (existsSync(workDir)) rmSync(workDir, { recursive: true, force: true });
    }
}
