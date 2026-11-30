---
schema_version: 1
name: Bot profile refresh and open-session persistence
status: done
template: feature-impl
created_at: 2026-11-30T08:14:00.858Z
updated_at: "2026-11-30T16:30:30.758Z"
feature_id: A24
priority: P1
tags:
  - kk-bot
  - publish-harness
  - session-refresh
estimate_hours: 6

done_forced: "false"
done_reason: unforced close
---

## 0465. Bot profile refresh and open-session persistence

### Background

Feature A24 scenarios R1.1, R1.2, and R2.1. `kk bot` runs as an ephemeral CLI launcher (`apps/cli/src/commands/bot.ts`), so sliding cookies and `storage-state.json` decay between scheduled runs, and `openBot` (`packages/publish-harness/src/browser.ts:1592-1603`) currently never updates `storage-state.json` or `bot.json` session facts.

**Refine corrections (2026-11-30):**
- `BotAdapterRunRequest.mode` (`packages/publish-harness/src/browser.ts:1131`) only supports `'login' | 'open'` today (not `'check'`), and `spawnPluginSession` (`apps/cli/src/invoke.ts:272`) always passes `--url` -> verified in tree -> `0465` extends `BotAdapterRunRequest` and `PluginProbeSpawnOptions` to support `mode: 'check'` with optional `headed`/`timeoutMs` (omitting `--url`) so `refreshBot` delegates cleanly to `runProfileCli`'s existing `check` subcommand (`browser.ts:684`).
- `openBot` (`browser.ts:1592-1598`) and `openChannelSession` (`browser.ts:568-570`) await `context.once('close')`, after which Playwright's `BrowserContext` is already closed and cannot call `storageState()` or `cookies()` -> verified in tree -> replaced "post-close capture" with debounced in-session capture on page `load` / `context.on('page')` while the context is alive, flushing any in-flight write on close.

### Requirements

- [x] R1.1. Add `kk bot refresh <bot> [--headed] [--timeout <ms>]` (`apps/cli/src/commands/bot.ts`) backed by `refreshBot()` (`packages/publish-harness/src/browser.ts`), acquiring `ProfileLease`, navigating to `defaultUrl` (or delegating `mode: 'check'` to a bound adapter), verifying authentication, and atomically persisting `storage-state.json` (when present/configured) and `bot.json` (`lastRefreshedAt`, `expiresAt`).
- [x] R1.2. Respect channel automation rate guards (e.g., XHS 2 h cap in `plugins/publishings/xhs-pub/src/profile-check.ts`) without consuming budget when blocked, and fail cleanly (exit 1) on expired/unauthenticated sessions with `kk bot login <url> --save <bot>` guidance without overwriting `bot.json` or `storage-state.json`.
- [x] R2.1. Update `openBot()` (and `openChannelSession()` when `sessionState` is configured) in `packages/publish-harness/src/browser.ts` to capture refreshed `storage-state.json` and `bot.json` session facts (`lastRefreshedAt`, `expiresAt`) via a debounced in-session listener while the context is open, flushing any in-flight write before releasing the lease.
- [x] R1.3. Update `docs/04_DESIGN.md` §1.12 in the same commit as the `kk bot refresh` CLI surface (T3).
- [x] R1.4. Out of scope / non-goals: no background browser daemon; no changes to `kk bot list` column layout (keep 6 columns); no automatic `bot.json` creation on legacy metadata-free profiles during `open` or `refresh`; no bypass of channel rate guards or CAPTCHAs.

### Acceptance Criteria

- [x] AC1 — Refresh a valid bot profile and persist updated session state
  - (req: R1.1, R1.3) Given a cached bot profile `"my-bot"` with `bot.json` (`defaultUrl`) and an active session (tested in `packages/publish-harness/tests/bot-session.test.ts` and `apps/cli/tests/bot-adapter.test.ts` with fake launcher + temp root), When `kk bot refresh my-bot` runs, Then `ProfileLease` is acquired and released, `storage-state.json` (when present) and `bot.json` (`lastRefreshedAt`, `expiresAt`) are atomically updated, stdout prints `my-bot\trefreshed`, and exit code is `0`.
