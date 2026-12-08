---
schema_version: 1
name: Insights TimeRangePresets, CSV/manual modals, Learn rules, and Channels & Bots cards
status: todo
template: feature-impl
created_at: 2026-12-08T00:21:57.908Z
updated_at: "2026-12-08T00:37:35.109Z"
feature_id: G868
priority: P2
tags:
  - kk-desk
  - board
  - insights
  - G868
estimate_hours: 6

dependencies: ["0522"]
---

## 0523. Insights TimeRangePresets, CSV/manual modals, Learn rules, and Channels & Bots cards

### Background

Implements R4 (Insights TimeRangePresets 7d|30d|90d, CSV/manual metrics modals, Learn rules panel, and Channels & Bots readiness cards) for feature G868. Current-tree premises: apps/board/src/desk/insights-panel.tsx:64-202 renders 7d dailyViewBuckets, platformShares, topPieces, and VoiceInsights; apps/cli/src/board/desk.ts:768,833 mounts POST /api/desk/insights/import and /api/desk/insights/learn; G867 adds GET /api/desk/channels; docs/design/kk-desk-2-0-ui-ux-overhaul.md §3 locks the Insights controls. Depends on task 0522 (Media Desk 2.0 shell polish, drag-and-drop Content Kanban, and interactive Schedule calendar).

**Refine corrections (2026-12-07):**
- Verified exact backend route contracts in `apps/cli/src/desk/schemas.ts:72,158` and `apps/cli/src/board/desk.ts:768,833`: `POST /api/desk/insights/import` is CSV-only (`{ csv: string }`, `.strict()`), whereas manual single-row metrics entry routes through `POST /api/desk/ops` with `{ op: 'metric.upsert', ... }`. The CSV modal must call `client.post('insights/import', { csv })` and the manual modal must call `client.op({ op: 'metric.upsert', ... })`.

### Requirements

- [ ] R1. Add TimeRangePresets (7d | 30d | 90d) to apps/board/src/desk/insights-panel.tsx driving dailyViewBuckets(), KPI summary cards, and Chart/Table views.
- [ ] R2. Add accessible Import CSV and Add manual metrics modals (role='dialog', DaisyUI form inputs) posting to /api/desk/insights/import via createDeskClient, plus a Learn rules card posting to /api/desk/insights/learn and surfacing suggested rules.
- [ ] R3. Render Channels & Bots status cards consuming GET /api/desk/channels (degrading gracefully when unavailable) beside VoiceInsights, lock all mutating controls when disabled, and cover new view helpers in apps/board/tests/desk/view.test.ts.

### Acceptance Criteria

- [ ] AC1 — Insights TimeRangePresets, CSV and manual metrics modals, Learn rules, and Channels and Bots cards

```gherkin
Scenario: R4 Insights TimeRangePresets, CSV and manual metrics modals, Learn rules, and Channels and Bots cards
  Given the operator selects the Insights tab in Media Desk
  When they switch TimeRangePresets between 7d, 30d, and 90d or submit CSV or manual metrics or trigger Learn rules
  Then the daily views chart, KPI cards, and table recompute for the selected window
  And CSV and manual modals post to /api/desk/insights/import, Learn rules surfaces actionable suggestions, and Channels and Bots cards display live readiness from /api/desk/channels
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

WHAT/WHY: Turn Insights from a read-only 7-day summary into a complete performance-and-learning loop with multi-window analysis, manual/CSV ingestion, rule learning, and live channel/bot health.
WHERE: apps/board/src/desk/{insights-panel.tsx,view.ts}, apps/board/src/shared/board.css, apps/board/tests/desk/view.test.ts.
Contracts: all mutations route through createDeskClient and disable when disabled is true; modals close cleanly via Close button or Escape; zero direct fetch; token-only CSS.
Authority: ADR-069, docs/design/kk-desk-2-0-ui-ux-overhaul.md §3.

### Plan

1. Write failing unit tests in apps/board/tests/desk/view.test.ts for 7d/30d/90d dailyViewBuckets windows and manual/CSV payload builders.
2. Implement TimeRangePresets, CSV/manual modals, Learn rules card, and Channels & Bots grid in apps/board/src/desk/insights-panel.tsx.
3. Run bun scripts/build-board.ts, focused board tests, and bun run lint.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
