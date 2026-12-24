# Media Desk (`kk-desk`) Board UI Redesign (G864)

> **File status (2026-12-23).** Paths named below that are not in the tree:
> - deleted in `5d8328ad4`: `apps/board/src/daily-voice/index.tsx`.
> - deleted in `d8d3c21a2`: `apps/board/src/desk/ideas-panel.tsx`.
> - planned here but never added at that path: `apps/board/tests/desk-view.test.ts`.

## 1. Context & Constraints

- **Feature:** `G864` (parent `G86` — Media Desk, ADR-069).
- **Status:** shipped — G864 (tasks 0507–0509); feature-level verification pending. The component rows in §3 describe the G864 shape and are superseded in part by [Media Desk 2.0 UI/UX overhaul](kk-desk-2-0-ui-ux-overhaul.md) (G868: `studio-{article,image,storyboard,media}.tsx` split, uncapped shot grid, drag-and-drop Kanban, Insights/Styles controls) and by [Media Desk v3](kk-desk-v3-media-desktop.md) (G87, task 0556: 6-tab shell; `ideas-panel.tsx` is removed — Quick Capture, the Reference Inbox and the Needs Attention strip live in `hub-panel.tsx`, interim panels in `delegated-tabs.tsx`; the bilingual relatedness clusters were dead code and are gone too). Current surface: `docs/04_DESIGN.md` §1.18.
- **Problem:** `apps/board/src/desk/index.tsx` currently renders bare unstyled HTML elements without importing `@gobing-ai/spur/board/ui` and with zero `.kk-desk*` rules in `apps/board/src/shared/board.css`.
- **Host layout reference:** `apps/board/src/daily-voice/index.tsx` (`ModuleShell`, `ModuleHeader`, `ModuleTabs`, `Card`, `CardBody`, `Button`, `Badge`, `Diagnostic`, `EmptyState`, `Loading` from `@gobing-ai/spur/board/ui`).
- **UX/workflow reference:** `vendors/dsh-media-desk` (and `vendors/dsh-media-desk/docs/assets/*.webp`) — **reference only**. Zero source files, stylesheets, or sample media assets may be copied or imported from `vendors/dsh-media-desk`.
- **Styling contract:** Use `@gobing-ai/spur/board/ui` + host DaisyUI classes + scoped `.kk-board.kk-board-desk` layout rules in `apps/board/src/shared/board.css` consuming only `--color-spur-*` theme tokens (no hardcoded hex/rgb palette colors) so light and dark themes stay consistent with native Spur Board pages.
- **Backend contract:** Consume the existing `/api/desk/*` routes in `apps/cli/src/board/desk.ts` through `apps/board/src/desk/client.ts` (`boardBasePath`, `X-KK-Action: 1`, 403 `desk.action.disabled` lock banner, zero direct `fetch`). No SQLite schema migrations or CLI breaking changes.

## 2. Module Layout & Navigation

> **Historical (G864) layout.** The v3 shell (G87, task 0556) replaced these five tabs with
> `hub · editorial · av · publish · ops · inspector`; the hash rule at the end of this section still
> holds, with one refinement: a hash that only spells the current state differently is rewritten in
> place (`history.replaceState`) and adds no history entry.

```
<div className="kk-board kk-board-desk">
  <ModuleShell>
    <ModuleHeader
      icon={<span>🗒️</span>}
      title="Media Desk"
      subtitle="Capture ideas, run the pipeline, draft in Studio, schedule, and review insights."
      status={<Badge>N items · K-day streak</Badge>}
      filters={<SearchInput + Reload Button />}
      tabs={<ModuleTabs tabs={[ideas, content, schedule, insights, styles]} ... />}
    />
    {error && <Diagnostic ... />}
    {mutationsDisabled && <Diagnostic tone="warning" ... />}
    {selectedItem ? <StudioPanel ... /> : <ActiveTabPanel ... />}
  </ModuleShell>
</div>
```

- Top-level tabs (in order): `ideas`, `content`, `schedule`, `insights`, `styles`.
- Opening any item from **Ideas**, **Content**, or **Schedule** switches the main region into **Studio** with a `← Back to <tab>` breadcrumb button in the Studio header, matching the vendor's drill-in mental model while staying inside Spur Board's `ModuleShell`.
- Tab selection and active item id persist in `location.hash` (`#tab=<tab>` or `#tab=<tab>&item=<id>`) so browser Back/Forward and reloads preserve context (same pattern as `Daily AI Voice`). A real tab or Studio change pushes a history entry; a different spelling of the same state is rewritten in place.

## 3. File & Component Decomposition

Splitting the 727-line monolith in `apps/board/src/desk/index.tsx` keeps each file focused and satisfies Bun's per-file `>= 90%` line/function coverage gate:

