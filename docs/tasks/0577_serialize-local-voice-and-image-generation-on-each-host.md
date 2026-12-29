---
schema_version: 1
name: Serialize local voice and image generation on each host
status: done
template: feature-impl
created_at: 2026-12-28T23:11:02.241Z
updated_at: "2026-12-29T18:15:33.490Z"
feature_id: L6
priority: P2
estimate_hours: 6

ac_altitude: task-local
ac_numbering: task-local
done_forced: "false"
done_reason: unforced close
---

## 0577. Serialize local voice and image generation on each host

### Background

Implements R6 — Local generation cannot overlap across processes.

plugins/generations/image-gen/src/providers/h3-local.ts:156 uses SQLite with a process-group marker under tmpdir at :307. plugins/generations/voxcpm-tts/src/voxcpm-client.ts:353 starts a worker and :587 closes it.

**Refine corrections (2026-12-28)**
- H3 already serializes compatible callers. Its temporary directory and grant do not cover the resident voice worker.
- The shared drill belongs to 0582. Use the component proof below first.

### Requirements

- [x] R1. Guard voxcpm-tts and h3-local child lifetimes across worktrees and direct invocations. Bound waits and handle PID reuse, heartbeat, process groups and cancellation without locking network waits.
- [x] R2. Given concurrent scheduled, manual and recovery workers on one Mac, when VoxCPM and H3 contend and a worker crashes or is cancelled, ensure voice and image creation stay local, heavy processes never overlap, and a bounded wait recovers dead ownership without stealing a live lease.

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

Shared local-generation host lease (`0577`).

