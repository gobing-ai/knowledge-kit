---
kind: design
tags: [I5, wiki, computation, attestation]
status: accepted-design
version: 1.0.0
created_at: 2026-12-01
updated_at: 2026-12-01
derived_from: [00_ADR, 01_PRD, 03_ARCHITECTURE]
---

# I5: admitted computation and source-bound run attestation

## 1. Decision, threat model and dependencies

ADR-065 defines KK's first consumer execution profile, kk-builtin-v1. Imported computation and
executor/attester metadata stays inert; only explicitly admitted, strictly typed declarative
count/sum definitions select host-installed trusted functions. No eval, expression interpreter,
dynamic import, executable path, subprocess, database query, network access or imported attester.
This is a restricted data evaluator, not an OS sandbox for arbitrary code.

Metadata-only support is already I2; generic Python/SQL/container execution adds unproven runtime,
sandbox, network and credential boundaries. The selected profile demonstrates execution and
attestation without a new dependency. Host-installed KK code, exclusive local journal and explicit
operator admission are trusted. Hashes are bindings, not signatures or proof against host compromise.
A passing computation does not establish source truth, business policy or the meaning of a unit.

I2 0474 (OKF preservation), 0475 (immutable sources/journal) and 0478 (reader/action integration)
are prerequisites at the feature entry; their transitive dependencies supply recovery and reader.
They are planned work, not today's runtime. No I3/I4 prerequisite. Recheck actual interfaces before
implementation; upstream incompatibility needs a spec revision.

## 2. Supported definition and exact arithmetic

Keep external OKF descriptors readable regardless of runtime. Execution accepts only:
type=Attested Computation, runtime=kk-builtin-v1, fixed profile identifiers
executor.resource=kk:wiki/executor/builtin-v1 and attester.resource=kk:wiki/attester/replay-v1.
These are consumer-specific IDs, not URLs/paths to fetch or load. Unknown profiles remain inert
with actionable unsupported diagnostics. They do not invalidate the imported bundle.

Only one JSON fence under '# Computation' supplies the strict program. A 'computation' file path,
arbitrary body code, unknown fields or unsupported resource IDs cannot execute in this profile.
Program forms:
- { operation: 'count', source: '<sources.id>', where?: {field,parameter} }
- { operation: 'sum', source: '<sources.id>', field, scale, unit,
    where?: {field,parameter} }
Source matches exactly one declared structured source ID resolving to an immutable I2 captured
JSON text snapshot. No external resource fetching, arbitrary local paths or inferred prose tables.

Input is strict JSON {rows:[flat string-valued objects]}, <=1MiB, <=10000 rows, <=64 fields/row
and <=256 characters/value. Field names are bounded Unicode letters/digits/underscore/hyphen,
max64 characters; reject prototype/constructor keys. Use own-property access only, no assignment
of untrusted objects into trusted prototypes. Validate required row fields before filtering.

At most one filter and one matching required parameter, declared type string or integer.
Parameter wire values are strings, including canonical signed decimal strings for integers
(<=38 digits, no exponent, whitespace, leading zeros or negative zero). Extra/missing parameters
fail. String equality is exact; integer equality uses validated canonical integer text.
No interpolation into code or expressions. Show the effective canonical program in previews.

Sum values are decimal strings: scale integer0..6, <=38 digits per input/result, no exponent,
NaN, Infinity, float conversion or rounding. Parse to scaled BigInt only after length/grammar
checks. Bound intermediate arithmetic by row/input limits; check final result range rather than
introduce order-dependent intermediate overflow. Emit canonical fixed-scale decimal text with
positive zero; count emits integer text/scale0/unit rows. Empty/no-match results are zero.
For example 0.10+0.20 at scale2 is exactly '0.30'. Malformed values, excess precision or overflow
fail the entire run; never silently skip or coerce invalid rows.

Evaluation is linear bounded trusted code; a monotonic budget check every256 rows enforces a
1000ms evaluation budget cooperatively. This is not OS preemption or a generic-code sandbox.
Bound definitions at64KiB, parameter JSON at4KiB, receipt/verdict at64KiB. No model calls or spend.