- [x] AC2 — Fail cleanly when a bot session is expired or blocked by a channel rate guard
  - (req: R1.2) Given a bot profile whose server redirects to a login wall or whose bound adapter `check` exits non-zero / reports rate-guard refusal (tested in `packages/publish-harness/tests/bot-session.test.ts` and `apps/cli/tests/bot-adapter.test.ts`), When `kk bot refresh <bot>` runs, Then `bot.json` and `storage-state.json` remain byte-unchanged, no channel automation budget is bypassed, stderr prints `kk.bot.failed:` with `kk bot login <url> --save <bot>` guidance, and exit code is `1`.
- [x] AC3 — Persist refreshed session state on clean `kk bot open` close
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

| File | Lines | What / why |
| --- | --- | --- |
| `packages/publish-harness/src/bot.ts` | 38-42, 235-240 | `BotMetadata.lastRefreshedAt?` (ISO 8601, validated by `isSessionFactDate` in `parseBotMetadata`) — the refresh fact a later `kk bot list`/readiness read can cite without re-deriving it from an mtime, and the additive field keeps `schemaVersion: 1` and the 6-column list output unchanged (R1.1, R2.1). |
| `packages/publish-harness/src/browser.ts` | 213-215 | Debounce (1500 ms) and the sign-in-wall path pattern, next to the other session constants. |
| `packages/publish-harness/src/browser.ts` | 1150-1176 | `BotAdapterRunRequest` gains `mode: 'check'` plus optional `headed`/`timeoutMs`, and `url` becomes optional: a `check` passes no URL at all so the plugin keeps ownership of its home URL and its automation rate guard (R1.2). |
| `packages/publish-harness/src/browser.ts` | 566-585 | `openChannelSession` attaches the in-session capture before waiting for close and flushes it after — a `storageState` channel now refreshes its snapshot instead of losing it between runs (R2.1). |
| `packages/publish-harness/src/browser.ts` | 1610-1650 | `openBot`'s generic path attaches the same capture (only when `storage-state.json` already exists) and flushes it in `finally` before the lease release, so an in-flight write is never cut off (R2.1). |
| `packages/publish-harness/src/browser.ts` | 1663-1725 | `createOpenSessionCapture`: debounced write on page `load` (+ `context.on('page')`), serialized through a promise chain, `bot.json` updated only when it already exists. Capture happens while the context is alive — `context.once('close')` fires after Playwright closed it, where `storageState()`/`cookies()` throw (Q&A decision). |
| `packages/publish-harness/src/browser.ts` | 1731-1905 | `refreshBot()` + `RefreshBotResult`/`RefreshBotOptions`: name/profile validation, `signalSafeRelease` + `ProfileLease`, adapter `mode: 'check'` path, generic navigation with sign-in-wall and empty-jar heuristics, atomic `storage-state.json` re-capture and `bot.json` update on success only. Refusals (exit 1 / wall / no cookies) throw with `kk bot login <url> --save <name>` guidance and write nothing; exit 2 maps to `usage`; a legacy metadata-free profile never gains a `bot.json` (R1.1, R1.2, R1.4). |
| `apps/cli/src/bot-adapter.ts` | 130-152 | The adapter seam forwards `mode` and omits `--url` for `check`, plus `--headed`/`--timeout` when set — the plugin's `check` subcommand keeps the rate guard (R1.2). |
| `apps/cli/src/commands/bot.ts` | 168-215, 547-553 | `kk bot refresh <name> [--headed] [--timeout <ms>]`: adapter bound exactly like `open`, `--timeout` validated as a positive integer (usage → exit 2), prints `<name>\trefreshed` (R1.1). |
| `docs/04_DESIGN.md` | 1359-1361, 1428-1441, 150 | §1.12 surface: the `refresh` line, its behaviour bullet, and the command-table row, in the same commit as the CLI surface (R1.3, T3). |
| `packages/publish-harness/tests/bot-session.test.ts` | 825-1112 | AC1/AC2/AC3 coverage: generic refresh persistence, sign-in wall, empty jar versus a recorded expiry, adapter rate-guard refusal (asserting no `--url`), adapter usage exit, legacy profile, missing profile, open-session persistence on clean close (both bot and channel paths) and untouched files on an aborted open. Fake launcher gained `page.on('load')`/`page.url()`/`storageState`/`context.on('page')`, and `makeAdapter`'s request type follows the widened `url?`. |
| `apps/cli/tests/invoke.test.ts` | 1030-1060 | `spawnPluginSession` `check` argv: `check --headed --timeout 4000 --profile <dir>` and no `--url`. |
| `apps/cli/tests/commands/bot.test.ts` | 222-260, 444-500 | Registration surface (`refresh` verb, `--headed`/`--timeout` only), the `name\trefreshed` output, flag forwarding, and the usage exit for a bad `--timeout`. |

