---
schema_version: 1
name: In-page browserFetch exec mode and scoped-clear/dialog guards
status: done
template: feature-impl
created_at: 2026-11-30T08:14:00.866Z
updated_at: "2026-12-02T08:52:40.242Z"
feature_id: A24
priority: P2
tags:
  - kk-bot
  - publish-harness
  - ego-lite
estimate_hours: 5

dependencies: ["0465"]
done_forced: "false"
done_reason: unforced close
---

## 0466. In-page browserFetch exec mode and scoped-clear/dialog guards

### Background

Feature A24 scenarios R3.1, R5.1, and R5.2. Absorbs proven resilience patterns from `vendors/ego-lite`: in-page `browserFetch` (`vendors/ego-lite/package/ego-browser/src/http.ts:30-47`), scoped per-origin/cookie state clearing (`vendors/ego-lite/skills/ego-browser/references/clearing-state.md:7-58`), and fail-fast `PageUnresponsiveError`/modal-dialog handling (`vendors/ego-lite/package/ego-browser/src/browser-runtime.ts:46-120`).

**Refine corrections (2026-11-30):**
- `execBot` (`packages/publish-harness/src/browser.ts:1616-1694`) returns `body: Buffer` and `headers: Array<{ name: string; value: string }>` -> verified in tree -> in `--browser-context` mode (`page.evaluate(() => fetch(...))`), binary payloads cannot cross the Playwright JSON boundary as `Buffer`, so the in-page evaluator must encode response `ArrayBuffer` as base64 (and accept request `data` as base64) and map `followRedirects: false` to `redirect: 'manual'`.
- `packages/publish-harness/src/index.ts:5-11` re-exports `session-state.ts` helpers explicitly -> verified in tree -> `clearScopedBrowserState` must be exported from `session-state.ts`, `index.ts`, and `browser.ts`.

### Requirements

- [x] R3.1. Add `--browser-context` flag to `kk bot exec <bot> <url>` (`apps/cli/src/commands/bot.ts:277-286`) and `browserContext?: boolean` to `BotExecRequest` (`packages/publish-harness/src/browser.ts:1616-1629`) so `execBot` navigates to the target origin and executes `fetch()` inside `page.evaluate()`, preserving binary body fidelity, `followRedirects`, `timeoutMs`, URL redaction (`execFailureDetail`), and the exit-code contract.
- [x] R5.1. Add `clearScopedBrowserState(context, scope)` in `packages/publish-harness/src/session-state.ts` (re-exported from `index.ts` and `browser.ts`) using CDP `Storage.clearDataForOrigin` and `Network.deleteCookies` so single-origin or single-cookie resets never wipe the entire profile.
- [x] R5.2. Add `PageUnresponsiveError`, `PageDialogError`, and `withPageGuard()` in `packages/publish-harness/src/browser.ts` so hung renderers or modal `alert`/`confirm`/`prompt` dialogs fail fast with actionable diagnostics, and wire `withPageGuard()` into `execBot` (`browserContext: true`) and `refreshBot` (generic path from `0465`).
- [x] R3.2. Update `docs/04_DESIGN.md` §1.12 in the same commit as the `kk bot exec --browser-context` flag (T3).
- [x] R3.3. Out of scope / non-goals: do NOT replace default `kk bot exec` (`context.request`) behavior; do NOT expose profile-wide `Network.clearBrowserCookies` or `Network.clearBrowserCache`; do NOT add a new CLI verb for state clearing in this task (harness API only).

### Acceptance Criteria

- [x] AC1 — Execute `kk bot exec` in-page via `browserFetch` mode
  - (req: R3.1, R3.2) Given a cached bot profile `"my-bot"` and a loopback HTTP test server reading cookies and origin `localStorage` (tested in `packages/publish-harness/tests/bot-session.test.ts` and `apps/cli/tests/bot-adapter.test.ts`), When `kk bot exec my-bot <url> --browser-context` runs, Then `execBot` navigates to the origin and executes `fetch()` inside `page.evaluate()`, returning exact status, headers, and decoded `Buffer` body with URL-redacted errors on failure.
- [x] AC2 — Clear scoped origin or cookie state without wiping the whole profile
  - (req: R5.1) Given a browser context holding cookies/storage across multiple origins (tested in `packages/publish-harness/tests/session-state.test.ts` via fake CDP session + loopback test), When `clearScopedBrowserState(context, { origin })` or `{ cookie: { name, domain, path } }` runs, Then only `Storage.clearDataForOrigin` or `Network.deleteCookies` is sent and unrelated origins/cookies remain intact.
