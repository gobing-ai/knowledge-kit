---
schema_version: 1
id: "E99"
name: "Publish session durability and opt-in Patchright driver"
status: done
priority: P2
tags: []
created_at: "2026-12-24T20:16:43.795Z"
updated_at: "2026-12-24T22:55:23.659Z"
---

# E99: Publish session durability and opt-in Patchright driver

## Goal

Keep unattended publishing from failing on dead logins: visit sessions often enough to keep alive the ones that can be, warn the operator in the evening about the ones that cannot, report a signed-out channel truthfully, and hold its publish until login. Then offer Patchright as an opt-in browser driver that can be trialled on shipinhao without affecting any other channel or the default daily run.

## Scope

### In Scope
- Refresh cadence per channel: shipinhao at most 4 h apart including shortly after midnight; weibo, threads and linkedin unchanged; jike left out until it has a profile.
- An evening check around 21:00 with one notification listing logins that will not last until the 04:30 run, including the planned wechatmp re-login every 2–3 days.
- A check result that separates login-required from unconfirmed, and a session snapshot re-saved after a verified adapter check.
- Holding a channel's publish while its login is known to be dead, with no automatic retry; unconfirmed checks still send.
- `KK_BROWSER_DRIVER` with Playwright as default and Patchright (1.55.x) allowed for shipinhao only, proven on throwaway profiles.

### Out of Scope
- Any xiaohongshu automation, or Patchright support for channels other than shipinhao.
- Creating a jike profile, or performing any login on the operator's behalf.
- Moving channels to official APIs.
- Making Chrome or Patchright the default.
- Syncing the installed package or restarting the live scheduler without separate operator approval.

## Acceptance Criteria

```gherkin
Feature: Publish session durability and opt-in Patchright driver

  @core
  Scenario: R1 — A check that lands on the login page reports login-required even if someone scans during it
    # covers: I6
    Given a channel whose saved login is dead
    When its session check opens the login page and someone completes a sign-in before the check ends
    Then the check reports login-required and exits nonzero
    And `kk bot refresh` does not record a refresh for that channel

  @core
  Scenario: R2 — A page that never confirms either state is reported as unconfirmed
    # covers: I6, I14
    Given a channel page that shows neither its login page nor its signed-in console
    When the session check runs out of time
    Then the check reports unconfirmed, distinct from login-required

  @core
  Scenario: R3 — A verified adapter check re-saves the session snapshot
    # covers: I7
    Given a channel that uses a session snapshot and has a live login
    When its adapter check verifies the session
    Then `storage-state.json` is replaced with the current session state
    And a check that is not verified leaves the previous snapshot byte-unchanged

  @core
  Scenario: R4 — A row with a login-required channel is held without opening a browser or retrying
    # covers: I8
    Given a publish window whose own session check reported a channel as login-required
    When the window is sent, including its automatic retry pass
    Then that channel's row gets a failed receipt with effect none that names the login command
    And no publish browser is launched for that row
    And the other rows in the window are sent as configured

  @core
  Scenario: R5 — A held row is sent once the operator logs in and retries the window
    # covers: I8
    Given a held row whose channel has since been signed in
    When the operator runs the window again with `--retry`
    Then the new session check passes and the held row is dispatched once

  @core
  Scenario: R6 — A row with an unconfirmed channel check is still sent
    # covers: I14
    Given a publish window whose session check reported a channel as unconfirmed
    When the window is sent
    Then that channel's row is dispatched as it is today

  @core
  Scenario: R7 — Scheduled refresh visits each channel at its own cadence
    # covers: I1, I3, I4
    Given the project scheduler configuration
    When the refresh schedule is evaluated over one day
    Then shipinhao visits are at most 4 hours apart and include one between 00:00 and 01:00
    And weibo, threads and linkedin are refreshed twice a day at their existing times
    And jike is not scheduled

  @core
  Scenario: R8 — The evening check sends one notification listing logins that will not last until morning
    # covers: I2, I5, I15
    Given shipinhao is signed out and the last wechatmp login will be more than 2.5 days old at 04:30
    When the evening check runs around 21:00
    Then exactly one notification is sent, naming both channels and their login commands
    And a channel is never listed only because its stored `expiresAt` has passed

  @core
  Scenario: R9 — The evening check stays silent when every login will last until morning
    # covers: I5, I15
    Given every checked login is live and young enough to last until 04:30
    When the evening check runs
    Then no notification is sent and the check exits 0

  @core
  Scenario: R10 — Shipinhao can run on Patchright by setting the driver
    # covers: I9, I10, I13
    Given `KK_BROWSER_DRIVER=patchright` and a throwaway profile
    When the launcher end-to-end check opens, closes and reopens that profile with the shipinhao launcher
    Then Patchright drives the browser and saved cookies survive the reopen
    And the `navigator.webdriver` init script is not installed
    And the installed `patchright` version is pinned to 1.55.x

  @core
  Scenario: R11 — Channels other than shipinhao refuse the Patchright driver
    # covers: I12
    Given `KK_BROWSER_DRIVER=patchright`
    When xhs or any other channel without Patchright support launches a browser
    Then it refuses before any browser starts, with an error naming the driver setting

  @core
  Scenario: R12 — The driver choice reaches plugin processes without spreading between plugins
    # covers: I11, I12
    Given `KK_BROWSER_DRIVER=patchright` in the shipinhao plugin configuration only
    When `kk` starts the shipinhao plugin and another publish plugin
    Then the shipinhao process receives the setting and the other process does not

  @core
  Scenario: R13 — Playwright stays the default and unknown drivers are refused
    # covers: I9
    Given `KK_BROWSER_DRIVER` is unset, empty or an unknown value
    When a channel launches a browser
    Then unset and empty use Playwright as today
    And an unknown value is refused with the list of accepted values
```

## Tasks

<!-- AUTO-GENERATED by spur feature refresh -->
| WBS | Task | Status |
| --- | ---- | ------ |
| 0570 | Refresh each channel at its own cadence and warn once in the evening about expiring logins | done |
| 0568 | Report login-required honestly and re-save the session snapshot after a verified check | done |
| 0569 | Hold a publish row whose channel needs a login instead of sending and retrying it | done |
| 0571 | Add the opt-in Patchright driver for shipinhao and run the integrated E99 proof | done |
<!-- END AUTO-GENERATED -->

## Notes

## History

- 2026-12-24T21:08:04.111Z backlog → active (system)
- 2026-12-24T22:34:16.497Z active → verifying (system)
- 2026-12-24T22:55:23.659Z verifying → done (system)