Design decisions worth knowing: (1) the refresh never reuses the login transaction — it re-verifies the existing profile in place, so a refusal cannot damage the saved session; (2) `bot.json` is only ever updated, never created, which keeps the legacy metadata-free route intact; (3) the open-session snapshot is best-effort by design (a swallowed write error is the operator closing the window, not a session failure), while `refresh` fails loudly because the operator asked for a verdict.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1.1 — `kk bot refresh <bot> [--headed] [--timeout <ms>]` backed by `refreshBot()`, acquiring `ProfileLease`, navigating `defaultUrl` (or delegating `mode: 'check'` to a bound adapter), verifying authentication, atomically persisting `storage-state.json` (when present) and `bot.json` (`lastRefreshedAt`, `expiresAt`) | MET | `apps/cli/src/commands/bot.ts:190-215` (action), `apps/cli/src/commands/bot.ts:547-553` (registration, `--headed`/`--timeout` only), `packages/publish-harness/src/browser.ts:1792-1905` (`refreshBot`: `signalSafeRelease` + `acquireProfileLease`, adapter `check` path, generic navigation, atomic write), `packages/publish-harness/src/bot.ts:38-42,235-240` (`lastRefreshedAt` field + validation), test `packages/publish-harness/tests/bot-session.test.ts:899-925`, CLI test `apps/cli/tests/commands/bot.test.ts:458-490`, `spur task gate 0465 light` PASS |
| R1.2 — respect channel rate guards without consuming budget; fail cleanly (exit 1) on expired/unauthenticated sessions with `kk bot login <url> --save <bot>` guidance, never overwriting `bot.json`/`storage-state.json` | MET | `packages/publish-harness/src/browser.ts:1155-1174` (`mode: 'check'`, optional `headed`/`timeoutMs`, `url` optional so no `--url` reaches a check), `apps/cli/src/bot-adapter.ts:130-152` (omits `--url` for `check`), `packages/publish-harness/src/browser.ts:1834-1846` (non-zero child → `authentication` with guidance, exit 2 → `usage`), `:1848-1876` (sign-in wall + empty-jar heuristics), tests `packages/publish-harness/tests/bot-session.test.ts:927-1023` (byte-unchanged assertions via `readFileSync(...).toBe(original…)`), `apps/cli/tests/invoke.test.ts:1030-1060` (check argv has no `--url`) |
| R2.1 — `openBot()` (and `openChannelSession()` when `sessionState` is configured) capture refreshed session state via a debounced in-session listener, flushed before the lease is released | MET | `packages/publish-harness/src/browser.ts:1663-1725` (`createOpenSessionCapture`: 1500 ms debounce, promise-chain serialization, `bot.json` only when it exists), `:1610-1650` (openBot attach + `finally` flush before `shutdown.shutdown()`), `:566-585` (openChannelSession attach/flush), tests `packages/publish-harness/tests/bot-session.test.ts:1062-1130` (bot and channel paths, plus the aborted-open case) |
| R1.3 — `docs/04_DESIGN.md` §1.12 updated in the same commit as the CLI surface | MET | `docs/04_DESIGN.md:1359-1361` (surface line), `:1428-1441` (behaviour bullet), `:150` (command table row) — same change set as the code |
| R1.4 — non-goals: no daemon, no `bot list` column change, no `bot.json` creation on legacy profiles during `open`/`refresh`, no rate-guard bypass | MET | `packages/publish-harness/src/browser.ts:1886-1894` (write only when `saved !== null`), `:1679-1691` (`lstat(metadataPath) === null` early return in the snapshot), test `packages/publish-harness/tests/bot-session.test.ts:1025-1035` (legacy profile gains no `bot.json`), `apps/cli/src/commands/bot.ts:93-107` (`bot list` untouched) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 — refresh a valid bot profile and persist updated session state (`my-bot\trefreshed`, exit 0) | MET | test | `packages/publish-harness/tests/bot-session.test.ts:899-925`; `apps/cli/tests/commands/bot.test.ts:458-490`; `apps/cli/src/commands/bot.ts:214` (`${result.name}\trefreshed`); lease acquired/released asserted via `listIfPresent(leaseRoot)` → `[]` |
| AC2 — fail cleanly on expired/login-wall or rate-guard refusal, bytes unchanged, `kk.bot.failed:` + login guidance, exit 1 | MET | test | `packages/publish-harness/tests/bot-session.test.ts:927-1023`; `apps/cli/src/commands/bot.ts:78-84` (`failBot` → `kk.bot.failed:` and exit 1 for non-usage codes); guidance string built at `packages/publish-harness/src/browser.ts:1802` |
| AC3 — persist refreshed state on a clean `kk bot open` close; an error/abort exit leaves both untouched | MET | test | `packages/publish-harness/tests/bot-session.test.ts:1062-1082` (debounced write observed while open, then clean close), `:1084-1112` (channel path), `:1114-1130` (aborted open leaves both files byte-identical) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