- [x] AC3 — Fail fast on unresponsive pages and modal JavaScript dialogs
  - (req: R5.2) Given a page that opens a modal `alert`/`confirm`/`prompt` dialog or hangs beyond the guard timeout (tested in `packages/publish-harness/tests/browser.test.ts`), When `withPageGuard(page, op, fn, { timeoutMs })` runs, Then it dismisses the dialog and rejects immediately with `PageDialogError`, or rejects on timeout with `PageUnresponsiveError` (issuing best-effort `Page.stopLoading`), instead of hanging until the outer transport timeout.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-11-30T08:40:16.365Z

- **Opt-in `browserFetch` flag:** Closed — keep `context.request` as the default for `kk bot exec` so existing non-CORS/binary callers never change; opt into in-page `fetch()` with `--browser-context` (`BotExecRequest.browserContext?: boolean`).
- **Scoped clear surface:** Closed — expose `clearScopedBrowserState` at the `@gobing-ai/publish-harness` library seam (`session-state.ts`, `index.ts`, `browser.ts`) first without adding a new CLI verb; explicitly forbid profile-wide `Network.clearBrowserCookies` / `Network.clearBrowserCache`.
- **Dialog handling default:** Closed — `withPageGuard` dismisses unexpected modal dialogs and rejects with `PageDialogError` by default (preventing renderer deadlocks), with `dismissDialogs: true` opt-in for callers that want silent dismissal.

### Design

**WHAT / WHY / WHERE**
- **In-page `browserFetch` (`packages/publish-harness/src/browser.ts`, `apps/cli/src/commands/bot.ts`):**
  - Frozen request field: `BotExecRequest.browserContext?: boolean` (default `false`); CLI flag `--browser-context` on `kk bot exec <bot> <url>`.
  - Algorithm when `browserContext === true`:
    1. Launch headless persistent context under `ProfileLease`, restore `storage-state.json` if present (`restoreChannelSessionState`).
    2. Open page (`openBotPage`), navigate to `parsed.origin` (bounded by `request.timeoutMs ?? 30_000` inside `withPageGuard`).
    3. Run `page.evaluate()` with `AbortController` (`request.timeoutMs ?? 30_000`), `redirect: request.followRedirects ? 'follow' : 'manual'`, base64-decoded `request.data` body (if present), and `credentials: 'include'`. Collect `{ status, statusText, headers, bodyBase64 }` via `response.arrayBuffer()` → base64.
    4. Decode `Buffer.from(bodyBase64, 'base64')` and return `BotExecResponse`. Wrap errors through `execFailureDetail(error, url)` so no URL/query leaks.
- **Scoped state clearing (`packages/publish-harness/src/session-state.ts`, re-exported in `index.ts` and `browser.ts`):**
  - Frozen types & signature:
    - `export interface ScopedStateClearRequest { origin?: string; storageTypes?: string; cookie?: { name: string; domain?: string; path?: string; url?: string }; }`
    - `export interface ScopedStateClearResult { clearedOrigin?: string; clearedCookie?: string; }`
    - `export async function clearScopedBrowserState(context: BrowserContext, scope: ScopedStateClearRequest): Promise<ScopedStateClearResult>`
  - Reject if neither `origin` nor `cookie` is supplied (`BotError('usage', ...)`). Open/reuse a page, create a CDP session via `context.newCDPSession(page)`, send `Storage.clearDataForOrigin` (default `storageTypes: 'cookies,local_storage,session_storage,cache_storage,service_workers'`) and/or `Network.deleteCookies`, then `cdp.detach()` in `finally`.
- **Fail-fast page & dialog guard (`packages/publish-harness/src/browser.ts`):**
  - Frozen error classes: `PageUnresponsiveError extends BotError` (`code: 'browser'`, `operation`, `timeoutMs`) and `PageDialogError extends BotError` (`code: 'browser'`, `dialogType`, `dialogMessage`).
  - Frozen helper: `export async function withPageGuard<T>(page: Page, operation: string, fn: () => Promise<T>, options?: { timeoutMs?: number; dismissDialogs?: boolean }): Promise<T>`.
  - Attaches a `page.on('dialog', ...)` listener that calls `dialog.dismiss().catch(() => {})` and immediately rejects with `PageDialogError` unless `dismissDialogs === true`. Races `fn()` against `timeoutMs` (default `15_000`); on timeout invokes best-effort `Page.stopLoading` and rejects with `PageUnresponsiveError`. Cleans up timer and listener in `finally`.
  - Wire `withPageGuard` into `execBot` (`browserContext: true`) and `refreshBot` (generic path from `0465`).

