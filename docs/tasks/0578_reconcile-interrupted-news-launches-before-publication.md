---
schema_version: 1
name: Reconcile interrupted news launches before publication
status: todo
template: feature-impl
created_at: 2026-12-28T23:11:02.242Z
updated_at: "2026-12-29T01:38:50.574Z"
feature_id: L6
priority: P2
estimate_hours: 7

dependencies: ["0574", "0577"]
ac_altitude: task-local
ac_numbering: task-local
---

## 0578. Reconcile interrupted news launches before publication

### Background

Implements R7 — An interrupted launch resumes only unfinished safe work.

apps/cli/src/launch.ts:486 implements recoverAbandonedRuns. The scan skips frozen bundles and drops abandoned selections at :535. apps/cli/src/commands/content-launch.ts:564 reads the generation receipt.

**Refine corrections (2026-12-28)**
- Reclamation exists but can discard recoverable selections before the resume decision. Classify first.
- The shared drill belongs to 0582. Use the component proof below first.

### Requirements

- [ ] R1. Reconcile lock, Spur attempt, receipt, immutable bundle and selections before reclaim. Link recovery attempts and settle terminal state. Preserve dirty tree and install drift refusals.
- [ ] R2. Given the host reboots after editorial approval or between generation and publication, when recovery checks ownership, input hashes and terminal evidence, ensure completed work and reservations survive, live owners block recovery, dead receipts are reconciled and the guarded publication handoff runs once.

Scope boundary. Recheck 0574 policy fingerprint and 0577 worker liveness. Pass the stable parent and settlement to 0579. No direct Spur DB edits or resending uncertain work.

### Acceptance Criteria

```gherkin
Scenario: AC1 — An interrupted launch resumes only unfinished safe work (req: R1; R2)
  Given the host reboots after editorial approval or between generation and publication
  When recovery checks ownership, input hashes and terminal evidence
  Then completed work and reservations survive, live owners block recovery, dead receipts are reconciled and the guarded publication handoff runs once
```

Verify with `bun test apps/cli/tests/launch-recovery.test.ts apps/cli/tests/content-launch.e2e.test.ts`. Crash before freeze, after approval and after send. Compare reservation IDs, retained hashes, receipt transitions and remote readback. Assert no second send or live takeover.

### Q&A

**Decision (2026-12-28)** Reclamation exists but can discard recoverable selections before the resume decision. Classify first. Recheck 0574 policy fingerprint and 0577 worker liveness. Pass the stable parent and settlement to 0579. No direct Spur DB edits or resending uncertain work.

### Design

L6 · ADR-074 and ADR-075 · docs/design/daily-review-recovery.md

Add classifyNewsRecovery before abandonment cleanup in launch.ts. Under the edition lock re-read receipt, Spur status, lease identity, approval, hashes, bundle and settlement. Stop on live or uncertain ownership. Keep old cleanup for proven nonresumable abandoned runs. Protect eligible selections and link a new attempt to the original run. Reuse only validated steps through Spur. Persist a handoff claim before sending, reconcile ambiguous delivery by readback, and write terminal receipts even when resuming after freeze. Preserve dirty-tree, install-drift, safety and duration gates. Simulate interruption with isolated processes.

Recheck 0574 policy fingerprint and 0577 worker liveness. Pass the stable parent and settlement to 0579. No direct Spur DB edits or resending uncertain work.

At refinement, HEAD 40f80f22 had one worktree and no WIP tasks. Recheck shared files before starting. Names introduced here are proposed contracts.

AC1 covers L6 R7. Crash before freeze, after approval and after send. Compare reservation IDs, retained hashes, receipt transitions and remote readback. Assert no second send or live takeover.

### Plan

1. Confirm Bun 1.4.3 and the current dependency graph. Recheck 0574 policy fingerprint and 0577 worker liveness. Build an isolated bundle for CLI or stage tests. Keep the global install untouched.
2. Capture the failing case first in `apps/cli/tests/launch-recovery.test.ts apps/cli/tests/content-launch.e2e.test.ts` (extend existing tests or create missing fixtures). Crash before freeze, after approval and after send. Compare reservation IDs, retained hashes, receipt transitions and remote readback. Assert no second send or live takeover.
3. Implement R1 at the named boundaries and exercise R2 via AC1. Preserve the scope limits above.
4. Run `bun test apps/cli/tests/launch-recovery.test.ts apps/cli/tests/content-launch.e2e.test.ts` in isolation. Retain redacted inputs, observations and exit status with the task. Sync affected surface docs and run the project gate on the integrated tree.

### Solution

<!-- Change map — HOW/WHERE. A `file:line` table of every touched site, one sentence each; ≤8-line snippets only for non-obvious logic. NO full-function dumps. (Filled at `wip`/`testing`.) -->

### Testing

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

- Feature: L6

### History
