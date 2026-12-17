---
schema_version: 1
name: Full-Width Editorial Schedule Calendar, kk bot Batch Feedback Collectors, and Brand Studio
status: todo
template: feature-impl
created_at: 2026-12-17T20:08:27.613Z
updated_at: "2026-12-17T20:27:12.599Z"
ac_altitude: task-local
ac_numbering: task-local
feature_id: G87
priority: P1
tags:
  - kk-desk
  - schedule
  - bot-readback
  - insights
  - brand
estimate_hours: 6

dependencies: ["0556", "0557"]
---

## 0561. Full-Width Editorial Schedule Calendar, kk bot Batch Feedback Collectors, and Brand Studio

### Background

Implements: R6 — Full-Width Editorial Schedule Calendar with Month and Week Focus views; R7 — First-Party `kk bot` Platform Feedback Collectors, Batch Readback Workflow, Insights, and Brand Studio (depends on Media Desk v3 6-tab shell and Run Trace & Intermediate Artifact Inspector).

Upgrades the Schedule & Ops tab anchored to `docs/design/prototypes/kk-desk/ops-schedule-insights-brand.html`: expands Editorial Schedule to a full 100%-width 5-week Month/Week Focus calendar with a horizontal 2-column queue dock below, closes the missing platform-feedback collection loop over `botReadbackImporter` (`~/.config/kk/desk/readback.json`, `kk bot plan` / `kk bot exec`, `kk desk insights sync --all` writing debuggable fetch artifacts + deduped metrics/posts/comments), exposes the Bot Feedback Collectors UI + Captured Audience Feedback (New Idea / Learn Rule promotion), and polishes Insights & Brand/Presets.

Rubric: E6 D2 L3 C1 R1 = 13 → merged R6+R7 into one cohesive task owning the Schedule & Ops tab + readback-sync backend + final `docs/04_DESIGN.md` & `bun run gate` verification.

**Refine corrections (2026-12-17):**
- **Dual-migration requirement (`0005_desk_merge` already shipped!):** `openDeskStore` opens `<works_dir>/kk.db` via `packages/kk-store/src/migrations.ts` (where `0005_desk_merge` creates `desk_account_posts` at line 343), while standalone legacy `desk.db` uses `packages/kk-store/src/desk/migrations.ts` (line 110). Adding `comments_json TEXT NOT NULL DEFAULT '[]'` to `desk_account_posts` MUST land in **both** `packages/kk-store/src/migrations.ts` (`0006_desk_post_comments`) AND `packages/kk-store/src/desk/migrations.ts` (`0007_desk_post_comments`), plus update `packages/kk-store/src/desk/store.ts` and `packages/kk-store/src/desk/migrate-db.ts` (preserving `comments_json` on legacy fold-in).
- **`ImportedPostSchema.comments` collision (`apps/cli/src/desk/importers/index.ts:48`):** `ImportedPostSchema` is `.strict()` and **already uses `comments: z.number().int().min(0).default(0)`** for the integer comment count! Therefore captured reader comment entries MUST be added as an optional sibling field `commentItems: z.array(ImportedCommentSchema).max(200).optional()` (persisted to `desk_account_posts.comments_json`), keeping `comments: number` 100% backward-compatible.
- **`kk desk insights sync` CLI flags (`apps/cli/src/commands/desk.ts:675-726`):** Currently `--platform` and `--handle` are `.requiredOption(...)`. Adding `--all` requires changing `--platform` and `--handle` to `.option(...)` with explicit runtime validation (`--all` OR both `--platform` and `--handle` required).
- **`installed-board.test.ts:1241-1244` selector continuity:** Upgrading Editorial Schedule to the full-width 5-week layout MUST keep `table.kk-desk-month` (7 `th` columns) and `.kk-desk-rail` (applied to the horizontal 2-column queue dock below the calendar) so Playwright E2E assertions stay green.
- All new pure schedule-grid and collector-status helpers MUST live in kit-free `.ts` files (`apps/board/src/desk/schedule-view.ts`, `apps/board/src/desk/collectors-view.ts`) for `>= 90%` per-file Bun coverage.

