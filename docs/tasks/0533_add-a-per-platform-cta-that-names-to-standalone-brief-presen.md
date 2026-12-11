---
schema_version: 1
name: Add a per-platform CTA that names 咸话咸说 to standalone brief presentation
status: backlog
template: feature-impl
created_at: 2026-12-11T20:03:21.380Z
updated_at: "2026-12-11T20:05:16.989Z"
feature_id: D92

ac_altitude: task-local
ac_numbering: task-local
priority: P2
---

## 0533. Add a per-platform CTA that names 咸话咸说 to standalone brief presentation

### Background

The standalone brief already lets `presentation.cta` override the outro copy (`plugins/generations/video-gen/src/props.ts` `PODCAST_CTA`), but the built-in default is `完整节目见播客 · 搜索「AI 日报」`, written for the daily path. The show is now published as 「咸话咸说」, and each pilot platform needs different wording (视频号, 小红书, B站, YouTube Shorts). Without a first-class per-platform CTA the operator would hand-edit one brief per platform.

### Requirements

- [ ] R1. A brief may set `presentation.ctaByPlatform` (map of platform key to CTA text; keys limited to the four pilot platforms plus `default`); a render selects one with a `platform` runtime/CLI input and falls back to `default`, then to the existing layers.
- [ ] R2. `resolveVideoBrief().sources.presentation` records which layer supplied the CTA (including the platform choice), reusing `PresentationSources` (`plugins/generations/video-gen/src/brief.ts:108`).
- [ ] R3. The daily path and `PODCAST_CTA` are unchanged; the shipped `daily-ai` style keeps its current CTA. A new shipped style `salty-pilot` carries the 咸话咸说 default CTA and the pilot caption settings so the pilot never needs to override per brief.

### Acceptance Criteria

```gherkin
Scenario: AC1 — The standalone brief carries a per-platform CTA that names 咸话咸说 (req: R1, R2, R3)
  Given a brief whose presentation sets a platform CTA for 视频号 and a default, and the `salty-pilot` style
  When the brief is resolved once for 视频号 and once for an unlisted platform
  Then the outro card CTA is the 视频号 text for the first and the default for the second, never the daily 搜索「AI 日报」
  And the resolved sources record which layer supplied the CTA
  And a brief without the key resolves exactly as before
  (observed by `plugins/generations/video-gen/tests/brief.test.ts` and `plugins/generations/video-gen/tests/remotion-props.test.ts`)
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

- Pure merge-layer change in `mergePresentation` (`plugins/generations/video-gen/src/brief.ts:248`); no composition change because `cta` already reaches the outro card.
- CTA wording is content, owned by the operator: this task ships the mechanism and a placeholder default 「完整节目见播客 · 搜索「咸话咸说」」; the per-platform texts come from the pilot runbook (0535) and the operator.
- `platform` is a render-time selector, never stored in the shipped preset.

### Plan

- [ ] Failing tests: platform select, fallback chain, sources record, unchanged daily default.
- [ ] Add `ctaByPlatform` and the `platform` input; add `presets/styles/salty-pilot.yaml`.
- [ ] Update README brief section and `docs/04_DESIGN.md`; `bun run gate`.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Parent feature: D92. Related: 0455 (preset resolution).
- Code: `plugins/generations/video-gen/src/brief.ts`, `plugins/generations/video-gen/src/props.ts`, `plugins/generations/video-gen/presets/styles/`.

### History
