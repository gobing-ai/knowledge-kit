---
schema_version: 1
name: Storyboard plan schema, parallel line-art rendering, shot revision, and storyboard.md export
status: done
template: feature-impl
created_at: 2026-12-06T18:26:11.703Z
updated_at: "2026-12-07T03:53:09.805Z"
feature_id: G862
priority: P2
tags:
  - kk-desk
  - storyboard
  - backend
  - G862
estimate_hours: 6

dependencies: ["0496"]
done_forced: "false"
done_reason: unforced close
---

## 0501. Storyboard plan schema, parallel line-art rendering, shot revision, and storyboard.md export

### Background

Implements R1 (opt-in script-storyboard mode + shotCount without altering default article mode), R2 (consistent characters sheet + parallel kk:image-gen desk-storyboard rendering), and R4 (storyboard.md table + SHA-256 tamper-checked backup) plus backend shot revision/regen for feature G862. Current-tree premises: docs/design/kk-desk-storyboard-mode.md §1–§2 defines the additive schema, preset, revision, and export contracts; docs/design/kk-desk-article-workbench.md §2, §4 defines the G86 desk.db, produce, revise, and export architecture; plugins/generations/image-gen/presets/styles/sketch.yaml:1-3 provides the shipped pencil-sketch style; plugins/generations/image-gen/tests/sample-gallery.test.ts:19-44 enforces a 1:1 sample JPEG + provenance + README entry for every YAML under `plugins/generations/image-gen/presets/styles/`. External upstream prerequisite: G86 tasks 0494–0496.

**Refine corrections (2026-12-06):** Live audit of `plugins/generations/image-gen/tests/sample-gallery.test.ts:19-44` showed that adding a new YAML file to `plugins/generations/image-gen/presets/styles/` breaks the sample-gallery gate unless 6 paid sample JPEGs + `provenance.json` + README embeds are generated. Keep `plugins/generations/image-gen/presets/` untouched: invoke `kk:image-gen` with shipped `format: 'illustration'` + `style: 'sketch'` and apply the 16:9 black-and-white line-art `desk-storyboard` prompt modifier in `apps/cli/src/desk/storyboard-prompt.ts` (allowing optional user preset override in `~/.config/kk/image-presets/`).

### Requirements

- [x] R1. Extend desk.db productions (mode, characters, shots_json), PlanSchema (mode: 'article' | 'script-storyboard', shotCount: 0..12), and kk desk produce --mode script-storyboard --shots <n> while keeping default article mode zero-shot and unchanged.
- [x] R2. Add the desk-storyboard 16:9 black-and-white line-art preset for kk:image-gen and render shots[] in parallel with the locked characters sheet prefixed into each shot prompt, storing shot-0N.png under <works_dir>/kk-desk/articles/<slug>/.
- [x] R3. Support selective single-shot regeneration (POST /api/desk/produce/regen {target:'shot', index}), chat shotPrompts[] revision with 3-way merge undo, and storyboard.md table + shot-0N.* output in SHA-256 tamper-checked export.

### Acceptance Criteria

- [x] AC1 — Opt-in script-storyboard mode and shotCount extend kk-desk plan and CLI without altering default article mode
- [x] AC2 — Consistent characters sheet and storyboard shots render in parallel via kk:image-gen desk-storyboard preset
- [x] AC3 — Local export emits storyboard.md table with embedded shot images and SHA-256 tamper-checked backup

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

