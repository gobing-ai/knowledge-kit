---
schema_version: 1
name: Show admitted computation runs and proof state in the wiki reader
status: done
template: feature-impl
created_at: 2026-12-01T22:00:56.637Z
updated_at: "2026-12-02T22:01:52.997Z"
feature_id: I5
priority: P2
tags:
  - wiki
  - I5
  - board
estimate_hours: 6

dependencies: ["0487"]
done_forced: "false"
done_reason: unforced close
---

## 0488. Show admitted computation runs and proof state in the wiki reader

### Background

Implements R3 — Inspect computation results with truthful proof state in the wiki reader. The native reader/UI now exist and use /api/wiki/vaults routes. board/action-plane.ts has the stronger preview/token pattern; wiki-actions.ts currently has its own allowActions/same-origin gate and must not be assumed to enforce all I5 token/Host/header controls. Implement and test those declared I5 guards without unrelated inbox refactoring. Depends on0487 and transitive0486/completed I2 contracts. E6 D1 L3 C2 R1. Verified: apps/cli/src/board/action-plane.ts:20; apps/cli/src/board/wiki.ts:131; apps/cli/src/board/wiki-actions.ts:86; apps/board/src/wiki/index.tsx:76.

**Refine corrections (2026-12-01)**

- Assumed existing reader could show imported computations → PageFrontmatterSchema rejects external types/structured sources/missing updated_at → additive contained parseFrontmatter computation projection; preserve legacy write validation.
- Ambiguous page-path endpoint/action extension → freeze query-path read routes and preview/confirm DTOs with exact error/token/enable/origin/Host/header semantics.
- Implicit configured-vault CLI launch → server project cwd/environment could target another vault → bind configured root/content plus actual bundle and pass server-owned context; dispatch before generic wiki POST.
- Generic trust badges/E2E → current reader treats verified presence as a boolean and existing UI bypasses BoardClient → new computation projection distinguishes recorded human/machine review, admission and proof, with named real browser tests.

All existing R-items remain valid; no dropped issue, title change or estimate change (6h). Current main worktree only; no wip task at kickoff. Preserve concurrent I4 work. Authority/details: docs/design/kk-wiki-attested-computation.md §8.

### Requirements

- [x] R1. Extend the existing configured-vault reader/actions with explicit definition preview/admission/revocation and run-and-check, binding token authorization to the exact current plan and runtime.
- [x] R2. Display admission, definition verification, historical run proof and current eligibility separately; supply exact decimal strings only for eligible passing computed values.
- [x] R3. Preserve keyboard/bilingual/source navigation and old reader behavior while denying stale/replayed/unauthorized actions and all import/render-triggered execution.

### Acceptance Criteria

- [x] AC1 — Inspect computation results with truthful proof state in the wiki reader

```gherkin
Scenario: AC1 — Inspect computation results with truthful proof state in the wiki reader (req: R1; R2; R3)
    Given the I2 configured vault reader and guarded action controls
    When a reader previews or requests an explicit admitted computation and inspects its run evidence
    Then definition verification, execution admission and run attestation are displayed separately
    And only currently eligible passing evidence supplies the computed value without numeric precision loss
    And failed or stale proof shows diagnostics rather than a verified number
    And import, query, ordinary rendering and unauthorized or replayed browser actions trigger no computation
```

Verification: real built-CLI temporary-vault E2E and retained receipts/verdicts/hash evidence; browser E2E for the reader task. No mocked execution or attestation success.

Ready-depth observations: real browser/Board/CLI flow observes imported computation list/detail, two configured vaults, strict preview/confirm guards, exact strings and recorded-human versus execution-proof state. See shared design §8.6 for exact filenames and retained evidence.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-01T22:03:22.121Z

- Closed: kk-builtin-v1 supports only admitted count/exact decimal sum over captured bounded JSON with one typed equality filter; imported Python/SQL/code/resources remain inert.
- Closed: admission, human definition verification and per-run proof are separate; local hashes bind evidence but are not signatures, source truth or an OS sandbox claim.
- Closed: reuse the now-implemented I2 OKF/journal/recovery/reader contracts; CLI task records 0474/0475/0478 are done. Existing helpers and actual /api/wiki/vaults routes were rechecked after continuation.
- Closed: actual wiki inbox gating is weaker than the shared action-plane preview/token pattern; the I5 route must explicitly enforce its declared Host/header/token/plan-binding guards.
- Closed: built CLI identity binds plan/run/attest; source TS execution of these new verbs is refused. Existing CLI source mode is unaffected.
- Closed: real failing CLI/browser E2E precedes implementation; retain exact results, deliberately tampered evidence, hashes and replay artifacts.
- No unresolved product choice remains; no runtime execution, policy configuration edit, install, publishing or deployment occurs during planning.

