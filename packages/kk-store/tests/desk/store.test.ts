import { afterAll, describe, expect, it } from 'bun:test';
import { join } from 'node:path';
import { DESK_UNDO_LIMIT, type DeskStore, openDeskStore } from '../../src/index';
import { cleanupTempState, makeTempDir } from '../helpers';

const stores: DeskStore[] = [];

afterAll(async () => {
    for (const store of stores.splice(0)) store.close();
    await cleanupTempState();
});

async function openDeskDb(name = 'desk.db'): Promise<DeskStore> {
    const store = await openDeskStore({ path: join(makeTempDir(), name) });
    stores.push(store);
    return store;
}

describe('openDeskStore', () => {
    it('creates the workbench schema in its own file and reports the migration it applied', async () => {
        const store = await openDeskDb();
        expect(store.appliedMigrations).toBe(4);
        expect(await store.listItems()).toEqual([]);
        expect(await store.listMetrics()).toEqual([]);
    });

    it('is idempotent: a second open applies nothing', async () => {
        const dir = makeTempDir();
        const first = await openDeskStore({ path: join(dir, 'desk.db') });
        first.close();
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
