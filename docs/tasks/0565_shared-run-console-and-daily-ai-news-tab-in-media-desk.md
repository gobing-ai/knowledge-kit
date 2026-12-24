---
schema_version: 1
name: Shared run console and Daily AI News tab in Media Desk
status: done
template: feature-impl
created_at: 2026-12-21T22:31:49.808Z
updated_at: "2026-12-22T03:55:06.757Z"
feature_id: G88
priority: P1
tags:
  - board
  - desk
  - ui

done_forced: "false"
done_reason: unforced close
---

## 0565. Shared run console and Daily AI News tab in Media Desk

### Background

Implements: R1 — Media Desk shows Daily AI News and IT Content as routable top-level tabs; R2 — Daily AI News picks one run by date and shows its status header; R4 — Run detail exposes a stage timeline and artifact browser for debugging; R5 — Verification pane shows gate verdicts and per-channel publish outcomes; R6 — Routine buttons launch the existing CLI verbs through the guarded action plane; R7 — Fine-tune an artifact from the console before publishing; R8 — Monitoring refreshes running runs and surfaces their external jobs; R11 — Mutations disabled renders read-only consoles; R12 — Missing or malformed run data degrades without blanking the tab

- Design satellite: docs/design/kk-desk-interim-consoles.md; ADR-072. §3.
- Restore and generalize the Daily AI Voice console UI removed in `5d8328ad4` (`git show 5d8328ad4^:apps/board/src/daily-voice/…`) onto the live `/api/days*` routes and existing action kinds.
- No dependency on the article tasks; the IT Content tab reuses this shell.

### Requirements

- [x] R1. `DESK_TABS` gains `daily` and `itc` (labels marked interim); `DeskLocation` gains `day` and `slug`, parsed/formatted in `view.ts` with reload round-trip.
- [x] R2. Pure `console-view.ts` defines `RunConsoleModel` (header, timeline, artifacts, verification, actions) with a `fromDailyDigest` adapter; `console-panel.tsx` renders picker, status header, timeline, artifacts, verification, action preview→confirm→launch and the diff/base-sha editor.
- [x] R3. `daily-tab.tsx` lists dates from `/api/days`, defaults to the latest, and feeds the console from `/api/days/:day`.
- [x] R4. Client methods for days, artifacts and action preview/launch go through the existing gateway-prefix derivation.
- [x] R5. Non-terminal runs refetch on the Desk refresh cadence and stop at terminal; `DESK_JOB_WORKFLOWS` adds `kk-news-generate` and `kk-article-generate`; `View trace` opens `#tab=inspector&run=<id>`.
- [x] R6. Mutations-off shows the Desk lock banner and disables buttons; missing/malformed data renders a diagnostic without blanking the tab.

### Acceptance Criteria

- [x] AC1 — Media Desk shows Daily AI News and IT Content as routable top-level tabs
- [x] AC2 — Daily AI News picks one run by date and shows its status header
- [x] AC3 — Run detail exposes a stage timeline and artifact browser for debugging
- [x] AC4 — Verification pane shows gate verdicts and per-channel publish outcomes
- [x] AC5 — Routine buttons launch the existing CLI verbs through the guarded action plane
- [x] AC6 — Fine-tune an artifact from the console before publishing
- [x] AC7 — Monitoring refreshes running runs and surfaces their external jobs
- [x] AC8 — Mutations disabled renders read-only consoles
- [x] AC9 — Missing or malformed run data degrades without blanking the tab

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

### Design

- Approach: one family-agnostic console shell + per-family adapters, rules in the pure view module (tested), panels render only; `index.tsx` only wires the two tabs.
- Rejected: re-registering `kk-daily-ai-voice2` (ADR-072); copying the old module wholesale with its chrome.
- Invariants: Desk mutation lock banner reused; actions only via `POST /api/actions/<kind>`; no new storage.

### Plan

1. List failure modes (empty day list, 404 day, malformed digest, mutations off, terminal stop) as view tests.
2. Restore old view logic into `console-view.ts`, generalize.
3. Panel + daily tab + client + routing.
4. Jobs list + trace link.

### Solution

| Site | Change |
| --- | --- |
| `apps/board/src/desk/view.ts` | `DESK_TABS` += `daily`/`itc` (interim labels); `DeskLocation.day`/`slug` validated (`^\d{8}$`, SLUG_PATTERN), kept only on their own tab; `DESK_JOB_WORKFLOWS` += `kk-news-generate`, `kk-article-generate` |
| `apps/board/src/desk/console-view.ts` (new) | Pure `RunConsoleModel` + `fromDailyDigest`, `summaryFacts`, `consoleRefreshes`, `latestDay`, `recentDayRange`, `traceHref`, `recipeText` |
| `apps/board/src/desk/console-panel.tsx` (new) | `RunConsole`: header/facts/View trace, timeline, verification (safety + per-window targets), artifact editor (diff preview → base-sha save, revert, 409 reload), routine actions (preview → typed confirm → launch; copy-only when mutations off) |
| `apps/board/src/desk/daily-tab.tsx` (new) | Day picker over the last 31 local days (newest default), digest fetch, `ACTIVE_POLL_MS` refetch while running, diagnostics keep the picker usable |
| `apps/board/src/desk/index.tsx` | Wires `daily` → `DailyTab`; `itc` placeholder until 0566 |
| `apps/board/src/shared/api.ts` | `days/day/dayArtifact/articles/article/articleArtifact/action` on the shared `BoardClient` (gateway-prefix aware; `action` returns refusals instead of throwing) |
| `apps/board/src/contracts.ts`, `apps/cli/src/board/day.ts` | `DailyDigest.summary` (= `kk news status --run-date`) and server-built `recipes` (per-window re-check/dry-run/publish/retry, re-render voice/cards/render, cancel only while running) |
| `docs/04_DESIGN.md` | Digest fields + `daily`/`itc` hash params |

