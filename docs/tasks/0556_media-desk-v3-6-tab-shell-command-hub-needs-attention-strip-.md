---
schema_version: 1
name: Media Desk v3 6-tab shell, Command Hub Needs Attention strip, and Multi-Format Pipeline
status: todo
template: feature-impl
created_at: 2026-12-17T20:08:27.609Z
updated_at: "2026-12-17T20:23:41.859Z"
ac_altitude: task-local
ac_numbering: task-local
feature_id: G87
priority: P0
tags:
  - kk-desk
  - board-ui
  - daisyui
estimate_hours: 6

---

## 0556. Media Desk v3 6-tab shell, Command Hub Needs Attention strip, and Multi-Format Pipeline

### Background

Implements: R1 — Command Hub 6-tab shell, Needs Attention strip, and Multi-Format Pipeline.

Replaces the v2 5-tab shell in `apps/board/src/desk/index.tsx` and ideas/content panels with the approved Media Desk v3 Command Hub anchored to `docs/design/prototypes/kk-desk/index.html` and `docs/design/kk-desk-v3-media-desktop.md`. Establishes the 6-tab hash routing (`#tab=hub|editorial|av|publish|ops|inspector&item=<id>&type=<format>&run=<runId>&ops=<subtab>`), the 4-card Needs Attention strip with a single deduplicated `ExternalJobsPanel` mount, format-aware 6-format Quick Capture + collapsible Collect Reference Inbox, and the 5-stage Kanban Board / Table toggle using host daisyUI v5 + `--color-spur-*` tokens.

Rubric: E6 D1 L2 C1 R1 = 11 → decompose (parent G87 spans 6 distinct subsystems > 16h; this task is the vertical shell/hub spine with no dependencies).

**Refine corrections (2026-12-17):**
- `apps/board/tests/installed-board.test.ts:1104-1270` asserts exact v2 5-tab DOM contracts: `[role="tab"]` text `['Ideas', 'Content', 'Schedule', 'Insights', 'Styles']`, `Capture streak 0` / `0 capture day(s)`, `[data-testid="ref-inbox-toggle"]`, `.kk-desk-inbox > li`, `.kk-desk-capture .input` (3 inputs: `<select aria-label="Output type">`, title, notes + `button[type="submit"]`), `.kk-desk-hero .card-bordered`, `.kk-desk-column` (5), `.kk-desk-kanban .kk-desk-card`, `table.kk-desk-table`, `table.kk-desk-month` (7 `th`), `.kk-desk-rail`, `.kk-desk-kpi-value` (3), `.kk-desk-chart svg`, `.kk-desk-extract input`, and `.kk-desk-studio` buttons `['Save', 'Undo', 'Quality gates', 'Freeze', 'Publish (draft)', 'Export']`. Task `0556` MUST update the tab-navigation assertions in `installed-board.test.ts` to the new 6-tab contract (`['Hub & Pipeline', 'Editorial Studio', 'A/V Production', 'Publish Center', 'Schedule & Ops', 'Run Inspector']`) while preserving all structural layout, alignment (`<= 1px`), zero horizontal overflow (`docScrollWidth <= innerWidth + 1`), light/dark theme, and `0 capture day(s)` / `.kk-desk-column` / `.kk-desk-kanban .kk-desk-card` / `[data-testid="ref-inbox-toggle"]` invariants.
- `@gobing-ai/spur/board/ui` is a types-only host module that `bun test` cannot resolve at runtime (`apps/board/src/desk/publish-drawer-view.ts:6-13`); all new pure routing, filtering, Needs Attention projection, and Kanban/Table sorting logic MUST stay in kit-free `.ts` files (`apps/board/src/desk/view.ts`) so `bun run test` satisfies `>= 90%` per-file line and function coverage.
- Because `0556` runs before `0557`–`0561`, the 6 tabs MUST delegate cleanly to existing panels until downstream tasks swap them in (`editorial` and `av` mount existing `StudioPanel`; `publish` mounts an item-aware publish wrapper over existing `PublishDrawer`; `ops` hosts sub-tabs for existing `SchedulePanel`, `InsightsPanel`, and `StylesPanel`; `inspector` mounts a clean placeholder state ready for `0557`), keeping `0556` independently green on `bun run gate`.

