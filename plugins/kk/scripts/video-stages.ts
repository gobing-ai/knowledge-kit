#!/usr/bin/env bun
/**
 * Standalone video workflow stages (D91 R4–R5, task 0457) — sibling of
 * `kk-workflow-stages.ts`, dispatched from it by `kk stage run video-prepare|video-verify`.
 *
 *   video-prepare <brief_file> <run_dir> <run_id> [runtime_file]
 *   video-verify  <run_dir> <run_id>
 *
 * WHY these live outside the plugin: the plugin is a generator (request in → Content out) and must
 * stay that way. Resolving an authored brief into a request, and proving the rendered MP4 matches the
 * emitted Content, are workflow concerns — the standalone workflow's, not the executor's.
 *
 * Node/Bun builtins only, like its sibling: this file is resolved from the installed package or from
 * a checkout, and it shells the video plugin's own resolver/entry rather than importing them.
 *
 * Fail-closed contract: every check runs before the next thing is allowed to happen, a nonzero exit
 * is the signal to the workflow's default `onError: fail`, and the verification receipt is written
 * only after every check passed.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';

/** Output geometry the publishers accept; a video outside it is not a deliverable. */
const VIDEO_WIDTH = 1080;
const VIDEO_HEIGHT = 1920;
const VIDEO_FPS = 30;
/** Content/metadata duration agreement: container rounding is allowed, drift is not. */
const DURATION_TOLERANCE_SEC = 0.25;
/** `ffprobe` reads one header; a minute is generous and bounds a hung probe. */
const PROBE_TIMEOUT_MS = 60_000;

/** One run's artifact paths under `<run_dir>/<run_id>/`. */
interface RunPaths {
    root: string;
    request: string;
    content: string;
    video: string;
    receipt: string;
}

/**
 * A stage refusal. Thrown, never `process.exit`: the dispatch in `kk-workflow-stages.ts` turns it
 * into the process status, and a test can assert the message without killing the runner.
 */
export class VideoStageError extends Error {
    constructor(message: string) {
        super(`video-stage: ${message}`);
        this.name = 'VideoStageError';
    }
}

function fail(message: string): never {
    throw new VideoStageError(message);
}

function info(message: string): void {
    process.stdout.write(`${message}\n`);
}

/**
 * Validate the engine-supplied run id before it becomes a path segment: one plain segment, never a
 * separator, never a parent reference. A workflow run id is a UUID in practice, but this stage also
 * runs from a hand-written invocation.
 */
export function assertRunId(runId: string): string {
    if (runId === '' || runId.includes('/') || runId.includes('\\') || runId.includes('..')) {
        fail(`invalid run id '${runId}' — expected one path segment (letters, digits, '.', '_' or '-')`);
    }
    if (!/^[A-Za-z0-9._-]+$/.test(runId)) {
        fail(`invalid run id '${runId}' — expected letters, digits, '.', '_' or '-'`);
    }
    return runId;
}

/** Absolute run paths, built from the validated id. */
export function runPaths(runDir: string, runId: string): RunPaths {
    const root = join(resolve(runDir), assertRunId(runId));
    return {
        root,
        request: join(root, 'request.json'),
        content: join(root, 'content.json'),
        video: join(root, 'video.mp4'),
        receipt: join(root, 'verification.json'),
    };
}

/**
 * Locate the video-gen plugin next to this script's `plugins/` tree — same sibling layout in a
 * checkout (`<repo>/plugins/kk/scripts` → `<repo>/plugins/generations/video-gen`) and in the
 * installed package bundle.
 */
export function videoPluginDir(scriptDir: string = import.meta.dir): string | null {
    const candidate = resolve(scriptDir, '..', '..', 'generations', 'video-gen');
    return briefCliPath(candidate) === null ? null : candidate;
}

/**
 * The brief CLI to spawn: the bundled `dist/brief-cli.js` in an installed package (its raw `src/`
 * imports workspace-only `@gobing-ai/*` packages the tarball does not ship — 0534), else the source
 * in a checkout, where `dist/` does not exist.
 */
export function briefCliPath(pluginDir: string): string | null {
    for (const path of [join(pluginDir, 'dist', 'brief-cli.js'), join(pluginDir, 'src', 'brief-cli.ts')]) {
        if (existsSync(path)) return path;
    }
    return null;
}

function requireFile(path: string, label: string): void {
    if (!existsSync(path) || !statSync(path).isFile() || statSync(path).size === 0) {
        fail(`${label} ${path} is missing or empty`);
    }
}

/** Run one bounded argv; returns stdout and the exit status (never throws on a nonzero exit). */
function run(argv: string[], timeoutMs: number): { code: number; stdout: string; stderr: string } {
    const [command, ...args] = argv;
    if (command === undefined) fail('cannot run an empty command');
    const result = spawnSync(command, args, { timeout: timeoutMs, encoding: 'utf-8' });
    return {
        code: result.status ?? 1,
        stdout: typeof result.stdout === 'string' ? result.stdout : '',
        stderr: typeof result.stderr === 'string' ? result.stderr : '',
    };
}

