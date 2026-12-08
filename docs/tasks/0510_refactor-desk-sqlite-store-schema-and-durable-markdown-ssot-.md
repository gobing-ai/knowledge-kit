---
schema_version: 1
name: Refactor desk_* SQLite store schema and durable Markdown SSOT sync
status: done
template: feature-impl
created_at: 2026-12-07T20:53:55.009Z
updated_at: "2026-12-08T03:30:24.864Z"
feature_id: G865
priority: P1
tags:
  - desk
  - store
  - markdown-ssot
estimate_hours: 6

done_forced: "false"
done_reason: unforced close
---

## 0510. Refactor desk_* SQLite store schema and durable Markdown SSOT sync

### Background

Implements R3 (Merge-ready desk_* SQLite store schema isolates tables, indexes, and migration journal from kk.db), R4 (Durable frontmatter Markdown snippets under desk.root act as canonical SSOT with lossless SQLite sync), and R7 (Architecture and design documentation records durable SSOT and multi-format contracts). Currently `desk.db` shares the `items` table name (`packages/kk-store/src/desk/migrations.ts:19` vs `packages/kk-store/src/migrations.ts:30`) and `__kk_store_migrations` journal (`packages/kk-store/src/desk/store.ts:283` vs `packages/kk-store/src/migrations.ts:18`) with `.works/kk.db`, unconditionally runs `PRAGMA journal_mode = WAL` on read-only opens (`desk/store.ts:281`), lacks `deleteItem`, and keeps ideas only in disposable `.works/kk-desk/desk.db`.

**Refine corrections (2026-12-07)**
- `applyKkMigrations`, `unknownKkMigrationIds`, `allMigrationsJournaled`, and `applyAtomicMigration` in `packages/kk-store/src/migrations.ts:360-417` hardcode `KK_MIGRATION_JOURNAL = '__kk_store_migrations'` → widen them with an optional validated `journalTable: string = KK_MIGRATION_JOURNAL` parameter before passing `DESK_MIGRATION_JOURNAL = '__kk_desk_migrations'` from `openDeskStore`.
- `packages/kk-store/src/db.ts:72-95` shows `createDbAdapter` itself sets WAL unless `pragmas: { journalMode: 'PRAGMA journal_mode' }` is passed when `migrate === false` → reuse `journalModePragma` and pass that `pragmas` override in `openDeskStore` as well.
- Changing `DeskStore.close()` (`packages/kk-store/src/desk/store.ts:260`) from `void` to `Promise<void>` affects existing callers (`apps/cli/src/commands/desk.ts:93`, `apps/cli/src/board/desk.ts`, `apps/cli/tests/desk/helpers.ts:46`, `packages/kk-store/tests/desk/store.test.ts:9,30`, `apps/board/tests/installed-board.test.ts:542`, `apps/board/tests/fixtures/desk-fixture.ts:202`) → await `store.close()` in all callers and make `DeskFixture.cleanup()` async-safe (`Promise<void>` or awaited in `afterAll`).

Rubric: E3 D2 L2 C1 R2 = 10 -> decompose (force: R=high, schema + durable storage SSOT).

### Requirements

