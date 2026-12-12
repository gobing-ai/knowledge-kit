---
schema_version: 1
name: Media Desk 2.0 shell polish, drag-and-drop Content Kanban, and interactive Schedule calendar
status: done
template: feature-impl
created_at: 2026-12-08T00:21:57.900Z
updated_at: "2026-12-12T03:32:37.275Z"
feature_id: G868
priority: P2
tags:
  - kk-desk
  - board
  - ui
  - G868
estimate_hours: 6

done_forced: "false"
done_reason: unforced close
---

## 0522. Media Desk 2.0 shell polish, drag-and-drop Content Kanban, and interactive Schedule calendar

### Background

Implements R1 (unified Media Desk shell with output_type filter, dismissible notices, and accurate contextual error hints), R2 (Content drag-and-drop Kanban + working Board sort + tag/format filters + status badges), and R3 (interactive Schedule calendar keyed on scheduled_at/published_at with drag/click scheduling) for feature G868. Current-tree premises: apps/board/src/desk/index.tsx:229-315 owns the ModuleShell/ModuleHeader/ModuleTabs chrome; apps/board/src/desk/content-panel.tsx:34-146 renders Board/Table modes; apps/board/src/desk/schedule-panel.tsx:42-163 renders the 7-col month calendar and rail; apps/board/tests/installed-board.test.ts:1033-1036,1109-1155 enforce empty-state text, .kk-desk-column/.kk-desk-card classes, and zero horizontal overflow; docs/design/kk-desk-2-0-ui-ux-overhaul.md §2 locks the shell, Kanban, and Schedule contracts.

**Refine corrections (2026-12-07):**
- Verified `DeskItemPatchSchema` (`apps/cli/src/desk/schemas.ts:53`) is `.strict()` and `scheduledAt`/`publishedAt`/`outputType` are introduced by sibling feature `G865`; ensure `DeskViewItem` treats `outputType`, `scheduledAt`, and `publishedAt` as optional (defaulting to `'article'` and `updatedAt`) so `0522` compiles and passes tests both before and after `G865` lands.

### Requirements

- [x] R1. Add an output_type filter (all, article, image, storyboard, song, podcast, video) in ModuleHeader.filters (hash-persisted), dismissible status notices, and pure errorHintFor() contextual Diagnostic hints in apps/board/src/desk/{index.tsx,view.ts}.
- [x] R2. Upgrade apps/board/src/desk/content-panel.tsx with HTML5 drag-and-drop Kanban stage moves (retaining accessible select fallback and .kk-desk-column/.kk-desk-card), working Board sort inside each column, tag/format filter chips, and format/stage Badges.
- [x] R3. Upgrade apps/board/src/desk/{schedule-panel.tsx,view.ts} so monthGrid() and scheduleRail() key on scheduledAt/publishedAt (falling back to updatedAt) and support drag-and-drop or click scheduling/unscheduling via createDeskClient, plus unit tests in apps/board/tests/desk/view.test.ts.

### Acceptance Criteria

- [x] AC1 — Unified Media Desk shell with output_type filter, dismissible notices, and accurate error hints
- [x] AC2 — Content drag-and-drop Kanban with working Board sort, tag and format filters, and status badges
- [x] AC3 — Interactive Schedule calendar keyed on scheduled_at and published_at with drag and click scheduling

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

The 2.0 shell, Content Kanban and Schedule calendar are interactive, and every rule is a pure
function the view tests prove.