- `packages/kk-core/src/local-generation-lease.ts:21` — defines the structured reasons (`local-generation-contention`, `local-generation-timeout`, `local-generation-unknown-ownership`, `local-generation-group-active`) and `LocalGenerationLeaseError` with `reason`, `code`, `leasePath`, `waitedMs` and `ownerPid` fields for recovery classification (0578).
- `packages/kk-core/src/local-generation-lease.ts:107` — reads boot identity (`/proc` on Linux, `sysctl kern.boottime` on macOS) and process start identity (`/proc/<pid>/stat` start ticks on Linux, `ps -o lstart=` on macOS) via the ts-runtime process seam, isolating PID reuse from boot + start identity.
- `packages/kk-core/src/local-generation-lease.ts:180` — resolves one owner-only 0600 lease path under the OS cache root (`~/Library/Caches/kk/local-generation.lease` on macOS, `$XDG_CACHE_HOME|~/.cache/kk/local-generation.lease` elsewhere), independent of cwd and TMPDIR; `KK_LOCAL_GENERATION_LEASE_PATH` is honored only in `NODE_ENV=test` for disposable fixtures.
- `packages/kk-core/src/local-generation-lease.ts:353` — proves a recorded process group exited before admission, treating a mismatched boot/start identity as a reused group id and never signalling a stale pid.
- `packages/kk-core/src/local-generation-lease.ts:431` — serializes dead-owner reclamation with an atomic claim record, re-verifies owner/group state under the claim, and atomically replaces the lease record only after proven group exit; unknown ownership fails closed.
- `packages/kk-core/src/local-generation-lease.ts:464` — acquires the lease with bounded wait (120 s default, `KK_LOCAL_GENERATION_LEASE_WAIT_MS` test/tuning override), live-owner contention and still-alive dead groups failing with structured reasons instead of stealing a live lease.
- `packages/kk-core/src/local-generation-lease.ts:554` — grants track heartbeat + group attachment + token-checked release, refusing release while an owned child group is alive and serializing heartbeat writes so a released lease cannot be resurrected.
- `packages/kk-core/src/local-generation-lease.ts:627` — `withLocalGenerationLease` runs work under a grant and always releases after the work settles (preserving the work error when release also fails).
- `packages/kk-core/src/local-generation-lease.ts:651` — exposes read-only `inspectLocalGenerationLease` liveness status for 0578 recovery checks; a frozen heartbeat never steals a live lease and expired waits fail closed.
- `packages/kk-core/src/index.ts:32` — exports `withLocalGenerationLease`, acquisition, status inspection, path/identity helpers, reason constants, error class and types from `@gobing-ai/kk-core`.
- `plugins/generations/image-gen/src/providers/h3-local.ts:162` — adds a bounded group-exit wait used before releasing an H3 grant, preserving the existing H3 guard, SQLite queue timeout and legacy `active.pgid` marker drain.
- `plugins/generations/image-gen/src/providers/h3-local.ts:221` — spawns the guarded wrapper only after attaching its process group to the lease grant, settles only after the group exits, and reaps failed attachment/cancellation startup before rejection.
- `plugins/generations/image-gen/src/providers/h3-local.ts:387` — acquires the shared lease around the H3 render (after prerequisite/storage checks, before spawn), mapping live-owner contention onto the existing `H3_LOCAL_QUEUE_MS` queue timeout message while keeping structured reasons.
- `plugins/generations/voxcpm-tts/src/voxcpm-client.ts:425` — lazily acquires the host lease before worker creation, reuses the grant across resident requests, and shares a single release promise across close/failure/startup error paths.
- `plugins/generations/voxcpm-tts/src/voxcpm-client.ts:453` — ensures the worker is spawned only after lease acquisition, attaches its process group before health/render traffic, and reaps + releases on failed startup.
- `plugins/generations/voxcpm-tts/src/voxcpm-client.ts:495` — shares one termination promise so a signal cancellation and `finally` close wait for the same group reap + release.
- `plugins/generations/voxcpm-tts/src/voxcpm-client.ts:656` — shares one close promise so the per-process signal cancellation cannot exit before its group reap and lease release finish.
- `plugins/generations/voxcpm-tts/package.json:9` — promotes `@gobing-ai/kk-core` to a runtime dependency for the lease import.
- `scripts/test-suites.ts:82` — routes the new child-process race suite to the heavy tier.
- `scripts/tests/daily-local-admission.heavy.test.ts:1` — heavy component proof spawning real VoxCPM plugin batch workers and direct H3 stages with instrumented local model stubs under distinct TMPDIRs/cwd; asserts non-overlapping child intervals, monotonic lease intervals, resident-grant reuse, live-lease contention reason, dead-owner timeout reason without killing the stale pid, dead-owner recovery after group exit, and cancellation/failed-startup release.
- `packages/kk-core/tests/local-generation-lease.test.ts:1` — focused fast-tier unit coverage for path resolution, host identity parsing, owner-only mode, heartbeat, contention/timeout/unknown/group-active reasons, PID-reuse and EPERM group probes, claim serialization, and recovery.
- `plugins/generations/image-gen/tests/providers/h3-local.test.ts:64` — pins each H3 fixture to a disposable lease override and adds cancellation-release and EPERM group-exit probe tests.
- `plugins/generations/voxcpm-tts/tests/voxcpm-client.test.ts:33` and `plugins/generations/voxcpm-tts/tests/voxcpm-tts.test.ts:113` — pin fast client/plugin-entry fixtures to disposable lease overrides.
- `.spur/rules/strict/runtime-boundaries.yaml:145` — adds the narrow allowlist exemption for the lease module's owner-only O_EXCL publish, hard-link claim, atomic rewrite and mode primitives that the FileSystem seam cannot express.
- `docs/04_DESIGN.md:3843` — documents the shared host admission path, retention/interruption invariants, structured reasons and test-only override.

