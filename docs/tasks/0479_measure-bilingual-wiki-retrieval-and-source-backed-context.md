---
schema_version: 1
name: Measure bilingual wiki retrieval and source-backed context
status: done
template: feature-impl
created_at: 2026-12-01T05:24:16.610Z
updated_at: "2026-12-01T21:06:38.047Z"
feature_id: I2
priority: P1
tags:
  - wiki
  - I2
estimate_hours: 5

dependencies: ["0473", "0475", "0476", "0477"]
done_forced: "false"
done_reason: unforced close
---

## 0479. Measure bilingual wiki retrieval and source-backed context

### Background

I1 mechanics are implemented but the dated audit found integrity and usability gaps. Implements: R10 — Retrieval decisions are grounded in repeatable bilingual evidence.

Current-tree premises: packages/kk-wiki/src/query.ts:18; packages/kk-wiki/src/context.ts:1; docs/plans/2026-11-30-kk-wiki-evolution-brainstorm.md:27. These paths were inspected during discovery and planning; desired changes below are future requirements.

Rubric: E5 D1 L2 C1 R1; one cohesive observable capability. Upstream ordering: Resolve bilingual wiki identities and Markdown graph edges; Capture wiki inputs with durable attempt history; Digest wiki inputs through reviewed resumable proposals; Read wiki pages and evidence in the native Board.

**Refine corrections (2026-11-30):**
- Premise `docs/plans/2026-11-30-kk-wiki-evolution-brainstorm.md:27` → verified line 27 is blank; `## Evidence and research method` starts at line 20 and `Primary sources checked:` starts at line 28 → updated Design anchor.
- Frontmatter `dependencies[]` was empty despite Design/Q&A naming upstream `0473`, `0475`, `0476`, `0477` → bound `dependencies: [0473, 0475, 0476, 0477]` via `spur task deps`.

### Requirements

- [x] R1. Retrieve Chinese and English evidence for direct, multi-hop, correction, conflict and no-answer cases with bounded context.
- [x] R2. Produce replayable quality/citation, latency, context-size and observable-cost results with retained failures.
- [x] R3. Carry dated primary-source research and explicit ledger/reader/inbox/OKF judgments into the report without universal SOTA claims.

Out of scope: new graph service, dependency/toolchain, production vault mutation, deployment and unrelated refactoring.

### Acceptance Criteria

- [x] AC1 — Retrieval decisions are grounded in repeatable bilingual evidence

```gherkin
Scenario: AC1 — Retrieval decisions are grounded in repeatable bilingual evidence (req: R1; R2; R3)
Given the dated article audit, primary source comparison and a fixed bilingual wiki question set
    When lexical retrieval and bounded graph context are evaluated on direct, multi-hop, correction, conflict and unanswerable queries
    Then an artifact records source citation retrieval, latency and context size with cost where observable
    And the report retains the judgments on ledger, reader, inbox and OKF with the reasons for deferred infrastructure
    And advanced retrieval adoption is recommended only against measured quality and cost rather than a universal state of the art claim
```

Verification: use the task-owned E2E fixture and retain wiki-retrieval-eval.json and source-cited recommendation report; do not use a mock of the behavior under test.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-01T05:26:10.143Z

- Closed: use ADR-063 and docs/design/kk-wiki-workspace.md; preserve legacy contracts and deterministic library ownership.
- Closed: no new runtime, dependency or graph server; computation execution is I5 and remains inert here.
- Closed: implement only owned source/tests/docs, with failing E2E behavior cases authored before code.
- Closed: consume upstream 0473, 0475, 0476, 0477 outcomes; final handoff binds these dependencies through Spur.
- Deferred to future execution owner: approval for actual workflow/config policy changes where required by AGENTS.md; this planning run changes no workflow/config.
- No unresolved product decision prevents this task from starting after dependencies.

### Design

