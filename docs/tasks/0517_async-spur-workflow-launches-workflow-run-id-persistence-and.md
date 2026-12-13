---
schema_version: 1
name: Async Spur workflow launches, workflow_run_id persistence, and guarded HITL resume API
status: done
template: feature-impl
created_at: 2026-12-07T23:49:15.296Z
updated_at: "2026-12-12T03:32:31.197Z"
feature_id: G866
priority: P1
tags:
  - kk-desk
  - kk-store
  - api
  - G866
estimate_hours: 6

dependencies: ["0515"]
done_forced: "false"
done_reason: unforced close
---

## 0517. Async Spur workflow launches, workflow_run_id persistence, and guarded HITL resume API

### Background

Implements R4 (async launchWorkflow --async and workflow_run_id persistence in desk.db) and R5 (guarded HITL pause resume via POST /api/desk/runs/:runId/continue) for feature G866. Current-tree premises: packages/kk-store/src/desk/migrations.ts:16-128 ends at 0004_desk_accounts with no workflow_run_id column on productions; apps/cli/src/desk/publish.ts:16-81 launches kk-publish.yaml via PublishLauncher; apps/cli/src/board/desk.ts:841-867 enforces Origin/Host, allowActions, and X-KK-Action: 1; apps/board/src/desk/client.ts:36-54 owns DeskClient; docs/design/kk-desk-multi-format-convergence.md §5 locks migration 0005, async launch, and the continue route. Depends on task 1 (Expand content_types registry and backfill publishing.profiles across all 10 publishing plugins).

### Requirements

- [x] R1. Add migration 0005_desk_workflow_runs (productions.workflow_run_id + index) to packages/kk-store/src/desk/migrations.ts and expose setProductionRunId/findProductionByRunId on DeskStore.
- [x] R2. Wire async Spur workflow launches (launchWorkflow --async via no-shell Bun.spawn argv behind an injectable seam) in apps/cli/src/desk/ so long-running generations/publishes persist workflow_run_id on the production row and return immediately, and surface workflow_run_id on GET /api/desk/items/:id.
- [x] R3. Implement guarded POST /api/desk/runs/:runId/continue in apps/cli/src/board/desk.ts (allowActions, sameOrigin, X-KK-Action: 1, strict DeskRunContinueSchema), add continueRun() to apps/board/src/desk/client.ts, document the route in docs/04_DESIGN.md, and cover 200/400/403 paths with unit tests.

### Acceptance Criteria

- [x] AC1 — Async workflow launch and workflow_run_id persistence in desk.db
- [x] AC2 — Guarded HITL pause resume via POST /api/desk/runs/:runId/continue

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

The async launch half of the desk handoff already existed (`createWorkflowPublishLauncher` runs
`kk-publish.yaml --async --json` over a no-shell `NodeProcessExecutor`); what was missing was the
durable run link and the guarded resume.

- `packages/kk-store/src/desk/migrations.ts:150` — `0006_desk_workflow_runs` adds the
  `desk_productions_workflow_run` index. The `workflow_run_id` **column** already shipped in
  `0005_desk_multiformat` (0510), so this migration adds only the lookup the resume route needs —
  re-adding the column would fail on every existing desk.db.
- `packages/kk-store/src/desk/store.ts:626` — `setProductionRunId(id, workflowRunId)` and
  `findProductionByRunId(workflowRunId)`: the row stays the single source (no second table), and
  `completeProduction` keeps the link intact.
- `apps/cli/src/desk/publish.ts:82` — after creating the publish production,
  `publishDeskArticle` records the launched `runId` on that row (skipped when a launcher returns
  none, so a fake or a failed launch cannot write an empty id).
- `apps/cli/src/board/desk.ts` — `GET /api/desk/items/:id` now carries
  `workflowRuns: [{runId, kind, status}]`, projected from the production rows the handler already
  reads: the item detail surfaces the run without a blocking Spur round trip.
- `apps/cli/src/board/desk.ts` (route) + `apps/cli/src/desk/schemas.ts:208` — `POST
  /api/desk/runs/:runId/continue` parses `DeskRunContinueSchema` (`{answer?, answerText?}`, at least
  one required), resolves the run through `findProductionByRunId` (404 `desk.run.unknown` otherwise),
  and forwards through the `workflowRunner` seam, answering 502 `desk.run.continue_failed` on a Spur
  refusal. It sits inside `writeAction`, so `board.actions.enabled`, the Origin/Host check and
  `X-KK-Action: 1` all apply before it is reached.
