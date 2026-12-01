---
schema_version: 1
name: Measure bilingual wiki retrieval and source-backed context
status: todo
template: feature-impl
created_at: 2026-12-01T05:24:16.610Z
updated_at: "2026-12-01T05:26:10.531Z"
feature_id: I2
priority: P1
tags:
  - wiki
  - I2
estimate_hours: 5

---

## 0479. Measure bilingual wiki retrieval and source-backed context

### Background

I1 mechanics are implemented but the dated audit found integrity and usability gaps. Implements: R10 — Retrieval decisions are grounded in repeatable bilingual evidence.

Current-tree premises: packages/kk-wiki/src/query.ts:18; packages/kk-wiki/src/context.ts:1; docs/plans/2026-11-30-kk-wiki-evolution-brainstorm.md:27. These paths were inspected during discovery and planning; desired changes below are future requirements.

Rubric: E5 D1 L2 C1 R1; one cohesive observable capability. Upstream ordering: Resolve bilingual wiki identities and Markdown graph edges; Capture wiki inputs with durable attempt history; Digest wiki inputs through reviewed resumable proposals; Read wiki pages and evidence in the native Board.

### Requirements

- [ ] R1. Retrieve Chinese and English evidence for direct, multi-hop, correction, conflict and no-answer cases with bounded context.
- [ ] R2. Produce replayable quality/citation, latency, context-size and observable-cost results with retained failures.
- [ ] R3. Carry dated primary-source research and explicit ledger/reader/inbox/OKF judgments into the report without universal SOTA claims.

Out of scope: new graph service, dependency/toolchain, production vault mutation, deployment and unrelated refactoring.

### Acceptance Criteria

- [ ] AC1 — Retrieval decisions are grounded in repeatable bilingual evidence

```gherkin
Scenario: AC1 — Retrieval decisions are grounded in repeatable bilingual evidence (req: R1; R2; R3)
Given the dated article audit, primary source comparison and a fixed bilingual wiki question set
    When lexical retrieval and bounded graph context are evaluated on direct, multi-hop, correction, conflict and unanswerable queries
    Then an artifact records source citation retrieval, latency and context size with cost where observable
    And the report retains the judgments on ledger, reader, inbox and OKF with the reasons for deferred infrastructure
    And advanced retrieval adoption is recommended only against measured quality and cost rather than a universal state of the art claim
```

Verification: use the task-owned E2E fixture and retain wiki-retrieval-eval.json and source-cited recommendation report; do not use a mock of the behavior under test.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-01T05:26:10.143Z

- Closed: use ADR-063 and docs/design/kk-wiki-workspace.md; preserve legacy contracts and deterministic library ownership.
- Closed: no new runtime, dependency or graph server; computation execution is I5 and remains inert here.
- Closed: implement only owned source/tests/docs, with failing E2E behavior cases authored before code.
- Closed: consume upstream 0473, 0475, 0476, 0477 outcomes; final handoff binds these dependencies through Spur.
- Deferred to future execution owner: approval for actual workflow/config policy changes where required by AGENTS.md; this planning run changes no workflow/config.
- No unresolved product decision prevents this task from starting after dependencies.

### Design

Chosen approach: Repair multilingual query terms and compare bounded lexical-plus-graph context against the frozen baseline using a fixed bilingual fixture. Cap pages/bytes and deduplicate revisions; expose source locators and freshness. Keep graph/vector backends and PageRank as I3 experiments.

Owned files and callers: packages/kk-wiki/src/{query,context}.ts; CLI retrieval DTOs; bilingual E2E fixtures/evaluation runner; research report; docs/04_DESIGN.md.

Authority: ADR-063; docs/design/kk-wiki-workspace.md. Preserve ADR-048 model-free ownership, legacy command envelopes and caller validation. Reject a parallel storage or rendering stack.

Dependency contract: consume Resolve bilingual wiki identities and Markdown graph edges; Capture wiki inputs with durable attempt history; Digest wiki inputs through reviewed resumable proposals; Read wiki pages and evidence in the native Board; leave the evidence artifact and stable additive contracts for downstream tasks.

Execution budget: 5h engineering estimate; first implementation session should preserve partial evidence at 90 minutes. requireDiff: true; mutationPolicy: source-and-tests only inside owned scope. Evidence: wiki-retrieval-eval.json and source-cited recommendation report.

Frozen handoff: upstream WBS 0473, 0475, 0476, 0477 supply their recorded contracts; do not re-own upstream behavior. The task-owned scenario in Acceptance Criteria remains the completion boundary. Proposed names and DTOs are fixed by docs/design/kk-wiki-workspace.md §§2-8; shared internal helper names may follow repository conventions without adding public APIs.

Premises verified on 2026-11-30: packages/kk-wiki/src/query.ts:18; packages/kk-wiki/src/context.ts:1; docs/plans/2026-11-30-kk-wiki-evolution-brainstorm.md:27. One main worktree and no wip tasks were present at ready preparation. The implementation must recheck state before edits. Source code is unchanged in this planning run; full baseline runtime tests have unrelated failures retained in the research record.

### Plan

1. Recheck current premises and upstream task outcomes; enumerate failures and author the temporary-vault/browser E2E regression fixture before implementation.
2. Implement the three R-items through the shared seam; inspect all callers and preserve existing validation and protected data.
3. Exercise success, malformed input, restart/concurrency and compatibility edges; save wiki-retrieval-eval.json and source-cited recommendation report.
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
- Verified current tree: packages/kk-wiki/src/query.ts:18; packages/kk-wiki/src/context.ts:1; docs/plans/2026-11-30-kk-wiki-evolution-brainstorm.md:27
- Upstream: 0473, 0475, 0476, 0477
- Repeated artifact root: .spur/run/0479-… (driver evidence); product durability follows the vault-local design.

### History
