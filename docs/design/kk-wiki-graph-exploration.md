---
kind: design
tags: [I3, wiki, graph, retrieval]
status: accepted-design
version: 1.0.0
created_at: 2026-12-01
updated_at: 2026-12-01
derived_from: [00_ADR, 01_PRD, 03_ARCHITECTURE]
---

# I3: bounded wiki graph exploration and measured retrieval

> **File status (2026-12-23).** Paths named below that are not in the tree:
> - deleted in `5d8328ad4`: `apps/board/src/daily-voice/index.tsx`, `apps/board/src/wiki/graph.tsx`, `apps/board/tests/wiki-graph-navigation.e2e.test.ts`.

## Decision and prerequisites

Two vertical slices: a read-only neighborhood explorer in the I2 wiki reader, and an offline seeded
graph-ranking comparison. Extends ADR-048/063 without a new package, store, provider, transport or
authorization boundary; no new ADR is warranted. Graph-only UI misses evaluation; a full GraphRAG
service adds infrastructure before evidence. Production retrieval defaults remain unchanged.

I2 tasks 0473 (canonical multilingual graph), 0477 (reader/API containment) and 0479 (bilingual
retrieval baseline/evaluator) are done (merged cf14a6c4). The contracts below were re-pointed at
the shipped code on 2026-12-01 (tasks 0480/0481 Refine corrections). Known upstream gap: the wiki
reader/actions handlers in `apps/cli/src/board/wiki*.ts` were initially unmounted.
The current `apps/cli/src/board/reader.ts` mounts reader, actions and computations via `wikiFor`;
that upstream gap is closed. The graph browser fixture still isolates the reader from the host shell.

## Explorer contract (planned)

Library: buildGraphNeighborhood(index, rootPath, { depth?: number }), exported by kk-wiki.
Default depth 1, allowed 0–2. Hard caps 50 nodes and 200 unique directed edges. Response:
{ root, depth, nodes, edges, truncated: { nodes, edges }, diagnostics }. Nodes carry canonical
{ path, title, distance }; revision stays on the page route. Edges are {from,to} canonical selected
paths. Frozen types: task 0480 Design.
A link means reference, not an inferred fact. Missing targets are diagnostics, not verified nodes.

Resolve via 0473's resolver, traverse outgoing links and backlinks breadth-first with canonical
path ordering within each distance. Preserve root, deduplicate nodes/edges, terminate cycles,
redirects and self-links; select induced directed edges in sorted path order. Report depth/node/
edge truncation. Depth zero returns root. Index building can still scan the whole vault; report
index time separately and do not claim end-to-end bounded indexing cost.

Read endpoint relative to existing module API, beside the shipped page route:
GET /api/wiki/vaults/<vaultId>/graph?path=<canonicalPath>&depth=<0|1|2>.
Reuse 0477's configured-vault IDs, resolveSafeVaultPath containment and typed errors: 400
wiki.path.invalid / wiki.graph.depth, 403 wiki.path.forbidden, 404 wiki.vault.unknown /
wiki.page.not_found, 405 wiki.method, 422 wiki.page.invalid. The reader has no incomplete-operation
guard or 503; none is added here.
No arbitrary filesystem root, shell, network request, raw-source body fetch or vault write.

Extend createWikiBoardReader (apps/cli/src/board/wiki.ts) and the wiki module
(apps/board/src/wiki/, which fetches via its own moduleApiRoot(), not BoardClient/contracts). Reuse host UI primitives as in
apps/board/src/daily-voice/index.tsx:1; add no module registration/server/dependency.
Use native React/SVG with stable layered/radial positions at this cap. Root and selection use more
than color. Node actions open the existing canonical reader or recenter, preserving gateway/vault
prefixes. Provide equivalent keyboard-accessible HTML adjacency list, visible focus, accessible
names and deterministic navigation; SVG must not trap focus. No motion is needed.

Handle loading, empty neighborhood, missing root, incomplete/unavailable index and truncation.
Render hostile titles as inert text; Chinese/English labels remain usable. Browser E2E checks
pointer/keyboard navigation parity, limits, errors and before/after canonical vault hashes.
Evidence: screenshots plus wiki-graph-navigation.json and fixture API transcript.

**Delivered (2026-12-01, task 0480):** `packages/kk-wiki/src/neighborhood.ts`
(`buildGraphNeighborhood`, caps 50/200, deduped `unresolved` diagnostics, per-ref clamping noted
below); the route above in `apps/cli/src/board/wiki.ts`; `apps/board/src/wiki/graph.tsx` wired into
the reader's `<article>`; evidence at `apps/board/tests/artifacts/wiki-graph-navigation/`
(`graph-navigation.png`, `evidence.json`). The browser E2E drives the REAL reader handler and the
REAL component (`apps/board/tests/wiki-graph-navigation.e2e.test.ts`); the
Spur Board shell is the only part of the stack the fixture substitutes. Two deviations from the text
above, both deliberate: nodes carry `{path,title,distance}` only (no per-node revision read), and the
SVG is `aria-hidden` with no focusable child, so the adjacency list is the only keyboard surface.

## Offline retrieval experiment (planned)

