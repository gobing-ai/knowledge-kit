---
schema_version: 1
name: Refresh each channel at its own cadence and warn once in the evening about expiring logins
status: done
template: feature-impl
created_at: 2026-12-24T20:29:39.319Z
updated_at: "2026-12-24T21:27:23.913Z"
feature_id: E99
priority: P1
tags:
  - session
  - schedule
estimate_hours: 5

dependencies: ["0568"]
done_forced: "false"
done_reason: unforced close
---

## 0570. Refresh each channel at its own cadence and warn once in the evening about expiring logins

### Background

Implements: R7 — Scheduled refresh visits each channel at its own cadence; R8 — The evening check sends one notification listing logins that will not last until morning; R9 — The evening check stays silent when every login will last until morning.

Measured: shipinhao was alive after idle gaps up to 4.5 h and dead at every gap of 6.4 h or more; wechatmp logins died after about 3.3–3.6 days despite visits; weibo, threads and linkedin refreshed on all five runs; jike has no profile. Runs after the honest-check task, because the evening check trusts the shipinhao refresh result. Whether 4 h visits keep shipinhao alive needs a one-week live trial and is not proven here.

Rubric: E5 D1 L2 C0 R1 = 9 → own task (scheduling and operator notification).

### Requirements

- [x] R1. `.spur/config.yaml` schedules shipinhao at `15 */4 * * *` and weibo, threads and linkedin at `15 4,16 * * *`, without notifications; jike is not scheduled.
- [x] R2. A 21:00 job runs `scripts/session-evening-check.ts`.
- [x] R3. It lists shipinhao when a live refresh fails, wechatmp when `lastLoginAt` is missing or over 2.5 days old at the next 04:30, and weibo, threads or linkedin when `lastRefreshedAt` is older than 12 h.
- [x] R4. It sends exactly one notification with the channel names, prints each login command and exits 1; with nothing to list it is silent and exits 0.
- [x] R5. It never uses `expiresAt`.

### Acceptance Criteria

- [x] AC1 — Scheduled refresh visits each channel at its own cadence
- [x] AC2 — The evening check sends one notification listing logins that will not last until morning
- [x] AC3 — The evening check stays silent when every login will last until morning

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

### Design

Design SSOT: `docs/design/kk-session-durability.md` §4.

Approach: one script in the style of `scripts/guard-news-scheduler.ts`, with injectable clock, runner and notifier.

Rejected: a resident keep-alive browser (holds the exclusive profile lease); an evening scan alone (21:00 to 04:30 exceeds the observed idle limit).

Invariant: no session values are read or printed.

Integrated proof (AC1–AC3): expand the real config's cron entries over one day, and run the script on fixture profiles with a fixed clock and recording notifier. Command: `bun test scripts/tests/session-evening-check.test.ts`. Evidence: that tracked test.

Rollout: jobs run the installed `kk`; installing it and restarting the Spur project server need operator approval.

### Plan

1. Write the schedule and evening-check test and confirm it fails
2. Replace the commented-out refresh job
3. Add the script and its 21:00 job
4. Update `docs/04_DESIGN.md`
5. Validate the config with `spur` and run the test

### Solution

- `.spur/config.yaml`: the commented-out refresh job is replaced by `kk-session-shipinhao` (every 4 h at :15), `kk-session-refresh` (weibo, threads, linkedin at 04:15 and 16:15) and `kk-session-evening` (21:00). The refresh jobs exit nonzero on failure and never notify. The existing `enabled` switches are untouched.
- `scripts/session-evening-check.ts`: refreshes shipinhao live, compares wechatmp's `lastLoginAt` at the next 04:30 with 2.5 days, and weibo/threads/linkedin's last verification with 12 h. Prints one login command per listed channel (URL and profile from each `plugin.json`), sends one macOS notification, exits 1; silent with exit 0 otherwise. Missing or corrupt `bot.json` counts as expiring; `expiresAt` is never read.
- A login made after a failed refresh also counts as verified, so a channel just logged in is not listed.
- `scripts/tests/session-evening-check.test.ts`: expands the real config's cron entries over a day and runs the check on fixture profiles with a fixed clock.
- `docs/04_DESIGN.md` and the design document describe the schedule and rules.
- The scheduler reads its job list at start, so the new jobs run only after the project server restarts.
- `.spur/config.yaml` `builder.scopeTestMap`: maps the script, its test and the config to that test, because the light gate otherwise skips root-script tests.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | .spur/config.yaml:281, .spur/config.yaml:287 |
| R2 | MET | .spur/config.yaml:298 |
| R3 | MET | scripts/session-evening-check.ts:62, scripts/session-evening-check.ts:63, scripts/session-evening-check.ts:66 |
| R4 | MET | scripts/session-evening-check.ts:74, scripts/session-evening-check.ts:76 |
| R5 | MET | scripts/session-evening-check.ts:36 |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | command | bun scripts/test-changed.ts scripts tests/session-evening-check.test.ts (PASS) |
| AC2 | MET | command | bun scripts/test-changed.ts scripts tests/session-evening-check.test.ts (PASS) |
| AC3 | MET | command | bun scripts/test-changed.ts scripts tests/session-evening-check.test.ts (PASS) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

- Feature: E99

### History

- 2026-12-24T21:19:56.265Z todo → wip (system)
- 2026-12-24T21:27:22.099Z wip → testing (system)
- 2026-12-24T21:27:23.782Z testing → done (system)

