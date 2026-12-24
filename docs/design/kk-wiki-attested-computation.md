---
kind: design
tags: [I5, wiki, computation, attestation]
status: accepted-design
version: 1.1.0
created_at: 2026-12-01
updated_at: 2026-12-01
derived_from: [00_ADR, 01_PRD, 03_ARCHITECTURE]
---

# I5: admitted computation and source-bound run attestation

> **File status (2026-12-23).** Paths named below that are not in the tree:
> - deleted in `5d8328ad4`: `apps/board/tests/wiki-computation-dom.test.ts`.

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

I2 0474 (OKF preservation), 0475 (sources/journal) and 0478 (reader/action integration)
are prerequisites at the feature entry; current CLI task records show all three done. Their code
is present in okf.ts, journal.ts and board/wiki*.ts. No I3/I4 prerequisite. Recheck actual interfaces
before implementation; reuse sha256Hex, vaultMetaDir, acquireVaultLock, resolveSafeVaultPath,
readWikiEvents and reduceWikiInputs instead of inventing parallel helpers. Do not infer stronger
durability or authorization guarantees merely from those helpers existing; I5 owns its stated
receipt persistence and action refusal tests.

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

Extend the existing I2 wiki module, shared API client, contracts and CLI Board adapter; no new app, workflow
or mutating MCP tool (ADR-062). Read endpoints relative to configured-vault API:
GET /api/wiki/vaults/:vaultId/computations/:pagePath/runs and
GET /api/wiki/vaults/:vaultId/computation-runs/:runId.
Resolve IDs through the local registry, not request paths. Render descriptors, input hashes,
parameters, admission, definition verification, run proof and current eligibility separately.

Use the stronger preview/token guard pattern in board/action-plane.ts for explicit admit/revoke/
run-and-check. The current wiki-actions.ts only supplies its own inbox gate; do not assume that
it already enforces I5's required Host/header/one-use-token controls. Implement and test every I5
guard without broadening this task into unrelated inbox changes. One-use token binds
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

## 8. Ready-depth corrections (2026-12-01)

This section resolves ambiguities found by re-reading the current tree. Its specific contracts
supersede the corresponding shorthand in §§2–6. These are planned contracts, not shipped APIs.
Authority remains ADR-065; the data-only profile, package ownership and feature scope do not change.

### 8.1 Descriptor and page consumption (0486 / 0488)

Read contained Markdown bytes with parseFrontmatter, not parsePage or a VaultIndex lookup:
PageFrontmatterSchema currently accepts four legacy types, string sources and a required updated_at.
An OKF Attested Computation with structured sources fails that schema. Do not widen legacy write
validation, rewrite imported types/dates or fabricate a VaultPage to make execution work.
Export readComputationDefinition from computation-contract.ts for the CLI and reader.

The execution contract uses top-level runtime, parameters, executor, attester, sources and
optional status/stale_after. parameters is absent/[] without a filter, otherwise exactly
[{name, type: string|integer, required: true}], matching where.parameter. executor.receipt is
optional; when declared it must equal the set of ReceiptV1 top-level fields below. Unknown
descriptive frontmatter stays readable/preserved and never grants authority; unknown program,
parameter-contract or executor/attester operational keys refuse execution. A top-level computation
file reference makes the profile unsupported. Exactly one fenced json block under a top-level
# Computation heading is supported; do not scrape other fences or interpret prose.

0488 adds an additive computation read projection to the existing page list/detail routes for this
type, including unsupported descriptors with diagnostics. Reuse inert escaping/outline helpers,
derive a display title from the path when absent, and return absent dates as null. Merge list
results by contained relative path, deterministic path ordering, then paginate; do not duplicate
legacy pages or reimplement graph ranking. Legacy page DTOs and validation remain compatible.
For this projection only, definitionReview is unverified, machine-recorded or human-recorded
from valid verified mapping/list entries with nonempty by/parseable at; malformed records produce
diagnostics. A human: actor is a recorded claim, not an authenticated local sign-off. No admission
or run operation creates or upgrades it.

