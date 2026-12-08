---
schema_version: 1
id: "G866"
name: "Media Desk multi-format workflow & bundle convergence"
status: backlog
priority: P1
tags: []
created_at: "2026-12-07T20:33:57.602Z"
updated_at: "2026-12-07T23:47:26.391Z"
---

# G866: Media Desk multi-format workflow & bundle convergence

## Goal

Unify `article`, `image`, `storyboard`, `song`, `podcast`, and `video` generation workflows under Media Desk's `content_types` registry, `4-publish/bundle.json` freeze contract, and async Spur workflow + GPU job execution.

## Scope

### In scope
- Expand `apps/cli/src/content-types.ts` (`BUILTIN_CONTENT_TYPES`) for `article`, `image`, `storyboard`, `song`, `podcast`, and `video` while preserving `news` and `itc`.
- Add `4-publish/bundle.json` (`ContentSchema` JSON) freeze stages and publish presets (`desk-podcast.json`, `desk-video.json`, `desk-music.json`) for `kk-solo-podcast.yaml`, `kk-video-generate.yaml`, `kk-music.yaml`, and image generation.
- Backfill `publishing.profiles` in the 10 remaining `plugins/publishings/*/plugin.json` manifests (`bilibili-pub`, `cnblogs-pub`, `csdn-pub`, `jike-pub`, `linkedin-pub`, `podcast-pub`, `shipinhao-pub`, `sspai-pub`, `threads-pub`, `xiaoyuzhou-pub`).
- Wire async `launchWorkflow --async`, `workflow_run_id` tracking (`desk.db` migration `0005` + `DeskStore`), guarded HITL pause resume (`POST /api/desk/runs/:runId/continue`), and a shared `ExternalJobsPanel` (`colab-gpu`) reused by `Daily AI Voice` and `Media Desk`.

### Out of scope
- `kk bot` profile readiness and metric readback (`G867`).
- Full 5-tab UI redesign (`G868`).
- `desk.db` → `kk.db` merge (`G869`).

## Acceptance Criteria

```gherkin
Feature: Media Desk multi-format workflow & bundle convergence

  Scenario: R1 Unified content_types registry for all six Media Desk formats
    # covers: I1
    Given BUILTIN_CONTENT_TYPES in apps/cli/src/content-types.ts
    When resolveContentType is invoked for article, image, storyboard, song, podcast, or video
    Then each format resolves a validated workflow name, an existing writer_skill directory with SKILL.md and sha256 fingerprint, and its default publish_preset
    And existing news and itc built-in content types remain unchanged and backward-compatible

  Scenario: R2 Immutable 4-publish/bundle.json freeze stages and publish presets across formats
    # covers: I2
    Given kk-solo-podcast.yaml, kk-video-generate.yaml, kk-music.yaml, and image generation produce format-specific artifacts
    When each workflow reaches its freeze stage or Media Desk freezes an image production
    Then it writes a schema-valid 4-publish/bundle.json with per-variant paths and sha256 digests consumable by kk-publish.yaml
    And plugins/kk/publish-presets/ ships valid desk-podcast.json, desk-video.json, and desk-music.json presets passing schema and workflow validation

  Scenario: R3 Backfilled publishing.profiles across all 23 publishing plugins
    # covers: I3
    Given the 10 publishing plugins previously missing publishing.profiles (bilibili-pub, cnblogs-pub, csdn-pub, jike-pub, linkedin-pub, podcast-pub, shipinhao-pub, sspai-pub, threads-pub, xiaoyuzhou-pub)
    When plugin manifests are validated against the plugin manifest schema
    Then every plugins/publishings/*/plugin.json manifest declares accurate publishing.profiles matching its supported content formats and locales

  Scenario: R4 Async workflow launch and workflow_run_id persistence in desk.db
    # covers: I4
    Given desk.db has applied migration 0005_desk_workflow_runs adding workflow_run_id to productions
    When Media Desk launches a multi-format generation or publish workflow via launchWorkflow --async
    Then the launch returns immediately with the Spur workflow_run_id persisted on the production row in desk.db
    And querying the item detail surfaces the linked workflow_run_id and current run status without blocking the HTTP handler

  Scenario: R5 Guarded HITL pause resume via POST /api/desk/runs/:runId/continue
    # covers: I5
    Given a tracked Spur workflow run is paused at a HITL gate
    When an operator invokes POST /api/desk/runs/:runId/continue with valid Origin, Host, X-KK-Action 1, and a Zod-validated answer payload
    Then apps/cli/src/board/desk.ts forwards the resume to Spur workflow continue and returns the updated run status
    And requests without X-KK-Action 1, from another origin, or when board.actions.enabled is false fail closed with 403

  Scenario: R6 Shared ExternalJobsPanel for colab-gpu renders in Daily AI Voice and Media Desk
    # covers: I6
    Given active Spur external jobs exist for colab-gpu workflows
    When Daily AI Voice or Media Desk renders the shared ExternalJobsPanel from apps/board/src/shared/external-jobs.tsx
    Then each module filters /api/runs/external-jobs to its configured workflow set, shows run, node, job, state, elapsed, progress, and colab-gpu admission slot, and degrades cleanly on empty or unavailable responses
```

- [ ] R1 Unified content_types registry for all six Media Desk formats
- [ ] R2 Immutable 4-publish/bundle.json freeze stages and publish presets across formats
- [ ] R3 Backfilled publishing.profiles across all 23 publishing plugins
- [ ] R4 Async workflow launch and workflow_run_id persistence in desk.db
- [ ] R5 Guarded HITL pause resume via POST /api/desk/runs/:runId/continue
- [ ] R6 Shared ExternalJobsPanel for colab-gpu renders in Daily AI Voice and Media Desk

## Tasks

<!-- AUTO-GENERATED by spur feature refresh -->
| WBS | Task | Status |
| --- | ---- | ------ |
| 0518 | Shared ExternalJobsPanel for colab-gpu renders in Daily AI Voice and Media Desk | todo |
| 0515 | Expand content_types registry and backfill publishing.profiles across all 10 publishing plugins | todo |
| 0517 | Async Spur workflow launches, workflow_run_id persistence, and guarded HITL resume API | todo |
| 0516 | Multi-format 4-publish/bundle.json freeze stages and desk publish presets | todo |
<!-- END AUTO-GENERATED -->

## Notes

## History
