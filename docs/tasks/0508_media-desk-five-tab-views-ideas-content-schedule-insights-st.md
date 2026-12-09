---
schema_version: 1
name: Media Desk five-tab views (Ideas, Content, Schedule, Insights, Styles) on Spur UI kit
status: done
template: feature-impl
created_at: 2026-12-07T07:48:41.203Z
updated_at: "2026-12-07T08:43:08.389Z"
feature_id: G864
priority: P2
tags:
  - kk-desk
  - board
  - ui
  - G864
estimate_hours: 6

dependencies: ["0507"]
done_forced: "false"
done_reason: unforced close
---

## 0508. Media Desk five-tab views (Ideas, Content, Schedule, Insights, Styles) on Spur UI kit

### Background

Implements R2 (Ideas), R3 (Content Kanban/Table), R4 (Schedule monthly calendar + rail), and R5 (dedicated Insights and Styles tabs) for feature G864. Current-tree premises: docs/design/kk-desk-board-ui.md §3 defines the five dedicated panel files under apps/board/src/desk/; apps/board/src/desk/voice-insights.tsx:1-179 currently uses unstyled HTML elements and needs @gobing-ai/spur/board/ui + DaisyUI restyling; apps/board/src/desk/client.ts:36-54 already exposes state(), op(), post(), collectInbox(), and accounts(). Depends on task 0507 (Media Desk Spur Board shell, view-model helpers, and DaisyUI theme-token stylesheet).

**Refine corrections (2026-12-07):**
- Verified `apps/board/tests/installed-board.test.ts:1033-1036` asserts `.kk-board-desk` innerText contains `'0 day streak'` and `'0 capture day(s)'`, and `.kk-desk-column .kk-desk-card` count is `0` on empty state; locked preservation of these strings in `ideas-panel.tsx` and classes in `content-panel.tsx` in Design so installed-board E2E stays green.

### Requirements

- [x] R1. Create apps/board/src/desk/ideas-panel.tsx rendering hero summary KPIs (ideas waiting, ready/scheduled count, idea streak), a centered quick-capture bar, relatedness clusters / card grid with search filtering, and Collect inbox cards with one-click promote.
- [x] R2. Create apps/board/src/desk/content-panel.tsx with a Board / Table view toggle (never rendering both simultaneously), 5-column horizontal Kanban (Idea, Outline, Draft, Ready, Published) with stage count Badges and per-card stage move controls, and a sortable DaisyUI table in Table mode.
- [x] R3. Create apps/board/src/desk/schedule-panel.tsx with a 7-column monthly calendar grid (Prev / Today / Next navigation, daily idea-streak dots, clickable item pills) and a right rail with an Up next Card and Unscheduled items opening in Studio.
- [x] R4. Create apps/board/src/desk/insights-panel.tsx (KPI Cards, SVG daily views area chart with Chart/Table toggle, per-platform breakdown bars, top pieces, and restyled VoiceInsights) and apps/board/src/desk/styles-panel.tsx (style cards grid with locale/tone/directives, writing rules checklist, and style extraction actions), and restyle apps/board/src/desk/voice-insights.tsx with @gobing-ai/spur/board/ui + DaisyUI.

### Acceptance Criteria

- [x] AC1 — Ideas view hero summary, quick capture, clusters, and collect inbox
- [x] AC2 — Content pipeline Kanban and Table toggle
- [x] AC3 — Schedule monthly calendar grid and side rail
- [x] AC4 — Dedicated Insights and Styles tabs

