---
schema_version: 1
name: Refactor desk_* SQLite store schema and durable Markdown SSOT sync
status: todo
template: feature-impl
created_at: 2026-12-07T20:53:55.009Z
updated_at: "2026-12-07T20:53:55.055Z"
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

Implements R3 (Merge-ready desk_* SQLite store schema isolates tables, indexes, and migration journal from kk.db), R4 (Durable frontmatter Markdown snippets under desk.root act as canonical SSOT with lossless SQLite sync), and R7 (Architecture and design documentation records durable SSOT and multi-format contracts). Currently desk.db shares the `items` table name and `__kk_store_migrations` journal with `.works/kk.db`, unconditionally switches to WAL on read-only opens, lacks `deleteItem`, and keeps ideas only in disposable `.works/kk-desk/desk.db`.

Rubric: E3 D2 L2 C1 R2 = 10 -> decompose (force: R=high, schema + durable storage SSOT).

### Requirements

- [ ] R1. Rename all 7 tables and indexes in `packages/kk-store/src/desk/migrations.ts` with `desk_` prefixes (`desk_items`, `desk_productions`, `desk_chat_messages`, `desk_metrics`, `desk_undo_log`, `desk_accounts`, `desk_account_posts`) and isolate the migration journal to `__kk_desk_migrations`.
- [ ] R2. Add `output_type`, `template_id`, `source_path`, `source_hash`, `refs_json`, `target_channels_json`, `scheduled_at`, and `published_at` to `desk_items`, add `workflow_run_id` to `desk_productions`, add `deleteItem(id)` on `DeskStore`, suppress `PRAGMA journal_mode = WAL` when `migrate === false`, and align `close()` to `Promise<void>`.
- [ ] R3. Resolve `desk.root` (`--desk-root` > `KK_DESK_ROOT` > `desk.root` in `~/.config/kk/config.yaml` > `~/kk-desk/ideas`, rejecting paths inside `<works_dir>` unless test-overridden) and implement `desk-idea/v1` YAML frontmatter parse/serialize with atomic `.md` write-through and `source_hash` reconciliation (`syncDeskStore`) so deleting `desk.db` and syncing restores all ideas losslessly.
- [ ] R4. Confirm `docs/00_ADR.md` (ADR-069 amendment) and `docs/design/kk-desk-v2-media-desktop.md` match the shipped `desk_*` DDL and `desk-idea/v1` frontmatter contract.

### Acceptance Criteria

- [ ] AC1 — Merge-ready desk_* SQLite store schema isolates tables, indexes, and migration journal from kk.db
- [ ] AC2 — Durable frontmatter Markdown snippets under desk.root act as canonical SSOT with lossless SQLite sync
- [ ] AC3 — Architecture and design documentation records durable SSOT and multi-format contracts

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

Approach: Prefix all desk tables/indexes (`desk_*`) with a dedicated `__kk_desk_migrations` journal table inside `packages/kk-store/src/desk/`, and introduce `apps/cli/src/desk/markdown-store.ts` as the write-through + `source_hash` reconciliation engine reading `desk.root` from `~/.config/kk/config.yaml`.
Rejected: Merging directly into `.works/kk.db` immediately (couples collector ingestion writes before markdown sync stabilizes; deferred to `G869`) or keeping SQLite as sole SSOT with on-demand export (violates ADR-042 durability outside `.works/`).
Invariants: Atomic temp+rename `.md` writes, `migrate: false` never mutates SQLite headers, and `sync` is idempotent across repeated runs.

### Plan

1. Update `packages/kk-store/src/desk/migrations.ts` and `store.ts` with `desk_*` table/index names, `__kk_desk_migrations` journal, new columns, `deleteItem`, read-only WAL guard, and async `close()`.
2. Add `desk.root` resolution in `apps/cli/src/desk/config.ts` / `roots.ts` following CLI > env > `~/.config/kk/config.yaml` > `~/kk-desk/ideas`.
3. Implement `apps/cli/src/desk/markdown-store.ts` (`desk-idea/v1` frontmatter codec, atomic write-through, `source_hash` reconciliation, deletion handling).
4. Wire write-through & startup/sync hooks into `DeskStore` callers and add unit + recovery tests proving `desk.db` deletion + `sync` restores 100% of ideas.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