- [x] R1. Rename all 7 tables and indexes in `packages/kk-store/src/desk/migrations.ts` with `desk_` prefixes (`desk_items`, `desk_productions`, `desk_chat_messages`, `desk_metrics`, `desk_undo_log`, `desk_accounts`, `desk_account_posts`) and isolate the migration journal to `__kk_desk_migrations`.
- [x] R2. Add `output_type`, `template_id`, `source_path`, `source_hash`, `refs_json`, `target_channels_json`, `scheduled_at`, and `published_at` to `desk_items`, add `workflow_run_id` to `desk_productions`, add `deleteItem(id)` on `DeskStore`, suppress `PRAGMA journal_mode = WAL` (and `createDbAdapter` WAL pragma) when `migrate === false`, and align `close()` to `Promise<void>` across all callers.
- [x] R3. Resolve `desk.root` (`--desk-root` > `KK_DESK_ROOT` > `desk.root` in `~/.config/kk/config.yaml` > `~/kk-desk/ideas`, rejecting paths inside `<works_dir>` unless `allowIdeasInWorksDir: true` in test fixtures) and implement `desk-idea/v1` YAML frontmatter parse/serialize with atomic `.md` write-through and `source_hash` reconciliation (`syncDeskStore`) so deleting `desk.db` and syncing restores all ideas losslessly.
- [x] R4. Confirm `docs/00_ADR.md` (ADR-069 amendment) and `docs/design/kk-desk-v2-media-desktop.md` match the shipped `desk_*` DDL and `desk-idea/v1` frontmatter contract.

**Out of scope / non-goals:**
- Merging `desk_*` tables into `.works/kk.db` (owned by `G869`).
- Per-type template registry, `image-gen` production routing, and CLI `--type`/`--template`/`sync`/`delete` verbs (owned by `0513`).

### Acceptance Criteria

- [x] AC1 — Merge-ready desk_* SQLite store schema isolates tables, indexes, and migration journal from kk.db
- [x] AC2 — Durable frontmatter Markdown snippets under desk.root act as canonical SSOT with lossless SQLite sync
- [x] AC3 — Architecture and design documentation records durable SSOT and multi-format contracts

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-07T22:50:57.775Z

- **Where does `desk.root` live and what is its precedence?** Configured via `desk.root` in `~/.config/kk/config.yaml` (resolved via `resolveKkConfigPath()`). Precedence: `--desk-root` flag > `KK_DESK_ROOT` env > `desk.root` in `config.yaml` > `~/kk-desk/ideas`. Paths resolving inside `<works_dir>` are refused unless `allowIdeasInWorksDir: true` is passed by isolated test fixtures.
- **How are `desk_*` tables isolated from `kk.db` before `G869`?** All 7 tables (`desk_items`, `desk_productions`, `desk_chat_messages`, `desk_metrics`, `desk_undo_log`, `desk_accounts`, `desk_account_posts`) and their indexes (`desk_*`) live in `<works_dir>/kk-desk/desk.db` journaled in `__kk_desk_migrations` (`DESK_MIGRATION_JOURNAL`) so `G869` can fold them into `.works/kk.db` with zero table/journal collisions.
- **Who wins when a `.md` file on disk is edited externally?** Markdown is canonical SSOT: `syncDeskStore` computes `sha256` of the file bytes, compares against `desk_items.source_hash`, reindexes externally modified files into `desk_items`, and removes `desk_items` rows whose `source_path` no longer exists on disk.

### Design

**Approach:**
1. **Journal parameterization (`packages/kk-store/src/migrations.ts`):** Add `export const DESK_MIGRATION_JOURNAL = '__kk_desk_migrations'` and parameterize `applyKkMigrations(adapter, migrations, onSkippedStatement?, journalTable = KK_MIGRATION_JOURNAL)` (plus helpers `unknownKkMigrationIds`, `allMigrationsJournaled`, `applyAtomicMigration`), validated against `/^[a-zA-Z0-9_]+$/` to prevent SQL injection.
2. **Store DDL & parity (`packages/kk-store/src/desk/{migrations.ts,store.ts}`):**
   - Prefix all 7 tables and indexes with `desk_`: `desk_items`, `desk_productions`, `desk_chat_messages`, `desk_metrics`, `desk_undo_log`, `desk_accounts`, `desk_account_posts` (`desk_items_slug`, `desk_items_source_path`, `desk_productions_item`, `desk_metrics_identity`, `desk_undo_log_item`, `desk_accounts_identity`, `desk_account_posts_identity`, `desk_account_posts_account`).
   - Add columns on `desk_items`: `output_type TEXT NOT NULL DEFAULT 'article'`, `template_id TEXT`, `source_path TEXT`, `source_hash TEXT`, `refs_json TEXT NOT NULL DEFAULT '[]'`, `target_channels_json TEXT NOT NULL DEFAULT '[]'`, `scheduled_at TEXT`, `published_at TEXT`; add `workflow_run_id TEXT` on `desk_productions`.
   - Extend `DeskItemRecord` / `DeskItemPatch` / `DeskProductionRecord` and add `DeskStore.deleteItem(id: string): Promise<boolean>` (atomic batch deleting from `desk_items`, `desk_productions`, `desk_chat_messages`, `desk_undo_log`).
   - Align `openDeskStore` with `openStore` (`packages/kk-store/src/db.ts:72-106`): reuse `journalModePragma(options.migrate)`, pass `{ pragmas: { journalMode: 'PRAGMA journal_mode' } }` when `migrate === false`, and make `DeskStore.close(): Promise<void>`.
