---
schema_version: 1
name: Add a per-platform CTA that names 咸话咸说 to standalone brief presentation
status: todo
template: feature-impl
created_at: 2026-12-11T20:03:21.380Z
updated_at: "2026-12-11T22:36:28.304Z"
feature_id: D92

ac_altitude: task-local
ac_numbering: task-local
priority: P2
dependencies: ["0532"]
estimate_hours: 1
---

## 0533. Add a per-platform CTA that names 咸话咸说 to standalone brief presentation

### Background

The standalone brief already lets `presentation.cta` override the outro copy (`plugins/generations/video-gen/src/props.ts` `PODCAST_CTA`), and the shipped `daily-ai` style carries `完整节目见播客 · 搜索「AI 日报」`, written for the daily path. The show is now published as 「咸话咸说」, so the pilot needs a shipped style whose CTA names it; without one the operator would override `cta` in every brief.

**Scope narrowed by review 2026-12-11 (operator accepted).** The original per-platform CTA (`ctaByPlatform` + a `platform` render input) is dropped: `kk-video-generate` refuses a run dir that already has outputs and nothing reuses presenter clips, so each platform variant would be a full re-render — every MuseTalk job again (≈0.5 CU per PiP video; 4 platforms × 3 PiP videos ≈ 6 CU) only to change outro text — and the `platform` input would have needed a workflow var, `video-prepare` argv and a `brief-cli` flag. Platform-specific wording goes in each post's caption, written by the operator. The task title is historical.

**Refine corrections (2026-12-11)**

- Verified: `SHIPPED_STYLES = ['neutral', 'daily-ai']` (`plugins/generations/video-gen/src/brief.ts:35`), style presets parse through `VideoStylePresetSchema` (`brief.ts:87`), `captionStyle` enum is `kinetic | off` (`brief.ts:52`) so the pilot caption style is `kinetic`. `scripts/bundle-plugins.ts` copies all of `plugins/` except its `EXCLUDE` list (tests, evals, node_modules, .venv, .git, .spur), so the new preset ships without a bundling change.
- Title still names the dropped per-platform scope; the CLI cannot rename (see Background). Estimate re-set for the narrowed scope: unset → 1 h.

### Requirements

- [ ] R1. A new shipped style `plugins/generations/video-gen/presets/styles/salty-pilot.yaml` carries a platform-neutral CTA that names 咸话咸说 (placeholder wording 「完整节目见播客 · 搜索「咸话咸说」」, final text from the operator), `brandLabel: 咸话咸说`, `captionStyle: kinetic` and `aiLabel: always` (0532); `SHIPPED_STYLES` (`plugins/generations/video-gen/src/brief.ts:35`) gains `salty-pilot`.
- [ ] R2. A brief with `style: salty-pilot` resolves its CTA from the style layer and `resolveVideoBrief().sources.presentation.cta` records `style`, reusing `PresentationSources` (`plugins/generations/video-gen/src/brief.ts:108`); a brief `presentation.cta` still wins over it.
- [ ] R3. The daily path, `PODCAST_CTA`, the `daily-ai` and `neutral` styles and every brief without `style: salty-pilot` resolve exactly as before. No `ctaByPlatform`, no `platform` input, no workflow / `video-stages.ts` / `brief-cli.ts` change.

### Acceptance Criteria

```gherkin
Scenario: AC1 — The standalone pilot brief carries a CTA that names 咸话咸说 (req: R1, R2, R3)
  Given a brief that uses the shipped salty-pilot style
  When the brief is resolved and the reel props are built
  Then the outro card CTA names 咸话咸说 and is not the daily 搜索「AI 日报」
  And the resolved sources record that the style layer supplied the CTA
  And a brief that also sets `presentation.cta` gets its own text with source `brief`
  And a daily-ai brief and the daily request path resolve exactly as before
  (observed by `plugins/generations/video-gen/tests/brief.test.ts` and `plugins/generations/video-gen/tests/remotion-props.test.ts`)
```

### Q&A

- **Per-platform CTA (review 2026-12-11, closed: dropped).** One platform-neutral 咸话咸说 CTA burned in; per-platform wording in post captions. Reason: a burned-in per-platform CTA forces a full re-render including GPU per platform. Revisit only together with a presenter-clip reuse task (key: portrait sha + audio-slice sha + window) if the pilot shows a per-platform outro matters.
- **CTA wording (closed).** Content owned by the operator; the task ships a placeholder the operator replaces in the preset.

### Design

- Data-only change: one YAML preset plus one entry in `SHIPPED_STYLES`. `mergePresentation` (`plugins/generations/video-gen/src/brief.ts:248`) already merges and records the CTA source; no composition change because `cta` already reaches the outro card (`plugins/generations/video-gen/src/props.ts:90`).
- Frozen names: style name `salty-pilot`; file `presets/styles/salty-pilot.yaml` with only a `presentation:` block (the style schema is strict).
- **Anti-patterns:** no `ctaByPlatform`, no `platform` selector, no workflow var; do not edit `daily-ai.yaml` or `PODCAST_CTA`.
- Dependencies: the preset sets `aiLabel: always`, so it needs 0532's key (dependency set); 0535's templates and 0534's renders use this style.
- Surface: README style list and `docs/04_DESIGN.md` shipped-styles table (T3).

### Plan

- [ ] Failing tests: salty-pilot resolves with source `style`, brief `cta` override wins, daily-ai/neutral unchanged.
- [ ] Add `presets/styles/salty-pilot.yaml` and the `SHIPPED_STYLES` entry.
- [ ] Update README and `docs/04_DESIGN.md`; `bun run gate`.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Parent feature: D92. Related: 0455 (preset resolution). Depends on 0532 (`aiLabel` key); serialize after it.
- Code: `plugins/generations/video-gen/src/brief.ts:35,108,248`, `plugins/generations/video-gen/src/props.ts`, `plugins/generations/video-gen/presets/styles/`.

### History

- 2026-12-11T22:36:28.304Z backlog → todo (system)