```gherkin
Scenario: R2 Ideas view hero summary, quick capture, clusters, and collect inbox
  Given the operator selects the Ideas tab in Media Desk
  When desk state and the collect inbox load from /api/desk/state and /api/desk/collect-inbox
  Then the view displays hero summary metrics for ideas waiting, scheduled or ready items, and the current idea streak
  And the operator can capture a new idea via the quick-capture bar, filter ideas, inspect relatedness clusters, and promote collect inbox items

Scenario: R3 Content pipeline Kanban and Table toggle
  Given the operator selects the Content tab in Media Desk
  When items exist across stages idea, outline, draft, ready, and published
  Then the default Board mode renders a five-column horizontal Kanban layout with stage count badges and per-card stage move controls
  And switching to Table mode replaces the Kanban columns with a sortable table view rather than rendering both simultaneously

Scenario: R4 Schedule monthly calendar grid and side rail
  Given the operator selects the Schedule tab in Media Desk
  When the monthly calendar renders for the active month
  Then a seven-column month grid displays daily idea-streak indicators, item pills on their dates, and previous, today, and next month navigation
  And the right rail displays an Up next summary card and an Unscheduled list whose items open in Studio when clicked

Scenario: R5 Dedicated Insights and Styles tabs
  Given the operator navigates between the Insights and Styles tabs in Media Desk
  When the Insights tab is active
  Then it renders KPI summary cards, a daily views chart and table toggle, per-platform breakdown bars, top pieces, and the connected-accounts VoiceInsights panel
  When the Styles tab is active
  Then it renders style cards with locale, tone, and directives, writing rules with active status, and style extraction actions without merging Insights into the same tab
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

WHAT/WHY: Replace the unstyled monolithic tabs in apps/board/src/desk/index.tsx with five focused, theme-aware panels matching the Media Desk workflow while keeping each file small enough to maintain >= 90% coverage.
WHERE: new apps/board/src/desk/{ideas-panel.tsx,content-panel.tsx,schedule-panel.tsx,insights-panel.tsx,styles-panel.tsx}, updated apps/board/src/desk/{voice-insights.tsx,index.tsx}.
Contracts: all panels consume @gobing-ai/spur/board/ui (Card, CardBody, Button, Badge, EmptyState, Diagnostic) and DaisyUI classes; all mutations route through createDeskClient and disable cleanly when mutationsDisabled is true; Insights and Styles are separate tabs; ideas-panel.tsx keeps the '<n> day streak' and '<n> capture day(s)' summary text and content-panel.tsx keeps .kk-desk-column / .kk-desk-card classes for apps/board/tests/installed-board.test.ts:1033-1036 compatibility.
Authority: ADR-069, docs/design/kk-desk-board-ui.md §2–§3.

### Plan

1. Implement ideas-panel.tsx and content-panel.tsx wired into apps/board/src/desk/index.tsx.
2. Implement schedule-panel.tsx, insights-panel.tsx, styles-panel.tsx, and restyle voice-insights.tsx.
3. Add/update unit tests covering all new panel helpers and state transitions.
4. Run bun scripts/build-board.ts, focused board tests, and bun run lint.

### Solution

What changed, by requirement:

**R1 — `apps/board/src/desk/ideas-panel.tsx` (160 lines).** Hero strip of three `Card`s (ideas waiting,
ready-or-published, capture streak) over `streak`/`stageOf` projections; centred quick-capture form
(`input` + kit `Button`, the shell's `onCreate`); relatedness card grid — one `Card` per `clusterIdeas`
cluster with a related-count `Badge`, its similarity score and the member buttons — filtered by the
shell's search; and the Collect inbox list, where `available: false` renders an explicit "store not
available" `EmptyState` instead of a misleading empty inbox and each card promotes through the shell.
The `N day streak · M capture day(s)` line the installed-Board E2E keys on is preserved verbatim.

**R2 — `apps/board/src/desk/content-panel.tsx` (146 lines).** One local `mode: 'board' | 'table'` state
drives a `Board`/`Table` `Button` pair (`aria-pressed`), so the two views are never rendered together.
Board mode is the five-column horizontal strip — `.kk-desk-column` per `DESK_STAGES` entry with a count
`Badge` and `.kk-desk-card` per item — plus the per-card stage `<select>` (hidden when mutations are
locked). Table mode replaces it with the DaisyUI `table` sorted by the shell's `sortKey`.

**R3 — `apps/board/src/desk/schedule-panel.tsx` (159 lines).** Its own month cursor
(`useState`, `shift`/`cursorOf` helpers) over `monthGrid`: Prev / Today / Next controls, a real `table`
with `<th scope="col">` weekday headers and one row per week, `.kk-desk-day` cells flagged `is-outside`
/ `is-today`, an accent streak dot on capture days, and each item as a clickable pill that opens Studio.
The rail is `scheduleRail`: an **Up next** `Card` (oldest `ready` first) and an **Unscheduled** `Card`
whose items also open Studio. Only `ready`/`published` items reach the grid, so the calendar and the
rail never contradict each other.

**R4 — `insights-panel.tsx` (202 lines), `styles-panel.tsx` (136 lines), `voice-insights.tsx` (restyled).**
Insights: three KPI `Card`s over `dailyViewBuckets`, a `Chart`/`Table` toggle over the same buckets
(inline SVG area path from the local `areaPath` helper — flat series draw on the baseline instead of
dividing by a zero maximum — or the DaisyUI table), `platformShares` as accent progress bars,
`topPieces` as a ranked list with a views `Badge`, then `VoiceInsights`. Styles: a card grid
(`Card`/`CardBody`, locale/builtin `Badge`s, tone, directives), the writing-rules checklist with an
`inactive` badge, and the extraction form that posts `style/extract` through the shell. `VoiceInsights`
keeps every `/api/desk/accounts/*` behaviour and its 403→lock mapping but now renders through
`Card`/`Button`/`Badge`/`Diagnostic` + DaisyUI controls, with each account as its own `AccountRow` card.

**Shell (`index.tsx`).** The inline panel bodies and the local `StageColumn` are gone: the module renders
`IdeasPanel`, `ContentPanel`, `SchedulePanel`, `InsightsPanel`, `StylesPanel` by tab id, gains the
Collect inbox state (`client.collectInbox()` in `refresh`, failure → `available: false`), and adds the two
mutations the panels hand back (`promoteInboxItem` → `item.create`, `extractStyle` → `style/extract`).
`metricSeries` left the shell because only Insights projects metrics.

**Stylesheet (`apps/board/src/shared/board.css:1307`).** The block is rewritten for the panel structure:
hero/KPI grid, capture row, idea card grid, cluster/inbox lists, the scrolling Kanban, the month `table`
(cell height, outside/today states, streak dot, item pill), the rail, the chart and platform bars, the
style grid and extraction form, the account cards and connect form, and the Studio split. Still
`.kk-board-desk`-scoped and still tokens only; the 960 px breakpoint collapses capture, Studio, schedule
and extraction to one column.

Verification: `spur task gate 0508 light` → PASS (format-lint:changed, rules:pre, typecheck ×2,
test:apps/board). Real-Chromium mount: `bun test apps/board/tests/installed-board.test.ts` → 24 pass /
0 fail, which asserts the five `[role="tab"]` strip, the `Media Desk` h1, the empty-workbench streak
strings and the `.kk-desk-column .kk-desk-card` absence on a cold store.

Deliberately out of scope (0509): `studio-panel.tsx`, the Studio hero header, and the live light/dark
Board walkthrough.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 — `ideas-panel.tsx`: hero KPIs (ideas waiting, ready/scheduled, streak), centred quick capture, relatedness clusters / card grid with search filtering, Collect inbox cards with one-click promote | MET | `apps/board/src/desk/ideas-panel.tsx:35-160` (hero `Card` grid `:43`; capture form `onCreate`; cluster `Card` grid with member buttons; inbox list whose `Promote to idea` `Button` calls `onPromote`); shell wiring `apps/board/src/desk/index.tsx:305-317`; search filtering enters through `filterItems` → `groups.idea` (`index.tsx:214-216`); promote keeps the collected URL (`index.tsx:250-255`) |
| R2 — `content-panel.tsx`: Board/Table toggle that never renders both, 5-column Kanban with stage count Badges and per-card stage move controls, sortable DaisyUI table in Table mode | MET | `apps/board/src/desk/content-panel.tsx:34-146` (`mode` state `:35`, `aria-pressed` toggle `:40-53`, Kanban only when `mode === 'board'` `:69`, `table` only in the else branch `:112`; count `Badge` per column; per-card `<select>` calling `onMove`) |
| R3 — `schedule-panel.tsx`: 7-column month grid (Prev/Today/Next, streak dots, clickable pills) + rail with Up next Card and Unscheduled items opening Studio | MET | `apps/board/src/desk/schedule-panel.tsx:36-159` (month cursor + `shift`/`cursorOf`; `monthGrid` over all items so streak dots count every capture day, pills narrowed by `isScheduled` `:44-47`; real 7-column `table` `:82-120`; Prev/Today/Next `:52-70`; rail from `scheduleRail` `:123-158`, both lists call `onOpen`) |
| R4 — `insights-panel.tsx` (KPI Cards, SVG area chart with Chart/Table toggle, platform bars, top pieces, restyled VoiceInsights) + `styles-panel.tsx` (style cards, rules checklist, extraction) + restyled `voice-insights.tsx` | MET | `apps/board/src/desk/insights-panel.tsx:64-202` (KPI `Card`s, `Chart`/`Table` toggle over `dailyViewBuckets`, `areaPath` `:46-62`, `platformShares` bars, `topPieces` list, `VoiceInsights` mount `:190-195`); `apps/board/src/desk/styles-panel.tsx:39-136` (card grid, rules with `inactive` badge, extraction form → `onExtract`); `apps/board/src/desk/voice-insights.tsx:72-217` (kit `Card`/`Button`/`Badge`/`Diagnostic` + DaisyUI controls, account behaviours unchanged) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — Ideas view hero summary, quick capture, clusters, and collect inbox | MET | command | `apps/board/src/desk/ideas-panel.tsx:35-160`; `/api/desk/state` + `/api/desk/collect-inbox` both load in `index.tsx:196-217`; string contract preserved: `bun test apps/board/tests/installed-board.test.ts` → 24 pass / 0 fail asserts `0 day streak` · `0 capture day(s)` inside `.kk-board-desk` |
| AC2 — Content pipeline Kanban and Table toggle | MET | command | `apps/board/src/desk/content-panel.tsx:69-146`; class contract preserved (`.kk-desk-column .kk-desk-card`); the installed-Board mount asserts that count is 0 on a cold store |
| AC3 — Schedule monthly calendar grid and side rail | MET | command | `bun test apps/board/tests/desk/view.test.ts` → 30 pass / 0 fail: `monthGrid` cases at `apps/board/tests/desk/view.test.ts:285-340` (Monday-first whole weeks, out-of-month padding, `isToday`, streak days, item placement) and `scheduleRail` at `:378-390`; the panel consumes them at `apps/board/src/desk/schedule-panel.tsx:44-158` |
| AC4 — Dedicated Insights and Styles tabs | MET | command | `apps/board/src/desk/insights-panel.tsx:64-202` and `apps/board/src/desk/styles-panel.tsx:39-136` are separate tab panels (`DESK_TABS` order, `index.tsx:325-352`); `Insights` never renders the styles list and vice versa; executable proof: `bun test apps/board/tests/desk/view.test.ts` → 30 pass / 0 fail (`platformShares` `:355-370`, `topPieces` `:372-390`) and `bun test apps/board/tests/installed-board.test.ts` → 24 pass / 0 fail (five `[role="tab"]` incl. Insights and Styles) |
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

- 2026-12-07T08:38:16.660Z todo → wip (system)
- 2026-12-07T08:43:07.371Z wip → testing (system)
- 2026-12-07T08:43:08.386Z testing → done (system)

