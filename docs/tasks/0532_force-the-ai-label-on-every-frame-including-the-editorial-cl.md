---
schema_version: 1
name: Force the AI生成 label on every frame, including the editorial cloned-voice video
status: done
template: feature-impl
created_at: 2026-12-11T20:03:20.624Z
updated_at: "2026-12-12T01:45:09.346Z"
feature_id: D92

ac_altitude: task-local
ac_numbering: task-local
priority: P2
dependencies: ["0529"]
estimate_hours: 2
done_forced: "false"
done_reason: unforced close
---

## 0532. Force the AI生成 label on every frame, including the editorial cloned-voice video

### Background

The `AI生成` chip is already drawn on every `avatar` and `hybrid-pip` frame (`plugins/generations/video-gen/src/remotion/AiLabel.tsx`, used by `AvatarReel` and `HybridPipReel`). The pilot also publishes an `editorial` (waveform) video narrated by the operator's voice clone, and the 《人工智能生成合成内容标识办法》 expects visible labelling of synthetic audio too; the editorial reel has no label option today. This task adds the option and pins the always-on behaviour of the other two modes with first/last-frame tests.

**Refine corrections (2026-12-11)**

- Schema shape made exact: the brief override schema has every key optional (`plugins/generations/video-gen/src/brief.ts:51`), but the request `VideoPresentationSchema` makes `captionStyle` required (`plugins/generations/video-gen/src/request.ts:82`). Resolution: `aiLabel` is `.optional()` in both strict schemas and in the preset schemas (`VideoFormatPresetSchema` / `VideoStylePresetSchema` reuse the override schema, `brief.ts:80,87`). `mergePresentation` writes the **resolved** value: `always` for avatar / hybrid-pip regardless of layers, else the layered value, else `off`.
- Prop path made exact: `buildHybridPipProps` reuses the editorial prop builder (`plugins/generations/video-gen/src/props.ts:168-193`), so a resolved `aiLabel` reaches `HybridPipReelProps` and then `<EditorialReel {...props}/>` (`HybridPipReel.tsx:17`). The reel overrides it with `aiLabel={false}`.

### Requirements

- [x] R1. `presentation` accepts `aiLabel: always | off` in **both** strict schemas — the brief override (`VideoPresentationOverrideSchema`, `plugins/generations/video-gen/src/brief.ts:51`) and the request (`VideoPresentationSchema`, `plugins/generations/video-gen/src/request.ts:82`) — and in style/format presets, merged by `mergePresentation` with the existing brief > style > format > builtin order and recorded in `PresentationSources`. Default `off` for `editorial`; always-on for `avatar` / `hybrid-pip` (a value of `off` there is refused by name).
- [x] R2. With `aiLabel: always`, `EditorialReel` draws the existing `AiLabel` chip on every frame inside the safe-zone shell (`aiLabelBox()`); no new label design.
- [x] R3. `HybridPipReel` renders `<EditorialReel {...props}/>` and then its own `<AiLabel/>` (`plugins/generations/video-gen/src/remotion/HybridPipReel.tsx:17,39`), so it must pass `aiLabel: false` to the inner reel: a PiP frame shows **exactly one** chip.
- [x] R4. Tests render the first and last frame of an editorial (label on), a hybrid-pip and an avatar fixture and assert exactly one chip in each.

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

**Change map (0532, video-gen plugin).** The disclosure chip becomes a resolved presentation field; the avatar/PiP behaviour is unchanged and now proven frame-by-frame.

- `src/request.ts:96` — `VideoPresentationSchema.aiLabel: 'always' | 'off'` **optional** (a pre-0532 standalone request still parses; `.optional()` is what keeps that true).
- `src/brief.ts:57` — the same key on `VideoPresentationOverrideSchema`, which the brief, both preset schemas and the merge all share, so a format or style preset may declare it with no extra schema.
- `src/brief.ts:237` — `resolvePresentationField` accepts the key, so it resolves through the documented brief → style → format order.
- `src/brief.ts:266-289` — `mergePresentation(layers, visualMode)` now takes the mode: on `avatar`/`hybrid-pip` a resolved `off` fails by name (`presentation.aiLabel "off" cannot hide the AI生成 label on visualMode "<mode>"`), otherwise the value is forced to `always` with `sources.aiLabel = 'mode'`; an editorial reel keeps the layered value and falls through to `off`/`builtin`, so every existing editorial render is byte-identical.
- `src/props.ts:43` + `:94` — `EditorialReelProps.aiLabel: boolean` built as `presentation?.aiLabel === 'always'`.
- `src/remotion/EditorialReel.tsx:110` — mounts the existing `AiLabel` behind that flag, **last** in the tree so the chip sits above the CTA tail.
- `src/remotion/HybridPipReel.tsx:19` — `aiLabel={false}` on the inner canvas: the reel keeps its own `<AiLabel/>` and the frame shows exactly one chip.
- `src/remotion/Root.tsx:19` — the Studio default props carry `aiLabel: false`.

