# Media Desk interim consoles: Daily AI News and IT Content (G88)

> **File status (2026-12-23).** Paths named below that are not in the tree:
> - deleted in `7c4b91c67`: `apps/cli/src/board/itc.ts`.

Status: planned · Feature: G88 · ADR: ADR-072 · Retirement: G881

## 1. Problem

The daily podcast (`kk-news-generate`, 04:30 every day) and IT articles (`kk-article-generate`) run
end to end from the CLI, but have no Board surface:

- The day-centric Daily AI Voice console (G83, `docs/design/daily-voice-ops-console.md`) lost its
  browser module in `5d8328ad4` (2026-12-20). Its backend survived: `GET /api/days`,
  `GET /api/days/:day`, `GET /api/days/:day/artifacts/:id` (`apps/cli/src/board/reader.ts`,
  `apps/cli/src/board/day.ts`) and the guarded `POST /api/actions/<kind>` plane
  (`apps/cli/src/board/action-plane.ts`, `actions.ts`).
- The IT Content module (`kk-itc`) and its projector `apps/cli/src/board/itc.ts` were retired in
  `7c4b91c67` (G861) in favour of Media Desk items, which do not yet operate article runs end to end.

Operators therefore fix, publish and verify both families by reading run folders by hand.

## 2. Decision summary

Two new top-level Media Desk tabs, `daily` and `itc`, each a **run picker + run detail** console:

| | Daily AI News (`#tab=daily&day=YYYYMMDD`) | IT Content (`#tab=itc&slug=<slug>`) |
| --- | --- | --- |
| Run key | `<works_dir>/kk-news-generate/<YYYYMMDD>/` | `<works_dir>/kk-article-generate/<slug>/` |
| List route | `GET /api/days?from&until` (live) | `GET /api/articles` (new) |
| Detail route | `GET /api/days/:day` → `DailyDigest` (live) | `GET /api/articles/:slug` → `ArticleRunDigest` (new) |
| Artifact route | `GET /api/days/:day/artifacts/:id` (live) | `GET /api/articles/:slug/artifacts/:id` (new) |
| Actions | existing kinds (`publish-window`, `publish-retry`, `rerender-step`, `generate-from-node`, `cancel-run`, `edit-artifact`, `revert-artifact`) + `news-publish-check` | new `article-*` kinds (§5) |

Both tabs project files the workflows already write; neither adds a table or a second state model
(ADR-072). All mutations go through the existing action plane; Desk's own `/api/desk/*` mutation
seam is not used, because these runs are not Desk items.

## 3. UI structure (`apps/board/src/desk/`)

One shared shell, two family adapters — the panes are identical, only the data source differs:

```
desk/
  console-view.ts        pure: RunConsoleModel (header, timeline, artifacts, verification, actions)
                         + adapters fromDailyDigest() / fromArticleDigest(); hash params; refresh policy
  console-panel.tsx      <RunConsole> — picker, StatusHeader, Timeline, Artifacts, Verification,
                         Actions (preview → confirm → launch), Editor (diff + base-sha save)
  daily-tab.tsx          date picker over /api/days; feeds RunConsole
  itc-tab.tsx            folder list over /api/articles; "New run from brief"; feeds RunConsole
```

- **Reuse:** the removed `apps/board/src/daily-voice/{day-view,detail-view,evidence}.ts` and its
  action/editor components (`git show 5d8328ad4^:apps/board/src/daily-voice/…`) are the starting
  point for `console-view.ts` / `console-panel.tsx`; restore, generalize the day type to
  `RunConsoleModel`, delete what only the old module chrome needed.
- **Routing:** `DESK_TABS` gains `'daily'` and `'itc'` (labels `Daily AI News · interim`,
  `IT Content · interim`); `DeskLocation` gains optional `day` and `slug`, parsed and formatted
  in `view.ts` like `runId` today.
- **Client:** `client.ts` gains `days()`, `day(day)`, `articles()`, `article(slug)`,
  `artifact(family, key, id)`, `previewAction(kind, params)`, `launchAction(kind, params, token,
  confirm, body?)` — all through the existing gateway-prefix derivation.
- **Monitoring (R8):** a selected run whose state is non-terminal refetches on the Desk refresh
  cadence (`shared/refresh.ts`) and stops at a terminal state. `DESK_JOB_WORKFLOWS` adds
  `kk-news-generate` and `kk-article-generate`, and the comment that excluded news is removed.
- **Trace (R4):** a run with a recorded Spur run id renders `View trace` →
  `#tab=inspector&run=<runId>`.

## 4. Read projections

- **Daily:** unchanged `projectDay()`; the tab consumes `DailyDigest` as the removed console did.
- **IT Content:** new `apps/cli/src/board/article.ts` exporting `listArticleRuns(ctx)` and
  `projectArticleRun(ctx, slug)`. It composes the same summary `kk article status` prints (factor
  the status builder out of `apps/cli/src/commands/content.ts` so CLI and route share one function —
  no shell-out), plus `step-timing.json` (timeline), stage directories (artifacts),
  `4-publish/check.<window>.json` / `outcome.<window>.json` / `receipts/*.json` (verification),
  `5-report/*.md` (report) and the recorded Spur run id. The retired `itc.ts` (`7c4b91c67^`) is the
  reference for receipt/outcome projection; reuse its tested functions rather than rewriting.
