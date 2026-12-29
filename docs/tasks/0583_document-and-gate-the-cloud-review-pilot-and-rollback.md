---
schema_version: 1
name: Document and gate the cloud review pilot and rollback
status: done
template: feature-impl
created_at: 2026-12-28T23:11:02.244Z
updated_at: "2026-12-29T18:14:42.685Z"
feature_id: L6
priority: P2
estimate_hours: 4

dependencies: ["0582"]
ac_altitude: task-local
ac_numbering: task-local
done_forced: "false"
done_reason: unforced close
---

## 0583. Document and gate the cloud review pilot and rollback

### Background

Implements R12 — Rollout requires measured quality, cost and rollback evidence.

docs/design/daily-review-recovery.md:93 describes a reference workload and :99 separates the cost target from a hard ceiling. docs/design/daily-h3-visual-review.md:184 limits the synthetic reviewer to fixture checks.

**Refine corrections (2026-12-28)**
- A synthetic pass cannot establish real accuracy or cost. Separate rehearsal from operator-approved measurement.
- A HOLD is required when measured evidence is missing.

### Requirements

- [x] R1. Sync operator guidance, docs/04_DESIGN.md and L5 compatibility with the implemented surface. Compare labeled offline and opt-in cloud runs. Require separate approval for paid calls, hard cap and activation.
- [x] R2. Given a labeled evaluation set, the seventeen-review reference workload and an explicit rollout decision, when the operator compares the candidate with the offline baseline, ensure documented accuracy, cost, memory and elapsed-time thresholds govern opt-in activation and explicit rollback preserves pending repairs and the local generation policy.

Scope boundary. Recheck 0582 retained R1–R11 drill and rerun the fixture. Operator owns hard cap, paid validation and activation separately. No automatic rollout or new runtime API.

### Acceptance Criteria

```gherkin
Scenario: AC1 — Rollout requires measured quality, cost and rollback evidence (req: R1; R2)
  Given a labeled evaluation set, the seventeen-review reference workload and an explicit rollout decision
  When the operator compares the candidate with the offline baseline
  Then documented accuracy, cost, memory and elapsed-time thresholds govern opt-in activation and explicit rollback preserves pending repairs and the local generation policy
```

Verify with `bun test scripts/tests/daily-review-recovery.heavy.test.ts`. Rehearse rollback with recorded usage for 17 reviews. Retain quality, latency, swap, peak memory, cost and pending-repair comparisons. Block rollout on missing measurements or failed targets.

### Q&A

**Decision (2026-12-28)** A synthetic pass cannot establish real accuracy or cost. Separate rehearsal from operator-approved measurement. Recheck 0582 retained R1–R11 drill and rerun the fixture. Operator owns hard cap, paid validation and activation separately. No automatic rollout or new runtime API.

### Design

L6 · ADR-074 and ADR-075 · docs/design/daily-review-recovery.md

Add a pilot decision table to docs/design/daily-review-recovery.md and synchronize docs/04_DESIGN.md with the actual config, reports and rollback. Compare the same cleared labeled set under both policies. Count all billed retries and unknowns. Require zero critical false accepts, no regression on good cases, no local overlap or host memory alarm, completion inside deadline and at most USD 0.05 per reference day. Record versions, latency, swap and peak memory. A missing measurement or failed target yields HOLD. Rehearse explicitly switching to offline under host admission or pending-only without losing repairs. Document the evidence path and operator decision.

Recheck 0582 retained R1–R11 drill and rerun the fixture. Operator owns hard cap, paid validation and activation separately. No automatic rollout or new runtime API.

At refinement, HEAD 40f80f22 had one worktree and no WIP tasks. Recheck shared files before starting. Names introduced here are proposed contracts.

AC1 covers L6 R12. Rehearse rollback with recorded usage for 17 reviews. Retain quality, latency, swap, peak memory, cost and pending-repair comparisons. Block rollout on missing measurements or failed targets.

### Plan

