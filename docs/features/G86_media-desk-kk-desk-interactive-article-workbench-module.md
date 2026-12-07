---
schema_version: 1
id: "G86"
name: "Media Desk (kk-desk): interactive article workbench module"
status: done
priority: P2
tags: []
created_at: "2026-12-06T07:57:42.191Z"
updated_at: "2026-12-07T00:03:10.496Z"
---

# G86: Media Desk (kk-desk): interactive article workbench module

## Goal

Deliver `kk-desk` ("Media Desk"), a native Spur Board interactive article workbench, `kk desk` CLI surface, and the `kk-desk-generate.yaml` authoring workflow that combines the creator-centric ergonomics of `vendors/dsh-media-desk` (idea capture, relatedness clustering, Kanban/Table pipeline, split-pane Studio with passage-targeted surgical chat revision and 3-way merge undo, plan-first parallel drafting + anchored illustrations + Canvas cover compositing, two-layer voice/style fidelity, schedule calendar, edit-ratio learning, and tamper-safe local export) with `knowledge-kit`'s native `kk-collect` supply, quality/safety skills, and the shared `kk-publish` workflow for multi-channel publishing — built cleanly in parallel while keeping the existing `IT Content` (`kk-itc`) module completely untouched until a separate post-readiness cutover.

## Scope

### In Scope
- Parallel native Spur Board module `kk-desk` ("Media Desk") mounted alongside `kk-itc` in `.spur/config.yaml` and `scripts/build-board.ts`, with backend API routes under `/api/desk/*` in `apps/cli/src/board/reader.ts` guarded by `board.actions.enabled`, Origin/Host/CSRF checks, and `realpath`-jailed media serving.
- ADR-042 storage split: mission-critical voice/style presets and active learned writing rules in `~/.config/kk/desk/`; disposable workbench SQLite store (`<works_dir>/kk-desk/desk.db`), media, and per-article workspaces (`<works_dir>/kk-desk/articles/<slug>/`) with 3-way merge undo.
- Five interactive Board views: **Ideas** (quick capture, SSRF-safe URL harvesting, `kk-collect` curated inbox pull, lexical relatedness clustering, daily stamps), **Pipeline** (5-stage Kanban + sortable Table + search), **Studio** (split-pane Markdown editor, passage-highlighted surgical `{find, replace}` chat revision, selective image regeneration, 1920×1080 Canvas cover compositor, H2-anchored illustrations, quality/safety verdicts, Freeze/Publish/Export controls), **Schedule** (monthly calendar + drag-and-drop rail), and **Voice & Insights** (built-in style presets, URL/sample style extraction, `<reference>` excerpts, active rules, edit-ratio rule proposals, manual/CSV metrics).
- Plan-first authoring workflow (`plugins/kk/workflows/kk-desk-generate.yaml` + `plugins/kk/skills/desk-authoring/`) locking shared `facts[]`, `outline[]`, `coverText`, and H2-anchored `images[]` before parallel drafting and `kk:image-gen` visual generation, integrating optional `kk:taste-unslop`, `kk:content-judge`, `kk:content-safety`, `kk:article-adapt`, and freezing standard `4-publish/bundle.json` for `kk-publish.yaml` multi-channel publishing.
- SHA-256 tamper-checked local Markdown folder export and `kk desk` CLI parity (`capture`, `list`, `produce`, `revise`, `freeze`, `publish`, `export`, `style`, `insights`).
- Zero runtime dependency on `vendors/dsh-media-desk` and zero modifications to existing `IT Content` (`apps/board/src/itc/*`, `apps/cli/src/board/itc.ts`, `kk-article-generate.yaml`, `itc-generating`).

### Out of Scope
- Retiring, modifying, or fixing pre-existing bugs in legacy `IT Content` (`kk-itc`) — kept untouched until separate cutover (follow-up `Q1`; pre-existing `kk-itc` bugs excluded per operator ask).
- Video-specific 6-panel storyboard shooting scripts (`shots[]`) — deferred to follow-up `Q2`.
- External social-account scraping via third-party `monid` / TikHub CLI — deferred to follow-up `Q3`.
- DeepSeek Harness Cordis runtime shims, `betterSidebar`, or `$DSH_HOME/skills/` adapters.

## Acceptance Criteria

