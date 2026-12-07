---
schema_version: 1
name: Media Desk Studio split workbench, action-plane verification, and live Board check
status: todo
template: feature-impl
created_at: 2026-12-07T07:48:41.203Z
updated_at: "2026-12-07T08:05:36.243Z"
feature_id: G864
priority: P2
tags:
  - kk-desk
  - board
  - studio
  - verification
  - G864
estimate_hours: 5

dependencies: ["0508"]
---

## 0509. Media Desk Studio split workbench, action-plane verification, and live Board check

### Background

Implements R6 (Studio split workbench with revision rail, hero header, editor, and storyboard) and R7 (action-plane security invariants, package verification, and live Spur Board check) for feature G864. Current-tree premises: apps/board/src/desk/index.tsx:97-148 and 472-651 contain the existing CoverCompositor and Studio logic; scripts/build-board.ts:39-128 builds desk into apps/board/dist/desk and apps/cli/dist/board/desk; scripts/tests/board-package.test.ts:97-109 verifies kk-desk externalization and bundle invariants; docs/design/kk-desk-board-ui.md §3–§4 defines StudioPanel and the live verification plan. Depends on task 0508 (Media Desk five-tab views (Ideas, Content, Schedule, Insights, Styles) on Spur UI kit).

**Refine corrections (2026-12-07):**
- Clarified boundary with 0507: `scripts/tests/board-package.test.ts:105` externalization update lands in 0507; 0509 adds the zero-`vendors/dsh-media-desk` bundle assertion in `scripts/tests/board-package.test.ts`, verifies `apps/board/tests/desk-e2e.test.ts` and `apps/board/tests/installed-board.test.ts`, and runs `bun run gate` + live Spur Board light/dark check.

### Requirements

- [ ] R1. Create apps/board/src/desk/studio-panel.tsx with a Back-to-tab header, left conversational revision rail (selected passage, revision prompt, Revise selection, Undo feedback), right hero header (editable title, 1920x1080 CoverCompositor preview, Save/Undo/Quality gates/Freeze/Publish/Export action bar), and side-by-side Article/Script editor + Production mode selector & 6-frame storyboard 2x3 bento grid with per-shot revision/regenerate lightbox.
- [ ] R2. Enforce all /api/desk/* security invariants (createDeskClient only, boardBasePath, X-KK-Action: 1, 403 desk.action.disabled Diagnostic lock banner, zero direct fetch) and extend scripts/tests/board-package.test.ts to assert zero vendors/dsh-media-desk imports in the emitted desk bundle.
- [ ] R3. Run bun scripts/build-board.ts, pass bun run gate (>= 90%/90% per-file coverage, Biome lint, typecheck, rules), restart knowledge-kit Spur server, and verify http://localhost:3070/knowledge-kit/board/modules/kk-desk renders all five tabs and Studio cleanly in light and dark themes.

### Acceptance Criteria

- [ ] AC1 — Studio split workbench with revision rail, hero header, editor, and storyboard
- [ ] AC2 — Action-plane security invariants, package verification, and live Board check

```gherkin
Scenario: R6 Studio split workbench with revision rail, hero header, editor, and storyboard
  Given the operator opens an item in Studio from Ideas, Content, or Schedule
  When the Studio workbench renders
  Then the left rail provides passage revision input, revision trigger, and undo feedback
  And the right workspace displays a hero header with editable title, 1920x1080 cover compositor preview, and the Save, Undo, Quality gates, Freeze, Publish, and Export action bar
  And below the hero header, the article or script editor sits beside the production mode selector and 6-frame storyboard 2x3 grid with a per-shot revision and regenerate lightbox

Scenario: R7 Action-plane security invariants, package verification, and live Board check
  Given board.actions.enabled is false or a mutation returns 403 desk.action.disabled
  When the operator attempts any write action in Media Desk
  Then every request routes through createDeskClient with boardBasePath and X-KK-Action 1 and zero direct fetch calls
  And a Diagnostic banner reports that mutations are disabled and locks mutating controls
  And bun scripts/build-board.ts, apps/board/tests, and scripts/tests/board-package.test.ts pass with >= 90% per-file coverage and the live module renders cleanly on Spur Board
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

WHAT/WHY: Deliver the flagship Studio split workbench on Spur UI kit + DaisyUI and close the feature with automated packaging/coverage gates plus live Spur Board verification.
WHERE: new apps/board/src/desk/studio-panel.tsx, updated apps/board/src/desk/index.tsx, scripts/tests/board-package.test.ts, apps/board/tests/.
Contracts: Studio opens when an item is selected from Ideas, Content, or Schedule and returns to the active tab on Back; lightbox uses accessible role='dialog' and closes cleanly; mutations disable when actionsEnabled is false or 403 desk.action.disabled is received.
Authority: ADR-069, docs/design/kk-desk-board-ui.md §3–§4.

### Plan

1. Extract CoverCompositor and Studio into apps/board/src/desk/studio-panel.tsx with the 2-column split layout and @gobing-ai/spur/board/ui + DaisyUI controls.
2. Wire StudioPanel into apps/board/src/desk/index.tsx and extend scripts/tests/board-package.test.ts to assert externalization and zero vendors/ imports.
3. Run bun scripts/build-board.ts and bun run gate until all tests, coverage (>= 90% per file), lint, and rules pass.
4. Restart knowledge-kit Spur server and verify live rendering in both light and dark themes.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