/**
 * `video-prepare <brief_file> <run_dir> <run_id> [runtime_file]` — resolve the brief into the
 * executor's request, in a run-scoped directory.
 *
 * Refuses to reuse a run directory that already holds outputs: a retry gets a fresh run id, so a
 * stale render can never be mistaken for this run's media (the reason the output probe and receipt
 * are separate from render success at all).
 */
export function videoPrepare(args: string[]): void {
    const [briefFile = '', runDir = '', runId = '', runtimeFile = ''] = args;
    if (briefFile === '' || runDir === '' || runId === '') {
        fail('usage: video-prepare <brief_file> <run_dir> <run_id> [runtime_file]');
    }
    const paths = runPaths(runDir, runId);
    for (const [label, path] of [
        ['content', paths.content],
        ['video', paths.video],
        ['verification receipt', paths.receipt],
    ] as const) {
        if (existsSync(path)) {
            fail(
                `run ${runId} already holds ${label} at ${path} — refusing to prepare over existing run outputs; use a fresh run id`,
            );
        }
    }
    const pluginDir = videoPluginDir();
    if (pluginDir === null) {
        fail(
            'video-gen plugin not found beside this stage script — build the bundle (bun scripts/bundle-plugins.ts) or refresh the kk package',
        );
    }
    const briefPath = isAbsolute(briefFile) ? briefFile : resolve(briefFile);
    requireFile(briefPath, 'brief');
    mkdirSync(paths.root, { recursive: true });
    const request = run(
        [
            process.execPath,
            briefCliPath(pluginDir) ?? join(pluginDir, 'src', 'brief-cli.ts'),
            '--brief',
            briefPath,
            '--out',
            paths.request,
            '--run-dir',
            paths.root,
            ...(runtimeFile === ''
                ? []
                : ['--runtime-file', isAbsolute(runtimeFile) ? runtimeFile : resolve(runtimeFile)]),
        ],
        PROBE_TIMEOUT_MS * 2,
    );
    if (request.code !== 0) {
        fail(`brief resolution failed (${request.stderr.trim() || `exit ${request.code}`})`);
    }
    requireFile(paths.request, 'prepared request');
    info(`video-prepare: ${paths.request} (${request.stdout.trim()})`);
}

/** The `ffprobe` view of one file: the stream and format facts verification is allowed to read. */
interface ProbeFacts {
    video: { codec?: string; width?: number; height?: number; fps?: number } | null;
    hasAudio: boolean;
    audioCodec?: string;
    durationSec: number;
}

/** `ffprobe` argv: local protocols only, JSON output, no shell. */
export function buildProbeArgv(videoPath: string): string[] {
    return [
        'ffprobe',
        '-v',
        'error',
        '-protocol_whitelist',
        'file,pipe',
        '-show_entries',
        'stream=codec_type,codec_name,width,height,avg_frame_rate:format=duration',
        '-of',
        'json',
        videoPath,
    ];
}

/** Parse `ffprobe` JSON into the facts verification needs; a malformed payload is a hard failure. */
export function parseProbeFacts(stdout: string): ProbeFacts {
    let parsed: unknown;
    try {
        parsed = JSON.parse(stdout);
    } catch {
        fail('ffprobe produced no readable JSON');
    }
    const record = parsed as { streams?: unknown; format?: unknown };
    const streams = Array.isArray(record.streams) ? record.streams : [];
    let video: ProbeFacts['video'] = null;
    let hasAudio = false;
    let audioCodec: string | undefined;
    for (const entry of streams) {
        const stream = entry as Record<string, unknown>;
        if (stream.codec_type === 'video' && video === null) {
            const rate = typeof stream.avg_frame_rate === 'string' ? stream.avg_frame_rate.split('/') : [];
            const numerator = Number(rate[0]);
            const denominator = Number(rate[1] ?? '1');
            video = {
                ...(typeof stream.codec_name === 'string' ? { codec: stream.codec_name } : {}),
                ...(typeof stream.width === 'number' ? { width: stream.width } : {}),
                ...(typeof stream.height === 'number' ? { height: stream.height } : {}),
                ...(Number.isFinite(numerator) && Number.isFinite(denominator) && denominator !== 0
                    ? { fps: numerator / denominator }
                    : {}),
            };
        }
        if (stream.codec_type === 'audio') {
            hasAudio = true;
            if (typeof stream.codec_name === 'string') audioCodec = stream.codec_name;
        }
    }
    const format = record.format as Record<string, unknown> | undefined;
    const durationSec = typeof format?.duration === 'string' ? Number.parseFloat(format.duration) : Number.NaN;
    if (!Number.isFinite(durationSec) || durationSec <= 0) fail('ffprobe reported no positive duration');
    return { video, hasAudio, ...(audioCodec === undefined ? {} : { audioCodec }), durationSec };
}

