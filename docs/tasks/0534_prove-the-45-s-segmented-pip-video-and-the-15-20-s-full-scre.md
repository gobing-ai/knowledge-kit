---
schema_version: 1
name: Prove the 45 s segmented PiP video and the 15-20 s full-screen avatar clip on a T4 within budget
status: backlog
template: feature-impl
created_at: 2026-12-11T20:03:22.121Z
updated_at: "2026-12-11T20:05:36.473Z"
feature_id: D92

ac_altitude: task-local
ac_numbering: task-local
priority: P2
dependencies: ["0529", "0530", "0531", "0532", "0533"]
---

## 0534. Prove the 45 s segmented PiP video and the 15-20 s full-screen avatar clip on a T4 within budget

### Background

Operator-gated live proof, in the same style as 0493 AC4. After 0529–0533 land, the pilot needs two real T4 renders from the operator's portrait and VoxCPM2 audio: the 45 s segmented PiP video and a 15–20 s full-screen `avatar` comparison clip through `kk-video-generate`. The proof confirms or corrects the pre-flight estimate (0530) and records the real CU cost. Colab credentials and the portrait/audio are operator inputs; this task never discovers or stores them.

### Requirements

- [ ] R1. Operator supplies the portrait crop, a 45 s audio file and a 15–20 s audio file (new files; originals untouched). One `hybrid-pip` brief with two presenter windows (8–15 s each) and one `avatar` brief render end to end on a T4 through `kk-video-generate`.
- [ ] R2. Every MuseTalk job ends ok within 600 000 ms; the CCU ledger lines and `presenter-timing.jsonl` are cited with measured allocation, bootstrap and inference seconds per window.
- [ ] R3. The estimate constants from 0530 are compared with the measurements and retuned in this task if any window deviates by more than 10%; a window that misses the timeout is escalated to the operator in `.spur/run/0534-question.md`, never absorbed by raising the timeout.
- [ ] R4. Output QA per the 0535 checklist: 1080×1920 H.264/AAC, length equals audio, bubble only in the windows, `AI生成` on first and last frame, CTA correct; a frame check is recorded.

### Acceptance Criteria

```gherkin
Scenario: AC1 — The 45 s segmented PiP video and the 15–20 s full-screen clip are proven on a T4 within budget (req: R1, R2, R3, R4)
  Given the operator-supplied portrait and a VoxCPM2 audio file
  When the segmented PiP video and the full-screen avatar clip are rendered on a T4 through the runner
  Then every MuseTalk job ends ok within 600 000 ms and the CCU ledger lines are cited
  And the measured per-window times are recorded and compared with the pre-flight estimate
  (observed by operator run evidence, `presenter-timing.jsonl` and the CCU ledger lines cited in Testing)
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

- Operator gate: the operator starts the runs and supplies Colab access; the assistant verifies outputs against the checklist.
- Expected cost: about 0.5 CU for the PiP video (two windows) and about 0.25 CU for the avatar clip; monthly budget lock (180 CU) applies as for every Colab job.
- Evidence goes into Solution/Testing of this task; the default constants change only if R3 requires it.

### Plan

- [ ] Operator prepares inputs and confirms Colab access (manual).
- [ ] Run the PiP brief, then the avatar brief; collect ledger and timing evidence.
- [ ] Run the QA checklist; record frame checks; retune constants if needed.
- [ ] `bun run gate`; write Solution and Testing.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Parent feature: D92. Depends on 0529, 0530, 0531, 0532, 0533. Baseline: 0493 Solution.
- Code: `plugins/generations/video-gen/README.md`, `plugins/kk/workflows/kk-video-generate.yaml`.

### History
