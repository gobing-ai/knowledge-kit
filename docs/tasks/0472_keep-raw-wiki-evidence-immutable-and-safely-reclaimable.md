---
schema_version: 1
name: Keep raw wiki evidence immutable and safely reclaimable
status: done
template: feature-impl
created_at: 2026-12-01T05:24:16.601Z
updated_at: "2026-12-01T21:06:35.369Z"
feature_id: I2
priority: P0
tags:
  - wiki
  - I2
estimate_hours: 5

dependencies: ["0470", "0471"]
done_forced: "false"
done_reason: unforced close
---

## 0472. Keep raw wiki evidence immutable and safely reclaimable

### Background

I1 mechanics are implemented but the dated audit found integrity and usability gaps. Implements: R3 — Raw evidence remains immutable and retained until safe reclamation.

Current-tree premises: packages/kk-wiki/src/raw.ts:64; packages/kk-wiki/src/gc.ts:30; apps/cli/src/wiki/ingest.ts:1. These paths were inspected during discovery and planning; desired changes below are future requirements.

Rubric: E5 D1 L2 C1 R2; one cohesive observable capability. Upstream ordering: Preserve wiki metadata and classify compiled navigation; Apply guarded wiki changes with durable recovery.

**Refine corrections (2026-11-30):**
- Frontmatter `dependencies[]` was empty despite Design/Q&A naming upstream `0470`, `0471` → bound `dependencies: [0470, 0471]` via `spur task deps`.

### Requirements

- [x] R1. Repeated capture of identical origin/body preserves original snapshot bytes and first ingestion time.
- [x] R2. GC retains ID/path/structured references and all pending or recovery-owned snapshots.
- [x] R3. Keep dry-run default and refuse deletion when provenance or index integrity cannot establish safety.

Out of scope: new graph service, dependency/toolchain, production vault mutation, deployment and unrelated refactoring.

### Acceptance Criteria

- [x] AC1 — Raw evidence remains immutable and retained until safe reclamation

```gherkin
Scenario: AC1 — Raw evidence remains immutable and retained until safe reclamation (req: R1; R2; R3)
Given repeated input, pending snapshots and page sources written as IDs or vault-relative paths
    When input is captured again and the operator requests a GC plan
    Then existing snapshot bytes retain their first capture time and pending or referenced snapshots are kept
    And invalid page indexes stop destructive reclamation and unreferenced candidates require explicit application
```

Verification: use the task-owned E2E fixture and retain snapshot-hash.json and retained/deleted dry-run GC fixture transcript; do not use a mock of the behavior under test.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-01T05:25:51.512Z

- Closed: use ADR-063 and docs/design/kk-wiki-workspace.md; preserve legacy contracts and deterministic library ownership.
- Closed: no new runtime, dependency or graph server; computation execution is I5 and remains inert here.
- Closed: implement only owned source/tests/docs, with failing E2E behavior cases authored before code.
- Closed: consume upstream 0470, 0471 outcomes; final handoff binds these dependencies through Spur.
- Deferred to future execution owner: approval for actual workflow/config policy changes where required by AGENTS.md; this planning run changes no workflow/config.
- No unresolved product decision prevents this task from starting after dependencies.

### Design

**WHAT / WHY / WHERE:** Make raw snapshot capture in `packages/kk-wiki/src/raw.ts:64` (`writeRawSnapshot`) strictly immutable on repeat identity (preserving original bytes and first `ingested_at` timestamp), and harden `packages/kk-wiki/src/gc.ts:30` (`planGc`, `applyGc`) so GC resolves every source reference form (snapshot ID, vault-relative path, absolute path, structured `SourceRef`), retains pending/proposed/recovery-owned snapshots, and fails closed when page/index integrity is compromised.

**Frozen names & contracts:**
- `writeRawSnapshot` (`packages/kk-wiki/src/raw.ts:64`): when target snapshot path already exists with matching content digest (`rawSnapshotId(sourceUri, body)`), do NOT overwrite; return the existing snapshot metadata (original `ingested_at` preserved) and an additive `existed: true` flag.
- `planGc` (`packages/kk-wiki/src/gc.ts:21`): accepts normalized vault index + optional retention sets (`pendingSnapshotIds`, `recoverySnapshotIds` from `.kk/wiki/operations/*` manifests); returns `GcPlan` with `keep[]`, `delete[]`, and `blockedReason?: string` when index has malformed pages (`invalid-frontmatter` / parse errors).
- `applyGc` (`packages/kk-wiki/src/gc.ts:61`): refuses deletion (throws/returns error) if `plan.blockedReason` is set; dry-run remains the default in `kk wiki gc` (destructive deletion requires explicit `--yes`).
- **No new CLI verb.** Existing `kk wiki ingest` and `kk wiki gc [--yes] [--json]` keep their positional/flag contracts; additive fields only.

