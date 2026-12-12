---
schema_version: 1
name: Add a per-platform CTA that names 咸话咸说 to standalone brief presentation
status: done
template: feature-impl
created_at: 2026-12-11T20:03:21.380Z
updated_at: "2026-12-12T01:51:25.918Z"
feature_id: D92

ac_altitude: task-local
ac_numbering: task-local
priority: P2
dependencies: ["0532"]
estimate_hours: 1
done_forced: "false"
done_reason: unforced close
---

## 0533. Add a per-platform CTA that names 咸话咸说 to standalone brief presentation

### Background

The standalone brief already lets `presentation.cta` override the outro copy (`plugins/generations/video-gen/src/props.ts` `PODCAST_CTA`), and the shipped `daily-ai` style carries `完整节目见播客 · 搜索「AI 日报」`, written for the daily path. The show is now published as 「咸话咸说」, so the pilot needs a shipped style whose CTA names it; without one the operator would override `cta` in every brief.

**Scope narrowed by review 2026-12-11 (operator accepted).** The original per-platform CTA (`ctaByPlatform` + a `platform` render input) is dropped: `kk-video-generate` refuses a run dir that already has outputs and nothing reuses presenter clips, so each platform variant would be a full re-render — every MuseTalk job again (≈0.5 CU per PiP video; 4 platforms × 3 PiP videos ≈ 6 CU) only to change outro text — and the `platform` input would have needed a workflow var, `video-prepare` argv and a `brief-cli` flag. Platform-specific wording goes in each post's caption, written by the operator. The task title is historical.

**Refine corrections (2026-12-11)**

- Verified: `SHIPPED_STYLES = ['neutral', 'daily-ai']` (`plugins/generations/video-gen/src/brief.ts:35`), style presets parse through `VideoStylePresetSchema` (`brief.ts:87`), `captionStyle` enum is `kinetic | off` (`brief.ts:52`) so the pilot caption style is `kinetic`. `scripts/bundle-plugins.ts` copies all of `plugins/` except its `EXCLUDE` list (tests, evals, node_modules, .venv, .git, .spur), so the new preset ships without a bundling change.
- Title still names the dropped per-platform scope; the CLI cannot rename (see Background). Estimate re-set for the narrowed scope: unset → 1 h.

### Requirements

- [x] R1. A new shipped style `plugins/generations/video-gen/presets/styles/salty-pilot.yaml` carries a platform-neutral CTA that names 咸话咸说 (placeholder wording 「完整节目见播客 · 搜索「咸话咸说」」, final text from the operator), `brandLabel: 咸话咸说`, `captionStyle: kinetic` and `aiLabel: always` (0532); `SHIPPED_STYLES` (`plugins/generations/video-gen/src/brief.ts:35`) gains `salty-pilot`.
- [x] R2. A brief with `style: salty-pilot` resolves its CTA from the style layer and `resolveVideoBrief().sources.presentation.cta` records `style`, reusing `PresentationSources` (`plugins/generations/video-gen/src/brief.ts:108`); a brief `presentation.cta` still wins over it.
- [x] R3. The daily path, `PODCAST_CTA`, the `daily-ai` and `neutral` styles and every brief without `style: salty-pilot` resolve exactly as before. No `ctaByPlatform`, no `platform` input, no workflow / `video-stages.ts` / `brief-cli.ts` change.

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

**Change map (0533).** Data-only, as designed: one preset file, one constant, the docs that name the shipped styles.

- `plugins/generations/video-gen/presets/styles/salty-pilot.yaml` — the pilot's presentation layer: `captionStyle: kinetic` (the pilot reads on mute), `brandLabel: 咸话咸说`, `cta: 完整节目见播客 · 搜索「咸话咸说」`, `aiLabel: always` (0532's key, so the cloned-voice editorial half of the pilot carries the disclosure too). Only a `presentation:` block — the style schema is strict.
- `plugins/generations/video-gen/src/brief.ts:36` — `SHIPPED_STYLES` gains `salty-pilot`. That one constant is what makes the name loadable: `findShippedStyle` refuses an unshipped name by name before any read, and `scripts/bundle-plugins.ts` copies all of `plugins/`, so the preset ships with no bundling change.
- No composition, props, workflow, `video-stages.ts` or `brief-cli.ts` change (R3): `cta`, `brandLabel` and `aiLabel` already reach the outro card and the chip through `mergePresentation`/`buildEditorialProps`.

**Tests.** `tests/brief.test.ts:435`'s shipped-preset case now asserts the `salty-pilot` document, and the new `resolveVideoBrief — salty-pilot style (0533)` block asserts the resolved presentation and `sources.presentation` all read `style`, that a brief `presentation.cta` still wins with source `brief`, and that a `daily-ai` brief resolves `AI 日报` + `aiLabel: off` exactly as before. The unknown-style refusal test now names the three shipped styles.

**Surface (T3)** — README brief example and the shipped-preset list, `docs/04_DESIGN.md` §video-prepare (shipped styles named beside the `aiLabel` rule).

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `plugins/generations/video-gen/presets/styles/salty-pilot.yaml` (platform-neutral `完整节目见播客 · 搜索「咸话咸说」`, `brandLabel: 咸话咸说`, `captionStyle: kinetic`, `aiLabel: always`); `plugins/generations/video-gen/src/brief.ts:36` adds `salty-pilot` to `SHIPPED_STYLES`. Observed: `plugins/generations/video-gen/tests/brief.test.ts` loaded-presets case asserts the document through `findShippedStyle`, and the unknown-style refusal now names all three shipped styles. |
| R2 | MET | `plugins/generations/video-gen/tests/brief.test.ts` — `resolveVideoBrief — salty-pilot style (0533)` asserts the resolved presentation (`brandLabel 咸话咸说`, the show CTA, `aiLabel: always`) **and** `sources.presentation` with every field `style`; a second case sets `presentation.cta: 本集完整版见播客` and asserts the brief text plus source `brief`. Merge logic itself is unchanged (`plugins/generations/video-gen/src/brief.ts:266-289`). |
| R3 | MET | Diff is one YAML file, one constant and docs — no `ctaByPlatform`, no `platform` input, no workflow / `video-stages.ts` / `brief-cli.ts` change (verified by `git diff --stat` for this task's commits). Observed: the same describe block resolves a `daily-ai` brief to `AI 日报` + `aiLabel: off` with source `style`, i.e. the daily style is untouched; `bun run test` 7161 pass / 0 fail covers the daily request path unchanged. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | test | `plugins/generations/video-gen/tests/brief.test.ts` — `salty-pilot` resolves the show CTA (not `搜索「AI 日报」`), `sources.presentation.cta === 'style'`, the brief `cta` override wins with source `brief`, and a `daily-ai` brief + the daily request path resolve as before; `plugins/generations/video-gen/tests/remotion-props.test.ts` builds the outro from a `presentation.cta` unchanged, so the resolved text reaches the card |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

- Parent feature: D92. Related: 0455 (preset resolution). Depends on 0532 (`aiLabel` key); serialize after it.
- Code: `plugins/generations/video-gen/src/brief.ts:35,108,248`, `plugins/generations/video-gen/src/props.ts`, `plugins/generations/video-gen/presets/styles/`.

### History

- 2026-12-11T22:36:28.304Z backlog → todo (system)
- 2026-12-12T01:50:39.178Z todo → wip (system)
- 2026-12-12T01:51:23.840Z wip → testing (system)
- 2026-12-12T01:51:25.911Z testing → done (system)

