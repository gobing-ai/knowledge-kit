---
kind: plan
title: Bot session durability and opt-in Patchright driver — Brainstorm
status: proposed
created_at: 2026-12-24
updated_at: 2026-12-24
related: [A22, A24, A25, E93]
tags: [brainstorm, kk-bot, sessions, publishing, patchright]
needs_design: true
run_id: 5bd7d04b-63cc-448d-a336-5f2d8a675059
---

# Bot session durability and opt-in Patchright driver — Brainstorm

## Overview

Publishing rows fail because channel logins are dead at send time, and the harness neither prevents
that nor reacts to it. Session work ships first; the Patchright driver switch follows as an opt-in
experiment and is not expected to fix any failure measured so far.

Evidence (this machine, 2026-12-16 to 2026-12-23):

- shipinhao survived idle gaps up to 4.5 h and was dead at every gap of 6.4 h or more. Its two
  console cookies are still on disk with a 2028 expiry, so the expiry is server-side.
- The three shipinhao refresh "successes" (12-17, 12-18, 12-19 at 16:15) each coincide with a QR scan
  inside the check window: the check polls for its whole budget and reports a scan as a refresh.
- wechatmp logins died about 3.3–3.6 days after sign-in despite regular visits and sliding cookies.
- On 12-22 the preflight file already said shipinhao was not ready; the row was sent and retried anyway.

## Approaches

### Approach A: harden the existing refresh, check and send path ⭐ Recommended

One typed session outcome (verified, login-required, unconfirmed) from the shared check; refresh and
publish both consume it. Cadence and the evening check are scheduler jobs over existing commands. The
send holds a row only on login-required. The driver switch sits in the one shared launcher.

- Pros: no resident process; reuses the profile lease, probe files, receipts and Spur scheduler.
- Cons: shipinhao opens a visible window about six times a day; the 4 h limit rests on a small sample.
- Sources: `packages/publish-harness/src/browser.ts:558`, `apps/cli/src/publish-matrix.ts:1110`,
  `.spur/config.yaml:262` (read 2026-12-24).

### Approach B: resident keep-alive browser per channel

A daemon keeps each console open and publishes through it.

- Pros: no idle gaps while the machine is awake.
- Cons: holds the exclusive profile lease that login, check and publish all need; adds a supervised
  process; does nothing for the wechatmp lifetime, which visits did not extend.
- Sources: `packages/publish-harness/src/browser.ts:503` (lease delegation, read 2026-12-24).

### Approach C: evening scan only

Drop refresh; ask the operator to scan every evening.

- Pros: least code and least automated traffic.
- Cons: a scan at 21:00 leaves a 7.5 h gap before 04:30, beyond the longest gap shipinhao survived, so
  it still needs a visit around 00:30.
- Sources: the shipinhao gap measurements above (2026-12-23).

## Recommendations

Take Approach A. Run the 4 h shipinhao cadence as a one-week trial; if sessions still die at 4 h, a
fixed lifetime exists and the daily evening scan becomes the policy. Hold on a confirmed login page
only: the check has refused live sessions before, so an unconfirmed result must still be sent.

## Next Steps

1. Typed session outcome and snapshot re-save.
2. Publish hold.
3. Cadence and evening check.
4. Patchright driver switch, after 1–3.

## Design Summary

- **Session outcome:** `checkChannelSession` distinguishes login-required from unconfirmed. Landing on
  login is final for that check, even if someone scans during it. An interactive `login` is unchanged.
- **Snapshot:** a verified adapter check re-saves `storage-state.json` for channels that use one.
- **Hold:** the send reads the window's own check result. A login-required row gets a failed,
  effect-none receipt that names the login command, launches no browser, and is not retried until a
  newer check passes. Unconfirmed rows are sent as today.
- **Cadence:** shipinhao every 4 h including shortly after midnight; weibo, threads and linkedin keep
  their schedule; jike is left out until it has a profile.
- **Evening check, about 21:00:** one notification listing logins that will not last until 04:30.
  shipinhao is judged by a live check, wechatmp by login age. The stored `expiresAt` is not used: for
  linkedin it reads 2026-12-11 while refreshes kept passing until 2026-12-19.
- **Driver:** `KK_BROWSER_DRIVER` accepts playwright (default) or patchright; unknown values are
  refused. It is independent of `KK_BROWSER_CHANNEL`. Patchright skips the `navigator.webdriver`
  init script and is allowed for shipinhao only; every other channel, xhs included, is refused.
- **Activation:** scheduled jobs run the installed package, so syncing it and restarting the scheduler
  are operator-approved steps after the gate passes.
