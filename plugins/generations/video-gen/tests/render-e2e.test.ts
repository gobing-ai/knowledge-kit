import { describe, expect, it } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chunkCaptions, VIDEO, type WordTimestamp } from '../src/layout';
import { runtimeRunProcess } from '../src/process';
import { buildEditorialProps, PODCAST_CTA } from '../src/props';
import { remotionRender } from '../src/remotion/engine';
import { describeRenderFailure, refuseBrowserDownload, renderReel, stageAssets } from '../src/render';

/**
 * AC2 (R2, R3) — the real thing: a true Remotion render of the 9:16 shell, then `ffprobe` on the
 * produced file. Heavy tier (`tests/render-e2e.test.ts` is registered in
 * `scripts/test-suites.ts`), because it boots Chromium and takes minutes, not milliseconds.
 *
 * The teaser is synthesised with `ffmpeg` (sine audio + a solid still) so this test costs no network
 * model download; the caption track is synthesised in the same shape `faster-whisper` emits.
 */

const CLIP_SEC = 3;

const WORDS: WordTimestamp[] = [
    { word: 'AI 日报', startSec: 0, endSec: 0.8 },
    { word: '今日要闻。', startSec: 0.8, endSec: 1.6 },
    { word: '推理模型', startSec: 1.6, endSec: 2.4 },
    { word: '上新。', startSec: 2.4, endSec: CLIP_SEC },
];

describe('editorial reel render (heavy)', () => {
    it('renders a 1080x1920 H.264/AAC MP4 that ffprobe confirms', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'kk-video-e2e-'));
        const stillPath = join(dir, 'cover.png');
        const audioPath = join(dir, 'teaser.wav');

        expect(
            (
                await runtimeRunProcess([
                    'ffmpeg',
                    '-y',
                    '-loglevel',
                    'error',
                    '-f',
                    'lavfi',
                    '-i',
                    `color=c=0x070b10:s=1080x1920:d=1`,
                    '-frames:v',
                    '1',
                    stillPath,
                ])
            ).code,
        ).toBe(0);
        expect(
            (
                await runtimeRunProcess([
                    'ffmpeg',
                    '-y',
                    '-loglevel',
                    'error',
                    '-f',
                    'lavfi',
                    '-i',
                    `sine=frequency=440:duration=${CLIP_SEC}`,
                    '-ar',
                    '44100',
                    '-ac',
                    '2',
                    audioPath,
                ])
            ).code,
        ).toBe(0);

        const publicDir = join(dir, 'public');
        const staged = await stageAssets({ images: [stillPath], audioPath, publicDir });
        const props = buildEditorialProps({
            layer: { kind: 'stills', images: staged.imageNames },
            captions: chunkCaptions(WORDS),
            headline: '每日 AI 日报',
            audioName: staged.audioName,
            durationSec: CLIP_SEC,
            width: VIDEO.width,
            height: VIDEO.height,
            fps: VIDEO.fps,
        });

        const outputPath = join(dir, 'reel.mp4');
        const written = await renderReel({
            compositionId: 'EditorialReel',
            props,
            publicDir,
            outputPath,
            entryPoint: join(import.meta.dir, '..', 'src', 'remotion', 'index.tsx'),
            render: remotionRender,
        });
        expect(written.sizeBytes).toBeGreaterThan(0);

        const probe = await runtimeRunProcess([
            'ffprobe',
            '-v',
            'error',
            '-show_entries',
            'stream=codec_type,codec_name,width,height:format=duration',
            '-of',
            'json',
            outputPath,
        ]);
        expect(probe.code).toBe(0);
        const info = JSON.parse(probe.stdout) as {
            streams: { codec_type: string; codec_name: string; width?: number; height?: number }[];
            format: { duration: string };
        };
        const video = info.streams.find((stream) => stream.codec_type === 'video');
        expect(video?.codec_name).toBe('h264');
        expect(video?.width).toBe(VIDEO.width);
        expect(video?.height).toBe(VIDEO.height);
        expect(info.streams.some((stream) => stream.codec_type === 'audio' && stream.codec_name === 'aac')).toBe(true);
        expect(Number.parseFloat(info.format.duration)).toBeGreaterThan(CLIP_SEC - 0.5);
    }, 600_000);
});
/**
 * The designed missing-cache path: engine.ts's `onBrowserDownload` refuses to download Chromium and
 * names the provisioning command. Asserted on the hook itself, never through a real render:
 * @remotion/renderer's `internalEnsureBrowser` serialises calls on one module-level promise, so a
 * refused render leaves that chain rejected and every later render in the process then reports a
 * missing browser despite a provisioned cache (run 46727472651 — the Wan clip render failed directly
 * after this probe, and passed once the probe stopped driving the renderer).
 */
describe('render failure mapping', () => {
    it('names the browser provisioning command when the Chromium cache is missing', () => {
        expect(() => refuseBrowserDownload()).toThrow(/Chromium cache is missing/);
        let mapped = '';
        try {
            refuseBrowserDownload();
        } catch (error: unknown) {
            mapped = describeRenderFailure(error);
        }
        expect(mapped).toContain('await ensureBrowser()');
    });
});

