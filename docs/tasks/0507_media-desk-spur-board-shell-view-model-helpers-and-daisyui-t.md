---
schema_version: 1
name: Media Desk Spur Board shell, view-model helpers, and DaisyUI theme-token stylesheet
status: done
template: feature-impl
created_at: 2026-12-07T07:48:41.200Z
updated_at: "2026-12-07T08:30:19.589Z"
feature_id: G864
priority: P2
tags:
  - kk-desk
  - board
  - ui
  - G864
estimate_hours: 4

done_forced: "false"
done_reason: unforced close
---

## 0507. Media Desk Spur Board shell, view-model helpers, and DaisyUI theme-token stylesheet

### Background

Implements R1 (Spur Board shell, UI kit, and theme-token styling) and the pure view-model foundation for R2–R6 of feature G864. Current-tree premises: apps/board/src/daily-voice/index.tsx:1-14 and 1069-1164 define the canonical Spur Board ModuleShell/ModuleHeader/ModuleTabs pattern; apps/board/src/spur-board-ui.d.ts:12-159 declares @gobing-ai/spur/board/ui; apps/board/src/shared/board.css:1-1305 currently has zero .kk-desk rules; apps/board/src/desk/view.ts holds existing pure desk helpers tested in apps/board/tests/desk/view.test.ts; docs/design/kk-desk-board-ui.md §1–§3 locks the module layout and file split.

**Refine corrections (2026-12-07):**
- Corrected test path from `apps/board/tests/desk-view.test.ts` to the actual existing file `apps/board/tests/desk/view.test.ts`.
- Added required caller/test updates discovered in the tree when `kk-desk` adopts `@gobing-ai/spur/board/ui` and `ModuleTabs`: `scripts/tests/board-package.test.ts:105` (add `'@gobing-ai/spur/board/ui'` to expected external specifiers) and `apps/board/tests/installed-board.test.ts:938-944` (switch `kk-desk` tab selector from `.kk-desk-tab` to `[role="tab"]`, matching `kk-daily-ai-voice2`).

### Requirements

- [x] R1. Refactor apps/board/src/desk/index.tsx to mount inside .kk-board.kk-board-desk using ModuleShell, ModuleHeader, ModuleTabs, Badge, Button, Diagnostic, EmptyState, and Loading from @gobing-ai/spur/board/ui, with hash-persisted navigation across the five top-level tabs (ideas, content, schedule, insights, styles) plus Studio item selection.
- [x] R2. Add scoped .kk-board-desk layout rules in apps/board/src/shared/board.css consuming only --color-spur-* theme tokens and host DaisyUI classes (zero hardcoded palette colors, zero imports or copied CSS/assets from vendors/dsh-media-desk).
- [x] R3. Extend apps/board/src/desk/view.ts with pure, DOM-free helpers monthGrid(), dailyViewBuckets(), platformShares(), topPieces(), and scheduleRail(), cover them in apps/board/tests/desk/view.test.ts at >= 90% per-file line and function coverage, and update scripts/tests/board-package.test.ts:105 (add '@gobing-ai/spur/board/ui' to expected externals) and apps/board/tests/installed-board.test.ts:938-944 (use '[role="tab"]' for kk-desk).

### Acceptance Criteria

- [x] AC1 — Spur Board shell, UI kit, and theme-token styling

