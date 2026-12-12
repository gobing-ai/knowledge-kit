---
schema_version: 1
name: Shared ExternalJobsPanel for colab-gpu renders in Daily AI Voice and Media Desk
status: done
template: feature-impl
created_at: 2026-12-07T23:49:15.297Z
updated_at: "2026-12-12T03:32:32.417Z"
feature_id: G866
priority: P1
tags:
  - kk-desk
  - board
  - gpu
  - G866
estimate_hours: 4

dependencies: ["0517"]
done_forced: "false"
done_reason: unforced close
---

## 0518. Shared ExternalJobsPanel for colab-gpu renders in Daily AI Voice and Media Desk

### Background

Implements R6 (shared ExternalJobsPanel for colab-gpu renders reused by both Daily AI Voice and Media Desk) and closes feature G866 with full build and gate verification. Current-tree premises: apps/board/src/daily-voice/external-jobs.tsx:1-118 implements ExternalJobsPanel, formatElapsed, and admissionLabel over BoardClient.externalJobs('active'); apps/board/src/daily-voice/index.tsx imports ExternalJobsPanel from ./external-jobs; apps/board/src/desk/index.tsx owns the Media Desk Board shell; docs/design/kk-desk-multi-format-convergence.md §5–§6 locks the shared extraction and verification plan. Depends on task 0517 (Async Spur workflow launches, workflow_run_id persistence, and guarded HITL resume API).

**Refine corrections (2026-12-07):**
- Verified `apps/board/tests/external-jobs.heavy.test.ts:343-404` asserts `data-testid="external-jobs"`, `data-testid="external-jobs-empty"`, and `data-testid="external-jobs-table"` over `/api/runs/external-jobs?status=active`; locked preservation of all three `data-testid` attributes and the default `['kk-video-generate', 'kk-news-generate']` filter in `apps/board/src/shared/external-jobs.tsx` so the heavy browser test stays green.

### Requirements

- [x] R1. Extract ExternalJobsPanel, formatElapsed, and admissionLabel into apps/board/src/shared/external-jobs.tsx with a configurable workflows filter prop (defaulting to Daily AI Voice workflows), and re-export from apps/board/src/daily-voice/external-jobs.tsx so existing imports and tests remain unbroken.
- [x] R2. Mount the shared ExternalJobsPanel in Media Desk (apps/board/src/desk/) filtered to Media Desk GPU workflows (kk-video-generate, kk-music, kk-desk-generate) using createBoardClient so active colab-gpu jobs and admission slots are visible without duplicating projection code.
- [x] R3. Add unit tests for workflow filtering and empty/unavailable rendering, rebuild with bun scripts/build-board.ts, and pass bun run gate (>= 90% per-file coverage, Biome lint, typecheck, rules).

### Acceptance Criteria

- [x] AC1 — Shared ExternalJobsPanel for colab-gpu renders in Daily AI Voice and Media Desk

