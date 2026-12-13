---
schema_version: 1
name: Add a per-platform CTA that names 咸话咸说 to standalone brief presentation
status: todo
template: feature-impl
created_at: 2026-12-13T20:03:59.999Z
updated_at: "2026-12-13T20:04:40.741Z"
ac_altitude: task-local
ac_numbering: task-local
feature_id: D92
priority: P2
estimate_hours: 3

---

## 0553. Add a per-platform CTA that names 咸话咸说 to standalone brief presentation

### Background

The standalone brief already lets `presentation.cta` override the outro copy (`plugins/generations/video-gen/src/props.ts` `PODCAST_CTA`), but the built-in default is `完整节目见播客 · 搜索「AI 日报」`, written for the daily path. The show is now published as 「咸话咸说」, and each pilot platform needs different wording (视频号, 小红书, B站, YouTube Shorts). Without a first-class per-platform CTA the operator would hand-edit one brief per platform.

**Refine corrections (2026-12-13)**

- Use the existing per-run runtime_file instead of a new CLI flag or workflow edit. Keep the platform enum and fallback/provenance explicit.
- The pilot CTA belongs to a new portable style. Platform names select text only and do not authorize publishing or infer a target.

### Requirements

- [ ] R1. A brief may set `presentation.ctaByPlatform` (map of platform key to CTA text; keys `shipinhao`, `xhs`, `bilibili`, `youtube`, and `default`). The existing runtime file selects `platform`; resolve the matching key, default, or plain CTA within each presentation layer, in existing priority order.
- [ ] R2. `resolveVideoBrief().sources.presentation` records which layer supplied the CTA (including the platform choice), reusing `PresentationSources` (`plugins/generations/video-gen/src/brief.ts:108`).
- [ ] R3. The daily path and `PODCAST_CTA` are unchanged; the shipped `daily-ai` style keeps its current CTA. A new shipped style `salty-pilot` carries the 咸话咸说 default CTA and the pilot caption settings so the pilot never needs to override per brief.

Out of scope: Publishing, new workflow variables, and authoring approved platform-specific copy.

### Acceptance Criteria

```gherkin
Scenario: AC1 — The standalone brief carries a per-platform CTA that names 咸话咸说 (req: R1; R2; R3)
  Given a salty-pilot brief with a shipinhao entry, a map default and a runtime file naming shipinhao
  When the brief is resolved with that file, a supported unmapped selector and an unrecognized selector
  Then the first two produce the exact platform text and the default respectively, with matching layer and selector provenance
  And the unrecognized selector is refused and a legacy brief keeps its CTA
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

**Refinement decisions (2026-12-13)**

- Use the existing per-run runtime_file instead of a new CLI flag or workflow edit. Keep the platform enum and fallback/provenance explicit.
- The pilot CTA belongs to a new portable style. Platform names select text only and do not authorize publishing or infer a target.

### Design

**What and why.** Add `presentation.ctaByPlatform` to the existing strict brief/style/format override layers. Keys are `shipinhao`, `xhs`, `bilibili`, `youtube`, and `default`; configured values are nonblank strings. Add optional `platform` to `VideoRuntimeSchema` using the four channel keys. An unsupported runtime key is a validation error. With no selector use applicable default. Carry the rendered `cta` only in the explicit request.

**Where and how.** Within each layer use exact key → map default → plain CTA, and inspect layers in brief → style → format order. This preserves an explicit brief CTA against any lower preset. If no layer supplies CTA, existing composer default applies. Preserve `sources.presentation.cta` as the layer and add optional `sources.presentation.ctaPlatform` equal to the matched key or `default`, omitted for plain CTA. Resolve the existing optional `runtime_file` using its current override semantics; no new CLI or workflow variable.

Add `presets/styles/salty-pilot.yaml` to the shipped style list with kinetic captions and the default `完整节目见播客 · 搜索「咸话咸说」`. Use the existing renderer and keep the daily style. `0555` provides template examples for operator-owned platform wording; preserve the CTA override on all three formats. No publisher changes, new account actions, or platform automation.

### Plan

- [ ] 1. Add failing tests of layer/selector fallback, invalid keys, plain CTA, daily compatibility, and rendered prop handoff (R1–R3).
- [ ] 2. Extend strict brief presentation and runtime selectors, reuse merge precedence, and register salty-pilot with the existing preset discovery (R1, R2).
- [ ] 3. Check daily/default compatibility and all three composition prop builders, document selectors and unchanged workflow input, and run the gate (R3).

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

- 2026-12-13T19:53:18.565Z backlog → todo (system)