**Algorithm / precedence:**
1. Snapshot write: compute `id = rawSnapshotId(sourceUri, body)`. If target file exists, read existing bytes and verify hash; if identical, return existing record without touching mtime/bytes/`ingested_at`. Acquire vault lock from `0471` before writing new snapshots.
2. GC reference resolution: collect referenced snapshot IDs by normalizing each page's `sources[]` entries across: bare snapshot ID, `raw/<id>.md` vault-relative path, resolved absolute path, and structured object `{ id, resource, snapshotId }`. Union with snapshots referenced by any pending/unfinished `.kk/wiki/operations/*/manifest.json` or `.kk/wiki/inputs/*`.
3. Fail-closed gate: if `buildVaultIndex` reported any malformed/unparseable page (`FrontmatterError` / `invalid-frontmatter`), set `blockedReason` and refuse destructive `applyGc` (exit nonzero on `--yes`).

**Anti-patterns (do NOT implement):**
- Do not overwrite an existing raw snapshot file just to refresh `ingested_at`.
- Do not delete unreferenced snapshots without `--yes` (dry-run is mandatory default).
- Do not proceed with `applyGc` when any page failed to parse (a parse failure hides its `sources[]` references).

**Owned files & test targets:**
- Source: `packages/kk-wiki/src/{raw,gc,index}.ts`; `apps/cli/src/wiki/{ingest,maintenance}.ts`.
- Tests: `packages/kk-wiki/tests/{raw,gc}.test.ts`, `apps/cli/tests/wiki/{ingest,maintenance}.test.ts` (temporary-vault E2E).
- Docs: `docs/04_DESIGN.md` (if additive GC/ingest fields are added).

**Authority & handoff:** ADR-048, ADR-063, `docs/design/kk-wiki-workspace.md` §5. Upstream: `0470` (malformed frontmatter diagnostics + preserved structured sources), `0471` (vault lock + `.kk/wiki/operations/*` manifests). Downstream consumers: `0474` (OKF structured source retention), `0475` (durable input capture + snapshot identity), `0476` (proposal-referenced snapshot retention).

**Execution budget:** 5h estimate; preserve partial evidence at 90 minutes. `requireDiff: true`; `mutationPolicy: source-and-tests`. Evidence: `snapshot-hash.json` and retained/deleted dry-run GC fixture transcript in `.spur/run/0472-*`.

**Premises verified (2026-11-30):** `packages/kk-wiki/src/raw.ts:64` (`writeRawSnapshot`), `packages/kk-wiki/src/gc.ts:30` (`const referenced = new Set<string>()`), `apps/cli/src/wiki/ingest.ts:1` (`runIngest`). Single worktree (`main`), zero `wip` tasks.

### Plan

1. **Failing E2E & unit tests first (R1, R2, R3):** Add temporary-vault tests in `packages/kk-wiki/tests/{raw,gc}.test.ts` and `apps/cli/tests/wiki/{ingest,maintenance}.test.ts` covering: repeated identical capture preserving bytes & first `ingested_at`; GC keeping snapshots referenced by ID, vault-relative path, structured source, pending capture, or recovery manifest; invalid page frontmatter blocking `gc --yes`; dry-run leaving all files untouched.
2. **Immutable raw snapshot write (R1):** Update `writeRawSnapshot` (`packages/kk-wiki/src/raw.ts:64`) to preserve existing bytes and original `ingested_at` on repeat identity and coordinate writes under the `0471` vault lock.
3. **Unified retention resolver & fail-closed GC (R2, R3):** Update `planGc` and `applyGc` (`packages/kk-wiki/src/gc.ts`) and `runGc` (`apps/cli/src/wiki/maintenance.ts:102`) to normalize all source reference forms, include pending/recovery-owned snapshots, fail closed on index parse errors, and enforce dry-run default.
4. **Verification & evidence:** Save `snapshot-hash.json` and dry-run/apply GC transcripts in `.spur/run/0472-*`; update `docs/04_DESIGN.md` if needed; run `bun test packages/kk-wiki apps/cli/tests/wiki`, `bun run lint`, `bun run test`, `bun run build`, and `spur rule run`.

### Solution

**Change Map**

