---
schema_version: 1
id: "I2"
name: "Wiki evidence-preserving workspace and OKF interoperability"
status: done
priority: P2
tags: []
created_at: "2026-12-01T05:18:41.567Z"
updated_at: "2026-12-24T01:20:12.438Z"
---

# I2: Wiki evidence-preserving workspace and OKF interoperability

## Goal

Make kk wiki a dependable, portable knowledge workspace where every accepted input can be traced through recoverable digestion to inspectable, source-backed wiki pages.

## Scope

- In: repair metadata loss, guards, snapshot retention, compile/lint and Unicode/link resolution.
- In: additive OKF import/export; durable input/attempt journal and operation log; reviewed, resumable digestion; reader and URL/text inbox over the `kk wiki` CLI and `/api/wiki/*` routes; reproducible bilingual retrieval evaluation.
- In: dated article/primary-source research and explicit judgments on the operator proposals, retained in docs/plans/2026-11-30-kk-wiki-evolution-brainstorm.md.
- Out: graph database replacement, graph canvas and advanced retrieval infrastructure (I3), file/OCR/audio upload (I4), computation execution (I5), treasury changes, deployment or publishing.
- Compatibility: existing vaults, ASCII paths and twelve command contracts remain readable; explicit interoperability adapters do not force a migration.
- Amendment (2026-12-23): commit 5d8328ad4 removed the Board wiki UI. The reader and inbox are API and CLI surfaces only; scenario titles are kept because tasks link to them.

## Acceptance Criteria

```gherkin
Feature: Wiki evidence-preserving workspace and OKF interoperability

  @core
  Scenario: R1 — Existing vault metadata and navigation survive wiki operations
    # covers: I2, I8, I9
    Given a legacy vault with extension metadata and compiled navigation documents
    When the operator parses and rewrites a valid page and runs compile followed by lint
    Then extension metadata is preserved semantically and reserved index, MAP and log files are classified correctly
    And malformed frontmatter causes a diagnostic without rewriting the original bytes

  @core
  Scenario: R2 — Guarded page changes are recoverable and conflict safe
    # covers: I8
    Given a multi-page merge or accepted proposal with manually protected pages and recorded preimage hashes
    When a human changes a preimage or the process fails between file replacements
    Then the operation reports a conflict or recoverable interrupted state without silently overwriting the human change
    And guarded original bodies remain unchanged while recovery converges without duplicate application

  @core
  Scenario: R3 — Raw evidence remains immutable and retained until safe reclamation
    # covers: I9
    Given repeated input, pending snapshots and page sources written as IDs or vault-relative paths
    When input is captured again and the operator requests a GC plan
    Then existing snapshot bytes retain their first capture time and pending or referenced snapshots are kept
    And invalid page indexes stop destructive reclamation and unreferenced candidates require explicit application

  @core
  Scenario: R4 — Bilingual page identity and Markdown edges resolve consistently
    # covers: I10
    Given Chinese and English pages with legacy slugs, wikilinks, Markdown paths, anchors and redirects
    When link, lint, context and merge resolve references
    Then Chinese identities remain nonempty and collision safe while existing ASCII paths keep resolving
    And directed edges and backlinks identify the same targets without treating code examples as live links

  @core
  Scenario: R5 — OKF bundles round trip without discarding knowledge
    # covers: I2
    Given a legacy KK vault and an external OKF bundle with structured sources, trust, lifecycle and unknown fields or types
    When the operator explicitly imports and exports the bundle
    Then preserved documents retain metadata and claim attribution through the documented compatibility mapping
    And unknown types and dangling links remain consumable with diagnostics rather than destructive rejection
    And no verification event is invented and no embedded computation or instruction is executed

  @core
  Scenario: R6 — Inputs and attempts have a durable inspectable history
    # covers: I4
    Given a vault receiving a new source, an unchanged duplicate and a changed source revision
    When capture, processing, failure and retry events are recorded and the process restarts
    Then the input ledger distinguishes input identity, snapshot identity, attempt identity and affected page revisions
    And status and the human readable log can be rebuilt from durable events without duplicate successful application

  @core
  Scenario: R7 — Digestion produces reviewed source backed revisions and resumes safely
    # covers: I4, I6, I8
    Given a captured input and the existing wiki authoring skill running through a Spur workflow
    When an agent proposes page changes and an operator reviews or rejects the validated proposal
    Then only accepted source backed changes enter canonical content through guarded recoverable writes
    And failed or interrupted attempts can resume with their original evidence and no repeated page append
    And a changed source flags dependent revisions for review while preserving superseded evidence and conflicting claims

  @core
  Scenario: R8 — The Board reader makes wiki knowledge and evidence navigable
    # covers: I5
    Given an explicitly selected vault with linked pages, source evidence and freshness or verification metadata
    When a client searches and opens a page through the read-only `/api/wiki/*` routes
    Then the response carries page content, navigation, backlinks, source locators and advisory freshness or trust state
    And empty results, missing pages and failed reads return distinct explicit states
    And unsafe markup and paths outside the selected vault are refused or rendered inert

  @core
  Scenario: R9 — The inbox launches and tracks URL or text digestion
    # covers: I6
    Given an authorized action-plane client and an explicitly selected wiki vault
    When the client submits a URL or pasted text and later retries a failed step or reviews its proposal
    Then the inbox returns durable input and attempt identifiers and reports progress, errors, review actions and resulting pages
    And repeat submission does not apply the same content twice
    And request limits, URL policy and action gating reject unsafe requests without accepting arbitrary server paths or commands

  @core
  Scenario: R10 — Retrieval decisions are grounded in repeatable bilingual evidence
    # covers: I1, I3, I7, I10
    Given the dated article audit, primary source comparison and a fixed bilingual wiki question set
    When lexical retrieval and bounded graph context are evaluated on direct, multi-hop, correction, conflict and unanswerable queries
    Then an artifact records source citation retrieval, latency and context size with cost where observable
    And the report retains the judgments on ledger, reader, inbox and OKF with the reasons for deferred infrastructure
    And advanced retrieval adoption is recommended only against measured quality and cost rather than a universal state of the art claim
```

## Tasks

<!-- AUTO-GENERATED by spur feature refresh -->
| WBS | Task | Status |
| --- | ---- | ------ |
| 0474 | Round trip OKF knowledge through explicit wiki adapters | done |
| 0479 | Measure bilingual wiki retrieval and source-backed context | done |
| 0473 | Resolve bilingual wiki identities and Markdown graph edges | done |
| 0478 | Submit and review wiki digestion from the Board inbox | done |
| 0472 | Keep raw wiki evidence immutable and safely reclaimable | done |
| 0471 | Apply guarded wiki changes with durable recovery | done |
| 0475 | Capture wiki inputs with durable attempt history | done |
| 0470 | Preserve wiki metadata and classify compiled navigation | done |
| 0476 | Digest wiki inputs through reviewed resumable proposals | done |
| 0477 | Read wiki pages and evidence in the native Board | done |
<!-- END AUTO-GENERATED -->

## Notes

## History

- 2026-12-01T05:53:58.335Z backlog → active (system)
- 2026-12-01T06:33:13.967Z active → verifying (system)
- 2026-12-02T03:58:09.167Z verifying → done (system)

