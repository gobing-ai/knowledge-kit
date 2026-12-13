---
schema_version: 1
name: Route daily cover cards and optional figures through explicit local H3
status: done
template: feature-impl
created_at: 2026-12-13T05:45:23.828Z
updated_at: "2026-12-13T06:06:19.807Z"
feature_id: L5
priority: P0
estimate_hours: 5

done_forced: "false"
done_reason: unforced close
---

## 0540. Route daily cover cards and optional figures through explicit local H3

### Background

Implements R1 — Local daily rendering checks readiness and never silently falls back.

The cover and card commands read resolveNewsSettings but inline figures receive independent workflow vars. Empty fallback strings omit the provider chain.

Can start from task 0539.

### Requirements

- [x] R1. Resolve one effective local profile across launch, generate-cover, generate-cards, inline and reference attempts. Preserve generic image-gen selection and existing nonlocal overrides.
- [x] R2. Require h3-local/h3 with no implicit cloud candidate, including reference misses and failure resumes. Show effective provider, model and fallback without exposing environment values.
- [x] R3. Keep generic defaults portable and document opt-in, conflicting reference settings and rollback in docs/04_DESIGN.md.

### Acceptance Criteria

- [x] AC1 — Local daily rendering checks readiness and never silently falls back

Verification evidence. Capture all stage argv and generator envelopes with an offline stub and fake config. Assert h3-local/h3 and omitted fallback for normal, inline, reference and failure cases. Assert disabled inline stays off and generic callers retain existing behavior.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-13T05:46:17.657Z

Follow ADR-070 and task 0539. Use the existing empty-string fallback contract. A missing local runtime must not cause provider substitution.

apps/cli/src/commands/content-generate.ts:277 reads the workflow profile. plugins/kk/workflows/kk-news-generate.yaml:407 uses separate inline vars. plugins/kk/scripts/daily-stages.ts:1325 omits empty fallback.

### Design

apps/cli/src/commands/content-generate.ts and content-launch.ts, plugins/kk/scripts/daily-stages.ts and kk-workflow-stages.ts. Inspect kk-news-generate.yaml variable declarations without editing workflows.

Follow ADR-070 and docs/design/daily-h3-visual-review.md. Keep the public plan backward compatible and document any new surface.

### Plan

1. Capture the failing behavior with an offline fixture before changing production code.
2. Resolve one effective local profile across launch, generate-cover, generate-cards, inline and reference attempts. Preserve generic image-gen selection and existing nonlocal overrides.
3. Require h3-local/h3 with no implicit cloud candidate, including reference misses and failure resumes. Show effective provider, model and fallback without exposing environment values.
4. Keep generic defaults portable and document opt-in, conflicting reference settings and rollback in docs/04_DESIGN.md.
5. Capture all stage argv and generator envelopes with an offline stub and fake config. Assert h3-local/h3 and omitted fallback for normal, inline, reference and failure cases. Assert disabled inline stays off and generic callers retain existing behavior.

### Solution

Goal: route explicit local daily artwork through H3 consistently.
Non-goals: changing machine settings, generic image selection, workflow YAML and 0541 runtime admission.
AC1: provider isolation and routing evidence.

AC1 implementation and evidence

- `apps/cli/src/commands/content-generate.ts:310` independently pins the local provider on each selected route, clears inherited fallback and constrains enabled cover references. Mixed configurations retain nonlocal settings.
- `apps/cli/src/commands/content-launch.ts:378` reports the local profile and forwards the local cover pin only for opted-in inline generation.
- `plugins/kk/scripts/daily-stages.ts:1262` enforces the same contract at the stage boundary for direct invocations, reference retries and resumes.
- `docs/04_DESIGN.md:3258` and `docs/design/daily-h3-visual-review.md:11` document opt-in, conflict handling and rollback.
- Offline regression coverage in `apps/cli/tests/commands/content-generate-rows.test.ts:212`, `apps/cli/tests/content-launch.e2e.test.ts:82` and `apps/cli/tests/kk-workflow-stages.test.ts:1780`, 3136 and 4363. Five tests failed before the change. After refreshing the bundle, six focused tests passed with 44 assertions and zero failures. Focused coverage does not meet the whole-project threshold. CLI typecheck and git diff --check were clean. No live provider or machine configuration changes.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | apps/cli/src/commands/content-generate.ts:312-323,735-744,775-784 pins cover/XHS settings independently; apps/cli/src/commands/content-launch.ts:369-384 forwards the cover pin only to opted-in inline generation; plugins/kk/scripts/daily-stages.ts:1308-1311,3687-3689,6361-6368 applies the same route to direct stages. |
| R2 | MET | plugins/kk/scripts/daily-stages.ts:1262-1265 clears fallback and pins h3; :1308-1311 constrains reference attempts and :1365-1372 removes fallback from reference envelopes; apps/cli/tests/kk-workflow-stages.test.ts:3133-3150 verifies local reference failure retry stays h3-local/h3 with no fallback, and :4363-4374 verifies direct inline routing. |
| R3 | MET | Portable defaults remain minimax/generic image settings in apps/cli/src/commands/content-generate.ts:141-163; nonlocal fallback behavior remains covered at apps/cli/tests/kk-workflow-stages.test.ts:2768-2787; opt-in/conflict/rollback guidance is documented at docs/04_DESIGN.md:3258-3268 and docs/design/daily-h3-visual-review.md:8-14. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | test | apps/cli/tests/commands/content-generate-rows.test.ts:212-235, apps/cli/tests/content-launch.e2e.test.ts:82-100, apps/cli/tests/kk-workflow-stages.test.ts:3133-3150,4363-4374; bun test apps/cli/tests/commands/content-generate-rows.test.ts apps/cli/tests/content-launch.e2e.test.ts apps/cli/tests/kk-workflow-stages.test.ts --test-name-pattern 0540 → 3 pass / 0 fail (12 assertions); bun test apps/cli/tests/kk-workflow-stages.test.ts --test-name-pattern '0538 AC4' → 1 pass / 0 fail (17 assertions); bunx tsc --noEmit -p apps/cli/tsconfig.json and scoped git diff --check → PASS. |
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

- 2026-12-13T05:57:27.330Z todo → wip (system)
- 2026-12-13T06:05:57.264Z wip → testing (system)
- 2026-12-13T06:06:19.729Z testing → done (system)

