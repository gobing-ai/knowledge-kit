---
schema_version: 1
name: Run one MuseTalk job per presenter window and refuse windows that cannot fit the 600 s T4 budget
status: done
template: feature-impl
created_at: 2026-12-11T20:03:19.013Z
updated_at: "2026-12-12T03:28:49.355Z"
feature_id: D92

ac_altitude: task-local
ac_numbering: task-local
priority: P2
dependencies: ["0529", "0533"]
estimate_hours: 4
done_forced: "false"
done_reason: unforced close
---

## 0530. Run one MuseTalk job per presenter window and refuse windows that cannot fit the 600 s T4 budget

### Background

Follows 0529. With presenter windows in the brief, the avatar branch of the renderer (`plugins/generations/video-gen/src/index.ts:176`) must produce one presenter clip per window instead of one clip for the whole audio. The T4 timeout (`MUSETALK_DEFAULT_TIMEOUT_MS = 600_000`, `plugins/generations/video-gen/src/visual-provider.ts:317`) is unchanged, so a MuseTalk job that cannot fit must be refused before it is submitted — whether it is a presenter window, a full-screen `avatar` clip or a no-window `hybrid-pip` clip (today a 45 s no-window PiP submits a ≈1 030 s job and fails only at the deadline).

Planning basis (0493 live run, single data point): total ≈ 183 s + 18.75 s × audio seconds, so a 12 s window ≈ 408 s, a 15 s window ≈ 464 s, an 18 s clip ≈ 521 s, a 19 s clip ≈ 539 s (the largest that passes the 90% line), a 22 s window ≈ 595 s. The 225 s inference measured in 0493 includes a fixed model-load share that the slope absorbs, so the line overestimates above 12 s (safe near the limit) and slightly underestimates below it (harmless far from the limit). The constants are retuned from the 0534 measurements.

**Refine corrections (2026-12-11)**

- Claim "slice each window with `sliceHookAudio` / `buildSliceArgv`" → `buildSliceArgv` always adds the teaser fades (`afade` in 0.4 s / out 0.5 s, `plugins/generations/video-gen/src/hook-slicer.ts:55-60`) and `hookPath` is already faded → per-window slices would fade the lip-sync input at every window edge (mouth closing mid-sentence). Resolution: `buildSliceArgv` / `sliceHookAudio` gain an optional `fades?: boolean` (default `true`, so the hook slice is unchanged); window slices pass `fades: false`. Added to R1, Design, Plan.
- Verified: `createAvatarProvider` is the non-exported function at `plugins/generations/video-gen/src/visual-provider.ts:323` (timeout fallback :325-326, output name :335); `buildHybridPipProps` at `src/props.ts:168-193`.
- Guard placement made exact: between `resolveWindow()` (`plugins/generations/video-gen/src/index.ts:136`) and the hook `sliceHookAudio` (`index.ts:140`); single-clip audio length = `window.durationSec`.

### Requirements

- [x] R1. For each presenter window the renderer slices that window from the already-cut hook audio (`artifacts.hookPath`, video clock) with `sliceHookAudio` **without the teaser fades** (`fades: false`; the hook slice keeps its fades) and submits one `musetalk` job through the existing `runJob` (ledger, budget lock and timeout unchanged), with a distinct output name per window (`<runDate>_presenter_<n>.mp4`, n 1-based); windows run sequentially.
- [x] R2. A pure `estimateMusetalkJobSec(audioSec)` (named exported constants: 183 s fixed + 18.75 s per second) runs in preflight for **every** MuseTalk job on a `T4` — each presenter window, the full-screen `avatar` clip and the no-window `hybrid-pip` clip — against the **effective** timeout (`input.colab?.timeoutMs ?? MUSETALK_DEFAULT_TIMEOUT_MS`). A job whose estimate exceeds 90% of that timeout is refused with an error naming the window (or "single clip"), its audio length, the estimate and the limit, before any ffmpeg slice or job. On `L4` / `A100` the guard does not run (the T4 constants do not describe them).
- [x] R3. Any window that fails or times out fails the whole render nonzero and writes no Content; there is no editorial fallback for avatar modes (0452 unchanged). A failed window never leaves a partial clip in `public/`.
- [x] R4. Each window's failure log is kept under its own name (`colab-musetalk-worker-<n>.log`); `workerLogPath` (`plugins/generations/video-gen/src/colab-runner.ts:244`) gains an optional suffix and single-job callers keep today's name.
- [x] R5. The produced clips feed `buildHybridPipProps` from 0529 in window order. `MUSETALK_DEFAULT_TIMEOUT_MS` stays `600_000`; a budget miss is reported to the operator, never absorbed by raising it.