Post-review hardening (inline session-review `--fix all`, 2026-12-29): dead-claim cleanup in `tryReclaim` now re-reads the claim and unlinks only when its token still matches the dead claim it read (`packages/kk-core/src/local-generation-lease.ts:462`), so two waiters cannot delete a peer's fresh claim; `ensureWorker` releases the lease before throwing a `fatal` recorded during acquisition (`plugins/generations/voxcpm-tts/src/voxcpm-client.ts:462`). Verification: `bun test packages/kk-core/tests/local-generation-lease.test.ts` 13 pass / 0 fail; `bun test plugins/generations/voxcpm-tts/tests/voxcpm-client.test.ts` 30 pass / 0 fail.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | packages/kk-core/src/local-generation-lease.ts:23, packages/kk-core/src/local-generation-lease.ts:113, packages/kk-core/src/local-generation-lease.ts:167, packages/kk-core/src/local-generation-lease.ts:188, packages/kk-core/src/local-generation-lease.ts:192, packages/kk-core/src/local-generation-lease.ts:323, packages/kk-core/src/local-generation-lease.ts:358, packages/kk-core/src/local-generation-lease.ts:365, packages/kk-core/src/local-generation-lease.ts:443, packages/kk-core/src/local-generation-lease.ts:477, packages/kk-core/src/local-generation-lease.ts:567, packages/kk-core/src/local-generation-lease.ts:641, plugins/generations/image-gen/src/providers/h3-local.ts:162, plugins/generations/image-gen/src/providers/h3-local.ts:266, plugins/generations/image-gen/src/providers/h3-local.ts:298, plugins/generations/image-gen/src/providers/h3-local.ts:387, plugins/generations/voxcpm-tts/src/voxcpm-client.ts:425, plugins/generations/voxcpm-tts/src/voxcpm-client.ts:453, plugins/generations/voxcpm-tts/src/voxcpm-client.ts:494, plugins/generations/voxcpm-tts/src/voxcpm-client.ts:655, scripts/tests/daily-local-admission.heavy.test.ts:573, scripts/tests/daily-local-admission.heavy.test.ts:780, scripts/tests/daily-local-admission.heavy.test.ts:809, packages/kk-core/tests/local-generation-lease.test.ts:195, packages/kk-core/tests/local-generation-lease.test.ts:347, packages/kk-core/tests/local-generation-lease.test.ts:438, plugins/generations/image-gen/tests/providers/h3-local.test.ts:341, plugins/generations/image-gen/tests/providers/h3-local.test.ts:357 |
| R2 | MET | scripts/tests/daily-local-admission.heavy.test.ts:573, scripts/tests/daily-local-admission.heavy.test.ts:645, scripts/tests/daily-local-admission.heavy.test.ts:688, scripts/tests/daily-local-admission.heavy.test.ts:737, scripts/tests/daily-local-admission.heavy.test.ts:780, scripts/tests/daily-local-admission.heavy.test.ts:809, packages/kk-core/tests/local-generation-lease.test.ts:245, packages/kk-core/tests/local-generation-lease.test.ts:383, packages/kk-core/tests/local-generation-lease.test.ts:399, packages/kk-core/tests/local-generation-lease.test.ts:474, scripts/test-suites.ts:82, docs/04_DESIGN.md:3843, packages/kk-core/src/local-generation-lease.ts:477, packages/kk-core/src/local-generation-lease.ts:665 |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | command | bun scripts/test-changed.ts packages/kk-core tests/index.test.ts tests/local-generation-lease.test.ts tests/review-policy.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/image-gen tests/providers/h3-local.test.ts (PASS), bun scripts/test-changed.ts plugins/generations/voxcpm-tts tests/voxcpm-client.test.ts tests/voxcpm-tts.test.ts (PASS) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

## Independent review of 0577

