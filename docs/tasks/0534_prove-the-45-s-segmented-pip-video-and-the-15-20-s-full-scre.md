---
schema_version: 1
name: Prove the 45 s segmented PiP video and the 15-20 s full-screen avatar clip on a T4 within budget
status: todo
template: feature-impl
created_at: 2026-12-11T20:03:22.121Z
updated_at: "2026-12-11T22:36:33.447Z"
feature_id: D92

ac_altitude: task-local
ac_numbering: task-local
priority: P2
dependencies: ["0529", "0530", "0531", "0532", "0533", "0535"]
estimate_hours: 3
---

## 0534. Prove the 45 s segmented PiP video and the 15-20 s full-screen avatar clip on a T4 within budget

### Background

Operator-gated live proof, in the same style as 0493 AC4. After 0529–0533 and 0535 land, the pilot needs two real T4 renders from the operator's portrait and VoxCPM2 audio: the 45 s segmented PiP video and a 15–18 s full-screen `avatar` comparison clip through `kk-video-generate` (18 s estimates ≈ 521 s; the 0530 guard refuses above ≈ 19 s). The proof confirms or corrects the pre-flight estimate (0530) and records the real CU cost. Colab credentials and the portrait/audio are operator inputs; this task never discovers or stores them. The title's "15-20 s" is historical.

**Refine corrections (2026-12-11)**

- Verified: runner hard deadline `startedAt + job.timeoutMs + claim.killGraceMs` (`plugins/generations/video-gen/src/colab-runner.ts:534`), ledger `durationSec` written from the outcome (`colab-runner.ts:457`). Budget judged by ledger `durationSec` < 600, as R2 states.
- Operator gate kept: this task cannot finish without the operator's portrait, audio and Colab access. It is promoted to `todo` because its spec is frozen; execution waits on the operator, recorded as the first Plan step. Estimate unset → 3 h (assistant time; GPU time ≈ 0.8 CU).

### Requirements

- [ ] R1. Operator supplies the portrait crop, a 45 s audio file and a 15–18 s audio file (new files; originals untouched). One `hybrid-pip` brief (at least one still, `style: salty-pilot`, a `clipId`) with two presenter windows (8–15 s each, video clock) and one `avatar` brief render end to end on a T4 through `kk-video-generate`.
- [ ] R2. Every MuseTalk job ends ok with a **ledger `durationSec` below 600** (the runner's hard kill is at timeout + 60 s grace, `plugins/generations/video-gen/src/colab-runner.ts:534`, so "ended ok" alone is not proof); the CCU ledger lines and `presenter-timing.jsonl` are cited with measured allocate/upload (runner `stageSec`), bootstrap and inference seconds per job.
- [ ] R3. The estimate constants from 0530 are compared with the measurements and retuned in this task if any job deviates by more than 10%; a job that misses the budget is escalated to the operator in `.spur/run/0534-question.md`, never absorbed by raising the timeout.
- [ ] R4. Output QA per the 0535 checklist: 1080×1920 H.264/AAC, length equals the hook window, bubble only in the windows, exactly one `AI生成` chip on first and last frame, 咸话咸说 CTA; a frame check is recorded.

### Acceptance Criteria

```gherkin
Scenario: AC1 — The 45 s segmented PiP video and the 15–18 s full-screen clip are proven on a T4 within budget (req: R1, R2, R3, R4)
  Given the operator-supplied portrait and a VoxCPM2 audio file
  When the segmented PiP video and the full-screen avatar clip are rendered on a T4 through the runner
  Then every MuseTalk job ends ok with a ledger durationSec below 600 and the CCU ledger lines are cited
  And the measured per-window times are recorded and compared with the pre-flight estimate
  (observed by operator run evidence, `presenter-timing.jsonl` and the CCU ledger lines cited in Testing)
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

- Operator gate: the operator starts the runs and supplies Colab access; the assistant verifies outputs against the 0535 checklist.
- Expected cost: about 0.5 CU for the PiP video (two windows, each paying the ≈ 183 s fixed cost) and about 0.27 CU for an 18 s avatar clip; the monthly budget lock (180 CU) applies as for every Colab job.
- Hypothesis to test: the linear estimate overestimates above 12 s (fixed model-load share inside the 0493 inference figure). Expect measured ≤ estimate for 15–18 s jobs.
- Evidence goes into Solution/Testing of this task; the default constants change only if R3 requires it.

### Plan

- [ ] Operator prepares inputs (portrait, 45 s and 15–18 s VoxCPM2 audio) and confirms Colab access (manual gate; ask via `.spur/run/0534-question.md` if absent).
- [ ] Fill the 0535 PiP and avatar templates; run the PiP brief, then the avatar brief through `kk-video-generate` (R1).
- [ ] Collect ledger lines and `presenter-timing.jsonl`; check every `durationSec` < 600 (R2).
- [ ] Compare measured vs estimate; retune the 0530 constants if any job deviates > 10%, else record "no retune" (R3).
- [ ] Run the 0535 QA checklist with frame checks (R4); `bun run gate`; write Solution and Testing.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Parent feature: D92. Depends on 0529, 0530, 0531, 0532, 0533, 0535. Baseline: 0493 Solution.
- Code: `plugins/generations/video-gen/README.md`, `plugins/generations/video-gen/docs/pilot-runbook.md` (0535), `plugins/kk/workflows/kk-video-generate.yaml`, `plugins/generations/video-gen/src/colab-runner.ts:534`.

### History

- 2026-12-11T22:36:33.447Z backlog → todo (system)

