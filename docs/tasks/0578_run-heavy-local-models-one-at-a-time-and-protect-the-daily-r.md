---
schema_version: 1
name: Run heavy local models one at a time and protect the daily run
status: todo
template: feature-impl
created_at: 2026-12-29T06:52:30.835Z
updated_at: "2026-12-29T07:14:57.235Z"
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

**Refine corrections (2026-12-28)**
- "After that day's run has released the slot" cannot be checked: releasing deletes the lock row, so nothing records it → replaced by a 10-minute quiet window after the protected start; after that the lock itself keeps jobs waiting.
- "The next waiter cleans up the dead job" → `acquire` takes an expired claim without saying whose it was → the lock owner is the job id, and the waiter reads `current()` first.
- "Starts its deadline when it gets the slot" → `deadline_at` is written at submit and nothing updates it → needs one new DAO method.
- The heartbeat and the SIGTERM handler start after `markRunning` today → they must start before the wait, or a waiting job looks lost and cannot be cancelled cleanly. `heartbeat` already accepts `pending` rows.

### Requirements

- [ ] R1. One `local-model` lock admits one heavy local job at a time. Hosted and Colab jobs do not take it. It lives in the `kk.db` of the configured absolute `works_dir`, or of the job's own works root when none is configured.
- [ ] R2. A waiting job reports `pending` with a message, keeps sending heartbeats, can be cancelled, and starts its deadline only when it gets the slot.
- [ ] R3. A local job starts only if its full deadline ends before the next `jobs.protected_start` (local time, default `04:30`), and never within the 10 minutes after it. While the daily run holds the slot, it waits.
- [ ] R4. `kk news generate` takes the slot at launch and releases it when generation ends, including on failure. It cancels a job that still holds the slot and never waits for that job's render. If the cancel or the lock fails, it logs the failure and starts anyway. `--dry-run` does not touch the slot.
- [ ] R5. When a holder dies, the next waiter first cleans up the dead job, then takes the slot. If cleanup is incomplete, it keeps waiting.
- [ ] R6. An invalid `jobs.protected_start` is refused with exit 2, naming the setting.

Out of scope: renders started with `kk executor run`, workflows resumed outside `kk news generate`, a queue order between waiters, and other content types' launches.

### Acceptance Criteria

- [ ] AC1 — Heavy local models run one at a time on the machine (req: R1; R2)
- [ ] AC2 — An agent job cannot delay the daily run (req: R3; R4; R6)
- [ ] AC3 — A job that dies releases its slot (req: R5)

Evidence: `bun test apps/cli/tests/generation-jobs-mcp.e2e.test.ts` shows from process start and end times that local renders never overlap, and that the daily launch starts with a job still running.

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

#### Q&A entry — 2026-12-29T07:11:55.633Z

- **Closed: what counts as local?** Every voice engine except `gemini`, and any image job whose resolved provider or explicit fallback list contains `h3-local`. `fallback: true` never reaches `h3-local` (`plugins/generations/image-gen/src/providers/types.ts:117`). An image job with no provider counts as local only when `IMAGE_GEN_PROVIDER=h3-local`.
- **Closed: does the daily run cancel an operator's own job too?** Yes. The slot has one rule, and Robin accepted losing the job's work in ADR-074.
- **Closed: what if the daily launcher dies while its workflow continues?** Its claim expires after 60 seconds and a job may start beside it. Accepted; the 10-minute window covers the usual early failures.
- **Closed: queue order.** None. Waiters poll and the first to claim wins. Add ordering if starvation is ever seen.

#### Q&A entry — 2026-12-29T07:14:55.806Z

- **Closed: what counts as local?** Every voice engine except `gemini`, and any image job whose resolved provider or explicit fallback list contains `h3-local`. `fallback: true` never reaches `h3-local` (`plugins/generations/image-gen/src/providers/types.ts:117`). An image job with no provider counts as local only when `IMAGE_GEN_PROVIDER=h3-local`.
- **Closed: does the daily run cancel an operator's own job too?** Yes, because the slot has one rule. ADR-074 was accepted for agent jobs; extending it to operator jobs is a refine decision, reported to Robin on 2026-12-28. To exempt them, the daily launch would skip the cancel and start without the slot.
- **Closed: what if the daily launcher dies while its workflow continues?** Its claim expires after 60 seconds and a job may start beside it. Accepted; the 10-minute window covers the usual early failures.
- **Closed: queue order.** None. Waiters poll and the first to claim wins. Add ordering if starvation is ever seen.

### Design

Follow [docs/design/generation-jobs-over-mcp.md](../design/generation-jobs-over-mcp.md) §3.2.

