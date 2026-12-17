---
schema_version: 1
name: Media Desk v3 6-tab shell, Command Hub Needs Attention strip, and Multi-Format Pipeline
status: done
template: feature-impl
created_at: 2026-12-17T20:08:27.609Z
updated_at: "2026-12-17T23:48:05.632Z"
ac_altitude: task-local
ac_numbering: task-local
feature_id: G87
priority: P0
tags:
  - kk-desk
  - board-ui
  - daisyui
estimate_hours: 6

done_forced: "false"
done_reason: unforced close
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

- [x] R1. Render the 6-tab Media Desk shell inside `ModuleShell`/`ModuleHeader`/`ModuleTabs` (`Hub & Pipeline`, `Editorial Studio`, `A/V Production`, `Publish Center`, `Schedule & Ops`, `Run Inspector`) with hash persistence (`#tab`, `item`, `type`, `run`, `ops`), backward-compatible legacy hash mapping (`ideas|content→hub`, `schedule|insights|styles→ops`), and zero horizontal overflow (`scrollWidth <= innerWidth + 1`) in both light and dark themes.
- [x] R2. Render the 4-card Needs Attention strip inside Hub & Pipeline: Failed Runs (linking to `#tab=inspector`), Paused Operator Gates (linking to `#tab=av&item=<id>`), a single deduplicated `ExternalJobsPanel` GPU render card (removing duplicate mounts from the top-level shell), and Frozen Bundles Ready (linking to `#tab=publish&item=<id>`).
- [x] R3. Upgrade Quick Capture to a 6-format segmented bar (`article`, `image`, `storyboard`, `song`, `podcast`, `video`) with template hints and auto-URL harvest, a collapsible Collect Reference Inbox (`[data-testid="ref-inbox-toggle"]`, Promote / Attach Ref), and a 5-stage drag-and-drop Kanban Board / Table toggle displaying workflow/quality pills, tags, and sort while preserving `createDeskClient` action-plane locking (`X-KK-Action: 1`, 403 disabled) and updating `apps/board/tests/installed-board.test.ts` to verify the 6-tab contract plus preserved layout/streak/selector invariants.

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

Implemented in worktree `knowledge-kit-runall-g87-b283` (branch `sp/runall-g87-b283`, base `main@46c8240b9`). Host executor: the implement work item was dispatched once to a native subagent in three dependency-ordered chunks (C1 view model → C2 shell/Hub/CSS → C3 E2E contract), then assembled, docs-synced and verified by the host.

**Result.** The Media Desk module renders the v3 shell — `Hub & Pipeline · Editorial Studio · A/V Production · Publish Center · Schedule & Ops · Run Inspector` — with hash routing (2.0 links normalize), a four-card Needs Attention strip, six-format Quick Capture with template hints and URL harvest, the collapsible Reference Inbox, and a five-stage Kanban/Table pipeline. Tabs owned by 0557–0561 delegate to clean interim panels.

#### Change map