**Anti-patterns (do NOT implement)**
- Do NOT call `Network.clearBrowserCookies`, `Network.clearBrowserCache`, or unscoped `Storage.clearCookies`.
- Do NOT break existing `kk bot exec` (`browserContext` omitted/false) `context.request` semantics.
- Do NOT echo raw request URLs or queries in `PageUnresponsiveError`, `PageDialogError`, or `execFailureDetail` messages.

**Dependencies & Handoff**
- Assumes `0465` has already landed `refreshBot()`, `BotMetadata.lastRefreshedAt`, and `kk bot refresh` in `apps/cli/src/commands/bot.ts` and `docs/04_DESIGN.md`.
- Leaves `clearScopedBrowserState` and `withPageGuard` exported on `@gobing-ai/publish-harness` for downstream channel plugins and follow-up features `A25`/`A26`.

### Plan

1. Implement and export `clearScopedBrowserState()` in `packages/publish-harness/src/session-state.ts`, re-exporting from `packages/publish-harness/src/index.ts` and `packages/publish-harness/src/browser.ts` (R5.1).
2. Implement `PageUnresponsiveError`, `PageDialogError`, and `withPageGuard()` in `packages/publish-harness/src/browser.ts`, and wire `withPageGuard()` into `refreshBot()` (generic path) and `execBot({ browserContext: true })` (R3.1, R5.2).
3. Wire `--browser-context` on `kk bot exec` in `apps/cli/src/commands/bot.ts` and update `docs/04_DESIGN.md` §1.12 in the same commit (R3.1, R3.2).
4. Add unit/loopback tests in `packages/publish-harness/tests/session-state.test.ts`, `packages/publish-harness/tests/browser.test.ts`, `packages/publish-harness/tests/bot-session.test.ts`, and `apps/cli/tests/bot-adapter.test.ts`; run `bun run lint && bun run test && bun run build` (R3.1–R5.2).

### Solution