- `apps/board/src/desk/view.ts` — the shell's filter state and the schedule keying:
  - `DeskOutputFilter` + `OUTPUT_FILTER_LABELS` (`All formats` first), `outputTypeOf` (defaults to
    `article`, the store column's default), `filterByOutputType`;
  - `parseDeskHash`/`deskHash` carry `&type=<format>` (omitted at `all`, so an old link keeps its
    shape; an unknown value falls back to `all`), and `DeskLocation` gains `outputType`;
  - `parseTags`/`availableTags`/`filterByTags` and `contentFilters` — search → format → tags → sort in
    one path, so the Kanban and the table cannot disagree;
  - `errorHintFor` classifies the failure instead of one generic sentence: `desk.action.disabled`
    (name the flag), offline/network text, `desk.runner.unavailable`/503, 400 payload refusals, 404
    → reload, and any other code echoes the server message;
  - `scheduleDayOf` (`scheduledAt` → `publishedAt` → `updatedAt`), `schedulePatch('YYYY-MM-DD'|null)`
    (local noon, refuses a malformed or impossible date) and `monthGrid`/`scheduleRail` re-keyed on
    the slot: pills land on the slot day, `upNext` is the slotted publish queue soonest-first, and
    everything unslotted or unpublished is `unscheduled`.
- `apps/board/src/desk/index.tsx` — the format `<select>` beside the search input, hash-persisted
  through the location (and preserved across tab switches), one `contentFilters` call feeding every
  tab, dismissible notice (`aria-label="Dismiss notice"`), the classified `Diagnostic.hint`, and the
  `scheduleItem` mutation that writes the slot through the same guarded `run` seam as every other
  write.
- `apps/board/src/desk/content-panel.tsx` — HTML5 drag-and-drop across the five columns (drag a card,
  drop it on a column → `stage` update) with the accessible `<select>` fallback kept, `.kk-desk-column`
  / `.kk-desk-card` classes unchanged (the installed-board invariant), per-column `sortItems`, tag
  chips from `availableTags`, and format + stage `Badge`s on every card. Drag handlers sit on the
  card `<button>`, not the `<li>`, so `noStaticElementInteractions` stays satisfied.
- `apps/board/src/desk/schedule-panel.tsx` — pills render on their slot/publication day and carry the
  day (or `published`) as a badge; an unpublished pill can be dragged onto a day cell, and because a
  static `<td>` cannot own a click handler (`useKeyWithClickEvents`), the keyboard/touch path is a
  real `Set` button inside each cell while a pill is picked. A pill's `×` clears the slot. Everything
  disables when `board.actions.enabled` is false.
- Tests: `apps/board/tests/desk/view.test.ts` adds a G868 block (hash round-trip incl. `type`
  fallback, format filter, tag chips and AND-composition, contextual hints for all five cases, slot
  precedence, a pill on its `scheduled_at` day rather than its edit day, the slot-driven rail, and
  `schedulePatch` set/clear/refuse), and the two pre-existing hash/rail assertions were updated to the
  new contract the design specifies.
- `docs/04_DESIGN.md` documents the hash parameters, the Kanban interactions, the calendar keying and
  the classified hints; `bun scripts/build-board.ts` rebuilt the assets.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `apps/board/src/desk/view.ts:229` `DeskOutputFilter` + `:232` `OUTPUT_FILTER_LABELS`, `:244` `filterByOutputType`, `:307` `errorHintFor`; `parseDeskHash`/`deskHash` carry `&type=` (omitted at `all`, unknown → `all`); `apps/board/src/desk/index.tsx` renders the format `<select>` in `ModuleHeader.filters`, keeps it across tab switches (`openTab` preserves `outputType`), and the notice is dismissible (`aria-label="Dismiss notice"`). Proven by `apps/board/tests/desk/view.test.ts` (G868 R1 block: hash round-trip and fallback, format filter incl. the `article` default, all five hint cases). Fix pass (2026-12-08 re-verify): the shell dropped the refusal `code` (`errorHintFor({message})`), so a lock or a 400 payload got the generic hint; the error state now carries `{code, message}` (`apps/board/src/desk/index.tsx:67`, `run()` and `errorHintFor(error)`), and Schedule takes the filtered `visible` set like every item view. Wiring asserted in `apps/board/tests/desk/view.test.ts` (contextual error hints block). |
| R2 | MET | `apps/board/src/desk/content-panel.tsx` — `draggable` cards with `onDragStart`/`onDragOver`/`onDrop` calling `onMove(id, stage)` (a `stage` update through the shell seam), both disabled under `props.disabled`; the `<select>` fallback and `.kk-desk-column`/`.kk-desk-card` classes are unchanged; each column renders `sortItems(groups[stage], sortKey)`; tag chips come from `availableTags` + `filterByTags` and every card shows format + stage `Badge`s. Proven by the G868 R2 block (tag inventory, AND-composition of search+format+tags+sort, tag-only filtering). Fix pass (2026-12-08): `onDragStart` now sets `dataTransfer.setData('text/plain', id)` — without it Firefox never starts the drag (`apps/board/src/desk/content-panel.tsx`); asserted by the 'drag sources (G868 R2/R3)' test. |
| R3 | MET | `apps/board/src/desk/view.ts:742` `scheduleDayOf`, `:758` `schedulePatch`, re-keyed `monthGrid`/`scheduleRail` (slot day, slot-driven `upNext`, unslotted/unpublished → `unscheduled`); `apps/board/src/desk/schedule-panel.tsx` drags rail entries or a pill onto a day cell (or uses the per-cell `Set` button), clears via the pill's `×`, and persists through `onSchedule` → `client.op({op:'item.update', patch:{scheduledAt}})`. Proven by the G868 R3 block (slot precedence, pill on `scheduled_at` not the edit day, rail split, `schedulePatch` set/clear/refuse). Fix pass (2026-12-08): the three Schedule drag sources (month pill, Up next, Unscheduled) set the same payload (`apps/board/src/desk/schedule-panel.tsx`); same test. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| R1 Unified shell with output_type filter, dismissible notices, accurate error hints | MET | test | `apps/board/tests/desk/view.test.ts` under `.spur/run/0522-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)` |
| R2 Content drag-and-drop Kanban with Board sort, tag/format filters, status badges | MET | test | same file (filter helpers) + `apps/board/src/desk/content-panel.tsx` |
| R3 Interactive Schedule calendar keyed on scheduled_at/published_at | MET | test | same file (keying) + `apps/board/src/desk/schedule-panel.tsx` |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Verdict:** PASS

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `apps/board/src/desk/view.ts:229` `DeskOutputFilter` + `:232` `OUTPUT_FILTER_LABELS`, `:244` `filterByOutputType`, `:307` `errorHintFor`; `parseDeskHash`/`deskHash` carry `&type=` (omitted at `all`, unknown → `all`); `apps/board/src/desk/index.tsx` renders the format `<select>` in `ModuleHeader.filters`, keeps it across tab switches (`openTab` preserves `outputType`), and the notice is dismissible (`aria-label="Dismiss notice"`). Proven by `apps/board/tests/desk/view.test.ts` (G868 R1 block: hash round-trip and fallback, format filter incl. the `article` default, all five hint cases). |
| R2 | MET | `apps/board/src/desk/content-panel.tsx` — `draggable` cards with `onDragStart`/`onDragOver`/`onDrop` calling `onMove(id, stage)` (a `stage` update through the shell seam), both disabled under `props.disabled`; the `<select>` fallback and `.kk-desk-column`/`.kk-desk-card` classes are unchanged; each column renders `sortItems(groups[stage], sortKey)`; tag chips come from `availableTags` + `filterByTags` and every card shows format + stage `Badge`s. Proven by the G868 R2 block (tag inventory, AND-composition of search+format+tags+sort, tag-only filtering). |
| R3 | MET | `apps/board/src/desk/view.ts:742` `scheduleDayOf`, `:758` `schedulePatch`, re-keyed `monthGrid`/`scheduleRail` (slot day, slot-driven `upNext`, unslotted/unpublished → `unscheduled`); `apps/board/src/desk/schedule-panel.tsx` drags rail entries or a pill onto a day cell (or uses the per-cell `Set` button), clears via the pill's `×`, and persists through `onSchedule` → `client.op({op:'item.update', patch:{scheduledAt}})`. Proven by the G868 R3 block (slot precedence, pill on `scheduled_at` not the edit day, rail split, `schedulePatch` set/clear/refuse). |

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| R1 Unified shell with output_type filter, dismissible notices, accurate error hints | MET | test | `apps/board/tests/desk/view.test.ts` under `.spur/run/0522-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)` |
| R2 Content drag-and-drop Kanban with Board sort, tag/format filters, status badges | MET | test + static-ref | same file (filter helpers) + `apps/board/src/desk/content-panel.tsx` |
| R3 Interactive Schedule calendar keyed on scheduled_at/published_at | MET | test + static-ref | same file (keying) + `apps/board/src/desk/schedule-panel.tsx` |

**SECUA**

- **Security** — every write still goes through the shell's guarded `run` (`X-KK-Action`, origin check, 403→lock mapping); the calendar sends only `{op:'item.update', id, patch:{scheduledAt}}` and `schedulePatch` refuses a malformed or impossible date instead of writing an invalid instant.
- **Error handling** — the five classified hints replace the single generic line (that was the whole point of `errorHintFor`), and a bad date throws with the expected shape rather than persisting garbage.
- **Correctness** — one `contentFilters` path feeds both Kanban and table, so the two modes cannot disagree; `upNext` now requires a slot, so a `ready` item with no date no longer claims to be "next"; a published pill is inert (history, not a plan).
- **Accessibility** — the day cell stays a `<td>`; the click path is a real `Set` button, and the drag handle is the card/pill `<button>`. That is what `useKeyWithClickEvents`/`noStaticElementInteractions` demanded, and the `<select>` fallback keeps the Kanban operable without a mouse.
- **Usability** — the format filter survives reload and Back (hash-persisted) and a tab switch no longer silently resets it.

**Architecture** — the panel/view split is preserved: every new rule is a pure function in `view.ts` (the only file the unit tests load), while the panels own rendering and the shell owns the mutation seam. No new dependency, no new HTTP call, no change to `createDeskClient`.

**Findings**

- P3 · fixed in this pass · the first cut put the click-to-schedule handler on the `<td>` and the drag handlers on a `<span>` pill, which Biome refused as static-element interactions; the day now renders a real `Set` button while picked and the drag handle moved onto the pill's own button.
- P3 · deferred to 0523/0525 · Insights' `7d|30d|90d` presets and the format-adaptive Studio split are specified in the same design doc but belong to those tasks; this batch's 0522 does not touch them.
- P3 · noted, no change · `deskHash` emits `tab, item, type`; the design writes the order `tab, type, item`. `URLSearchParams` order is cosmetic and parsing is order-independent, so the two are interchangeable.

**Review surface** — host-inline run: reviewer and implementer are the same session; no source edits were made during this review pass.

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-08T06:10:09.732Z todo → wip (system)
- 2026-12-08T06:10:58.171Z wip → testing (system)
- 2026-12-08T06:10:59.697Z testing → done (system)