**Where.** New `apps/cli/src/local-slot.ts`; both the supervisor and the daily launch use it.

- Constants: `LOCAL_SLOT = 'local-model'`, `LOCAL_SLOT_TTL_MS = 60_000`, `PROTECTED_QUIET_MS = 600_000`, `SLOT_POLL_MS = 5_000`.
- `needsLocalSlot(kind, target, imageGen, env): boolean` applies the rule in Q&A. Add `"local": false` to `gemini` in `voice-engines.json`; the registry reader treats a missing value as `true`, so a new engine is safe by default.
- `protectedStart(config): { hour, minute }` accepts `HH:MM`, otherwise a `JobUsageError` that names `jobs.protected_start`. `submit` calls it, so a bad value fails before a job exists.
- `mayStart(now, deadlineMs, start): boolean` is true when `now` is not in `[start, start + PROTECTED_QUIET_MS)` and `now + deadlineMs` is at or before the next start. Use local `Date` fields, so a DST change moves with the clock.

**Supervisor order.** `claimSupervisor` → heartbeat interval and SIGTERM handler → slot wait → set deadline → `markRunning` → spawn → deadline timer from the new value.

**Slot wait**, every `SLOT_POLL_MS`:
1. Stop if `cancel_requested` is set; finish as cancelled.
2. Continue waiting if `mayStart` is false.
3. Read `locks.current(LOCAL_SLOT)`. If the claim is expired and its owner is a job, run the existing `reconcile` on that job. If that throws or the job is still active, keep waiting.
4. `acquire(LOCAL_SLOT, jobId, LOCAL_SLOT_TTL_MS)`.

After acquiring, call the new `ExternalJobsDao.startDeadline(jobId, deadlineAt)`, which updates `deadline_at` on a `pending` row. Each heartbeat re-acquires the lock. If a renewal returns false, the job lost the slot: it stops its own render through the normal cancel path and fails with that reason. Release the slot in the supervisor's `finally`, after the child tree is gone.

**Status.** `toStatus` adds the message `waiting for the local model slot or the daily-run window` to a `pending` row that has a heartbeat. No column.

**Daily launch** (`content-launch.ts`, news only, not `--dry-run`), around the generation call and not the publish leg:
1. Try `acquire(LOCAL_SLOT, 'daily:<run id>')`.
2. If held by a job, call `cancelJob`, which already waits at most 20 seconds, then `release` that owner's claim and retry. At most 3 tries.
3. On failure, log one warning and continue without the slot.
4. Renew every 15 seconds while the workflow runs; release in `finally`.

- **Chosen:** the existing lock table with a 60-second claim, renewed with the supervisor heartbeat.
- **Rejected:** a queue service or a lock file per model; making the daily run wait, which Robin declined when he accepted ADR-074; a "last released" record, which the quiet window makes unnecessary.
- **Do not:** hold the slot while waiting for the window, release another owner's live claim outside the daily launch, or let a slot error stop the daily run.
- **Invariants:** hosted, Colab and `video-gen` jobs behave as before. The daily workflow submits its own Colab `video-gen` job, which needs no slot, so it cannot block itself.
- **Known limit:** a render started directly with `kk executor run` does not take the slot.
- **Same commit:** `docs/04_DESIGN.md` §1.16 and §2 for `jobs.protected_start`; the `local` field in the registry design.

### Plan

1. Extend `apps/cli/tests/generation-jobs-mcp.e2e.test.ts` with failing checks: two local jobs, a hosted job beside a local one, cancelling a waiting job, a killed holder whose child is still alive, a job that cannot finish before the protected time, a start inside the quiet window, a bad `jobs.protected_start`, and a daily launch while a job holds the slot, including a failing store. Use a controlled clock and a stub daily workflow (R1–R6).
2. Add `local-slot.ts` and the registry's `local` field (R1, R3, R6).
3. Reorder the supervisor, add the slot wait and `startDeadline`, and renew and release the slot (R1, R2).
4. Clean up a dead holder before taking its slot (R5).
5. Take, renew and release the slot in the daily launch (R4).
6. Update the docs listed in Design. Run `bun test apps/cli/tests/generation-jobs-mcp.e2e.test.ts` and `apps/cli/tests/job*.test.ts`, then `bun run gate`. After landing, sync the installed scripts and CLI bundle as AGENTS.md describes, before the next 04:30 run.

### Solution

<!-- Change map — HOW/WHERE. A `file:line` table of every touched site, one sentence each; ≤8-line snippets only for non-obvious logic. NO full-function dumps. (Filled at `wip`/`testing`.) -->

### Testing

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

- Feature: B81

### History
