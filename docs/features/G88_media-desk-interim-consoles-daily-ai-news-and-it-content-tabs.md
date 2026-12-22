---
schema_version: 1
id: "G88"
name: "Media Desk interim consoles: Daily AI News and IT Content tabs"
status: done
priority: P2
tags: []
created_at: "2026-12-21T22:27:41.690Z"
updated_at: "2026-12-22T07:39:07.873Z"
---

# G88: Media Desk interim consoles: Daily AI News and IT Content tabs

## Goal

Give operators an interim, Board-native way to run the daily AI news podcast and IT articles end to end — generation, fine-tuning, publishing and verification — from two new Media Desk tabs, `Daily AI News` (picked by run date) and `IT Content` (picked by article run folder), each showing routine action buttons and the run detail needed for debugging and monitoring. The tabs stay thin: they project files the existing workflows already write and mutate only through the existing guarded Board action plane, so they can be retired once Media Desk items cover both content families. Along the way, establish and document the repeatable recipe for adding or enhancing Media Desk functionality.

## Scope

- In scope: two new top-level Media Desk tabs (`Daily AI News`, `IT Content`) with hash routing, run pickers (date for `kk-news-generate/<YYYYMMDD>`, folder for `kk-article-generate/<slug>`) and a run detail view.
- In scope: read-only projections of existing run artifacts (status summary, stage timeline, artifacts with previews, gate/judge verdict, publish check/outcome/receipts, run report, Run Inspector link), reusing the live `/api/days` routes and the `kk <family> status` summary shape.
- In scope: routine action buttons (generate/resume, fine-tune an artifact, publish a window dry-run/live, retry, re-check/verify, cancel) through the guarded action plane, including new closed-allowlist article-family action kinds.
- In scope: reusing the Daily AI Voice console UI removed in 5d8328ad4 where it still fits; adding `kk-news-generate` / `kk-article-generate` jobs to the Desk external-jobs view.
- In scope: a design doc section describing the Media Desk extension recipe (panel + pure view + client + reader route + action kind).
- Out of scope: new storage tables or a second state model; runs are read from their work directories only.
- Out of scope: re-registering the retired `kk-itc` / `kk-daily-ai-voice2` Board modules.
- Out of scope: migrating these runs into Media Desk items and retiring the interim tabs (follow-up G881).
- Out of scope: reconciling the stale Daily AI Voice feature records G82–G85 (follow-up G89).
- Out of scope: changing the `kk-news-generate` / `kk-article-generate` workflows or their CLI verbs beyond what an action kind needs to invoke them.

## Acceptance Criteria

