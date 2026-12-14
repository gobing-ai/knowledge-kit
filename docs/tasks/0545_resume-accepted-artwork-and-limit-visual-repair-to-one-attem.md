---
schema_version: 1
name: Resume accepted artwork and limit visual repair to one attempt
status: done
template: feature-impl
created_at: 2026-12-13T05:45:23.837Z
updated_at: "2026-12-14T00:24:45.484Z"
feature_id: L5
priority: P1
estimate_hours: 6

dependencies: ["0540", "0544"]
done_forced: "false"
done_reason: unforced close
---

## 0545. Resume accepted artwork and limit visual repair to one attempt

### Background

Implements R6 — Recovery repairs only affected images and stops after one visual retry.

Existing card reuse looks up an output by index. A changed subject, reordered item or short edition can silently inherit a previous image.

Depends on Route daily cover cards and optional figures through explicit local H3 and Review raw H3 art and final crops before daily packaging.

### Requirements

- [x] R1. Separate stable source and role identity from presentation order. Hash scene, references, style, model and framing for raw art, plus copy, crops, fonts and review version for derived reuse.
- [x] R2. Atomically record one reason-specific correction against the original rejected input before spending. A changed retry prompt must not reset the counter. Reconcile interrupted attempts and concurrent resumes.
- [x] R3. Reuse unchanged accepted siblings, recompose copy-only edits without a model call and stop after a second rejection. Keep previous evidence isolated from the current publish set.

### Acceptance Criteria

- [x] AC1 — Recovery repairs only affected images and stops after one visual retry

Verification evidence. Count stub invocations for unchanged replay, reordered and removed cards, copy-only edits, changed references and old unkeyed cache. Interrupt before and after render, resume twice, and prove one retry maximum and byte-stable accepted siblings.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-13T05:46:26.453Z

Follow ADR-070 and task 0539. Use the original input as the retry key across restarts. Keep transport and layout corrections separate.

plugins/kk/scripts/daily-stages.ts:6381 reads previous output by card index. plugins/kk/scripts/daily-stages.ts:5917 allows short plans.

### Design

plugins/kk/scripts/daily-stages.ts resume branches, card manifest, cover cache and review records. Preserve provider transport and text-overflow budgets.

Follow ADR-070 and docs/design/daily-h3-visual-review.md. Keep the public plan backward compatible and document any new surface.

### Plan

1. Capture the failing behavior with an offline fixture before changing production code.
2. Separate stable source and role identity from presentation order. Hash scene, references, style, model and framing for raw art, plus copy, crops, fonts and review version for derived reuse.
3. Atomically record one reason-specific correction against the original rejected input before spending. A changed retry prompt must not reset the counter. Reconcile interrupted attempts and concurrent resumes.
4. Reuse unchanged accepted siblings, recompose copy-only edits without a model call and stop after a second rejection. Keep previous evidence isolated from the current publish set.
5. Count stub invocations for unchanged replay, reordered and removed cards, copy-only edits, changed references and old unkeyed cache. Interrupt before and after render, resume twice, and prove one retry maximum and byte-stable accepted siblings.

### Solution

Goal: key local H3 art independently of order, retain verified raw and derived bytes, and reserve one visual correction per original scene before spend. Keep existing transport and safety rules.
AC1: exercise production stages with an offline renderer and reviewer, inspect call counts and manifests through reorder, shorter editions, copy edits, rejections, interrupted and concurrent resumes.

R1/R3. plugins/kk/scripts/daily-artwork-cache.ts:37,49,140,189 separates stable raw identities and derived inputs, serializes the local stage and validates image bytes before reuse. plugins/kk/scripts/daily-stages.ts:1306,1489,6651 integrates the cache with cover generation/normalization and ordered card packaging. plugins/generations/image-gen/src/index.ts:340 verifies the raw copy-only input and bypasses provider resolution. The ordinary image and non-episode routes remain unchanged.
R2. plugins/kk/scripts/daily-visual-review.ts:130,208 archives verified evidence and withholds a rejected attempt even if the card moves. plugins/kk/scripts/daily-artwork-cache.ts:100,140 records the first failed check, reserves one correction exclusively before spend and reconciles a complete response after interruption. An unknown interrupted correction cannot spend again and needs reconciliation. The next render invocation owns correction, including after offline review.
AC1. RED logs .spur/run/0545-{red,plugin-red,terminal-red,cover-red,real-red}.log. GREEN 105 focused tests and 38 adjacent stage tests with zero failures. Cache helper coverage 100% functions and 96.99% lines. Scoped Biome, CLI and image-gen typechecks, plugin bundle and git diff --check passed. The real compiled plugin recomposed .works/tmp/test-L5-real/card-daily-news-card-illustration-01.png with changed copy into .works/tmp/test-0545/real-card/content-daily-news-card-01.png (1080x1440). Provider resolution was wired to throw and did not run. Both raw SHA-256s were 3819ffeb6330f2bb02338cbe9360ca7b65ffece8ff159ce6eb77ed9182a02ef2. The 768x1024 raw size warning is expected for this H3 input. No generation, external actions or production activation.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `plugins/kk/scripts/daily-artwork-cache.ts:49-73` versions recipe and compositor inputs. `plugins/kk/scripts/daily-artwork-cache.ts:140-175` separates scene key from composition digest. |
| R2 | MET | `plugins/kk/scripts/daily-artwork-cache.ts:37-47` serializes resumes and `plugins/kk/scripts/daily-artwork-cache.ts:144-163` persists a correction reservation before calling the renderer. |
| R3 | MET | `plugins/kk/scripts/daily-artwork-cache.ts:172-185` recomposes from checked raw bytes. `plugins/kk/tests/daily-artwork-resume.test.ts:117` exercises terminal rejection. `plugins/kk/scripts/daily-stages.ts:3997` prevents stale inline source reuse. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| R6 — Recovery repairs only affected images and stops after one visual retry | MET | test | `plugins/kk/tests/daily-artwork-resume.test.ts:88-181` exercises reorder, shorter decks, copy edits, interruptions, concurrent resumes, reference changes and the retry ceiling. `apps/cli/tests/kk-workflow-stages.test.ts:4430` redraws only the changed inline figure. |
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

- 2026-12-13T07:31:41.831Z todo → wip (system)
- 2026-12-13T07:35:51.953Z wip → testing (system)
- 2026-12-13T07:35:54.112Z testing → done (system)

