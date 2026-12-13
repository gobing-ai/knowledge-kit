---
schema_version: 1
name: Insights TimeRangePresets, CSV/manual modals, Learn rules, and Channels & Bots cards
status: done
template: feature-impl
created_at: 2026-12-08T00:21:57.908Z
updated_at: "2026-12-12T03:32:38.440Z"
feature_id: G868
priority: P2
tags:
  - kk-desk
  - board
  - insights
  - G868
estimate_hours: 6

dependencies: ["0522"]
done_forced: "false"
done_reason: unforced close
---

## 0523. Insights TimeRangePresets, CSV/manual modals, Learn rules, and Channels & Bots cards

### Background

Implements R4 (Insights TimeRangePresets 7d|30d|90d, CSV/manual metrics modals, Learn rules panel, and Channels & Bots readiness cards) for feature G868. Current-tree premises: apps/board/src/desk/insights-panel.tsx:64-202 renders 7d dailyViewBuckets, platformShares, topPieces, and VoiceInsights; apps/cli/src/board/desk.ts:768,833 mounts POST /api/desk/insights/import and /api/desk/insights/learn; G867 adds GET /api/desk/channels; docs/design/kk-desk-2-0-ui-ux-overhaul.md §3 locks the Insights controls. Depends on task 0522 (Media Desk 2.0 shell polish, drag-and-drop Content Kanban, and interactive Schedule calendar).

**Refine corrections (2026-12-07):**
- Verified exact backend route contracts in `apps/cli/src/desk/schemas.ts:72,158` and `apps/cli/src/board/desk.ts:768,833`: `POST /api/desk/insights/import` is CSV-only (`{ csv: string }`, `.strict()`), whereas manual single-row metrics entry routes through `POST /api/desk/ops` with `{ op: 'metric.upsert', ... }`. The CSV modal must call `client.post('insights/import', { csv })` and the manual modal must call `client.op({ op: 'metric.upsert', ... })`.

### Requirements

- [x] R1. Add TimeRangePresets (7d | 30d | 90d) to apps/board/src/desk/insights-panel.tsx driving dailyViewBuckets(), KPI summary cards, and Chart/Table views.
- [x] R2. Add accessible Import CSV and Add manual metrics modals (role='dialog', DaisyUI form inputs) posting to /api/desk/insights/import via createDeskClient, plus a Learn rules card posting to /api/desk/insights/learn and surfacing suggested rules.
- [x] R3. Render Channels & Bots status cards consuming GET /api/desk/channels (degrading gracefully when unavailable) beside VoiceInsights, lock all mutating controls when disabled, and cover new view helpers in apps/board/tests/desk/view.test.ts.

### Acceptance Criteria

- [x] AC1 — Insights TimeRangePresets, CSV and manual metrics modals, Learn rules, and Channels and Bots cards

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

Insights is now windowed, writable from the panel, and shows live channel readiness.

- `apps/board/src/desk/view.ts` — the analytics controls' pure side:
  - `TIME_RANGE_PRESETS` (`[7, 30, 90]`) and `timeRangeLabel` — one window drives the chart, the KPI
    cards and the table, so the labels can never claim `7d` while the chart renders 30;
  - `manualMetricPayload(form)` — builds the `metric.upsert` op and returns the single bad field
    instead of a server 400: platform required, `YYYY-MM-DD` day, every counter a non-negative
    integer ≤ `MANUAL_METRIC_LIMIT`, blank counting as zero. A hand-typed row goes through the ops
    plane, not the CSV route, because that route's body is one `csv` string and a second schema there
    would let the two paths drift;
  - `csvImportBody(text)` — trims, refuses an empty paste, and enforces the server's own
    `CSV_IMPORT_LIMIT` (200 000) in the browser;
  - `channelCards(rows)` — projects `/api/desk/channels` into the card shape verbatim (status and
    reason untouched, `—` when no bot is bound), never upgrading an unready channel.
- `apps/board/src/desk/insights-panel.tsx` — a `fieldset` of `7d/30d/90d` presets (`aria-pressed`)
  beside the chart/table toggle; **Import CSV** and **Add manual metrics** modals (`role="dialog"`,
  `aria-modal`, DaisyUI inputs, Close/Cancel) posting through `createDeskClient`; a **Learn rules**
  action that surfaces the proposed rules (stored inactive by the server) in a suggestions list; and a
  **Channels & bots** card grid beside `VoiceInsights` that degrades to a hint when the route fails or
  is empty. Every mutating control disables under `props.disabled` and while a request is in flight,
  and one `runMutation` seam owns the notice/error/refresh triad.
- `apps/board/tests/desk/view.test.ts` — a G868 R4 block: preset list and label, a 30-day bucket
  window, the valid form and each rejected field, the CSV trim/empty/limit cases, and the channel-card
  projection (ready vs needs-login, no-bot `—`, empty list).
