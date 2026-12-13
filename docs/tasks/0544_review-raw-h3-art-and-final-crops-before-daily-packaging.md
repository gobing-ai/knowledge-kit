---
schema_version: 1
name: Review raw H3 art and final crops before daily packaging
status: done
template: feature-impl
created_at: 2026-12-13T05:45:23.836Z
updated_at: "2026-12-13T07:21:14.518Z"
feature_id: L5
priority: P0
estimate_hours: 6

dependencies: ["0542", "0543"]
done_forced: "false"
done_reason: unforced close
---

## 0544. Review raw H3 art and final crops before daily packaging

### Background

Implements R5 — Only reviewed artwork passes the daily image gate.

Concrete failures include four apparent layers for a tripling, pseudo-text in the lower right and an obscured speech bubble. Process success is insufficient evidence.

Depends on Unify daily image styling and protect focal regions across crops and Plan sourced episode scenes and detect repeated artwork across days.

### Requirements

- [x] R1. Review raw art for pseudo-text, quantity, unintended marks and source fidelity. Review composed crops for clipping, overlap, readable type, role and deck coherence. Distinguish authorized type from generated lettering.
- [x] R2. Persist per-image input digest, reviewer version, observed evidence, region, reason, and accepted, rejected or pending outcome. Treat missing tools, ambiguous findings and malformed responses as pending.
- [x] R3. Exclude stale, pending or rejected images from packaging, including older manifests. Preserve optional channel isolation and explicit failure reports.

### Acceptance Criteria

- [x] AC1 — Only reviewed artwork passes the daily image gate

Verification evidence. Create known-good and deliberately defective fixtures. Replay unavailable judge, malformed verdict and changed image after review. Inspect frozen payloads for excluded artifacts and verify unaffected channels continue.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-13T05:46:24.705Z

Follow ADR-070 and task 0539. A missing reviewer leaves the output pending. A successful provider response cannot satisfy review.

docs/design/daily-h3-visual-review.md:17 records the quantity defect. plugins/kk/scripts/daily-stages.ts:6344 owns card packaging. plugins/kk/scripts/cover-compositor.ts:766 measures preview layout.

### Design

Daily review boundary surrounding dailyCover, normalization, dailyXhsRender and publish preparation. Reuse existing local review capabilities and geometric evidence. Preserve all content-safety checks.

Follow ADR-070 and docs/design/daily-h3-visual-review.md. Keep the public plan backward compatible and document any new surface.

### Plan

1. Capture the failing behavior with an offline fixture before changing production code.
2. Review raw art for pseudo-text, quantity, unintended marks and source fidelity. Review composed crops for clipping, overlap, readable type, role and deck coherence. Distinguish authorized type from generated lettering.
3. Persist per-image input digest, reviewer version, observed evidence, region, reason, and accepted, rejected or pending outcome. Treat missing tools, ambiguous findings and malformed responses as pending.
4. Exclude stale, pending or rejected images from packaging, including older manifests. Preserve optional channel isolation and explicit failure reports.
5. Create known-good and deliberately defective fixtures. Replay unavailable judge, malformed verdict and changed image after review. Inspect frozen payloads for excluded artifacts and verify unaffected channels continue.

### Solution

Goal: gate local H3 assets on separate raw and final reviews, recheck exact image bytes at packaging and retain text-only channels.
Non-goals: external judging, model installation, provider generation, automatic visual repair and workflows.
AC1: offline stage replay with defective, clean, stale and inconclusive verdicts plus a local human-review path.

- R1/R2: plugins/kk/scripts/daily-visual-review.ts:174,243,281 builds group inventories, image and source hashes, local reviewer requests and validated receipts. Each verdict requires named checks, observations, normalized regions, reason, reviewer identity/version and a matching input digest. Missing, malformed or ambiguous verdicts remain pending. A reviewer executable and offline decisions share one contract.
- R1/R3: plugins/kk/scripts/daily-stages.ts:1444,3354,3920,3975,6526 retains raw cover bytes, generates actual square and WeChat crops, checks wide/social, card raw/final and optional figures, then rebuilds image-bearing variants from accepted paths. apps/cli/src/publish-matrix.ts:2581 verifies bound files and variant hashes at freeze. Ordinary non-H3 runs keep existing behavior.
- docs/04_DESIGN.md:3270 and docs/design/daily-h3-visual-review.md document setup, decision schema, replay, withholding and safety/freeze order.
- RED .spur/run/0544-red.log and 0544-red2.log. Focused runs 34 + 52 passed, 0 failed, helper coverage 91.30% functions / 96.62% lines. CLI typecheck and plugin bundle passed. .spur/run/0544-freeze.log records a real freeze of eight variants retaining audio and excluding a pending cover.
- Real offline fixtures: normalized a copy of the centered H3 cover and generated five review requests under .works/tmp/test-0544/real-cover/23-cover/review. Independent visual inspection accepted card 02 raw in .works/tmp/test-0544/real/25-xhs/review, withheld the composed card because no full deck was available, and returned no approved paths. No local VLM, network review, publishing or production change.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | plugins/kk/scripts/daily-visual-review.ts:59 separates raw and composed checklists. plugins/kk/scripts/daily-stages.ts:1469 includes crops and the daily card stage supplies full deck context. |
| R2 | MET | plugins/kk/scripts/daily-visual-review.ts:63 validates regions and named checks. plugins/kk/scripts/daily-visual-review.ts:130 binds decisions to unchanged bytes and records pending outcomes. plugins/kk/tests/daily-visual-review.test.ts:54 covers unavailable and malformed reviews. |
| R3 | MET | plugins/kk/scripts/daily-stages.ts:3356 validates rendered video, path order and input hashes. plugins/kk/scripts/daily-stages.ts:3577 withholds all dependent video variants. plugins/kk/scripts/daily-stages.ts:3611 includes the receipt and MP4 in freeze evidence checked at apps/cli/src/publish-matrix.ts:2579. plugins/kk/tests/daily-visual-review.test.ts:95 checks older card manifests. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | test | plugins/kk/tests/daily-visual-review.test.ts:80 exercises approved, defective and changed bytes. plugins/kk/tests/daily-visual-review.test.ts:129 verifies all four video variants and retained text and audio. plugins/generations/video-gen/tests/video-gen.test.ts:421 validates render provenance. .spur/run/0544-freeze.log:1 confirms eight variants retained audio without a pending cover. |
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

- 2026-12-13T07:02:15.412Z todo → wip (system)
- 2026-12-13T07:21:12.250Z wip → testing (system)
- 2026-12-13T07:21:14.409Z testing → done (system)