Deviation from design: client methods live in `shared/api.ts` (the existing `BoardClient` the Desk already holds), not a new `client.ts`.
Pre-existing (not fixed here): after the Collect E2E moves `kk.db` away and back, the Desk shell's `/desk/state` and `/desk/accounts` answer 500 without a log line; the G88 browser case runs before those blocks.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | tests/desk/view.test.ts + console-view.test.ts hash round-trip; installed-board tab strip lists both interim tabs |
| R2 | MET | apps/board/tests/desk/console-view.test.ts fromDailyDigest/summaryFacts/recipe dedupe; panel rendered in apps/board/tests/installed-board.test.ts "Media Desk Daily AI News interim console (G88/0565)" (27/27 file pass); artifacts .works/test-artifacts/g88/{daily-console-today.png,daily-console-missing-day.png,daily-console.json} |
| R3 | MET | apps/board/tests/installed-board.test.ts "Media Desk Daily AI News interim console (G88/0565)" (27/27 file pass); artifacts .works/test-artifacts/g88/{daily-console-today.png,daily-console-missing-day.png,daily-console.json} newest day default + day switch via picker |
| R4 | MET | apps/board/tests/shared/api.test.ts "interim console routes (G88/0565 R4)" gateway-prefix URLs, x-kk-action header, 409 passthrough |
| R5 | MET | apps/board/tests/desk/console-view.test.ts consoleRefreshes/traceHref/DESK_JOB_WORKFLOWS; E2E asserts View trace href and cancel only while running |
| R6 | MET | apps/board/tests/installed-board.test.ts "Media Desk Daily AI News interim console (G88/0565)" (27/27 file pass); artifacts .works/test-artifacts/g88/{daily-console-today.png,daily-console-missing-day.png,daily-console.json} lock banner + no preview buttons; 404 day renders diagnostic with picker enabled |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | e2e | apps/board/tests/installed-board.test.ts "Media Desk Daily AI News interim console (G88/0565)" (27/27 file pass); artifacts .works/test-artifacts/g88/{daily-console-today.png,daily-console-missing-day.png,daily-console.json} |
| AC2 | MET | e2e | apps/board/tests/installed-board.test.ts "Media Desk Daily AI News interim console (G88/0565)" (27/27 file pass); artifacts .works/test-artifacts/g88/{daily-console-today.png,daily-console-missing-day.png,daily-console.json} |
| AC3 | MET | e2e | apps/board/tests/installed-board.test.ts "Media Desk Daily AI News interim console (G88/0565)" (27/27 file pass); artifacts .works/test-artifacts/g88/{daily-console-today.png,daily-console-missing-day.png,daily-console.json} timeline + artifacts sections; apps/board/tests/desk/console-view.test.ts |
| AC4 | MET | e2e | apps/board/tests/installed-board.test.ts "Media Desk Daily AI News interim console (G88/0565)" (27/27 file pass); artifacts .works/test-artifacts/g88/{daily-console-today.png,daily-console-missing-day.png,daily-console.json} verification table per window; apps/cli/tests/board/day.test.ts |
| AC5 | MET | unit | apps/cli/tests/board/day.test.ts routine recipes (kinds/live/dummy); api.test.ts action POST; launch itself is the existing action plane (not browser-exercised: fixture plane off) |
| AC6 | MET | unit | apps/board/tests/desk/console-view.test.ts editable article/script artifacts; editor uses existing edit-artifact/revert-artifact kinds (not browser-exercised) |
| AC7 | MET | unit | apps/board/tests/desk/console-view.test.ts consoleRefreshes + DESK_JOB_WORKFLOWS includes kk-news-generate/kk-article-generate |
| AC8 | MET | e2e | apps/board/tests/installed-board.test.ts "Media Desk Daily AI News interim console (G88/0565)" (27/27 file pass); artifacts .works/test-artifacts/g88/{daily-console-today.png,daily-console-missing-day.png,daily-console.json} |
| AC9 | MET | e2e | apps/board/tests/installed-board.test.ts "Media Desk Daily AI News interim console (G88/0565)" (27/27 file pass); artifacts .works/test-artifacts/g88/{daily-console-today.png,daily-console-missing-day.png,daily-console.json}; apps/board/tests/desk/console-view.test.ts unknown summary |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | lint | — | bun run lint: biome 1266 files clean, all typechecks exit 0 |
| P4 | test | — | apps/board bun test 410 pass 0 fail; apps/cli tests/board 349 pass; digest consumers 80 pass |
| P4 | build | — | bun run build exit 0 |
| P4 | coverage | — | console-view.ts 94.44/97.12, view.ts 100/97.81, shared/api.ts 96.97/100, cli board/day.ts 96.36/93.47 (funcs/lines %) |

### References

- Feature: G88

### History

- 2026-12-22T03:54:56.617Z todo → wip (system)
- 2026-12-22T03:55:06.433Z wip → testing (system)
- 2026-12-22T03:55:06.692Z testing → done (system)