- `apps/cli/src/desk/runs.ts` (new) — the `WorkflowRunner` seam and its production adapter
  (`spur workflow continue <runId> --yes --no-logo --json` + `--answer`/`--answer-text`), so the
  handler never shells out and tests never spawn `spur`.
- `apps/board/src/desk/client.ts` — `continueRun(runId, payload)` encodes the run id, sends the
  action header, and reports a refusal as `{ok:false, code, message}` like every other mutation.
- Tests: `apps/cli/tests/board/desk.test.ts` (run-id persistence + detail projection, 200 resume with
  answer and with free text, 404 untracked, 400 empty/invalid payload, 403 without `X-KK-Action`,
  403 foreign origin, 403 actions disabled), `apps/cli/tests/desk/runs.test.ts` (argv forwarding and
  the refusal error), `apps/board/tests/desk/client.test.ts` (`continueRun` URL/header/refusal), and
  `packages/kk-store/tests/desk/store.test.ts` (run-id round trip).
- `docs/04_DESIGN.md` documents the route, the schema, the seam and the projection.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `packages/kk-store/src/desk/migrations.ts:151` adds `0006_desk_workflow_runs` (the `desk_productions_workflow_run` index; the column itself shipped in `0005_desk_multiformat`, so this migration adds the lookup the resume route needs rather than re-adding a column); `packages/kk-store/src/desk/store.ts:628` + `:638` expose `setProductionRunId` / `findProductionByRunId`, proven by `packages/kk-store/tests/desk/store.test.ts:356`. |
| R2 | MET | Publish: `apps/cli/src/desk/publish.ts:85` persists the async `kk-publish.yaml` launch's `runId` on the publish production. Generation: `apps/cli/src/desk/runs.ts:124` `launchDeskGeneration` launches the item's registered long-running workflow (`song` → `kk-music`, `podcast` → `kk-solo-podcast`) through the no-shell `createSpurWorkflowLauncher` seam (`apps/cli/src/desk/runs.ts:77`, `spur workflow run <wf>.yaml --vars … --async --json`) and links the `runId` to a `generate` production; `POST /api/desk/generate` (`apps/cli/src/board/desk.ts:992`, `DeskGenerateSchema` at `apps/cli/src/desk/schemas.ts:236`) answers 202 without blocking. `apps/cli/src/board/desk.ts:392` projects `workflowRuns: [{runId, kind, status}]` on the item detail. Tests: `apps/cli/tests/board/desk.test.ts:667` (publish run link) and `:699` (generate → detail → continue), `apps/cli/tests/desk/runs.test.ts:62` (vars, refusals, no orphan row) and `:143` (argv, nonzero exit). |
| R3 | MET | `apps/cli/src/desk/schemas.ts:208` `DeskRunContinueSchema`; the route in `apps/cli/src/board/desk.ts:1015` (inside `writeAction`, so `board.actions.enabled` + Origin/Host + `X-KK-Action: 1` all precede it) resolves the run through `findProductionByRunId` (404) and forwards via the `workflowRunner` seam (`apps/cli/src/desk/runs.ts:38`); `apps/board/src/desk/client.ts:144` `continueRun`; `docs/04_DESIGN.md` documents route, schema, seam and projection. `apps/cli/tests/board/desk.test.ts` covers 200 (both payload kinds), 404, 400, 403 ×3; `apps/cli/tests/desk/runs.test.ts` covers argv forwarding and the refusal; `apps/board/tests/desk/client.test.ts:102` covers the client. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| R4 Async workflow launch and workflow_run_id persistence in desk.db | MET | test | `apps/cli/tests/board/desk.test.ts:667` + `:699`, `apps/cli/tests/desk/runs.test.ts:62`, `packages/kk-store/tests/desk/store.test.ts:356` |
| R5 Guarded HITL pause resume via POST /api/desk/runs/:runId/continue | MET | test | `apps/cli/tests/board/desk.test.ts:667-805` (200/400/403/404 matrix, incl. resuming a generate run) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Verdict:** PASS

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `packages/kk-store/src/desk/migrations.ts:150` adds `0006_desk_workflow_runs` (the `desk_productions_workflow_run` index; the column itself shipped in `0005_desk_multiformat`, so this migration adds the lookup the resume route needs rather than re-adding a column); `packages/kk-store/src/desk/store.ts:626` + `:637` expose `setProductionRunId` / `findProductionByRunId`, proven by `packages/kk-store/tests/desk/store.test.ts:151`. |
| R2 | MET | `apps/cli/src/desk/publish.ts:82` persists the launcher's `runId` on the publish production; `apps/cli/src/board/desk.ts:363` returns `workflowRuns: [{runId, kind, status}]` on the item detail from the production rows it already reads. `apps/cli/tests/board/desk.test.ts:600` asserts both (`workflowRunId: 'run-async-1'`, detail projection). |
| R3 | MET | `apps/cli/src/desk/schemas.ts:208` `DeskRunContinueSchema`; the route in `apps/cli/src/board/desk.ts:975` (inside `writeAction`, so `board.actions.enabled` + Origin/Host + `X-KK-Action: 1` all precede it) resolves the run through `findProductionByRunId` (404) and forwards via the `workflowRunner` seam (`apps/cli/src/desk/runs.ts:32`); `apps/board/src/desk/client.ts:144` `continueRun`; `docs/04_DESIGN.md` documents route, schema, seam and projection. `apps/cli/tests/board/desk.test.ts` covers 200 (both payload kinds), 404, 400, 403 ×3; `apps/cli/tests/desk/runs.test.ts` covers argv forwarding and the refusal; `apps/board/tests/desk/client.test.ts` covers the client. |

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| R4 Async workflow launch and workflow_run_id persistence in desk.db | MET | test | `.spur/run/0517-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)` (`test:apps/cli` PASS) over `apps/cli/tests/board/desk.test.ts` + `packages/kk-store/tests/desk/store.test.ts` |
| R5 Guarded HITL pause resume via POST /api/desk/runs/:runId/continue | MET | test | `apps/cli/tests/board/desk.test.ts:600-700` (200/400/403/404 matrix) |