- `docs/04_DESIGN.md`'s desk section gains the Insights controls line; `bun scripts/build-board.ts`
  rebuilt the assets.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `apps/board/src/desk/view.ts:960` `TIME_RANGE_PRESETS` + `:966` `timeRangeLabel`; `apps/board/src/desk/insights-panel.tsx` holds one `windowDays` state that feeds `dailyViewBuckets`, the two KPI labels (`Views (7d)` etc.) and the table through the same `buckets` memo, with a `fieldset` of `aria-pressed` preset buttons. Proven by `apps/board/tests/desk/view.test.ts` (preset list, label, a 30-day bucket window). Fix pass (2026-12-08 re-verify): the Platforms KPI and the top-pieces table ignored the preset (`platformShares(props.metrics)`); both now read `metricsInWindow(metrics, windowDays)` (`apps/board/src/desk/view.ts`, `insights-panel.tsx`), proven by 'scopes the platform KPI and top pieces to the same window as the chart' (window sum equals the chart's bucket sum; cumulative fold before windowing). |
| R2 | MET | `insights-panel.tsx` renders **Import CSV** and **Add manual metrics** as `role="dialog"`/`aria-modal` modals with DaisyUI inputs posting through `createDeskClient` (`insights/import` for the CSV, `ops metric.upsert` for a hand-typed row), plus **Learn rules** which posts `insights/learn` and lists the proposed rules. Validation is client-side and named: `manualMetricPayload` (platform, `YYYY-MM-DD`, non-negative integer counters, blank = 0) and `csvImportBody` (trim, empty, the server's 200 000 cap) — asserted in the G868 R4 block. |
| R3 | MET | `view.ts:1066` `channelCards` projects the channels route verbatim; the panel renders one card per channel (status badge + plugin + bound bot) and degrades to a hint on failure or an empty list. Every mutating control (presets excluded — they are local) disables under `props.disabled` and while `busy`, and all writes go through the single `runMutation` seam that maps a refusal to an inline error and refreshes on success. Proven by the `channelCards` tests (ready vs needs-login, no-bot `—`, empty). |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| R4 Insights TimeRangePresets, CSV/manual modals, Learn rules, Channels and Bots cards | MET | test | `apps/board/tests/desk/view.test.ts` (G868 R4 block) + `apps/board/src/desk/insights-panel.tsx` under `.spur/run/0523-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)` |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Verdict:** PASS

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `apps/board/src/desk/view.ts:960` `TIME_RANGE_PRESETS` + `:966` `timeRangeLabel`; `apps/board/src/desk/insights-panel.tsx` holds one `windowDays` state that feeds `dailyViewBuckets`, the two KPI labels (`Views (7d)` etc.) and the table through the same `buckets` memo, with a `fieldset` of `aria-pressed` preset buttons. Proven by `apps/board/tests/desk/view.test.ts` (preset list, label, a 30-day bucket window). |
| R2 | MET | `insights-panel.tsx` renders **Import CSV** and **Add manual metrics** as `role="dialog"`/`aria-modal` modals with DaisyUI inputs posting through `createDeskClient` (`insights/import` for the CSV, `ops metric.upsert` for a hand-typed row), plus **Learn rules** which posts `insights/learn` and lists the proposed rules. Validation is client-side and named: `manualMetricPayload` (platform, `YYYY-MM-DD`, non-negative integer counters, blank = 0) and `csvImportBody` (trim, empty, the server's 200 000 cap) — asserted in the G868 R4 block. |
| R3 | MET | `view.ts:1066` `channelCards` projects the channels route verbatim; the panel renders one card per channel (status badge + plugin + bound bot) and degrades to a hint on failure or an empty list. Every mutating control (presets excluded — they are local) disables under `props.disabled` and while `busy`, and all writes go through the single `runMutation` seam that maps a refusal to an inline error and refreshes on success. Proven by the `channelCards` tests (ready vs needs-login, no-bot `—`, empty). |

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| R4 Insights TimeRangePresets, CSV/manual modals, Learn rules, Channels and Bots cards | MET | test + static-ref | `apps/board/tests/desk/view.test.ts` (G868 R4 block) + `apps/board/src/desk/insights-panel.tsx` under `.spur/run/0523-check-receipt.json (receipt LOST with its gitignored .spur/run plane, ADR-131)` |

**SECUA**

- **Security** — every write goes through the desk client (gateway prefix, `X-KK-Action`, 403→lock); the manual form cannot produce a payload the server schema rejects, and the CSV never leaves the browser above the server's own size cap.
- **Error handling** — a bad field names itself (`platform is required`, `day must be YYYY-MM-DD`, `views must be 0…1000000000`) instead of a 400 round trip; a failed channels read degrades to a hint; a refused mutation surfaces the server's message and keeps the modal open with the operator's input.
- **Correctness** — one `windowDays` feeds chart, KPI and table, so the three cannot disagree; `channelCards` copies the reported status verbatim, so a `needs-login` channel never renders as ready; the manual path writes `metric.upsert` (the ops plane) while CSV uses `insights/import`, matching the two shipped routes rather than inventing a third.
- **Usability** — the modal names its close control (`aria-label="Close …"`), the presets show which window is active, and the Learn result says how many proposals landed and that they are stored inactive.
- **Accessibility** — presets are a `fieldset`/`legend` with `aria-pressed` buttons (Biome's `useSemanticElements` was satisfied by that, not suppressed), the modals are `role="dialog"` with `aria-modal`, and every input has a visible label.

**Architecture** — the panel/view split holds: validation, projection and window helpers are pure functions in `view.ts` (the file the unit tests load), the panel only renders state and calls the client seam. `VoiceInsights` and the G867 channels route are consumed unchanged.

**Findings**

- P3 · noted, no change · the manual-metrics platform `<select>` lists the canonical ids inline (`xhs`, `wechatmp`, `juejin`, `medium`, `x`, `manual`) rather than the live catalog, because the panel already has `client.channels()` only asynchronously and the connect form in `VoiceInsights` (G867) owns the dynamic catalog. Wiring this select to the same catalog is a one-line follow-up once the two panels share state.
- P3 · noted, no change · `Learn rules` refreshes the shell's config so the Styles tab sees the new inactive rules; promoting one still requires the Styles panel's activation control (0524's editable rules), which is the next task in this batch.

**Review surface** — host-inline run: reviewer and implementer are the same session; no source edits were made during this review pass.

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-08T06:13:56.109Z todo → wip (system)
- 2026-12-08T06:14:42.617Z wip → testing (system)
- 2026-12-08T06:14:44.885Z testing → done (system)

