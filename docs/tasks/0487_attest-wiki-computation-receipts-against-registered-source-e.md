---
schema_version: 1
name: Attest wiki computation receipts against registered source evidence
status: done
template: feature-impl
created_at: 2026-12-01T22:00:56.637Z
updated_at: "2026-12-02T20:30:02.623Z"
feature_id: I5
priority: P2
tags:
  - wiki
  - I5
  - attestation
estimate_hours: 8

dependencies: ["0486"]
done_forced: "false"
done_reason: unforced close
---

## 0487. Attest wiki computation receipts against registered source evidence

### Background

Implements R2 — Independently attest receipts and invalidate stale or altered evidence. Current okf.ts preserves/exports portable content metadata; journal.ts records input/attempt evidence; gc.ts already collects structured/pending references. Extend those seams to preserve computation proof inputs, not a second source catalog. Depends on0486's fixed receipt/admission schema; completed I2 prerequisites are inherited. No current attester exists. E8 D1 L2 C1 R1. Verified: packages/kk-wiki/src/okf.ts:49; packages/kk-wiki/src/journal.ts:117; packages/kk-wiki/src/gc.ts:51.

**Refine corrections (2026-12-01)**

- Independent replay lacked a frozen parameter/source/schema evidence contract → consume 0486 registered capture/sibling/receiptSha bindings and a separate arithmetic replay loop.
- Historic pass/current value selection was underspecified → latest registered verdict and latest execution per parameter hash control display, with no older-pass fallback; unknown freshness is explicit.
- Generic supersession/GC guarantees exceeded the current journal → scope supersession to one inputId, fail destructive GC closed on unreadable proof references, preserve text envelopes and separately test raw retention.

All existing R-items remain valid; no dropped issue, title change or estimate change (8h). Current main worktree only; no wip task at kickoff. Preserve concurrent I4 work. Authority/details: docs/design/kk-wiki-attested-computation.md §8.

### Requirements

- [x] R1. Attest only locally registered receipts by independently rederiving sanctioned bindings and recomputing exact results from immutable source evidence.
- [x] R2. Persist pass/fail reasons and expose current eligibility that invalidates altered, revoked, expired, superseded, missing or runtime-changed evidence without changing human verification or canonical page bytes.
- [x] R3. Retain historical receipts/verdicts and all source evidence outside content/OKF export, with tampering, crash and false-pass regression checks.

### Acceptance Criteria

- [x] AC1 — Independently attest receipts and invalidate stale or altered evidence

```gherkin
Scenario: AC1 — Independently attest receipts and invalidate stale or altered evidence (req: R1; R2; R3)
    Given a locally registered run receipt bound to definition, parameters, implementation and source hashes
    When a deterministic attester rederives the sanctioned plan and recomputes from the registered immutable evidence
    Then matching evidence receives a per run pass and tampered results or bindings receive a fail
    And revoked admission, changed or stale definitions and changed or superseded sources make a result ineligible for current display
    And no attestation creates a human verification event or changes canonical page bytes
```

Verification: real built-CLI temporary-vault E2E and retained receipts/verdicts/hash evidence; browser E2E for the reader task. No mocked execution or attestation success.

Ready-depth observations: attestation dogfood independently checks mutated receipt/registration/verdict hashes, latest-failure masking, per-parameter selection, unknown/stale freshness boundaries and same-input-only supersession. See shared design §8.6 for exact filenames and retained evidence.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-01T22:03:18.302Z

- Closed: kk-builtin-v1 supports only admitted count/exact decimal sum over captured bounded JSON with one typed equality filter; imported Python/SQL/code/resources remain inert.
- Closed: admission, human definition verification and per-run proof are separate; local hashes bind evidence but are not signatures, source truth or an OS sandbox claim.
- Closed: reuse the now-implemented I2 OKF/journal/recovery/reader contracts; CLI task records 0474/0475/0478 are done. Existing helpers and actual /api/wiki/vaults routes were rechecked after continuation.
- Closed: actual wiki inbox gating is weaker than the shared action-plane preview/token pattern; the I5 route must explicitly enforce its declared Host/header/token/plan-binding guards.
- Closed: built CLI identity binds plan/run/attest; source TS execution of these new verbs is refused. Existing CLI source mode is unaffected.
- Closed: real failing CLI/browser E2E precedes implementation; retain exact results, deliberately tampered evidence, hashes and replay artifacts.
- No unresolved product choice remains; no runtime execution, policy configuration edit, install, publishing or deployment occurs during planning.

#### Q&A entry — 2026-12-01T22:13:02.352Z

