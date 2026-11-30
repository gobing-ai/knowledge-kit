---
name: Bot profile refresh and ego-lite resilience
kind: design
status: superseded
feature_id: A24
created_at: 2026-11-30
updated_at: 2026-11-30
---

# Bot profile refresh and ego-lite resilience

> **Superseded (2026-11-30) — do not implement from this file.** This is the pre-implementation draft;
> the shipped surface is `docs/04_DESIGN.md` §1.12 (`refresh`/`open` bullets, the `exec
> --browser-context` bullet, and the "Library seams added in 0466" bullet) with the decision in
> ADR-038's 2026-11-30 amendment. Three shapes below are wrong against the tree: `open` persistence
> runs as a **debounced in-session** capture, never "before closing the context" (the `close` listener
> fires after Playwright closed it, where `storageState()` throws); `clearScopedBrowserState` takes
> `{origin?, storageTypes?, cookie?: {name, domain?, path?, url?}}`, not `cookieName/domain/path`; and
> the adapter `check` probe is spawned without `--url`.

Design for feature **A24** (amending ADR-038 / `docs/design/kk-noun-verb-bots.md`).

## 1. `kk bot refresh <bot> [--headed] [--timeout <ms>]`

- **CLI**: `apps/cli/src/commands/bot.ts` registers `refresh <name>` with `--headed` and `--timeout <ms>`, mapping `BotError.code === 'usage'` → 2, operational failures → 1, success → 0.
- **Harness**: `refreshBot(name, options)` in `packages/publish-harness/src/browser.ts`:
  1. Validate `name` via `assertSafeBotName` and `resolveBotProfileDir`. Read `bot.json` (`readBotMetadata`); missing/corrupt metadata fails with `not-found` / `persistence`.
  2. Acquire the exclusive `ProfileLease` (`acquireProfileLease`) with `signalSafeRelease`.
  3. **Rate-guard respect**: If a channel adapter is bound (`selectBotAdapter`), delegate readiness check (`mode: 'check'`) respecting channel automation guards (e.g., XHS 2 h cap in `automation-guard.ts`: refuse without burning budget when offline-only or capped).
  4. **Generic refresh**: Launch persistent context (headless by default; `--headed` optional), restore `storage-state.json` if present (`restoreChannelSessionState`), navigate to `defaultUrl`, wait for load/settle within `timeoutMs`, and evaluate non-login-wall heuristics (no redirect to `/login`/`/signin`/OAuth wall; session cookies present).
  5. **Atomic persistence**: On verified/authenticated outcome, re-capture `storage-state.json` (`persistChannelSessionState` when `storage-state.json` exists or adapter uses `storageState`) and atomically update `bot.json` with `lastRefreshedAt` (new optional ISO 8601 field in `BotMetadata`, `schemaVersion: 1`) and `expiresAt` (`captureSessionFacts`).
  6. **Expired outcome**: Never overwrite `bot.json` or `storage-state.json`; exit 1 with `kk bot login <url> --save <bot>` guidance.

## 2. `kk bot open` session persistence on clean close

- In `openBot` (`packages/publish-harness/src/browser.ts`), before closing the context on a clean exit, capture updated `storage-state.json` (if `storage-state.json` exists or adapter uses `storageState`) and refresh `expiresAt` / `lastRefreshedAt` in `bot.json` if `bot.json` already exists. Aborted/error exits leave `bot.json` and `storage-state.json` untouched.

## 3. `kk bot exec --browser-context` (`browserFetch` mode)

- Inspired by `vendors/ego-lite/package/ego-browser/src/http.ts` (`browserFetch`).
- Add `--browser-context` to `kk bot exec <bot> <url>` (`apps/cli/src/commands/bot.ts` + `execBot` in `packages/publish-harness/src/browser.ts`).
- When enabled, navigate the persistent context page to the target origin (or `defaultUrl` if same-origin) and execute `fetch(url, { method, headers, body, signal })` inside `page.evaluate()` so cookies, `localStorage`/in-memory tokens, and browser fetch fingerprints apply. Preserve existing URL redaction (`execFailureDetail`) and exit-code contract.

## 4. Scoped state clear & fail-fast page/dialog guards

- Inspired by `vendors/ego-lite/skills/ego-browser/references/clearing-state.md` and `vendors/ego-lite/package/ego-browser/src/browser-runtime.ts`.
- Add `clearScopedBrowserState(context, { origin?, cookieName?, domain?, path? })` in `packages/publish-harness/src/session-state.ts` using CDP `Storage.clearDataForOrigin` / `Network.deleteCookies` so single-site resets never wipe the entire profile jar.
- Add `PageUnresponsiveError` and modal JS dialog listener/fail-fast guard in `packages/publish-harness/src/browser.ts` so hung renderers or unhandled `alert`/`confirm`/`prompt` dialogs fail fast with actionable context instead of hanging until the outer timeout.
