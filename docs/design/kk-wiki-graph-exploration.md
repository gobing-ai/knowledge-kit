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

## Decision and prerequisites

Two vertical slices: a read-only neighborhood explorer in the I2 wiki reader, and an offline seeded
graph-ranking comparison. Extends ADR-048/063 without a new package, store, provider, transport or
authorization boundary; no new ADR is warranted. Graph-only UI misses evaluation; a full GraphRAG
service adds infrastructure before evidence. Production retrieval defaults remain unchanged.

I2 tasks 0473 (canonical multilingual graph), 0477 (reader/API containment) and 0479 (bilingual
retrieval baseline/evaluator) are planned prerequisites. Current graph.ts/query.ts/context.ts still
contain I1 mechanics. Recheck upstream contracts before implementation; conflicting upstream
outcomes require a spec revision, not an invented adapter.

## Explorer contract (planned)

Library: buildGraphNeighborhood(index, rootPath, { depth?: number }), exported by kk-wiki.
Default depth 1, allowed 0–2. Hard caps 50 nodes and 200 unique directed edges. Response:
{ root, nodes, edges, truncated, diagnostics }. Nodes carry canonical path/title and the revision
and advisory fields already exposed by I2; edges are {from,to} canonical selected paths.
A link means reference, not an inferred fact. Missing targets are diagnostics, not verified nodes.

Resolve via 0473's resolver, traverse outgoing links and backlinks breadth-first with canonical
path ordering within each distance. Preserve root, deduplicate nodes/edges, terminate cycles,
redirects and self-links; select induced directed edges in sorted path order. Report depth/node/
edge truncation. Depth zero returns root. Index building can still scan the whole vault; report
index time separately and do not claim end-to-end bounded indexing cost.

Read endpoint relative to existing module API:
GET /api/wiki/graph?vault=<configuredId>&page=<canonicalPath>&depth=<0|1|2>.
Reuse 0477's configured-vault IDs, path/symlink containment, incomplete-operation guard and typed
errors: invalid parameters 400, missing root 404, incomplete apply 409, unavailable vault 503.
No arbitrary filesystem root, shell, network request, raw-source body fetch or vault write.

Extend the I2 reader's CLI adapter, apps/board/src/shared/api.ts, contracts and planned wiki module.
Follow 0477's actual internal file split at implementation. Reuse host UI primitives as in
apps/board/src/daily-voice/index.tsx:1; add no module registration/server/dependency.
Use native React/SVG with stable layered/radial positions at this cap. Root and selection use more
than color. Node actions open the existing canonical reader or recenter, preserving gateway/vault
prefixes. Provide equivalent keyboard-accessible HTML adjacency list, visible focus, accessible
names and deterministic navigation; SVG must not trap focus. No motion is needed.

Handle loading, empty neighborhood, missing root, incomplete/unavailable index and truncation.
Render hostile titles as inert text; Chinese/English labels remain usable. Browser E2E checks
pointer/keyboard navigation parity, limits, errors and before/after canonical vault hashes.
Evidence: screenshots plus wiki-graph-navigation.json and fixture API transcript.

## Offline retrieval experiment (planned)

Reuse 0479's evaluator, fixture format, baseline code and source/revision identities. Do not replace
the evaluator or modify baseline behavior to favor a candidate. Extend fixtures only if needed for
at least 30 questions: five per direct/two-hop/correction/conflict/stale-verification/no-answer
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

Closed recommendation rule (engineering budget): held-out two-hop evidence recall must improve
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
experiment, not promised KK gains. I2 is not yet implemented; no I3 timings/browser results exist.