| File | Responsibility |
| --- | --- |
| `apps/board/src/desk/view.ts` | Pure view-model logic (no DOM/React): stage grouping/counts, search/sort, bilingual relatedness clusters, idea streak, 1920×1080 cover geometry, storyboard tile formatting, **new:** monthly 7-column calendar grid builder (`monthGrid`), daily view buckets (`dailyViewBuckets`), platform share rows (`platformShares`), top pieces (`topPieces`), and up-next/unscheduled selectors (`scheduleRail`). |
| `apps/board/src/desk/client.ts` | Existing HTTP boundary (`createDeskClient`). Unchanged security invariants (`boardBasePath`, `X-KK-Action: 1`, 403 mapping). |
| `apps/board/src/desk/index.tsx` | Module shell (`ModuleShell`, `ModuleHeader`, `ModuleTabs`), data loading/refresh, hash routing, mutation lock handling, and routing between the 5 tab panels and `StudioPanel`. |
| `apps/board/src/desk/ideas-panel.tsx` | **Removed in 0556 (G87)** — its Quick Capture, Reference Inbox and Needs Attention strip moved to `hub-panel.tsx`. Formerly the **Ideas** tab: hero summary strip (ideas waiting, ready/scheduled, streak), quick-capture form led by an `output_type` selector (with template hint and URL harvest to `POST /api/desk/capture-url`, inputs cleared only on success), relatedness clusters + responsive card grid with format/tag/reference badges, and the collapsible **Reference Inbox** (Collect cards with **New idea** and deduped **Attach as reference**; expanded while no ideas exist, collapsed once they do). |
| `apps/board/src/desk/content-panel.tsx` | **Content** tab: Board/Table toggle (`join` buttons) + sort selector; Board mode renders a 5-column horizontal Kanban grid (`idea`, `outline`, `draft`, `ready`, `published`) with stage count `Badge`s and per-card stage `<select>`; Table mode renders a DaisyUI `table` (never both at once). |
| `apps/board/src/desk/schedule-panel.tsx` | **Schedule** tab: 2-column layout — left 7-column monthly calendar grid (Prev / Today / Next controls, streak dots, clickable item pills); right rail with **Up next** `Card` and **Unscheduled** list that open items in Studio. |
| `apps/board/src/desk/insights-panel.tsx` | **Insights** tab: hero KPI `Card`s (total views, likes, platforms), **Daily views** SVG area chart with Chart/Table toggle, **By platform** horizontal progress bars, **Top pieces** ranked list, and the restyled `VoiceInsights` connected-accounts panel. |
| `apps/board/src/desk/styles-panel.tsx` | **Styles** tab: style cards grid (`Card`/`CardBody`, locale `Badge`, tone, directives list), writing rules checklist, and style extraction actions. |
| `apps/board/src/desk/studio-panel.tsx` | **Studio** split workbench: left conversational revision rail (selected passage + revision prompt + Undo + status feedback); right workspace with hero header (Back button, editable title, 1920×1080 `CoverCompositor`, Save/Undo/Quality/Freeze/Publish/Export action bar) above a 2-column body (article/script editor on left; production mode selector + 6-frame storyboard 2×3 bento grid + per-shot revision/regenerate lightbox on right). |
| `apps/board/src/desk/voice-insights.tsx` | Restyled with `@gobing-ai/spur/board/ui` (`Card`, `CardBody`, `Button`, `Badge`, `Diagnostic`) and DaisyUI form controls, preserving all `/api/desk/accounts/*` behavior. |
| `apps/board/src/shared/board.css` | Scoped `.kk-board-desk` layout rules (responsive grids, 5-column Kanban scroll/grid, 7-column calendar cells, Studio 2-column split, 2×3 storyboard bento, SVG chart container) using only `--color-spur-*` tokens. |

## 4. Verification Strategy

1. **Pure view-model unit tests (`apps/board/tests/desk-view.test.ts`):** Cover all new pure functions (`monthGrid`, `dailyViewBuckets`, `platformShares`, `topPieces`, `scheduleRail`) alongside existing tests, maintaining `>= 90%` line and function coverage per file.
2. **Build & bundle contract (`scripts/tests/board-package.test.ts`):** Verify `bun scripts/build-board.ts` emits `apps/board/dist/desk/{index.js,index.css}` and `apps/cli/dist/board/desk/{index.js,index.css}`, externalizes `@gobing-ai/spur/board/ui` and React, and contains zero imports from `vendors/`.
3. **Full repo gate (`bun run gate`):** Biome lint, typecheck, rules, and full test suite pass with 0 skips.
4. **Live Spur Board verification:** Restart `knowledge-kit` project server (`spur projects stop knowledge-kit && spur projects start knowledge-kit`) and verify `http://localhost:3070/knowledge-kit/board/modules/kk-desk` renders all 5 tabs + Studio cleanly in both light and dark themes with zero console errors.