- Closed by ready re-audit: consume 0486 registered capture/sibling/receiptSha bindings and a separate arithmetic replay loop.; latest registered verdict and latest execution per parameter hash control display, with no older-pass fallback; unknown freshness is explicit.; scope supersession to one inputId, fail destructive GC closed on unreadable proof references, preserve text envelopes and separately test raw retention.
- Shared design §8 is the frozen implementation contract; no unresolved decision, dropped issue or feature-link change. Status remains todo; dependency execution order remains0486 ->0487 ->0488.

### Design

WHAT/WHERE: planned packages/kk-wiki/src/attestation.ts, computation evidence/status helpers and GC retention, exports; CLI computation attest/status routes; E2E fixtures and surface docs. Consume predecessor's receipt schema and trusted local admission/journal registration.
Frozen CLI: kk wiki computation attest <run-id> --json (PASS0/FAIL1), status <run-id> --json (read success0 with ineligible/fail data). Accept generated run ID only; never caller-provided arbitrary receipt path or asserted verdict. Resolve all artifacts by registry/manifest within vault.
Verifier reads registered immutable receipt, admitted canonical definition/schema, original parameter binding and captured source bytes; independently derives expected plan and recomputes result. May share canonical parsing but must not accept executor-supplied plan/result/success as oracle. Compare definition/program/schema/params/plan/profile/implementation/source hashes and exact decimal result/unit/scale. Known-answer and mutated-receipt tests must fail with a broken result/binding check.
Persist separate verdict {runId,checkedAt,pass,reasons,expectedResult?,bindingHashes}; retain original receipt and every failure. Status recomputes current admission epoch, current definition/source hashes, lifecycle/freshness and I2 source supersession. Revoked/changed/stale/deprecated/missing/runtime-changed makes current value ineligible. Missing stale_after ->freshness unknown, not fabricated freshness; definition verification and per-run proof stay separate.
Runtime code identity is actual built CLI+profile; no source-mode proof. Historical admitted canonical definition retained independently of later page edits. No auto recompute on read; no generated.at/verified/human event write. Deny incomplete/unregistered or forged receipt self-registration via imports.
Retention includes source refs held by admissions/runs, including failed/historical records. Keep .kk/wiki/computations outside content/OKF projection; do not auto-prune proof inputs. Host journal/code is trusted; hashes are not signatures or proof against host compromise/source/business-policy errors.
Evidence: computation-attestation.json, original and deliberately tampered receipts/verdicts, source/binding matrices, retention/export and unchanged-page hash transcripts. Estimate8h.
Authority: ADR-048/063/065 and docs/design/kk-wiki-attested-computation.md. Imported code/resources remain inert; no OS sandbox/remote cryptographic proof claim, new dependency/toolchain, provider/network access, automatic page mutation, mutating MCP exposure, deployment or current policy/config changes. I2 0474/0475/0478 are now done. Reuse verified current interfaces; conflicting future changes require spec revision. Write failing E2E behavior cases before code. requireDiff=true, scoped source/tests/docs; preserve partial evidence at 90 minutes.

#### Ready contract (2026-12-01)

Shared design §8 overrides earlier shorthand and freezes all wire/persistence/source/selection contracts. Consume0486's exact §8.2–8.5 registered text source and receipt schema. Own ComputationVerdictV1/ComputationStatusV1 and separate replay loop; scalar parsers may be shared, the executor coordinator cannot be the oracle. Latest registered verdict for a run and latest registered successful execution per (pagePath,parametersSha) control proof selection; no fallback to an older pass. Unknown freshness may remain eligible but is visibly unknown. Historical checks never revive revoked epochs or changed runtime proof. Keep computation journal events outside input lifecycle reduction, retain pending/failed references and fail destructive GC closed when reference evidence cannot be parsed.

Test observations are the named dogfood/browser files in §8.6, with sanitized retained artifacts under docs/evidence/I5/0487/. These files route to the existing heavy tier; in-process package/adapter failure tests, written before production code where required, still owe existing per-file coverage. Preflight installed Bun/build/Chromium and preserve partial evidence at the stated90-minute checkpoint; never treat missing capabilities as passed checks.

Dependencies remain 0486; 0486 supplies admitted execution/registered receipts; leave independent proof/status/current-value contracts for0488. All APIs/files described here are planned unless explicitly cited as current.

### Plan

