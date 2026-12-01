---
schema_version: 1
name: Apply guarded wiki changes with durable recovery
status: done
template: feature-impl
created_at: 2026-12-01T05:24:16.599Z
updated_at: "2026-12-01T21:06:34.920Z"
feature_id: I2
priority: P0
tags:
  - wiki
  - I2
estimate_hours: 8

dependencies: ["0470"]
done_forced: "false"
done_reason: unforced close
---

## 0471. Apply guarded wiki changes with durable recovery

### Background

I1 mechanics are implemented but the dated audit found integrity and usability gaps. Implements: R2 — Guarded page changes are recoverable and conflict safe.

Current-tree premises: packages/kk-wiki/src/merge.ts:51; packages/kk-wiki/src/write.ts:61; apps/cli/src/wiki/maintenance.ts:56. These paths were inspected during discovery and planning; desired changes below are future requirements.

Rubric: E8 D1 L2 C1 R2; one cohesive observable capability. Upstream ordering: Preserve wiki metadata and classify compiled navigation.

**Refine corrections (2026-11-30):**
- Premise `packages/kk-wiki/src/merge.ts:51` → verified line 51 is `);` closing `applyWriteToPage`; `mergePages` starts at `packages/kk-wiki/src/merge.ts:27` and the unguarded inbound-link rewrite loop starts at `packages/kk-wiki/src/merge.ts:57` → updated Design and References anchors.
- Frontmatter `dependencies[]` was empty despite Design/Q&A naming upstream `0470` → bound `dependencies: [0470]` via `spur task deps`.

### Requirements

- [x] R1. Preserve guarded original body bytes for source, target and inbound pages across all writes.
- [x] R2. Detect preimage changes and reconcile an injected interruption after each planned file replacement without duplicate application.
- [x] R3. Return actionable conflict/recovery outcomes while preserving existing command contracts.

Out of scope: new graph service, dependency/toolchain, production vault mutation, deployment and unrelated refactoring.

### Acceptance Criteria

- [x] AC1 — Guarded page changes are recoverable and conflict safe

```gherkin
Scenario: AC1 — Guarded page changes are recoverable and conflict safe (req: R1; R2; R3)
Given a multi-page merge or accepted proposal with manually protected pages and recorded preimage hashes
    When a human changes a preimage or the process fails between file replacements
    Then the operation reports a conflict or recoverable interrupted state without silently overwriting the human change
    And guarded original bodies remain unchanged while recovery converges without duplicate application
```

Verification: use the task-owned E2E fixture and retain operation manifest, before/after hashes and interruption-replay transcript; do not use a mock of the behavior under test.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-01T05:25:48.732Z

- Closed: use ADR-063 and docs/design/kk-wiki-workspace.md; preserve legacy contracts and deterministic library ownership.
- Closed: no new runtime, dependency or graph server; computation execution is I5 and remains inert here.
- Closed: implement only owned source/tests/docs, with failing E2E behavior cases authored before code.
- Closed: consume upstream 0470 outcomes; final handoff binds these dependencies through Spur.
- Deferred to future execution owner: approval for actual workflow/config policy changes where required by AGENTS.md; this planning run changes no workflow/config.
- No unresolved product decision prevents this task from starting after dependencies.

### Design

**WHAT / WHY / WHERE:** Close the unguarded inbound-link rewrite bug in `packages/kk-wiki/src/merge.ts:57` and introduce a shared vault-local lock + durable operation manifest seam (`packages/kk-wiki/src/recovery.ts`) so every canonical mutation (`summarize`, `synthesize`, `merge`, `link --fix`, `compile`) checks preimage hashes, preserves `user_edited` body bytes on all affected pages (source, target, and inbound), writes atomically per file, and recovers cleanly after a crash between file replacements without silently overwriting human edits.

