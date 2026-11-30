---
schema_version: 1
id: "A24"
name: "Bot Profile Refresh and Ego-Lite Resilience"
status: verifying
priority: P2
tags: []
created_at: "2026-11-30T08:11:41.734Z"
updated_at: "2026-11-30T17:07:32.022Z"
---

# A24: Bot Profile Refresh and Ego-Lite Resilience

## Goal

Keep cached `kk bot` Chromium profiles alive and verifiable across headless/scheduled runs by introducing `kk bot refresh` and persisting session updates on clean `kk bot open` exit, while absorbing `ego-lite`'s high-leverage resilience patterns (`browserFetch` in-page HTTP mode, scoped per-origin/cookie state clearing, and fail-fast `PageUnresponsiveError`/modal-dialog handling) into `@gobing-ai/publish-harness`.

## Scope

### In Scope
- `kk bot refresh <bot> [--headed] [--timeout <ms>]`: acquire profile lease, trigger sliding-session/cookie/token refresh at `defaultUrl`, verify auth via bound adapter `check` or generic non-login-wall heuristics, atomically re-persist `storage-state.json` and update `bot.json` (`lastRefreshedAt`/`expiresAt`), respect channel automation guards (e.g., XHS 2 h cap), and fail cleanly on expired sessions with `kk bot login` guidance.
- `kk bot open <bot>`: re-persist updated `storage-state.json` and `bot.json` session facts upon clean browser closure when session state changed or refreshed.
- `kk bot exec` in-page `browserFetch` mode (`page.evaluate(() => fetch(...))` in the live page origin) alongside existing Node-side `context.request`.
- Scoped per-origin / per-cookie state clearing (`Storage.clearDataForOrigin` / `Network.deleteCookies` equivalents) and fail-fast `PageUnresponsiveError` + modal JS dialog handling in `packages/publish-harness/src/browser.ts`.
- CLI surface docs (`docs/04_DESIGN.md`) and ADR-038 update in the same commit as surface changes.

### Out of Scope
- Structured page snapshot + element ref map + OOPIF iframe support for `kk bot plan`/`replay` (filed as follow-up feature `S`).
- Per-domain learned site context (notes + tool schemas) for `kk bot` (filed as follow-up feature `T`).
- Turning `kk bot` into a long-running desktop browser daemon or bypassing site CAPTCHAs/automation rate guards.

## Acceptance Criteria

- [ ] R1.1: Refresh a valid bot profile and persist updated session state
- [ ] R1.2: Fail cleanly when a bot session is expired or blocked by a channel rate guard
- [ ] R2.1: Persist refreshed session state on clean `kk bot open` close
- [ ] R3.1: Execute `kk bot exec` in-page via `browserFetch` mode
- [ ] R5.1: Clear scoped origin or cookie state without wiping the whole profile
- [ ] R5.2: Fail fast on unresponsive pages and modal JavaScript dialogs

```gherkin
Feature: Bot Profile Refresh and Ego-Lite Resilience

  Scenario: R1.1: Refresh a valid bot profile and persist updated session state
    # covers: I1
    Given a cached bot profile "my-bot" with a valid saved defaultUrl and an active authenticated session
    When the operator runs `kk bot refresh my-bot`
    Then the harness acquires the exclusive profile lease and launches Chromium against `defaultUrl`
    And it verifies authentication via the bound adapter check or generic non-login-wall heuristics
    And it atomically re-persists `storage-state.json` (when applicable) and updates `bot.json` with `lastRefreshedAt` and `expiresAt`
    And the command exits 0 without leaving a stale lease behind

  Scenario: R1.2: Fail cleanly when a bot session is expired or blocked by a channel rate guard
    # covers: I1
    Given a cached bot profile whose server session has expired or whose channel adapter has an active automation rate guard
    When the operator runs `kk bot refresh <bot>`
    Then the harness does not overwrite `bot.json` or `storage-state.json` with unauthenticated state
    And for an active rate guard it refuses without consuming the channel automation budget
    And for an expired session it exits 1 with `kk bot login <url> --save <bot>` guidance

  Scenario: R2.1: Persist refreshed session state on clean `kk bot open` close
    # covers: I2
    Given a cached bot profile "my-bot" opened with `kk bot open my-bot`
    When the operator interacts with the page and closes the browser window cleanly
    Then if session state is present or updated, the harness atomically updates `storage-state.json` and `bot.json` session facts before releasing the lease

  Scenario: R3.1: Execute `kk bot exec` in-page via `browserFetch` mode
    # covers: I3
    Given a cached bot profile "my-bot" and a target URL requiring in-page `localStorage` or browser fetch context
    When the operator runs `kk bot exec my-bot <url> --browser-context`
    Then the harness navigates to the origin and executes `fetch()` inside `page.evaluate()`
    And it returns the response body and status with the same URL-redaction and exit-code contract as standard `exec`

  Scenario: R5.1: Clear scoped origin or cookie state without wiping the whole profile
    # covers: I5
    Given a bot profile holding cookies and storage across multiple domains
    When the harness invokes scoped state clearing for a specific origin or named cookie
    Then only that origin's storage or named cookie is removed
    And cookies and storage for unrelated domains in the same profile remain intact

  Scenario: R5.2: Fail fast on unresponsive pages and modal JavaScript dialogs
    # covers: I5
    Given a browser page whose renderer is unresponsive or blocked by a modal `alert`/`confirm`/`prompt` dialog
    When a harness page operation runs within its bounded timeout
    Then it fails fast with an actionable `PageUnresponsiveError` or dialog-aware error instead of hanging until the outer transport timeout
```

## Tasks

<!-- AUTO-GENERATED by spur feature refresh -->
| WBS | Task | Status |
| --- | ---- | ------ |
| 0465 | Bot profile refresh and open-session persistence | done |
| 0466 | In-page browserFetch exec mode and scoped-clear/dialog guards | done |
<!-- END AUTO-GENERATED -->

## Notes

## History

- 2026-11-30T08:34:19.216Z moved Q → A24 (system)
- 2026-11-30T16:30:30.307Z backlog → active (system)
- 2026-11-30T17:07:32.022Z active → verifying (system)