### 8.2 Registered text capture binding (0486 / 0487)

The first executable source is an I2 text capture, not a normalized snapshot. A source entry has
id and resource=kk:wiki/input/<inputId>/capture/<captureId>. This is a KK-specific resource URI.
The program source selects exactly one declared ID; duplicate IDs refuse. Other provenance entries
can remain inert. Generated input/capture IDs must match journal identifiers exactly; reject encoded
separators, traversal, symlinks escaping the vault and arbitrary paths/URLs.

Resolve only a matching received event with data.originType=text, data.captureId and payloadDigest.
Read the contained .kk/wiki/inputs/<inputId>/<captureId> envelope; check version/IDs/type and hash
its source UTF-8 string against that event's payloadDigest. That source string is the dataset JSON,
not a filename. Reject URL captures, unregistered envelopes and I4 binary/normalization manifests.
No fetching, ingestion, new source registry, I4 dependency or invented snapshotId is needed.

CapturedSourceBinding is {id,inputId,captureId,payloadSha256,envelopeSha256}; replace the earlier
mandatory snapshotId receipt shorthand with this actual binding. Bound source text at 1MiB and
its envelope at 8MiB before parsing (JSON escaping overhead), validate every row's required fields
and numeric grammar before applying a filter. Use the same field grammar for filter/parameter
names: 1..64 Unicode letters/digits/underscore/hyphen, excluding __proto__, prototype, constructor.
Strings are at most 256 Unicode code points. Unit is a nonempty <=32-code-point display string
without control characters, never interpreted. Decimal inputs match -?(0|[1-9][0-9]*)(\.[0-9]+)?
with no whitespace/exponent; at most scale fractional digits, right-pad to scale, normalize zero.
The 38-digit bound applies to the absolute scaled integer, excluding its sign; final result uses
the same bound. For scale=0 a decimal point is invalid. count uses unit=rows and scale=0.
Clock checks run before row processing, every256 rows and before receipt publication.

Supersession is observable only within the same inputId: a later registered received capture
for that input makes an earlier capture ineligible. Text with different contents has a different
inputId; I5 cannot infer that it supersedes some other text. Binding a new input requires editing
the descriptor and explicit re-admission. Historical verification may still inspect earlier captures.

### 8.3 Canonical plans, vault identity and epochs (0486)

ComputationPlanV1, ComputationReceiptV1, ComputationVerdictV1 and ComputationStatusV1 are the frozen
exported type names. canonicalComputationJson recursively sorts own object keys by UTF-16 code
unit order, preserves array order, uses JSON.stringify escaping, rejects undefined/nonfinite numbers,
and emits compact UTF-8 without a trailing newline. Hash canonical objects through sha256Hex;
raw page bytes and source string hashes are separate, and receiptSha hashes exact persisted bytes.
This is a KK canonical encoding, not a claim of a universal JSON/signature standard.

Generate a vaultId UUID once on first explicit admission under computations/vault.json; bind it
in subsequent records. Before admission, plan reports vaultId=null and writes nothing. PlanV1
contains version, profile, pagePath, definitionSha, programSha, schemaSha, parametersSha,
implementationSha and sources, plus canonical program/parameterSchema/parameters. planSha is
the hash of these plan fields excluding planSha itself; it excludes vaultId, admission IDs/epoch,
timestamps and result. Thus preview -> admit -> run is possible without circular digest invalidation.
Run checks current vault/admission separately; Board action tokens additionally bind vaultId/epoch.
Admission checks expected-definition against exact page bytes and registered capture digests;
missing/changed capture evidence refuses. An unchanged active admission is idempotent; re-admitting
after revocation creates a new admissionId and increments the per-page approvalEpoch. Revoking an
already revoked/missing admission is idempotent; no restoring bytes or repeated admit revives old proof.
Every admission/revoke transition is serialized and persisted before success.