```gherkin
Scenario: R1 Spur Board shell, UI kit, and theme-token styling
  Given the operator opens /board/modules/kk-desk in Spur Board in either light or dark theme
  When the kk-desk module renders
  Then it mounts inside .kk-board.kk-board-desk using ModuleShell, ModuleHeader, and ModuleTabs from @gobing-ai/spur/board/ui
  And its interactive controls use @gobing-ai/spur/board/ui components and DaisyUI classes styled only via --color-spur-* tokens in apps/board/src/shared/board.css
  And no source code, CSS rules, or sample media assets are copied or imported from vendors/dsh-media-desk
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

WHAT/WHY: Establish the native Spur Board chrome, theme-aware layout primitives, and pure view-model projections before building the five tab panels and Studio workbench, so every panel shares one consistent token contract matching Daily AI Voice.
WHERE: apps/board/src/desk/{index.tsx,view.ts}, apps/board/src/shared/board.css, apps/board/tests/desk/view.test.ts, scripts/tests/board-package.test.ts:105, apps/board/tests/installed-board.test.ts:938-944.
Contracts: ModuleHeader renders the route's sole h1; ModuleTabs uses idPrefix 'desk-workbench' and tabs in order [ideas, content, schedule, insights, styles]; location.hash persists #tab=<tab> and optional &item=<id>; .kk-board-desk CSS uses only var(--color-spur-*) tokens; zero references to vendors/dsh-media-desk.
Authority: ADR-069, docs/design/kk-desk-board-ui.md §1–§3.

### Plan

1. Write failing unit tests in apps/board/tests/desk/view.test.ts for monthGrid, dailyViewBuckets, platformShares, topPieces, and scheduleRail.
2. Implement the pure helpers in apps/board/src/desk/view.ts and add scoped .kk-board-desk rules using --color-spur-* tokens in apps/board/src/shared/board.css.
3. Refactor apps/board/src/desk/index.tsx to use ModuleShell, ModuleHeader, ModuleTabs, Diagnostic, Loading, and hash routing.
4. Update scripts/tests/board-package.test.ts:105 (`@gobing-ai/spur/board/ui` external specifier) and apps/board/tests/installed-board.test.ts:938-944 (`[role="tab"]` selector for `kk-desk`).
5. Run bun test apps/board/tests/desk/view.test.ts, bun scripts/build-board.ts, bun test scripts/tests/board-package.test.ts, and bun run lint.

### Solution

What changed, by requirement:

**R1 — Spur Board shell (`apps/board/src/desk/index.tsx`).** The module now mounts `ModuleShell` >
`ModuleHeader` (`icon`, `title="Media Desk"` as the route's only `h1`, `subtitle`, `status` Badge, and a
`filters` slot carrying the search input + Reload `Button`) > `ModuleTabs` (`idPrefix="desk-workbench"`,
`tabs` in contract order `ideas, content, schedule, insights, styles`, `label="Media Desk views"`).
`index.tsx:67` owns the `TABS_ID`; `index.tsx:185` replaces the old local `tab`/`selectedId` pair with one
`DeskLocation` state hydrated from `parseDeskHash(location.hash)`, mirrored back by a `deskHash` effect and
kept live by a `hashchange` listener, so `#tab=<tab>&item=<id>` survives reloads and the browser's Back
button leaves Studio. `index.tsx:393` (`tabPanel`) maps the five tab ids onto the previous panel bodies;
`index.tsx:600` (`studio`) renders whenever an item id is in the hash, with a `← Back to <tab>` ghost
Button in its header, so Studio is no longer a tab. Failures render as `Diagnostic`, the mutation lock as a
`tone="warning"` `Diagnostic` (`board.actions.enabled is false`), a cold load as `Loading`, and an empty
view as `EmptyState`; every button is the kit `Button` and selects/inputs/textareas carry the host's
DaisyUI classes.

**R2 — Theme-token stylesheet (`apps/board/src/shared/board.css:1307`).** One `.kk-board.kk-board-desk`
section (55 scoped selectors) for the shell's layout: header filters, quick-capture row, 5-column Kanban
strip that scrolls instead of stacking, calendar rows, the Studio rail/workspace split, the editor beside
production, the 2×3 storyboard bento, the cover frame, the lightbox and the table spacing. Every colour is
a `--color-spur-*` token; no palette literal and no `vendors/` reference enters the stylesheet. The Canvas
cover reads its two colours from the same tokens through `getComputedStyle` (`index.tsx` `CoverCompositor`)
because Canvas paint is outside CSS.

**R3 — Pure view model (`apps/board/src/desk/view.ts:435`).** `DESK_TABS` / `DESK_TAB_LABELS` /
`DeskLocation`, `parseDeskHash` + `deskHash` (unknown tab falls back to `ideas`, unknown item id is kept for
the state payload to judge), `monthGrid` (Monday-first whole weeks, `inMonth` padding flags, `isToday`,
streak days from `ideaStreak`, items placed oldest-first on their capture day), `dailyViewBuckets`
(per-day views+likes, zero-filled window ending today), `platformShares` (views-descending fractions),
`topPieces` (item totals, unknown ids dropped, limit clamped) and `scheduleRail` (`ready` oldest-first as
Up next, everything unpublishable newest-first as Unscheduled). All are DOM-free and injectable `now`, so
0508's panels consume them without touching React or a clock.