```gherkin
Feature: Media Desk (kk-desk) interactive article workbench module

  @core
  Scenario: R1 — Parallel registration of kk-desk leaves legacy IT Content untouched and has zero vendors runtime coupling
    # covers: I1, I2
    Given the knowledge-kit workspace with existing kk-itc Board module, backend projection, and kk-article-generate workflow
    When the kk-desk Board module is built via bun scripts/build-board.ts and registered in .spur/config.yaml
    Then spur self serve mounts kk-desk alongside kk-itc at its own module route and /api/desk/* prefix
    And all legacy kk-itc files, routes, and workflows remain unmodified with zero runtime imports from vendors/

  @core
  Scenario: R2 — ADR-042 storage split isolates durable voice config from disposable workbench state
    # covers: I1, I6
    Given a configured KK config directory and works_dir
    When kk-desk initializes its storage and saves a custom voice card, an active writing rule, and an article item
    Then durable voice cards and active rules persist under ~/.config/kk/desk/
    And workbench items, chat history, schedules, metrics, undo records, and article runs persist under <works_dir>/kk-desk/ without modifying .works/kk.db

  @core
  Scenario: R3 — Ideas view supports quick capture, SSRF-safe URL harvesting, kk-collect inbox pull, relatedness clustering, and daily stamps
    # covers: I3
    Given the kk-desk Ideas view with existing captured ideas and labeled items in .works/kk.db
    When the operator captures a new text idea, harvests a public article URL, and pulls a curated candidate from the kk-collect inbox
    Then each captured item is persisted with metadata, lexical relatedness surfaces top related existing ideas, and the day receives a daily idea stamp

  @core
  Scenario: R4 — Pipeline and Schedule views manage 5-stage article status and monthly calendar scheduling
    # covers: I3
    Given multiple kk-desk items across idea, outline, draft, ready, and published stages
    When the operator moves an item across Kanban columns, switches to the sortable Table view, and schedules an item onto a date in the monthly Schedule calendar
    Then the item's status and scheduledAt timestamp update atomically through /api/desk/* and persist across reloads

  @core
  Scenario: R5 — Plan-first article production locks shared facts and outline before parallel drafting and kk:image-gen visuals
    # covers: I4
    Given an item in kk-desk with brief material, an active style card, and active writing rules
    When the operator triggers article production via the Studio UI or kk desk produce
    Then stage 1 produces a validated structured plan containing title, coverText, shared facts, H2 outline, and H2-anchored image prompts
    And stage 2 runs article drafting and kk:image-gen cover and inline illustration generation in parallel while preserving the locked outline and shared facts

  @core
  Scenario: R6 — Client-side Canvas cover compositing and SHA-256 tamper-checked local Markdown export
    # covers: I4
    Given a produced article in Studio with coverText, cover image (or typographic fallback), and H2-anchored inline illustrations
    When the operator renders the 1920x1080 composited cover and triggers local folder export
    Then the exported folder contains the Markdown article with anchored images, composited cover, and recorded SHA-256 hashes
    And re-exporting after an external manual edit to the Markdown file backs up the hand-edited file before writing the new export

  @core
  Scenario: R7 — Studio split-pane supports inline editing, passage-highlighted surgical chat revision, and selective image regeneration
    # covers: I5
    Given a produced article open in the kk-desk Studio split-pane
    When the operator edits Markdown inline, highlights a passage to request a chat revision, and requests regeneration of one specific inline illustration
    Then the chat revision applies targeted find-and-replace patches to the article without rewriting untouched sections
    And only the selected illustration regenerates while other visuals remain intact

  @core
  Scenario: R8 — Three-way merge undo reverts an earlier edit without clobbering concurrent async completions
    # covers: I5
    Given an item whose title or article is edited while an asynchronous image generation job is still running
    When the image generation completes and persists its output and the operator subsequently invokes undo for the earlier edit
    Then the earlier text mutation is reverted while the newly completed image output is preserved intact

  @core
  Scenario: R9 — Two-layer voice fidelity and closed-loop edit-ratio rule learning with manual and CSV insights
    # covers: I6
    Given built-in style presets, user-supplied writing samples or public URLs, and completed articles with aiArticle and human-edited article snapshots
    When the operator extracts a custom style card, imports manual or CSV performance metrics, and runs rule learning
    Then subsequent generations inject both the structured style card and raw reference excerpts plus approved writing rules
    And edit-ratio and metric heuristics propose actionable writing rules that take effect once approved

  @core
  Scenario: R10 — Quality, safety, adaptation, and immutable bundle freeze hand off directly to kk-publish.yaml
    # covers: I7
    Given a ready article in kk-desk configured with target publish channels
    When the operator runs quality and safety checks (taste-unslop, content-judge, content-safety) and freezes the article for publishing
    Then kk-desk executes kk:article-adapt and writes a schema-valid immutable 4-publish/bundle.json under <works_dir>/kk-desk/articles/<slug>/
    And invoking publish launches the shared kk-publish.yaml workflow over that bundle without duplicating channel transport code

  @core
  Scenario: R11 — kk desk CLI parity and guarded /api/desk/* action plane enforce security boundaries
    # covers: I7
    Given board.actions.enabled is true and the operator uses either the kk desk CLI or the Board UI
    When the operator runs kk desk capture, list, produce, revise, freeze, publish, export, style, and insights or triggers the equivalent /api/desk/* POST routes
    Then CLI and Board produce consistent state transitions and exit codes
    And /api/desk/* enforces Origin/Host/CSRF validation on mutations and realpath-jailed serving on media files

  @edge
  Scenario: R12 — SSRF guard blocks private URLs and disabled action plane refuses mutations with 403
    # covers: I3, I7
    Given a URL harvest request targeting localhost or a private IP range, or a /api/desk/* POST mutation when board.actions.enabled is false
    When the request reaches the kk-desk backend
    Then private or loopback URLs are rejected before any outbound fetch and disabled action-plane mutations fail closed with HTTP 403
```

## Tasks

<!-- AUTO-GENERATED by spur feature refresh -->
| WBS | Task | Status |
| --- | ---- | ------ |
| 0495 | Plan-first authoring workflow, Studio surgical revision, voice learning, and safe export | done |
| 0498 | End-to-end browser and CLI acceptance verification for kk-desk coexistence | done |
| 0497 | Media Desk Spur Board UI (Ideas, Pipeline, Studio, Schedule, Voice and Insights) | done |
| 0496 | Quality/safety gates, immutable bundle freeze, kk-publish handoff, and kk desk CLI | done |
| 0494 | Desk storage, 3-way merge undo, voice config, and guarded /api/desk backend | done |
<!-- END AUTO-GENERATED -->

## Notes

## History

- 2026-12-06T17:13:52.070Z moved Q → G86 (system)
- 2026-12-06T19:37:06.343Z backlog → active (system)
- 2026-12-06T23:48:36.349Z active → verifying (system)
- 2026-12-07T00:03:10.496Z verifying → done (system)

