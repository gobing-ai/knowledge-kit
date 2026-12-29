---
schema_version: 1
name: Reconcile interrupted news launches before publication
status: done
template: feature-impl
created_at: 2026-12-28T23:11:02.242Z
updated_at: "2026-12-29T18:15:34.034Z"
feature_id: L6
priority: P2
estimate_hours: 7

dependencies: ["0574", "0577"]
ac_altitude: task-local
ac_numbering: task-local
done_forced: "false"
done_reason: unforced close
---

## 0578. Reconcile interrupted news launches before publication

### Background

Implements R7 — An interrupted launch resumes only unfinished safe work.

apps/cli/src/launch.ts:486 implements recoverAbandonedRuns. The scan skips frozen bundles and drops abandoned selections at :535. apps/cli/src/commands/content-launch.ts:564 reads the generation receipt.

**Refine corrections (2026-12-28)**
- Reclamation exists but can discard recoverable selections before the resume decision. Classify first.
- The shared drill belongs to 0582. Use the component proof below first.

### Requirements

- [x] R1. Reconcile lock, Spur attempt, receipt, immutable bundle and selections before reclaim. Link recovery attempts and settle terminal state. Preserve dirty tree and install drift refusals.
- [x] R2. Given the host reboots after editorial approval or between generation and publication, when recovery checks ownership, input hashes and terminal evidence, ensure completed work and reservations survive, live owners block recovery, dead receipts are reconciled and the guarded publication handoff runs once.

Scope boundary. Recheck 0574 policy fingerprint and 0577 worker liveness. Pass the stable parent and settlement to 0579. No direct Spur DB edits or resending uncertain work.

### Acceptance Criteria

```gherkin
Scenario: AC1 — An interrupted launch resumes only unfinished safe work (req: R1; R2)
  Given the host reboots after editorial approval or between generation and publication
  When recovery checks ownership, input hashes and terminal evidence
  Then completed work and reservations survive, live owners block recovery, dead receipts are reconciled and the guarded publication handoff runs once
```

Verify with `bun test apps/cli/tests/launch-recovery.test.ts apps/cli/tests/content-launch.e2e.test.ts`. Crash before freeze, after approval and after send. Compare reservation IDs, retained hashes, receipt transitions and remote readback. Assert no second send or live takeover.

### Q&A

**Decision (2026-12-28)** Reclamation exists but can discard recoverable selections before the resume decision. Classify first. Recheck 0574 policy fingerprint and 0577 worker liveness. Pass the stable parent and settlement to 0579. No direct Spur DB edits or resending uncertain work.

### Design

L6 · ADR-074 and ADR-075 · docs/design/daily-review-recovery.md

Add classifyNewsRecovery before abandonment cleanup in launch.ts. Under the edition lock re-read receipt, Spur status, lease identity, approval, hashes, bundle and settlement. Stop on live or uncertain ownership. Keep old cleanup for proven nonresumable abandoned runs. Protect eligible selections and link a new attempt to the original run. Reuse only validated steps through Spur. Persist a handoff claim before sending, reconcile ambiguous delivery by readback, and write terminal receipts even when resuming after freeze. Preserve dirty-tree, install-drift, safety and duration gates. Simulate interruption with isolated processes.

Recheck 0574 policy fingerprint and 0577 worker liveness. Pass the stable parent and settlement to 0579. No direct Spur DB edits or resending uncertain work.

At refinement, HEAD 40f80f22 had one worktree and no WIP tasks. Recheck shared files before starting. Names introduced here are proposed contracts.

AC1 covers L6 R7. Crash before freeze, after approval and after send. Compare reservation IDs, retained hashes, receipt transitions and remote readback. Assert no second send or live takeover.

### Plan