**WHAT / WHY / WHERE:** Repair multilingual tokenization in `packages/kk-wiki/src/query.ts:18` (`terms(prompt)` currently drops CJK tokens) and upgrade `packages/kk-wiki/src/context.ts:1` (`packContext`) to combine bounded lexical seeds with graph neighbors (`0473`), revision deduplication, byte/page caps, and source locator + freshness/trust provenance (`0474`–`0476`). Then build a deterministic, repeatable bilingual evaluation fixture & runner that compares baseline lexical retrieval vs bounded graph expansion across direct, two-hop, corrected-source, conflict, stale-verification, and unanswerable queries, emitting a reproducible JSON artifact and a source-cited recommendation report.

**Frozen names & contracts:**
- `rankPages(index, prompt, options)` (`packages/kk-wiki/src/query.ts:53`): Unicode/CJK-aware tokenization (handles Latin words + CJK character/bigram segments) while keeping existing `QueryHit` shape and additive provenance fields.
- `packContext(index, topic, options)` (`packages/kk-wiki/src/context.ts:16`): additive options `{ depth?: number; maxPages?: number; maxBytes?: number }`; deduplicates page revisions, caps context size, prefers explicit metadata, and exposes source locators + advisory freshness/trust/conflict flags on returned items.
- Evaluation artifacts (deterministic, repeatable):
  - `wiki-retrieval-eval.json` — per-query and aggregate metrics: `evidenceRecall`, `citationCorrectness`, `latencyMs`, `contextBytes`, `contextPages`, `observableCost` (`null`/omitted when not observable, never fabricated), plus full `failures[]` list.
  - Source-cited recommendation report retaining the dated primary-source judgments (`docs/plans/2026-11-30-kk-wiki-evolution-brainstorm.md:20-40`) on ledger, reader, inbox, OKF, and why graph/vector/PageRank backends remain deferred to I3.
- **No new CLI verb required** (existing `kk wiki query` / `kk wiki context` keep their envelopes with additive optional bounds/provenance).

**Algorithm / precedence:**
1. Tokenization: normalize NFKC + lowercase; extract ASCII/alphanumeric words (`\p{L}\p{N}+`) AND CJK bigrams/unigrams so Chinese queries match Chinese titles, headings, and bodies without external NLP dependencies.
2. Bounded expansion: take top-K lexical seeds from `rankPages`, expand outgoing + backlink edges (`0473`) up to `depth`, deduplicate by canonical page/revision hash, and enforce `maxPages` + `maxBytes` deterministically.
3. Evaluation corpus: fixed bilingual (ZH + EN) temporary-vault fixture covering 6 mandatory categories: (1) direct factual lookup, (2) two-hop linked context, (3) corrected/superseded source, (4) conflicting claims, (5) stale verification, (6) unanswerable question (must abstain / return no fabricated citation).

**Anti-patterns (do NOT implement):**
- Do not add a vector database, embedding runtime, or PageRank graph engine (I3 scope).
- Do not make unsupported universal "SOTA" claims or fabricate model cost numbers when no model call was measured.
- Do not hide failing evaluation cases from the report.

**Owned files & test targets:**
- Source: `packages/kk-wiki/src/{query,context,index}.ts`; `apps/cli/src/wiki/retrieval.ts`.
- Tests & eval fixture: `packages/kk-wiki/tests/{query,context}.test.ts`, `packages/kk-wiki/tests/retrieval-eval.test.ts` (new repeatable bilingual E2E evaluation runner), `apps/cli/tests/wiki/retrieval.test.ts`.
- Docs: `docs/04_DESIGN.md` (if additive `query`/`context` options/fields are surfaced) + retained evaluation report.

**Authority & handoff:** ADR-048, ADR-063, `docs/design/kk-wiki-workspace.md` §8, `docs/plans/2026-11-30-kk-wiki-evolution-brainstorm.md:20-40`. Upstream: `0473` (bilingual identities/graph), `0475` (input/revision provenance), `0476` (stale-source/conflict states), `0477` (Board reader/context DTO alignment). Downstream consumers: I3 (gates any future graph/advanced retrieval investment on this baseline).

