---
schema_version: 1
name: Expose partial podcast artwork delivery in CLI and Board
status: todo
template: feature-impl
created_at: 2026-12-28T23:11:02.242Z
updated_at: "2026-12-29T01:38:54.025Z"
feature_id: L6
priority: P2
estimate_hours: 7

dependencies: ["0576", "0578"]
ac_altitude: task-local
ac_numbering: task-local
---

## 0579. Expose partial podcast artwork delivery in CLI and Board

### Background

Implements R8 — Missing expected artwork produces a recoverable partial result.

plugins/kk/scripts/daily-stages.ts:3495 and :3579 filter assets by approval. apps/cli/src/publish-matrix.ts:75 defines a strict bundle. apps/board/src/desk/publish-center.tsx:35 delegates business rules to the view model.

**Refine corrections (2026-12-28)**
- Filtered bundle contents cannot recover original expectations. Use a separate record and leave frozen bundle bytes unchanged.
- The shared drill belongs to 0582. Use the component proof below first.

### Requirements

- [ ] R1. Snapshot enabled intent before filtering. Track accepted revisions, missing reasons, due times, bounded retries and exhausted states separately from delivery in publish-matrix, CLI and Board.
- [ ] R2. Given a daily plan requests a cover, a social image and six cards but the first review is pending, when audio passes safety and publishes under the existing channel policy, ensure only accepted assets ship, missing groups and reasons persist with the original episode identity, and the CLI and Board report partial until verified.

Scope boundary. Recheck 0576 evidence identity and 0578 terminal handoff. Supply the due record to 0580. No automatic historical scans or changes to bundle v1.

### Acceptance Criteria

```gherkin
Scenario: AC1 — Missing expected artwork produces a recoverable partial result (req: R1; R2)
  Given a daily plan requests a cover, a social image and six cards but the first review is pending
  When audio passes safety and publishes under the existing channel policy
  Then only accepted assets ship, missing groups and reasons persist with the original episode identity, and the CLI and Board report partial until verified
```

Verify with `bun test apps/cli/tests/publish-matrix-tier0-cover.test.ts apps/board/tests/installed-board.test.ts`. Compare six requested cards against zero requested. Use a real browser to inspect Board reasons, age and retry state alongside CLI output. Assert unsafe audio stays blocked.

### Q&A

**Decision (2026-12-28)** Filtered bundle contents cannot recover original expectations. Use a separate record and leave frozen bundle bytes unchanged. Recheck 0576 evidence identity and 0578 terminal handoff. Supply the due record to 0580. No automatic historical scans or changes to bundle v1.

### Design

L6 · ADR-074 and ADR-075 · docs/design/daily-review-recovery.md

Write versioned 4-publish/artwork-status.json atomically under edition ownership. Freeze enabled cover, social and ordered card intent from the actual plan before filtering, including zero cards. Bind parent, bundle digest, reviewer revision, asset hashes, withheld reasons and delivery identity. Track partial, verifying, complete or exhausted with age, next action, attempt and due time. Missing legacy records mean unknown and never enqueue. Expose through news report and Board API, publish-drawer-view.ts and Publish Center. Only accepted assets ship. Preserve independent audio safety and send outcomes.

Recheck 0576 evidence identity and 0578 terminal handoff. Supply the due record to 0580. No automatic historical scans or changes to bundle v1.

At refinement, HEAD 40f80f22 had one worktree and no WIP tasks. Recheck shared files before starting. Names introduced here are proposed contracts.

AC1 covers L6 R8. Compare six requested cards against zero requested. Use a real browser to inspect Board reasons, age and retry state alongside CLI output. Assert unsafe audio stays blocked.

### Plan

1. Confirm Bun 1.4.3 and the current dependency graph. Recheck 0576 evidence identity and 0578 terminal handoff. Build an isolated bundle for CLI or stage tests. Keep the global install untouched.
2. Capture the failing case first in `apps/cli/tests/publish-matrix-tier0-cover.test.ts apps/board/tests/installed-board.test.ts` (extend existing tests or create missing fixtures). Compare six requested cards against zero requested. Use a real browser to inspect Board reasons, age and retry state alongside CLI output. Assert unsafe audio stays blocked.
3. Implement R1 at the named boundaries and exercise R2 via AC1. Preserve the scope limits above.
4. Run `bun test apps/cli/tests/publish-matrix-tier0-cover.test.ts apps/board/tests/installed-board.test.ts` in isolation. Retain redacted inputs, observations and exit status with the task. Sync affected surface docs and run the project gate on the integrated tree.

### Solution

<!-- Change map — HOW/WHERE. A `file:line` table of every touched site, one sentence each; ≤8-line snippets only for non-obvious logic. NO full-function dumps. (Filled at `wip`/`testing`.) -->

### Testing

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

- Feature: L6

### History