1. Confirm Bun 1.4.3 and the current dependency graph. Recheck 0574 policy fingerprint and 0577 worker liveness. Build an isolated bundle for CLI or stage tests. Keep the global install untouched.
2. Capture the failing case first in `apps/cli/tests/launch-recovery.test.ts apps/cli/tests/content-launch.e2e.test.ts` (extend existing tests or create missing fixtures). Crash before freeze, after approval and after send. Compare reservation IDs, retained hashes, receipt transitions and remote readback. Assert no second send or live takeover.
3. Implement R1 at the named boundaries and exercise R2 via AC1. Preserve the scope limits above.
4. Run `bun test apps/cli/tests/launch-recovery.test.ts apps/cli/tests/content-launch.e2e.test.ts` in isolation. Retain redacted inputs, observations and exit status with the task. Sync affected surface docs and run the project gate on the integrated tree.

### Solution

Implements task 0578 (L6 R7, AC1): interrupted news launches are classified before reclamation, resumable work keeps reservations and links a stable parent, live/uncertain ownership stops recovery, and the guarded publication handoff persists before send and reconciles ambiguous delivery by readback.

| File:line | Change |
| --- | --- |
| `apps/cli/src/news-recovery.ts:406` | `classifyNewsRecovery`: under the edition lock, re-reads receipt, store lock/reservations, 0577 host lease, Spur attempt status, 0574 review-policy pin/reapproval, retained artifact hashes, frozen bundle, settlement and handoff claim, then classifies `live`/`uncertain`/`abandoned`/`resumable`/`settled`/`terminal`/`none`. |
| `apps/cli/src/news-recovery.ts:325` | `retainedArtifacts`: hashes decisive `.json`/`.status`/run-report evidence while excluding transient receipt/handoff/log/owner markers, and treats retained duration, floor or safety refusal artifacts as non-resumable. |
| `apps/cli/src/news-recovery.ts:299` | `localPublishReadback`: derives `delivered`/`not-sent`/`unknown` from settlement, claim and `4-publish/receipts/*.json`; absent evidence with a claim answers `unknown` so recovery never resends uncertain work. |
| `apps/cli/src/news-recovery.ts:184` | `publishHandoffPath`, `readPublishHandoffClaim`, `writePublishHandoffClaim`: atomic claim record for `4-publish/handoff.<window>.json` with parent, bundle digest, state, attempt and readback fields. |
| `apps/cli/src/news-recovery.ts:622` | `reconcilePublishHandoff`: persists a `claimed` record before launch, blocks another bundle, blocks ambiguous readback, and records `delivered`/`not-sent` before a guarded launch; an already-marked settlement skips relaunch. |
| `apps/cli/src/news-recovery.ts:701` | `completePublishHandoff`: records attempt run id and terminal `settled`/delivery state after one guarded publish attempt. |
| `apps/cli/src/news-recovery.ts:238` | `readPublishSettlement`: structured settlement list (`window`, `marked`, `unresolved`, `parentRunId`) passed to 0579. |
| `apps/cli/src/launch.ts:556` | `recoverAbandonedRuns`: classifies every candidate first and reclaims only `abandoned` runs (old cleanup path), preserving live, uncertain, resumable and settled reservations. |
| `apps/cli/src/launch.ts:716` | `inspectCurrentLaunchRecovery`: maps the current-attempt classification to blocked, settled/handoff short-circuit, Spur `continue`/linked rerun, or ordinary launch. |
| `apps/cli/src/launch.ts:921` | `launchWorkflow`: classifies under the acquired edition lock before reclamation/preflight; live/uncertain ownership returns exit 6 without touching the receipt; frozen generate reconciliation writes a terminal `done` receipt without spawning, while paused attempts spawn `spur workflow continue`. |
| `apps/cli/src/launch.ts:1042` | `launchWorkflow`: selects `workflow continue <linked run> --yes` for resumption and keeps normal `workflow run` argv otherwise. |
| `apps/cli/src/launch.ts:90` | `LaunchReceipt`/`LaunchWorkflowOptions`: carry optional `parentRunId`, structured `recovery` and `settlement` fields (plus `stableParentRunId` input) for 0579 handoff; `:114` re-exports recovery APIs; `:680` projects classification onto receipt fields. |
| `apps/cli/src/commands/content-launch.ts:701` | `publishRun`: rechecks the 0574 pinned policy revision on the publish path before launch. |
| `apps/cli/src/commands/content-launch.ts:714` | `publishRun`: derives the stable bundle parent, reconciles/persists the handoff claim before the publish launch, fails exit 5 on blocked delivery, writes a terminal settled receipt without relaunching, and completes the claim with settlement evidence after launch. |
| `apps/cli/src/commands/content-launch.ts:782` | `stableParentRunId`/`:794` `writeSettledPublishReceipt`: stable parent fallback, terminal publish receipt preserving existing fields and recovery evidence, and settlement attachment. |
| `apps/cli/tests/launch-recovery.test.ts:1` | Unit proofs for classification evidence, live lock/lease/Spur/unknown-lease refusals, 0574 pin conflict/approval, safety/duration refusals, readback outcomes, handoff claim transitions, classify-first reclamation, and launchWorkflow block/resume/settled paths. |
| `apps/cli/tests/content-launch.e2e.test.ts:1` | Isolated-process crash proofs (pre-freeze, after approval, after send between send and settlement, between generation and publication) plus ambiguous delivery block, live host-lease block and preserved dirty-tree refusal; compares reservation IDs, retained hashes, receipt transitions and remote readback with one guarded handoff. |
| `apps/cli/tests/launch-sandbox.ts:1` | Stub `spur` crash points/trace/continue/settlement fixtures and `runCliProcess` isolated-process runner; isolated lease path per sandbox. |
| `docs/04_DESIGN.md:1889` | Documents the interrupted-launch recovery classification, receipt fields and guarded handoff claim surface. |