```gherkin
Feature: Media Desk interim consoles — Daily AI News and IT Content tabs

  @core
  Scenario: R1 — Media Desk shows Daily AI News and IT Content as routable top-level tabs
    # covers: I1, I2, I3
    Given the operator opens Media Desk at /board/modules/kk-desk in Spur Board
    When they view the module tab bar and select "Daily AI News" or "IT Content"
    Then the tab bar lists the existing six tabs followed by "Daily AI News" and "IT Content", each labelled as an interim console
    And selecting a tab writes #tab=daily or #tab=itc to the location hash, and reloading that hash reopens the same tab
    And no new Board module is registered in .spur/config.yaml (kk-desk remains the only workbench module besides kk-collect)

  @core
  Scenario: R2 — Daily AI News picks one run by date and shows its status header
    # covers: I4, I7
    Given <works_dir>/kk-news-generate contains run directories 20261219, 20261220 and 20261221
    When the operator opens the Daily AI News tab, or picks 20261220 in its date picker
    Then the picker defaults to the latest existing run date and lists every existing date with its overall status
    And the location hash carries day=20261220 so the selection survives reload
    And the status header shows the run's current stage, completed/total stages, elapsed time and each publish window's status, projected from GET /api/days/20261220 and the same summary kk news status --run-date 20261220 prints

  @core
  Scenario: R3 — IT Content picks one run by its content folder and shows its status header
    # covers: I5, I7
    Given <works_dir>/kk-article-generate contains folders a2ui-intro and openrouter-state-of-ai-2026
    When the operator opens the IT Content tab and selects a2ui-intro
    Then the folder list shows every run folder with its slug, title from request.json, last-updated time and current state, newest first
    And the location hash carries slug=a2ui-intro so the selection survives reload
    And the status header shows bundle freeze state, locale variants, progress (stages completed, current stage, state) and each publish window's published/targets counts, matching kk article status --work-dir <folder>

  @core
  Scenario: R4 — Run detail exposes a stage timeline and artifact browser for debugging
    # covers: I7
    Given a selected Daily AI News date or IT Content folder whose run wrote step-timing.json and stage outputs
    When the operator opens the run's Timeline and Artifacts panes
    Then the Timeline lists every recorded stage with status, start, end and duration, highlighting failed and running stages
    And the Artifacts pane lists stage outputs grouped by stage directory with size and modified time, previews text, JSON, Markdown, image and audio artifacts inline, and caps previews at the reader's preview byte limit
    And a run with a recorded Spur run id shows a "View trace" link that opens the existing Run Inspector tab with that run selected

  @core
  Scenario: R5 — Verification pane shows gate verdicts and per-channel publish outcomes
    # covers: I1, I8
    Given a run that recorded a content gate or judge verdict and publish check, outcome and receipt files
    When the operator opens the run's Verification pane
    Then it shows the gate/judge verdict with confidence and findings, and per publish window every channel's semantic outcome (live, draft, skipped, error, pending, unavailable) with recorded detail
    And a public link is rendered only when it is a validated http(s) URL recorded by the run
    And the run report (5-report Markdown) renders in the pane, and anything the run did not record shows as unavailable rather than inferred

  @core
  Scenario: R6 — Routine buttons launch the existing CLI verbs through the guarded action plane
    # covers: I1, I6
    Given board.actions.enabled is true and a Daily AI News date or IT Content folder is selected
    When the operator clicks Generate/Resume, Publish window (dry-run or live), Retry failed channels, Re-check publish, Re-render step or Cancel run
    Then each button resolves to one closed-allowlist action kind whose argv invokes the matching kk news … or kk article … verb for that run, with every parameter validated (date YYYYMMDD, slug as a single safe path segment, window from the publish-window vocabulary)
    And the action plane shows the exact argv (and dry-run preview when the kind has one) for confirmation, requires the confirm token before executing, and holds the run lock so a second launch for the same run is refused
    And live publish requires an explicit live confirmation distinct from the dry-run button

  @core
  Scenario: R7 — Fine-tune an artifact from the console before publishing
    # covers: I1, I6
    Given a Daily AI News run whose article or script draft exists, or an IT Content run whose draft article exists
    When the operator opens the draft, edits it in the console editor and saves
    Then the save goes through the edit-artifact action bound to the draft's current sha256 so a concurrent change is refused instead of overwritten
    And the console shows a diff preview before confirmation and offers Revert to the previous revision
    And downstream steps that depend on the edited draft (re-render, re-freeze) are offered as the next routine buttons

  @core
  Scenario: R8 — Monitoring refreshes running runs and surfaces their external jobs
    # covers: I7, I11
    Given a Daily AI News or IT Content run whose state is running
    When the operator keeps the run selected
    Then the status header, Timeline and Verification panes refresh on the Desk refresh cadence until the run reaches a terminal state, and stop refreshing afterwards
    And kk-news-generate and kk-article-generate jobs appear in the Desk external-jobs view alongside the existing desk workflows

  @core
  Scenario: R9 — Starting a new IT Content run from a brief
    # covers: I6, I14
    Given board.actions.enabled is true and a brief Markdown file exists inside the project
    When the operator chooses "New run from brief" in the IT Content tab and enters a slug and the brief path
    Then the action resolves to kk article new --slug <slug> --from <brief> under the same confirm-token and validation rules, refusing a slug that already has a run folder
    And the new folder appears in the IT Content folder list and becomes the selected run

  @core
  Scenario: R10 — The Media Desk extension recipe is documented
    # covers: I9, I10
    Given the design doc for this feature
    When a developer reads its "Extending Media Desk" section
    Then it names the five touch points for a new capability — a panel file, a pure view module, client methods, a reader route and (for mutations) an action kind — with the files each lives in and the test each needs
    And it records why the interim consoles live inside kk-desk rather than as re-registered modules, and links follow-up G881 for their retirement

  @edge
  Scenario: R11 — Mutations disabled renders read-only consoles
    # covers: I6
    Given board.actions.enabled is false
    When the operator opens either interim tab
    Then every routine button is disabled with the Desk mutation-lock banner, and all read panes still render

  @edge
  Scenario: R12 — Missing or malformed run data degrades without blanking the tab
    # covers: I4, I5, I7
    Given a requested date has no run directory, or a selected folder lacks step-timing.json or has a malformed status file
    When the operator selects it
    Then the tab shows a not-found or diagnostic state naming the missing or unreadable file, and the picker and other runs remain usable

  @edge
  Scenario: R13 — Path traversal and foreign values are refused
    # covers: I5, I6
    Given a request whose slug, date, artifact id or action parameter contains "..", a path separator, or a value outside its allowlist
    When the reader route or action plane receives it
    Then it is refused with a 4xx naming the offending parameter without echoing its value, and no file outside the run folder is read or command executed
```

## Tasks

<!-- AUTO-GENERATED by spur feature refresh -->
| WBS | Task | Status |
| --- | ---- | ------ |
| 0566 | IT Content tab, Media Desk extension recipe and Board E2E | done |
| 0563 | Article run projector and /api/articles read routes | done |
| 0564 | Article-family action kinds and kk article edit verb | done |
| 0565 | Shared run console and Daily AI News tab in Media Desk | done |
<!-- END AUTO-GENERATED -->

## Notes

## History

- 2026-12-22T07:23:22.820Z backlog → active (system)
- 2026-12-22T07:39:05.907Z active → verifying (system)
- 2026-12-22T07:39:07.873Z verifying → done (system)

