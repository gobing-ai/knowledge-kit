import { Database } from 'bun:sqlite';
import { randomUUID } from 'node:crypto';
import type { DbAdapter, DbBatchOp } from '@gobing-ai/ts-db';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';
import { journalModePragma, SQLITE_BUSY_TIMEOUT_MS } from '../db';
import { applyKkMigrations, DESK_MIGRATION_JOURNAL } from '../migrations';
import { migrateLegacyDeskDb } from './migrate-db';
import { DESK_MIGRATIONS } from './migrations';
import { DESK_UNDO_LIMIT, jsonEqual, revertField } from './undo';

/**
 * The kk-desk workbench store (`<works_dir>/kk-desk/desk.db`) — items, productions, chat, metrics
 * and the undo log (ADR-069 R1/R8).
 *
 * Disposable by contract (ADR-042): the works root holds only `kk.db` plus run directories, so
 * nothing here is backed up and nothing here is authoritative. Durable voice/style config lives in
 * `~/.config/kk/desk/` and is owned by the CLI config store, not this file. Since 0510 the ideas
 * themselves are canonical as `desk-idea/v1` Markdown under `desk.root`: this store indexes that
 * Markdown (`source_path`/`source_hash`) and is rebuildable by `syncDeskStore`.
 */

/** One workbench item (an idea, draft or published article) as stored. */
export interface DeskItemRecord {
    id: string;
    slug: string;
    title: string;
    body: string;
    status: string;
    stage: string | null;
    tagsJson: string;
    coverJson: string | null;
    voiceCardId: string | null;
    /** The immutable AI draft the human edits are measured against (R9 edit-ratio learning). */
    aiBody: string | null;
    /** SHA-256 per exported file at the last local export (R6 tamper check). */
    savedHashesJson: string | null;
    /** `article` (default) | `image` | `storyboard` | `song` | `podcast` | `video` (0513). */
    outputType: string;
    /** The template id the item was authored from. */
    templateId: string | null;
    /** Absolute path of the canonical `desk-idea/v1` Markdown file, when one exists. */
    sourcePath: string | null;
    /** SHA-256 of that file's bytes at the last write-through or sync. */
    sourceHash: string | null;
    /** `desk-idea/v1` `refs[]` — links to `.works/kk.db` items or URLs, JSON-encoded. */
    refsJson: string;
    /** Target channel ids for the publishing plan, JSON-encoded. */
    targetChannelsJson: string;
    scheduledAt: string | null;
    publishedAt: string | null;
    createdAt: number;
    updatedAt: number;
}

/** Fields a caller may patch on an item. Anything else is ignored — never interpolated into SQL. */
export type DeskItemPatch = Partial<
    Pick<
        DeskItemRecord,
        | 'slug'
        | 'title'
        | 'body'
        | 'status'
        | 'stage'
        | 'tagsJson'
        | 'coverJson'
        | 'voiceCardId'
        | 'aiBody'
        | 'savedHashesJson'
        | 'outputType'
        | 'templateId'
        | 'sourcePath'
        | 'sourceHash'
        | 'refsJson'
        | 'targetChannelsJson'
        | 'scheduledAt'
        | 'publishedAt'
    >
>;

/** One asynchronous production attached to an item. */
export interface DeskProductionRecord {
    id: string;
    itemId: string;
    kind: string;
    status: string;
    /** `article` (default) | `script-storyboard` — the production's shape (0501). */
    mode: string;
    /** The locked character/setting sheet every storyboard shot prompt is prefixed with. */
    characters: string | null;
    /** The ordered storyboard shot list, JSON-encoded (null for an article production). */
    shotsJson: string | null;
    /** Spur workflow run id that produced this row, when it was launched asynchronously. */
    workflowRunId: string | null;
    outputJson: string | null;
    error: string | null;
    createdAt: number;
    updatedAt: number;
}

/** One storyboard shot as stored in `productions.shots_json`. */
export interface DeskShotRecord {
    no: number;
    shot: string;
    visual: string;
    voice: string;
    seconds: number;
    prompt: string;
    /** `pending` | `done` | `failed`. */
    status: string;
    /** Figure file name inside the item's file dir (`shot-01.png`). */
    src: string | null;
    error: string | null;
}

