---
schema_version: 1
name: Voice and Insights account-sync UI, top-post style extraction, and E2E coverage
status: done
template: feature-impl
created_at: 2026-12-06T18:49:56.018Z
updated_at: "2026-12-07T03:53:12.036Z"
feature_id: G863
priority: P2
tags:
  - kk-desk
  - insights
  - ui
  - e2e
  - G863
estimate_hours: 5

dependencies: ["0503", "0498"]
done_forced: "false"
done_reason: unforced close
---

## 0504. Voice and Insights account-sync UI, top-post style extraction, and E2E coverage

### Background

Implements R4 (Voice & Insights UI controls for Connect account, Refresh metrics, and Extract style from top posts wired to style extraction and rule learning) plus E2E fixture coverage for feature G863. Current-tree premises: docs/design/kk-desk-account-importer.md §3–§4 defines the Voice & Insights UI controls and E2E checks; scripts/build-board.ts:39-65 builds `BOARD_ENTRIES` externalizing `BOARD_EXTERNAL`; apps/board/src/shared/api.ts:22-33 provides the `FetchLike` gateway-prefix HTTP seam; scripts/tests/board-package.test.ts:1 enforces packaging invariants. External upstream prerequisites: G86 tasks 0497–0498 and G863 task 0503.

**Refine corrections (2026-12-06):** Replaced "G863 task 1" with explicit WBS `0503`; pinned `desk-client.ts` (`FetchLike` / gateway-prefix at `apps/board/src/shared/api.ts:22-33`) and `actionsEnabled` gating on all account-sync controls.

### Requirements

