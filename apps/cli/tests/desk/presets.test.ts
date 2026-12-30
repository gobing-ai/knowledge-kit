/**
 * G868 R5 — the read-only preset projection behind `GET /api/desk/presets`.
 *
 * Failure list first:
 * 1. an absent root yields an error instead of an empty family (a fresh workstation has no user
 *    presets at all);
 * 2. a user preset that shadows a shipped one is listed twice, or loses its `user` source;
 * 3. voice registries (maps of profile name → settings) are reported as filenames instead of profile
 *    names;
 * 4. a malformed registry or a non-preset file breaks the whole catalog.
 */
import { describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';
import { collectPresets, PRESET_FAMILIES } from '../../src/desk/presets';

const fs = createNodeFileSystem();

function tempTree(): string {
    return realpathSync(mkdtempSync(join(tmpdir(), 'kk-presets-')));
}

function writeFile(root: string, relative: string, body: string): void {
    const path = join(root, relative);
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, body);
}

describe('collectPresets (G868 R5)', () => {
    it('lists the four families and never throws on a bare tree', async () => {
        const root = tempTree();
        const home = tempTree();
        const catalog = await collectPresets({ packageRoot: root, home, fs });
        expect(PRESET_FAMILIES).toEqual(['image', 'voice', 'music', 'video']);
        expect(Object.keys(catalog).sort()).toEqual(['image', 'music', 'video', 'voice']);
        for (const family of PRESET_FAMILIES) expect(catalog[family]).toEqual([]);
        rmSync(root, { recursive: true, force: true });
        rmSync(home, { recursive: true, force: true });
    });

    it('lists shipped and user presets, with the user copy winning the name', async () => {
        const root = tempTree();
        const home = tempTree();
        writeFile(root, 'plugins/generations/image-gen/presets/formats/cover.yaml', 'name: cover\n');
        writeFile(root, 'plugins/generations/image-gen/presets/styles/editorial.yaml', 'name: editorial\n');
        writeFile(home, '.config/kk/image-presets/styles/editorial.yaml', 'name: editorial\n');
        writeFile(home, '.config/kk/image-presets/styles/mine.yaml', 'name: mine\n');
        // A non-preset file in the same directory is ignored, not fatal.
        writeFile(home, '.config/kk/image-presets/styles/SOURCE.md', '# not a preset\n');

        const catalog = await collectPresets({ packageRoot: root, home, fs });
        expect(catalog.image).toEqual([
            { name: 'cover', source: 'shipped', file: expect.stringContaining('cover.yaml') },
            {
                name: 'editorial',
                source: 'user',
                file: expect.stringContaining('.config/kk/image-presets/styles/editorial.yaml'),
            },
            { name: 'mine', source: 'user', file: expect.stringContaining('mine.yaml') },
        ]);
        rmSync(root, { recursive: true, force: true });
        rmSync(home, { recursive: true, force: true });
    });

    it('reads music and video families from their shipped roots', async () => {
        const root = tempTree();
        const home = tempTree();
        writeFile(root, 'plugins/generations/music-gen/presets/formats/song.yaml', 'name: song\n');
        writeFile(root, 'plugins/generations/music-gen/presets/themes/warm.yaml', 'name: warm\n');
        writeFile(root, 'plugins/generations/video-gen/presets/formats/editorial.yaml', 'name: editorial\n');
        const catalog = await collectPresets({ packageRoot: root, home, fs });
        expect(catalog.music.map((entry) => entry.name)).toEqual(['song', 'warm']);
        expect(catalog.video.map((entry) => entry.name)).toEqual(['editorial']);
        rmSync(root, { recursive: true, force: true });
        rmSync(home, { recursive: true, force: true });
    });

    it('reports voice profile names from the registries, user overriding shipped', async () => {
        const root = tempTree();
        const home = tempTree();
        writeFile(
            root,
            'plugins/generations/gemini-tts/profiles.json',
            JSON.stringify({ 'robin-news': {}, shared: {} }),
        );
        // B9 / 0584: the shipped voice profile list comes from the voice engine registry.
        writeFile(
            root,
            'plugins/kk/scripts/voice-engines.json',
            JSON.stringify({
                floorRate: { charsPerSecond: 6.0 },
                engines: [
                    {
                        name: 'gemini',
                        plugin: 'gemini-tts',
                        profiles: 'plugins/generations/gemini-tts/profiles.json',
                        rates: { fit: { charsPerSecond: 4.95 }, ceiling: { charsPerSecond: 5.4 } },
                    },
                ],
            }),
        );
        writeFile(home, '.config/kk/voices/gemini-tts-profiles.json', JSON.stringify({ shared: {}, mine: {} }));
        // A malformed registry is skipped, never fatal.
        writeFile(home, '.config/kk/voices/broken-profiles.json', 'not json');
        const catalog = await collectPresets({ packageRoot: root, home, fs });
        // Names are listed alphabetically; `shared` exists in both registries and the user copy wins.
        expect(catalog.voice).toEqual([
            { name: 'mine', source: 'user', file: expect.stringContaining('gemini-tts-profiles.json') },
            { name: 'robin-news', source: 'shipped', file: expect.stringContaining('gemini-tts/profiles.json') },
            { name: 'shared', source: 'user', file: expect.stringContaining('gemini-tts-profiles.json') },
        ]);
        rmSync(root, { recursive: true, force: true });
        rmSync(home, { recursive: true, force: true });
    });
});
