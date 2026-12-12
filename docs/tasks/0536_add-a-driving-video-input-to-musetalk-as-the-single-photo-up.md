---
schema_version: 1
name: Add a driving-video input to MuseTalk as the single-photo upgrade (deferred until triggered)
status: backlog
template: feature-impl
created_at: 2026-12-11T20:03:23.668Z
updated_at: "2026-12-12T16:43:40.838Z"
feature_id: D93

ac_altitude: task-local
ac_numbering: task-local
priority: P2
dependencies: ["0534"]
---

## 0536. Add a driving-video input to MuseTalk as the single-photo upgrade (deferred until triggered)

### Background

Deferred upgrade, **not scheduled**. The single-photo MuseTalk host may read as fake. The operator decided to start with the photo and move to a short real driving video only if viewers say so. Trigger (operator decision 2026-12-11): 10% or more of the pilot's comments call the host fake or AI-flavoured, as counted in the pilot ledger; until the trigger fires this task stays in `backlog` and must not be refined into code. The operator will record the driving video himself.

### Requirements

- [ ] R1. (Draft, to be refined when triggered.) The MuseTalk job accepts an optional short driving video in place of the single portrait photo and renders the host from it; the single-photo path stays the default.
- [ ] R2. (Draft.) The same 600 s budget rule, the 0530 pre-flight guard on every MuseTalk job and the 0531 timing record apply; a driving video that cannot fit is refused before GPU spend.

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

- Parent feature: D92. Trigger and rationale: analysis Page (risk and upgrade-path sections). Depends on the pilot results (0534).

### History
