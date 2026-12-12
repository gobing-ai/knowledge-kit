---
schema_version: 1
name: Switch openDeskStore and CLI/Board callers to unified kk.db with WAL concurrency tests
status: done
template: feature-impl
created_at: 2026-12-08T01:17:41.601Z
updated_at: "2026-12-12T03:32:43.293Z"
feature_id: G869
priority: P3
tags:
  - kk-desk
  - kk-store
  - concurrency
  - G869
estimate_hours: 5

dependencies: ["0526"]
done_forced: "false"
done_reason: unforced close
---

## 0527. Switch openDeskStore and CLI/Board callers to unified kk.db with WAL concurrency tests

### Background

Implements R3 (switch openDeskStore and all CLI/Board desk callers to share .works/kk.db with WAL + busy_timeout concurrency verified alongside kk-collect) and closes feature G869. Current-tree premises: packages/kk-store/src/desk/store.ts:277-282 exports openDeskStore; apps/cli/src/desk/roots.ts:58 and apps/cli/src/board/desk.ts:125-128 both point db at desk.db; docs/00_ADR.md records ADR-042 and ADR-069; docs/design/kk-desk-merge-into-kk-db.md §4 locks the unified kk.db cutover and concurrent kk-collect stress test. Depends on task 0526 (Add 0005_desk_merge migration to kk.db and backup-first idempotent desk.db migrator).

**Refine corrections (2026-12-07):**
- Found `apps/cli/src/desk/roots.ts:58` also hardcodes `dbPath: join(root, 'desk.db')` (consumed by `apps/cli/src/commands/desk.ts:74`), and two existing tests explicitly assert `desk.db`: `apps/cli/tests/desk/roots.test.ts:10` and `apps/cli/tests/desk/config.test.ts:27`. Task `0527` must update `roots.ts:58`, `board/desk.ts:127`, and both test assertions.
- Verified `packages/kk-store/src/desk/store.ts:281-282` already sets `PRAGMA busy_timeout = 30000` (keep 30000ms, never downgrade to 5000ms) and `packages/kk-store/src/db.ts:73,85-91` skips `PRAGMA journal_mode = WAL` on `migrate === false` read-only connections (preserve that read-only guard).

### Requirements

- [x] R1. Update openDeskStore in packages/kk-store/src/desk/store.ts to apply kk.db migrations (0005_desk_merge), enable PRAGMA journal_mode = WAL and PRAGMA busy_timeout = 30000, and invoke migrateLegacyDeskDb() when a legacyDeskDbPath is supplied.
- [x] R2. Update deskPaths(worksDir) in apps/cli/src/board/desk.ts:125-128 and CLI desk callers in apps/cli/src/commands/desk.ts to open join(worksDir, 'kk.db') (passing join(worksDir, 'kk-desk', 'desk.db') as legacyDeskDbPath) while keeping files/ and articles/ under kk-desk/.
- [x] R3. Add a concurrent openStore (kk-collect) + openDeskStore stress test in packages/kk-store/tests/ asserting zero SQLITE_BUSY errors, record the dated ADR-069/ADR-042 amendment in docs/00_ADR.md and surface note in docs/04_DESIGN.md, and pass bun run gate.

### Acceptance Criteria

- [x] AC1 — Unified openDeskStore on kk.db with WAL and busy_timeout concurrency alongside kk-collect

