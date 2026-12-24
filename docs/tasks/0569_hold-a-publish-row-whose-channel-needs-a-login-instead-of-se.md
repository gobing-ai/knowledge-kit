---
schema_version: 1
name: Hold a publish row whose channel needs a login instead of sending and retrying it
status: done
template: feature-impl
created_at: 2026-12-24T20:29:39.318Z
updated_at: "2026-12-24T21:17:56.378Z"
feature_id: E99
priority: P1
tags:
  - publish
  - session
estimate_hours: 5

dependencies: ["0568"]
done_forced: "false"
done_reason: unforced close
---

## 0569. Hold a publish row whose channel needs a login instead of sending and retrying it

### Background

Implements: R4 — A row with a login-required channel is held without opening a browser or retrying; R5 — A held row is sent once the operator logs in and retries the window; R6 — A row with an unconfirmed channel check is still sent.

On 2026-12-22 the window check had already reported shipinhao as not ready, yet the row was sent and retried and hit the login page four times. The check is warn-only today. Runs after the honest-check task, which supplies `reason`.

Rubric: E5 D1 L1 C1 R1 = 9 → own task (send path, different rollback boundary).

### Requirements

- [x] R1. `probePlugin`, `kk plugin check` and `check.<window>.json` pass `reason` through; a verdict without one is `unconfirmed`.
- [x] R2. Send gives a non-dummy `login-required` row a failed receipt with `effect: none` and starts no plugin process, on the first pass and on the automatic retry.
- [x] R3. The receipt names the login command and the retry command.
- [x] R4. `kk news publish --retry` checks again first, so a login releases the row.
- [x] R5. An `unconfirmed` row, or a missing or unreadable check file, never holds a row.

### Acceptance Criteria

- [x] AC1 — A row with a login-required channel is held without opening a browser or retrying
- [x] AC2 — A held row is sent once the operator logs in and retries the window
- [x] AC3 — A row with an unconfirmed channel check is still sent

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

### Design

Design SSOT: `docs/design/kk-session-durability.md` §3.

Approach: `sendPublishMatrix` reads `check.<window>.json` once and passes `sendRows` a `holdReason` callback. A held non-dummy row takes the existing failed, no-effect receipt path without spawning.

Rejected: returning `{error}` from `preparePayload` (it changes the payload identity, so an already-succeeded row would become a reconciliation failure on a rerun); a new `held` ledger state (the desk, settle and retry would all have to learn it); holding unconfirmed rows (a flaky probe would block a healthy channel).

Invariant: rows on other channels are unaffected.

Integrated proof (AC1–AC3): `publish-check` → `publish-send` → automatic retry → login → `--retry`, using fixture plugins that log each start. Command: `bun test apps/cli/tests/publish-session-hold.e2e.test.ts`. Evidence: that tracked test and its start-log assertions.

### Plan

1. Write the e2e with spawn-logging fixture plugins and confirm it fails today
2. Carry `reason` through the probe and the check file
3. Hold in `preparePayload`
4. Update `docs/04_DESIGN.md`
5. Run the e2e and the publish-matrix suites

### Solution

| Site | Change |
| --- | --- |
| `apps/cli/src/publish-matrix.ts:1134` | The check file carries the probe's `reason` |
| `apps/cli/src/publish-matrix.ts:1213` | Reads the window's check file once; only `login-required` holds, and a missing or invalid file holds nothing |
| `apps/cli/src/publish-matrix.ts:2023` | Passes the hold to the shared send loop and prints it |
| `apps/cli/src/publish-core.ts:371` | Optional `holdReason` on the send options; the itc sender does not set it |
| `apps/cli/src/publish-core.ts:526` | Asked after the already-delivered checks, for real rows only; reuses the failed, `effect: none` receipt |
| `apps/cli/tests/publish-session-hold.e2e.test.ts:1` | Four cases with spawn-logging fixture plugins; the hold case failed before the change |
| `apps/cli/tests/publish-matrix.test.ts:1589` | Expected check record gains `reason: 'unconfirmed'` (R1) |
| `docs/04_DESIGN.md:3972` | Check-file shape and the hold rule |

The operator retry needed no code: `kk news publish --retry` already re-runs plan → check → send, so a login releases the row.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | apps/cli/src/publish-matrix.ts:1134 |
| R2 | MET | apps/cli/src/publish-core.ts:526 |
| R3 | MET | apps/cli/src/publish-matrix.ts:1213 |
| R4 | MET | apps/cli/src/commands/content-launch.ts:685 |
| R5 | MET | apps/cli/src/publish-matrix.ts:1213 |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | command | bun scripts/test-changed.ts apps/cli tests/commands/plugin-check.test.ts tests/commands/plugin.test.ts tests/invoke.test.ts tests/plugin-output.test.ts tests/publish-core.test.ts tests/publish-matrix-0330.test.ts tests/publish-matrix-0331.test.ts tests/publish-matrix-0332.test.ts tests/publish-matrix-0333.test.ts tests/publish-matrix-0431.test.ts tests/publish-matrix-0432.test.ts tests/publish-matrix-send-repair.test.ts tests/publish-matrix-stage.test.ts tests/publish-matrix-tier0-cover.test.ts tests/publish-matrix.test.ts tests/publish-session-hold.e2e.test.ts (PASS) |
| AC2 | MET | command | bun scripts/test-changed.ts apps/cli tests/commands/plugin-check.test.ts tests/commands/plugin.test.ts tests/invoke.test.ts tests/plugin-output.test.ts tests/publish-core.test.ts tests/publish-matrix-0330.test.ts tests/publish-matrix-0331.test.ts tests/publish-matrix-0332.test.ts tests/publish-matrix-0333.test.ts tests/publish-matrix-0431.test.ts tests/publish-matrix-0432.test.ts tests/publish-matrix-send-repair.test.ts tests/publish-matrix-stage.test.ts tests/publish-matrix-tier0-cover.test.ts tests/publish-matrix.test.ts tests/publish-session-hold.e2e.test.ts (PASS) |
| AC3 | MET | command | bun scripts/test-changed.ts apps/cli tests/commands/plugin-check.test.ts tests/commands/plugin.test.ts tests/invoke.test.ts tests/plugin-output.test.ts tests/publish-core.test.ts tests/publish-matrix-0330.test.ts tests/publish-matrix-0331.test.ts tests/publish-matrix-0332.test.ts tests/publish-matrix-0333.test.ts tests/publish-matrix-0431.test.ts tests/publish-matrix-0432.test.ts tests/publish-matrix-send-repair.test.ts tests/publish-matrix-stage.test.ts tests/publish-matrix-tier0-cover.test.ts tests/publish-matrix.test.ts tests/publish-session-hold.e2e.test.ts (PASS) |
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

- 2026-12-24T21:10:43.945Z todo → wip (system)
- 2026-12-24T21:17:53.953Z wip → testing (system)
- 2026-12-24T21:17:56.195Z testing → done (system)

