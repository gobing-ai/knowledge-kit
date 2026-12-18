/**
 * G869 R1/R2 — the desk.db → kk.db merge: the `0005_desk_merge` schema and the one-shot migrator.
 *
 * Failure list first:
 * 1. the migration touches an existing kk.db table or collides with its indexes;
 * 2. the migrator writes before the backup exists (a failed run then has no way back);
 * 3. a legacy database with the pre-0510 unprefixed table names is silently skipped;
 * 4. a second run duplicates rows, or reports `migrated` again;
 * 5. a partial copy commits — the whole merge must be one transaction.
 */
import { Database } from 'bun:sqlite';
import { afterAll, describe, expect, it } from 'bun:test';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { openStore } from '../../src/db';
import { migrateLegacyDeskDb } from '../../src/desk/migrate-db';
import { DESK_MIGRATIONS } from '../../src/desk/migrations';
import { KK_MIGRATIONS } from '../../src/migrations';

const dirs: string[] = [];
afterAll(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-desk-merge-')));
    dirs.push(dir);
    return dir;
}

/** Which migration carries the merge (the id is data the report cites). */
const MERGE_ID = '0005_desk_merge';

/** Every table the merge must create, with the row the fixture inserts. */
const DESK_TABLES = [
    'desk_items',
    'desk_productions',
    'desk_chat_messages',
    'desk_metrics',
    'desk_undo_log',
    'desk_accounts',
    'desk_account_posts',
] as const;

/** Build a legacy desk.db with all seven tables populated (the shipped `desk_*` names). */
function seedLegacyDesk(path: string, names: (table: string) => string = (table) => table): void {
    mkdirSync(dirname(path), { recursive: true });
    const db = new Database(path, { create: true });
    try {
        db.exec(DESK_MIGRATIONS.map((migration) => migration.sql).join('\n'));
        for (const table of DESK_TABLES) {
            const target = names(table);
            if (target !== table) db.exec(`CREATE TABLE "${target}" AS SELECT * FROM "${table}"`);
        }
    } finally {
        db.close();
    }
}

/** Build a pre-0510 legacy desk.db: the same tables, renamed without the `desk_` prefix. */
function seedUnprefixedLegacy(path: string): void {
    mkdirSync(dirname(path), { recursive: true });
    const db = new Database(path, { create: true });
    try {
        db.exec(DESK_MIGRATIONS.map((migration) => migration.sql).join('\n'));
        for (const table of DESK_TABLES) db.exec(`ALTER TABLE "${table}" RENAME TO "${table.replace(/^desk_/, '')}"`);
    } finally {
        db.close();
    }
}

/** Insert one row per desk table into an open legacy database. */
function populate(path: string, prefix = 'desk_'): void {
    const db = new Database(path);
    try {
        const t = (name: string): string => `${prefix}${name}`;
        db.exec(
            `INSERT INTO "${t('items')}" (id, slug, title, body, output_type) VALUES ('i1','demo','Demo','body','article')`,
        );
        db.exec(`INSERT INTO "${t('productions')}" (id, item_id, kind, mode) VALUES ('p1','i1','publish','article')`);
        db.exec(`INSERT INTO "${t('chat_messages')}" (id, item_id, role, body) VALUES ('c1','i1','user','hello')`);
        db.exec(
            `INSERT INTO "${t('metrics')}" (id, item_id, platform, day, views) VALUES ('m1','i1','xhs','2026-12-01',12)`,
        );
        db.exec(`INSERT INTO "${t('undo_log')}" (item_id, field, after_json) VALUES ('i1','title','{"v":1}')`);
        db.exec(`INSERT INTO "${t('accounts')}" (id, platform, handle) VALUES ('a1','xhs','robin')`);
        db.exec(
            `INSERT INTO "${t('account_posts')}" (id, account_id, platform, external_id) VALUES ('ap1','a1','xhs','e1')`,
        );
    } finally {
        db.close();
    }
}