CLI coordinators use resolveVaultConfig and current flags > KK_WIKI_* > kk.config.json precedence;
<page> is relative to contentDir, never an arbitrary absolute file. Parameter-file paths resolve
relative to invocation cwd and are bounded before reading; no stdin/code expression parameter API.
Library functions receive resolved vault/content context and never infer another vault from cwd.

### 8.4 Evidence persistence and locking (0486)

The installed FileSystem interface has rename but no fsync or exclusive-create operation.
acquireVaultLock uses temp-write/rename/token checking; it is not sufficient evidence of atomic
exclusive admission across racing processes. Do not promise those missing capabilities or call
appendWikiEvent while already holding its non-reentrant vault lock.

Add one narrow local computation-io.ts boundary for native no-follow exclusive create, file/parent
directory sync and a computation-specific lock at computations/lock.json. Other I/O uses the house
FileSystem/atomicWriteJson helpers. This boundary implements required persistence/concurrency,
not a general filesystem adapter. Add only its exact path, with the capability rationale, to
no-direct-fs-io's established boundary allowlist during implementation; no blanket exclusion,
suppression or change to the rule's evaluator. Run an unsuppressed rule audit for that policy change.
No new dependency, external ts-runtime change or configuration edit is required during refinement.

Acquire the computation lock before any admission/revoke/run/attest mutation; use exclusive create
and verify ownership on release, always in finally. It serializes I5 writers across processes and
never rewrites I2 locking globally. Existing vault lock acquisition is strictly inside that lock;
release the vault lock before appendWikiEvent takes it again. Do not nest these locks in reverse.
A lock left by a crashed process refuses mutation with owner/path diagnostics until an operator
confirms no owner remains and removes it; never steal a live/ambiguous lock or silently retry.

Under exclusive generated run directories persist pending.json first, then immutable definition/
parameter evidence and receipt.json, syncing each file and its directory. After final source/
definition/admission checks, append a computation.run.registered event carrying runId and receiptSha;
sync the journal and publish registration.json containing that event ID and receiptSha last.
Only a valid matching final registration, complete receipt and durable journal record authorize
attestation/display. Read paths recheck all bindings; incomplete/temp/orphan records remain diagnostic.
An event without registration or vice versa is not success. All writes are no-overwrite/atomic as
appropriate; any write/sync failure is failure, never best-effort proof. No power-loss guarantee is
claimed beyond the filesystem honoring successful sync operations. Persist failure evidence where
possible and return nonzero even if that persistence also fails.

Use the real source inputId for computation journal audit events, with no attemptId/snapshotId.
Update reduceWikiInputs to ignore computation.* events entirely, so proof activity cannot create a
fake input or change source status/updatedAt/latest capture/staleReviewFlagged. Test this through
existing inputs/history commands. Lock recovery and unregistered crash evidence are explicit E2E
failure cases, not hidden success paths.

ReceiptV1 top-level fields are schemaVersion, runId, admissionId, approvalEpoch, vaultId, pagePath,
definitionSha, programSha, schemaSha, parametersSha, planSha, implementationSha, profile, sources,
result, startedAt, finishedAt, state. Successful state=executed-unattested; result is
{value:string,scale:number,unit:string}. Failed manifests record bounded reason codes and omit result;
they are inspectable but are not successful receipts. Canonical parameter JSON and original admitted
definition/schema live in immutable sibling artifacts with receipt-bound hashes.

### 8.5 Attestation and current-value selection (0487)

Attestation resolves a registered run ID in the configured vault. Check registration receiptSha,
every named binding and immutable sibling artifact, then parse the retained admitted definition and
parameters and independently derive the plan. Implement a separate deterministic count/sum replay
loop in attestation.ts; scalar validators/canonical encoding may be shared. Never call the executor
coordinator or trust its result, selected rows, plan or success flag. Known-answer fixtures use
literal expected values rather than calling the production arithmetic to build the oracle.

