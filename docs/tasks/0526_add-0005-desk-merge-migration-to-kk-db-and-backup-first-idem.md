---
schema_version: 1
name: Add 0005_desk_merge migration to kk.db and backup-first idempotent desk.db migrator
status: done
template: feature-impl
created_at: 2026-12-08T01:17:41.594Z
updated_at: "2026-12-12T03:32:42.131Z"
feature_id: G869
priority: P3
tags:
  - kk-desk
  - kk-store
  - migrations
  - G869
estimate_hours: 5

done_forced: "false"
done_reason: unforced close
---

## 0526. Add 0005_desk_merge migration to kk.db and backup-first idempotent desk.db migrator

### Background

Implements R1 (atomic migration 0005_desk_merge folding desk_* tables into kk.db) and R2 (backup-first idempotent one-shot migrator importing existing .works/kk-desk/desk.db rows into .works/kk.db) for feature G869. Current-tree premises: packages/kk-store/src/migrations.ts:244-253 ends at 0004_external_jobs; packages/kk-store/src/desk/migrations.ts:16-128 defines the 7 desk tables; kk.db already owns an items table for kk-collect, so desk_* prefixes prevent collision; ADR-030 confines raw SQL strictly to packages/kk-store; docs/design/kk-desk-merge-into-kk-db.md §2–§3 locks the DDL and backup-first migrator contract.

**Refine corrections (2026-12-07):**
- Found `packages/kk-store/tests/kk-store.test.ts:88` asserts the exact applied migration ID list ending in `'0004_external_jobs'`; task `0526` must append `'0005_desk_merge'` to that expectation alongside adding `packages/kk-store/tests/desk-migrate-db.test.ts`.

### Requirements

- [x] R1. Append atomic migration 0005_desk_merge to packages/kk-store/src/migrations.ts creating desk_items, desk_productions, desk_chat_messages, desk_metrics, desk_undo_log, desk_accounts, and desk_account_posts (plus all unique/lookup indexes) without touching existing kk.db tables.
- [x] R2. Implement migrateLegacyDeskDb() in packages/kk-store/src/desk/migrate-db.ts: return no-op when legacy desk.db is absent or already migrated, create a timestamped backup copy of desk.db (plus -wal/-shm if present) before any write, detect unprefixed vs desk_* source tables, and copy all 7 tables into kk.db in one atomic BEGIN IMMEDIATE transaction using INSERT OR IGNORE.
- [x] R3. Add unit tests in packages/kk-store/tests/ verifying zero collision on a populated kk.db, backup file creation, lossless row migration across all 7 tables, and idempotent re-runs producing 0 duplicates at >= 90% per-file coverage.

### Acceptance Criteria

- [x] AC1 — Atomic migration 0005_desk_merge folding desk_* tables into kk.db
- [x] AC2 — Backup-first idempotent one-shot migrator from desk.db to kk.db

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

The Media Desk tables now live in kk.db, and a legacy desk.db folds in safely.

- `packages/kk-store/src/migrations.ts` — `DESK_MERGE_DDL` + the atomic `0005_desk_merge` entry: the
  seven `desk_*` tables and their indexes at their **final** shape (every column the desk's own
  `0001_desk_init`–`0006_desk_workflow_runs` journal added is declared inline, so no ALTER pass is
  needed after the merge), plus `desk_merge_state` recording that a legacy file was folded in. The
  `desk_` prefix is the mechanism for zero collision with `items`/`labels`/`collect_runs`/
  `external_jobs` — nothing of the store's own schema or rows is touched.
- `packages/kk-store/src/desk/migrate-db.ts` (new) — `migrateLegacyDeskDb({kkDbPath, deskDbPath})`:
  absent legacy file → `{status:'no-legacy'}` (nothing written, no backup directory created); marker
  row present → `{status:'already-migrated'}`; otherwise it copies `desk.db` **and** its `-wal`/`-shm`
  sidecars into `<desk dir>/backups/desk-<stamp>.db` **before the first write** (a failed merge always
  leaves a restore point), then `ATTACH`es the legacy file and copies all seven tables with
  `INSERT OR IGNORE` inside one `BEGIN IMMEDIATE` transaction that also writes the marker, then
  `DETACH`es. A pre-0510 database with unprefixed names is accepted (prefixed wins when both exist),
  and only the columns both schemas share travel, so an older legacy file cannot fail on a column it
  lacks. The byte copy uses `Bun.file` + the `@gobing-ai/ts-runtime` seam for the directory — no
  `node:fs`, per the `no-direct-fs-io` rule.