| File | Lines | What / Why |
| --- | --- | --- |
| `apps/board/src/desk/view.ts` | 685 | `DESK_TABS` (six v3 tabs) + `DeskTab`, `DESK_OPS_SUBTABS` + `OpsSubTab`. Kit-free: `bun test` cannot resolve `@gobing-ai/spur/board/ui`, and the per-file coverage floor depends on it. |
| `apps/board/src/desk/view.ts` | 705 | `DESK_TAB_LABELS` / `OPS_SUBTAB_LABELS`: the exact contract labels `ModuleTabs` renders. |
| `apps/board/src/desk/view.ts` | 727 | `LEGACY_DESK_TABS` (ideas/content → hub; schedule/insights/styles → ops + sub-tab), `DeskLocation {tab, itemId?, type?, runId?, ops?}`, `oneOf` closed-set param guard. |
| `apps/board/src/desk/view.ts` | 763 | `parseDeskHash`: legacy mapping, unknown/empty param stripping, `ops` read only under `tab=ops`, `type=all` dropped. |
| `apps/board/src/desk/view.ts` | 786 | `formatDeskHash`: deterministic `#tab[&item][&type][&run][&ops]`, absent fields omitted; round-trips with `parseDeskHash`. |
| `apps/board/src/desk/view.ts` | 812 | `studioTabForOutputType`: article/image → editorial; storyboard/song/podcast/video → av (R1 item routing). |
| `apps/board/src/desk/view.ts` | 871 | `buildNeedsAttention(items, runs)`: failed → `#tab=inspector&run=`, paused/waiting → `#tab=av&item=`, frozen (`kind: freeze`, `status: done`) → `#tab=publish&item=`; entries deduped on label + href so counts are honest. |
| `apps/board/src/desk/view.ts` | 109 | `OUTPUT_TYPE_ICONS` exported for Hub, Pipeline and the Studio picker. |
| `apps/board/src/desk/index.tsx` | rewritten | Six-tab `ModuleTabs` shell + ops sub-tab strip, hash sync both ways, item → studio routing, delegation for 0557–0561. The shell-level `ExternalJobsPanel` mount moved into the Hub strip (one mount; the A/V studio keeps its own). |
| `apps/board/src/desk/hub-panel.tsx` | new | `HubPanel` (:74): Needs Attention strip (`grid-cols-1 md:grid-cols-2 xl:grid-cols-4`), Quick Capture (six-format segmented bar + `select`, template hint, URL harvest), Reference Inbox. |
| `apps/board/src/desk/content-panel.tsx` | rewritten | Multi-Format Pipeline (:62): format pills, search, tag chips, sort, Board/Table toggle, five-column Kanban with HTML5 drag-and-drop through `client.updateItem`, quality pills. |
| `apps/board/src/desk/delegated-tabs.tsx` | new | Interim panels for downstream tasks: `StudioItemPicker` (:31), `PublishTab` (:81, wraps the existing `PublishDrawer`), `RunInspectorTab` (:144, reads `#tab=inspector&run=`), Collectors notice. |
| `apps/board/src/desk/ideas-panel.tsx` | deleted | Capture + inbox moved to `hub-panel.tsx`, pipeline to `content-panel.tsx`; no importer remains. |
| `apps/board/src/desk/client.ts` | 83, 135, 225 | `DeskTemplateRow` + `templates()` for the existing `GET /api/desk/templates`; `createDeskClient` remains the only HTTP seam. |
| `apps/board/src/shared/board.css` | desk rules | Idea-tab rules removed; Hub / attention / pipeline / delegated rules added — scoped `.kk-board-desk`, daisyUI v5 + `--color-spur-*` only. |
| `apps/board/tests/desk/view.test.ts` | 423 | v3 routing (label order, default, all four legacy tabs, stripping, round trip), `studioTabForOutputType`, Needs Attention counts/deep links, pipeline helpers. |
| `apps/board/tests/desk/client.test.ts` | 213 | `templates()`: URL + payload, non-OK rejection. |
| `apps/board/tests/installed-board.test.ts` | 567, 910, 1016, 1153 | v3 contract: `seedDeskItem` returns the id; `openModule` takes a hash (detours via `about:blank` so a deep link is read on a fresh load); `kk-desk` tab count 6; Media Desk block asserts shell, layout in three theme passes, four Needs Attention cards, six format buttons, Board/Table toggle, ops sub-tabs, delegated tabs, Studio, legacy hashes. |
| `docs/04_DESIGN.md`, `docs/design/kk-desk-board-ui.md` | §1.18 desk bullets; status line | T3 same-commit sync: v3 hash/tab surface documented, stale `ideas-panel` references replaced. |

#### Decisions

1. **CSS scope is `.kk-board-desk …`**, not the compound `.kk-board.kk-board-desk` the plan text names. The module root carries both classes, the stylesheet's existing desk rules all use the single host-identity class, and `docs/04_DESIGN.md` documents the sheet as scoped to `.kk-board-desk`. Prefixing only the new rules with the compound selector would split specificity inside one file.
2. **`ideas-panel.tsx` removed** — the plan allows "or composed `hub-panel.tsx`". Living docs were updated in the same change; closed task records and the 2.0 design doc are left as written.
3. **`ops` is read only under `tab=ops`**; an explicit `ops` beats the legacy default; unknown/empty params and `type=all` are dropped, so the default location is a bare hash.
4. **Needs Attention shows `…` until the first run read settles** instead of a zero it has not counted; two failures that lead to the same deep link count once.
5. **Reference Inbox actions read `Promote to Idea` / `Attach Ref`** (R3 wording; 2.0 said `New idea` / `Attach as reference`).
6. **Format buttons are `type="button"`** because they sit inside the capture `<form>`.
7. **Editorial = article + image; A/V = the four timed formats.**

#### Verification at the implement stage (targeted)

| Command | Result |
| --- | --- |
| `bun test apps/board/tests/installed-board.test.ts` | 25 pass / 0 fail against the installed package in real Chromium |
| `bun test apps/board/tests/desk/ apps/board/tests/desk-e2e.test.ts` | 92 pass / 0 fail |
| `bun test apps/board/tests/desk/ apps/board/tests/shared/` | 176 pass / 0 fail, no skips; 98.79% functions / 97.27% lines |
| `view.ts` coverage | 100% functions / 97.8% lines (floor 90 / 90) |
| `tsc --noEmit` (apps/board), Biome on changed files | clean |
| `bun scripts/build-board.ts` | exit 0 |
| `spur task gate 0556 light` | PASS, 5 of 5 checks |

Single-file `bun test` runs exit 1 only on the per-file coverage floor for files the seed helpers load (`packages/kk-store/src/*`, `scripts/spur-env.ts`); none of the desk sources is under the floor.

