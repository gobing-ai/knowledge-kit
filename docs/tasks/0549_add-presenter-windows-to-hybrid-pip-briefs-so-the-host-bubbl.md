---
schema_version: 1
name: Add presenter windows to hybrid-pip briefs so the host bubble shows only inside them
status: todo
template: feature-impl
created_at: 2026-12-13T20:03:59.993Z
updated_at: "2026-12-13T20:04:20.588Z"
ac_altitude: task-local
ac_numbering: task-local
feature_id: D92
priority: P2
estimate_hours: 4

---

## 0549. Add presenter windows to hybrid-pip briefs so the host bubble shows only inside them

### Background

Part of D92 (pilot of the 咸话咸说 digital-human short videos). Today a `hybrid-pip` render carries exactly one presenter clip that spans the whole video (`plugins/generations/video-gen/src/props.ts` `requireSingleClip`, `HybridPipReel` draws the bubble on every frame). The measured MuseTalk cost on a Colab T4 is about 183 s + 18.75 s per audio second (0493: 408.9 s for 12 s), so a 45 s video cannot be rendered as one clip inside the unchanged 600 s timeout.

The pilot instead shows the host bubble only in a short opening window and a short closing window. This task is the **composition and schema half**: a standalone brief can name presenter windows, and the PiP composition shows one bubble clip per window. Producing the clips (one MuseTalk job per window, budget guard) is 0550.

**Refine corrections (2026-12-13)**

- The old plan required equality for every prop while replacing its only presenter field. Keep the legacy single-clip prop and add a separate segmented prop branch so existing callers and fixtures keep their shape.
- Window bounds and rounding are now pinned to the final standalone clip and frame grid, including nonzero clip starts and sub-frame input.
- A windowed brief cannot run before 0550 supplies its presenter clips. Keep the interim execution path fail-closed.

### Requirements

- [ ] R1. `VideoBriefSchema` (`plugins/generations/video-gen/src/brief.ts`) and `ExplicitVideoRequestSchema` (`plugins/generations/video-gen/src/request.ts`) accept an optional `presenterWindows: [{ startSec, endSec }, …]`. Windows must be ordered, non-overlapping, positive-length and inside the video; the key is refused for `editorial` and `avatar` by name. The segmented pilot supports MuseTalk on T4. Reject windows that collapse after frame rounding, and keep strict unknown-key rejection.
- [ ] R2. `buildHybridPipProps` / `HybridPipReelProps` carry one presenter clip per window with its start and duration, and `HybridPipReel` draws the circular bubble (same `pipBox()` position and border) only inside each window using remotion `Sequence`; between windows the editorial canvas shows alone.
- [ ] R3. A `hybrid-pip` brief with no `presenterWindows` keeps the existing single-clip props and visual behavior (one full-length clip); the daily request path and `presets/formats/hybrid-pip.yaml` defaults are unchanged.
- [ ] R4. The audio track is untouched: the video length and audio come from the brief, not from the windows.

Out of scope: running MuseTalk per window and the budget guard (0550); the `AI生成` label and CTA (0552, 0553).

### Acceptance Criteria

```gherkin
Scenario: AC1 — A hybrid-pip brief shows the host bubble only inside its named presenter windows (req: R1; R2; R4)
  Given a 45 s standalone hybrid-pip clip and presenter windows [0,12) and [33,45)
  When the composition receives two offline presenter fixtures
  Then a decoded frame in each window contains the bubble and a frame in the gap does not
  And the output carries the full main audio and the 45 s duration

Scenario: AC2 — Invalid presenter windows are refused by name before any render (req: R1)
  Given an empty, overlapping, unsorted, out-of-range, sub-frame, or unsupported mode/GPU presenter window request
  When the relevant brief and direct executor boundaries validate it
  Then the diagnostic identifies presenterWindows and the offending index or mode before any transcode or GPU submission

Scenario: AC3 — A hybrid-pip brief without windows is unchanged (req: R3)
  Given an existing standalone or daily hybrid-pip input without presenterWindows
  When the legacy render path builds props
  Then it still provides the original single presenter clip and full-length bubble
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

**Refinement decisions (2026-12-13)**

- The old plan required equality for every prop while replacing its only presenter field. Keep the legacy single-clip prop and add a separate segmented prop branch so existing callers and fixtures keep their shape.
- Window bounds and rounding are now pinned to the final standalone clip and frame grid, including nonzero clip starts and sub-frame input.
- A windowed brief cannot run before 0550 supplies its presenter clips. Keep the interim execution path fail-closed.

### Design

**What and why.** Add optional `presenterWindows: [{startSec,endSec}, …]` to the strict standalone brief and explicit request. The window clock starts at the first video frame, after any source `clip.startSec` offset. Carry the validated list in the explicit `RenderInput`. Permit it only for `hybrid-pip` over MuseTalk on T4, the pilot estimate baseline. Direct requests that omit GPU use the existing MuseTalk T4 default. The resolved clip length remains the audio/video duration.

**Where and how.** Use `brief.ts` to forward the field and the shared `request.ts` parser for shape and mode validation. Use the existing standalone window resolver in `layout.ts` to check position against actual audio/clip bounds as early as possible in prepare and again in the executor before transcoding or provider calls. Require a nonempty ordered list, finite nonnegative starts, positive lengths, no overlap, and `endSec` within the clip. Use half-open windows. Round start and end separately at `VIDEO.fps`; each needs at least one frame. Touching windows are valid. Diagnostic uses a one-based window position.

Keep the legacy `HybridPipReelProps.presenterClip` branch and add an alternative `presenterClips` list of `{clip,startFrame,endFrame}`. `buildHybridPipProps` accepts the validated windows and staged clips in matching order and rejects mismatched counts. The reel wraps the existing muted bubble in a `Sequence` with `durationInFrames = endFrame - startFrame`. Keep captions, main audio, geometry, safe zones, and the persistent `AiLabel` outside this sequence. The avatar composition retains its single clip.

**Handoff.** 0550 consumes the same validated windows before any work and supplies one staged clip per entry. Until 0550 lands, the normal executor refuses windowed requests before provider submission. Do not silently stretch, loop, or re-use a full-length presenter in windowed mode. Daily requests and briefs without windows retain the existing path. ADR-060/061 and D92 R1 own the contracts.

### Plan

- [ ] 1. Write failing brief/request/props cases and an offline render fixture with distinguishable video colors. Include a nonzero source-clip offset and a touching boundary (R1–R4).
- [ ] 2. Thread the field through brief, parser, and explicit RenderInput; implement clip-relative bounds and frame validation with the existing timeline helpers (R1).
- [ ] 3. Implement the segmented props and Remotion sequence plus legacy default. Keep the temporary executor refusal until 0550 (R2–R4).
- [ ] 4. Verify decoded first/between/last relevant frames and main audio duration using render-avatar-e2e.test.ts. Update the README and docs/04_DESIGN.md in the same implementation change and run the project gate.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Parent feature: D92 (child of D9). Related: 0452 (hybrid-pip/avatar), 0455 (brief resolution), 0550 (one job per window).
- Code: `plugins/generations/video-gen/src/brief.ts`, `plugins/generations/video-gen/src/request.ts`, `plugins/generations/video-gen/src/props.ts`, `plugins/generations/video-gen/src/remotion/HybridPipReel.tsx`.

### History

- 2026-12-13T19:53:04.199Z backlog → todo (system)