### Acceptance Criteria

```gherkin
Scenario: AC1 — Each presenter window is one MuseTalk job that fits the job timeout or is refused before GPU spend (req: R1, R2, R3, R5)
  Given two presenter windows of 12 s and 12 s on a T4, and a fake `runJob`
  When the brief is rendered
  Then `runJob` is called twice in window order with `jobType` musetalk, the timeout 600 000 and a distinct output name and audio slice cut from the hook audio each
  And a window whose estimate is above 90% of the timeout makes the render fail naming that window before `runJob` is called
  And when the second job returns not-ok the render exits nonzero, writes no Content and leaves no partial clip
  (observed by `plugins/generations/video-gen/tests/avatar-provider.test.ts` and `plugins/generations/video-gen/tests/video-gen.test.ts`)

Scenario: AC2 — The single-clip paths are guarded too (req: R2)
  Given an avatar brief with 20 s of audio on a T4, and a no-window hybrid-pip brief with 45 s of audio on a T4
  When each is rendered
  Then each fails naming "single clip", its audio length, the estimate and the limit, and `runJob` is never called
  And an 18 s avatar brief on a T4 is submitted, and a 45 s avatar brief with `colab.gpu: A100` is not refused by the guard
  (observed by `plugins/generations/video-gen/tests/video-gen.test.ts`)

Scenario: AC3 — The pre-flight estimate matches the measured 0493 run (req: R2)
  Given the 12 s window measured in 0493 (408.9 s)
  When `estimateMusetalkJobSec(12)` is computed
  Then it is within 5 s of 408.9, `estimateMusetalkJobSec(19)` is below 540 and `estimateMusetalkJobSec(20)` exceeds 540
  (observed by `plugins/generations/video-gen/tests/avatar-provider.test.ts`)

Scenario: AC4 — Window failure logs do not overwrite each other (req: R4)
  Given two windows whose jobs both fail
  When the render runs
  Then `colab-musetalk-worker-1.log` and `colab-musetalk-worker-2.log` are both kept and the single-job log name is unchanged
  (observed by `plugins/generations/video-gen/tests/colab-runner.test.ts`)

Scenario: AC5 — Window audio is cut without the teaser fades; the hook keeps them (req: R1)
  Given a window from 12 s to 24 s of the hook audio
  When its slice argv is built
  Then it seeks to 12 s for 12 s and carries no `afade` filter
  And the hook slice argv for the same render still carries the 0.4 s fade-in and 0.5 s fade-out
  (observed by `plugins/generations/video-gen/tests/hook-slicer.test.ts`)
```

### Q&A

- **Guard scope (review 2026-12-11, closed).** Every MuseTalk job on a T4, not only windows. Outcome-neutral for jobs that would time out anyway; saves ≈0.33 CU per doomed run. Consequence: the full-screen comparison clip is 15–18 s (20 s estimates 558 s > 540 s).
- **Which timeout (closed).** The effective one (`colab.timeoutMs` override, else 600 000). The runner's extra 60 s kill grace (`plugins/generations/video-gen/src/colab-runner.ts:534`) is not budget.
- **Other GPUs (closed).** Guard skipped on L4/A100; no measurements exist for them.
- **What audio to slice (closed).** Windows are cut from `hookPath` on the video clock (0529), so a brief `clip` offset is never applied twice.

