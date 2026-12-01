---
schema_version: 1
name: Round trip OKF knowledge through explicit wiki adapters
status: todo
template: feature-impl
created_at: 2026-12-01T05:24:16.607Z
updated_at: "2026-12-01T05:25:57.486Z"
feature_id: I2
priority: P1
tags:
  - wiki
  - I2
estimate_hours: 6

---

## 0474. Round trip OKF knowledge through explicit wiki adapters

### Background

I1 mechanics are implemented but the dated audit found integrity and usability gaps. Implements: R5 — OKF bundles round trip without discarding knowledge.

Current-tree premises: packages/kk-wiki/src/page.ts:15; packages/kk-wiki/src/publish.ts:1; apps/cli/src/commands/wiki.ts:127. These paths were inspected during discovery and planning; desired changes below are future requirements.

Rubric: E6 D1 L2 C1 R1; one cohesive observable capability. Upstream ordering: Preserve wiki metadata and classify compiled navigation; Apply guarded wiki changes with durable recovery; Keep raw wiki evidence immutable and safely reclaimable; Resolve bilingual wiki identities and Markdown graph edges.

### Requirements

- [ ] R1. Read valid OKF without requiring legacy updated_at and retain unknown types, nested fields, reserved documents and dangling references.
- [ ] R2. Preserve structured source IDs/claim footnotes, generation, revision-bound verification, lifecycle and inert computation metadata through semantic round-trip fixtures.
- [ ] R3. Expose compatibility diagnostics and planned import/export CLI surfaces without executing imported resources or inventing verification.

Out of scope: new graph service, dependency/toolchain, production vault mutation, deployment and unrelated refactoring.

### Acceptance Criteria

- [ ] AC1 — OKF bundles round trip without discarding knowledge

```gherkin
Scenario: AC1 — OKF bundles round trip without discarding knowledge (req: R1; R2; R3)
Given a legacy KK vault and an external OKF bundle with structured sources, trust, lifecycle and unknown fields or types
    When the operator explicitly imports and exports the bundle
    Then preserved documents retain metadata and claim attribution through the documented compatibility mapping
    And unknown types and dangling links remain consumable with diagnostics rather than destructive rejection
    And no verification event is invented and no embedded computation or instruction is executed
```

Verification: use the task-owned E2E fixture and retain okf-compatibility.json and input/export semantic comparison; do not use a mock of the behavior under test.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-01T05:25:57.162Z

- Closed: use ADR-063 and docs/design/kk-wiki-workspace.md; preserve legacy contracts and deterministic library ownership.
- Closed: no new runtime, dependency or graph server; computation execution is I5 and remains inert here.
- Closed: implement only owned source/tests/docs, with failing E2E behavior cases authored before code.
- Closed: consume upstream 0470, 0471, 0472, 0473 outcomes; final handoff binds these dependencies through Spur.
- Deferred to future execution owner: approval for actual workflow/config policy changes where required by AGENTS.md; this planning run changes no workflow/config.
- No unresolved product decision prevents this task from starting after dependencies.

### Design

Chosen approach: Add planned import-okf/export-okf adapters over the shared document model, not a replacement for the legacy schema. Retain external type, structured sources and extension metadata; report lossy mappings. Stage imports for guarded apply; export is a non-destructive projection.

Owned files and callers: packages/kk-wiki/src new OKF adapter and exports; apps/cli/src/wiki adapter and commands/wiki.ts; tests; docs/04_DESIGN.md; wiki-authoring references.

Authority: ADR-063; docs/design/kk-wiki-workspace.md. Preserve ADR-048 model-free ownership, legacy command envelopes and caller validation. Reject a parallel storage or rendering stack.

Dependency contract: consume Preserve wiki metadata and classify compiled navigation; Apply guarded wiki changes with durable recovery; Keep raw wiki evidence immutable and safely reclaimable; Resolve bilingual wiki identities and Markdown graph edges; leave the evidence artifact and stable additive contracts for downstream tasks.

Execution budget: 6h engineering estimate; first implementation session should preserve partial evidence at 90 minutes. requireDiff: true; mutationPolicy: source-and-tests only inside owned scope. Evidence: okf-compatibility.json and input/export semantic comparison.

Frozen handoff: upstream WBS 0470, 0471, 0472, 0473 supply their recorded contracts; do not re-own upstream behavior. The task-owned scenario in Acceptance Criteria remains the completion boundary. Proposed names and DTOs are fixed by docs/design/kk-wiki-workspace.md §§2-8; shared internal helper names may follow repository conventions without adding public APIs.

Premises verified on 2026-11-30: packages/kk-wiki/src/page.ts:15; packages/kk-wiki/src/publish.ts:1; apps/cli/src/commands/wiki.ts:127. One main worktree and no wip tasks were present at ready preparation. The implementation must recheck state before edits. Source code is unchanged in this planning run; full baseline runtime tests have unrelated failures retained in the research record.

### Plan

1. Recheck current premises and upstream task outcomes; enumerate failures and author the temporary-vault/browser E2E regression fixture before implementation.
2. Implement the three R-items through the shared seam; inspect all callers and preserve existing validation and protected data.
3. Exercise success, malformed input, restart/concurrency and compatibility edges; save okf-compatibility.json and input/export semantic comparison.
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
- Verified current tree: packages/kk-wiki/src/page.ts:15; packages/kk-wiki/src/publish.ts:1; apps/cli/src/commands/wiki.ts:127
- Upstream: 0470, 0471, 0472, 0473
- Repeated artifact root: .spur/run/0474-… (driver evidence); product durability follows the vault-local design.

### History
