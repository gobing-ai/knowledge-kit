---
schema_version: 1
name: Keep raw wiki evidence immutable and safely reclaimable
status: todo
template: feature-impl
created_at: 2026-12-01T05:24:16.601Z
updated_at: "2026-12-01T05:40:13.905Z"
feature_id: I2
priority: P0
tags:
  - wiki
  - I2
estimate_hours: 5

dependencies: ["0470", "0471"]
---

## 0472. Keep raw wiki evidence immutable and safely reclaimable

### Background

I1 mechanics are implemented but the dated audit found integrity and usability gaps. Implements: R3 — Raw evidence remains immutable and retained until safe reclamation.

Current-tree premises: packages/kk-wiki/src/raw.ts:64; packages/kk-wiki/src/gc.ts:30; apps/cli/src/wiki/ingest.ts:1. These paths were inspected during discovery and planning; desired changes below are future requirements.

Rubric: E5 D1 L2 C1 R2; one cohesive observable capability. Upstream ordering: Preserve wiki metadata and classify compiled navigation; Apply guarded wiki changes with durable recovery.

**Refine corrections (2026-11-30):**
- Frontmatter `dependencies[]` was empty despite Design/Q&A naming upstream `0470`, `0471` → bound `dependencies: [0470, 0471]` via `spur task deps`.

### Requirements

- [ ] R1. Repeated capture of identical origin/body preserves original snapshot bytes and first ingestion time.
- [ ] R2. GC retains ID/path/structured references and all pending or recovery-owned snapshots.
- [ ] R3. Keep dry-run default and refuse deletion when provenance or index integrity cannot establish safety.

Out of scope: new graph service, dependency/toolchain, production vault mutation, deployment and unrelated refactoring.

### Acceptance Criteria

- [ ] AC1 — Raw evidence remains immutable and retained until safe reclamation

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

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Design: docs/design/kk-wiki-workspace.md
- Decision: ADR-063, docs/00_ADR.md
- Research and audit: docs/plans/2026-11-30-kk-wiki-evolution-brainstorm.md
- Verified current tree: packages/kk-wiki/src/raw.ts:64; packages/kk-wiki/src/gc.ts:30; apps/cli/src/wiki/ingest.ts:1
- Upstream: 0470, 0471
- Repeated artifact root: .spur/run/0472-… (driver evidence); product durability follows the vault-local design.

### History