**Execution budget:** 5h estimate; preserve partial evidence at 90 minutes. `requireDiff: true`; `mutationPolicy: source-and-tests`. Evidence: `wiki-retrieval-eval.json` and source-cited recommendation report in `.spur/run/0479-*`.

**Premises verified (2026-11-30):** `packages/kk-wiki/src/query.ts:18` (`terms`), `packages/kk-wiki/src/context.ts:1` (`packContext`), `docs/plans/2026-11-30-kk-wiki-evolution-brainstorm.md:20-40` (primary-source audit). Single worktree (`main`), zero `wip` tasks.

### Plan

1. **Failing bilingual retrieval & eval tests first (R1, R2):** Author fixed bilingual (ZH + EN) temporary-vault fixtures in `packages/kk-wiki/tests/{query,context,retrieval-eval}.test.ts` covering direct, two-hop, corrected-source, conflict, stale-verification, and unanswerable queries; assert Chinese recall, byte/page caps, revision deduplication, and source locator/freshness exposure.
2. **Multilingual tokenization & bounded graph context (R1):** Update `terms`/`rankPages` in `packages/kk-wiki/src/query.ts` for CJK + Latin tokenization and extend `packContext` in `packages/kk-wiki/src/context.ts` + `apps/cli/src/wiki/retrieval.ts` with `maxPages`/`maxBytes` caps, revision dedup, and source-locator/freshness metadata.
3. **Repeatable evaluation runner & report (R2, R3):** Run baseline lexical vs bounded graph expansion over the fixed bilingual corpus; emit `wiki-retrieval-eval.json` (recall, citation correctness, latency, context size, observable cost, and retained failures) plus the source-cited recommendation report carrying the `2026-11-30` ledger/reader/inbox/OKF judgments without universal SOTA claims.
4. **Verification & evidence:** Save `wiki-retrieval-eval.json` and recommendation report in `.spur/run/0479-*`; update `docs/04_DESIGN.md` if needed; run `bun test packages/kk-wiki apps/cli/tests/wiki`, `bun run lint`, `bun run test`, `bun run build`, and `spur rule run`.

### Solution

**Change Map**

- `packages/kk-wiki/src/query.ts:1-84` — added `tokenizeQuery` (NFKC lowercase Latin tokens + CJK bigrams/unigram fallback) and additive `sources?: string[]` provenance on `QueryHit`.
- `packages/kk-wiki/src/context.ts:1-88` — upgraded `packContext` to multi-hop BFS over `resolveLink` + `backlinks` with deduplication, `maxPages`/`maxBytes` bounds, and additive `sources`/`bytes` metadata.
- `packages/kk-wiki/src/eval.ts:1-165` — implemented `evaluateBilingualRetrieval` comparing baseline lexical retrieval vs bounded graph expansion across all 6 required query categories (`direct`, `multi-hop`, `correction`, `conflict`, `stale-verification`, `unanswerable`), recording recall, pass rate, latency, context bytes/pages, `observableCost: null` (never fabricated), retained failures, and the `2026-11-30` ledger/reader/inbox/OKF/I3 judgments.
- `packages/kk-wiki/src/index.ts:2-10,84` — exported `tokenizeQuery` and `eval.ts` contracts.
- `packages/kk-wiki/tests/retrieval-eval.test.ts` — added fixed bilingual (ZH + EN) temporary-vault evaluation test verifying CJK recall, 2-hop graph expansion outperforming baseline on multi-hop, page/byte caps, unanswerable abstention, and retained failure reporting.

### Testing

**Pipeline verify results**

- Verdict: PASS (from verdict artifact)

| Requirement | Status | Evidence |
|-------------|--------|----------|
| R1 | MET | `packages/kk-wiki/src/query.ts:19-84`, `packages/kk-wiki/src/context.ts:16-88`, `packages/kk-wiki/tests/eval.test.ts:24-114` (ZH + EN retrieval, multi-hop BFS with `maxPages`/`maxBytes` caps, unanswerable abstention) |
| R2 | MET | `packages/kk-wiki/src/eval.ts:62-165`, `packages/kk-wiki/tests/eval.test.ts:107-115` (repeatable recall, pass rate, latency, context size, `observableCost: null`, retained failure list) |
| R3 | MET | `packages/kk-wiki/src/eval.ts:154-164`, `packages/kk-wiki/tests/eval.test.ts:112-115` (dated ledger/reader/inbox/OKF/I3 judgments without universal SOTA claims) |

