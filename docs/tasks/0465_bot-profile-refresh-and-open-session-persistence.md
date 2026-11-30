---
schema_version: 1
name: Bot profile refresh and open-session persistence
status: todo
template: feature-impl
created_at: 2026-11-30T08:14:00.858Z
updated_at: "2026-11-30T08:40:14.277Z"
feature_id: A24
priority: P1
tags:
  - kk-bot
  - publish-harness
  - session-refresh
estimate_hours: 6

---

## 0465. Bot profile refresh and open-session persistence

### Background

Feature A24 scenarios R1.1, R1.2, and R2.1. `kk bot` runs as an ephemeral CLI launcher (`apps/cli/src/commands/bot.ts`), so sliding cookies and `storage-state.json` decay between scheduled runs, and `openBot` (`packages/publish-harness/src/browser.ts:1592-1603`) currently never updates `storage-state.json` or `bot.json` session facts.

**Refine corrections (2026-11-30):**
- `BotAdapterRunRequest.mode` (`packages/publish-harness/src/browser.ts:1131`) only supports `'login' | 'open'` today (not `'check'`), and `spawnPluginSession` (`apps/cli/src/invoke.ts:272`) always passes `--url` -> verified in tree -> `0465` extends `BotAdapterRunRequest` and `PluginProbeSpawnOptions` to support `mode: 'check'` with optional `headed`/`timeoutMs` (omitting `--url`) so `refreshBot` delegates cleanly to `runProfileCli`'s existing `check` subcommand (`browser.ts:684`).
- `openBot` (`browser.ts:1592-1598`) and `openChannelSession` (`browser.ts:568-570`) await `context.once('close')`, after which Playwright's `BrowserContext` is already closed and cannot call `storageState()` or `cookies()` -> verified in tree -> replaced "post-close capture" with debounced in-session capture on page `load` / `context.on('page')` while the context is alive, flushing any in-flight write on close.

### Requirements

- [ ] R1.1. Add `kk bot refresh <bot> [--headed] [--timeout <ms>]` (`apps/cli/src/commands/bot.ts`) backed by `refreshBot()` (`packages/publish-harness/src/browser.ts`), acquiring `ProfileLease`, navigating to `defaultUrl` (or delegating `mode: 'check'` to a bound adapter), verifying authentication, and atomically persisting `storage-state.json` (when present/configured) and `bot.json` (`lastRefreshedAt`, `expiresAt`).
- [ ] R1.2. Respect channel automation rate guards (e.g., XHS 2 h cap in `plugins/publishings/xhs-pub/src/profile-check.ts`) without consuming budget when blocked, and fail cleanly (exit 1) on expired/unauthenticated sessions with `kk bot login <url> --save <bot>` guidance without overwriting `bot.json` or `storage-state.json`.
- [ ] R2.1. Update `openBot()` (and `openChannelSession()` when `sessionState` is configured) in `packages/publish-harness/src/browser.ts` to capture refreshed `storage-state.json` and `bot.json` session facts (`lastRefreshedAt`, `expiresAt`) via a debounced in-session listener while the context is open, flushing any in-flight write before releasing the lease.
- [ ] R1.3. Update `docs/04_DESIGN.md` §1.12 in the same commit as the `kk bot refresh` CLI surface (T3).
- [ ] R1.4. Out of scope / non-goals: no background browser daemon; no changes to `kk bot list` column layout (keep 6 columns); no automatic `bot.json` creation on legacy metadata-free profiles during `open` or `refresh`; no bypass of channel rate guards or CAPTCHAs.

### Acceptance Criteria

- [ ] AC1 — Refresh a valid bot profile and persist updated session state
  - (req: R1.1, R1.3) Given a cached bot profile `"my-bot"` with `bot.json` (`defaultUrl`) and an active session (tested in `packages/publish-harness/tests/bot-session.test.ts` and `apps/cli/tests/bot-adapter.test.ts` with fake launcher + temp root), When `kk bot refresh my-bot` runs, Then `ProfileLease` is acquired and released, `storage-state.json` (when present) and `bot.json` (`lastRefreshedAt`, `expiresAt`) are atomically updated, stdout prints `my-bot\trefreshed`, and exit code is `0`.
- [ ] AC2 — Fail cleanly when a bot session is expired or blocked by a channel rate guard
  - (req: R1.2) Given a bot profile whose server redirects to a login wall or whose bound adapter `check` exits non-zero / reports rate-guard refusal (tested in `packages/publish-harness/tests/bot-session.test.ts` and `apps/cli/tests/bot-adapter.test.ts`), When `kk bot refresh <bot>` runs, Then `bot.json` and `storage-state.json` remain byte-unchanged, no channel automation budget is bypassed, stderr prints `kk.bot.failed:` with `kk bot login <url> --save <bot>` guidance, and exit code is `1`.
