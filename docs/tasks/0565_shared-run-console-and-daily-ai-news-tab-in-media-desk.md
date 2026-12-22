---
schema_version: 1
name: Shared run console and Daily AI News tab in Media Desk
status: todo
template: feature-impl
created_at: 2026-12-21T22:31:49.808Z
updated_at: "2026-12-21T22:31:50.015Z"
feature_id: G88
priority: P1
tags:
  - board
  - desk
  - ui

---

## 0565. Shared run console and Daily AI News tab in Media Desk

### Background

Implements: R1 — Media Desk shows Daily AI News and IT Content as routable top-level tabs; R2 — Daily AI News picks one run by date and shows its status header; R4 — Run detail exposes a stage timeline and artifact browser for debugging; R5 — Verification pane shows gate verdicts and per-channel publish outcomes; R6 — Routine buttons launch the existing CLI verbs through the guarded action plane; R7 — Fine-tune an artifact from the console before publishing; R8 — Monitoring refreshes running runs and surfaces their external jobs; R11 — Mutations disabled renders read-only consoles; R12 — Missing or malformed run data degrades without blanking the tab

- Design satellite: docs/design/kk-desk-interim-consoles.md; ADR-072. §3.
- Restore and generalize the Daily AI Voice console UI removed in `5d8328ad4` (`git show 5d8328ad4^:apps/board/src/daily-voice/…`) onto the live `/api/days*` routes and existing action kinds.
- No dependency on the article tasks; the IT Content tab reuses this shell.

### Requirements

- [ ] R1. `DESK_TABS` gains `daily` and `itc` (labels marked interim); `DeskLocation` gains `day` and `slug`, parsed/formatted in `view.ts` with reload round-trip.
- [ ] R2. Pure `console-view.ts` defines `RunConsoleModel` (header, timeline, artifacts, verification, actions) with a `fromDailyDigest` adapter; `console-panel.tsx` renders picker, status header, timeline, artifacts, verification, action preview→confirm→launch and the diff/base-sha editor.
- [ ] R3. `daily-tab.tsx` lists dates from `/api/days`, defaults to the latest, and feeds the console from `/api/days/:day`.
- [ ] R4. Client methods for days, artifacts and action preview/launch go through the existing gateway-prefix derivation.
- [ ] R5. Non-terminal runs refetch on the Desk refresh cadence and stop at terminal; `DESK_JOB_WORKFLOWS` adds `kk-news-generate` and `kk-article-generate`; `View trace` opens `#tab=inspector&run=<id>`.
- [ ] R6. Mutations-off shows the Desk lock banner and disables buttons; missing/malformed data renders a diagnostic without blanking the tab.

### Acceptance Criteria

- [ ] AC1 — Media Desk shows Daily AI News and IT Content as routable top-level tabs
- [ ] AC2 — Daily AI News picks one run by date and shows its status header
- [ ] AC3 — Run detail exposes a stage timeline and artifact browser for debugging
- [ ] AC4 — Verification pane shows gate verdicts and per-channel publish outcomes
- [ ] AC5 — Routine buttons launch the existing CLI verbs through the guarded action plane
- [ ] AC6 — Fine-tune an artifact from the console before publishing
- [ ] AC7 — Monitoring refreshes running runs and surfaces their external jobs
- [ ] AC8 — Mutations disabled renders read-only consoles
- [ ] AC9 — Missing or malformed run data degrades without blanking the tab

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

<!-- Change map — HOW/WHERE. A `file:line` table of every touched site, one sentence each; ≤8-line snippets only for non-obvious logic. NO full-function dumps. (Filled at `wip`/`testing`.) -->

### Testing

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

- Feature: G88

### History