3. **`desk.root` & Markdown SSOT (`apps/cli/src/desk/roots.ts`, `config.ts`, `markdown-store.ts`):**
   - Extend `DeskRoots` (`apps/cli/src/desk/roots.ts:14-63`) with `ideasRoot: string` resolved via `resolveDeskIdeasRoot({ deskRoot?, configPath?, worksDir, allowIdeasInWorksDir? })`.
   - Implement `DESK_IDEA_SCHEMA = 'desk-idea/v1'` YAML frontmatter codec (`parseDeskIdeaMarkdown`, `serializeDeskIdeaMarkdown`) and `syncDeskStore(store, ideasRoot, fs)` with atomic `temp + rename` write-through, `source_hash` reconciliation, and missing-file pruning.

**Rejected alternatives:**
- Merging into `.works/kk.db` in this task (couples `kk-collect` ingestion lock contention before durable Markdown sync stabilizes; deferred to `G869`).
- Keeping SQLite as SSOT with on-demand Markdown export (violates ADR-042 durability outside disposable `.works/`).

**Invariants & anti-patterns:**
- Never open `.works/kk.db` for writes from Media Desk (`desk` only reads `.works/kk.db` read-only via `collect-inbox.ts`).
- `openDeskStore({ path, migrate: false })` must never create or mutate SQLite file headers.
- Never silently rewrite `.md` files during a read-only `GET /api/desk/state` when `board.actions.enabled` is false (reconcile read-only into SQLite or via explicit `sync`).

**Handoff to dependents:**
- `0513` consumes `outputType`, `templateId`, `sourcePath`, `sourceHash`, `refsJson`, `deleteItem`, `DeskRoots.ideasRoot`, and `syncDeskStore` from this task.

### Plan

1. Parameterize `journalTable` in `packages/kk-store/src/migrations.ts`, rename all 7 desk tables/indexes to `desk_*` in `packages/kk-store/src/desk/migrations.ts`, add new columns/methods/read-only WAL guard/async `close()` in `packages/kk-store/src/desk/store.ts`, and update all `store.close()` callers (`apps/cli/src/commands/desk.ts:93`, `apps/cli/src/board/desk.ts`, `apps/cli/tests/desk/helpers.ts:46`, `packages/kk-store/tests/desk/store.test.ts`, `apps/board/tests/installed-board.test.ts:542`, `apps/board/tests/fixtures/desk-fixture.ts:202`).
2. Add `ideasRoot` (`desk.root` precedence + `<works_dir>` guard) to `apps/cli/src/desk/roots.ts` and `apps/cli/src/desk/config.ts`.
3. Implement `apps/cli/src/desk/markdown-store.ts` (`desk-idea/v1` YAML frontmatter parse/serialize, atomic write-through, `source_hash` reconciliation via `syncDeskStore`).
4. Wire write-through persistence into Media Desk item mutations and verify `docs/00_ADR.md` (ADR-069 amendment) and `docs/design/kk-desk-v2-media-desktop.md` match exact shipped field/table names.
5. Add unit and recovery tests in `packages/kk-store/tests/desk/store.test.ts`, `apps/cli/tests/desk/roots.test.ts`, and `apps/cli/tests/desk/markdown-store.test.ts` proving `migrate: false` byte invariance, `desk_*` + `__kk_desk_migrations` isolation, and deleting `desk.db` + `syncDeskStore` restores 100% of ideas losslessly.

