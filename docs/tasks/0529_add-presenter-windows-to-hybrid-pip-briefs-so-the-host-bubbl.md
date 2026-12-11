---
schema_version: 1
name: Add presenter windows to hybrid-pip briefs so the host bubble shows only inside them
status: todo
template: feature-impl
created_at: 2026-12-11T20:03:09.855Z
updated_at: "2026-12-11T22:36:25.719Z"
feature_id: D92

ac_altitude: task-local
ac_numbering: task-local
priority: P2
estimate_hours: 3
---

## 0529. Add presenter windows to hybrid-pip briefs so the host bubble shows only inside them

### Background

Part of D92 (pilot of the 咸话咸说 digital-human short videos). Today a `hybrid-pip` render carries exactly one presenter clip that spans the whole video (`plugins/generations/video-gen/src/props.ts` `requireSingleClip`, `HybridPipReel` draws the bubble on every frame). The measured MuseTalk cost on a Colab T4 is about 183 s + 18.75 s per audio second (0493: 408.9 s for 12 s), so a 45 s video cannot be rendered as one clip inside the unchanged 600 s timeout.

The pilot instead shows the host bubble only in a short opening window and a short closing window. This task is the **composition and schema half**: a standalone brief can name presenter windows, and the PiP composition shows one bubble clip per window. Producing the clips (one MuseTalk job per window, budget guard) is 0530.

**Refine corrections (2026-12-11)**

- Audit (`--depth ready`): every cited anchor holds in the current tree — `resolveStandaloneWindow` (`plugins/generations/video-gen/src/layout.ts:160`), the clip-only probe (`plugins/generations/video-gen/src/brief.ts:430`), `requireSingleClip` (`plugins/generations/video-gen/src/props.ts:146,193`), `resolveWindow` → `sliceHookAudio` (`plugins/generations/video-gen/src/index.ts:136,140`). No claim changed.
- Design gap closed: the bubble's `OffthreadVideo` is `muted` today (`plugins/generations/video-gen/src/remotion/HybridPipReel.tsx`); each per-window `Sequence` must keep `muted`, or the presenter clip's own audio would double the hook track. Added to Design as an anti-pattern.
- Handoffs made explicit: 0530 consumes `assertPresenterWindows` and `presenterClips`; 0532 edits the same `HybridPipReel` afterwards (dependency 0532 → 0529 already set).

### Requirements