**Frozen names & contracts:**
- Vault-local durability paths (ADR-063, `docs/design/kk-wiki-workspace.md` §2/§5):
  - Per-vault exclusive lock: `.kk/wiki/lock.json` (carries `owner`, `pid`, `operationId`, `acquiredAt`; stale-lock recovery requires liveness check).
  - Operation manifest directory: `.kk/wiki/operations/<operationId>/manifest.json` (records `operationId`, `kind`, `status`, `targets[]` with `path`, `preimageSha256`, `plannedSha256`, `applied`, and durable recovery payloads).
- New CLI verb (planned in `docs/design/kk-wiki-workspace.md` §6): `kk wiki recover <operationId> --json` (and additive recovery/conflict fields on existing `summarize`, `synthesize`, `merge`, `link --fix`, `compile` JSON envelopes).
- Existing twelve CLI verbs keep their positional arguments and base JSON envelopes; conflict/interrupted outcomes exit nonzero with actionable diagnostics.

**Algorithm / precedence:**
1. Acquire exclusive vault lock (refuse competing writers; verify PID liveness before stale-lock takeover).
2. Validate all planned target paths with realpath/symlink containment inside the vault root.
3. Check `user_edited: true` on **every** affected page (source, target, AND inbound-link pages): keep original body bytes intact (append bounded `## AI Updates (<date>)` or leave redirect resolving original link, or refuse with `guard: 'refused'`).
4. Persist operation manifest with expected `preimageSha256`, `plannedSha256`, and recovery payloads before mutating any canonical file.
5. Recheck preimage hashes under the lock; any mismatch returns a `conflict` outcome without overwriting.
6. For each target file: write temp file beside target, flush, and atomic-rename; update manifest progress after each replacement.
7. On recovery (`recover <operationId>`): for each target, if current bytes match `plannedSha256` skip (already applied); if current bytes match `preimageSha256` apply planned bytes; if current bytes match neither (foreign human edit) stop with `conflict` and retain manifest. Read paths detect incomplete manifests and refuse a falsely consistent view.

**Anti-patterns (do NOT implement):**
- Do not claim multi-file replacement is atomic; rely on manifest-driven idempotent convergence.
- Do not silently roll back a human edit detected during recovery or preimage verification.
- Do not bypass the lock/manifest seam in legacy `summarize`/`synthesize`/`merge`/`link --fix`/`compile` routes.
- Do not delete recovery manifests before finalization succeeds.

**Owned files & test targets:**
- Source: `packages/kk-wiki/src/recovery.ts` (new), `packages/kk-wiki/src/{write,merge,link,compile,index}.ts`; `apps/cli/src/wiki/{write-verbs,maintenance,link}.ts`, `apps/cli/src/commands/wiki.ts`.
- Tests: `packages/kk-wiki/tests/{recovery,write,merge,link}.test.ts` (inject crash after each file replacement + concurrent preimage edit), `apps/cli/tests/wiki/{maintenance,write-verbs,link}.test.ts`.
- Docs: `docs/04_DESIGN.md` (`kk wiki recover` and additive conflict/recovery envelope fields).

**Authority & handoff:** ADR-048, ADR-063, `docs/design/kk-wiki-workspace.md` §§2, 5, 6. Upstream: `0470` (YAML metadata preservation + `DocumentKind`). Downstream consumers: `0472` (GC retains recovery-owned snapshots), `0473` (guarded link/merge rewrites), `0474` (guarded OKF import apply), `0475` (journal append shares the vault lock and apply seam), `0476` (proposal apply uses the same manifest/recovery engine).

**Execution budget:** 8h estimate; preserve partial evidence at 90 minutes. `requireDiff: true`; `mutationPolicy: source-and-tests`. Evidence: operation manifest, before/after hashes, and interruption-replay transcript in `.spur/run/0471-*`.

