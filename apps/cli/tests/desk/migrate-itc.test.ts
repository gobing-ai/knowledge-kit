/** Non-destructive legacy import (task 0499 R2/R3): dry run by default, idempotent, source untouched. */
import { afterAll, describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { applyMigration, LEGACY_ITC_DIR, planMigration } from '../../src/desk/migrate-itc';
import { cleanupEnv, fs, openEnv } from './helpers';

afterAll(cleanupEnv);

const BODY = '# Legacy title\n\nThe legacy draft body.\n';
const PNG = Buffer.from('89504e470d0a1a0a', 'hex');

/** A legacy workspace fixture: body, request.json, one illustration, a bundle and a receipt. */
function workspace(worksDir: string, slug: string, options: { body?: string } = {}): string {
    const dir = join(worksDir, LEGACY_ITC_DIR, slug);
    mkdirSync(join(dir, '4-illustrations'), { recursive: true });
    mkdirSync(join(dir, '4-publish', 'receipts'), { recursive: true });
    if (options.body !== null) writeFileSync(join(dir, '3-draft-draft-article.md'), options.body ?? BODY);
    writeFileSync(
        join(dir, 'request.json'),
        JSON.stringify({ schemaVersion: 1, title: 'Requested title', locale: 'en' }),
    );
    writeFileSync(join(dir, '4-illustrations', 'cover.png'), PNG);
    writeFileSync(join(dir, '4-publish', 'bundle.json'), JSON.stringify({ schemaVersion: 1, runId: 'r1' }));
    writeFileSync(join(dir, '4-publish', 'receipts', 'publish.json'), JSON.stringify({ status: 'done' }));
    return dir;
}

function digestOf(dir: string): string {
    const hash = createHash('sha256');
    const walk = (current: string): void => {
        for (const entry of readdirSync(current, { withFileTypes: true }).sort((a, b) =>
            a.name.localeCompare(b.name),
        )) {
            const path = join(current, entry.name);
            if (entry.isDirectory()) walk(path);
            else hash.update(`${path}:${readFileSync(path).toString('base64')}`);
        }
    };
    walk(dir);
    return hash.digest('hex');
}

describe('planMigration', () => {
    it('reports what would be imported without writing anything', async () => {
        const env = await openEnv();
        workspace(env.worksDir, 'legacy-a');
        const rows = await planMigration({ worksDir: env.worksDir, fs });
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({
            slug: 'legacy-a',
            status: 'importable',
            title: 'Requested title',
            hasBundle: true,
            illustrations: ['cover.png'],
            receipts: ['publish.json'],
        });
        expect(rows[0]?.bodyChars).toBe([...BODY].length);
        // Dry run: the desk store is untouched.
        expect(await env.store.listItems()).toEqual([]);
    });

    it('skips a workspace with no draft body and reports why', async () => {
        const env = await openEnv();
        const dir = join(env.worksDir, LEGACY_ITC_DIR, 'empty');
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, 'request.json'), '{}');
        const rows = await planMigration({ worksDir: env.worksDir, fs });
        expect(rows[0]).toMatchObject({ slug: 'empty', status: 'skipped' });
        expect(rows[0]?.reason).toContain('nothing to import');
    });

    it('returns nothing when there is no legacy root', async () => {
        const env = await openEnv();
        expect(await planMigration({ worksDir: env.worksDir, fs })).toEqual([]);
    });
});

describe('applyMigration', () => {
    it('imports once, copies evidence, and leaves the source byte-identical', async () => {
        const env = await openEnv();
        const legacyDir = workspace(env.worksDir, 'legacy-a');
        const before = digestOf(legacyDir);

        const result = await applyMigration({
            worksDir: env.worksDir,
            fs,
            store: env.store,
            filesDir: env.filesDir,
        });
        expect(result.imported).toEqual(['legacy-a']);
        expect(result.skipped).toEqual([]);

        const item = await env.store.getItemBySlug('legacy-a');
        expect(item?.title).toBe('Requested title');
        expect(item?.body).toBe(BODY);
        const cover = JSON.parse(item?.coverJson ?? '{}');
        expect(cover.images[0].filename).toBe('cover.png');

        // Figures and publish evidence landed under the desk roots.
        expect(await fs.exists(join(env.filesDir, item?.id ?? '', 'cover.png'))).toBe(true);
        expect(await fs.exists(join(result.articlesDir, 'legacy-a', '4-publish', 'bundle.json'))).toBe(true);
        expect(await fs.exists(join(result.articlesDir, 'legacy-a', '4-publish', 'receipts', 'publish.json'))).toBe(
            true,
        );

        // Non-destruction: the legacy workspace is byte-identical.
        expect(digestOf(legacyDir)).toBe(before);
    });

    it('is idempotent: a second apply imports nothing and duplicates no rows', async () => {
        const env = await openEnv();
        workspace(env.worksDir, 'legacy-a');
        const options = { worksDir: env.worksDir, fs, store: env.store, filesDir: env.filesDir };
        await applyMigration(options);
        const second = await applyMigration(options);
        expect(second.imported).toEqual([]);
        expect(second.skipped).toEqual(['legacy-a']);
        expect(second.rows[0]?.status).toBe('already-imported');
        expect(await env.store.listItems()).toHaveLength(1);
    });

    it('falls back to the draft heading when request.json carries no title', async () => {
        const env = await openEnv();
        const dir = join(env.worksDir, LEGACY_ITC_DIR, 'no-title');
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, '3-draft-draft-article.md'), '## Heading title\n\nbody\n');
        await applyMigration({ worksDir: env.worksDir, fs, store: env.store, filesDir: env.filesDir });
        expect((await env.store.getItemBySlug('no-title'))?.title).toBe('Heading title');
    });
});
