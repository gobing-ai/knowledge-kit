import { describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findShippedFormat, findShippedStyle, resolveVideoBrief } from '../src/brief';
import type { RunProcess } from '../src/process';

/**
 * D91 R2/R3 (0455) — the standalone brief loader. The fast tier injects the process seam, so a
 * clip-bound check reads a probed duration without spawning ffprobe; every refusal below is the
 * "no renderer, no GPU" boundary the workflow depends on.
 */

const BRIEF_AUDIO_BYTES = 'RIFF....WAVEfmt ';

/** A brief directory with one audio file, two stills and (optionally) a portrait. */
function briefDir(
    options: { withAudio?: boolean; withImages?: boolean; withPortrait?: boolean; audioBytes?: string } = {},
): { root: string; audio: string; image: string; portrait: string } {
    const root = mkdtempSync(join(tmpdir(), 'kk-video-brief-'));
    mkdirSync(join(root, 'media'), { recursive: true });
    const audio = join(root, 'media', 'episode.wav');
    const image = join(root, 'media', 'cover.png');
    const portrait = join(root, 'media', 'host.png');
    if (options.withAudio !== false) writeFileSync(audio, options.audioBytes ?? BRIEF_AUDIO_BYTES);
    if (options.withImages !== false) writeFileSync(image, 'PNG');
    if (options.withPortrait !== false) writeFileSync(portrait, 'PNG');
    return { root, audio, image, portrait };
}

/** Write a brief.yaml into `root` and return its path. */
function writeBrief(root: string, body: string): string {
    const path = join(root, 'brief.yaml');
    writeFileSync(path, body);
    return path;
}

/** ffprobe stand-in: the probed source length, no spawn. */
const probe =
    (durationSec: string): RunProcess =>
    async (argv) => {
        if (argv[0] !== 'ffprobe') throw new Error(`unexpected spawn: ${argv.join(' ')}`);
        return { code: 0, stdout: `${durationSec}\n`, stderr: '' };
    };

const options = (extra: Record<string, unknown> = {}) => ({
    runProcess: probe('45'),
    env: {} as Record<string, string | undefined>,
    ...extra,
});

describe('resolveVideoBrief — merged fields (AC1)', () => {
    it('defaults an omitted format and style to editorial/neutral and resolves media from the brief', async () => {
        const dir = briefDir();
        const path = writeBrief(
            dir.root,
            ['title: 一个短视频', 'audio: media/episode.wav', 'images: [media/cover.png]'].join('\n'),
        );

        const resolved = await resolveVideoBrief(path, options());

        expect(resolved.format).toBe('editorial');
        expect(resolved.style).toBe('neutral');
        expect(resolved.request.visualMode).toBe('editorial');
        expect(resolved.request.title).toBe('一个短视频');
        // Paths resolve against the brief directory, not the process cwd.
        expect(resolved.request.audioPath).toBe(dir.audio);
        expect(resolved.request.imagePaths).toEqual([dir.image]);
        expect(resolved.request.outputDir).toBe(join(dir.root, 'output'));
        expect(resolved.request.durationTargetSec).toBe(60);
        expect(resolved.request.presentation).toEqual({ captionStyle: 'kinetic', aiLabel: 'off' });
        expect(resolved.request.allowEditorialFallback).toBe(false);
    });

    it('applies brief > style > format > built-in presentation precedence', async () => {
        const dir = briefDir();
        const path = writeBrief(
            dir.root,
            [
                'title: 一个短视频',
                'audio: media/episode.wav',
                'images: [media/cover.png]',
                'style: daily-ai',
                'presentation:',
                '  captionStyle: "off"',
            ].join('\n'),
        );

        const resolved = await resolveVideoBrief(path, options());
        // The style supplies the brand label and CTA; the brief wins on captionStyle.
        expect(resolved.request.presentation).toEqual({
            captionStyle: 'off',
            brandLabel: 'AI 日报',
            cta: '完整节目见播客 · 搜索「AI 日报」',
            aiLabel: 'off',
        });
        expect(resolved.sources.presentation).toEqual({
            captionStyle: 'brief',
            brandLabel: 'style',
            cta: 'style',
            aiLabel: 'builtin',
        });
    });

    it('serializes a single Doc[] request for the executor', async () => {
        const dir = briefDir();
        const path = writeBrief(
            dir.root,
            ['title: 一个短视频', 'audio: media/episode.wav', 'images: [media/cover.png]'].join('\n'),
        );

        const resolved = await resolveVideoBrief(path, options());
        expect(resolved.input).toHaveLength(1);
        expect(resolved.input[0]?.id).toBe('video-gen-request');
        expect(resolved.input[0]?.metadata).toEqual(resolved.request);
        // The envelope survives 0454's own parser, which is the executor's validation.
        expect(resolved.request.inputKind).toBe('explicit');
    });

    it('lets an avatar brief carry a portrait and no stills', async () => {
        const dir = briefDir();
        const path = writeBrief(
            dir.root,
            ['title: 主播口播', 'audio: media/episode.wav', 'format: avatar', 'portrait: media/host.png'].join('\n'),
        );

        const resolved = await resolveVideoBrief(
            path,
            options({ runtimeFile: writeRuntime('provider: musetalk\ncolab:\n  gpu: T4\n') }),
        );
        expect(resolved.request.visualMode).toBe('avatar');
        expect(resolved.request.imagePaths).toEqual([]);
        expect(resolved.request.hostPortraitPath).toBe(dir.portrait);
        expect(resolved.request.provider).toBe('musetalk');
        expect(resolved.request.colab).toEqual({ gpu: 'T4' });
    });
});

