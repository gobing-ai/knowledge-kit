---
schema_version: 1
id: "G87"
name: "Media Desk v3: Multi-Format Desktop, Run Trace Inspector & Bot Feedback Loop"
status: done
priority: P2
tags: []
created_at: "2026-12-17T20:03:32.487Z"
updated_at: "2026-12-18T06:50:30.797Z"
---

# G87: Media Desk v3: Multi-Format Desktop, Run Trace Inspector & Bot Feedback Loop

## Goal

Transform Media Desk (`kk-desk` under ADR-069, successor to `G86`) into a cohesive, daily-use multi-media creator desktop inside Spur Board that links every UI surface directly to `knowledge-kit`'s real generation, review, debugging, publishing, and platform-feedback workflows across all six output formats (`article`, `image`, `storyboard`, `song`, `podcast`, `video`). Operators can capture ideas, produce and adjust multi-format drafts with visible quality/safety verdicts and format-appropriate HITL gates, drill down into failed or in-flight Generation, Publish, and Bot Fetch runs with intermediate artifacts, publish safely through format-filtered tiered channel matrices, plan cadence on a spacious full-width editorial calendar, and collect cross-platform metrics and audience feedback via `kk bot` readback to feed directly back into new ideas and writing rules.

## Scope

### In Scope
- **Command Hub & Multi-Format Pipeline (`apps/board/src/desk/`):** 6-tab Spur Board `ModuleShell`/`ModuleHeader`/`ModuleTabs` shell (`Hub & Pipeline`, `Editorial Studio`, `A/V Production`, `Publish Center`, `Schedule & Ops`, `Run Inspector`) using host daisyUI v5 + `--color-spur-*` light/dark tokens; 4-card Needs Attention strip (Failed Runs, Paused HITL Gates, single deduplicated Active `colab-gpu` Render, Frozen Bundles Ready); 6-format Quick Capture + collapsible Collect Reference Inbox; 5-stage Kanban Board / Table toggle with workflow/quality pills, tags, sort, and drag-and-drop, aligned with `docs/design/prototypes/kk-desk/index.html`.
- **Editorial & Visual Studio (`article` & `image`):** 2-row studio header + 6-step Lifecycle Stepper; full 3-column Article Workbench fixing `.kk-desk-studio-body` dead space, adding Plan & Produce trigger (`/api/desk/produce`) + Style Card selector, Editor/Split/Preview + locale variant tabs (`Source|ZH|JA|EN`), selection-triggered AI Passage Revision with custom instruction input + `desk_chat_messages` revision history + Undo stack, full display of all 3 Quality & Safety judges (`kk:taste-unslop`, `kk:content-judge`, `kk:content-safety` verdicts + `findings[]`), editable Cover Compositor with Cover Regen + `/api/desk/upload` + per-figure `/api/desk/produce/regen`; and Image & XHS Cards Studio fixing hardcoded `kind: 'cover'` to expose `cover|illustration|cards|free`, Format/Style presets, visual brief editor, and gallery / XHS card series strip with modal lightbox (`studio-editorial.html`).
- **A/V Production Studio (`song`, `podcast`, `storyboard`, `video`):** Format-adaptive Studio replacing the article-only left revision rail; live workflow state-machine stepper + contextual HITL Decision Cards supporting both `answer` and `answerText` (fixing `kk-music` `01|02` take selection + A/B audio comparison + `checks.json`/LUFS/judge, and `kk-solo-podcast` `a/b/c` outline pick + script revision feedback); pre-launch workflow parameter controls + brief/lyrics/script editor; Storyboard Logline & Locked Character Sheet editor, proper modal Shot Lightbox, and Promote Storyboard → Video `brief.yaml` bridge resolving `kk-video-generate` `brief_required`, plus `verification.json` H.264/AAC probe display (`studio-av.html`).
- **Publish Center (`kk-publish.yaml`):** Single consolidated Publish Center replacing duplicate top-bar `Publish (draft)` and bottom `PublishDrawer`; immutable `4-publish/bundle.json` Freeze Gate card (SHA-256, safety status, locale variants, Re-freeze & Export), format-filtered Publish Preset selector (`itc-main`, `desk-article`, `desk-image`, `desk-podcast`, `desk-music`, `desk-video`) hiding incompatible channels, Tier 0 / Tier 1–2 grouping with live `kk bot` readiness + `Refresh bot`, `Rehearsal (--dummy) | Draft | Live` safety guard blocking Live on unready bots, 9-node `kk-publish` DAG progress strip, and Per-Channel Delivery Receipts table with published URLs and `Retry Failed (effect: none)` (`publish-center.html`).
- **Full-Width Editorial Schedule (`ops-schedule-insights-brand.html`):** 100% desktop-width 5-week monthly calendar (`h-36` multi-line event cards with time, format, status, click-to-open), Month / Week Focus toggle, format filter chips, HTML5 drag-and-drop & pick-to-slot banner, with `Up Next` & `Unscheduled Ready` in a horizontal 2-column dock below.
- **`kk bot` Platform Feedback Collectors, Insights & Brand Studio:** Batch/scheduled platform feedback collection workflow over `botReadbackImporter` (`~/.config/kk/desk/readback.json`, `kk bot plan` / `kk bot exec`, `kk desk insights sync --all` writing debuggable intermediate fetch artifacts and deduped `desk_metrics` + `desk_account_posts` + captured reader comments); Bot Feedback Collectors management UI (`GET/POST /api/desk/readback`, per-platform bot status, config modal with `Test Probe`, `Sync Now` / `Sync All Ready Bots`, cadence display, `Trace →` link); qualitative reader comments strip with one-click `→ New Idea` and `→ Learn Rule`; Style Cards CRUD + URL extraction, interactive Writing Rules, and tabbed Media Presets browser.
- **Run Trace & Intermediate Artifact Inspector (`run-inspector.html`):** Read-only bounded, path-safe Board API projections (`GET /api/desk/runs` and `GET /api/desk/runs/:runId/artifacts`) covering Generation, Publish, and Bot Fetch runs deep-linkable via `#run=<runId>`, rendering node execution waterfall (`step-timing.json` + Spur run state), intermediate artifacts tree with explicit `available | missing` honesty, multi-mode viewer (`Structured JSON/File`, `Stdout/Stderr Log`, `Input→Output Diff`), actionable diagnostics, and safe recovery triggers (`Retry Failed effect:none`, `Resume from Step`, `Copy Repro CLI`).
- **Invariants & Documentation:** `createDeskClient` sole HTTP seam (`boardBasePath`, `X-KK-Action: 1`, 403 `desk.action.disabled` lock, zero direct `fetch`), Spur light/dark theme parity, zero horizontal overflow in `ModuleShell`, Bun `>= 90%` per-file coverage, `bun run gate` green, and same-commit `docs/04_DESIGN.md` updates.

