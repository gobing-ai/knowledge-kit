---
schema_version: 1
name: Async Spur workflow launches, workflow_run_id persistence, and guarded HITL resume API
status: todo
template: feature-impl
created_at: 2026-12-07T23:49:15.296Z
updated_at: "2026-12-07T23:50:20.215Z"
feature_id: G866
priority: P1
tags:
  - kk-desk
  - kk-store
  - api
  - G866
estimate_hours: 6

dependencies: ["0515"]
---

## 0517. Async Spur workflow launches, workflow_run_id persistence, and guarded HITL resume API

### Background

Implements R4 (async launchWorkflow --async and workflow_run_id persistence in desk.db) and R5 (guarded HITL pause resume via POST /api/desk/runs/:runId/continue) for feature G866. Current-tree premises: packages/kk-store/src/desk/migrations.ts:16-128 ends at 0004_desk_accounts with no workflow_run_id column on productions; apps/cli/src/desk/publish.ts:16-81 launches kk-publish.yaml via PublishLauncher; apps/cli/src/board/desk.ts:841-867 enforces Origin/Host, allowActions, and X-KK-Action: 1; apps/board/src/desk/client.ts:36-54 owns DeskClient; docs/design/kk-desk-multi-format-convergence.md §5 locks migration 0005, async launch, and the continue route. Depends on task 1 (Expand content_types registry and backfill publishing.profiles across all 10 publishing plugins).

### Requirements

- [ ] R1. Add migration 0005_desk_workflow_runs (productions.workflow_run_id + index) to packages/kk-store/src/desk/migrations.ts and expose setProductionRunId/findProductionByRunId on DeskStore.
- [ ] R2. Wire async Spur workflow launches (launchWorkflow --async via no-shell Bun.spawn argv behind an injectable seam) in apps/cli/src/desk/ so long-running generations/publishes persist workflow_run_id on the production row and return immediately, and surface workflow_run_id on GET /api/desk/items/:id.
- [ ] R3. Implement guarded POST /api/desk/runs/:runId/continue in apps/cli/src/board/desk.ts (allowActions, sameOrigin, X-KK-Action: 1, strict DeskRunContinueSchema), add continueRun() to apps/board/src/desk/client.ts, document the route in docs/04_DESIGN.md, and cover 200/400/403 paths with unit tests.

### Acceptance Criteria

- [ ] AC1 — Async workflow launch and workflow_run_id persistence in desk.db
- [ ] AC2 — Guarded HITL pause resume via POST /api/desk/runs/:runId/continue

```gherkin
Scenario: R4 Async workflow launch and workflow_run_id persistence in desk.db
  Given desk.db has applied migration 0005_desk_workflow_runs adding workflow_run_id to productions
  When Media Desk launches a multi-format generation or publish workflow via launchWorkflow --async
  Then the launch returns immediately with the Spur workflow_run_id persisted on the production row in desk.db
  And querying the item detail surfaces the linked workflow_run_id and current run status without blocking the HTTP handler

Scenario: R5 Guarded HITL pause resume via POST /api/desk/runs/:runId/continue
  Given a tracked Spur workflow run is paused at a HITL gate
  When an operator invokes POST /api/desk/runs/:runId/continue with valid Origin, Host, X-KK-Action 1, and a Zod-validated answer payload
  Then apps/cli/src/board/desk.ts forwards the resume to Spur workflow continue and returns the updated run status
  And requests without X-KK-Action 1, from another origin, or when board.actions.enabled is false fail closed with 403
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

WHAT/WHY: Decouple Media Desk HTTP mutations from multi-minute Spur workflow runs by persisting workflow_run_id at async launch time and exposing a guarded HITL continue endpoint.
WHERE: packages/kk-store/src/desk/{migrations.ts,store.ts}, apps/cli/src/desk/{publish.ts,schemas.ts}, apps/cli/src/board/desk.ts, apps/board/src/desk/client.ts, docs/04_DESIGN.md, tests.
Contracts: raw SQL stays confined to packages/kk-store; subprocess execution uses no-shell argv behind an injectable seam; POST /api/desk/runs/:runId/continue fails closed with 403 when allowActions is false, Origin mismatches, or X-KK-Action: 1 is absent, and 400 on invalid Zod payload.
Authority: ADR-030, ADR-069, docs/design/kk-desk-multi-format-convergence.md §5.

### Plan

1. Write failing tests for migration 0005 / workflow_run_id persistence, async launch return shape, POST /api/desk/runs/:runId/continue (200/400/403), and DeskClient.continueRun().
2. Implement migration 0005 + DeskStore methods, async launch wiring, DeskRunContinueSchema + /api/desk/runs/:runId/continue route, and DeskClient.continueRun().
3. Update docs/04_DESIGN.md in the same commit; run focused tests and bun run lint.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