### Requirements

- [ ] R1. Add additive `comments_json TEXT NOT NULL DEFAULT '[]'` migration on `desk_account_posts` in BOTH `packages/kk-store/src/migrations.ts` (`0006_desk_post_comments`) and `packages/kk-store/src/desk/migrations.ts` (`0007_desk_post_comments`), update `packages/kk-store/src/desk/store.ts` + `migrate-db.ts`, and extend `ImportedPostSchema` (`apps/cli/src/desk/importers/index.ts`) with optional `commentItems: ImportedComment[]` (keeping existing integer `comments` count intact).
- [ ] R2. Add `writeDeskReadback` (`apps/cli/src/desk/config.ts`), implement `apps/cli/src/desk/readback-sync.ts`, update `kk desk insights sync` (`apps/cli/src/commands/desk.ts`) to support `--all` (making `--platform`/`--handle` optional when `--all` is passed), and mount `GET /api/desk/readback`, guarded `POST /api/desk/readback` (with `probeOnly` Test Probe), and guarded `POST /api/desk/insights/sync` in `apps/cli/src/board/desk.ts` — running `botReadbackImporter` argv-only, writing debuggable fetch artifacts (`run.json`, `step-timing.json`, `<platform>-<handle>.raw.json`) under `<works_dir>/kk-desk/readback-runs/<runId>/`, and deduplicating posts/comments/metrics without corrupting manual or CSV rows.
- [ ] R3. Upgrade `apps/board/src/desk/schedule-panel.tsx` + kit-free `schedule-view.ts` (full 100%-width 5-week Month / Week Focus calendar preserving `table.kk-desk-month` + `.kk-desk-rail`, format filter chips, drag-and-drop & click-to-slot scheduling, horizontal 2-column Up Next / Unscheduled Ready dock) and build `apps/board/src/desk/collectors-panel.tsx` + kit-free `collectors-view.ts` (per-platform bot status, `readback.json` config modal + Test Probe, Sync Now / Sync All Ready Bots, Trace links to `#tab=inspector&run=<id>`, Captured Audience Feedback with one-click New Idea and Learn Rule promotion) alongside polished `insights-panel.tsx` and `styles-panel.tsx` inside the `Schedule & Ops` sub-nav.
- [ ] R4. Update `docs/04_DESIGN.md` in the same commit for `/api/desk/readback`, `/api/desk/insights/sync`, and `kk desk insights sync --all`, rebuild Board assets (`bun scripts/build-board.ts`), and pass `bun run gate` with `>= 90%` per-file line and function coverage.

### Acceptance Criteria

