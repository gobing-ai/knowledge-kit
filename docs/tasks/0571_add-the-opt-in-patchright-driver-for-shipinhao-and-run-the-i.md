---
schema_version: 1
name: Add the opt-in Patchright driver for shipinhao and run the integrated E99 proof
status: done
template: feature-impl
created_at: 2026-12-24T20:29:39.319Z
updated_at: "2026-12-24T22:13:45.587Z"
feature_id: E99
priority: P2
tags:
  - publish
  - browser
estimate_hours: 6

dependencies: ["0568", "0569", "0570"]
done_forced: "false"
done_reason: unforced close
---

## 0571. Add the opt-in Patchright driver for shipinhao and run the integrated E99 proof

### Background

Implements: R10 — Shipinhao can run on Patchright by setting the driver; R11 — Channels other than shipinhao refuse the Patchright driver; R12 — The driver choice reaches plugin processes without spreading between plugins; R13 — Playwright stays the default and unknown drivers are refused.

Robin approved the `patchright` dependency (pinned 1.55.x) and shipinhao as the only allowed channel. Patchright is not expected to fix any measured failure; it is a reversible experiment. xhs stays refused. Runs last, after the three session tasks.

Rubric: E6 D1 L3 C1 R1 = 12 → own task (new dependency, separate rollback).

### Requirements

- [x] R1. `KK_BROWSER_DRIVER` accepts `playwright` (default, also when empty) and `patchright`; any other value is refused with the accepted values.
- [x] R2. A launcher refuses `patchright` unless its caller opted in, before claiming a lease or touching the profile; only shipinhao opts in.
- [x] R3. Patchright skips the `navigator.webdriver` init script; the other launch options stay.
- [x] R4. The variable reaches the shipinhao plugin process and is not copied from one plugin to its siblings.
- [x] R5. `patchright` 1.55.x is pinned exactly beside `playwright`, loaded lazily and external to the `kk` bundle.
- [x] R6. The full E99 proof set passes on the integrated tree.

### Acceptance Criteria

- [x] AC1 — Shipinhao can run on Patchright by setting the driver
- [x] AC2 — Channels other than shipinhao refuse the Patchright driver
- [x] AC3 — The driver choice reaches plugin processes without spreading between plugins
- [x] AC4 — Playwright stays the default and unknown drivers are refused

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

### Design

Design SSOT: `docs/design/kk-session-durability.md` §5–§6.

Approach: the launcher factory takes the drivers its caller supports, because the launcher knows only the profile directory, not the channel.

Rejected: `KK_BROWSER_CHANNEL=patchright` (that variable picks the browser, not the driver); a channel allowlist inside the harness (it would have to know plugin names).

Invariant: with the variable unset, launches behave as today.

Integrated proof (AC1–AC4): the launcher round trip on both drivers with throwaway profiles, plus shipinhao's fixture flow under Patchright. Command: `bun run e2e:launcher` in `packages/publish-harness` with `KK_BROWSER_DRIVER` set. Evidence: `.spur/run/e2e/E99-launcher-playwright.json` and `E99-launcher-patchright.json`. Then re-run the proofs of the three earlier tasks and `bun run gate` on the integrated tree, before feature certification. No live channel is used.

### Plan

1. Read the Patchright docs for the pinned version
2. Write failing tests for the default, refusal and env routing
3. Add the pinned dependency and the bundle external
4. Add the driver choice and the shipinhao opt-in
5. Check shipinhao's `evaluate` calls under Patchright's isolated context
6. Run the launcher e2e on both drivers
7. Update `docs/03_ARCHITECTURE.md` and `docs/04_DESIGN.md`
8. Run every E99 proof and `bun run gate`

### Solution

