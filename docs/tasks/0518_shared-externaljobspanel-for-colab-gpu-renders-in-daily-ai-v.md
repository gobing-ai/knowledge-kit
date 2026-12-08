---
schema_version: 1
name: Shared ExternalJobsPanel for colab-gpu renders in Daily AI Voice and Media Desk
status: todo
template: feature-impl
created_at: 2026-12-07T23:49:15.297Z
updated_at: "2026-12-07T23:53:47.036Z"
feature_id: G866
priority: P1
tags:
  - kk-desk
  - board
  - gpu
  - G866
estimate_hours: 4

dependencies: ["0517"]
---

## 0518. Shared ExternalJobsPanel for colab-gpu renders in Daily AI Voice and Media Desk

### Background

Implements R6 (shared ExternalJobsPanel for colab-gpu renders reused by both Daily AI Voice and Media Desk) and closes feature G866 with full build and gate verification. Current-tree premises: apps/board/src/daily-voice/external-jobs.tsx:1-118 implements ExternalJobsPanel, formatElapsed, and admissionLabel over BoardClient.externalJobs('active'); apps/board/src/daily-voice/index.tsx imports ExternalJobsPanel from ./external-jobs; apps/board/src/desk/index.tsx owns the Media Desk Board shell; docs/design/kk-desk-multi-format-convergence.md §5–§6 locks the shared extraction and verification plan. Depends on task 0517 (Async Spur workflow launches, workflow_run_id persistence, and guarded HITL resume API).

**Refine corrections (2026-12-07):**
- Verified `apps/board/tests/external-jobs.heavy.test.ts:343-404` asserts `data-testid="external-jobs"`, `data-testid="external-jobs-empty"`, and `data-testid="external-jobs-table"` over `/api/runs/external-jobs?status=active`; locked preservation of all three `data-testid` attributes and the default `['kk-video-generate', 'kk-news-generate']` filter in `apps/board/src/shared/external-jobs.tsx` so the heavy browser test stays green.

### Requirements

- [ ] R1. Extract ExternalJobsPanel, formatElapsed, and admissionLabel into apps/board/src/shared/external-jobs.tsx with a configurable workflows filter prop (defaulting to Daily AI Voice workflows), and re-export from apps/board/src/daily-voice/external-jobs.tsx so existing imports and tests remain unbroken.
- [ ] R2. Mount the shared ExternalJobsPanel in Media Desk (apps/board/src/desk/) filtered to Media Desk GPU workflows (kk-video-generate, kk-music, kk-desk-generate) using createBoardClient so active colab-gpu jobs and admission slots are visible without duplicating projection code.
- [ ] R3. Add unit tests for workflow filtering and empty/unavailable rendering, rebuild with bun scripts/build-board.ts, and pass bun run gate (>= 90% per-file coverage, Biome lint, typecheck, rules).

### Acceptance Criteria

- [ ] AC1 — Shared ExternalJobsPanel for colab-gpu renders in Daily AI Voice and Media Desk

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

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
