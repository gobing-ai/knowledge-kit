---
schema_version: 1
name: Full-Width Editorial Schedule Calendar, kk bot Batch Feedback Collectors, and Brand Studio
status: done
template: feature-impl
created_at: 2026-12-17T20:08:27.613Z
updated_at: "2026-12-18T05:47:38.204Z"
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
done_forced: "false"
done_reason: unforced close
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

- [x] R1. Add additive `comments_json TEXT NOT NULL DEFAULT '[]'` migration on `desk_account_posts` in BOTH `packages/kk-store/src/migrations.ts` (`0006_desk_post_comments`) and `packages/kk-store/src/desk/migrations.ts` (`0007_desk_post_comments`), update `packages/kk-store/src/desk/store.ts` + `migrate-db.ts`, and extend `ImportedPostSchema` (`apps/cli/src/desk/importers/index.ts`) with optional `commentItems: ImportedComment[]` (keeping existing integer `comments` count intact).
- [x] R2. Add `writeDeskReadback` (`apps/cli/src/desk/config.ts`), implement `apps/cli/src/desk/readback-sync.ts`, update `kk desk insights sync` (`apps/cli/src/commands/desk.ts`) to support `--all` (making `--platform`/`--handle` optional when `--all` is passed), and mount `GET /api/desk/readback`, guarded `POST /api/desk/readback` (with `probeOnly` Test Probe), and guarded `POST /api/desk/insights/sync` in `apps/cli/src/board/desk.ts` — running `botReadbackImporter` argv-only, writing debuggable fetch artifacts (`run.json`, `step-timing.json`, `<platform>-<handle>.raw.json`) under `<works_dir>/kk-desk/readback-runs/<runId>/`, and deduplicating posts/comments/metrics without corrupting manual or CSV rows.
- [x] R3. Upgrade `apps/board/src/desk/schedule-panel.tsx` + kit-free `schedule-view.ts` (full 100%-width 5-week Month / Week Focus calendar preserving `table.kk-desk-month` + `.kk-desk-rail`, format filter chips, drag-and-drop & click-to-slot scheduling, horizontal 2-column Up Next / Unscheduled Ready dock) and build `apps/board/src/desk/collectors-panel.tsx` + kit-free `collectors-view.ts` (per-platform bot status, `readback.json` config modal + Test Probe, Sync Now / Sync All Ready Bots, Trace links to `#tab=inspector&run=<id>`, Captured Audience Feedback with one-click New Idea and Learn Rule promotion) alongside polished `insights-panel.tsx` and `styles-panel.tsx` inside the `Schedule & Ops` sub-nav.
- [x] R4. Update `docs/04_DESIGN.md` in the same commit for `/api/desk/readback`, `/api/desk/insights/sync`, and `kk desk insights sync --all`, rebuild Board assets (`bun scripts/build-board.ts`), and pass `bun run gate` with `>= 90%` per-file line and function coverage.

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

#### Chunk 1 — # 0561 solution — chunk 1 (Plan step 1: desk_account_posts.comments_json, dual migration, importer commentItems)

| File | Lines | What / Why |
| --- | --- | --- |
| packages/kk-store/src/migrations.ts | 387-393 | Append `0006_desk_post_comments`: `ALTER TABLE desk_account_posts ADD COLUMN comments_json TEXT NOT NULL DEFAULT '[]'` on the unified kk.db chain (non-atomic so an already-present column is skipped). |
| packages/kk-store/src/desk/migrations.ts | 153-159 | Append `0007_desk_post_comments`: the same `ALTER TABLE` on the standalone desk.db chain so legacy and merged stores converge. |
| packages/kk-store/src/desk/store.ts | 163-173 | `DeskAccountPostRecord` gains `commentsJson: string`; new exported `DeskAccountPostInput` (same Omit + optional `commentsJson`). |
| packages/kk-store/src/desk/store.ts | 318-321 | `upsertAccountPosts` takes `readonly DeskAccountPostInput[]` so existing callers without `commentsJson` still compile. |
| packages/kk-store/src/desk/store.ts | 843-885 | UPDATE/INSERT carry `comments_json = ?` (default `'[]'` when absent); `listAccountPosts` projects `COALESCE(comments_json, '[]') AS commentsJson`. Integer `comments` column untouched. |
| packages/kk-store/src/desk/migrate-db.ts | 144-146 | WHY-only comment: shared-column copy preserves `comments_json` when the legacy file has it and falls to the column DEFAULT `'[]'` when it predates 0007 (no code change needed — the generic shared-column filter already does both). |
| apps/cli/src/desk/importers/index.ts | 25-39 | New `ImportedCommentSchema` (strict: id?, author ≤120, text 1..2000, createdAt?, likes?) + `ImportedComment` type. |
| apps/cli/src/desk/importers/index.ts | 64-67 | `ImportedPostSchema` gains optional `commentItems: ImportedComment[]` (max 200); `comments: number` stays as-is. |
| apps/cli/src/desk/importers/index.ts | 433 | `syncAccount` upserts `commentsJson: JSON.stringify(post.commentItems ?? [])` beside the numeric `comments`. |
| packages/kk-store/tests/kk-store.test.ts | 91-93 | Journal id list updated with `0006_desk_post_comments`. |
| packages/kk-store/tests/desk/store.test.ts | 24-29 | `appliedMigrations` expectation 5 → 6 (fresh open now journals `0006_desk_post_comments`). |
| packages/kk-store/tests/desk/store.test.ts | 386-454 | New `account post reader comments (0561 R1)`: default `'[]'` + upsert round-trip (numeric count intact); standalone desk.db upgrade through `0007_desk_post_comments` (applies 1, then idempotent 0). |
| packages/kk-store/tests/desk/migrate-db.test.ts | 121-134 | Helper `commentsJsonOf(dbPath)` reading the copied post's `comments_json`. |
| packages/kk-store/tests/desk/migrate-db.test.ts | 240-281 | New test: preserves `comments_json` from a post-0007 legacy file and defaults `'[]'` for a pre-0007 legacy file; asserts both migration ids exist. |
| apps/cli/tests/desk/importers.test.ts | 37-53 | `commentItems` validation (accepts entries, absent stays undefined, rejects empty text, unknown key, >200 entries). |
| apps/cli/tests/desk/importers.test.ts | 106-123 | `syncAccount` persists `commentItems` into `comments_json`, keeps `comments: 1`, defaults `'[]'` when absent. |
| docs/04_DESIGN.md | 2172-2177 | Document `0006_desk_post_comments` / `0007_desk_post_comments`, `comments_json`, `commentItems`, and migrate-db defaulting. |

