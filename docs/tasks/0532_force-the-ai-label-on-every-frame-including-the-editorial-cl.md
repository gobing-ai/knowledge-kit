---
schema_version: 1
name: Force the AI生成 label on every frame, including the editorial cloned-voice video
status: backlog
template: feature-impl
created_at: 2026-12-11T20:03:20.624Z
updated_at: "2026-12-11T20:05:12.734Z"
feature_id: D92

ac_altitude: task-local
ac_numbering: task-local
priority: P2
---

## 0532. Force the AI生成 label on every frame, including the editorial cloned-voice video

### Background

The `AI生成` chip is already drawn on every `avatar` and `hybrid-pip` frame (`plugins/generations/video-gen/src/remotion/AiLabel.tsx`, used by `AvatarReel` and `HybridPipReel`). The pilot also publishes an `editorial` (waveform) video narrated by the operator's voice clone, and the 《人工智能生成合成内容标识办法》 expects visible labelling of synthetic audio too; the editorial reel has no label option today. This task adds the option and pins the always-on behaviour of the other two modes with first/last-frame tests.

### Requirements

- [ ] R1. `presentation` (brief, style preset, format preset and runtime merge in `mergePresentation`) accepts `aiLabel: always | off`, default `off` for `editorial` and always-on for `avatar` / `hybrid-pip` (a value of `off` there is refused by name).
- [ ] R2. With `aiLabel: always`, `EditorialReel` draws the existing `AiLabel` chip on every frame inside the safe-zone shell (`aiLabelBox()`); no new label design.
- [ ] R3. Tests render the first and last frame of an editorial (label on), a hybrid-pip and an avatar fixture and assert the chip is present in both.

### Acceptance Criteria

```gherkin
Scenario: AC1 — The AI生成 label can be forced on every frame, including the editorial cloned-voice video (req: R1, R2, R3)
  Given a brief in editorial, hybrid-pip or avatar format with the label option on
  When the video is rendered
  Then the AI生成 label is present in the first frame and in the last frame
  And the label stays inside the safe-zone shell
  And `aiLabel: off` on an avatar or hybrid-pip brief is refused by name
  (observed by `plugins/generations/video-gen/tests/brief.test.ts` and `plugins/generations/video-gen/tests/render-e2e.test.ts`)
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

- Reuse `AiLabel` unchanged; the editorial reel mounts it behind a prop (`aiLabel: boolean`) built from the resolved presentation.
- Default `off` keeps every existing editorial output (daily included) byte-compatible; only the pilot brief template turns it on.
- Surface: `docs/04_DESIGN.md` presentation key table.

### Plan

- [ ] Failing tests for the schema, the merge and the first/last-frame assertions.
- [ ] Add the key and the merge rule; thread to `EditorialReelProps`.
- [ ] Mount `AiLabel` in `EditorialReel` behind the prop; update docs; `bun run gate`.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Parent feature: D92. Related: 0452 R6 (always-on label). Rule basis: 《人工智能生成合成内容标识办法》 (analysis Page, platform-rules section).
- Code: `plugins/generations/video-gen/src/remotion/AiLabel.tsx`, `plugins/generations/video-gen/src/remotion/EditorialReel.tsx`, `plugins/generations/video-gen/src/brief.ts`.

### History