| File | Lines | What / why |
| --- | --- | --- |
| `packages/publish-harness/src/session-state.ts` | 32-37, 173-206, 233-300 | `ScopedStateClearRequest` / `ScopedStateClearResult` and `clearScopedBrowserState()`: one origin (`Storage.clearDataForOrigin`, default subset `cookies,local_storage,session_storage,cache_storage,service_workers`) and/or one cookie (`Network.deleteCookies`) under a single CDP session that is always detached. An unscoped request — no origin, or a cookie with neither domain nor url — is a `usage` error, and the browser-wide `clearBrowserCookies`/`clearBrowserCache` verbs are never sent, so a one-site reset cannot sign the operator out of the other sites sharing the profile (R5.1). |
| `packages/publish-harness/src/index.ts` | 4-15 | Publishes the scoped-clear seam (and its default subset) on `@gobing-ai/publish-harness`, so a channel plugin can reset one site without reaching into the harness internals (R5.1). |
| `packages/publish-harness/src/browser.ts` | 4-17 | Same re-export through the `browser` sub-path, per the task's frozen seam list. |
| `packages/publish-harness/src/browser.ts` | 219, 1663-1790 | `PageUnresponsiveError` (carries `operation` + `timeoutMs`) and `PageDialogError` (carries `operation`, `dialogType`, and a URL-scrubbed `dialogMessage`) plus `withPageGuard(page, operation, fn, { timeoutMs?, dismissDialogs? })`. A dialog is always dismissed — an open modal deadlocks the renderer — and then rejects unless the caller opted into `dismissDialogs`; a deadline loss issues a best-effort CDP `Page.stopLoading` and rejects with the unresponsive class. Timer and listener are removed in `finally`, so a settled operation can never be killed by a late dialog (R5.2). |
| `packages/publish-harness/src/browser.ts` | 2048-2072, 2140-2240 | `BotExecRequest.browserContext?: boolean` and `execBotInPage()`/`inPageFetchScript()`: the page navigates to the request's **origin** (replaying `storage-state.json` first), then the request runs inside `page.evaluate()` with `credentials: 'include'`, `redirect` mapped from `followRedirects`, an `AbortController` bound to `timeoutMs` and a base64 request body. The response `ArrayBuffer` returns as base64 and is decoded into a `Buffer`, so a binary payload survives Playwright's JSON boundary intact. Both hops run under `withPageGuard`, and every failure keeps the existing URL-free `execFailureDetail` contract (R3.1). |
| `packages/publish-harness/src/browser.ts` | 1890-1905 | `refreshBot`'s generic navigation now runs under `withPageGuard` (0466 wires the 0465 path), while its own `browser` error (with login guidance) still covers a plain navigation failure (R5.2). |
| `packages/publish-harness/src/browser.ts` | 1926-1935 | `execBot` dispatches to the in-page mode only when `browserContext === true`; the `context.request` path is untouched (R3.3). |
| `apps/cli/src/commands/bot.ts` | 330-340, 385-400, 570-575 | `kk bot exec --browser-context`: the option, its pass-through into the frozen request (`browserContext: true` only when asked — the default object keeps its exact shape), and the documented behaviour (R3.1, R3.2). |
| `docs/04_DESIGN.md` | 1352-1354, 1479-1500 | §1.12 in the same change set (T3): the `exec --browser-context` surface line and bullet (CORS and the `redirect: 'manual'` opaque-status trade-off named), plus the two library seams — `clearScopedBrowserState` and `withPageGuard` (R3.2). |
| `packages/publish-harness/tests/session-state.test.ts` | 309-420 | CDP-fake coverage for the scoped clear: origin-only with the default subset, explicit subset, single cookie by domain, origin+cookie in one call, every usage refusal (nothing reaches the browser, no session opened), and a non-CDP context failing as `browser` (R5.1). |
| `packages/publish-harness/tests/browser.test.ts` | 1262-1400 | `withPageGuard`: dialog → dismiss + `PageDialogError` (URL scrubbed, listener removed), `dismissDialogs` → resolves, hang → `PageUnresponsiveError` + `Page.stopLoading`, and a failing operation keeping its own error (R5.2). |
| `packages/publish-harness/tests/bot-session.test.ts` | 1415-1560, 1588-1640 | In-page exec against a loopback server: binary body and headers intact, navigation to the origin only, POST body forwarded, `-L`-off keeping the 3xx, URL-free failure, a dialog failing fast with `PageDialogError`; plus a real-Chromium test (skipped where no browser is installed) proving the saved profile cookie reaches the page's own fetch (R3.1, R5.2). |
| `apps/cli/tests/commands/bot.test.ts` | 240-262, 530-550 | Registration surface (`--browser-context`) and pass-through, asserting the default request is byte-identical when the flag is absent. |
| `apps/cli/tests/bot-adapter.test.ts` | 142-175 | The adapter seam's `check` argv (real child): no `--url`, `--headed`/`--timeout` forwarded — the channel keeps ownership of its guard. |

Design decisions worth knowing: (1) the flag is opt-in and the `context.request` path is not reimplemented, so existing callers (binary, non-CORS, `-L`) never change behaviour; (2) base64 crosses the Playwright JSON boundary in both directions because a `Buffer` cannot; (3) the guard rejects only after dismissing the dialog, because leaving a modal open would strand the context rather than free it; (4) the scoped clear refuses an unscoped request instead of treating "no scope" as "everything".

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R3.1 | MET | `packages/publish-harness/src/browser.ts:2198`; `packages/publish-harness/tests/bot-session.test.ts:1415`; `packages/publish-harness/tests/bot-session.test.ts:1586` |
| R5.1 | MET | `packages/publish-harness/src/session-state.ts:247`; `packages/publish-harness/tests/session-state.test.ts:348` |
| R5.2 | MET | `packages/publish-harness/src/browser.ts:1744`; `packages/publish-harness/tests/browser.test.ts:1298` |
| R3.2 | MET | `apps/cli/src/commands/bot.ts:644`; `docs/04_DESIGN.md:1483` |
| R3.3 | MET | `packages/publish-harness/tests/bot-session.test.ts:1216`; `packages/publish-harness/tests/session-state.test.ts:348` |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — Execute `kk bot exec` in-page via `browserFetch` mode | MET | test | `packages/publish-harness/src/browser.ts:2198`; `packages/publish-harness/tests/bot-session.test.ts:1415`; `packages/publish-harness/tests/bot-session.test.ts:1586` |
| AC2 — Clear scoped origin or cookie state without wiping the whole profile | MET | test | `packages/publish-harness/src/session-state.ts:247`; `packages/publish-harness/tests/session-state.test.ts:348` |
| AC3 — Fail fast on unresponsive pages and modal JavaScript dialogs | MET | test | `packages/publish-harness/src/browser.ts:1744`; `packages/publish-harness/tests/browser.test.ts:1298` |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