Reuse 0479's evaluator (evaluateBilingualRetrieval) unchanged, its RetrievalEvalQuery type and baseline
code. 0479 left no fixture file or baseline artifact (6 inline queries in tests/eval.test.ts), so this
experiment authors a new fixture and regenerates baseline measurements on it. Do not replace
the evaluator or modify baseline behavior to favor a candidate. Extend fixtures only if needed for
at least 30 questions: five per direct/multi-hop/correction/conflict/stale-verification/unanswerable (shipped names)
category, covering Chinese and English. Freeze development and held-out partitions with both
languages; record exact query/corpus/code hashes and split counts before held-out execution.
Small samples remain a limitation, not a universal quality claim.

Candidate lives in a new E2E fixture helper under packages/kk-wiki/tests/fixtures, not a production
API. Seed on nonnegative normalized lexical scores; explore at most 200 canonical candidate pages.
Personalized PageRank restart 0.15, at most 20 iterations, path-stable ties; redistribute dangling
mass to restart distribution. No seeds yields empty results. Keep source locator/revision and
stale/conflict flags and the same final page/byte context caps as baseline. References are not
evidence that a claim is true. This borrows a ranking idea, not the complete HippoRAG technique.

Compare lexical, I2 bounded expansion and candidate on identical corpus/context budgets. Use
5 warmups and 20 alternating measured repetitions per question on the same environment. Separate
index build time from warm-query p95; record environment and context sizes. No provider/model
calls; model cost is null/not measured rather than fabricated.

Emit wiki-graph-retrieval-comparison.json and a Markdown interpretation: per-query/category recall,
citation correctness, no-answer leakage, correction/conflict/staleness failures, context bytes/
pages, p95, parameters, fixture/revision hashes and every failure. Citation correctness checks
actual source/revision locators, not just returned page presence. Retain replay command and outputs
from a standalone Bun runner over temporary vaults.

Closed recommendation rule (engineering budget): held-out multi-hop evidence recall must improve
>=5 percentage points over the strongest baseline, with no other category recall/citation
regression, no no-answer leakage increase, identical context cap and warm-query p95 <=2x baseline.
Show denominators and sample limitations. Any failed metric means reject; missing measurements,
upstream evidence or sufficient cases means inconclusive, never accept. Verdict logic can use
injected measurements in tests; actual comparison artifacts must contain measured results.
An unmet upstream dependency or broken runner is an actionable failure, not a completed evaluation.
Inconclusive is a valid outcome only after an actual comparison has run and retained its measurements
and limitations. Honest measured rejection also completes the experiment. Production mode/flag/promotion is outside
this feature and requires a subsequent evidence-backed scope decision.

## Ownership, verification and rollout

Explorer: one 8h vertical task, consuming 0473/0477; package graph helper, CLI adapter, Board view/
client/contracts, E2E browser fixtures and surface docs. Experiment: one 8h task, consuming
0473/0479; existing evaluator extensions, test-only ranker/runner, artifacts and design evidence.
No dependency between I3 tasks; both depend on explicit I2 WBS edges. Each writes failure cases
and E2E checks before implementation. No workflow/config/dependency/toolchain changes.
Canonical vaults stay read-only; no deployment or publishing.

Final implementation owes lint/typecheck, tests, build, rule gates and repeatable artifacts.
Planning has no runtime verification PASS. Existing baseline failures remain separately reported.

## Sources and remaining uncertainty

[Research and alternatives](../plans/2026-12-01-wiki-graph-exploration-brainstorm.md) cites primary
GraphRAG-Bench, HippoRAG 2 and Microsoft DRIFT evidence rechecked 2026-12-01. These motivate an
experiment, not promised KK gains. I2 is implemented and mounted; I3 browser and timing results are
retained at the artifact paths below and in the explorer's delivered notes.

## Task 0481 measured comparison summary (2026-12-01)

- **Artifact:** `packages/kk-wiki/tests/artifacts/wiki-graph-retrieval/wiki-graph-retrieval-comparison.json` and `interpretation.md`.
- **Replay:** `bun packages/kk-wiki/tests/fixtures/graph-retrieval-eval-runner.ts --out packages/kk-wiki/tests/artifacts/wiki-graph-retrieval`.
- **Outcome:** **REJECT** on the frozen 12-query held-out split (46-page bilingual vault, 30 queries total):
  - `seeded-ppr` did not improve held-out `multi-hop` recall over the strongest baseline (`100.0%` vs `100.0%`, below the required `+5.0pp` threshold).
  - `seeded-ppr` regressed citation correctness (`42.9%` vs `66.7%` for `bounded-graph-context`, because PPR packs up to 6 neighbor pages).
  - Re-verification measures warm p95 separately on each replay; the current timings and latency threshold outcome are in the comparison artifact.
  - `observableCost` is `null` (zero provider/model calls); production retrieval defaults remain unchanged.

**Re-verification fixes (2026-12-01):** root-only neighborhoods now display unresolved-reference
diagnostics. The frozen recommendation rule now rejects citation regressions within each other
answerable category, even when aggregate precision improves; missing category measurements yield
inconclusive. Regression checks failed before these fixes and passed afterward. Fixture queries,
partitions and ranking parameters are unchanged; the retained comparison was replayed with the
corrected decision rule and still rejects the candidate.