Persist each verdict under runs/<runId>/verdicts/<verdictId>.json plus a bound registration event
kind=computation.attestation.registered, data={runId,verdictId,verdictSha,receiptSha};
never overwrite old verdicts. VerdictV1 adds schemaVersion, verdictId, receiptSha and implementationSha
to runId/checkedAt/pass/reasons/expectedResult/bindingHashes. A verdict is usable only when its bytes/
registration match and it was produced by the currently resolved attester bundle. A new failing
check cannot be masked by selecting an older pass. Within a run, select the latest registered verdict
by journal order; keep earlier checks as history. Missing/tampered/ambiguous evidence fails closed.

status only revalidates proof bindings/eligibility; it never evaluates rows or creates a verdict.
With the lock, attest may recompute a historical run after page edits/revocation, but it cannot
mint proof for a different implementation hash. Runtime mismatch refuses current attestation and
preserves historical checks. Historical pass is independent from eligible=false.

StatusV1 returns runId, historicalProof (unattested|pass|fail|invalid), eligible, reasons[],
freshness (fresh|stale|unknown), definitionReview, admission and optional computedValue.
Current eligibility requires valid latest passing proof, current bundle/admission epoch/page hash,
stable lifecycle, available matching sources and no known supersession. Absent stale_after allows
eligible=true with freshness=unknown visibly labeled; malformed timestamps/status fail eligibility,
and now >= stale_after is stale. Never call unknown freshness fresh.
Read does not certify business policy or source truth.

Selection is scoped to (pagePath, parametersSha); a different parameter set must not supply a value.
Choose the latest registered successful execution for that set by journal order, regardless of whether
it later passed. If that run is unattested/failing/ineligible, withhold computedValue; do not fall back
to an older pass. Return at most25 run summaries per page, cursor-paginated; full details by run ID.
GC retains all captured payload/envelope and raw snapshot references from admissions/runs, including
pending/failed/historical records. Existing text envelopes are outside GC candidates; preserve that
fact and test raw references separately. Corrupt/unreadable proof manifests block destructive GC
rather than silently allowing reclamation. Existing export-okf/publish projections remain content-only.

### 8.6 Frozen reader actions and test observations (0488)

Replace the path-segment page shorthand with:
- GET /api/wiki/vaults/:vaultId/computations/runs?path=<encoded-relative-md>&cursor=<optional>
- GET /api/wiki/vaults/:vaultId/computation-runs/:runId
- POST /api/wiki/vaults/:vaultId/computations/actions/preview
- POST /api/wiki/vaults/:vaultId/computations/actions/confirm

Unknown path fields, extra keys and oversized bodies refuse. Preview body:
{action:admit|revoke|run-and-check,pagePath,params?:{<declared-name>:string}}; params is omitted or {}
for admit/revoke (implemented key names, 0488; the planning draft said kind/parameters). Confirm accepts only {token}. Preview is non-mutating (apart from in-memory token
issuance) and returns canonical plan/admission summary and a random one-use5-minute token.
Token binds action kind, configured vault/root/content identity, pagePath, definition/source hashes,
approvalEpoch and resolved CLI realpath/bundle hash; run-and-check also binds canonical parameters/
planSha. Consume the token atomically before launching, even on failed confirmation; process restart
invalidates tokens. Run and check is run followed by attest of the returned runId, never parallel
or shell-interpolated. Request parameters cannot choose executable, cwd, roots or data-file paths.

I5 actions default disabled unless the existing board.actions.enabled is explicitly true.
Thread configured Board origin and server-resolved vault context from board/reader.ts; require
exact non-null Origin, matching Host and X-KK-Action:1 on preview and confirm. Do not reuse the inbox
missing-Origin allowance or infer a configured origin from attacker-supplied Host. Missing trusted
origin disables I5 mutations. Unknown/malformed request=400, disabled/origin/Host/header=403,
unknown vault/run=404, stale/replayed token or plan/lock conflict=409, oversized body=413,
internal/persistence error=500. Refusals execute nothing and disclose no source rows/absolute secrets.