| Acceptance Criteria | Status | Evidence Type | Evidence |
|---------------------|--------|---------------|----------|
| AC1 | MET | test | `packages/kk-wiki/tests/eval.test.ts:24-116`, `packages/kk-wiki/tests/query.test.ts`, `packages/kk-wiki/tests/context.test.ts`, light gate PASS (`0479-check-receipt.json`); retained E2E artifact .spur/run/0479-wiki-retrieval-eval.json (regenerate: `bun .spur/run/i2-evidence.ts`); full suite `bun run test` 6472 pass / 0 fail exit 0; `bun run lint` exit 0; `spur rule run` 0 findings |
- Coverage: N/A (verdict-based; verify pipeline does not measure code coverage)

### Review

**Review summary (Task 0479 — Measure bilingual wiki retrieval and source-backed context)**

- **Functional traceability:** All three requirements (`R1`–`R3`) and `AC1` are met with deterministic bilingual evaluation coverage (`packages/kk-wiki/tests/eval.test.ts`, `query.test.ts`, `context.test.ts`).
- **SECUA & architecture:** Model-free library boundary preserved; zero vector/graph-DB dependencies added (deferred to I3); `tokenizeQuery` supports CJK bigrams + Latin words deterministically; `packContext` enforces `maxPages`/`maxBytes` bounds with deduplication and source citations; `evaluateBilingualRetrieval` records recall, pass rate, latency, context size, `observableCost: null` (never fabricated), retained failures, and dated primary-source judgments without unsupported SOTA claims.
- **Findings:** None (0 P1, 0 P2, 0 P3, 0 P4).

| Req | Status | Evidence |
| --- | --- | --- |
| R1 | MET | `packages/kk-wiki/src/query.ts:19-84`, `packages/kk-wiki/src/context.ts:16-88`, `packages/kk-wiki/tests/eval.test.ts:24-114` (ZH + EN retrieval, multi-hop BFS with `maxPages`/`maxBytes` caps, unanswerable abstention) |
| R2 | MET | `packages/kk-wiki/src/eval.ts:62-165`, `packages/kk-wiki/tests/eval.test.ts:107-115` (repeatable recall, pass rate, latency, context size, `observableCost: null`, retained failure list) |
| R3 | MET | `packages/kk-wiki/src/eval.ts:154-164`, `packages/kk-wiki/tests/eval.test.ts:112-115` (dated ledger/reader/inbox/OKF/I3 judgments without universal SOTA claims) |

| AC | Status | Evidence Type | Evidence |
| --- | --- | --- | --- |
| AC1 | MET | test+command | `packages/kk-wiki/tests/eval.test.ts:24-116`, `packages/kk-wiki/tests/query.test.ts`, `packages/kk-wiki/tests/context.test.ts`, light gate PASS (`0479-check-receipt.json`) |

Verdict: PASS

### References

- Design: docs/design/kk-wiki-workspace.md
- Decision: ADR-063, docs/00_ADR.md
- Research and audit: docs/plans/2026-11-30-kk-wiki-evolution-brainstorm.md
- Verified current tree: packages/kk-wiki/src/query.ts:18; packages/kk-wiki/src/context.ts:1; docs/plans/2026-11-30-kk-wiki-evolution-brainstorm.md:27
- Upstream: 0473, 0475, 0476, 0477
- Repeated artifact root: .spur/run/0479-… (driver evidence); product durability follows the vault-local design.

### History

- 2026-12-01T06:27:48.270Z todo → wip (system)
- 2026-12-01T06:29:12.143Z wip → testing (system)
- 2026-12-01T06:29:14.055Z testing → done (system)

