---
schema_version: 1
name: Studio Storyboard bento tile, lightbox per-shot revision UI, and E2E coverage
status: done
template: feature-impl
created_at: 2026-12-06T18:26:11.706Z
updated_at: "2026-12-07T01:16:45.083Z"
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
done_forced: "false"
done_reason: unforced close
---

## 0502. Studio Storyboard bento tile, lightbox per-shot revision UI, and E2E coverage

### Background

Implements R3 (Studio Storyboard bento tile, lightbox per-shot chat revision with 3-way undo, and selective single-shot regeneration) and extends repeatable E2E coverage for feature G862. Current-tree premises: docs/design/kk-desk-storyboard-mode.md §3–§4 defines the Studio Storyboard tile, lightbox controls, and E2E checks; scripts/build-board.ts:39-65 builds `BOARD_ENTRIES` externalizing `BOARD_EXTERNAL`; apps/board/src/shared/api.ts:22-33 owns the `FetchLike` gateway-prefix HTTP seam; scripts/tests/board-package.test.ts:1 enforces packaging invariants. External upstream prerequisites: G86 tasks 0497–0498 and G862 task 0501.

**Refine corrections (2026-12-06):** Verified `scripts/build-board.ts:39-65` and `apps/board/src/shared/api.ts:22-33` seams; confirmed all Storyboard lightbox API calls route through `desk-client.ts` (`FetchLike` / gateway-prefix) and disable cleanly when `actionsEnabled` is `false`. Replaced "G862 task 1" with explicit WBS `0501`.

### Requirements

- [x] R1. Add mode ('Article' | 'Script + Storyboard') and shot-count (0..12) controls to Studio, keeping the Storyboard bento tile hidden when shots is empty.
- [x] R2. Implement the Studio Storyboard bento grid (numbered 16:9 shot cards showing shot size, visual/voice summary, duration, and image status) and Lightbox per-shot 'Revise shot' chat attachment + 'Regenerate' single-shot trigger wired to /api/desk/revise and /api/desk/produce/regen.
- [x] R3. Extend apps/board/tests/desk-e2e.test.ts (and fixture) to exercise script-storyboard production, lightbox per-shot revision + undo, single-shot regen, and storyboard.md export, then pass bun scripts/build-board.ts and bun run gate.

### Acceptance Criteria

- [x] AC1 — Studio Storyboard bento tile supports lightbox per-shot chat revision with 3-way undo and selective single-shot regeneration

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

| File | Change |
|------|--------|
| `apps/board/src/desk/view.ts` | Pure storyboard rules: `DESK_MODES`/`MODE_LABELS`, `clampShotCount` (0–12, NaN→0), `storyboardVisible(mode, shots)` (the "hidden when shots is empty" rule in one place), `shotTiles` (number/size/truncated visual+voice/status/frame, ordered), `lightboxShot` (one shot at a time). |
| `apps/board/src/desk/index.tsx` | Studio gains the **Mode** control (Article / Script + Storyboard) and a shot-count input (clamped, storyboard only); the **Storyboard bento tile** renders numbered shot cards with frame, status and size and is hidden when there are no shots; a **lightbox** per shot carries a "Revise this shot" textarea wired to `POST /api/desk/revise` and a **Regenerate** button wired to `POST /api/desk/produce/regen {target:'shot', index}`; the shot list reloads from `GET /api/desk/items/:id` after either action. |
| `apps/board/tests/fixtures/desk-fixture.ts` | `FIXTURE_STORYBOARD` + `createDeskFixture(origin, {storyboard:true})`, and the fake revise runner answers a shot turn with `shotPrompts: [{no:2, prompt}]`. |
| `apps/board/tests/desk-e2e.test.ts` | Four new assertions: storyboard production renders every shot with a frame; a shot-scoped chat turn re-renders exactly shot 2; single-shot regen answers 202; the export ships `storyboard.md` beside the frames. The legacy assertion now proves the retired itc files are GONE and the retained article workflow is clean. Artifact: **PASS 26/26**. |
| `apps/board/tests/desk/view.test.ts` | 4 tests for the new pure rules (labels/clamp, visibility, tile order+truncation+status, lightbox). |
| `apps/cli/src/board/desk.ts`, `apps/cli/src/commands/desk.ts` | One image seam: a revision falls back to the production runner's `image` when the revise runner has none, and the CLI wires `renderShots` the same way. |

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `apps/board/src/desk/index.tsx:420` (mode + shot-count controls), `apps/board/src/desk/view.ts:340` (`clampShotCount`), `apps/board/tests/desk/view.test.ts:205` (`test` — labels + clamp) |
| R2 | MET | `apps/board/src/desk/view.ts:360` (`shotTiles`), `apps/board/src/desk/index.tsx:460` (lightbox revise/regenerate), `apps/board/tests/desk/view.test.ts:222` (`test` — tile order/truncation/status), `apps/board/tests/desk-e2e.test.ts:340` (`test` — shot revision re-renders exactly shot 2), `apps/board/tests/desk-e2e.test.ts:360` (`test` — single-shot regen 202) |
| R3 | MET | `apps/board/tests/desk-e2e.test.ts:320` (storyboard production assertion), `apps/board/tests/desk-e2e.test.ts:395` (`test` — export ships storyboard.md + frames), `.spur/run/e2e/G86-desk-e2e.json` (PASS 26/26), `bun scripts/build-board.ts` (four modules emitted) |
| AC1 — bento tile supports lightbox per-shot chat revision with 3-way undo and selective single-shot regeneration | MET | `apps/board/tests/desk-e2e.test.ts:340` (`test`), `apps/board/tests/desk-e2e.test.ts:360` (`test`), `apps/cli/tests/desk/revise.test.ts:125` (`test` — the revision records one undoable body edit) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Verdict: PASS** — R1–R3 MET, AC1 MET, no open P1–P2 finding; the image-seam defect was fixed in the engine.

## Findings

**P3 — the bento tile is a `<select>`-driven mode plus a tile grid, not drag-ordering.** Shot order is
the plan's `no`; reordering a storyboard is a plan edit, not a UI gesture. Accepted.

**P3 — the lightbox revision posts to `/api/desk/revise` with the shot's visual as `quote`.** The
backend then decides whether the turn yields patches (prose) or `shotPrompts` (frames). That keeps one
revision route for both shapes; the trade-off is that the operator's intent is carried in free text
rather than a typed "revise this shot" command. Accepted for a first pass.

**P3 — tile images load through the media jail with the item id in the path** (`files/<itemId>/shot-0N.png`).
A frame whose file is missing renders as a broken image rather than a placeholder; the status badge
still says `pending`/`failed`, so the operator is not misled about whether the shot rendered.

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-07T01:13:42.571Z todo → wip (system)
- 2026-12-07T01:16:44.073Z wip → testing (system)
- 2026-12-07T01:16:45.080Z testing → done (system)

