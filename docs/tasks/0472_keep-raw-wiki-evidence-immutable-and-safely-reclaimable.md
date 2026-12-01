---
schema_version: 1
name: Keep raw wiki evidence immutable and safely reclaimable
status: todo
template: feature-impl
created_at: 2026-12-01T05:24:16.601Z
updated_at: "2026-12-01T05:25:51.855Z"
feature_id: I2
priority: P0
tags:
  - wiki
  - I2
estimate_hours: 5

---

## 0472. Keep raw wiki evidence immutable and safely reclaimable

### Background

I1 mechanics are implemented but the dated audit found integrity and usability gaps. Implements: R3 — Raw evidence remains immutable and retained until safe reclamation.

Current-tree premises: packages/kk-wiki/src/raw.ts:64; packages/kk-wiki/src/gc.ts:30; apps/cli/src/wiki/ingest.ts:1. These paths were inspected during discovery and planning; desired changes below are future requirements.

Rubric: E5 D1 L2 C1 R2; one cohesive observable capability. Upstream ordering: Preserve wiki metadata and classify compiled navigation; Apply guarded wiki changes with durable recovery.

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

Chosen approach: Preserve first snapshot bytes on repeated identity; resolve source IDs and canonical vault-relative/absolute references through one retention resolver. Pending/proposal/recovery ownership retains evidence; index defects fail destructive GC closed.

Owned files and callers: packages/kk-wiki/src/{raw,gc}.ts; apps/cli/src/wiki/{ingest,maintenance}.ts; tests; docs/04_DESIGN.md.

Authority: ADR-063; docs/design/kk-wiki-workspace.md. Preserve ADR-048 model-free ownership, legacy command envelopes and caller validation. Reject a parallel storage or rendering stack.

Dependency contract: consume Preserve wiki metadata and classify compiled navigation; Apply guarded wiki changes with durable recovery; leave the evidence artifact and stable additive contracts for downstream tasks.

Execution budget: 5h engineering estimate; first implementation session should preserve partial evidence at 90 minutes. requireDiff: true; mutationPolicy: source-and-tests only inside owned scope. Evidence: snapshot-hash.json and retained/deleted dry-run GC fixture transcript.

Frozen handoff: upstream WBS 0470, 0471 supply their recorded contracts; do not re-own upstream behavior. The task-owned scenario in Acceptance Criteria remains the completion boundary. Proposed names and DTOs are fixed by docs/design/kk-wiki-workspace.md §§2-8; shared internal helper names may follow repository conventions without adding public APIs.

Premises verified on 2026-11-30: packages/kk-wiki/src/raw.ts:64; packages/kk-wiki/src/gc.ts:30; apps/cli/src/wiki/ingest.ts:1. One main worktree and no wip tasks were present at ready preparation. The implementation must recheck state before edits. Source code is unchanged in this planning run; full baseline runtime tests have unrelated failures retained in the research record.

### Plan

1. Recheck current premises and upstream task outcomes; enumerate failures and author the temporary-vault/browser E2E regression fixture before implementation.
2. Implement the three R-items through the shared seam; inspect all callers and preserve existing validation and protected data.
3. Exercise success, malformed input, restart/concurrency and compatibility edges; save snapshot-hash.json and retained/deleted dry-run GC fixture transcript.
4. Update owning surface documentation and run focused checks, then required lint/test/build and Spur gates; record actual results without suppressions.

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
