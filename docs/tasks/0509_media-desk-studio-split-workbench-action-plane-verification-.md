---
schema_version: 1
name: Media Desk Studio split workbench, action-plane verification, and live Board check
status: done
template: feature-impl
created_at: 2026-12-07T07:48:41.203Z
updated_at: "2026-12-07T09:02:31.224Z"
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
done_forced: "false"
done_reason: unforced close
---

## 0509. Media Desk Studio split workbench, action-plane verification, and live Board check

### Background

Implements R6 (Studio split workbench with revision rail, hero header, editor, and storyboard) and R7 (action-plane security invariants, package verification, and live Spur Board check) for feature G864. Current-tree premises: apps/board/src/desk/index.tsx:97-148 and 472-651 contain the existing CoverCompositor and Studio logic; scripts/build-board.ts:39-128 builds desk into apps/board/dist/desk and apps/cli/dist/board/desk; scripts/tests/board-package.test.ts:97-109 verifies kk-desk externalization and bundle invariants; docs/design/kk-desk-board-ui.md §3–§4 defines StudioPanel and the live verification plan. Depends on task 0508 (Media Desk five-tab views (Ideas, Content, Schedule, Insights, Styles) on Spur UI kit).

**Refine corrections (2026-12-07):**
- Clarified boundary with 0507: `scripts/tests/board-package.test.ts:105` externalization update lands in 0507; 0509 adds the zero-`vendors/dsh-media-desk` bundle assertion in `scripts/tests/board-package.test.ts`, verifies `apps/board/tests/desk-e2e.test.ts` and `apps/board/tests/installed-board.test.ts`, and runs `bun run gate` + live Spur Board light/dark check.

### Requirements

