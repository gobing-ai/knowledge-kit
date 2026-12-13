import { describe, expect, it } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
    assertProbeMatches,
    assertRunId,
    briefCliPath,
    buildProbeArgv,
    type ProbeFacts,
    parseProbeFacts,
    runPaths,
    videoPluginDir,
    videoPrepare,
    videoVerify,
} from '../scripts/video-stages';

/**
 * D91 R4/R5 (0457) — the standalone video stages against **real media**: `ffmpeg` produces the brief's
 * audio/still and the rendered short, so the probe assertions run on genuine H.264/AAC output rather
 * than a stubbed `ffprobe`. Heavy tier (Chromium is not needed here, but `ffmpeg`/`ffprobe` and a real
 * `bun` child for the brief resolver are), registered in `scripts/test-suites.ts`.
 */

const PLUGIN_ROOT = resolve(import.meta.dir, '..', '..', '..');

function scratch(): string {
    return mkdtempSync(join(tmpdir(), 'kk-video-stages-'));
}

/** Deterministic `ffmpeg` argv → run through Bun.spawnSync-free `Bun.spawn` equivalent helper. */
function ffmpeg(args: string[]): void {
    const result = Bun.spawnSync(['ffmpeg', '-y', '-loglevel', 'error', ...args], { stdout: 'pipe', stderr: 'pipe' });
    if (result.exitCode !== 0) {
        throw new Error(`ffmpeg failed: ${result.stderr.toString()}`);
    }
}

/** A 6 s speech-less tone plus one 1080x1920 still: enough for the brief resolver, not a render. */
function briefFixture(): { brief: string; root: string } {
    const root = scratch();
    mkdirSync(join(root, 'media'), { recursive: true });
    ffmpeg([
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=6',
        '-ar',
        '44100',
        '-ac',
        '2',
        join(root, 'media', 'a.wav'),
    ]);
    ffmpeg(['-f', 'lavfi', '-i', 'color=c=0x070b10:s=1080x1920:d=1', '-frames:v', '1', join(root, 'media', 'c.png')]);
    const brief = join(root, 'brief.yaml');
    writeFileSync(brief, 'title: 独立短视频\naudio: media/a.wav\nimages: [media/c.png]\n');
    return { brief, root };
}

/** A real deliverable: 1080x1920 @30fps H.264 + AAC, `seconds` long. */
function renderCompliant(videoPath: string, seconds: number): void {
    ffmpeg([
        '-f',
        'lavfi',
        '-i',
        `color=c=0x070b10:s=1080x1920:r=30:d=${seconds}`,
        '-f',
        'lavfi',
        '-i',
        `sine=frequency=440:duration=${seconds}`,
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-r',
        '30',
        '-c:a',
        'aac',
        '-shortest',
        videoPath,
    ]);
}

describe('run identity and paths', () => {
    it('accepts a single path segment and rejects anything that could escape the run dir', () => {
        expect(assertRunId('6f1c2a9e-run_1.2')).toBe('6f1c2a9e-run_1.2');
        for (const bad of ['', 'a/b', 'a\\b', '..', '../x', 'a..b', 'a b']) {
            expect(() => assertRunId(bad)).toThrow(/invalid run id/);
        }
    });

    it('builds every artifact path under <run_dir>/<run_id>', () => {
        const paths = runPaths('/tmp/works', 'run-9');
        expect(paths.root).toBe('/tmp/works/run-9');
        expect(paths.request).toBe('/tmp/works/run-9/request.json');
        expect(paths.content).toBe('/tmp/works/run-9/content.json');
        expect(paths.video).toBe('/tmp/works/run-9/video.mp4');
        expect(paths.receipt).toBe('/tmp/works/run-9/verification.json');
    });

    it('finds the video plugin beside this script in the checkout layout', () => {
        const dir = videoPluginDir(join(PLUGIN_ROOT, 'plugins', 'kk', 'scripts'));
        expect(dir).not.toBeNull();
        expect(dir).toContain(join('plugins', 'generations', 'video-gen'));
        // A tree without the sibling plugin is a refusal, not a silent skip.
        expect(videoPluginDir(scratch())).toBeNull();
    });

    it('spawns the bundled brief CLI when the installed layout ships one, else the checkout source', () => {
        const plugin = scratch();
        mkdirSync(join(plugin, 'src'), { recursive: true });
        writeFileSync(join(plugin, 'src', 'brief-cli.ts'), '');
        expect(briefCliPath(plugin)).toBe(join(plugin, 'src', 'brief-cli.ts'));
        mkdirSync(join(plugin, 'dist'), { recursive: true });
        writeFileSync(join(plugin, 'dist', 'brief-cli.js'), '');
        // 0534: the raw src/ cannot load @gobing-ai/kk-core outside the checkout.
        expect(briefCliPath(plugin)).toBe(join(plugin, 'dist', 'brief-cli.js'));
        expect(briefCliPath(scratch())).toBeNull();
    });
});