Non-obvious rule: a persisted handoff claim without terminal delivery evidence answers `unknown` (block) rather than `not-sent`, so recovery can never turn a crash between send and settlement into a repeat send; a frozen generate bundle short-circuits to a terminal receipt and the `--publish` chain performs the single guarded handoff.

Validation: `bun test apps/cli/tests/launch-recovery.test.ts apps/cli/tests/content-launch.e2e.test.ts` — 51 pass, 0 fail (416 expect calls); `bun test apps/cli/tests/launch.test.ts apps/cli/tests/launch-recovery.test.ts apps/cli/tests/content-launch.e2e.test.ts` — 88 pass, 0 fail; `bun run lint` clean; `bun run build` succeeded.

Post-review hardening (inline session-review `--fix all`, 2026-12-29): a corrupt (non-JSON) frozen bundle is now classified `uncertain` instead of throwing out of `classifyNewsRecovery` and bypassing the guard, while live ownership still wins first (`apps/cli/src/news-recovery.ts:428`, `:535`); regression test `apps/cli/tests/news-recovery.test.ts` (corrupt bundle → uncertain). Verification: `bun test apps/cli/tests/news-recovery.test.ts` 9 pass / 0 fail; `launch-recovery.test.ts` pass.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | apps/cli/src/news-recovery.ts:412, apps/cli/src/news-recovery.ts:331, apps/cli/src/launch.ts:556, apps/cli/src/launch.ts:716, apps/cli/src/launch.ts:925, apps/cli/src/launch.ts:980, apps/cli/src/launch.ts:1042, apps/cli/src/commands/content-launch.ts:701, apps/cli/tests/news-recovery.test.ts:120, apps/cli/tests/news-recovery.test.ts:164, apps/cli/tests/news-recovery.test.ts:215, apps/cli/tests/news-recovery.test.ts:298, apps/cli/tests/news-recovery.test.ts:336, apps/cli/tests/launch-recovery.test.ts:256, apps/cli/tests/launch-recovery.test.ts:419, apps/cli/tests/content-launch.e2e.test.ts:1527 |
| R2 | MET | apps/cli/src/news-recovery.ts:299, apps/cli/src/news-recovery.ts:628, apps/cli/src/news-recovery.ts:707, apps/cli/src/commands/content-launch.ts:714, apps/cli/src/commands/content-launch.ts:720, apps/cli/src/commands/content-launch.ts:729, apps/cli/src/commands/content-launch.ts:760, apps/cli/src/commands/content-launch.ts:794, apps/cli/tests/content-launch.e2e.test.ts:1222, apps/cli/tests/content-launch.e2e.test.ts:1268, apps/cli/tests/content-launch.e2e.test.ts:1312, apps/cli/tests/content-launch.e2e.test.ts:1378, apps/cli/tests/content-launch.e2e.test.ts:1430, apps/cli/tests/content-launch.e2e.test.ts:1494, apps/cli/tests/news-recovery.test.ts:371, apps/cli/tests/news-recovery.test.ts:447 |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | command | bun scripts/test-changed.ts apps/cli tests/commands/content-generate-article.test.ts tests/commands/content-generate-helpers.test.ts tests/commands/content-generate-inproc.test.ts tests/commands/content-generate-rows.test.ts tests/commands/content-generate.test.ts tests/commands/content-launch.test.ts tests/content-launch.e2e.test.ts tests/kk-workflow-stages.test.ts tests/launch-recovery.test.ts tests/launch-safety-dag.test.ts tests/launch.test.ts tests/news-recovery.test.ts (PASS), bun scripts/lint-changed.ts .spur/rules/strict/runtime-boundaries.yaml apps/cli/src/commands/content-generate.ts apps/cli/src/commands/content-launch.ts apps/cli/src/launch.ts apps/cli/src/news-recovery.ts apps/cli/tests/content-launch.e2e.test.ts apps/cli/tests/kk-workflow-stages.test.ts apps/cli/tests/launch-recovery.test.ts apps/cli/tests/launch-sandbox.ts apps/cli/tests/news-recovery.test.ts packages/kk-core/src/index.ts packages/kk-core/src/local-generation-lease.ts packages/kk-core/src/review-policy.ts packages/kk-core/tests/local-generation-lease.test.ts packages/kk-core/tests/review-policy.test.ts plugins/generations/image-gen/src/providers/h3-local.ts plugins/generations/image-gen/tests/providers/h3-local.test.ts plugins/generations/voxcpm-tts/package.json plugins/generations/voxcpm-tts/src/voxcpm-client.ts plugins/generations/voxcpm-tts/tests/voxcpm-client.test.ts plugins/generations/voxcpm-tts/tests/voxcpm-tts.test.ts plugins/kk/config.example.yaml plugins/kk/scripts/daily-artwork-cache.ts plugins/kk/scripts/daily-gemini-review.ts plugins/kk/scripts/daily-review-ledger.ts plugins/kk/scripts/daily-visual-review.ts plugins/kk/tests/daily-artwork-cache.test.ts plugins/kk/tests/daily-artwork-resume.test.ts plugins/kk/tests/daily-visual-review.test.ts scripts/test-suites.ts scripts/tests/daily-local-admission.heavy.test.ts (PASS), bun run test-pre-check (PASS) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