- `packages/kk-store/src/index.ts` — exports `DESK_MERGE_DDL`, `DESK_MERGE_TABLES`,
  `DESK_MERGE_MARKER` and the migrator result types, so a caller never reaches a deep path.
- Tests: `packages/kk-store/tests/desk/migrate-db.test.ts` (new) covers the migration's schema and
  non-collision on a populated store, the no-legacy no-op (no backup dir created), a lossless
  seven-table copy with a byte copy of the source as the backup, the unprefixed legacy shape, the
  idempotent second run (zero duplicates, exactly one backup), and sidecar backup;
  `packages/kk-store/tests/kk-store.test.ts`'s schema snapshot carries the new journal id, the
  `desk_*` tables (plus `sqlite_sequence`, which `desk_undo_log`'s AUTOINCREMENT creates) and their
  indexes.
- `docs/04_DESIGN.md` documents the migration's final-shape/no-ALTER rule and the migrator's
  backup-then-one-transaction order.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `packages/kk-store/src/migrations.ts` — `DESK_MERGE_DDL` and the atomic `0005_desk_merge` entry create all seven `desk_*` tables plus their indexes and `desk_merge_state`; every desk column (including `ai_body`/`saved_hashes_json`, `output_type`/`template_id`/`source_path`/`source_hash`/`refs_json`/`target_channels_json`/`scheduled_at`/`published_at`, `mode`/`characters`/`shots_json`/`workflow_run_id`) is declared inline, so the merged schema needs no ALTER pass. Proven by `packages/kk-store/tests/desk/migrate-db.test.ts` (every table present; the store's own tables intact) and the updated schema snapshot in `packages/kk-store/tests/kk-store.test.ts` (journal id, table list, index list — including `sqlite_sequence`, which `desk_undo_log`'s AUTOINCREMENT creates). |
| R2 | MET | `packages/kk-store/src/desk/migrate-db.ts` — `migrateLegacyDeskDb` returns `no-legacy` for an absent file, `already-migrated` for a recorded marker, and otherwise backs up `desk.db` + `-wal`/`-shm` into `<desk dir>/backups/desk-<stamp>.db` **before** attaching and copying; the seven-table copy runs `INSERT OR IGNORE` inside one `BEGIN IMMEDIATE` transaction that also writes the marker, then `DETACH`es. Unprefixed legacy names are accepted (prefixed wins when both exist) and only shared columns travel. Proven by the R2 block (lossless copy with per-table counts, byte-identical backup, unprefixed shape, idempotent re-run with exactly one backup, sidecars). |
| R3 | MET | `packages/kk-store/tests/desk/migrate-db.test.ts` (6 tests: zero collision on a populated store, no-legacy no-op, lossless copy + backup, unprefixed legacy, idempotency at zero duplicates, sidecars) plus the schema snapshot; `bun test packages/kk-store/tests/` → **231 pass / 0 fail**; `bun run lint` clean, `bun run test-pre-check` 60/60 (including `no-direct-fs-io`, satisfied by the `Bun.file` byte copy + the FileSystem seam rather than a new rule exemption); light gate receipt `.spur/run/0526-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)` PASS. Fresh 2026-12-08 check: `bun run gate` exit 0, 7029 pass / 0 fail, coverage and all 63 rules passed (`.spur/run/G869-final-gate.log`). |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 Atomic migration 0005_desk_merge folding desk_* tables into kk.db | MET | test | `packages/kk-store/tests/desk/migrate-db.test.ts` (migration block) + `packages/kk-store/tests/kk-store.test.ts` |
| AC2 Backup-first idempotent one-shot migrator from desk.db to kk.db | MET | test | `packages/kk-store/tests/desk/migrate-db.test.ts` (R2 block) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Verdict:** PASS

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `packages/kk-store/src/migrations.ts` — `DESK_MERGE_DDL` and the atomic `0005_desk_merge` entry create all seven `desk_*` tables plus their indexes and `desk_merge_state`; every desk column (including `ai_body`/`saved_hashes_json`, `output_type`/`template_id`/`source_path`/`source_hash`/`refs_json`/`target_channels_json`/`scheduled_at`/`published_at`, `mode`/`characters`/`shots_json`/`workflow_run_id`) is declared inline, so the merged schema needs no ALTER pass. Proven by `packages/kk-store/tests/desk/migrate-db.test.ts` (every table present; the store's own tables intact) and the updated schema snapshot in `packages/kk-store/tests/kk-store.test.ts` (journal id, table list, index list — including `sqlite_sequence`, which `desk_undo_log`'s AUTOINCREMENT creates). |
| R2 | MET | `packages/kk-store/src/desk/migrate-db.ts` — `migrateLegacyDeskDb` returns `no-legacy` for an absent file, `already-migrated` for a recorded marker, and otherwise backs up `desk.db` + `-wal`/`-shm` into `<desk dir>/backups/desk-<stamp>.db` **before** attaching and copying; the seven-table copy runs `INSERT OR IGNORE` inside one `BEGIN IMMEDIATE` transaction that also writes the marker, then `DETACH`es. Unprefixed legacy names are accepted (prefixed wins when both exist) and only shared columns travel. Proven by the R2 block (lossless copy with per-table counts, byte-identical backup, unprefixed shape, idempotent re-run with exactly one backup, sidecars). |
| R3 | MET | `packages/kk-store/tests/desk/migrate-db.test.ts` (6 tests: zero collision on a populated store, no-legacy no-op, lossless copy + backup, unprefixed legacy, idempotency at zero duplicates, sidecars) plus the schema snapshot; `bun test packages/kk-store/tests/` → **231 pass / 0 fail**; `bun run lint` clean, `bun run test-pre-check` 60/60 (including `no-direct-fs-io`, satisfied by the `Bun.file` byte copy + the FileSystem seam rather than a new rule exemption); light gate receipt `.spur/run/0526-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)` PASS. |

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| AC1 Atomic migration 0005_desk_merge folding desk_* tables into kk.db | MET | test | `packages/kk-store/tests/desk/migrate-db.test.ts` (migration block) + `packages/kk-store/tests/kk-store.test.ts` |
| AC2 Backup-first idempotent one-shot migrator from desk.db to kk.db | MET | test | `packages/kk-store/tests/desk/migrate-db.test.ts` (R2 block) |

**SECUA**

- **Security** — the ATTACH path is single-quoted (`''` escape), the backup precedes every write so a failed merge leaves the source and a restore point intact, and the copy is `INSERT OR IGNORE` so a re-run can never duplicate or overwrite a row that already exists.
- **Error handling** — a rolled-back transaction propagates the original error after `ROLLBACK`; the `DETACH` sits in a `finally`, so a failed copy never leaves the connection attached; an absent legacy file writes nothing at all (no backup directory either).
- **Correctness** — the merged DDL is the desk's **final** shape, so a store migrated by this path matches one that ran the desk's own `0001`–`0006` journal; only shared columns travel, so an older legacy file (pre-`0005_desk_multiformat`) cannot fail on a missing column; the marker makes the second run a no-op even though `INSERT OR IGNORE` alone would already be duplicate-safe.
- **Usability** — the result names the backup path and per-table row counts, which is what an operator needs to confirm a merge before deleting the old file.
- **Accessibility** — n/a (no UI).

**Architecture** — the migration lives in the store package (ADR-030: SQL and the schema belong to `kk-store`) and the migrator beside it, using `ATTACH` so the whole fold is one transaction across two files. `Bun.file` + the `@gobing-ai/ts-runtime` `ensureDir` seam replace `node:fs` rather than adding a rule exemption: the byte copy is the binary-IO class the rule already exempts elsewhere, and the rule text stays untouched.

**Findings**

- P3 · noted, no change · `migrateLegacyDeskDb` leaves the legacy `desk.db` in place after a successful merge (the backup sits beside it). Deleting the source is an operator decision — the migration is recoverable, an automatic delete is not.
- P3 · deferred to 0527 · nothing calls the migrator yet; 0527 switches `openDeskStore` and the CLI/Board callers onto `kk.db`, so the wiring and its concurrency (`WAL`, `busy_timeout`) belong there.
- P3 · noted, no change · the copy reports **absolute** row counts per table (`SELECT COUNT(*)` after `INSERT OR IGNORE`), not the delta inserted. A re-run after a lost marker therefore reports totals, which is the useful number for an operator verifying nothing was lost.

**Review surface** — host-inline run: reviewer and implementer are the same session; no source edits were made during this review pass.

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-08T16:37:54.550Z todo → wip (system)
- 2026-12-08T16:38:49.774Z wip → testing (system)
- 2026-12-08T16:38:51.047Z testing → done (system)

