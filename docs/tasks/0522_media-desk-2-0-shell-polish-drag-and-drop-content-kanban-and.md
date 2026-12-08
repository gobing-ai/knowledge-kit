---
schema_version: 1
name: Media Desk 2.0 shell polish, drag-and-drop Content Kanban, and interactive Schedule calendar
status: todo
template: feature-impl
created_at: 2026-12-08T00:21:57.900Z
updated_at: "2026-12-08T00:37:34.329Z"
feature_id: G868
priority: P2
tags:
  - kk-desk
  - board
  - ui
  - G868
estimate_hours: 6

---

## 0522. Media Desk 2.0 shell polish, drag-and-drop Content Kanban, and interactive Schedule calendar

### Background

Implements R1 (unified Media Desk shell with output_type filter, dismissible notices, and accurate contextual error hints), R2 (Content drag-and-drop Kanban + working Board sort + tag/format filters + status badges), and R3 (interactive Schedule calendar keyed on scheduled_at/published_at with drag/click scheduling) for feature G868. Current-tree premises: apps/board/src/desk/index.tsx:229-315 owns the ModuleShell/ModuleHeader/ModuleTabs chrome; apps/board/src/desk/content-panel.tsx:34-146 renders Board/Table modes; apps/board/src/desk/schedule-panel.tsx:42-163 renders the 7-col month calendar and rail; apps/board/tests/installed-board.test.ts:1033-1036,1109-1155 enforce empty-state text, .kk-desk-column/.kk-desk-card classes, and zero horizontal overflow; docs/design/kk-desk-2-0-ui-ux-overhaul.md §2 locks the shell, Kanban, and Schedule contracts.

**Refine corrections (2026-12-07):**
- Verified `DeskItemPatchSchema` (`apps/cli/src/desk/schemas.ts:53`) is `.strict()` and `scheduledAt`/`publishedAt`/`outputType` are introduced by sibling feature `G865`; ensure `DeskViewItem` treats `outputType`, `scheduledAt`, and `publishedAt` as optional (defaulting to `'article'` and `updatedAt`) so `0522` compiles and passes tests both before and after `G865` lands.

### Requirements

- [ ] R1. Add an output_type filter (all, article, image, storyboard, song, podcast, video) in ModuleHeader.filters (hash-persisted), dismissible status notices, and pure errorHintFor() contextual Diagnostic hints in apps/board/src/desk/{index.tsx,view.ts}.
- [ ] R2. Upgrade apps/board/src/desk/content-panel.tsx with HTML5 drag-and-drop Kanban stage moves (retaining accessible select fallback and .kk-desk-column/.kk-desk-card), working Board sort inside each column, tag/format filter chips, and format/stage Badges.
- [ ] R3. Upgrade apps/board/src/desk/{schedule-panel.tsx,view.ts} so monthGrid() and scheduleRail() key on scheduledAt/publishedAt (falling back to updatedAt) and support drag-and-drop or click scheduling/unscheduling via createDeskClient, plus unit tests in apps/board/tests/desk/view.test.ts.

### Acceptance Criteria

- [ ] AC1 — Unified Media Desk shell with output_type filter, dismissible notices, and accurate error hints
- [ ] AC2 — Content drag-and-drop Kanban with working Board sort, tag and format filters, and status badges
- [ ] AC3 — Interactive Schedule calendar keyed on scheduled_at and published_at with drag and click scheduling

```gherkin
Scenario: R1 Unified Media Desk shell with output_type filter, dismissible notices, and accurate error hints
  Given the operator opens Media Desk in Spur Board
  When they filter by global search text or output_type (all, article, image, storyboard, song, podcast, video)
  Then every tab reflects the active filter consistently inside ModuleShell and ModuleHeader
  And status notices can be dismissed and error Diagnostics display accurate contextual hints for offline, 403 action-lock, or validation failures

Scenario: R2 Content drag-and-drop Kanban with working Board sort, tag and format filters, and status badges
  Given the operator selects the Content tab in Board mode
  When they drag a card to another stage column, change the sort key, or filter by tag or output_type
  Then dropping a card persists the stage move via createDeskClient (while retaining the accessible select fallback)
  And cards inside each column sort by the active sort key and display format and status badges

Scenario: R3 Interactive Schedule calendar keyed on scheduled_at and published_at with drag and click scheduling
  Given items with scheduled_at, published_at, or unscheduled status in Media Desk
  When the operator views the Schedule tab and drags or clicks an unscheduled item onto a calendar date
  Then calendar pills render on their scheduled_at or published_at date (falling back to updatedAt when unset)
  And drag or click scheduling persists the chosen date via createDeskClient and updates the Up next and Unscheduled rail
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

WHAT/WHY: Upgrade the shared shell, Content pipeline, and Schedule calendar into interactive daily-driver controls while keeping 100% @gobing-ai/spur/board/ui + DaisyUI + --color-spur-* token styling.
WHERE: apps/board/src/desk/{index.tsx,view.ts,content-panel.tsx,schedule-panel.tsx}, apps/board/src/shared/board.css, apps/board/tests/desk/view.test.ts.
Contracts: all drag/schedule controls disable when disabled (board.actions.enabled is false); zero hardcoded colors; preserve installed-board.test.ts empty-state and zero-overflow invariants.
Authority: ADR-069, docs/design/kk-desk-2-0-ui-ux-overhaul.md §1–§2.

### Plan

1. Write failing unit tests in apps/board/tests/desk/view.test.ts for output_type/tag filtering, errorHintFor(), and scheduledAt/publishedAt monthGrid() placement.
2. Implement view.ts helpers, shell output_type filter + dismissible notices in index.tsx, drag-and-drop + Board sort in content-panel.tsx, and interactive scheduling in schedule-panel.tsx.
3. Add scoped .kk-board-desk token CSS in board.css; run bun scripts/build-board.ts, focused tests, and bun run lint.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