1. Confirm Bun 1.4.3 and the current dependency graph. Recheck 0582 retained R1–R11 drill and rerun the fixture. Build an isolated bundle for CLI or stage tests. Keep the global install untouched.
2. Capture the failing case first in `scripts/tests/daily-review-recovery.heavy.test.ts` (extend existing tests or create missing fixtures). Rehearse rollback with recorded usage for 17 reviews. Retain quality, latency, swap, peak memory, cost and pending-repair comparisons. Block rollout on missing measurements or failed targets.
3. Implement R1 at the named boundaries and exercise R2 via AC1. Preserve the scope limits above.
4. Run `bun test scripts/tests/daily-review-recovery.heavy.test.ts` in isolation. Retain redacted inputs, observations and exit status with the task. Sync affected surface docs and run the project gate on the integrated tree.

### Solution

Documented and gated the cloud visual-review pilot (R12 / task 0583) without adding any runtime API, automatic rollout, paid call or scheduler surface. The gate is pure and executable in the existing heavy drill, and rollback is rehearsed explicitly to offline against pending repairs and the shared local-generation lease.

| File:line | Change |
| --- | --- |
| `docs/design/daily-review-recovery.md:3` | Status note records that 0574–0582 shipped in this checkout, 0583 adds the pilot table/rollback guidance/gate rehearsal, and paid activation remains a separate operator approval. |
| `docs/design/daily-review-recovery.md:85` | Proof/rollout section now points at the retained R1–R11 drill evidence (`.spur/run/0582-drill-report.md`, `.spur/run/0582-drill-matrix.json`) and the R12 rehearsal evidence (`.spur/run/0583-pilot-rehearsal.md`, `.spur/run/0583-pilot-rehearsal.json`). |
| `docs/design/daily-review-recovery.md:109` | Added the pilot decision table: same cleared labeled set under offline and opt-in cloud policies, zero critical false accepts with every labeled defect rejected, no known-good acceptance regression, ledger reference-day cost ≤ USD 0.05 over 5 cover views + 12 card checks including retries and unknowns, no local generation overlap, host memory alarm thresholds (pressure normal, swap growth ≤ 256 MiB, peak RSS ≤ 1 GiB), elapsed time inside the configured workflow deadline, recorded versions/latency/swap/peak memory, separate operator approvals, and rollback; missing measurement or failed target yields HOLD, and L5 remains the offline baseline. |
| `docs/design/daily-review-recovery.md:136` | Added explicit rollback guidance: switch `visual_review_mode` to `offline` (or leave pending) under host admission, approve a changed pinned revision via `review-policy-approval.json`, preserve pending repairs/evidence/local generation policy, zero remote calls, never auto-activate. |
| `docs/04_DESIGN.md:3881` | Synchronized the implemented `workflows.kk-news-generate.visual_review_*` keys, CLI/report/Board artwork surfaces (`--dry-run` policy receipt, `kk news report`, digest/Board APIs, `kk news reconcile-artwork`), the pilot gate/HOLD rules, explicit offline rollback preserving pending repairs/evidence and the 0577 host lease policy, and L5 compatibility. |
| `scripts/tests/daily-review-recovery.heavy.test.ts:59` | Added 0583 rehearsal constants: rollback date, 17-review reference workload shape (5 cover views + 12 card checks / 6 cards), labeled defect roles, retry/unknown-usage roles, workflow deadline mirror and pilot thresholds. |
| `scripts/tests/daily-review-recovery.heavy.test.ts:153` | Added R12/0583 to the scenario→task matrix so retained drill evidence maps the new gate and rollback to 0583. |
| `scripts/tests/daily-review-recovery.heavy.test.ts:385` | Extended `runProcess` with optional process-group RSS sampling (peak memory) while preserving existing spawn behavior. |
| `scripts/tests/daily-review-recovery.heavy.test.ts:1007` | Extended the loopback fake Gemini endpoint with a rehearsal mode answering labeled defects as rejected, one transient 429 retry, and one accepted reply without usage metadata (unknown charge), plus request timestamps for latency. |
| `scripts/tests/daily-review-recovery.heavy.test.ts:1661` | Parameterized the cards review fixture (6 cards → 12 raw/final checks) and added the labelled review-set fixture, deterministic review-folder lookup and per-label outcome counter. |
| `scripts/tests/daily-review-recovery.heavy.test.ts:2124` | Implemented the pure `decideReviewPilot` gate returning GO/HOLD, ledger reference-day cost/usage summarizer (settled charges + reserved bounds for retries/unknowns) and host swap/pressure readers; every missing measurement or failed threshold produces a named HOLD. |
| `scripts/tests/daily-review-recovery.heavy.test.ts:2350` | Extended evidence flush to include `pilot` in the retained report and write `.spur/run/0583-pilot-rehearsal.json` and `.spur/run/0583-pilot-rehearsal.md` with gate, measurements, HOLD cases and rollback evidence. |
| `scripts/tests/daily-review-recovery.heavy.test.ts:3467` | Added the R12 test: runs the same cleared labeled set under offline human decisions and the opt-in gemini policy (17 reviews; ledger shows 18 attempts, 1 retry, 2 unknown charges), asserts 0 critical false accepts and no acceptance regression, computes reference-day cost (measured ≈ USD 0.009 ≤ 0.05), records latency/swap/peak memory/versions, rehearses unapproved (exit 5) and approved offline rollback preserving pending `artwork-status`/queue/bundle/review evidence with zero remote calls and non-overlapping VoxCPM/H3 lease intervals, and asserts GO plus 20 missing/failed HOLD cases and inclusive boundary GO. |

