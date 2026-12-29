---
schema_version: 1
name: Repair only the bound podcast episode after late review
status: todo
template: feature-impl
created_at: 2026-12-28T23:11:02.243Z
updated_at: "2026-12-29T01:38:57.464Z"
feature_id: L6
priority: P2
estimate_hours: 7

dependencies: ["0579"]
ac_altitude: task-local
ac_numbering: task-local
---

## 0580. Repair only the bound podcast episode after late review

### Background

Implements R9 — Late artwork updates the existing podcast episode exactly once.

plugins/kk/scripts/kk-workflow-stages.ts:1437 patches the article link. plugins/publishings/podcast-pub/src/index.ts:942 skips existing card regions. plugins/publishings/podcast-pub/src/microfeed-client.ts:139 sends an unconditional PUT.

**Refine corrections (2026-12-28)**
- An existing region may be incomplete. Neither link patching nor a client-side read makes PUT atomic.
- The shared drill belongs to 0582. Use the component proof below first.

### Requirements

- [ ] R1. Use Spur orchestration and a deduplicated due step. Revalidate item ID, GUID, edition, URL, parent and hashes. Read, conditionally merge owned fields, check every upload and reconcile uncertain writes. Stop on conflict.
- [ ] R2. Given the missing artifacts later pass review for one explicitly identified episode, when repair is retried after a crash, concurrent edit or uncertain remote result, ensure readback prevents duplicate regions and preserves the GUID, audio, date, title, article link and unrelated content with no other episode or channel writes.

Scope boundary. Recheck 0579 eligible record and revision. Hand expected hosted assets and readback to 0581. Keep generic patch-cards and article-link behavior intact. No assumed server ETag support.

### Acceptance Criteria

```gherkin
Scenario: AC1 — Late artwork updates the existing podcast episode exactly once (req: R1; R2)
  Given the missing artifacts later pass review for one explicitly identified episode
  When repair is retried after a crash, concurrent edit or uncertain remote result
  Then readback prevents duplicate regions and preserves the GUID, audio, date, title, article link and unrelated content with no other episode or channel writes
```

Verify with `bun test plugins/publishings/podcast-pub/tests/show-notes-vertical-cards-patch.test.ts apps/cli/tests/publish-matrix-send-repair.test.ts`. Race repairs against an edited episode and a control. Lose the update response and repeat. Diff remote HTML, audio identity, article link, metadata and request counts.

### Q&A

**Decision (2026-12-28)** An existing region may be incomplete. Neither link patching nor a client-side read makes PUT atomic. Recheck 0579 eligible record and revision. Hand expected hosted assets and readback to 0581. Keep generic patch-cards and article-link behavior intact. No assumed server ETag support.

### Design

L6 · ADR-074 and ADR-075 · docs/design/daily-review-recovery.md

Add podcast-pub operation reconcile-artwork and a Spur-owned recurring reconciliation step. Consume only explicitly enrolled due records. Claim by item and revision, reread canonical item and verify edition, GUID, parent, URL, safety and approved hashes. Reuse uploads by hash and require all to succeed. Merge only image, nested SEO social_image and one owned kk-cards region. Preserve surrounding HTML, article link, audio, date, title and other metadata. Compare a fresh read before PUT. Require proven provider preconditions or exclusive writer guarantee for automatic mutation, otherwise mark conflict for operator review. Read back after uncertainty before any retry. Run after 1, 5 and 15 minutes then surface exhaustion. Never create or fan out.

Recheck 0579 eligible record and revision. Hand expected hosted assets and readback to 0581. Keep generic patch-cards and article-link behavior intact. No assumed server ETag support.

At refinement, HEAD 40f80f22 had one worktree and no WIP tasks. Recheck shared files before starting. Names introduced here are proposed contracts.

AC1 covers L6 R9. Race repairs against an edited episode and a control. Lose the update response and repeat. Diff remote HTML, audio identity, article link, metadata and request counts.

### Plan

1. Confirm Bun 1.4.3 and the current dependency graph. Recheck 0579 eligible record and revision. Build an isolated bundle for CLI or stage tests. Keep the global install untouched.
2. Capture the failing case first in `plugins/publishings/podcast-pub/tests/show-notes-vertical-cards-patch.test.ts apps/cli/tests/publish-matrix-send-repair.test.ts` (extend existing tests or create missing fixtures). Race repairs against an edited episode and a control. Lose the update response and repeat. Diff remote HTML, audio identity, article link, metadata and request counts.
3. Implement R1 at the named boundaries and exercise R2 via AC1. Preserve the scope limits above.
4. Run `bun test plugins/publishings/podcast-pub/tests/show-notes-vertical-cards-patch.test.ts apps/cli/tests/publish-matrix-send-repair.test.ts` in isolation. Retain redacted inputs, observations and exit status with the task. Sync affected surface docs and run the project gate on the integrated tree.

### Solution

<!-- Change map — HOW/WHERE. A `file:line` table of every touched site, one sentence each; ≤8-line snippets only for non-obvious logic. NO full-function dumps. (Filled at `wip`/`testing`.) -->

### Testing

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

- Feature: L6

### History
