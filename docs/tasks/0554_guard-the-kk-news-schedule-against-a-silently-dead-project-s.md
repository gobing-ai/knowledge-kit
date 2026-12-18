---
schema_version: 1
name: Guard the kk news schedule against a silently dead project server (lazy gateway spawn)
status: done
template: issue
created_at: 2026-12-17T17:25:22.063Z
updated_at: "2026-12-17T23:41:32.779Z"

ac_numbering: task-local
ac_altitude: task-local
priority: P1
estimate_hours: 6
done_forced: "false"
done_reason: unforced close
---

## 0554. Guard the kk news schedule against a silently dead project server (lazy gateway spawn)

### Background

The 2026-12-17 incident report describes a missed Daily AI Voice run after an overnight gateway restart. The local Spur queue corroborates a gap between history-refresh at 23:00 PT on Dec 16 and 10:30 PT on Dec 17. The supervised project started at 10:24 under a gateway owner started at 10:17. The gap includes collect, session refresh, generation, overseas RSS and daily reporting (.spur/config.yaml:100–290). The operator reports that requesting the project URL restored service.

**Refine corrections (2026-12-17)**

- Treat the reported 23:02 restart and its initiating command as incident history. The retained queue and supervision snapshot establish timing, not who triggered it or how often it happens.
- Lazy recovery and silent downtime are valid. Explicit `spur projects start` also exists. Use a project request to preserve gateway ownership.
- Pending jobs cannot prove future registration. Observe a real future tick and exclude backfill.
- Choose an independent local guard. Reboot coverage begins when the user's gateway and LaunchAgent session are available. A short outage can still cost a tick.

### Requirements

- [x] R1. After login or gateway recovery, restore the registered knowledge-kit project without Board interaction by the next successful scheduled probe.
- [x] R2. Bound each attempt, verify project identity and database readiness, and log an actionable failure with nonzero exit on any failed check.
- [x] R3. Prove automatic recovery, one future execution and zero catch-up or duplicate jobs in an isolated Spur instance.
- [x] R4. Document opt-in installation, diagnosis, one-command recovery and removal while retaining Spur ownership of all jobs.

Exclude production restarts, automatic installation, upstream edits, schedule changes, job replay, executor credits, channel sessions and CI changes.

### Acceptance Criteria

```gherkin
Scenario: AC1 — Automatic recovery (req: R1)
  Given a disposable registered project with its server stopped and the guard scheduled
  When its gateway becomes available with no Board traffic
  Then scripts/tests/guard-news-scheduler.test.ts observes the next probe restore the expected project and ready database within 80 seconds

Scenario: AC2 — Visible failures (req: R2)
  Given a refused connection, stalled response, redirect, wrong project or unavailable database
  When scripts/tests/guard-news-scheduler.test.ts invokes the guard
  Then it records exit 1 and a timestamped stage diagnostic within the deadline plus process startup time

Scenario: AC3 — No replay (req: R3)
  Given a disposable gateway down across a minute tick
  When the guard revives it and repeats before the next tick
  Then the integration transcript shows one listening supervised project under the current gateway, no missed-tick execution and one next-tick marker with its queue row

Scenario: AC4 — Repeatable operations (req: R4)
  Given the documented setup in a disposable macOS login session
  When the operator validates and loads the rendered plist, runs the recovery command and unloads the agent
  Then the transcript shows successful recovery and removal with unchanged Spur job definitions
```

### Q&A

<!-- Clarifications and triage decisions. Keep empty if none. -->

### Design

Add `scripts/guard-news-scheduler.ts` as a Bun one-shot. No new kk API. GET `http://localhost:3070/knowledge-kit/api/project` and require HTTP 200 with path equal to the canonical checkout root. Then GET the same prefix plus `/api/health/ready` and require 200 with status ok and db connected (spur.js:350600–350613). Reject redirects. Share a 20-second deadline. Accept a loopback origin and expected root as internal test inputs only. Log timestamp, project, failing stage and safe recovery command to stderr, exit 1 on failure and 0 on success. No direct spawn, PID killing or queue writes.

Ship `scripts/launchd/ai.gobing.kk.news-guard.plist.in` with RunAtLoad, StartInterval 60, absolute Bun/script paths, checkout WorkingDirectory and persistent stderr log. Document substitutions and opt-in bootstrap/bootout in AGENTS.md. This companion shares the gateway's user session and retries through launchd even if Spur is down. Readiness proves reachability only. Verify execution separately. Preserve 0369 (G61). No prerequisite task or dependency on 0555. One worktree, no wip tasks at audit.

### Plan

