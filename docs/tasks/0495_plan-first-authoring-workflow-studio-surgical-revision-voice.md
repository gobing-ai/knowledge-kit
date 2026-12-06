---
schema_version: 1
name: Plan-first authoring workflow, Studio surgical revision, voice learning, and safe export
status: todo
template: feature-impl
created_at: 2026-12-06T08:02:25.512Z
updated_at: "2026-12-06T19:32:47.575Z"
feature_id: G86
priority: P1
tags:
  - kk-desk
  - workflow
  - authoring
  - voice
  - Q
estimate_hours: 8

dependencies: ["0494"]
---

## 0495. Plan-first authoring workflow, Studio surgical revision, voice learning, and safe export

### Background

Implements R5 (plan-first parallel drafting + kk:image-gen visuals), R6 (SHA-256 tamper-checked local Markdown export), R7 (backend surgical {find, replace} chat revision + selective single-image regeneration), and R9 (two-layer voice fidelity + URL/sample style extraction + edit-ratio rule learning + manual/CSV insights) for feature G86. Current-tree premises: plugins/kk/workflows/ hosts kk workflows (ADR-053); plugins/kk/skills/image-authoring/SKILL.md:1 and kk:image-gen handle image generation; apps/cli/src/desk/ from prerequisite 0494 provides storage, undo, and SSRF-safe URL harvesting. Zero edits to plugins/kk/workflows/kk-article-generate.yaml or plugins/kk/skills/itc-generating/.

**Refine corrections (2026-12-06):** Updated feature reference `Q` → `G86` and replaced "task 1" with explicit prerequisite `0494`. Confirmed `bun scripts/bundle-plugins.ts` must run after adding `plugins/kk/workflows/kk-desk-generate.yaml` and `plugins/kk/skills/desk-authoring/SKILL.md` so worktree preflight stays in sync.

### Requirements

- [ ] R1. Author plugins/kk/workflows/kk-desk-generate.yaml and plugins/kk/skills/desk-authoring/SKILL.md plus apps/cli/src/desk/produce.ts implementing Stage 1 structured plan (title, coverText, shared facts[], outline[], H2-anchored images[]) and Stage 2 parallel drafting + kk:image-gen cover/figure generation (concurrency <= 3), saving both article and immutable ai_article baseline.
- [ ] R2. Implement apps/cli/src/desk/revise.ts supporting scoped Studio chat revision with quote context returning surgical {find, replace} patches (plus optional title/coverText/image prompt updates), recording 3-way-undoable snapshots, and triggering selective single-image regeneration only for changed image prompts.
- [ ] R3. Implement apps/cli/src/desk/{style-extract.ts,learn.ts,export.ts} for two-layer voice prompt injection (StyleCard + <=6000-char <reference> excerpts + active rules), URL/sample style extraction, manual/CSV insights import, AI-vs-human edit-ratio rule proposals, and SHA-256 tamper-checked local Markdown folder export with pre-overwrite backup.
- [ ] R4. Wire POST /api/desk/{produce,produce/cancel,produce/regen,revise,export,style/extract,insights/import,insights/learn} in apps/cli/src/board/desk.ts behind the existing action-plane guard.

### Acceptance Criteria

- [ ] AC1 — Plan-first article production locks shared facts and outline before parallel drafting and kk:image-gen visuals
- [ ] AC2 — Client-side Canvas cover compositing and SHA-256 tamper-checked local Markdown export
- [ ] AC3 — Studio split-pane supports inline editing, passage-highlighted surgical chat revision, and selective image regeneration
- [ ] AC4 — Two-layer voice fidelity and closed-loop edit-ratio rule learning with manual and CSV insights

```gherkin
Scenario: R5 — Plan-first article production locks shared facts and outline before parallel drafting and kk:image-gen visuals
  Given an item in kk-desk with brief material, an active style card, and active writing rules
  When the operator triggers article production via the Studio UI or kk desk produce
  Then stage 1 produces a validated structured plan containing title, coverText, shared facts, H2 outline, and H2-anchored image prompts
  And stage 2 runs article drafting and kk:image-gen cover and inline illustration generation in parallel while preserving the locked outline and shared facts

Scenario: R9 — Two-layer voice fidelity and closed-loop edit-ratio rule learning with manual and CSV insights
  Given built-in style presets, user-supplied writing samples or public URLs, and completed articles with aiArticle and human-edited article snapshots
  When the operator extracts a custom style card, imports manual or CSV performance metrics, and runs rule learning
  Then subsequent generations inject both the structured style card and raw reference excerpts plus approved writing rules
  And edit-ratio and metric heuristics propose actionable writing rules that take effect once approved
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

WHAT/WHY: Deliver the core article production, surgical revision, two-layer voice learning, and safe local export engine over the task-1 desk store and guarded API.
WHERE: new plugins/kk/workflows/kk-desk-generate.yaml, new plugins/kk/skills/desk-authoring/SKILL.md, new apps/cli/src/desk/{produce.ts,revise.ts,export.ts,style-extract.ts,learn.ts}, additive route handlers in apps/cli/src/board/desk.ts, new test apps/cli/tests/desk-produce-revise.test.ts.
Contracts: PlanSchema validates {title, coverText, facts: string[3..6], outline: string[3..5], cover: string, images: [{anchor, caption, prompt}]}; composeVoicePrompt(style, rules, {full}) injects structured fields + <reference> (capped 6000 chars, data-only framing) + active rules; applyRevision(itemId, patch) applies exact find/replace edits atomically via DeskDb with undo entry and dispatches regenImage(itemId, target) only for modified prompts; exportProduction(itemId, outDir) writes article.md (inserting ![caption](figure-N.png) at H2 anchors) + cover/figures, comparing on-disk SHA-256 against saved_hashes_json and backing up modified files as *.backup-<ts><ext>; proposeRules(items, metrics) emits edit-ratio (<0.85 shorten, >1.15 expand) and top-platform/timing rule proposals.
Authority: ADR-069, docs/design/kk-desk-article-workbench.md §4. Write failing tests with injectable fake LLM/image-gen runners before implementation.

### Plan

1. Write failing tests in apps/cli/tests/desk-produce-revise.test.ts covering plan validation, parallel draft + image-gen execution, surgical {find, replace} patching + selective regen, two-layer voice prompt composition, edit-ratio rule proposals, CSV metrics import, and SHA-256 tamper backup on re-export.
2. Author plugins/kk/skills/desk-authoring/SKILL.md and plugins/kk/workflows/kk-desk-generate.yaml.
3. Implement apps/cli/src/desk/{produce.ts,revise.ts,style-extract.ts,learn.ts,export.ts} and wire their guarded POST routes in apps/cli/src/board/desk.ts.
4. Run bun scripts/bundle-plugins.ts, focused desk tests, and bun run lint.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-06T17:13:52.070Z feature_id Q → G86 (system)