- **Shared rules:** every path is resolved with `safeRealPath` under the family root; `slug` matches
  `^[a-z0-9][a-z0-9-]{0,95}$`; artifact ids come from a per-family allowlist; previews are capped at
  `MAX_PREVIEW_BYTES`; public links render only after `http(s)` validation; anything unrecorded is
  `unavailable`, never inferred (R5, R12, R13).

## 5. Action kinds

`ActionKind` (`@gobing-ai/kk-board/contracts`) and `ACTION_KINDS` gain closed kinds; each resolves in
`resolveArgv` with the same validation helpers:

| Kind | argv | live |
| --- | --- | --- |
| `news-publish-check` | `kk news publish-check --work-dir <dayDir> --window <w>` (dayDir derived server-side from day) | no |
| `article-new` | `kk article new --slug <slug> --from <brief>` (brief: project-relative `.md`, safe segments, no `..`; the verb is idempotent on an existing `request.json`, so an existing slug answers `created:false` rather than a refusal) | no |
| `article-generate` | `kk article generate --slug <slug> --auto` (resume; dry-run `… --dry-run`) | no |
| `article-publish` | `kk article publish --slug <slug> --window <w> [--dummy]`; dry-run `… --dry-run` | yes unless `dummy` |
| `article-publish-retry` | `kk article publish --slug <slug> --window <w> --retry [--channels …]` | yes |
| `article-publish-check` | `kk article publish-check --work-dir <dir> --window <w>` (`workDir` param built server-side in the recipe; the resolver refuses one that is relative, not named for the slug, or not under `kk-article-generate`) | no |
| `article-edit` / `article-revert` | `kk article edit --slug <slug> --artifact <draft\|draft-ja\|draft-zh> --from-file - --base-sha <sha>` / `--revert` | no |

- Article kinds pass `--slug` where the verb accepts it; where it only takes `--work-dir`, `<dir>` is derived server-side from `slug` (`<works_dir>/kk-article-generate/<slug>`), never
  accepted from the client.
- `scopeOf` gains `slug`: lock `ops-console:article-<slug>`; a live article kind's typed confirm is
  the slug (the news rule is the day).
- `kk article edit` is a new verb: `registerContentEditCommand` stops returning early for
  `noun === 'article'` and maps artifact ids to `3-draft-draft-article{,.ja,.zh}.md`, reusing the
  base-sha conflict check and backup/revert machinery of `kk news edit`. Surface change → same
  commit updates `docs/04_DESIGN.md` (T3).

## 6. Extending Media Desk — the recipe (R10)

Every new Desk capability touches at most five places; the interim consoles are the worked example.

| # | Touch point | File | Test |
| --- | --- | --- | --- |
| 1 | Panel (rendering only) | `apps/board/src/desk/<name>-panel.tsx` or `<name>-tab.tsx` (shipped: `console-panel.tsx`, `daily-tab.tsx`, `itc-tab.tsx`) | browser E2E through the packed install (`apps/board/tests/installed-board.test.ts`, G88 cases) |
| 2 | Pure view (all rules) | `apps/board/src/desk/<name>-view.ts` (shipped: `console-view.ts`) | `apps/board/tests/desk/<name>-view.test.ts` (`console-view`, `itc-view`) |
| 3 | Client methods | `apps/board/src/desk/client.ts` for `/api/desk/*`; `apps/board/src/shared/api.ts` (`BoardClient`) for run-folder routes and actions | client URL/prefix test (`apps/board/tests/shared/api.test.ts`) |
| 4 | Reader route (read) | `apps/cli/src/board/desk.ts` for Desk items; `reader.ts` + a projector module for run-folder families | `apps/cli/tests/board/<name>.test.ts` against a fixture run dir |
| 5 | Action kind (mutation) | `apps/cli/src/board/actions.ts` (+ contracts `ActionKind`) for CLI-verb launches; `/api/desk/*` for Desk item mutations | argv + refusal tests in `apps/cli/tests/board/actions.test.ts` |

Rules: `index.tsx` only wires tabs and state; a tab id joins `DESK_TABS` with hash parsing in
`view.ts`; mutations never bypass the action plane or the Desk mutation seam; read routes import no
plugin runtime. Run-folder projections read the configured works root (`KK_WORKS_DIR` > `works_dir`,
the Spur entry passes it), never a cwd-relative `.works`.

## 7. Why inside kk-desk (not re-registered modules)

ADR-069 and G861 converged the Board onto one workbench; re-registering `kk-itc` /
`kk-daily-ai-voice2` would reintroduce two module shells, build entries and route ids to retire
again. Tabs keep one module, one client, one mutation lock banner, and make the later retirement
(G881) a tab deletion rather than a module cutover.

## 8. Test plan

- Projector + action tests against fixture run dirs (`.works/tmp/test-<name>` style), including
  traversal, malformed JSON and missing files.
- One browser E2E through Spur Board: open both tabs, pick a date and a folder, open each pane,
  preview (not launch) a publish action, confirm hash survives reload; artifact = screenshot set +
  JSON transcript under the test output dir.
- `bun run gate` green.

## 9. Out of scope

Desk item migration and tab retirement (G881); stale G82–G85 records (G89); workflow/YAML changes.
