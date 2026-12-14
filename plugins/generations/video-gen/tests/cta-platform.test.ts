import { describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findShippedStyle, mergePresentation, resolveVideoBrief } from '../src/brief';
import { chunkCaptions, VIDEO, type WordTimestamp } from '../src/layout';
import type { RunProcess } from '../src/process';
import { buildAvatarProps, buildEditorialProps, buildHybridPipProps, PODCAST_CTA } from '../src/props';
import { parseExplicitVideoRequest } from '../src/request';

/**
 * 0553 R1–R3 — a per-platform outro CTA for the 咸话咸说 pilot: the runtime file selects the platform,
 * each presentation layer resolves exact key → map default → plain CTA, provenance records the layer
 * and the selector, and the daily path keeps its own copy.
 */

const WORDS: WordTimestamp[] = [{ word: '开场', startSec: 0, endSec: 1 }];
const captions = chunkCaptions(WORDS);
const SALTY_CTA = '完整节目见播客 · 搜索「咸话咸说」';
const SHIPINHAO_CTA = '视频号搜「咸话咸说」看全集';
const XHS_CTA = '小红书 @咸话咸说 追更';

const probe =
    (durationSec: string): RunProcess =>
    async (argv) => {
        if (argv[0] !== 'ffprobe') throw new Error(`unexpected spawn: ${argv.join(' ')}`);
        return { code: 0, stdout: `${durationSec}\n`, stderr: '' };
    };

/** A brief dir with media plus a runtime file that names `platform`. */
function briefDir(platform?: string): { root: string; runtime: string } {
    const root = mkdtempSync(join(tmpdir(), 'kk-cta-brief-'));
    mkdirSync(join(root, 'media'), { recursive: true });
    for (const name of ['episode.wav', 'cover.png', 'host.png']) writeFileSync(join(root, 'media', name), 'X');
    const runtime = join(root, 'runtime.yaml');
    writeFileSync(
        runtime,
        [platform === undefined ? null : `platform: ${platform}`, 'provider: musetalk', 'colab:', '  gpu: T4']
            .filter((line): line is string => line !== null)
            .join('\n'),
    );
    return { root, runtime };
}

function writeBrief(root: string, lines: string[]): string {
    const path = join(root, 'brief.yaml');
    writeFileSync(path, lines.join('\n'));
    return path;
}

const PILOT_BRIEF = [
    'title: 咸话咸说 · 试播',
    'audio: media/episode.wav',
    'images: [media/cover.png]',
    'portrait: media/host.png',
    'format: hybrid-pip',
    'style: salty-pilot',
    'presentation:',
    '  ctaByPlatform:',
    `    shipinhao: ${SHIPINHAO_CTA}`,
    `    default: 完整节目见播客 · 搜索「咸话咸说」`,
];

