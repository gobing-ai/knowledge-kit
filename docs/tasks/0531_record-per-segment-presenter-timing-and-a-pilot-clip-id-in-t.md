---
schema_version: 1
name: Record per-segment presenter timing and a pilot clip id in the run log and Content metadata
status: done
template: feature-impl
created_at: 2026-12-11T20:03:19.819Z
updated_at: "2026-12-12T03:44:15.623Z"
feature_id: D92

ac_altitude: task-local
ac_numbering: task-local
priority: P2
dependencies: ["0530"]
estimate_hours: 2.5
done_forced: "false"
done_reason: unforced close
---

## 0531. Record per-segment presenter timing and a pilot clip id in the run log and Content metadata

### Background

The pilot needs to know whether the 183 s + 18.75 s/s estimate holds, and each render must be joinable to the operator's tracking ledger (clip ids `C<episode>-<seq>`, kept outside this repo). Today the MuseTalk worker prints `env ready after Xs` and `inference done after Xs` to stderr (`plugins/generations/video-gen/python/colab_musetalk.py:260,267`), but those lines are kept only in the worker log on failure, and the Content metadata has no per-segment timing or clip id. The CCU ledger records only job-level totals (`plugins/generations/video-gen/src/ccu-ledger.ts:21`).

**Refine corrections (2026-12-11)**

- Design said "`performance.now()` deltas around the `colab` calls" → `runReservedJob` already takes an injectable clock (`const now = deps.now ?? Date.now`) and routes allocate/upload through one `stage()` helper (`plugins/generations/video-gen/src/colab-runner.ts:524-560`). Resolution: time stages with `deps.now` inside that helper and around exec/download/stop, so tests drive the clock deterministically; no new clock.
- Verified: worker timing lines at `plugins/generations/video-gen/python/colab_musetalk.py:251,260,267`; `ColabJobResult` at `colab-runner.ts:60` has no success log today; Content metadata is `z.looseObject` at `packages/kk-core/src/schemas.ts:124`; `syntheticPresenter` is emitted at `plugins/generations/video-gen/src/index.ts:81`.

### Requirements

- [x] R1. A brief may carry an optional `clipId` matching `^C\d{4}-\d{2}$` (the operator ledger format `C<episode>-<seq>`, e.g. `C0012-02`); anything else is refused by name. It is copied into the Content metadata and every timing record.
- [x] R2. The runner measures its own stage durations in `runReservedJob` (`plugins/generations/video-gen/src/colab-runner.ts`) with a monotonic clock — `allocate` (`colab new`), `upload`, `exec`, `download`, `stop` — and returns them on `ColabJobResult` as `stageSec` (success and failure). These are measured, never derived.
- [x] R3. On success the runner also returns the worker stderr (`workerLog`, bounded like the failure log). A pure parser reads `env ready after Xs` (= bootstrap) and `inference done after Ys` from it; both are measured from worker start (`python/colab_musetalk.py:251` `started = time.monotonic()`), so **inference = Y − X**. A missing or unparseable line yields `null` for that field, never a guess.
- [x] R4. After each presenter job (each window, or the single clip), `index.ts` appends one JSON line to `<outputDir>/presenter-timing.jsonl` with: `clipId` (or `null`), window index and `startSec`/`endSec` (video clock), audio seconds, estimate seconds (0530), runner `stageSec`, bootstrap and inference seconds, and the ledger total `durationSec`.
- [x] R5. The Content metadata carries `clipId` and a `presenterTiming` list of `{ window, totalSec, estimateSec }`, written through the existing loose `metadata` object (`packages/kk-core/src/schemas.ts:124`) the way `syntheticPresenter` already is. `@gobing-ai/kk-core` is **not** edited.

### Acceptance Criteria

```gherkin
Scenario: AC1 — Every presenter job leaves a per-segment timing record tied to a clip id (req: R1, R2, R3, R4, R5)
  Given a brief that carries clip id C0012-02 and two presenter windows, and a fake `runJob` returning `stageSec` and a worker log with `env ready after 145.2s` and `inference done after 370.4s`
  When its presenter windows are rendered
  Then `presenter-timing.jsonl` has two lines, each with the window, audio seconds, estimate, `stageSec`, bootstrap 145.2, inference 225.2, total and the clip id
  And the Content metadata carries `clipId` C0012-02 and the per-window totals and estimates, and still passes `videoGenContentSchema` unchanged
  (observed by `plugins/generations/video-gen/tests/video-gen.test.ts`)

Scenario: AC2 — Timing parts are measured or null, never invented (req: R2, R3)
  Given a worker log missing the `inference done` line, and one with garbage text
  When the parser runs
  Then the missing field is `null` and the runner `stageSec` fields are still present from its own clock
  And a scripted `colab` fake shows `stageSec` keys allocate, upload, exec, download and stop on both a successful and a failed job
  (observed by `plugins/generations/video-gen/tests/colab-runner.test.ts`)

Scenario: AC3 — A malformed clip id is refused by name (req: R1)
  Given a brief with `clipId: "C12 02"` or `clipId: "pilot"`
  When the brief is resolved
  Then it fails naming `clipId` and the expected pattern, and nothing is rendered
  (observed by `plugins/generations/video-gen/tests/brief.test.ts`)
```

