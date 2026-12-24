---
name: Publish session durability and opt-in Patchright driver
kind: design
status: accepted
feature_id: E99
created_at: 2026-12-24
updated_at: 2026-12-24
---

# Publish session durability and opt-in Patchright driver

Design for feature **E99** (ADR-073). Evidence and rejected approaches:
[brainstorm](../plans/2026-12-24-bot-session-durability-brainstorm.md).

## 1. Session check verdict

The check keeps `status: verified | refused` and exit codes 0/1/2, so existing parsers still work. A
refusal gains `reason`:

| `reason` | Meaning | Send |
| --- | --- | --- |
| `login-required` | The page settled on the channel's login page, or no profile exists | Hold |
| `unconfirmed` | Neither login nor console was confirmed, or the probe could not run | Send as today |

- `ChannelBrowserConfig` gains an optional `isLoginPage(page)`. The default matches
  `LOGIN_WALL_PATH`. shipinhao uses `SHP_LOGIN_URL_RE`; wechatmp treats staying on the site root as
  its login page, because a live session redirects to `/cgi-bin/home`.
- Being on the login page for 10 s without a break ends the pass as `login-required` and closes the
  window. This tolerates a short redirect. A sign-in seen after that point cannot change the verdict.
- A channel with a headless and a headed pass still runs both; the last pass decides.
- `login` is unchanged: it keeps waiting for the operator.
- `probePlugin` and `kk plugin check` pass `reason` through. A verdict without one is `unconfirmed`.

## 2. Snapshot after a verified check

After verification, while the page is open, `checkChannelSession` calls the channel's existing
`sessionState.onAuthenticated` hook. A channel without the hook re-saves `storage-state.json` only if
the file already exists. wechatmp's own check calls the same hook. A failed save is reported on stderr
and does not change the verdict; the atomic writer leaves the previous file intact. An unverified check
writes nothing.

## 3. Hold on send

`check.<window>.json` rows gain `reason`. `sendPublishMatrix` reads that file once and passes `sendRows`
a `holdReason` callback: a non-dummy row whose plugin is `login-required` gets the existing failed
receipt with `effect: none` and starts no plugin process. The error names the login command and the
retry command.

- The hold is asked only after the already-delivered checks. Returning the error from `preparePayload`
  (the first draft of this section) would have changed the payload identity and turned a succeeded row
  into a reconciliation failure on a rerun.

- The automatic `send-retry` pass reads the same file, so the row stays held.
- `kk news publish --retry` and the desk retry run `check` again before sending, so a login releases
  the row.
- The ledger keeps the row in `retry`; no new state is added.
- A missing or unreadable check file never holds a row.

## 4. Schedule

| Job | Cron | Work |
| --- | --- | --- |
| `kk-session-shipinhao` | `15 */4 * * *` | `kk bot refresh shipinhao` (00:15, 04:15, … 20:15) |
| `kk-session-refresh` | `15 4,16 * * *` | `kk bot refresh` for weibo, threads, linkedin |
| `kk-session-evening` | `0 21 * * *` | `bun scripts/session-evening-check.ts` |

jike is left out until it has a profile. The refresh jobs exit nonzero on failure and send no
notification; the evening check owns the only one.

The evening check lists a channel when:

- **shipinhao:** a live `kk bot refresh` at 21:00 fails.
- **wechatmp:** `lastLoginAt` is missing, or will be over 2.5 days old at the next 04:30. With an
  evening login this asks for a scan every third evening, before the observed 3.3-day minimum.
- **weibo, threads, linkedin:** `lastRefreshedAt` is older than 12 h, meaning the 16:15 refresh failed,
  and no login was made since.

It never reads `expiresAt`: linkedin's stored value passed eight days before its last good refresh. It
sends one macOS notification with the channel names, prints each login command to stdout, and exits 1;
with nothing to list it is silent and exits 0. The clock, runner and notifier are injectable.

## 5. Browser driver

`KK_BROWSER_DRIVER` accepts `playwright` (default, also when empty) or `patchright`; any other value is
refused. `KK_BROWSER_CHANNEL` stays independent.

- The launcher factory takes the drivers its caller supports, Playwright only by default. The
  shipinhao plugin passes both. Every other launcher, including generic `bot` verbs, therefore refuses
  `patchright` before claiming a lease or touching the profile.
- Under Patchright the `navigator.webdriver` init script is skipped. Other launch options stay.
- `patchright` 1.55.x is pinned exactly beside `playwright`, loaded lazily, and external to the `kk`
  bundle.
- The variable reaches plugins through the existing `pluginProcessEnv`. Set it in the shipinhao plugin
  env; the sibling sharing of `KK_BROWSER_CHANNEL` is not extended to it.
- A trial needs a fresh profile and login when it also switches to Chrome.

## 6. Acceptance proof

| Proof | Command | Covers |
| --- | --- | --- |
| Session check in real Chromium against a loopback site with signed-in, login, blank and delayed-sign-in pages; throwaway profiles | `bun packages/publish-harness/scripts/e2e-session-check.ts` → `.spur/run/e2e/E99-session-check.json` | R1–R3 |
| `publish-check` → `publish-send` → `--retry` with fixture plugins that log each start | matrix e2e test in `apps/cli/tests/` | R4–R6 |
| Cron expansion over one day from the real `.spur/config.yaml` | schedule test in `scripts/tests/` | R7 |
| Evening script with fixture profiles, fixed clock and recording notifier | `scripts/tests/session-evening-check.test.ts` | R8, R9 |
| Launcher round trip on both drivers, throwaway profiles | `bun run e2e:launcher` with `KK_BROWSER_DRIVER` | R10 |
| Driver refusal, defaults and env routing | launcher and `invoke` tests | R11–R13 |

No proof uses a real channel, profile or notification. Whether a 4 h cadence keeps shipinhao alive can
only be measured live, over a one-week trial.

## 7. Limits and rollout

- A shipinhao session with a fixed lifetime will still die; the fallback is a daily evening scan.
- A wechatmp login that dies early is found by the window's check, not the evening one.
- Scheduled jobs run the installed `kk`. The change is inert until it is installed and the Spur project
  server is restarted; both need operator approval. Ship the config jobs with that step.