No P1/P2 findings (residual P3/P4 below). `@gobing-ai/kk-core` adds one owner-only (0600) per-user host lease at `~/Library/Caches/kk/local-generation.lease` (XDG cache elsewhere) independent of cwd, TMPDIR and worktree, with a `NODE_ENV=test`-only path override (`KK_LOCAL_GENERATION_LEASE_PATH`) for disposable fixtures. Owner identity is boot id + process-start identity (plus the heavy child's process-group identity), so PID/PGID reuse cannot be mistaken for a live owner; a frozen heartbeat never steals a live lease and an expired wait fails closed. Dead ownership is reclaimed only after the recorded group is proven gone, serialized by an atomic hard-link claim record; unreadable records, missing group identity and vanished claims fail closed as `local-generation-unknown-ownership`, live owners contend as `local-generation-contention`, dead owners with a live group time out as `local-generation-timeout`, and release refuses while an attached group lives (`local-generation-group-active`). H3 acquires the lease after prerequisite checks and before spawning its guarded wrapper, attaches the wrapper group, settles only after the group exits, and maps live-owner contention onto the existing `H3_LOCAL_QUEUE_MS` queue-timeout message while keeping the structured reason. VoxCPM lazily acquires the lease before worker creation, reuses the grant across resident requests, shares one termination and one close promise across signal cancellation/failure/`close()`, and releases only after the child group is reaped (including failed startup). Neither path holds a grant over a remote wait. Verification re-run: `bun test scripts/tests/daily-local-admission.heavy.test.ts packages/kk-core/tests/local-generation-lease.test.ts` → 19 pass, 0 fail (177 expect calls; coverage on `packages/kk-core/src/local-generation-lease.ts` 92.54% funcs / 100% lines). The single-file exit 1 is coverage-threshold only, per repo convention. Manifest light-gate entries PASS: `gate:format-lint:changed`, `gate:rules:pre`, `gate:typecheck:*`, `gate:test:apps/cli`, `gate:test:packages/kk-core`, `gate:test:plugins/generations/image-gen`, `gate:test:plugins/generations/voxcpm-tts`.

| Severity | File | Finding | Recommendation |
| --- | --- | --- | --- |
| P3 | packages/kk-core/src/local-generation-lease.ts:454 | Stale-claim cleanup unlinks `local-generation.lease.claim` after reading an unowned claim without verifying the claim token still matches what was read. Two waiters racing after a crashed claim creator can delete a peer's fresh claim and both reach `writeAtomic`, theoretically admitting two owners. | Only unlink a claim record whose token matches the dead claim just verified (or rename/claim by token) and re-read the lease after write before granting. |
| P3 | packages/kk-core/src/local-generation-lease.ts:127 | `readBootId` falls back to `hostname:floor(now - uptime)` when both `/proc/.../boot_id` and `kern.boottime` probes fail. Two processes can compute different whole-second boot strings, which makes `ownerLive` false and `groupProvenGone` treat the boot mismatch as proven exit, allowing a live lease to be stolen in that degraded environment. | Fail closed (`unknown-ownership`) when the platform boot probe fails instead of synthesizing a boot identity. |
| P4 | plugins/generations/voxcpm-tts/src/voxcpm-client.ts:459 | `ensureWorker` throws `fatal` after `ensureLease` resolves without calling `releaseLease()`; the lease is only released later by `close()` in the entry's `finally`. Reachable only if `fatal` is set during lease acquisition. | Release the acquired grant before rethrowing `fatal`, mirroring the `closed` branch. |
| P4 | docs/tasks/0577_serialize-local-voice-and-image-generation-on-each-host.md | Solution bullet line references drift from the final file (`:21`/`:107`/`:180`/`:353`/`:431`/`:464`/`:554`/`:627`/`:651` vs actual `:23`/`:113`/`:167`/`:365`/`:443`/`:477`/`:567`/`:641`/`:665`; voxcpm `:495`/`:656` vs `:494`/`:655`; h3-local `:221` vs `:266`). | Refresh the Solution references to the final line numbers when wrapping. |

### References

- Feature: L6

### History

- 2026-12-29T04:52:08.190Z todo → wip (system)
- 2026-12-29T05:04:37.028Z wip → testing (system)
- 2026-12-29T05:04:38.387Z testing → done (system)