## 3. Admission and explicit invocation

Planned package modules: computation-contract.ts (strict schema/canonical plan), computation.ts
(pure builtin evaluation/admission rules), computation-evidence.ts (durable store via house seams)
and attestation.ts (independent check). No provider/executor/store dependency enters kk-wiki.
CLI coordinator lives in apps/cli/src/wiki/computation.ts and commands/wiki.ts.

Admission is separate from imported 'verified' or human actor labels. Under I2 locks, an explicit
operator action records definition page/bytes hash, canonical program/schema, fixed profile/version,
source identities/hashes and approval epoch. Revoke invalidates all earlier admissions for that page;
restoring old page bytes never revives an old admission. Re-admission is explicit.
Changing any definition/schema/resource/source binding requires a new admission. Draft/deprecated,
expired or malformed definitions cannot be admitted/run; absent status uses stable and absent
stale_after means freshness unknown, not fabricated freshness. Imported human verification grants
no execution permission and admission creates no human verification.

Planned CLI (existing verbs/envelopes unchanged):
- kk wiki computation plan <page> --params <json-file> --json: validate/preview canonical plan,
  source/definition hashes and planSha; no execution or admission.
- kk wiki computation admit <page> --expected-definition <sha> --json: explicit admission
  for exactly the previewed supported definition.
- kk wiki computation revoke <page> --json: idempotently invalidate existing admissions.
- kk wiki computation run <page> --params <json-file> --expected-plan <sha> --json:
  recheck admission, params, actual sources and planSha, then evaluate and emit unattested receipt.
- kk wiki computation attest <run-id> --json: independently verify a registered local run.
- kk wiki computation status <run-id> --json: read historical evidence/current eligibility only.

Invalid profile/parameter shape is usage exit2; authorization/drift/source/budget failures and
attestation FAIL exit1 with typed diagnostics. A successful run exits0 as executed-unattested,
never verified. Status is a successful read even when its data reports fail/ineligible.
Import/query/lint/context/ordinary render do not call these execution paths.

Implementation identity is the SHA-256 of the actual built CLI bundle plus profile version.
Computation execution/attestation requires the resolved entry to be that package's dist/index.js;
a source TS entry refuses these new verbs rather than hashing a different stale bundle.
Existing other CLI commands keep source-mode support. E2E runs the real newly built CLI.
Runtime bundle changes invalidate current proof; they do not erase historical evidence.
Board plan/run/attest calls bind the same server-resolved CLI realpath and bundle hash; never preview
one installation and execute a different PATH-shadowed copy. Retain the admitted canonical definition,
schema and source bindings alongside its original page hash so historical evidence can be checked
even after the current page changes.

## 4. Durable run evidence and independent attestation

Use .kk/wiki/computations/{admissions,runs}/ and I2 durable journal under the existing vault lock;
do not create another database. Each run ID is generated, exclusive and registered locally.
Persist a pending manifest before evaluation; re-read definition/source hashes before and after
calculation. On change, failure, cancel or crash, preserve failure evidence and publish no result.
Pure execution has no business side effects; an explicit retry may create a new run, never overwrite
an old one or append canonical page prose.

Receipt v1 binds run/admission IDs, epoch, vault ID, definition/program/schema/plan hashes,
canonical parameters, profile/bundle identity, source IDs/raw hashes, result decimal string,
scale/unit and execution times/status. Store immutable receipt before final journal registration;
unregistered/incomplete receipts cannot attest. Journal/receipt failure means no successful result.
No source rows, credentials or scripts are copied into diagnostic logs.

Attester accepts a run ID, not a caller-provided receipt file or asserted verdict. Read the local
registered receipt and input evidence through containment/manifest resolution; re-derive the plan
from admitted definition and original parameter binding, check code/profile identity and independently
recompute the result from immutable source bytes. Do not trust an executor-supplied plan/result as
the oracle. Canonical parsing can be shared; verifier checks must not call the executor and accept
its claimed success. Known-answer and mutation tests prove changed results/bindings fail.