**Tests.** `tests/remotion-markup.test.ts` renders the three shells to static markup under a stubbed `remotion` module and counts `AI生成` occurrences (editorial labelled = 1, editorial unlabelled = 0, PiP = 1, avatar = 1 — with a brand chip present the count stays 1). Removing the PiP `aiLabel={false}` makes it report 2, so the rule is enforced, not observed. Why markup: two identical chips at the same coordinates differ by ~10 grey levels after H.264, so a pixel check cannot count them — the heavy render (`tests/render-avatar-e2e.test.ts:318`) proves instead that a chip is present on the **first and last frame** of editorial, PiP and avatar, and absent in the `off` control. `tests/brief.test.ts:435` covers the merge, the source layers and the presenter-mode refusal; `tests/remotion-props.test.ts:210` and `tests/video-gen.test.ts` cover the prop plumbing end to end.

**Surface (T3)** — README presentation section + `HybridPipReel` row, `docs/design/reusable-video-generation.md` (style presets) and `docs/04_DESIGN.md` §video-prepare.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `plugins/generations/video-gen/src/request.ts:96` (`VideoPresentationSchema.aiLabel`, optional so a pre-0532 request still parses); `plugins/generations/video-gen/src/brief.ts:57` (shared `VideoPresentationOverrideSchema`, hence both preset schemas); `:237` (resolver key) and `:266-289` (`mergePresentation(layers, visualMode)`); `plugins/generations/video-gen/src/brief.ts:118` (`PresentationSources.aiLabel`, incl. `mode`). Observed: `plugins/generations/video-gen/tests/brief.test.ts:435` — default `off`/`builtin`, brief > style > format precedence, forced `always`/`mode` on hybrid-pip, and `presentation.aiLabel "off" cannot hide the AI生成 label on visualMode "hybrid-pip"`. |
| R2 | MET | `plugins/generations/video-gen/src/props.ts:43` (`EditorialReelProps.aiLabel`) + `:94` (`presentation?.aiLabel === 'always'`); `plugins/generations/video-gen/src/remotion/EditorialReel.tsx:110` mounts the existing `AiLabel` (unchanged geometry: `aiLabelBox()` is inside the safe area, `plugins/generations/video-gen/src/layout.ts:103`). Observed: `plugins/generations/video-gen/tests/remotion-markup.test.ts:79` (1 chip labelled, 0 unlabelled) and `plugins/generations/video-gen/tests/render-avatar-e2e.test.ts:318` (chip present on the first and last frame, absent in the `off` control). |
| R3 | MET | `plugins/generations/video-gen/src/remotion/HybridPipReel.tsx:19` renders the canvas with `aiLabel={false}` and keeps its own `<AiLabel/>` at `:29`. Observed: `plugins/generations/video-gen/tests/remotion-markup.test.ts:79` counts `AI生成` in the rendered markup — 1 for hybrid-pip; removing that prop makes the same test report 2 (verified by reverting the prop locally), so the assertion is failure-sensitive. |
| R4 | MET | `plugins/generations/video-gen/tests/render-avatar-e2e.test.ts:318` renders editorial (label on), hybrid-pip and avatar fixtures and samples `aiLabelBox()` on the first frame (t=0) and the last (t = duration − 1/fps), asserting a one-alpha-draw border brightness in all three, plus a no-chip control for `aiLabel: off`. Runs under `bun run test:heavy` (registered in `scripts/test-suites.ts`). |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | test | `plugins/generations/video-gen/tests/render-avatar-e2e.test.ts:318` (three modes, first + last frame, chip inside `aiLabelBox()`, no-chip control), `plugins/generations/video-gen/tests/brief.test.ts:435` (presenter-mode `off` refused by name; editorial without the key stays unlabelled; merge sources), `plugins/generations/video-gen/tests/video-gen.test.ts` (a standalone brief asking for the label hands `aiLabel: true` to the renderer) |
| AC2 | MET | test | `plugins/generations/video-gen/tests/remotion-markup.test.ts:79` (hybrid-pip markup contains exactly one `AI生成`; 2 without the inner-reel override), `plugins/generations/video-gen/tests/remotion-props.test.ts:210` (PiP props carry the flag the reel then disables for the canvas), `plugins/generations/video-gen/tests/render-avatar-e2e.test.ts:318` (single-draw border signature on the PiP first/last frames) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

- Parent feature: D92. Related: 0452 R6 (always-on label). Rule basis: 《人工智能生成合成内容标识办法》 (analysis Page, platform-rules section). Serialize after 0529 (both edit `brief.ts` / `request.ts`).
- Code: `plugins/generations/video-gen/src/remotion/AiLabel.tsx`, `plugins/generations/video-gen/src/remotion/EditorialReel.tsx`, `plugins/generations/video-gen/src/remotion/HybridPipReel.tsx:17,39`, `plugins/generations/video-gen/src/brief.ts:51,108,248`, `plugins/generations/video-gen/src/request.ts:82`.

### History

- 2026-12-11T22:36:27.016Z backlog → todo (system)
- 2026-12-12T01:43:02.293Z todo → wip (system)
- 2026-12-12T01:45:07.253Z wip → testing (system)
- 2026-12-12T01:45:09.339Z testing → done (system)

