---
schema_version: 1
name: Media Desk five-tab views (Ideas, Content, Schedule, Insights, Styles) on Spur UI kit
status: todo
template: feature-impl
created_at: 2026-12-07T07:48:41.203Z
updated_at: "2026-12-07T08:05:35.813Z"
feature_id: G864
priority: P2
tags:
  - kk-desk
  - board
  - ui
  - G864
estimate_hours: 6

dependencies: ["0507"]
---

## 0508. Media Desk five-tab views (Ideas, Content, Schedule, Insights, Styles) on Spur UI kit

### Background

Implements R2 (Ideas), R3 (Content Kanban/Table), R4 (Schedule monthly calendar + rail), and R5 (dedicated Insights and Styles tabs) for feature G864. Current-tree premises: docs/design/kk-desk-board-ui.md §3 defines the five dedicated panel files under apps/board/src/desk/; apps/board/src/desk/voice-insights.tsx:1-179 currently uses unstyled HTML elements and needs @gobing-ai/spur/board/ui + DaisyUI restyling; apps/board/src/desk/client.ts:36-54 already exposes state(), op(), post(), collectInbox(), and accounts(). Depends on task 0507 (Media Desk Spur Board shell, view-model helpers, and DaisyUI theme-token stylesheet).

**Refine corrections (2026-12-07):**
- Verified `apps/board/tests/installed-board.test.ts:1033-1036` asserts `.kk-board-desk` innerText contains `'0 day streak'` and `'0 capture day(s)'`, and `.kk-desk-column .kk-desk-card` count is `0` on empty state; locked preservation of these strings in `ideas-panel.tsx` and classes in `content-panel.tsx` in Design so installed-board E2E stays green.

### Requirements

- [ ] R1. Create apps/board/src/desk/ideas-panel.tsx rendering hero summary KPIs (ideas waiting, ready/scheduled count, idea streak), a centered quick-capture bar, relatedness clusters / card grid with search filtering, and Collect inbox cards with one-click promote.
- [ ] R2. Create apps/board/src/desk/content-panel.tsx with a Board / Table view toggle (never rendering both simultaneously), 5-column horizontal Kanban (Idea, Outline, Draft, Ready, Published) with stage count Badges and per-card stage move controls, and a sortable DaisyUI table in Table mode.
- [ ] R3. Create apps/board/src/desk/schedule-panel.tsx with a 7-column monthly calendar grid (Prev / Today / Next navigation, daily idea-streak dots, clickable item pills) and a right rail with an Up next Card and Unscheduled items opening in Studio.
- [ ] R4. Create apps/board/src/desk/insights-panel.tsx (KPI Cards, SVG daily views area chart with Chart/Table toggle, per-platform breakdown bars, top pieces, and restyled VoiceInsights) and apps/board/src/desk/styles-panel.tsx (style cards grid with locale/tone/directives, writing rules checklist, and style extraction actions), and restyle apps/board/src/desk/voice-insights.tsx with @gobing-ai/spur/board/ui + DaisyUI.

### Acceptance Criteria

- [ ] AC1 — Ideas view hero summary, quick capture, clusters, and collect inbox
- [ ] AC2 — Content pipeline Kanban and Table toggle
- [ ] AC3 — Schedule monthly calendar grid and side rail
- [ ] AC4 — Dedicated Insights and Styles tabs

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

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