describe('resolveVideoBrief — runtime precedence', () => {
    it('lets an explicit runtime_file beat the operator video config', async () => {
        const dir = briefDir();
        const path = writeBrief(
            dir.root,
            ['title: 一个短视频', 'audio: media/episode.wav', 'images: [media/cover.png]'].join('\n'),
        );
        const config = join(dir.root, 'config.yaml');
        writeFileSync(config, 'video:\n  provider: local-ken-burns\n');

        const fromConfig = await resolveVideoBrief(path, options({ env: { KK_CONFIG: config } }));
        expect(fromConfig.request.provider).toBe('local-ken-burns');
        expect(fromConfig.sources.runtime).toBe('config');

        const fromFile = await resolveVideoBrief(
            path,
            options({
                env: { KK_CONFIG: config },
                runtimeFile: writeRuntime('provider: wan21-i2v\nallowEditorialFallback: true\ncolab:\n  gpu: A100\n'),
            }),
        );
        expect(fromFile.sources.runtime).toBe('runtime_file');
        expect(fromFile.request.provider).toBe('wan21-i2v');
        expect(fromFile.request.allowEditorialFallback).toBe(true);
        expect(fromFile.request.colab).toEqual({ gpu: 'A100' });
    });

    it('defaults to no provider and no fallback when neither layer names one', async () => {
        const dir = briefDir();
        const path = writeBrief(
            dir.root,
            ['title: 一个短视频', 'audio: media/episode.wav', 'images: [media/cover.png]'].join('\n'),
        );
        const resolved = await resolveVideoBrief(path, options({ env: { KK_CONFIG: join(dir.root, 'none.yaml') } }));
        expect(resolved.sources.runtime).toBe('default');
        expect(resolved.request.provider).toBeUndefined();
    });
});