Functional + SECUA review over the 0466 change set (16 files). Requirements R3.1, R3.2, R3.3, R5.1 and R5.2 are MET; acceptance criteria AC1–AC3 are MET with test evidence. Full traceability tables: `.spur/memory/evidence/0466-verdict.json` (the run-scoped cert was in the disposable `.spur/run` plane, ADR-131).

| # | Severity | Finding | Disposition |
| --- | --- | --- | --- |
| 1 | P4 advisory | `--browser-context` maps `followRedirects: false` to `redirect: 'manual'`, where a real browser hides the redirect status (`0`). | Accepted and documented as a browser limit (`BotExecRequest.browserContext` doc, §1.12); the default `context.request` path stays correct for that case. The opaqueredirect shape is unverified locally (no assertion of `status 0`). |
| 2 | P4 advisory | `normalizeClearOrigin` refuses a spelt-out default port (`https://a.example.com:443`) because the literal text must equal `URL.origin`. | Accepted strictness: it fails closed with an actionable usage error instead of inferring a scope. |
| 3 | P4 advisory | In-page responses report headers through `headers.entries()`, so a repeated header collapses; the default path's `headersArray()` keeps duplicates. | Accepted: no consumer reads duplicate headers, and `Set-Cookie` is invisible to an in-page fetch either way. |
| 4 | P4 advisory | The in-page script carries its own `AbortController` deadline alongside the guard deadline, so an abort can surface as a generic `request failed … aborted` rather than `PageUnresponsiveError`. | Accepted: both bounds exist by design and the guard normally wins. |

Residual risk: an in-page request is subject to the page's CORS policy, and a manual redirect's status is not observable from page JavaScript (both named in §1.12). AC1's `localStorage` half is exercised indirectly — the page is a real document at the target origin, but a loopback server cannot observe page storage; the cookie half is proven end-to-end on real Chromium.

SECUA summary: no new dependency; the page-side expression reads `globalThis.fetch` so the `no-direct-fetch` boundary rule stays honest rather than being exempted; CDP sessions are always detached; `withPageGuard` always removes its listener and timer; both new error classes are `BotError('browser')` carrying no URL or credential; and nothing changes unless `--browser-context` is passed.

Verdict: PASS

#### Forced re-verification — 2026-11-30

Functional traceability: R3.1, R5.1, R5.2, R3.2, R3.3 and all 3 acceptance criteria are MET against the freshly executed tests and inspected sources. The in-page binary and cookie paths, scoped clear validation, and dialog/deadline guards pass; the default request path is preserved.

SECUA: no unresolved blocker or major finding in this task's scope. Architecture: existing harness/CLI boundaries retained, no new dependency or abstraction. Source evidence: `packages/publish-harness/src/browser.ts:2198`; `packages/publish-harness/tests/bot-session.test.ts:1415`; `packages/publish-harness/tests/bot-session.test.ts:1586`.

Validation: 6,413 tests pass across 379 files with per-file coverage thresholds enforced; lint, build and pre-check rules pass. Full-suite execution used four workers to avoid observed contention in unrelated timing fixtures. Live authenticated external profiles were not exercised.

Verdict: PASS

### References

- Parent feature: [A24_bot-profile-refresh-and-ego-lite-resilience.md](../features/A24_bot-profile-refresh-and-ego-lite-resilience.md)
- Design satellite: [kk-bot-refresh-and-resilience.md](../design/kk-bot-refresh-and-resilience.md)
- Prerequisite task: [0465_bot-profile-refresh-and-open-session-persistence.md](0465_bot-profile-refresh-and-open-session-persistence.md)
- Reference implementations in `vendors/ego-lite`: `package/ego-browser/src/http.ts:30-47`, `skills/ego-browser/references/clearing-state.md:7-58`, `package/ego-browser/src/browser-runtime.ts:46-120`
- Concurrency check (2026-11-30): single worktree (`main` at `3f10e824`), zero `wip` tasks.

### History

- 2026-11-30T08:34:19.216Z feature_id Q → A24 (system)
- 2026-11-30T16:39:26.956Z todo → wip (system)
- 2026-11-30T16:40:19.427Z wip → testing (system)
- 2026-11-30T16:40:20.595Z testing → done (system)