```gherkin
Scenario: AC1 — Full-Width Editorial Schedule Calendar with Month and Week Focus views (req: R3)
  Given items with scheduled_at, published_at, or unscheduled ready status in Media Desk
  When the operator opens Editorial Schedule under Schedule & Ops, switches between Month and Week Focus, filters by format, or drags or picks an unscheduled item onto a calendar day
  Then the calendar spans the full desktop width with a five-week monthly grid and tall multi-line event cards displaying time, format, status, and click-to-open links above a horizontal two-column Up Next and Unscheduled Ready dock
  And drag-and-drop or click-to-slot scheduling persists scheduledAt via createDeskClient while clear actions remove non-published slots

Scenario: AC2 — First-Party kk bot Platform Feedback Collectors, Batch Readback Workflow, Insights, and Brand Studio (req: R1; R2; R3; R4)
  Given connected platform accounts and ~/.config/kk/desk/readback.json configured for kk bot plan or kk bot exec readback
  When the operator configures a collector with Test Probe, runs Sync Now or Sync All Ready Bots (or kk desk insights sync --all), inspects captured reader comments, or manages Style Cards, Writing Rules, and Media Presets
  Then the batch readback runner executes configured bot collectors safely via no-shell argv, writes debuggable intermediate fetch artifacts, and deduplicates cumulative metrics, posts, and captured reader comments into desk_metrics and desk_account_posts without corrupting manual or CSV rows
  And the Bot Feedback Collectors panel displays per-platform bot readiness, plan/endpoint configuration, schedule cadence, Trace links to Run Inspector, and captured reader comments with one-click New Idea and Learn Rule promotion
  And Performance Insights (7d/30d/90d, CSV/manual modals, Learn rules) and Brand Studio (Style Cards CRUD, URL extract, Writing Rules, tabbed Media Presets) stay operational behind createDeskClient and the 403 action-plane lock
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-17T20:27:11.540Z

- **Dual migration synchronization:** Because G869 (`0005_desk_merge`) already merged desk tables into `<works_dir>/kk.db` while tests/legacy workdirs may still open standalone `desk.db`, adding `comments_json` in both `packages/kk-store/src/migrations.ts` (`0006`) and `packages/kk-store/src/desk/migrations.ts` (`0007`) prevents schema drift between unified and legacy stores.
- **`commentItems` vs integer `comments`:** Keep `ImportedPostSchema.comments` as the non-negative integer count (backward-compatible with all existing fixtures and importers) and add `commentItems?: ImportedComment[]` for captured reader comment records persisted to `comments_json`.
- **Plan path security in `POST /api/desk/readback`:** Reject `..` traversal in relative plan paths and non-`http(s)` / loopback URLs in `endpoints` inside `DeskReadbackUpdateSchema` / `writeDeskReadback`.
- **Fetch artifact layout (`0557` contract):** Every `syncAllReadback` / `syncSingleReadback` execution creates `<works_dir>/kk-desk/readback-runs/<runId>/{run.json, step-timing.json, <platform>-<handle>.raw.json}` so Task `0557`'s Run Inspector discovers and displays every Bot Fetch run automatically.

### Design

**Approach:**
1. **Store Schema & Dual Migration (`packages/kk-store/src/`):**
   - `packages/kk-store/src/migrations.ts`: append `0006_desk_post_comments` (`ALTER TABLE desk_account_posts ADD COLUMN comments_json TEXT NOT NULL DEFAULT '[]';`).
   - `packages/kk-store/src/desk/migrations.ts`: append `0007_desk_post_comments` (same `ALTER TABLE`).
   - `packages/kk-store/src/desk/store.ts`: add `commentsJson?: string` to `DeskAccountPostInput` and `commentsJson: string` to `DeskAccountPostRow`; include `comments_json` in `upsertAccountPost` `INSERT ... ON CONFLICT(platform, external_id) DO UPDATE SET ...` and `listAccountPosts` `SELECT`.
   - `packages/kk-store/src/desk/migrate-db.ts`: preserve `comments_json` when migrating legacy `desk.db` rows into `kk.db` (defaulting to `'[]'` when absent on pre-0007 legacy DBs).
2. **Importer & Readback Config (`apps/cli/src/desk/importers/index.ts`, `apps/cli/src/desk/config.ts`):**
   - In `importers/index.ts`: add `ImportedCommentSchema = z.object({ id: z.string().min(1).optional(), author: z.string().max(120).optional(), text: z.string().min(1).max(2000), createdAt: z.string().max(40).optional(), likes: z.number().int().min(0).optional() }).strict()` and add optional `commentItems: z.array(ImportedCommentSchema).max(200).optional()` to `ImportedPostSchema` (leaving `comments: z.number().int().min(0).default(0)` untouched). Update `syncAccount()` to serialize `post.commentItems ?? []` into `commentsJson` on `store.upsertAccountPost()`.
   - In `config.ts`: add `writeDeskReadback(fs, configPath, sources)` validating via `ReadbackFileSchema`, rejecting `..` in relative plan paths, canonicalizing platform keys, and writing `<configDir>/desk/readback.json`.
3. **Batch Readback Runner & Board API (`apps/cli/src/desk/readback-sync.ts`, `apps/cli/src/commands/desk.ts`, `apps/cli/src/board/desk.ts`, `apps/cli/src/desk/schemas.ts`):**
   - `syncDeskReadback(opts)`:
     - Generates a `runId` (`readback-<timestamp>-<shortId>`), creates `<worksDir>/kk-desk/readback-runs/<runId>/`.
     - Resolves target accounts: single `(platform, handle)` or all connected accounts from `store.listAccounts()` when `all: true`.
     - For each account, runs `syncAccount(store, { importer, platform, handle })`, times the step, writes `<platform>-<handle>.raw.json` (sanitized summary/error), and appends to `step-timing.json`.
     - Writes `run.json` (`{ runId, category: 'fetch', workflow: 'desk-readback', status: anyFailed ? 'failed' : 'succeeded', startedAt, finishedAt, accounts: results }`).
     - Returns `{ runId, status, results, artifactDir }`.
   - CLI `kk desk insights sync` (`apps/cli/src/commands/desk.ts:675-726`): change `--platform` and `--handle` from `.requiredOption` to `.option`, add `--all`, and call `syncDeskReadback` when `--all` is set (or fail loud with exit 1 if neither `--all` nor `--platform` + `--handle` is supplied).
   - Board routes (`apps/cli/src/board/desk.ts`):
     - `GET /api/desk/readback` (read-only): returns `{ sources: DeskReadbackSources, bots: BotInventoryEntry[], accounts: DeskAccountRow[], recentRuns: DeskRunSummary[] }`.
     - `POST /api/desk/readback` (guarded `requireAction`, `DeskReadbackUpdateSchema`): validates `botProfiles`, `plans`, `endpoints`, and optional `probeOnly?: boolean` + `platform?: string`; when `probeOnly: true`, runs `botReadbackImporter.probe(platform)` against the candidate config without mutating disk; otherwise calls `writeDeskReadback` and returns `{ saved: true, sources, probe }`.
     - `POST /api/desk/insights/sync` (guarded `requireAction`, `DeskInsightsSyncSchema`: `{ all?: boolean, platform?: string, handle?: string }`): invokes `syncDeskReadback` and returns `{ runId, status, results }`.
4. **Full-Width Schedule Calendar & Bot Feedback Collectors UI (`apps/board/src/desk/`):**
   - `schedule-view.ts` (kit-free) + `schedule-panel.tsx`:
     - Full 100%-width 5-week Month grid (`table.kk-desk-month` with 7 `th` columns) + Week Focus view toggle + Format filter chips (`All | Article | Image | Storyboard | Song | Podcast | Video`).
     - Tall multi-line event cards showing time, format badge, status badge, and click-to-open navigation (`studioTabForOutputType`).
     - Drag-and-drop & click-to-slot scheduling persisting `scheduledAt` via `client.updateItem()`; clear button removes `scheduledAt` on non-published items.
     - Horizontal 2-column `.kk-desk-rail` dock directly below the calendar (`Up Next` | `Unscheduled Ready`).
   - `collectors-view.ts` (kit-free) + `collectors-panel.tsx`:
     - Per-platform collector cards showing `kk bot` profile freshness, configured `plan` / `endpoint`, last sync status, `Configure` modal (editing `readback.json` + `Test Probe` button), `Sync Now`, and `Trace` link (`#tab=inspector&run=<runId>`).
     - Top-bar `Sync All Ready Bots` action (`client.syncInsights({ all: true })`).
     - `Captured Audience Feedback` list reading parsed `commentsJson` across synced posts, with one-click `New Idea` (`client.createItem` pre-filled with reader question + post ref) and `Learn Rule` (`client.upsertRule` drafting an inactive writing rule).
   - Wire `SchedulePanel`, `InsightsPanel`, `CollectorsPanel`, and `StylesPanel` cleanly inside `Schedule & Ops` sub-nav in `index.tsx` and expose new `DeskClient` methods (`readback()`, `updateReadback()`, `syncInsights()`).
