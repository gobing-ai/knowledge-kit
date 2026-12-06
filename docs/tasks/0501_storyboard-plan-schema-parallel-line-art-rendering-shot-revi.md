---
schema_version: 1
name: Storyboard plan schema, parallel line-art rendering, shot revision, and storyboard.md export
status: todo
template: feature-impl
created_at: 2026-12-06T18:26:11.703Z
updated_at: "2026-12-06T22:40:29.209Z"
feature_id: G862
priority: P2
tags:
  - kk-desk
  - storyboard
  - backend
  - G862
estimate_hours: 6

dependencies: ["0496"]
---

## 0501. Storyboard plan schema, parallel line-art rendering, shot revision, and storyboard.md export

### Background

Implements R1 (opt-in script-storyboard mode + shotCount without altering default article mode), R2 (consistent characters sheet + parallel kk:image-gen desk-storyboard rendering), and R4 (storyboard.md table + SHA-256 tamper-checked backup) plus backend shot revision/regen for feature G862. Current-tree premises: docs/design/kk-desk-storyboard-mode.md §1–§2 defines the additive schema, preset, revision, and export contracts; docs/design/kk-desk-article-workbench.md §2, §4 defines the G86 desk.db, produce, revise, and export architecture; plugins/generations/image-gen/presets/styles/sketch.yaml:1-3 provides the shipped pencil-sketch style; plugins/generations/image-gen/tests/sample-gallery.test.ts:19-44 enforces a 1:1 sample JPEG + provenance + README entry for every YAML under `plugins/generations/image-gen/presets/styles/`. External upstream prerequisite: G86 tasks 0494–0496.

**Refine corrections (2026-12-06):** Live audit of `plugins/generations/image-gen/tests/sample-gallery.test.ts:19-44` showed that adding a new YAML file to `plugins/generations/image-gen/presets/styles/` breaks the sample-gallery gate unless 6 paid sample JPEGs + `provenance.json` + README embeds are generated. Keep `plugins/generations/image-gen/presets/` untouched: invoke `kk:image-gen` with shipped `format: 'illustration'` + `style: 'sketch'` and apply the 16:9 black-and-white line-art `desk-storyboard` prompt modifier in `apps/cli/src/desk/storyboard-prompt.ts` (allowing optional user preset override in `~/.config/kk/image-presets/`).

### Requirements

- [ ] R1. Extend desk.db productions (mode, characters, shots_json), PlanSchema (mode: 'article' | 'script-storyboard', shotCount: 0..12), and kk desk produce --mode script-storyboard --shots <n> while keeping default article mode zero-shot and unchanged.
- [ ] R2. Add the desk-storyboard 16:9 black-and-white line-art preset for kk:image-gen and render shots[] in parallel with the locked characters sheet prefixed into each shot prompt, storing shot-0N.png under <works_dir>/kk-desk/articles/<slug>/.
- [ ] R3. Support selective single-shot regeneration (POST /api/desk/produce/regen {target:'shot', index}), chat shotPrompts[] revision with 3-way merge undo, and storyboard.md table + shot-0N.* output in SHA-256 tamper-checked export.

### Acceptance Criteria

- [ ] AC1 — Opt-in script-storyboard mode and shotCount extend kk-desk plan and CLI without altering default article mode
- [ ] AC2 — Consistent characters sheet and storyboard shots render in parallel via kk:image-gen desk-storyboard preset
- [ ] AC3 — Local export emits storyboard.md table with embedded shot images and SHA-256 tamper-checked backup

```gherkin
Scenario: R1 — Opt-in script-storyboard mode and shotCount extend kk-desk plan and CLI without altering default article mode
  Given a kk-desk item produced with default settings and another produced with mode script-storyboard and shotCount 6
  When production runs through Studio or kk desk produce --mode script-storyboard --shots 6
  Then default article runs produce zero storyboard shots and keep existing plan and output shapes unchanged
  And script-storyboard runs persist mode, characters, and 6 validated shots in desk.db

Scenario: R2 — Consistent characters sheet and storyboard shots render in parallel via kk:image-gen desk-storyboard preset
  Given a script-storyboard plan containing a characters description and 6 shots with no, shot, visual, voice, seconds, and prompt
  When stage 2 executes parallel asset generation
  Then each shot prompt incorporates the locked characters sheet and renders a 16:9 black-and-white line-art frame through kk:image-gen using the desk-storyboard preset
  And rendered shot files are stored under <works_dir>/kk-desk/articles/<slug>/ and recorded on productions.shots_json

Scenario: R4 — Local export emits storyboard.md table with embedded shot images and SHA-256 tamper-checked backup
  Given a produced script-storyboard item with rendered shot frames
  When the operator triggers local folder export and re-exports after an external manual edit to storyboard.md
  Then the first export writes storyboard.md containing a Markdown table referencing shot-0N image files and records SHA-256 hashes
  And the second export backs up the hand-edited storyboard.md before writing the updated file
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

WHAT/WHY: Provide the backend, CLI, storyboard prompt composer, and export mechanics for opt-in script-storyboard production over G86's kk-desk engine without breaking `image-gen`'s sample-gallery contract.
WHERE: additive updates in apps/cli/src/desk/{schemas.ts,store.ts,produce.ts,revise.ts,export.ts}, new apps/cli/src/desk/storyboard-prompt.ts, additive updates in apps/cli/src/commands/desk.ts and apps/cli/src/board/desk.ts, docs/04_DESIGN.md surface update, new test apps/cli/tests/desk-storyboard.test.ts. Do NOT add a YAML under `plugins/generations/image-gen/presets/styles/` (blocked by `sample-gallery.test.ts:19-44`).
Contracts: default mode='article' emits shots=[] and makes zero storyboard image-gen calls; mode='script-storyboard' defaults shotCount=6, validates characters + shots[], composes each shot prompt via `storyboard-prompt.ts` (prefixing locked `characters` + 16:9 B&W pencil line-art framing) and invokes `kk:image-gen` with shipped `format: 'illustration'` + `style: 'sketch'` (or operator `~/.config/kk/image-presets/desk-storyboard` override), supports 3-way undo on shots_json, and backs up externally modified storyboard.md on re-export.
Authority: ADR-069, docs/design/kk-desk-storyboard-mode.md §1–§2. Write failing tests first before implementation.

### Plan

1. Verify G86 tasks 0494–0496 are done; write failing tests in apps/cli/tests/desk-storyboard.test.ts covering default article regression, script-storyboard plan + characters injection, selective shot regen, 3-way undo on shots_json, and storyboard.md SHA-256 backup.
2. Implement additive schema/produce/revise/export/CLI changes and the desk-storyboard preset.
3. Update docs/04_DESIGN.md with --mode and --shots flags; run focused tests and bun run lint.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