1. Implement independent replay attestation (`attestComputationRun`), read-only proof/trust/freshness evaluation (`getComputationRunStatus`), and paginated page run listing (`listPageComputationRuns`) in `packages/kk-wiki/src/attestation.ts` and export from `packages/kk-wiki/src/index.ts`.
2. Extend `packages/kk-wiki/src/gc.ts` (`planGc`) to scan `.kk/wiki/computations/{admissions,runs}/`, retain all referenced raw/capture IDs, and fail destructive GC closed on corrupt/malformed computation manifests.
3. Add `kk wiki computation attest <run-id> --json` (built-CLI required, exit 0 on PASS / 1 on FAIL) and `kk wiki computation status <run-id> --json` (read-only) in `apps/cli/src/wiki/computation.ts` and `apps/cli/src/commands/wiki.ts`.
4. Add unit tests (`packages/kk-wiki/tests/attestation.test.ts`, expanded `apps/cli/tests/wiki/computation.test.ts`) and built-CLI dogfood test (`apps/cli/tests/wiki-computation-attestation-dogfood.test.ts`) retaining `docs/evidence/I5/0487/computation-attestation.json`.

### Solution

#### Changes
- `packages/kk-wiki/src/attestation.ts`: implemented independent deterministic replay (`replayComputationIndependent`), `attestComputationRun`, `getComputationRunStatus` (evaluating latest verdict, receipt/verdict digest integrity, revocation, definition drift, staleness, runtime match, and source digest/supersession), and paginated `listPageComputationRuns`.
- `packages/kk-wiki/src/index.ts`: exported `attestComputationRun`, `getComputationRunStatus`, `listPageComputationRuns`, and `ComputationRunSummary`.
- `packages/kk-wiki/src/gc.ts`: added `collectComputationRefs` to retain computation-referenced raw/capture tokens and fail destructive GC closed when any computation admission or run manifest is missing, malformed, or corrupt.
- `apps/cli/src/wiki/computation.ts` & `apps/cli/src/commands/wiki.ts`: added `runComputationAttest`, `runComputationStatus`, and `kk wiki computation attest|status` CLI subcommands.
- `packages/kk-wiki/tests/attestation.test.ts`, `apps/cli/tests/wiki/computation.test.ts`, `apps/cli/tests/wiki-computation-attestation-dogfood.test.ts`, `docs/evidence/I5/0487/computation-attestation.json`: unit, adapter, GC, and built-CLI dogfood verification.

#### Verification
- `bun run format && bun run build && bun run lint && bun run test-pre-check`: exit 0 (60/60 rules).
- `bun test packages/kk-wiki/tests/attestation.test.ts packages/kk-wiki/tests/gc.test.ts apps/cli/tests/wiki-computation-attestation-dogfood.test.ts`: 14 pass, 0 fail (`attestation.ts`: 100% funcs / 92.42% lines; `gc.ts`: 100% funcs / 94.38% lines).
- `bun test apps/cli/tests/wiki/computation.test.ts`: 2 pass, 0 fail (`apps/cli/src/wiki/computation.ts`: 100% funcs / 96.05% lines).

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `packages/kk-wiki/src/attestation.ts:90-140` (registration/journal/receipt-sha binding checks before independent replay), `packages/kk-wiki/tests/attestation.test.ts:135` (independent sum/count attestation), `packages/kk-wiki/tests/attestation.test.ts:171` (tampered receipt fails, latest FAIL masks earlier PASS) |
| R2 | MET | `packages/kk-wiki/src/attestation.ts:340-400` (freshness, admission, `source.digest_changed`, `source.superseded`), `packages/kk-wiki/tests/attestation.test.ts:207` (revoked, drift, stale, runtime mismatch), `packages/kk-wiki/tests/attestation.test.ts:373` (recapture of the same input supersedes; another input does not) |
| R3 | MET | `packages/kk-wiki/src/gc.ts:54-126` (computation-referenced retention, fail-closed GC), `packages/kk-wiki/tests/attestation.test.ts:321` (mutated source payload fails), `packages/kk-wiki/tests/attestation.test.ts:342` (tampered verdict fails closed), `packages/kk-wiki/tests/attestation.test.ts:403` (crash before registration fails closed) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| R2 — Independently attest receipts and invalidate stale or altered evidence | MET | test | `apps/cli/tests/wiki-computation-attestation-dogfood.test.ts:44` (built CLI: PASS, tamper → FAIL, evidence recorded), `packages/kk-wiki/tests/attestation.test.ts:207`, `packages/kk-wiki/tests/attestation.test.ts:373`, `docs/evidence/I5/0487/computation-attestation.json`; kk-wiki suite 178 pass / 0 fail |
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
- Current source evidence: packages/kk-wiki/src/journal.ts:263; packages/kk-wiki/src/gc.ts:59; packages/kk-wiki/src/okf.ts:136; task0486 Design.
- Verification routing: scripts/test-suites.ts:33; planned observation files/evidence in shared design §8.6.
- Concurrency: main worktree at ea75e202, no wip task at kickoff; all initial working changes preserved.

### History

- 2026-12-02T06:37:53.223Z todo → wip (system)
- 2026-12-02T06:39:23.067Z wip → testing (system)
- 2026-12-02T06:39:24.089Z testing → done (system)