Launch the server-resolved actual CLI with argv arrays and explicit server-owned KK_WIKI_ROOT/RAW/
CONTENT env (and fixed cwd), so browser-selected configured vault B cannot accidentally execute in
server project vault A. Resolve the trusted server constructor option computationCliEntry, or
resolve Bun.which('kk') once at reader startup, through FileSystem.realPath. Use findPackageRoot
from package-root.ts starting at that entry's directory and require it to be that package's
dist/index.js. Do not use the cwd-first resolvePackageRoot asset resolver for code identity.
Pin entry/hash for preview/confirm and spawn that absolute entry with Bun as argv; never spawn
a bare kk or re-resolve PATH at confirmation. Missing/incompatible built entry disables I5 actions
with diagnostics. Tests pass their fresh built CLI through the constructor, never through a request.
Use bounded server-owned parameter temp files; retain their hashes in run evidence and remove only
scratch files owned by this action. Update reader.ts dispatch before the generic wiki POST handler
can swallow these routes; don't retrofit unrelated inbox behavior. BoardClient gets only new I5
methods, using existing moduleApi/boardBasePath; preserve the current direct-fetch reader elsewhere.

Planned observation files (create failures first):
- apps/cli/tests/wiki-computation-execution-dogfood.test.ts: built CLI, real text capture, complete
  descriptor -> preview -> admit -> execute/revoke; lexical/exact arithmetic, unregistered and
  changed capture, source-mode refusal, two-process admission/revoke races, disk/sync/registration
  failures and no canonical page changes. Failure injection may replace only the I/O fault seam,
  never execution success; production replay uses the real local filesystem.
- apps/cli/tests/wiki-computation-attestation-dogfood.test.ts: independent literal known answers,
  every altered receipt/source/schema/param/registration/verdict binding, latest-fail masking,
  stale boundary, unknown freshness, supersession scope, GC/export retention and unchanged history.
- apps/board/tests/wiki-computation-dom.test.ts: real Chromium/Board/CLI path, minimal imported
  external-type descriptor visible in list/detail, missing-origin/Host/header/replay/expiry/body
  failures, standalone and gateway prefix, two configured vaults, exact >2^53 values, keyboard/
  bilingual/source navigation, distinct recorded-human/admission/proof states, zero autorun.
These filenames already route to test:heavy by existing patterns, but subprocess E2E does not
satisfy per-file in-process coverage. Before production code, list isolated failure cases and add
minimal package/adapter behavior tests as necessary to meet the existing90% line/function threshold;
do not add coverage exclusions or mock attestation success.

Store replayable sanitized fixture/manifest/hash/receipt/verdict JSON and browser screenshots under
docs/evidence/I5/<wbs>/ (planned), with generated fixture-vault payloads in .works/tmp/test-wiki-computation
and driver artifacts directly in .spur/run/<wbs>-*. Use reproducible fixture construction with
received-event registration; never handforge a passing receipt to bypass the real CLI. Preflight
Bun1.4.3, installed Playwright1.55.0/Chromium availability and a fresh CLI/Board build; absent browser
is a failed prerequisite, not a skip or automatic install. Rebuild before each integrated E2E.

Execution order remains0486 ->0487 ->0488. No tasks dropped/merged; source custody, replay and reader
are separate observable slices. At refinement kickoff only the main worktree existed, no task was
wip, and I2 external dependencies0474/0475/0478 were done. Preserve concurrent I4 edits; recheck before
implementation. Final implementation owes lint/test/build, test:heavy for these files, pre/post rules
and same-change docs/04 synchronization. No runtime tests, computation or implementation occurs
during this refinement itself.
