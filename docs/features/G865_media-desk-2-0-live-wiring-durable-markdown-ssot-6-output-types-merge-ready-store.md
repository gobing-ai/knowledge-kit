---
schema_version: 1
id: "G865"
name: "Media Desk 2.0: Live Wiring, Durable Markdown SSOT, 6 Output Types & Merge-Ready Store"
status: done
priority: P1
tags: []
created_at: "2026-12-07T20:33:56.616Z"
updated_at: "2026-12-08T02:11:23.211Z"
---

# G865: Media Desk 2.0: Live Wiring, Durable Markdown SSOT, 6 Output Types & Merge-Ready Store

## Goal

Make Media Desk (`kk-desk`) genuinely operational as a durable multi-format media workbench by wiring its live Board backend, fixing `ContentSchema` bundle/publish and `image-gen`/cover seams, storing ideas canonically as frontmatter Markdown snippets configured via `desk.root` in `~/.config/kk/config.yaml`, refactoring `desk.db` to a merge-ready `desk_*` namespace, and supporting six extensible `output_type` templates (including `image`) across CLI and the Ideas tab.

## Scope

### In scope
- Wire live `runners` (`spurAgentRunner` + `kk executor run image-gen`), `publishLauncher` (`launchWorkflow()`), and `accountImporter` in `apps/cli/src/board/reader.ts` so Board mutations succeed when `board.actions.enabled` is true.
- Fix image, cover, prompt, and revision seams (`kk executor run image-gen`, `plan.cover` rendering, `coverJson` prompt retention, revision prompt preservation, `learn.ts` metric `source` preservation, upload path sanitization, `articles/` file serving, and UI payload/type drift).
- Fix `freeze.ts` to emit `ContentSchema`-valid JSON variants, isolate `export.ts` output from frozen bundle directories, ship `desk-article.json` and `desk-image.json` publish presets, and align `desk/publish.ts` defaults.
- Configure durable Markdown-canonical ideas SSOT (`desk.root` in `~/.config/kk/config.yaml`, default `~/kk-desk/ideas`, `desk-idea/v1` frontmatter with `refs[]`) with atomic `.md` write-through and lossless `kk desk sync` reconciliation.
- Prefix all 7 SQLite tables/indexes in `packages/kk-store/src/desk/` with `desk_*`, decouple migration journal to `__kk_desk_migrations`, add multi-format/schedule/sync columns + `deleteItem`, and align `openDeskStore` WAL/read-only/async-close semantics with `openStore`.
- Support six extensible built-in `output_type` templates (`article`, `image`, `storyboard`, `song`, `podcast`, `video`) with CLI parity (`--type`, `--template`, `--url`, `--ref`, `--item <id|slug>`, `sync`, `delete`) and upgraded Ideas tab capture + collapsible Reference Inbox.
- Record the dated ADR-069 amendment in `docs/00_ADR.md` and the design satellite `docs/design/kk-desk-v2-media-desktop.md`.

### Out of scope
- Freezing and async workflow orchestration for `kk-solo-podcast.yaml`, `kk-video-generate.yaml`, and `kk-music.yaml` plus `publishing.profiles` backfill (`G866`).
- `kk bot` readiness bridge, canonical manifest platform IDs, and first-party `botReadbackImporter` (`G867`).
- Full UI/UX redesign of Content, Schedule, Insights, Styles, and format-adaptive Studio tabs (`G868`).
- Merging `desk.db` tables and data into `.works/kk.db` (`G869`).

## Acceptance Criteria

