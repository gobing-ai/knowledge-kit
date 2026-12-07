---
schema_version: 1
name: Refactor desk_* SQLite store schema and durable Markdown SSOT sync
status: todo
template: feature-impl
created_at: 2026-12-07T20:53:55.009Z
updated_at: "2026-12-07T22:50:59.167Z"
feature_id: G865
priority: P1
tags:
  - desk
  - store
  - markdown-ssot
estimate_hours: 6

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

- [ ] R1. Rename all 7 tables and indexes in `packages/kk-store/src/desk/migrations.ts` with `desk_` prefixes (`desk_items`, `desk_productions`, `desk_chat_messages`, `desk_metrics`, `desk_undo_log`, `desk_accounts`, `desk_account_posts`) and isolate the migration journal to `__kk_desk_migrations`.
- [ ] R2. Add `output_type`, `template_id`, `source_path`, `source_hash`, `refs_json`, `target_channels_json`, `scheduled_at`, and `published_at` to `desk_items`, add `workflow_run_id` to `desk_productions`, add `deleteItem(id)` on `DeskStore`, suppress `PRAGMA journal_mode = WAL` (and `createDbAdapter` WAL pragma) when `migrate === false`, and align `close()` to `Promise<void>` across all callers.
- [ ] R3. Resolve `desk.root` (`--desk-root` > `KK_DESK_ROOT` > `desk.root` in `~/.config/kk/config.yaml` > `~/kk-desk/ideas`, rejecting paths inside `<works_dir>` unless `allowIdeasInWorksDir: true` in test fixtures) and implement `desk-idea/v1` YAML frontmatter parse/serialize with atomic `.md` write-through and `source_hash` reconciliation (`syncDeskStore`) so deleting `desk.db` and syncing restores all ideas losslessly.
- [ ] R4. Confirm `docs/00_ADR.md` (ADR-069 amendment) and `docs/design/kk-desk-v2-media-desktop.md` match the shipped `desk_*` DDL and `desk-idea/v1` frontmatter contract.

**Out of scope / non-goals:**
- Merging `desk_*` tables into `.works/kk.db` (owned by `G869`).
- Per-type template registry, `image-gen` production routing, and CLI `--type`/`--template`/`sync`/`delete` verbs (owned by `0513`).

### Acceptance Criteria

- [ ] AC1 — Merge-ready desk_* SQLite store schema isolates tables, indexes, and migration journal from kk.db
- [ ] AC2 — Durable frontmatter Markdown snippets under desk.root act as canonical SSOT with lossless SQLite sync
- [ ] AC3 — Architecture and design documentation records durable SSOT and multi-format contracts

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

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Parent feature: `G865` (`docs/features/G865_media-desk-2-0-live-wiring-durable-markdown-ssot-6-output-types-merge-ready-store.md`)
- ADR: `docs/00_ADR.md` (**ADR-069**, 2026-12-07 Amendment)
- Design doc: `docs/design/kk-desk-v2-media-desktop.md` (§1–§2)
- Dependent feature/task: `0513` (consumes `outputType`, `refsJson`, `deleteItem`, `syncDeskStore`), `G869` (future `kk.db` merge)
- Concurrency check: `spur task list --status wip --json` returned `[]` (no concurrent `wip` tasks).

### History