Durable evidence: `.spur/run/0583-pilot-rehearsal.md` and `.spur/run/0583-pilot-rehearsal.json` (written by the drill; the redacted full report also lands in `.works/test-artifacts/0582-daily-review-recovery/report.{json,md}`).

Validation: `bun test scripts/tests/daily-review-recovery.heavy.test.ts` twice → 6 pass / 0 fail (441 expects), 20.5 s and 20.0 s; `bun test scripts/tests/daily-local-admission.heavy.test.ts` → 6 pass / 0 fail; `bun run lint` clean; pre-check rules (60 rules) clean. Rechecked the retained 0582 R1–R11 drill matrix (`.spur/run/0582-drill-matrix.json`: all passed) and reran the fixture as part of those runs.

Post-review hardening (inline session-review `--fix all`, 2026-12-29): the pilot gate now also holds on `host-memory-measurement-missing` when measured pressure is required (darwin) but unavailable, and `evaluation-set-mismatch` now compares `defectsTotal` across both arms in addition to `goodTotal` (`scripts/tests/daily-review-recovery.heavy.test.ts:2134`, `:2171`); the R12 test flushes pilot evidence itself (`:4032`) so `.spur/run/0583-pilot-rehearsal.*` no longer depends on R11 test ordering; new negative cases (`evaluation-defect-set-mismatch`, `host-memory-measurement-missing`) were added (`:3870`, `:3913`); the file docblock (`:1`) and describe label (`:2559`) now cover 0582+0583 and R1–R12.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | docs/design/daily-review-recovery.md:109, docs/design/daily-review-recovery.md:132, docs/design/daily-review-recovery.md:136, docs/04_DESIGN.md:3881, plugins/kk/config.example.yaml:31, scripts/tests/daily-review-recovery.heavy.test.ts:3507, scripts/tests/daily-review-recovery.heavy.test.ts:3518, scripts/tests/daily-review-recovery.heavy.test.ts:3665, scripts/tests/daily-review-recovery.heavy.test.ts:3943, docs/tasks/0583_document-and-gate-the-cloud-review-pilot-and-rollback.md:77 |
| R2 | MET | docs/design/daily-review-recovery.md:109, docs/design/daily-review-recovery.md:136, docs/04_DESIGN.md:3881, scripts/tests/daily-review-recovery.heavy.test.ts:57, scripts/tests/daily-review-recovery.heavy.test.ts:2120, scripts/tests/daily-review-recovery.heavy.test.ts:2132, scripts/tests/daily-review-recovery.heavy.test.ts:2135, scripts/tests/daily-review-recovery.heavy.test.ts:2145, scripts/tests/daily-review-recovery.heavy.test.ts:2161, scripts/tests/daily-review-recovery.heavy.test.ts:2166, scripts/tests/daily-review-recovery.heavy.test.ts:2171, scripts/tests/daily-review-recovery.heavy.test.ts:2176, scripts/tests/daily-review-recovery.heavy.test.ts:2223, scripts/tests/daily-review-recovery.heavy.test.ts:3461, scripts/tests/daily-review-recovery.heavy.test.ts:3557, scripts/tests/daily-review-recovery.heavy.test.ts:3571, scripts/tests/daily-review-recovery.heavy.test.ts:3808, scripts/tests/daily-review-recovery.heavy.test.ts:3922, scripts/tests/daily-review-recovery.heavy.test.ts:3943, scripts/tests/daily-review-recovery.heavy.test.ts:4346, docs/tasks/0583_document-and-gate-the-cloud-review-pilot-and-rollback.md:27 |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | command | bun scripts/test-changed.ts scripts tests/session-evening-check.test.ts (PASS) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

