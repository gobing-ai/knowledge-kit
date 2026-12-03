---
schema_version: 1
name: Add recoverable kk wiki migrate-okf command and hot-path benchmark E2E
status: todo
template: feature-impl
created_at: 2026-12-03T05:37:58.247Z
updated_at: "2026-12-03T05:37:58.520Z"
feature_id: I6
priority: P1
tags:
  - wiki
  - okf
  - migration
  - cli
  - e2e
  - benchmark
estimate_hours: 6

---

## 0491. Add recoverable kk wiki migrate-okf command and hot-path benchmark E2E

### Background

Implements: R3 — Explicit migration converts legacy vaults safely and recoverably; R5 — Repeatable E2E and benchmark evidence verify lossless migration and hot-path speed.

Runs after the canonical schema and default writers tasks. Delivers `kk wiki migrate-okf [--apply] [--include-user-edited] [--json]` with an isolated legacy parser, I2 guarded recovery (`applyManagedWrites`), full E2E legacy-to-OKF migration verification, and a repeatable 200-page hot-path benchmark artifact.

### Requirements

- [ ] R1. Implement `migrateVaultToOkf` in `packages/kk-wiki/src/migrate-okf.ts` with an isolated legacy parser that plans flat `sources: string[]` → structured `WikiSourceRef[]` conversion, `[[wikilink]]` → relative Markdown link rewriting (skipping code fences/inline code), and compiled `index.md`/`MAP.md` regeneration without touching hot-path parsers.
- [ ] R2. Enforce dry-run by default, refuse `user_edited: true` pages unless `--include-user-edited` is passed, apply changes atomically per-file through I2 `applyManagedWrites` (vault lock, preimage SHA-256 checks, operation manifest), and ensure idempotency on already-migrated vaults.
- [ ] R3. Wire `kk wiki migrate-okf [--apply] [--include-user-edited] [--json]` in `apps/cli/src/wiki/migrate-okf.ts` and `apps/cli/src/commands/wiki.ts` with typed JSON output and nonzero actionable failures.
- [ ] R4. Add a repeatable temporary-vault E2E test covering legacy vault → dry-run → `--apply` → `lint`, `query`, `context`, `gc`, `export-okf`, and Board reader, plus a repeatable 200-page hot-path benchmark persisted at `packages/kk-wiki/tests/artifacts/wiki-okf-default/benchmark.json`.

### Acceptance Criteria

- [ ] AC1 — Explicit migration converts legacy vaults safely and recoverably
- [ ] AC2 — Repeatable E2E and benchmark evidence verify lossless migration and hot-path speed

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

Approach: Isolate all legacy flat-source and wikilink parsing inside `packages/kk-wiki/src/migrate-okf.ts` so `graph.ts` stays single-format; reuse `applyManagedWrites` (`packages/kk-wiki/src/recovery.ts`) and `compileIndex` (`compile.ts`) for safe, recoverable, idempotent migration.
Rejected: Auto-migrating on read inside `buildVaultIndex` (violates read-only index semantics and silently mutates user files).
Invariants: Dry-run never mutates disk; unresolved wikilinks or raw sources are retained with warnings rather than silently dropped; `user_edited` bytes stay untouched unless explicitly opted in; benchmark artifact is deterministic and reproducible.

### Plan

1. Write failing E2E and unit tests for `migrateVaultToOkf` (dry-run, `--apply`, `user_edited` refusal + opt-in, idempotency, conflict recovery).
2. Implement `packages/kk-wiki/src/migrate-okf.ts`, `apps/cli/src/wiki/migrate-okf.ts`, and command registration in `apps/cli/src/commands/wiki.ts`.
3. Add repeatable E2E migration suite and 200-page hot-path benchmark generating `packages/kk-wiki/tests/artifacts/wiki-okf-default/benchmark.json`.
4. Run `bun run gate` (lint, build, rules, full test suite with >=90% per-file coverage).

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
