---
schema_version: 1
name: Verify podcast artwork on the public episode page
status: todo
template: feature-impl
created_at: 2026-12-28T23:11:02.243Z
updated_at: "2026-12-29T01:39:01.013Z"
feature_id: L6
priority: P2
estimate_hours: 5

dependencies: ["0580"]
ac_altitude: task-local
ac_numbering: task-local
---

## 0581. Verify podcast artwork on the public episode page

### Background

Implements R10 — Public verification distinguishes complete delivery from an API success.

plugins/publishings/podcast-pub/src/index.ts:1059 enriches the canonical URL best effort and :1136 updates the item. docs/design/daily-review-recovery.md:78 requires public confirmation.

**Refine corrections (2026-12-28)**
- An API acknowledgment does not establish public visibility. Verify initial publication as well as delayed repair.
- The shared drill belongs to 0582. Use the component proof below first.

### Requirements

- [ ] R1. Verify canonical identity, cover and OG metadata, one ordered region and decoded reachable asset content against the frozen plan. Bound polling and separate verification retries from writes.
- [ ] R2. Given the API acknowledges an update but the public page is stale, uses a default cover or lacks a card, when the verifier checks the canonical page and image bytes against the plan, ensure bounded retries retain partial on mismatch and mark complete only for the correct cover, social image, single ordered card region and reachable expected assets.

Scope boundary. Recheck 0580 expected hosted hashes and write confirmation. Supply verification history to 0582. No new scheduler or browser requirement for normal production verification.

### Acceptance Criteria

```gherkin
Scenario: AC1 — Public verification distinguishes complete delivery from an API success (req: R1; R2)
  Given the API acknowledges an update but the public page is stale, uses a default cover or lacks a card
  When the verifier checks the canonical page and image bytes against the plan
  Then bounded retries retain partial on mismatch and mark complete only for the correct cover, social image, single ordered card region and reachable expected assets
```

Verify with `bun test plugins/publishings/podcast-pub/tests/public-artwork.test.ts`. Serve stale HTML, redirects, wrong image bytes, placeholders and missing cards followed by the correct fixture. Verify partial to complete once and no repeat writes.

### Q&A

**Decision (2026-12-28)** An API acknowledgment does not establish public visibility. Verify initial publication as well as delayed repair. Recheck 0580 expected hosted hashes and write confirmation. Supply verification history to 0582. No new scheduler or browser requirement for normal production verification.

### Design

L6 · ADR-074 and ADR-075 · docs/design/daily-review-recovery.md

Implement verifyPodcastArtwork in plugins/publishings/podcast-pub/src and call on both paths before marking complete. Use credential-free bounded GETs restricted to approved public origins including redirects. Check canonical identity, episode cover, og:image and exactly one ordered region when requested, none for zero cards. Decode and compare expected hosted content hashes, reject placeholders and HTML masquerading as images. Unknown transformations stay partial. Retry reads only on the existing due schedule. Persist mismatches and observation times, never repeat a confirmed PUT for cache lag.

Recheck 0580 expected hosted hashes and write confirmation. Supply verification history to 0582. No new scheduler or browser requirement for normal production verification.

At refinement, HEAD 40f80f22 had one worktree and no WIP tasks. Recheck shared files before starting. Names introduced here are proposed contracts.

AC1 covers L6 R10. Serve stale HTML, redirects, wrong image bytes, placeholders and missing cards followed by the correct fixture. Verify partial to complete once and no repeat writes.

### Plan

1. Confirm Bun 1.4.3 and the current dependency graph. Recheck 0580 expected hosted hashes and write confirmation. Build an isolated bundle for CLI or stage tests. Keep the global install untouched.
2. Capture the failing case first in `plugins/publishings/podcast-pub/tests/public-artwork.test.ts` (extend existing tests or create missing fixtures). Serve stale HTML, redirects, wrong image bytes, placeholders and missing cards followed by the correct fixture. Verify partial to complete once and no repeat writes.
3. Implement R1 at the named boundaries and exercise R2 via AC1. Preserve the scope limits above.
4. Run `bun test plugins/publishings/podcast-pub/tests/public-artwork.test.ts` in isolation. Retain redacted inputs, observations and exit status with the task. Sync affected surface docs and run the project gate on the integrated tree.

### Solution

<!-- Change map — HOW/WHERE. A `file:line` table of every touched site, one sentence each; ≤8-line snippets only for non-obvious logic. NO full-function dumps. (Filled at `wip`/`testing`.) -->

### Testing

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

- Feature: L6

### History