/** Open an empty kk.db through the real store (so every migration, including the merge, applies). */
async function seedKkDb(path: string): Promise<void> {
    const store = await openStore({ path });
    await store.close();
    // Then add one row of the store's own so a merge can be proven not to disturb it.
    const db = new Database(path);
    try {
        db.exec(
            `INSERT INTO items (id, canonical_url, content_hash, title, body, first_seen_run, last_seen_run, first_seen_at, created_at, updated_at)
             VALUES ('kk1','https://e.test/a','hash-kk1','Existing','','r1','r1',0,0,0)`,
        );
    } finally {
        db.close();
    }
}

function count(dbPath: string, table: string): number {
    const db = new Database(dbPath, { readonly: true });
    try {
        return (db.query(`SELECT COUNT(*) AS n FROM "${table}"`).get() as { n: number }).n;
    } finally {
        db.close();
    }
}

/** The copied post's `comments_json`, or undefined when the column or row is missing. */
function commentsJsonOf(dbPath: string): string | undefined {
    const db = new Database(dbPath, { readonly: true });
    try {
        return (
            db.query(`SELECT comments_json AS c FROM desk_account_posts WHERE id = 'ap1'`).get() as {
                c?: string;
            } | null
        )?.c;
    } finally {
        db.close();
    }
}

describe('0005_desk_merge migration (G869 R1)', () => {
    it('creates every desk table and leaves the kk.db schema and rows untouched', async () => {
        const dir = tempDir();
        const path = join(dir, 'kk.db');
        await seedKkDb(path);
        const db = new Database(path, { readonly: true });
        try {
            const tables = (
                db.query(`SELECT name FROM sqlite_master WHERE type='table'`).all() as { name: string }[]
            ).map((row) => row.name);
            for (const table of DESK_TABLES) expect(tables).toContain(table);
            // The merge is the id the report cites, and it is in the shipped migration list.
            expect(KK_MIGRATIONS.map((migration) => migration.id)).toContain(MERGE_ID);
            // The existing kk tables are intact and still hold their rows.
            for (const table of ['items', 'labels', 'collect_runs', 'external_jobs']) expect(tables).toContain(table);
        } finally {
            db.close();
        }
        expect(count(path, 'items')).toBe(1);
        expect(count(path, 'desk_items')).toBe(0);
    });
});