describe('resolveVideoBrief — preflight refusals (AC2)', () => {
    const refuse = async (body: string, pattern: RegExp, optionOverrides: Record<string, unknown> = {}) => {
        const dir = briefDir();
        const path = writeBrief(dir.root, body);
        await expect(resolveVideoBrief(path, options(optionOverrides))).rejects.toThrow(pattern);
    };

    it('rejects unknown brief keys and malformed YAML', async () => {
        await refuse(
            'title: t\naudio: media/episode.wav\nimages: [media/cover.png]\nbogus: 1',
            /invalid brief .*bogus|invalid brief/,
        );
        await refuse('title: [unclosed', /brief .* is not readable YAML/);
    });

    it('rejects an unknown format or style preset by name', async () => {
        await refuse(
            'title: t\naudio: media/episode.wav\nimages: [media/cover.png]\nformat: cinema',
            /unknown format preset "cinema" .*shipped: avatar, editorial, hybrid-pip/s,
        );
        await refuse(
            'title: t\naudio: media/episode.wav\nimages: [media/cover.png]\nstyle: neon',
            /unknown style preset "neon" .*shipped: daily-ai, neutral, salty-pilot/s,
        );
    });

    it('rejects a traversal-like preset name instead of reading outside the preset dir', async () => {
        await refuse(
            'title: t\naudio: media/episode.wav\nimages: [media/cover.png]\nformat: ../../etc/passwd',
            /not a valid preset name/,
        );
    });

    it('rejects missing or empty media before any renderer work', async () => {
        const noAudio = briefDir({ withAudio: false });
        await expect(
            resolveVideoBrief(
                writeBrief(noAudio.root, 'title: t\naudio: media/episode.wav\nimages: [media/cover.png]'),
                options(),
            ),
        ).rejects.toThrow(/brief audio .* is missing or unreadable/);

        const emptyAudio = briefDir({ audioBytes: '' });
        await expect(
            resolveVideoBrief(
                writeBrief(emptyAudio.root, 'title: t\naudio: media/episode.wav\nimages: [media/cover.png]'),
                options(),
            ),
        ).rejects.toThrow(/brief audio .* is missing or unreadable/);

        await refuse('title: t\naudio: media/episode.wav\nimages: [media/gone.png]', /brief image 1 .* is missing/);
        await refuse(
            'title: t\naudio: media/episode.wav\nformat: avatar\nportrait: media/gone.png',
            /brief portrait .* is missing/,
            { runtimeFile: writeRuntime('provider: musetalk\ncolab:\n  gpu: T4\n') },
        );
    });

    it('requires a still for editorial and PiP, and a portrait for avatar', async () => {
        await refuse('title: t\naudio: media/episode.wav', /format "editorial" needs at least one image/);
        await refuse(
            'title: t\naudio: media/episode.wav\nformat: hybrid-pip',
            /format "hybrid-pip" needs at least one image/,
            {
                runtimeFile: writeRuntime('provider: musetalk\ncolab:\n  gpu: T4\n'),
            },
        );
        await refuse('title: t\naudio: media/episode.wav\nformat: avatar', /format "avatar" needs a portrait/);
        // A PiP bubble is a MuseTalk overlay: another presenter provider is refused by name.
        await refuse(
            'title: t\naudio: media/episode.wav\nimages: [media/cover.png]\nformat: hybrid-pip\nportrait: media/host.png',
            /overlays a musetalk bubble only/,
            { runtimeFile: writeRuntime('provider: echomimic-v2\ncolab:\n  gpu: A100\n') },
        );
    });

    it('requires a named GPU provider and a GPU class for avatar and GPU editorial runs', async () => {
        await refuse(
            'title: t\naudio: media/episode.wav\nformat: avatar\nportrait: media/host.png',
            /named GPU provider/,
        );
        await refuse(
            'title: t\naudio: media/episode.wav\nformat: avatar\nportrait: media/host.png',
            /needs colab\.gpu/,
            { runtimeFile: writeRuntime('provider: musetalk\n') },
        );
        await refuse('title: t\naudio: media/episode.wav\nimages: [media/cover.png]', /needs colab\.gpu/, {
            runtimeFile: writeRuntime('provider: wan21-i2v\n'),
        });
        await refuse('title: t\naudio: media/episode.wav\nimages: [media/cover.png]', /invalid video runtime/, {
            runtimeFile: writeRuntime('provider: wan21-i2v\ncolab:\n  gpu: V100\n'),
        });
        // An editorial brief whose runtime names a presenter provider is refused by 0454's ladder.
        await refuse('title: t\naudio: media/episode.wav\nimages: [media/cover.png]', /needs visualMode "avatar"/, {
            runtimeFile: writeRuntime('provider: musetalk\ncolab:\n  gpu: T4\n'),
        });
    });

    it('validates an explicit clip against the probed source length', async () => {
        await refuse(
            'title: t\naudio: media/episode.wav\nimages: [media/cover.png]\nclip:\n  startSec: 30\n  endSec: 50',
            /clip ends at 50s but the brief audio is only 45\.0s/,
        );
        await refuse(
            'title: t\naudio: media/episode.wav\nimages: [media/cover.png]\nclip:\n  startSec: 10\n  endSec: 5',
            /clip must end after it starts/,
        );
        // The brief schema owns the non-negative bound; the loader only adds source bounds + order.
        await refuse(
            'title: t\naudio: media/episode.wav\nimages: [media/cover.png]\nclip:\n  startSec: -1\n  endSec: 5',
            /invalid brief .*clip\.startSec/,
        );
        const dir = briefDir();
        const path = writeBrief(
            dir.root,
            [
                'title: t',
                'audio: media/episode.wav',
                'images: [media/cover.png]',
                'clip:',
                '  startSec: 2',
                '  endSec: 12',
            ].join('\n'),
        );
        const resolved = await resolveVideoBrief(path, options());
        expect(resolved.request.hook).toEqual({ startSec: 2, endSec: 12 });
    });

    it('refuses an invalid shipped preset document and a missing runtime file', async () => {
        const presets = mkdtempSync(join(tmpdir(), 'kk-video-presets-'));
        mkdirSync(join(presets, 'formats'), { recursive: true });
        writeFileSync(join(presets, 'formats', 'editorial.yaml'), 'visualMode: cinema');
        const dir = briefDir();
        const path = writeBrief(
            dir.root,
            ['title: t', 'audio: media/episode.wav', 'images: [media/cover.png]'].join('\n'),
        );
        await expect(resolveVideoBrief(path, options({ presetsDir: presets }))).rejects.toThrow(
            /shipped format preset "editorial" is invalid/,
        );
        await expect(resolveVideoBrief(path, options({ runtimeFile: join(dir.root, 'gone.yaml') }))).rejects.toThrow(
            /video runtime .* is missing or unreadable/,
        );
        // A malformed operator config section is refused, not defaulted away.
        const config = join(dir.root, 'config.yaml');
        writeFileSync(config, 'video:\n  provider: hologram\n');
        await expect(resolveVideoBrief(path, options({ env: { KK_CONFIG: config } }))).rejects.toThrow(
            /invalid video config \(video:\)/,
        );
    });

    it('loads the shipped portable presets and refuses an unknown name', async () => {
        const presets = join(import.meta.dir, '..', 'presets');
        expect((await findShippedFormat('editorial', presets)).visualMode).toBe('editorial');
        expect((await findShippedFormat('hybrid-pip', presets)).visualMode).toBe('hybrid-pip');
        expect((await findShippedStyle('neutral', presets)).presentation).toEqual({ captionStyle: 'kinetic' });
        // 0533: the pilot style names the show, not the daily podcast.
        expect((await findShippedStyle('salty-pilot', presets)).presentation).toEqual({
            captionStyle: 'kinetic',
            brandLabel: '咸话咸说',
            cta: '完整节目见播客 · 搜索「咸话咸说」',
            aiLabel: 'always',
        });
        // `constructor` is a name a naive object lookup would resolve.
        await expect(findShippedFormat('constructor', presets)).rejects.toThrow(/unknown format preset/);
    });
});

