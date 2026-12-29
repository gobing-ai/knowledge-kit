---
schema_version: 1
name: Resolve daily reviewer policy across entry points
status: done
template: feature-impl
created_at: 2026-12-28T23:11:02.235Z
updated_at: "2026-12-29T03:07:21.179Z"
feature_id: L6
priority: P2
estimate_hours: 4

ac_altitude: task-local
ac_numbering: task-local
done_forced: "false"
done_reason: unforced close
---

## 0574. Resolve daily reviewer policy across entry points

### Background

Implements R1 — Scheduled and manual runs resolve the same review policy.

apps/cli/src/commands/content-generate.ts:277 rejects undeclared workflow settings. plugins/kk/scripts/daily-visual-review.ts:259 and :292 default generation and refresh to an environment variable.

**Refine corrections (2026-12-28)**
- A launch-only override misses independent stages and refresh. Resolve one policy at every ingress.
- The shared drill belongs to 0582. Use the component proof below first.

### Requirements

- [x] R1. Share typed policy resolution between content-launch, stage execution and recovery. Preserve offline defaults and pin nonsecret policy identity in receipts.
- [x] R2. Given an identical explicit reviewer policy and an empty interactive environment, when the schedule, CLI and recovery entry points resolve it, ensure all select the same adapter, model and limits and report missing setup before expensive work without leaking credentials.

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

Implements task 0574 (L6 R1/R2, AC1): one typed daily-review policy resolved at every ingress, pinned redacted in receipts, with missing setup refused before work and a changed pin refused pending explicit reapproval.

