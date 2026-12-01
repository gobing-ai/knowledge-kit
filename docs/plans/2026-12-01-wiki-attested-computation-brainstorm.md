---
kind: plan
tags: [brainstorm, wiki, I5, attestation]
needs_design: true
run_id: 7efcc368-94be-48e3-ab1d-50bd69543149
created_at: 2026-12-01
status: proposed
---

# I5: bounded computation and independently checked run evidence

## Overview

Reshape the broad sandbox idea into a first executable, data-only profile: count and exact decimal
sum over captured JSON rows, with at most one typed equality filter. Imported Python/SQL/scripts
remain inert. Explicit admission, source-bound execution receipts, independent replay and reader
gating deliver the core attestation loop without claiming an OS sandbox.

## Current evidence

packages/kk-wiki/src/page.ts:15 only has today's legacy page schema; no computation runtime exists.
I2 0474 plans inert OKF descriptor preservation; 0475 plans durable source/journal records; 0477/0478
plan the reader/action flow. These are dependencies, not shipped capabilities. Existing
apps/cli/src/board/action-plane.ts:20 already separates action preview, one-use token and guarded
launch. apps/cli/src/wiki/write-verbs.ts:10 preserves the deterministic CLI boundary.
packages/kk-wiki/src/publish.ts:38 projects content; runtime computation receipts must remain outside
that projection and outside exchanged OKF bundles.

## Primary specification and interpretation

Checked [OKF v0.2 at the previously inspected revision](https://github.com/GoogleCloudPlatform/knowledge-catalog/blob/62432a095456147ee71e70ac6e4dc0d2dea3ac30/okf/SPEC.md)
on 2026-12-01. Section10 describes a sanctioned computation, typed parameter values, executor
receipts and deterministic attestation. Definition verification differs from per-run attestation;
runtime artifacts do not belong in the bundle. Section12 leaves receipt/verdict wire protocols
and sandboxing to future work. Therefore KK must define a consumer profile; the format itself
does not sandbox or authorize a referenced script.

Engineering judgment: execution can be safe initially by refusing imported code altogether.
A process deadline alone is not a sandbox. Hashes bind local evidence but are not signatures or
proof against a compromised host. A correct sum also does not certify business policy, source
truth or the unit's meaning.

## Approaches

1. Preserve metadata only: cheapest, already I2's responsibility, but does not evaluate execution.
2. **Bounded data-only profile — recommended:** fixed trusted operators, no executable paths,
   captured immutable inputs, parameter-only invocation, independent receipt replay and read UI.
3. General Python/SQL/container runners: wider capability, but introduce sandbox/runtime/network/
   credential boundaries and dependencies without a concrete KK workload. Unsupported runtimes
   remain consumable and inert; this feature does not promise their execution.

## Design Summary

Three vertical slices:
- Admission and explicit CLI execution of a strict kk-builtin-v1 profile, emitting an unattested
  source/definition/parameter/implementation-bound receipt.
- Independent attestation and current-eligibility status, retaining pass/fail evidence, refusing
  changed/revoked/stale definitions, changed inputs and tampered or unregistered receipts.
- Existing wiki reader/action integration: preview/admit/run/revoke, inspect evidence and show
  computed numbers only when the local run proof and current freshness checks permit it.

Runtime state lives under .kk/wiki/computations and I2's durable journal; content stays unchanged.
Import/query/lint/context/render never trigger execution or grant admission. Imported executor and
attester resources are profile identifiers only; no request may load code, fetch URLs or select a
binary. No mutating MCP tool is added (ADR-062).

The fixed profile uses count/sum, <=1MiB JSON rows, <=10000 rows, <=64 flat string fields per row,
max256 characters per string and Unicode field names. One optional filter binds an explicitly
declared string or integer parameter; integer wire values are canonical decimal strings.
Sum uses decimal strings and BigInt-scaled arithmetic, scale0..6, <=38 input/result digits, no
rounding or floating point conversion. Count and empty/no-match sums have explicit zero results.
Limits bound total work; the evaluator is trusted code over data, not an arbitrary-code sandbox.

Admission binds the complete definition and compiled profile, parameter schema and source identities.
Each run binds actual source hashes, canonical parameters and expected plan digest; source changes
before/during execution fail. Receipts are durable before success, but remain unattested until a
separate verifier re-derives the plan and recomputes from registered immutable input evidence.
Historical verification events are retained; no run writes human verified or generated.at.

## Scope and evidence

I2 dependencies: 0474/0475/0478 at the feature entry, inheriting reader/recovery/provenance.
No I3 or I4 dependency is needed for captured JSON text. Three tasks estimated8h/8h/6h; tests precede
implementation, including known decimal results, forged results, altered parameters, revoked
admission, source mutation, stale definitions, crash/retry, unauthorized browser actions and
no-execution on import/read. Use real temporary-vault CLI/browser E2E, not mocked execution success.

No actual computation, configuration-policy change, install, remote data query, deployment or
publish occurs during planning. Existing I2/I3/I4 changes remain intact.

## Current-tree correction after continuation

At continuation, HEAD ea75e202 contains completed I2 work: CLI task records 0474/0475/0478 are
done, and page.ts now has YAML extension preservation. Existing okf.ts, journal.ts, recovery.ts,
board/wiki.ts, board/wiki-actions.ts and the native wiki UI are present. I5 computation itself is
still absent. Earlier observations above record discovery time; they are superseded for current
readiness by this correction. Reuse the current helpers and actual /api/wiki/vaults route prefix.
The inbox action handler is not identical to the stronger action-plane token pattern; I5 must
implement/test its declared stricter action controls. No unrelated implementation is overwritten.

## Self-review

PASS: restricted profile and limitations are explicit, source and definition verification are
separate, no hidden arbitrary code path, all requirements covered and prerequisites named.
needs_design=true: new execution/admission/evidence boundary. --auto accepts reshape to approach2.
