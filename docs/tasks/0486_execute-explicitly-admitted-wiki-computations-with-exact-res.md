---
schema_version: 1
name: Execute explicitly admitted wiki computations with exact results
status: done
template: feature-impl
created_at: 2026-12-01T22:00:56.626Z
updated_at: "2026-12-02T20:30:02.292Z"
feature_id: I5
priority: P2
tags:
  - wiki
  - I5
  - computation
estimate_hours: 8

dependencies: ["0474", "0475", "0478"]
done_forced: "false"
done_reason: unforced close
---

## 0486. Execute explicitly admitted wiki computations with exact results

### Background

Implements R1 — Execute only admitted bounded computations over captured data. Current-tree verification after continuation: I2 0474/0475/0478 are done; okf.ts preserves inert computation metadata, journal.ts provides persisted-capture/history APIs, and recovery.ts exports sha256Hex/vaultMetaDir/locking/containment helpers. No I5 computation runtime exists. Reuse these actual interfaces without duplicating helpers or assuming stronger persistence than they provide. Entry depends on completed0474/0475/0478, supplying reader/recovery transitively. One vertical explicit admitted execution path emits unattested receipts; proof follows in0487. E8 D1 L2 C1 R1. Verified: packages/kk-wiki/src/okf.ts:49; packages/kk-wiki/src/journal.ts:117; packages/kk-wiki/src/recovery.ts:98; apps/cli/src/wiki/write-verbs.ts:16.

**Refine corrections (2026-12-01)**

- Generic immutable snapshot binding → journal.ts text capture envelopes have captureId/payloadDigest and no normalized snapshotId → freeze registered text-capture URI and CapturedSourceBinding; no I4 dependency.
- Assumed exclusive locking/fsync through house helpers → recovery.ts uses rename/token checks and FileSystem has neither exclusive create nor sync → specify narrow computation-io.ts boundary, serialized authority and final registration digest; no nested journal lock.
- Unspecified plan/schema/receipt identity → raw definition versus canonical program/schema/parameter hashes and epoch semantics were ambiguous → freeze exact PlanV1/ReceiptV1 fields, canonical encoding and non-circular preview/admit/run.
- Generic E2E promise → subprocess tests cannot establish per-file coverage, and failure/artifact locations were unnamed → name built-CLI dogfood tests, pre-code failure cases, fault seams and replay evidence.

All existing R-items remain valid; no dropped issue, title change or estimate change (8h). Current main worktree only; no wip task at kickoff. Preserve concurrent I4 work. Authority/details: docs/design/kk-wiki-attested-computation.md §8.

### Requirements

- [x] R1. Admit/revoke exact supported definition revisions and execute only explicit kk-builtin-v1 count/sum plans over bounded captured JSON with typed parameter-only binding.
- [x] R2. Use exact scaled decimal arithmetic and enforce definition/parameter/dataset/work bounds, refusing malformed, unadmitted, changed or unsupported requests before evaluation.
- [x] R3. Persist registered immutable unattested receipts bound to admission, definition, parameters, implementation and actual sources while preserving existing commands and canonical page bytes.

### Acceptance Criteria

- [x] AC1 — Execute only admitted bounded computations over captured data

```gherkin
Scenario: AC1 — Execute only admitted bounded computations over captured data (req: R1; R2; R3)
    Given an imported computation descriptor and immutable captured JSON source rows
    When an operator admits its supported profile definition and explicitly runs typed parameters against the expected plan digest
    Then only the approved count or exact decimal sum is evaluated within the fixed input and work limits
    And summing 0.10 and 0.20 at scale 2 yields exactly 0.30 in a durable unattested receipt
    And unadmitted or changed definitions, unsupported runtimes and code loading attempts execute nothing
```

Verification: real built-CLI temporary-vault E2E and retained receipts/verdicts/hash evidence; browser E2E for the reader task. No mocked execution or attestation success.

Ready-depth observations: execution dogfood verifies external-type parsing, real registered text-capture binding, unchanged plan digest across first admission, exact schemaSha/receiptSha registration, independent concurrent mutations and fail-closed persistence. See shared design §8.6 for exact filenames and retained evidence.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-01T22:03:13.548Z