describe('resolveVideoBrief — presenter windows (0529)', () => {
    /** A PiP brief needs a still, a portrait and a named presenter provider with a GPU class. */
    const pipBrief = (extra: string[] = []): string =>
        [
            'title: 主播口播',
            'audio: media/episode.wav',
            'images: [media/cover.png]',
            'format: hybrid-pip',
            'portrait: media/host.png',
            ...extra,
        ].join('\n');
    const pipOptions = (extra: Record<string, unknown> = {}) =>
        options({ runtimeFile: writeRuntime('provider: musetalk\ncolab:\n  gpu: T4\n'), ...extra });

    it('carries the windows onto the resolved request on the video clock', async () => {
        const dir = briefDir();
        const path = writeBrief(
            dir.root,
            pipBrief(['presenterWindows:', '  - { startSec: 0, endSec: 12 }', '  - startSec: 33', '    endSec: 45']),
        );
        const resolved = await resolveVideoBrief(path, pipOptions());
        expect(resolved.request.visualMode).toBe('hybrid-pip');
        expect(resolved.request.presenterWindows).toEqual([
            { startSec: 0, endSec: 12 },
            { startSec: 33, endSec: 45 },
        ]);
        // R5: the windows never move the reel length.
        expect(resolved.request.durationTargetSec).toBe(60);
        expect(resolved.request.hook).toBeUndefined();
    });

    it('leaves a brief without windows exactly as before (R4)', async () => {
        const dir = briefDir();
        const resolved = await resolveVideoBrief(writeBrief(dir.root, pipBrief()), pipOptions());
        expect(resolved.request.presenterWindows).toBeUndefined();
    });

    it('refuses windows on an editorial or avatar brief by name', async () => {
        const editorial = briefDir();
        await expect(
            resolveVideoBrief(
                writeBrief(
                    editorial.root,
                    [
                        'title: t',
                        'audio: media/episode.wav',
                        'images: [media/cover.png]',
                        'presenterWindows: [{ startSec: 0, endSec: 12 }]',
                    ].join('\n'),
                ),
                options(),
            ),
        ).rejects.toThrow(/presenterWindows need visualMode "hybrid-pip", got "editorial"/);

        const avatar = briefDir();
        await expect(
            resolveVideoBrief(
                writeBrief(
                    avatar.root,
                    [
                        'title: t',
                        'audio: media/episode.wav',
                        'format: avatar',
                        'portrait: media/host.png',
                        'presenterWindows: [{ startSec: 0, endSec: 12 }]',
                    ].join('\n'),
                ),
                pipOptions({ runtimeFile: writeRuntime('provider: musetalk\ncolab:\n  gpu: T4\n') }),
            ),
        ).rejects.toThrow(/presenterWindows need visualMode "hybrid-pip", got "avatar"/);
    });

    it('keeps the window list a strict object (unknown or negative fields fail the parse)', async () => {
        const dir = briefDir();
        await expect(
            resolveVideoBrief(
                writeBrief(dir.root, pipBrief(['presenterWindows: [{ startSec: 0, endSec: 12, fade: 1 }]'])),
                pipOptions(),
            ),
        ).rejects.toThrow(/invalid brief .*presenterWindows\.0/);

        const negative = briefDir();
        await expect(
            resolveVideoBrief(
                writeBrief(negative.root, pipBrief(['presenterWindows: [{ startSec: -1, endSec: 12 }]'])),
                pipOptions(),
            ),
        ).rejects.toThrow(/invalid brief .*presenterWindows\.0\.startSec/);

        const empty = briefDir();
        await expect(
            resolveVideoBrief(writeBrief(empty.root, pipBrief(['presenterWindows: []'])), pipOptions()),
        ).rejects.toThrow(/invalid brief .*presenterWindows/);
    });
});

