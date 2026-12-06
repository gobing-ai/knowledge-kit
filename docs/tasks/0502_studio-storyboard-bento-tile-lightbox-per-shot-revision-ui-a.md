---
schema_version: 1
name: Studio Storyboard bento tile, lightbox per-shot revision UI, and E2E coverage
status: todo
template: feature-impl
created_at: 2026-12-06T18:26:11.706Z
updated_at: "2026-12-06T22:40:29.538Z"
feature_id: G862
priority: P2
tags:
  - kk-desk
  - storyboard
  - ui
  - e2e
  - G862
estimate_hours: 6

dependencies: ["0501", "0498"]
---

## 0502. Studio Storyboard bento tile, lightbox per-shot revision UI, and E2E coverage

### Background

Implements R3 (Studio Storyboard bento tile, lightbox per-shot chat revision with 3-way undo, and selective single-shot regeneration) and extends repeatable E2E coverage for feature G862. Current-tree premises: docs/design/kk-desk-storyboard-mode.md §3–§4 defines the Studio Storyboard tile, lightbox controls, and E2E checks; scripts/build-board.ts:39-65 builds `BOARD_ENTRIES` externalizing `BOARD_EXTERNAL`; apps/board/src/shared/api.ts:22-33 owns the `FetchLike` gateway-prefix HTTP seam; scripts/tests/board-package.test.ts:1 enforces packaging invariants. External upstream prerequisites: G86 tasks 0497–0498 and G862 task 0501.

**Refine corrections (2026-12-06):** Verified `scripts/build-board.ts:39-65` and `apps/board/src/shared/api.ts:22-33` seams; confirmed all Storyboard lightbox API calls route through `desk-client.ts` (`FetchLike` / gateway-prefix) and disable cleanly when `actionsEnabled` is `false`. Replaced "G862 task 1" with explicit WBS `0501`.

### Requirements

- [ ] R1. Add mode ('Article' | 'Script + Storyboard') and shot-count (0..12) controls to Studio, keeping the Storyboard bento tile hidden when shots is empty.
- [ ] R2. Implement the Studio Storyboard bento grid (numbered 16:9 shot cards showing shot size, visual/voice summary, duration, and image status) and Lightbox per-shot 'Revise shot' chat attachment + 'Regenerate' single-shot trigger wired to /api/desk/revise and /api/desk/produce/regen.
- [ ] R3. Extend apps/board/tests/desk-e2e.test.ts (and fixture) to exercise script-storyboard production, lightbox per-shot revision + undo, single-shot regen, and storyboard.md export, then pass bun scripts/build-board.ts and bun run gate.

### Acceptance Criteria

- [ ] AC1 — Studio Storyboard bento tile supports lightbox per-shot chat revision with 3-way undo and selective single-shot regeneration

```gherkin
Scenario: R3 — Studio Storyboard bento tile supports lightbox per-shot chat revision with 3-way undo and selective single-shot regeneration
  Given a produced script-storyboard item open in the kk-desk Studio split-pane
  When the operator opens a shot in the lightbox, requests a chat revision for that shot, and triggers single-shot regeneration
  Then only the targeted shot's prompt and rendered image update while all other shots and the article remain intact
  And invoking undo reverts the shot prompt edit without clobbering concurrent completions
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

WHAT/WHY: Surface optional storyboard generation and per-shot multimodal editing cleanly inside kk-desk Studio without cluttering default article authoring.
WHERE: additive updates in apps/board/src/desk/{studio.tsx,desk-client.ts} (plus new storyboard.tsx tile helper), apps/board/src/shared/board.css (.kk-board-desk scoped), apps/board/tests/{desk-e2e.test.ts,fixtures/desk-fixture.ts}.
Contracts: Storyboard tile renders only when shots.length > 0; lightbox shot actions respect actionsEnabled and attach {kind:'shot', index} quote context to chat; single-shot regen updates only that tile.
Authority: ADR-069, docs/design/kk-desk-storyboard-mode.md §3–§4.

### Plan

1. Extend apps/board/tests/fixtures/desk-fixture.ts and apps/board/tests/desk-e2e.test.ts with failing script-storyboard assertions.
2. Implement mode/shot-count selector, Storyboard bento tile, and Lightbox per-shot Revise/Regenerate controls in apps/board/src/desk/.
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