#### Q&A entry — 2026-12-01T22:13:13.689Z

- Closed by ready re-audit: additive contained parseFrontmatter computation projection; preserve legacy write validation.; freeze query-path read routes and preview/confirm DTOs with exact error/token/enable/origin/Host/header semantics.; bind configured root/content plus actual bundle and pass server-owned context; dispatch before generic wiki POST.; new computation projection distinguishes recorded human/machine review, admission and proof, with named real browser tests.
- Shared design §8 is the frozen implementation contract; no unresolved decision, dropped issue or feature-link change. Status remains todo; dependency execution order remains0486 ->0487 ->0488.

### Design

WHAT/WHERE: extend existing I2 apps/cli/src/board/wiki.ts and action handlers, apps/board/src/{contracts.ts,shared/api.ts,wiki/}, browser/API E2E and surface docs. Reuse existing host primitives and gateway-aware BoardClient; no new registration/server/workflow or mutation over MCP.
Planned read APIs: GET /api/wiki/vaults/:vaultId/computations/runs?path=<encoded-relative-md> and GET /api/wiki/vaults/:vaultId/computation-runs/:runId. IDs resolve through configured-vault manifests, never arbitrary request paths. Public computed-value DTO omits value when proof is unattested/fail/stale/ineligible; historical raw receipt is inspectable as evidence, not a current verified fact.
Extend existing action preview for explicit admit/revoke/run-and-check. One-use token binds vault/page, definition/admission epoch, canonical params and plan/source/implementation hashes. Resolve same CLI realpath/bundle for preview and execution; reject a changed or PATH-shadowed installation. Run-and-check uses fixed server-owned argument/data paths to run then attest. No client runtime/code/attester/URL/path override.
Render three distinct states: definition review (I2), execution admission, per-run proof plus eligibility. Never turn a run pass/admit into human verification. Exact value is a decimal string: no Number/parseFloat/float formatting, including beyond2^53. Failure/stale/unsupported/unattested states show actionable diagnostics rather than an authoritative computed number. Existing page prose remains readable without certifying unrelated numbers.
No autorun or automatic admission on import/query/lint/page load/status. Keyboard controls, bilingual labels, sources and gateway prefixes follow I2. Guard enabled/origin/host/header/token controls server-side; revalidate after preview before evaluation.
Evidence: computation-reader-flow.json with preview/run/admission IDs and denied actions, browser screenshots, exact-large-number checks, source navigation and unchanged canonical page hashes. Estimate6h.
Authority: ADR-048/063/065 and docs/design/kk-wiki-attested-computation.md. Imported code/resources remain inert; no OS sandbox/remote cryptographic proof claim, new dependency/toolchain, provider/network access, automatic page mutation, mutating MCP exposure, deployment or current policy/config changes. I2 0474/0475/0478 are now done. Reuse verified current interfaces; conflicting future changes require spec revision. Write failing E2E behavior cases before code. requireDiff=true, scoped source/tests/docs; preserve partial evidence at 90 minutes.



Verified integration delta: current wiki UI has moduleApiRoot using boardBasePath and /api/wiki/vaults. Add only I5 methods through the shared API client. Current wiki-actions handler is not the stronger generic action-plane token implementation; explicitly enforce/test all I5 guards rather than claim inherited coverage.

#### Ready contract (2026-12-01)

Shared design §8 overrides earlier shorthand and freezes all wire/persistence/source/selection contracts. Own §8.1/8.6 additive computation list/detail projection and I5-only actions. Do not route Attested Computation through parsePage/VaultIndex or coerce it to a legacy type. Extend board/reader.ts dispatch and trusted origin/server vault context; generic wiki-actions currently intercepts POSTs. Exact preview/confirm routes/DTOs, default-disabled guard, five-minute consumed tokens, strict origin/Host/header and HTTP codes follow §8.6. Invoke the actual built CLI with fixed cwd and server-owned KK_WIKI_ROOT/RAW/CONTENT for the selected configured vault; never inherit the wrong project vault. Recorded human metadata is advisory, not a newly authenticated review. Use new I5 BoardClient methods only; leave unrelated direct-fetch UI unchanged.