- Closed: kk-builtin-v1 supports only admitted count/exact decimal sum over captured bounded JSON with one typed equality filter; imported Python/SQL/code/resources remain inert.
- Closed: admission, human definition verification and per-run proof are separate; local hashes bind evidence but are not signatures, source truth or an OS sandbox claim.
- Closed: reuse the now-implemented I2 OKF/journal/recovery/reader contracts; CLI task records 0474/0475/0478 are done. Existing helpers and actual /api/wiki/vaults routes were rechecked after continuation.
- Closed: actual wiki inbox gating is weaker than the shared action-plane preview/token pattern; the I5 route must explicitly enforce its declared Host/header/token/plan-binding guards.
- Closed: built CLI identity binds plan/run/attest; source TS execution of these new verbs is refused. Existing CLI source mode is unaffected.
- Closed: real failing CLI/browser E2E precedes implementation; retain exact results, deliberately tampered evidence, hashes and replay artifacts.
- No unresolved product choice remains; no runtime execution, policy configuration edit, install, publishing or deployment occurs during planning.

#### Q&A entry — 2026-12-01T22:12:51.626Z

- Closed by ready re-audit: freeze registered text-capture URI and CapturedSourceBinding; no I4 dependency.; specify narrow computation-io.ts boundary, serialized authority and final registration digest; no nested journal lock.; freeze exact PlanV1/ReceiptV1 fields, canonical encoding and non-circular preview/admit/run.; name built-CLI dogfood tests, pre-code failure cases, fault seams and replay evidence.
- Shared design §8 is the frozen implementation contract; no unresolved decision, dropped issue or feature-link change. Status remains todo; dependency execution order remains0486 ->0487 ->0488.

### Design

WHAT/WHERE: packages/kk-wiki/src/{computation-contract,computation,computation-evidence}.ts (planned) and exports; CLI apps/cli/src/wiki/computation.ts plus commands/wiki.ts; real built-CLI fixtures and surface docs. Model-free deterministic functions and house filesystem/recovery seams only.
Frozen profile: type Attested Computation, runtime kk-builtin-v1, executor kk:wiki/executor/builtin-v1 and attester kk:wiki/attester/replay-v1. These are fixed consumer IDs, never code/URL loads. One strict JSON fence under # Computation; file-backed/arbitrary code profiles unsupported but import remains readable.
Program: {operation:count,source,where?:{field,parameter}} or {operation:sum,source,field,scale,unit,where?}. Source is one declared source ID resolving to captured immutable JSON {rows:[flat string-valued objects]}; <=1MiB,<=10000rows,<=64fields/row,<=256characters/value. Bound Unicode own-property field access, reject prototype/constructor keys; validate required row fields before filtering.
At most one required string/integer parameter matching one optional equality filter. Wire values are strings; integer text canonical signeddecimal<=38digits, no leadingzeros/exponent/negativezero; reject extras/missing. Scale0..6 sum parses decimal strings into BigInt after grammar/length checks; <=38input/result digits, no float/rounding. Bound intermediate by row/input limits; finalrange check preserves cancellation/order independence. Count and empty/no-match sum produce zero;0.10+0.20 at scale2 ->0.30 exactly.
Definition<=64KiB,params<=4KiB,receipt<=64KiB; cooperative1000ms evaluator budget checked every256rows, no arbitrary-code/process-sandbox claim.
Planned CLI: computation plan <page> --params <file>; admit <page> --expected-definition <sha>; revoke <page>; run <page> --params <file> --expected-plan <sha>, all --json. Plan/read never execute or admit. Explicit admission stores canonical definition/schema/source bindings and pagehash/epoch under .kk/wiki/computations/admissions using I2 locks/journal. Revocation invalidates prior epochs; restoring old bytes does not revive approval.
Run verifies current admission/definition/source/params/plan before+after pure evaluation. Receiptv1 fields: schemaVersion,runId,admissionId,approvalEpoch,vaultId,definitionSha,programSha,schemaSha,parametersSha,planSha,implementationSha,profile,sources[CapturedSourceBinding],result{value,scale,unit},timestamps,state. Success is executed-unattested only. Persist/sync digest-bound receipt, journal event and final registration under runs before success; pending/crashed/unregistered receipts are not authoritative. No page write or verified/generated_at mutation.
Implementation identity hashes actual dist/index.js bundle+profile; these new execution verbs refuse source TS entry rather than hash a stale unrelated build. Preserve source mode for existing commands; E2E uses actual built CLI. Fixed errors: malformed/profile/params exit2; admission/drift/source/budget/persistence failure exit1; run success0 remains unattested.
External dependencies0474/0475/0478 are bound on this entry; later local tasks inherit. Evidence: computation-execution.json, exclusive manifests/receipts, before/after canonical hashes and built-CLI replay including exact/negative/large/overflow/no-match values and malicious descriptors. Estimate8h.
Authority: ADR-048/063/065 and docs/design/kk-wiki-attested-computation.md. Imported code/resources remain inert; no OS sandbox/remote cryptographic proof claim, new dependency/toolchain, provider/network access, automatic page mutation, mutating MCP exposure, deployment or current policy/config changes. I2 0474/0475/0478 are now done. Reuse verified current interfaces; conflicting future changes require spec revision. Write failing E2E behavior cases before code. requireDiff=true, scoped source/tests/docs; preserve partial evidence at 90 minutes.



