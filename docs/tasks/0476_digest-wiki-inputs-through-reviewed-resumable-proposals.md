---
schema_version: 1
name: Digest wiki inputs through reviewed resumable proposals
status: todo
template: feature-impl
created_at: 2026-12-01T05:24:16.609Z
updated_at: "2026-12-01T05:26:02.676Z"
feature_id: I2
priority: P1
tags:
  - wiki
  - I2
estimate_hours: 8

---

## 0476. Digest wiki inputs through reviewed resumable proposals

### Background

I1 mechanics are implemented but the dated audit found integrity and usability gaps. Implements: R7 — Digestion produces reviewed source backed revisions and resumes safely.

Current-tree premises: plugins/kk/skills/wiki-authoring/SKILL.md:17; apps/cli/src/wiki/write-verbs.ts:77; apps/cli/src/board/action-plane.ts:1. These paths were inspected during discovery and planning; desired changes below are future requirements.

Rubric: E8 D1 L2 C1 R1; one cohesive observable capability. Upstream ordering: Apply guarded wiki changes with durable recovery; Keep raw wiki evidence immutable and safely reclaimable; Resolve bilingual wiki identities and Markdown graph edges; Round trip OKF knowledge through explicit wiki adapters; Capture wiki inputs with durable attempt history.

### Requirements

- [ ] R1. Validate a source-backed proposal and show its diff before explicit accept/reject; rejected proposals never mutate content.
- [ ] R2. Resume failed/interrupted attempts using original identities and guarded apply with no duplicate page append.
- [ ] R3. Expose stale-source and needs-reverification states without allowing model output to execute commands or certify truth.

Out of scope: new graph service, dependency/toolchain, production vault mutation, deployment and unrelated refactoring.

### Acceptance Criteria

- [ ] AC1 — Digestion produces reviewed source backed revisions and resumes safely

```gherkin
Scenario: AC1 — Digestion produces reviewed source backed revisions and resumes safely (req: R1; R2; R3)
Given a captured input and the existing wiki authoring skill running through a Spur workflow
    When an agent proposes page changes and an operator reviews or rejects the validated proposal
    Then only accepted source backed changes enter canonical content through guarded recoverable writes
    And failed or interrupted attempts can resume with their original evidence and no repeated page append
    And a changed source flags dependent revisions for review while preserving superseded evidence and conflicting claims
```

Verification: use the task-owned E2E fixture and retain temporary-vault workflow trace, reviewed diff and recovery manifest; do not use a mock of the behavior under test.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-01T05:26:02.311Z

- Closed: use ADR-063 and docs/design/kk-wiki-workspace.md; preserve legacy contracts and deterministic library ownership.
- Closed: no new runtime, dependency or graph server; computation execution is I5 and remains inert here.
- Closed: implement only owned source/tests/docs, with failing E2E behavior cases authored before code.
- Closed: consume upstream 0471, 0472, 0473, 0474, 0475 outcomes; final handoff binds these dependencies through Spur.
- Deferred to future execution owner: approval for actual workflow/config policy changes where required by AGENTS.md; this planning run changes no workflow/config.
- No unresolved product decision prevents this task from starting after dependencies.

### Design

Chosen approach: Spur owns capture-normalize-context-propose-validate-review-apply-compile/lint states; the authoring skill emits structured proposals, KK validates and applies. Durable proposals bind snapshots, source locators and preimage hashes. Changed sources mark dependent revisions for review, preserving conflict/supersession evidence.

Owned files and callers: plugins/kk new kk-wiki-digest workflow and bounded stage bodies; wiki-authoring skill; CLI proposal/recovery verbs; tests; docs/04_DESIGN.md.

Authority: ADR-063; docs/design/kk-wiki-workspace.md. Preserve ADR-048 model-free ownership, legacy command envelopes and caller validation. Reject a parallel storage or rendering stack.

Dependency contract: consume Apply guarded wiki changes with durable recovery; Keep raw wiki evidence immutable and safely reclaimable; Resolve bilingual wiki identities and Markdown graph edges; Round trip OKF knowledge through explicit wiki adapters; Capture wiki inputs with durable attempt history; leave the evidence artifact and stable additive contracts for downstream tasks.

Execution budget: 8h engineering estimate; first implementation session should preserve partial evidence at 90 minutes. requireDiff: true; mutationPolicy: source-and-tests only inside owned scope. Evidence: temporary-vault workflow trace, reviewed diff and recovery manifest.

Frozen handoff: upstream WBS 0471, 0472, 0473, 0474, 0475 supply their recorded contracts; do not re-own upstream behavior. The task-owned scenario in Acceptance Criteria remains the completion boundary. Proposed names and DTOs are fixed by docs/design/kk-wiki-workspace.md §§2-8; shared internal helper names may follow repository conventions without adding public APIs.

Premises verified on 2026-11-30: plugins/kk/skills/wiki-authoring/SKILL.md:17; apps/cli/src/wiki/write-verbs.ts:77; apps/cli/src/board/action-plane.ts:1. One main worktree and no wip tasks were present at ready preparation. The implementation must recheck state before edits. Source code is unchanged in this planning run; full baseline runtime tests have unrelated failures retained in the research record.

### Plan

1. Recheck current premises and upstream task outcomes; enumerate failures and author the temporary-vault/browser E2E regression fixture before implementation.
2. Implement the three R-items through the shared seam; inspect all callers and preserve existing validation and protected data.
3. Exercise success, malformed input, restart/concurrency and compatibility edges; save temporary-vault workflow trace, reviewed diff and recovery manifest.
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
- Verified current tree: plugins/kk/skills/wiki-authoring/SKILL.md:17; apps/cli/src/wiki/write-verbs.ts:77; apps/cli/src/board/action-plane.ts:1
- Upstream: 0471, 0472, 0473, 0474, 0475
- Repeated artifact root: .spur/run/0476-… (driver evidence); product durability follows the vault-local design.

### History