```gherkin
Feature: Media Desk 2.0: Live Wiring, Durable Markdown SSOT, 6 Output Types & Merge-Ready Store

  @core
  Scenario: R1 — Live Board desk handler wires real runners, image-gen executor, cover generation, and UI payload parity
    # covers: I1, I2, I3
    Given board.actions.enabled is true in ~/.config/kk/config.yaml and Spur Board starts createDeskBoardHandler
    When the operator runs produce, produce/regen, revise, quality, style/extract, accounts/extract-style, or publish through /api/desk/*
    Then apps/cli/src/board/reader.ts injects real spurAgentRunner, kk executor run image-gen, launchWorkflow publishLauncher, and accountImporter so no route fails with 503 desk.runner.unavailable
    And apps/cli/src/desk/produce.ts renders plan.cover alongside inline figures and retains image prompt values in coverJson without revise.ts overwriting cover prompts
    And apps/cli/src/desk/learn.ts preserves metric source, apps/cli/src/board/desk.ts validates uploads and serves articles/ files safely, and apps/board/src/desk/client.ts and view.ts match outputJson, updatedAt, archived stage, cumulative metric, and createdAt streak contracts

  @core
  Scenario: R2 — Freeze emits ContentSchema-valid JSON bundles, export stays isolated, and desk-article/desk-image presets ship
    # covers: I3
    Given a Media Desk article or image item has passed required quality gates
    When kk desk freeze or POST /api/desk/freeze runs
    Then apps/cli/src/desk/freeze.ts writes ContentSchema-valid JSON variant payloads into 4-publish/bundle.json accepted by apps/cli/src/publish-matrix.ts
    And apps/cli/src/desk/export.ts writes human-readable exports to an isolated export directory without altering 4-publish/bundle.json SHA-256 digests
    And plugins/kk/publish-presets/desk-article.json and desk-image.json exist and apps/cli/src/desk/publish.ts resolves the matching preset without preset-not-found errors

  @core
  Scenario: R3 — Merge-ready desk_* SQLite store schema isolates tables, indexes, and migration journal from kk.db
    # covers: I5
    Given packages/kk-store/src/desk/ opens or migrates a Media Desk database
    When DESK_MIGRATIONS runs via openDeskStore
    Then all seven tables and their indexes are prefixed with desk_ (desk_items, desk_productions, desk_chat_messages, desk_metrics, desk_undo_log, desk_accounts, desk_account_posts)
    And migrations are recorded in __kk_desk_migrations rather than __kk_store_migrations
    And desk_items includes output_type, template_id, source_path, source_hash, refs_json, target_channels_json, scheduled_at, published_at, desk_productions includes workflow_run_id, DeskStore exposes deleteItem, and openDeskStore matches openStore on migrate: false WAL suppression and async close()

  @core
  Scenario: R4 — Durable frontmatter Markdown snippets under desk.root act as canonical SSOT with lossless SQLite sync
    # covers: I4
    Given desk.root is configured in ~/.config/kk/config.yaml (with precedence --desk-root > KK_DESK_ROOT > config desk.root > ~/kk-desk/ideas)
    When an idea is captured, edited, or deleted through Media Desk or CLI, or edited externally on disk
    Then each idea persists atomically as a desk-idea/v1 frontmatter Markdown file outside disposable .works/ with refs[] linking to .works/kk.db items or URLs
    And deleting desk.db and running kk desk sync reconciles every Markdown snippet by source_hash and restores all ideas losslessly

  @core
  Scenario: R5 — Six extensible output types (including image) with Markdown templates, image production, and CLI parity
    # covers: I6, I7
    Given Media Desk defines built-in output types article, image, storyboard, song, podcast, and video
    When the operator runs kk desk capture --type <type> --template <id> --url <url> --ref <id>, or targets items by --item <id|slug>, or runs kk desk sync or kk desk delete
    Then the created Markdown snippet uses the selected type's template and valid desk-idea/v1 metadata
    And an image-type item (cover, illustration, cards, or free-form) produces image assets via kk executor run image-gen using ~/.config/kk/image-presets/{formats,styles}/*.yaml
    And ADR-069 in docs/00_ADR.md and docs/design/kk-desk-v2-media-desktop.md record the durable SSOT, desk_* namespace, and 6-type contracts

  @core
  Scenario: R6 — Ideas tab provides format-aware capture, URL harvesting, and a collapsible Reference Inbox
    # covers: I8
    Given the operator opens the Media Desk Ideas tab in Spur Board
    When the operator selects an output_type, enters an idea or URL, or interacts with Collect inbox items
    Then the capture bar sends URL inputs through /api/desk/capture-url, preserves form input on failed mutations, and displays format-tagged durable ideas cleanly
    And Collect inbox renders as a collapsible Reference Inbox with Attach as reference (appending to refs[]) and New idea from reference actions without dominating empty idea states

  @edge
  Scenario: R7 — Architecture and design documentation records durable SSOT and multi-format contracts
    # covers: I9
    Given the Media Desk 2.0 specification is finalized
    When docs/00_ADR.md and docs/design/kk-desk-v2-media-desktop.md are checked
    Then docs/00_ADR.md contains the dated ADR-069 amendment for desk.root, desk_* table naming, and six output types including image
    And docs/design/kk-desk-v2-media-desktop.md links G865 through the deferred follow-up features G866-G869
```

## Tasks

<!-- AUTO-GENERATED by spur feature refresh -->
| WBS | Task | Status |
| --- | ---- | ------ |
| 0510 | Refactor desk_* SQLite store schema and durable Markdown SSOT sync | done |
| 0513 | Add six extensible output types including image with Markdown templates and CLI parity | done |
| 0514 | Upgrade Media Desk Ideas tab with format-aware capture, URL harvest, and collapsible Reference Inbox | done |
| 0512 | Emit ContentSchema JSON bundles in freeze, isolate export directory, and ship desk presets | done |
| 0511 | Wire live Board desk runners, image-gen executor, cover rendering, and payload parity | done |
<!-- END AUTO-GENERATED -->

## Notes

## History

- 2026-12-08T00:24:58.388Z backlog → active (system)
- 2026-12-08T02:11:21.127Z active → verifying (system)
- 2026-12-08T02:11:23.211Z verifying → done (system)