describe('resolveVideoBrief — AI disclosure label (0532)', () => {
    /** A temp preset root that overrides one shipped name per layer. */
    function presetRoot(files: Record<string, string>): string {
        const root = mkdtempSync(join(tmpdir(), 'kk-video-presets-'));
        for (const [rel, body] of Object.entries(files)) {
            const path = join(root, rel);
            mkdirSync(join(path, '..'), { recursive: true });
            writeFileSync(path, body);
        }
        return root;
    }
    const EDITORIAL_FORMAT = 'visualMode: editorial\n';
    const editorialBrief = (dir: { root: string }, extra: string[] = []): string =>
        writeBrief(
            dir.root,
            ['title: t', 'audio: media/episode.wav', 'images: [media/cover.png]', ...extra].join('\n'),
        );

    it('defaults the editorial label off, so existing reels are unchanged', async () => {
        const dir = briefDir();
        const resolved = await resolveVideoBrief(editorialBrief(dir), options());
        expect(resolved.request.presentation.aiLabel).toBe('off');
        expect(resolved.sources.presentation.aiLabel).toBe('builtin');
    });

    it('resolves the label through brief > style > format', async () => {
        const dir = briefDir();
        const presets = presetRoot({
            'formats/editorial.yaml': `${EDITORIAL_FORMAT}presentation:\n  aiLabel: always\n`,
            'styles/neutral.yaml': 'presentation:\n  aiLabel: always\n',
        });
        const fromFormat = await resolveVideoBrief(editorialBrief(dir), options({ presetsDir: presets }));
        expect(fromFormat.request.presentation.aiLabel).toBe('always');
        expect(fromFormat.sources.presentation.aiLabel).toBe('style');

        const fromBrief = await resolveVideoBrief(
            editorialBrief(dir, ['presentation:', '  aiLabel: "off"']),
            options({ presetsDir: presets }),
        );
        // The brief is the operator's own instruction; it beats the style that asked for the chip.
        expect(fromBrief.request.presentation.aiLabel).toBe('off');
        expect(fromBrief.sources.presentation.aiLabel).toBe('brief');
    });

    it('forces the label on for a presenter mode and refuses an explicit "off"', async () => {
        const dir = briefDir();
        const presets = presetRoot({
            'formats/editorial.yaml': EDITORIAL_FORMAT,
            // The PiP format and the neutral style only need to exist; their own defaults are
            // covered elsewhere.
            'formats/hybrid-pip.yaml': 'visualMode: hybrid-pip\n',
            'styles/neutral.yaml': 'presentation: {}\n',
        });
        const pipOptions = {
            presetsDir: presets,
            runtimeFile: writeRuntime('provider: musetalk\ncolab:\n  gpu: T4\n'),
        };
        const pip = writeBrief(
            dir.root,
            [
                'title: 主播口播',
                'audio: media/episode.wav',
                'images: [media/cover.png]',
                'format: hybrid-pip',
                'portrait: media/host.png',
            ].join('\n'),
        );
        const resolved = await resolveVideoBrief(pip, options(pipOptions));
        expect(resolved.request.presentation.aiLabel).toBe('always');
        expect(resolved.sources.presentation.aiLabel).toBe('mode');

        const refusing = briefDir();
        await expect(
            resolveVideoBrief(
                writeBrief(
                    refusing.root,
                    [
                        'title: 主播口播',
                        'audio: media/episode.wav',
                        'images: [media/cover.png]',
                        'format: hybrid-pip',
                        'portrait: media/host.png',
                        'presentation:',
                        '  aiLabel: "off"',
                    ].join('\n'),
                ),
                options(pipOptions),
            ),
        ).rejects.toThrow(/aiLabel "off" cannot hide the AI生成 label on visualMode "hybrid-pip"/);
    });
});

