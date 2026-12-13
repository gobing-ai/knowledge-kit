/**
 * daily-artwork-cache as a module: the two resume seams the daily stages rely on and that the
 * stage-level 0545 suite reaches only through spawned subprocesses.
 *  - renderArtwork: a provider dry run (no image) is preserved without endorsing a reusable asset,
 *    and an image record with no usable path is refused instead of being cached.
 *  - normalizedCover: composes once, serves the cached composite while inputs are unchanged,
 *    writes no cache when compose produced nothing, and refuses a source that changed.
 */
import { describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { artVersions, normalizedCover, renderArtwork } from '../scripts/daily-artwork-cache';

const root = resolve(import.meta.dir, '../../../.works/tmp/test-artwork-cache');
mkdirSync(root, { recursive: true });
// Mirrors the module's own digest contract, which is not exported.
const digest = (data: unknown) => createHash('sha256').update(JSON.stringify(data)).digest('hex');
const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
    'base64',
);
const setup = () => {
    const dir = mkdtempSync(join(root, 'run-'));
    mkdirSync(join(dir, 'art-cache'), { recursive: true });
    return dir;
};
const write = (dir: string, name: string) => {
    const path = join(dir, name);
    writeFileSync(path, png);
    return path;
};

describe('renderArtwork', () => {
    it('keeps a provider dry run on the alias without endorsing a reusable render', () => {
        const dir = setup();
        const alias = join(dir, 'alias.json');
        renderArtwork({
            dir,
            versions: { raw: 'r', derived: 'd' },
            raw: {},
            derived: {},
            card: false,
            alias,
            render: (out) => writeFileSync(out, JSON.stringify({ metadata: { images: [] } })),
        });
        expect(JSON.parse(readFileSync(alias, 'utf8'))).toEqual({ metadata: { images: [] } });
    });

    it('refuses an image record with no usable path', () => {
        const dir = setup();
        expect(() =>
            renderArtwork({
                dir,
                versions: { raw: 'r', derived: 'd' },
                raw: {},
                derived: {},
                card: false,
                alias: join(dir, 'alias.json'),
                render: (out) =>
                    writeFileSync(out, JSON.stringify({ metadata: { images: [{ provider: 'h3-local' }] } })),
            }),
        ).toThrow('missing or invalid local image response');
    });
});

describe('normalizedCover', () => {
    const rendered = () => {
        const dir = setup();
        const raw = write(dir, 'cover-raw.png');
        const derived = { brief: { headline: 'OpenAI 放出 GPT-6.3 Astra' }, crops: [] };
        const identity = {
            key: 'a'.repeat(64),
            attempt: 'original' as const,
            derived: digest([derived, artVersions(false).derived]),
        };
        const layer = join(dir, 'art-cache', identity.key, identity.attempt);
        mkdirSync(layer, { recursive: true });
        const images = [{ path: raw, provider: 'h3-local', model: 'h3', prompt: 'fixture' }];
        writeFileSync(join(layer, 'render.json'), JSON.stringify({ metadata: { images } }));
        const marker = join(layer, identity.derived, 'composite.json');
        return { dir, raw, derived, identity, marker };
    };

    it('composes once, then serves the cached composite while the inputs are unchanged', () => {
        const { dir, raw, derived, identity } = rendered();
        const outputs = [join(dir, 'wide.png'), join(dir, 'social.jpg')];
        let calls = 0;
        const compose = () => {
            calls += 1;
            for (const path of outputs) writeFileSync(path, png);
        };

        normalizedCover(dir, identity, raw, outputs, derived, compose);
        expect(calls).toBe(1);
        for (const path of outputs) rmSync(path);
        normalizedCover(dir, identity, raw, outputs, derived, compose);
        expect(calls).toBe(1);
        expect(outputs.every(existsSync)).toBe(true);
    });

    it('writes no cache when compose produced no outputs', () => {
        const { dir, raw, derived, identity, marker } = rendered();
        normalizedCover(dir, identity, raw, [join(dir, 'wide.png')], derived, () => {});
        expect(existsSync(marker)).toBe(false);
    });

    it('composes without a cache when the artwork identity is unusable', () => {
        const { dir, raw, derived } = rendered();
        let calls = 0;
        normalizedCover(dir, { key: 'not-a-digest' }, raw, [join(dir, 'wide.png')], derived, () => {
            calls += 1;
        });
        expect(calls).toBe(1);
    });

    it('refuses a source that no longer matches the cached render', () => {
        const { dir, derived, identity } = rendered();
        const moved = join(dir, 'cover-raw-moved.png');
        writeFileSync(moved, Buffer.concat([png, png]));
        expect(() => normalizedCover(dir, identity, moved, [join(dir, 'wide.png')], derived, () => {})).toThrow(
            'cover inputs changed; run daily-cover before normalization',
        );
    });
});