- [ ] R1. `VideoBriefSchema` (`plugins/generations/video-gen/src/brief.ts`) and `ExplicitVideoRequestSchema` (`plugins/generations/video-gen/src/request.ts`) accept an optional `presenterWindows: [{ startSec, endSec }, …]` on the **video clock** (t = 0 is the first frame of the rendered video, which is the start of the sliced hook audio, not of the source audio). The schema/resolver refuses by name: windows that are unordered, overlapping, zero or negative length, or given on an `editorial` or `avatar` brief; an unknown key still fails the strict parse.
- [ ] R2. The upper bound (a window must end at or before the rendered video's `durationSec`) is checked in `plugins/generations/video-gen/src/index.ts` right after `resolveWindow()` and before any audio slice, transcription or job, because the video length is known only once the hook window resolves (`resolveStandaloneWindow`, `plugins/generations/video-gen/src/layout.ts:160`). The refusal names `presenterWindows`, the offending window and the video length.
- [ ] R3. `buildHybridPipProps` / `HybridPipReelProps` carry one presenter clip per window with its start and duration, and `HybridPipReel` draws the circular bubble (same `pipBox()` position and border) only inside each window using remotion `Sequence`; between windows the editorial canvas shows alone. The bubble appears and disappears with a hard cut (no fade).
- [ ] R4. A `hybrid-pip` brief with no `presenterWindows` produces the same props and the same frames as today (one full-length clip); the daily request path and `presets/formats/hybrid-pip.yaml` defaults are unchanged.
- [ ] R5. The audio track is untouched: the video length and audio come from the brief and its hook window, not from the presenter windows.

### Acceptance Criteria

```gherkin
Scenario: AC1 — A hybrid-pip brief shows the host bubble only inside its named presenter windows (req: R1, R3, R5)
  Given a standalone hybrid-pip brief with a 45 s audio file, at least one still, a portrait, and presenter windows 0–12 s and 33–45 s
  When the brief is resolved and the reel props are built with one fixture clip per window
  Then the props carry two presenter entries with their start and duration, and the video length equals the audio length
  And rendering the reel shows the circular bubble in frames inside both windows and not in a frame between them
  (observed by `plugins/generations/video-gen/tests/brief.test.ts`, `plugins/generations/video-gen/tests/remotion-props.test.ts` and a frame check in `plugins/generations/video-gen/tests/render-avatar-e2e.test.ts`, which runs under `bun run test:heavy`)

Scenario: AC2 — Invalid presenter windows are refused by name before any render (req: R1, R2)
  Given windows that overlap, run backwards, have zero length, end after the rendered video, or are given on an editorial or avatar brief
  When the brief is resolved or the render starts
  Then it fails naming `presenterWindows` and the offending window, and no ffmpeg slice, transcription or job is spawned
  (observed by `plugins/generations/video-gen/tests/brief.test.ts` and `plugins/generations/video-gen/tests/video-gen.test.ts` with a recording `runProcess`)

Scenario: AC3 — A hybrid-pip brief without windows is unchanged (req: R4)
  Given an existing hybrid-pip brief and request fixture with no `presenterWindows`
  When props are built and the reel is rendered
  Then the props equal the pre-change snapshot and the bubble is visible on every frame
  (observed by `plugins/generations/video-gen/tests/remotion-props.test.ts`)
```

### Q&A

- **Window clock (review 2026-12-11, closed).** Windows are seconds on the rendered video (t = 0 = first frame = start of `hookPath`), not on the source audio. Reason: a brief `clip` offset would otherwise be applied twice, and the operator reasons about what the viewer sees.
- **Where the bounds check runs (closed).** Order/overlap/length in the schema; the upper bound in `index.ts` after `resolveWindow()`, because `resolveVideoBrief` only probes the audio when `clip` is set (`plugins/generations/video-gen/src/brief.ts:430`) and does not know the clamped video length.
- **Bubble transition (closed).** Hard cut, no fade. A fade is cosmetic and can be added after the pilot if QA flags it.
- **Brief needs a still (closed).** `hybrid-pip` still refuses a brief without images; fixtures carry at least one still.

### Design

- Top-level brief key (not under `presentation`): `presenterWindows: [{ startSec, endSec }]` (camelCase like `durationTargetSec`); the resolved request keeps seconds on the video clock (t = 0 = start of the sliced hook audio `artifacts.hookPath`).
- Frozen names: brief/request key `presenterWindows`; schema `PresenterWindowSchema = z.strictObject({ startSec: z.number().nonnegative(), endSec: z.number().positive() })`; pure `assertPresenterWindows(windows: readonly PresenterWindow[], videoDurationSec: number): void` in `plugins/generations/video-gen/src/layout.ts` beside `resolveStandaloneWindow`; props field `HybridPipReelProps.presenterClips: { clip: string; startSec: number; durationSec: number }[]` replacing `presenterClip: string`.
- Validation split: order / overlap / `endSec > startSec` / wrong format in the schema + `resolveVideoBrief` (format is known there); the upper bound in `index.ts` immediately after `resolveWindow()` (`index.ts:136`) and **before** `sliceHookAudio` (`index.ts:140`), using `window.durationSec`.
- `buildHybridPipProps` builds one entry per window (a legacy no-window brief → one entry `{ clip, startSec: 0, durationSec: window.durationSec }`); `requireSingleClip` stays for `avatar`.
- `HybridPipReel` maps entries to `<Sequence from={Math.round(startSec*fps)} durationInFrames={Math.round(durationSec*fps)}>` around the existing bubble markup; `pipBox()`, the border, `AiLabel` and `muted` do not change. A clip slightly shorter than its window holds its last frame (`OffthreadVideo` default); no padding logic.
- **Anti-patterns:** do not cut or edit the audio track; do not interpret windows on the source-audio clock; do not drop `muted` from the bubble video; do not add a fade (closed in Q&A); do not change `presets/formats/hybrid-pip.yaml` or the daily request path.
- Handoff: 0530 submits one job per validated window and supplies the clip names; 0532 later threads `aiLabel` through the same reel; 0531 reads the window list for timing records.
- Surface: `docs/04_DESIGN.md` brief key table and the plugin README brief section in the same commit (T3).

### Plan

- [ ] Add failing tests: valid windows, overlap, backwards, zero length, out of range (in `index.ts`, nothing spawned), wrong format, unknown key.
- [ ] Extend `VideoBriefSchema` and `ExplicitVideoRequestSchema`; thread the value through `resolveVideoBrief`.
- [ ] Add `assertPresenterWindows` and call it in `index.ts` after `resolveWindow()`.
- [ ] Change `HybridPipReelProps` and `buildHybridPipProps` to `presenterClips`; keep a one-entry default.
- [ ] Update `HybridPipReel` to draw one `Sequence` per entry; add the frame check in the heavy e2e test.
- [ ] Update `docs/04_DESIGN.md` and the plugin README; `bun run gate` and `bun run test:heavy`.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Parent feature: D92 (child of D9). Related: 0452 (hybrid-pip/avatar), 0455 (brief resolution), 0530 (one job per window).
- Code: `plugins/generations/video-gen/src/brief.ts`, `plugins/generations/video-gen/src/request.ts`, `plugins/generations/video-gen/src/props.ts`, `plugins/generations/video-gen/src/remotion/HybridPipReel.tsx`.

### History

- 2026-12-11T22:36:25.719Z backlog → todo (system)

