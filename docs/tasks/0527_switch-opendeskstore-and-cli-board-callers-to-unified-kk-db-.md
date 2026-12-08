---
schema_version: 1
name: Switch openDeskStore and CLI/Board callers to unified kk.db with WAL concurrency tests
status: todo
template: feature-impl
created_at: 2026-12-08T01:17:41.601Z
updated_at: "2026-12-08T01:23:15.631Z"
feature_id: G869
priority: P3
tags:
  - kk-desk
  - kk-store
  - concurrency
  - G869
estimate_hours: 5

dependencies: ["0526"]
---

## 0527. Switch openDeskStore and CLI/Board callers to unified kk.db with WAL concurrency tests

### Background

Implements R3 (switch openDeskStore and all CLI/Board desk callers to share .works/kk.db with WAL + busy_timeout concurrency verified alongside kk-collect) and closes feature G869. Current-tree premises: packages/kk-store/src/desk/store.ts:277-282 exports openDeskStore; apps/cli/src/desk/roots.ts:58 and apps/cli/src/board/desk.ts:125-128 both point db at desk.db; docs/00_ADR.md records ADR-042 and ADR-069; docs/design/kk-desk-merge-into-kk-db.md §4 locks the unified kk.db cutover and concurrent kk-collect stress test. Depends on task 0526 (Add 0005_desk_merge migration to kk.db and backup-first idempotent desk.db migrator).

**Refine corrections (2026-12-07):**
- Found `apps/cli/src/desk/roots.ts:58` also hardcodes `dbPath: join(root, 'desk.db')` (consumed by `apps/cli/src/commands/desk.ts:74`), and two existing tests explicitly assert `desk.db`: `apps/cli/tests/desk/roots.test.ts:10` and `apps/cli/tests/desk/config.test.ts:27`. Task `0527` must update `roots.ts:58`, `board/desk.ts:127`, and both test assertions.
- Verified `packages/kk-store/src/desk/store.ts:281-282` already sets `PRAGMA busy_timeout = 30000` (keep 30000ms, never downgrade to 5000ms) and `packages/kk-store/src/db.ts:73,85-91` skips `PRAGMA journal_mode = WAL` on `migrate === false` read-only connections (preserve that read-only guard).

### Requirements

- [ ] R1. Update openDeskStore in packages/kk-store/src/desk/store.ts to apply kk.db migrations (0005_desk_merge), enable PRAGMA journal_mode = WAL and PRAGMA busy_timeout = 5000, and invoke migrateLegacyDeskDb() when a legacyDeskDbPath is supplied.
- [ ] R2. Update deskPaths(worksDir) in apps/cli/src/board/desk.ts:125-128 and CLI desk callers in apps/cli/src/commands/desk.ts to open join(worksDir, 'kk.db') (passing join(worksDir, 'kk-desk', 'desk.db') as legacyDeskDbPath) while keeping files/ and articles/ under kk-desk/.
- [ ] R3. Add a concurrent openStore (kk-collect) + openDeskStore stress test in packages/kk-store/tests/ asserting zero SQLITE_BUSY errors, record the dated ADR-069/ADR-042 amendment in docs/00_ADR.md and surface note in docs/04_DESIGN.md, and pass bun run gate.

### Acceptance Criteria

- [ ] AC1 — Unified openDeskStore on kk.db with WAL and busy_timeout concurrency alongside kk-collect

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

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