Coverage: `apps/board/tests/desk/view.test.ts:285` and `:392` add 9 cases (month edges, streak placement,
whole-week padding, bucket zero-fill/window, share fractions, top-piece ranking, rail split, hash parse and
round-trip); `view.ts` measures 100.00 % functions / 98.77 % lines (only the pre-existing CJK wrap branch at
`view.ts:214-217` is uncovered). Test contracts updated as the task named: `scripts/tests/board-package.test.ts:104`
now expects the desk bundle to externalize `@gobing-ai/spur/board/ui` beside React, and
`apps/board/tests/installed-board.test.ts:934` reads the desk strip through `[role="tab"]` like Daily AI
Voice.

Deliberately out of scope (0508/0509): the five dedicated panel files, the Content Board/Table toggle, the
monthly calendar UI, the restyled `VoiceInsights`, and `studio-panel.tsx` with the hero header. `index.tsx`
keeps the panel bodies inline so that extraction has a single owner.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 — mount inside `.kk-board.kk-board-desk` with ModuleShell, ModuleHeader, ModuleTabs, Badge, Button, Diagnostic, EmptyState, Loading; hash-persisted navigation across the five tabs plus Studio selection | MET | `apps/board/src/desk/index.tsx:830-893` (`ModuleShell` > `ModuleHeader` icon/title/subtitle/status Badge/filters with kit `Button`/`ModuleTabs` `idPrefix="desk-workbench"`; `Diagnostic` ×2; `Loading`; `role="tabpanel"` always present); `apps/board/src/desk/index.tsx:185-215` (one `DeskLocation` state from `parseDeskHash`, `deskHash` mirror effect, `hashchange` listener); `apps/board/src/desk/index.tsx:600-612` (Studio with `← Back to <tab>`); `EmptyState` at `:430,:545,:613`; kit `Button` for every action |
| R2 — scoped `.kk-board-desk` rules using only `--color-spur-*` and host DaisyUI classes; no copied vendor code/CSS/assets | MET | `apps/board/src/shared/board.css:1307-1608` (55 `.kk-board-desk`-scoped selectors; `grep -n '#[0-9a-fA-F]{3,6}\|rgb('` over that range returns nothing); DaisyUI classes on the controls (`input input-sm`, `select select-xs`, `textarea textarea-sm`, `table table-sm`, `checkbox checkbox-xs`) in `index.tsx`; bundle scan `grep -c 'vendors/' apps/board/dist/desk/index.js` = 0 |
| R3 — extend `view.ts` with `monthGrid`, `dailyViewBuckets`, `platformShares`, `topPieces`, `scheduleRail` covered at ≥90 %/file, and update `board-package.test.ts:105` + `installed-board.test.ts:938-944` | MET | `apps/board/src/desk/view.ts:435-710`; coverage `bun test apps/board/tests/desk/view.test.ts` → `view.ts 100.00 % funcs / 98.77 % lines`; tests `apps/board/tests/desk/view.test.ts:285-402`; `scripts/tests/board-package.test.ts:104-108` (kit facade added to the desk bundle's expected externals); `apps/board/tests/installed-board.test.ts:931-940` (`[role="tab"]` for `kk-desk`) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — Spur Board shell, UI kit, and theme-token styling | MET | command | `apps/board/src/desk/index.tsx:830-893`; `apps/board/src/shared/board.css:1307`; `bun scripts/build-board.ts` → `apps/board/dist/desk/{index.js,index.css}` + `apps/cli/dist/board/desk/*`; `spur task gate 0507 light` → PASS (format-lint:changed, rules:pre, typecheck ×2, test:apps/board) |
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

- 2026-12-07T08:25:06.997Z todo → wip (system)
- 2026-12-07T08:30:18.428Z wip → testing (system)
- 2026-12-07T08:30:19.585Z testing → done (system)

