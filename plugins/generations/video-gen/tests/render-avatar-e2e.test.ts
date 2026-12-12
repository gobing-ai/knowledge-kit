import { describe, expect, it } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { aiLabelBox, chunkCaptions, pipBox, VIDEO, type WordTimestamp } from '../src/layout';
import { runtimeRunProcess } from '../src/process';
import { buildAvatarProps, buildHybridPipProps } from '../src/props';
import { remotionRender } from '../src/remotion/engine';
import { renderReel, stageAssets } from '../src/render';

/**
 * AC1/AC2 (0452 R3) — a fixture presenter clip rendered through both avatar compositions: full-frame
 * `AvatarReel` and the hybrid `HybridPipReel` bubble over the editorial canvas. Heavy tier (no Colab,
 * no network); registered in `scripts/test-suites.ts`.
 */

const CLIP_SEC = 3;
/** Distinct colours so a sampled frame proves *which* clip is up and *whether* the bubble is drawn. */
const WINDOW_A_COLOR = 0x203040;
const WINDOW_B_COLOR = 0x802040;

/**
 * Sample one pixel of the rendered MP4 at `timeSec` by decoding a single frame to raw RGB. The bubble
 * sits at `pipBox()`, so a pixel at its centre is either the presenter clip or the editorial canvas.
 */
async function bubblePixel(path: string, timeSec: number): Promise<{ r: number; g: number; b: number }> {
    const box = pipBox();
    const x = Math.round(box.x + box.width / 2);
    const y = Math.round(box.y + box.height / 2);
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
    const offset = (y * VIDEO.width + x) * 3;
    return { r: bytes[offset] as number, g: bytes[offset + 1] as number, b: bytes[offset + 2] as number };
}

/** True when a sampled pixel matches `value` (0xRRGGBB) within H.264's rounding slack. */
function matches(pixel: { r: number; g: number; b: number }, value: number, tolerance = 28): boolean {
    return (
        Math.abs(pixel.r - ((value >> 16) & 0xff)) <= tolerance &&
        Math.abs(pixel.g - ((value >> 8) & 0xff)) <= tolerance &&
        Math.abs(pixel.b - (value & 0xff)) <= tolerance
    );
}

/** `ffmpeg` colours are `0xRRGGBB`; keep the fixtures' base10 constants readable. */
const hex = (value: number): string => `0x${value.toString(16).padStart(6, '0')}`;

const WORDS: WordTimestamp[] = [
    { word: 'AI 日报', startSec: 0, endSec: 0.8 },
    { word: '今日要闻。', startSec: 0.8, endSec: 1.6 },
    { word: '推理模型', startSec: 1.6, endSec: 2.4 },
    { word: '上新。', startSec: 2.4, endSec: CLIP_SEC },
];

async function probe(path: string) {
    const result = await runtimeRunProcess([
        'ffprobe',
        '-v',
        'error',
        '-show_entries',
        'stream=codec_type,codec_name,width,height:format=duration',
        '-of',
        'json',
        path,
    ]);
    expect(result.code).toBe(0);
    return JSON.parse(result.stdout) as {
        streams: { codec_type: string; codec_name: string; width?: number; height?: number }[];
        format: { duration: string };
    };
}

