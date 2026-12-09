---
schema_version: 1
id: "G864"
name: "Media Desk Board UI Redesign"
status: done
priority: P2
tags: []
created_at: "2026-12-07T07:44:05.451Z"
updated_at: "2026-12-07T17:14:58.095Z"
---

# G864: Media Desk Board UI Redesign

## Goal

Rebuild the `kk-desk` (Media Desk) Spur Board module UI so it conforms to the native Spur Board shell and design system used by `Daily AI Voice` (`@gobing-ai/spur/board/ui`, DaisyUI base classes, and `--color-spur-*` theme tokens) while delivering the five-view Media Desk workflow (Ideas, Content, Schedule, Insights, Styles) and Studio split workbench inspired by `vendors/dsh-media-desk`, backed by the existing `/api/desk/*` APIs and free of any copied vendor code, styles, or sample assets.

## Scope

### In Scope
- Migrate `apps/board/src/desk/` to the Spur Board module layout contract (`ModuleShell`, `ModuleHeader`, `ModuleTabs`, `Card`, `CardBody`, `Button`, `Badge`, `Diagnostic`, `EmptyState`, `Loading` from `@gobing-ai/spur/board/ui`) and DaisyUI base classes.
- Add scoped `.kk-board.kk-board-desk` layout rules in `apps/board/src/shared/board.css` consuming only `--color-spur-*` theme tokens so light and dark modes stay consistent with `Daily AI Voice`.
- Deliver the five top-level tabs (**Ideas**, **Content**, **Schedule**, **Insights**, **Styles**) plus the **Studio** split workbench on item selection (conversational revision rail, hero header with cover preview & actions, side-by-side editor and 6-frame storyboard 2×3 grid + lightbox), using `vendors/dsh-media-desk` strictly as UX/layout reference.
- Preserve all `/api/desk/*` client/security invariants (`X-KK-Action: 1`, `boardBasePath`, 403 `desk.action.disabled` lock banner, zero direct `fetch`), update unit/package tests to meet the 90%/90% per-file coverage gate, and verify live rendering in Spur Board.

### Out of Scope
- Copying any source files, CSS, or sample media assets from `vendors/dsh-media-desk`.
- Adding a new CSS framework, component library, or runtime dependency outside `@gobing-ai/spur/board/ui` and the host's DaisyUI/Tailwind tokens.
- Modifying the `kk desk` CLI commands, SQLite schema migrations, or `/api/desk/*` security contract (unless a strictly additive read projection helper is required).
- Redesigning `Daily AI Voice`, `Collect`, or `Wiki` modules.

## Acceptance Criteria

```gherkin
Feature: Media Desk Board UI Redesign

  Scenario: R1 Spur Board shell, UI kit, and theme-token styling
    # covers: I1, I2, I9
    Given the operator opens /board/modules/kk-desk in Spur Board in either light or dark theme
    When the kk-desk module renders
    Then it mounts inside .kk-board.kk-board-desk using ModuleShell, ModuleHeader, and ModuleTabs from @gobing-ai/spur/board/ui
    And its interactive controls use @gobing-ai/spur/board/ui components and DaisyUI classes styled only via --color-spur-* tokens in apps/board/src/shared/board.css
    And no source code, CSS rules, or sample media assets are copied or imported from vendors/dsh-media-desk

  Scenario: R2 Ideas view hero summary, quick capture, clusters, and collect inbox
    # covers: I3
    Given the operator selects the Ideas tab in Media Desk
    When desk state and the collect inbox load from /api/desk/state and /api/desk/collect-inbox
    Then the view displays hero summary metrics for ideas waiting, scheduled or ready items, and the current idea streak
    And the operator can capture a new idea via the quick-capture bar, filter ideas, inspect relatedness clusters, and promote collect inbox items

  Scenario: R3 Content pipeline Kanban and Table toggle
    # covers: I4
    Given the operator selects the Content tab in Media Desk
    When items exist across stages idea, outline, draft, ready, and published
    Then the default Board mode renders a five-column horizontal Kanban layout with stage count badges and per-card stage move controls
    And switching to Table mode replaces the Kanban columns with a sortable table view rather than rendering both simultaneously

  Scenario: R4 Schedule monthly calendar grid and side rail
    # covers: I5
    Given the operator selects the Schedule tab in Media Desk
    When the monthly calendar renders for the active month
    Then a seven-column month grid displays daily idea-streak indicators, item pills on their dates, and previous, today, and next month navigation
    And the right rail displays an Up next summary card and an Unscheduled list whose items open in Studio when clicked

  Scenario: R5 Dedicated Insights and Styles tabs
    # covers: I6
    Given the operator navigates between the Insights and Styles tabs in Media Desk
    When the Insights tab is active
    Then it renders KPI summary cards, a daily views chart and table toggle, per-platform breakdown bars, top pieces, and the connected-accounts VoiceInsights panel
    When the Styles tab is active
    Then it renders style cards with locale, tone, and directives, writing rules with active status, and style extraction actions without merging Insights into the same tab

  Scenario: R6 Studio split workbench with revision rail, hero header, editor, and storyboard
    # covers: I7
    Given the operator opens an item in Studio from Ideas, Content, or Schedule
    When the Studio workbench renders
    Then the left rail provides passage revision input, revision trigger, and undo feedback
    And the right workspace displays a hero header with editable title, 1920x1080 cover compositor preview, and the Save, Undo, Quality gates, Freeze, Publish, and Export action bar
    And below the hero header, the article or script editor sits beside the production mode selector and 6-frame storyboard 2x3 grid with a per-shot revision and regenerate lightbox

  Scenario: R7 Action-plane security invariants, package verification, and live Board check
    # covers: I8
    Given board.actions.enabled is false or a mutation returns 403 desk.action.disabled
    When the operator attempts any write action in Media Desk
    Then every request routes through createDeskClient with boardBasePath and X-KK-Action 1 and zero direct fetch calls
    And a Diagnostic banner reports that mutations are disabled and locks mutating controls
    And bun scripts/build-board.ts, apps/board/tests, and scripts/tests/board-package.test.ts pass with >= 90% per-file coverage and the live module renders cleanly on Spur Board
```

## Tasks

<!-- AUTO-GENERATED by spur feature refresh -->
| WBS | Task | Status |
| --- | ---- | ------ |
| 0508 | Media Desk five-tab views (Ideas, Content, Schedule, Insights, Styles) on Spur UI kit | done |
| 0509 | Media Desk Studio split workbench, action-plane verification, and live Board check | done |
| 0507 | Media Desk Spur Board shell, view-model helpers, and DaisyUI theme-token stylesheet | done |
<!-- END AUTO-GENERATED -->

## Notes

## History

- 2026-12-07T08:30:19.156Z backlog → active (system)
- 2026-12-07T17:14:56.882Z active → verifying (system)
- 2026-12-07T17:14:58.095Z verifying → done (system)

