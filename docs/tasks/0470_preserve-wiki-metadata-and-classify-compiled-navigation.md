---
schema_version: 1
name: Preserve wiki metadata and classify compiled navigation
status: todo
template: feature-impl
created_at: 2026-12-01T05:24:16.595Z
updated_at: "2026-12-01T05:25:46.238Z"
feature_id: I2
priority: P0
tags:
  - wiki
  - I2
estimate_hours: 5

---

## 0470. Preserve wiki metadata and classify compiled navigation

### Background

I1 mechanics are implemented but the dated audit found integrity and usability gaps. Implements: R1 — Existing vault metadata and navigation survive wiki operations.

Current-tree premises: packages/kk-wiki/src/page.ts:77; packages/kk-wiki/src/graph.ts:128; packages/kk-wiki/src/compile.ts:38. These paths were inspected during discovery and planning; desired changes below are future requirements.

Rubric: E5 D1 L2 C1 R2; one cohesive observable capability. Upstream ordering: none.

### Requirements

- [ ] R1. Preserve valid legacy and unknown nested metadata semantically and refuse malformed writes.
- [ ] R2. Make compile then lint consume index/MAP/log documents without fake page metadata.
- [ ] R3. Retain command envelopes and cover all parser/renderer callers with temporary-vault E2E fixtures.

Out of scope: new graph service, dependency/toolchain, production vault mutation, deployment and unrelated refactoring.

### Acceptance Criteria

- [ ] AC1 — Existing vault metadata and navigation survive wiki operations

```gherkin
Scenario: AC1 — Existing vault metadata and navigation survive wiki operations (req: R1; R2; R3)
Given a legacy vault with extension metadata and compiled navigation documents
    When the operator parses and rewrites a valid page and runs compile followed by lint
    Then extension metadata is preserved semantically and reserved index, MAP and log files are classified correctly
    And malformed frontmatter causes a diagnostic without rewriting the original bytes
```

Verification: use the task-owned E2E fixture and retain metadata-roundtrip.json and compile-lint stdout/exit transcript; do not use a mock of the behavior under test.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-01T05:25:45.920Z

- Closed: use ADR-063 and docs/design/kk-wiki-workspace.md; preserve legacy contracts and deterministic library ownership.
- Closed: no new runtime, dependency or graph server; computation execution is I5 and remains inert here.
- Closed: implement only owned source/tests/docs, with failing E2E behavior cases authored before code.
- Closed: consume upstream I1 outcomes; final handoff binds these dependencies through Spur.
- Deferred to future execution owner: approval for actual workflow/config policy changes where required by AGENTS.md; this planning run changes no workflow/config.
- No unresolved product decision prevents this task from starting after dependencies.

### Design

Chosen approach: Use Bun.YAML parse/stringify with shape validation and retained extension values. Separate reserved navigation/log documents from strict legacy page policy; all write/render callers share the document model.

Owned files and callers: packages/kk-wiki/src/{page,graph,compile,write}.ts; dependent package callers; apps/cli/src/wiki; packages/kk-wiki/tests; docs/04_DESIGN.md.

Authority: ADR-063; docs/design/kk-wiki-workspace.md. Preserve ADR-048 model-free ownership, legacy command envelopes and caller validation. Reject a parallel storage or rendering stack.

Dependency contract: consume the existing I1 contracts; leave the evidence artifact and stable additive contracts for downstream tasks.

Execution budget: 5h engineering estimate; first implementation session should preserve partial evidence at 90 minutes. requireDiff: true; mutationPolicy: source-and-tests only inside owned scope. Evidence: metadata-roundtrip.json and compile-lint stdout/exit transcript.

Frozen handoff: upstream WBS none supply their recorded contracts; do not re-own upstream behavior. The task-owned scenario in Acceptance Criteria remains the completion boundary. Proposed names and DTOs are fixed by docs/design/kk-wiki-workspace.md §§2-8; shared internal helper names may follow repository conventions without adding public APIs.

Premises verified on 2026-11-30: packages/kk-wiki/src/page.ts:77; packages/kk-wiki/src/graph.ts:128; packages/kk-wiki/src/compile.ts:38. One main worktree and no wip tasks were present at ready preparation. The implementation must recheck state before edits. Source code is unchanged in this planning run; full baseline runtime tests have unrelated failures retained in the research record.

### Plan

1. Recheck current premises and upstream task outcomes; enumerate failures and author the temporary-vault/browser E2E regression fixture before implementation.
2. Implement the three R-items through the shared seam; inspect all callers and preserve existing validation and protected data.
3. Exercise success, malformed input, restart/concurrency and compatibility edges; save metadata-roundtrip.json and compile-lint stdout/exit transcript.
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
- Verified current tree: packages/kk-wiki/src/page.ts:77; packages/kk-wiki/src/graph.ts:128; packages/kk-wiki/src/compile.ts:38
- Upstream: none
- Repeated artifact root: .spur/run/0470-… (driver evidence); product durability follows the vault-local design.

### History
