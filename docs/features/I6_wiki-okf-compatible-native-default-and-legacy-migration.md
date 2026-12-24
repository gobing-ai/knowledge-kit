---
schema_version: 1
id: "I6"
name: "Wiki OKF-compatible native default and legacy migration"
status: done
priority: P2
tags: []
created_at: "2026-12-03T05:13:30.252Z"
updated_at: "2026-12-24T01:49:47.874Z"
---

# I6: Wiki OKF-compatible native default and legacy migration

## Goal

Unify `kk wiki` around a single OKF-compatible native Markdown/YAML format as the default and provide an explicit, recoverable migration command for legacy vaults, so runtime hot paths operate on one canonical representation without multi-format branching or side-car workarounds.

## Scope

- In: unify `packages/kk-wiki` frontmatter and link model around an OKF-compatible native default (open `type: string`, structured `sources: SourceRef[]`, optional `updated_at`, standard relative Markdown links) while preserving KK operational fields (`user_edited`, `merged_from`, `redirect_to`) and unknown YAML extensions.
- In: update all `kk wiki` writers (`renderPage`, `synthesize`, `summarize`, `link --fix`, `compile`, `merge`) and `plugins/kk/skills/wiki-authoring/SKILL.md` to emit the canonical OKF-compatible format by default.
- In: add explicit `kk wiki migrate-okf [--apply] [--include-user-edited] [--json]` (dry-run by default, guarded by I2 lock + `applyManagedWrites` recovery) to convert legacy vaults (flat `sources: string[]`, `[[wikilinks]]`, compiled navigation) cleanly and losslessly.
- In: simplify runtime hot paths (`buildVaultIndex`, `lint`, `gc`, `query`, `context`, `merge`, `board/wiki`) to one canonical format, emit actionable diagnostics pointing to `kk wiki migrate-okf` on unmigrated legacy pages, and retire the I5 `scanComputationPages()` side-car in `apps/cli/src/board/wiki.ts`.
- In: repeatable E2E migration tests and hot-path indexing/linking benchmark verification, plus an ADR amending `ADR-063` and synced architecture/design docs.
- Out: hard lock-in to draft upstream OKF v0.2 breaking changes, removing `kk wiki import-okf`/`export-okf` boundary adapters, mutating MCP tools, external publishing or treasury deployment.

## Acceptance Criteria

```gherkin
Feature: Wiki OKF-compatible native default and legacy migration

  @core
  Scenario: R1 — OKF-compatible pages index natively without schema rejection
    # covers: I1, I5
    Given a wiki vault containing pages with open concept types, structured source references, optional updated_at, and KK operational extensions
    When the operator builds the vault index and reads the vault through the read-only wiki API
    Then every valid OKF-compatible page including Attested Computation pages is indexed without invalid-frontmatter findings
    And the wiki API lists and opens those pages directly from the canonical vault index without a separate computation side-car scanner

  @core
  Scenario: R2 — Wiki writers and authoring skill emit OKF-compatible format by default
    # covers: I1, I2
    Given a configured wiki vault and an authored page or merge request
    When the operator runs synthesize, summarize, link --fix, compile, or merge
    Then newly written pages and compiled navigation use structured source references and standard relative Markdown links by default
    And KK operational metadata such as user_edited, merged_from, and redirect_to plus unknown YAML extensions are preserved semantically
    And merge rewrites inbound Markdown links while leaving guarded user_edited pages untouched

  @core
  Scenario: R3 — Explicit migration converts legacy vaults safely and recoverably
    # covers: I3
    Given a legacy KK wiki vault containing flat string sources, wikilinks, user_edited pages, and compiled navigation
    When the operator runs kk wiki migrate-okf in dry-run mode and then with --apply
    Then dry-run reports planned conversions, guarded user_edited refusals, and unresolved links without modifying disk
    And --apply converts eligible legacy pages to structured sources and relative Markdown links through the I2 vault lock and recovery manifest
    And guarded user_edited pages retain their original bytes unless explicitly opted in

  @core
  Scenario: R4 — Single-format hot paths reject unmigrated legacy pages with actionable diagnostics
    # covers: I4
    Given an unmigrated legacy vault page with flat string sources or wikilinks
    When the operator runs index-backed commands such as lint, query, context, or gc
    Then the hot path processes canonical OKF-compatible pages without dual-format branching
    And unmigrated legacy pages produce a clear diagnostic naming kk wiki migrate-okf without silently mutating files

  @core
  Scenario: R5 — Repeatable E2E and benchmark evidence verify lossless migration and hot-path speed
    # covers: I6
    Given a repeatable temporary-vault fixture with representative legacy and migrated OKF pages
    When the E2E migration suite and hot-path indexing benchmark run
    Then every migrated page preserves title, provenance, body semantics, and internal graph connectivity across lint, query, context, and export-okf
    And a repeatable benchmark artifact records hot-path indexing and link-resolution latency on the single canonical format

  @core
  Scenario: R6 — Authority ADR and design surfaces are updated in lockstep
    # covers: I7
    Given the decision to make the OKF-compatible representation the native default and add kk wiki migrate-okf
    When the architecture and design documents are updated
    Then a dated ADR amends ADR-063 and docs/03_ARCHITECTURE.md, docs/04_DESIGN.md, docs/design/kk-wiki-workspace.md, and plugins/kk/skills/wiki-authoring/SKILL.md describe the canonical OKF-compatible format and migration surface consistently
```

## Tasks

<!-- AUTO-GENERATED by spur feature refresh -->
| WBS | Task | Status |
| --- | ---- | ------ |
| 0491 | Add recoverable kk wiki migrate-okf command and hot-path benchmark E2E | done |
| 0489 | Unify kk-wiki canonical OKF-compatible schema, hot paths, and Board reader | done |
| 0490 | Switch kk-wiki writers and authoring skill to OKF-compatible default output | done |
<!-- END AUTO-GENERATED -->

## Notes

2026-12-23 — amended: the Board wiki reader was removed in `5d8328ad4`; R1 now names the read-only wiki API that backs the same reads.

## History

- 2026-12-03T07:29:38.454Z backlog → active (system)
- 2026-12-03T09:07:06.552Z active → verifying (system)
- 2026-12-24T01:49:47.874Z verifying → done (system)

