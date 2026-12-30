---
schema_version: 1
id: "B81"
name: "Generation jobs over MCP"
status: done
priority: P2
tags: []
created_at: "2026-12-29T06:02:13.477Z"
updated_at: "2026-12-30T06:38:22.754Z"
---

# B81: Generation jobs over MCP

## Goal

An agent connected over MCP can start, follow and cancel a voice, image or video generation job without delaying the 04:30 daily run, exceeding a spending cap, reaching files outside the job area, or using a cloned voice without permission.

## Scope

- **In:**
  - `kk job submit|status|cancel` for voice and image generation as well as video, on the existing `external_jobs` contract (ADR-066; `apps/cli/src/job.ts` accepts only `video-gen` today).
  - An argv form of the idempotency key, because an MCP manifest tool cannot set `SPUR_JOB_KEY` (`docs/04_DESIGN.md` §1.16).
  - One machine-wide slot for heavy local models, shared by agent jobs and the daily run, with the 04:30 run protected.
  - A spending cap that kk checks before a paid job starts.
  - Submit, status and cancel tools in `plugins/kk/mcp-tools.yaml`, each returning inside the manifest's 120-second limit.
  - Server-chosen input and output locations for MCP callers, and an explicit permission for cloned voices.
  - A new ADR amending ADR-062, approved by Robin before any write tool ships.
- **Out:**
  - Publishing, store and vault writes over MCP.
  - A separate project or repository, and kk calling its own generators over MCP.
  - Music generation jobs.
  - Changes in Spur itself.
- **Prerequisite:** the voice engine registry and image routes from B9, so the tools offer a stable list of engines and routes.

## Acceptance Criteria

```gherkin
Feature: Generation jobs over MCP

  @core
  Scenario: R1 — Voice and image generation run as durable jobs
    # covers: I8
    Given a valid voice request and a valid image request
    When each is submitted through `kk job submit` with its own kind
    Then each returns a job id at once, `kk job status` reports it through to a finished state with its output paths, and the existing video-gen behavior is unchanged

  @core
  Scenario: R2 — Repeating a submit with the same key starts nothing new
    # covers: I20
    Given a job submitted with an idempotency key passed as an argument
    When the same request is submitted again with that key
    Then the original job id is returned and no second render starts
    And a different request with that key is refused

  @core
  Scenario: R3 — Heavy local models run one at a time on the machine
    # covers: I9
    Given a local-model job is running
    When a second local-model job is submitted
    Then the second job is accepted, reports that it is waiting, and starts only after the first releases the slot

  @core
  Scenario: R4 — An agent job cannot delay the daily run
    # covers: I9
    Given an agent's local-model job that could still be running at 04:30
    When it is submitted
    Then it does not start until the daily run has released the slot
    And the daily run starts its own local render without waiting for an agent job

  @core
  Scenario: R5 — A paid job over the spending cap is refused before it starts
    # covers: I10
    Given a cap on paid generation and recorded spend close to that cap
    When a job whose estimate would pass the cap is submitted
    Then it is refused with the estimate, the recorded spend and the cap, and no provider is called

  @core
  Scenario: R6 — A provider without a configured price is not treated as free
    # covers: I10
    Given a paid provider that has no configured price
    When a job for it is submitted by an MCP caller
    Then it is refused and the message names the missing price setting

  @core
  Scenario: R7 — An agent can submit, follow and cancel a job over MCP
    # covers: I11
    Given an MCP client authorized to write
    When it calls the submit, status and cancel tools
    Then each call returns JSON within the manifest time limit, and cancel stops the running job
    And a scoped client without write permission is refused submit and cancel

  @core
  Scenario: R8 — MCP callers cannot choose file locations
    # covers: I12
    Given the generation tools as MCP lists them
    When a caller supplies a filesystem path in any parameter
    Then no file outside the job area is read or written
    And no tool parameter accepts an input path, output path, works directory or plugin directory

  @core
  Scenario: R9 — A cloned voice needs explicit permission
    # covers: I12
    Given a voice profile built from a real voice sample
    When an MCP caller requests it without permission configured by the operator
    Then the job is refused before any audio is rendered, and the message names the profile and the setting

  @core
  Scenario: R10 — The decision is recorded and publishing stays unavailable
    # covers: I13
    Given an accepted ADR that amends the read-only rule of ADR-062
    When the kk tools are listed over MCP
    Then generation submit and cancel are the only manifest tools marked as writing, and no tool publishes content

  @edge
  Scenario: R11 — A job that dies releases its slot
    # covers: I9
    Given a local-model job holding the slot
    When its process is killed
    Then its status becomes failed and the next waiting job can start
```

## Tasks

<!-- AUTO-GENERATED by spur feature refresh -->
| WBS | Task | Status |
| --- | ---- | ------ |
| 0589 | Cap agent spending before a paid job starts | done |
| 0588 | Run heavy local models one at a time and protect the daily run | done |
| 0587 | Run voice and image generation as durable jobs | done |
| 0590 | Expose generation jobs over MCP and prove the feature end to end | done |
<!-- END AUTO-GENERATED -->

## Notes

## History

- 2026-12-29T18:35:24.328Z backlog → active (system)
- 2026-12-29T20:20:43.511Z active → verifying (system)
- 2026-12-30T05:12:44.079Z verifying → done (system)
- 2026-12-30T05:59:08.413Z done → active (system)
- 2026-12-30T06:38:21.183Z active → verifying (system)
- 2026-12-30T06:38:22.754Z verifying → done (system)