### Design

- Frozen names: `export const MUSETALK_FIXED_SEC = 183`, `export const MUSETALK_SEC_PER_AUDIO_SEC = 18.75`, `export const MUSETALK_BUDGET_RATIO = 0.9`, `export function estimateMusetalkJobSec(audioSec: number): number`, `export function assertMusetalkBudget(args: { label: string; audioSec: number; gpu: ColabGpu; timeoutMs: number }): void` — all in `plugins/generations/video-gen/src/visual-provider.ts`. `AvatarProviderOptions` gains optional `outputName?: string` and `logSuffix?: string`; `buildSliceArgv` / `sliceHookAudio` gain optional `fades?: boolean` (default `true`); `workerLogPath(outputDir, jobType, suffix?)`.
- Keep `createAvatarProvider` (`plugins/generations/video-gen/src/visual-provider.ts:323`) as the one job submitter; the single-clip callers keep `<runDate>_presenter.mp4` and `colab-musetalk-worker.log`.
- Flow in `index.ts`: `resolveWindow()` → `assertPresenterWindows` (0529) → `assertMusetalkBudget` per job (only when provider is `musetalk`) → hook slice → transcription → avatar block. With windows: loop windows sequentially → slice `hookPath` to `presenter-audio-<n>.wav` (`fades: false`) → `avatar.prepare` with that audio, `outputName`, `logSuffix` → stage clips → `buildHybridPipProps` entries.
- Sequential, not parallel: the CCU budget lock serialises Colab jobs anyway, and the T4 free-tier session limit makes concurrency unsafe. One job for all windows is not an option: 24 s of audio ≈ 633 s.
- **Anti-patterns:** do not raise `MUSETALK_DEFAULT_TIMEOUT_MS`; do not guard on non-T4 GPUs with T4 constants; do not slice from the source audio; do not keep fades on window slices; do not swallow a window failure into an editorial fallback; do not run windows concurrently.
- Dependencies: assumes 0529's validated `presenterWindows` and `presenterClips` props; leaves the per-job result (`ColabJobResult`) and the estimate per window available for 0531's timing record. Serialized after 0533 only to avoid `brief.ts` / `request.ts` merge conflicts.
- Cost note: each window pays the ≈ 183 s fixed cost again (fresh VM bootstrap); about 0.23 CU per 12 s window (0493 ledger). Two windows ≈ 0.5 CU per video.

### Plan

- [ ] Failing tests: estimate values (12 → ≈408.9, 19 < 540, 20 > 540); guard refusal for a window and for the single clip; non-T4 skip; `buildSliceArgv(..., { fades: false })` has no `afade`; loop with a fake `runJob` (order, names, audio slices from `hookPath`); second-window failure → nonzero, no Content, no partial clip; per-window log names (R1–R5).
- [ ] Add the constants, `estimateMusetalkJobSec`, `assertMusetalkBudget`; call it in `index.ts` before the hook slice (R2).
- [ ] Add `fades` to the slicer, `outputName` / `logSuffix` to the provider, `suffix` to `workerLogPath` (R1, R4).
- [ ] Add the window loop and feed clips to `buildHybridPipProps` (R1, R3, R5).
- [ ] Update plugin README performance paragraph; `bun run gate`.

### Solution

**Change map (0530, video-gen plugin).** The renderer now produces one MuseTalk clip per presenter window and refuses any MuseTalk job the T4 cannot finish.

