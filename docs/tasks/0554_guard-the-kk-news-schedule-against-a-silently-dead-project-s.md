---
schema_version: 1
name: Guard the kk news schedule against a silently dead project server (lazy gateway spawn)
status: todo
template: issue
created_at: 2026-12-17T17:25:22.063Z
updated_at: "2026-12-17T18:46:50.528Z"

ac_numbering: task-local
ac_altitude: task-local
priority: P1
estimate_hours: 6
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

- [ ] R1. After login or gateway recovery, restore the registered knowledge-kit project without Board interaction by the next successful scheduled probe.
- [ ] R2. Bound each attempt, verify project identity and database readiness, and log an actionable failure with nonzero exit on any failed check.
- [ ] R3. Prove automatic recovery, one future execution and zero catch-up or duplicate jobs in an isolated Spur instance.
- [ ] R4. Document opt-in installation, diagnosis, one-command recovery and removal while retaining Spur ownership of all jobs.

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

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: regression command(s), outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to failing logs, related issues, tasks, docs, or external references. -->

### History