describe('ctaByPlatform resolution (R1/R2)', () => {
    it('takes the exact platform key when the runtime names one', async () => {
        const dir = briefDir('shipinhao');
        const resolved = await resolveVideoBrief(writeBrief(dir.root, PILOT_BRIEF), {
            runProcess: probe('45'),
            runtimeFile: dir.runtime,
            env: {},
        });
        expect(resolved.request.presentation.cta).toBe(SHIPINHAO_CTA);
        expect(resolved.sources.presentation.cta).toBe('brief');
        expect(resolved.sources.presentation.ctaPlatform).toBe('shipinhao');
    });

    it('falls back to the map default for a supported but unmapped selector', async () => {
        const dir = briefDir('xhs');
        const resolved = await resolveVideoBrief(writeBrief(dir.root, PILOT_BRIEF), {
            runProcess: probe('45'),
            runtimeFile: dir.runtime,
            env: {},
        });
        expect(resolved.request.presentation.cta).toBe(SALTY_CTA);
        expect(resolved.sources.presentation.ctaPlatform).toBeUndefined();
    });

    it('falls back to the style CTA when the brief declares no map at all', async () => {
        const dir = briefDir('bilibili');
        const brief = [
            'title: 咸话咸说 · 试播',
            'audio: media/episode.wav',
            'images: [media/cover.png]',
            'portrait: media/host.png',
            'format: hybrid-pip',
            'style: salty-pilot',
        ];
        const resolved = await resolveVideoBrief(writeBrief(dir.root, brief), {
            runProcess: probe('45'),
            runtimeFile: dir.runtime,
            env: {},
        });
        // The shipped salty-pilot style supplies the show's own copy (R3), not the daily default.
        expect(resolved.request.presentation.cta).toBe(SALTY_CTA);
        expect(resolved.sources.presentation.cta).toBe('style');
        expect(resolved.sources.presentation.ctaPlatform).toBeUndefined();
    });

    it('keeps a plain CTA and reports no selector, and prefers a brief CTA over a preset map', () => {
        const plain = mergePresentation(
            { brief: { cta: 'plain copy' }, format: { ctaByPlatform: { default: 'preset' } } },
            'xhs',
        );
        expect(plain.presentation.cta).toBe('plain copy');
        expect(plain.sources.ctaPlatform).toBeUndefined();
        // An explicit brief CTA still beats a lower layer's platform text.
        const winning = mergePresentation(
            { brief: { cta: 'brief copy' }, style: { ctaByPlatform: { xhs: 'style xhs' } } },
            'editorial',
            'xhs',
        );
        expect(winning.presentation.cta).toBe('brief copy');
        expect(winning.sources.cta).toBe('brief');
    });

    it('refuses an unrecognized platform selector instead of guessing', async () => {
        const dir = briefDir('douyin');
        const { root } = dir;
        await expect(
            resolveVideoBrief(writeBrief(root, PILOT_BRIEF), {
                runProcess: probe('45'),
                runtimeFile: dir.runtime,
                env: {},
            }),
        ).rejects.toThrow(/platform/);
    });

    it('refuses an unknown key inside the map, and keeps the daily path and daily-ai style unchanged', async () => {
        const dir = briefDir(undefined);
        const bad = [
            'title: 咸话咸说 · 试播',
            'audio: media/episode.wav',
            'images: [media/cover.png]',
            'portrait: media/host.png',
            'format: hybrid-pip',
            'presentation:',
            '  ctaByPlatform:',
            '    douyin: 抖音搜咸话咸说',
        ];
        await expect(
            resolveVideoBrief(writeBrief(dir.root, bad), { runProcess: probe('45'), env: {} }),
        ).rejects.toThrow(/ctaByPlatform/);

        // The daily style keeps its own copy (R3): only the pilot gains platform selectors.
        const dailyAi = await findShippedStyle('daily-ai');
        expect(dailyAi.presentation?.cta).toBe('完整节目见播客 · 搜索「AI 日报」');
        expect(dailyAi.presentation?.ctaByPlatform).toBeUndefined();
        expect(PODCAST_CTA).toBe('完整节目见播客 · 搜索「AI 日报」');
    });

    it('ships salty-pilot with the show CTA and kinetic captions', async () => {
        const style = await findShippedStyle('salty-pilot');
        expect(style.presentation).toEqual({
            captionStyle: 'kinetic',
            brandLabel: '咸话咸说',
            cta: SALTY_CTA,
            aiLabel: 'always',
        });
        // The style carries no platform map: the platform variants are the operator's per-brief text.
        expect(style.presentation?.ctaByPlatform).toBeUndefined();
    });

    it('carries the rendered CTA into the request and every composition, and nothing platform-specific', () => {
        const request = parseExplicitVideoRequest({
            inputKind: 'explicit',
            title: '试播',
            audioPath: '/media/a.wav',
            imagePaths: ['/media/c.png'],
            hostPortraitPath: '/media/h.png',
            outputDir: '/out',
            visualMode: 'hybrid-pip',
            durationTargetSec: 30,
            presentation: { captionStyle: 'kinetic', cta: SHIPINHAO_CTA },
            provider: 'musetalk',
        });
        // The request carries only the rendered text: no platform key, no map. (A presenter mode's
        // `aiLabel: always` is forced by `mergePresentation` on the brief path; a direct request keeps
        // whatever it declared, and the composition mounts the chip regardless.)
        expect(request.presentation.cta).toBe(SHIPINHAO_CTA);
        expect(JSON.stringify(request)).not.toContain('ctaByPlatform');
        expect(JSON.stringify(request)).not.toContain('platform');

        const shared = {
            captions,
            headline: '咸话咸说',
            audioName: 'hook.wav',
            durationSec: 10,
            width: VIDEO.width,
            height: VIDEO.height,
            fps: VIDEO.fps,
            presentation: request.presentation,
        };
        const editorial = buildEditorialProps({ layer: { kind: 'stills', images: ['a.png'] }, ...shared });
        const pip = buildHybridPipProps({
            layer: { kind: 'stills', images: ['a.png'] },
            presenterLayer: { kind: 'clips', clips: ['p.mp4'] },
            ...shared,
        });
        const avatar = buildAvatarProps({ layer: { kind: 'clips', clips: ['p.mp4'] }, ...shared });
        for (const props of [editorial, pip, avatar]) expect(props.cta).toBe(SHIPINHAO_CTA);
        expect(JSON.stringify(pip)).not.toContain('shipinhao');
    });

    it('keeps xhs text for an xhs selector', () => {
        const merged = mergePresentation(
            { brief: { ctaByPlatform: { xhs: XHS_CTA, default: SALTY_CTA } } },
            'editorial',
            'xhs',
        );
        expect(merged.presentation.cta).toBe(XHS_CTA);
        expect(merged.sources.ctaPlatform).toBe('xhs');
    });
});
