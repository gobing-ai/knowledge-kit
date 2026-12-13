---
schema_version: 1
name: Keep daily headlines intact and ground cover and XHS artwork in episode evidence
status: done
template: standard
created_at: 2026-12-13T04:32:05.911Z
updated_at: "2026-12-13T04:43:28.593Z"

feature_id: L4
done_forced: "false"
done_reason: unforced close
---

## 0539. Keep daily headlines intact and ground cover and XHS artwork in episode evidence

### Background

Captured from the creation title: "Keep daily headlines intact and ground cover and XHS artwork in episode evidence".

### Requirements

Preserve model names and uniform typography across crops. Ground daily cover and Xiaohongshu scenes in source actions and verify render paths.

### Acceptance Criteria

- [x] AC1 — Both spaced and unspaced headlines preserve GPT-6.3 Astra with uniform text.
- [x] AC2 — Daily scenes use source evidence and XHS content survives center crop with distinct scenes.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

### Design

Group Latin names before wrapping. Preserve frozen identity, master-plan keys and the generic card preset. Select the sourced action before assigning a palette. Pass framing through the existing content slot. Only short derived plans add requestedCards to distinguish a deliberate short edition from an incomplete legacy plan.

### Plan

Reproduce, compare vendor skills, update composition and rendering, verify

### Solution

- plugins/kk/scripts/cover-compositor.ts:256 groups mixed Latin/version tokens and composites one white headline across rows.
- plugins/kk/skills/daily-news-cover/SKILL.md:42 and plugins/kk/skills/daily-news-illustrations/SKILL.md:42 select evidence, apply a swap test, and distinguish crop geometry. Vendor comparison in docs/design/daily-news-visual-skills.md §2.
- plugins/generations/dailynews-gen/src/script-plan.ts:298 rejects repeated or invalid content scenes. plugins/kk/scripts/daily-stages.ts:5872 uses complete titles and emits short editions, :6322 applies framing by role. plugins/kk/scripts/kk-workflow-stages.ts:1058 checks short-plan provenance and role structure.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | plugins/kk/tests/cover-compositor.test.ts:155, apps/cli/tests/kk-workflow-stages.test.ts:3910 and plugins/generations/dailynews-gen/tests/script-plan.test.ts:714. bun run gate passed 7205 tests, 60 pre and 3 post rules. See docs/design/daily-news-visual-skills.md:41 for comparison. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | test | plugins/kk/tests/cover-compositor.test.ts:155 and .spur/run/0539-preview/manifest.json. Both headline forms and both sizes, uniform white typography. |
| AC2 | MET | test | apps/cli/tests/kk-workflow-stages.test.ts:3910, plugins/generations/dailynews-gen/tests/script-plan.test.ts:714 and .spur/run/0539-replay.ts. Chromium composed six saved layers. Candidate scenes and prompt inspected separately. New provider artwork remains unverified. |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

The daily pipeline uses daily-news-illustrations. The generic xhs-images path and publication are unchanged. Existing artwork is cached by index, so replay revised episodes in a clean directory. Scene relevance and count fidelity need visual inspection after live generation. No publication. An attempted offline replay started the installed image-gen for card 01 and was stopped before image output. Provider receipt and billing are unknown.

### References

<!-- Links to features, docs, ADRs, related tasks, or external references. -->

### History

- 2026-12-13T04:33:12.872Z backlog → todo (system)
- 2026-12-13T04:33:13.784Z todo → wip (system)
- 2026-12-13T04:41:04.173Z wip → testing (system)
- 2026-12-13T04:43:28.496Z testing → done (system)

