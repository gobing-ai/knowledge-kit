---
schema_version: 1
name: Run one MuseTalk job per presenter window and refuse windows that cannot fit the 600 s T4 budget
status: todo
template: feature-impl
created_at: 2026-12-13T20:03:59.997Z
updated_at: "2026-12-13T20:04:25.981Z"
ac_altitude: task-local
ac_numbering: task-local
feature_id: D92
priority: P2
estimate_hours: 5

dependencies: ["0549"]
---

## 0550. Run one MuseTalk job per presenter window and refuse windows that cannot fit the 600 s T4 budget

### Background

Follows 0549. With presenter windows in the brief, the avatar branch of the renderer (`plugins/generations/video-gen/src/index.ts`, presenter branch after alignment) must produce one presenter clip per window instead of one clip for the whole audio. The T4 timeout (`MUSETALK_DEFAULT_TIMEOUT_MS = 600_000`, `plugins/generations/video-gen/src/visual-provider.ts:317`) is unchanged, so a window that cannot fit must be refused before any job is submitted.

Planning basis (0493 live run, single data point): total ≈ 183 s + 18.75 s × audio seconds, so a 12 s window ≈ 408 s, a 15 s window ≈ 464 s, a 22 s window ≈ 595 s (no margin). Use these initial constants pending 0554 measurement; the fit is based on a single observation.

**Refine corrections (2026-12-13)**

- The provider is invoked after the shared hook has already been sliced. Preflight the entire window batch immediately after the audio-window probe and slice each presenter window from the original audio using the source start offset.
- The 90% cutoff is 540 s at the unchanged 600 s cap. The timing formula is a one-run cold T4 extrapolation. Respect any smaller effective runtime timeout and retain job-level budget admission.
- The shared CCU lock guards admission and settlement. Sequential window dispatch is an explicit generator decision.

### Requirements

- [ ] R1. For each presenter window the renderer slices that window's audio (`sliceHookAudio` / `buildSliceArgv`, `plugins/generations/video-gen/src/hook-slicer.ts`) and submits one `musetalk` job through the existing `runJob` (ledger, budget lock and timeout unchanged), with a distinct output name per window (`<runDate>_presenter_<n>.mp4`); windows run sequentially.
- [ ] R2. A pure `estimateMusetalkJobSec(audioSec)` (named constants, 183 s fixed + 18.75 s per second) runs in preflight for every window; a window whose estimate exceeds 90% of the smaller of the effective timeout and 600 seconds is refused with an error naming the window, its length, the estimate and the limit, before any job is submitted.
- [ ] R3. Any window that fails or times out fails the whole render nonzero and writes no Content; there is no editorial fallback for avatar modes (0452 unchanged). A failed window never leaves a partial clip in `public/`.
- [ ] R4. The produced clips feed `buildHybridPipProps` from 0549 in window order. `MUSETALK_DEFAULT_TIMEOUT_MS` stays `600_000`; a budget miss is reported to the operator, never absorbed by raising it.

Out of scope: Daily workflow changes, new visual providers, parallel GPU windows, and production scheduling.

### Acceptance Criteria

```gherkin
Scenario: AC1 — Each presenter window is one MuseTalk job that fits the job timeout or is refused before GPU spend (req: R1; R2; R3; R4)
  Given two approved 12 s windows on a clip with a nonzero source offset
  When the executor runs with a fake Colab process and renderer
  Then it submits two sequential jobs with distinct paths and correct source audio slices
  And a later over-budget window makes the whole batch refuse before the first slice or job
  And a second-job failure produces no Content, no partial public clip, and no editorial retry

Scenario: AC2 — The pre-flight estimate matches the measured 0493 run (req: R2)
  Given the 12 s input and 408.9 s total recorded by task 0493
  When the estimate is calculated
  Then the prediction is within five seconds of that measurement and a 22 s window exceeds the 540 s default admission bound
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

**Refinement decisions (2026-12-13)**

- The provider is invoked after the shared hook has already been sliced. Preflight the entire window batch immediately after the audio-window probe and slice each presenter window from the original audio using the source start offset.
- The 90% cutoff is 540 s at the unchanged 600 s cap. The timing formula is a one-run cold T4 extrapolation. Respect any smaller effective runtime timeout and retain job-level budget admission.
- The shared CCU lock guards admission and settlement. Sequential window dispatch is an explicit generator decision.

### Design

**What and why.** Build on 0549's validated clip-relative windows and segmented props. In `index.ts` after the audio-duration probe and final clip selection, preflight every window together before any ffmpeg slice, alignment or Colab call. Window length is `endSec - startSec`; `estimateMusetalkJobSec` in `visual-provider.ts` starts at `183 + 18.75 * audioSec` seconds (0493 cold T4 estimate). For the segmented path use T4. Refuse another GPU rather than transferring a T4 estimate to it. Refuse if above `0.9 * min(effectiveTimeoutMs, 600_000) / 1000`; retain lower operator deadlines and refuse a higher deadline for this pilot branch. Include one-based index, duration, estimate, and bound. This is a heuristic. The existing runner remains authoritative for reserve, timeout, and teardown.

**Where and how.** Call the existing `sliceHookAudio` with original narration times `clip.startSec + window.startSec/endSec`. Keep the main hook untouched and give each presenter slice a unique run-local file. Use `resolveAvatarProvider('musetalk', …)` with optional `outputName` and the existing runner once per window in order, with basename `<runDate>_presenter_<n>.mp4` (one-based). Stage clips into `public/` only after every provider invocation succeeds. If an invocation fails, remove any incomplete downloads for this attempt and emit no new MP4/Content. Preserve attempt logs and settlement records; never delete another attempt's output. Pass order and frame bounds to 0549's props; retain the old one-job path when windows are omitted.

**Handoff.** 0551 consumes window order, the shared estimate, and one runner result per requested presenter job. 0554 compares the estimate against actual T4 runs. No worker provisioning, new provider, scheduling, fallback or timeout increase.

### Plan

- [ ] 1. Add failing executor tests with fake runner and transcode argv assertions, including lower runtime deadline, the last-window rejection, and job failure (R1–R4).
- [ ] 2. Implement the pure estimate and perform batch admission before the shared slicing path. Leave provider budget accounting in colab-runner.ts (R2).
- [ ] 3. Reuse provider and slicer with one-based unique names. Add cleanup and staged output assertions, then hand the clipped assets to 0549's composition (R1, R3, R4).
- [ ] 4. Verify default no-window behavior, update the README, and run the project gate.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Parent feature: D92. Depends on 0549. Evidence: 0493 Solution (live T4 run 408.9 s), `.works/colab-ccu-ledger.jsonl`.
- Code: `plugins/generations/video-gen/src/index.ts`, `plugins/generations/video-gen/src/visual-provider.ts`, `plugins/generations/video-gen/src/hook-slicer.ts`, `plugins/generations/video-gen/src/colab-runner.ts`.

### History

- 2026-12-13T19:53:08.173Z backlog → todo (system)