### Requirements

- [ ] R1. Render the 6-tab Media Desk shell inside `ModuleShell`/`ModuleHeader`/`ModuleTabs` (`Hub & Pipeline`, `Editorial Studio`, `A/V Production`, `Publish Center`, `Schedule & Ops`, `Run Inspector`) with hash persistence (`#tab`, `item`, `type`, `run`, `ops`), backward-compatible legacy hash mapping (`ideas|content→hub`, `schedule|insights|styles→ops`), and zero horizontal overflow (`scrollWidth <= innerWidth + 1`) in both light and dark themes.
- [ ] R2. Render the 4-card Needs Attention strip inside Hub & Pipeline: Failed Runs (linking to `#tab=inspector`), Paused Operator Gates (linking to `#tab=av&item=<id>`), a single deduplicated `ExternalJobsPanel` GPU render card (removing duplicate mounts from the top-level shell), and Frozen Bundles Ready (linking to `#tab=publish&item=<id>`).
- [ ] R3. Upgrade Quick Capture to a 6-format segmented bar (`article`, `image`, `storyboard`, `song`, `podcast`, `video`) with template hints and auto-URL harvest, a collapsible Collect Reference Inbox (`[data-testid="ref-inbox-toggle"]`, Promote / Attach Ref), and a 5-stage drag-and-drop Kanban Board / Table toggle displaying workflow/quality pills, tags, and sort while preserving `createDeskClient` action-plane locking (`X-KK-Action: 1`, 403 disabled) and updating `apps/board/tests/installed-board.test.ts` to verify the 6-tab contract plus preserved layout/streak/selector invariants.

### Acceptance Criteria

```gherkin
Scenario: AC1 — Command Hub 6-tab shell, Needs Attention strip, and Multi-Format Pipeline (req: R1; R2; R3)
  Given the operator opens Media Desk at /board/modules/kk-desk in Spur Board under light or dark theme
  When they view the Hub & Pipeline tab, filter by format, tag, or search text, capture an idea or URL, or toggle between Board and Table modes
  Then the module renders inside ModuleShell and ModuleHeader with six ModuleTabs (Hub & Pipeline, Editorial Studio, A/V Production, Publish Center, Schedule & Ops, Run Inspector) using daisyUI v5 and --color-spur-* tokens with zero horizontal overflow
  And the four-card Needs Attention strip surfaces Failed Runs, Paused Operator Gates, a single deduplicated ExternalJobsPanel GPU render card, and Frozen Bundles Ready
  And Quick Capture supports all six output formats with template hints, auto-URL harvest, collapsible Collect Reference Inbox promote/attach actions, and a five-stage drag-and-drop Kanban Board or Table with workflow and quality pills
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-17T20:23:40.916Z

- **Legacy hash compatibility:** `parseDeskHash()` maps v2 hashes (`#tab=ideas`, `#tab=content` → `hub`; `#tab=schedule` → `ops&ops=schedule`; `#tab=insights` → `ops&ops=insights`; `#tab=styles` → `ops&ops=brand`) instead of dropping deep links or throwing.
- **Independent green shell before downstream tasks (`0557`–`0561`):** `0556` mounts existing `StudioPanel` on `editorial`/`av`, existing `PublishDrawer` wrapper on `publish`, existing `SchedulePanel`/`InsightsPanel`/`StylesPanel` under `ops` sub-tabs, and a clean empty/guidance card on `inspector` so `0556` builds and passes `bun run gate` standalone.
- **`installed-board.test.ts` E2E contract:** Update tab-label assertions from the v2 5-tab list to the v3 6-tab list and route sub-tab checks inside `Schedule & Ops` (`Schedule`, `Insights`, `Brand & Styles`), while keeping zero-overflow, 1px alignment, light/dark theme, streak (`0 capture day(s)`), `[data-testid="ref-inbox-toggle"]`, `.kk-desk-column` (5), `.kk-desk-kanban .kk-desk-card`, and `table.kk-desk-table` assertions intact.
- **Kit-free testability:** Keep all pure state/routing/filter/Needs-Attention calculations in `apps/board/src/desk/view.ts` (zero `@gobing-ai/spur/board/ui` imports) so Bun coverage clears `>= 90%` per file.