/** One chat turn in an item's Studio thread. */
export interface DeskChatRecord {
    id: string;
    itemId: string;
    role: string;
    body: string;
    patchJson: string | null;
    createdAt: number;
}

/** One metric snapshot for an item (or an account-level row when `itemId` is empty). */
export interface DeskMetricRecord {
    id: string;
    itemId: string;
    platform: string;
    day: string;
    views: number;
    likes: number;
    comments: number;
    shares: number;
    source: string;
    createdAt: number;
}

/** One imported social account. */
export interface DeskAccountRecord {
    id: string;
    platform: string;
    handle: string;
    importer: string;
    createdAt: number;
    updatedAt: number;
}

/** One imported post, deduplicated by `(platform, external_id)`. */
export interface DeskAccountPostRecord {
    id: string;
    accountId: string;
    platform: string;
    externalId: string;
    title: string;
    body: string;
    url: string | null;
    publishedAt: string | null;
    views: number;
    likes: number;
    comments: number;
    shares: number;
    /** The cumulative `comments` count stays a number; captured reader comments live here as a JSON array. */
    commentsJson: string;
    createdAt: number;
}

/** One post row to upsert; `commentsJson` is optional so existing callers keep working. */
export interface DeskAccountPostInput
    extends Omit<DeskAccountPostRecord, 'id' | 'accountId' | 'createdAt' | 'commentsJson'> {
    commentsJson?: string;
}

/** One recorded field edit — the undo log's row. */
export interface DeskUndoRecord {
    seq: number;
    itemId: string;
    field: string;
    beforeJson: string | null;
    afterJson: string;
    createdAt: number;
}

/** The result of {@link DeskStore.revert}. */
export interface DeskRevertResult {
    /** False when the entry is unknown, the item is gone, or a newer write owns the field. */
    reverted: boolean;
    /** The undo entry that was consulted, when one was found. */
    entry?: DeskUndoRecord;
    /** `restored` | `diverged` | `missing`. */
    reason: 'restored' | 'diverged' | 'missing';
}

/** Logical item field → SQLite column. The only field names that ever reach a statement. */
const ITEM_COLUMNS: Record<keyof DeskItemPatch, string> = {
    slug: 'slug',
    title: 'title',
    body: 'body',
    status: 'status',
    stage: 'stage',
    tagsJson: 'tags_json',
    coverJson: 'cover_json',
    voiceCardId: 'voice_card_id',
    aiBody: 'ai_body',
    savedHashesJson: 'saved_hashes_json',
    outputType: 'output_type',
    templateId: 'template_id',
    sourcePath: 'source_path',
    sourceHash: 'source_hash',
    refsJson: 'refs_json',
    targetChannelsJson: 'target_channels_json',
    scheduledAt: 'scheduled_at',
    publishedAt: 'published_at',
};

const ITEM_SELECT = `SELECT id, slug, title, body, status, stage, tags_json AS tagsJson,
        cover_json AS coverJson, voice_card_id AS voiceCardId, ai_body AS aiBody,
        saved_hashes_json AS savedHashesJson, output_type AS outputType, template_id AS templateId,
        source_path AS sourcePath, source_hash AS sourceHash, refs_json AS refsJson,
        target_channels_json AS targetChannelsJson, scheduled_at AS scheduledAt, published_at AS publishedAt,
        created_at AS createdAt, updated_at AS updatedAt
 FROM desk_items`;

const PRODUCTION_SELECT = `SELECT id, item_id AS itemId, kind, status, mode, characters,
        shots_json AS shotsJson, output_json AS outputJson, error, workflow_run_id AS workflowRunId,
        created_at AS createdAt, updated_at AS updatedAt
 FROM desk_productions`;

const METRIC_SELECT = `SELECT id, item_id AS itemId, platform, day, views, likes, comments, shares, source,
        created_at AS createdAt
 FROM desk_metrics`;

const UNDO_SELECT = `SELECT seq, item_id AS itemId, field, before_json AS beforeJson, after_json AS afterJson,
        created_at AS createdAt
 FROM desk_undo_log`;

