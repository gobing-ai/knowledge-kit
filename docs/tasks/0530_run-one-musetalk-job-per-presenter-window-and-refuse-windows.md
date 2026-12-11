---
schema_version: 1
name: Run one MuseTalk job per presenter window and refuse windows that cannot fit the 600 s T4 budget
status: backlog
template: feature-impl
created_at: 2026-12-11T20:03:19.013Z
updated_at: "2026-12-11T20:05:35.416Z"
feature_id: D92

ac_altitude: task-local
ac_numbering: task-local
priority: P2
dependencies: ["0529"]
---

## 0530. Run one MuseTalk job per presenter window and refuse windows that cannot fit the 600 s T4 budget

### Background

Follows 0529. With presenter windows in the brief, the avatar branch of the renderer (`plugins/generations/video-gen/src/index.ts`, avatar block around line 177) must produce one presenter clip per window instead of one clip for the whole audio. The T4 timeout (`MUSETALK_DEFAULT_TIMEOUT_MS = 600_000`, `plugins/generations/video-gen/src/visual-provider.ts:317`) is unchanged, so a window that cannot fit must be refused before any job is submitted.

Planning basis (0493 live run, single data point): total ≈ 183 s + 18.75 s × audio seconds, so a 12 s window ≈ 408 s, a 15 s window ≈ 464 s, a 22 s window ≈ 595 s (no margin). The constants of the guard are set from the 0534 measurements; until then they are the extrapolation above.

### Requirements

- [ ] R1. For each presenter window the renderer slices that window's audio (`sliceHookAudio` / `buildSliceArgv`, `plugins/generations/video-gen/src/hook-slicer.ts`) and submits one `musetalk` job through the existing `runJob` (ledger, budget lock and timeout unchanged), with a distinct output name per window (`<runDate>_presenter_<n>.mp4`); windows run sequentially.
- [ ] R2. A pure `estimateMusetalkJobSec(audioSec)` (named constants, 183 s fixed + 18.75 s per second) runs in preflight for every window; a window whose estimate exceeds 90% of the job timeout is refused with an error naming the window, its length, the estimate and the limit, before any job is submitted.
- [ ] R3. Any window that fails or times out fails the whole render nonzero and writes no Content; there is no editorial fallback for avatar modes (0452 unchanged). A failed window never leaves a partial clip in `public/`.
- [ ] R4. The produced clips feed `buildHybridPipProps` from 0529 in window order. `MUSETALK_DEFAULT_TIMEOUT_MS` stays `600_000`; a budget miss is reported to the operator, never absorbed by raising it.

### Acceptance Criteria

```gherkin
Scenario: AC1 — Each presenter window is one MuseTalk job that fits the job timeout or is refused before GPU spend (req: R1, R2, R3, R4)
  Given two presenter windows of 12 s and 12 s, and a fake `runJob`
  When the brief is rendered
  Then `runJob` is called twice in window order with `jobType` musetalk, the timeout 600 000 and a distinct output name and audio slice each
  And a window whose estimate is above 90% of the timeout makes the render fail naming that window before `runJob` is called
  And when the second job returns not-ok the render exits nonzero, writes no Content and leaves no partial clip
  (observed by `plugins/generations/video-gen/tests/avatar-provider.test.ts` and `plugins/generations/video-gen/tests/video-gen.test.ts`)

Scenario: AC2 — The pre-flight estimate matches the measured 0493 run (req: R2)
  Given the 12 s window measured in 0493 (408.9 s)
  When `estimateMusetalkJobSec(12)` is computed
  Then it is within 5 s of 408.9 and `estimateMusetalkJobSec(22)` exceeds 90% of 600 s
  (observed by `plugins/generations/video-gen/tests/avatar-provider.test.ts`)
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

- Keep `createAvatarProvider` (`plugins/generations/video-gen/src/visual-provider.ts:323`) as the one job submitter: add an optional `outputName` so each window gets its own file; the single-clip callers keep `<runDate>_presenter.mp4`.
- The loop lives in `index.ts` next to the current avatar block; with no `presenterWindows` the current single-job path runs unchanged.
- The estimate is a pure function in `visual-provider.ts` (or a new `musetalk-budget.ts` if it grows), constants exported so 0534 can retune them from measurements without touching logic.
- Sequential, not parallel: the CCU budget lock serialises Colab jobs anyway, and the T4 free-tier session limit makes concurrency unsafe.
- Cost note: each window pays the ≈ 183 s fixed cost again (fresh VM bootstrap); about 0.23 CU per 12 s window (0493 ledger). Two windows ≈ 0.5 CU per video.

### Plan

- [ ] Failing tests for the loop (fake `runJob`), the guard refusal, the failure path and the estimate.
- [ ] Add `estimateMusetalkJobSec` and the guard to preflight (before any ffmpeg slice or job).
- [ ] Add per-window audio slicing and output naming; feed clips to `buildHybridPipProps` (0529).
- [ ] Update plugin README performance paragraph; `bun run gate`.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Parent feature: D92. Depends on 0529. Evidence: 0493 Solution (live T4 run 408.9 s), `.works/colab-ccu-ledger.jsonl`.
- Code: `plugins/generations/video-gen/src/index.ts`, `plugins/generations/video-gen/src/visual-provider.ts`, `plugins/generations/video-gen/src/hook-slicer.ts`, `plugins/generations/video-gen/src/colab-runner.ts`.

### History