### Design

**Approach:**
1. **Hash Router & Pure View Models (`apps/board/src/desk/view.ts`, kit-free):**
   - Replace `DeskTab` with `'hub' | 'editorial' | 'av' | 'publish' | 'ops' | 'inspector'`.
   - Add `OpsSubTab = 'schedule' | 'insights' | 'collectors' | 'brand'`.
   - Extend `DeskLocation`:
     ```ts
     export interface DeskLocation {
         tab: DeskTab;
         itemId?: string;
         type?: DeskOutputType;
         runId?: string;
         ops?: OpsSubTab;
     }
     ```
   - `parseDeskHash(hash: string): DeskLocation` normalizes legacy v2 tabs (`ideas|content → hub`, `schedule → ops/schedule`, `insights → ops/insights`, `styles → ops/brand`) and strips unknown/empty params.
   - `formatDeskHash(loc: DeskLocation): string` produces deterministic `#tab=<tab>[&item=<id>][&type=<type>][&run=<runId>][&ops=<ops>]`.
   - `studioTabForOutputType(outputType: DeskOutputType): 'editorial' | 'av'` routes `article | image` → `'editorial'` and `storyboard | song | podcast | video` → `'av'` when clicking a Kanban card or Table row.
   - `buildNeedsAttention(items: readonly DeskItem[], runs?: readonly DeskWorkflowRunSummary[]): NeedsAttentionSummary` computes counts + deep-link items for:
     - `failedRuns`: runs/productions with status `'failed'` → `#tab=inspector&run=<runId>` (or `#tab=inspector`).
     - `pausedGates`: runs with status `'paused'` / `'waiting'` → `#tab=av&item=<itemId>`.
     - `frozenReady`: items with status `'ready'` or frozen bundle metadata → `#tab=publish&item=<itemId>`.
2. **6-Tab Shell (`apps/board/src/desk/index.tsx`):**
   - Renders `ModuleShell` → `ModuleHeader` (title `Media Desk`, streak badge `Capture streak N` / `N capture day(s)` preserved in header or Hub hero) → `ModuleTabs` with exact labels `['Hub & Pipeline', 'Editorial Studio', 'A/V Production', 'Publish Center', 'Schedule & Ops', 'Run Inspector']`.
   - Removes any duplicate top-level `ExternalJobsPanel` mount; renders `ExternalJobsPanel` **once** inside the 3rd card of the Needs Attention strip on `Hub & Pipeline`.
   - Clicking any item in Hub opens `studioTabForOutputType(item.outputType)` with `itemId` set in hash.
   - Until Tasks `0557`–`0561` replace their respective panels:
     - `editorial` & `av` render `StudioPanel` for the active item (or an item picker prompt when none selected).
     - `publish` renders an item-selector + existing `PublishDrawer` body (replaced by `PublishCenter` in `0560`).
     - `ops` renders a sub-nav (`Schedule`, `Insights`, `Collectors`, `Brand & Styles`) delegating to existing `SchedulePanel`, `InsightsPanel`, placeholder Collectors notice, and `StylesPanel` (upgraded in `0561`).
     - `inspector` renders a clean Run Inspector placeholder with `#tab=inspector` state ready for `0557`.
3. **Hub & Pipeline (`apps/board/src/desk/ideas-panel.tsx`, `content-panel.tsx`, or composed `hub-panel.tsx`):**
   - Needs Attention 4-column responsive grid (`grid-cols-1 md:grid-cols-2 xl:grid-cols-4`).
   - Quick Capture card preserving `.kk-desk-capture` class and `.input` controls (`<select aria-label="Output type">` synced with 6-format segmented buttons, title/URL input with URL auto-detection badge, notes input, `button[type="submit"]`, template hint chip from `/api/desk/templates`).
   - Collapsible Collect Reference Inbox preserving `[data-testid="ref-inbox-toggle"]` and `.kk-desk-inbox > li` with Promote to Idea and Attach Ref actions.
   - Multi-Format Pipeline card with format filter pills (`All`, `Article`, `Image`, `Storyboard`, `Song`, `Podcast`, `Video`), tag & search filter, sort control, Board / Table segmented toggle, 5-column Kanban (`.kk-desk-kanban`, 5 × `.kk-desk-column`, `.kk-desk-card` with format icon, workflow/quality status pill, tags, drag-and-drop status update via `client.updateItem`), and dense `table.kk-desk-table`.