Functional + SECUA review over the 0465 change set (8 files). Requirements R1.1–R1.4 and R2.1 are MET; acceptance criteria AC1–AC3 are MET with test evidence. Full traceability tables: `.spur/run/d2695a5c-822d-41cb-aeda-d71da4fad581-review-cert.md`.

| # | Severity | Finding | Disposition |
| --- | --- | --- | --- |
| 1 | P4 advisory | `parseAdapterCheckVerdict` reads only the last stdout line. That is the documented channel-probe contract and `runProfileCli`'s own `check` prints the verdict last, so it is correct today; a tail scan would harden it against a probe that appends a line after the verdict (0381 class). | Deferred — costs only the optional `expiresAt`/`detail` facts, and the refusal message keeps its login guidance. |
| 2 | P4 advisory | The generic refresh judges authentication by heuristics (final-URL sign-in wall, empty persistent-cookie jar against a recorded expiry). A signed-out page that does neither would report `refreshed`. | Accepted: the task's Design freezes heuristics for a metadata-only profile; adapter-bound bots use the channel's real predicate. |
| 3 | P4 advisory | An adapter-bound `kk bot open` attaches no parent-side capture — the plugin child owns that context, so its own session hooks keep the facts fresh. | Accepted: matches the delegation boundary the task freezes. |

Residual risk: the heuristic authentication check above; and `openChannelSession` writes `storage-state.json` on every open of a `sessionState`-configured channel, so a snapshot now lands even for a channel that later corrupts it (the corrupt-file path is reported by `restoreChannelSessionState`, unchanged).

SECUA summary: no new dependency, no `console.*` in the harness (output goes through the injected writer), atomic same-filesystem writes for `storage-state.json`, `bot.json` written 0600 and updated only when it already exists, lease released after the in-flight snapshot flush, and no credential/URL-query leakage in any new message (guidance names only the saved origin+pathname).

Verdict: PASS

### References

- Parent feature: [A24_bot-profile-refresh-and-ego-lite-resilience.md](../features/A24_bot-profile-refresh-and-ego-lite-resilience.md)
- Design satellite: [kk-bot-refresh-and-resilience.md](../design/kk-bot-refresh-and-resilience.md)
- Prior bot design & ADR: [kk-noun-verb-bots.md](../design/kk-noun-verb-bots.md), `docs/00_ADR.md` (ADR-038, ADR-042)
- Dependent task: [0466_in-page-browserfetch-exec-mode-and-scoped-clear-dialog-guard.md](0466_in-page-browserfetch-exec-mode-and-scoped-clear-dialog-guard.md)
- Concurrency check (2026-11-30): single worktree (`main` at `3f10e824`), zero `wip` tasks.

### History

- 2026-11-30T08:34:19.216Z feature_id Q → A24 (system)
- 2026-11-30T16:29:02.174Z todo → wip (system)
- 2026-11-30T16:30:29.509Z wip → testing (system)
- 2026-11-30T16:30:30.754Z testing → done (system)

