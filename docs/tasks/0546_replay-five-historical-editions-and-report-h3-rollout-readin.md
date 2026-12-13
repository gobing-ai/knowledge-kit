---
schema_version: 1
name: Replay five historical editions and report H3 rollout readiness
status: done
template: feature-impl
created_at: 2026-12-13T05:45:23.838Z
updated_at: "2026-12-13T08:03:29.861Z"
feature_id: L5
priority: P1
estimate_hours: 5

dependencies: ["0541", "0545"]
done_forced: "false"
done_reason: unforced close
---

## 0546. Replay five historical editions and report H3 rollout readiness

### Background

Implements R7 — Historical replay demonstrates readiness without publishing.

Use installed execution because checkout skills and the live package can diverge. The acceptance record must distinguish provider samples from offline doubles.

Depends on Check local MLX prerequisites and bound daily image execution and Resume accepted artwork and limit visual repair to one attempt.

### Requirements

- [x] R1. Prepare redacted product, policy, research, market and abstract cases, plus consecutive days and the 20261212 regression. Exercise installed skill discovery and preflight drift from a clean cwd.
- [x] R2. Replay each isolated edition then resume in place. Produce contact sheets, provider and model inventory, screenshot dimensions, timing and retry counts, verdicts, hashes and exact rerun instructions.
- [x] R3. Compare against prior renders. Report missing real H3 evidence and unresolved failures explicitly. Recommend hold or rollout without editing scheduled jobs, sending messages or publishing.

### Acceptance Criteria

- [x] AC1 — Historical replay demonstrates readiness without publishing

Verification evidence. Run deterministic fixtures before any local GPU pass. Verify no cloud or publication calls, zero unchanged rerender calls, accepted-only manifests and bounded completion time. Run bun run gate and Spur checks on the integrated tree.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-13T05:46:28.204Z

Follow ADR-070 and task 0539. Offline doubles verify wiring. Report real H3 evidence separately. Leave activation and publishing disabled.

apps/cli/tests/kk-news-generate.e2e.test.ts:724 replays an installed package. apps/cli/src/commands/content-launch.ts:371 resolves installed visual skills.

### Design

apps/cli/tests/kk-news-generate.e2e.test.ts and docs/design/daily-h3-visual-review.md. Put replay evidence under the project works test area, with harness receipts under .spur/run.

Follow ADR-070 and docs/design/daily-h3-visual-review.md. Keep the public plan backward compatible and document any new surface.

### Plan

1. Capture the failing behavior with an offline fixture before changing production code.
2. Prepare redacted product, policy, research, market and abstract cases, plus consecutive days and the 20261212 regression. Exercise installed skill discovery and preflight drift from a clean cwd.
3. Replay each isolated edition then resume in place. Produce contact sheets, provider and model inventory, screenshot dimensions, timing and retry counts, verdicts, hashes and exact rerun instructions.
4. Compare against prior renders. Report missing real H3 evidence and unresolved failures explicitly. Recommend hold or rollout without editing scheduled jobs, sending messages or publishing.
5. Run deterministic fixtures before any local GPU pass. Verify no cloud or publication calls, zero unchanged rerender calls, accepted-only manifests and bounded completion time. Run bun run gate and Spur checks on the integrated tree.

### Solution

Goal: exercise the packaged daily image stages offline for five redacted historical cases, resume each edition, and separately inventory authentic local H3 samples and prior renders. Hold activation without live and independent review evidence.
AC1: validate installed skill discovery and drift detection, repeated source protection, accepted-only packaging, unchanged rerender counts, image dimensions, comparison sheets, timing and reproducible manifests.

R1/R2. apps/cli/tests/daily-h3-replay.ts:130,226,294,310,363 packs and extracts the candidate with installed dependencies, validates clean-cwd skill discovery and the divergent preflight refusal, and runs five redacted 20261208–12 editions twice through packaged stages. It records ordered hashes, review and packaging decisions, route versus fixture provenance, elapsed times and an adjacent repeat. The separate saved evidence inventory uses local files only. apps/cli/tests/daily-h3-replay-0546.test.ts:6 supplies the executable assertions.
R3. docs/design/daily-h3-visual-review.md:162 records exact commands, missing historical pairs, observed comparisons and the recommendation to HOLD scheduled activation. plugins/kk/scripts/cover-compositor.ts:344 fixes the orphaned final glyph exposed by the first research contact sheet. The replacement preserves explicit breaks, uniform title styling and protected model names.
Evidence. .spur/run/0546-red.log and 0546-orphan-red.log failed first. .spur/run/0546-installed.log records 73 assertions, 26.2 s, 20 initial offline calls, zero resume or live calls, two withholding controls and 55 unchanged image hashes. .works/tmp/test-0546/replay-lUGyKK contains report.json, covers.png, cards.png and saved-h3.png. 58 adjacent compositor and normalization tests passed, CLI typecheck, scoped Biome, checkout bundle and diff check passed. Four saved source manifests identify h3-local/h3. No new H3 generation or external publishing. Integrated gate and Spur checks are owned by the host pipeline.

Integration remediation. L5-integrated3.log showed EPERM while probing a dying H3 process group and a disappearing font during pack. The new isolated regression reproduced EPERM before the correction (0546-eperm-red.log). Treating EPERM as busy retains the lease marker and bounds waiting by the queue deadline. All 20 fake-wrapper tests passed (0546-h3-confirm.log). A private CLI build and plugin bundle now use a copied workspace lockfile, and the replay compares the staged and extracted font hashes. All 74 assertions passed in 27.9 s (0546-isolated.log, .works/tmp/test-0546/replay-99RnDb/report.json). CLI and image-gen typechecks and scoped Biome passed. Live generation and rollout remain on hold.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | apps/cli/tests/daily-h3-replay.ts:15 defines five consecutive redacted cases including GPT-6.3 Astra. apps/cli/tests/daily-h3-replay.ts:155 builds a private package, verifies installed skills and checks exit 5 for drift from a separate directory. apps/cli/tests/daily-h3-replay.ts:395 checks adjacent repetition. |
| R2 | MET | apps/cli/tests/daily-h3-replay.ts:251 runs the installed stages twice and records calls, timing, decisions, hashes and dimensions. apps/cli/tests/daily-h3-replay.ts:335 produces three comparison sheets. docs/design/daily-h3-visual-review.md:173 gives rerun instructions. Independent SHA-256 recomputation matched all 55 images in replay-99RnDb. |
| R3 | MET | docs/design/daily-h3-visual-review.md:187 distinguishes archived images, missing pairs, layout controls and live evidence. apps/cli/tests/daily-h3-replay.ts:422 records hold, zero live requests and no forbidden commands. The sampled December 12 comparison and open gaps are explicit at docs/design/daily-h3-visual-review.md:208. |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | test | apps/cli/tests/daily-h3-replay-0546.test.ts:9 and .spur/run/0546-isolated.log:9 confirm 74 assertions. The retained report shows 20 initial fixture calls, zero resume calls, zero withheld leaks, two pending controls and 27.705 s elapsed. plugins/kk/tests/cover-compositor.test.ts:438 verifies orphan avoidance, and plugins/generations/image-gen/tests/providers/h3-local.test.ts:305 verifies the denied GPU probe deadline. Integrated bun run gate passed 7266 tests and the pre/post rules in .spur/run/L5-integrated4.log:82 and .spur/run/L5-integrated4.log:680. |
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

- 2026-12-13T07:58:58.250Z todo → wip (system)
- 2026-12-13T08:03:27.621Z wip → testing (system)
- 2026-12-13T08:03:29.754Z testing → done (system)

