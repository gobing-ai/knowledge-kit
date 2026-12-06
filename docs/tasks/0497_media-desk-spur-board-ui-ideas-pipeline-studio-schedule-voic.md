---
schema_version: 1
name: Media Desk Spur Board UI (Ideas, Pipeline, Studio, Schedule, Voice and Insights)
status: todo
template: feature-impl
created_at: 2026-12-06T08:02:25.514Z
updated_at: "2026-12-06T19:32:48.336Z"
feature_id: G86
priority: P1
tags:
  - kk-desk
  - board
  - ui
  - react
  - Q
estimate_hours: 8

dependencies: ["0494", "0495"]
---

## 0497. Media Desk Spur Board UI (Ideas, Pipeline, Studio, Schedule, Voice and Insights)

### Background

Implements R1 (parallel kk-desk Board registration with zero kk-itc edits), R3 (Ideas view), R4 (Pipeline Kanban/Table + Schedule calendar), R6 (1920x1080 Canvas cover compositor), and R7 (Studio split-pane editor + passage-highlighted chat revision + selective image regen) for feature G86. Current-tree premises: scripts/build-board.ts:39-68 builds `BOARD_ENTRIES` externalizing `BOARD_EXTERNAL` (`react`, `react/jsx-runtime`, `react/jsx-dev-runtime`, `@gobing-ai/spur/board/ui`) into `apps/board/dist` and `apps/cli/dist/board`; .spur/config.yaml:21-57 registers `bootstrap.modules[]`; apps/board/src/shared/api.ts:22-33 provides the `FetchLike` browser HTTP boundary and gateway-prefix helpers; apps/board/src/shared/board.css holds shared styles scoped by `.kk-board-<module>`; scripts/tests/board-package.test.ts enforces packaging invariants. Zero edits to apps/board/src/itc/*.

**Refine corrections (2026-12-06):** Updated feature reference `Q` → `G86`. Verified `scripts/build-board.ts:39-65` `BOARD_ENTRIES` entry shape `{ name: 'desk', entry: 'apps/board/src/desk/index.tsx', css: 'apps/board/src/shared/board.css' }` and confirmed all outbound desk API requests must route through `apps/board/src/shared/api.ts`'s `FetchLike` / gateway-prefix seam.

### Requirements

- [ ] R1. Create native Spur Board module apps/board/src/desk/index.tsx exporting webModule: { apiVersion: 1, component } registered in scripts/build-board.ts (BOARD_ENTRIES) and .spur/config.yaml (id: kk-desk, name: "Media Desk") alongside untouched kk-itc.
- [ ] R2. Implement Ideas view (quick-capture bar for text/URL/quote/image, kk-collect inbox drawer, bilingual EN/ZH lexical relatedness clustering, daily idea stamps & streak) and Pipeline/Schedule views (5-stage drag-and-drop Kanban + sortable Table + search, monthly calendar with drag-and-drop scheduling rail).
- [ ] R3. Implement Split-Pane Studio (inline title/Markdown editor, passage-highlight "Revise selection" pill feeding scoped revision chat, undo button, 1920x1080 HTML5 Canvas cover compositor with typographic fallback, H2-anchored illustration tiles with lightbox and single-image regen, quality/safety verdict badges, Freeze/Publish/Export actions) and Voice & Insights view (style card library, extraction modal, rule approval toggles, manual/CSV metrics import and charts).
- [ ] R4. Extend scripts/tests/board-package.test.ts to assert desk bundle output and externalization invariants; respect gateway prefix on all /api/desk/* requests and disable mutation controls gracefully when actionsEnabled is false.

### Acceptance Criteria

- [ ] AC1 — Parallel registration of kk-desk leaves legacy IT Content untouched and has zero vendors runtime coupling
- [ ] AC2 — Ideas view supports quick capture, SSRF-safe URL harvesting, kk-collect inbox pull, relatedness clustering, and daily stamps
- [ ] AC3 — Pipeline and Schedule views manage 5-stage article status and monthly calendar scheduling
- [ ] AC4 — Client-side Canvas cover compositing and SHA-256 tamper-checked local Markdown export
- [ ] AC5 — Studio split-pane supports inline editing, passage-highlighted surgical chat revision, and selective image regeneration

```gherkin
Scenario: R1 — Parallel registration of kk-desk leaves legacy IT Content untouched and has zero vendors runtime coupling
  Given the knowledge-kit workspace with existing kk-itc Board module, backend projection, and kk-article-generate workflow
  When the kk-desk Board module is built via bun scripts/build-board.ts and registered in .spur/config.yaml
  Then spur self serve mounts kk-desk alongside kk-itc at its own module route and /api/desk/* prefix
  And all legacy kk-itc files, routes, and workflows remain unmodified with zero runtime imports from vendors/

Scenario: R3 — Ideas view supports quick capture, SSRF-safe URL harvesting, kk-collect inbox pull, relatedness clustering, and daily stamps
  Given the kk-desk Ideas view with existing captured ideas and labeled items in .works/kk.db
  When the operator captures a new text idea, harvests a public article URL, and pulls a curated candidate from the kk-collect inbox
  Then each captured item is persisted with metadata, lexical relatedness surfaces top related existing ideas, and the day receives a daily idea stamp

Scenario: R4 — Pipeline and Schedule views manage 5-stage article status and monthly calendar scheduling
  Given multiple kk-desk items across idea, outline, draft, ready, and published stages
  When the operator moves an item across Kanban columns, switches to the sortable Table view, and schedules an item onto a date in the monthly Schedule calendar
  Then the item's status and scheduledAt timestamp update atomically through /api/desk/* and persist across reloads

Scenario: R6 — Client-side Canvas cover compositing and SHA-256 tamper-checked local Markdown export
  Given a produced article in Studio with coverText, cover image (or typographic fallback), and H2-anchored inline illustrations
  When the operator renders the 1920x1080 composited cover and triggers local folder export
  Then the exported folder contains the Markdown article with anchored images, composited cover, and recorded SHA-256 hashes
  And re-exporting after an external manual edit to the Markdown file backs up the hand-edited file before writing the new export

Scenario: R7 — Studio split-pane supports inline editing, passage-highlighted surgical chat revision, and selective image regeneration
  Given a produced article open in the kk-desk Studio split-pane
  When the operator edits Markdown inline, highlights a passage to request a chat revision, and requests regeneration of one specific inline illustration
  Then the chat revision applies targeted find-and-replace patches to the article without rewriting untouched sections
  And only the selected illustration regenerates while other visuals remain intact
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

WHAT/WHY: Build the interactive 5-view React creator workbench inside Spur Board so Robin can capture, draft, visually polish, revise, schedule, and publish articles without leaving the Board.
WHERE: new apps/board/src/desk/{index.tsx,desk-client.ts,related.ts,cover.ts,ideas.tsx,pipeline.tsx,studio.tsx,schedule.tsx,voice-insights.tsx}, additive types in apps/board/src/contracts.ts, scoped .kk-board-desk styles in apps/board/src/shared/board.css, additive entry in scripts/build-board.ts and .spur/config.yaml, additive check in scripts/tests/board-package.test.ts.
Contracts: desk-client.ts resolves /api/desk/* through apps/board/src/shared/api.ts (preserving gateway prefix) and attaches X-KK-Action: 1 on POSTs; related.ts computes lexical similarity (title x3, tags x2, body x1 using EN tokens + ZH bigrams); cover.ts composites 1920x1080 JPEG onto offscreen Canvas with Noto/Songti bold title + bottom dark gradient scrim (or purple-coral gradient fallback if no cover image); all UI mutation controls check state.actionsEnabled and display read-only notice when false.
Authority: ADR-035, ADR-069, docs/design/kk-desk-article-workbench.md §1, §5. Write unit tests for related.ts/view helpers and update board-package.test.ts before building.

### Plan

1. Add failing tests for lexical relatedness scoring (EN + ZH bigrams) and extend scripts/tests/board-package.test.ts for the desk bundle.
2. Implement apps/board/src/desk/{desk-client.ts,related.ts,cover.ts,ideas.tsx,pipeline.tsx,studio.tsx,schedule.tsx,voice-insights.tsx,index.tsx} and scoped .kk-board-desk CSS in apps/board/src/shared/board.css.
3. Register desk in scripts/build-board.ts and .spur/config.yaml; run bun scripts/build-board.ts.
4. Verify board-package.test.ts, bun run lint, and confirm apps/board/src/itc/* has zero diff.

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

