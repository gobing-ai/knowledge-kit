---
schema_version: 1
id: "G868"
name: "Media Desk 2.0 full UI/UX overhaul across all 5 tabs and Studio"
status: backlog
priority: P2
tags: []
created_at: "2026-12-07T20:33:58.861Z"
updated_at: "2026-12-08T00:20:21.234Z"
---

# G868: Media Desk 2.0 full UI/UX overhaul across all 5 tabs and Studio

## Goal

Deliver a clean, cohesive UI/UX across all five Media Desk tabs and a format-adaptive Studio workbench built on `@gobing-ai/spur/board/ui` and `--color-spur-*` tokens.

## Scope

### In scope
- Unified Media Desk shell (global search + `output_type` filter, dismissible notices, accurate error hints).
- Content drag-and-drop Kanban + working Board sort + tag/format filters + status badges.
- Interactive Schedule calendar keyed on `scheduled_at`/`published_at` with drag/click scheduling.
- Insights `TimeRangePresets` (`7d|30d|90d`), CSV/manual metrics modals, Learn rules panel, and Channels & Bots cards.
- Styles & Presets editable writing rules, full style CRUD, and image/voice/music/video preset browsers.
- Format-adaptive Studio (`article` live preview + selection-triggered chat + cover/figures, `image` generator/gallery/preset picker, full `storyboard` grid + lightbox image, and `song`/`podcast`/`video` media players + Spur run/HITL/GPU timeline).

### Out of scope
- Core durable Markdown sync (`G865`), workflow bundle convergence (`G866`), `kk bot` backend (`G867`), and `desk.db` → `kk.db` merge (`G869`).

## Acceptance Criteria

```gherkin
Feature: Media Desk 2.0 full UI/UX overhaul across all 5 tabs and Studio

  Scenario: R1 Unified Media Desk shell with output_type filter, dismissible notices, and accurate error hints
    # covers: I1
    Given the operator opens Media Desk in Spur Board
    When they filter by global search text or output_type (all, article, image, storyboard, song, podcast, video)
    Then every tab reflects the active filter consistently inside ModuleShell and ModuleHeader
    And status notices can be dismissed and error Diagnostics display accurate contextual hints for offline, 403 action-lock, or validation failures

  Scenario: R2 Content drag-and-drop Kanban with working Board sort, tag and format filters, and status badges
    # covers: I2
    Given the operator selects the Content tab in Board mode
    When they drag a card to another stage column, change the sort key, or filter by tag or output_type
    Then dropping a card persists the stage move via createDeskClient (while retaining the accessible select fallback)
    And cards inside each column sort by the active sort key and display format and status badges

  Scenario: R3 Interactive Schedule calendar keyed on scheduled_at and published_at with drag and click scheduling
    # covers: I3
    Given items with scheduled_at, published_at, or unscheduled status in Media Desk
    When the operator views the Schedule tab and drags or clicks an unscheduled item onto a calendar date
    Then calendar pills render on their scheduled_at or published_at date (falling back to updatedAt when unset)
    And drag or click scheduling persists the chosen date via createDeskClient and updates the Up next and Unscheduled rail

  Scenario: R4 Insights TimeRangePresets, CSV and manual metrics modals, Learn rules, and Channels and Bots cards
    # covers: I4
    Given the operator selects the Insights tab in Media Desk
    When they switch TimeRangePresets between 7d, 30d, and 90d or submit CSV or manual metrics or trigger Learn rules
    Then the daily views chart, KPI cards, and table recompute for the selected window
    And CSV and manual modals post to /api/desk/insights/import, Learn rules surfaces actionable suggestions, and Channels and Bots cards display live readiness from /api/desk/channels

  Scenario: R5 Styles and Presets with editable writing rules, full style CRUD, and preset browsers
    # covers: I5
    Given the operator selects the Styles tab in Media Desk
    When they add, toggle, or delete a writing rule, create, edit, or delete a style card, or switch between image, voice, music, and video preset browsers
    Then rule and style mutations persist through createDeskClient and disable cleanly when board.actions.enabled is false
    And each preset browser renders the available presets cleanly using @gobing-ai/spur/board/ui and --color-spur-* tokens

  Scenario: R6 Format-adaptive Studio for article, image, storyboard, and song, podcast, and video formats
    # covers: I6
    Given the operator opens an item in Media Desk Studio
    When the item output_type is article, image, storyboard, song, podcast, or video
    Then article renders live Markdown preview, selection-triggered revision chat, and cover and figure controls
    And image renders prompt and preset selection with a generated gallery, storyboard renders the full shot grid with rendered frame images in the lightbox, and song, podcast, and video render HTML5 audio or video players beside the Spur run, HITL continue, and shared ExternalJobsPanel GPU timeline
```

- [ ] R1 Unified Media Desk shell with output_type filter, dismissible notices, and accurate error hints
- [ ] R2 Content drag-and-drop Kanban with working Board sort, tag and format filters, and status badges
- [ ] R3 Interactive Schedule calendar keyed on scheduled_at and published_at with drag and click scheduling
- [ ] R4 Insights TimeRangePresets, CSV and manual metrics modals, Learn rules, and Channels and Bots cards
- [ ] R5 Styles and Presets with editable writing rules, full style CRUD, and preset browsers
- [ ] R6 Format-adaptive Studio for article, image, storyboard, and song, podcast, and video formats

## Tasks

<!-- AUTO-GENERATED by spur feature refresh -->
| WBS | Task | Status |
| --- | ---- | ------ |
| 0525 | Format-adaptive Studio workbench (article, image, storyboard, song/podcast/video) and full gate | todo |
| 0522 | Media Desk 2.0 shell polish, drag-and-drop Content Kanban, and interactive Schedule calendar | todo |
| 0523 | Insights TimeRangePresets, CSV/manual modals, Learn rules, and Channels & Bots cards | todo |
| 0524 | Styles & Presets editable writing rules, full style CRUD, and multi-format preset browsers | todo |
<!-- END AUTO-GENERATED -->

## Notes

## History
