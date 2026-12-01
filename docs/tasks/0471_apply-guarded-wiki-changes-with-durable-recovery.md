---
schema_version: 1
name: Apply guarded wiki changes with durable recovery
status: todo
template: feature-impl
created_at: 2026-12-01T05:24:16.599Z
updated_at: "2026-12-01T05:25:49.061Z"
feature_id: I2
priority: P0
tags:
  - wiki
  - I2
estimate_hours: 8

---

## 0471. Apply guarded wiki changes with durable recovery

### Background

I1 mechanics are implemented but the dated audit found integrity and usability gaps. Implements: R2 — Guarded page changes are recoverable and conflict safe.

Current-tree premises: packages/kk-wiki/src/merge.ts:51; packages/kk-wiki/src/write.ts:61; apps/cli/src/wiki/maintenance.ts:56. These paths were inspected during discovery and planning; desired changes below are future requirements.

Rubric: E8 D1 L2 C1 R2; one cohesive observable capability. Upstream ordering: Preserve wiki metadata and classify compiled navigation.

### Requirements

- [ ] R1. Preserve guarded original body bytes for source, target and inbound pages across all writes.
- [ ] R2. Detect preimage changes and reconcile an injected interruption after each planned file replacement without duplicate application.
- [ ] R3. Return actionable conflict/recovery outcomes while preserving existing command contracts.

Out of scope: new graph service, dependency/toolchain, production vault mutation, deployment and unrelated refactoring.

### Acceptance Criteria

- [ ] AC1 — Guarded page changes are recoverable and conflict safe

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

Chosen approach: One per-vault lock and durable operation manifest owns preimages/results and atomic per-file replacements. Recovery resumes only recognized preimage/result bytes; foreign edits conflict. Every existing mutation route uses the shared seam.

Owned files and callers: packages/kk-wiki/src/{write,merge,link}.ts and new recovery helper; apps/cli/src/wiki/{write-verbs,maintenance,link}.ts; tests; docs/04_DESIGN.md.

Authority: ADR-063; docs/design/kk-wiki-workspace.md. Preserve ADR-048 model-free ownership, legacy command envelopes and caller validation. Reject a parallel storage or rendering stack.

Dependency contract: consume Preserve wiki metadata and classify compiled navigation; leave the evidence artifact and stable additive contracts for downstream tasks.

Execution budget: 8h engineering estimate; first implementation session should preserve partial evidence at 90 minutes. requireDiff: true; mutationPolicy: source-and-tests only inside owned scope. Evidence: operation manifest, before/after hashes and interruption-replay transcript.

Frozen handoff: upstream WBS 0470 supply their recorded contracts; do not re-own upstream behavior. The task-owned scenario in Acceptance Criteria remains the completion boundary. Proposed names and DTOs are fixed by docs/design/kk-wiki-workspace.md §§2-8; shared internal helper names may follow repository conventions without adding public APIs.

Premises verified on 2026-11-30: packages/kk-wiki/src/merge.ts:51; packages/kk-wiki/src/write.ts:61; apps/cli/src/wiki/maintenance.ts:56. One main worktree and no wip tasks were present at ready preparation. The implementation must recheck state before edits. Source code is unchanged in this planning run; full baseline runtime tests have unrelated failures retained in the research record.

### Plan

1. Recheck current premises and upstream task outcomes; enumerate failures and author the temporary-vault/browser E2E regression fixture before implementation.
2. Implement the three R-items through the shared seam; inspect all callers and preserve existing validation and protected data.
3. Exercise success, malformed input, restart/concurrency and compatibility edges; save operation manifest, before/after hashes and interruption-replay transcript.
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
- Verified current tree: packages/kk-wiki/src/merge.ts:51; packages/kk-wiki/src/write.ts:61; apps/cli/src/wiki/maintenance.ts:56
- Upstream: 0470
- Repeated artifact root: .spur/run/0471-… (driver evidence); product durability follows the vault-local design.

### History