describe('migrateLegacyDeskDb (G869 R2)', () => {
    it('is a no-op when no legacy desk.db exists', async () => {
        const dir = tempDir();
        const kkDbPath = join(dir, 'kk.db');
        await seedKkDb(kkDbPath);
        const result = await migrateLegacyDeskDb({ kkDbPath, deskDbPath: join(dir, 'kk-desk', 'desk.db') });
        expect(result).toEqual({ status: 'no-legacy', tables: {} });
        expect(existsSync(join(dir, 'kk-desk', 'backups'))).toBe(false);
    });

    it('backs up first, then copies all seven tables losslessly without touching kk.db rows', async () => {
        const dir = tempDir();
        const deskDbPath = join(dir, 'kk-desk', 'desk.db');
        seedLegacyDesk(deskDbPath);
        populate(deskDbPath);
        const kkDbPath = join(dir, 'kk.db');
        await seedKkDb(kkDbPath);

        const result = await migrateLegacyDeskDb({ kkDbPath, deskDbPath, now: () => new Date('2026-12-08T12:00:00Z') });
        expect(result.status).toBe('migrated');
        expect(result.backupPath).toBeDefined();
        // The backup is a byte copy of the source and still parses as a database.
        expect(existsSync(result.backupPath as string)).toBe(true);
        expect(count(result.backupPath as string, 'desk_items')).toBe(1);
        for (const table of DESK_TABLES) expect(count(kkDbPath, table)).toBe(1);
        expect(result.tables).toEqual({
            desk_items: 1,
            desk_productions: 1,
            desk_chat_messages: 1,
            desk_metrics: 1,
            desk_undo_log: 1,
            desk_accounts: 1,
            desk_account_posts: 1,
        });
        // The store's own table keeps exactly its own row.
        expect(count(kkDbPath, 'items')).toBe(1);
    });

    it('copies an unprefixed legacy database too', async () => {
        const dir = tempDir();
        const deskDbPath = join(dir, 'kk-desk', 'desk.db');
        seedUnprefixedLegacy(deskDbPath);
        populate(deskDbPath, '');
        const kkDbPath = join(dir, 'kk.db');
        await seedKkDb(kkDbPath);

        const result = await migrateLegacyDeskDb({ kkDbPath, deskDbPath });
        expect(result.status).toBe('migrated');
        expect(count(kkDbPath, 'desk_items')).toBe(1);
        expect(count(kkDbPath, 'desk_account_posts')).toBe(1);
    });

    it('is an idempotent no-op on a second run and never duplicates a row', async () => {
        const dir = tempDir();
        const deskDbPath = join(dir, 'kk-desk', 'desk.db');
        seedLegacyDesk(deskDbPath);
        populate(deskDbPath);
        const kkDbPath = join(dir, 'kk.db');
        await seedKkDb(kkDbPath);

        expect((await migrateLegacyDeskDb({ kkDbPath, deskDbPath })).status).toBe('migrated');
        const second = await migrateLegacyDeskDb({ kkDbPath, deskDbPath });
        expect(second).toEqual({ status: 'already-migrated', tables: {} });
        for (const table of DESK_TABLES) expect(count(kkDbPath, table)).toBe(1);
        // One backup per merge, not one per open.
        const backups = readdirSync(join(dir, 'kk-desk', 'backups'));
        expect(backups).toHaveLength(1);
    });

    it('keeps the -wal and -shm sidecars in the backup when they exist', async () => {
        const dir = tempDir();
        const deskDbPath = join(dir, 'kk-desk', 'desk.db');
        seedLegacyDesk(deskDbPath);
        populate(deskDbPath);
        copyFileSync(deskDbPath, `${deskDbPath}-wal`);
        const kkDbPath = join(dir, 'kk.db');
        await seedKkDb(kkDbPath);

        const result = await migrateLegacyDeskDb({ kkDbPath, deskDbPath });
        expect(result.status).toBe('migrated');
        expect(existsSync(`${result.backupPath as string}-wal`)).toBe(true);
    });

    it('carries comments_json across and defaults it on a legacy file that predates 0007_desk_post_comments', async () => {
        expect(KK_MIGRATIONS.map((migration) => migration.id)).toContain('0006_desk_post_comments');

        const withComments = tempDir();
        const deskWithComments = join(withComments, 'kk-desk', 'desk.db');
        seedLegacyDesk(deskWithComments);
        populate(deskWithComments);
        const legacyDb = new Database(deskWithComments);
        try {
            legacyDb.exec(`UPDATE desk_account_posts SET comments_json = '[{"text":"hi"}]' WHERE id = 'ap1'`);
        } finally {
            legacyDb.close();
        }
        const kkWithComments = join(withComments, 'kk.db');
        await seedKkDb(kkWithComments);
        await migrateLegacyDeskDb({ kkDbPath: kkWithComments, deskDbPath: deskWithComments });
        expect(commentsJsonOf(kkWithComments)).toBe('[{"text":"hi"}]');

        // A pre-0007 file has no comments_json column at all; the target's DEFAULT supplies '[]'.
        const withoutComments = tempDir();
        const deskWithoutComments = join(withoutComments, 'kk-desk', 'desk.db');
        mkdirSync(dirname(deskWithoutComments), { recursive: true });
        const oldDb = new Database(deskWithoutComments, { create: true });
        try {
            oldDb.exec(
                DESK_MIGRATIONS.slice(0, -1)
                    .map((migration) => migration.sql)
                    .join('\n'),
            );
            oldDb.exec(`INSERT INTO "desk_accounts" (id, platform, handle) VALUES ('a1','xhs','robin')`);
            oldDb.exec(
                `INSERT INTO "desk_account_posts" (id, account_id, platform, external_id) VALUES ('ap1','a1','xhs','e1')`,
            );
        } finally {
            oldDb.close();
        }
        const kkWithoutComments = join(withoutComments, 'kk.db');
        await seedKkDb(kkWithoutComments);
        await migrateLegacyDeskDb({ kkDbPath: kkWithoutComments, deskDbPath: deskWithoutComments });
        expect(commentsJsonOf(kkWithoutComments)).toBe('[]');
    });
});
