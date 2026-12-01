---
schema_version: 1
name: Submit and review wiki digestion from the Board inbox
status: todo
template: feature-impl
created_at: 2026-12-01T05:24:16.610Z
updated_at: "2026-12-01T05:26:07.958Z"
feature_id: I2
priority: P1
tags:
  - wiki
  - I2
estimate_hours: 7

---

## 0478. Submit and review wiki digestion from the Board inbox

### Background

I1 mechanics are implemented but the dated audit found integrity and usability gaps. Implements: R9 — The inbox launches and tracks URL or text digestion.

Current-tree premises: apps/cli/src/board/actions.ts:1; apps/cli/src/board/action-plane.ts:1; apps/board/src/shared/api.ts:187. These paths were inspected during discovery and planning; desired changes below are future requirements.

Rubric: E7 D1 L2 C1 R1; one cohesive observable capability. Upstream ordering: Capture wiki inputs with durable attempt history; Digest wiki inputs through reviewed resumable proposals; Read wiki pages and evidence in the native Board.

### Requirements

- [ ] R1. Submit URL or pasted text to the selected configured vault and display accepted input/attempt IDs plus pending snapshot state.
- [ ] R2. Show progress, errors, proposal diff, accept/reject/retry and resulting page links without duplicate submission/application.
- [ ] R3. Reject arbitrary server paths/argv, unsafe URL redirects and oversized requests while preserving same-origin action controls.

Out of scope: new graph service, dependency/toolchain, production vault mutation, deployment and unrelated refactoring.

### Acceptance Criteria

- [ ] AC1 — The inbox launches and tracks URL or text digestion

```gherkin
Scenario: AC1 — The inbox launches and tracks URL or text digestion (req: R1; R2; R3)
Given an authorized Board user and an explicitly selected wiki vault
    When the user submits a URL or pasted text and later retries a failed step or reviews its proposal
    Then the inbox returns durable input and attempt identifiers and shows progress, errors, review actions and resulting pages
    And repeat submission does not apply the same content twice
    And request limits, URL policy and action gating reject unsafe requests without accepting arbitrary server paths or commands
```

Verification: use the task-owned E2E fixture and retain browser submission/retry/review screenshots and durable IDs/resulting page hashes; do not use a mock of the behavior under test.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-01T05:26:07.590Z

- Closed: use ADR-063 and docs/design/kk-wiki-workspace.md; preserve legacy contracts and deterministic library ownership.
- Closed: no new runtime, dependency or graph server; computation execution is I5 and remains inert here.
- Closed: implement only owned source/tests/docs, with failing E2E behavior cases authored before code.
- Closed: consume upstream 0475, 0476, 0477 outcomes; final handoff binds these dependencies through Spur.
- Deferred to future execution owner: approval for actual workflow/config policy changes where required by AGENTS.md; this planning run changes no workflow/config.
- No unresolved product decision prevents this task from starting after dependencies.

### Design

Chosen approach: Extend the wiki module with URL/text intake and existing action-plane launch/retry. Return durable IDs promptly; follow attempt/proposal progress and explicit review. Enforce server action gating, body/time limits and HTTP(S) network policy including DNS/redirect private-target rejection.

Owned files and callers: apps/board/src/wiki inbox; CLI Board wiki actions; capture/network-policy seam; E2E fixtures; docs/04_DESIGN.md.

Authority: ADR-063; docs/design/kk-wiki-workspace.md. Preserve ADR-048 model-free ownership, legacy command envelopes and caller validation. Reject a parallel storage or rendering stack.

Dependency contract: consume Capture wiki inputs with durable attempt history; Digest wiki inputs through reviewed resumable proposals; Read wiki pages and evidence in the native Board; leave the evidence artifact and stable additive contracts for downstream tasks.

Execution budget: 7h engineering estimate; first implementation session should preserve partial evidence at 90 minutes. requireDiff: true; mutationPolicy: source-and-tests only inside owned scope. Evidence: browser submission/retry/review screenshots and durable IDs/resulting page hashes.

Frozen handoff: upstream WBS 0475, 0476, 0477 supply their recorded contracts; do not re-own upstream behavior. The task-owned scenario in Acceptance Criteria remains the completion boundary. Proposed names and DTOs are fixed by docs/design/kk-wiki-workspace.md §§2-8; shared internal helper names may follow repository conventions without adding public APIs.

Premises verified on 2026-11-30: apps/cli/src/board/actions.ts:1; apps/cli/src/board/action-plane.ts:1; apps/board/src/shared/api.ts:187. One main worktree and no wip tasks were present at ready preparation. The implementation must recheck state before edits. Source code is unchanged in this planning run; full baseline runtime tests have unrelated failures retained in the research record.

### Plan

1. Recheck current premises and upstream task outcomes; enumerate failures and author the temporary-vault/browser E2E regression fixture before implementation.
2. Implement the three R-items through the shared seam; inspect all callers and preserve existing validation and protected data.
3. Exercise success, malformed input, restart/concurrency and compatibility edges; save browser submission/retry/review screenshots and durable IDs/resulting page hashes.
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
- Verified current tree: apps/cli/src/board/actions.ts:1; apps/cli/src/board/action-plane.ts:1; apps/board/src/shared/api.ts:187
- Upstream: 0475, 0476, 0477
- Repeated artifact root: .spur/run/0478-… (driver evidence); product durability follows the vault-local design.

### History