/** Every way a rendered file can fail to be this run's deliverable, checked before the receipt. */
export function assertProbeMatches(facts: ProbeFacts, contentDurationSec: number): void {
    const video = facts.video;
    if (video === null) fail('the rendered file carries no video stream');
    if (video.codec !== 'h264') fail(`expected H.264 video, got ${video.codec ?? 'an unknown codec'}`);
    if (video.width !== VIDEO_WIDTH || video.height !== VIDEO_HEIGHT) {
        fail(`expected ${VIDEO_WIDTH}x${VIDEO_HEIGHT}, got ${video.width}x${video.height}`);
    }
    if (video.fps === undefined || Math.abs(video.fps - VIDEO_FPS) > 0.5) {
        fail(`expected ${VIDEO_FPS} fps, got ${video.fps ?? 'an unreadable frame rate'}`);
    }
    if (!facts.hasAudio) fail('the rendered file carries no audio stream');
    if (facts.audioCodec !== 'aac') fail(`expected AAC audio, got ${facts.audioCodec ?? 'an unknown codec'}`);
    if (Math.abs(facts.durationSec - contentDurationSec) > DURATION_TOLERANCE_SEC) {
        fail(
            `rendered duration ${facts.durationSec.toFixed(2)}s disagrees with Content metadata ${contentDurationSec.toFixed(2)}s (tolerance ${DURATION_TOLERANCE_SEC}s)`,
        );
    }
}

/**
 * `video-verify <run_dir> <run_id>` — prove the MP4 is *this run's* fresh deliverable and that it
 * agrees with the emitted Content, then write the receipt.
 */
export function videoVerify(args: string[]): void {
    const [runDir = '', runId = ''] = args;
    if (runDir === '' || runId === '') fail('usage: video-verify <run_dir> <run_id>');
    const paths = runPaths(runDir, runId);
    requireFile(paths.request, 'prepared request');
    requireFile(paths.content, 'render Content');
    requireFile(paths.video, 'rendered video');

    let content: Record<string, unknown>;
    try {
        content = JSON.parse(readFileSync(paths.content, 'utf-8')) as Record<string, unknown>;
    } catch (error: unknown) {
        fail(
            `render Content ${paths.content} is not readable JSON: ${error instanceof Error ? error.message : String(error)}`,
        );
    }
    const metadata = (content.metadata ?? {}) as Record<string, unknown>;
    if (content.format !== 'video') fail(`render Content format is '${String(content.format)}', expected 'video'`);
    const declaredRaw = metadata.videoPath;
    if (typeof declaredRaw !== 'string' || declaredRaw === '') fail('render Content carries no metadata.videoPath');
    const declared = isAbsolute(declaredRaw) ? declaredRaw : resolve(paths.root, declaredRaw);
    const declaredReal = canonical(declared);
    if (declaredReal === null) fail(`Content points at ${declaredRaw}, which does not exist`);
    if (declaredReal !== canonical(paths.video)) {
        fail(`Content points at ${declaredRaw}, not this run's ${paths.video} — stale or mismatched output`);
    }
    const contentDurationSec = typeof metadata.durationSec === 'number' ? metadata.durationSec : Number.NaN;
    if (!Number.isFinite(contentDurationSec) || contentDurationSec <= 0) {
        fail('render Content carries no positive metadata.durationSec');
    }
    // Freshness: the media must be at least as new as the request that asked for it.
    const requestMtime = statSync(paths.request).mtimeMs;
    const videoMtime = statSync(paths.video).mtimeMs;
    if (videoMtime < requestMtime) {
        fail(`rendered video ${paths.video} predates this run's request — stale render`);
    }

    const probe = run(buildProbeArgv(paths.video), PROBE_TIMEOUT_MS);
    if (probe.code !== 0) fail(`ffprobe failed on ${paths.video}: ${probe.stderr.trim() || `exit ${probe.code}`}`);
    const facts = parseProbeFacts(probe.stdout);
    assertProbeMatches(facts, contentDurationSec);

    const payload = {
        schemaVersion: 'video-verification/v1',
        runId,
        requestPath: paths.request,
        contentPath: paths.content,
        videoPath: paths.video,
        video: {
            codec: facts.video?.codec,
            width: facts.video?.width,
            height: facts.video?.height,
            fps: facts.video?.fps,
            audioCodec: facts.audioCodec,
            durationSec: Number(facts.durationSec.toFixed(3)),
        },
        contentDurationSec,
        toleranceSec: DURATION_TOLERANCE_SEC,
        status: 'PASS',
    };
    writeFileSync(paths.receipt, `${JSON.stringify(payload, null, 4)}\n`);
    info(`video-verify: PASS ${paths.video} (${facts.durationSec.toFixed(2)}s) → ${paths.receipt}`);
}

/** `realpathSync` when the path exists, else `null` (a missing file is not a mismatch). */
function canonical(path: string): string | null {
    try {
        return realpathSync(path);
    } catch {
        return null;
    }
}