const dailyBrief = ['title: t', 'audio: media/episode.wav', 'images: [media/cover.png]', 'style: daily-ai'].join('\n');

describe('resolveVideoBrief — salty-pilot style (0533)', () => {
    const styleBrief = (dir: { root: string }, extra: string[] = []): string =>
        writeBrief(
            dir.root,
            [
                'title: 咸话咸说 试播',
                'audio: media/episode.wav',
                'images: [media/cover.png]',
                'style: salty-pilot',
                ...extra,
            ].join('\n'),
        );

    it('supplies the show CTA from the style layer and keeps the chip on', async () => {
        const dir = briefDir();
        const resolved = await resolveVideoBrief(styleBrief(dir), options());
        expect(resolved.request.presentation).toEqual({
            captionStyle: 'kinetic',
            brandLabel: '咸话咸说',
            cta: '完整节目见播客 · 搜索「咸话咸说」',
            aiLabel: 'always',
        });
        expect(resolved.sources.presentation).toEqual({
            captionStyle: 'style',
            brandLabel: 'style',
            cta: 'style',
            aiLabel: 'style',
        });
    });

    it('lets the brief override the style CTA and keeps the daily styles untouched', async () => {
        const dir = briefDir();
        const overridden = await resolveVideoBrief(
            styleBrief(dir, ['presentation:', '  cta: "本集完整版见播客"']),
            options(),
        );
        expect(overridden.request.presentation.cta).toBe('本集完整版见播客');
        expect(overridden.sources.presentation.cta).toBe('brief');

        const daily = briefDir();
        const asBefore = await resolveVideoBrief(writeBrief(daily.root, dailyBrief), options());
        expect(asBefore.request.presentation).toEqual({
            captionStyle: 'kinetic',
            brandLabel: 'AI 日报',
            cta: '完整节目见播客 · 搜索「AI 日报」',
            aiLabel: 'off',
        });
        expect(asBefore.sources.presentation.cta).toBe('style');
    });
});