| File:line | Change |
| --- | --- |
| `packages/kk-core/src/review-policy.ts:87` | `resolveDailyReviewPolicy`: explicit config first, `KK_DAILY_VISUAL_REVIEWER` offline-only, offline human default; validates absolute existing executable, gemini credential (`GOOGLE_API_KEY`/`GEMINI_API_KEY`), positive gemini limit, never infers gemini from a key, computes a deterministic revision. |
| `packages/kk-core/src/review-policy.ts:152` | `redactDailyReviewPolicy` drops the executable path so receipts carry only mode/adapter/model/limit/source/readiness/revision. |
| `packages/kk-core/src/review-policy.ts:183` | `writeDailyReviewPolicyState`/`:188` `readPinnedReviewPolicyRevision`/`:209` `pinnedReviewPolicyConflict`: run-level `.review-policy.json` state plus launch-receipt pins and `review-policy-approval.json` explicit reapproval. |
| `packages/kk-core/src/index.ts:5` | Exports the shared policy types, resolver, redaction and pin helpers. |
| `apps/cli/src/commands/content-generate.ts:149` | Declares `visual_review_mode`, `visual_review_executable`, `visual_review_model`, `visual_review_limit_usd` on `NewsStageSettings` with offline defaults (`:188`, `:307`, `:339`). |
| `apps/cli/src/commands/content-generate.ts:366` | `resolveNewsReviewPolicy`, `requireReadyNewsReviewPolicy` (exit 5 naming missing setup, never values) and `refuseChangedNewsReviewPolicy`; direct-generation ingress adds the policy to the context (`:1418`), validates before stages and writes the run state (`:1479-1494`). |
| `apps/cli/src/commands/content-launch.ts:382` | `generate` resolves/validates/pins the policy before lock/preflight and passes the redacted receipt policy (`:475`); the unattended chained generate leg mirrors this (`:594-623`). |
| `apps/cli/src/launch.ts:77` | `LaunchReceipt`/`LaunchWorkflowOptions` carry optional redacted `reviewPolicy`; `:716` copies it into the launch receipt base (dry-run output keeps it without writing files). |
| `plugins/kk/scripts/daily-visual-review.ts:111` | Self-contained stage-side revalidation of the pinned state (credential/executable/limit, matching the core resolver's revision formula). |
| `plugins/kk/scripts/daily-visual-review.ts:168` | `resolveReviewPolicy` reads `.review-policy.json` state, explicit reviewer argument, or offline legacy-env/default fallback. |
| `plugins/kk/scripts/daily-visual-review.ts:204` | `policyRefused`/`:217` `refusedReport`: changed inventory/run pin refuses with `policy-changed` pending approval marker. |
| `plugins/kk/scripts/daily-visual-review.ts:254` | `evaluate` binds `reviewPolicy` into the request digest, suppresses the spawn when not ready, and pins the redacted policy on every receipt; inspect recomputes the same digest (`:401`). |
| `plugins/kk/scripts/daily-visual-review.ts:423` | `reviewArtwork`/`:472` `refreshReviews` preserve human decisions and legacy env offline, pin policy in inventory/report/receipts, and refuse changed pins unless explicitly approved. |
| `packages/kk-core/tests/review-policy.test.ts` | Unit coverage of every resolution, redaction, revision, state and pin branch. |
| `apps/cli/tests/content-launch.e2e.test.ts:820` | AC1 launch proofs: stripped env vs manual legacy override produce identical sanitized launch args and policy receipt, no credential/path leak, dry-run writes nothing, invalid setup refuses before render, `--skip-review` independent, changed pin reapproval. |
| `plugins/kk/tests/daily-visual-review.test.ts:259` | AC1 recovery proofs: state policy resolution across env variants, missing setup pending without spawning, human decisions/offline legacy preserved, changed pin refused until approval marker. |
| `docs/04_DESIGN.md:3749` | Surface contract for the four config keys, resolution precedence, refusal/redaction/state/reapproval and `--skip-review` independence. |
| `plugins/kk/config.example.yaml:31` | Commented example of the four `workflows.kk-news-generate.visual_review_*` keys. |

Non-obvious rule: the installed plugin script stays dependency-free by reading the run's `.review-policy.json` state instead of importing `@gobing-ai/kk-core`; receipts themselves remain redacted (no executable path, no credential).

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | packages/kk-core/src/review-policy.ts:97, packages/kk-core/src/review-policy.ts:162, apps/cli/src/commands/content-generate.ts:366, apps/cli/src/commands/content-launch.ts:388, apps/cli/src/launch.ts:716, plugins/kk/scripts/daily-visual-review.ts:168, plugins/kk/scripts/daily-visual-review.ts:423, plugins/kk/scripts/daily-visual-review.ts:472, apps/cli/src/commands/content-generate.ts:188 |
| R2 | MET | packages/kk-core/src/review-policy.ts:100, packages/kk-core/src/review-policy.ts:116, packages/kk-core/src/review-policy.ts:145, packages/kk-core/src/review-policy.ts:80, apps/cli/src/commands/content-generate.ts:371, plugins/kk/scripts/daily-visual-review.ts:111, plugins/kk/scripts/daily-visual-review.ts:95, plugins/kk/scripts/daily-visual-review.ts:279, apps/cli/tests/content-launch.e2e.test.ts:874, apps/cli/tests/content-launch.e2e.test.ts:984, plugins/kk/tests/daily-visual-review.test.ts:259, plugins/kk/tests/daily-visual-review.test.ts:305 |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | command | bun scripts/test-changed.ts apps/cli tests/commands/content-generate-article.test.ts tests/commands/content-generate-helpers.test.ts tests/commands/content-generate-inproc.test.ts tests/commands/content-generate-rows.test.ts tests/commands/content-generate.test.ts tests/commands/content-launch.test.ts tests/content-launch.e2e.test.ts tests/launch-recovery.test.ts tests/launch-safety-dag.test.ts tests/launch.test.ts (PASS), bun scripts/test-changed.ts packages/kk-core tests/index.test.ts tests/review-policy.test.ts (PASS) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

Independent review of 0574 (L6 R1/R2, AC1). No P1–P3 findings. One typed resolver (`resolveDailyReviewPolicy`) is shared by both CLI ingresses via `@gobing-ai/kk-core`; redacted policy identity is pinned in launch receipts and stage/review receipts; the stage/recovery script reads and revalidates the run-level `.review-policy.json` state, refuses missing setup before spawning, and refuses a changed pin pending `review-policy-approval.json`. Legacy env stays offline-only, an API key alone never selects gemini, dry-run writes nothing, and `--skip-review` remains independent. Verification re-run: `bun test apps/cli/tests/content-launch.e2e.test.ts plugins/kk/tests/daily-visual-review.test.ts packages/kk-core/tests/review-policy.test.ts` → 43 pass, 0 fail (368 expect calls). Manifest gate entries PASS (`gate:format-lint:changed`, `gate:rules:pre`, `gate:test:apps/cli`, `gate:test:packages/kk-core`). The `.spur/rules/strict/runtime-boundaries.yaml` exemption for `packages/kk-core/src/review-policy.ts` is a justified sync-structural exemption (same class as `registry.ts`: synchronous public kk-core API consumed by CLI), though file-scoped.

| Severity | File | Finding | Recommendation |
| --- | --- | --- | --- |
| P1 | — | none | — |
| P2 | — | none | — |
| P3 | — | none | — |
| P4 | `plugins/kk/scripts/daily-visual-review.ts` | Stage-side policy validation and revision formula mirror `packages/kk-core/src/review-policy.ts` because the installed plugin script cannot import the private workspace package; parity relies on matching constants and a duplicated test formula. | Keep the mirror covered; add a cross-seam parity assertion if the revision formula changes (0575/0578). |
| P4 | `.spur/rules/strict/runtime-boundaries.yaml` | The `no-direct-fs-io` exemption is file-scoped, so any future async fs usage in `review-policy.ts` would bypass the FileSystem seam. | Accept as sync-structural for the resolver/state helpers; route to the seam if async IO is added later. |
| P4 | `plugins/kk/scripts/daily-visual-review.ts:204` | An explicit reviewer argument to `reviewArtwork`/`refreshReviews` bypasses the changed-pin refusal (`explicit` early return). | Latent only — no production caller passes it; document as implicit approval or require the marker on revision change. |
| P4 | `packages/kk-core/src/review-policy.ts:193` | `.review-policy.json` stores the absolute executable path (internal, nonsecret) while receipts redact it; direct recovery with only a redacted launch receipt and no state file refuses policy-changed. | Expected handoff to 0578 recovery; every CLI stage verb writes the state file before stages run. |

Verdict: PASS

### References

- Feature: L6

### History

- 2026-12-29T02:53:32.892Z todo → wip (system)
- 2026-12-29T03:07:19.687Z wip → testing (system)
- 2026-12-29T03:07:21.170Z testing → done (system)

