---
schema_version: 1
name: Record per-segment presenter timing and a pilot clip id in the run log and Content metadata
status: backlog
template: feature-impl
created_at: 2026-12-11T20:03:19.819Z
updated_at: "2026-12-11T20:05:35.954Z"
feature_id: D92

ac_altitude: task-local
ac_numbering: task-local
priority: P2
dependencies: ["0530"]
---

## 0531. Record per-segment presenter timing and a pilot clip id in the run log and Content metadata

### Background

The pilot needs to know whether the 183 s + 18.75 s/s estimate holds, and each render must be joinable to the operator's tracking ledger (clip ids `C<episode>-<seq>`, kept outside this repo). Today the MuseTalk worker prints `env ready after Xs` and `inference done after Xs` to stderr (`plugins/generations/video-gen/python/colab_musetalk.py:260,267`), but those lines are kept only in the worker log on failure, and the Content metadata has no per-segment timing or clip id. The CCU ledger records only job-level totals (`plugins/generations/video-gen/src/ccu-ledger.ts:21`).

### Requirements

- [ ] R1. A brief may carry an optional `clipId` (string, trimmed, non-empty, no whitespace); it is copied into the Content metadata and every timing record.
- [ ] R2. After each presenter job, `index.ts` appends one JSON line to `<outputDir>/presenter-timing.jsonl` with: `clipId`, window index and `startSec`/`endSec`, audio seconds, estimate seconds, total job seconds, and when parseable from the worker log: allocation+upload, bootstrap (`env ready`), inference (`inference done`) seconds; unparseable parts are `null`, never invented.
- [ ] R3. The Content metadata carries `clipId` and per-window `totalSec` and `estimateSec`; the `videoGenContentSchema` in `@gobing-ai/kk-core` accepts the new optional fields without breaking existing payloads.
- [ ] R4. The worker keeps its stderr timing lines; on success the runner returns them so the timing parser can read them (today they are kept only for failures).

### Acceptance Criteria

```gherkin
Scenario: AC1 — Every presenter job leaves a per-segment timing record tied to a clip id (req: R1, R2, R3, R4)
  Given a brief that carries clip id C0012-02 and two presenter windows, and a fake `runJob` returning worker log lines `env ready after 145.2s` and `inference done after 370.4s`
  When its presenter windows are rendered
  Then `presenter-timing.jsonl` has two lines with the window, audio seconds, estimate, total, bootstrap and inference seconds and the clip id
  And the Content metadata carries `clipId` C0012-02 and the per-window totals
  And a log line that cannot be parsed yields `null` for that field, not a guess
  (observed by `plugins/generations/video-gen/tests/video-gen.test.ts`, `plugins/generations/video-gen/tests/colab-runner.test.ts` and the kk-core schema test)
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

- The timing file is a run artifact beside `video.mp4`, never inside the daily `<date>_*` names, like the other standalone artifacts.
- Parsing is a small pure function over the worker stderr text, tested with the real log format from 0493.
- `ColabJobResult` (`plugins/generations/video-gen/src/colab-runner.ts:60`) gains an optional `workerLog` field on success; the failure path keeps today's bounded error text.
- No behaviour change to the ledger file; this task adds finer records beside it.

### Plan

- [ ] Failing tests: log parser (good, partial, garbage), jsonl append, Content metadata, schema compatibility.
- [ ] Add `clipId` to brief and request; add the schema fields in `@gobing-ai/kk-core`.
- [ ] Return `workerLog` on success; write the timing file after each window.
- [ ] Update README and `docs/04_DESIGN.md` (Content metadata table); `bun run gate`.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Parent feature: D92. Depends on 0530.
- Code: `plugins/generations/video-gen/python/colab_musetalk.py`, `plugins/generations/video-gen/src/colab-runner.ts`, `plugins/generations/video-gen/src/ccu-ledger.ts`, `packages/kk-core` (`videoGenContentSchema`).

### History