## Independent review of 0583

Independent review of 0583 (L6 R12; AC1). No P1/P2 findings (P3/P4 advisory below). The delta is documentation plus the executable pilot-gate/rollback rehearsal in the heavy drill, with no new runtime API, scheduler surface, automatic rollout or paid call path. `docs/design/daily-review-recovery.md:3` records the 0574–0582 implementation status and that paid cloud activation remains a separate operator approval; `:94` points at the retained R1–R11 drill evidence (`.spur/run/0582-drill-report.md`, `.spur/run/0582-drill-matrix.json`, all eleven rows `passed`) and the R12 rehearsal files; `:109` adds the pilot decision table (same cleared labeled set under `offline` and opt-in `gemini`, zero critical false accepts with every labeled defect rejected, cloud ≥ offline known-good acceptance, ledger reference-day cost ≤ USD 0.05 over 5 cover views + 12 card checks including retries and unknowns, no local generation overlap, host memory pressure/swap/peak thresholds, elapsed inside the configured workflow deadline, recorded versions/latency/swap/peak, separate operator approvals, rollback, HOLD on any missing measurement or failed target); `:132` keeps the L5 contract as the offline baseline; `:136` documents explicit rollback to `offline` (or pending) under host admission with `review-policy-approval.json` re-approval for a changed pinned revision, zero remote calls, preserved pending repairs/evidence/local generation policy and no auto-activation. `docs/04_DESIGN.md:3881` mirrors the implemented `workflows.kk-news-generate.visual_review_*` keys (`plugins/kk/config.example.yaml:31`), `kk news generate --dry-run` redacted `reviewPolicy` receipt, `kk news report` `artwork` object/`## Artwork`, digest/Board surfaces, `kk news reconcile-artwork`, the HOLD gate rules, explicit offline rollback with `review-policy-approval.json` and the 0577 host lease policy, and L5 compatibility; the implemented constants match (`apps/cli/src/launch.ts:58` `DEFAULT_TIMEOUT_MS = 13_500_000` mirrored at `scripts/tests/daily-review-recovery.heavy.test.ts:65`, `PILOT_MAX_REFERENCE_DAY_USD = 0.05` at `:66`, peak 1 GiB at `:67`, swap growth 256 MiB at `:68`). The 0583 delta touches only `docs/design/daily-review-recovery.md`, `docs/04_DESIGN.md` and `scripts/tests/daily-review-recovery.heavy.test.ts` (registered in `scripts/test-suites.ts:85`), and `git status` confirms no runtime/config/scheduler file was added for 0583; `decideReviewPilot` (`scripts/tests/daily-review-recovery.heavy.test.ts:2120`) is a pure test-local gate and the operator still owns the hard ceiling, paid validation and activation, consistent with the task scope boundary "No automatic rollout or new runtime API".

