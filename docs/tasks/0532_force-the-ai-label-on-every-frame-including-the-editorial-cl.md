---
schema_version: 1
name: Force the AI生成 label on every frame, including the editorial cloned-voice video
status: todo
template: feature-impl
created_at: 2026-12-11T20:03:20.624Z
updated_at: "2026-12-11T22:36:27.016Z"
feature_id: D92

ac_altitude: task-local
ac_numbering: task-local
priority: P2
dependencies: ["0529"]
estimate_hours: 2
---

## 0532. Force the AI生成 label on every frame, including the editorial cloned-voice video

### Background

The `AI生成` chip is already drawn on every `avatar` and `hybrid-pip` frame (`plugins/generations/video-gen/src/remotion/AiLabel.tsx`, used by `AvatarReel` and `HybridPipReel`). The pilot also publishes an `editorial` (waveform) video narrated by the operator's voice clone, and the 《人工智能生成合成内容标识办法》 expects visible labelling of synthetic audio too; the editorial reel has no label option today. This task adds the option and pins the always-on behaviour of the other two modes with first/last-frame tests.

**Refine corrections (2026-12-11)**

- Schema shape made exact: the brief override schema has every key optional (`plugins/generations/video-gen/src/brief.ts:51`), but the request `VideoPresentationSchema` makes `captionStyle` required (`plugins/generations/video-gen/src/request.ts:82`). Resolution: `aiLabel` is `.optional()` in both strict schemas and in the preset schemas (`VideoFormatPresetSchema` / `VideoStylePresetSchema` reuse the override schema, `brief.ts:80,87`). `mergePresentation` writes the **resolved** value: `always` for avatar / hybrid-pip regardless of layers, else the layered value, else `off`.
- Prop path made exact: `buildHybridPipProps` reuses the editorial prop builder (`plugins/generations/video-gen/src/props.ts:168-193`), so a resolved `aiLabel` reaches `HybridPipReelProps` and then `<EditorialReel {...props}/>` (`HybridPipReel.tsx:17`). The reel overrides it with `aiLabel={false}`.

### Requirements

- [ ] R1. `presentation` accepts `aiLabel: always | off` in **both** strict schemas — the brief override (`VideoPresentationOverrideSchema`, `plugins/generations/video-gen/src/brief.ts:51`) and the request (`VideoPresentationSchema`, `plugins/generations/video-gen/src/request.ts:82`) — and in style/format presets, merged by `mergePresentation` with the existing brief > style > format > builtin order and recorded in `PresentationSources`. Default `off` for `editorial`; always-on for `avatar` / `hybrid-pip` (a value of `off` there is refused by name).
- [ ] R2. With `aiLabel: always`, `EditorialReel` draws the existing `AiLabel` chip on every frame inside the safe-zone shell (`aiLabelBox()`); no new label design.
- [ ] R3. `HybridPipReel` renders `<EditorialReel {...props}/>` and then its own `<AiLabel/>` (`plugins/generations/video-gen/src/remotion/HybridPipReel.tsx:17,39`), so it must pass `aiLabel: false` to the inner reel: a PiP frame shows **exactly one** chip.
- [ ] R4. Tests render the first and last frame of an editorial (label on), a hybrid-pip and an avatar fixture and assert exactly one chip in each.

### Acceptance Criteria

```gherkin
Scenario: AC1 — The AI生成 label can be forced on every frame, including the editorial cloned-voice video (req: R1, R2, R4)
  Given a brief in editorial, hybrid-pip or avatar format with the label option on
  When the video is rendered
  Then the AI生成 label is present in the first frame and in the last frame
  And the label stays inside the safe-zone shell
  And `aiLabel: off` on an avatar or hybrid-pip brief is refused by name
  And an editorial brief without the key renders with no label, as today
  (observed by `plugins/generations/video-gen/tests/brief.test.ts` and `plugins/generations/video-gen/tests/render-e2e.test.ts`, which runs under `bun run test:heavy`)

Scenario: AC2 — The PiP reel shows exactly one label (req: R3, R4)
  Given a hybrid-pip render
  When its first and last frames are inspected
  Then exactly one AI生成 chip is present, not two stacked chips
  (observed by `plugins/generations/video-gen/tests/remotion-props.test.ts` asserting the inner reel's `aiLabel` is false, and the heavy frame check in `plugins/generations/video-gen/tests/render-avatar-e2e.test.ts`)
```

### Q&A

- **Double label (review 2026-12-11, closed).** `HybridPipReel` keeps its own chip and passes `aiLabel: false` into the inner `EditorialReel`; the PiP layout owns its label, as `AvatarReel` does.
- **Both schemas (closed).** The key goes into the brief override schema and the strict request `VideoPresentationSchema`; adding it to one only fails the strict parse of the other.
- **Heavy tests (closed).** The frame checks live in the heavy suite, so `bun run test:heavy` is part of this task's gate.

### Design

- Frozen names: presentation key `aiLabel: 'always' | 'off'` (optional in `VideoPresentationOverrideSchema`, `VideoPresentationSchema` and both preset schemas); `PresentationSources.aiLabel: 'brief' | 'style' | 'format' | 'builtin' | 'mode'` (`mode` = forced by avatar / hybrid-pip); `EditorialReelProps.aiLabel: boolean` built in `buildEditorialProps` as `presentation?.aiLabel === 'always'`.
- Merge: extend `resolvePresentationField` (`plugins/generations/video-gen/src/brief.ts:230`) to the new key; in `mergePresentation` (`brief.ts:248`) refuse a resolved `off` for avatar / hybrid-pip by name, then force `always` with source `mode`.
- Reuse `AiLabel` unchanged; `EditorialReel` mounts it behind the prop. `HybridPipReel` renders `<EditorialReel {...props} aiLabel={false} />` and keeps its own `<AiLabel/>`; `AvatarReel` is unchanged.
- Default `off` keeps every existing editorial output (daily included) unchanged; the daily request has no presentation, so `aiLabel` resolves false there.
- **Anti-patterns:** no new label design; no second label in PiP; do not make `aiLabel` required in the request schema (breaks existing standalone requests); do not touch the daily path.
- Dependencies: runs after 0529 (same reel file); leaves the key for 0533's `salty-pilot` preset.
- Surface: `docs/04_DESIGN.md` presentation key table.

### Plan

- [ ] Failing tests for both schemas, the merge and sources, the avatar/PiP `off` refusal, the inner-reel `aiLabel: false`, and the first/last-frame assertions.
- [ ] Add the key to both schemas and the merge rule; thread to `EditorialReelProps`.
- [ ] Mount `AiLabel` in `EditorialReel` behind the prop; force `false` in `HybridPipReel`; update docs.
- [ ] `bun run gate` and `bun run test:heavy`.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Parent feature: D92. Related: 0452 R6 (always-on label). Rule basis: 《人工智能生成合成内容标识办法》 (analysis Page, platform-rules section). Serialize after 0529 (both edit `brief.ts` / `request.ts`).
- Code: `plugins/generations/video-gen/src/remotion/AiLabel.tsx`, `plugins/generations/video-gen/src/remotion/EditorialReel.tsx`, `plugins/generations/video-gen/src/remotion/HybridPipReel.tsx:17,39`, `plugins/generations/video-gen/src/brief.ts:51,108,248`, `plugins/generations/video-gen/src/request.ts:82`.

### History

- 2026-12-11T22:36:27.016Z backlog → todo (system)

