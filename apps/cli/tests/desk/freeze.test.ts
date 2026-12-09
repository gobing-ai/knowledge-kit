import { afterAll, describe, expect, it } from 'bun:test';
import { join } from 'node:path';
import { freezeDeskArticle } from '../../src/desk/freeze';
import { bodyDigest } from '../../src/desk/quality';
import { BundleSchema, planPublishMatrix } from '../../src/publish-matrix';
import { captureOutput } from '../capture';
import { cleanupEnv, fs, openEnv } from './helpers';

afterAll(cleanupEnv);

async function withArticle() {
    const env = await openEnv();
    const item = await env.store.createItem({
        title: 'Frozen title',
        body: '# Frozen title\n\nbody\n',
        slug: 'frozen',
    });
    return { env, item, articlesDir: join(env.worksDir, 'kk-desk', 'articles') };
}

describe('freezeDeskArticle', () => {
    it('writes a schema-valid bundle with one hashed variant', async () => {
        const { env, item, articlesDir } = await withArticle();
        const result = await freezeDeskArticle(env.store, {
            itemId: item.id,
            articlesDir,
            fs,
            now: () => new Date(2026, 11, 6),
        });
        expect(result.workDir).toBe(join(articlesDir, 'frozen'));
        expect(result.bundlePath.endsWith('bundle.json')).toBe(true);
        expect(result.variants.article).toHaveLength(64);

        const bundle = BundleSchema.parse(JSON.parse(await fs.readFile(result.bundlePath)));
        expect(bundle.runId).toBe(item.id);
        expect(bundle.runDate).toBe('20261206');
        expect(bundle.contentType).toBe('article');
        // Variant files sit beside `bundle.json`, because the publish matrix resolves each variant
        // path against the bundle's own directory (0512 R1).
        expect(bundle.variants.article?.path).toBe('variants/article.json');
        const variantPath = join(result.workDir, '4-publish', 'variants', 'article.json');
        expect(await fs.readFile(variantPath)).toContain('"body": "# Frozen title\\n\\nbody\\n"');
    });

    it('adapts requested locales into their own hashed variants', async () => {
        const { env, item, articlesDir } = await withArticle();
        const result = await freezeDeskArticle(env.store, {
            itemId: item.id,
            articlesDir,
            fs,
            locales: ['en'],
            adapt: { adapt: async ({ title }) => ({ title, body: 'translated body' }) },
        });
        expect(Object.keys(result.variants).sort()).toEqual(['article', 'en-article']);
        const adapted = JSON.parse(
            await fs.readFile(join(result.workDir, '4-publish', 'variants', 'en-article.json')),
        ) as { body: string; metadata?: { locale?: string } };
        expect(adapted.body.startsWith('# Frozen title')).toBe(true);
        expect(adapted.body).toContain('translated body');
        expect(adapted.metadata?.locale).toBe('en');
    });

    it('carries the quality verdict as safety evidence', async () => {
        const { env, item, articlesDir } = await withArticle();
        const result = await freezeDeskArticle(env.store, {
            itemId: item.id,
            articlesDir,
            fs,
            quality: { status: 'pass', verdicts: [{ skill: 'content-judge', verdict: 'PASS', findings: [] }] },
        });
        const bundle = BundleSchema.parse(JSON.parse(await fs.readFile(result.bundlePath)));
        expect(bundle.safety?.status).toBe('pass');
        expect(bundle.safety?.variants.article).toBe(result.variants.article ?? '');
    });

    it('refuses to freeze a blocked article, an unfrozen one, and a locale without an adapter', async () => {
        const { env, item, articlesDir } = await withArticle();
        await expect(
            freezeDeskArticle(env.store, {
                itemId: item.id,
                articlesDir,
                fs,
                quality: { status: 'exclude', verdicts: [] },
            }),
        ).rejects.toThrow(/did not pass/);
        await expect(
            freezeDeskArticle(env.store, { itemId: item.id, articlesDir, fs, locales: ['en'] }),
        ).rejects.toThrow(/without an adapt runner/);
        await expect(freezeDeskArticle(env.store, { itemId: 'absent', articlesDir, fs })).rejects.toThrow(
            /unknown item/,
        );
        const empty = await env.store.createItem({ title: 'empty' });
        await expect(freezeDeskArticle(env.store, { itemId: empty.id, articlesDir, fs })).rejects.toThrow(/no article/);
    });
});

describe('frozen desk bundle → publish matrix (0512 R1/R3)', () => {
    it('plans cleanly against the shipped desk-article preset', async () => {
        const { env, item, articlesDir } = await withArticle();
        const result = await freezeDeskArticle(env.store, {
            itemId: item.id,
            articlesDir,
            fs,
            quality: { status: 'pass', verdicts: [{ skill: 'content-judge', verdict: 'PASS', findings: [] }] },
            now: () => new Date(2026, 11, 7),
        });

        const out = captureOutput();
        try {
            const exitCode = await planPublishMatrix(
                [
                    result.workDir,
                    '--bundle',
                    result.bundlePath,
                    '--preset',
                    'desk-article',
                    '--window',
                    'after-generate',
                    '--dummy',
                ],
                { projectRoot: join(import.meta.dir, '../../../..') },
            );
            expect(exitCode, out.readErr()).toBe(0);
        } finally {
            out.restore();
        }

        const plan = JSON.parse(await fs.readFile(join(result.workDir, '4-publish', 'plan.after-generate.json'))) as {
            presetName: string;
            rows: { id: string; mode: string; payloadPath: string }[];
        };
        expect(plan.presetName).toBe('desk-article');
        expect(plan.rows).toHaveLength(1);
        expect(plan.rows[0]).toMatchObject({ id: 'surfdash-pub', mode: 'dummy' });
        expect(JSON.stringify(plan)).toContain('variants/article.json');
    });
});