- `src/visual-provider.ts` — `MUSETALK_FIXED_SEC = 183`, `MUSETALK_SEC_PER_AUDIO_SEC = 18.75`, `MUSETALK_BUDGET_RATIO = 0.9`, `estimateMusetalkJobSec(audioSec)` and `assertMusetalkBudget({ label, audioSec, gpu, timeoutMs })`. The guard returns immediately for any GPU but `T4` (the constants describe no other card) and converts the millisecond timeout to the model's seconds before comparing — the first version compared seconds against 600 000 and refused nothing, which the test caught. `AvatarProviderOptions` gains `outputName` and `logSuffix`; the default `<runDate>_presenter.mp4` keeps every single-clip caller's name.
- `src/hook-slicer.ts` — `buildSliceArgv(..., { fades })` / `sliceHookAudio({ fades })`, default on. The teaser keeps its 0.4 s in / 0.5 s out fades; a presenter window slices the already-faded hook with `fades: false`, because a fade at a window edge closes the speaker's mouth mid-sentence. The failure message now names the output it could not write.
- `src/colab-runner.ts` — `workerLogPath(outputDir, jobType, suffix = '')` and `ColabJob.logSuffix`, so window 2's failure log no longer overwrites window 1's (`colab-musetalk-worker-<n>.log`); a single job keeps `colab-musetalk-worker.log`.
- `src/index.ts:139` — `assertAvatarBudget(input, window.durationSec)` runs right after `assertPresenterWindows` and **before** the hook slice: it judges every presenter window, or the single clip of an avatar / no-window PiP brief, against `colab.timeoutMs ?? MUSETALK_DEFAULT_TIMEOUT_MS`. `slicePresenterWindows` cuts `presenter-audio-<n>.wav` per window (`fades: false`), and the avatar block runs one `avatarFor(...)` per slice, sequentially, with `<runDate>_presenter_<n>.mp4` and `logSuffix -n`. Clips are collected first and staged only after **every** window succeeded, so a failed window leaves nothing in `public/`; any failure propagates (no editorial fallback), exiting nonzero with no Content. No windows → the legacy single job over the hook audio, unchanged.
- `MUSETALK_DEFAULT_TIMEOUT_MS` stays `600_000`: a budget miss is reported, never absorbed by raising the deadline.

**Consequence, deliberate and now documented.** A daily avatar/PiP request is always ≥45 s (the daily hook cadence), so its single clip always exceeds the budget and is refused up front — previously it burned a session and failed at the deadline (≈1 030 s for 45 s). The pilot therefore renders short **standalone** briefs; the avatar tests moved from the daily fixture to 18 s standalone briefs for exactly that reason.

**Tests.** `tests/avatar-provider.test.ts` — the 0493 anchors (12 s ≈ 408 s within 5 s, 19 s < 540, 20 s > 540), the refusal text (window / single clip / effective timeout / non-T4 skip), two windows → two `colab exec` calls in order at `--timeout 600` on T4 with each window's own un-faded slice reaching a distinct upload, a second-window failure exiting nonzero with no clip staged and `colab-musetalk-worker-2.log` kept, and a 28 s window refused before any slice. `tests/video-gen.test.ts` — the single-clip guard for a 20 s avatar brief and a 45 s no-window PiP, plus the A100 skip. `tests/hook-slicer.test.ts` — `fades: false` has no `-af` while the hook slice keeps both fades. `tests/colab-runner.test.ts` — the log-name suffix.

