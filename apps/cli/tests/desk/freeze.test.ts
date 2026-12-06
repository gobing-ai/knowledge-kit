import { afterAll, describe, expect, it } from 'bun:test';
import { join } from 'node:path';
import { freezeDeskArticle } from '../../src/desk/freeze';
import { BundleSchema } from '../../src/publish-matrix';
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
        expect(bundle.variants.article?.path).toBe('article.md');
        expect(await fs.readFile(join(result.workDir, 'article.md'))).toBe(item.body);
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
        const adapted = await fs.readFile(join(result.workDir, 'article.en.md'));
        expect(adapted.startsWith('# Frozen title')).toBe(true);
        expect(adapted).toContain('translated body');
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