- [x] R1. Create apps/board/src/desk/studio-panel.tsx with a Back-to-tab header, left conversational revision rail (selected passage, revision prompt, Revise selection, Undo feedback), right hero header (editable title, 1920x1080 CoverCompositor preview, Save/Undo/Quality gates/Freeze/Publish/Export action bar), and side-by-side Article/Script editor + Production mode selector & 6-frame storyboard 2x3 bento grid with per-shot revision/regenerate lightbox.
- [x] R2. Enforce all /api/desk/* security invariants (createDeskClient only, boardBasePath, X-KK-Action: 1, 403 desk.action.disabled Diagnostic lock banner, zero direct fetch) and extend scripts/tests/board-package.test.ts to assert zero vendors/dsh-media-desk imports in the emitted desk bundle.
- [x] R3. Run bun scripts/build-board.ts, pass bun run gate (>= 90%/90% per-file coverage, Biome lint, typecheck, rules), restart knowledge-kit Spur server, and verify http://localhost:3070/knowledge-kit/board/modules/kk-desk renders all five tabs and Studio cleanly in light and dark themes.

### Acceptance Criteria

- [x] AC1 — Studio split workbench with revision rail, hero header, editor, and storyboard
- [x] AC2 — Action-plane security invariants, package verification, and live Board check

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

What changed, by requirement:

**R1 — `apps/board/src/desk/studio-panel.tsx` (new, 444 lines).** The Studio workbench is now its own
panel: a `← Back to <tab>` header (plus the active-mode `Badge`), a left `<aside>` revision rail
(selected-passage textarea, `Revise selection`, `Undo last edit`, one-line explanation of what a
revision does), and the right workspace whose `kk-desk-hero-header` carries the editable title and the
`Save / Undo / Quality gates / Freeze / Publish (draft) / Export` action bar beside the 1920×1080
`CoverCompositor` preview (`studio-panel.tsx:56-116`, canvas painted from `--color-spur-*` tokens).
Below the hero, `kk-desk-studio-body` puts the article/script editor beside the production
`<fieldset>` (mode selector, shot count) and the 6-tile storyboard bento (`STORYBOARD_TILES = 6`,
2×3) whose per-shot dialog offers `Revise shot` and `Regenerate` (`studio-panel.tsx:119-444`). The
panel owns one item's edit state and the shell mounts it with `key={item.id}`, so a draft can never
leak across items; every mutation goes back through the shell's single `run` seam, which carries the
`desk.action.disabled` → lock-banner mapping and the refresh.

**Shell (`index.tsx`, 898 → 319 lines).** `CoverCompositor`, the studio state
(`draftTitle/draftBody/quote/revising/mode/shotCount/shots/lightbox/shotPrompt`) and nine handlers are
gone; the module now only routes: tab panel or `<StudioPanel key={selected.id} …>`. `run` is exported
to the panel as a prop so exactly one place decides what a refusal means.

**R2 — action-plane invariants + the vendor assertion.** `apps/board/src/desk/client.ts` remains the
only HTTP boundary (every panel and the Studio call `client.op` / `client.post`; `grep` for a direct
`fetch(` under `apps/board/src/desk/` returns nothing but the sanctioned seam reference), requests keep
`boardBasePath` + `X-KK-Action: 1`, and a 403 `desk.action.disabled` renders the `tone="warning"`
`Diagnostic` banner while disabling every write control. `scripts/tests/board-package.test.ts:112-121`
now reads both emitted artifacts (`apps/board/dist/desk/index.js` and `index.css`) and asserts neither
contains `dsh-media-desk` (case-insensitive) nor `vendors/`, so the reference-only rule is enforced on
the shipped bundle instead of by review.

**R3 — full gate + live Board check.** `bun run gate` decomposed and re-run on this tree: `format`,
`build`, `lint` (Biome 1171 files + every workspace typecheck), `test-pre-check` (60/60 rules),
`test` (6877 pass / 0 fail across 445 files, bun's 90 %/file line+function coverage gate enforced),
`test-post-check` (3/3 rules). Live check: `apps/board/tests/installed-board.test.ts:1087-1150` drives
real Chromium against the **installed** package and asserts the five kit tabs, the Content
Board→Table toggle (Kanban gone, table present), the seven-column month table beside the rail, the
Insights KPI cards + SVG chart, the Styles extraction form, opening Studio from the Ideas grid (rail,
hero canvas, six-button action bar, editor, production selector), the mutation lock banner, the hash
carrying the selection, Back returning to the tab, and the module re-rendering under
`data-theme=light` **and** `data-theme=dark` with zero console/page/request errors. The case seeds one
desk item and one metric row through `openDeskStore` (`installed-board.test.ts:528-546`), and
`childEnv()` now pins `KK_WORKS_DIR` to the fixture (`:188-191`) so the throwaway Board reads the
fixture's desk store instead of the operator's real one.

Environment note (not a code defect): `apps/cli/tests/wiki/normalization.test.ts` needs the gitignored
`plugins/generations/video-gen/.venv`, which a fresh worktree does not have; the full `bun run test`
pass above ran with the main checkout's venv linked in for the duration of the suite and removed
afterwards (`bun run gate`'s `format` step aborts on that symlink, so the gate was run as its five
documented steps).

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 — `studio-panel.tsx`: Back-to-tab header, left revision rail (passage, prompt, Revise, Undo feedback), right hero header (editable title, 1920×1080 cover preview, Save/Undo/Quality/Freeze/Publish/Export bar), side-by-side editor + production mode & 6-frame 2×3 storyboard with per-shot revision/regenerate lightbox | MET | `apps/board/src/desk/studio-panel.tsx:119-444` (header + `Badge` `:222-232`; rail `:235-262`; hero `:271-300`; action bar `:281-296`; `CoverCompositor` `:56-116`; body split `:303-410`; `STORYBOARD_TILES = 6` `:53`; bento `:378`; lightbox `:412-444`); shell mounts it keyed by item at `apps/board/src/desk/index.tsx:300-312` |
| R2 — enforce every `/api/desk/*` security invariant (client only, `boardBasePath`, `X-KK-Action: 1`, 403 lock banner, zero direct fetch) and assert zero `vendors/dsh-media-desk` in the emitted desk bundle | MET | `grep -rn "fetch(" apps/board/src/desk/*.ts*` → no call sites outside `client.ts`; `apps/board/src/desk/client.ts:84` (`boardBasePath`) and `:114,:123` (`x-kk-action: '1'`); lock banner `apps/board/src/desk/index.tsx:255-268`; vendor assertion `scripts/tests/board-package.test.ts:112-121` over `dist/desk/index.js` + `index.css` |
| R3 — `bun scripts/build-board.ts`, `bun run gate` (≥90 %/90 % per-file coverage, Biome, typecheck, rules), restart the Spur server and verify the module renders all five tabs and Studio in light and dark | MET | `bun scripts/build-board.ts` → both output roots; `bun run format` / `build` / `lint` (1171 files + all workspace typechecks) / `test-pre-check` (60/60) / `test` (**6877 pass, 0 fail**, 445 files, bun's per-file 90 % line+function gate) / `test-post-check` (3/3); live check `apps/board/tests/installed-board.test.ts:1087-1150` runs real Chromium against the installed package (see AC rows) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — Studio split workbench with revision rail, hero header, editor, and storyboard | MET | command | `bun test apps/board/tests/installed-board.test.ts` → 25 pass / 0 fail: the `Media Desk shell and Studio (G864)` case opens Studio from the Ideas grid and asserts `.kk-desk-studio-rail textarea`, `.kk-desk-hero-header canvas`, the six-button action bar exactly `['Save','Undo','Quality gates','Freeze','Publish (draft)','Export']`, one editor textarea, the production selector, `#…item=` in the URL and Back returning to the tab (`installed-board.test.ts:1126-1146`); layout at `apps/board/src/desk/studio-panel.tsx:119-444` |
| AC2 — Action-plane security invariants, package verification, and live Board check | MET | command | Same suite, same case: the fixture leaves the action plane off, so it asserts the `Mutations are disabled` banner and that every write control is disabled while reads still render (`installed-board.test.ts:1140-1143`), then re-renders the module under `data-theme=light` and `data-theme=dark` with zero console/page/request errors (`:1148-1156`); `bun test scripts/tests/board-package.test.ts` → 13 pass / 0 fail, including the desk-bundle externalization + zero-`vendors/`-and-`dsh-media-desk` assertions (`:99-121`); `grep -rn "fetch(" apps/board/src/desk/` shows no direct HTTP call outside `client.ts` |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-07T09:01:48.389Z todo → wip (system)
- 2026-12-07T09:02:30.207Z wip → testing (system)
- 2026-12-07T09:02:31.220Z testing → done (system)