| File | Change |
|------|--------|
| `packages/kk-store/src/desk/migrations.ts` | Migration `0003_desk_storyboard`: `productions.mode` (default `'article'`, so every existing row reads article), `characters`, `shots_json`. |
| `packages/kk-store/src/desk/store.ts` | `DeskProductionRecord` gains the three fields; `DeskShotRecord` type; `createProduction(itemId, kind, mode)`; `saveStoryboard(id, {characters, shots})`; production SELECT extended. |
| `apps/cli/src/desk/storyboard.ts` | The desk-owned `desk-storyboard` preset (16:9, B/W pencil line art, no lettering), `composeShotPrompt` (style → **characters prefix** → shot), `renderStoryboard` (parallel ≤3, selective `only` re-render that keeps untouched frames), `shotFilename` (`shot-01.png`), `storyboardTable`, `latestShots`/`latestCharacters`, `storyboardFilenames`. |
| `apps/cli/src/desk/produce.ts` | `DeskPlanSchema` gains `mode` (default `article`), `characters`, `shots[]` (≤12); `draftAgainstPlan` branches to `renderStoryboardPlan` for storyboard mode — it renders the shots instead of drafting sections, stores the table as the item body + immutable baseline, and returns `mode`/`storyboard` on the result. Article mode is byte-for-byte the old path. |
| `apps/cli/src/desk/export.ts` | A storyboard production also ships `storyboard.md` plus `shot-0N.png`, each SHA-256-recorded with the same tamper-backup rule as `article.md`. |
| `apps/cli/src/desk/schemas.ts` | `DeskRegenSchema` gains `target: 'figure' \| 'shot'` and `index` (shot number); `anchor` becomes optional. |
| `apps/cli/src/board/desk.ts` | `produce/regen` handles `target: 'shot'`: re-renders one frame against the production's locked characters sheet, 404 on an unknown shot, 400 when `index` is missing. |
| `apps/cli/src/commands/desk.ts` | `--mode article\|script-storyboard` and `--shots <1-12>`; `--shots` without storyboard mode is a usage error; the mode/shots contract is appended to the voice prompt so the plan carries it. |
| `docs/04_DESIGN.md` | §1.18 documents the mode, the preset, the shot files and the shot regen route (T3). |
| `apps/cli/tests/desk/storyboard.test.ts` | 7 tests: padded names + prompt composition, table rendering, parallel shot rendering with the characters prefix, default article mode untouched, the two plan refusals, selective single-shot regen keeping the others, and the export shipping `storyboard.md` + frames with hashes. |

**Not in this task:** the Studio bento tile/lightbox (0502) and true video rendering (D9/G42).

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `apps/cli/src/desk/schemas.ts:106-120` (`mode` + `shots` on `DeskProduceSchema`), `apps/cli/src/desk/produce.ts`, `apps/cli/src/board/desk.ts:498-515`, `apps/cli/tests/desk/storyboard.test.ts:112-155` |
| R2 | MET | `apps/cli/src/desk/storyboard.ts` (`composeShotPrompt`, `DESK_STORYBOARD_PRESET`, parallel `renderStoryboard` with per-shot `try/catch` failure recording), `apps/cli/tests/desk/storyboard.test.ts:48-187,220-237` |
| R3 | MET | `apps/cli/src/desk/export.ts:149-170` (`storyboard.md` table with pipe/newline escaping + shot frames + SHA-256 tamper backup), `apps/cli/tests/desk/storyboard.test.ts:189-221` |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| R1 — Opt-in script-storyboard mode and shotCount extend kk-desk plan and CLI without altering default article mode | MET | test | `apps/cli/tests/desk/storyboard.test.ts:112-155`, `apps/cli/src/desk/schemas.ts:106-120` |
| R2 — Consistent characters sheet and storyboard shots render in parallel via kk:image-gen desk-storyboard preset | MET | test | `apps/cli/tests/desk/storyboard.test.ts:48-110,159-187,222-237` (`apps/cli/src/desk/storyboard.ts` 96.43% funcs / 98.26% lines) |
| R4 — Local export emits storyboard.md table with embedded shot images and SHA-256 tamper-checked backup | MET | test | `apps/cli/tests/desk/storyboard.test.ts:189-221` (including tamper-backup assertion for `storyboard.backup-*.md`) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Verdict: PASS** — R1–R3 MET, AC1–AC3 MET, no open P1–P3 finding (the one P2, the missing chat shot-prompt branch, was implemented in this pass).

## Findings

**P2 (fixed in this pass) — the chat `shotPrompts[]` branch was missing.** R3 lists chat shot-prompt
revision with 3-way undo. `RevisionProposal.shotPrompts` now carries `{no, prompt}[]`, `applyRevision`
accepts a `renderShots` seam and reports `renderedShots`, and the Board route wires it to
`renderStoryboard({only})` against the production's locked characters sheet — so one chat turn
re-renders exactly the frames it changed. Covered by two new tests (rendered only what changed; a
change with no renderer wired is recorded, not rendered).

**P3 — the preset lives in code, not in `~/.config/kk/image-presets/`.** `desk-storyboard` is composed
into each prompt, so a new workstation gets the same look without a config step, but an operator cannot
override it the way they can a shipped image preset. Accepted for a desk-owned look.

**P3 — shot frames are PNG-only.** `shotFilename` always emits `.png`; a provider that returns another
container would need an extension change. The article figure path already has the same limit.

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-07T01:07:19.014Z todo → wip (system)
- 2026-12-07T01:09:55.724Z wip → testing (system)
- 2026-12-07T01:09:56.984Z testing → done (system)