**Surface (T3)** — README "The T4 job budget (0530)" section (cost model, guard scope, per-window flow, why the timeout never moves).

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `plugins/generations/video-gen/src/index.ts` — `slicePresenterWindows` cuts `presenter-audio-<n>.wav` from `artifacts.hookPath` with `fades: false` (`src/hook-slicer.ts`, `buildSliceArgv(..., { fades })`) and the avatar block runs one `avatarFor(slice).prepare()` per window, sequentially, with `<runDate>_presenter_<n>.mp4` and `logSuffix -n`. Observed: `plugins/generations/video-gen/tests/avatar-provider.test.ts` — two windows → two `colab exec` calls at `--timeout 600` on T4, each window's slice reaching a distinct `colab upload`, `-ss 0` for window 1 and `-ss 12` for window 2, no `afade` on either slice. `plugins/generations/video-gen/tests/hook-slicer.test.ts` asserts `fades: false` emits no `-af` while the hook slice keeps both fades. |
| R2 | MET | `plugins/generations/video-gen/src/visual-provider.ts` — `MUSETALK_FIXED_SEC = 183`, `MUSETALK_SEC_PER_AUDIO_SEC = 18.75`, `MUSETALK_BUDGET_RATIO = 0.9`, `estimateMusetalkJobSec`, `assertMusetalkBudget` (T4-only, ms→s conversion); `plugins/generations/video-gen/src/index.ts` — `assertAvatarBudget(input, window.durationSec)` after `assertPresenterWindows` and before the hook slice, judging every window or the single clip against `colab.timeoutMs ?? MUSETALK_DEFAULT_TIMEOUT_MS`. Observed: `tests/avatar-provider.test.ts` (0493 anchors 12→≈408 within 5 s, 19 < 540, 20 > 540; refusal names window / audio length / estimate / limit; A100 and a tightened timeout behave), `tests/video-gen.test.ts` (20 s avatar and 45 s no-window PiP refused with zero spawns; A100 not refused). |
| R3 | MET | Clips are collected and only staged after every window succeeded (`src/index.ts`), and a failed job throws out of `main` — no editorial fallback for avatar modes (0452 untouched). Observed: `tests/avatar-provider.test.ts` — second window fails → exit 1, no `content.json`, no `public/still-*.mp4`, renderer never called; `colab-musetalk-worker-2.log` present. |
| R4 | MET | `plugins/generations/video-gen/src/colab-runner.ts` — `workerLogPath(outputDir, jobType, suffix = '')` + `ColabJob.logSuffix`. Observed: `tests/colab-runner.test.ts` (legacy name unchanged; `-1`/`-2` distinct) and the two-window failure case above. |
| R5 | MET | `src/index.ts` passes the collected clips to `buildHybridPipProps` in window order (0529 matches clips to windows positionally, so a count mismatch fails closed), and `MUSETALK_DEFAULT_TIMEOUT_MS` is unmodified (`600_000`). Observed: `tests/avatar-provider.test.ts` renders the two-window brief end to end (`HybridPipReel`, Content emitted) and asserts the unchanged `--timeout 600`. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | test | `plugins/generations/video-gen/tests/avatar-provider.test.ts` — two 12 s windows: two jobs in order, musetalk, 600 s, distinct slices/names; a window over budget refused before `runJob`; second-window failure → nonzero, no Content, no staged clip |
| AC2 | MET | test | `plugins/generations/video-gen/tests/video-gen.test.ts` — 20 s avatar and 45 s no-window PiP refused naming `single clip`, no spawn; 18 s avatar submitted (the spawn is attempted); 45 s avatar on A100 not refused by the guard |
| AC3 | MET | test | `plugins/generations/video-gen/tests/avatar-provider.test.ts` — `estimateMusetalkJobSec(12)` within 5 s of 408.9, `(19) < 540`, `(20) > 540` |
| AC4 | MET | test | `plugins/generations/video-gen/tests/colab-runner.test.ts` — `workerLogPath` suffix contract; `tests/avatar-provider.test.ts` — the failed second window leaves `colab-musetalk-worker-2.log` |
| AC5 | MET | test | `plugins/generations/video-gen/tests/hook-slicer.test.ts` — a 12–24 s window seeks to 12 for 12 with no `afade`; the hook slice still carries the 0.4 s fade-in and 0.5 s fade-out |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

- Parent feature: D92. Depends on 0529. Evidence: 0493 Solution (live T4 run 408.9 s), `.works/colab-ccu-ledger.jsonl`.
- Code: `plugins/generations/video-gen/src/index.ts`, `plugins/generations/video-gen/src/visual-provider.ts`, `plugins/generations/video-gen/src/hook-slicer.ts`, `plugins/generations/video-gen/src/colab-runner.ts`.

### History

- 2026-12-11T22:36:29.594Z backlog → todo (system)
- 2026-12-12T03:27:56.126Z todo → wip (system)
- 2026-12-12T03:28:47.286Z wip → testing (system)
- 2026-12-12T03:28:49.348Z testing → done (system)