describe('default outro CTA (0549 AC5)', () => {
    const OUTRO_SEC = 4;
    const STILL_GROUND = 0x808080;

    /** Decode one frame to raw RGB and count pixels, plus the pixel at (x, y). */
    async function inspectFrame(path: string, timeSec: number): Promise<{ greenCount: number; backgroundSum: number }> {
        const proc = Bun.spawn(
            [
                'ffmpeg',
                '-loglevel',
                'error',
                '-ss',
                String(timeSec),
                '-i',
                path,
                '-frames:v',
                '1',
                '-f',
                'rawvideo',
                '-pix_fmt',
                'rgb24',
                'pipe:1',
            ],
            { stdout: 'pipe', stderr: 'pipe' },
        );
        const bytes = new Uint8Array(await new Response(proc.stdout).arrayBuffer());
        expect(await proc.exited).toBe(0);
        expect(bytes.length).toBe(VIDEO.width * VIDEO.height * 3);
        // The CTA copy is #3ddc97 (r 61, g 220, b 151): count bright green glyph pixels in the
        // vertically centred card band, clear of the bottom caption line.
        let greenCount = 0;
        for (let y = 600; y < 840; y += 1) {
            const rowOffset = y * VIDEO.width * 3;
            for (let x = 0; x < VIDEO.width; x += 1) {
                const offset = rowOffset + x * 3;
                const r = bytes[offset] as number;
                const g = bytes[offset + 1] as number;
                const b = bytes[offset + 2] as number;
                if (g > 185 && r < 110 && b > 110 && b < 200) greenCount += 1;
            }
        }
        const backgroundOffset = (800 * VIDEO.width + 100) * 3;
        const backgroundSum =
            (bytes[backgroundOffset] as number) +
            (bytes[backgroundOffset + 1] as number) +
            (bytes[backgroundOffset + 2] as number);
        return { greenCount, backgroundSum };
    }

    it('renders the default outro card with 完整节目播客 · 请搜索「咸话咸说」', async () => {
        expect(PODCAST_CTA).toBe('完整节目播客 · 请搜索「咸话咸说」');
        const dir = mkdtempSync(join(tmpdir(), 'kk-video-outro-'));
        const stillPath = join(dir, 'cover.png');
        const audioPath = join(dir, 'teaser.wav');
        for (const argv of [
            [
                'ffmpeg',
                '-y',
                '-loglevel',
                'error',
                '-f',
                'lavfi',
                '-i',
                `color=c=0x${STILL_GROUND.toString(16)}:s=1080x1920:d=1`,
                '-frames:v',
                '1',
                stillPath,
            ],
            [
                'ffmpeg',
                '-y',
                '-loglevel',
                'error',
                '-f',
                'lavfi',
                '-i',
                `sine=frequency=440:duration=${OUTRO_SEC}`,
                '-ar',
                '44100',
                '-ac',
                '2',
                audioPath,
            ],
        ]) {
            expect((await runtimeRunProcess(argv)).code).toBe(0);
        }
        const publicDir = join(dir, 'public');
        const staged = await stageAssets({ images: [stillPath], audioPath, publicDir });
        const words: WordTimestamp[] = Array.from({ length: OUTRO_SEC * 2 }, (_, index) => ({
            word: index % 2 === 0 ? '每日' : '要闻',
            startSec: index * 0.5,
            endSec: (index + 1) * 0.5,
        }));
        // No presentation override: the default outro copy is the shipped podcast CTA.
        const props = buildEditorialProps({
            layer: { kind: 'stills', images: staged.imageNames },
            captions: chunkCaptions(words),
            waveform: Array.from({ length: 48 }, () => 0.1),
            headline: '每日 AI 日报',
            audioName: staged.audioName,
            durationSec: OUTRO_SEC,
            width: VIDEO.width,
            height: VIDEO.height,
            fps: VIDEO.fps,
        });
        expect(props.cta).toBe('完整节目播客 · 请搜索「咸话咸说」');
        expect(props.cta).toBe(PODCAST_CTA);

        const outputPath = join(dir, 'outro.mp4');
        await renderReel({
            compositionId: 'EditorialReel',
            props,
            publicDir,
            outputPath,
            entryPoint: join(import.meta.dir, '..', 'src', 'remotion', 'index.tsx'),
            render: remotionRender,
        });

        // Before the 3.5s tail the card is absent: the grey still shows no CTA text.
        const before = await inspectFrame(outputPath, 0.1);
        expect(before.backgroundSum).toBeGreaterThan(300);
        expect(before.greenCount).toBeLessThan(400);

        // The final frame is the dark outro card with the bright green CTA line.
        const finalFrame = await inspectFrame(outputPath, OUTRO_SEC - 1 / VIDEO.fps);
        expect(finalFrame.backgroundSum).toBeLessThan(150);
        expect(finalFrame.greenCount).toBeGreaterThan(1500);
    }, 600_000);
});