1. [ ] R1–R3. Confirm Bun 1.4.3, Spur registry prefix and endpoint shapes. Build scripts/tests/guard-news-scheduler.test.ts first with loopback failure cases and a disposable HOME, registry, database, ports and unique agent label. Refuse production paths. Capture the unguarded restart gap.
2. [ ] R1–R2. Implement the one-shot and companion template. Validate rendered plist with plutil. Exercise delayed gateway availability and a second healthy probe.
3. [ ] R3. Use a harmless once-per-minute marker job. Stop only the fixture gateway across one tick, restart soon after the boundary, then capture supervisor ownership, listener, queue timestamps and marker count through the next tick. Save a redacted transcript in .spur/run/0554-guard.log and unload the fixture in teardown.
4. [ ] R4. Record the companion decision in docs/00_ADR.md, sync docs/03_ARCHITECTURE.md and document setup, log location, `bun scripts/guard-news-scheduler.ts` and removal in AGENTS.md. Run the documented drill in isolation and bun run gate before implementation verification.

### Root Cause

A registered project can remain idle after gateway replacement. The proxy calls ensureUpstream on demand (installed Spur 0.4.69 spur.js:103046,366897). The project hosts the scheduler and worker, so a job inside it cannot revive it. The scheduler computes its next target from the current time (spur.js:335499). scripts/check-scheduler-drift.ts compares historical commands and cannot trigger revival.

### Solution

Change map (worktree `knowledge-kit-dev-runall-0554-0555-7ee7`, branch `sp/dev-runall-0554-0555-7ee7`):

- `scripts/guard-news-scheduler.ts` (new, R1–R2): one-shot probe. `parseArgs` — `--origin`, `--root`, `--prefix`, `--deadline-ms` are internal test inputs; defaults `http://localhost:3070`, this checkout, `/<basename>`, 20 000 ms; anything else is a usage error (exit 1, no probe). `runGuard` — stage `project`: `GET <origin><prefix>/api/project` with `redirect: 'manual'`, requires 200, JSON, `path === realpath(root)`; stage `ready`: `GET …/api/health/ready` requires 200, `status: ok`, `db: connected`; both share one `AbortController` deadline; every failure writes `<ISO> kk-news-guard <stage> FAILED <detail> (<elapsed>ms of <deadline>ms deadline) gateway=… project=…` plus a `recovery:` line to stderr and returns exit 1. `main` maps `ok → 0`. Pure HTTP client — no spawn, no pid, no queue write; recovery is the project request itself (never `spur projects start`, which would move ownership away from the gateway).
- `scripts/launchd/ai.gobing.kk.news-guard.plist.in` (new, R4): opt-in companion template — Label `{{LABEL}}` (install as `ai.gobing.kk.news-guard`), ProgramArguments `{{BUN}} {{SCRIPT}}`, WorkingDirectory `{{ROOT}}`, RunAtLoad, StartInterval 60, stdout+stderr `{{LOG}}`. Not installed by `kk schedule install`.
- `scripts/tests/guard-fixture.ts` (new): isolated Spur instance — mkdtemp HOME, projects registry, `.spur/spur.db`, free ports, unique label; `assertDisposable` refuses the real HOME, the real registry file and port 3070; processes are killed by pid only (the real gateway shares the exact `spur.js self serve` command line).
- `scripts/tests/guard-news-scheduler.test.ts` (new, written first — red on the missing module): F1–F10 contract (redirect, wrong project, non-JSON, 502, deadline at both stages, refused connection from a real child process, recovery line, ready/db failures, defaults, usage, symlinked root, template) and AC1 (guard alone revives the registered idle project under an isolated gateway).
- `scripts/tests/guard-news-scheduler.drill.ts` (new, R3/R4 transcript): phases A–E, saves nothing itself — run with `| tee .spur/run/0554-guard.log`.
- `docs/00_ADR.md` ADR-071 (companion decision), `docs/03_ARCHITECTURE.md` §"kk news schedule guard", `AGENTS.md` §"The kk news schedule guard is opt-in" (render, lint, bootstrap, diagnose, one-command recovery, bootout).