/** An open desk store: the item/production/chat/metric/undo surfaces plus the connection lifecycle. */
export interface DeskStore {
    /** Read one item, or `null` when it does not exist. */
    getItem(id: string): Promise<DeskItemRecord | null>;
    /** Read one item by its URL slug (`items.slug` is UNIQUE). */
    getItemBySlug(slug: string): Promise<DeskItemRecord | null>;
    /** Most-recently-updated items first. */
    listItems(limit?: number): Promise<DeskItemRecord[]>;
    /** Insert a new item. A repeated id or slug fails loudly. */
    createItem(input?: {
        id?: string;
        title?: string;
        body?: string;
        status?: string;
        tagsJson?: string;
        slug?: string;
        outputType?: string;
        templateId?: string | null;
        refsJson?: string;
        targetChannelsJson?: string;
        scheduledAt?: string | null;
        publishedAt?: string | null;
        /** Durable-Markdown binding, written by the write-through/sync layer. */
        sourcePath?: string | null;
        sourceHash?: string | null;
        /** Preserved only by `syncDeskStore`, so a restored idea keeps its original timestamp. */
        createdAt?: number;
    }): Promise<DeskItemRecord>;
    /** Patch the given fields, recording one undo entry per changed field. */
    updateItem(id: string, patch: DeskItemPatch, options?: { recordUndo?: boolean }): Promise<DeskItemRecord | null>;
    /** The newest undo entries for an item, newest first. */
    listUndo(itemId: string): Promise<DeskUndoRecord[]>;
    /**
     * Revert one recorded field edit by the 3-way rule (`revertField`): the field is restored only
     * while it still holds the value that edit wrote, so a concurrent production survives.
     */
    revert(itemId: string, seq?: number): Promise<DeskRevertResult>;
    /** Create a queued production; `mode` selects the article (default) or storyboard shape. */
    createProduction(itemId: string, kind: string, mode?: string): Promise<DeskProductionRecord>;
    /** Store the locked characters sheet and the ordered shot list on a production. */
    saveStoryboard(id: string, input: { characters: string; shots: readonly DeskShotRecord[] }): Promise<void>;
    /** Mark a production done and persist its output. */
    completeProduction(id: string, outputJson: string): Promise<DeskProductionRecord | null>;
    /** Record the Spur workflow run a production was launched as (the async handoff). */
    setProductionRunId(id: string, workflowRunId: string): Promise<DeskProductionRecord | null>;
    /** Resolve the production a run belongs to — the continue route's tracked-run check. */
    findProductionByRunId(workflowRunId: string): Promise<DeskProductionRecord | null>;
    /** Productions for one item, newest first. */
    listProductions(itemId: string): Promise<DeskProductionRecord[]>;
    /** Append one chat turn. */
    appendChat(input: {
        itemId: string;
        role: string;
        body: string;
        patchJson?: string | null;
    }): Promise<DeskChatRecord>;
    /** Chat turns for one item, oldest first. */
    listChat(itemId: string, limit?: number): Promise<DeskChatRecord[]>;
    /** Insert or update the (platform, item, day) metric row. */
    upsertMetric(input: {
        itemId?: string;
        platform: string;
        day: string;
        views?: number;
        likes?: number;
        comments?: number;
        shares?: number;
        source?: string;
    }): Promise<DeskMetricRecord>;
    /** Metric rows, newest day first; all items when `itemId` is omitted. */
    listMetrics(itemId?: string): Promise<DeskMetricRecord[]>;
    /** Insert or update an account by `(platform, handle)`. */
    upsertAccount(input: { platform: string; handle: string; importer?: string }): Promise<DeskAccountRecord>;
    /** Every imported account. */
    listAccounts(): Promise<DeskAccountRecord[]>;
    /**
     * Insert or update posts by `(platform, externalId)`. Returns the number of NEW rows, which is
     * what makes a re-import visibly a no-op.
     */
    upsertAccountPosts(
        accountId: string,
        posts: readonly DeskAccountPostInput[],
    ): Promise<{ inserted: number; updated: number }>;
    /** Posts for one account, engagement-sorted (views desc), newest first on a tie. */
    listAccountPosts(accountId?: string): Promise<DeskAccountPostRecord[]>;
    /** Delete an item and every workbench row that hangs off it. `false` when it did not exist. */
    deleteItem(id: string): Promise<boolean>;
    /** Migrations applied by this open (`0` when the journal was already complete). */
    appliedMigrations: number;
    /** Release the connection (async so callers can `await` it like `Store.close`). */
    close(): Promise<void>;
}