describe('video-prepare', () => {
    it('resolves a brief into the executor request under the run id', () => {
        const { brief, root } = briefFixture();
        const runDir = join(root, 'run');
        videoPrepare([brief, runDir, 'run-1']);
        const paths = runPaths(runDir, 'run-1');
        const request = JSON.parse(readFileSync(paths.request, 'utf-8')) as { metadata: Record<string, unknown> }[];
        expect(Array.isArray(request)).toBe(true);
        const metadata = request[0]?.metadata ?? {};
        expect(metadata).toMatchObject({
            inputKind: 'explicit',
            title: '独立短视频',
            visualMode: 'editorial',
            outputDir: paths.root,
        });
        // Local editorial is the default: no provider is named, and the shell's CTA is the default.
        // The disclosure chip is always resolved (502f7384); editorial is real footage, so it is off.
        expect(metadata.provider).toBeUndefined();
        expect(metadata.presentation).toEqual({ captionStyle: 'kinetic', aiLabel: 'off' });
    });

    it('refuses to prepare over an existing run, and refuses a bad brief or run id', () => {
        const { brief, root } = briefFixture();
        const runDir = join(root, 'run');
        videoPrepare([brief, runDir, 'run-2']);
        const paths = runPaths(runDir, 'run-2');
        // Simulate a completed run: the prepared request is present, so a retry needs a fresh id.
        expect(existsSync(paths.request)).toBe(true);
        writeFileSync(paths.video, 'MP4');
        expect(() => videoPrepare([brief, runDir, 'run-2'])).toThrow(/refusing to prepare over existing run outputs/);
        expect(() => videoPrepare([join(root, 'nope.yaml'), runDir, 'run-3'])).toThrow(/brief .* is missing/);
        expect(() => videoPrepare([brief, runDir, '../escape'])).toThrow(/invalid run id/);
        expect(() => videoPrepare([])).toThrow(/usage: video-prepare/);
    });
});

describe('video-verify against real media', () => {
    /** A run dir whose request predates the media, as a fresh render leaves it. */
    function completedRun(videoSeconds = 4): ReturnType<typeof runPaths> {
        const root = scratch();
        const paths = runPaths(root, 'run-1');
        mkdirSync(paths.root, { recursive: true });
        writeFileSync(paths.request, '[]');
        const past = new Date(Date.now() - 60_000);
        utimesSync(paths.request, past, past);
        renderCompliant(paths.video, videoSeconds);
        writeFileSync(
            paths.content,
            JSON.stringify({ format: 'video', metadata: { videoPath: paths.video, durationSec: videoSeconds } }),
        );
        return paths;
    }

    it('writes a PASS receipt for a real compliant MP4 that agrees with the Content', () => {
        const paths = completedRun(4);
        videoVerify([join(paths.root, '..'), 'run-1']);
        const receipt = JSON.parse(readFileSync(paths.receipt, 'utf-8')) as Record<string, unknown>;
        expect(receipt).toMatchObject({ schemaVersion: 'video-verification/v1', status: 'PASS', runId: 'run-1' });
        expect(receipt.video).toMatchObject({ codec: 'h264', width: 1080, height: 1920, audioCodec: 'aac' });
    });

    it('refuses a mismatched Content path, a stale file and a non-conforming geometry', () => {
        const paths = completedRun(4);
        writeFileSync(
            paths.content,
            JSON.stringify({ format: 'video', metadata: { videoPath: join(paths.root, 'other.mp4'), durationSec: 4 } }),
        );
        writeFileSync(join(paths.root, 'other.mp4'), 'MP4');
        expect(() => videoVerify([join(paths.root, '..'), 'run-1'])).toThrow(/stale or mismatched output/);
        expect(existsSync(paths.receipt)).toBe(false);

        const stale = completedRun(4);
        const older = new Date(Date.now() - 120_000);
        utimesSync(stale.video, older, older);
        expect(() => videoVerify([join(stale.root, '..'), 'run-1'])).toThrow(/stale render/);

        const wrongGeometry = completedRun(4);
        ffmpeg([
            '-f',
            'lavfi',
            '-i',
            'color=c=0x070b10:s=720x1280:r=30:d=4',
            '-f',
            'lavfi',
            '-i',
            'sine=frequency=440:duration=4',
            '-c:v',
            'libx264',
            '-pix_fmt',
            'yuv420p',
            '-r',
            '30',
            '-c:a',
            'aac',
            '-shortest',
            wrongGeometry.video,
        ]);
        expect(() => videoVerify([join(wrongGeometry.root, '..'), 'run-1'])).toThrow(/1080x1920/);
    });

    it('refuses a duration that disagrees with the Content and a missing artifact', () => {
        const paths = completedRun(4);
        writeFileSync(
            paths.content,
            JSON.stringify({ format: 'video', metadata: { videoPath: paths.video, durationSec: 8 } }),
        );
        expect(() => videoVerify([join(paths.root, '..'), 'run-1'])).toThrow(/disagrees with Content metadata/);

        const missing = scratch();
        expect(() => videoVerify([missing, 'run-1'])).toThrow(/prepared request .* is missing or empty/);
        expect(() => videoVerify([missing])).toThrow(/usage: video-verify/);
    });
});