Current implementation reuse: sha256Hex/vaultMetaDir/acquireVaultLock/resolveSafeVaultPath from recovery.ts and source journal APIs from journal.ts. Receipt fsync/atomic persistence must be implemented and tested explicitly, not assumed from appendWikiEvent existence.

#### Ready contract (2026-12-01)

Shared design §8 overrides earlier shorthand and freezes all wire/persistence/source/selection contracts. Freeze readComputationDefinition, canonicalComputationJson, ComputationPlanV1/ReceiptV1 and CapturedSourceBinding exactly as §8.1–8.4. Definition parsing bypasses only legacy read validation, never weakens legacy write schemas. Only registered text source envelopes execute; source URIs never fetch or load paths. The narrow computation-io.ts boundary owns exclusive-create/file+directory sync unavailable through FileSystem; its precise rule allowance is part of this task with a capability rationale and unsuppressed audit. Distinguish computation lock from existing advisory vault lock; no non-reentrant appendWikiEvent nesting. Registration receiptSha and original definition/parameter sibling artifacts are mandatory. Filter does not hide malformed rows; final budget check covers short datasets.

Test observations are the named dogfood/browser files in §8.6, with sanitized retained artifacts under docs/evidence/I5/0486/. These files route to the existing heavy tier; in-process package/adapter failure tests, written before production code where required, still owe existing per-file coverage. Preflight installed Bun/build/Chromium and preserve partial evidence at the stated90-minute checkpoint; never treat missing capabilities as passed checks.

Dependencies remain 0474, 0475, 0478; completed I2 supplies inert metadata, capture history and reader/recovery seams; leave fixed evidence/admission contracts for0487. All APIs/files described here are planned unless explicitly cited as current.

### Plan

- [x] Rechecked source/config/journal/recovery/I2 dependencies; wrote built-CLI dogfood test in `apps/cli/tests/wiki-computation-execution-dogfood.test.ts` and package tests in `packages/kk-wiki/tests/computation-execution.test.ts`.
- [x] Implemented `computation-contract.ts` (`readComputationDefinition`, strict `kk-builtin-v1` profile, `canonicalComputationJson`, exact scaled `BigInt` decimal arithmetic) and `computation.ts` (`resolveCapturedSource`, `validateComputationParameters`, `evaluateComputationProgram`, `buildComputationPlan`).
- [x] Implemented `admitComputation`, `revokeComputation`, `runComputation` in `computation-evidence.ts` and exclusive-create/fsync/lock boundary in `computation-io.ts` (added to `no-direct-fs-io` allowlist in `.spur/rules/strict/runtime-boundaries.yaml`).
- [x] Updated `reduceWikiInputs` in `journal.ts` to ignore `computation.*` events; registered `kk wiki computation <plan|admit|revoke|run>` in `apps/cli/src/wiki/computation.ts` and `apps/cli/src/commands/wiki.ts`.
- [x] Retained `docs/evidence/I5/0486/computation-execution.json` and verified lint, build, and tests.

### Solution

Implemented explicit admitted computation planning, admission/revocation, and exact decimal execution (`kk-builtin-v1`):