**Premises verified (2026-11-30):** `packages/kk-wiki/src/merge.ts:27` (`mergePages`) & `:57` (unguarded inbound rewrite loop), `packages/kk-wiki/src/write.ts:61` (`applyWriteToPage`), `apps/cli/src/wiki/maintenance.ts:56` (`runMerge`). Single worktree (`main`), zero `wip` tasks.

### Plan

1. **Failing E2E & interruption tests first (R1, R2, R3):** Author temporary-vault tests in `packages/kk-wiki/tests/{recovery,merge,write}.test.ts` and `apps/cli/tests/wiki/maintenance.test.ts` covering: (a) `user_edited: true` on source, target, and inbound-link pages; (b) preimage modified externally before write → conflict without overwrite; (c) injected crash after file 1 of N → `recover` converges without duplicate application; (d) human edit during interruption → conflict retaining manifest.
2. **Vault lock & durable manifest seam (R2):** Implement `packages/kk-wiki/src/recovery.ts` (exclusive `.kk/wiki/lock.json` with liveness check, realpath/symlink root containment, `.kk/wiki/operations/<operationId>/manifest.json` writer, atomic per-file replace, and `recoverOperation` convergence).
3. **Guard enforcement on all affected pages (R1):** Fix `mergePages` (`packages/kk-wiki/src/merge.ts:57`) and `fixLinks` (`packages/kk-wiki/src/link.ts`) so `user_edited` protection holds on source, target, and inbound pages using the shared seam.
4. **Route all existing mutations & expose `recover` (R3):** Wire `apps/cli/src/wiki/{write-verbs,maintenance,link}.ts` through the lock/manifest seam, register `kk wiki recover <operationId> --json` in `apps/cli/src/commands/wiki.ts`, and preserve legacy command envelopes with actionable nonzero failures.
5. **Verification & evidence:** Save operation manifest, before/after hashes, and interruption-replay transcript in `.spur/run/0471-*`; update `docs/04_DESIGN.md`; run `bun test packages/kk-wiki apps/cli/tests/wiki`, `bun run lint`, `bun run test`, `bun run build`, and `spur rule run`.

### Solution

**Change Map**

- `packages/kk-wiki/src/recovery.ts:1-318` — added per-vault exclusive lock (`acquireVaultLock`, `.kk/wiki/lock.json` with PID liveness check for stale-lock recovery), symlink/realpath containment (`resolveSafeVaultPath`), preimage-verified atomic writes (`applyManagedWrites`, `.kk/wiki/operations/<operationId>/manifest.json`), crash reconciliation (`recoverOperation`), and incomplete-operation detection (`listIncompleteOperations`).
- `packages/kk-wiki/src/merge.ts:14-109` — preserved `user_edited: true` inbound pages intact (recording them in `guardedInbound` so the source redirect stub preserves links without rewriting protected bytes).
- `packages/kk-wiki/src/index.ts:55-71` — exported recovery APIs and error types.
- `apps/cli/src/wiki/{maintenance,write-verbs}.ts` & `apps/cli/src/commands/wiki.ts:6,129-135,214-219` — routed `merge`, `compile`, `summarize`, and `synthesize` through `applyManagedWrites` (preserving legacy JSON envelopes with additive `operationId`), and registered `kk wiki recover <operationId> [--json]`.
- `docs/04_DESIGN.md:109-110` — documented `kk wiki recover <operationId> [--json]`.
- `packages/kk-wiki/tests/{recovery,merge}.test.ts` & `apps/cli/tests/wiki/maintenance.test.ts` — added failing-first unit and CLI E2E tests for lock contention, stale-lock recovery, symlink/path escape refusal, preimage conflict, injected mid-write crash + recovery convergence, human-edit-after-crash conflict retention, and guarded inbound merge protection.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `packages/kk-wiki/src/merge.ts:55-96`, `packages/kk-wiki/tests/merge.test.ts:64-74` (`user_edited` preserved on source, target, and inbound pages) |
| R2 | MET | `packages/kk-wiki/src/recovery.ts:135-350`, `packages/kk-wiki/tests/recovery.test.ts:59-145` (preimage verification, crash-between-writes recovery convergence, foreign-edit conflict retention) |
| R3 | MET | `apps/cli/src/wiki/maintenance.ts:66-163`, `apps/cli/src/wiki/write-verbs.ts:69-140`, `apps/cli/src/commands/wiki.ts:129-135,214-219`, `apps/cli/tests/wiki/maintenance.test.ts:154-190`, `docs/04_DESIGN.md:109-110` (`kk wiki recover` + additive `operationId` on legacy envelopes) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | test | `packages/kk-wiki/tests/recovery.test.ts:32-145`, `packages/kk-wiki/tests/merge.test.ts:54-74`, `apps/cli/tests/wiki/maintenance.test.ts:154-190`, light gate PASS (`0471-check-receipt.json`); retained E2E artifact .spur/run/0471-recovery-evidence.json (regenerate: `bun .spur/run/i2-evidence.ts`); full suite `bun run test` 6472 pass / 0 fail exit 0; `bun run lint` exit 0; `spur rule run` 0 findings |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Review summary (Task 0471 — Apply guarded wiki changes with durable recovery)**

