---
schema_version: 1
name: Add a privacy bounded Gemini visual reviewer
status: todo
template: feature-impl
created_at: 2026-12-28T23:11:02.239Z
updated_at: "2026-12-29T01:38:40.015Z"
feature_id: L6
priority: P2
estimate_hours: 7

dependencies: ["0574"]
ac_altitude: task-local
ac_numbering: task-local
---

## 0575. Add a privacy bounded Gemini visual reviewer

### Background

Implements R2 — Cloud review transmits only approved artwork and essential context.
Implements R3 — Semantic decisions remain bound to local evidence.

plugins/kk/scripts/daily-visual-review.ts:65 validates evidence locally and :119 starts the executable. plugins/kk/scripts/daily-stages.ts:7051 builds a deck containing paths and hashes.

**Refine corrections (2026-12-28)**
- Forwarding the local JSON would disclose paths and source context. Build a separate outbound projection.
- The shared drill belongs to 0582. Use the component proof below first.

### Requirements

- [ ] R1. Adapt the existing JSON interface. Strip metadata and allowlist facts, disable tools, enforce dimensions and digest locally, validate regions and every raw, crop and deck observation.
- [ ] R2. Given a reviewed input contract and a fixture with secrets, absolute paths, source URLs and private text, when the Gemini 3.1 Flash-Lite adapter builds a request, ensure only the bound image and allowlisted editorial facts and checks leave the host and disabled cloud mode makes zero remote calls.
- [ ] R3. Given a raw image, its final crops and an ordered card deck, when responses include malformed regions, missing checks, explicit rejections or altered inputs, ensure only complete matching passes are accepted, explicit failures remain rejected and ambiguous evidence stays pending without changing the visual repair allowance.

Scope boundary. Recheck 0574 policy selection and offline no-call behavior. Supply a single transport attempt and sanitized usage to 0576. Exclude retries and production enablement.

### Acceptance Criteria

```gherkin
Scenario: AC1 — Cloud review transmits only approved artwork and essential context (req: R1; R2)
  Given a reviewed input contract and a fixture with secrets, absolute paths, source URLs and private text
  When the Gemini 3.1 Flash-Lite adapter builds a request
  Then only the bound image and allowlisted editorial facts and checks leave the host and disabled cloud mode makes zero remote calls

Scenario: AC2 — Semantic decisions remain bound to local evidence (req: R1; R3)
  Given a raw image, its final crops and an ordered card deck
  When responses include malformed regions, missing checks, explicit rejections or altered inputs
  Then only complete matching passes are accepted, explicit failures remain rejected and ambiguous evidence stays pending without changing the visual repair allowance
```

Verify with `bun test plugins/kk/tests/daily-visual-review.test.ts`. Capture loopback requests with sentinel secrets. Inject malformed, stale, rejected and valid replies and assert zero leakage and correct pending, rejected and accepted receipts.

### Q&A

**Decision (2026-12-28)** Forwarding the local JSON would disclose paths and source context. Build a separate outbound projection. Recheck 0574 policy selection and offline no-call behavior. Supply a single transport attempt and sanitized usage to 0576. Exclude retries and production enablement.

### Design

L6 · ADR-074 and ADR-075 · docs/design/daily-review-recovery.md

Add plugins/kk/scripts/daily-gemini-review.ts as the executable adapter. Read the local v1 request from stdin and return a single decision on stdout. Check approved roots, decoded dimensions and hashes before and after. Re-encode pixels without metadata. Permit only role, order, checks, count and explicitly cleared headline and fact fragments. For coherence use only authorized, hash-verified ordered thumbnails. Fail pending on missing consent. Use Gemini 3.1 Flash-Lite structured output without tools. Reject extra or duplicate checks, invalid normalized regions, contradictory outcomes and stale bytes. Locally attach the original digest and version. Preserve human precedence, raw/final checks, explicit rejection and one visual correction.

Recheck 0574 policy selection and offline no-call behavior. Supply a single transport attempt and sanitized usage to 0576. Exclude retries and production enablement.

At refinement, HEAD 40f80f22 had one worktree and no WIP tasks. Recheck shared files before starting. Names introduced here are proposed contracts.

AC1 covers L6 R2, AC2 covers L6 R3. Capture loopback requests with sentinel secrets. Inject malformed, stale, rejected and valid replies and assert zero leakage and correct pending, rejected and accepted receipts.

### Plan

1. Confirm Bun 1.4.3 and the current dependency graph. Recheck 0574 policy selection and offline no-call behavior. Build an isolated bundle for CLI or stage tests. Keep the global install untouched.
2. Capture the failing case first in `plugins/kk/tests/daily-visual-review.test.ts` (extend existing tests or create missing fixtures). Capture loopback requests with sentinel secrets. Inject malformed, stale, rejected and valid replies and assert zero leakage and correct pending, rejected and accepted receipts.
3. Implement R1 at the named boundaries and exercise R2 via AC1 and R3 via AC2. Preserve the scope limits above.
4. Run `bun test plugins/kk/tests/daily-visual-review.test.ts` in isolation. Retain redacted inputs, observations and exit status with the task. Sync affected surface docs and run the project gate on the integrated tree.

### Solution

<!-- Change map — HOW/WHERE. A `file:line` table of every touched site, one sentence each; ≤8-line snippets only for non-obvious logic. NO full-function dumps. (Filled at `wip`/`testing`.) -->

### Testing

<!-- Test results + a numeric coverage claim, or explicit `N/A`. (Filled at `testing`.) -->

### Review

<!-- P1–P4 findings table (Severity / File / Finding / Recommendation). (Filled at `done`.) -->

### References

- Feature: L6

### History