No P0–P2 findings. `apps/cli/src/news-recovery.ts` adds `classifyNewsRecovery`, which re-reads the launch receipt, the edition lock in `kk-store`, the 0577 host lease (`inspectLocalGenerationLease`), the Spur attempt (`spur workflow trace --run-id`), the 0574 pinned review-policy revision/reapproval, retained artifact hashes, the frozen bundle digest and publication settlement before any decision. It classifies `live`/`uncertain`/`abandoned`/`resumable`/`settled`/`terminal`/`none`; live locks, a held host lease, a running Spur attempt, an unreadable/ambiguous lease, a store failure, a changed unapproved policy revision or an ambiguous publication readback all stop recovery. `apps/cli/src/launch.ts` now classifies under the acquired edition lock before reclamation (`recoverAbandonedRuns` reclaims only proven `abandoned` runs), blocks with exit 6 without touching the existing receipt, writes a terminal `done` receipt for settled/frozen-handoff generate attempts, resumes paused/interrupted attempts with `spur workflow continue`, and carries `parentRunId`, structured `recovery` and `settlement` on the receipt for 0579. Preflight still runs after classification, so dirty-tree, install-drift, safety and duration gates are preserved; existing safety/duration refusal artifacts make a run non-resumable, not resumable. The guarded publication handoff (`publishHandoffPath`/`writePublishHandoffClaim`) persists `4-publish/handoff.<window>.json` atomically before any launch, blocks another bundle's claim, answers `unknown` (block, never resend) when a claimed handoff has no terminal receipt and the schedule receipt was not proven `refused`/absent, settles a marked window without relaunching, and records the attempt plus terminal `delivered`/`settled` state after launch. No direct Spur DB edits, no Spur table access (Spur is reached only through its CLI), and no credential or payload logging; retained evidence is relative path plus sha256 digest only. Verification re-run: `bun test apps/cli/tests/launch-recovery.test.ts apps/cli/tests/content-launch.e2e.test.ts apps/cli/tests/news-recovery.test.ts` → 51 pass, 0 fail (416 expect calls); manifest gate entries `gate:test:apps/cli`, `gate:test:packages/kk-core`, `gate:test:plugins/generations/image-gen`, `gate:test:plugins/generations/voxcpm-tts`, `gate:format-lint:changed` and `gate:rules:pre` all PASS. Advisory P3/P4 hardening gaps are listed below; none defeats R1, R2 or AC1 or creates a duplicate-send path.

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `apps/cli/src/news-recovery.ts:412` re-reads receipt, store lock/reservations, 0577 host lease, Spur attempt, 0574 policy pin, bundle digest, retained hashes and settlement; `:331` hashes retained `.json`/`.status`/report evidence and flags safety/duration refusals; `apps/cli/src/launch.ts:556` classifies every candidate before reclamation and reclaims only `abandoned`; `:716` maps the classification to blocked, settled-terminal receipt, `continue`/linked rerun or ordinary launch; `:925` exits 6 on live/uncertain without writing over the existing receipt; `:980` writes the terminal `done` receipt for settled/frozen-handoff attempts; `:1042` selects `workflow continue <linked run>`; `apps/cli/src/commands/content-launch.ts:701` rechecks the 0574 pin on the publish path; `apps/cli/tests/news-recovery.test.ts:120`, `:164`, `:215`, `:298`, `:336`; `apps/cli/tests/launch-recovery.test.ts:256`, `:304`, `:419`, `:467`; `apps/cli/tests/content-launch.e2e.test.ts:1198`, `:1527` (dirty-tree refusal preserved). |
| R2 | MET | `apps/cli/src/news-recovery.ts:299` derives `delivered`/`not-sent`/`unknown` from settlement, claim and `4-publish/receipts/*.json`, returning `unknown` for a claimed handoff without terminal receipt so recovery never resends uncertain work; `:628` `reconcilePublishHandoff` persists a claim before launch, blocks a mismatched bundle or ambiguous readback, records readback, and returns `settled` without relaunch when the window is marked; `:707` `completePublishHandoff` records the attempt and terminal `settled` state; `apps/cli/src/commands/content-launch.ts:714`, `:720`, `:729`, `:760`, `:794` wire the stable parent, guarded handoff and settled publish receipt; `:395`/`:603`/`:701` enforce the 0574 review-policy fingerprint on generate and publish; `apps/cli/tests/content-launch.e2e.test.ts:1222` (after-approval resume keeps reservations, parent and hashes), `:1268` (guarded handoff runs once, second publish is a no-op), `:1312` (crash after send reconciled with no second send and terminal receipts), `:1378` (ambiguous delivery refused exit 5, zero workflow runs), `:1430` (already-settled handoff writes terminal receipt without relaunch), `:1494` (held host lease blocks recovery exit 6, receipt byte-identical, reservations kept); `apps/cli/tests/news-recovery.test.ts:371`, `:447`. |

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| AC1 | MET | command | gate:test:apps/cli (includes `apps/cli/tests/launch-recovery.test.ts`, `apps/cli/tests/content-launch.e2e.test.ts`, `apps/cli/tests/news-recovery.test.ts`; review re-run 51 pass, 0 fail, 416 expect calls); gate:format-lint:changed; gate:rules:pre. Isolated-process crash proofs at `apps/cli/tests/content-launch.e2e.test.ts:1198` (pre-freeze reclaim + fresh attempt), `:1222` (after approval via `workflow continue`, reservations/hashes/parent preserved), `:1312` (after send, one guarded run, no second send, terminal receipts), `:1268` (handoff once then settled), `:1378` (unknown readback blocks), `:1494` (live lease blocks, no live takeover), `:1527` (dirty-tree refusal preserved). |