The rehearsal (`scripts/tests/daily-review-recovery.heavy.test.ts:3461`) builds the 17-review reference workload (5 cover views + 12 card checks from 6 cards, `:57`–`:60`, `:1567`, `:3472`–`:3473`) and runs the same cleared labeled set under the offline policy with labeled human decisions (`:3507`–`:3513`) and under the opt-in `gemini` policy on the loopback fake endpoint in rehearsal mode (`:3518`–`:3522`; one 429 retry, two unknown-usage replies): offline and cloud both report 15/15 known-good accepted, 0 critical false accepts and 2/2 labeled defects rejected (`:3544`–`:3551`); the ledger shows 18 entries across 17 settled decisions with 1 retry and 2 unknown charges, recorded redacted usage (1968 in / 720 out / 2688 total tokens across 16 entries + 2 unknown) and reference-day cost USD 0.00895425 (known 0.001572 + unknown reserved 0.00738225) ≤ USD 0.05 (`:3552`–`:3566`, `ledgerReferenceDayCost` at `:2223` counts retries by decision attempts and charges unknowns at their reserved bound). Latency (585 ms total, 522 ms first-to-last request, 18 HTTP calls), host swap before/after, peak process-group RSS (~47 MB via `runProcess` `sampleRss` at `:383`), `kern.memorystatus_vm_pressure_level`, versions (model/policy/adapter/prompt/bun) and non-overlapping VoxCPM/H3 lease intervals are recorded in `.spur/run/0583-pilot-rehearsal.{md,json}`. Explicit rollback (`:3571`–`:3760`) freezes an edition with pending artwork (`partial`, due pending assets), seeds an enrollment queue and a pending malformed-response review receipt/request/inventory/ledger, then asserts an unapproved pinned offline switch exits 5 with identical file hashes and zero extra remote calls, an operator `review-policy-approval.json` offline revision exits 0 on `--dry-run` with redacted `reviewPolicy` and no fake-key leak, a direct stage rollback with the offline state refuses `policy-changed` without losing pending work, `kk news report` still shows `partial`/`reconcile-artwork`, all eight preserved files are byte-identical, and VoxCPM/H3 still serialize on the shared host lease (`localOverlap: false`). The gate decision (`:3758`–`:3941`) is GO on measured evidence, 20 named missing/failed cases each return HOLD with the matching hold code, inclusive boundaries (cost exactly USD 0.05, peak 1 GiB, swap growth 256 MiB, deadline equality, pressure 1) return GO, and retained evidence records operator decisions `paidCallsApproved: false`, `activationApproved: false`, `automaticRollout: false` and `remoteCallsDuringRollback: 0` (no automatic rollout and no paid/live calls).

