---
schema_version: 1
name: Resolve bilingual wiki identities and Markdown graph edges
status: todo
template: feature-impl
created_at: 2026-12-01T05:24:16.607Z
updated_at: "2026-12-01T05:25:54.765Z"
feature_id: I2
priority: P1
tags:
  - wiki
  - I2
estimate_hours: 6

---

## 0473. Resolve bilingual wiki identities and Markdown graph edges

### Background

I1 mechanics are implemented but the dated audit found integrity and usability gaps. Implements: R4 — Bilingual page identity and Markdown edges resolve consistently.

Current-tree premises: packages/kk-wiki/src/page.ts:168; packages/kk-wiki/src/graph.ts:69; packages/kk-wiki/src/lint.ts:15. These paths were inspected during discovery and planning; desired changes below are future requirements.

Rubric: E6 D1 L2 C1 R1; one cohesive observable capability. Upstream ordering: Preserve wiki metadata and classify compiled navigation; Apply guarded wiki changes with durable recovery.

### Requirements

- [ ] R1. Chinese titles produce stable nonempty identities and collision diagnostics without renaming existing ASCII pages.
- [ ] R2. Markdown/wikilink relative and bundle-root paths, anchors and redirects resolve consistently in link/lint/context/merge.
- [ ] R3. Bound redirect traversal and preserve protected content while exposing backlinks from the same graph.

Out of scope: new graph service, dependency/toolchain, production vault mutation, deployment and unrelated refactoring.

### Acceptance Criteria

- [ ] AC1 — Bilingual page identity and Markdown edges resolve consistently

```gherkin
Scenario: AC1 — Bilingual page identity and Markdown edges resolve consistently (req: R1; R2; R3)
Given Chinese and English pages with legacy slugs, wikilinks, Markdown paths, anchors and redirects
    When link, lint, context and merge resolve references
    Then Chinese identities remain nonempty and collision safe while existing ASCII paths keep resolving
    And directed edges and backlinks identify the same targets without treating code examples as live links
```

Verification: use the task-owned E2E fixture and retain bilingual-graph.json with resolved edges and redirect-cycle diagnostics; do not use a mock of the behavior under test.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-01T05:25:54.380Z

- Closed: use ADR-063 and docs/design/kk-wiki-workspace.md; preserve legacy contracts and deterministic library ownership.
- Closed: no new runtime, dependency or graph server; computation execution is I5 and remains inert here.
- Closed: implement only owned source/tests/docs, with failing E2E behavior cases authored before code.
- Closed: consume upstream 0470, 0471 outcomes; final handoff binds these dependencies through Spur.
- Deferred to future execution owner: approval for actual workflow/config policy changes where required by AGENTS.md; this planning run changes no workflow/config.
- No unresolved product decision prevents this task from starting after dependencies.

### Design

Chosen approach: Preserve ASCII identities and add nonempty collision-safe Unicode identities. One canonical resolver handles paths, aliases, anchors and redirects, populating both outgoing edges and backlinks; external URLs and code examples are excluded.

Owned files and callers: packages/kk-wiki/src/{page,graph,link,lint,merge,context}.ts; CLI callers; tests; docs/04_DESIGN.md.

Authority: ADR-063; docs/design/kk-wiki-workspace.md. Preserve ADR-048 model-free ownership, legacy command envelopes and caller validation. Reject a parallel storage or rendering stack.

Dependency contract: consume Preserve wiki metadata and classify compiled navigation; Apply guarded wiki changes with durable recovery; leave the evidence artifact and stable additive contracts for downstream tasks.

Execution budget: 6h engineering estimate; first implementation session should preserve partial evidence at 90 minutes. requireDiff: true; mutationPolicy: source-and-tests only inside owned scope. Evidence: bilingual-graph.json with resolved edges and redirect-cycle diagnostics.

Frozen handoff: upstream WBS 0470, 0471 supply their recorded contracts; do not re-own upstream behavior. The task-owned scenario in Acceptance Criteria remains the completion boundary. Proposed names and DTOs are fixed by docs/design/kk-wiki-workspace.md §§2-8; shared internal helper names may follow repository conventions without adding public APIs.

Premises verified on 2026-11-30: packages/kk-wiki/src/page.ts:168; packages/kk-wiki/src/graph.ts:69; packages/kk-wiki/src/lint.ts:15. One main worktree and no wip tasks were present at ready preparation. The implementation must recheck state before edits. Source code is unchanged in this planning run; full baseline runtime tests have unrelated failures retained in the research record.

### Plan

1. Recheck current premises and upstream task outcomes; enumerate failures and author the temporary-vault/browser E2E regression fixture before implementation.
2. Implement the three R-items through the shared seam; inspect all callers and preserve existing validation and protected data.
3. Exercise success, malformed input, restart/concurrency and compatibility edges; save bilingual-graph.json with resolved edges and redirect-cycle diagnostics.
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
- Verified current tree: packages/kk-wiki/src/page.ts:168; packages/kk-wiki/src/graph.ts:69; packages/kk-wiki/src/lint.ts:15
- Upstream: 0470, 0471
- Repeated artifact root: .spur/run/0473-… (driver evidence); product durability follows the vault-local design.

### History