### Out of Scope
- Merging `.works/kk-desk/desk.db` into `.works/kk.db` (already tracked separately under `G869`).
- Replacing Spur Board's host UI kit (`@gobing-ai/spur/board/ui`) or introducing a second CSS framework/component library outside daisyUI v5 + `--color-spur-*`.
- Building new site-specific scraping selectors inside `knowledge-kit` core (platform collection plans remain operator-configured declarative `kk bot plan` / `kk bot exec` specs in `~/.config/kk/desk/readback.json`).
- Unattended live public publishing without the existing `kk-publish.yaml` Tier-0 / `send-confirm` / bot-readiness safety guards.

## Acceptance Criteria

```gherkin
Feature: Media Desk v3 Multi-Format Desktop, Run Trace Inspector & Bot Feedback Loop

  @core
  Scenario: R1 — Command Hub 6-tab shell, Needs Attention strip, and Multi-Format Pipeline
    # covers: I1, I8
    Given the operator opens Media Desk at /board/modules/kk-desk in Spur Board under light or dark theme
    When they view the Hub & Pipeline tab, filter by format, tag, or search text, capture an idea or URL, or toggle between Board and Table modes
    Then the module renders inside ModuleShell and ModuleHeader with six ModuleTabs (Hub & Pipeline, Editorial Studio, A/V Production, Publish Center, Schedule & Ops, Run Inspector) using daisyUI v5 and --color-spur-* tokens with zero horizontal overflow
    And the four-card Needs Attention strip surfaces Failed Runs, Paused Operator Gates, a single deduplicated ExternalJobsPanel GPU render card, and Frozen Bundles Ready
    And Quick Capture supports all six output formats with template hints, auto-URL harvest, collapsible Collect Reference Inbox promote/attach actions, and a five-stage drag-and-drop Kanban Board or Table with workflow and quality pills

  @core
  Scenario: R2 — Editorial Studio 3-column Article Workbench with Produce, Quality Verdicts, Revision History, and Visual Controls
    # covers: I2, I8
    Given the operator opens an article item in Editorial Studio
    When they trigger Plan & Produce with a Style Card, select text to submit a custom AI revision instruction, run quality gates, upload or regenerate a cover or H2-anchored figure, or switch Editor, Split, Preview, and locale variant views
    Then Studio renders a two-row header with a six-step lifecycle stepper above a full-width three-column workbench without dead horizontal space
    And the left rail displays Document Outline, attached Collect refs, Style Card selector, custom-instruction AI Passage Revision, persisted revision chat history from desk_chat_messages, and Undo controls
    And the right inspector renders structured verdicts and findings for kk:taste-unslop, kk:content-judge, and kk:content-safety alongside an editable 16:9 Cover Compositor with regenerate and /api/desk/upload controls and per-figure /api/desk/produce/regen triggers

  @core
  Scenario: R3 — Visual Image and Xiaohongshu Cards Studio supporting all four image job branches
    # covers: I2, I8
    Given the operator opens an image item or switches to Image & XHS Cards mode in Editorial Studio
    When they choose any job branch (cover, illustration, cards, or free), pick format and style presets from /api/desk/presets, edit the visual brief, and render or inspect generated assets
    Then POST /api/desk/produce receives the selected imageJob kind, format, style, and prompt instead of a hardcoded cover branch
    And the studio renders a responsive gallery or XHS card series strip with a modal lightbox and per-asset regeneration controls

  @core
  Scenario: R4 — Format-Adaptive A/V Production Studio for Song, Podcast, Storyboard, and Video workflows
    # covers: I3, I8
    Given the operator opens a song, podcast, storyboard, or video item in A/V Production Studio
    When they configure pre-launch parameters, respond to a paused workflow state with answer or answerText, edit storyboard logline and locked characters, or promote a storyboard to a video brief.yaml
    Then non-article formats replace the article passage-revision rail with a live workflow state-machine stepper, editable brief/lyrics/script, and pre-launch format parameters
    And paused operator decision cards submit answerText through POST /api/desk/runs/:runId/continue (supporting Take 01/02 audio comparison and checks.json/LUFS display for kk-music, and outline a/b/c or script revision feedback for kk-solo-podcast)
    And Storyboard renders a modal Shot Lightbox plus a Promote Storyboard to Video brief.yaml bridge so kk-video-generate launches without brief_required refusal and displays verification.json H.264/AAC probe results without duplicating ExternalJobsPanel

  @core
  Scenario: R5 — Consolidated Publish Center with Freeze Gate, Format-Filtered Tiered Channel Matrix, and Delivery Receipts
    # covers: I4, I8
    Given the operator opens Publish Center for an item with a frozen or unfrozen bundle
    When they inspect bundle freeze status, select a publish preset, refresh a bound bot, choose Rehearsal, Draft, or Live mode, and launch or retry kk-publish
    Then duplicate publish triggers are consolidated into one Publish Center displaying the 4-publish/bundle.json SHA-256 freeze gate, safety verdict, locale variants, Re-freeze, and Export controls
    And the channel matrix filters out formats incompatible with the chosen preset, groups targets by Tier 0 canonical and Tier 1-2 syndication with live kk bot readiness and Refresh bot buttons, and blocks Live launch whenever any selected channel is not ready
    And the console displays the kk-publish DAG progress strip and per-channel delivery receipts with published URLs and safe Retry Failed (effect: none) actions

  @core
  Scenario: R6 — Full-Width Editorial Schedule Calendar with Month and Week Focus views
    # covers: I5, I8
    Given items with scheduled_at, published_at, or unscheduled ready status in Media Desk
    When the operator opens Editorial Schedule under Schedule & Ops, switches between Month and Week Focus, filters by format, or drags or picks an unscheduled item onto a calendar day
    Then the calendar spans the full desktop width with a five-week monthly grid and tall multi-line event cards displaying time, format, status, and click-to-open links above a horizontal two-column Up Next and Unscheduled Ready dock
    And drag-and-drop or click-to-slot scheduling persists scheduledAt via createDeskClient while clear actions remove non-published slots

  @core
  Scenario: R7 — First-Party kk bot Platform Feedback Collectors, Batch Readback Workflow, Insights, and Brand Studio
    # covers: I6, I8
    Given connected platform accounts and ~/.config/kk/desk/readback.json configured for kk bot plan or kk bot exec readback
    When the operator configures a collector with Test Probe, runs Sync Now or Sync All Ready Bots (or kk desk insights sync --all), inspects captured reader comments, or manages Style Cards, Writing Rules, and Media Presets
    Then the batch readback runner executes configured bot collectors safely via no-shell argv, writes debuggable intermediate fetch artifacts, and deduplicates cumulative metrics, posts, and captured reader comments into desk_metrics and desk_account_posts without corrupting manual or CSV rows
    And the Bot Feedback Collectors panel displays per-platform bot readiness, plan/endpoint configuration, schedule cadence, Trace links to Run Inspector, and captured reader comments with one-click New Idea and Learn Rule promotion
    And Performance Insights (7d/30d/90d, CSV/manual modals, Learn rules) and Brand Studio (Style Cards CRUD, URL extract, Writing Rules, tabbed Media Presets) stay operational behind createDeskClient and the 403 action-plane lock

  @core
  Scenario: R8 — Run Trace and Intermediate Artifact Inspector for Generation, Publish, and Bot Fetch Runs
    # covers: I7, I8
    Given recorded Generation, Publish, or Bot Fetch workflow runs and their run directories under works_dir or .spur/run
    When the operator navigates to Run Inspector directly or via a #run=<runId> drill-down link, selects a workflow node, inspects intermediate files, or triggers a safe recovery action
    Then GET /api/desk/runs and GET /api/desk/runs/:runId/artifacts return bounded, path-traversal-safe run summaries, node execution timelines from step-timing.json and Spur state, and intermediate artifact listings with explicit available or missing status
    And the Run Inspector UI renders category and failed-only filters, an interactive Node Execution Waterfall, a file tree beside a Structured JSON/File, Stdout/Stderr Log, and Input-to-Output Diff viewer, actionable diagnostics, and safe recovery triggers (Retry Failed effect: none, Resume from Step, Copy Repro CLI)
    And all new API surfaces are documented in docs/04_DESIGN.md in the same commit and pass bun run gate with at least 90 percent per-file line and function coverage
```

## Tasks

<!-- AUTO-GENERATED by spur feature refresh -->
| WBS | Task | Status |
| --- | ---- | ------ |
| 0557 | Run Trace & Intermediate Artifact Inspector API and Debugging Console | done |
| 0559 | Format-Adaptive A/V Production Studio with answerText HITL and Storyboard-to-Video brief.yaml Bridge | done |
| 0560 | Consolidated Publish Center with Freeze Gate, Format-Filtered Tiered Channel Matrix, and Delivery Receipts | done |
| 0556 | Media Desk v3 6-tab shell, Command Hub Needs Attention strip, and Multi-Format Pipeline | done |
| 0561 | Full-Width Editorial Schedule Calendar, kk bot Batch Feedback Collectors, and Brand Studio | done |
| 0558 | Editorial & Visual Studio 3-column Article Workbench and 4-branch Image/XHS Studio | done |
<!-- END AUTO-GENERATED -->

## Notes

## History

- 2026-12-17T23:48:05.387Z backlog → active (system)
- 2026-12-18T06:03:17.746Z active → verifying (system)
- 2026-12-18T06:50:30.797Z verifying → done (system)