Review + remediation (pipeline attempts 1–2):
- F-1 (P2) default prefix: `defaultPrefix` = slug of `.spur/config.yaml` `name` (Spur's `entry.prefix ?? /<slug(name)>`), directory-name fallback; F11 regression in `scripts/tests/guard-news-scheduler.test.ts`. A worktree checkout now fails *correctly* with `wrong project` (exit 1) rather than probing an unregistered prefix.
- F-5 (P3) test tier: the fixture-spawning F7/F8 suite moved to `scripts/tests/guard-news-scheduler.heavy.test.ts` (heavy tier, `scripts/test-suites.ts`; task 0429 split); `bunfig.toml` `coveragePathIgnorePatterns` ignores the heavy-only `scripts/tests/guard-fixture.ts`. Fast file still covers the guard at 99% lines.
- F-6 (P3) docs: `AGENTS.md` names the fast/heavy/drill files per role.
- Review evidence rule: behavior-bearing AC rows need executed evidence (`test:`/`command:`), and in the deferred worktree mode the only executed rows are the light-gate receipt's. Root-level `scripts/` is outside every Bun workspace, so the light gate selected "related tests: 0"; `builder.scopeTestMap` in `.spur/config.yaml` now maps the guard script/fixture/test to `scripts/tests/guard-news-scheduler.test.ts` (receipt row `test:scripts`).
- Evidence: `spur self exec check` exit 0 (lint, 60 pre rules, 7382 pass / 0 fail, 3 post rules) — `.spur/run/0554-remediate-check-2.log`.

Rationale: the gateway already owns lazy revival (`ensureUpstream` on the first request through a project prefix); the only missing piece is a periodic request that does not need Board traffic, plus a log line when it fails. A LaunchAgent rather than a kk schedule job because a job inside the project cannot revive the project (Root Cause) and launchd retries even while Spur is down. Readiness proves reachability only; execution is verified separately (`kk news` run evidence).

Out of scope, untouched: production restarts, automatic installation, upstream spur edits, schedule/job definitions, job replay, CI.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | scripts/tests/guard-news-scheduler.heavy.test.ts:23, scripts/tests/guard-news-scheduler.drill.ts:124 |
| R2 | MET | scripts/guard-news-scheduler.ts:115, scripts/guard-news-scheduler.ts:126, scripts/guard-news-scheduler.ts:130, scripts/tests/guard-news-scheduler.test.ts:141, scripts/tests/guard-news-scheduler.test.ts:230, scripts/tests/guard-news-scheduler.test.ts:251, scripts/tests/guard-news-scheduler.test.ts:265 |
| R3 | MET | scripts/tests/guard-news-scheduler.drill.ts:222, scripts/tests/guard-news-scheduler.drill.ts:229, scripts/tests/guard-news-scheduler.drill.ts:236, scripts/tests/guard-news-scheduler.drill.ts:243 |
| R4 | MET | AGENTS.md:251, AGENTS.md:274, docs/00_ADR.md:2405, docs/03_ARCHITECTURE.md:911, scripts/tests/guard-news-scheduler.test.ts:380 |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | command | bun scripts/lint-changed.ts .spur/config.yaml bunfig.toml scripts/guard-news-scheduler.ts scripts/launchd/ai.gobing.kk.news-guard.plist.in scripts/test-suites.ts scripts/tests/guard-fixture.ts scripts/tests/guard-news-scheduler.drill.ts scripts/tests/guard-news-scheduler.heavy.test.ts scripts/tests/guard-news-scheduler.test.ts (PASS), bun run test-pre-check (PASS), bun scripts/test-changed.ts scripts tests/guard-news-scheduler.heavy.test.ts tests/guard-news-scheduler.test.ts (PASS) |
| AC2 | MET | command | bun scripts/lint-changed.ts .spur/config.yaml bunfig.toml scripts/guard-news-scheduler.ts scripts/launchd/ai.gobing.kk.news-guard.plist.in scripts/test-suites.ts scripts/tests/guard-fixture.ts scripts/tests/guard-news-scheduler.drill.ts scripts/tests/guard-news-scheduler.heavy.test.ts scripts/tests/guard-news-scheduler.test.ts (PASS), bun run test-pre-check (PASS), bun scripts/test-changed.ts scripts tests/guard-news-scheduler.heavy.test.ts tests/guard-news-scheduler.test.ts (PASS) |
| AC3 | MET | command | bun scripts/lint-changed.ts .spur/config.yaml bunfig.toml scripts/guard-news-scheduler.ts scripts/launchd/ai.gobing.kk.news-guard.plist.in scripts/test-suites.ts scripts/tests/guard-fixture.ts scripts/tests/guard-news-scheduler.drill.ts scripts/tests/guard-news-scheduler.heavy.test.ts scripts/tests/guard-news-scheduler.test.ts (PASS), bun run test-pre-check (PASS), bun scripts/test-changed.ts scripts tests/guard-news-scheduler.heavy.test.ts tests/guard-news-scheduler.test.ts (PASS) |
| AC4 | MET | command | bun scripts/lint-changed.ts .spur/config.yaml bunfig.toml scripts/guard-news-scheduler.ts scripts/launchd/ai.gobing.kk.news-guard.plist.in scripts/test-suites.ts scripts/tests/guard-fixture.ts scripts/tests/guard-news-scheduler.drill.ts scripts/tests/guard-news-scheduler.heavy.test.ts scripts/tests/guard-news-scheduler.test.ts (PASS), bun run test-pre-check (PASS), bun scripts/test-changed.ts scripts tests/guard-news-scheduler.heavy.test.ts tests/guard-news-scheduler.test.ts (PASS) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

<!-- Links to failing logs, related issues, tasks, docs, or external references. -->

### History

- 2026-12-17T23:08:56.378Z todo → wip (system)
- 2026-12-17T23:41:31.962Z wip → testing (system)
- 2026-12-17T23:41:32.772Z testing → done (system)

