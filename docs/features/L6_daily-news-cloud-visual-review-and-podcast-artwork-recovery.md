---
schema_version: 1
id: "L6"
name: "Daily news cloud visual review and podcast artwork recovery"
status: done
priority: P2
tags: []
created_at: "2026-12-28T23:06:35.644Z"
updated_at: "2026-12-29T11:16:23.376Z"
---

# L6: Daily news cloud visual review and podcast artwork recovery

## Goal

Publish daily AI news audio on time with verified artwork, even when a visual reviewer or the generation host fails, while keeping voice and image generation local and cloud review spend measurable.

## Scope

In scope
- Keep VoxCPM and H3 local. Coordinate memory-heavy work across scheduled, manual and resumed runs on the same Mac.
- Add opt-in Gemini 3.1 Flash-Lite review behind the existing evidence contract with local integrity checks, privacy controls, validation, bounded retries, cache reuse and cost telemetry.
- Preserve reviewer settings across entry points and reconcile interrupted launch receipts without bypassing safety, locks or checkout checks.
- Track expected art through freeze, publication, delayed single-episode repair and public readback. Cover, social preview, ordered cards and existing audio and links all matter.
- Provide reproducible end-to-end tests, design decisions, operating guidance, measured pilot and rollback criteria.

Out of scope
- Historical backfills and repeating the completed 2026-12-28 repair, cross-channel resends, changing audience settings, moving generation online or triggering paid or live operations during planning.
- Host provisioning, gateway changes and general scheduler replacement.

## Acceptance Criteria

```gherkin
Feature: Daily news cloud visual review and podcast artwork recovery

  Scenario: R1 — Scheduled and manual runs resolve the same review policy
    # covers: I1, I3
    Given an identical explicit reviewer policy and an empty interactive environment
    When the schedule, CLI and recovery entry points resolve it
    Then all select the same adapter, model and limits and report missing setup before expensive work without leaking credentials

  Scenario: R2 — Cloud review transmits only approved artwork and essential context
    # covers: I2, I3
    Given a reviewed input contract and a fixture with secrets, absolute paths, source URLs and private text
    When the Gemini 3.1 Flash-Lite adapter builds a request
    Then only the bound image and allowlisted editorial facts and checks leave the host and disabled cloud mode makes zero remote calls

  Scenario: R3 — Semantic decisions remain bound to local evidence
    # covers: I2, I3
    Given a raw image, its final crops and an ordered card deck
    When responses include malformed regions, missing checks, explicit rejections or altered inputs
    Then only complete matching passes are accepted, explicit failures remain rejected and ambiguous evidence stays pending without changing the visual repair allowance

  Scenario: R4 — Provider outages and spend are bounded
    # covers: I3
    Given timeouts, rate limits, authentication failures and a configured cost ceiling
    When review attempts fail or the ceiling is reached
    Then there are at most two transient retries per request across restarts, no local model fallback, and actionable pending evidence with usage and cost or an explicit unknown

  Scenario: R5 — Verified decisions survive a replay without stale reuse
    # covers: I3
    Given a previously accepted image with unchanged source bindings and model policy
    When the same request is resumed and then the image, deck order, source or reviewer policy changes
    Then the identical replay makes zero calls and each material change invalidates the affected evidence

  Scenario: R6 — Local generation cannot overlap across processes
    # covers: I2
    Given concurrent scheduled, manual and recovery workers on one Mac
    When VoxCPM and H3 contend and a worker crashes or is cancelled
    Then voice and image creation stay local, heavy processes never overlap, and a bounded wait recovers dead ownership without stealing a live lease

  Scenario: R7 — An interrupted launch resumes only unfinished safe work
    # covers: I2, I3, I4
    Given the host reboots after editorial approval or between generation and publication
    When recovery checks ownership, input hashes and terminal evidence
    Then completed work and reservations survive, live owners block recovery, dead receipts are reconciled and the guarded publication handoff runs once

  Scenario: R8 — Missing expected artwork produces a recoverable partial result
    # covers: I4
    Given a daily plan requests a cover, a social image and six cards but the first review is pending
    When audio passes safety and publishes under the existing channel policy
    Then only accepted assets ship, missing groups and reasons persist with the original episode identity, and the CLI and Board report partial until verified

  Scenario: R9 — Late artwork updates the existing podcast episode exactly once
    # covers: I4
    Given the missing artifacts later pass review for one explicitly identified episode
    When repair is retried after a crash, concurrent edit or uncertain remote result
    Then readback prevents duplicate regions and preserves the GUID, audio, date, title, article link and unrelated content with no other episode or channel writes

  Scenario: R10 — Public verification distinguishes complete delivery from an API success
    # covers: I4
    Given the API acknowledges an update but the public page is stale, uses a default cover or lacks a card
    When the verifier checks the canonical page and image bytes against the plan
    Then bounded retries retain partial on mismatch and mark complete only for the correct cover, social image, single ordered card region and reachable expected assets

  Scenario: R11 — The integrated recovery drill proves completeness without live sends
    # covers: I1, I2, I3, I4
    Given a synthetic dated edition reproduces the December incident with six cards, a separate control episode and an authenticated fake publisher
    When the real CLI and workflow traverse contention, interrupted recovery, late review and repeated repair
    Then retained evidence maps every scenario to a task and demonstrates one episode, six cards, no control mutations, no duplicate sends and no unapproved network traffic

  Scenario: R12 — Rollout requires measured quality, cost and rollback evidence
    # covers: I1, I2, I3
    Given a labeled evaluation set, the seventeen-review reference workload and an explicit rollout decision
    When the operator compares the candidate with the offline baseline
    Then documented accuracy, cost, memory and elapsed-time thresholds govern opt-in activation and explicit rollback preserves pending repairs and the local generation policy
```

## Tasks

<!-- AUTO-GENERATED by spur feature refresh -->
| WBS | Task | Status |
| --- | ---- | ------ |
| 0576 | Bound cloud attempts and reuse verified decisions | done |
| 0577 | Serialize local voice and image generation on each host | done |
| 0582 | Exercise integrated daily recovery through real entry points | done |
| 0578 | Reconcile interrupted news launches before publication | done |
| 0580 | Repair only the bound podcast episode after late review | done |
| 0583 | Document and gate the cloud review pilot and rollback | done |
| 0579 | Expose partial podcast artwork delivery in CLI and Board | done |
| 0575 | Add a privacy bounded Gemini visual reviewer | done |
| 0581 | Verify podcast artwork on the public episode page | done |
| 0574 | Resolve daily reviewer policy across entry points | done |
<!-- END AUTO-GENERATED -->

## Notes

## History

- 2026-12-29T03:07:20.652Z backlog → active (system)
- 2026-12-29T11:16:21.079Z active → verifying (system)
- 2026-12-29T11:16:23.376Z verifying → done (system)