Verification re-run: `bun test scripts/tests/daily-review-recovery.heavy.test.ts` → 6 pass, 0 fail, 441 expect() calls, 21.07 s (the single-file exit 1 is bun's repo-wide per-file coverage threshold only, per repo convention). The re-run regenerated `.spur/run/0583-pilot-rehearsal.md`/`.json` with the same decisions and measurements (GO, holds [], 18 entries / 17 decisions / 1 retry / 2 unknowns, cost USD 0.00895425, rollback preserved true, remote calls 0). Manifest light-gate entries PASS: `gate:format-lint:changed`, `gate:rules:pre`, typechecks including `apps/cli`/`apps/board`/`packages/kk-core`, `gate:test:apps/board`, `gate:test:apps/cli`, `gate:test:packages/kk-core`, `gate:test:plugins/generations/image-gen`, `gate:test:plugins/generations/voxcpm-tts`, `gate:test:plugins/publishings/podcast-pub`, `gate:test:scripts`.

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `docs/design/daily-review-recovery.md:109` pilot decision table (same cleared labeled set under offline/opt-in cloud, accuracy/cost/memory/deadline/version gates, separate operator approval rows, HOLD on missing/failed); `:136` explicit rollback to offline under host admission with `review-policy-approval.json`, preserved repairs/evidence/local-generation policy, zero remote calls; `:132` L5 offline baseline compatibility; `docs/04_DESIGN.md:3881` syncs actual `workflows.kk-news-generate.visual_review_*` keys (`plugins/kk/config.example.yaml:31`), `--dry-run` redacted policy receipt, report/Board artwork surfaces, `kk news reconcile-artwork`, HOLD rules, rollback and L5; `scripts/tests/daily-review-recovery.heavy.test.ts:3507` labeled offline baseline vs `:3518` opt-in cloud rehearsal over the same 17 layers; `:3665`–`:3684` unapproved exit 5 then operator-approved offline switch with redacted output and zero remote calls; `:3943` evidence records separate operator decisions (`paidCallsApproved: false`, `activationApproved: false`, `automaticRollout: false`); `docs/tasks/0583_document-and-gate-the-cloud-review-pilot-and-rollback.md:77` Solution map. |
| R2 | MET | `docs/design/daily-review-recovery.md:109` documents accuracy, cost, memory and elapsed-time thresholds governing opt-in activation and `:136` explicit rollback; `scripts/tests/daily-review-recovery.heavy.test.ts:2120` `decideReviewPilot` returns GO/HOLD from measured evaluation (critical false accepts `:2132`, known-good regression `:2135`, incomplete defect evaluation `:2138`, cost incl. retries/unknowns `:2145`, peak/swap memory `:2161`–`:2162`, host pressure `:2166`, deadline `:2171`, local overlap `:2176`, recorded versions `:2181`); `:2223` ledger cost adds settled charges plus reserved bounds for retries/unknowns; `:3461` R12 test attains 5 cover views + 12 card checks = 17 reviews (18 ledger entries, 1 retry, 2 unknowns, USD 0.00895425 ≤ 0.05) with recorded latency/swap/peak/versions; `:3571` explicit offline rollback preserves pending `artwork-status`/bundle/queue and review evidence byte-for-byte with zero remote calls and serialized VoxCPM/H3 lease intervals; `:3808` 20 missing/failed HOLD cases and `:3922` inclusive-boundary GO; retained evidence `.spur/run/0583-pilot-rehearsal.md` and `.spur/run/0583-pilot-rehearsal.json`; `docs/tasks/0583_document-and-gate-the-cloud-review-pilot-and-rollback.md:27` HOLD on missing measurement. |

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| AC1 | MET | command | Manifest `gate:test:scripts` PASS (`bun scripts/test-changed.ts scripts tests/session-evening-check.test.ts`); local re-run `bun test scripts/tests/daily-review-recovery.heavy.test.ts` → 6 pass, 0 fail, 441 expect() calls, 21.07 s. Retained evidence `.spur/run/0583-pilot-rehearsal.md` / `.json`: GO with labels 15/15 known-good and 2/2 defects rejected (offline 0 critical false accepts), 17-review reference workload (5 cover views + 12 card checks), ledger 18 entries / 17 decisions / 1 retry / 2 unknown charges, cost USD 0.00895425 ≤ 0.05, latency 585 ms vs 13,500,000 ms deadline, swap growth 0 B, peak RSS ~47 MB, pressure 1, versions recorded, 20 HOLD cases + inclusive-boundary GO, explicit offline rollback exit 5 unapproved / exit 0 approved with 0 remote calls and pending repairs/evidence/local lease preserved. |

| Severity | File | Finding | Recommendation |
| --- | --- | --- | --- |
| P1 | — | none | — |
| P2 | — | none | — |
| P3 | `scripts/tests/daily-review-recovery.heavy.test.ts:2166` | Host memory pressure is only gated when present (`memoryPressureLevel !== null && > 1`), so a failed or absent `kern.memorystatus_vm_pressure_level` read on macOS (where the sysctl is exposed) yields `null` and passes GO even though the documented rule says a missing measurement yields HOLD and the decision table row requires pressure ≤ 1 "where exposed". The R12 test never asserts non-null pressure on darwin (`:3525` reads it, only `memoryPressureBefore === null || <= 1` is asserted at `:3797`). | Add a `host-memory-missing` hold when the platform exposes the sysctl but the read returns null (or record an explicit exposure flag), add it to the negative gate cases, and assert `memoryPressureLevel !== null` on darwin in the rehearsal. |
| P3 | `scripts/tests/daily-review-recovery.heavy.test.ts:2129` | Evaluation-set equality compares only known-good totals (`cloud.goodTotal !== offline.goodTotal`); it does not compare `defectsTotal` between arms, and offline defect completeness is not checked (`offline.defectsRejected + offline.criticalFalseAccepts`). A cloud arm with a different labeled-defect count (e.g. one defect instead of two, rejected) would pass GO despite the table's "same labeled set and counts in both arms", and an offline baseline with a pending defect could pass while claiming "offline baseline also zero" false accepts. | Compare both `goodTotal` and `defectsTotal` across arms and require `defectsRejected + criticalFalseAccepts === defectsTotal` for both sides; add mismatch/incomplete-baseline negative cases. |
| P4 | `scripts/tests/daily-review-recovery.heavy.test.ts:3629` | The rollback rehearsal hashes eight preserved files (artwork-status, bundle, review-policy state, repair-queue, pending receipt/request, inventory, ledger) but no `4-publish/artwork-repair.json`, which the rollback docs (`docs/design/daily-review-recovery.md:139`, `docs/04_DESIGN.md:3901`) name as preserved. No repair artifact exists at freeze time in this rehearsal; rollback is a pure config/state switch with zero remote calls, so the preservation follows structurally but is unasserted for that file. | Seed a pre-existing `artwork-repair.json` (for example from an earlier partial repair) in the rollback edition fixture and include it in `preservedFiles`, or narrow the doc claim to the files exercised. |
| P4 | `scripts/tests/daily-review-recovery.heavy.test.ts:65` | Thresholds and the workflow deadline are mirrored as test-local constants (`DEFAULT_WORKFLOW_DEADLINE_MS`, `PILOT_MAX_*`, pricing constants in `daily-review-ledger.ts`) and `decideReviewPilot` exists only inside the heavy test, so drift from `apps/cli/src/launch.ts:58` `DEFAULT_TIMEOUT_MS` or the documented table is not caught automatically; the operator cannot invoke the gate outside running the heavy drill. Intentional per the "no new runtime API" boundary. | Import `DEFAULT_TIMEOUT_MS` (or a shared constant) instead of mirroring it, or add a fast-tier assertion pinning the mirror equality; keep the gate test-local only if the decision table remains the operator-facing contract. |
| P4 | `scripts/tests/daily-review-recovery.heavy.test.ts:1` | The file docblock and `describe` title still describe 0582 / R1–R11 only while the matrix now maps R1–R12 / 0574–0583, and `flushPilotEvidence` only runs via `flushEvidence()` at the end of the R11 test (`:4346`), so `.spur/run/0583-pilot-rehearsal.*` is refreshed only when the R11 test runs last and passes. The Solution table's `:370` reference for `runProcess` is 13 lines off (`:383`). | Update the docblock/describe label and the Solution line reference; flush pilot evidence from the R12 test itself (or an `afterAll`/shared hook) so R12 evidence does not depend on R11 test ordering. |

Verdict: PASS

### References

- Feature: L6

### History

- 2026-12-29T09:37:08.706Z todo → wip (system)
- 2026-12-29T09:48:14.380Z wip → testing (system)
- 2026-12-29T09:48:15.734Z testing → done (system)

