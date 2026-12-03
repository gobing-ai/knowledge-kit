---
kind: plan
tags: [brainstorm, wiki, okf, migration, performance]
needs_design: true
run_id: "6364ea3d-dec3-4ed1-ab4d-387dcc821823"
created_at: 2026-12-02
updated_at: 2026-12-02
---

# Brainstorm: OKF-Compatible Default Format and Legacy Migration for `kk wiki`

## Overview

`kk wiki` currently treats its legacy I1 schema (`ADR-048`) as the sole native format in `buildVaultIndex` (`packages/kk-wiki/src/graph.ts:241-258`) and keeps OKF v0.2 behind explicit import/export adapters (`packages/kk-wiki/src/okf.ts`, `ADR-063`). In practice, this split already creates friction:

1. Pages imported by `kk wiki import-okf --apply` with open `type`, structured `sources`, or omitted `updated_at` are rejected by `buildVaultIndex` (`PageFrontmatterSchema`, `packages/kk-wiki/src/page.ts:39-49`) into `index.findings` as `invalid-frontmatter`, breaking `lint`, hiding pages from `query`/`context`/`compile`/`publish`, and blocking `gc --apply`.
2. I5 (`Attested Computation`) had to add a side-car `scanComputationPages()` scanner in `apps/cli/src/board/wiki.ts:170-213` because `buildVaultIndex` rejects `type: Attested Computation` and structured `sources: [{ id, uri }]`.
3. Supporting multiple formats dynamically on every read adds regex/branching overhead in `graph.ts`, `gc.ts`, `lint.ts`, `merge.ts`, and `board/wiki.ts`.

The goal is to make an OKF-compatible native format the default for `kk wiki` and ship an explicit, recoverable conversion command (`kk wiki migrate-okf`) for legacy vaults so runtime hot paths operate on a single canonical representation.

## Approaches

### Approach A (Recommended): OKF-Compatible Native Default + Explicit Recoverable Migration (`kk wiki migrate-okf`)

- **Model:** Adopt one unified OKF-compatible native representation:
  - Open `type: string` (preserving `concept | entity | source | index` as built-in folder defaults).
  - Structured `sources: [{ id, uri, snapshotId?, locator? }]` as the canonical frontmatter representation.
  - Optional `updated_at` (never fabricated on read; distinct from `generated` / `verified`).
  - Standard relative Markdown links (`[Title](./path.md)`) emitted by `link --fix`, `compile`, `merge`, and `synthesize`.
  - Retain KK operational fields (`user_edited`, `merged_from`, `redirect_to`) as first-class extensions alongside arbitrary unknown YAML extensions.
- **Migration:** Add `kk wiki migrate-okf [--apply] [--include-user-edited] [--json]` (dry-run by default). Converts flat `sources: string[]` → structured `sources`, rewrites `[[wikilinks]]` → relative Markdown links, updates `index.md`/`MAP.md`, runs through the I2 vault lock + `applyManagedWrites` recovery seam, and respects `user_edited: true` pages by default (reporting them in `refused` unless explicitly included).
- **Hot Path:** `buildVaultIndex`, `lint`, `gc`, `query`, `context`, `merge`, and `board/wiki` operate on the single canonical OKF-compatible format — retiring `scanComputationPages()` and removing dual-format branching. If an unmigrated legacy page (flat `sources: string[]` or `[[wikilink]]`) is encountered, report an explicit diagnostic pointing to `kk wiki migrate-okf` rather than silently mutating or branching on every hot read.
- **Sources:**
  - `packages/kk-wiki/src/page.ts:11-49`, `packages/kk-wiki/src/graph.ts:214-275`, `packages/kk-wiki/src/okf.ts:46-191` (inspected 2026-12-02)
  - `apps/cli/src/board/wiki.ts:170-213` (inspected 2026-12-02)
  - OKF v0.2 specification (`GoogleCloudPlatform/knowledge-catalog/okf/SPEC.md`, commit `62432a09`, cited in `docs/design/kk-wiki-workspace.md:64`)
- **Trade-offs:**
  - Pros: Single fast hot path; eliminates the `import-okf` / `buildVaultIndex` mismatch and I5 side-car hack; `export-okf` becomes a near-identity projection; safe dry-run-first migration.
  - Cons: Legacy vaults require one explicit `kk wiki migrate-okf --apply` step; requires ADR amendment to `ADR-063` and updates to existing wiki test fixtures.

### Approach B: Permanent Dual-Format Runtime (Read Legacy + OKF On-the-Fly, Emit OKF by Default)

- **Model:** Keep `PageFrontmatterSchema`, `extractLinks`, `merge`, `lint`, `gc`, and `query` accepting both legacy flat `sources: string[]` + `[[wikilinks]]` and OKF structured `sources` + Markdown links permanently; switch writers to emit OKF by default.
- **Sources:** `packages/kk-wiki/src/gc.ts:176-185`, `packages/kk-wiki/src/graph.ts:90-115` (inspected 2026-12-02).
- **Trade-offs:**
  - Pros: Zero migration step for legacy vaults.
  - Cons: Permanent branching, dual-regex scanning, and normalization cost on every hot-path call; violates the operator's goal of eliminating multi-format on-the-fly processing for performance.

### Approach C: Strict Upstream OKF v0.2 Lock-In

- **Model:** Replace KK frontmatter 1:1 with the upstream OKF v0.2 schema and push KK operational flags (`user_edited`, `merged_from`, `redirect_to`) into `.kk/wiki/` sidecar JSON.
- **Sources:** `docs/design/kk-wiki-workspace.md:50-71` (inspected 2026-12-02).
- **Trade-offs:**
  - Pros: Pure upstream spec surface in Markdown files.
  - Cons: Couples core vault invariants to a draft v0.2 spec; breaks human-visible `user_edited: true` frontmatter guard and portable redirect stubs in Obsidian/Quartz.

## Recommendation

Adopt **Approach A** (OKF-compatible native default + explicit recoverable `kk wiki migrate-okf` command). It directly solves the live schema split between `import-okf`/I5 and `buildVaultIndex`, delivers a single fast canonical hot path, and avoids upstream v0.2 lock-in by preserving KK's operational extensions (`user_edited`, `merged_from`, `redirect_to`) inside standard YAML frontmatter.

## Design Summary

`kk wiki` transitions from a legacy flat-frontmatter + wikilink native schema to a single **OKF-compatible native format** (`type: string`, structured `sources: SourceRef[]`, optional `updated_at`, standard relative Markdown links `[Label](./path.md)`), while retaining KK operational fields (`user_edited`, `merged_from`, `redirect_to`) and arbitrary YAML extensions. All writers (`renderPage`, `synthesize`, `summarize`, `link --fix`, `compile`, `merge`) and `plugins/kk/skills/wiki-authoring/SKILL.md` emit the canonical OKF-compatible format by default. All hot-path readers (`buildVaultIndex`, `lint`, `gc`, `query`, `context`, `board/wiki`) process the single canonical format without dual-format branching, retiring the I5 `scanComputationPages()` side-car in `apps/cli/src/board/wiki.ts`. Existing legacy vaults are upgraded via an explicit, dry-run-by-default `kk wiki migrate-okf [--apply] [--include-user-edited] [--json]` command backed by the I2 lock and `applyManagedWrites` recovery seam; unmigrated legacy pages trigger an actionable diagnostic pointing to `migrate-okf`. `import-okf` and `export-okf` remain explicit boundary validation/projection tools. An ADR entry amends `ADR-063` before implementation, and repeatable E2E + hot-path benchmark fixtures verify zero-loss conversion and measurable simplification/performance.
