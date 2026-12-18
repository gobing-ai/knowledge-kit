import { Database } from 'bun:sqlite';
import { dirname, join } from 'node:path';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';

/**
 * The one-shot desk.db → kk.db merge (G869 R2, ADR-069 / ADR-030).
 *
 * Media Desk used to keep its workbench in a SECOND SQLite file (`<works>/kk-desk/desk.db`). ADR-069's
 * merge folds those `desk_*` tables into the project store so one connection, one WAL and one
 * `busy_timeout` cover the collector and the workbench alike.
 *
 * The order is load-bearing: **backup first, then one transaction**. A migrator that writes before it
 * has a restore point can leave an operator with neither the old file nor a complete new one, and a
 * migrator that commits table by table can leave a half-merged store. So:
 *
 * 1. no legacy file → `no-legacy`, nothing written, no backup;
 * 2. the `desk_merge_state` marker (written by `0005_desk_merge`) already names the source → `already-migrated`;
 * 3. copy `desk.db` (and its `-wal`/`-shm` sidecars) beside it under `backups/`;
 * 4. `ATTACH` the legacy file and copy all seven tables with `INSERT OR IGNORE` inside ONE
 *    `BEGIN IMMEDIATE` transaction, then record the marker in the same transaction.
 *
 * `INSERT OR IGNORE` plus the marker makes a re-run safe even if the marker was lost: the copy cannot
 * duplicate a row whose primary key already exists.
 */

/** The legacy tables this merge owns, in dependency order. */
export const DESK_MERGE_TABLES = [
    'desk_items',
    'desk_productions',
    'desk_chat_messages',
    'desk_metrics',
    'desk_undo_log',
    'desk_accounts',
    'desk_account_posts',
] as const;

/** One legacy table name. */
export type DeskMergeTable = (typeof DESK_MERGE_TABLES)[number];

/** The `desk_merge_state` row id a completed merge leaves behind. */
export const DESK_MERGE_MARKER = 'desk.db';

/** Options for {@link migrateLegacyDeskDb}. */
export interface MigrateDeskDbOptions {
    /** The project store this merge writes into (`<works>/.kk.db` / `kk.db`). */
    kkDbPath: string;
    /** The legacy Media Desk database (`<works>/kk-desk/desk.db`). */
    deskDbPath: string;
    /** Clock seam for the backup file's timestamp; tests pin it. */
    now?: () => Date;
}

/** What one merge attempt did. `tables` counts the rows copied per table (empty for a no-op). */
export interface MigrateDeskDbResult {
    status: 'no-legacy' | 'already-migrated' | 'migrated';
    /** Absolute backup path, set only by a real merge. */
    backupPath?: string;
    tables: Partial<Record<DeskMergeTable, number>>;
}

/**
 * Copy one binary file (a SQLite database or its WAL sidecar).
 *
 * The FileSystem seam is text-only, so a byte-exact database copy is the binary-IO class the
 * `no-direct-fs-io` rule exempts elsewhere (image-gen/voice-gen byte writers). `Bun.file` is used
 * directly here — no `node:fs` — and the destination's parent is ensured through the seam.
 *
 * @param source - absolute source path.
 * @param target - absolute destination path.
 */
async function copyBinary(source: string, target: string): Promise<void> {
    const bytes = await Bun.file(source).arrayBuffer();
    await Bun.file(target).write(bytes);
}

/** `YYYYMMDDTHHMMSSZ` — filename-safe and sortable. */
function stamp(now: Date): string {
    return now
        .toISOString()
        .replace(/[-:]/g, '')
        .replace(/\.\d{3}Z$/, 'Z');
}

/** True when `table` exists in the attached database. */
function hasTable(db: Database, schema: string, table: string): boolean {
    const row = db
        .query(`SELECT name FROM ${schema}.sqlite_master WHERE type='table' AND name = ? LIMIT 1`)
        .get(table) as { name?: string } | null;
    return row?.name === table;
}

/** The column names of one table in a schema (used to copy only the columns both sides share). */
function columnsOf(db: Database, schema: string, table: string): string[] {
    return (db.query(`PRAGMA ${schema}.table_info("${table}")`).all() as { name: string }[]).map((row) => row.name);
}

/**
 * Fold a legacy desk.db into kk.db.
 *
 * @param options - the two database paths and the clock seam.
 * @returns the status, the backup path and the per-table row counts.
 */
export async function migrateLegacyDeskDb(options: MigrateDeskDbOptions): Promise<MigrateDeskDbResult> {
    if (!(await Bun.file(options.deskDbPath).exists())) return { status: 'no-legacy', tables: {} };

    const db = new Database(options.kkDbPath, { create: true });
    try {
        db.exec('PRAGMA busy_timeout = 5000');
        const migrated = db.query(`SELECT id FROM desk_merge_state WHERE id = ? LIMIT 1`).get(DESK_MERGE_MARKER) as {
            id?: string;
        } | null;
        if (migrated?.id === DESK_MERGE_MARKER) return { status: 'already-migrated', tables: {} };

        // Backup BEFORE the ATTACH/writes: a failed copy must leave the source untouched and restorable.
        const backupDir = join(dirname(options.deskDbPath), 'backups');
        await createNodeFileSystem().ensureDir(backupDir);
        const backupPath = join(backupDir, `desk-${stamp((options.now ?? (() => new Date()))())}.db`);
        await copyBinary(options.deskDbPath, backupPath);
        for (const sidecar of ['-wal', '-shm']) {
            if (await Bun.file(`${options.deskDbPath}${sidecar}`).exists()) {
                await copyBinary(`${options.deskDbPath}${sidecar}`, `${backupPath}${sidecar}`);
            }
        }

        db.exec(`ATTACH DATABASE '${options.deskDbPath.replace(/'/g, "''")}' AS legacy`);
        const tables: Partial<Record<DeskMergeTable, number>> = {};
        try {
            db.exec('BEGIN IMMEDIATE');
            try {
                for (const table of DESK_MERGE_TABLES) {
                    // The pre-0510 databases named the tables without the prefix; accept both and copy
                    // only the columns both schemas share (a legacy file may predate newer columns).
                    const source = hasTable(db, 'legacy', table)
                        ? table
                        : hasTable(db, 'legacy', table.replace(/^desk_/, ''))
                          ? table.replace(/^desk_/, '')
                          : null;
                    if (source === null) {
                        tables[table] = 0;
                        continue;
                    }
                    const target = columnsOf(db, 'main', table);
                    const legacy = new Set(columnsOf(db, 'legacy', source));
                    // Only shared columns are copied, so `comments_json` (`0006_desk_post_comments`)
                    // is preserved when the legacy file has it and falls to its DEFAULT '[]' when not.
                    const shared = target.filter((column) => legacy.has(column));
                    const list = shared.map((column) => `"${column}"`).join(', ');
                    db.exec(`INSERT OR IGNORE INTO main."${table}" (${list}) SELECT ${list} FROM legacy."${source}"`);
                    const row = db.query(`SELECT COUNT(*) AS n FROM main."${table}"`).get() as { n: number };
                    tables[table] = row.n;
                }
                db.exec(`INSERT INTO desk_merge_state (id, merged_at) VALUES (?, ?)`, [
                    DESK_MERGE_MARKER,
                    (options.now ?? (() => new Date()))().getTime(),
                ]);
                db.exec('COMMIT');
            } catch (error) {
                db.exec('ROLLBACK');
                throw error;
            }
        } finally {
            db.exec('DETACH DATABASE legacy');
        }
        return { status: 'migrated', backupPath, tables };
    } finally {
        db.close();
    }
}
