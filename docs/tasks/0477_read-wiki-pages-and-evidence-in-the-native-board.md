---
schema_version: 1
name: Read wiki pages and evidence in the native Board
status: todo
template: feature-impl
created_at: 2026-12-01T05:24:16.609Z
updated_at: "2026-12-01T05:26:05.349Z"
feature_id: I2
priority: P1
tags:
  - wiki
  - I2
estimate_hours: 6

---

## 0477. Read wiki pages and evidence in the native Board

### Background

I1 mechanics are implemented but the dated audit found integrity and usability gaps. Implements: R8 — The Board reader makes wiki knowledge and evidence navigable.

Current-tree premises: apps/board/src/shared/api.ts:187; apps/cli/src/board/reader.ts:1; .spur/config.yaml:21. These paths were inspected during discovery and planning; desired changes below are future requirements.

Rubric: E6 D1 L2 C1 R1; one cohesive observable capability. Upstream ordering: Resolve bilingual wiki identities and Markdown graph edges; Round trip OKF knowledge through explicit wiki adapters; Capture wiki inputs with durable attempt history.

### Requirements

- [ ] R1. Browse and search an explicit vault with rendered pages, outline, outgoing/backlinks, sources and revision/freshness/trust states.
- [ ] R2. Enforce root/symlink containment and safe URL/HTML rendering at the boundary.
- [ ] R3. Provide keyboard-accessible loading, empty, missing-page and failed-read states with browser evidence.

Out of scope: new graph service, dependency/toolchain, production vault mutation, deployment and unrelated refactoring.

### Acceptance Criteria

- [ ] AC1 — The Board reader makes wiki knowledge and evidence navigable

```gherkin
Scenario: AC1 — The Board reader makes wiki knowledge and evidence navigable (req: R1; R2; R3)
Given an explicitly selected vault with linked pages, source evidence and freshness or verification metadata
    When a user searches and opens a page in the native Board wiki module
    Then the reader shows rendered content, navigation, backlinks, source locators and advisory freshness or trust state
    And keyboard navigation, empty results, missing pages and failed reads have accessible usable states
    And unsafe markup and paths outside the selected vault are refused or rendered inert
```

Verification: use the task-owned E2E fixture and retain browser screenshots and reader navigation/accessibility result JSON; do not use a mock of the behavior under test.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-01T05:26:05.025Z

- Closed: use ADR-063 and docs/design/kk-wiki-workspace.md; preserve legacy contracts and deterministic library ownership.
- Closed: no new runtime, dependency or graph server; computation execution is I5 and remains inert here.
- Closed: implement only owned source/tests/docs, with failing E2E behavior cases authored before code.
- Closed: consume upstream 0473, 0474, 0475 outcomes; final handoff binds these dependencies through Spur.
- Deferred to future execution owner: approval for actual workflow/config policy changes where required by AGENTS.md; this planning run changes no workflow/config.
- No unresolved product decision prevents this task from starting after dependencies.

### Design

Chosen approach: Add one native kk-wiki reader module with constrained server-configured vault IDs, paginated search/page DTOs and gateway-aware API helpers. Render inert Markdown and link/backlink/source panels; reuse the existing Board build and shell rather than adding a server/runtime.

Owned files and callers: apps/board/src new wiki module; apps/cli/src/board wiki adapter; scripts/build-board.ts; module registration; browser fixtures; docs/04_DESIGN.md.

Authority: ADR-063; docs/design/kk-wiki-workspace.md. Preserve ADR-048 model-free ownership, legacy command envelopes and caller validation. Reject a parallel storage or rendering stack.

Dependency contract: consume Resolve bilingual wiki identities and Markdown graph edges; Round trip OKF knowledge through explicit wiki adapters; Capture wiki inputs with durable attempt history; leave the evidence artifact and stable additive contracts for downstream tasks.

Execution budget: 6h engineering estimate; first implementation session should preserve partial evidence at 90 minutes. requireDiff: true; mutationPolicy: source-and-tests only inside owned scope. Evidence: browser screenshots and reader navigation/accessibility result JSON.

Frozen handoff: upstream WBS 0473, 0474, 0475 supply their recorded contracts; do not re-own upstream behavior. The task-owned scenario in Acceptance Criteria remains the completion boundary. Proposed names and DTOs are fixed by docs/design/kk-wiki-workspace.md §§2-8; shared internal helper names may follow repository conventions without adding public APIs.

Premises verified on 2026-11-30: apps/board/src/shared/api.ts:187; apps/cli/src/board/reader.ts:1; .spur/config.yaml:21. One main worktree and no wip tasks were present at ready preparation. The implementation must recheck state before edits. Source code is unchanged in this planning run; full baseline runtime tests have unrelated failures retained in the research record.

### Plan

1. Recheck current premises and upstream task outcomes; enumerate failures and author the temporary-vault/browser E2E regression fixture before implementation.
2. Implement the three R-items through the shared seam; inspect all callers and preserve existing validation and protected data.
3. Exercise success, malformed input, restart/concurrency and compatibility edges; save browser screenshots and reader navigation/accessibility result JSON.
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
- Verified current tree: apps/board/src/shared/api.ts:187; apps/cli/src/board/reader.ts:1; .spur/config.yaml:21
- Upstream: 0473, 0474, 0475
- Repeated artifact root: .spur/run/0477-… (driver evidence); product durability follows the vault-local design.

### History