/** Options for {@link openDeskStore}. */
export interface OpenDeskStoreOptions {
    /** Absolute path to the database this desk store opens (a kk.db, or a pre-merge desk.db). */
    path: string;
    /** Apply pending migrations on open. Default `true`. */
    migrate?: boolean;
    /**
     * The pre-merge Media Desk database to fold in, when this store targets a shared kk.db
     * (`<works>/kk.db`). `migrateLegacyDeskDb` handles absence and repeat runs, so a caller passes
     * the path unconditionally. Omitted for a standalone desk database (older callers, tests).
     */
    legacyDeskDbPath?: string;
}

/**
 * Legacy (pre-0510) desk.db names, adopted in place before the migrations run.
 *
 * ADR-042 calls desk.db disposable, but an operator upgrade must not orphan the ideas already in it:
 * renaming the old tables onto the `desk_*` names keeps their rows and makes the `IF NOT EXISTS`
 * DDL a no-op. The old index names are dropped so the `desk_*` ones replace them instead of stacking
 * a duplicate unique index on the same columns.
 */
const LEGACY_DESK_TABLES: readonly (readonly [string, string])[] = [
    ['items', 'desk_items'],
    ['productions', 'desk_productions'],
    ['chat_messages', 'desk_chat_messages'],
    ['metrics', 'desk_metrics'],
    ['undo_log', 'desk_undo_log'],
    ['accounts', 'desk_accounts'],
    ['account_posts', 'desk_account_posts'],
];

const LEGACY_DESK_INDEXES = [
    'items_slug',
    'productions_item',
    'chat_messages_item',
    'metrics_identity',
    'undo_log_item',
    'accounts_identity',
    'account_posts_identity',
    'account_posts_account',
];

async function tableExists(adapter: DbAdapter, name: string): Promise<boolean> {
    const row = await adapter.queryFirst<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1",
        name,
    );
    return row !== undefined;
}

/** Rename a pre-0510 desk.db onto the namespaced schema. Writer-only (never on `migrate: false`). */
/**
 * True when `path` is an unmerged desk.db rather than a kk.db.
 *
 * The desk's own journal (`__kk_desk_migrations`) is the marker: a database that carries it and no
 * `__kk_store_migrations` predates the merge and still needs its desk-era adoption. A fresh path is
 * neither, and takes the kk.db branch.
 */
