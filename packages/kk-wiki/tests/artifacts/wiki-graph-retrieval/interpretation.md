# Wiki Seeded Graph Ranking Comparison (Task 0481)

- **Evaluated at:** 2026-12-01T18:44:09.332Z
- **Git HEAD:** `a03b3a17c75e1dcd898e73c616236d4204cd888b`
- **Corpus size:** 46 pages (index build: 6.89 ms)
- **Verdict:** **REJECT**

## Replay Command

```bash
bun packages/kk-wiki/tests/fixtures/graph-retrieval-eval-runner.ts --out packages/kk-wiki/tests/artifacts/wiki-graph-retrieval
```

## Held-Out Comparison

| Strategy | Multi-hop Recall | Direct | Correction | Conflict | Stale | Citation Correctness | No-Answer Leakage | Warm p95 (ms) | Mean Bytes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| baseline-lexical | 0.0% | 100.0% | 100.0% | 100.0% | 100.0% | 50.0% (10/20) | 0.0% | 0.040 | 92 |
| bounded-graph-context | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 66.7% (12/18) | 0.0% | 0.043 | 121 |
| seeded-ppr (candidate) | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 42.9% (12/28) | 0.0% | 0.083 | 192 |

## Verdict Details

- multi-hop recall 100.0% < strongest baseline 100.0% + 5.0pp
- citation correctness regression: 42.9% < 66.7%
- warm p95 latency 0.083ms > 2x baseline 0.079ms

## Caveats and Asymmetries

- **Sample size:** 30 synthetic bilingual queries (18 dev, 12 held-out; 2 held-out per category). Results measure this controlled fixture only and do not support universal SOTA claims.
- **Lexical context asymmetry:** `baseline-lexical` packs top-3 200-char excerpts, whereas `bounded-graph-context` and `seeded-ppr` pack up to 6 full page bodies / 16 KiB (`packContext` / `packRanked`).
- **Cost:** `observableCost` is `null` across all strategies (zero provider/model calls).