describe('resolveVideoBrief — clip id (0531 R1)', () => {
    it('copies a ledger clip id onto the resolved request and refuses anything else', async () => {
        const dir = briefDir();
        const withId = writeBrief(
            dir.root,
            ['title: t', 'audio: media/episode.wav', 'images: [media/cover.png]', 'clipId: C0012-02'].join('\n'),
        );
        const resolved = await resolveVideoBrief(withId, options());
        expect(resolved.request.clipId).toBe('C0012-02');

        for (const bad of ['"C12 02"', '"pilot"', '"C0012-2"']) {
            const other = briefDir();
            await expect(
                resolveVideoBrief(
                    writeBrief(
                        other.root,
                        ['title: t', 'audio: media/episode.wav', 'images: [media/cover.png]', `clipId: ${bad}`].join(
                            '\n',
                        ),
                    ),
                    options(),
                ),
            ).rejects.toThrow(/invalid brief .*clipId/);
        }
    });
});

describe('pilot brief templates (0535 R2)', () => {
    const TEMPLATES = ['editorial', 'hybrid-pip', 'avatar'] as const;
    const templatePath = (name: string): string =>
        join(import.meta.dir, '..', 'examples', 'pilot', `${name}.brief.yaml`);
    // The templates name media the repo does not ship; the fixture directory already holds
    // `media/episode.wav`, `media/cover.png` and `media/host.png`, so the template resolves as written.
    const pipRuntime = () => writeRuntime('provider: musetalk\ncolab:\n  gpu: T4\n');

    it.each(TEMPLATES.map((name) => [name]))('resolves the %s template through the shipped resolver', async (name) => {
        const dir = briefDir();
        writeFileSync(join(dir.root, 'brief.yaml'), readFileSync(templatePath(name)));
        const resolved = await resolveVideoBrief(
            join(dir.root, 'brief.yaml'),
            options(name === 'editorial' ? {} : { runtimeFile: pipRuntime() }),
        );

        expect(resolved.style).toBe('salty-pilot');
        expect(resolved.request.clipId).toMatch(/^C\d{4}-\d{2}$/);
        expect(resolved.request.presentation).toMatchObject({
            brandLabel: '咸话咸说',
            cta: '完整节目见播客 · 搜索「咸话咸说」',
        });
        if (name === 'editorial') {
            expect(resolved.request.visualMode).toBe('editorial');
            // The style still forces the disclosure onto the cloned-voice waveform video.
            expect(resolved.request.presentation.aiLabel).toBe('always');
        }
        if (name === 'hybrid-pip') {
            expect(resolved.request.visualMode).toBe('hybrid-pip');
            expect(resolved.request.presenterWindows).toEqual([
                { startSec: 0, endSec: 12 },
                { startSec: 33, endSec: 45 },
            ]);
            expect(resolved.request.imagePaths.length).toBeGreaterThan(0);
        }
        if (name === 'avatar') {
            expect(resolved.request.visualMode).toBe('avatar');
            // One MuseTalk job over the whole clip: the template's window has to stay ≤ 18 s.
            const clip = resolved.request.hook;
            expect(clip).toBeDefined();
            expect((clip?.endSec ?? 0) - (clip?.startSec ?? 0)).toBeLessThanOrEqual(18);
        }
    });
});

/** Write a runtime YAML fragment and return its path. */
function writeRuntime(body: string): string {
    const path = join(mkdtempSync(join(tmpdir(), 'kk-video-runtime-')), 'runtime.yaml');
    writeFileSync(path, body);
    return path;
}
