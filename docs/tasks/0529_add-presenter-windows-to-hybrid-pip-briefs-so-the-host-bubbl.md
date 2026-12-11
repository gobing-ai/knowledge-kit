---
schema_version: 1
name: Add presenter windows to hybrid-pip briefs so the host bubble shows only inside them
status: backlog
template: feature-impl
created_at: 2026-12-11T20:03:09.855Z
updated_at: "2026-12-11T20:05:00.020Z"
feature_id: D92

ac_altitude: task-local
ac_numbering: task-local
priority: P2
---

## 0529. Add presenter windows to hybrid-pip briefs so the host bubble shows only inside them

### Background

Part of D92 (pilot of the 咸话咸说 digital-human short videos). Today a `hybrid-pip` render carries exactly one presenter clip that spans the whole video (`plugins/generations/video-gen/src/props.ts` `requireSingleClip`, `HybridPipReel` draws the bubble on every frame). The measured MuseTalk cost on a Colab T4 is about 183 s + 18.75 s per audio second (0493: 408.9 s for 12 s), so a 45 s video cannot be rendered as one clip inside the unchanged 600 s timeout.

The pilot instead shows the host bubble only in a short opening window and a short closing window. This task is the **composition and schema half**: a standalone brief can name presenter windows, and the PiP composition shows one bubble clip per window. Producing the clips (one MuseTalk job per window, budget guard) is 0530.

### Requirements

- [ ] R1. `VideoBriefSchema` (`plugins/generations/video-gen/src/brief.ts`) and `ExplicitVideoRequestSchema` (`plugins/generations/video-gen/src/request.ts`) accept an optional `presenterWindows: [{ startSec, endSec }, …]`. Windows must be ordered, non-overlapping, positive-length and inside the video; the key is refused for `editorial` and `avatar` by name; an unknown key still fails the strict parse.
- [ ] R2. `buildHybridPipProps` / `HybridPipReelProps` carry one presenter clip per window with its start and duration, and `HybridPipReel` draws the circular bubble (same `pipBox()` position and border) only inside each window using remotion `Sequence`; between windows the editorial canvas shows alone.
- [ ] R3. A `hybrid-pip` brief with no `presenterWindows` produces the same props and the same frames as today (one full-length clip); the daily request path and `presets/formats/hybrid-pip.yaml` defaults are unchanged.
- [ ] R4. The audio track is untouched: the video length and audio come from the brief, not from the windows.

Out of scope: running MuseTalk per window and the budget guard (0530); the `AI生成` label and CTA (0532, 0533).

### Acceptance Criteria

```gherkin
Scenario: AC1 — A hybrid-pip brief shows the host bubble only inside its named presenter windows (req: R1, R2, R4)
  Given a standalone hybrid-pip brief with a 45 s audio file, a portrait, and presenter windows 0–12 s and 33–45 s
  When the brief is resolved and the reel props are built with one fixture clip per window
  Then the props carry two presenter entries with their start and duration, and the video length equals the audio length
  And rendering the reel shows the circular bubble in frames inside both windows and not in a frame between them
  (observed by `plugins/generations/video-gen/tests/brief.test.ts`, `plugins/generations/video-gen/tests/remotion-props.test.ts` and a frame check in `plugins/generations/video-gen/tests/render-avatar-e2e.test.ts`)

Scenario: AC2 — Invalid presenter windows are refused by name before any render (req: R1)
  Given windows that overlap, run backwards, fall outside the video, or are given on an editorial or avatar brief
  When the brief is resolved
  Then resolution fails naming `presenterWindows` and the offending window, and nothing is spawned
  (observed by `plugins/generations/video-gen/tests/brief.test.ts`)

Scenario: AC3 — A hybrid-pip brief without windows is unchanged (req: R3)
  Given an existing hybrid-pip brief and request fixture with no `presenterWindows`
  When props are built and the reel is rendered
  Then the props equal the pre-change snapshot and the bubble is visible on every frame
  (observed by `plugins/generations/video-gen/tests/remotion-props.test.ts`)
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

- Brief key `presenterWindows` (camelCase like `durationTargetSec`); the resolved request keeps seconds relative to the video start, the same clock as the audio.
- `HybridPipReelProps.presenterClip: string` becomes `presenterClips: { clip: string; startSec: number; durationSec: number }[]` (length 1 and `startSec` 0 for the legacy single clip), so one code path serves both; `requireSingleClip` stays for `avatar`.
- `HybridPipReel` maps the entries to `<Sequence from={round(startSec*fps)} durationInFrames={round(durationSec*fps)}>` around the existing bubble markup; the markup, `pipBox()` and `AiLabel` do not change.
- Invariant: a window is a time range on the final video, not an audio edit. The audio file is never cut here.
- Surface change: `docs/04_DESIGN.md` brief key table and the plugin README brief section in the same commit (T3).

### Plan

- [ ] Add failing schema tests: valid windows, overlap, backwards, out of range, wrong format, unknown key.
- [ ] Extend `VideoBriefSchema` and `ExplicitVideoRequestSchema`; thread the value through `resolveVideoBrief`.
- [ ] Change `HybridPipReelProps` and `buildHybridPipProps` to `presenterClips`; keep a one-entry default.
- [ ] Update `HybridPipReel` to draw one `Sequence` per entry; add the frame check in the e2e test.
- [ ] Update `docs/04_DESIGN.md` and the plugin README; `bun run gate`.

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
