---
schema_version: 1
name: Serialize local voice and image generation on each host
status: todo
template: feature-impl
created_at: 2026-12-28T23:11:02.241Z
updated_at: "2026-12-29T01:38:47.015Z"
feature_id: L6
priority: P2
estimate_hours: 6

ac_altitude: task-local
ac_numbering: task-local
---

## 0577. Serialize local voice and image generation on each host

### Background

Implements R6 — Local generation cannot overlap across processes.

plugins/generations/image-gen/src/providers/h3-local.ts:156 uses SQLite with a process-group marker under tmpdir at :307. plugins/generations/voxcpm-tts/src/voxcpm-client.ts:353 starts a worker and :587 closes it.

**Refine corrections (2026-12-28)**
- H3 already serializes compatible callers. Its temporary directory and grant do not cover the resident voice worker.
- The shared drill belongs to 0582. Use the component proof below first.

### Requirements

- [ ] R1. Guard voxcpm-tts and h3-local child lifetimes across worktrees and direct invocations. Bound waits and handle PID reuse, heartbeat, process groups and cancellation without locking network waits.
- [ ] R2. Given concurrent scheduled, manual and recovery workers on one Mac, when VoxCPM and H3 contend and a worker crashes or is cancelled, ensure voice and image creation stay local, heavy processes never overlap, and a bounded wait recovers dead ownership without stealing a live lease.

Scope boundary. Independent of 0574. Expose contention and timeout reasons to 0578. Exclude unrelated plugins, new daemons and system configuration changes.

### Acceptance Criteria

```gherkin
Scenario: AC1 — Local generation cannot overlap across processes (req: R1; R2)
  Given concurrent scheduled, manual and recovery workers on one Mac
  When VoxCPM and H3 contend and a worker crashes or is cancelled
  Then voice and image creation stay local, heavy processes never overlap, and a bounded wait recovers dead ownership without stealing a live lease
```

Verify with `bun test scripts/tests/daily-local-admission.heavy.test.ts`. Race two workers and direct stages with instrumented model stubs. Kill one owner, leave another live and compare monotonic lease and child intervals.

### Q&A

**Decision (2026-12-28)** H3 already serializes compatible callers. Its temporary directory and grant do not cover the resident voice worker. Independent of 0574. Expose contention and timeout reasons to 0578. Exclude unrelated plugins, new daemons and system configuration changes.

### Design

L6 · ADR-074 and ADR-075 · docs/design/daily-review-recovery.md

Extract withLocalGenerationLease in packages/kk-core/src/local-generation-lease.ts and export via the package. Preserve H3 group guard and queue timeout. Use a single owner-only per-user host path under the OS cache root independent of cwd and TMPDIR, with a test override confined to disposable fixtures. Acquire before H3 spawn and lazy VoxCPM worker creation. Release after group reap including cancellation and failed startup. Reuse the grant across worker requests. Track boot, owner start, heartbeat and group identity. On lost writer require proven group exit before admission. Unknown ownership or expired wait fails closed. Drain legacy workers before switch. Never kill by stale PID or hold a grant over remote waits.

Independent of 0574. Expose contention and timeout reasons to 0578. Exclude unrelated plugins, new daemons and system configuration changes.

At refinement, HEAD 40f80f22 had one worktree and no WIP tasks. Recheck shared files before starting. Names introduced here are proposed contracts.

AC1 covers L6 R6. Race two workers and direct stages with instrumented model stubs. Kill one owner, leave another live and compare monotonic lease and child intervals.

### Plan

1. Confirm Bun 1.4.3 and the current dependency graph. Build an isolated bundle for CLI or stage tests. Keep the global install untouched.
2. Capture the failing case first in `scripts/tests/daily-local-admission.heavy.test.ts` (extend existing tests or create missing fixtures). Race two workers and direct stages with instrumented model stubs. Kill one owner, leave another live and compare monotonic lease and child intervals.
3. Implement R1 at the named boundaries and exercise R2 via AC1. Preserve the scope limits above.
4. Run `bun test scripts/tests/daily-local-admission.heavy.test.ts` in isolation. Retain redacted inputs, observations and exit status with the task. Sync affected surface docs and run the project gate on the integrated tree.

### Solution

<!-- Change map — HOW/WHERE. A `file:line` table of every touched site, one sentence each; ≤8-line snippets only for non-obvious logic. NO full-function dumps. (Filled at `wip`/`testing`.) -->

### Testing

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

- Feature: L6

### History
