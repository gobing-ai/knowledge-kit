/**
 * G869 R3 — one file, two openers: `openStore` (collector) and `openDeskStore` (workbench) on the same
 * `<works>/kk.db`, with WAL and `busy_timeout` doing the coordination.
 *
 * Failure list first:
 * 1. a concurrent write raises `SQLITE_BUSY` (the default rollback journal takes a whole-file lock);
 * 2. the desk opener's legacy-desk branch mistakes the shared file for a standalone desk.db and renames
 *    the collector's `items` table;
 * 3. either opener's migrations see the other's journal and skip its own;
 * 4. interleaved writes lose rows (last-writer-wins on a shared connection instead of committed rows).
 */
import { Database } from 'bun:sqlite';
import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { openStore } from '../../src/db';
import { openDeskStore } from '../../src/desk/store';

const dirs: string[] = [];
afterAll(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempWorks(): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-merge-concurrency-')));
    dirs.push(dir);
    return dir;
}

/** The journal mode the file actually carries. */
function journalMode(path: string): string {
    const db = new Database(path, { readonly: true });
    try {
        return (db.query('PRAGMA journal_mode').get() as { journal_mode: string }).journal_mode;
    } finally {
        db.close();
    }
}

function countRows(path: string, table: string): number {
    const db = new Database(path, { readonly: true });
    try {
        return (db.query(`SELECT COUNT(*) AS n FROM "${table}"`).get() as { n: number }).n;
    } finally {
        db.close();
    }
}

describe('openStore + openDeskStore on one kk.db (G869 R3)', () => {
    it('both openers share the file in WAL and interleave committed writes without SQLITE_BUSY', async () => {
        const works = tempWorks();
        const dbPath = join(works, 'kk.db');

        // The collector opens first (it is the store the desk is joining), then the workbench.
        const collector = await openStore({ path: dbPath });
        const desk = await openDeskStore({ path: dbPath, legacyDeskDbPath: join(works, 'kk-desk', 'desk.db') });
        try {
            expect(journalMode(dbPath)).toBe('wal');

            // 20 interleaved rounds: one collector insert, one desk item, one desk chat turn.
            const rounds = 20;
            for (let index = 0; index < rounds; index += 1) {
                // The collector's own ingest path (identity, hash and facts included).
                await collector.items.upsertDocs('run-consistency', [
                    {
                        id: `doc-${index}`,
                        sourceUri: `https://example.test/${index}`,
                        title: `Collector ${index}`,
                        body: 'b',
                    },
                ]);
                const item = await desk.createItem({ title: `Desk ${index}`, body: 'body', slug: `desk-${index}` });
                await desk.appendChat({ itemId: item.id, role: 'user', body: `turn ${index}` });
            }

            // Every write is committed and visible from a fresh connection.
            expect(countRows(dbPath, 'items')).toBe(rounds);
            expect(countRows(dbPath, 'desk_items')).toBe(rounds);
            expect(countRows(dbPath, 'desk_chat_messages')).toBe(rounds);
        } finally {
            await desk.close();
            await collector.close();
        }
    });

    it('never treats the shared file as a standalone desk.db', async () => {
        const works = tempWorks();
        const dbPath = join(works, 'kk.db');
        const collector = await openStore({ path: dbPath });
        await collector.items.upsertDocs('run-1', [
            { id: 'doc-1', sourceUri: 'https://example.test/1', title: 'Collector', body: 'b' },
        ]);
        await collector.close();

        const desk = await openDeskStore({ path: dbPath, legacyDeskDbPath: join(works, 'kk-desk', 'desk.db') });
        try {
            // The collector's `items` table survives intact: no desk-era rename ran on this file, and
            // the desk tables are the merge's (0 rows), not the store's.
            expect(countRows(dbPath, 'items')).toBe(1);
            expect(countRows(dbPath, 'desk_items')).toBe(0);
        } finally {
            await desk.close();
        }
    });

    it('still opens an unmerged standalone desk.db through its own journal', async () => {
        // The shipped upgrade path for a file produced before the merge.
        const works = tempWorks();
        const deskPath = join(works, 'kk-desk', 'desk.db');
        const { DESK_MIGRATIONS } = await import('../../src/desk/migrations');
        mkdirSync(dirname(deskPath), { recursive: true });
        const db = new Database(deskPath, { create: true });
        db.exec('CREATE TABLE "__kk_desk_migrations" (id text PRIMARY KEY, applied_at integer NOT NULL DEFAULT 0)');
        for (const migration of DESK_MIGRATIONS) {
            db.exec(migration.sql);
            db.exec(`INSERT INTO "__kk_desk_migrations" (id) VALUES ('${migration.id}')`);
        }
        db.close();

        const desk = await openDeskStore({ path: deskPath });
        try {
            const item = await desk.createItem({ title: 'Legacy', body: 'body', slug: 'legacy' });
            expect(item.slug).toBe('legacy');
        } finally {
            await desk.close();
        }
    });
});