### Q&A

- **Contract (review 2026-12-11, closed).** No `@gobing-ai/kk-core` change. The Content `metadata` is a `z.looseObject`, so new fields pass already; `syntheticPresenter` set the precedent. Typing them in kk-core is deferred until a consumer outside video-gen reads them.
- **Allocation/upload source (closed).** Measured by the runner around its own `colab` subprocesses, not parsed from the worker log, which never prints them. Only the bootstrap/inference split inside `exec` comes from the log.
- **Inference definition (closed).** `inference done` minus `env ready`, both worker-start-relative.
- **clipId format (closed).** `^C\d{4}-\d{2}$`, the operator ledger join key.

### Design

- Frozen names: brief/request key `clipId` (pattern `^C\d{4}-\d{2}$`); `ColabJobResult.stageSec?: { allocate: number; upload: number; exec: number; download: number; stop: number }` (seconds, 2 decimals, a stage that never ran is absent); `ColabJobResult.workerLog?: string` (bounded tail like the failure log); pure `parseMusetalkTiming(log: string): { bootstrapSec: number | null; inferenceSec: number | null }` in `colab-runner.ts`; run artifact `<outputDir>/presenter-timing.jsonl`; Content metadata keys `clipId` and `presenterTiming: { window: number; totalSec: number; estimateSec: number }[]` (single clip → `window: 0`).
- `stageSec` uses the runner's injectable `deps.now` inside the existing `stage()` helper and around exec/download/stop in `runReservedJob`; no schema change to the CCU ledger (`plugins/generations/video-gen/src/ccu-ledger.ts:21`, stays job-level).
- The timing file is a run artifact beside `video.mp4`, never inside the daily `<date>_*` names, like the other standalone artifacts.
- **Anti-patterns:** do not derive allocate/upload from the worker log; do not estimate a missing field (write `null`); do not edit `@gobing-ai/kk-core`; do not write timing into the ledger file.
- Dependencies: assumes 0530's per-window loop, estimate function and per-job `ColabJobResult`; nothing downstream depends on it except 0534/0535 reading the jsonl.

### Plan

- [ ] Failing tests: clipId pattern, log parser (good, partial, garbage), runner `stageSec` on success and failure, jsonl append, Content metadata still passing `videoGenContentSchema`.
- [ ] Add `clipId` to `VideoBriefSchema` / `ExplicitVideoRequestSchema`.
- [ ] Time the runner stages and return `stageSec` + `workerLog`; write the timing file after each presenter job; add the metadata fields.
- [ ] Update README and `docs/04_DESIGN.md` (brief key + Content metadata table); `bun run gate`.

### Solution

**Change map (0531, video-gen plugin).** A presenter render now leaves a measured per-job record and carries the operator's ledger id into the Content.

- `src/request.ts` — `CLIP_ID_PATTERN = /^C\d{4}-\d{2}$/` and `ExplicitVideoRequestSchema.clipId` (optional, pattern-refused by name); `src/brief.ts` mirrors the key on `VideoBriefSchema` and threads it onto the resolved request; `src/inputs.ts` carries it on `RenderInput` for both adapters.
- `src/colab-runner.ts` — `ColabStageSec` and `ColabJobResult.stageSec` / `.workerLog`; `runReservedJob` times `allocate`, `upload` (accumulated across every upload), `exec`, `download` and `stop` with the runner's own `deps.now` (`timed()` / `addTime()`), so a stage that never ran is simply absent. A successful run keeps its bounded worker stderr. `parseMusetalkTiming(log)` is pure: `env ready after Xs` is the bootstrap, `inference done after Ys` is measured from worker start so inference is `Y − X`; a missing, unparseable or backwards clock yields `null`, never a guess.
- `src/visual-provider.ts` — `AvatarProviderOptions.onJobResult` fires with every job result (success or failure) before the provider throws, so a failed window still records what was measured.
- `src/index.ts` — `PresenterTimingEntry` plus `appendPresenterTiming`: one JSON line per presenter job to `<outputDir>/presenter-timing.jsonl` with `clipId` (or `null`), window, `startSec`/`endSec`, audio seconds, the 0530 estimate (null when the provider has no model), measured `stageSec`, `bootstrapSec`, `inferenceSec` and the ledger total. The window loop and the single-clip path both record; the writes are awaited before the render continues, so a failed job's line is on disk before the run exits. `emitContent` adds `clipId` and `presenterTiming: { window, totalSec, estimateSec }[]` to the loose `metadata` — `@gobing-ai/kk-core` is untouched.

**Contract.** No core schema change: `metadata` is a `z.looseObject` and `syntheticPresenter` set the precedent; the new fields are typed locally (`PresenterTimingEntry`) and validated by `videoGenContentSchema` in the tests.

