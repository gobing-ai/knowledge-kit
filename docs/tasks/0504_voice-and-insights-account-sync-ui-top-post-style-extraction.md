---
schema_version: 1
name: Voice and Insights account-sync UI, top-post style extraction, and E2E coverage
status: todo
template: feature-impl
created_at: 2026-12-06T18:49:56.018Z
updated_at: "2026-12-06T22:49:57.325Z"
feature_id: G863
priority: P2
tags:
  - kk-desk
  - insights
  - ui
  - e2e
  - G863
estimate_hours: 5

dependencies: ["0503", "0498"]
---

## 0504. Voice and Insights account-sync UI, top-post style extraction, and E2E coverage

### Background

Implements R4 (Voice & Insights UI controls for Connect account, Refresh metrics, and Extract style from top posts wired to style extraction and rule learning) plus E2E fixture coverage for feature G863. Current-tree premises: docs/design/kk-desk-account-importer.md §3–§4 defines the Voice & Insights UI controls and E2E checks; scripts/build-board.ts:39-65 builds `BOARD_ENTRIES` externalizing `BOARD_EXTERNAL`; apps/board/src/shared/api.ts:22-33 provides the `FetchLike` gateway-prefix HTTP seam; scripts/tests/board-package.test.ts:1 enforces packaging invariants. External upstream prerequisites: G86 tasks 0497–0498 and G863 task 0503.

**Refine corrections (2026-12-06):** Replaced "G863 task 1" with explicit WBS `0503`; pinned `desk-client.ts` (`FetchLike` / gateway-prefix at `apps/board/src/shared/api.ts:22-33`) and `actionsEnabled` gating on all account-sync controls.

### Requirements

- [ ] R1. Add Connect account modal (displaying adapter probe status and graceful unavailable messaging) and connected-account cards with Refresh metrics and Extract style from top posts actions in apps/board/src/desk/voice-insights.tsx.
- [ ] R2. Wire UI actions through apps/board/src/desk/desk-client.ts to /api/desk/accounts/* with gateway-prefix preservation and actionsEnabled gating.
- [ ] R3. Extend apps/board/tests/fixtures/desk-fixture.ts and apps/board/tests/desk-e2e.test.ts with a fake importer fixture exercising Connect account, Refresh metrics, and Extract style from top posts, then pass bun scripts/build-board.ts and bun run gate.

### Acceptance Criteria

- [ ] AC1 — Voice and Insights UI connects accounts, refreshes metrics, and extracts style cards from engagement-sorted top posts

```gherkin
Scenario: R4 — Voice and Insights UI connects accounts, refreshes metrics, and extracts style cards from engagement-sorted top posts
  Given the kk-desk Voice and Insights view with imported posts of varying engagement
  When the operator connects an account, clicks Refresh metrics, and clicks Extract style from top posts
  Then the highest-engagement posts are serialized into style extraction material to produce a custom StyleCard and feed rule learning
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

WHAT/WHY: Surface account connection, metric refresh, and top-post style cloning directly inside kk-desk's Voice & Insights tab.
WHERE: additive updates in apps/board/src/desk/{voice-insights.tsx,desk-client.ts}, apps/board/src/shared/board.css (.kk-board-desk scoped), apps/board/tests/{desk-e2e.test.ts,fixtures/desk-fixture.ts}.
Contracts: all mutation controls disable gracefully when actionsEnabled is false; Extract style from top posts invokes POST /api/desk/accounts/extract-style and refreshes the Voice card library immediately.
Authority: ADR-069, docs/design/kk-desk-account-importer.md §3–§4.

### Plan

1. Extend apps/board/tests/fixtures/desk-fixture.ts and apps/board/tests/desk-e2e.test.ts with failing account-sync and top-post style extraction assertions.
2. Implement Connect account modal, connected-account cards, and desk-client.ts methods in apps/board/src/desk/.
3. Run bun scripts/build-board.ts, board-package.test.ts, desk-e2e.test.ts, and full bun run gate.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