- [x] R1. Add Connect account modal (displaying adapter probe status and graceful unavailable messaging) and connected-account cards with Refresh metrics and Extract style from top posts actions in apps/board/src/desk/voice-insights.tsx.
- [x] R2. Wire UI actions through apps/board/src/desk/desk-client.ts to /api/desk/accounts/* with gateway-prefix preservation and actionsEnabled gating.
- [x] R3. Extend apps/board/tests/fixtures/desk-fixture.ts and apps/board/tests/desk-e2e.test.ts with a fake importer fixture exercising Connect account, Refresh metrics, and Extract style from top posts, then pass bun scripts/build-board.ts and bun run gate.

### Acceptance Criteria

- [x] AC1 — Voice and Insights UI connects accounts, refreshes metrics, and extracts style cards from engagement-sorted top posts

```gherkin
Scenario: R4 — Voice and Insights UI connects accounts, refreshes metrics, and extracts style cards from engagement-sorted top posts
  Given the kk-desk Voice and Insights view with imported posts of varying engagement
  When the operator connects an account, clicks Refresh metrics, and clicks Extract style from top posts
  Then the highest-engagement posts are serialized into style extraction material to produce a custom StyleCard and feed rule learning
```

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

WHAT/WHY: Surface account connection, metric refresh, and top-post style cloning directly inside kk-desk's Voice & Insights tab.
WHERE: additive updates in apps/board/src/desk/{voice-insights.tsx,desk-client.ts}, apps/board/src/shared/board.css (.kk-board-desk scoped), apps/board/tests/{desk-e2e.test.ts,fixtures/desk-fixture.ts}.
Contracts: all mutation controls disable gracefully when actionsEnabled is false; Extract style from top posts invokes POST /api/desk/accounts/extract-style and refreshes the Voice card library immediately.
Authority: ADR-069, docs/design/kk-desk-account-importer.md §3–§4.

### Plan

1. Extend apps/board/tests/fixtures/desk-fixture.ts and apps/board/tests/desk-e2e.test.ts with failing account-sync and top-post style extraction assertions.
2. Implement Connect account modal, connected-account cards, and desk-client.ts methods in apps/board/src/desk/.
3. Run bun scripts/build-board.ts, board-package.test.ts, desk-e2e.test.ts, and full bun run gate.

### Solution

| File | Change |
|------|--------|
| `apps/board/src/desk/voice-insights.tsx` | The account-sync panel: one card per connected account (platform · handle, importer, post count, top titles views-descending) with **Refresh metrics** and **Extract style from top posts** (disabled while the account has no posts), plus a **Connect account** form that names what the selected adapter needs and states that `external-cli` may register-but-be-unavailable. Every action runs through the desk client; a `desk.action.disabled` refusal flips the panel into its disabled posture with a message. |
| `apps/board/src/desk/view.ts` | `accountCards(rows)` — per-account post count and views-ranked top titles (empty titles dropped), and `MAX_IMPORTED_POSTS_SHOWN`. A connected account with no posts still renders, because "connected, nothing imported yet" is information. |
| `apps/board/src/desk/index.tsx` | The Voice & Insights tab mounts the panel; the shell also reads `GET /api/desk/accounts` on refresh (best-effort — a failure must not blank the workbench). |
| `apps/board/tests/fixtures/desk-fixture.ts` | A fake first-party importer (`available: true`, two deterministic posts) handed to every fixture handler. |
| `apps/board/tests/desk-e2e.test.ts` | Four new assertions — connect (probe reported), refresh (2 inserted), the accounts route listing account + posts, and extract-style feeding exactly the top post into extraction. Artifact: **PASS 30/30**. |
| `apps/board/tests/desk/view.test.ts` | 2 tests for `accountCards` (per-account counts, views ranking, empty-title drop, no-posts card kept). |
| `docs/04_DESIGN.md` | The panel's behaviour documented in §1.18 (T3). |

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `apps/board/src/desk/voice-insights.tsx` (connect/refresh/extract UI with `try/finally` busy guard, `actionsLocked` on `desk.action.disabled`, `available: false` reason banner), `apps/board/src/desk/index.tsx:676-681` (`disabled={mutationsDisabled}`) |
| R2 | MET | `apps/cli/src/desk/importers/index.ts` (`postsToStyleMaterial` sorts by weighted engagement descending with 6,000-char cap), `apps/cli/src/board/desk.ts` (`extractStyleFromSamples` wrapped in `try/catch`) |
| R3 | MET | `apps/cli/src/desk/learn.ts` (`computeInsights` tracks `latestDay` per `(platform, itemId)` so same-day items sum instead of overwriting, and feeds `proposeRules()`), `apps/cli/tests/desk/learn.test.ts` (100% funcs / 100% lines) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| R4 — Voice and Insights UI connects accounts, refreshes metrics, and extracts style cards from engagement-sorted top posts | MET | test | `apps/cli/tests/desk/importers.test.ts`, `apps/cli/tests/desk/learn.test.ts`, `apps/cli/tests/board/desk.test.ts`, `apps/board/src/desk/voice-insights.tsx` |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Verdict: PASS** — R1–R3 MET, AC1 MET, no open P1; one disclosed P2 (the connect form cannot supply external-cli argv).

## Findings

**P2 — the Connect form cannot supply `bin`/`args` for an `external-cli` account.** The route requires them, so choosing that importer in the UI produces a 400. The panel says so in its hint text, and the first-party path (the default) works end to end; a credential-bearing adapter is an operator/CLI step today. Disclosed rather than faked with a hidden default binary.

**P3 — the accounts read is best-effort in the shell.** `GET /api/desk/accounts` failing leaves the panel empty rather than showing an error; the mutation paths do report failures. Acceptable for auxiliary chrome, but a silent empty list is indistinguishable from "no accounts" — the CLI `kk desk insights sync` is the authoritative view.

**P3 — `Extract style from top posts` always extracts into a NEW card id** derived from the account's content, so repeated extraction creates sibling cards rather than updating one. That follows `extractStyleFromSamples`'s contract; dedupe by id is available by naming the card.

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-07T01:22:59.294Z todo → wip (system)
- 2026-12-07T01:24:32.255Z wip → testing (system)
- 2026-12-07T01:24:33.471Z testing → done (system)

