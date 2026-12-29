---
schema_version: 1
name: Resolve daily reviewer policy across entry points
status: todo
template: feature-impl
created_at: 2026-12-28T23:11:02.235Z
updated_at: "2026-12-29T01:38:33.089Z"
feature_id: L6
priority: P2
estimate_hours: 4

ac_altitude: task-local
ac_numbering: task-local
---

## 0574. Resolve daily reviewer policy across entry points

### Background

Implements R1 — Scheduled and manual runs resolve the same review policy.

apps/cli/src/commands/content-generate.ts:277 rejects undeclared workflow settings. plugins/kk/scripts/daily-visual-review.ts:259 and :292 default generation and refresh to an environment variable.

**Refine corrections (2026-12-28)**
- A launch-only override misses independent stages and refresh. Resolve one policy at every ingress.
- The shared drill belongs to 0582. Use the component proof below first.

### Requirements

- [ ] R1. Share typed policy resolution between content-launch, stage execution and recovery. Preserve offline defaults and pin nonsecret policy identity in receipts.
- [ ] R2. Given an identical explicit reviewer policy and an empty interactive environment, when the schedule, CLI and recovery entry points resolve it, ensure all select the same adapter, model and limits and report missing setup before expensive work without leaking credentials.

Scope boundary. No new CLI flags or live config edits. Provide policy to 0575 and recovery 0578.

### Acceptance Criteria

```gherkin
Scenario: AC1 — Scheduled and manual runs resolve the same review policy (req: R1; R2)
  Given an identical explicit reviewer policy and an empty interactive environment
  When the schedule, CLI and recovery entry points resolve it
  Then all select the same adapter, model and limits and report missing setup before expensive work without leaking credentials
```

Verify with `bun test apps/cli/tests/content-launch.e2e.test.ts plugins/kk/tests/daily-visual-review.test.ts`. Exercise a stripped scheduler environment, manual override and absent executable. Compare sanitized launch arguments and assert no render on invalid setup.

### Q&A

**Decision (2026-12-28)** A launch-only override misses independent stages and refresh. Resolve one policy at every ingress. No new CLI flags or live config edits. Provide policy to 0575 and recovery 0578.

### Design

L6 · ADR-074 and ADR-075 · docs/design/daily-review-recovery.md

Add resolveDailyReviewPolicy and DailyReviewPolicy to @gobing-ai/kk-core. Declare visual_review_mode (offline or gemini), visual_review_executable, visual_review_model and visual_review_limit_usd under workflows.kk-news-generate. Resolve explicit config first, legacy KK_DAILY_VISUAL_REVIEWER for offline only, otherwise offline without an executable permits human decisions. Never infer cloud consent from a key. Pin the redacted effective policy and revision for content-launch, direct generation, reviewArtwork and refreshReviews. Refuse changed pinned policy pending explicit reapproval. Validate absolute executable, credential availability and positive cloud limit before expensive work. A later outage leaves pending assets. Dry-run writes nothing. Keep --skip-review independent.

No new CLI flags or live config edits. Provide policy to 0575 and recovery 0578.

At refinement, HEAD 40f80f22 had one worktree and no WIP tasks. Recheck shared files before starting. Names introduced here are proposed contracts.

AC1 covers L6 R1. Exercise a stripped scheduler environment, manual override and absent executable. Compare sanitized launch arguments and assert no render on invalid setup.

### Plan

1. Confirm Bun 1.4.3 and the current dependency graph. Build an isolated bundle for CLI or stage tests. Keep the global install untouched.
2. Capture the failing case first in `apps/cli/tests/content-launch.e2e.test.ts plugins/kk/tests/daily-visual-review.test.ts` (extend existing tests or create missing fixtures). Exercise a stripped scheduler environment, manual override and absent executable. Compare sanitized launch arguments and assert no render on invalid setup.
3. Implement R1 at the named boundaries and exercise R2 via AC1. Preserve the scope limits above.
4. Run `bun test apps/cli/tests/content-launch.e2e.test.ts plugins/kk/tests/daily-visual-review.test.ts` in isolation. Retain redacted inputs, observations and exit status with the task. Sync affected surface docs and run the project gate on the integrated tree.

### Solution

<!-- Change map — HOW/WHERE. A `file:line` table of every touched site, one sentence each; ≤8-line snippets only for non-obvious logic. NO full-function dumps. (Filled at `wip`/`testing`.) -->

### Testing

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

- Feature: L6

### History