## Types chunk 2 will call

- `KK_MIGRATIONS` latest id: `0006_desk_post_comments`; `DESK_MIGRATIONS` latest id: `0007_desk_post_comments`.
- `DeskAccountPostRecord.commentsJson: string` (returned by `store.listAccountPosts(accountId?)`).
- `store.upsertAccountPosts(accountId, posts: readonly DeskAccountPostInput[])` where `DeskAccountPostInput` = `Omit<DeskAccountPostRecord, 'id'|'accountId'|'createdAt'|'commentsJson'> & { commentsJson?: string }` (exported from `packages/kk-store/src/desk/store.ts`; not re-exported from `@gobing-ai/kk-store` index — index.ts was outside this chunk's edit boundary).
- `ImportedComment` / `ImportedCommentSchema` and `ImportedPost.commentItems?: ImportedComment[]` from `apps/cli/src/desk/importers/index.ts` (not re-exported from `apps/cli/src/desk/index.ts` — outside boundary).

#### Chunk 2 — # 0561 solution — chunk 2 (Plan steps 2-3: writeDeskReadback, batch readback runner, CLI --all, Board routes)

| File | Lines | What / Why |
| --- | --- | --- |
| apps/cli/src/desk/config.ts | 147-269 | New `resolveDeskReadback(configPath, sources)` and `writeDeskReadback(fs, configPath, sources)`: canonicalize platform keys, refuse `..` plan paths, non-`http(s)` endpoints, loopback endpoints and non-segment bot names (`kk.desk.config.invalid: readback.json …`), store relative plans verbatim, return the anchored projection; private helpers `safePlanPath`/`safeEndpointUrl`/`safeBotProfileName`/`canonicalReadbackMaps`/`anchorReadbackPlans`/`validatedReadbackPayload`. |
| apps/cli/src/desk/config.ts | 286-292 | `readDeskReadback` reuses `anchorReadbackPlans` + `canonicalReadbackMaps` (read path keeps its old lenient value policy; canonical keys + anchored plans unchanged). |
| apps/cli/src/desk/readback-sync.ts | 1-263 | New module: `syncDeskReadback(options)` writes `<worksDir>/kk-desk/readback-runs/<runId>/{run.json, step-timing.json, <platform>-<handle>.raw.json}`; `runId = readback-<YYYYMMDDTHHMMSSZ>-<shortId>`; single `(platform, handle)` or `all: true` (`store.listAccounts()`); per-account `syncAccount` via injectable `importer`; `status: 'failed'` when any account is unavailable/threw while the rest still sync; `run.json` carries `failedStep`/`error` for the 0557 Run Inspector. Exports `READBACK_WORKFLOW='desk-readback'`, `MAX_READBACK_REASON_CHARS=600`, `ReadbackSyncError`, `ReadbackAccountResult`, `ReadbackSyncResult`, `ReadbackSyncOptions`, `probeDeskReadback({importer, platform?})` for Test Probe. |
| apps/cli/src/desk/schemas.ts | 355-376 | New strict `DeskReadbackUpdateSchema` (`botProfiles?/plans?/endpoints?` maps, `probeOnly?`, `platform?`) and `DeskInsightsSyncSchema` (`all?`, `platform?`, `handle?`). |
| apps/cli/src/board/desk.ts | 18-26, 44, 77, 84 | Imports for the new config/schema/runner seams. |
| apps/cli/src/board/desk.ts | 218-220 | `RECENT_READBACK_RUNS = 10`. |
| apps/cli/src/board/desk.ts | 577-585 | `safeReadSources()` — reports a malformed `readback.json` as `configError` instead of a 500. |
| apps/cli/src/board/desk.ts | 640-655 | `GET /api/desk/readback` → `{ sources, bots, accounts, recentRuns, configError? }` (`recentRuns` = `listDeskRuns({category:'fetch', limit:10})`). |
| apps/cli/src/board/desk.ts | 1386-1437 | `POST /api/desk/readback` (guarded `writeAction`: `probeOnly` → `{saved:false, probe}`, else `writeDeskReadback` → `{saved:true, sources, probe}`; invalid candidate → 400 `desk.readback.invalid`) and `POST /api/desk/insights/sync` (guarded; runs `syncDeskReadback` with `accountImporter()`; `ReadbackSyncError` → 400 with its code, else 400 `desk.readback.sync_failed`). |
| apps/cli/src/commands/desk.ts | 6-17, 683-748 | `kk desk insights sync`: `--platform`/`--handle` become `.option`, new `--all`; fail loud (exit 1) on missing target, `--all` mixed with `--platform`/`--handle`, or `--all --importer external-cli`; calls `syncDeskReadback`; single-target JSON keeps the legacy `{platform, handle, available, inserted, ...}` shape plus `runId/status/artifactDir`, `--all` emits `{runId, status, results, artifactDir}`; removed now-unused `canonicalPlatformId`/`isCanonicalPlatformId`/`syncAccount` imports (canonicalization/refusal now lives in `readback-sync.ts`). |
| apps/cli/tests/desk/config.test.ts | 7, 84-136 | `writeDeskReadback` round-trip (canonical keys, relative plan on disk, anchored projection), `resolveDeskReadback`, and 8 refusal cases (traversal, blank plan, loopback localhost/127.0.0.1, ftp, non-URL, bad bot name, non-slug platform key) asserting nothing reaches disk. |
| apps/cli/tests/desk/readback-sync.test.ts | 1-270 (new) | 6 tests: single run artifacts + exact clock/runId + persisted post; `all: true` with one failing account (status failed, failedStep/error, raw error:true, exitCode 1, sibling still synced); unavailable probe + bounded reason + alias canonicalization; handle sanitize + zero-account empty run with default seams; target/platform refusals; `probeDeskReadback`. |
| apps/cli/tests/board/desk.test.ts | 8, 1775-1997 | New `Bot feedback collector routes (0561 R2)` describe: GET shape + malformed-file `configError`; action-plane 403 (disabled + missing X-KK-Action), cross-origin 403, unknown-key 400, loopback/traversal 400 `desk.readback.invalid`, bad platform 400; Test Probe never writes disk, unwired platform reason, save + probe + anchored sources + relative plan on disk; sync route single + `all` + GET recentRuns (`category:'fetch'`, `workflow:'desk-readback'`) + target refusal 400. |
| apps/cli/tests/commands/desk.test.ts | 9, 253-282 | New test: `kk desk insights sync` fails loud with no target / mixed `--all --platform` / `--all --importer external-cli`, and `--all` exits 0 with `{runId, status:'succeeded', results:[], artifactDir}` + `run.json` on disk. (Edited because DO5 names the commands test file; the existing single-sync JSON assertions required the preserved shape.) |
| docs/04_DESIGN.md | 2067, 2089-2108 | `kk desk insights sync` row updated for `--all`; new "Bot feedback collectors (0561 R2)" bullet documenting the three routes, `writeDeskReadback` validation, run directory layout and `run.json` fields. |

## Route / DTO shapes chunk 3 will call

- `GET /api/desk/readback` → 200
  ```ts
  {
    sources: DeskReadbackSources;            // resolved: canonical keys, anchored plans
    bots: BotInventoryEntry[];               // from listBots() / readBotInventory()
    accounts: DeskAccountRecord[];           // store.listAccounts()
    recentRuns: DeskRunSummary[];            // listDeskRuns({category:'fetch', limit:10})
    configError?: string;                    // present when readback.json is malformed
  }
  ```
- `POST /api/desk/readback` body `DeskReadbackUpdateSchema`:
  `{ botProfiles?: Record<string,string>, plans?: Record<string,string>, endpoints?: Record<string,string>, probeOnly?: boolean, platform?: string }`
  → `{ saved: true, sources: DeskReadbackSources, probe: { available: boolean; reason?: string } }`
  or probeOnly → `{ saved: false, probe: { available: boolean; reason?: string } }`
  or 400 `{ code: 'desk.readback.invalid', message }` / `{ code: 'desk.body.rejected', message }`.
- `POST /api/desk/insights/sync` body `DeskInsightsSyncSchema`: `{ all?: boolean, platform?: string, handle?: string }`
  → 200 `{ runId: string; status: 'succeeded' | 'failed'; results: ReadbackAccountResult[]; artifactDir: string }`
  (`ReadbackAccountResult = { platform, handle, importer, available, inserted, updated, posts, reason?, error?: true, step, artifact, startedAt, endedAt, durationMs }`)
  or 400 `{ code: 'kk.desk.readback.target' | 'kk.desk.platform.invalid' | 'desk.readback.sync_failed', message }`.
- Guard behaviour: both POST routes sit behind `desk.csrf.refused` (403 missing `X-KK-Action: 1`), `desk.action.disabled` (403 when `board.actions.enabled` false), `desk.origin.forbidden` (403 cross-origin) and `desk.body.rejected` (400 zod).
- CLI: `kk desk insights sync --all [--json]` → `{ runId, status, results, artifactDir }`; single `--platform <p> --handle <h>` → `{ runId, status, artifactDir, platform, handle, importer, available, inserted, updated, posts, reason?, error?, step, artifact, startedAt, endedAt, durationMs }`.

#### Chunk 3 — # 0561 solution — chunk 3 (Plan steps 4-5: DeskClient readback/sync + kit-free schedule-view.ts / collectors-view.ts)

| File | Lines | What / Why |
| --- | --- | --- |
| apps/board/src/desk/client.ts | 104-111 | `DeskClient` gains `readback()`, `updateReadback(payload)`, `syncInsights(payload)`; `accounts().posts` widened to `DeskAccountPostRow[]` (server already returns `commentsJson`). |
| apps/board/src/desk/client.ts | 441-550 | New DTO types mirroring the server: `DeskAccountPostRow`, `DeskReadbackSources`, `DeskBotProfileRow`, `DeskReadbackState`, `DeskReadbackUpdatePayload`, `DeskReadbackProbe`, `DeskReadbackUpdateResult` (`saved: true` carries `sources`, `saved: false` probe-only), `DeskReadbackAccountResult`, `DeskInsightsSyncPayload`, `DeskInsightsSyncResult`. |
| apps/board/src/desk/client.ts | 732-760 | Implementation: GET `/api/desk/readback` (throws `desk readback failed (<status>)`), POST `/api/desk/readback` and POST `/api/desk/insights/sync` via `readJson` + `x-kk-action: 1` (403 → `{ok:false,code,message}`). |
| apps/board/tests/desk/client.test.ts | 512-625 | Four tests: readback GET + non-ok throw; updateReadback POST header/body + refusal code; syncInsights POST + refusal; account posts keep `commentsJson` intact. |
| apps/board/src/desk/schedule-view.ts | 1-374 (new) | Kit-free schedule view model (imports only `./view` + type-free of kit). Exports: `SCHEDULE_MIN_WEEKS=5`, `SCHEDULE_VIEW_MODES`, `SCHEDULE_VIEW_LABELS`, `SCHEDULE_FORMAT_FILTERS` (All + six formats), `hasCalendarDay`, `eventDayKey`, `eventTimeLabel`, `scheduleEvent` → `ScheduleEvent` (title/`(untitled)`, day, `HH:MM` time, format/label, stage/label, published, draggable = !published, `tab` via `studioTabForOutputType`), `buildScheduleGrid(input)` → `ScheduleGrid` (≥5 Monday-first weeks, 4-week Feb padded / 6-week month kept, Week Focus single Monday–Sunday slice with `Week of Dec 14 – Dec 20, 2026` / cross-month / cross-year labels, format filter via `filterByOutputType`, per-day events sorted by instant then id, today + capture streak from all items), `buildScheduleQueues(items)` → `{upNext, unscheduledReady}` (`ScheduleQueueEntry[]`: slotted unpublished soonest-first; ready unslotted oldest-waiting-first; idea/drafting/review/published excluded), `slotPatch`, `scheduleSlotPayload`, `ScheduleCursor`, `cursorOf`, `shiftCursor`, `focusDayFor`. |
| apps/board/src/desk/collectors-view.ts | 1-397 (new) | Kit-free collectors view model (type-only `./client` import). Exports: `collectorCards(input)` → `{cards, readyCount, latestRun}` with `CollectorCard` (platform, bot, botState ready/expired/missing, mode plan/endpoint/none, source, status ready/expired/unconfigured, reason, sorted handles, `lastRun` Trace attributed by `failedStep` prefix `fetch:<platform>:`, `traceRunId`); `audienceFeedback(posts)` → `AudienceFeedbackEntry[]` (defensive `comments_json` parse, dedupe by id or platform:externalId:author:text, sorted likes desc → createdAt desc → key); `FEEDBACK_TITLE_MAX=80`, `FEEDBACK_RULE_MAX=240`, `newIdeaPayload(entry)` (`{op:'item.create', title, body}`), `learnRulePayload(entry)` (`{op:'rule.upsert', text, active:false}`); Configure modal helpers `collectorDraft(platform, sources)`, `validateCollectorDraft(draft, current)` → `{ok:true,payload}` full replacement maps or `{ok:false,errors[]}` (platform slug, bot-profile segment, plan `..`/empty, endpoint URL/http(s)/loopback), `probePayload(payload, platform)`. |
| apps/board/tests/desk/schedule-view.test.ts | 1-414 (new) | 15 tests: constants; event key/time/projection (scheduled, published, slot-wins, untitled, unscheduled null); Dec 2026 5-week grid + edges/today; Feb 2027 padded to 5 and Aug 2026 at 6; event placement + unscheduled excluded; format filter keeps streak; Week Focus internal/cross-month/cross-year + malformed `focusDay` fallback; queues ordering + published/draft exclusion + empty; slot patches + cursor shift across years + `focusDayFor`. |
| apps/board/tests/desk/collectors-view.test.ts | 1-410 (new) | 13 tests: ready plan card + trace attribution (ignores other platforms' failedStep) + `latestRun`; endpoint source, plan-over-endpoint precedence, expired/missing/unparseable expiry, unconfigured reasons, sorted platform order, readyCount; missing-profile expired + empty state; audience feedback flattening/ranking (likes tie → createdAt → key, untitled, null URL/author, float/negative likes) and malformed `comments_json` tolerance; dedupe by id and by post+author+text (case-insensitive) with cross-post distinct; New Idea / Learn Rule payloads incl. truncation and multiline quoting; Configure draft seeding, merge keeping siblings, full error list (slug, bot profile, `..`, empty, non-URL, ftp, loopback localhost/127.0.0.1/[::1]); `probePayload`. |

## Exported signatures chunk 4 (JSX) will call

From `apps/board/src/desk/client.ts`:
```ts
client.readback(): Promise<DeskReadbackState>; // { sources, bots, accounts, recentRuns, configError? }
client.updateReadback(payload: DeskReadbackUpdatePayload): Promise<DeskMutation<DeskReadbackUpdateResult>>;
client.syncInsights(payload: DeskInsightsSyncPayload): Promise<DeskMutation<DeskInsightsSyncResult>>;
```
`DeskMutation<T> = { ok: true; body: T } | { ok: false; code: string; message: string }`.
`DeskReadbackUpdatePayload = { botProfiles?; plans?; endpoints?; probeOnly?; platform? }`;
`DeskReadbackUpdateResult = { saved: true; sources; probe } | { saved: false; probe }`;
`DeskReadbackProbe = { available: boolean; reason?: string }`;
`DeskInsightsSyncResult = { runId; status: 'succeeded'|'failed'; results: DeskReadbackAccountResult[]; artifactDir }`;
`DeskAccountPostRow` (accounts().posts) now includes `commentsJson: string`, `comments`, `externalId`, `url`, `platform`, `title`, `views`, `likes`, `shares`, `publishedAt`, `id`, `accountId`, `createdAt`, `body`.

From `apps/board/src/desk/schedule-view.ts`:
```ts
buildScheduleGrid({ year, month, items, view?: 'month'|'week', filter?: DeskOutputFilter, focusDay?: string, now?: number }): ScheduleGrid
// ScheduleGrid = { year, month, view, filter, label, weekdayLabels, weeks: ScheduleCell[][] }
// ScheduleCell = { key, day, inMonth, isToday, streak, events: ScheduleEvent[] }
// ScheduleEvent = { item, id, title, day, time, format, formatLabel, stage, stageLabel, published, draggable, tab: 'editorial'|'av' }
buildScheduleQueues(items): { upNext: ScheduleQueueEntry[]; unscheduledReady: ScheduleQueueEntry[] }
scheduleSlotPayload(id, dayKey | null): { op: 'item.update'; id; patch: { scheduledAt: string | null } } // feed to client.op
slotPatch(dayKey | null): { scheduledAt: string | null }
scheduleEvent(item): ScheduleEvent | null; eventDayKey(item); eventTimeLabel(item); hasCalendarDay(item)
cursorOf(ts?): ScheduleCursor; shiftCursor(cursor, delta): ScheduleCursor; focusDayFor(cursor, now?): string
SCHEDULE_VIEW_MODES, SCHEDULE_VIEW_LABELS, SCHEDULE_FORMAT_FILTERS, SCHEDULE_MIN_WEEKS
```

From `apps/board/src/desk/collectors-view.ts`:
```ts
collectorCards({ sources, bots, accounts, recentRuns, platforms?, now? }): CollectorOverview
// CollectorOverview = { cards: CollectorCard[]; readyCount: number; latestRun: CollectorTrace | null }
// CollectorCard = { platform, bot, botState, mode, source, status, reason?, handles: string[], lastRun: CollectorTrace | null, traceRunId: string | null }
audienceFeedback(posts: readonly FeedbackPostRow[]): AudienceFeedbackEntry[]
// FeedbackPostRow = { id?, platform, externalId, title, url?: string|null, commentsJson?: string|null } (DeskAccountPostRow satisfies it)
newIdeaPayload(entry): { op: 'item.create'; title; body }        // feed to client.op
learnRulePayload(entry): { op: 'rule.upsert'; text; active: false } // feed to client.op
collectorDraft(platform, sources): CollectorDraft                       // seed Configure modal
validateCollectorDraft(draft, current): { ok: true; payload } | { ok: false; errors: string[] }
probePayload(payload, platform): DeskReadbackUpdatePayload              // { ...payload, probeOnly: true, platform }
FEEDBACK_TITLE_MAX = 80; FEEDBACK_RULE_MAX = 240
```

## Notes for chunk 4

- Trace links: `client.runUrl(runId)` builds the Board run URL; the Collectors panel can build `#tab=inspector&run=<id>` via `formatDeskHash({ tab: 'inspector', runId })` and `client.runUrl(runId)` for the absolute link.
- The Collectors panel gets captured comments from `client.accounts()` (posts now carry `commentsJson`) and passes `posts` straight to `audienceFeedback`; a server-side change was not needed.
- `DeskRunSummary` has no per-account platform list, so a card's `lastRun` attributes a run through `failedStep` (`fetch:<platform>:<handle>`); `latestRun` is the newest fetch run overall for the header Trace link.

#### Chunk 4 — # 0561 solution — chunk 4 (Plan steps 6-7: Schedule & Ops UI, collectors panel, CSS, E2E contract, design doc)

| File | Lines | What / Why |
| --- | --- | --- |
| apps/board/src/desk/schedule-panel.tsx | 1-372 (rewritten) | Full-width Editorial Schedule anchored to the approved prototype: `Card.kk-desk-schedule-canvas` holding a 100%-width `table.kk-desk-month` (7 `th`, ≥5 Monday-first weeks via `buildScheduleGrid`), `Month (Full) \| Week Focus` fieldset (`Calendar zoom`), format chips `All \| Article \| Image \| Storyboard \| Song \| Podcast \| Video` (`Format filter`), Prev/Today/Next month cursor (`cursorOf`/`shiftCursor`/`focusDayFor`), pick banner, tall multi-line event cards (`article.kk-desk-event.is-<format>` with `HH:MM` time, format badge, stage badge, open button → `onOpen`, clear `×` only on non-published items when mutable), drop targets on in-month cells + per-cell `set` button, legend footer, and the horizontal dock `aside.kk-desk-rail` with two cards: **Up Next Queue (n)** (`day · time`, format badge, pick button + Open) and **Unscheduled Ready (n)** (`Picked`/`Ready` badge, pick button + Open, `no-unscheduled` empty state). Scheduling persists through the shell's `onSchedule(id, day \| null)` → `client.op({op:'item.update', patch: schedulePatch(day)})`. |
| apps/board/src/desk/collectors-panel.tsx | 1-534 (new) | `CollectorsPanel({client, disabled, run})`: loads `client.readback()` + `client.accounts()` and renders `CollectorsPanel` header (`+ Connect Collector`, `↻ Sync All Ready Bots`), `collectorCards` grid (`Card.kk-desk-collector` with `data-testid="collector-card-<platform>"`: platform, status badge, `bot:` badge, `kk bot plan`/`kk bot exec`/`no source`, handles, source, reason, Sync/Re-probe, Configure, Trace link → `#tab=inspector&run=<id>`), `collectors-empty` / `feedback-empty` states, **Captured Audience Feedback** card (`audienceFeedback` grid `article.kk-desk-feedback-card`, `data-testid="feedback-<platform>-<externalId>"`, author/likes, `→ New Idea` → `client.op(newIdeaPayload)`, `→ Learn Rule` → `client.op(learnRulePayload)`, header Trace link to the newest run), and the Configure `Modal` (platform, bot profile, source mode plan/endpoint/none, source, validation errors list `role="alert"`, probe verdict `role="status"`, `Test Probe` → `client.updateReadback(probePayload(...))`, `Save Collector` → `client.updateReadback(payload)`, `Cancel`). Every mutating control disabled by `props.disabled`/`busy`; all writes go through the shell's `run` seam so 403 maps to the lock banner. |
| apps/board/src/desk/collectors-view.ts | 268-278 (type-only edit) | `NewIdeaPayload` / `LearnRulePayload` switched from `interface` to `type` aliases so the payloads are assignable to `client.op(Record<string, unknown>)`. |
| apps/board/src/desk/delegated-tabs.tsx | 12-18, 59-60 | Removed the dead `CollectorsNotice` placeholder and its doc mention (0561 R3 replaces it). |
| apps/board/src/desk/index.tsx | 14-16, 434 | Imports `CollectorsPanel` (drops `CollectorsNotice`); mounts `<CollectorsPanel client={client} disabled={mutationsDisabled} run={run} />` on the ops `collectors` sub-tab; `SchedulePanel` keeps `items={visible}` (existing G868 contract: search + format filter narrow the calendar too). Insights and Brand & Styles panels untouched — their seams already match. |
| apps/board/src/shared/board.css | 1703-2249 | Scoped `.kk-board-desk` rules only, `--color-spur-*` tokens, zero hex: full-width `.kk-desk-schedule` grid (single column), canvas, calendar head/title, month table (`min-width: 42rem`, left-aligned `th`), taller day cells (`min-height: 7.5rem`; `20rem` in `.is-week-focus`), drop-target state, `set` button, event cards (`is-published` success accent), clear button, pick banner, legend dots, horizontal `.kk-desk-rail` dock (1 col, 2 cols ≥ 60rem), dock items/meta/row/open/link, collectors section/grid/card (`is-expired` error border)/head/meta/source/reason/actions/buttons, `.kk-desk-trace-link`, feedback head/grid/card/meta/text/actions/author, `.kk-desk-modal-backdrop`/`.kk-desk-modal`/head/actions (also gives the existing Insights modals their intended overlay), collector form/errors/probe. Removed the obsolete `.kk-desk-pill*` rules. |
| apps/board/tests/installed-board.test.ts | 1370-1384 | Updated the Schedule comment (calendar above the dock) and added the Collectors sub-tab assertion in the same Media Desk test: `.kk-desk-collectors` present, `[data-testid="collectors-empty"]` and `[data-testid="feedback-empty"]` shown (no `readback.json` in the throwaway config; read-only under the action lock). Existing `table.kk-desk-month` (1), `th` (7), `.kk-desk-rail` (1), ops tab labels, Insights KPIs/chart and Brand extract assertions unchanged. |
| docs/04_DESIGN.md | 2089-2108, 2216-2243 | Readback/sync routes and `kk desk insights sync --all` were documented in chunk 2; this chunk adds the **Schedule & Ops — full-width calendar and bot feedback collectors (G87 R6/R7, task 0561)** bullet (calendar/zoom/filters/events/dock/scheduling patch, `schedule-view.ts` helpers, `collectors-panel.tsx` + `collectors-view.ts`, Configure/Test Probe/Sync/Sync All/Trace, audience feedback + promotion payloads, action-plane lock, Insights/Brand unchanged, CSS token rule aligned with the header of `board.css`). |

## Labels / test ids introduced

- `data-testid="collector-card-<platform>"` (each collector card)
- `data-testid="feedback-<platform>-<postExternalId>"` (each captured-feedback card)
- `data-testid="collectors-empty"`, `data-testid="feedback-empty"` (empty states)
- `data-testid="no-unscheduled"` (existing, kept on the Unscheduled Ready empty state)
- `aria-label` / legend text: `Calendar zoom`, `Format filter`, `Schedule the picked item on <YYYY-MM-DD>` (per-cell `set` button), `Clear the slot for <title>`, `Open <title>`, `Collector platform`, `Collector bot profile`, `Collector source mode`, `Collector source`
- Button labels: `Month (Full)`, `Week Focus`, `All`, `Article`, `Image`, `Storyboard`, `Song`, `Podcast`, `Video`, `← Prev`, `Today`, `Next →`, `→ New Idea`, `→ Learn Rule`, `+ Connect Collector`, `↻ Sync All Ready Bots`, `Sync` / `Re-probe`, `Configure`, `Trace →`, `Inspect Bot Fetch Traces →`, `Test Probe`, `Save Collector`, `Cancel`

## Validation

- `bun scripts/build-board.ts`: emitted 18 assets (desk `index.js`/`index.css` in both `apps/board/dist` and `apps/cli/dist/board`).
- `bun test apps/board/tests/desk/ apps/board/tests/desk-e2e.test.ts`: **224 pass / 0 fail** across 9 files (two source-scan checks in `view.test.ts` initially failed because `index.tsx` passed `activeItems` and an event-card drag handler used `dragEvent.dataTransfer.setData`; both fixed in the panel/shell, tests untouched).
- `bun test apps/board/tests/installed-board.test.ts`: **26 pass / 0 fail** (61 s; packs + installs the CLI, drives real Chromium; includes the new Collectors sub-tab assertions).
- `(cd apps/board && bunx tsc --noEmit)`: exit 0.
- `bunx biome check` on the touched TSX/TS files: clean (4 pre-existing `noDescendingSpecificity` warnings in `board.css` at 2924/3006/3038/3225 are untouched lightbox/shot/av-table rules).
- `spur task gate 0561 light`: **PASS** (31 changed files, 9 checks).

## Deferred / notes

- No `bun run gate` (host owns the merged-tree gate per the chunk instruction).
- `insights-panel.tsx` and `styles-panel.tsx` were not modified; Insights' existing modals gain the previously missing `.kk-desk-modal*` CSS from this chunk.
- `apps/board/tests/desk/view.test.ts` was not modified: its source-scan assertions (calendar receives `visible`; every `onDragStart=` pairs with `event.dataTransfer.setData(`) are satisfied by the panel code.

#### Review remediation — review #1 returned PARTIAL; four P3 findings fixed (2026-12-18)

| # | Sev | Finding | Fix |
| --- | --- | --- | --- |
| 1 | P3 | Collector cards never showed last-sync status, and a succeeded Bot Fetch run was never attributed to a platform (attribution read only a failed `fetch:<platform>:` step) | `run.json` now records `platforms[]`; the Run Inspector fetch seed/summary carries `platforms` (`run-inspector.ts`, client `DeskRunSummary`); `traceForPlatform` attributes a run by `platforms` or failed step; the card renders `last run: <status>` beside Trace and the header shows the latest run status |
| 2 | P3 | AC2's per-platform "schedule cadence" had no storage or display surface | `readback.json` gains an optional `cadence` platform map (`ReadbackFileSchema`, `DeskReadbackSources`, canonical keys, ≤ 60 chars validated; `DeskReadbackUpdateSchema`, POST route and client payload carry it); `CollectorCard.cadence` renders `cadence: <value>` / `not set`; the Configure modal edits it through the draft/validation round-trip |
| 3 | P3 | `CollectorsPanel`'s five mutation handlers awaited `props.run` without `catch` under `void` calls — transport rejections unhandled and the `error` alert dead | every handler now wraps in `try { … } catch (cause) { setError(messageOf(cause)); }` (like the Insights panel), making the error banner live |
| 4 | P3 | A Configure save persisted anchored absolute plan paths (GET returns the anchored projection; write stored values verbatim), breaking portability | `writeDeskReadback` relativizes plan paths under the desk config dir before writing (`unanchorReadbackPlans`), so a round-trip from the anchored projection stores the portable relative path; other paths stay verbatim |

Verification: `tsc` cli + board + kk-store 0; biome clean; config 6 pass/0 fail, readback-sync 6/0, run-inspector 30/0, desk routes 47/0, board desk 225/0 (`collectors-view.ts` 100%/100%); `bun scripts/build-board.ts` 0; `installed-board.test.ts` E2E 26/0 (68 s); `spur task gate 0561 light` PASS (34 files, 9 checks). `docs/04_DESIGN.md` readback bullet updated for `cadence`, `platforms[]` and relative plan writes.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | bun scripts/test-changed.ts packages/kk-store tests/desk/migrate-db.test.ts tests/desk/store.test.ts tests/kk-store.test.ts tests/migrations.test.ts (PASS), bun scripts/test-changed.ts apps/cli tests/board/desk.test.ts tests/commands/desk-agent.test.ts tests/commands/desk.test.ts tests/desk/config.test.ts tests/desk/importers.test.ts tests/desk/readback-sync.test.ts tests/desk/run-inspector.test.ts tests/desk/schemas.test.ts (PASS) |
| R2 | MET | bun scripts/test-changed.ts apps/cli tests/board/desk.test.ts tests/commands/desk-agent.test.ts tests/commands/desk.test.ts tests/desk/config.test.ts tests/desk/importers.test.ts tests/desk/readback-sync.test.ts tests/desk/run-inspector.test.ts tests/desk/schemas.test.ts (PASS), bun scripts/test-changed.ts apps/board tests/desk/client.test.ts tests/desk/collectors-view.test.ts tests/desk/schedule-view.test.ts tests/installed-board.test.ts (PASS) |
| R3 | MET | apps/board/src/desk/collectors-view.ts:94, apps/board/src/desk/collectors-view.ts:160, apps/board/src/desk/collectors-panel.tsx:120, apps/board/src/desk/collectors-panel.tsx:98, apps/board/src/desk/collectors-panel.tsx:191, apps/board/src/desk/schedule-panel.tsx:139, apps/board/src/desk/schedule-panel.tsx:262, apps/board/src/desk/index.tsx:434 |
| R4 | MET | bun scripts/lint-changed.ts apps/board/src/desk/client.ts apps/board/src/desk/collectors-panel.tsx apps/board/src/desk/collectors-view.ts apps/board/src/desk/delegated-tabs.tsx apps/board/src/desk/index.tsx apps/board/src/desk/schedule-panel.tsx apps/board/src/desk/schedule-view.ts apps/board/src/shared/board.css apps/board/tests/desk/client.test.ts apps/board/tests/desk/collectors-view.test.ts apps/board/tests/desk/schedule-view.test.ts apps/board/tests/installed-board.test.ts apps/cli/src/board/desk.ts apps/cli/src/commands/desk.ts apps/cli/src/desk/config.ts apps/cli/src/desk/importers/index.ts apps/cli/src/desk/readback-sync.ts apps/cli/src/desk/run-inspector.ts apps/cli/src/desk/schemas.ts apps/cli/tests/board/desk.test.ts apps/cli/tests/commands/desk.test.ts apps/cli/tests/desk/config.test.ts apps/cli/tests/desk/importers.test.ts apps/cli/tests/desk/readback-sync.test.ts apps/cli/tests/desk/run-inspector.test.ts packages/kk-store/src/desk/migrate-db.ts packages/kk-store/src/desk/migrations.ts packages/kk-store/src/desk/store.ts packages/kk-store/src/migrations.ts packages/kk-store/tests/desk/migrate-db.test.ts packages/kk-store/tests/desk/store.test.ts packages/kk-store/tests/kk-store.test.ts (PASS), bun run test-pre-check (PASS), cd apps/board && bun run typecheck (PASS), cd apps/cli && bun run typecheck (PASS), cd packages/kk-store && bun run typecheck (PASS), cd plugins/generations/video-gen && bun run typecheck (PASS), bun scripts/test-changed.ts apps/board tests/desk/client.test.ts tests/desk/collectors-view.test.ts tests/desk/schedule-view.test.ts tests/installed-board.test.ts (PASS), bun scripts/test-changed.ts apps/cli tests/board/desk.test.ts tests/commands/desk-agent.test.ts tests/commands/desk.test.ts tests/desk/config.test.ts tests/desk/importers.test.ts tests/desk/readback-sync.test.ts tests/desk/run-inspector.test.ts tests/desk/schemas.test.ts (PASS), bun scripts/test-changed.ts packages/kk-store tests/desk/migrate-db.test.ts tests/desk/store.test.ts tests/kk-store.test.ts tests/migrations.test.ts (PASS) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | command | bun scripts/test-changed.ts apps/board tests/desk/client.test.ts tests/desk/collectors-view.test.ts tests/desk/schedule-view.test.ts tests/installed-board.test.ts (PASS), bun scripts/test-changed.ts apps/cli tests/board/desk.test.ts tests/commands/desk-agent.test.ts tests/commands/desk.test.ts tests/desk/config.test.ts tests/desk/importers.test.ts tests/desk/readback-sync.test.ts tests/desk/run-inspector.test.ts tests/desk/schemas.test.ts (PASS), cd apps/board && bun run typecheck (PASS), bun scripts/lint-changed.ts apps/board/src/desk/client.ts apps/board/src/desk/collectors-panel.tsx apps/board/src/desk/collectors-view.ts apps/board/src/desk/delegated-tabs.tsx apps/board/src/desk/index.tsx apps/board/src/desk/schedule-panel.tsx apps/board/src/desk/schedule-view.ts apps/board/src/shared/board.css apps/board/tests/desk/client.test.ts apps/board/tests/desk/collectors-view.test.ts apps/board/tests/desk/schedule-view.test.ts apps/board/tests/installed-board.test.ts apps/cli/src/board/desk.ts apps/cli/src/commands/desk.ts apps/cli/src/desk/config.ts apps/cli/src/desk/importers/index.ts apps/cli/src/desk/readback-sync.ts apps/cli/src/desk/run-inspector.ts apps/cli/src/desk/schemas.ts apps/cli/tests/board/desk.test.ts apps/cli/tests/commands/desk.test.ts apps/cli/tests/desk/config.test.ts apps/cli/tests/desk/importers.test.ts apps/cli/tests/desk/readback-sync.test.ts apps/cli/tests/desk/run-inspector.test.ts packages/kk-store/src/desk/migrate-db.ts packages/kk-store/src/desk/migrations.ts packages/kk-store/src/desk/store.ts packages/kk-store/src/migrations.ts packages/kk-store/tests/desk/migrate-db.test.ts packages/kk-store/tests/desk/store.test.ts packages/kk-store/tests/kk-store.test.ts (PASS) |
| AC2 | MET | command | bun scripts/test-changed.ts apps/cli tests/board/desk.test.ts tests/commands/desk-agent.test.ts tests/commands/desk.test.ts tests/desk/config.test.ts tests/desk/importers.test.ts tests/desk/readback-sync.test.ts tests/desk/run-inspector.test.ts tests/desk/schemas.test.ts (PASS), bun scripts/test-changed.ts apps/board tests/desk/client.test.ts tests/desk/collectors-view.test.ts tests/desk/schedule-view.test.ts tests/installed-board.test.ts (PASS), bun scripts/test-changed.ts packages/kk-store tests/desk/migrate-db.test.ts tests/desk/store.test.ts tests/kk-store.test.ts tests/migrations.test.ts (PASS) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

- Parent feature: `docs/features/G87_media-desk-v3-multi-format-desktop-run-trace-inspector-bot-feedback-loop.md`
- Depends on: `docs/tasks/0556_media-desk-v3-6-tab-shell-command-hub-needs-attention-strip-.md`, `docs/tasks/0557_run-trace-intermediate-artifact-inspector-api-and-debugging-.md`
- ADR: `docs/00_ADR.md` (ADR-069 Amendment, 2026-12-17)
- Architecture & UI design spec: `docs/design/kk-desk-v3-media-desktop.md` (§2.6, §2.7)
- Approved static prototype: `docs/design/prototypes/kk-desk/ops-schedule-insights-brand.html`
- Live store & readback seams: `packages/kk-store/src/migrations.ts:343`, `packages/kk-store/src/desk/migrations.ts:110`, `apps/cli/src/desk/config.ts:122-179`, `apps/cli/src/desk/importers/index.ts:26-51,160-248`, `apps/cli/src/commands/desk.ts:675-726`

### History

- 2026-12-18T05:32:51.299Z todo → wip (system)
- 2026-12-18T05:47:37.383Z wip → testing (system)
- 2026-12-18T05:47:38.194Z testing → done (system)

