---
schema_version: 1
name: Pluggable DeskAccountImporter, dedupe storage, adapters, and kk desk insights sync
status: todo
template: feature-impl
created_at: 2026-12-06T18:49:56.015Z
updated_at: "2026-12-06T22:49:57.014Z"
feature_id: G863
priority: P2
tags:
  - kk-desk
  - insights
  - importers
  - cli
  - G863
estimate_hours: 6

dependencies: ["0496"]
---

## 0503. Pluggable DeskAccountImporter, dedupe storage, adapters, and kk desk insights sync

### Background

Implements R1 (pluggable DeskAccountImporter with external_id dedupe and cumulative-vs-manual metric separation), R2 (first-party bot-readback adapter + opt-in no-shell external-cli adapter degrading gracefully without paid credentials), and R3 (kk desk insights sync CLI parity + guarded /api/desk/accounts/* routes) for feature G863. Current-tree premises: docs/design/kk-desk-account-importer.md §1–§3 locks the adapter interface, accounts table, dedupe index, and API/CLI contracts; docs/design/kk-desk-article-workbench.md §2–§4 defines G86 desk.db, learn.ts, style-extract.ts, and guarded /api/desk/*; .spur/rules/strict/runtime-boundaries.yaml:32-33 forbids `node:child_process`; apps/cli/src/board/reader.ts:13,764 uses `NodeProcessExecutor` from `@gobing-ai/ts-runtime` as the canonical no-shell process seam. External upstream prerequisites: G86 tasks 0494–0496.

**Refine corrections (2026-12-06):** Live audit of `.spur/rules/strict/runtime-boundaries.yaml:32-33` and `apps/cli/src/board/reader.ts:13,764` confirmed `NodeProcessExecutor` / `ProcessExecutor` (`@gobing-ai/ts-runtime`) is the canonical no-shell subprocess seam. Updated `0503` Design so `external-cli.ts` injects `ProcessExecutor` (default `new NodeProcessExecutor()`) rather than calling raw `Bun.spawn` or `node:child_process`, ensuring `spur rule run` passes and unit tests stay 100% deterministic.

### Requirements

- [ ] R1. Define DeskAccountImporter under apps/cli/src/desk/importers/, add accounts table and (platform, external_id) unique partial dedupe index in desk.db, and update computeInsights() in learn.ts to separate cumulative imported metrics from additive manual/csv rows.
- [ ] R2. Implement bot-readback first-party adapter and opt-in no-shell external-cli adapter (Bun.spawn argv only, Zod-validated stdout, graceful unavailable probe when unconfigured/missing) plus engagement-sorted postsToStyleMaterial() feeding style-extract.ts.
- [ ] R3. Register kk desk insights sync in apps/cli/src/commands/desk.ts, wire GET/POST /api/desk/accounts/{,connect,refresh,extract-style} behind board.actions.enabled + Origin/Host/CSRF in apps/cli/src/board/desk.ts, and document the new CLI/API surface in docs/04_DESIGN.md.

### Acceptance Criteria

- [ ] AC1 — Pluggable DeskAccountImporter deduplicates imported posts by external_id and separates cumulative from manual metrics
- [ ] AC2 — First-party readback adapter and opt-in no-shell external CLI adapter degrade gracefully without paid credentials
- [ ] AC3 — kk desk insights sync CLI and guarded /api/desk/accounts routes provide consistent account sync

```gherkin
Scenario: R1 — Pluggable DeskAccountImporter deduplicates imported posts by external_id and separates cumulative from manual metrics
  Given a connected social account in desk.db and existing manual or CSV metric rows
  When an importer syncs overlapping posts and updated engagement counters twice
  Then posts are deduplicated by platform and external_id without creating duplicate items
  And computeInsights separates cumulative imported metrics from manual entries so totals are never double-counted

Scenario: R2 — First-party readback adapter and opt-in no-shell external CLI adapter degrade gracefully without paid credentials
  Given a kk-desk environment with first-party channel readbacks and an optional external CLI adapter
  When the operator probes adapters with no external CLI installed and then with a configured mock CLI binary
  Then the missing external CLI reports unavailable with an actionable message while core kk-desk and first-party readbacks remain unaffected
  And the configured external CLI is invoked via no-shell argv spawn without shell interpolation

Scenario: R3 — kk desk insights sync CLI and guarded /api/desk/accounts routes provide consistent account sync
  Given board.actions.enabled is true and an account is registered in desk.db
  When the operator runs kk desk insights sync --json or triggers POST /api/desk/accounts/refresh
  Then both surfaces invoke the same importer service, persist synced posts and metrics, and enforce Origin/CSRF and action-plane guards on HTTP mutations
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

WHAT/WHY: Enable automated account post/metrics ingestion and top-post voice cloning in kk-desk through a clean pluggable seam with zero paid-dependency lock-in and full `runtime-boundaries` compliance.
WHERE: new apps/cli/src/desk/importers/{types.ts,bot-readback.ts,external-cli.ts,service.ts,index.ts}, additive updates in apps/cli/src/desk/{store.ts,learn.ts}, apps/cli/src/board/desk.ts, apps/cli/src/commands/desk.ts, docs/04_DESIGN.md, new test apps/cli/tests/desk-importers.test.ts.
Contracts: DeskAccountImporter.probe() never throws on missing binary; external-cli invokes the configured binary via injectable `ProcessExecutor` (default `new NodeProcessExecutor()` from `@gobing-ai/ts-runtime`, no shell, never `node:child_process`), validating JSON stdout with Zod; re-syncing identical (platform, external_id) updates cumulative metrics in place without duplicating items or double-counting manual rows; postsToStyleMaterial sorts by views + likes*5 + comments*10 + shares*15 descending capped at 6000 chars.
Authority: ADR-069, docs/design/kk-desk-account-importer.md §1–§3, .spur/rules/strict/runtime-boundaries.yaml. Write failing tests first before implementation.

### Plan

1. Verify G86 tasks 0494–0496 are done; write failing tests in apps/cli/tests/desk-importers.test.ts for external_id dedupe, cumulative-vs-manual separation, missing CLI probe, mock no-shell CLI argv execution, engagement sorting, kk desk insights sync, and /api/desk/accounts/* 403/CSRF guards.
2. Implement apps/cli/src/desk/importers/*, desk.db accounts/dedupe migration, learn.ts separation, /api/desk/accounts/* routes, and kk desk insights sync.
3. Update docs/04_DESIGN.md; run focused tests and bun run lint.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