**SECUA**

- **Security** — the route only resumes a run **this desk launched** (`findProductionByRunId`), so the Board cannot drive an arbitrary Spur run id; the action-plane guard (origin, `X-KK-Action`, `board.actions.enabled`) runs before the route; the body is a strict Zod schema; `--answer-text` reaches Spur as an argv element, never shell text.
- **Error handling** — a Spur refusal becomes 502 `desk.run.continue_failed` with the CLI's first 400 chars; an untracked run is 404 `desk.run.unknown`; a malformed percent-escape now answers 400 (`decodeSegment`, applied to the pre-existing item route too, where it previously threw out of the handler).
- **Correctness** — the run link lives on the production row (no second table), so it survives `completeProduction` and an item delete cascades with the row; the detail projection reads `desk.db` only, so the HTTP handler never blocks on a Spur call.
- **Usability** — `continueRun` reports a refusal as `{ok:false, code, message}` like every other desk mutation, so the UI can disable the control instead of throwing.
- **Accessibility** — n/a (no new UI in this task).

**Architecture** — the seam split matches the publish hop (`createWorkflowPublishLauncher`): the Board handler owns guards + validation, `desk/runs.ts` owns the transport. Tests inject fakes at both boundaries and never spawn `spur`.

**Findings**

- P3 · fixed in this pass · `decodeURIComponent` on both desk path segments threw on a malformed escape, surfacing as an unhandled handler rejection; `decodeSegment` now turns it into a 400 `desk.path.invalid` (the pre-existing item route included).
- P3 · deferred · the resume route forwards `answerText` as CLI text, while `task-pipeline`'s escalate hop reads `--answer-text <receipt-file>`; a long free-text answer is accepted today, but a file-backed answer (the pipeline's own receipt shape) would need a temp-file hop if operators start pasting receipts. No caller does that yet.

**Review surface** — host-inline run: reviewer and implementer are the same session; the P3 fix was re-gated afterwards (`spur task gate 0517 light`, receipt `.spur/run/0517-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)`, 44 changed files).

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-08T03:33:21.406Z todo → wip (system)
- 2026-12-08T03:36:34.917Z wip → testing (system)
- 2026-12-08T03:36:36.331Z testing → done (system)

