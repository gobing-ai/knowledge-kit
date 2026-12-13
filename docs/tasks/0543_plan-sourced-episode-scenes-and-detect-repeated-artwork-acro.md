---
schema_version: 1
name: Plan sourced episode scenes and detect repeated artwork across days
status: done
template: feature-impl
created_at: 2026-12-13T05:45:23.835Z
updated_at: "2026-12-13T06:51:07.484Z"
feature_id: L5
priority: P1
estimate_hours: 6

done_forced: "false"
done_reason: unforced close
---

## 0543. Plan sourced episode scenes and detect repeated artwork across days

### Background

Implements R4 — Episode scenes stay grounded and distinguish related stories across days.

The earlier tablet example dominated unrelated releases. Same-day string equality in dailynews-gen cannot detect equivalent scenes or a stale reference.

Can start from task 0539.

### Requirements

- [x] R1. Bind each role to admitted IDs, change, visible relation, uncertainty and reference provenance. Preserve headline and sourceIds and distinguish lead, detail and close.
- [x] R2. Reuse approved reference acquisition with source, size, timeout and local-provider checks. On missing or unusable reference retain the sourced text scene. Never introduce an unsupported visual claim.
- [x] R3. Compare normalized object/action and relation within the series and against available recent plans. Document the lookback and tie policy, cold start and legitimate continuing stories.

### Acceptance Criteria

- [x] AC1 — Episode scenes stay grounded and distinguish related stories across days

Verification evidence. Use two adjacent fixture days, paraphrased duplicates, a valid follow-up, unsupported and removed sources, a denied reference and a missing archive. Save the scene plan, reason codes and selected reference digest without network access.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-13T05:46:22.935Z

Follow ADR-070 and task 0539. Resolve evidence only from the admitted set. Accept missing history as a cold start.

plugins/generations/dailynews-gen/src/script-plan.ts:306 checks normalized equality. plugins/kk/scripts/cover-reference.ts:181 acquires references. plugins/kk/scripts/daily-stages.ts:5649 derives episode outputs.

### Design

plugins/kk/skills/{daily-news-cover,daily-news-illustrations,news-editorial}, plugins/generations/dailynews-gen/src/script-plan.ts, plugins/kk/scripts/{daily-stages,cover-reference}.ts.

Follow ADR-070 and docs/design/daily-h3-visual-review.md. Keep the public plan backward compatible and document any new surface.

### Plan

1. Capture the failing behavior with an offline fixture before changing production code.
2. Bind each role to admitted IDs, change, visible relation, uncertainty and reference provenance. Preserve headline and sourceIds and distinguish lead, detail and close.
3. Reuse approved reference acquisition with source, size, timeout and local-provider checks. On missing or unusable reference retain the sourced text scene. Never introduce an unsupported visual claim.
4. Compare normalized object/action and relation within the series and against available recent plans. Document the lookback and tie policy, cold start and legitimate continuing stories.
5. Use two adjacent fixture days, paraphrased duplicates, a valid follow-up, unsupported and removed sources, a denied reference and a missing archive. Save the scene plan, reason codes and selected reference digest without network access.

### Solution

Goal: bind daily cover and episode scenes to admitted evidence and explain or withhold repeated visual relations before rendering.
Non-goals: permission for new external image fetches, a visual judge, new publishing actions or changing frozen titles.
AC1: replay adjacent days with local fixtures and a fake executor, including source removal and reference refusal.

AC1 implementation and evidence

- `plugins/generations/dailynews-gen/src/script-plan.ts:10` accepts an optional visual evidence object on the existing card and cover schemas. `plugins/kk/scripts/daily-scenes.ts:101` records ordered role, source, change, framing, attribution and evidence hashes. Line 67 checks the previous seven calendar dates, live then archived, most recent first. Line 207 rechecks admission before rendering or reusing a card.
- `plugins/kk/scripts/daily-stages.ts:5976` persists the plan. Line 1320 verifies the cover source and frozen identity. Line 6444 binds the cached card to the scene. `plugins/kk/scripts/cover-reference.ts:199` verifies file type, size and prior cache hash in addition to the existing bounded acquisition. Planned renders record reference reason, source and digest when available. Legacy runs without a scene record stay compatible.
- `docs/04_DESIGN.md:3270` defines the lookback, ties, fallbacks and evidence format. The editorial and two artwork skills document the same contract. Matching normalizes selected common actions and objects. Grounding checks verbatim excerpts, not semantic truth or image pixels. Missing explicit visual fields use the legacy subject and admitted document title.
- `plugins/kk/tests/daily-scenes.test.ts:1` drives real daily stages with offline doubles. Three failing fixtures before implementation now pass. Focused runs passed 97 + 35 tests with 669 assertions. Scene module coverage reached 91.67% functions and 98.95% lines. The focused suites under-cover other modules. Dailynews-gen typecheck, formatting, bundled stage refresh and git diff --check passed.
- Replay using bun test plugins/kk/tests/daily-scenes.test.ts. Inspect .works/tmp/test-0543/story-wU4Jtk/ for adjacent-day scenes, blocked source removal, same-day paraphrases, denied reference fallback and the local approved-reference.json digest. No live provider or network call.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | plugins/kk/scripts/daily-scenes.ts:46 intersects documents with admitted items and removes exclusions. plugins/kk/scripts/daily-scenes.ts:157 records role, evidence, change, relation and uncertainty. plugins/kk/scripts/daily-stages.ts:1320 checks the frozen headline and source IDs before generation. |
| R2 | MET | plugins/kk/scripts/daily-stages.ts:1310 pins H3 locally. plugins/kk/scripts/daily-stages.ts:1369 checks the source URI and retains text on a miss or provider failure. plugins/kk/scripts/cover-reference.ts:200 bounds and fingerprints the image. plugins/kk/tests/daily-scenes.test.ts:107 exercises disabled, accepted and mismatched references. |
| R3 | MET | plugins/kk/scripts/daily-scenes.ts:67 searches seven previous dates newest first. plugins/kk/scripts/daily-scenes.ts:125 compares signatures and normalized subjects. docs/04_DESIGN.md:3278 documents tie order, cold start, reprisals and sourced follow-ups. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | test | plugins/kk/tests/daily-scenes.test.ts:65 exercises adjacent dates, missing history, repeated scenes, a changed excerpt and removed sources. plugins/kk/tests/daily-scenes.test.ts:129 rejects an unsupported change and paraphrased duplicate. The offline fixture at .works/tmp/test-0543/story-wU4Jtk/20260201/23-cover/approved-reference.json:1 records alpha, h3-local and SHA-256 10d34787f7144b84914086dafe7cf88029aeb654e96235b7785ee5a95f616139. |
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

- 2026-12-13T06:47:03.471Z todo → wip (system)
- 2026-12-13T06:51:05.241Z wip → testing (system)
- 2026-12-13T06:51:07.379Z testing → done (system)