describe('avatar reels (heavy)', () => {
    it('renders the full-frame AvatarReel and the HybridPipReel to 1080x1920 H.264/AAC', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'kk-video-avatar-'));
        const audioPath = join(dir, 'teaser.wav');
        const presenterPath = join(dir, 'presenter.mp4');
        const stillPath = join(dir, 'cover.png');

        for (const argv of [
            [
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
            ],
            [
                'ffmpeg',
                '-y',
                '-loglevel',
                'error',
                '-f',
                'lavfi',
                '-i',
                'color=c=0x203040:s=1080x1920:d=1.5:r=30',
                '-c:v',
                'libx264',
                '-pix_fmt',
                'yuv420p',
                presenterPath,
            ],
            [
                'ffmpeg',
                '-y',
                '-loglevel',
                'error',
                '-f',
                'lavfi',
                '-i',
                'color=c=0x070b10:s=1080x1920:d=1',
                '-frames:v',
                '1',
                stillPath,
            ],
        ]) {
            expect((await runtimeRunProcess(argv)).code).toBe(0);
        }

        const publicDir = join(dir, 'public');
        const staged = await stageAssets({ images: [presenterPath], audioPath, publicDir });
        const stagedStill = await stageAssets({ images: [stillPath], audioPath, publicDir });
        const captions = chunkCaptions(WORDS);
        const shared = {
            captions,
            headline: '每日 AI 日报',
            audioName: staged.audioName,
            durationSec: CLIP_SEC,
            width: VIDEO.width,
            height: VIDEO.height,
            fps: VIDEO.fps,
        };

        // The PiP bubble and the label clear both overlay margins by construction.
        const pip = pipBox();
        expect(pip.y + pip.height).toBeLessThanOrEqual(VIDEO.height - 480);
        const label = aiLabelBox();
        expect(label.x + label.width).toBeLessThanOrEqual(VIDEO.width - 162);

        const avatarPath = join(dir, 'avatar.mp4');
        await renderReel({
            compositionId: 'AvatarReel',
            props: buildAvatarProps({ layer: { kind: 'clips', clips: staged.imageNames }, ...shared }),
            publicDir,
            outputPath: avatarPath,
            entryPoint: join(import.meta.dir, '..', 'src', 'remotion', 'index.tsx'),
            render: remotionRender,
        });
        const avatarProbe = await probe(avatarPath);
        const avatarVideo = avatarProbe.streams.find((stream) => stream.codec_type === 'video');
        expect(avatarVideo?.codec_name).toBe('h264');
        expect(avatarVideo?.width).toBe(1080);
        expect(avatarVideo?.height).toBe(1920);
        expect(avatarProbe.streams.some((s) => s.codec_type === 'audio' && s.codec_name === 'aac')).toBe(true);

        const pipPath = join(dir, 'hybrid.mp4');
        await renderReel({
            compositionId: 'HybridPipReel',
            props: buildHybridPipProps({
                layer: { kind: 'stills', images: stagedStill.imageNames },
                presenterLayer: { kind: 'clips', clips: staged.imageNames },
                ...shared,
            }),
            publicDir,
            outputPath: pipPath,
            entryPoint: join(import.meta.dir, '..', 'src', 'remotion', 'index.tsx'),
            render: remotionRender,
        });
        const pipProbe = await probe(pipPath);
        expect(pipProbe.streams.find((stream) => stream.codec_type === 'video')?.width).toBe(1080);
        expect(Number.parseFloat(pipProbe.format.duration)).toBeGreaterThan(CLIP_SEC - 0.5);
    }, 600_000);

    it('draws the bubble only inside the presenter windows (0529 AC1/R3)', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'kk-video-windows-'));
        const audioPath = join(dir, 'teaser.wav');
        const clipA = join(dir, 'clip-a.mp4');
        const clipB = join(dir, 'clip-b.mp4');
        const stillPath = join(dir, 'cover.png');

        for (const argv of [
            [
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
            ],
            ...[
                { path: clipA, color: WINDOW_A_COLOR },
                { path: clipB, color: WINDOW_B_COLOR },
            ].map(({ path, color }) => [
                'ffmpeg',
                '-y',
                '-loglevel',
                'error',
                '-f',
                'lavfi',
                '-i',
                `color=c=${hex(color)}:s=1080x1920:d=1.5:r=30`,
                '-c:v',
                'libx264',
                '-pix_fmt',
                'yuv420p',
                path,
            ]),
            [
                'ffmpeg',
                '-y',
                '-loglevel',
                'error',
                '-f',
                'lavfi',
                '-i',
                'color=c=0x070b10:s=1080x1920:d=1:r=30',
                '-frames:v',
                '1',
                stillPath,
            ],
        ]) {
            expect((await runtimeRunProcess(argv)).code).toBe(0);
        }

        const publicDir = join(dir, 'public');
        const stagedClips = await stageAssets({ images: [clipA, clipB], audioPath, publicDir });
        const stagedStill = await stageAssets({ images: [stillPath], audioPath, publicDir });
        const outputPath = join(dir, 'windows.mp4');

        await renderReel({
            compositionId: 'HybridPipReel',
            props: buildHybridPipProps({
                layer: { kind: 'stills', images: stagedStill.imageNames },
                presenterLayer: { kind: 'clips', clips: stagedClips.imageNames },
                // 0–1 s bubble A, 1–2 s editorial canvas alone, 2–3 s bubble B.
                presenterWindows: [
                    { startSec: 0, endSec: 1 },
                    { startSec: 2, endSec: 3 },
                ],
                captions: chunkCaptions(WORDS),
                headline: '每日 AI 日报',
                audioName: stagedStill.audioName,
                durationSec: CLIP_SEC,
                width: VIDEO.width,
                height: VIDEO.height,
                fps: VIDEO.fps,
            }),
            publicDir,
            outputPath,
            entryPoint: join(import.meta.dir, '..', 'src', 'remotion', 'index.tsx'),
            render: remotionRender,
        });

        expect(matches(await bubblePixel(outputPath, 0.5), WINDOW_A_COLOR)).toBe(true);
        expect(matches(await bubblePixel(outputPath, 2.5), WINDOW_B_COLOR)).toBe(true);
        const gap = await bubblePixel(outputPath, 1.5);
        expect(matches(gap, WINDOW_A_COLOR)).toBe(false);
        expect(matches(gap, WINDOW_B_COLOR)).toBe(false);
    }, 600_000);
});
