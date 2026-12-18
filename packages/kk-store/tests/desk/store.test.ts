import { Database } from 'bun:sqlite';
import { afterAll, describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { DESK_UNDO_LIMIT, type DeskStore, openDeskStore } from '../../src/index';
import { cleanupTempState, makeTempDir } from '../helpers';

const stores: DeskStore[] = [];

afterAll(async () => {
    for (const store of stores.splice(0)) await store.close();
    await cleanupTempState();
});

async function openDeskDb(name = 'desk.db'): Promise<DeskStore> {
    const store = await openDeskStore({ path: join(makeTempDir(), name) });
    stores.push(store);
    return store;
}

describe('openDeskStore', () => {
    it('creates the workbench schema in the shared store and reports the migration it applied', async () => {
        // G869: a fresh desk store is a kk.db, so the journal is the STORE's six migrations (the desk
        // tables arrive through `0005_desk_merge`, the reader-comment column via `0006_desk_post_comments`),
        // not the desk's own pre-merge set.
        const store = await openDeskDb();
        expect(store.appliedMigrations).toBe(6);
        expect(await store.listItems()).toEqual([]);
        expect(await store.listMetrics()).toEqual([]);
    });

    it('is idempotent: a second open applies nothing', async () => {
        const dir = makeTempDir();
        const first = await openDeskStore({ path: join(dir, 'desk.db') });
        await first.close();
        const second = await openDeskStore({ path: join(dir, 'desk.db') });
        stores.push(second);
        expect(second.appliedMigrations).toBe(0);
    });

    it('skips migrations entirely for a read-only caller', async () => {
        const store = await openDeskStore({ path: join(makeTempDir(), 'ro.db'), migrate: false });
        stores.push(store);
        expect(store.appliedMigrations).toBe(0);
    });
});

describe('DeskStore items', () => {
    it('creates, reads by id and slug, lists newest first, and rejects a duplicate slug', async () => {
        const store = await openDeskDb();
        const idea = await store.createItem({ title: '第一篇文章', slug: 'first-post', tagsJson: '["ai"]' });
        expect(idea.status).toBe('idea');
        expect(idea.slug).toBe('first-post');
        expect(idea.tagsJson).toBe('["ai"]');

        const second = await store.createItem({ title: 'Second' });
        expect(second.slug).toBe(second.id);

        expect((await store.getItem(idea.id))?.title).toBe('第一篇文章');
        expect((await store.getItemBySlug('first-post'))?.id).toBe(idea.id);
        expect(await store.getItemBySlug('absent')).toBeNull();
        expect(await store.getItem('absent')).toBeNull();

        const listed = await store.listItems();
        expect(listed.map((item) => item.id)).toEqual([second.id, idea.id]);
        expect((await store.listItems(1)).map((item) => item.id)).toEqual([second.id]);

        await expect(store.createItem({ slug: 'first-post' })).rejects.toThrow();
    });

    it('records one undo entry per changed field and ignores unknown patch keys', async () => {
        const store = await openDeskDb();
        const item = await store.createItem({ title: 'old title', slug: 'undo-me' });
        const updated = await store.updateItem(item.id, {
            title: 'new title',
            body: 'new body',
            titleAgain: 'ignored',
        } as never);
        expect(updated?.title).toBe('new title');
        expect(updated?.body).toBe('new body');

        const undo = await store.listUndo(item.id);
        expect(undo.map((entry) => entry.field)).toEqual(['body', 'title']);
        expect(JSON.parse(undo[1]?.afterJson ?? 'null')).toBe('new title');

        // A patch that changes nothing writes no undo row and keeps updated_at stable.
        const noop = await store.updateItem(item.id, { title: 'new title' });
        expect(noop?.updatedAt).toBe(updated?.updatedAt ?? -1);
        expect(await store.listUndo(item.id)).toHaveLength(2);

        expect(await store.updateItem('absent', { title: 'x' })).toBeNull();
    });

    it('keeps the undo log inside its 30-entry window', async () => {
        const store = await openDeskDb();
        const item = await store.createItem({ title: 'v0' });
        for (let edit = 1; edit <= DESK_UNDO_LIMIT + 5; edit += 1) {
            await store.updateItem(item.id, { title: `v${edit}` });
        }
        const undo = await store.listUndo(item.id);
        expect(undo).toHaveLength(DESK_UNDO_LIMIT);
        expect(JSON.parse(undo[0]?.afterJson ?? 'null')).toBe(`v${DESK_UNDO_LIMIT + 5}`);
    });

    it('updates without recording undo when a caller opts out', async () => {
        const store = await openDeskDb();
        const item = await store.createItem({ title: 'v0' });
        await store.updateItem(item.id, { title: 'v1' }, { recordUndo: false });
        expect(await store.listUndo(item.id)).toEqual([]);
        expect((await store.getItem(item.id))?.title).toBe('v1');
    });
});

describe('DeskStore revert (R8 — undo never clobbers a concurrent production)', () => {
    it('restores an earlier edit while an async production completion survives', async () => {
        const store = await openDeskDb();
        const item = await store.createItem({ title: 'draft title', body: 'draft body' });

        // The operator edits the title, then a slow image production completes.
        await store.updateItem(item.id, { title: 'edited title' });
        const production = await store.createProduction(item.id, 'illustration');
        await store.completeProduction(production.id, JSON.stringify({ src: 'files/cover.png' }));

        // Undoing the title edit restores the draft text and leaves the production output intact.
        const titleEdit = (await store.listUndo(item.id))[0];
        const result = await store.revert(item.id, titleEdit?.seq);
        expect(result.reverted).toBe(true);
        expect(result.reason).toBe('restored');
        expect((await store.getItem(item.id))?.title).toBe('draft title');

        const productions = await store.listProductions(item.id);
        expect(productions).toHaveLength(1);
        expect(productions[0]?.status).toBe('done');
        expect(productions[0]?.outputJson).toBe('{"src":"files/cover.png"}');

        // A second revert of the same entry diverges: the field no longer holds the edited value.
        const again = await store.revert(item.id, titleEdit?.seq);
        expect(again.reverted).toBe(false);
        expect(again.reason).toBe('diverged');
    });

    it('reverts the newest entry when no seq is named, and reports missing entries', async () => {
        const store = await openDeskDb();
        const item = await store.createItem({ title: 'v0' });
        await store.updateItem(item.id, { title: 'v1' });
        await store.updateItem(item.id, { title: 'v2' });

        expect((await store.revert(item.id)).reverted).toBe(true);
        expect((await store.getItem(item.id))?.title).toBe('v1');
        expect((await store.revert(item.id)).reverted).toBe(true);
        expect((await store.getItem(item.id))?.title).toBe('v0');

        expect((await store.revert(item.id, 9999)).reason).toBe('missing');
        expect((await store.revert('absent')).reason).toBe('missing');
    });

    it('keeps a field a concurrent write already overwrote', async () => {
        const store = await openDeskDb();
        const item = await store.createItem({ title: 'v0' });
        await store.updateItem(item.id, { title: 'v1' });
        // An out-of-band writer (a production stage) replaces the field after the edit.
        await store.updateItem(item.id, { title: 'production-wrote-this' }, { recordUndo: false });

        const result = await store.revert(item.id);
        expect(result.reverted).toBe(false);
        expect(result.reason).toBe('diverged');
        expect((await store.getItem(item.id))?.title).toBe('production-wrote-this');
    });
});

describe('DeskStore productions, chat and metrics', () => {
    it('creates a queued production and completes it', async () => {
        const store = await openDeskDb();
        const item = await store.createItem({ title: 'p' });
        const queued = await store.createProduction(item.id, 'cover');
        expect(queued.status).toBe('queued');
        expect(queued.outputJson).toBeNull();

        const done = await store.completeProduction(queued.id, '{"src":"a.png"}');
        expect(done?.status).toBe('done');
        expect(done?.outputJson).toBe('{"src":"a.png"}');
        expect(await store.completeProduction('absent', '{}')).toBeNull();
    });

    it('appends chat turns in order, with an optional patch payload', async () => {
        const store = await openDeskDb();
        const item = await store.createItem({ title: 'c' });
        await store.appendChat({ itemId: item.id, role: 'user', body: 'tighten paragraph 2' });
        await store.appendChat({
            itemId: item.id,
            role: 'assistant',
            body: 'done',
            patchJson: '{"find":"a","replace":"b"}',
        });
        const chat = await store.listChat(item.id);
        expect(chat.map((turn) => turn.role)).toEqual(['user', 'assistant']);
        expect(chat[1]?.patchJson).toBe('{"find":"a","replace":"b"}');
        expect(await store.listChat(item.id, 1)).toHaveLength(1);
    });

    it('upserts one metric row per (platform, item, day)', async () => {
        const store = await openDeskDb();
        const item = await store.createItem({ title: 'm' });
        await store.upsertMetric({ itemId: item.id, platform: 'xhs', day: '2026-12-06', views: 10, likes: 1 });
        const updated = await store.upsertMetric({
            itemId: item.id,
            platform: 'xhs',
            day: '2026-12-06',
            views: 42,
            likes: 5,
            source: 'importer',
        });
        expect(updated.views).toBe(42);
        expect(updated.likes).toBe(5);
        expect(updated.comments).toBe(0);
        expect(updated.source).toBe('importer');

        const account = await store.upsertMetric({ platform: 'xhs', day: '2026-12-05', views: 7 });
        expect(account.itemId).toBe('');
        expect(await store.listMetrics()).toHaveLength(2);
        expect(await store.listMetrics(item.id)).toHaveLength(1);
    });
});

describe('DeskStore schema isolation (R1/R2 — merge-ready desk_* namespace)', () => {
    it('keeps every workbench object desk_-prefixed inside the shared store (no collision)', async () => {
        const dir = makeTempDir();
        const store = await openDeskStore({ path: join(dir, 'kk.db') });
        stores.push(store);

        const raw = new Database(join(dir, 'kk.db'), { readonly: true });
        try {
            const names = (
                raw.query("SELECT name FROM sqlite_master WHERE type IN ('table','index')").all() as Array<{
                    name: string;
                }>
            ).map((row) => row.name);
            const userObjects = names.filter((name) => !name.startsWith('sqlite_'));
            // G869: one file now carries both planes — the desk's objects are exactly the `desk_*` set,
            // and the store's own names sit beside them without collision.
            expect(userObjects).toContain('desk_items');
            expect(userObjects).toContain('desk_account_posts');
            expect(userObjects).toContain('desk_merge_state');
            expect(userObjects).toContain('items');
            expect(userObjects).toContain('__kk_store_migrations');
            expect(userObjects).not.toContain('__kk_desk_migrations');
            const deskObjects = userObjects.filter((name) => name.startsWith('desk_'));
            expect(deskObjects.length).toBeGreaterThanOrEqual(8);
        } finally {
            raw.close();
        }
    });

    it('leaves a read-only open byte-identical (migrate: false writes nothing)', async () => {
        const dir = makeTempDir();
        const path = join(dir, 'desk.db');
        const writer = await openDeskStore({ path });
        await writer.createItem({ title: 'untouched' });
        await writer.close();

        const before = createHash('sha256').update(readFileSync(path)).digest('hex');
        const reader = await openDeskStore({ path, migrate: false });
        expect(await reader.listItems()).toHaveLength(1);
        await reader.close();
        const after = createHash('sha256').update(readFileSync(path)).digest('hex');

        expect(after).toBe(before);
    });

    it('carries the multi-format columns with their defaults', async () => {
        const store = await openDeskDb();
        const item = await store.createItem({ title: 'defaults' });
        expect(item.outputType).toBe('article');
        expect(item.templateId).toBeNull();
        expect(item.refsJson).toBe('[]');
        expect(item.targetChannelsJson).toBe('[]');
        expect(item.sourcePath).toBeNull();
        expect(item.sourceHash).toBeNull();

        const production = await store.createProduction(item.id, 'image');
        expect(production.workflowRunId).toBeNull();
    });

    it('deletes an item together with its productions, chat and undo rows', async () => {
        const store = await openDeskDb();
        const item = await store.createItem({ title: 'doomed' });
        await store.updateItem(item.id, { title: 'edited' });
        await store.createProduction(item.id, 'article');
        await store.appendChat({ itemId: item.id, role: 'user', body: 'hi' });

        expect(await store.deleteItem(item.id)).toBe(true);
        expect(await store.getItem(item.id)).toBeNull();
        expect(await store.listProductions(item.id)).toEqual([]);
        expect(await store.listChat(item.id)).toEqual([]);
        expect(await store.listUndo(item.id)).toEqual([]);
        expect(await store.deleteItem(item.id)).toBe(false);
    });

    it('adopts a pre-0510 desk.db in place instead of orphaning its rows', async () => {
        const dir = makeTempDir();
        const path = join(dir, 'desk.db');
        const legacy = new Database(path);
        try {
            // The pre-0510 `items` shape (0001 + 0002), un-namespaced.
            legacy.run(`CREATE TABLE "items" (
                "id" text PRIMARY KEY NOT NULL,
                "slug" text NOT NULL,
                "title" text NOT NULL DEFAULT '',
                "body" text NOT NULL DEFAULT '',
                "status" text NOT NULL DEFAULT 'idea',
                "stage" text,
                "tags_json" text NOT NULL DEFAULT '[]',
                "cover_json" text,
                "voice_card_id" text,
                "ai_body" text,
                "saved_hashes_json" text,
                "created_at" integer NOT NULL DEFAULT 0,
                "updated_at" integer NOT NULL DEFAULT 0
            )`);
            legacy.run('CREATE UNIQUE INDEX "items_slug" ON "items" ("slug")');
            legacy.run("INSERT INTO \"items\" (id, slug, title) VALUES ('kept-id', 'kept-slug', 'Kept title')");
            // The desk's own journal is what identifies a desk-era file (G869): without it the opener
            // would treat the path as a kk.db and never adopt the un-namespaced tables.
            legacy.run(
                'CREATE TABLE "__kk_desk_migrations" (id text PRIMARY KEY, applied_at integer NOT NULL DEFAULT 0)',
            );
            // Empty on purpose: the shipped upgrade path re-runs every desk migration over the
            // adopted names, and `0001`'s `IF NOT EXISTS` no-ops for the table that already exists.
        } finally {
            legacy.close();
        }

        const store = await openDeskStore({ path });
        stores.push(store);
        // The row survives on the namespaced table; the legacy index name is gone.
        const adopted = await store.getItem('kept-id');
        expect(adopted?.slug).toBe('kept-slug');
        expect(adopted?.title).toBe('Kept title');
        expect(adopted?.outputType).toBe('article');
        const raw = new Database(path, { readonly: true });
        try {
            const indexNames = (
                raw.query("SELECT name FROM sqlite_master WHERE type = 'index'").all() as Array<{ name: string }>
            ).map((row) => row.name);
            expect(indexNames).not.toContain('items_slug');
            expect(indexNames).toContain('desk_items_slug');
        } finally {
            raw.close();
        }
    });
});

describe('DeskStore recovery (R3 — delete desk.db, then sync)', () => {
    it('reopens a deleted desk.db whose -wal/-shm siblings survived it', async () => {
        const dir = makeTempDir();
        const path = join(dir, 'desk.db');
        const store = await openDeskStore({ path });
        await store.createItem({ title: 'gone with the file', slug: 'gone' });
        await store.close();
        rmSync(path);

        const fresh = await openDeskStore({ path });
        stores.push(fresh);
        expect(await fresh.listItems()).toEqual([]);
    });
});

describe('workflow run links (G866 R4)', () => {
    it('records a production run id and looks the production up by it', async () => {
        const store = await openDeskDb();
        const item = await store.createItem({ title: 'async publish', body: 'body' });
        const production = await store.createProduction(item.id, 'publish');

        await store.setProductionRunId(production.id, 'run-42');
        const found = await store.findProductionByRunId('run-42');
        expect(found?.id).toBe(production.id);
        expect(found?.workflowRunId).toBe('run-42');
        expect(await store.findProductionByRunId('absent')).toBeNull();

        // The link is a projection of the row, not a second store: completeProduction keeps it.
        await store.completeProduction(production.id, JSON.stringify({ runId: 'run-42', status: 'launched' }));
        expect((await store.findProductionByRunId('run-42'))?.status).toBe('done');
    });
});

describe('account post reader comments (0561 R1)', () => {
    const BASE_POST = {
        platform: 'xhs',
        externalId: 'p1',
        title: 'Post',
        body: 'body',
        url: null,
        publishedAt: null,
        views: 10,
        likes: 2,
        comments: 3,
        shares: 1,
    };

    it('defaults comments_json to [] on insert and round-trips captured comments on upsert', async () => {
        const store = await openDeskDb();
        const account = await store.upsertAccount({ platform: 'xhs', handle: 'robin' });
        expect(await store.upsertAccountPosts(account.id, [BASE_POST])).toEqual({ inserted: 1, updated: 0 });
        const [first] = await store.listAccountPosts(account.id);
        expect(first?.commentsJson).toBe('[]');
        // The cumulative integer count is untouched by the new column.
        expect(first?.comments).toBe(3);

        const comments = [{ id: 'c1', author: 'reader', text: 'great post', createdAt: '2026-12-17', likes: 2 }];
        expect(
            await store.upsertAccountPosts(account.id, [
                { ...BASE_POST, comments: 4, commentsJson: JSON.stringify(comments) },
            ]),
        ).toEqual({ inserted: 0, updated: 1 });
        const [second] = await store.listAccountPosts();
        expect(second?.commentsJson).toBe(JSON.stringify(comments));
        expect(second?.comments).toBe(4);
    });

    it('adds comments_json to a standalone desk.db through 0007_desk_post_comments', async () => {
        const { DESK_MIGRATIONS } = await import('../../src/desk/migrations');
        expect(DESK_MIGRATIONS.map((migration) => migration.id)).toContain('0007_desk_post_comments');
        const dir = makeTempDir();
        const path = join(dir, 'desk.db');
        const db = new Database(path, { create: true });
        try {
            db.exec('CREATE TABLE "__kk_desk_migrations" (id text PRIMARY KEY, applied_at integer NOT NULL DEFAULT 0)');
            // Every desk migration but the last: the upgrade 0007 has to apply on open.
            for (const migration of DESK_MIGRATIONS.slice(0, -1)) {
                db.exec(migration.sql);
                db.exec(`INSERT INTO "__kk_desk_migrations" (id) VALUES ('${migration.id}')`);
            }
            db.exec(`INSERT INTO "desk_accounts" (id, platform, handle) VALUES ('a1','xhs','robin')`);
            db.exec(
                `INSERT INTO "desk_account_posts" (id, account_id, platform, external_id) VALUES ('ap1','a1','xhs','e1')`,
            );
        } finally {
            db.close();
        }

        const store = await openDeskStore({ path });
        try {
            expect(store.appliedMigrations).toBe(1);
            const [row] = await store.listAccountPosts();
            expect(row?.commentsJson).toBe('[]');
        } finally {
            await store.close();
        }
        const again = await openDeskStore({ path });
        stores.push(again);
        expect(again.appliedMigrations).toBe(0);
    });
});