5. **Docs & Final Gate:**
   - Document `GET/POST /api/desk/readback`, `POST /api/desk/insights/sync`, and `kk desk insights sync --all` in `docs/04_DESIGN.md` in the same commit.
   - Rebuild Board (`bun scripts/build-board.ts`) and pass full `bun run gate`.

**Rejected:**
- Hardcoding platform DOM selectors in core (violates ADR-069; site plans belong in `~/.config/kk/desk/readback.json`).
- Overloading `ImportedPostSchema.comments` from `number` to `array` (breaks existing numeric comment count consumers and tests).
- Migrating only `packages/kk-store/src/desk/migrations.ts` (would miss the unified `kk.db` store opened via `packages/kk-store/src/migrations.ts` after G869 `0005_desk_merge`).
- Keeping a narrow 8-column calendar beside a tall sidebar (truncates event titles and hides 5th week).

**Invariants:**
- Cumulative bot-readback posts/comments remain isolated from additive manual/CSV `desk_metrics` rows.
- No shell strings in process execution (`botReadbackImporter` argv-only via `ProcessExecutor`).
- 403 action-plane lock enforced on all POST routes (`POST /api/desk/readback`, `POST /api/desk/insights/sync`).
- `docs/04_DESIGN.md` updated in the same commit; `>= 90%` per-file line and function coverage.

