---
schema_version: 1
name: Prove the 45 s segmented PiP video and the 15-20 s full-screen avatar clip on a T4 within budget
status: todo
template: feature-impl
created_at: 2026-12-13T20:03:59.999Z
updated_at: "2026-12-13T20:04:45.993Z"
ac_altitude: task-local
ac_numbering: task-local
feature_id: D92
priority: P2
estimate_hours: 4

dependencies: ["0549", "0550", "0551", "0552", "0553", "0555"]
---

## 0554. Prove the 45 s segmented PiP video and the 15-20 s full-screen avatar clip on a T4 within budget

### Background

Operator-gated live proof, in the same style as 0493 AC4. After 0549–0553 and the 0555 runbook land, the pilot needs two real T4 renders from the operator's portrait and VoxCPM2 audio: the 45 s segmented PiP video and a 15–20 s full-screen `avatar` comparison clip through `kk-video-generate`. The proof confirms or corrects the pre-flight estimate (0550) and records the real CU cost. Colab credentials and the portrait/audio are operator inputs; this task never discovers or stores them.

**Refine corrections (2026-12-13)**

- R4 calls for the 0555 QA checklist but the dependency was missing. Add 0555 before live proof; the runbook itself can be verified offline.
- Use an 18 s full-frame sample inside the feature’s 15–20 s range. The estimate is about 520.5 s, within the conservative T4 test envelope; all actual measurements remain pending.
- A single residual above 10% is not enough to recalibrate a two-parameter model. Record the measured population and residuals, retune only with evidence, and escalate misses at the existing deadline.

### Requirements

- [ ] R1. Operator supplies the portrait crop, a 45 s audio file and an 18 s comparison audio file (new files; originals untouched). One `hybrid-pip` brief with two presenter windows (8–15 s each) and one `avatar` brief render end to end on a T4 through `kk-video-generate`.
- [ ] R2. Every MuseTalk job ends ok within 600 000 ms; the CCU ledger lines and `presenter-timing.jsonl` are cited with measured allocation, bootstrap and inference seconds per window.
- [ ] R3. The estimate constants from 0550 are compared with the measurements and deviations over 10% are recorded by phase. Retune only when enough measured durations support the adjustment; escalate insufficient evidence or a failed budget proof. A window that misses the timeout is escalated to the operator in `.spur/run/0554-question.md`, never absorbed by raising the timeout.
- [ ] R4. Output QA per the 0555 checklist: 1080×1920 H.264/AAC, length equals audio, bubble only in the windows, `AI生成` on first and last frame, CTA correct; a frame check is recorded.

Out of scope: Platform publishing, inference retries without operator clearance, and changes to the 600 s cap.

### Acceptance Criteria

```gherkin
Scenario: AC1 — The 45 s segmented PiP video and the 15–20 s full-screen clip are proven on a T4 within budget (req: R1; R2; R3; R4)
  Given the approved T4 spend, prepared media, and the 0555 runbook
  When the operator runs the 45 s segmented and 18 s full-frame briefs
  Then every MuseTalk job succeeds within 600000 ms with recorded ledger identity and phase measurements where available
  And the observed cut boundaries, label, CTA, output geometry, full audio, and prediction residuals are documented
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

**Refinement decisions (2026-12-13)**

- R4 calls for the 0555 QA checklist but the dependency was missing. Add 0555 before live proof; the runbook itself can be verified offline.
- Use an 18 s full-frame sample inside the feature’s 15–20 s range. The estimate is about 520.5 s, within the conservative T4 test envelope; all actual measurements remain pending.
- A single residual above 10% is not enough to recalibrate a two-parameter model. Record the measured population and residuals, retune only with evidence, and escalate misses at the existing deadline.

### Design

**What and why.** Execute only the externally approved operator-in-the-loop T4 pilot. Prerequisites: completed 0549–0553, verified runbook 0555, operator-provided source copies (portrait, 45 s narration, 18 s narration), active Colab credentials supplied through the existing local setup, and explicit authorization for these two live spends. Stop before submission if any prerequisite is absent. This planning pass grants no live permission.

**Where and how.** Use 0555 templates and `kk-video-generate.yaml` with two separate run directories, a shared approved works root, and runtime T4/MuseTalk. Run the 45 s PiP at [0,12) and [33,45), then the 18 s avatar comparison, sequentially. Skip the second render and escalate if the first has a deadline or unknown teardown. Use the workflow's managed job and existing ledger; compare each result against the estimator version from 0550, whose preflight applies to segmented windows. Primary proof is each run's `verification.json`, MP4 scrub around both bounds, `presenter-timing.jsonl`, and reserve/settle lineage. Inspect first/last `AI生成`, PiP gap, captions/safe zones, lip sync/audio track and selected CTA. Report measured phases as recorded; null means unavailable.

At >10% deviation, record measured versus predicted duration and phase evidence. Retune 0550's constants only if multiple measured durations support the adjustment and scope is approved; otherwise record the unresolved calibration and keep the conservative bound. A failed deadline needs explicit operator follow-up in `.spur/run/0554-question.md`. No raised timeout, re-run matrix, platform publishing, new credential handling, or generated likeness/voice.

### Plan

- [ ] 1. Confirm operator permission, media, available credit, T4 runner, and completed prerequisite tasks; capture exact brief/runtime settings without secrets (R1).
- [ ] 2. Render the segmented PiP and then the 18 s full-screen comparison through the managed standalone workflow. Preserve current ledger and teardown rules (R1, R2).
- [ ] 3. Run 0555 QA and attach artifact names, decoded frame/audio evidence, actual phase timings, and estimates. Record >10% deviations and any blocked calibration or timeout (R2–R4).
- [ ] 4. Run the project gate only if implementation changes were needed and leave the task evidence tied to the two observed run IDs.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Parent feature: D92. Depends on 0549, 0550, 0551, 0552, 0553. Baseline: 0493 Solution.
- Code: `plugins/generations/video-gen/README.md`, `plugins/kk/workflows/kk-video-generate.yaml`.

### History

- 2026-12-13T19:53:25.353Z backlog → todo (system)