- [ ] AC3 — Persist refreshed session state on clean `kk bot open` close
  - (req: R2.1) Given a cached bot profile `"my-bot"` with `bot.json` opened via `openBot("my-bot")` (tested in `packages/publish-harness/tests/bot-session.test.ts` with fake launcher emitting `load` then `close`), When the page loads/updates cookies and the operator closes the browser cleanly, Then the debounced in-session capture atomically updates `storage-state.json` (when present) and `bot.json` (`lastRefreshedAt`, `expiresAt`) before the lease is released, while an error/abort exit leaves both untouched.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-11-30T08:39:11.553Z

- **Adapter refresh seam:** Closed — extend `BotAdapterRunRequest.mode` to `'login' | 'open' | 'check'` with optional `headed?: boolean` and `timeoutMs?: number` (`packages/publish-harness/src/browser.ts:1129`, `apps/cli/src/invoke.ts:272`), reusing `runProfileCli`'s existing `check` subcommand so channel rate guards (XHS 2 h cap) remain owned by the channel plugin.
- **Open-session persistence timing:** Closed — Playwright's `context.once('close')` fires after the context is closed, so `storageState()`/`cookies()` cannot run post-close. Capture via a debounced (`1500ms`) in-session `page` `load` listener while the window is open, and await any in-flight write on close.
- **Metadata compatibility:** Closed — keep `BotMetadata.schemaVersion = 1` and add optional `lastRefreshedAt?: string` (ISO 8601); keep `kk bot list`'s 6 tab-separated columns unchanged.
- **Deferred:** `kk bot refresh --all` batch loop is deferred to operator/scheduler scripts to keep single-bot lease semantics crisp.

### Design

#### WHAT / WHY / WHERE
- **Metadata (`packages/publish-harness/src/bot.ts`):** Add optional `lastRefreshedAt?: string` (validated by `isSessionFactDate`) to `BotMetadata` (`schemaVersion: 1`) and `parseBotMetadata()`. Keep `listBots()` / `kk bot list` 6-column output unchanged.
- **Adapter seam (`packages/publish-harness/src/browser.ts`, `apps/cli/src/bot-adapter.ts`, `apps/cli/src/invoke.ts`):**
  - Frozen type extension: `BotAdapterRunRequest` adds `mode: 'login' | 'open' | 'check'`, optional `headed?: boolean`, optional `timeoutMs?: number`.
  - In `invoke.ts` (`pluginProbeCmd` / `spawnPluginSession`), when `subcommand === 'check'`, pass `['check', '--profile', profileDir]` plus optional `'--headed'` and `['--timeout', String(timeoutMs)]` (omit `--url`).
- **Refresh engine (`packages/publish-harness/src/browser.ts`):**
  - Frozen signature: `export async function refreshBot(name: string, options: RefreshBotOptions = {}): Promise<RefreshBotResult>` where `RefreshBotOptions extends BotSessionOptions { headed?: boolean; defaultUrl?: string }` and `RefreshBotResult { name: string; defaultUrl: string; refreshedAt: string; expiresAt?: string; message: string }`.
  - Algorithm:
    1. `assertSafeBotName(name)` + `resolveBotProfileDir(name)` + `readBotMetadata`. Missing profile or missing `defaultUrl` (without adapter `homeUrl`) throws `missingBotProfile`.
    2. Register `signalSafeRelease`, acquire `acquireProfileLease(profileDir)`.
    3. **Adapter path (`options.adapter !== undefined`):** Run `options.adapter.run({ mode: 'check', profileDir, url: targetUrl, env: await lease.delegatedEnv(profileDir), headed: options.headed, timeoutMs: options.timeoutMs, signal })`. Exit 2 → `BotError('usage')`; non-zero → `BotError('browser', "... run `kk bot login <url> --save <name>`")` without touching `bot.json`. On exit 0, if `bot.json` exists, atomically update `lastRefreshedAt` (and `expiresAt` if present in the JSON verdict).
    4. **Generic path (`options.adapter === undefined`):** Launch persistent context (`headless: options.headed !== true`), call `restoreChannelSessionState` if `storage-state.json` exists, navigate to `targetUrl` with `timeoutMs ?? 30_000`, wait for load settle, and check login-wall heuristics (reject if final URL path matches `/\/(login|signin|sign-in|auth|oauth|passport|sso)\b/i` when `targetUrl` itself did not, or if `captureSessionFacts` sees 0 cookies when prior `bot.json` had `expiresAt`). On pass, atomically call `persistChannelSessionState` (if `storage-state.json` already exists) and `writeBotMetadata` with updated `lastRefreshedAt` + `expiresAt`. On fail, throw `BotError('authentication', ...)` with `kk bot login <url> --save <name>` guidance without mutating `bot.json` or `storage-state.json`.
