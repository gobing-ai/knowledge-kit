---
schema_version: 1
name: Add 0005_desk_merge migration to kk.db and backup-first idempotent desk.db migrator
status: todo
template: feature-impl
created_at: 2026-12-08T01:17:41.594Z
updated_at: "2026-12-08T01:23:14.721Z"
feature_id: G869
priority: P3
tags:
  - kk-desk
  - kk-store
  - migrations
  - G869
estimate_hours: 5

---

## 0526. Add 0005_desk_merge migration to kk.db and backup-first idempotent desk.db migrator

### Background

Implements R1 (atomic migration 0005_desk_merge folding desk_* tables into kk.db) and R2 (backup-first idempotent one-shot migrator importing existing .works/kk-desk/desk.db rows into .works/kk.db) for feature G869. Current-tree premises: packages/kk-store/src/migrations.ts:244-253 ends at 0004_external_jobs; packages/kk-store/src/desk/migrations.ts:16-128 defines the 7 desk tables; kk.db already owns an items table for kk-collect, so desk_* prefixes prevent collision; ADR-030 confines raw SQL strictly to packages/kk-store; docs/design/kk-desk-merge-into-kk-db.md §2–§3 locks the DDL and backup-first migrator contract.

**Refine corrections (2026-12-07):**
- Found `packages/kk-store/tests/kk-store.test.ts:88` asserts the exact applied migration ID list ending in `'0004_external_jobs'`; task `0526` must append `'0005_desk_merge'` to that expectation alongside adding `packages/kk-store/tests/desk-migrate-db.test.ts`.

### Requirements

- [ ] R1. Append atomic migration 0005_desk_merge to packages/kk-store/src/migrations.ts creating desk_items, desk_productions, desk_chat_messages, desk_metrics, desk_undo_log, desk_accounts, and desk_account_posts (plus all unique/lookup indexes) without touching existing kk.db tables.
- [ ] R2. Implement migrateLegacyDeskDb() in packages/kk-store/src/desk/migrate-db.ts: return no-op when legacy desk.db is absent or already migrated, create a timestamped backup copy of desk.db (plus -wal/-shm if present) before any write, detect unprefixed vs desk_* source tables, and copy all 7 tables into kk.db in one atomic BEGIN IMMEDIATE transaction using INSERT OR IGNORE.
- [ ] R3. Add unit tests in packages/kk-store/tests/ verifying zero collision on a populated kk.db, backup file creation, lossless row migration across all 7 tables, and idempotent re-runs producing 0 duplicates at >= 90% per-file coverage.

### Acceptance Criteria

- [ ] AC1 — Atomic migration 0005_desk_merge folding desk_* tables into kk.db
- [ ] AC2 — Backup-first idempotent one-shot migrator from desk.db to kk.db

```gherkin
Scenario: R1 Atomic migration 0005_desk_merge folding desk_* tables into kk.db
  Given a fresh or existing kk.db store at migration 0004_external_jobs
  When packages/kk-store applies migration 0005_desk_merge
  Then all desk_* tables and indexes (desk_items, desk_productions, desk_chat_messages, desk_metrics, desk_undo_log, desk_accounts, desk_account_posts) are created atomically
  And existing kk.db tables (items, labels, stories, runs, external_jobs) and their rows remain completely untouched with zero schema collisions

Scenario: R2 Backup-first idempotent one-shot migrator from desk.db to kk.db
  Given an existing .works/kk-desk/desk.db containing Media Desk items, productions, chat messages, metrics, undo entries, accounts, and account posts
  When the one-shot desk migrator runs against .works/kk.db
  Then it creates a backup copy of desk.db before copying any rows
  And every row from desk.db is imported into the matching desk_* tables in kk.db with zero data loss
  And running the migrator a second time is a safe idempotent no-op that creates no duplicate rows
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

WHAT/WHY: Land the unified schema and safe backup-first data migrator inside packages/kk-store before switching any runtime caller off desk.db.
WHERE: packages/kk-store/src/migrations.ts, new packages/kk-store/src/desk/migrate-db.ts, packages/kk-store/src/index.ts, packages/kk-store/tests/desk-migrate-db.test.ts.
Contracts: all SQL stays in packages/kk-store (ADR-030); backup must succeed before kk.db is opened for writes; re-running migrateLegacyDeskDb() on the same source DB is a clean no-op with 0 duplicate rows.
Authority: ADR-030, ADR-042, ADR-069, docs/design/kk-desk-merge-into-kk-db.md §2–§3.

### Plan

1. Write failing tests in packages/kk-store/tests/desk-migrate-db.test.ts for 0005_desk_merge non-collision, backup-first copy, lossless 7-table import (both legacy unprefixed and desk_* sources), and idempotent repeat runs.
2. Add 0005_desk_merge to packages/kk-store/src/migrations.ts and implement packages/kk-store/src/desk/migrate-db.ts.
3. Export migrateLegacyDeskDb from packages/kk-store/src/index.ts; run focused store tests and bun run lint.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