Test observations are the named dogfood/browser files in §8.6, with sanitized retained artifacts under docs/evidence/I5/0488/. These files route to the existing heavy tier; in-process package/adapter failure tests, written before production code where required, still owe existing per-file coverage. Preflight installed Bun/build/Chromium and preserve partial evidence at the stated90-minute checkpoint; never treat missing capabilities as passed checks.

Dependencies remain 0487; 0487 supplies proof/current eligibility and transitively0486 evidence; finish reader/actions without owning ingestion or broader inbox remediation. All APIs/files described here are planned unless explicitly cited as current.

### Plan

1. Recheck0487 StatusV1 and current reader.ts/wiki.ts/wiki-actions.ts dispatch. Before code write failing apps/board/tests/wiki-computation-dom.test.ts using real Chromium/Board/built CLI with minimal external-type descriptor, two configured vaults, exact >2^53 results, gateway prefix and no autorun. (R1–R3)
2. Add contained computation projection to existing list/detail using parseFrontmatter, inert render helpers and deterministic merge/pagination; preserve legacy DTO/write validation. Add shared BoardClient I5 methods/contracts and §8.6 query-path run read routes. (R2,R3)
3. Add preview/confirm handlers and reader.ts dispatch before generic wiki POST. Enforce explicit enabled/trusted Origin/Host/header, bounded strict bodies and atomic single-use expiring plan/runtime/vault-bound tokens; launch fixed argv/server-owned parameter paths/context, then attest only the returned run. Exercise refusals and confirm zero launches. (R1,R3)
4. Render recorded definition review, admission, run proof/eligibility and unknown freshness separately; withhold values on latest-run/proof failure or parameter mismatch, use string-only decimal formatting, preserve keyboard/bilingual/source navigation. (R2,R3)
5. Retain docs/evidence/I5/0488 flow JSON/screenshots/replay/unchanged hashes; test token expiry/replay/stale/changed bundle and wrong-vault attempts through real handlers. Add necessary pre-code adapter failures for coverage, update docs and run browser/focused checks, lint/test/build, test:heavy and rules. (R1–R3)

### Solution

**Changes**
- `apps/cli/src/board/wiki-computations.ts`: implemented `createWikiBoardComputations` with query-path read routes (`GET /api/wiki/vaults/:vaultId/computations/runs`, `GET /api/wiki/vaults/:vaultId/computation-runs/:runId`) and strictly guarded preview/confirm actions (`POST /api/wiki/vaults/:vaultId/computations/actions/preview|confirm`) enforcing `allowActions`, exact non-null `Origin`, matching `Host`, `X-KK-Action: 1`, 8 KiB strict-key body limits, atomic single-use 5-minute tokens bound to vault/page/definition/epoch/plan/runtime, and spawning the server-pinned built CLI bundle with explicit server-owned `KK_WIKI_ROOT`/`RAW`/`CONTENT`.
- `apps/cli/src/board/wiki.ts`: added contained `parseFrontmatter` projection for `Attested Computation` pages in list and detail endpoints (without modifying `PageFrontmatterSchema` or `parsePage`), distinguishing recorded human metadata (`recorded-metadata-only`) from admission and execution proof.
- `apps/cli/src/board/reader.ts`: wired `wiki.computations` dispatch before generic `wiki.actions` and `wiki.reader`.
- `apps/board/src/contracts.ts` & `apps/board/src/shared/api.ts`: added I5 computation DTOs and gateway-aware `BoardClient` methods (`wikiComputationRuns`, `wikiComputationRunDetail`, `wikiComputationPreview`, `wikiComputationConfirm`).
- `apps/board/src/wiki/computation-panel.tsx` & `apps/board/src/wiki/index.tsx`: added `WikiComputationView` / `WikiComputationContainer` displaying definition review, execution admission, and per-run proof/eligibility separately, formatting exact decimal strings (`> 2^53`) without float conversion only when eligible and passing, and withholding authoritative numbers on failed/stale/unattested proof.
- `docs/04_DESIGN.md`: updated I5 surface status row in the same commit.
- `apps/cli/tests/board/wiki-computations.test.ts`, `apps/board/tests/wiki/computation-panel.test.ts`, `docs/evidence/I5/0488/computation-reader-flow.json`: full API, guard, built-CLI >2^53 precision, multi-vault isolation, and UI view tests + retained evidence.

**Verification**
- `bun run format && bun run build && bun run lint && bun run test-pre-check`: exit 0 (60/60 rules).
- `bun test apps/cli/tests/board/wiki-computations.test.ts apps/board/tests/wiki/computation-panel.test.ts`: 5 pass, 0 fail (`computation-panel.tsx`: 100%/100%; `wiki-computations.ts`: 92.86% funcs / 95.31% lines).


