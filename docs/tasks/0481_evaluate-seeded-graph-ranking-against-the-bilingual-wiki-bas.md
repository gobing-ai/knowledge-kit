---
schema_version: 1
name: Evaluate seeded graph ranking against the bilingual wiki baseline
status: todo
template: feature-impl
created_at: 2026-12-01T16:40:20.035Z
updated_at: "2026-12-01T16:40:51.867Z"
feature_id: I3
priority: P2
tags:
  - wiki
  - retrieval
  - I3
estimate_hours: 8

dependencies: ["0473", "0479"]
---

## 0481. Evaluate seeded graph ranking against the bilingual wiki baseline

### Background

Implements R2 — Compare graph retrieval against a frozen bilingual baseline and retain rejection evidence. Current-tree premises: packages/kk-wiki/src/query.ts:18 has lexical tokenization; packages/kk-wiki/src/context.ts:16 packs immediate neighbors; docs/tasks/0479_measure-bilingual-wiki-retrieval-and-source-backed-context.md:72 owns the planned bilingual evaluator. I2 0473/0479 are prerequisites; their behavior is not already implemented. This cohesive task measures one bounded candidate and its recommendation, without a production ranking rollout (E8 D1 L2 C1 R1).

### Requirements

- [ ] R1. Reuse the I2 evaluator with a hashed bilingual development/held-out fixture and compare lexical, bounded expansion and seeded PageRank under identical context caps.
- [ ] R2. Retain per-query/category recall, citation correctness, no-answer leakage, latency/context measurements, parameters and all regressions in replayable JSON/report artifacts.
- [ ] R3. Apply the frozen accept/reject/inconclusive rule without altering production retrieval, adding dependencies or spending provider tokens.

### Acceptance Criteria

- [ ] AC1 — Compare graph retrieval against a frozen bilingual baseline and retain rejection evidence

```gherkin
Scenario: AC1 — Compare graph retrieval against a frozen bilingual baseline and retain rejection evidence (req: R1; R2; R3)
Given I2 task 0479 baseline evidence and a frozen bilingual development and held-out fixture
When the baseline and a bounded seeded graph-ranking candidate run with equal context budgets
Then a replayable artifact records per-query evidence recall, citation correctness, no-answer leakage, latency and context size
And the artifact records candidate parameters, fixture and revision hashes and every regression
And failed thresholds or missing measurements produce reject or inconclusive instead of a fabricated improvement
And production retrieval defaults, dependencies and provider spending remain unchanged
```

Evidence: wiki-graph-retrieval-comparison.json, source-grounded interpretation and standalone replay command.

### Q&A

<!-- CLOSED decisions from refinement: what was chosen and why, what was deferred and on what
     condition. Not a parking lot for open questions — an unanswered question here means the task
     is not ready to hand off. Keep empty if none. -->

#### Q&A entry — 2026-12-01T16:40:51.861Z

- Closed: extend I2's canonical graph/reader/evaluator; upstream task completion is a hard implementation dependency, not a claimed current capability.
- Closed: use native React/SVG and existing host components; no new runtime, dependency, provider calls, workflow/config changes or production ranking strategy.
- Closed: deterministic graph caps and frozen held-out recommendation rule are defined in docs/design/kk-wiki-graph-exploration.md.
- Closed: E2E failure cases precede code; retain replay artifacts; missing prerequisites or broken runners fail execution rather than masquerading as evaluation.
- No unresolved product choice remains; recheck upstream shipped interfaces immediately before implementing.

### Design

WHAT/WHY: Add a test-only seeded graph-ranking helper to 0479's E2E evaluator to decide if advanced graph retrieval warrants later production scope.
WHERE: packages/kk-wiki/tests/fixtures/graph-retrieval-eval-runner.ts (planned standalone runner), test-only ranking helper and 0479 evaluator/fixtures; package evaluation tests and research output. No production query/context/index exports or CLI options change.
Prerequisites: 0473 canonical graph and 0479 baseline/evaluator; no dependency on I3 explorer. Reuse actual upstream fixture schema rather than duplicate it.
Frozen experiment: >=30 questions, >=5 each direct/two-hop/correction/conflict/stale-verification/no-answer, both languages; freeze development and held-out partitions with both languages and record split/corpus/query/code hashes before held-out run. Development-only tuning; retain small-sample caveats.
Candidate: nonnegative normalized lexical seeds; no seeds -> empty result; at most200 candidate pages; PageRank restart0.15, <=20iterations; redistribute dangling mass to restart, stable canonical-path ties. Preserve source/revision locators and advisory flags; equal final page/byte caps.
Measurement: compare lexical, I2 bounded expansion and candidate;5warmups plus20alternating measured repetitions per question, same environment; record index time separately from warm p95, bytes/pages, evidence recall, citation correctness and no-answer leakage. Citation check resolves actual source/revision evidence. No LLM/provider calls; model cost=null/not measured.
Frozen recommendation: >=5percentage-point held-out two-hop recall gain over strongest baseline; no other category recall/citation regression or no-answer leakage increase; same context cap; warm p95<=2x baseline. Any failed metric ->reject; missing/insufficient metrics or upstream evidence ->inconclusive, neveraccept. Negative results are a valid deliverable; production adoption is not in this scope.
Closed decisions: one test-only candidate, no embedding/graph-server dependency, no production strategy flag. Verdict tests can inject measured-input fixtures; real comparison must contain actual results and everyfailure. Outputs wiki-graph-retrieval-comparison.json plus interpretation, replay command and environment details.
Authority: ADR-048/063 and docs/design/kk-wiki-graph-exploration.md. No new dependency/runtime, workflow/config policy change, provider spending, deployment, production ranking default or canonical vault write. I2 interfaces are future dependency contracts; recheck their shipped names and revise this spec if incompatible. Budget: 8h estimate, preserve partial evidence after 90 minutes; requireDiff=true. Write failing E2E behavior cases before implementation; do not fill Solution/Testing/Review during planning.
An unmet upstream dependency or broken runner blocks/fails execution; it is not successful evaluation. An inconclusive completion still requires an actual completed comparison with retained measurements and limitations.

### Plan

1. Check 0473/0479 outcomes; freeze and hash fixture/splits/parameters/budgets; write failing E2E/math/verdict checks for empty seeds, dangling mass, cycles, deterministic ties, budget saturation, source locators, reject and missing-metric inconclusive.
2. Extend the existing evaluator with the bounded test-only candidate and equal-cap comparisons; keep production ranking and baseline implementation intact.
3. Run the standalone Bun replay against temporary vaults with real timings; retain per-query/category measurements, failures, hashes, denominators and an honest recommendation.
4. Check canonical bytes and dependency manifest unchanged; attach JSON/report, run focused checks and required lint/tests/build/rules. Do not promote a runtime strategy or claim universal quality.

### Solution

<!-- Filled during implementation: file:line change map and concise rationale. -->

### Testing

<!-- Filled during verification: commands run, outcomes, coverage claim or N/A. -->

### Review

<!-- Filled during review: P1-P4 findings, residual risk, and final disposition. -->

### References

<!-- Links to the parent feature, design docs, related tasks, or external references. -->

### History