describe('probe helpers', () => {
    it('asks ffprobe for local protocols only and JSON output', () => {
        const argv = buildProbeArgv('/tmp/x.mp4');
        expect(argv[0]).toBe('ffprobe');
        expect(argv[argv.indexOf('-protocol_whitelist') + 1]).toBe('file,pipe');
        expect(argv[argv.indexOf('-of') + 1]).toBe('json');
        expect(argv[argv.length - 1]).toBe('/tmp/x.mp4');
    });

    it('parses an ffprobe JSON payload and refuses an unusable one', () => {
        const facts = parseProbeFacts(
            JSON.stringify({
                streams: [
                    { codec_type: 'video', codec_name: 'h264', width: 1080, height: 1920, avg_frame_rate: '30/1' },
                    { codec_type: 'audio', codec_name: 'aac' },
                ],
                format: { duration: '3.947000' },
            }),
        );
        expect(facts).toEqual({
            video: { codec: 'h264', width: 1080, height: 1920, fps: 30 },
            hasAudio: true,
            audioCodec: 'aac',
            durationSec: 3.947,
        });
        expect(() => parseProbeFacts('not json')).toThrow(/no readable JSON/);
        expect(() => parseProbeFacts(JSON.stringify({ streams: [] }))).toThrow(/no positive duration/);
    });

    it('refuses a wrong codec, frame rate, audio codec or a duration drift', () => {
        const facts = (overrides: Partial<ProbeFacts> = {}): ProbeFacts => ({
            video: { codec: 'h264', width: 1080, height: 1920, fps: 30 },
            hasAudio: true,
            audioCodec: 'aac',
            durationSec: 3.947,
            ...overrides,
        });
        expect(() => assertProbeMatches(facts(), 3.94)).not.toThrow();
        expect(() => assertProbeMatches(facts({ video: null }), 4)).toThrow(/no video stream/);
        expect(() => assertProbeMatches(facts({ video: { ...facts().video, codec: 'vp9' } }), 4)).toThrow(/H\.264/);
        expect(() => assertProbeMatches(facts({ video: { codec: 'h264', width: 1080, height: 1920 } }), 4)).toThrow(
            /30 fps/,
        );
        expect(() => assertProbeMatches(facts({ hasAudio: false }), 4)).toThrow(/no audio stream/);
        expect(() => assertProbeMatches(facts({ audioCodec: 'opus' }), 4)).toThrow(/AAC/);
        expect(() => assertProbeMatches(facts({ durationSec: 4.3 }), 4)).toThrow(/disagrees with Content metadata/);
    });
});

describe('standalone workflow contract (YAML)', () => {
    const workflowPath = join(PLUGIN_ROOT, 'plugins', 'kk', 'workflows', 'kk-video-generate.yaml');

    it('declares prepare → render → verify → done and passes paths as argv', () => {
        const yaml = readFileSync(workflowPath, 'utf-8');
        for (const id of ['prepare', 'render', 'verify', 'done', 'failed']) {
            expect(yaml).toContain(`- id: ${id}`);
        }
        // Stage calls carry the run id as a quoted argv item, never interpolated into a command body.
        expect(yaml).toContain('kk stage run video-prepare');
        expect(yaml).toContain('kk stage run video-verify');
        // biome-ignore lint/suspicious/noTemplateCurlyInString: the literal is the workflow's argv form
        expect(yaml).toContain('"${vars.run_dir}/${vars.__runId}/request.json"');
        // biome-ignore lint/suspicious/noTemplateCurlyInString: ditto for the Content path
        expect(yaml).toContain('"${vars.run_dir}/${vars.__runId}/content.json"');
        // Local editorial is the default: nothing names a GPU provider in the vars block.
        expect(yaml).toContain('provider');
        expect(yaml).not.toContain('provider: "wan21-i2v"');
    });

    it('renders as a durable external job on the daemon wait (0464 R4)', () => {
        const yaml = readFileSync(workflowPath, 'utf-8');
        // The render state must be re-enterable, or an interrupted run skips the recorded job.
        expect(yaml).toContain('    resumeRerun: true');
        expect(yaml).toContain('kind: job.await');
        expect(yaml).toContain('wait: daemon');
        expect(yaml).toContain('resource: colab-gpu');
        expect(yaml).toContain('id: render-video');
        // The content path the job settles with is bound into the run.
        expect(yaml).toContain('video_content_path: content_path');
        // The bound path is asserted to be THIS run's content.json before video-verify runs.
        expect(yaml).toContain('test "$video_content_path"');
        // No `$schema` line: the shipped state-machine schema rejects `resumeRerun`, while the
        // engine's own schema (and composition-lint) require it for job.await. Declaring the stale
        // schema makes `spur workflow validate` and `spur workflow run` refuse this file.
        expect(/^"\$schema"\s*:/m.test(yaml)).toBe(false);
    });
});