### Plan

1. Add `comments_json TEXT NOT NULL DEFAULT '[]'` migration in BOTH `packages/kk-store/src/migrations.ts` (`0006_desk_post_comments`) and `packages/kk-store/src/desk/migrations.ts` (`0007_desk_post_comments`), update `packages/kk-store/src/desk/store.ts` + `migrate-db.ts`, and add store migration tests in `packages/kk-store/tests/`.
2. Extend `ImportedPostSchema` (`apps/cli/src/desk/importers/index.ts`) with optional `commentItems` (keeping integer `comments` intact), add `writeDeskReadback()` in `apps/cli/src/desk/config.ts`, and create `apps/cli/src/desk/readback-sync.ts` writing Run-Inspector-discoverable artifacts under `<worksDir>/kk-desk/readback-runs/<runId>/`.
3. Update `kk desk insights sync` (`apps/cli/src/commands/desk.ts`) to support `--all` and mount `GET/POST /api/desk/readback` + `POST /api/desk/insights/sync` in `apps/cli/src/board/desk.ts` with strict Zod schemas in `apps/cli/src/desk/schemas.ts`; add CLI/API tests in `apps/cli/tests/desk/readback-sync.test.ts`.
4. Extend `DeskClient` (`apps/board/src/desk/client.ts`) with `readback()`, `updateReadback()`, and `syncInsights()`.
5. Create kit-free `apps/board/src/desk/schedule-view.ts` and `apps/board/src/desk/collectors-view.ts` with unit tests (`>= 90%` per-file coverage).
6. Upgrade `apps/board/src/desk/schedule-panel.tsx` (full-width 5-week Month / Week Focus calendar preserving `table.kk-desk-month` + `.kk-desk-rail` horizontal 2-column dock) and build `apps/board/src/desk/collectors-panel.tsx` (collector cards, config modal + Test Probe, Sync Now / Sync All Ready Bots, Trace links, Captured Audience Feedback → New Idea / Learn Rule) wired alongside `insights-panel.tsx` & `styles-panel.tsx` in `index.tsx`.
7. Update `docs/04_DESIGN.md` in the same commit, run `bun scripts/build-board.ts`, `bun test apps/board/tests/installed-board.test.ts`, and full `bun run gate`.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Parent feature: `docs/features/G87_media-desk-v3-multi-format-desktop-run-trace-inspector-bot-feedback-loop.md`
- Depends on: `docs/tasks/0556_media-desk-v3-6-tab-shell-command-hub-needs-attention-strip-.md`, `docs/tasks/0557_run-trace-intermediate-artifact-inspector-api-and-debugging-.md`
- ADR: `docs/00_ADR.md` (ADR-069 Amendment, 2026-12-17)
- Architecture & UI design spec: `docs/design/kk-desk-v3-media-desktop.md` (§2.6, §2.7)
- Approved static prototype: `docs/design/prototypes/kk-desk/ops-schedule-insights-brand.html`
- Live store & readback seams: `packages/kk-store/src/migrations.ts:343`, `packages/kk-store/src/desk/migrations.ts:110`, `apps/cli/src/desk/config.ts:122-179`, `apps/cli/src/desk/importers/index.ts:26-51,160-248`, `apps/cli/src/commands/desk.ts:675-726`

### History