**Tests.** `tests/colab-runner.test.ts` — the parser (good, partial, garbage, backwards clock), `stageSec` on success (`{allocate:1, upload:2, exec:30, download:4, stop:0.5}`) and on failure (no `download` key, no `workerLog`). `tests/video-gen.test.ts` — a two-window `C0012-02` brief writes two timing lines carrying window/audio/estimate/bootstrap 145.2/inference 225.2, the recorded total equals the sum of the measured stage seconds, and the Content carries `clipId` + `presenterTiming` while still passing `videoGenContentSchema`. `tests/brief.test.ts` — a valid id is copied through and `C12 02` / `pilot` / `C0012-2` are refused by name.

**Surface (T3)** — README brief example and artifact paragraph, `docs/04_DESIGN.md` §video-prepare.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `plugins/generations/video-gen/src/request.ts` (`CLIP_ID_PATTERN`, `ExplicitVideoRequestSchema.clipId`), `plugins/generations/video-gen/src/brief.ts` (`VideoBriefSchema.clipId` + threading into the resolved request), `plugins/generations/video-gen/src/inputs.ts` (`RenderInput.clipId`), `plugins/generations/video-gen/src/index.ts` (jsonl `clipId` or `null`, Content `metadata.clipId`). Observed: `plugins/generations/video-gen/tests/brief.test.ts` — `C0012-02` copied through, `C12 02` / `pilot` / `C0012-2` refused by name (`invalid brief … clipId`); `tests/video-gen.test.ts` — the id appears on both timing lines and in the Content. |
| R2 | MET | `plugins/generations/video-gen/src/colab-runner.ts` — `ColabStageSec`, `ColabJobResult.stageSec`, and `timed()` / `addTime()` around `allocate`, `upload` (accumulated), `exec`, `download`, `stop` using the injected `deps.now`. Observed: `tests/colab-runner.test.ts` — a scripted clock yields exactly `{allocate:1, upload:2, exec:30, download:4, stop:0.5}` on success, and a failed job reports `allocate`/`upload`/`exec`/`stop` with no `download` key. |
| R3 | MET | `plugins/generations/video-gen/src/colab-runner.ts` — bounded `workerLog` on success + pure `parseMusetalkTiming` (`inference = Y − X`, `null` on a missing line or a backwards clock). Observed: `tests/colab-runner.test.ts` — 145.2/225.2 from the worker lines, `null` inference for a bootstrap-only log, `null`/`null` for garbage and for a clock that went backwards; `tests/video-gen.test.ts` — the JSONL carries 145.2 / 225.2. |
| R4 | MET | `plugins/generations/video-gen/src/index.ts` — `appendPresenterTiming` writes `<outputDir>/presenter-timing.jsonl`; both the window loop and the single-clip path feed it through `onJobResult`, and the writes are awaited (`Promise.allSettled`) before the render continues, so a failed job's line survives. Observed: `tests/video-gen.test.ts` — two lines, windows 1 and 2, `startSec`/`endSec` 0–12 and 12–24, audio 12 s, estimate 408, `totalSec` equal to the sum of the measured stage seconds. |
| R5 | MET | `emitContent` adds `clipId` and `presenterTiming: { window, totalSec, estimateSec }[]` through the loose metadata object; no `@gobing-ai/kk-core` edit in the diff. Observed: `tests/video-gen.test.ts` parses the emitted Content through the unchanged `videoGenContentSchema` and asserts both fields. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | test | `plugins/generations/video-gen/tests/video-gen.test.ts` — `C0012-02` + two windows → two timing lines with window/audio/estimate/stageSec/bootstrap 145.2/inference 225.2/total/clipId, and the Content carries `clipId` + per-window totals while still passing `videoGenContentSchema` |
| AC2 | MET | test | `plugins/generations/video-gen/tests/colab-runner.test.ts` — parser (missing line, garbage, backwards clock) and the stage keys on both a successful and a failed scripted job |
| AC3 | MET | test | `plugins/generations/video-gen/tests/brief.test.ts` — `C12 02`, `pilot`, `C0012-2` each fail naming `clipId`; nothing is rendered because the brief never resolves |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

- Parent feature: D92. Depends on 0530.
- Code: `plugins/generations/video-gen/python/colab_musetalk.py:251,260,267`, `plugins/generations/video-gen/src/colab-runner.ts`, `plugins/generations/video-gen/src/ccu-ledger.ts`, `plugins/generations/video-gen/src/index.ts` (`emitContent`, `syntheticPresenter`), `packages/kk-core/src/schemas.ts:124` (read-only: loose metadata).

### History

- 2026-12-11T22:36:30.877Z backlog → todo (system)
- 2026-12-12T03:43:25.620Z todo → wip (system)
- 2026-12-12T03:44:13.542Z wip → testing (system)
- 2026-12-12T03:44:15.616Z testing → done (system)