- `packages/kk-wiki/src/computation-contract.ts`: frozen `ComputationPlanV1`, `ComputationReceiptV1`, `ComputationVerdictV1`, `ComputationStatusV1`, `CapturedSourceBinding`, `canonicalComputationJson`, `readComputationDefinition` (strict `# Computation` JSON fence, `kk-builtin-v1` profile), and exact `BigInt` scaled decimal parsing/formatting.
- `packages/kk-wiki/src/computation-io.ts` & `.spur/rules/strict/runtime-boundaries.yaml`: narrow `O_EXCL`/fsync/`computations/lock.json` boundary allowlisted under `no-direct-fs-io`.
- `packages/kk-wiki/src/computation.ts` & `packages/kk-wiki/src/computation-evidence.ts`: `resolveCapturedSource`, `validateComputationParameters`, `evaluateComputationProgram`, `planComputation`, `admitComputation`, `revokeComputation`, `runComputation` with monotonic `approvalEpoch`, `pending.json`/`definition.json`/`parameters.json`/`receipt.json`/`registration.json` persistence, and `computation.run.registered` journal events.
- `packages/kk-wiki/src/journal.ts:244`: `reduceWikiInputs` ignores `computation.*` events.
- `apps/cli/src/wiki/computation.ts` & `apps/cli/src/commands/wiki.ts`: `kk wiki computation plan|admit|revoke|run` with built `dist/index.js` identity enforcement.
- `packages/kk-wiki/tests/computation-execution.test.ts` & `apps/cli/tests/wiki-computation-execution-dogfood.test.ts`: verified `0.10 + 0.20 = 0.30` at scale 2, source-mode refusal, and `docs/evidence/I5/0486/computation-execution.json`.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `packages/kk-wiki/src/computation-contract.ts:273-415` (strict `kk-builtin-v1` definition), `packages/kk-wiki/src/computation.ts:174-212` (typed parameter-only binding), `packages/kk-wiki/src/computation-evidence.ts:132-273` (admit/revoke), `packages/kk-wiki/tests/computation-execution.test.ts:102` (unsupported profile, prototype keys, unadmitted/revoked refused) |
| R2 | MET | `packages/kk-wiki/src/computation-contract.ts:198-250` (BigInt scaled decimals), `packages/kk-wiki/src/computation.ts:120-170` (row/field/value bounds), `packages/kk-wiki/tests/computation-execution.test.ts:77` (exact arithmetic + parameter validation), `packages/kk-wiki/tests/computation-execution.test.ts:194` (lock contention, source/plan validation errors) |
| R3 | MET | `packages/kk-wiki/src/computation-evidence.ts:380-440` (receipt → journal `computation.run.registered` → `registration.json`, exclusive synced writes; concurrent drift refused), `packages/kk-wiki/tests/attestation.test.ts:403` (run interrupted before registration cannot be attested and is ineligible), `apps/cli/tests/wiki-computation-execution-dogfood.test.ts:34` (built CLI, canonical bytes preserved) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| R1 — Execute only admitted bounded computations over captured data | MET | test | `apps/cli/tests/wiki-computation-execution-dogfood.test.ts:34` (built `dist/index.js` sum 0.10+0.20=0.30, source TS entry refused), `packages/kk-wiki/tests/computation-execution.test.ts:102`, `docs/evidence/I5/0486/computation-execution.json`; `bun run test` 6633 pass / 0 fail exit 0 (2026-12-02) |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

<!-- spur:record-review -->

**SECU findings** (pipeline verify step — verdict: PASS)

| Priority | Dimension | Location | Finding |
|----------|-----------|----------|----------|
| P4 | — | — | No findings (verify verdict PASS) |

### References

- Feature I5; ADR-048, ADR-063 and ADR-065.
- Shared accepted design: docs/design/kk-wiki-attested-computation.md §§1–8 (specific corrections in §8).
- Current source evidence: packages/kk-wiki/src/page.ts:40; packages/kk-wiki/src/journal.ts:188; packages/kk-wiki/src/recovery.ts:143; apps/cli/src/wiki/config.ts:182; packages/kk-wiki/node_modules/@gobing-ai/ts-runtime/src/file-system.ts:30.
- Verification routing: scripts/test-suites.ts:33; planned observation files/evidence in shared design §8.6.
- Concurrency: main worktree at ea75e202, no wip task at kickoff; all initial working changes preserved.

### History

- 2026-12-02T06:11:40.556Z todo → wip (system)
- 2026-12-02T06:27:39.063Z wip → testing (system)
- 2026-12-02T06:27:40.194Z testing → done (system)

