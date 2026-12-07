---
schema_version: 1
name: Media Desk Spur Board shell, view-model helpers, and DaisyUI theme-token stylesheet
status: todo
template: feature-impl
created_at: 2026-12-07T07:48:41.200Z
updated_at: "2026-12-07T08:05:35.038Z"
feature_id: G864
priority: P2
tags:
  - kk-desk
  - board
  - ui
  - G864
estimate_hours: 4

---

## 0507. Media Desk Spur Board shell, view-model helpers, and DaisyUI theme-token stylesheet

### Background

Implements R1 (Spur Board shell, UI kit, and theme-token styling) and the pure view-model foundation for R2–R6 of feature G864. Current-tree premises: apps/board/src/daily-voice/index.tsx:1-14 and 1069-1164 define the canonical Spur Board ModuleShell/ModuleHeader/ModuleTabs pattern; apps/board/src/spur-board-ui.d.ts:12-159 declares @gobing-ai/spur/board/ui; apps/board/src/shared/board.css:1-1305 currently has zero .kk-desk rules; apps/board/src/desk/view.ts holds existing pure desk helpers tested in apps/board/tests/desk/view.test.ts; docs/design/kk-desk-board-ui.md §1–§3 locks the module layout and file split.

**Refine corrections (2026-12-07):**
- Corrected test path from `apps/board/tests/desk-view.test.ts` to the actual existing file `apps/board/tests/desk/view.test.ts`.
- Added required caller/test updates discovered in the tree when `kk-desk` adopts `@gobing-ai/spur/board/ui` and `ModuleTabs`: `scripts/tests/board-package.test.ts:105` (add `'@gobing-ai/spur/board/ui'` to expected external specifiers) and `apps/board/tests/installed-board.test.ts:938-944` (switch `kk-desk` tab selector from `.kk-desk-tab` to `[role="tab"]`, matching `kk-daily-ai-voice2`).

### Requirements

- [ ] R1. Refactor apps/board/src/desk/index.tsx to mount inside .kk-board.kk-board-desk using ModuleShell, ModuleHeader, ModuleTabs, Badge, Button, Diagnostic, EmptyState, and Loading from @gobing-ai/spur/board/ui, with hash-persisted navigation across the five top-level tabs (ideas, content, schedule, insights, styles) plus Studio item selection.
- [ ] R2. Add scoped .kk-board-desk layout rules in apps/board/src/shared/board.css consuming only --color-spur-* theme tokens and host DaisyUI classes (zero hardcoded palette colors, zero imports or copied CSS/assets from vendors/dsh-media-desk).
- [ ] R3. Extend apps/board/src/desk/view.ts with pure, DOM-free helpers monthGrid(), dailyViewBuckets(), platformShares(), topPieces(), and scheduleRail(), cover them in apps/board/tests/desk/view.test.ts at >= 90% per-file line and function coverage, and update scripts/tests/board-package.test.ts:105 (add '@gobing-ai/spur/board/ui' to expected externals) and apps/board/tests/installed-board.test.ts:938-944 (use '[role="tab"]' for kk-desk).

### Acceptance Criteria

- [ ] AC1 — Spur Board shell, UI kit, and theme-token styling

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

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
