---
schema_version: 1
name: Add a driving-video input to MuseTalk as the single-photo upgrade (deferred until triggered)
status: backlog
template: feature-impl
created_at: 2026-12-13T20:04:00.000Z
updated_at: "2026-12-13T20:04:57.875Z"
feature_id: D92
priority: P2

ac_numbering: task-local
ac_altitude: task-local
dependencies: ["0554"]
---

## 0556. Add a driving-video input to MuseTalk as the single-photo upgrade (deferred until triggered)

### Background

Deferred upgrade, **not scheduled**. The single-photo MuseTalk host may read as fake. The operator decided to start with the photo and move to a short real driving video only if viewers say so. Trigger (operator decision 2026-12-11): 10% or more of the pilot's comments call the host fake or AI-flavoured, as counted in the pilot ledger; until the trigger fires this task stays in `backlog` and must not be refined into code. The operator will record the driving video himself.

**Refine corrections (2026-12-13)**

- The current worker accepts a required portrait and the D92 feature explicitly makes video driving conditional on the 10% feedback trigger. No supplied pilot ledger or operator direction establishes that trigger. The upstream mode, rights/input constraints and T4 fit are deferred with the upgrade.

### Requirements

- [ ] R1. (Draft, to be refined when triggered.) The MuseTalk job accepts an optional short driving video in place of the single portrait photo and renders the host from it; the single-photo path stays the default.
- [ ] R2. (Draft.) The same 600 s budget rule, per-window guard and timing record apply; a driving video that cannot fit is refused before GPU spend.

### Acceptance Criteria

```gherkin
Scenario: AC1 — A driving-video input upgrades the host from a single photo when the AI-flavour trigger fires (req: R1, R2)
  Given the trigger that 10% or more of pilot comments call the host fake or AI-flavoured
  When the operator supplies a short real driving video
  Then MuseTalk renders the host from the driving video instead of the single photo
  (draft: to be sharpened with measured numbers when the trigger fires)
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

Not designed yet. Start by checking upstream MuseTalk's video-driven mode and its VRAM/time cost on a T4; the design must respect the 600 s timeout and the existing refusal ladder in `request.ts`.

### Plan

- [ ] Wait for the trigger (operator decision). Do not start before that.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Parent feature: D92. Trigger and rationale: analysis Page (risk and upgrade-path sections). Depends on the pilot results (0554).

### History

