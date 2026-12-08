# Media Desk 2.0 Full UI/UX Overhaul (G868)

## 1. Context & Constraints

- **Feature:** `G868` (builds on `G864` Spur UI kit shell and consumes `G865`–`G867` fields/endpoints with graceful fallbacks when absent).
- **Status:** shipped — G868 (tasks 0522–0525); feature-level verification pending.
- **Design system:** Strictly `@gobing-ai/spur/board/ui` (`ModuleShell`, `ModuleHeader`, `ModuleTabs`, `Card`, `CardBody`, `Button`, `Badge`, `Diagnostic`, `EmptyState`, `Loading`), host DaisyUI classes, and scoped `.kk-board.kk-board-desk` rules in `apps/board/src/shared/board.css` over `--color-spur-*` tokens only. Zero vendor code, CSS, or assets copied from `vendors/dsh-media-desk`.
- **Invariants preserved:** `apps/board/tests/installed-board.test.ts:1033-1036` (`0 day streak`, `0 capture day(s)`, `.kk-desk-column .kk-desk-card`) and `:1109-1155` (no horizontal overflow inside `ModuleShell`), `createDeskClient` sole HTTP boundary (`boardBasePath`, `X-KK-Action: 1`, 403 `desk.action.disabled` lock banner, zero direct `fetch`), and Bun `>= 90%` per-file line & function coverage.

## 2. Shell, Content & Schedule Overhaul

- **Shell (`apps/board/src/desk/index.tsx` + `view.ts`):**
  - Add an `output_type` filter (`all | article | image | storyboard | song | podcast | video`) beside the global search input in `ModuleHeader.filters` (persisted in hash `#tab=<tab>&type=<type>&item=<id>`).
  - Make status notices dismissible (`×` button, `aria-label="Dismiss notice"`).
  - Pure `errorHintFor(error)` helper in `view.ts` classifying offline/network failures vs `403 desk.action.disabled` vs `400` validation vs `503` runner unavailable so `Diagnostic.hint` always matches the actual failure.
- **Content (`apps/board/src/desk/content-panel.tsx`):**
  - Add HTML5 drag-and-drop (`draggable`, `onDragStart`, `onDragOver`, `onDrop`) across the 5 Kanban columns (disabled when `props.disabled` is true; keeping the accessible `<select>` fallback and `.kk-desk-column` / `.kk-desk-card` classes).
  - Apply `sortItems(columnItems, props.sortKey)` inside every Kanban column so Board sort works identically to Table sort.
  - Add tag filter chips (derived from `tagsJson`) + format (`output_type`) and stage `Badge`s on each card.
- **Schedule (`apps/board/src/desk/schedule-panel.tsx` + `view.ts`):**
  - Update `monthGrid()` and `scheduleRail()` in `view.ts` to key item dates on `scheduledAt ?? publishedAt ?? updatedAt` (handling optional `scheduledAt`/`publishedAt` fields from `G865`).
  - Support dragging an Unscheduled item onto a calendar day cell (or clicking a day slot + item picker) to persist `scheduledAt` via `client.op({ op: 'item.update', id, patch: { scheduledAt } })` and clear/unschedule when requested.

## 3. Insights & Styles/Presets Overhaul

- **Insights (`apps/board/src/desk/insights-panel.tsx`):**
  - Add `TimeRangePresets` (`7d | 30d | 90d`) controlling `dailyViewBuckets(metrics, windowDays)` and KPI totals.
  - Add **Import CSV** and **Add manual metrics** modals (`role="dialog"`, DaisyUI form inputs) posting to `POST /api/desk/insights/import` (`{csv}`) and the ops plane `metric.upsert` (a single hand-typed row) respectively.
  - Add a **Learn rules** card posting to `POST /api/desk/insights/learn` and displaying suggested rules with one-click promote.
  - Add a **Channels & Bots** readiness summary grid (consuming `client.channels()` from `G867`) alongside `VoiceInsights`.
- **Styles & Presets (`apps/board/src/desk/styles-panel.tsx`):**
  - Replace read-only writing-rule checkboxes with editable rule controls (toggle active, add rule, delete rule via `client.op` / `client.post`).
  - Add full style card CRUD (Create / Edit / Delete modal + existing URL Extract).
  - Add a tabbed **Preset Browsers** section (`Image`, `Voice`, `Music`, `Video`) reading from a read-only `GET /api/desk/presets` projection (returning configured presets from `~/.config/kk/` / shipped defaults, degrading cleanly when empty).

## 4. Format-Adaptive Studio Workbench

Keep `apps/board/src/desk/studio-panel.tsx` thin by delegating format-specific bodies to focused subcomponents:

| Subcomponent | Formats | Capabilities |
| --- | --- | --- |
| `studio-article.tsx` | `article` | Split Markdown editor + live sanitized HTML/Markdown preview toggle, selection-triggered revision prompt (auto-populating `quote` from textarea `onSelect`), Cover compositor + figure list. |
| `studio-image.tsx` | `image` | Prompt & image-preset picker (`format` / `style`), Generate trigger, and responsive generated-image gallery with download/lightbox. |
| `studio-storyboard.tsx` | `storyboard` | Full shot grid (removing the 6-tile cap when >6 shots exist), per-shot lightbox rendering the actual `<img src={frameUrl(open.frame)} />` beside visual/voice prompts + Revise/Regenerate actions. |
| `studio-media.tsx` | `song`, `podcast`, `video` | HTML5 `<audio controls>` / `<video controls>` preview players bound to `/api/desk/files/...`, Spur `workflow_run_id` status strip with HITL `Continue` (`yes`/`no`/text via `client.continueRun()`), and embedded shared `<ExternalJobsPanel />` (`colab-gpu`). |

## 5. Verification Strategy

- Pure view-model unit tests in `apps/board/tests/desk/view.test.ts` covering `output_type`/tag filtering, `errorHintFor`, `scheduledAt`/`publishedAt` calendar placement, `7d|30d|90d` buckets, and format-routing helpers (`>= 90%` per-file coverage).
- Build & packaging checks: `bun scripts/build-board.ts`, `scripts/tests/board-package.test.ts` (zero `vendors/` refs, externalized `@gobing-ai/spur/board/ui`), `apps/board/tests/installed-board.test.ts` (overflow, empty state, light/dark themes), and full `bun run gate`.