Not run at this stage: the full `bun run gate` (owned by the pipeline `gate` state). Known limit: a legacy `#tab=ideas&item=<id>` deep link keeps the strip highlight on Hub while Studio shows the item (cosmetic; asserted as-is).


#### Review remediation — review #1 returned PARTIAL; all seven findings fixed (2026-12-17)

| Finding | Sev | Fix | Where |
| --- | --- | --- | --- |
| F1 "Failed Runs" / "Paused Operator Gates" could never leave 0: no producer writes `failed` / `paused` / `waiting` on a production row | P2 | `NeedsAttentionCard.reported`; both cards are `reported: false` and render "—" plus "Not reported yet — nothing records this." while the count is 0 (a `shortcut:` comment names the upgrade) | `apps/board/src/desk/view.ts:765-786,826-830`, `apps/board/src/desk/hub-panel.tsx:351-358`, `apps/board/tests/desk/view.test.ts` |
| F2 Insights KPI strip lost its grid (the shared `.kk-desk-hero` rule was deleted; `insights-panel.tsx:265` still uses the class) | P2 | Base rule restored verbatim; `.kk-board-desk .kk-desk-attention` gets its own 1 / 2 / 4-column grid; Tailwind grid utilities dropped from the Hub strip | `apps/board/src/shared/board.css:1362,`; E2E asserts `display: grid` on the Insights strip (`apps/board/tests/installed-board.test.ts:1388`) |
| F3 A rejected item read was dropped silently, so the strip's count excluded unreadable items | P3 | `recorded.unreadable` feeds one `role="status"` hint: "N items unreadable — Needs Attention and the quality pills leave it out; Reload reads it again." | `apps/board/src/desk/index.tsx:100-104,217,530-533` |
| F4 Normalizing a non-canonical hash pushed a history entry, trapping Back | P3 | `history.replaceState` when the URL's hash parses to the same state; a real state change still navigates | `apps/board/src/desk/index.tsx:164-170` |
| F5 Dead code left by the ideas-panel removal | P3 | Deleted `clusterIdeas`, `IdeaCluster`, `tokensOf`, `similarity`, `deskHash` and their tests | `apps/board/src/desk/view.ts`, `apps/board/tests/desk/view.test.ts` |
| F6 `docs/04_DESIGN.md` still stated the v2 hash form in the present tense | P3 | Reworded as the historical 2.0 form | `docs/04_DESIGN.md:2177` |
| F7 Copy said the collector fleet view "arrives with task 0559" | P3 | Comment now names the real owner (0561); user-facing copy cites no task number | `apps/board/src/desk/delegated-tabs.tsx:19,165` |

Regression evidence added: `apps/board/tests/installed-board.test.ts:1480` ("names an unreadable item instead of counting around it, and rewrites a v2 link in place (0556 F3/F4)" — a 500-routed item read, and a v2 link rewritten without a history entry) and the Insights-grid assertion above.

Decision — F1: the producer gap is outside this task's boundary (`packages/kk-store/src/desk/store.ts` records only `queued` / `done`; `apps/cli/src/desk/storyboard.ts:155` writes `failed` on a shot record, not a production row). The strip therefore says "not reported yet" instead of a confident 0; flip `reported` in `buildNeedsAttention` once a run-status producer lands. Reviewer's F7 premise ("no task 0557–0561 owns Collectors") was incorrect — 0561 owns it; the copy was fixed regardless.

Verification after remediation: `cd apps/board && bunx tsc --noEmit` exit 0; `bunx biome check` clean on the 10 changed source files; `bun test apps/board/tests/desk/` 87 pass / 0 fail (`view.ts` 100% lines / 97.75% functions); `bun scripts/build-board.ts` exit 0; `bun test apps/board/tests/installed-board.test.ts` 26 pass / 0 fail (real Chromium against the installed package, 53 s); `spur task gate 0556 light` PASS 5/5 over 13 changed files. The integrated full `bun run gate` remains owed on the merged tree before the batch FF-merge.

#### Review remediation — review #2 returned PARTIAL; the P3 fixed at root (2026-12-17)

Review #2 (fresh-context re-review of the remediated tree) marked R1, R2, R3 and AC1 MET and confirmed the
seven round-1 fixes at root, and raised one new P3 plus six P4 advisories. Engine route: the review
`hitl.confirm` was answered, the run entered the bounded `remediate` hop (fix attempt 1 of 2), and the fix
below landed in that hop.