### Solution

Shipped the `desk_*` namespace, the durable Markdown SSOT, and the store-lifecycle parity in one
change set.

**Schema (`packages/kk-store/src/desk/migrations.ts`, `packages/kk-store/src/migrations.ts`)**
- `applyKkMigrations`, `unknownKkMigrationIds`, `allMigrationsJournaled` and `applyAtomicMigration`
  take an optional validated `journalTable` (`assertJournalTable`, `/^[a-zA-Z0-9_]+$/`);
  `DESK_MIGRATION_JOURNAL = '__kk_desk_migrations'` is what `openDeskStore` passes.
- All 7 tables and their indexes are `desk_*` (`0001`–`0004` rewritten in place); `0005_desk_multiformat`
  adds `output_type`, `template_id`, `source_path`, `source_hash`, `refs_json`,
  `target_channels_json`, `scheduled_at`, `published_at` on `desk_items` and `workflow_run_id` on
  `desk_productions`, plus the `desk_items_source_path` index.
- `adoptLegacyDeskSchema` renames a pre-0510 `desk.db` (`items` → `desk_items`, …) and drops the
  legacy index names before migrating, so an upgrade does not orphan existing ideas.

**Store (`packages/kk-store/src/desk/store.ts`)**
- Records/patches carry the new columns; `ITEM_SELECT`/`PRODUCTION_SELECT` alias them.
- New `deleteItem(id)` deletes `desk_productions`, `desk_chat_messages`, `desk_undo_log` and
  `desk_items` in one `adapter.batch`; `close()` is now `Promise<void>`.
- `openDeskStore` mirrors `openStore`: `journalModePragma(migrate)` plus the adapter's
  `pragmas.journalMode` override when `migrate === false`, `SQLITE_BUSY_TIMEOUT_MS` instead of a
  hard-coded 30000, and `clearOrphanedWal` (a deleted `desk.db` leaves its `-wal`/`-shm` behind and
  SQLite then refuses to open the fresh file).
- `createItem` accepts `id`, `createdAt`, `outputType`, `templateId`, `refsJson`,
  `targetChannelsJson`, `scheduledAt`, `publishedAt`, `sourcePath`, `sourceHash` (the sync/restore path).

**Durable ideas (`apps/cli/src/desk/roots.ts`, `apps/cli/src/desk/markdown-store.ts`)**
- `resolveDeskIdeasRoot`: `--desk-root` > `KK_DESK_ROOT` > config `desk.root` > `~/kk-desk/ideas`,
  refusing a root inside `<works_dir>` unless `allowIdeasInWorksDir` (test fixtures); `DeskRoots`
  gains `ideasRoot`, `resolveDeskRoots` an optional third `deskRoot` argument.
- `markdown-store.ts` owns the `desk-idea/v1` codec (`parseDeskIdeaMarkdown`,
  `serializeDeskIdeaMarkdown`, keys mirroring the DDL), atomic `temp + rename` writes
  (`writeDeskIdeaFile`), `deleteDeskIdeaFile`, `withDeskIdeaPersistence` (mirrors create/update/
  revert/delete and rebinds `source_path`/`source_hash`) and `syncDeskStore` (adopt, re-read on hash
  mismatch, prune missing files).
- `createDeskBoardHandler` and `kk desk` wrap their store with `withDeskIdeaPersistence`; the Board
  handler takes an `ideasRoot` seam so tests never touch the operator's vault.

