# Merge `desk.db` into `kk.db` (G869)

## 1. Context & Authority

- **Feature:** `G869` (P3 consolidation following `G865`–`G868`).
- **Status:** backlog — G869 (tasks 0526–0527); not built.
- **ADR alignment:** Restores ADR-042's single-database rule (`.works/kk.db` is the sole non-disposable SQLite store) and amends ADR-069's initial separate-`desk.db` note in `docs/00_ADR.md`.
- **SQL boundary (ADR-030):** All raw SQL, migrations, and `ts-db` / `bun:sqlite` usage stay strictly inside `packages/kk-store`.

## 2. Atomic Migration `0005_desk_merge` (`packages/kk-store/src/migrations.ts`)

Append `{ id: '0005_desk_merge', sql: DESK_MERGE_DDL, atomic: true }` immediately after `0004_external_jobs` (`packages/kk-store/src/migrations.ts:253`).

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

Export `migrateLegacyDeskDb({ kkDbPath, legacyDeskDbPath, fs? })`:

1. **Precondition:** If `legacyDeskDbPath` (`.works/kk-desk/desk.db`) does not exist, return `{ migrated: false, reason: 'no-legacy-db', counts: {} }`.
2. **Sentinel check:** Check a metadata row or migration marker in `kk.db` (or `legacyDeskDbPath + '.migrated'`); if already completed for the same source file digest, return `{ migrated: false, reason: 'already-migrated', counts: {} }`.
3. **Backup first:** Copy `legacyDeskDbPath` (and `-wal`/`-shm` if present) to `<legacyDeskDbPath>.bak-<YYYYMMDDTHHMMSSZ>` before opening `kk.db` for writes. Fail closed if backup fails.
4. **Transactional copy:** Detect whether the source DB uses legacy unprefixed table names (`items`..`account_posts`) or `G865` `desk_*` names via `sqlite_master`, then copy all 7 tables into `kk.db`'s `desk_*` tables inside a single `BEGIN IMMEDIATE ... COMMIT` transaction using `INSERT OR IGNORE` (preserving primary keys, timestamps, and sequences).
5. **Idempotency:** Record completion marker and return per-table imported row counts; re-running produces 0 duplicates and leaves the backup intact.

## 4. Unified `openDeskStore` & Concurrency Contract

- Update `openDeskStore` (`packages/kk-store/src/desk/store.ts:277`) to run `kk.db` migrations (including `0005_desk_merge`), set `PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;`, and optionally trigger `migrateLegacyDeskDb` when a `legacyDeskDbPath` is provided.
- Update `deskPaths(worksDir)` in `apps/cli/src/board/desk.ts:125-128` (and CLI callers in `apps/cli/src/commands/desk.ts`) so `db` points to `join(worksDir, 'kk.db')` (keeping `files/` and `articles/` under `<worksDir>/kk-desk/`).
- Add a concurrency stress test in `packages/kk-store/tests/` running interleaved `openStore` (`kk-collect` batch ingests) and `openDeskStore` (item/chat/production writes) against the same `.works/kk.db` file and asserting zero `SQLITE_BUSY` errors and exact row counts.
- Update `docs/00_ADR.md` (dated amendment to ADR-069 / ADR-042) and `docs/04_DESIGN.md` in the same commit.
