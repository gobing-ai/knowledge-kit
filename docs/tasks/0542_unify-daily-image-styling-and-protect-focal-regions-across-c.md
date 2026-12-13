---
schema_version: 1
name: Unify daily image styling and protect focal regions across crops
status: done
template: feature-impl
created_at: 2026-12-13T05:45:23.834Z
updated_at: "2026-12-13T06:39:13.689Z"
feature_id: L5
priority: P0
estimate_hours: 6

done_forced: "false"
done_reason: unforced close
---

## 0542. Unify daily image styling and protect focal regions across crops

### Background

Implements R2 — Daily covers and cards share an identity without changing generic decks and R3 — Crops protect the news subject and frozen headline.

Task 0539 fixes the model-name split. The H3 centred sample still overlaps the badge, and xhs-card requests flat geometric art on a white panel.

Can start from task 0539.

### Requirements

- [x] R1. Extract shared deep indigo, white type, amber and cyan lighting and emblem treatment. Give daily cards their own dark panel and art prompts free of pastel decoration or cover-only negative space.
- [x] R2. Measure transformed focal bounds against the 1344×576 canvas, square and 2.35 crops, 1200×630 social output and 1080×880 card band. Reposition within safe limits or report failed geometry.
- [x] R3. Preserve frozen copy, text-free provider input, full GPT-6.3 Astra, contrast and existing generic XHS snapshots.

### Acceptance Criteria

- [x] AC1 — Daily covers and cards share an identity without changing generic decks
- [x] AC2 — Crops protect the news subject and frozen headline

Verification evidence. Reproduce badge collision and lost comparison edges first. Render marked fixtures through real sips and Chromium when available. Save masks, bounds, wide, square, social and 1080×1440 samples plus a generic deck comparison.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-13T05:46:21.192Z

Follow ADR-070 and task 0539. Share materials and typography while separating geometry. Preserve the generic card format.

plugins/generations/image-gen/src/compose/card.ts:210 crops the band. plugins/kk/scripts/cover-compositor.ts:311 lays out the title. docs/design/daily-h3-visual-review.md:18 records overlap.

### Design

plugins/generations/image-gen/presets, src/compose/card.ts, src/compose/chromium.ts, plugins/kk/scripts/cover-compositor.ts and daily-stages.ts. Scope tokens to daily output.

Follow ADR-070 and docs/design/daily-h3-visual-review.md. Keep the public plan backward compatible and document any new surface.

### Plan

1. Capture the failing behavior with an offline fixture before changing production code.
2. Extract shared deep indigo, white type, amber and cyan lighting and emblem treatment. Give daily cards their own dark panel and art prompts free of pastel decoration or cover-only negative space.
3. Measure transformed focal bounds against the 1344×576 canvas, square and 2.35 crops, 1200×630 social output and 1080×880 card band. Reposition within safe limits or report failed geometry.
4. Preserve frozen copy, text-free provider input, full GPT-6.3 Astra, contrast and existing generic XHS snapshots.
5. Reproduce badge collision and lost comparison edges first. Render marked fixtures through real sips and Chromium when available. Save masks, bounds, wide, square, social and 1080×1440 samples plus a generic deck comparison.

### Solution

Goal: reuse the cover lighting, emblem and type palette for episode cards and protect focal regions across crops.
Non-goals: changing generic XHS layout, publishing, generating new artwork or evaluating factual accuracy.
AC1: exercise episode routing and text-free prompt separation. AC2: check transformed bounds on wide, square, social and portrait samples.

AC1. Episode cards use the daily-news-card format and the same quasi-news-podcast style as the cover. The style owns lighting and material, the cover format alone owns headline space. `plugins/kk/scripts/daily-stages.ts:6399` selects the preset only for episodes. A deterministic overflow stops before rewriting frozen episode copy. `plugins/generations/image-gen/src/index.ts:255` selects the daily compositor data. `plugins/generations/image-gen/src/compose/chromium.ts:29` and `scripts/bundle-plugins.ts:228` resolve the same emblem and fonts in source and installed layouts. `docs/04_DESIGN.md:3270` documents the contract.

AC2. `plugins/kk/scripts/cover-compositor.ts:460` projects normalized bounds through the 21:9 layer, checks both actual crop masks and clears the label before typesetting. Social uses its own vertical inset. `plugins/generations/image-gen/src/compose/card.ts:137` measures the raw portrait and chooses a safe object-position within the 1080×880 band. The brief or card may supply focalBounds. Missing bounds use expected envelopes and do not establish actual pixel content.

Regression evidence. Before correction, the sample tail to y=434/576 overlapped the label, the generic card preset leaked into episode rendering and a forced overflow shortened approved points. Tests at `plugins/kk/tests/cover-compositor.test.ts:406`, `plugins/generations/image-gen/tests/compose-pure.test.ts:291`, `plugins/generations/image-gen/tests/presets.test.ts:653` and `apps/cli/tests/kk-workflow-stages.test.ts:1844` now pass. Focused suites passed 144 + 21 tests with zero failures. Subset coverage is insufficient for the whole-project threshold. Image-gen typecheck, format, bundled dry-run and git diff --check passed.

Replay with bun .spur/run/0542-replay.ts. The local 0539 samples were recomposed using sips and Chromium. Inspect .works/tmp/test-0542/ for bounds.json, masks, cover-full.png, crop-podcast-site.png, crop-wechat-mp.png, social.jpg, daily-news-card.png and xhs-card.png. Full tail clears the label and the model fits intact. The wide comparison is explicitly blocked. Generic output matches the prior PNG byte-for-byte. Existing card art retains its original light background. No provider was called.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | plugins/kk/scripts/daily-stages.ts:6399 selects the episode format and podcast style. plugins/generations/image-gen/presets/formats/daily-news-card.yaml:7 configures the separate panel and art direction. plugins/generations/image-gen/tests/presets.test.ts:653 checks the lighting and exclusions. |
| R2 | MET | plugins/kk/scripts/cover-compositor.ts:460 projects the focal rectangle, clears the label and rejects crop loss. plugins/generations/image-gen/src/compose/card.ts:137 constrains the 1080×880 band. The 0542 replay recorded masks and rejected an oversize comparison. |
| R3 | MET | apps/cli/tests/kk-workflow-stages.test.ts:1844 covers frozen copy on overflow. plugins/kk/tests/cover-compositor.test.ts:406 checks headline and crop safety. plugins/generations/image-gen/tests/presets.test.ts:653 checks prompt isolation. The 0542 replay reported identical generic PNG bytes. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | test | apps/cli/tests/kk-workflow-stages.test.ts:1586 verifies episode routing. The 0542 Chromium replay compared generic output and rendered the 1080×1440 daily card with white copy, dark panel, cyan rule, amber bullets and show emblem. |
| AC2 | MET | test | plugins/kk/tests/cover-compositor.test.ts:406 covers wide, square, 2.35 and social constraints. plugins/generations/image-gen/tests/compose-pure.test.ts:291 covers portrait positioning and impossible bounds. The 0542 sips previews preserve GPT-6.3 Astra and the bubble tip. |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-13T06:30:00.712Z todo → wip (system)
- 2026-12-13T06:39:11.433Z wip → testing (system)
- 2026-12-13T06:39:13.585Z testing → done (system)

