import { afterAll, describe, expect, it } from 'bun:test';
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type DeskStore, openDeskStore } from '@gobing-ai/kk-store';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';
import {
    DESK_IDEA_SCHEMA,
    deskIdeaFileName,
    parseDeskIdeaMarkdown,
    serializeDeskIdeaMarkdown,
    syncDeskStore,
    withDeskIdeaPersistence,
    writeDeskIdeaFile,
} from '../../src/desk/markdown-store';

const dirs: string[] = [];
const stores: DeskStore[] = [];
const fs = createNodeFileSystem();

function tempDir(): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-desk-md-')));
    dirs.push(dir);
    return dir;
}

afterAll(async () => {
    for (const store of stores.splice(0)) await store.close();
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A store + its durable ideas root, both under one temp project. */
async function openProject(): Promise<{ store: DeskStore; ideasRoot: string; dbPath: string }> {
    const project = tempDir();
    const ideasRoot = join(project, 'ideas');
    const dbPath = join(project, 'desk.db');
    const store = await openDeskStore({ path: dbPath });
    stores.push(store);
    return { store, ideasRoot, dbPath };
}

describe('desk-idea/v1 codec', () => {
    it('round-trips every frontmatter field and the body verbatim', () => {
        const doc = {
            frontmatter: {
                schema: DESK_IDEA_SCHEMA as typeof DESK_IDEA_SCHEMA,
                id: 'id-1',
                slug: 'first-idea',
                title: '向量检索：一个接缝',
                status: 'draft',
                stage: '3-produce',
                output_type: 'image',
                template_id: 'cover',
                tags: ['ai', '检索'],
                refs: [{ kind: 'url', url: 'https://example.com/a', title: 'Ref' }],
                target_channels: ['xhs'],
                scheduled_at: '2026-12-08T09:00:00Z',
                published_at: null,
                created_at: 1765000000000,
                updated_at: 1765000000001,
            },
            body: '# Heading\n\n---\n\nBody with a fence look-alike.\n',
        };

        const parsed = parseDeskIdeaMarkdown(serializeDeskIdeaMarkdown(doc));
        expect(parsed).toEqual(doc);
    });

    it('rejects a file with no frontmatter, a wrong schema, or an escaping slug', () => {
        expect(() => parseDeskIdeaMarkdown('# no frontmatter\n')).toThrow('kk.desk.idea.invalid');
        expect(() => parseDeskIdeaMarkdown('---\nid: x\nslug: ok\n---\nbody\n')).toThrow(
            `schema must be '${DESK_IDEA_SCHEMA}'`,
        );
        expect(() => parseDeskIdeaMarkdown('---\nschema: desk-idea/v1\nid: x\nslug: ../escape\n---\nbody\n')).toThrow(
            'kk.desk.slug',
        );
        // A malformed list is loud, never silently pruned and then rewritten without the entry.
        expect(() =>
            parseDeskIdeaMarkdown('---\nschema: desk-idea/v1\nid: x\nslug: ok\ntags: [1]\n---\nbody\n'),
        ).toThrow('list entries must be strings');
    });

    it('refuses a traversal slug when naming the file', () => {
        expect(deskIdeaFileName('fine-slug')).toBe('fine-slug.md');
        expect(() => deskIdeaFileName('../etc/passwd')).toThrow('kk.desk.slug');
    });
});

describe('write-through persistence', () => {
    it('mirrors create, update, slug rename and delete onto disk', async () => {
        const { store, ideasRoot } = await openProject();
        const writing = withDeskIdeaPersistence(store, { ideasRoot, fs });

        const item = await writing.createItem({ title: 'Durable', slug: 'durable' });
        const first = readFileSync(join(ideasRoot, 'durable.md'), 'utf-8');
        expect(first).toContain('schema: desk-idea/v1');
        expect(first).toContain('Durable');
        expect(item.sourcePath).toBe(join(ideasRoot, 'durable.md'));
        expect(item.sourceHash).not.toBeNull();

        await writing.updateItem(item.id, { body: 'edited body', slug: 'renamed' });
        expect(readdirSync(ideasRoot)).toEqual(['renamed.md']);
        expect(readFileSync(join(ideasRoot, 'renamed.md'), 'utf-8')).toContain('edited body');

        expect(await writing.deleteItem(item.id)).toBe(true);
        expect(readdirSync(ideasRoot)).toEqual([]);
    });

    it('leaves no temp file behind and writes the row’s hash of the file it wrote', async () => {
        const { store, ideasRoot } = await openProject();
        const item = await store.createItem({ title: 'Atomic', slug: 'atomic' });
        const written = await writeDeskIdeaFile(fs, ideasRoot, item);

        expect(readdirSync(ideasRoot)).toEqual(['atomic.md']);
        expect(written.path).toBe(join(ideasRoot, 'atomic.md'));
        expect(written.hash).toHaveLength(64);
    });
});

describe('syncDeskStore (Markdown is canonical)', () => {
    it('restores every idea losslessly after desk.db is deleted', async () => {
        const { store, ideasRoot, dbPath } = await openProject();
        const writing = withDeskIdeaPersistence(store, { ideasRoot, fs });
        const first = await writing.createItem({
            title: 'First',
            body: 'first body',
            slug: 'first',
            tagsJson: '["a"]',
            refsJson: '[{"kind":"url","url":"https://example.com"}]',
            outputType: 'image',
        });
        const second = await writing.createItem({ title: 'Second', body: 'second body', slug: 'second' });
        await store.close();
        stores.splice(stores.indexOf(store), 1);
        rmSync(dbPath);

        const fresh = await openDeskStore({ path: dbPath });
        stores.push(fresh);
        expect(await fresh.listItems()).toEqual([]);

        const result = await syncDeskStore(fresh, ideasRoot, fs);
        expect(result).toMatchObject({ scanned: 2, adopted: 2, updated: 0, pruned: 0 });

        const restored = await fresh.getItem(first.id);
        expect(restored).toMatchObject({
            slug: 'first',
            title: 'First',
            body: 'first body',
            tagsJson: '["a"]',
            refsJson: '[{"kind":"url","url":"https://example.com"}]',
            outputType: 'image',
            createdAt: first.createdAt,
        });
        expect((await fresh.getItem(second.id))?.title).toBe('Second');
    });

    it('re-reads a file edited outside Media Desk and prunes a row whose file vanished', async () => {
        const { store, ideasRoot } = await openProject();
        const writing = withDeskIdeaPersistence(store, { ideasRoot, fs });
        const kept = await writing.createItem({ title: 'Kept', body: 'before', slug: 'kept' });
        const gone = await writing.createItem({ title: 'Gone', slug: 'gone' });

        // External edit: the operator rewrites the Markdown by hand.
        const keptPath = join(ideasRoot, 'kept.md');
        const edited = readFileSync(keptPath, 'utf-8').replace('before', 'edited outside');
        writeFileSync(keptPath, edited);

        rmSync(join(ideasRoot, 'gone.md'));

        const result = await syncDeskStore(store, ideasRoot, fs);
        expect(result).toMatchObject({ scanned: 1, adopted: 0, updated: 1, pruned: 1 });
        expect((await store.getItem(kept.id))?.body).toBe('edited outside');
        expect(await store.getItem(gone.id)).toBeNull();
    });

    it('is a no-op when the ideas root does not exist yet', async () => {
        const { store, ideasRoot } = await openProject();
        expect(await syncDeskStore(store, ideasRoot, fs)).toEqual({
            scanned: 0,
            adopted: 0,
            updated: 0,
            pruned: 0,
        });
    });
});
