---
schema_version: 1
name: In-page browserFetch exec mode and scoped-clear/dialog guards
status: todo
template: feature-impl
created_at: 2026-11-30T08:14:00.866Z
updated_at: "2026-11-30T08:40:17.911Z"
feature_id: A24
priority: P2
tags:
  - kk-bot
  - publish-harness
  - ego-lite
estimate_hours: 5

dependencies: ["0465"]
---

## 0466. In-page browserFetch exec mode and scoped-clear/dialog guards

### Background

Feature A24 scenarios R3.1, R5.1, and R5.2. Absorbs proven resilience patterns from `vendors/ego-lite`: in-page `browserFetch` (`vendors/ego-lite/package/ego-browser/src/http.ts:30-47`), scoped per-origin/cookie state clearing (`vendors/ego-lite/skills/ego-browser/references/clearing-state.md:7-58`), and fail-fast `PageUnresponsiveError`/modal-dialog handling (`vendors/ego-lite/package/ego-browser/src/browser-runtime.ts:46-120`).

**Refine corrections (2026-11-30):**
- `execBot` (`packages/publish-harness/src/browser.ts:1616-1694`) returns `body: Buffer` and `headers: Array<{ name: string; value: string }>` -> verified in tree -> in `--browser-context` mode (`page.evaluate(() => fetch(...))`), binary payloads cannot cross the Playwright JSON boundary as `Buffer`, so the in-page evaluator must encode response `ArrayBuffer` as base64 (and accept request `data` as base64) and map `followRedirects: false` to `redirect: 'manual'`.
- `packages/publish-harness/src/index.ts:5-11` re-exports `session-state.ts` helpers explicitly -> verified in tree -> `clearScopedBrowserState` must be exported from `session-state.ts`, `index.ts`, and `browser.ts`.

### Requirements

- [ ] R3.1. Add `--browser-context` flag to `kk bot exec <bot> <url>` (`apps/cli/src/commands/bot.ts:277-286`) and `browserContext?: boolean` to `BotExecRequest` (`packages/publish-harness/src/browser.ts:1616-1629`) so `execBot` navigates to the target origin and executes `fetch()` inside `page.evaluate()`, preserving binary body fidelity, `followRedirects`, `timeoutMs`, URL redaction (`execFailureDetail`), and the exit-code contract.
- [ ] R5.1. Add `clearScopedBrowserState(context, scope)` in `packages/publish-harness/src/session-state.ts` (re-exported from `index.ts` and `browser.ts`) using CDP `Storage.clearDataForOrigin` and `Network.deleteCookies` so single-origin or single-cookie resets never wipe the entire profile.
- [ ] R5.2. Add `PageUnresponsiveError`, `PageDialogError`, and `withPageGuard()` in `packages/publish-harness/src/browser.ts` so hung renderers or modal `alert`/`confirm`/`prompt` dialogs fail fast with actionable diagnostics, and wire `withPageGuard()` into `execBot` (`browserContext: true`) and `refreshBot` (generic path from `0465`).
- [ ] R3.2. Update `docs/04_DESIGN.md` §1.12 in the same commit as the `kk bot exec --browser-context` flag (T3).
- [ ] R3.3. Out of scope / non-goals: do NOT replace default `kk bot exec` (`context.request`) behavior; do NOT expose profile-wide `Network.clearBrowserCookies` or `Network.clearBrowserCache`; do NOT add a new CLI verb for state clearing in this task (harness API only).

### Acceptance Criteria

- [ ] AC1 — Execute `kk bot exec` in-page via `browserFetch` mode
  - (req: R3.1, R3.2) Given a cached bot profile `"my-bot"` and a loopback HTTP test server reading cookies and origin `localStorage` (tested in `packages/publish-harness/tests/bot-session.test.ts` and `apps/cli/tests/bot-adapter.test.ts`), When `kk bot exec my-bot <url> --browser-context` runs, Then `execBot` navigates to the origin and executes `fetch()` inside `page.evaluate()`, returning exact status, headers, and decoded `Buffer` body with URL-redacted errors on failure.
- [ ] AC2 — Clear scoped origin or cookie state without wiping the whole profile
  - (req: R5.1) Given a browser context holding cookies/storage across multiple origins (tested in `packages/publish-harness/tests/session-state.test.ts` via fake CDP session + loopback test), When `clearScopedBrowserState(context, { origin })` or `{ cookie: { name, domain, path } }` runs, Then only `Storage.clearDataForOrigin` or `Network.deleteCookies` is sent and unrelated origins/cookies remain intact.
- [ ] AC3 — Fail fast on unresponsive pages and modal JavaScript dialogs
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

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Parent feature: [A24_bot-profile-refresh-and-ego-lite-resilience.md](../features/A24_bot-profile-refresh-and-ego-lite-resilience.md)
- Design satellite: [kk-bot-refresh-and-resilience.md](../design/kk-bot-refresh-and-resilience.md)
- Prerequisite task: [0465_bot-profile-refresh-and-open-session-persistence.md](0465_bot-profile-refresh-and-open-session-persistence.md)
- Reference implementations in `vendors/ego-lite`: `package/ego-browser/src/http.ts:30-47`, `skills/ego-browser/references/clearing-state.md:7-58`, `package/ego-browser/src/browser-runtime.ts:46-120`
- Concurrency check (2026-11-30): single worktree (`main` at `3f10e824`), zero `wip` tasks.

### History

- 2026-11-30T08:34:19.216Z feature_id Q → A24 (system)