- **Open-session persistence (`packages/publish-harness/src/browser.ts`):**
  - In `openBot` (generic path) and `openChannelSession` (when `config.sessionState?.onAuthenticated` is configured): attach a debounced (`1500ms`) snapshot helper on initial page and `context.on('page')` `load` events that atomically calls `persistChannelSessionState` (if `storage-state.json` exists or `sessionState` is configured) and updates `bot.json` (`lastRefreshedAt`, `expiresAt`) ONLY when `bot.json` already exists. Serialize writes with a promise chain; swallow errors if context is closing; cancel timer and await in-flight write in `finally` before lease release.
- **CLI surface (`apps/cli/src/commands/bot.ts`, `docs/04_DESIGN.md`):**
  - Register `bot.command('refresh <name>').option('--headed', 'run refresh in a headed browser').option('--timeout <ms>', 'refresh timeout in milliseconds')`.
  - Validate `--timeout` as positive integer ms (`BotError('usage')` exit 2 on invalid). Print `${result.name}\trefreshed`.

#### Anti-patterns (do NOT implement)
- Do NOT call `context.storageState()` or `context.cookies()` after `context.once('close')` resolves.
- Do NOT overwrite `bot.json` or `storage-state.json` when authentication fails or is unverified.
- Do NOT bypass XHS `automation-guard.ts` or launch a browser directly for an adapter-bound bot when `adapter.run({ mode: 'check' })` owns the guard.
- Do NOT create `bot.json` on a legacy metadata-free profile during `open` or `refresh`.

#### Handoff to `0466`
- Leaves `refreshBot()` generic navigation/evaluation path cleanly factored so `0466` can wrap it with `withPageGuard` without changing `refreshBot`'s signature or CLI flags.
- Leaves `docs/04_DESIGN.md` §1.12 updated with `kk bot refresh` so `0466` appends `--browser-context` cleanly.

### Plan

1. Extend `BotMetadata` and `parseBotMetadata()` in `packages/publish-harness/src/bot.ts` with optional `lastRefreshedAt?: string` (R1.1, R2.1).
2. Extend `BotAdapterRunRequest` (`packages/publish-harness/src/browser.ts`) and `spawnPluginSession` / `bindAdapterSession` (`apps/cli/src/invoke.ts`, `apps/cli/src/bot-adapter.ts`) to support `mode: 'check'` with `--headed` and `--timeout` (R1.1, R1.2).
3. Implement `refreshBot()` and debounced in-session persistence in `openBot()` / `openChannelSession()` (`packages/publish-harness/src/browser.ts`) (R1.1, R1.2, R2.1).
4. Register `kk bot refresh <name> [--headed] [--timeout <ms>]` in `apps/cli/src/commands/bot.ts` and update `docs/04_DESIGN.md` §1.12 in the same commit (R1.1, R1.3).
5. Add tests in `packages/publish-harness/tests/bot.test.ts`, `packages/publish-harness/tests/bot-session.test.ts`, and `apps/cli/tests/bot-adapter.test.ts` covering valid refresh, expired/login-wall refusal, adapter rate-guard refusal, invalid `--timeout`, and `openBot` in-session persistence; run `bun run lint && bun run test && bun run build` (R1.1–R2.1).

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Parent feature: [A24_bot-profile-refresh-and-ego-lite-resilience.md](../features/A24_bot-profile-refresh-and-ego-lite-resilience.md)
- Design satellite: [kk-bot-refresh-and-resilience.md](../design/kk-bot-refresh-and-resilience.md)
- Prior bot design & ADR: [kk-noun-verb-bots.md](../design/kk-noun-verb-bots.md), `docs/00_ADR.md` (ADR-038, ADR-042)
- Dependent task: [0466_in-page-browserfetch-exec-mode-and-scoped-clear-dialog-guard.md](0466_in-page-browserfetch-exec-mode-and-scoped-clear-dialog-guard.md)
- Concurrency check (2026-11-30): single worktree (`main` at `3f10e824`), zero `wip` tasks.

### History

- 2026-11-30T08:34:19.216Z feature_id Q → A24 (system)