| Site | Change |
| --- | --- |
| `packages/publish-harness/src/browser.ts:369` | Resolves `KK_BROWSER_DRIVER`: default Playwright, unknown values refused with the accepted list, `patchright` refused unless the launcher supplied a loader (R1, R2) |
| `packages/publish-harness/src/browser.ts:408` | Runs before the lease claim and before the profile is touched (R2) |
| `packages/publish-harness/src/browser.ts:513` | The `navigator.webdriver` init script is installed on Playwright only (R3) |
| `packages/publish-harness/src/browser.ts:581` | Opted-in launcher with a lazy `import('patchright')` (R2, R5) |
| `plugins/publishings/shipinhao-pub/src/flow.ts:1058`, `plugins/publishings/shipinhao-pub/src/profile-check.ts:27` | shipinhao, the only opt-in (R2) |
| `package.json:21`, `apps/cli/package.json:61`, `packages/publish-harness/package.json:27`, `plugins/publishings/shipinhao-pub/package.json:18` | Exact pin 1.55.2 through the catalog; the shipinhao entry is a dev dependency for its fixture (R5) |
| `apps/cli/package.json:42`, `scripts/bundle-plugins.ts:178` | Kept external to the `kk` bundle and the plugin bundles (R5) |
| `apps/cli/tests/invoke.test.ts:831` | Pins env routing; `pluginProcessEnv` already did it, so no source change (R4) |
| `packages/publish-harness/tests/browser.test.ts:1140` | Four launcher cases: default, opt-in, refusal, unknown value (R1–R3) |
| `packages/publish-harness/scripts/e2e-launcher-session.ts:41` | Cookie round trip on either driver, plus what a page sees of `navigator.webdriver` (R3, R6) |
| `plugins/publishings/shipinhao-pub/tests/fixtures/shipinhao-pub-dom-runner.ts:66`, `plugins/publishings/shipinhao-pub/tests/fixtures/shipinhao-pub-dom-runner.ts:81` | The 16 fixture scenarios replay on either driver. Bindings now register before request handlers, and the never-root case removes the shadow root for real instead of faking a getter (R6) |
| `docs/03_ARCHITECTURE.md:880`, `docs/04_DESIGN.md:2635` | Surface and mechanism |
| `apps/cli/tests/commands/stage.test.ts:315` | Its fixture build mirrors the production external list, so it needed `patchright` too (R5) |
| `scripts/session-evening-check.ts:92`, `scripts/tests/session-evening-check.test.ts:160` | The integrated gate found 0570's live wiring below the 90% per-file coverage floor; it is now a function tested against stub `kk` and `osascript` binaries (R6) |

Why 1.55.2 and not 1.55.3: 1.55.3 needs Chromium revision 1193, while Playwright 1.55.0 and Patchright 1.55.2 both use 1187, so no second browser download is needed.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | packages/publish-harness/src/browser.ts:373, packages/publish-harness/src/browser.ts:376 |
| R2 | MET | packages/publish-harness/src/browser.ts:378, packages/publish-harness/src/browser.ts:408, plugins/publishings/shipinhao-pub/src/flow.ts:1058, plugins/publishings/shipinhao-pub/src/profile-check.ts:27 |
| R3 | MET | packages/publish-harness/src/browser.ts:513 |
| R4 | MET | apps/cli/tests/invoke.test.ts:831 |
| R5 | MET | package.json:21, apps/cli/package.json:42, scripts/bundle-plugins.ts:178, packages/publish-harness/src/browser.ts:583 |
| R6 | MET | .spur/run/e2e/E99-launcher-patchright.json:1, .spur/run/e2e/E99-launcher-playwright.json:1, .spur/run/e2e/E99-session-check.json:1 |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | command | bun scripts/test-changed.ts packages/publish-harness tests/browser-anti-detection.test.ts tests/browser.test.ts (PASS) |
| AC2 | MET | command | bun scripts/test-changed.ts packages/publish-harness tests/browser-anti-detection.test.ts tests/browser.test.ts (PASS) |
| AC3 | MET | command | bun scripts/test-changed.ts apps/cli tests/commands/plugin-check.test.ts tests/commands/plugin.test.ts tests/commands/stage.test.ts tests/invoke.test.ts tests/plugin-output.test.ts tests/publish-core.test.ts tests/publish-matrix-0330.test.ts tests/publish-matrix-0331.test.ts tests/publish-matrix-0332.test.ts tests/publish-matrix-0333.test.ts tests/publish-matrix-0431.test.ts tests/publish-matrix-0432.test.ts tests/publish-matrix-send-repair.test.ts tests/publish-matrix-stage.test.ts tests/publish-matrix-tier0-cover.test.ts tests/publish-matrix.test.ts tests/publish-session-hold.e2e.test.ts (PASS) |
| AC4 | MET | command | bun scripts/test-changed.ts packages/publish-harness tests/browser-anti-detection.test.ts tests/browser.test.ts (PASS) |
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

- 2026-12-24T22:10:09.790Z todo → wip (system)
- 2026-12-24T22:13:43.878Z wip → testing (system)
- 2026-12-24T22:13:45.450Z testing → done (system)