| # | Finding | Fix | Where |
| --- | --- | --- | --- |
| P3 | "Frozen Bundles Ready" counted already-published items: a published item stays in `activeItems` until archived, so every done `freeze` run kept counting indefinitely. | Hoisted the Publish rail's local `published` closure into the exported `isPublished` beside `isArchived` (stage `published` **or** a `publishedAt` stamp); `frozenReady` now filters on `!isPublished(item)`; the schedule rail reuses it (closure removed). | `apps/board/src/desk/view.ts` — `isPublished`, `buildNeedsAttention`, schedule rail |
| P3 regression | — | A `published` item and a `publishedAt`-stamped `ready` item, each with a done `freeze` run, stay out of the strip while the ready and frozen fixtures stay in. | `apps/board/tests/desk/view.test.ts` — "no longer counts a published bundle as frozen and ready…" |
| P4 | Dead selector `.kk-desk-ops` (zero TSX users). | Removed from the stacked-panel rule. | `apps/board/src/shared/board.css` |

Round-1 disposition for the record: #1, #2, #4, #5, #6, #7 fixed; #3 half-fixed (unreadable items are named;
per-item fan-out remains a P4 advisory). Review #2's remaining P4s (per-item fan-out, stale Publish Center
receipts, same-tab run link, `sr-only` utility, "moved" copy) are advisory and outside this task's scope.

Verification (host, in the `remediate` hop): `tsc --noEmit` (apps/board) exit 0; Biome clean on the three
touched files; `bun test apps/board/tests/desk/` 88 pass / 0 fail (87 + 1); full `apps/board` suite
(`bun test tests/`) 332 pass / 0 fail, exit 0 with coverage thresholds met, including the Chromium contract
`installed-board.test.ts` 26 pass / 0 fail; `spur task gate 0556 light` PASS 5/5 over 16 changed files. The
engine's `remediate` brief named `path:line` entries scraped from that passing gate log (106 pass / 0 fail),
not failing checks. The full `bun run gate` remains owed on the merged tree.

Process finding (batch-report material, not a code defect): `spur task verdict --from-answer` recorded both
reviews as `UNKNOWN` (`typed-review-rejected`) because the reviewer certs used compound evidence types
(`test+command+static-ref`) where exactly one of `test | command | static-ref | manual-review | llm-judge |
n/a` is accepted per row, and because the evidence manifest must be captured on the current tree
(`tree-changed`). Review #3 is briefed on the typed cert contract.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | bun scripts/test-changed.ts apps/board tests/desk/client.test.ts tests/desk/view.test.ts tests/installed-board.test.ts (PASS), cd apps/board && bun run typecheck (PASS) |
| R2 | MET | bun scripts/test-changed.ts apps/board tests/desk/client.test.ts tests/desk/view.test.ts tests/installed-board.test.ts (PASS) |
| R3 | MET | bun scripts/test-changed.ts apps/board tests/desk/client.test.ts tests/desk/view.test.ts tests/installed-board.test.ts (PASS), bun scripts/lint-changed.ts apps/board/.works/kk.db apps/board/.works/kk.db-shm apps/board/.works/kk.db-wal apps/board/src/desk/client.ts apps/board/src/desk/content-panel.tsx apps/board/src/desk/delegated-tabs.tsx apps/board/src/desk/hub-panel.tsx apps/board/src/desk/index.tsx apps/board/src/desk/view.ts apps/board/src/shared/board.css apps/board/tests/desk/client.test.ts apps/board/tests/desk/view.test.ts apps/board/tests/installed-board.test.ts (PASS) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | command | bun scripts/test-changed.ts apps/board tests/desk/client.test.ts tests/desk/view.test.ts tests/installed-board.test.ts (PASS), cd apps/board && bun run typecheck (PASS), bun scripts/lint-changed.ts apps/board/.works/kk.db apps/board/.works/kk.db-shm apps/board/.works/kk.db-wal apps/board/src/desk/client.ts apps/board/src/desk/content-panel.tsx apps/board/src/desk/delegated-tabs.tsx apps/board/src/desk/hub-panel.tsx apps/board/src/desk/index.tsx apps/board/src/desk/view.ts apps/board/src/shared/board.css apps/board/tests/desk/client.test.ts apps/board/tests/desk/view.test.ts apps/board/tests/installed-board.test.ts (PASS), bun run test-pre-check (PASS) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

- Parent feature: `docs/features/G87_media-desk-v3-multi-format-desktop-run-trace-inspector-bot-feedback-loop.md`
- ADR: `docs/00_ADR.md` (ADR-069 Amendment, 2026-12-17)
- Architecture & UI design spec: `docs/design/kk-desk-v3-media-desktop.md`
- Approved static prototype: `docs/design/prototypes/kk-desk/index.html`, `docs/design/prototypes/kk-desk/desk-theme.css`
- Existing E2E contract: `apps/board/tests/installed-board.test.ts:1090-1270`

### History

- 2026-12-17T21:47:42.922Z todo → wip (system)
- 2026-12-17T23:48:04.946Z wip → testing (system)
- 2026-12-17T23:48:05.628Z testing → done (system)

