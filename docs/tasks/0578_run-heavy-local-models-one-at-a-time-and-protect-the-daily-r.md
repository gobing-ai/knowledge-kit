---
schema_version: 1
name: Run heavy local models one at a time and protect the daily run
status: todo
template: feature-impl
created_at: 2026-12-29T06:52:30.835Z
updated_at: "2026-12-29T06:53:11.809Z"
feature_id: B81
priority: P1
tags:
  - job
  - queue
  - news
estimate_hours: 8

dependencies: ["0577"]
---

## 0578. Run heavy local models one at a time and protect the daily run

### Background

Nothing stops two agents from loading heavy local models at the same time, or from holding the machine when the daily run starts at 04:30.

Implements: R3 — Heavy local models run one at a time on the machine; R4 — An agent job cannot delay the daily run; R11 — A job that dies releases its slot.

Current code:
- Atomic lock claim that its owner can renew: `packages/kk-store/src/dao/locks.ts:15`
- Supervisor heartbeat and deadline: `apps/cli/src/job-supervisor.ts:85`, `apps/cli/src/job-supervisor.ts:138`
- Deadline fixed at submit: `apps/cli/src/job.ts:174`
- Cleanup and lost-supervisor check: `apps/cli/src/job.ts:345`, `apps/cli/src/job.ts:433`
- Daily launch and the call that runs its workflow: `apps/cli/src/commands/content-launch.ts:354`, `apps/cli/src/commands/content-launch.ts:454`

Runs after the job kinds task, because only voice and image jobs need the slot. It changes the daily launch, so it can be reverted alone. Rubric: E8 D2 L4 C1 R1 = 16 → separate task (own rollback boundary).

### Requirements

- [ ] R1. One `local-model` lock in the configured works root's `kk.db` admits one heavy local job at a time. Hosted and Colab jobs do not take it.
- [ ] R2. A waiting job reports `pending` with a message, keeps sending heartbeats, can be cancelled, and starts its deadline only when it gets the slot.
- [ ] R3. A job starts only if its full deadline ends before the next `jobs.protected_start` (default `04:30`), or after that day's run has released the slot.
- [ ] R4. `kk news generate` takes the slot at launch and releases it at the end, including on failure. It cancels a job that still holds the slot and never waits for one.
- [ ] R5. When a holder dies, the next waiter first cleans up the dead job, then takes the slot.
- [ ] R6. An invalid `jobs.protected_start` is refused with exit 2, naming the setting.

### Acceptance Criteria

- [ ] AC1 — Heavy local models run one at a time on the machine (req: R1; R2)
- [ ] AC2 — An agent job cannot delay the daily run (req: R3; R4; R6)
- [ ] AC3 — A job that dies releases its slot (req: R5)

Evidence: `bun test apps/cli/tests/generation-jobs-mcp.e2e.test.ts` shows from process start and end times that local renders never overlap, and that the daily launch starts with a job still running.

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

### Design

Follow [docs/design/generation-jobs-over-mcp.md](../design/generation-jobs-over-mcp.md) §3.2.

- **Chosen:** the existing lock table with a 60-second claim, renewed with the supervisor heartbeat.
- **Rejected:** a queue service or a lock file per model; making the daily run wait, which Robin declined when he accepted ADR-074.
- **Invariants:** the daily run starts even if the cancel or the lock fails, and it logs the failure. The slot is released only by its owner.
- **Known limit:** a render started directly with `kk executor run` does not take the slot.
- **Same commit:** `docs/04_DESIGN.md` §1.16 and §2 for `jobs.protected_start`.

### Plan

1. Extend `apps/cli/tests/generation-jobs-mcp.e2e.test.ts` with failing checks: two local jobs, a hosted job beside a local one, a killed holder, a job that cannot finish before the protected time, and a daily launch while a job holds the slot. Use a controlled clock and a stub daily workflow.
2. Take, renew and release the slot in the supervisor, and set the deadline when the job starts.
3. Clean up a dead holder before taking its slot.
4. Add the protected start check.
5. Take and release the slot in the daily launch, cancelling a job that holds it.
6. Run `bun test apps/cli/tests/generation-jobs-mcp.e2e.test.ts`, then `bun run gate`. After landing, sync the installed scripts and CLI bundle as AGENTS.md describes, before the next 04:30 run.

### Solution

<!-- Change map — HOW/WHERE. A `file:line` table of every touched site, one sentence each; ≤8-line snippets only for non-obvious logic. NO full-function dumps. (Filled at `wip`/`testing`.) -->

### Testing

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

- Feature: B81

### History