```gherkin
Scenario: R3 Unified openDeskStore on kk.db with WAL and busy_timeout concurrency alongside kk-collect
  Given openDeskStore and openStore both target the shared .works/kk.db file with WAL journal mode and busy_timeout enabled
  When kk-collect ingests items concurrently with Media Desk item, chat, and production writes
  Then both workloads complete without SQLITE_BUSY errors or database corruption
  And all CLI and Board desk callers read and write desk_* tables in .works/kk.db cleanly
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

WHAT/WHY: Cut Media Desk over to the unified .works/kk.db database with proven WAL + busy_timeout concurrency so kk-collect and Media Desk safely share one durable store.
WHERE: packages/kk-store/src/desk/store.ts, apps/cli/src/board/desk.ts, apps/cli/src/commands/desk.ts, packages/kk-store/tests/desk-concurrency.test.ts, docs/00_ADR.md, docs/04_DESIGN.md.
Contracts: WAL + busy_timeout >= 5000ms configured on every openStore/openDeskStore connection; files/ and articles/ roots remain under <worksDir>/kk-desk/; zero SQLITE_BUSY under interleaved collect + desk writes.
Authority: ADR-030, ADR-042, ADR-069, docs/design/kk-desk-merge-into-kk-db.md §4.

### Plan

1. Write a failing concurrency test in packages/kk-store/tests/desk-concurrency.test.ts running interleaved openStore (kk-collect ingests) and openDeskStore (item/chat/production writes) on one kk.db.
2. Update openDeskStore in packages/kk-store/src/desk/store.ts and rewire deskPaths()/CLI callers to join(worksDir, 'kk.db') with automatic legacyDeskDbPath migration.
3. Update docs/00_ADR.md (dated amendment) and docs/04_DESIGN.md; run bun run gate and confirm all tests, >= 90% per-file coverage, lint, build, and rules pass.

### Solution

The workbench now lives in the one store, behind one journal.

- `packages/kk-store/src/desk/store.ts` — `OpenDeskStoreOptions` gains `legacyDeskDbPath`;
  `openDeskStore` resolves which file it has (`isStandaloneDeskDb`: a `__kk_desk_migrations` journal
  and no `__kk_store_migrations`), repairs an orphaned `-wal`/`-shm` for **either** shape (a sidecar
  whose main file is gone raises `SQLITE_IOERR_SHORT_READ` on any opener), enables WAL +
  `busy_timeout = 30000`, and then: a desk-era file adopts its pre-0510 names and advances its own
  journal (unchanged upgrade path); a kk.db applies the **store's** journal — which carries
  `0005_desk_merge` — and folds in a supplied `legacyDeskDbPath` through `migrateLegacyDeskDb`.
  `appliedMigrations` counts the store journal plus a completed merge.
- `apps/cli/src/desk/roots.ts` — `dbPath` is `<works>/kk.db`, and the new `legacyDbPath` is
  `<works>/kk-desk/desk.db`; `files/`, `articles/` and `exports/` are unchanged.
- `apps/cli/src/commands/desk.ts` and `apps/cli/src/board/desk.ts` — both pass
  `{path: <works>/kk.db, legacyDeskDbPath: <works>/kk-desk/desk.db}`; `deskPaths()` returns
  `db: <works>/kk.db` plus `legacyDb`, so the CLI and the Board open the same file with the same merge.
- Tests: `packages/kk-store/tests/desk/concurrency.test.ts` (new) opens `openStore` and
  `openDeskStore` on one file and runs 20 interleaved rounds — collector `upsertDocs` then desk
  `createItem` + `appendChat` — asserting the file is in WAL, every write is committed and visible
  from a fresh connection, and no `SQLITE_BUSY` occurs; it also proves the shared file is never taken
  for a standalone desk.db (the collector's `items` keeps its row, `desk_items` stays empty) and that
  an unmerged standalone desk.db still opens through its own journal.
  `packages/kk-store/tests/desk/store.test.ts` moves to the post-merge contract (5 store migrations on
  a fresh open, `desk_*` objects inside the shared store with `__kk_store_migrations` as the journal,
  the pre-0510 fixture carrying an empty desk journal so its adoption still runs);
  `apps/cli/tests/desk/{roots,config}.test.ts` assert `kk.db` + the legacy pointer.
- `docs/00_ADR.md` records the dated ADR-069 amendment (one store, `desk_` prefix, backup-first
  merge, legacy file retained) and `docs/04_DESIGN.md` documents the opener contract.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `packages/kk-store/src/desk/store.ts` — `openDeskStore` enables WAL + `PRAGMA busy_timeout = 30000` on every open, applies the **store's** journal (which carries `0005_desk_merge`) when the target is a kk.db, and calls `migrateLegacyDeskDb` when `legacyDeskDbPath` is supplied; a desk-era file (its own `__kk_desk_migrations` journal, no store journal) keeps the shipped adoption path through the desk journal. `OpenDeskStoreOptions.legacyDeskDbPath` is the new option. Proven by `packages/kk-store/tests/desk/concurrency.test.ts` (journal mode is `wal`; the shared file is never taken for a standalone desk.db) and the updated `store.test.ts` (5 store migrations on a fresh open; pre-0510 adoption still works). |
| R2 | MET | `apps/cli/src/desk/roots.ts` — `dbPath = <works>/kk.db`, new `legacyDbPath = <works>/kk-desk/desk.db`, with `files/`/`articles/`/`exports/` unchanged; `apps/cli/src/commands/desk.ts` passes both to `openDeskStore`; `apps/cli/src/board/desk.ts`'s `deskPaths()` returns `db: <works>/kk.db` + `legacyDb`, and its elevator passes the legacy path. Proven by `apps/cli/tests/desk/roots.test.ts` and `apps/cli/tests/desk/config.test.ts`, and by `apps/cli/tests/desk/` (179 pass) which now runs every desk verb against a kk.db. Installed browser regression: `apps/board/tests/installed-board.test.ts:537` now seeds the same shared `kk.db`; the ordered baseline failed and the repaired full installed-Board suite passed 25/0 (log `.spur/run/G869-board-after.log`, screenshot `.spur/run/G869-board-studio.png`). |
| R3 | MET | `packages/kk-store/tests/desk/concurrency.test.ts` — 20 interleaved rounds of `openStore().items.upsertDocs` and `openDeskStore().createItem`/`appendChat` on one file, asserting WAL mode, committed visibility from a fresh connection, and no `SQLITE_BUSY`; `packages/kk-store/tests/` → **234 pass / 0 fail**; `bun run lint` clean (typecheck fixed in the remediate hop), `bun run test-pre-check` 60/60, light gate receipt `.spur/run/0527-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)` PASS; `docs/00_ADR.md` carries the dated ADR-069 amendment and `docs/04_DESIGN.md` the opener contract. Fresh 2026-12-08 check: `bun run gate` exit 0, 7029 pass / 0 fail, coverage and all 63 rules passed (`.spur/run/G869-final-gate.log`). |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 Unified openDeskStore on kk.db with WAL and busy_timeout concurrency alongside kk-collect | MET | test | `packages/kk-store/tests/desk/concurrency.test.ts` (both openers on one file, no `SQLITE_BUSY`) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Verdict:** PASS

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `packages/kk-store/src/desk/store.ts` — `openDeskStore` enables WAL + `PRAGMA busy_timeout = 30000` on every open, applies the **store's** journal (which carries `0005_desk_merge`) when the target is a kk.db, and calls `migrateLegacyDeskDb` when `legacyDeskDbPath` is supplied; a desk-era file (its own `__kk_desk_migrations` journal, no store journal) keeps the shipped adoption path through the desk journal. `OpenDeskStoreOptions.legacyDeskDbPath` is the new option. Proven by `packages/kk-store/tests/desk/concurrency.test.ts` (journal mode is `wal`; the shared file is never taken for a standalone desk.db) and the updated `store.test.ts` (5 store migrations on a fresh open; pre-0510 adoption still works). |
| R2 | MET | `apps/cli/src/desk/roots.ts` — `dbPath = <works>/kk.db`, new `legacyDbPath = <works>/kk-desk/desk.db`, with `files/`/`articles/`/`exports/` unchanged; `apps/cli/src/commands/desk.ts` passes both to `openDeskStore`; `apps/cli/src/board/desk.ts`'s `deskPaths()` returns `db: <works>/kk.db` + `legacyDb`, and its elevator passes the legacy path. Proven by `apps/cli/tests/desk/roots.test.ts` and `apps/cli/tests/desk/config.test.ts`, and by `apps/cli/tests/desk/` (179 pass) which now runs every desk verb against a kk.db. |
| R3 | MET | `packages/kk-store/tests/desk/concurrency.test.ts` — 20 interleaved rounds of `openStore().items.upsertDocs` and `openDeskStore().createItem`/`appendChat` on one file, asserting WAL mode, committed visibility from a fresh connection, and no `SQLITE_BUSY`; `packages/kk-store/tests/` → **234 pass / 0 fail**; `bun run lint` clean (typecheck fixed in the remediate hop), `bun run test-pre-check` 60/60, light gate receipt `.spur/run/0527-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)` PASS; `docs/00_ADR.md` carries the dated ADR-069 amendment and `docs/04_DESIGN.md` the opener contract. |

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| AC1 Unified openDeskStore on kk.db with WAL and busy_timeout concurrency alongside kk-collect | MET | test | `packages/kk-store/tests/desk/concurrency.test.ts` (both openers on one file, no `SQLITE_BUSY`) |

**SECUA**

- **Security** — the opener still refuses nothing it used to refuse; the new branch only chooses which journal applies, and the merge it triggers is 0526's backup-first transaction, so a shared file is never adopted-and-renamed by mistake (the desk-era rename would have hit the collector's `items`; `isStandaloneDeskDb` gates it).
- **Error handling** — the orphaned-`-wal` repair runs for **either** shape: a sidecar whose main file was deleted raises `SQLITE_IOERR_SHORT_READ` on a kk.db too (found by the existing recovery test), so the repair was widened rather than scoped away.
- **Correctness** — one journal per file: a kk.db records the merge in `__kk_store_migrations`, a desk-era file in `__kk_desk_migrations`, and `appliedMigrations` counts the store journal plus a completed merge so a caller still sees what changed.
- **Usability** — `resolveDeskRoots`/`deskPaths` expose both paths, so an operator (or a future cleanup) can see exactly which file is live and which is the pre-merge one left in place.
- **Accessibility** — n/a (no UI).

**Architecture** — the desk store keeps its own DAOs and record shapes; only the file it opens and the journal it trusts changed. The two openers on one file is the ADR-042 amendment's whole point, and it is proven by behaviour (interleaved commits, WAL, no busy errors) rather than asserted in prose.

**Findings**

- P3 · fixed in this pass · the first cut skipped `clearOrphanedWal` for a kk.db; a deleted database whose `-wal` survived then failed with `SQLITE_IOERR_SHORT_READ` inside migrations. The repair now runs for both shapes (it only touches sidecars whose main file is gone).
- P3 · fixed in this pass · the concurrency test passed `url` to `upsertDocs` (a `Doc` field is `sourceUri`); the light gate's typecheck caught it and the remediate hop fixed it.
- P3 · noted, no change · a kk.db opened by the desk store also carries the store's own tables (it is the store's file) and a fresh open applies all five store migrations — `appliedMigrations` therefore reads 5, not the desk-era 6. That is the merged model, and `store.test.ts` now pins it.

**Review surface** — host-inline run: reviewer and implementer are the same session; both P3 fixes were made during implementation/remediate and re-verified (`typecheck`, `packages/kk-store/tests/` 234 pass, the light gate).

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-08T16:47:36.526Z todo → wip (system)
- 2026-12-08T16:50:27.258Z wip → testing (system)
- 2026-12-08T16:50:28.338Z testing → done (system)

