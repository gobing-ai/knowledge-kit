---
schema_version: 1
name: Record per-segment presenter timing and a pilot clip id in the run log and Content metadata
status: todo
template: feature-impl
created_at: 2026-12-13T20:03:59.997Z
updated_at: "2026-12-13T20:04:31.744Z"
ac_altitude: task-local
ac_numbering: task-local
feature_id: D92
priority: P2
estimate_hours: 5

dependencies: ["0550"]
---

## 0551. Record per-segment presenter timing and a pilot clip id in the run log and Content metadata

### Background

The pilot needs clip-level linkage to the operator’s tracking ledger and measured evidence for the T4 estimator. The MuseTalk worker prints two cumulative elapsed markers, and the runner currently retains raw output only for failed runs. The existing CCU ledger captures job-level totals. This task records typed timing observations without moving the operator ledger into this repository.

**Refine corrections (2026-12-13)**

- The worker markers both measure elapsed time since the same start. Inference duration is their difference when both values are valid and ordered; allocation/upload needs a separate runner stopwatch.
- The runner captures stdout/stderr transiently on success and persists a bounded redacted failure log. Return typed timings rather than shuttling raw logs or credentials into Content.
- Cover the full-screen 0554 comparison through the standalone avatar path as a synthetic single window; preserve daily and standalone outputs without pilot tracking.

### Requirements

- [ ] R1. A brief may carry an optional `clipId` (an ASCII identifier starting alphanumeric and containing only alphanumerics, underscores, or hyphens); it is copied into the Content metadata and every timing record.
- [ ] R2. After each presenter job, `index.ts` appends one JSON line to `<outputDir>/presenter-timing.jsonl` with: `clipId`, window index and `startSec`/`endSec`, audio seconds, estimate seconds, total job seconds, and when parseable from the worker log: allocation/upload measured by the runner, bootstrap from the first marker, inference as the difference of the two cumulative markers, and status. Missing or unparseable phases are `null`.
- [ ] R3. The Content metadata carries `clipId` and per-window `totalSec` and `estimateSec`; the `videoGenContentSchema` in `@gobing-ai/kk-core` accepts the new optional fields without breaking existing payloads.
- [ ] R4. The runner returns parsed MuseTalk phase durations from existing stderr markers and its own allocation/upload stopwatch. Keep raw logs out of Content and preserve the existing redacted failure-log contract.

Out of scope: Operator tracking CSV, raw worker output in Content, and changes to the shared CCU accounting contract.

### Acceptance Criteria

```gherkin
Scenario: AC1 — Every presenter job leaves a per-segment timing record tied to a clip id (req: R1; R2; R3; R4)
  Given two pilot windows for clip C0012-02 and a fake process with worker markers at 145.2 and 370.4 seconds
  When the executor records both jobs
  Then JSONL and successful Content carry the clip id and both per-window totals
  And the record reports inference as 225.2 seconds with a separately measured allocation/upload phase
  And missing or out-of-order markers yield null for unavailable phases without persisting the raw log
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

**Refinement decisions (2026-12-13)**

- The worker markers both measure elapsed time since the same start. Inference duration is their difference when both values are valid and ordered; allocation/upload needs a separate runner stopwatch.
- The runner captures stdout/stderr transiently on success and persists a bounded redacted failure log. Return typed timings rather than shuttling raw logs or credentials into Content.
- Cover the full-screen 0554 comparison through the standalone avatar path as a synthetic single window; preserve daily and standalone outputs without pilot tracking.

### Design

**What and why.** Add optional ASCII `clipId` without whitespace to the standalone brief and normalized explicit request, using `^[A-Za-z0-9][A-Za-z0-9_-]*$`. It stays metadata only and never picks a storage path. With pilot tracking, write `presenter-timing.jsonl` beside `video.mp4`. A tagged full-screen avatar uses one entry spanning the rendered clip. A segmented request always records one entry per attempted job, with `clipId: null` if omitted.

**Where and how.** In `colab-runner.ts` measure `allocationUploadSec` from reserved-job start to immediately before worker execution, outside download and stop. Parse anchored MuseTalk stderr markers in the runner: `bootstrapSec` takes the env-ready timestamp and `inferenceSec` is the difference between ordered cumulative timestamps. Missing, malformed, ambiguous, or inconsistent phases become null. Return optional typed `timing` on MuseTalk results, never raw stderr or URLs. Existing `durationSec` is job wall time through stop. Preserve ledger math and redacted failure logs. Consume the result once via 0550's per-job call, including failure when a result exists.

Each JSONL object contains `clipId, windowIndex, startSec, endSec, audioSec, estimateSec, totalSec, allocationUploadSec, bootstrapSec, inferenceSec, status`. Use one-based window index and clip-relative seconds. Persist each observation before acting on the result, using a run-local path. Require a fresh timing file before any pilot job if invoked directly into a reused output directory. The standalone workflow's new run ID owns fresh artifacts. Add optional typed `metadata.clipId` and `metadata.presenterTimings` (window index, estimate and total) in `packages/kk-core/src/schemas.ts`; attach Content only on complete success. No reservation schema, daily output, or CSV change.

**Handoff.** 0554 reads this file and the existing ledger to compare actuals. 0555 documents the fields and unavailable phase values.

### Plan

- [ ] 1. Write failing colab-runner tests with a fake clock and malformed marker fixtures, plus index/schema tests for a segmented run and the tagged full-frame comparison (R1–R4).
- [ ] 2. Add clip-id validation, return typed phase timings from the existing runner result, and reuse 0550's estimate (R1, R4).
- [ ] 3. Write one run-local JSONL record per attempted presenter result and include optional summaries only in successful Content (R2, R3).
- [ ] 4. Update the README and design surface docs and run the gate with compatibility coverage.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Parent feature: D92. Depends on 0550.
- Code: `plugins/generations/video-gen/python/colab_musetalk.py`, `plugins/generations/video-gen/src/colab-runner.ts`, `plugins/generations/video-gen/src/ccu-ledger.ts`, `packages/kk-core` (`videoGenContentSchema`).

### History

- 2026-12-13T19:53:11.662Z backlog → todo (system)

