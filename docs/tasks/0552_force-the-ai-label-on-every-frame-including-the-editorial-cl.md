---
schema_version: 1
name: Force the AI生成 label on every frame, including the editorial cloned-voice video
status: todo
template: feature-impl
created_at: 2026-12-13T20:03:59.998Z
updated_at: "2026-12-13T20:04:36.099Z"
ac_altitude: task-local
ac_numbering: task-local
feature_id: D92
priority: P2
estimate_hours: 3

---

## 0552. Force the AI生成 label on every frame, including the editorial cloned-voice video

### Background

D92 requires a visible AI生成 chip for the editorial video narrated with the pilot’s cloned voice. AvatarReel and HybridPipReel already render AiLabel throughout the composition. This task adds a selectable editorial label and verifies continuous disclosure in presenter modes.

**Refine corrections (2026-12-13)**

- The runtime schema does not own portable presentation. Add the new field to the existing brief, style, and format layers and enforce resolved mode at the request boundary.
- Use D92’s visible-disclosure requirement as the acceptance basis. Keep the existing persistent avatar/PiP disclosure outside any window sequence.

### Requirements

- [ ] R1. `presentation` (brief, style preset and format preset merged in `mergePresentation`) accepts `aiLabel: always | off`, default `off` for `editorial` and always-on for `avatar` / `hybrid-pip` (a value of `off` there is refused by name).
- [ ] R2. With `aiLabel: always`, `EditorialReel` draws the existing `AiLabel` chip on every frame inside the safe-zone shell (`aiLabelBox()`); no new label design.
- [ ] R3. Tests render the first and last frame of an editorial (label on), a hybrid-pip and an avatar fixture and assert the chip is present in both.

Out of scope: New disclosure artwork, runtime disabling of presenter disclosure, and channel account or publishing controls.

### Acceptance Criteria

```gherkin
Scenario: AC1 — The AI生成 label can be forced on every frame, including the editorial cloned-voice video (req: R1; R2; R3)
  Given editorial with label always and representative avatar and hybrid-pip clips
  When the first and last frames are decoded
  Then the existing chip is visible in the safe-zone location
  And a resolved off choice for either presenter mode is refused in both brief and direct request validation
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

**Refinement decisions (2026-12-13)**

- The runtime schema does not own portable presentation. Add the new field to the existing brief, style, and format layers and enforce resolved mode at the request boundary.
- Use D92’s visible-disclosure requirement as the acceptance basis. Keep the existing persistent avatar/PiP disclosure outside any window sequence.

### Design

**What and why.** Add `aiLabel: always | off` to the strict presentation override and the resolved optional request presentation. Follow brief → style → format → built-in precedence recorded by `PresentationSources`. Editorial defaults to off; avatar and hybrid-pip always disclose. Reject a winning explicit off value in either presenter mode by name at brief preparation and when parsing a direct explicit request.

**Where and how.** Thread the editorial boolean through `buildEditorialProps` without changing existing prop snapshots for omitted/off. Mount the existing `AiLabel` inside the editorial `SafeZoneFrame` for the entire composition. `AvatarReel` and `HybridPipReel` already mount it outside timed content. Keep it visible during 0549's PiP gaps. Do not add a runtime switch, new label geometry, or a publisher setting. Keep ADR-060, present day editorial/default paths, and existing metadata unchanged. 0554/0555 consume the visible label.

### Plan

- [ ] 1. Write failing brief/request precedence tests and pixel assertions in render-e2e.test.ts and render-avatar-e2e.test.ts (R1–R3).
- [ ] 2. Extend the existing presentation resolution and use the existing chip in the editorial composition (R1, R2).
- [ ] 3. Verify old editorials remain label-free and both presenter modes stay labeled throughout. Update surface docs and run the gate (R3).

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

- 2026-12-13T19:53:15.333Z backlog → todo (system)

