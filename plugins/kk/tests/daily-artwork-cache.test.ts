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
import { artVersions, normalizedCover, renderArtwork, withArtLock } from '../scripts/daily-artwork-cache';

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

describe('artVersions review separation', () => {
    it('keeps render identity independent of reviewer policy env and review version', () => {
        const card = artVersions(true).derived;
        const cover = artVersions(false).derived;
        const saved = {
            reviewer: process.env.KK_DAILY_VISUAL_REVIEWER,
            version: process.env.KK_DAILY_VISUAL_REVIEW_VERSION,
        };
        try {
            process.env.KK_DAILY_VISUAL_REVIEWER = '/tmp/other-reviewer';
            process.env.KK_DAILY_VISUAL_REVIEW_VERSION = 'changed';
            expect(artVersions(true).derived).toBe(card);
            expect(artVersions(false).derived).toBe(cover);
        } finally {
            if (saved.reviewer === undefined) delete process.env.KK_DAILY_VISUAL_REVIEWER;
            else process.env.KK_DAILY_VISUAL_REVIEWER = saved.reviewer;
            if (saved.version === undefined) delete process.env.KK_DAILY_VISUAL_REVIEW_VERSION;
            else process.env.KK_DAILY_VISUAL_REVIEW_VERSION = saved.version;
        }
    });

    it('reuses a cached composite when only reviewer policy env changes', () => {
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
        writeFileSync(join(layer, 'render.json'), JSON.stringify({ metadata: { images: [{ path: raw }] } }));
        const outputs = [join(dir, 'wide.png'), join(dir, 'social.jpg')];
        let calls = 0;
        const compose = () => {
            calls += 1;
            for (const path of outputs) writeFileSync(path, png);
        };
        normalizedCover(dir, identity, raw, outputs, derived, compose);
        for (const path of outputs) rmSync(path);
        const saved = {
            reviewer: process.env.KK_DAILY_VISUAL_REVIEWER,
            version: process.env.KK_DAILY_VISUAL_REVIEW_VERSION,
        };
        try {
            process.env.KK_DAILY_VISUAL_REVIEWER = join(dir, 'other-reviewer');
            process.env.KK_DAILY_VISUAL_REVIEW_VERSION = 'changed';
            normalizedCover(dir, identity, raw, outputs, derived, compose);
        } finally {
            if (saved.reviewer === undefined) delete process.env.KK_DAILY_VISUAL_REVIEWER;
            else process.env.KK_DAILY_VISUAL_REVIEWER = saved.reviewer;
            if (saved.version === undefined) delete process.env.KK_DAILY_VISUAL_REVIEW_VERSION;
            else process.env.KK_DAILY_VISUAL_REVIEW_VERSION = saved.version;
        }
        expect(calls).toBe(1);
        expect(outputs.every(existsSync)).toBe(true);
    });
});

describe('withArtLock and card render reuse', () => {
    it('runs work under the artwork lease lock and directly without a dir', () => {
        const dir = setup();
        let nested = false;
        withArtLock(dir, () => {
            nested = existsSync(join(dir, 'art-cache', 'lease.sqlite'));
        });
        expect(nested).toBe(true);
        let direct = false;
        withArtLock(undefined, () => {
            direct = true;
        });
        expect(direct).toBe(true);
    });

    it('copy-composes a changed derived view from the preserved raw render', () => {
        const dir = setup();
        const raw = write(dir, 'card-raw.png');
        const versions = { raw: 'raw-v', derived: 'derived-new' };
        const key = digest([{}, versions.raw]);
        const current = join(dir, 'art-cache', key, 'original');
        mkdirSync(current, { recursive: true });
        const rawPath = write(dir, 'card-original-raw.png');
        const finalPath = write(dir, 'card-original.png');
        writeFileSync(
            join(current, 'launch.json'),
            JSON.stringify({ key, attempt: 'original', derived: 'derived-old' }),
        );
        writeFileSync(
            join(current, 'render.json'),
            JSON.stringify({
                metadata: { images: [{ path: finalPath, illustration: { path: rawPath } }] },
            }),
        );
        const alias = join(dir, 'alias.json');
        let composed = 0;
        renderArtwork({
            dir,
            versions,
            raw: {},
            derived: {},
            card: true,
            alias,
            render: (out, _correction, reuse) => {
                composed += 1;
                const imagePath = `${out}.png`;
                writeFileSync(imagePath, png);
                writeFileSync(
                    out,
                    JSON.stringify({ metadata: { images: [{ path: imagePath, illustration: reuse }] } }),
                );
            },
        });
        expect(composed).toBe(1);
        const output = JSON.parse(readFileSync(alias, 'utf8')) as {
            metadata: { artwork: { derived: string } };
        };
        expect(output.metadata.artwork.derived).toBe(digest([{}, versions.derived]));
        expect(existsSync(raw)).toBe(true);
    });
});
