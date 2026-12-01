import { packContext } from './context';
import type { VaultIndex } from './graph';
import { rankPages } from './query';

/**
 * Repeatable bilingual retrieval evaluation harness (feature I2 / task 0479 / ADR-063).
 *
 * Compares baseline lexical retrieval against bounded lexical-seed + graph-context expansion
 * across direct, multi-hop, correction, conflict, stale-verification, and unanswerable queries.
 * Records recall, citation correctness, latency, context size, observable cost (`null` when no
 * model call is measured), and retained failure examples without unsupported SOTA claims.
 */

export type EvalCategory = 'direct' | 'multi-hop' | 'correction' | 'conflict' | 'stale-verification' | 'unanswerable';

/** One bilingual retrieval evaluation query with expected paths and source locators. */
export interface RetrievalEvalQuery {
    id: string;
    lang: 'en' | 'zh';
    category: EvalCategory;
    query: string;
    expectedSources: string[];
    expectedPaths: string[];
}

/** Per-query evaluation result for a single retrieval strategy. */
export interface EvalCaseResult {
    id: string;
    lang: 'en' | 'zh';
    category: EvalCategory;
    retrievedPaths: string[];
    retrievedSources: string[];
    sourceRecall: number;
    passed: boolean;
    latencyMs: number;
    contextBytes: number;
    contextPages: number;
}

/** Aggregated metrics and retained failure cases for a retrieval strategy. */
export interface EvalStrategySummary {
    strategy: 'baseline-lexical' | 'bounded-graph-context';
    meanSourceRecall: number;
    passRate: number;
    meanLatencyMs: number;
    meanContextBytes: number;
    meanContextPages: number;
    observableCost: number | null;
    cases: EvalCaseResult[];
    failures: EvalCaseResult[];
}

/** Full bilingual retrieval evaluation report comparing baseline lexical and bounded graph expansion. */
export interface RetrievalEvalReport {
    evaluatedAt: string;
    corpusSize: number;
    queryCount: number;
    baseline: EvalStrategySummary;
    boundedGraph: EvalStrategySummary;
    judgments: {
        ledger: string;
        reader: string;
        inbox: string;
        okf: string;
        deferredInfrastructure: string;
    };
}

function scoreCase(
    q: RetrievalEvalQuery,
    retrievedPaths: string[],
    retrievedSources: string[],
    latencyMs: number,
    contextBytes: number,
): EvalCaseResult {
    if (q.category === 'unanswerable') {
        const abstained = retrievedPaths.length === 0;
        return {
            id: q.id,
            lang: q.lang,
            category: q.category,
            retrievedPaths,
            retrievedSources,
            sourceRecall: abstained ? 1 : 0,
            passed: abstained,
            latencyMs,
            contextBytes,
            contextPages: retrievedPaths.length,
        };
    }
    const sourceSet = new Set(retrievedSources);
    const hits = q.expectedSources.filter((s) => sourceSet.has(s)).length;
    const recall = q.expectedSources.length === 0 ? 1 : hits / q.expectedSources.length;
    return {
        id: q.id,
        lang: q.lang,
        category: q.category,
        retrievedPaths,
        retrievedSources,
        sourceRecall: recall,
        passed: recall === 1,
        latencyMs,
        contextBytes,
        contextPages: retrievedPaths.length,
    };
}

function summarize(strategy: EvalStrategySummary['strategy'], cases: EvalCaseResult[]): EvalStrategySummary {
    const n = cases.length || 1;
    return {
        strategy,
        meanSourceRecall: cases.reduce((acc, c) => acc + c.sourceRecall, 0) / n,
        passRate: cases.filter((c) => c.passed).length / n,
        meanLatencyMs: cases.reduce((acc, c) => acc + c.latencyMs, 0) / n,
        meanContextBytes: cases.reduce((acc, c) => acc + c.contextBytes, 0) / n,
        meanContextPages: cases.reduce((acc, c) => acc + c.contextPages, 0) / n,
        observableCost: null,
        cases,
        failures: cases.filter((c) => !c.passed),
    };
}

/** Run repeatable bilingual evaluation comparing baseline lexical retrieval vs bounded graph context. */
export function evaluateBilingualRetrieval(
    index: VaultIndex,
    queries: readonly RetrievalEvalQuery[],
    options: { depth?: number; maxPages?: number; maxBytes?: number; seedLimit?: number } = {},
): RetrievalEvalReport {
    const depth = options.depth ?? 2;
    const maxPages = options.maxPages ?? 6;
    const maxBytes = options.maxBytes ?? 16_384;
    const seedLimit = options.seedLimit ?? 3;

    const baselineCases: EvalCaseResult[] = [];
    const graphCases: EvalCaseResult[] = [];

    for (const q of queries) {
        const t0 = performance.now();
        const hits = rankPages(index, q.query, { limit: seedLimit });
        const t1 = performance.now();
        const basePaths = hits.map((h) => h.path);
        const baseSources = [...new Set(hits.flatMap((h) => h.sources ?? []))].sort();
        const baseBytes = hits.reduce((acc, h) => acc + Buffer.byteLength(h.excerpt, 'utf8'), 0);
        baselineCases.push(scoreCase(q, basePaths, baseSources, t1 - t0, baseBytes));

        const g0 = performance.now();
        const seed = hits[0];
        if (seed === undefined) {
            graphCases.push(scoreCase(q, [], [], performance.now() - g0, 0));
            continue;
        }
        const packed = packContext(index, seed.path, { depth, maxPages, maxBytes });
        const g1 = performance.now();
        graphCases.push(scoreCase(q, packed.pages, packed.sources ?? [], g1 - g0, packed.bytes ?? 0));
    }

    return {
        evaluatedAt: new Date().toISOString(),
        corpusSize: index.pages.length,
        queryCount: queries.length,
        baseline: summarize('baseline-lexical', baselineCases),
        boundedGraph: summarize('bounded-graph-context', graphCases),
        judgments: {
            ledger: 'Vault-local .kk/wiki/events.jsonl preserves portability without duplicating source ownership in kk-store.',
            reader: 'Native kk-wiki Board reader exposes outline, backlinks, sources, and advisory trust without a new server.',
            inbox: 'Board inbox launches reviewed digestion asynchronously with SSRF, size, and same-origin gating.',
            okf: 'Explicit import-okf/export-okf adapters preserve unknown types and inert computations without forced migration.',
            deferredInfrastructure:
                'Graph DB, graph canvas, vector embeddings, and PageRank remain deferred to I3 pending measured quality/cost gain over this bilingual baseline.',
        },
    };
}
