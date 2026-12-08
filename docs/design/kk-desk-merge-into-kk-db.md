# Merge `desk.db` into `kk.db` (G869)

## 1. Context & Authority

- **Feature:** `G869` (P3 consolidation following `G865`–`G868`).
- **Status:** implemented (tasks 0526–0527); current verification status lives in feature `G869`.
- **ADR alignment:** Restores ADR-042's single-database rule (`.works/kk.db` is the sole non-disposable SQLite store) and amends ADR-069's initial separate-`desk.db` note in `docs/00_ADR.md`.
- **SQL boundary (ADR-030):** All raw SQL, migrations, and `ts-db` / `bun:sqlite` usage stay strictly inside `packages/kk-store`.

## 2. Atomic Migration `0005_desk_merge` (`packages/kk-store/src/migrations.ts`)

`packages/kk-store/src/migrations.ts` appends `{ id: '0005_desk_merge', sql: DESK_MERGE_DDL, atomic: true }` immediately after `0004_external_jobs`.

- Creates all seven Media Desk tables using the `desk_*` prefix (matching `G865` schemas, zero collision with `kk.db`'s existing `items`, `labels`, `stories`, `runs`, `external_jobs` tables):
  - `desk_items` (`UNIQUE INDEX desk_items_slug`)
  - `desk_productions` (`INDEX desk_productions_item`, `INDEX desk_productions_workflow_run`)
  - `desk_chat_messages` (`INDEX desk_chat_messages_item`)
  - `desk_metrics` (`UNIQUE INDEX desk_metrics_identity`)
  - `desk_undo_log` (`INDEX desk_undo_log_item`)
  - `desk_accounts` (`UNIQUE INDEX desk_accounts_identity`)
  - `desk_account_posts` (`UNIQUE INDEX desk_account_posts_identity`, `INDEX desk_account_posts_account`)
- Uses `CREATE TABLE IF NOT EXISTS` and `CREATE [UNIQUE] INDEX IF NOT EXISTS` inside an atomic transaction so re-applying or opening an already-migrated `kk.db` is always safe.

## 3. Backup-First Idempotent One-Shot Migrator (`packages/kk-store/src/desk/migrate-db.ts`)

`packages/kk-store/src/desk/migrate-db.ts` exports `migrateLegacyDeskDb({ kkDbPath, deskDbPath, now? })`:

1. **Precondition:** If `deskDbPath` (`.works/kk-desk/desk.db`) does not exist, return `{ status: 'no-legacy', tables: {} }`.
2. **Sentinel check:** If `kk.db`'s `desk_merge_state` already contains the `desk.db` marker, return `{ status: 'already-migrated', tables: {} }`.
3. **Backup first:** Copy `deskDbPath` (and `-wal`/`-shm` if present) to `<desk dir>/backups/desk-<YYYYMMDDTHHMMSSZ>.db` before copying any rows. Fail closed if backup fails.
4. **Transactional copy:** Detect whether the source DB uses legacy unprefixed table names (`items`..`account_posts`) or `G865` `desk_*` names via `sqlite_master`, then copy all 7 tables into `kk.db`'s `desk_*` tables inside a single `BEGIN IMMEDIATE ... COMMIT` transaction using `INSERT OR IGNORE` (preserving primary keys, timestamps, and sequences).
5. **Idempotency:** Record the completion marker in that transaction and return `{ status: 'migrated', backupPath, tables }` with destination row counts per copied table. Re-running produces no duplicates and leaves the backup and legacy file intact.

## 4. Unified `openDeskStore` & Concurrency Contract

- `openDeskStore` in `packages/kk-store/src/desk/store.ts` runs `kk.db` migrations (including `0005_desk_merge`), enables WAL, retains the shared `SQLITE_BUSY_TIMEOUT_MS = 30000`, and triggers `migrateLegacyDeskDb` when a `legacyDeskDbPath` is provided.
- `deskPaths(worksDir)` in `apps/cli/src/board/desk.ts` and `resolveDeskRoots` in `apps/cli/src/desk/roots.ts` point to `join(worksDir, 'kk.db')` (keeping `files/` and `articles/` under `<worksDir>/kk-desk/`). Installed Board test fixtures seed that same file through `openDeskStore`.
- Add a concurrency stress test in `packages/kk-store/tests/` running interleaved `openStore` (`kk-collect` batch ingests) and `openDeskStore` (item/chat/production writes) against the same `.works/kk.db` file and asserting zero `SQLITE_BUSY` errors and exact row counts.
- Update `docs/00_ADR.md` (dated amendment to ADR-069 / ADR-042) and `docs/04_DESIGN.md` in the same commit.