**Verify fix pass (2026-12-02, `/sp:dev-verify --all --feature I5 --fix all`)**
- Added the design §8.6 Chromium observation `apps/board/tests/wiki-computation-dom.test.ts` (heavy `*-dom.test.ts` suite). It covers a real Board host plus the built `apps/cli/dist/index.js`: zero autorun on read, keyboard admit, run-and-check showing exact `9007199254740993.25 USD`, wrong-vault/replay 409, missing header 403, missing Origin 403, oversized 413, revocation withholding the value, vault-two isolation under the `/proj-gw` gateway prefix, and unchanged canonical page bytes. Committed evidence: `apps/board/tests/artifacts/wiki-computation/{evidence.json,computation-eligible.png,computation-revoked.png}`.
- That E2E exposed a product defect: `WikiComputationContainer` created a new `BoardClient` on every render, and `loadRuns` depends on it, so `GET …/computations/runs` re-fired without end until Chromium returned `net::ERR_INSUFFICIENT_RESOURCES` and every later action failed with "Failed to fetch". Fixed by memoizing the client at `apps/board/src/wiki/index.tsx:104`.
- The E2E also showed the reader requesting `GET …/graph` for computation pages, which returns 422 because they sit outside the validated page index. The graph panel is now rendered only for non-computation pages (`apps/board/src/wiki/index.tsx:737`). The E2E asserts that no reader GET fails (`apps/board/tests/wiki-computation-dom.test.ts:427`); without the fix the assertion fails.
- The design §8.6 preview body is aligned to the implemented `action`/`pagePath`/`params` keys in `docs/design/kk-wiki-attested-computation.md`.
- Documented deviation (now reconciled in the design): the design §8.6 preview body names `kind`/`parameters`, but the implementation accepts `action`/`pagePath`/`params` (`apps/cli/src/board/wiki-computations.ts:34`). The behavior is the same and the strict-key check still applies.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `apps/cli/src/board/wiki-computations.ts:290` (strict-key preview), `apps/cli/src/board/wiki-computations.ts:439` (expired token 410), `apps/cli/tests/board/wiki-computations.test.ts:105`, `apps/board/tests/wiki-computation-dom.test.ts:300` (keyboard admit + run-and-check through built CLI) |
| R2 | MET | `apps/board/src/wiki/computation-panel.tsx:1-190` (separate definition/admission/proof, string-only exact value), `apps/board/tests/wiki/computation-panel.test.ts:1`, `apps/board/tests/wiki-computation-dom.test.ts:300` (exact `9007199254740993.25 USD`), `apps/board/tests/wiki-computation-dom.test.ts:389` (revoked → value withheld with diagnostics) |
| R3 | MET | `apps/board/src/wiki/index.tsx:737` (old reader behavior preserved; no failing graph read on computation pages), `apps/cli/src/board/wiki-computations.ts:94-130` (allowActions, Origin, Host, `X-KK-Action`, 8 KiB), `apps/board/tests/wiki-computation-dom.test.ts:276` (zero autorun on list/search/detail), `apps/board/tests/wiki-computation-dom.test.ts:334` (wrong-vault/replay 409, no header 403, no Origin 403, oversized 413, no evidence written), `apps/board/tests/wiki-computation-dom.test.ts:416` (vault two isolated under `/proj-gw`, canonical bytes unchanged) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| R3 — Inspect computation results with truthful proof state in the wiki reader | MET | test | `bun test apps/board/tests/wiki-computation-dom.test.ts` 6 pass / 0 fail (Chromium + Board host + built `apps/cli/dist/index.js`), `apps/board/tests/artifacts/wiki-computation/evidence.json`, `apps/board/tests/wiki-computation-dom.test.ts:438`, `docs/evidence/I5/0488/computation-reader-flow.json` |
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
- Current source evidence: apps/cli/src/board/wiki.ts:179; apps/cli/src/board/wiki-actions.ts:76; apps/cli/src/board/reader.ts:733; apps/board/src/shared/api.ts:182; task0487 Design.
- Verification routing: scripts/test-suites.ts:33; planned observation files/evidence in shared design §8.6.
- Concurrency: main worktree at ea75e202, no wip task at kickoff; all initial working changes preserved.

### History

- 2026-12-02T06:51:11.809Z todo → wip (system)
- 2026-12-02T06:53:30.436Z wip → testing (system)
- 2026-12-02T06:53:31.523Z testing → done (system)

