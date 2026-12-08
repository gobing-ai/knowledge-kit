---
schema_version: 1
name: Styles & Presets editable writing rules, full style CRUD, and multi-format preset browsers
status: todo
template: feature-impl
created_at: 2026-12-08T00:21:57.909Z
updated_at: "2026-12-08T00:37:35.508Z"
feature_id: G868
priority: P2
tags:
  - kk-desk
  - board
  - styles
  - presets
  - G868
estimate_hours: 6

dependencies: ["0522"]
---

## 0524. Styles & Presets editable writing rules, full style CRUD, and multi-format preset browsers

### Background

Implements R5 (Styles & Presets editable writing rules, full style CRUD, and image/voice/music/video preset browsers) for feature G868. Current-tree premises: apps/board/src/desk/styles-panel.tsx:39-136 currently renders read-only style cards, read-only rule checkboxes, and a URL extract form; apps/cli/src/board/desk.ts handles /api/desk/ops and /api/desk/style/*; docs/design/kk-desk-2-0-ui-ux-overhaul.md §3 locks editable rules, style CRUD, and read-only GET /api/desk/presets. Depends on task 0522 (Media Desk 2.0 shell polish, drag-and-drop Content Kanban, and interactive Schedule calendar).

**Refine corrections (2026-12-07):**
- Verified `DeskOpSchema` (`apps/cli/src/desk/schemas.ts:46-72`) currently only defines `item.create`, `item.update`, `item.chat`, `production.start`, and `metric.upsert` — no `rule.*` or `style.*` ops exist yet. Task `0524` must therefore add the strict Zod ops (`rule.upsert`, `rule.delete`, `style.upsert`, `style.delete`) and handlers in `apps/cli/src/desk/schemas.ts` + `apps/cli/src/board/desk.ts` (persisting via `apps/cli/src/desk/config.ts`) alongside `GET /api/desk/presets`.

### Requirements

- [ ] R1. Upgrade apps/board/src/desk/styles-panel.tsx with editable writing rules (add rule, toggle active/inactive, delete rule) and full style card CRUD (create, edit, delete, plus existing URL extract) routed through createDeskClient.
- [ ] R2. Expose read-only GET /api/desk/presets in apps/cli/src/board/desk.ts (returning configured/shipped image, voice, music, and video presets) and client.presets() in apps/board/src/desk/client.ts, and render tabbed Image / Voice / Music / Video preset browsers in styles-panel.tsx.
- [ ] R3. Document GET /api/desk/presets in docs/04_DESIGN.md in the same commit, lock all mutations when disabled, and add unit tests covering preset projection and style/rule CRUD.

### Acceptance Criteria

- [ ] AC1 — Styles and Presets with editable writing rules, full style CRUD, and preset browsers

```gherkin
Scenario: R5 Styles and Presets with editable writing rules, full style CRUD, and preset browsers
  Given the operator selects the Styles tab in Media Desk
  When they add, toggle, or delete a writing rule, create, edit, or delete a style card, or switch between image, voice, music, and video preset browsers
  Then rule and style mutations persist through createDeskClient and disable cleanly when board.actions.enabled is false
  And each preset browser renders the available presets cleanly using @gobing-ai/spur/board/ui and --color-spur-* tokens
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

WHAT/WHY: Replace read-only style/rule stubs with full authoring-voice management and unified visibility into image, voice, music, and video presets.
WHERE: apps/cli/src/board/desk.ts, apps/board/src/desk/{client.ts,styles-panel.tsx}, apps/board/src/shared/board.css, docs/04_DESIGN.md, tests.
Contracts: GET /api/desk/presets is read-only and same-origin; all rule/style writes pass X-KK-Action: 1 and Zod validation; zero direct fetch; token-only CSS.
Authority: ADR-042, ADR-069, docs/design/kk-desk-2-0-ui-ux-overhaul.md §3.

### Plan

1. Write failing tests for GET /api/desk/presets, DeskClient.presets(), and style/rule CRUD actions.
2. Implement GET /api/desk/presets in apps/cli/src/board/desk.ts, extend apps/board/src/desk/client.ts, and upgrade apps/board/src/desk/styles-panel.tsx.
3. Update docs/04_DESIGN.md; run bun scripts/build-board.ts, focused tests, and bun run lint.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