describe('image items freeze as an image payload (0513)', () => {
    it('writes the cards variant with the rendered file and the overlay', async () => {
        const env = await openEnv();
        const item = await env.store.createItem({
            title: 'Card item',
            body: '# Card item\n\ncaption',
            slug: 'card-item',
            outputType: 'image',
        });
        await env.store.updateItem(item.id, {
            coverJson: JSON.stringify({ cover: 'a lamp', coverText: 'Overlay', coverFilename: 'cover-raw.png' }),
        });
        const articlesDir = join(env.worksDir, 'kk-desk', 'articles');
        const result = await freezeDeskArticle(env.store, { itemId: item.id, articlesDir, fs });

        expect(Object.keys(result.variants)).toEqual(['cards']);
        const variant = JSON.parse(await fs.readFile(join(result.workDir, '4-publish', 'variants', 'cards.json'))) as {
            format: string;
            metadata: { images?: string[]; coverText?: string; itemId: string };
        };
        expect(variant.format).toBe('image');
        expect(variant.metadata.images).toEqual(['cover-raw.png']);
        expect(variant.metadata.coverText).toBe('Overlay');
        expect(variant.metadata.itemId).toBe(item.id);
    });

    it('freezes under its own content type, not article (G866 R2)', async () => {
        const env = await openEnv();
        const item = await env.store.createItem({
            title: 'Card item',
            body: '# Card item',
            slug: 'card-typed',
            outputType: 'image',
        });
        const articlesDir = join(env.worksDir, 'kk-desk', 'articles');
        const result = await freezeDeskArticle(env.store, { itemId: item.id, articlesDir, fs });
        const bundle = BundleSchema.parse(JSON.parse(await fs.readFile(result.bundlePath)));
        expect(bundle.contentType).toBe('image');
    });

    it('still freezes when the item has no cover metadata yet', async () => {
        const env = await openEnv();
        const item = await env.store.createItem({
            title: 'Bare card',
            body: '# Bare card',
            slug: 'bare-card',
            outputType: 'image',
        });
        await env.store.updateItem(item.id, { coverJson: 'not json' });
        const articlesDir = join(env.worksDir, 'kk-desk', 'articles');
        const result = await freezeDeskArticle(env.store, { itemId: item.id, articlesDir, fs });
        const variant = JSON.parse(await fs.readFile(join(result.workDir, '4-publish', 'variants', 'cards.json'))) as {
            metadata: { images?: string[]; coverText?: string };
        };
        expect(variant.metadata.images).toBeUndefined();
        expect(variant.metadata.coverText).toBeUndefined();
    });
});

describe('stored quality evidence (0512/0511 contract)', () => {
    it('embeds the stored PASS when the digest still matches, and refuses a stale/excluding one', async () => {
        const { env, item, articlesDir } = await withArticle();
        // A completed quality production for THIS body: freeze picks it up without an explicit seam.
        const production = await env.store.createProduction(item.id, 'quality');
        await env.store.completeProduction(
            production.id,
            JSON.stringify({
                status: 'pass',
                verdicts: [{ skill: 'content-judge', verdict: 'PASS', findings: [] }],
                digest: bodyDigest(item.body),
            }),
        );
        const fresh = await freezeDeskArticle(env.store, { itemId: item.id, articlesDir, fs });
        const bundle = BundleSchema.parse(JSON.parse(await fs.readFile(fresh.bundlePath)));
        expect(bundle.safety?.status).toBe('pass');

        // A stored verdict whose digest belongs to another body must NOT carry into this freeze.
        const stale = await env.store.createProduction(item.id, 'quality');
        await env.store.completeProduction(
            stale.id,
            JSON.stringify({ status: 'exclude', verdicts: [], digest: 'someone-elses-body' }),
        );
        const afterStale = await freezeDeskArticle(env.store, { itemId: item.id, articlesDir, fs });
        expect(BundleSchema.parse(JSON.parse(await fs.readFile(afterStale.bundlePath))).safety).toBeUndefined();

        // Malformed historical rows are ignored, and an exclusive verdict for THIS body refuses.
        const broken = await env.store.createProduction(item.id, 'quality');
        await env.store.completeProduction(broken.id, 'not json');
        await expect(freezeDeskArticle(env.store, { itemId: item.id, articlesDir, fs })).resolves.toBeDefined();
        const blocking = await env.store.createProduction(item.id, 'quality');
        await env.store.completeProduction(
            blocking.id,
            JSON.stringify({ status: 'exclude', verdicts: [], digest: bodyDigest(item.body) }),
        );
        await expect(freezeDeskArticle(env.store, { itemId: item.id, articlesDir, fs })).rejects.toThrow(
            /did not pass/,
        );
    });
});
