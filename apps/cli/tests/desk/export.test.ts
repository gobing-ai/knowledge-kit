import { afterAll, describe, expect, it } from 'bun:test';
import { join } from 'node:path';
import { exportHashesOf, exportProduction, figureNamesOf, sha256 } from '../../src/desk/export';
import { cleanupEnv, fs, openEnv, tempDir } from './helpers';

afterAll(cleanupEnv);

const BODY = '# Title\n\n## A\n\n![One](figure-1.png)\n';

async function producedItem() {
    const env = await openEnv();
    const item = await env.store.createItem({ title: 't', body: BODY });
    await env.store.updateItem(
        item.id,
        {
            coverJson: JSON.stringify({
                cover: 'c',
                images: [{ anchor: 'A', caption: 'One', filename: 'figure-1.png' }],
            }),
        },
        { recordUndo: false },
    );
    await fs.ensureDir(join(env.filesDir, item.id));
    await Bun.file(join(env.filesDir, item.id, 'figure-1.png')).write(new Uint8Array([1, 2, 3]));
    return { env, item, outDir: tempDir('kk-desk-out-') };
}

describe('sha256 / hashes / figures', () => {
    it('hashes text and bytes, and tolerates malformed records', () => {
        expect(sha256('a')).toHaveLength(64);
        expect(sha256(new Uint8Array([1]))).toHaveLength(64);
        expect(exportHashesOf(null)).toEqual({});
        expect(exportHashesOf('not json')).toEqual({});
        expect(exportHashesOf('{"article.md":"abc"}')).toEqual({ 'article.md': 'abc' });
        expect(figureNamesOf(null)).toEqual([]);
        expect(figureNamesOf('{"images":[{"filename":"a.png"},{}]}')).toEqual(['a.png']);
    });
});

describe('exportProduction', () => {
    it('writes the article and the figures, recording every hash', async () => {
        const { env, item, outDir } = await producedItem();
        const result = await exportProduction(env.store, {
            itemId: item.id,
            outDir,
            figuresDir: join(env.filesDir, item.id),
            fs,
        });
        expect(result.files.map((file) => file.path).sort()).toEqual(['article.md', 'figure-1.png']);
        expect(result.backedUp).toEqual([]);
        expect(await fs.readFile(join(outDir, 'article.md'))).toBe(BODY);
        const stored = await env.store.getItem(item.id);
        expect(Object.keys(exportHashesOf(stored?.savedHashesJson ?? null)).sort()).toEqual([
            'article.md',
            'figure-1.png',
        ]);
    });

    it('re-exports the same bytes without backing anything up', async () => {
        const { env, item, outDir } = await producedItem();
        const options = { itemId: item.id, outDir, figuresDir: join(env.filesDir, item.id), fs };
        await exportProduction(env.store, options);
        const second = await exportProduction(env.store, options);
        expect(second.backedUp).toEqual([]);
    });

    it('backs up a hand-edited article before overwriting it', async () => {
        const { env, item, outDir } = await producedItem();
        await exportProduction(env.store, {
            itemId: item.id,
            outDir,
            figuresDir: join(env.filesDir, item.id),
            fs,
            now: () => 42,
        });
        await fs.writeFile(join(outDir, 'article.md'), 'operator edit\n');
        const second = await exportProduction(env.store, {
            itemId: item.id,
            outDir,
            figuresDir: join(env.filesDir, item.id),
            fs,
            now: () => 43,
        });
        expect(second.backedUp).toEqual(['article.backup-43.md']);
        expect(await fs.readFile(join(outDir, 'article.backup-43.md'))).toBe('operator edit\n');
        expect(await fs.readFile(join(outDir, 'article.md'))).toBe(BODY);
    });

    it('backups a hand-edited figure too', async () => {
        const { env, item, outDir } = await producedItem();
        const options = { itemId: item.id, outDir, figuresDir: join(env.filesDir, item.id), fs };
        await exportProduction(env.store, options);
        await Bun.file(join(outDir, 'figure-1.png')).write(new Uint8Array([9, 9]));
        const second = await exportProduction(env.store, { ...options, now: () => 7 });
        expect(second.backedUp).toEqual(['figure-1.backup-7.png']);
        expect(new Uint8Array(await Bun.file(join(outDir, 'figure-1.png')).arrayBuffer())).toEqual(
            new Uint8Array([1, 2, 3]),
        );
    });

    it('refuses an unknown item and an item with no article', async () => {
        const env = await openEnv();
        const outDir = tempDir('kk-desk-out-');
        await expect(
            exportProduction(env.store, { itemId: 'absent', outDir, figuresDir: env.filesDir, fs }),
        ).rejects.toThrow(/unknown item/);
        const empty = await env.store.createItem({ title: 'empty' });
        await expect(
            exportProduction(env.store, { itemId: empty.id, outDir, figuresDir: env.filesDir, fs }),
        ).rejects.toThrow(/no article/);
    });
});