Persist separate verdict {runId, checkedAt, pass, reasons, expectedResult?, bindingHashes};
do not rewrite the original receipt. Preserve every failure. A stored pass is historical: status/
reader recomputes current hashes, approval epoch, definition lifecycle and I2 supersession/freshness
signals before exposing a current value. Changed source, revoked approval, changed/expired/deprecated
definition, changed runtime or missing evidence makes it ineligible. No auto recomputation on read.
Absent freshness is displayed as unknown. Record 'run checked' separately from human definition review.

Receipts and verdicts are runtime artifacts outside content and exchanged OKF bundles.
Import cannot write admission/run state; imported receipt-like data cannot self-register.
Extend I2 retention for sources referenced by admissions/runs, including historical failures.
Do not delete or auto-prune evidence because a page later changes. No generated.at/verified rewrite
or canonical page mutation is caused by run/attest/status.

## 5. Existing reader/action integration

Extend the planned I2 wiki module, BoardClient, contracts and CLI Board adapter; no new app, workflow
or mutating MCP tool (ADR-062). Read endpoints relative to configured-vault API:
GET /api/vaults/:vaultId/computations/:pagePath/runs and
GET /api/vaults/:vaultId/computation-runs/:runId.
Resolve IDs through the local registry, not request paths. Render descriptors, input hashes,
parameters, admission, definition verification, run proof and current eligibility separately.

Existing action preview/guard handles explicit admit/revoke/run-and-check. One-use token binds
vault/page, current definition/admission epoch, canonical parameters and plan/source/implementation
hashes. The run-and-check action invokes fixed CLI run then attest with server-owned argument/data
paths; no browser executable/runtime/attester/URL/path override. Revalidate after preview, deny
replayed/stale/unauthorized actions before evaluation. Action failure retains useful evidence.
This authorization is for deterministic local calculations only, not deployment or publishing.

The computed-value panel receives a value only for currently eligible passing proof and formats
the decimal string without Number/parseFloat precision loss. Failed/stale/unattested runs show
diagnostics instead of an authoritative computed number. Historical raw receipts remain inspectable
as evidence, never silently decorated as a current verified fact. Ordinary page prose remains
readable; the panel does not certify unrelated numeric text.

Keyboard access, bilingual labels, loading/missing/unsupported/error states, source navigation and
gateway prefixes follow I2. No action runs on page load. Explicit Run and check is distinct from
admission; neither changes existing definition verification badges or page bytes.

## 6. Decomposition and evidence

Three vertical tasks: admitted execution+receipt CLI (8h), independent proof/current eligibility
(8h), native reader/actions (6h). Entry task depends on I2 0474/0475/0478; subsequent tasks inherit
that barrier. The proof task consumes the first task's fixed receipt schema; UI consumes proof.
Definitions/operators/datasets/approval/source identities are frozen before execution.

Write failing temporary-vault E2E before implementation: exact0.30, negative/zero/no-match values,
large numbers beyond2^53, overflow/excess precision, malformed/extra params, unadmitted/unknown
runtime, malicious body/URI, definition/data mutation, forged result/plan/run, revoked approval,
stale/superseded inputs, crash/retry and no-execution-on-import/read. Independently annotated
known answers and deliberately mutated receipts must fail under a broken verifier.
Browser E2E checks token replay/stale previews, keyboard/bilingual state, exact string formatting,
run/definition verification distinction, no autorun and unchanged canonical file hashes.

Retain computation-execution.json, computation-attestation.json, receipts/verdicts, before/after
hashes, sanitized transcripts, screenshots and replay commands. No mocked execution/attestation
success. Missing upstream contracts block execution, not a fabricated pass. Final implementation
owes lint/tests/build and Spur gates. No runtime code or policy/config changes during planning.

## 7. Specification boundary

[Research](../plans/2026-12-01-wiki-attested-computation-brainstorm.md) cites the inspected OKF
specification. This is a KK-specific protocol/profile; no claim of standardized attester ABI,
remote cryptographic attestation, source truth or general Python/SQL sandboxing is made.
