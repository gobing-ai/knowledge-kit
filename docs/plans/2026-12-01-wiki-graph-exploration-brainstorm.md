---
kind: plan
tags: [brainstorm, wiki, I3, retrieval]
needs_design: true
run_id: 021f9b99-8b50-4017-a974-f9e7d74e94bc
created_at: 2026-12-01
status: proposed
---

# I3: useful graph navigation and measured retrieval

## Overview

Keep this follow-up to two cohesive vertical slices: a bounded read-only graph explorer in the I2
wiki reader, and a replayable advanced-retrieval experiment. I2 task 0479 already owns the bilingual
baseline; do not recreate it. Existing source code remains I1 today. I2's new reader, path resolver,
revision metadata and evaluation are planned upstream dependencies, not shipped prerequisites.

## Evidence

Current tree: packages/kk-wiki/src/graph.ts:87 extracts wikilinks; query.ts:18 uses ASCII terms;
context.ts:16 packs immediate neighbors (its depth option currently toggles neighbors rather than
implementing multi-hop traversal). I2 tasks 0473, 0477 and 0479 own those prerequisite improvements.
apps/board/src/shared/api.ts:108 is the existing browser API boundary.
No wiki module exists yet under apps/board/src; graph exploration extends the planned I2 reader.

Primary references rechecked 2026-12-01:
- [GraphRAG-Bench](https://arxiv.org/abs/2506.05690): evaluates task-dependent benefits and failures
  of graph retrieval. Inference for KK: compare against its own baseline with held-out cases.
- [HippoRAG 2](https://arxiv.org/abs/2502.14802): combines Personalized PageRank, passage integration
  and LLM-assisted retrieval. KK's experiment borrows only bounded seeded ranking; it is not an
  implementation of HippoRAG and inherits none of the paper's numerical performance claims.
- [Microsoft DRIFT](https://raw.githubusercontent.com/microsoft/graphrag/main/docs/query/drift_search.md):
  combines local/global context and iterative reasoning. Its model/community-summary machinery
  adds costs outside this model-free increment.

## Approaches

1. **Graph-only UI:** useful navigation, but does not answer the feature's retrieval question.
2. **Bounded explorer plus offline comparison — recommended:** reuse the I2 graph, reader and
   evaluation; keep candidate ranking in an E2E experiment until evidence supports adoption.
3. **Graph server, embeddings and community summaries:** potential future research, but new
   infrastructure and model spend are unjustified by current measurements.

## Design Summary

Two tasks, each independently demonstrable and ordered after explicit I2 tasks:
- A read-only neighborhood endpoint and native Board explorer over canonical page identities.
  Directed links mean references, not inferred facts. Root selection, recenter and page opening
  work by mouse and keyboard, with an equivalent adjacency list.
- A fixed-budget personalized PageRank comparison against 0479's lexical and bounded-expansion
  results. Freeze corpus, query split, parameters, budgets and adoption thresholds before held-out
  evaluation. Report acceptance or rejection honestly; production ranking defaults remain unchanged.

No new dependencies, graph database, provider calls, model extraction, automatic page edits,
global graph canvas or new production ranking mode. These are boundaries of this evaluation,
not deferred implementation promises. An adoption recommendation may motivate a later request.

## Decisions and evidence owed

Graph traversal: 50 nodes, 200 edges, depth 0–2; deterministic selection and explicit truncation.
These are product budget choices, not measured scalability claims. Existing whole-vault index load
is accounted for separately from bounded traversal.

Experiment: at least 30 fixed bilingual questions (five in each of six I2 categories), with
development and held-out partitions retaining both languages. Use seeded lexical relevance,
restart 0.15, at most 20 iterations over at most 200 candidate pages; preserve dangling mass and
deterministic tie breaks. Record full candidate failures, citation grounding, no-answer leakage,
p95 latency, index time and context bytes. Promotion recommendation needs held-out multi-hop
evidence recall improvement >= 5 percentage points, no direct/correction/conflict/no-answer or
citation regression, same context cap and warm-query p95 <= 2x baseline. Missing measurements,
too few cases or threshold failures yield inconclusive/reject. Report small-sample limitations.
No benchmark result is being claimed during planning.

## Self-review

PASS: explicit upstream dependencies, two bounded capabilities, reproducible evidence contracts,
no placeholders or hidden new infrastructure. needs_design=true for API/DTO and Board boundaries.
Operator --auto selects the recommended approach. Planning ends at handoff.