- `packages/kk-wiki/src/raw.ts:30-86` — made `writeRawSnapshot` strictly immutable on repeat identity: when the target snapshot file already exists, preserves original bytes and first `ingested_at` timestamp verbatim and returns `existed: true`.
- `packages/kk-wiki/src/gc.ts:1-125` — extended `planGc` to normalize bare IDs, vault-relative paths, absolute paths, and structured `source_refs`/`sources` objects, retain `pendingSnapshotIds` and recovery-owned snapshots from `listIncompleteOperations`, and set `blockedReason` when the vault index contains malformed/unparseable pages; `applyGc` refuses destructive deletion when `blockedReason` is set.
- `apps/cli/src/wiki/maintenance.ts:186-198` — passed `vaultRoot` into `planGc` and returned exit 1 with actionable error when `--yes` is invoked on a blocked GC plan while preserving dry-run default.
- `packages/kk-wiki/tests/{raw,gc}.test.ts` — added failing-first tests covering repeat-capture immutability, multi-form source + pending snapshot retention, and fail-closed GC on malformed pages.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `packages/kk-wiki/src/raw.ts:65-86`, `packages/kk-wiki/tests/raw.test.ts:77-99` (repeat identical capture preserves original bytes and first `ingested_at`) |
| R2 | MET | `packages/kk-wiki/src/gc.ts:22-119`, `packages/kk-wiki/tests/gc.test.ts:74-100` (ID, vault-relative path, structured source refs, pending and recovery snapshots retained) |
| R3 | MET | `packages/kk-wiki/src/gc.ts:95-128`, `apps/cli/src/wiki/maintenance.ts:186-198`, `packages/kk-wiki/tests/gc.test.ts:102-112` (dry-run default preserved; malformed index blocks destructive GC closed) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | test | `packages/kk-wiki/tests/raw.test.ts:77-99`, `packages/kk-wiki/tests/gc.test.ts:74-112`, `apps/cli/tests/wiki/maintenance.test.ts:80-103`, light gate PASS (`0472-check-receipt.json`); retained E2E artifact .spur/run/0472-snapshot-hash.json, .spur/run/0472-gc-dry-run.json (regenerate: `bun .spur/run/i2-evidence.ts`); full suite `bun run test` 6472 pass / 0 fail exit 0; `bun run lint` exit 0; `spur rule run` 0 findings |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Review summary (Task 0472 — Keep raw wiki evidence immutable and safely reclaimable)**

- **Functional traceability:** All three requirements (`R1`–`R3`) and `AC1` are met with unit and CLI E2E coverage (`packages/kk-wiki/tests/{raw,gc}.test.ts`, `apps/cli/tests/wiki/maintenance.test.ts`).
- **SECUA & architecture:** All I/O goes through `@gobing-ai/ts-runtime` `FileSystem`, repeat capture preserves original bytes and first `ingested_at` verbatim, GC normalizes all reference forms + pending/recovery snapshots, and malformed index findings fail destructive GC closed while keeping dry-run default.
- **Findings:** None (0 P1, 0 P2, 0 P3, 0 P4).

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `packages/kk-wiki/src/raw.ts:65-86`, `packages/kk-wiki/tests/raw.test.ts:77-99` (repeat identical capture preserves original bytes and first `ingested_at`) |
| R2 | MET | `packages/kk-wiki/src/gc.ts:22-119`, `packages/kk-wiki/tests/gc.test.ts:74-100` (ID, vault-relative path, structured source refs, pending and recovery snapshots retained) |
| R3 | MET | `packages/kk-wiki/src/gc.ts:95-128`, `apps/cli/src/wiki/maintenance.ts:186-198`, `packages/kk-wiki/tests/gc.test.ts:102-112` (dry-run default preserved; malformed index blocks destructive GC closed) |

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| AC1 | MET | test+command | `packages/kk-wiki/tests/raw.test.ts:77-99`, `packages/kk-wiki/tests/gc.test.ts:74-112`, `apps/cli/tests/wiki/maintenance.test.ts:80-103`, light gate PASS (`0472-check-receipt.json`) |

Verdict: PASS

### References

- Design: docs/design/kk-wiki-workspace.md
- Decision: ADR-063, docs/00_ADR.md
- Research and audit: docs/plans/2026-11-30-kk-wiki-evolution-brainstorm.md
- Verified current tree: packages/kk-wiki/src/raw.ts:64; packages/kk-wiki/src/gc.ts:30; apps/cli/src/wiki/ingest.ts:1
- Upstream: 0470, 0471
- Repeated artifact root: .spur/run/0472-… (driver evidence); product durability follows the vault-local design.

### History

- 2026-12-01T06:04:34.411Z todo → wip (system)
- 2026-12-01T06:05:24.884Z wip → testing (system)
- 2026-12-01T06:05:26.098Z testing → done (system)