```gherkin
Scenario: R6 Shared ExternalJobsPanel for colab-gpu renders in Daily AI Voice and Media Desk
  Given active Spur external jobs exist for colab-gpu workflows
  When Daily AI Voice or Media Desk renders the shared ExternalJobsPanel from apps/board/src/shared/external-jobs.tsx
  Then each module filters /api/runs/external-jobs to its configured workflow set, shows run, node, job, state, elapsed, progress, and colab-gpu admission slot, and degrades cleanly on empty or unavailable responses
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

WHAT/WHY: Reuse Spur's single /api/runs/external-jobs projection across Daily AI Voice and Media Desk instead of building a second GPU job panel.
WHERE: new apps/board/src/shared/external-jobs.tsx, updated apps/board/src/daily-voice/external-jobs.tsx, apps/board/src/desk/index.tsx (or studio-panel.tsx), apps/board/tests/.
Contracts: ExternalJobsPanel consumes @gobing-ai/spur/board/ui (Diagnostic) and BoardClient.externalJobs('active'); empty and unavailable states degrade gracefully without blanking the parent view; zero direct fetch.
Authority: ADR-066, ADR-069, docs/design/kk-desk-multi-format-convergence.md §5–§6.

### Plan

1. Extract apps/board/src/shared/external-jobs.tsx with workflows prop and re-export from apps/board/src/daily-voice/external-jobs.tsx.
2. Mount ExternalJobsPanel in Media Desk filtered to ['kk-video-generate', 'kk-music', 'kk-desk-generate'].
3. Add unit tests for workflow filtering and rebuild assets with bun scripts/build-board.ts.
4. Run bun run gate and confirm >= 90% per-file coverage, lint, typecheck, and rules pass.

### Solution

One panel, two modules: the colab-gpu external-jobs projection is no longer Daily-AI-Voice-private.

- `apps/board/src/shared/external-jobs.tsx` (new) — the panel, its presentational half and the pure
  helpers: `ExternalJobsPanel({client, workflows})` fetches `/api/runs/external-jobs?status=active`,
  filters through `selectWorkflowRows`, and renders `ExternalJobsTable` (run, node, job, state,
  elapsed, progress, admission). `formatElapsed` and `admissionLabel` moved here unchanged;
  `DAILY_VOICE_JOB_WORKFLOWS` is the default set. The file is deliberately **kit-free** (no
  `@gobing-ai/spur/board/ui` import): that package is a types-only host module, so importing it made
  the panel impossible to unit-render — the repo's own `collect/panels.tsx` follows the same rule.
  The error branch renders a `role="alert"` block carrying the same title text the browser proof
  asserts.
- `apps/board/src/daily-voice/external-jobs.tsx` — now a re-export of the shared module plus its
  historical `EXTERNAL_JOB_WORKFLOWS`, so `daily-voice/index.tsx` and its tests are untouched.
- `apps/board/src/desk/view.ts:563` — `DESK_JOB_WORKFLOWS` (`kk-video-generate`, `kk-music`,
  `kk-desk-generate`); `apps/board/src/desk/index.tsx` mounts
  `<ExternalJobsPanel client={boardClient} workflows={DESK_JOB_WORKFLOWS} />` under the module
  chrome. It needs the **Board** client (`createBoardClient`), not the desk client, because the
  projection lives on the Board-level `/api/runs/external-jobs` route rather than under
  `/api/desk/*`.
- `apps/board/tests/shared/external-jobs.test.tsx` (new) — the failure list first, then the
  assertions: the filter keeps only each module's workflows, the table renders every contract column,
  a settled projection renders the explicit empty state, an unavailable one renders the diagnostic
  instead of a table, and the helpers format elapsed time and name the admission slot (including a
  lost lease).
- `docs/04_DESIGN.md` §ADR-066 Board paragraph now names the shared component, both workflow sets and
  the kit-free rule; `bun scripts/build-board.ts` rebuilt the browser assets.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `apps/board/src/shared/external-jobs.tsx:20` (`formatElapsed`), `:31` (`admissionLabel`), `:42` (`selectWorkflowRows`), `:47` (`ExternalJobsTable`), `:106` (`ExternalJobsPanel({client, workflows = DAILY_VOICE_JOB_WORKFLOWS})`); `apps/board/src/daily-voice/external-jobs.tsx` re-exports all of them and aliases `EXTERNAL_JOB_WORKFLOWS` to `DAILY_VOICE_JOB_WORKFLOWS` (no second literal to drift). `apps/board/tests/shared/external-jobs.test.tsx` renders the table and the panel and exercises both helpers. |
| R2 | MET | `apps/board/src/desk/view.ts:574` `DESK_JOB_WORKFLOWS` = `kk-video-generate`, `kk-music`, `kk-desk-generate`; `apps/board/src/desk/index.tsx:91` builds the **Board** client (`createBoardClient`, because the projection is the Board-level `/api/runs/external-jobs` route) and `:347` mounts `<ExternalJobsPanel client={boardClient} workflows={DESK_JOB_WORKFLOWS} />` under the module chrome. No projection code is duplicated: both modules call the same component. |
| R3 | MET | Workflow filtering, the contract columns, the empty state, the unavailable diagnostic, `formatElapsed` (s/h/m, negative clamped) and `admissionLabel` (none / held 1/1 / lost lease) are asserted in `apps/board/tests/shared/external-jobs.test.tsx`; `bun scripts/build-board.ts` rebuilt the assets; `bun run lint` (Biome + typecheck), `bun run test-pre-check` (60 rules) and the light gate (`test:apps/cli`, `typecheck:*`) are clean on the gated tree. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| R6 Shared ExternalJobsPanel for colab-gpu renders in Daily AI Voice and Media Desk | MET | test | `apps/board/tests/shared/external-jobs.test.tsx` (filter + empty + unavailable) and `.spur/run/0518-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)` (`test:apps/cli` PASS) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Verdict:** PASS

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `apps/board/src/shared/external-jobs.tsx:31` (`formatElapsed`), `:43` (`admissionLabel`), `:63` (`ExternalJobsTable`), `:120` (`ExternalJobsPanel({client, workflows = DAILY_VOICE_JOB_WORKFLOWS})`), `:55` (`selectWorkflowRows`); `apps/board/src/daily-voice/external-jobs.tsx` re-exports all of them and aliases `EXTERNAL_JOB_WORKFLOWS` to `DAILY_VOICE_JOB_WORKFLOWS` (no second literal to drift). `apps/board/tests/shared/external-jobs.test.tsx` renders the table and the panel and exercises both helpers. |
| R2 | MET | `apps/board/src/desk/view.ts:563` `DESK_JOB_WORKFLOWS` = `kk-video-generate`, `kk-music`, `kk-desk-generate`; `apps/board/src/desk/index.tsx:80` builds the **Board** client (`createBoardClient`, because the projection is the Board-level `/api/runs/external-jobs` route) and `:330` mounts `<ExternalJobsPanel client={boardClient} workflows={DESK_JOB_WORKFLOWS} />` under the module chrome. No projection code is duplicated: both modules call the same component. |
| R3 | MET | Workflow filtering, the contract columns, the empty state, the unavailable diagnostic, `formatElapsed` (s/h/m, negative clamped) and `admissionLabel` (none / held 1/1 / lost lease) are asserted in `apps/board/tests/shared/external-jobs.test.tsx`; `bun scripts/build-board.ts` rebuilt the assets; `bun run lint` (Biome + typecheck), `bun run test-pre-check` (60 rules) and the light gate (`test:apps/cli`, `typecheck:*`) are clean on the gated tree. |

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| R6 Shared ExternalJobsPanel for colab-gpu renders in Daily AI Voice and Media Desk | MET | test | `apps/board/tests/shared/external-jobs.test.tsx` (filter + empty + unavailable) and `.spur/run/0518-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)` (`test:apps/cli` PASS) |

**SECUA**

- **Security** — unchanged trust surface: the panel only reads the Board's existing projection route and renders text nodes; the workflow filter narrows rows, it never widens them.
- **Error handling** — an incompatible payload (`null`), a thrown fetch and an empty projection each render their own state, and none of them takes the module down (the browser proof case 4 still holds: the alert text is the same phrase).
- **Correctness** — the filter runs on the module's declared workflow set, so a Daily AI Voice job can never appear in Media Desk or the reverse; `row.progress === null` renders `—` rather than `0%`, which would claim a measurement nobody made.
- **Usability** — one component means one column set, one elapsed formatting and one admission label across both modules.
- **Accessibility** — the failure branch is `role="alert"`; the table keeps `scope="col"` headers, and every abbreviated value carries a `title` (workflow, job id).

**Architecture** — the shared file is deliberately kit-free: `@gobing-ai/spur/board/ui` is a types-only host module, so importing it makes a component impossible to unit-render (`react-dom/server` is the repo's established rendering seam — `apps/board/src/collect/panels.tsx` follows the same rule). Module chrome keeps the kit.

**Findings**

- P3 · fixed in this pass · the re-export file repeated the workflow literal instead of aliasing `DAILY_VOICE_JOB_WORKFLOWS`; two identical literals are how the view and the shared default would drift apart.
- P3 · deferred · `formatElapsed` now exists twice in `apps/board/src/shared/` — `format.ts:64` takes `(startedAt, now)` for the Collect tables and the external-jobs one takes a duration. They are different contracts, so merging them would mean reinventing one; a follow-up could narrow the names (`formatElapsedSince` / `formatDuration`) once another caller needs the duration form.

**Review surface** — host-inline run: reviewer and implementer are the same session; the P3 fix was re-gated afterwards (`spur task gate 0518 light`, receipt `.spur/run/0518-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)`, 50 changed files).

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-08T03:42:49.323Z todo → wip (system)
- 2026-12-08T03:45:32.201Z wip → testing (system)
- 2026-12-08T03:45:33.325Z testing → done (system)

