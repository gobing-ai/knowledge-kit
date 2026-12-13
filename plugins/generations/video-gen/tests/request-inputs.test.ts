import { describe, expect, it } from 'bun:test';
import { chmodSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { resolveRenderInput, resolveVideoInputs } from '../src/inputs';
import { resolveHookWindow, resolveStandaloneWindow } from '../src/layout';
import { runtimeRunProcess } from '../src/process';
import {
    parseExplicitVideoRequest,
    parseVideoGenRequest,
    parseVideoGenRequestInput,
    SHIPPED_VISUAL_MODES,
} from '../src/request';
import { localKenBurns, prepareVisualLayer, resolveVisualProvider } from '../src/visual-provider';
import { makeFixtureRun, makeStandaloneBrief } from './fixtures';

/**
 * AC5 (R6) + R2 (AC4) — request validation, daily-run input resolution and provider selection all
 * fail closed (or succeed) before anything is spawned.
 */

describe('parseVideoGenRequest', () => {
    const base = { workDir: '/works/daily/20261126', runDate: '20261126', visualMode: 'editorial' };

    it('accepts an editorial request, with an optional hook window', () => {
        expect(parseVideoGenRequest(base)).toEqual(base);
        expect(parseVideoGenRequest({ ...base, hook: { startSec: 0, endSec: 50 } })).toMatchObject({
            hook: { startSec: 0, endSec: 50 },
        });
        // 0452 ships the avatar modes; the guard now only refuses unknown values.
        expect(SHIPPED_VISUAL_MODES).toEqual(['editorial', 'avatar', 'hybrid-pip']);
    });

    it('rejects an unknown mode, a bad run date and stray keys', () => {
        expect(() => parseVideoGenRequest({ ...base, visualMode: 'hologram' })).toThrow(/invalid request/);
        expect(() => parseVideoGenRequest({ ...base, runDate: '2026-11-26' })).toThrow(/runDate/);
        // An avatar provider on an editorial reel is refused (it drives the presenter shells).
        expect(() => parseVideoGenRequest({ ...base, provider: 'musetalk' })).toThrow(/needs visualMode "avatar"/);
        expect(() => parseVideoGenRequest({ ...base, provider: 'echomimic-v2' })).toThrow(/needs visualMode "avatar"/);
        expect(() => parseVideoGenRequest({ ...base, bogus: true })).toThrow(/invalid request/);
        expect(parseVideoGenRequest({ ...base, provider: 'wan21-i2v' })).toMatchObject({ provider: 'wan21-i2v' });
        expect(
            parseVideoGenRequest({ ...base, provider: 'wan21-i2v', colab: { gpu: 'A100', maxMonthlyCcu: 120 } }),
        ).toMatchObject({ colab: { gpu: 'A100', maxMonthlyCcu: 120 } });
        expect(() => parseVideoGenRequest({ ...base, colab: { gpu: 'V100' } })).toThrow(/invalid request/);
        // 0452 lifts the avatar guard: those modes are now accepted when they carry a portrait.
        expect(
            parseVideoGenRequest({ ...base, visualMode: 'avatar', hostPortraitPath: '/tmp/host.png' }),
        ).toMatchObject({
            visualMode: 'avatar',
            provider: 'musetalk',
        });
        expect(() => parseVideoGenRequest({ ...base, visualMode: 'avatar' })).toThrow(/hostPortraitPath/);
    });
});

describe('parseVideoGenRequestInput', () => {
    const request = { workDir: '/works/daily/20261126', runDate: '20261126', visualMode: 'editorial' };

    it('reads the daily request from Doc[0].metadata, which is what kk executor run accepts', () => {
        const docs = [{ id: 'video-gen-request', body: '', metadata: request }];
        expect(parseVideoGenRequestInput(docs)).toEqual({ inputKind: 'daily', request });
    });

    it('still accepts a bare request object for a direct run', () => {
        expect(parseVideoGenRequestInput(request)).toEqual({ inputKind: 'daily', request });
    });

    it('routes on the inputKind discriminator and rejects an unknown one', () => {
        const brief = { ...makeStandaloneBrief(), imagePaths: ['cover.png'] };
        expect(parseVideoGenRequestInput([{ id: 'brief', body: '', metadata: brief }], '/briefs')).toEqual({
            inputKind: 'explicit',
            request: expect.objectContaining({ inputKind: 'explicit', title: 'A short reel' }),
        });
        expect(() => parseVideoGenRequestInput({ ...request, inputKind: 'legacy' })).toThrow(/unknown inputKind/);
        // No discriminator routes through the strict daily parser, which names the stray keys.
        const withoutDiscriminator: Record<string, unknown> = { ...brief };
        delete withoutDiscriminator.inputKind;
        expect(() => parseVideoGenRequestInput(withoutDiscriminator)).toThrow(/invalid request/);
    });

    it('fails closed on an empty array or a Doc without metadata', () => {
        expect(() => parseVideoGenRequestInput([])).toThrow(/first entry carries the request/);
        expect(() => parseVideoGenRequestInput([null])).toThrow(/first entry carries the request/);
        expect(() => parseVideoGenRequestInput([{ id: 'x', body: '' }])).toThrow(/carries no metadata/);
    });
});

describe('resolveVideoInputs', () => {
    it('resolves the prep-content audio, cover, plan and ordered cards', async () => {
        const run = makeFixtureRun({ withCards: true });
        const inputs = await resolveVideoInputs(run.workDir, run.runDate);
        expect(inputs.audioPath).toBe(run.audioPath);
        expect(inputs.coverPath).toBe(run.coverPath);
        expect(inputs.planPath).toBe(run.planPath);
        expect(inputs.cardPaths).toEqual([run.cardPath as string]);
        expect(inputs.plan.headline).toBe('AI 日报 1126');
        expect(inputs.plan.tags).toEqual(['ai', 'daily']);
        expect(inputs.plan.items.map((item) => item.id)).toEqual(['n1', 'n2']);
    });

    it('falls back to the voice content audio when publish-prep carries none', async () => {
        const run = makeFixtureRun({ withPrepContent: false, audioInVoiceContent: true });
        expect((await resolveVideoInputs(run.workDir, run.runDate)).audioPath).toBe(run.audioPath);
        writeFileSync(
            join(run.workDir, '30-audio', `${run.runDate}_11_generate_content.json`),
            JSON.stringify({ metadata: { mp3Path: run.audioPath } }),
        );
        expect((await resolveVideoInputs(run.workDir, run.runDate)).audioPath).toBe(run.audioPath);
    });

    it('fails closed on missing audio, a missing audio file, a missing cover and a bad plan', async () => {
        const noAudio = makeFixtureRun({ withPrepContent: false });
        await expect(resolveVideoInputs(noAudio.workDir, noAudio.runDate)).rejects.toThrow(/no episode audio recorded/);

        const unreadable = makeFixtureRun();
        writeFileSync(
            join(unreadable.workDir, '31-publish', `${unreadable.runDate}_13_publish-prep_content.json`),
            JSON.stringify({ metadata: { audioFile: join(unreadable.workDir, 'gone.wav') } }),
        );
        await expect(resolveVideoInputs(unreadable.workDir, unreadable.runDate)).rejects.toThrow(
            /missing or unreadable/,
        );
        writeFileSync(
            join(unreadable.workDir, '31-publish', `${unreadable.runDate}_13_publish-prep_content.json`),
            JSON.stringify({ metadata: { audioFile: unreadable.workDir } }),
        );
        await expect(resolveVideoInputs(unreadable.workDir, unreadable.runDate)).rejects.toThrow(
            /missing or unreadable/,
        );

        const locked = makeFixtureRun();
        chmodSync(locked.audioPath, 0o000);
        try {
            await expect(resolveVideoInputs(locked.workDir, locked.runDate)).rejects.toThrow(/missing or unreadable/);
        } finally {
            chmodSync(locked.audioPath, 0o600);
        }

        const noCover = makeFixtureRun({ withCover: false });
        await expect(resolveVideoInputs(noCover.workDir, noCover.runDate)).rejects.toThrow(/cover artwork not found/);

        const noPlan = makeFixtureRun({ withPlan: false });
        await expect(resolveVideoInputs(noPlan.workDir, noPlan.runDate)).rejects.toThrow(/script plan not found/);

        const emptyPlan = makeFixtureRun();
        writeFileSync(emptyPlan.planPath, JSON.stringify({ version: 1, items: [{ lead: 'no id' }] }));
        await expect(resolveVideoInputs(emptyPlan.workDir, emptyPlan.runDate)).rejects.toThrow(/no usable items/);
    });
});

describe('visual provider', () => {
    it('hands the shell the stills in order', async () => {
        const layer = await localKenBurns.prepare({ images: ['cover.png', 'card.png'] });
        expect(layer).toEqual({ kind: 'stills', images: ['cover.png', 'card.png'] });
        expect(resolveVisualProvider('editorial').id).toBe('local-ken-burns');
    });

    it('fails closed on an empty still set or an unwired mode', async () => {
        await expect(localKenBurns.prepare({ images: [] })).rejects.toThrow(/at least one still/);
        expect(() => resolveVisualProvider('avatar')).toThrow(/no local provider/);
    });
});

describe('runtimeRunProcess', () => {
    it('returns the exit code and captured streams', async () => {
        const ok = await runtimeRunProcess(['/bin/sh', '-c', 'printf hi']);
        expect(ok.code).toBe(0);
        expect(ok.stdout).toBe('hi');

        const failing = await runtimeRunProcess(['/bin/sh', '-c', 'printf bad >&2; exit 3']);
        expect(failing.code).toBe(3);
        expect(failing.stderr).toBe('bad');
    });

    it('honours an explicit environment', async () => {
        const result = await runtimeRunProcess(['/bin/sh', '-c', 'printf %s "$KK_TEST"'], { env: { KK_TEST: 'yes' } });
        expect(result.stdout).toBe('yes');
    });
});

describe('explicit brief (D91 R1)', () => {
    it('resolves every path against the brief directory and rejects unknown keys', () => {
        const parsed = parseExplicitVideoRequest(
            {
                inputKind: 'explicit',
                title: 'A short reel',
                audioPath: 'audio.wav',
                imagePaths: ['cover.png', 'card.png'],
                outputDir: 'out',
                visualMode: 'editorial',
                durationTargetSec: 20,
                presentation: { captionStyle: 'off' },
            },
            '/briefs/one',
        );
        expect(parsed.audioPath).toBe('/briefs/one/audio.wav');
        expect(parsed.imagePaths).toEqual(['/briefs/one/cover.png', '/briefs/one/card.png']);
        expect(parsed.outputDir).toBe('/briefs/one/out');
        expect(parsed.presentation).toEqual({ captionStyle: 'off' });

        expect(() =>
            parseExplicitVideoRequest({ ...makeStandaloneBrief(), imagePaths: ['c.png'], bogus: 1 }, '/b'),
        ).toThrow(/invalid explicit request/);
        // The mode/provider ladder is shared with the daily parser.
        expect(() => parseExplicitVideoRequest({ ...makeStandaloneBrief(), provider: 'musetalk' }, '/b')).toThrow(
            /needs visualMode "avatar"/,
        );
        // Paths resolve before the ladder runs, so the portrait fails on its extension, not its form.
        expect(() =>
            parseExplicitVideoRequest(
                { ...makeStandaloneBrief(), visualMode: 'avatar', hostPortraitPath: 'host.txt' },
                '/b',
            ),
        ).toThrow(/must be an image/);
        expect(() => parseExplicitVideoRequest({ ...makeStandaloneBrief(), visualMode: 'avatar' }, '/b')).toThrow(
            /requires hostPortraitPath/,
        );
    });

    it('accepts presenter windows only on a hybrid-pip brief (0529 R1)', () => {
        const parsed = parseExplicitVideoRequest(
            { ...makeStandaloneBrief({ visualMode: 'hybrid-pip', presenterWindows: [{ startSec: 0, endSec: 12 }] }) },
            '/b',
        );
        expect(parsed.presenterWindows).toEqual([{ startSec: 0, endSec: 12 }]);
        // The window shape itself is strict and bounded; order/overlap/length are judged at render.
        expect(() =>
            parseExplicitVideoRequest(
                {
                    ...makeStandaloneBrief({
                        visualMode: 'hybrid-pip',
                        presenterWindows: [{ startSec: -1, endSec: 12 }],
                    }),
                },
                '/b',
            ),
        ).toThrow(/invalid explicit request.*presenterWindows\.0\.startSec/);
        // An empty window list would read as "no bubble" but render a full-length one: refuse it.
        expect(() =>
            parseExplicitVideoRequest(
                { ...makeStandaloneBrief({ visualMode: 'hybrid-pip', presenterWindows: [] }) },
                '/b',
            ),
        ).toThrow(/invalid explicit request.*presenterWindows/);
    });

    it('refuses presenter windows on an editorial or avatar request by name', () => {
        expect(() =>
            parseExplicitVideoRequest(
                { ...makeStandaloneBrief({ presenterWindows: [{ startSec: 0, endSec: 12 }] }) },
                '/b',
            ),
        ).toThrow(/presenterWindows need visualMode "hybrid-pip", got "editorial"/);
        expect(() =>
            parseExplicitVideoRequest(
                {
                    ...makeStandaloneBrief({ visualMode: 'avatar' }),
                    presenterWindows: [{ startSec: 0, endSec: 12 }],
                },
                '/b',
            ),
        ).toThrow(/presenterWindows need visualMode "hybrid-pip", got "avatar"/);
    });

    it('normalizes a standalone brief into the shared render input', async () => {
        const brief = makeStandaloneBrief();
        const input = await resolveRenderInput({ inputKind: 'explicit', request: brief });
        expect(input.inputKind).toBe('explicit');
        expect(input.imagePaths).toEqual(brief.imagePaths);
        expect(input.coverPath).toBe(brief.imagePaths[0]);
        expect(input.title).toBe('A short reel');
        expect(input.body).toBe('A short reel');
        expect(input.tags).toEqual([]);
        expect(input.presentation).toEqual({ captionStyle: 'off', brandLabel: 'KK' });
        expect(input.durationTargetSec).toBe(20);
        expect(input.allowEditorialFallback).toBe(false);
        expect(input.artifacts.hookPath).toBe(join(brief.outputDir, 'hook.wav'));
        expect(input.artifacts.wordsPath).toBe(join(brief.outputDir, 'words.json'));
        expect(input.artifacts.videoPath).toBe(join(brief.outputDir, 'video.mp4'));
        expect(input.artifacts.publicDir).toBe(join(brief.outputDir, 'public'));
    });

    it('fails closed on a missing audio or image before any spawn', async () => {
        const brief = makeStandaloneBrief();
        await expect(
            resolveRenderInput({
                inputKind: 'explicit',
                request: { ...brief, audioPath: join(brief.outputDir, 'gone.wav') },
            }),
        ).rejects.toThrow(/standalone audio .* is missing or unreadable/);
        await expect(
            resolveRenderInput({
                inputKind: 'explicit',
                request: { ...brief, imagePaths: [join(brief.outputDir, 'gone.png')] },
            }),
        ).rejects.toThrow(/standalone image 1 .* is missing or unreadable/);
    });

    it('keeps the daily adapter normalized shape (R2)', async () => {
        const run = makeFixtureRun({ withCards: true });
        const input = await resolveRenderInput({
            inputKind: 'daily',
            request: { workDir: run.workDir, runDate: run.runDate, visualMode: 'editorial' },
        });
        expect(input.imagePaths).toEqual([run.coverPath, run.cardPath as string]);
        expect(input.title).toBe('AI 日报 1126');
        expect(input.tags).toEqual(['ai', 'daily']);
        expect(input.presentation).toEqual({ captionStyle: 'kinetic' });
        expect(input.allowEditorialFallback).toBe(true);
        expect(input.artifacts.hookPath).toBe(join(run.workDir, '32-video', `${run.runDate}_hook.wav`));
    });
});

describe('standalone clip window (D91 R1)', () => {
    it('takes the head of the source up to the duration target', () => {
        expect(resolveStandaloneWindow({ hook: undefined, durationTargetSec: 20, sourceDurationSec: 90 })).toEqual({
            startSec: 0,
            endSec: 20,
            durationSec: 20,
        });
        expect(resolveStandaloneWindow({ hook: undefined, durationTargetSec: 20, sourceDurationSec: 12 })).toEqual({
            startSec: 0,
            endSec: 12,
            durationSec: 12,
        });
    });

    it('accepts an ordered window inside the source and rejects everything else', () => {
        const base = { durationTargetSec: 20, sourceDurationSec: 30 };
        expect(resolveStandaloneWindow({ ...base, hook: { startSec: 2, endSec: 14 } })).toEqual({
            startSec: 2,
            endSec: 14,
            durationSec: 12,
        });
        expect(() => resolveStandaloneWindow({ ...base, hook: { startSec: 14, endSec: 12 } })).toThrow(
            /must end after it starts/,
        );
        expect(() => resolveStandaloneWindow({ ...base, hook: { startSec: -1, endSec: 12 } })).toThrow(
            /startSec must be >= 0/,
        );
        expect(() => resolveStandaloneWindow({ ...base, hook: { startSec: 0, endSec: 31 } })).toThrow(
            /standalone audio is only 30.0s/,
        );
        expect(() => resolveStandaloneWindow({ ...base, durationTargetSec: 0 })).toThrow(/durationTargetSec/);
        expect(() => resolveStandaloneWindow({ ...base, sourceDurationSec: 0 })).toThrow(/source duration/);
        // The daily cadence is untouched: 45–60s still applies there.
        expect(resolveHookWindow(undefined, 52.5).durationSec).toBe(52.5);
    });
});

describe('standalone editorial fallback policy (D91 R1)', () => {
    const images = ['/tmp/cover.png'];

    it('propagates a GPU failure when the brief did not request a fallback', async () => {
        await expect(
            prepareVisualLayer({
                mode: 'editorial',
                providerId: 'wan21-i2v',
                images,
                allowFallback: false,
                wan21: {
                    runJob: async () => ({
                        ok: false,
                        outputs: [],
                        durationSec: 0,
                        cache: 'local' as const,
                        estimatedCcu: 0,
                        error: 'colab refused: budget',
                    }),
                    outputDir: '/tmp/out',
                    runDate: 'standalone',
                    script: '/p/colab_wan21_i2v.py',
                    remoteDir: '/content/kk-video',
                },
            }),
        ).rejects.toThrow(/colab refused: budget/);
        // Without Colab options the standalone path refuses rather than silently rendering locally.
        await expect(
            prepareVisualLayer({ mode: 'editorial', providerId: 'wan21-i2v', images, allowFallback: false }),
        ).rejects.toThrow(/fallback was not requested/);
    });

    it('still falls back for the daily path', async () => {
        const prepared = await prepareVisualLayer({
            mode: 'editorial',
            providerId: 'wan21-i2v',
            images,
            allowFallback: true,
            wan21: {
                runJob: async () => ({
                    ok: false,
                    outputs: [],
                    durationSec: 0,
                    cache: 'local' as const,
                    estimatedCcu: 0,
                    error: 'colab refused: budget',
                }),
                outputDir: '/tmp/out',
                runDate: '20261126',
                script: '/p/colab_wan21_i2v.py',
                remoteDir: '/content/kk-video',
            },
        });
        expect(prepared.providerId).toBe('local-ken-burns');
        expect(prepared.fallbackUsed).toBe(true);
    });
});