4. **Styling (`apps/board/src/shared/board.css`):**
   - Scope all new styles under `.kk-board.kk-board-desk` using daisyUI v5 utility classes + `--color-spur-*` custom properties only (zero hardcoded hex colors).

**Rejected:**
- Keeping separate `Ideas` and `Content` tabs (forces extra clicks for daily triage and leaves no top-level home for Needs Attention).
- Hardcoding hex colors outside `--color-spur-*` (breaks Spur Board light/dark parity).
- Leaving `installed-board.test.ts` untouched until the end of G87 (would fail `0556`'s own gate).

**Invariants:**
- `createDeskClient` remains the sole HTTP seam (`X-KK-Action: 1`, 403 `desk.action.disabled` lock); zero direct `fetch`.
- Zero horizontal overflow (`docScrollWidth <= innerWidth + 1`) and header/card alignment delta `<= 1px` in both light and dark themes.
- `>= 90%` per-file line and function coverage in `bun run test`.

### Plan

1. Update `apps/board/src/desk/view.ts` (kit-free) with 6-tab `DeskTab`, `OpsSubTab`, `DeskLocation`, `parseDeskHash` (including v2 legacy tab mapping), `formatDeskHash`, `studioTabForOutputType`, `buildNeedsAttention`, and format/tag/search/sort pipeline helpers.
2. Add comprehensive unit tests in `apps/board/tests/desk/view.test.ts` covering all new routing, legacy-hash mapping, Needs Attention counts/deep-links, and pipeline filtering/sorting (`>= 90%` per-file coverage).
3. Refactor `apps/board/src/desk/index.tsx` to render the 6-tab `ModuleTabs` shell (`Hub & Pipeline`, `Editorial Studio`, `A/V Production`, `Publish Center`, `Schedule & Ops`, `Run Inspector`), single deduplicated `ExternalJobsPanel` mount, item-format routing, and clean delegation for tabs owned by downstream tasks `0557`–`0561`.
4. Upgrade `apps/board/src/desk/ideas-panel.tsx` and `apps/board/src/desk/content-panel.tsx` (composing the Hub & Pipeline view with the 4-card Needs Attention strip, 6-format Quick Capture + template hints + auto-URL harvest, collapsible Collect Reference Inbox, and 5-stage Kanban/Table with workflow/quality pills).
5. Update scoped `.kk-board.kk-board-desk` rules in `apps/board/src/shared/board.css` using daisyUI v5 + `--color-spur-*` tokens only.
6. Update `apps/board/tests/installed-board.test.ts` (around lines 1104–1270) for the 6-tab contract and `Schedule & Ops` sub-tabs while keeping layout alignment, zero horizontal overflow, light/dark theme, streak, inbox, Kanban, and Studio assertions passing.
7. Run `bun scripts/build-board.ts`, `bun test apps/board/tests/desk/view.test.ts`, `bun test apps/board/tests/installed-board.test.ts`, and `bun run gate`.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Parent feature: `docs/features/G87_media-desk-v3-multi-format-desktop-run-trace-inspector-bot-feedback-loop.md`
- ADR: `docs/00_ADR.md` (ADR-069 Amendment, 2026-12-17)
- Architecture & UI design spec: `docs/design/kk-desk-v3-media-desktop.md`
- Approved static prototype: `docs/design/prototypes/kk-desk/index.html`, `docs/design/prototypes/kk-desk/desk-theme.css`
- Existing E2E contract: `apps/board/tests/installed-board.test.ts:1090-1270`

### History
