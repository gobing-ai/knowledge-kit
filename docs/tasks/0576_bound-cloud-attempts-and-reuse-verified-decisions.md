---
schema_version: 1
name: Bound cloud attempts and reuse verified decisions
status: todo
template: feature-impl
created_at: 2026-12-28T23:11:02.240Z
updated_at: "2026-12-29T01:38:43.502Z"
feature_id: L6
priority: P2
estimate_hours: 6

dependencies: ["0575"]
ac_altitude: task-local
ac_numbering: task-local
---

## 0576. Bound cloud attempts and reuse verified decisions

### Background

Implements R4 — Provider outages and spend are bounded.
Implements R5 — Verified decisions survive a replay without stale reuse.

plugins/kk/scripts/daily-visual-review.ts:117 accepts prior evidence before spawning and :240 validates again at inspection. plugins/kk/scripts/daily-artwork-cache.ts:71 includes review version in artwork identity.

**Refine corrections (2026-12-28)**
- Adapter-only caching misses earlier receipt reuse. Separate review invalidation from render reuse.
- The shared drill belongs to 0582. Use the component proof below first.

### Requirements

- [ ] R1. Reserve attempts and cost atomically before dispatch. Coalesce concurrent calls, honor Retry-After and deadlines, key cache by bytes, bindings, order, checks and versioned model policy.
- [ ] R2. Given timeouts, rate limits, authentication failures and a configured cost ceiling, when review attempts fail or the ceiling is reached, ensure there are at most two transient retries per request across restarts, no local model fallback, and actionable pending evidence with usage and cost or an explicit unknown.
- [ ] R3. Given a previously accepted image with unchanged source bindings and model policy, when the same request is resumed and then the image, deck order, source or reviewer policy changes, ensure the identical replay makes zero calls and each material change invalidates the affected evidence.

Scope boundary. Recheck 0575 transport failure classes and usage. Supply pending reasons and accepted revision to 0579. No model fallback or extra render allowance.

### Acceptance Criteria

```gherkin
Scenario: AC1 — Provider outages and spend are bounded (req: R1; R2)
  Given timeouts, rate limits, authentication failures and a configured cost ceiling
  When review attempts fail or the ceiling is reached
  Then there are at most two transient retries per request across restarts, no local model fallback, and actionable pending evidence with usage and cost or an explicit unknown

Scenario: AC2 — Verified decisions survive a replay without stale reuse (req: R1; R3)
  Given a previously accepted image with unchanged source bindings and model policy
  When the same request is resumed and then the image, deck order, source or reviewer policy changes
  Then the identical replay makes zero calls and each material change invalidates the affected evidence
```

Verify with `bun test plugins/kk/tests/daily-artwork-cache.test.ts plugins/kk/tests/daily-visual-review.test.ts`. Simulate 429, 5xx, timeout, auth failure, lost response, restart and a changed deck. Count requests and inspect redacted cost ledger including unknown usage.

### Q&A

**Decision (2026-12-28)** Adapter-only caching misses earlier receipt reuse. Separate review invalidation from render reuse. Recheck 0575 transport failure classes and usage. Supply pending reasons and accepted revision to 0579. No model fallback or extra render allowance.

### Design

L6 · ADR-074 and ADR-075 · docs/design/daily-review-recovery.md

Implement ReviewLedger with Bun SQLite in the shared works root under the edition directory, independent of attempt ID. Use a short immediate transaction per claim or settlement. Key decisions by role, image and crop, ordered deck, source bindings, checks, prompt, model, policy and adapter revisions. Include that identity in evaluate and inspectArtwork, preserve offline evidence and never re-render for policy changes alone. Coalesce active claims. Reserve worst-case billed cost and attempt before I/O, keep ambiguous charges reserved and unknown usage explicit. Abort when the bound is unavailable. Retry only timeout, 429 or 5xx with jitter and Retry-After inside the caller deadline, maximum three total attempts across restarts. No credentials or payloads in the ledger.

Recheck 0575 transport failure classes and usage. Supply pending reasons and accepted revision to 0579. No model fallback or extra render allowance.

At refinement, HEAD 40f80f22 had one worktree and no WIP tasks. Recheck shared files before starting. Names introduced here are proposed contracts.

AC1 covers L6 R4, AC2 covers L6 R5. Simulate 429, 5xx, timeout, auth failure, lost response, restart and a changed deck. Count requests and inspect redacted cost ledger including unknown usage.

### Plan

1. Confirm Bun 1.4.3 and the current dependency graph. Recheck 0575 transport failure classes and usage. Build an isolated bundle for CLI or stage tests. Keep the global install untouched.
2. Capture the failing case first in `plugins/kk/tests/daily-artwork-cache.test.ts plugins/kk/tests/daily-visual-review.test.ts` (extend existing tests or create missing fixtures). Simulate 429, 5xx, timeout, auth failure, lost response, restart and a changed deck. Count requests and inspect redacted cost ledger including unknown usage.
3. Implement R1 at the named boundaries and exercise R2 via AC1 and R3 via AC2. Preserve the scope limits above.
4. Run `bun test plugins/kk/tests/daily-artwork-cache.test.ts plugins/kk/tests/daily-visual-review.test.ts` in isolation. Retain redacted inputs, observations and exit status with the task. Sync affected surface docs and run the project gate on the integrated tree.

### Solution

<!-- Change map — HOW/WHERE. A `file:line` table of every touched site, one sentence each; ≤8-line snippets only for non-obvious logic. NO full-function dumps. (Filled at `wip`/`testing`.) -->

### Testing

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

- Feature: L6

### History
