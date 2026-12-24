---
schema_version: 1
name: Report login-required honestly and re-save the session snapshot after a verified check
status: done
template: feature-impl
created_at: 2026-12-24T20:29:39.316Z
updated_at: "2026-12-24T21:08:04.805Z"
feature_id: E99
priority: P1
tags:
  - publish
  - session
estimate_hours: 6

done_forced: "false"
done_reason: unforced close
---

## 0568. Report login-required honestly and re-save the session snapshot after a verified check

### Background

Implements: R1 — A check that lands on the login page reports login-required even if someone scans during it; R2 — A page that never confirms either state is reported as unconfirmed; R3 — A verified adapter check re-saves the session snapshot.

The shipinhao refresh reported three operator QR scans (12-17, 12-18, 12-19) as successful refreshes, which hid that the 12 h cadence never kept the session alive. The channel-specific check also never re-saves `storage-state.json`; only the generic branch of `refreshBot` does. First in the batch: the hold and the evening check both consume the new verdict.

Rubric: E6 D1 L2 C1 R1 = 11 → own task (distinct review of the shared check).

### Requirements

- [x] R1. A refused verdict carries `reason: login-required | unconfirmed`; `status` values and exit codes do not change.
- [x] R2. A pass that stays on the login page for 10 s without a break ends as `login-required`; a sign-in seen later cannot change that, and a shorter redirect does not trigger it.
- [x] R3. `ChannelBrowserConfig.isLoginPage` is optional; the default matches `LOGIN_WALL_PATH`, and shipinhao and wechatmp supply their own.
- [x] R4. A missing profile is `login-required`; no display, a timeout or a launch failure is `unconfirmed`.
- [x] R5. A verified check calls the existing `sessionState.onAuthenticated` hook, or re-saves an existing snapshot when there is no hook; a failed save leaves the verdict and the previous file intact.
- [x] R6. Interactive `login` behaviour is unchanged.

### Acceptance Criteria

- [x] AC1 — A check that lands on the login page reports login-required even if someone scans during it
- [x] AC2 — A page that never confirms either state is reported as unconfirmed
- [x] AC3 — A verified adapter check re-saves the session snapshot

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

### Design

Design SSOT: `docs/design/kk-session-durability.md` §1–§2.

Approach: extend `checkChannelSession` (`packages/publish-harness/src/browser.ts:558`) and wechatmp `checkWechatSession`, because every channel check routes through one of them.

Rejected: a new `status` value (existing parsers accept only verified/refused); comparing `lastLoginAt` afterwards (misses a scan that writes no metadata).

Invariants: one deadline bounds the whole check; an unverified check writes nothing.

Integrated proof (AC1–AC3): real Chromium against a loopback site with signed-in, login, blank and delayed-sign-in pages on throwaway profiles. Command: `bun packages/publish-harness/scripts/e2e-session-check.ts`. Evidence: `.spur/run/e2e/E99-session-check.json`.

### Plan

1. List the failure modes, then write the loopback e2e and confirm it fails on today's code
2. Add the login predicate, the 10 s settle and `reason`
3. Save the snapshot inside the live page callback
4. Apply the same contract to the wechatmp check
5. Correct the `refreshBot` doc comment and update `docs/04_DESIGN.md`
6. Run the e2e and the affected package tests

### Solution

| Site | Change |
| --- | --- |
| `packages/publish-harness/src/browser.ts:579` | Wraps a readiness predicate: 10 s unbroken on login (half the budget if shorter) throws, so a later scan cannot turn the check green |
| `packages/publish-harness/src/browser.ts:620` | Classifies a failed pass as `login-required` or `unconfirmed` |
| `packages/publish-harness/src/browser.ts:630` | Re-saves the snapshot after a verified check (hook, or existing file), time-bounded; a failure only warns |
| `packages/publish-harness/src/browser.ts:663` | Uses all three; every refusal carries `reason` |
| `plugins/publishings/shipinhao-pub/src/selectors.ts:385` | Channel-owned login URL test |
| `plugins/publishings/wechatmp-pub/src/index.ts:117` | Login test (site root or a login path; provisional) wired into the console poll and session config |
| `plugins/publishings/wechatmp-pub/src/profile-check.ts:130` | Probe verdict carries `reason` |
| `apps/cli/src/invoke.ts:331` | Only an explicit `login-required` passes; anything else is `unconfirmed` |
| `apps/cli/src/commands/plugin.ts:163`, `apps/cli/src/publish-core.ts:80` | `reason` passed through to `kk plugin check` and `probePlugin` |
| `packages/publish-harness/scripts/e2e-session-check.ts:1` | Seven-case real-Chromium proof on a loopback server and throwaway profiles |
| `docs/04_DESIGN.md:287` | Verdict shape, `isLoginPage`, snapshot re-save |

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | apps/cli/src/invoke.ts:331 |
| R2 | MET | packages/publish-harness/src/browser.ts:579 |
| R3 | MET | packages/publish-harness/src/browser.ts:97 |
| R4 | MET | packages/publish-harness/src/browser.ts:620 |
| R5 | MET | packages/publish-harness/src/browser.ts:630 |
| R6 | MET | packages/publish-harness/src/browser.ts:968 |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | command | bun scripts/test-changed.ts plugins/publishings/wechatmp-pub tests/wechatmp-profile-check.test.ts (PASS) |
| AC2 | MET | command | bun scripts/test-changed.ts apps/cli tests/commands/plugin-check.test.ts tests/commands/plugin.test.ts tests/invoke.test.ts tests/plugin-output.test.ts tests/publish-core.test.ts (PASS) |
| AC3 | MET | command | bun scripts/test-changed.ts plugins/publishings/wechatmp-pub tests/wechatmp-profile-check.test.ts (PASS) |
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

- 2026-12-24T20:51:00.590Z todo → wip (system)
- 2026-12-24T21:08:03.193Z wip → testing (system)
- 2026-12-24T21:08:04.653Z testing → done (system)