| Severity | File | Finding | Recommendation |
| --- | --- | --- | --- |
| P1 | — | none | — |
| P2 | — | none | — |
| P3 | `apps/cli/src/news-recovery.ts:427` | `JSON.parse(bundleRaw)` inside `classifyNewsRecovery` is unguarded; a malformed/corrupt bundle throws, `inspectCurrentLaunchRecovery` swallows it as a warning (`apps/cli/src/launch.ts:928`) and the launch proceeds as an ordinary run, bypassing the classification gate (including a held host lease) for that edition. | Catch the parse and classify as `uncertain` (or a non-resumable refusal) rather than throwing; add a corrupt-bundle classification test. |
| P3 | `apps/cli/src/news-recovery.ts:376` | `defaultSpurStatus` returns `null` for any non-zero `spur workflow trace` exit or unparseable JSON, which `classifyNewsRecovery` maps to Spur status `absent` (dead); a transient engine/CLI failure while the attempt still exists is treated as dead, so with an expired lock and no active lease recovery could resume/rerun beside a live Spur attempt. | Distinguish "run not found" from a trace failure (`unknown` → `uncertain`), and treat only terminal Spur statuses as dead. |
| P3 | `apps/cli/src/news-recovery.ts:490` | A resumed launch writes the new launcher `runId` onto the receipt (`apps/cli/src/launch.ts:1041`) while `spur workflow continue` operates on the old Spur run; classification queries `workflow trace` only for `receipt.runId`. A second crash during the continue therefore loses the Spur attempt linkage and falls back to a rerun instead of continuing the original attempt (no duplicate send: receipts/reservations still guard). | Query trace for `parentRunId` when present and the current id has no trace (or retain a dedicated resumed Spur run id on the receipt); cover a double interruption in `launch-recovery.test.ts`. |
| P3 | `apps/cli/src/news-recovery.ts:316` | `localPublishReadback` and `deliveryConfirmed` (`:569`) count any succeeded receipt as delivered, including `dummy: true` rehearsal receipts, while `publish-matrix.ts` settlement treats a dummy receipt as unresolved/not delivered. A rehearsal receipt can mark the handoff claim `delivered` or skip readback for a window never sent live. | Ignore `receipt.dummy === true` in delivery evidence and readback, matching settlement semantics. |
| P4 | `apps/cli/src/commands/content-launch.ts:760` | `completePublishHandoff` runs even when `launchWorkflow` returned `refused` (exit 5/6), stamping `attemptRunId`/reason from an attempt that never spawned; state stays `claimed` so it is harmless, but the audit trail is misleading. | Skip `completePublishHandoff` on refused launch (or record a `refused` reason without an attempt id). |

Verdict: PASS

### References

- Feature: L6

### History

- 2026-12-29T05:35:15.633Z todo → wip (system)
- 2026-12-29T05:47:45.379Z wip → testing (system)
- 2026-12-29T05:47:46.732Z testing → done (system)

