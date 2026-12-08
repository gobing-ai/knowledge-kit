---
schema_version: 1
name: Format-adaptive Studio workbench (article, image, storyboard, song/podcast/video) and full gate
status: todo
template: feature-impl
created_at: 2026-12-08T00:21:57.910Z
updated_at: "2026-12-08T00:22:53.940Z"
feature_id: G868
priority: P2
tags:
  - kk-desk
  - board
  - studio
  - G868
estimate_hours: 7

dependencies: ["0522", "0523", "0524"]
---

## 0525. Format-adaptive Studio workbench (article, image, storyboard, song/podcast/video) and full gate

### Background

Implements R6 (format-adaptive Studio for article, image, storyboard, and song/podcast/video formats) and closes feature G868 with build, package, and full gate verification. Current-tree premises: apps/board/src/desk/studio-panel.tsx:119-444 currently renders an article-centric split workbench with a 6-tile storyboard cap and no rendered image inside the lightbox; G866 adds workflow_run_id, /api/desk/runs/:runId/continue, and shared ExternalJobsPanel; docs/design/kk-desk-2-0-ui-ux-overhaul.md §4–§5 locks the format subcomponent split (studio-article.tsx, studio-image.tsx, studio-storyboard.tsx, studio-media.tsx). Depends on tasks 1, 2, and 3.

### Requirements

- [ ] R1. Split apps/board/src/desk/studio-panel.tsx into format-adaptive subcomponents: studio-article.tsx (live Markdown preview toggle, selection-triggered revision chat populating quote on textarea select, CoverCompositor + figures) and studio-image.tsx (prompt + image preset picker + generated gallery).
- [ ] R2. Implement studio-storyboard.tsx (full shot grid without the 6-tile cap + rendered shot frame image inside the lightbox alongside Revise/Regenerate) and studio-media.tsx for song, podcast, and video (HTML5 audio/video players bound to /api/desk/files/..., Spur workflow_run_id status + HITL continue control, and embedded shared ExternalJobsPanel).
- [ ] R3. Rebuild with bun scripts/build-board.ts, verify apps/board/tests/installed-board.test.ts and scripts/tests/board-package.test.ts (zero vendors/ refs, zero overflow, light/dark), and pass bun run gate (>= 90% per-file line and function coverage).

### Acceptance Criteria

- [ ] AC1 — Format-adaptive Studio for article, image, storyboard, and song, podcast, and video formats

```gherkin
Scenario: R6 Format-adaptive Studio for article, image, storyboard, and song, podcast, and video formats
  Given the operator opens an item in Media Desk Studio
  When the item output_type is article, image, storyboard, song, podcast, or video
  Then article renders live Markdown preview, selection-triggered revision chat, and cover and figure controls
  And image renders prompt and preset selection with a generated gallery, storyboard renders the full shot grid with rendered frame images in the lightbox, and song, podcast, and video render HTML5 audio or video players beside the Spur run, HITL continue, and shared ExternalJobsPanel GPU timeline
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

WHAT/WHY: Make Studio adapt cleanly to all six Media Desk formats without turning studio-panel.tsx into an untestable monolith.
WHERE: new apps/board/src/desk/{studio-article.tsx,studio-image.tsx,studio-storyboard.tsx,studio-media.tsx}, updated apps/board/src/desk/{studio-panel.tsx,view.ts}, apps/board/src/shared/board.css, apps/board/tests/.
Contracts: every subcomponent consumes @gobing-ai/spur/board/ui + DaisyUI + var(--color-spur-*); media URLs route through boardBasePath + /api/modules/kk-desk/api/desk/files/...; all write actions lock cleanly when disabled is true.
Authority: ADR-066, ADR-069, docs/design/kk-desk-2-0-ui-ux-overhaul.md §4–§5.

### Plan

1. Write failing unit tests in apps/board/tests/desk/view.test.ts for format-routing helpers, Markdown preview sanitization/rendering helpers, and media artifact extraction.
2. Implement studio-article.tsx, studio-image.tsx, studio-storyboard.tsx, and studio-media.tsx, and wire format dispatch in studio-panel.tsx.
3. Add scoped .kk-board-desk token CSS in board.css; run bun scripts/build-board.ts, installed-board.test.ts, board-package.test.ts, and full bun run gate.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