async function isStandaloneDeskDb(path: string): Promise<boolean> {
    if (!(await Bun.file(path).exists())) return false;
    try {
        const db = new Database(path, { readonly: true });
        try {
            const names = new Set(
                (db.query("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map(
                    (row) => row.name,
                ),
            );
            return names.has(DESK_MIGRATION_JOURNAL) && !names.has('__kk_store_migrations');
        } finally {
            db.close();
        }
    } catch {
        return false;
    }
}

async function adoptLegacyDeskSchema(adapter: DbAdapter): Promise<void> {
    for (const [legacy, namespaced] of LEGACY_DESK_TABLES) {
        if (!(await tableExists(adapter, legacy)) || (await tableExists(adapter, namespaced))) continue;
        await adapter.exec(`ALTER TABLE "${legacy}" RENAME TO "${namespaced}"`);
    }
    for (const index of LEGACY_DESK_INDEXES) {
        await adapter.exec(`DROP INDEX IF EXISTS "${index}"`);
    }
}

/**
 * Drop a deleted database's orphaned `-wal`/`-shm` siblings.
 *
 * bun-sqlite leaves both behind after a clean close, and SQLite refuses to open a database whose WAL
 * outlived it (`SQLITE_IOERR_SHORT_READ`). Removing the orphans is what makes the documented recovery
 * — delete `desk.db`, run `kk desk sync` — work instead of bricking the desk store.
 */
async function clearOrphanedWal(path: string): Promise<void> {
    const fs = createNodeFileSystem();
    if (await fs.exists(path)) return;
    for (const suffix of ['-wal', '-shm']) {
        const sibling = `${path}${suffix}`;
        if (await fs.exists(sibling)) await fs.deleteFile(sibling);
    }
}

/**
 * Open (creating if absent) the kk-desk SQLite store and apply its migrations.
 *
 * `@gobing-ai/ts-db` is imported LAZILY so importing `@gobing-ai/kk-store` never loads the
 * Bun-native SQLite driver until a desk store is actually opened.
 *
 * `migrate: false` (the Board reader) writes nothing at all: no legacy adoption, no DDL, no journal
 * row, and no `PRAGMA journal_mode` — that pragma is persistent in the file header, so issuing it
 * would change the bytes of a store the caller promised to leave alone (the same rule `openStore`
 * follows).
 */
export async function openDeskStore(options: OpenDeskStoreOptions): Promise<DeskStore> {
    const { createDbAdapter } = await import('@gobing-ai/ts-db');
    // A deleted database whose `-wal`/`-shm` survived it breaks ANY opener (`SQLITE_IOERR_SHORT_READ`),
    // so the repair runs for a kk.db too — it only removes sidecars whose main file is gone.
    if (options.migrate !== false) await clearOrphanedWal(options.path);
    const deskEra =
        options.migrate !== false && options.legacyDeskDbPath === undefined && (await isStandaloneDeskDb(options.path));
    const adapter: DbAdapter = await createDbAdapter({
        driver: 'bun-sqlite',
        url: options.path,
        ...(options.migrate === false ? { pragmas: { journalMode: 'PRAGMA journal_mode' } } : {}),
    });
    try {
        const journalPragma = journalModePragma(options.migrate);
        if (journalPragma !== null) await adapter.exec(journalPragma);
        await adapter.exec(`PRAGMA busy_timeout = ${SQLITE_BUSY_TIMEOUT_MS}`);
        let appliedMigrations = 0;
        if (options.migrate !== false) {
            if (deskEra) {
                // An unmerged desk.db: adopt the pre-0510 names and advance its OWN journal. Folding it
                // into kk.db is `migrateLegacyDeskDb`'s job, never this branch's — `items` here is the
                // desk table, while in a kk.db `items` belongs to the collector.
                await adoptLegacyDeskSchema(adapter);
                appliedMigrations = await applyKkMigrations(
                    adapter,
                    DESK_MIGRATIONS,
                    undefined,
                    DESK_MIGRATION_JOURNAL,
                );
            } else {
                // A kk.db: the desk tables arrive through the store's own `0005_desk_merge`, so the
                // store journal is the single authority (ADR-069 amendment 2026-12-08).
                appliedMigrations = await applyKkMigrations(adapter);
                if (options.legacyDeskDbPath !== undefined) {
                    const merged = await migrateLegacyDeskDb({
                        kkDbPath: options.path,
                        deskDbPath: options.legacyDeskDbPath,
                    });
                    if (merged.status === 'migrated') appliedMigrations += 1;
                }
            }
        }
        return createDeskStore(adapter, appliedMigrations);
    } catch (error) {
        try {
            adapter.close();
        } catch {
            /* Preserve the open failure. */
        }
        throw error;
    }
}

function createDeskStore(adapter: DbAdapter, appliedMigrations: number): DeskStore {
    async function getItem(id: string): Promise<DeskItemRecord | null> {
        const row = await adapter.queryFirst<DeskItemRecord>(`${ITEM_SELECT} WHERE id = ?`, id);
        return row ?? null;
    }

    async function pruneUndo(itemId: string): Promise<void> {
        await adapter.run(
            `DELETE FROM desk_undo_log WHERE item_id = ? AND seq NOT IN (
                 SELECT seq FROM desk_undo_log WHERE item_id = ? ORDER BY seq DESC LIMIT ?
             )`,
            itemId,
            itemId,
            DESK_UNDO_LIMIT,
        );
    }

    async function updateItem(
        id: string,
        patch: DeskItemPatch,
        options: { recordUndo?: boolean } = {},
    ): Promise<DeskItemRecord | null> {
        const current = await getItem(id);
        if (current === null) return null;
        const now = Date.now();
        const sets: string[] = [];
        const params: unknown[] = [];
        const undo: DbBatchOp[] = [];
        for (const [key, value] of Object.entries(patch) as [keyof DeskItemPatch, unknown][]) {
            const column = ITEM_COLUMNS[key];
            if (column === undefined) continue;
            const before = current[key] ?? null;
            const after = value ?? null;
            if (jsonEqual(before, after)) continue;
            sets.push(`"${column}" = ?`);
            params.push(after);
            if (options.recordUndo !== false) {
                undo.push({
                    sql: `INSERT INTO desk_undo_log (item_id, field, before_json, after_json, created_at)
                          VALUES (?, ?, ?, ?, ?)`,
                    params: [id, key, JSON.stringify(before), JSON.stringify(after), now],
                });
            }
        }
        if (sets.length === 0) return current;
        sets.push('"updated_at" = ?');
        params.push(now);
        if (undo.length > 0) {
            undo.push({ sql: `UPDATE desk_items SET ${sets.join(', ')} WHERE id = ?`, params: [...params, id] });
            await adapter.batch(undo);
            await pruneUndo(id);
        } else {
            await adapter.run(`UPDATE desk_items SET ${sets.join(', ')} WHERE id = ?`, ...params, id);
        }
        return getItem(id);
    }

    return {
        appliedMigrations,
        getItem,

        async getItemBySlug(slug) {
            const row = await adapter.queryFirst<DeskItemRecord>(`${ITEM_SELECT} WHERE slug = ?`, slug);
            return row ?? null;
        },

        async listItems(limit = 200) {
            return adapter.queryAll<DeskItemRecord>(
                `${ITEM_SELECT} ORDER BY updated_at DESC, rowid DESC LIMIT ?`,
                limit,
            );
        },

        async createItem(input = {}) {
            const now = Date.now();
            const id = input.id ?? randomUUID();
            await adapter.run(
                `INSERT INTO desk_items (id, slug, title, body, status, tags_json, output_type, template_id,
                     source_path, source_hash, refs_json, target_channels_json, scheduled_at, published_at,
                     created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                id,
                input.slug ?? id,
                input.title ?? '',
                input.body ?? '',
                input.status ?? 'idea',
                input.tagsJson ?? '[]',
                input.outputType ?? 'article',
                input.templateId ?? null,
                input.sourcePath ?? null,
                input.sourceHash ?? null,
                input.refsJson ?? '[]',
                input.targetChannelsJson ?? '[]',
                input.scheduledAt ?? null,
                input.publishedAt ?? null,
                input.createdAt ?? now,
                now,
            );
            return await getItem(id).then((created) => {
                if (created === null) throw new Error(`desk.items.create: inserted row ${id} is unreadable`);
                return created;
            });
        },

        updateItem,

        async deleteItem(id) {
            const existing = await getItem(id);
            if (existing === null) return false;
            await adapter.batch([
                { sql: 'DELETE FROM desk_productions WHERE item_id = ?', params: [id] },
                { sql: 'DELETE FROM desk_chat_messages WHERE item_id = ?', params: [id] },
                { sql: 'DELETE FROM desk_undo_log WHERE item_id = ?', params: [id] },
                { sql: 'DELETE FROM desk_items WHERE id = ?', params: [id] },
            ]);
            return true;
        },

        async listUndo(itemId) {
            return adapter.queryAll<DeskUndoRecord>(`${UNDO_SELECT} WHERE item_id = ? ORDER BY seq DESC`, itemId);
        },

        async revert(itemId, seq) {
            const entry =
                seq === undefined
                    ? await adapter.queryFirst<DeskUndoRecord>(
                          `${UNDO_SELECT} WHERE item_id = ? ORDER BY seq DESC LIMIT 1`,
                          itemId,
                      )
                    : await adapter.queryFirst<DeskUndoRecord>(
                          `${UNDO_SELECT} WHERE item_id = ? AND seq = ?`,
                          itemId,
                          seq,
                      );
            if (entry === undefined) return { reverted: false, reason: 'missing' };
            const field = entry.field as keyof DeskItemPatch;
            const column = ITEM_COLUMNS[field];
            if (column === undefined) return { reverted: false, entry, reason: 'missing' };
            // Read the field straight from the row: the 3-way rule must compare against what is
            // stored NOW, including any write a concurrent production made.
            const liveRow = await adapter.queryFirst<{ value: unknown }>(
                `SELECT "${column}" AS value FROM desk_items WHERE id = ?`,
                itemId,
            );
            if (liveRow === undefined) return { reverted: false, entry, reason: 'missing' };
            const before = entry.beforeJson === null ? null : JSON.parse(entry.beforeJson);
            const after = JSON.parse(entry.afterJson);
            const merged = revertField(before, after, liveRow.value ?? null);
            if (!merged.reverted) return { reverted: false, entry, reason: 'diverged' };
            await updateItem(itemId, { [field]: merged.value } as DeskItemPatch, { recordUndo: false });
            // Consume the applied entry on stack-pop reverts (`seq === undefined`) so consecutive
            // Undo clicks walk down the stack; explicit-seq reverts retain the audit row.
            if (seq === undefined) {
                await adapter.run('DELETE FROM desk_undo_log WHERE item_id = ? AND seq = ?', itemId, entry.seq);
            }
            return { reverted: true, entry, reason: 'restored' };
        },

        async createProduction(itemId, kind, mode = 'article') {
            const now = Date.now();
            const id = randomUUID();
            await adapter.run(
                `INSERT INTO desk_productions (id, item_id, kind, status, mode, created_at, updated_at)
                 VALUES (?, ?, ?, 'queued', ?, ?, ?)`,
                id,
                itemId,
                kind,
                mode,
                now,
                now,
            );
            const row = await adapter.queryFirst<DeskProductionRecord>(`${PRODUCTION_SELECT} WHERE id = ?`, id);
            if (row === undefined) throw new Error(`desk.productions.create: ${id} unreadable`);
            return row;
        },

        async saveStoryboard(id, input) {
            await adapter.run(
                `UPDATE desk_productions SET characters = ?, shots_json = ?, updated_at = ? WHERE id = ?`,
                input.characters,
                JSON.stringify(input.shots),
                Date.now(),
                id,
            );
        },

        async completeProduction(id, outputJson) {
            await adapter.run(
                `UPDATE desk_productions SET status = 'done', output_json = ?, error = NULL, updated_at = ?
                 WHERE id = ?`,
                outputJson,
                Date.now(),
                id,
            );
            return (await adapter.queryFirst<DeskProductionRecord>(`${PRODUCTION_SELECT} WHERE id = ?`, id)) ?? null;
        },

        async setProductionRunId(id, workflowRunId) {
            await adapter.run(
                `UPDATE desk_productions SET workflow_run_id = ?, updated_at = ? WHERE id = ?`,
                workflowRunId,
                Date.now(),
                id,
            );
            return (await adapter.queryFirst<DeskProductionRecord>(`${PRODUCTION_SELECT} WHERE id = ?`, id)) ?? null;
        },

        async findProductionByRunId(workflowRunId) {
            return (
                (await adapter.queryFirst<DeskProductionRecord>(
                    `${PRODUCTION_SELECT} WHERE workflow_run_id = ? ORDER BY created_at DESC, rowid DESC`,
                    workflowRunId,
                )) ?? null
            );
        },

        async listProductions(itemId) {
            return adapter.queryAll<DeskProductionRecord>(
                `${PRODUCTION_SELECT} WHERE item_id = ? ORDER BY created_at DESC, rowid DESC`,
                itemId,
            );
        },

        async appendChat(input) {
            const now = Date.now();
            const id = randomUUID();
            const patchJson = input.patchJson ?? null;
            await adapter.run(
                `INSERT INTO desk_chat_messages (id, item_id, role, body, patch_json, created_at)
                 VALUES (?, ?, ?, ?, ?, ?)`,
                id,
                input.itemId,
                input.role,
                input.body,
                patchJson,
                now,
            );
            return { id, itemId: input.itemId, role: input.role, body: input.body, patchJson, createdAt: now };
        },

        async listChat(itemId, limit = 200) {
            return adapter.queryAll<DeskChatRecord>(
                `SELECT id, item_id AS itemId, role, body, patch_json AS patchJson, created_at AS createdAt
                 FROM desk_chat_messages WHERE item_id = ? ORDER BY created_at ASC, rowid ASC LIMIT ?`,
                itemId,
                limit,
            );
        },

        async upsertMetric(input) {
            const itemId = input.itemId ?? '';
            await adapter.run(
                `INSERT INTO desk_metrics (id, item_id, platform, day, views, likes, comments, shares, source, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                 ON CONFLICT(platform, item_id, day) DO UPDATE SET
                     views = excluded.views,
                     likes = excluded.likes,
                     comments = excluded.comments,
                     shares = excluded.shares,
                     source = excluded.source`,
                randomUUID(),
                itemId,
                input.platform,
                input.day,
                input.views ?? 0,
                input.likes ?? 0,
                input.comments ?? 0,
                input.shares ?? 0,
                input.source ?? 'manual',
                Date.now(),
            );
            const row = await adapter.queryFirst<DeskMetricRecord>(
                `${METRIC_SELECT} WHERE platform = ? AND item_id = ? AND day = ?`,
                input.platform,
                itemId,
                input.day,
            );
            if (row === undefined) throw new Error('desk.metrics.upsert: row unreadable');
            return row;
        },

        async listMetrics(itemId) {
            return itemId === undefined
                ? adapter.queryAll<DeskMetricRecord>(`${METRIC_SELECT} ORDER BY day DESC`)
                : adapter.queryAll<DeskMetricRecord>(`${METRIC_SELECT} WHERE item_id = ? ORDER BY day DESC`, itemId);
        },

        async upsertAccount(input) {
            const now = Date.now();
            const existing = await adapter.queryFirst<DeskAccountRecord>(
                `SELECT id, platform, handle, importer, created_at AS createdAt, updated_at AS updatedAt
                 FROM desk_accounts WHERE platform = ? AND handle = ?`,
                input.platform,
                input.handle,
            );
            if (existing !== undefined) {
                await adapter.run(
                    `UPDATE desk_accounts SET importer = ?, updated_at = ? WHERE id = ?`,
                    input.importer ?? existing.importer,
                    now,
                    existing.id,
                );
                return { ...existing, importer: input.importer ?? existing.importer, updatedAt: now };
            }
            const id = randomUUID();
            await adapter.run(
                `INSERT INTO desk_accounts (id, platform, handle, importer, created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?)`,
                id,
                input.platform,
                input.handle,
                input.importer ?? 'manual',
                now,
                now,
            );
            return {
                id,
                platform: input.platform,
                handle: input.handle,
                importer: input.importer ?? 'manual',
                createdAt: now,
                updatedAt: now,
            };
        },

        async listAccounts() {
            return adapter.queryAll<DeskAccountRecord>(
                `SELECT id, platform, handle, importer, created_at AS createdAt, updated_at AS updatedAt
                 FROM desk_accounts ORDER BY updated_at DESC`,
            );
        },

        async upsertAccountPosts(accountId, posts) {
            let inserted = 0;
            let updated = 0;
            const now = Date.now();
            for (const post of posts) {
                const existing = await adapter.queryFirst<{ id: string }>(
                    `SELECT id FROM desk_account_posts WHERE platform = ? AND external_id = ?`,
                    post.platform,
                    post.externalId,
                );
                if (existing !== undefined) {
                    await adapter.run(
                        `UPDATE desk_account_posts SET account_id = ?, title = ?, body = ?, url = ?, published_at = ?,
                             views = ?, likes = ?, comments = ?, shares = ?, comments_json = ? WHERE id = ?`,
                        accountId,
                        post.title,
                        post.body,
                        post.url,
                        post.publishedAt,
                        post.views,
                        post.likes,
                        post.comments,
                        post.shares,
                        post.commentsJson ?? '[]',
                        existing.id,
                    );
                    updated += 1;
                    continue;
                }
                await adapter.run(
                    `INSERT INTO desk_account_posts (id, account_id, platform, external_id, title, body, url,
                         published_at, views, likes, comments, shares, comments_json, created_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                    randomUUID(),
                    accountId,
                    post.platform,
                    post.externalId,
                    post.title,
                    post.body,
                    post.url,
                    post.publishedAt,
                    post.views,
                    post.likes,
                    post.comments,
                    post.shares,
                    post.commentsJson ?? '[]',
                    now,
                );
                inserted += 1;
            }
            return { inserted, updated };
        },

        async listAccountPosts(accountId) {
            const select = `SELECT id, account_id AS accountId, platform, external_id AS externalId, title, body,
                    url, published_at AS publishedAt, views, likes, comments, shares,
                    COALESCE(comments_json, '[]') AS commentsJson, created_at AS createdAt
             FROM desk_account_posts`;
            const order = 'ORDER BY views DESC, created_at DESC';
            return accountId === undefined
                ? adapter.queryAll<DeskAccountPostRecord>(`${select} ${order}`)
                : adapter.queryAll<DeskAccountPostRecord>(`${select} WHERE account_id = ? ${order}`, accountId);
        },

        async close() {
            adapter.close();
        },
    };
}
