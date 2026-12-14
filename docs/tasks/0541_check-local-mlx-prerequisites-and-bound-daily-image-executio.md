---
schema_version: 1
name: Check local MLX prerequisites and bound daily image execution
status: done
template: feature-impl
created_at: 2026-12-13T05:45:23.833Z
updated_at: "2026-12-14T00:24:41.762Z"
feature_id: L5
priority: P0
estimate_hours: 5

dependencies: ["0540"]
done_forced: "false"
done_reason: unforced close
---

## 0541. Check local MLX prerequisites and bound daily image execution

### Background

Implements R1 — Local daily rendering checks readiness and never silently falls back.

A populated wrapper path alone does not establish that weights are mounted. One measured card required 319 seconds.

Depends on Route daily cover cards and optional figures through explicit local H3.

### Requirements

- [x] R1. Probe the configured executable, runtime, readable model mount and writable output space before the first local render. Report distinct remediation and exit behavior without downloading models.
- [x] R2. Serialize GPU use across concurrent daily jobs. Bound queue and render time, release on cancellation and reconcile stale ownership safely.
- [x] R3. Calculate expected duration from enabled jobs, observed runtimes, scheduler window and retry limits. Report insufficient budget before launching work.

### Acceptance Criteria

- [x] AC1 — Local daily rendering checks readiness and never silently falls back

Verification evidence. Exercise missing, non-executable, unmounted, unwritable and healthy fixtures with zero remote calls. Race two fake jobs and cancel a child. Capture ordering, elapsed budget, resource cleanup and recovery on rerun.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-13T05:46:19.425Z

Follow ADR-070 and task 0539. Keep readiness separate from the cheap provider availability test. Never start downloads in scheduled runs.

plugins/generations/image-gen/src/providers/h3-local.ts:133 checks the environment only. docs/design/daily-h3-visual-review.md:19 records the card duration.

### Design

plugins/generations/image-gen/src/providers/h3-local.ts and the news preflight in plugins/kk/scripts/daily-stages.ts. Keep wrapper ownership outside the repo.

Follow ADR-070 and docs/design/daily-h3-visual-review.md. Keep the public plan backward compatible and document any new surface.

### Plan

1. Capture the failing behavior with an offline fixture before changing production code.
2. Probe the configured executable, runtime, readable model mount and writable output space before the first local render. Report distinct remediation and exit behavior without downloading models.
3. Serialize GPU use across concurrent daily jobs. Bound queue and render time, release on cancellation and reconcile stale ownership safely.
4. Calculate expected duration from enabled jobs, observed runtimes, scheduler window and retry limits. Report insufficient budget before launching work.
5. Exercise missing, non-executable, unmounted, unwritable and healthy fixtures with zero remote calls. Race two fake jobs and cancel a child. Capture ordering, elapsed budget, resource cleanup and recovery on rerun.

### Solution

Goal: admit bounded H3 work only after checking runtime, weights, output and scheduler budget.
Non-goals: changing the external wrapper, downloading weights, modifying schedules or workflow files.
AC1: local fixtures for admission errors, serialized jobs, cancellation, timeout and recovery.

AC1 implementation and evidence

- `apps/cli/src/commands/content-launch.ts:383` estimates enabled local work from rehearsal times, reference fallback, inline ceiling and one repair per asset. An insufficient workflow window refuses launch with exit 5.
- `plugins/generations/image-gen/src/index.ts:416` and `plugins/generations/image-gen/src/providers/types.ts:33` forward the actual output directory only to H3. The provider owns readiness because it runs with resolved plugin environment and covers direct stage calls too.
- `plugins/generations/image-gen/src/providers/h3-local.ts:86` checks writable staging and output volumes and 64 MiB available. Line 101 checks wrapper, runtime and mounted weights. Line 139 serializes jobs sharing a temp directory through an OS-released SQLite write lock. Line 164 handles SIGTERM, SIGINT and timeout by killing the wrapper group.
- `docs/04_DESIGN.md:3270` and `plugins/kk/config.example.yaml:119` document the limits. The estimate covers images only and excludes non-image work and queue contention.
- `plugins/generations/image-gen/tests/providers/h3-local.test.ts:273` and `apps/cli/tests/content-launch.e2e.test.ts:82` initially reproduced four failures. Focused rerun passed 20 tests and 84 assertions, 0 failures. H3 provider function and line coverage 91.11% and 97.14%. The subset does not meet the repository-wide threshold. CLI and image-gen typechecks, format and git diff --check passed. Local fake wrapper only, no live generation or downloads.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `plugins/generations/image-gen/src/providers/h3-local.ts:79-135` checks executable, runtime, mount and writable storage before rendering. |
| R2 | MET | `plugins/generations/image-gen/src/providers/h3-local.ts:141-182` holds a bounded SQLite GPU lease and reconciles process groups. `plugins/generations/image-gen/src/providers/h3-local.ts:200-258` handles timeout and cancellation. |
| R3 | MET | `apps/cli/src/commands/content-launch.ts:383-396` budgets enabled covers, references, cards, figures and a retry, and refuses insufficient workflow time before dispatch. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| R1 — Local daily rendering checks readiness and never silently falls back | MET | test | `plugins/generations/image-gen/tests/providers/h3-local.test.ts:275-305` covers prerequisite refusal, concurrent admission and EPERM. The same suite exercises SIGTERM and SIGKILL recovery. `apps/cli/tests/content-launch.e2e.test.ts:82` verifies early budget refusal. |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History

- 2026-12-13T06:11:10.695Z todo → wip (system)
- 2026-12-13T06:20:33.275Z wip → testing (system)
- 2026-12-13T06:20:35.452Z testing → done (system)

