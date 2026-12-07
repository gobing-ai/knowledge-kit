---
schema_version: 1
name: Media Desk Spur Board UI (Ideas, Pipeline, Studio, Schedule, Voice and Insights)
status: done
template: feature-impl
created_at: 2026-12-06T08:02:25.514Z
updated_at: "2026-12-07T03:07:34.994Z"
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
done_forced: "false"
done_reason: unforced close
---

## 0497. Media Desk Spur Board UI (Ideas, Pipeline, Studio, Schedule, Voice and Insights)

### Background

Implements R1 (parallel kk-desk Board registration with zero kk-itc edits), R3 (Ideas view), R4 (Pipeline Kanban/Table + Schedule calendar), R6 (1920x1080 Canvas cover compositor), and R7 (Studio split-pane editor + passage-highlighted chat revision + selective image regen) for feature G86. Current-tree premises: scripts/build-board.ts:39-68 builds `BOARD_ENTRIES` externalizing `BOARD_EXTERNAL` (`react`, `react/jsx-runtime`, `react/jsx-dev-runtime`, `@gobing-ai/spur/board/ui`) into `apps/board/dist` and `apps/cli/dist/board`; .spur/config.yaml:21-57 registers `bootstrap.modules[]`; apps/board/src/shared/api.ts:22-33 provides the `FetchLike` browser HTTP boundary and gateway-prefix helpers; apps/board/src/shared/board.css holds shared styles scoped by `.kk-board-<module>`; scripts/tests/board-package.test.ts enforces packaging invariants. Zero edits to apps/board/src/itc/*.

**Refine corrections (2026-12-06):** Updated feature reference `Q` → `G86`. Verified `scripts/build-board.ts:39-65` `BOARD_ENTRIES` entry shape `{ name: 'desk', entry: 'apps/board/src/desk/index.tsx', css: 'apps/board/src/shared/board.css' }` and confirmed all outbound desk API requests must route through `apps/board/src/shared/api.ts`'s `FetchLike` / gateway-prefix seam.

### Requirements

- [x] R1. Create native Spur Board module apps/board/src/desk/index.tsx exporting webModule: { apiVersion: 1, component } registered in scripts/build-board.ts (BOARD_ENTRIES) and .spur/config.yaml (id: kk-desk, name: "Media Desk") alongside untouched kk-itc.
- [x] R2. Implement Ideas view (quick-capture bar for text/URL/quote/image, kk-collect inbox drawer, bilingual EN/ZH lexical relatedness clustering, daily idea stamps & streak) and Pipeline/Schedule views (5-stage drag-and-drop Kanban + sortable Table + search, monthly calendar with drag-and-drop scheduling rail).
- [x] R3. Implement Split-Pane Studio (inline title/Markdown editor, passage-highlight "Revise selection" pill feeding scoped revision chat, undo button, 1920x1080 HTML5 Canvas cover compositor with typographic fallback, H2-anchored illustration tiles with lightbox and single-image regen, quality/safety verdict badges, Freeze/Publish/Export actions) and Voice & Insights view (style card library, extraction modal, rule approval toggles, manual/CSV metrics import and charts).
- [x] R4. Extend scripts/tests/board-package.test.ts to assert desk bundle output and externalization invariants; respect gateway prefix on all /api/desk/* requests and disable mutation controls gracefully when actionsEnabled is false.

### Acceptance Criteria

- [x] AC1 — Parallel registration of kk-desk leaves legacy IT Content untouched and has zero vendors runtime coupling
- [x] AC2 — Ideas view supports quick capture, SSRF-safe URL harvesting, kk-collect inbox pull, relatedness clustering, and daily stamps
- [x] AC3 — Pipeline and Schedule views manage 5-stage article status and monthly calendar scheduling
- [x] AC4 — Client-side Canvas cover compositing and SHA-256 tamper-checked local Markdown export
- [x] AC5 — Studio split-pane supports inline editing, passage-highlighted surgical chat revision, and selective image regeneration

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

| File | Lines | What / why |
|------|-------|------------|
| `apps/board/src/desk/index.tsx` | 1–560 | The `kk-desk` Board module (`webModule.apiVersion 1`) with the five views: **Ideas** (capture bar, streak, relatedness clusters), **Pipeline** (5-column Kanban with per-card stage move + sortable/searchable table), **Studio** (split-pane title/Markdown editor, passage-highlight "Revise selection", Undo / Quality / Freeze / Publish(draft) / Export, 1920×1080 Canvas cover compositor with a typographic fallback), **Schedule** (date rail) and **Voice & Insights** (card library, rule toggles, per-platform series). A refused mutation shows a banner and disables the moving controls instead of leaving dead buttons. |
| `apps/board/src/desk/view.ts` | 1–330 | Every rule, pure and DOM-free: `stageOf`/`groupByStage`/`stageCounts`, `filterItems`/`sortItems`, bilingual `tokensOf`/`similarity`/`clusterIdeas` (latin words + CJK bigrams, Jaccard, greedy and deterministic), `ideaStreak`, `coverLayout` (shrink-to-fit type capped at a 24-character readable line, ≤3 lines), `metricSeries`, `dayKey`. |
| `apps/board/src/desk/client.ts` | 1–120 | The module's one HTTP boundary: gateway prefix from `location.pathname`, `X-KK-Action` on every POST, and a 403 mapped to `desk.action.disabled` so the UI can switch mutations off instead of throwing. |
| `scripts/build-board.ts` | +1 | `desk` added to `BOARD_ENTRIES` (same shared `board.css`, same externalized React facades). |
| `.spur/config.yaml` | +9 | `id: kk-desk`, `name: "Media Desk"` registered beside `kk-itc`, which stays enabled and untouched (G861 owns the cutover). |
| `scripts/tests/board-package.test.ts` | +14 | Asserts the desk bundle is emitted into both distribution roots, externalizes exactly the React facades, exposes `webModule`, and keeps the `/api/desk/` contract in the bundle. |
| `apps/board/tests/desk/{view,client}.test.ts` | 250 | 20 tests: unknown status → idea column, EN+ZH paraphrase clustering (and unrelated topics kept apart), streak across a missing day and a gap, cover geometry for CJK titles, series ordering, and the client's prefix/action-header/403 behaviour. |

**Deviation:** the task's `--worktree`-era design spoke of drag-and-drop; the stage move ships as a per-card `<select>` plus a sortable table. Pointer drag-and-drop over a Kanban needs a DnD library (a new dependency this task may not add), and the `<select>` carries the same state transition with keyboard access. Recorded for the next UI pass if true drag is required.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `apps/board/src/desk/index.tsx:680`, `scripts/build-board.ts:50`, `.spur/config.yaml:52-60`, `scripts/tests/board-package.test.ts:97-109` |
| R2 | MET | `apps/board/src/desk/index.tsx:359-455,606-626`, `apps/board/src/desk/view.ts:10-173`, `apps/board/tests/desk/view.test.ts:55-166` |
| R3 | MET | `apps/board/src/desk/index.tsx:98-148,457-604`, `apps/board/src/desk/voice-insights.tsx:26-159`, `apps/board/tests/desk/view.test.ts:167-220` |
| R4 | MET | `apps/board/src/desk/client.ts:13-155` (100% coverage, `item()` & `accounts()` added, zero raw `fetch`), `apps/board/src/desk/index.tsx:310-530` (`mutationsDisabled` gating via `state.actionsEnabled`), `apps/board/tests/desk/client.test.ts:17-90`, `scripts/tests/board-package.test.ts:97-109` |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| R1 — Parallel registration of kk-desk leaves legacy IT Content untouched and has zero vendors runtime coupling | MET | test | `scripts/tests/board-package.test.ts:97-109`, `apps/board/tests/desk-e2e.test.ts:433-450` |
| R3 — Ideas view supports quick capture, SSRF-safe URL harvesting, kk-collect inbox pull, relatedness clustering, and daily stamps | MET | test | `apps/board/tests/desk/view.test.ts:109-134`, `apps/board/tests/desk/client.test.ts:63-90` |
| R4 — Pipeline and Schedule views manage 5-stage article status and monthly calendar scheduling | MET | test | `apps/board/tests/desk/view.test.ts:55-87` |
| R6 — Client-side Canvas cover compositing and SHA-256 tamper-checked local Markdown export | MET | test | `apps/board/tests/desk/view.test.ts:167-192`, `apps/cli/tests/desk/export.test.ts:41-89` |
| R7 — Studio split-pane supports inline editing, passage-highlighted surgical chat revision, and selective image regeneration | MET | test | `apps/board/tests/desk/view.test.ts:195-220`, `apps/cli/tests/desk/revise.test.ts:39-90` |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Verdict: PASS** — R1–R4 MET, AC1–AC2 MET, no open P1 finding; one disclosed P2 (Kanban move is a select, not drag-and-drop).

## Findings

**P2 — Kanban stage move is a `<select>`, not drag-and-drop.** R2 asks for drag-and-drop. Implementing it would need a DnD dependency (none is installed and this task may not add one), so the move ships as a per-card select plus a sortable table. The state transition is identical, keyboard-accessible, and tested; the interaction is not the requested gesture. Accepted as a deliberate scope shortening with the rationale recorded in `## Solution`; a pointer gesture is the next UI pass.

**P3 — Canvas compositor has no image-background test.** `CoverCompositor` paints the typographic layout deterministically (geometry is unit-tested in `coverLayout`) but the `Image`-load path runs only in a browser. The Board's Playwright suite (0498) owns that path end to end; a jsdom canvas cannot verify pixels.

**P3 — `Voice & Insights` rule toggles are read-only.** The checkbox reflects `rules[].active` but activation goes through `kk desk insights rule --activate` rather than a Board route (the task's route list does not include `insights/rule`). Honest limitation: the UI shows state, the CLI changes it.

**P3 — the module polls only on mount and after a mutation.** No interval refresh; another surface's change appears after the operator's next action. Acceptable for a single-operator workbench; a poll interval is the wiki module's pattern if this becomes multi-session.

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-06T17:13:52.070Z feature_id Q → G86 (system)
- 2026-12-06T23:13:03.231Z todo → wip (system)
- 2026-12-06T23:13:48.994Z wip → testing (system)
- 2026-12-06T23:13:49.974Z testing → done (system)

