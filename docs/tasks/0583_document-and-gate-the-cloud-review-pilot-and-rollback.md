---
schema_version: 1
name: Document and gate the cloud review pilot and rollback
status: todo
template: feature-impl
created_at: 2026-12-28T23:11:02.244Z
updated_at: "2026-12-29T01:39:07.995Z"
feature_id: L6
priority: P2
estimate_hours: 4

dependencies: ["0582"]
ac_altitude: task-local
ac_numbering: task-local
---

## 0583. Document and gate the cloud review pilot and rollback

### Background

Implements R12 — Rollout requires measured quality, cost and rollback evidence.

docs/design/daily-review-recovery.md:93 describes a reference workload and :99 separates the cost target from a hard ceiling. docs/design/daily-h3-visual-review.md:184 limits the synthetic reviewer to fixture checks.

**Refine corrections (2026-12-28)**
- A synthetic pass cannot establish real accuracy or cost. Separate rehearsal from operator-approved measurement.
- A HOLD is required when measured evidence is missing.

### Requirements

- [ ] R1. Sync operator guidance, docs/04_DESIGN.md and L5 compatibility with the implemented surface. Compare labeled offline and opt-in cloud runs. Require separate approval for paid calls, hard cap and activation.
- [ ] R2. Given a labeled evaluation set, the seventeen-review reference workload and an explicit rollout decision, when the operator compares the candidate with the offline baseline, ensure documented accuracy, cost, memory and elapsed-time thresholds govern opt-in activation and explicit rollback preserves pending repairs and the local generation policy.

Scope boundary. Recheck 0582 retained R1–R11 drill and rerun the fixture. Operator owns hard cap, paid validation and activation separately. No automatic rollout or new runtime API.

### Acceptance Criteria

```gherkin
Scenario: AC1 — Rollout requires measured quality, cost and rollback evidence (req: R1; R2)
  Given a labeled evaluation set, the seventeen-review reference workload and an explicit rollout decision
  When the operator compares the candidate with the offline baseline
  Then documented accuracy, cost, memory and elapsed-time thresholds govern opt-in activation and explicit rollback preserves pending repairs and the local generation policy
```

Verify with `bun test scripts/tests/daily-review-recovery.heavy.test.ts`. Rehearse rollback with recorded usage for 17 reviews. Retain quality, latency, swap, peak memory, cost and pending-repair comparisons. Block rollout on missing measurements or failed targets.

### Q&A

**Decision (2026-12-28)** A synthetic pass cannot establish real accuracy or cost. Separate rehearsal from operator-approved measurement. Recheck 0582 retained R1–R11 drill and rerun the fixture. Operator owns hard cap, paid validation and activation separately. No automatic rollout or new runtime API.

### Design

L6 · ADR-074 and ADR-075 · docs/design/daily-review-recovery.md

Add a pilot decision table to docs/design/daily-review-recovery.md and synchronize docs/04_DESIGN.md with the actual config, reports and rollback. Compare the same cleared labeled set under both policies. Count all billed retries and unknowns. Require zero critical false accepts, no regression on good cases, no local overlap or host memory alarm, completion inside deadline and at most USD 0.05 per reference day. Record versions, latency, swap and peak memory. A missing measurement or failed target yields HOLD. Rehearse explicitly switching to offline under host admission or pending-only without losing repairs. Document the evidence path and operator decision.

Recheck 0582 retained R1–R11 drill and rerun the fixture. Operator owns hard cap, paid validation and activation separately. No automatic rollout or new runtime API.

At refinement, HEAD 40f80f22 had one worktree and no WIP tasks. Recheck shared files before starting. Names introduced here are proposed contracts.

AC1 covers L6 R12. Rehearse rollback with recorded usage for 17 reviews. Retain quality, latency, swap, peak memory, cost and pending-repair comparisons. Block rollout on missing measurements or failed targets.

### Plan

1. Confirm Bun 1.4.3 and the current dependency graph. Recheck 0582 retained R1–R11 drill and rerun the fixture. Build an isolated bundle for CLI or stage tests. Keep the global install untouched.
2. Capture the failing case first in `scripts/tests/daily-review-recovery.heavy.test.ts` (extend existing tests or create missing fixtures). Rehearse rollback with recorded usage for 17 reviews. Retain quality, latency, swap, peak memory, cost and pending-repair comparisons. Block rollout on missing measurements or failed targets.
3. Implement R1 at the named boundaries and exercise R2 via AC1. Preserve the scope limits above.
4. Run `bun test scripts/tests/daily-review-recovery.heavy.test.ts` in isolation. Retain redacted inputs, observations and exit status with the task. Sync affected surface docs and run the project gate on the integrated tree.

### Solution

<!-- Change map — HOW/WHERE. A `file:line` table of every touched site, one sentence each; ≤8-line snippets only for non-obvious logic. NO full-function dumps. (Filled at `wip`/`testing`.) -->

### Testing

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

- Feature: L6

### History