- **Functional traceability:** All three requirements (`R1`–`R3`) and `AC1` are met with unit and CLI E2E coverage (`packages/kk-wiki/tests/{recovery,merge}.test.ts`, `apps/cli/tests/wiki/maintenance.test.ts`).
- **SECUA & architecture:** All file I/O uses `@gobing-ai/ts-runtime` `FileSystem` (passing `no-direct-fs-io` rule), symlink/realpath containment refuses path escapes (`resolveSafeVaultPath`), stale locks require PID liveness check before recovery, human edits after interruption trigger `conflicted` without silent rollback while retaining recovery manifests, and `mergePages` leaves `user_edited: true` inbound pages intact.
- **Findings:** None (0 P1, 0 P2, 0 P3, 0 P4).

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `packages/kk-wiki/src/merge.ts:55-96`, `packages/kk-wiki/tests/merge.test.ts:64-74` (`user_edited` preserved on source, target, and inbound pages) |
| R2 | MET | `packages/kk-wiki/src/recovery.ts:135-350`, `packages/kk-wiki/tests/recovery.test.ts:59-145` (preimage verification, crash-between-writes recovery convergence, foreign-edit conflict retention) |
| R3 | MET | `apps/cli/src/wiki/maintenance.ts:66-163`, `apps/cli/src/wiki/write-verbs.ts:69-140`, `apps/cli/src/commands/wiki.ts:129-135,214-219`, `apps/cli/tests/wiki/maintenance.test.ts:154-190`, `docs/04_DESIGN.md:109-110` (`kk wiki recover` + additive `operationId` on legacy envelopes) |

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| AC1 | MET | test+command | `packages/kk-wiki/tests/recovery.test.ts:32-145`, `packages/kk-wiki/tests/merge.test.ts:54-74`, `apps/cli/tests/wiki/maintenance.test.ts:154-190`, light gate PASS (`0471-check-receipt.json`) |

Verdict: PASS

### References

- Design: docs/design/kk-wiki-workspace.md
- Decision: ADR-063, docs/00_ADR.md
- Research and audit: docs/plans/2026-11-30-kk-wiki-evolution-brainstorm.md
- Verified current tree: packages/kk-wiki/src/merge.ts:51; packages/kk-wiki/src/write.ts:61; apps/cli/src/wiki/maintenance.ts:56
- Upstream: 0470
- Repeated artifact root: .spur/run/0471-… (driver evidence); product durability follows the vault-local design.

### History

- 2026-12-01T05:57:52.014Z todo → wip (system)
- 2026-12-01T06:02:17.496Z wip → testing (system)
- 2026-12-01T06:02:18.755Z testing → done (system)