**Docs:** ADR-069's 2026-12-07 amendment already matched; `docs/design/kk-desk-v2-media-desktop.md`
§1.2/§1.3/§2 were corrected to the shipped frontmatter keys (flat `<slug>.md`, `stage`,
`template_id`, `target_channels`), the shipped sync semantics, the legacy-adoption step and the
`-wal`/`-shm` recovery note.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 — all 7 tables/indexes `desk_*`, journal isolated to `__kk_desk_migrations` | MET | `packages/kk-store/src/desk/migrations.ts:20` (DDL), `packages/kk-store/src/migrations.ts:24` (`DESK_MIGRATION_JOURNAL`), `packages/kk-store/src/desk/store.ts:414` (journal passed), test `packages/kk-store/tests/desk/store.test.ts:224` asserts every object is `desk_*`/`__kk_desk_migrations` and that `items`/`__kk_store_migrations` are absent |
| R2 — new columns, `deleteItem`, read-only WAL suppression, async `close()` | MET | columns `packages/kk-store/src/desk/migrations.ts:134`; `deleteItem` `packages/kk-store/src/desk/store.ts:533`; WAL guard `packages/kk-store/src/desk/store.ts:402-409`; `close()` `packages/kk-store/src/desk/store.ts:801`; tests: byte-invariance `packages/kk-store/tests/desk/store.test.ts:248`, cascade `packages/kk-store/tests/desk/store.test.ts:278`, defaults `packages/kk-store/tests/desk/store.test.ts:264` |
| R3 — `desk.root` precedence + `<works_dir>` guard, `desk-idea/v1` codec, atomic write-through, `source_hash` reconciliation | MET | `apps/cli/src/desk/roots.ts:51`, codec `apps/cli/src/desk/markdown-store.ts:116`, atomic write `:215`, decorator `:249`, sync `:303`; tests `apps/cli/tests/desk/roots.test.ts:45`, `apps/cli/tests/desk/markdown-store.test.ts:48-183` (incl. delete-`desk.db`-then-sync restore) |
| R4 — ADR-069 amendment and design satellite match the shipped DDL/frontmatter | MET | `docs/00_ADR.md:2349` (amendment, unchanged because it already matched); `docs/design/kk-desk-v2-media-desktop.md:28` (frontmatter keys), `:60` (write-through/sync), :81 (legacy adoption) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — merge-ready `desk_*` schema isolated from `kk.db` | MET | test | `packages/kk-store/tests/desk/store.test.ts:224` |
| AC2 — durable frontmatter Markdown under `desk.root` is canonical, lossless sync | MET | test | `apps/cli/tests/desk/markdown-store.test.ts:117` (restore after `desk.db` deletion), `:153` (external edit adopted, missing file pruned) |
| AC3 — architecture/design documentation records the contract | MET | command | `grep -n 'desk-idea/v1' docs/design/kk-desk-v2-media-desktop.md` → 28,33; `grep -c 'desk_items' …` → 4; `grep -c '__kk_desk_migrations' …` → 1; ADR amendment `docs/00_ADR.md:2349` |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

- Parent feature: `G865` (`docs/features/G865_media-desk-2-0-live-wiring-durable-markdown-ssot-6-output-types-merge-ready-store.md`)
- ADR: `docs/00_ADR.md` (**ADR-069**, 2026-12-07 Amendment)
- Design doc: `docs/design/kk-desk-v2-media-desktop.md` (§1–§2)
- Dependent feature/task: `0513` (consumes `outputType`, `refsJson`, `deleteItem`, `syncDeskStore`), `G869` (future `kk.db` merge)
- Concurrency check: `spur task list --status wip --json` returned `[]` (no concurrent `wip` tasks).

### History

- 2026-12-07T23:54:42.436Z todo → wip (system)
- 2026-12-08T00:24:57.631Z wip → testing (system)
- 2026-12-08T00:24:58.941Z testing → done (system)

