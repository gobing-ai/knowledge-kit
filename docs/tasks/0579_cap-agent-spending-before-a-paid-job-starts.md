---
schema_version: 1
name: Cap agent spending before a paid job starts
status: todo
template: feature-impl
created_at: 2026-12-29T06:52:30.836Z
updated_at: "2026-12-29T06:53:12.449Z"
feature_id: B81
priority: P1
tags:
  - job
  - spend
  - config
estimate_hours: 6

dependencies: ["0578"]
---

## 0579. Cap agent spending before a paid job starts

### Background

Voice and image jobs can call paid providers, and nothing in kk limits what an agent could spend.

Implements: R5 — A paid job over the spending cap is refused before it starts; R6 — A provider without a configured price is not treated as free.

Current code:
- Submit, where the check belongs before the supervisor starts: `apps/cli/src/job.ts:144`
- Migration list for the new table: `packages/kk-store/src/migrations.ts:385`
- Existing Colab budget reservation, which stays separate: `packages/kk-store/src/schema/external-jobs.ts:58`

Runs after the local slot task because both change submit and the supervisor. Rubric: E6 D2 L3 C1 R1 = 13 → separate task (own rollback boundary).

### Requirements

- [ ] R1. kk config accepts `jobs.spend` with a 30-day USD cap and a price per provider. A wrong type or a negative number exits 2, naming the key.
- [ ] R2. `submit` estimates the job's cost and reserves it in `kk.db` in the same transaction as the cap check, before anything starts. Two concurrent submits cannot both pass on the same remaining budget.
- [ ] R3. A job over the cap exits 2 without a provider call. The message names the estimate, the recorded spend and the cap.
- [ ] R4. A paid provider without a price is refused, naming the missing setting. A price of 0 must be written explicitly.
- [ ] R5. A finished job settles its reservation. A crashed or cancelled job keeps it.
- [ ] R6. The refusal message says that daily-run spending is not counted.

### Acceptance Criteria

- [ ] AC1 — A paid job over the spending cap is refused before it starts (req: R1; R2; R3; R5; R6)
- [ ] AC2 — A provider without a configured price is not treated as free (req: R4)

Evidence: `bun test apps/cli/tests/generation-jobs-mcp.e2e.test.ts` checks that the stub provider received no call after each refusal.

### Q&A

<!-- Open questions and their resolutions. Delete if none. -->

### Design

Follow [docs/design/generation-jobs-over-mcp.md](../design/generation-jobs-over-mcp.md) §3.3.

- **Chosen:** one reservation row per job, checked and written in one transaction.
- **Rejected:** reading provider billing APIs (they differ and lag); counting the daily run, which would let agents block it.
- **Estimate:** an image job that can fall back reserves the most expensive provider it could reach.
- **Scope of the check:** it applies to agent-mode jobs, which the next task exposes. An operator's own `kk job submit` is not capped, and Colab video keeps its own ledger.
- **Invariants:** the reservation is a new table. Existing job rows and the Colab budget do not change.
- **Rollout:** an older installed `kk` refuses to write to a store that a newer build has migrated (`packages/kk-store/src/migrations.ts:452`). Sync the installed bundle before the new code first opens the live store.
- **Same commit:** `docs/04_DESIGN.md` §1.16 and §2 for `jobs.spend`.

### Plan

1. Extend `apps/cli/tests/generation-jobs-mcp.e2e.test.ts` with failing checks: over the cap, no price, no cap, two concurrent submits and a crashed job. The stub provider records every call.
2. Add the reservation table and its migration.
3. Add config validation and the estimate.
4. Reserve in submit and settle in the supervisor, behind an agent-mode option of the submit function.
5. Run `bun test apps/cli/tests/generation-jobs-mcp.e2e.test.ts`, then `bun run gate`. Use only a temporary store until landing. Then sync the installed scripts and CLI bundle as AGENTS.md describes before the new code opens the live store.

### Solution

<!-- Change map — HOW/WHERE. A `file:line` table of every touched site, one sentence each; ≤8-line snippets only for non-obvious logic. NO full-function dumps. (Filled at `wip`/`testing`.) -->

### Testing

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

- Feature: B81

### History
