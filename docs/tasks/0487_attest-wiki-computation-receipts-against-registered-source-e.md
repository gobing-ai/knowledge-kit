---
schema_version: 1
name: Attest wiki computation receipts against registered source evidence
status: todo
template: feature-impl
created_at: 2026-12-01T22:00:56.637Z
updated_at: "2026-12-01T22:13:03.882Z"
feature_id: I5
priority: P2
tags:
  - wiki
  - I5
  - attestation
estimate_hours: 8

dependencies: ["0486"]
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

- [ ] R1. Attest only locally registered receipts by independently rederiving sanctioned bindings and recomputing exact results from immutable source evidence.
- [ ] R2. Persist pass/fail reasons and expose current eligibility that invalidates altered, revoked, expired, superseded, missing or runtime-changed evidence without changing human verification or canonical page bytes.
- [ ] R3. Retain historical receipts/verdicts and all source evidence outside content/OKF export, with tampering, crash and false-pass regression checks.

### Acceptance Criteria

- [ ] AC1 — Independently attest receipts and invalidate stale or altered evidence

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

1. Read0486's implemented contracts against shared design §8. Write failing apps/cli/tests/wiki-computation-attestation-dogfood.test.ts with literal known answers and altered result/schema/parameter/source/admission/plan/bundle/receipt/registration/verdict evidence; test stale boundary and unknown freshness before code. (R1,R2)
2. Implement independent plan derivation and separate deterministic replay loop; persist append-only digest-bound VerdictV1 records, preserve every failure and forbid arbitrary receipt paths or imported self-registration. (R1,R3)
3. Implement status read-only binding checks and latest-verdict/latest-run-per-parameters selection; test new-fail masking, revoke/re-admit epochs, changed definitions/runtime, same-input supersession versus unrelated input IDs, no evaluator invocation on reads and unchanged human/page state. (R2)
4. Extend GC's manifest reference collection without another source catalog; retain pending/failed/historical proof inputs, fail destructive GC closed on unreadable references and test export/publish remain content-only. (R3)
5. Retain docs/evidence/I5/0487 sanitized replay JSON/receipts/verdicts/hash/history artifacts. Add necessary pre-code isolated failures for existing coverage; update docs and run focused checks, lint/test/build, test:heavy and rules. Hand StatusV1/value selection to0488. (R1–R3)

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

- Feature I5; ADR-048, ADR-063 and ADR-065.
- Shared accepted design: docs/design/kk-wiki-attested-computation.md §§1–8 (specific corrections in §8).
- Current source evidence: packages/kk-wiki/src/journal.ts:263; packages/kk-wiki/src/gc.ts:59; packages/kk-wiki/src/okf.ts:136; task0486 Design.
- Verification routing: scripts/test-suites.ts:33; planned observation files/evidence in shared design §8.6.
- Concurrency: main worktree at ea75e202, no wip task at kickoff; all initial working changes preserved.

### History
