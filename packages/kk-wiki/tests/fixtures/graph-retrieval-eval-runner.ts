import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packContext } from '../../src/context';
import { type EvalCategory, evaluateBilingualRetrieval } from '../../src/eval';
import { buildVaultIndex, type VaultIndex } from '../../src/graph';
import { rankPages } from '../../src/query';
import {
    DEFAULT_PPR_PARAMS,
    evaluateRecommendation,
    packRanked,
    type RecommendationInput,
    type RecommendationVerdict,
    rankBySeededPageRank,
    type StrategyHeldoutSummary,
} from './graph-ranking';
import {
    type FixtureQuery,
    type FixtureSplit,
    GRAPH_RETRIEVAL_QUERIES,
    GRAPH_RETRIEVAL_VAULT_FILES,
} from './graph-retrieval-fixture';

export type StrategyName = 'baseline-lexical' | 'bounded-graph-context' | 'seeded-ppr';

export interface QueryComparisonCase {
    id: string;
    split: FixtureSplit;
    lang: 'en' | 'zh';
    category: EvalCategory;
    retrievedPaths: string[];
    retrievedSources: string[];
    sourceRecall: number;
    citationCorrectness: number | null;
    citationNumerator: number;
    citationDenominator: number;
    passed: boolean;
    contextBytes: number;
    contextPages: number;
    warmP95Ms: number;
    observableCost: null;
}

export interface CategorySummary {
    count: number;
    meanSourceRecall: number;
    passRate: number;
    citationCorrectness: number | null;
    citationNumerator: number;
    citationDenominator: number;
    noAnswerLeakage: number | null;
    warmP95Ms: number;
    meanContextBytes: number;
    meanContextPages: number;
}

export interface StrategySplitReport {
    strategy: StrategyName;
    split: FixtureSplit;
    queryCount: number;
    meanSourceRecall: number;
    passRate: number;
    citationCorrectness: number | null;
    citationNumerator: number;
    citationDenominator: number;
    noAnswerLeakage: number;
    warmP95Ms: number;
    meanContextBytes: number;
    meanContextPages: number;
    observableCost: null;
    byCategory: Record<EvalCategory, CategorySummary>;
    cases: QueryComparisonCase[];
    failures: QueryComparisonCase[];
}

export interface RegressionItem {
    id: string;
    category: EvalCategory;
    lang: 'en' | 'zh';
    candidateRecall: number;
    strongestBaselineRecall: number;
    candidateCitation: number | null;
    strongestBaselineCitation: number | null;
    reason: string;
}

export interface ComparisonArtifact {
    evaluatedAt: string;
    task: '0481';
    environment: {
        bunVersion: string;
        platform: string;
        arch: string;
        gitHead: string;
    };
    hashes: {
        fixtureModuleSha256: string;
        devSplitSha256: string;
        heldoutSplitSha256: string;
        corpusSha256: string;
        rankingModuleSha256: string;
    };
    parameters: {
        baselineLexical: { seedLimit: number; excerptChars: number; note: string };
        boundedGraphContext: { depth: number; maxPages: number; maxBytes: number; seedLimit: number };
        seededPageRank: typeof DEFAULT_PPR_PARAMS & { maxPages: number; maxBytes: number };
        timing: { warmups: number; measuredRepetitions: number; alternatingOrder: boolean };
    };
    corpusSize: number;
    indexBuildTimeMs: number;
    splits: Record<
        FixtureSplit,
        {
            queryCount: number;
            strategies: Record<StrategyName, StrategySplitReport>;
        }
    >;
    regressions: RegressionItem[];
    verdict: RecommendationVerdict;
}

const ALL_CATEGORIES: EvalCategory[] = [
    'direct',
    'multi-hop',
    'correction',
    'conflict',
    'stale-verification',
    'unanswerable',
];

function sha256Text(text: string): string {
    return createHash('sha256').update(text, 'utf8').digest('hex');
}

function p95(values: readonly number[]): number {
    if (values.length === 0) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const idx = Math.min(sorted.length - 1, Math.ceil(0.95 * sorted.length) - 1);
    return sorted[idx] ?? 0;
}

function runStrategyOnce(
    index: VaultIndex,
    query: string,
    strategy: StrategyName,
): { paths: string[]; sources: string[]; bytes: number } {
    if (strategy === 'baseline-lexical') {
        const hits = rankPages(index, query, { limit: 3 });
        const paths = hits.map((h) => h.path);
        const sources = [...new Set(hits.flatMap((h) => h.sources ?? []))].sort();
        const bytes = hits.reduce((acc, h) => acc + Buffer.byteLength(h.excerpt, 'utf8'), 0);
        return { paths, sources, bytes };
    }
    if (strategy === 'bounded-graph-context') {
        const hits = rankPages(index, query, { limit: 3 });
        const seed = hits[0];
        if (seed === undefined) return { paths: [], sources: [], bytes: 0 };
        const packed = packContext(index, seed.path, { depth: 2, maxPages: 6, maxBytes: 16_384 });
        return { paths: packed.pages, sources: packed.sources ?? [], bytes: packed.bytes ?? 0 };
    }
    const hits = rankBySeededPageRank(index, query, DEFAULT_PPR_PARAMS);
    if (hits.length === 0) return { paths: [], sources: [], bytes: 0 };
    const packed = packRanked(
        index,
        hits.map((h) => h.path),
        { maxPages: 6, maxBytes: 16_384 },
    );
    return { paths: packed.pages, sources: packed.sources ?? [], bytes: packed.bytes ?? 0 };
}

function scoreComparisonCase(
    q: FixtureQuery,
    paths: string[],
    sources: string[],
    bytes: number,
    warmP95Ms: number,
    evaluatorRecall?: number,
    evaluatorPassed?: boolean,
): QueryComparisonCase {
    if (q.category === 'unanswerable') {
        const abstained = paths.length === 0;
        return {
            id: q.id,
            split: q.split,
            lang: q.lang,
            category: q.category,
            retrievedPaths: paths,
            retrievedSources: sources,
            sourceRecall: evaluatorRecall ?? (abstained ? 1 : 0),
            citationCorrectness: null,
            citationNumerator: 0,
            citationDenominator: 0,
            passed: evaluatorPassed ?? abstained,
            contextBytes: bytes,
            contextPages: paths.length,
            warmP95Ms,
            observableCost: null,
        };
    }

    const expectedSet = new Set(q.expectedSources);
    const retrievedSet = new Set(sources);
    const recallHits = q.expectedSources.filter((s) => retrievedSet.has(s)).length;
    const recall = evaluatorRecall ?? (q.expectedSources.length === 0 ? 1 : recallHits / q.expectedSources.length);
    const citationNumerator = sources.filter((s) => expectedSet.has(s)).length;
    const citationDenominator = sources.length;
    const citationCorrectness = citationDenominator === 0 ? null : citationNumerator / citationDenominator;

    return {
        id: q.id,
        split: q.split,
        lang: q.lang,
        category: q.category,
        retrievedPaths: paths,
        retrievedSources: sources,
        sourceRecall: recall,
        citationCorrectness,
        citationNumerator,
        citationDenominator,
        passed: evaluatorPassed ?? recall === 1,
        contextBytes: bytes,
        contextPages: paths.length,
        warmP95Ms,
        observableCost: null,
    };
}

function summarizeCategory(cat: EvalCategory, cases: QueryComparisonCase[]): CategorySummary {
    const n = cases.length || 1;
    const citNum = cases.reduce((acc, c) => acc + c.citationNumerator, 0);
    const citDen = cases.reduce((acc, c) => acc + c.citationDenominator, 0);
    const leak =
        cat === 'unanswerable'
            ? cases.filter((c) => c.retrievedPaths.length > 0).length / n
            : null;
    return {
        count: cases.length,
        meanSourceRecall: cases.reduce((acc, c) => acc + c.sourceRecall, 0) / n,
        passRate: cases.filter((c) => c.passed).length / n,
        citationCorrectness: cat === 'unanswerable' || citDen === 0 ? null : citNum / citDen,
        citationNumerator: citNum,
        citationDenominator: citDen,
        noAnswerLeakage: leak,
        warmP95Ms: p95(cases.map((c) => c.warmP95Ms)),
        meanContextBytes: cases.reduce((acc, c) => acc + c.contextBytes, 0) / n,
        meanContextPages: cases.reduce((acc, c) => acc + c.contextPages, 0) / n,
    };
}

function evaluateSplit(
    index: VaultIndex,
    split: FixtureSplit,
    queries: readonly FixtureQuery[],
    warmups = 5,
    repetitions = 20,
): Record<StrategyName, StrategySplitReport> {
    // Run the unchanged I2 evaluator for the two shipped strategies.
    const evalReport = evaluateBilingualRetrieval(index, queries, {
        depth: 2,
        maxPages: 6,
        maxBytes: 16_384,
        seedLimit: 3,
    });

    const evalById: Record<'baseline-lexical' | 'bounded-graph-context', Map<string, { recall: number; passed: boolean }>> = {
        'baseline-lexical': new Map(evalReport.baseline.cases.map((c) => [c.id, { recall: c.sourceRecall, passed: c.passed }])),
        'bounded-graph-context': new Map(
            evalReport.boundedGraph.cases.map((c) => [c.id, { recall: c.sourceRecall, passed: c.passed }]),
        ),
    };

    const strategies: StrategyName[] = ['baseline-lexical', 'bounded-graph-context', 'seeded-ppr'];
    const samples: Record<StrategyName, Map<string, number[]>> = {
        'baseline-lexical': new Map(),
        'bounded-graph-context': new Map(),
        'seeded-ppr': new Map(),
    };

    for (const q of queries) {
        const sMap = samples;
        for (const st of strategies) {
            sMap[st].set(q.id, []);
        }
        for (let w = 0; w < warmups; w += 1) {
            for (const st of strategies) {
                runStrategyOnce(index, q.query, st);
            }
        }
        for (let r = 0; r < repetitions; r += 1) {
            const offset = r % strategies.length;
            for (let k = 0; k < strategies.length; k += 1) {
                const st = strategies[(offset + k) % strategies.length] as StrategyName;
                const t0 = performance.now();
                runStrategyOnce(index, q.query, st);
                const t1 = performance.now();
                sMap[st].get(q.id)?.push(t1 - t0);
            }
        }
    }

    const reports = {} as Record<StrategyName, StrategySplitReport>;
    for (const st of strategies) {
        const cases: QueryComparisonCase[] = queries.map((q) => {
            const out = runStrategyOnce(index, q.query, st);
            const warmTimes = samples[st].get(q.id) ?? [];
            const evalInfo = st === 'seeded-ppr' ? undefined : evalById[st].get(q.id);
            return scoreComparisonCase(
                q,
                out.paths,
                out.sources,
                out.bytes,
                p95(warmTimes),
                evalInfo?.recall,
                evalInfo?.passed,
            );
        });

        const byCategory = {} as Record<EvalCategory, CategorySummary>;
        for (const cat of ALL_CATEGORIES) {
            byCategory[cat] = summarizeCategory(
                cat,
                cases.filter((c) => c.category === cat),
            );
        }

        const answerable = cases.filter((c) => c.category !== 'unanswerable');
        const unanswerable = cases.filter((c) => c.category === 'unanswerable');
        const citNum = answerable.reduce((acc, c) => acc + c.citationNumerator, 0);
        const citDen = answerable.reduce((acc, c) => acc + c.citationDenominator, 0);
        const n = cases.length || 1;
        const allWarmTimes = queries.flatMap((q) => samples[st].get(q.id) ?? []);

        reports[st] = {
            strategy: st,
            split,
            queryCount: cases.length,
            meanSourceRecall: cases.reduce((acc, c) => acc + c.sourceRecall, 0) / n,
            passRate: cases.filter((c) => c.passed).length / n,
            citationCorrectness: citDen === 0 ? null : citNum / citDen,
            citationNumerator: citNum,
            citationDenominator: citDen,
            noAnswerLeakage:
                unanswerable.length === 0
                    ? 0
                    : unanswerable.filter((c) => c.retrievedPaths.length > 0).length / unanswerable.length,
            warmP95Ms: p95(allWarmTimes),
            meanContextBytes: cases.reduce((acc, c) => acc + c.contextBytes, 0) / n,
            meanContextPages: cases.reduce((acc, c) => acc + c.contextPages, 0) / n,
            observableCost: null,
            byCategory,
            cases,
            failures: cases.filter((c) => !c.passed),
        };
    }

    return reports;
}

function buildStrongestBaseline(
    lexical: StrategySplitReport,
    bounded: StrategySplitReport,
): StrategyHeldoutSummary {
    const citLex = lexical.citationCorrectness ?? 0;
    const citBnd = bounded.citationCorrectness ?? 0;
    return {
        multiHopRecall: Math.max(lexical.byCategory['multi-hop'].meanSourceRecall, bounded.byCategory['multi-hop'].meanSourceRecall),
        otherCategoryRecall: {
            direct: Math.max(lexical.byCategory.direct.meanSourceRecall, bounded.byCategory.direct.meanSourceRecall),
            correction: Math.max(
                lexical.byCategory.correction.meanSourceRecall,
                bounded.byCategory.correction.meanSourceRecall,
            ),
            conflict: Math.max(lexical.byCategory.conflict.meanSourceRecall, bounded.byCategory.conflict.meanSourceRecall),
            'stale-verification': Math.max(
                lexical.byCategory['stale-verification'].meanSourceRecall,
                bounded.byCategory['stale-verification'].meanSourceRecall,
            ),
        },
        citationCorrectness: Math.max(citLex, citBnd),
        otherCategoryCitationCorrectness: Object.fromEntries(
            (['direct', 'correction', 'conflict', 'stale-verification'] as const).map((category) => [
                category,
                lexical.byCategory[category].citationCorrectness === null ||
                bounded.byCategory[category].citationCorrectness === null
                    ? null
                    : Math.max(
                          lexical.byCategory[category].citationCorrectness,
                          bounded.byCategory[category].citationCorrectness,
                      ),
            ]),
        ),
        noAnswerLeakage: Math.min(lexical.noAnswerLeakage, bounded.noAnswerLeakage),
        warmP95Ms: Math.min(lexical.warmP95Ms, bounded.warmP95Ms),
    };
}

function formatInterpretation(artifact: ComparisonArtifact): string {
    const held = artifact.splits.heldout.strategies;
    const lex = held['baseline-lexical'];
    const bnd = held['bounded-graph-context'];
    const ppr = held['seeded-ppr'];

    const pct = (v: number | null): string => (v === null ? 'N/A' : `${(v * 100).toFixed(1)}%`);

    const lines = [
        '# Wiki Seeded Graph Ranking Comparison (Task 0481)',
        '',
        `- **Evaluated at:** ${artifact.evaluatedAt}`,
        `- **Git HEAD:** \`${artifact.environment.gitHead}\``,
        `- **Corpus size:** ${artifact.corpusSize} pages (index build: ${artifact.indexBuildTimeMs.toFixed(2)} ms)`,
        `- **Verdict:** **${artifact.verdict.decision.toUpperCase()}**`,
        '',
        '## Replay Command',
        '',
        '```bash',
        'bun packages/kk-wiki/tests/fixtures/graph-retrieval-eval-runner.ts --out packages/kk-wiki/tests/artifacts/wiki-graph-retrieval',
        '```',
        '',
        '## Held-Out Comparison',
        '',
        '| Strategy | Multi-hop Recall | Direct | Correction | Conflict | Stale | Citation Correctness | No-Answer Leakage | Warm p95 (ms) | Mean Bytes |',
        '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
        `| baseline-lexical | ${pct(lex.byCategory['multi-hop'].meanSourceRecall)} | ${pct(lex.byCategory.direct.meanSourceRecall)} | ${pct(lex.byCategory.correction.meanSourceRecall)} | ${pct(lex.byCategory.conflict.meanSourceRecall)} | ${pct(lex.byCategory['stale-verification'].meanSourceRecall)} | ${pct(lex.citationCorrectness)} (${lex.citationNumerator}/${lex.citationDenominator}) | ${pct(lex.noAnswerLeakage)} | ${lex.warmP95Ms.toFixed(3)} | ${lex.meanContextBytes.toFixed(0)} |`,
        `| bounded-graph-context | ${pct(bnd.byCategory['multi-hop'].meanSourceRecall)} | ${pct(bnd.byCategory.direct.meanSourceRecall)} | ${pct(bnd.byCategory.correction.meanSourceRecall)} | ${pct(bnd.byCategory.conflict.meanSourceRecall)} | ${pct(bnd.byCategory['stale-verification'].meanSourceRecall)} | ${pct(bnd.citationCorrectness)} (${bnd.citationNumerator}/${bnd.citationDenominator}) | ${pct(bnd.noAnswerLeakage)} | ${bnd.warmP95Ms.toFixed(3)} | ${bnd.meanContextBytes.toFixed(0)} |`,
        `| seeded-ppr (candidate) | ${pct(ppr.byCategory['multi-hop'].meanSourceRecall)} | ${pct(ppr.byCategory.direct.meanSourceRecall)} | ${pct(ppr.byCategory.correction.meanSourceRecall)} | ${pct(ppr.byCategory.conflict.meanSourceRecall)} | ${pct(ppr.byCategory['stale-verification'].meanSourceRecall)} | ${pct(ppr.citationCorrectness)} (${ppr.citationNumerator}/${ppr.citationDenominator}) | ${pct(ppr.noAnswerLeakage)} | ${ppr.warmP95Ms.toFixed(3)} | ${ppr.meanContextBytes.toFixed(0)} |`,
        '',
        '## Verdict Details',
        '',
        ...(artifact.verdict.reasons.length === 0
            ? ['- All frozen held-out acceptance criteria passed.']
            : artifact.verdict.reasons.map((r) => `- ${r}`)),
        '',
        '## Caveats and Asymmetries',
        '',
        '- **Sample size:** 30 synthetic bilingual queries (18 dev, 12 held-out; 2 held-out per category). Results measure this controlled fixture only and do not support universal SOTA claims.',
        '- **Lexical context asymmetry:** `baseline-lexical` packs top-3 200-char excerpts, whereas `bounded-graph-context` and `seeded-ppr` pack up to 6 full page bodies / 16 KiB (`packContext` / `packRanked`).',
        '- **Cost:** `observableCost` is `null` across all strategies (zero provider/model calls).',
        '',
    ];
    return lines.join('\n');
}

export async function runComparison(outDir: string): Promise<ComparisonArtifact> {
    const dir = dirname(fileURLToPath(import.meta.url));
    const fixtureSource = readFileSync(join(dir, 'graph-retrieval-fixture.ts'), 'utf8');
    const rankingSource = readFileSync(join(dir, 'graph-ranking.ts'), 'utf8');

    const devQueries = GRAPH_RETRIEVAL_QUERIES.filter((q) => q.split === 'dev');
    const heldoutQueries = GRAPH_RETRIEVAL_QUERIES.filter((q) => q.split === 'heldout');

    const sortedPaths = Object.keys(GRAPH_RETRIEVAL_VAULT_FILES).sort((a, b) => a.localeCompare(b));
    const corpusText = sortedPaths.map((p) => `${p}\n${GRAPH_RETRIEVAL_VAULT_FILES[p] ?? ''}`).join('\n');

    const gitProc = Bun.spawnSync(['git', 'rev-parse', 'HEAD'], { stdout: 'pipe', stderr: 'pipe' });
    const gitHead = gitProc.exitCode === 0 ? new TextDecoder().decode(gitProc.stdout).trim() : 'unknown';

    const tempVault = realpathSync(mkdtempSync(join(tmpdir(), 'kk-wiki-eval-run-')));
    try {
        for (const [relPath, content] of Object.entries(GRAPH_RETRIEVAL_VAULT_FILES)) {
            const full = join(tempVault, relPath);
            mkdirSync(dirname(full), { recursive: true });
            writeFileSync(full, content);
        }

        const idxStart = performance.now();
        const index = await buildVaultIndex(tempVault);
        const idxEnd = performance.now();

        const devReports = evaluateSplit(index, 'dev', devQueries);
        const heldoutReports = evaluateSplit(index, 'heldout', heldoutQueries);

        const heldoutCounts: Partial<Record<EvalCategory, number>> = {};
        for (const cat of ALL_CATEGORIES) {
            heldoutCounts[cat] = heldoutQueries.filter((q) => q.category === cat).length;
        }

        const lex = heldoutReports['baseline-lexical'];
        const bnd = heldoutReports['bounded-graph-context'];
        const ppr = heldoutReports['seeded-ppr'];

        const strongestBaseline = buildStrongestBaseline(lex, bnd);
        const recInput: RecommendationInput = {
            heldoutCounts,
            baselineStrongest: strongestBaseline,
            candidate: {
                multiHopRecall: ppr.byCategory['multi-hop'].meanSourceRecall,
                otherCategoryCitationCorrectness: Object.fromEntries(
                    (['direct', 'correction', 'conflict', 'stale-verification'] as const).map((category) => [
                        category, ppr.byCategory[category].citationCorrectness,
                    ]),
                ),
                otherCategoryRecall: {
                    direct: ppr.byCategory.direct.meanSourceRecall,
                    correction: ppr.byCategory.correction.meanSourceRecall,
                    conflict: ppr.byCategory.conflict.meanSourceRecall,
                    'stale-verification': ppr.byCategory['stale-verification'].meanSourceRecall,
                },
                citationCorrectness: ppr.citationCorrectness,
                noAnswerLeakage: ppr.noAnswerLeakage,
                warmP95Ms: ppr.warmP95Ms,
                maxPages: 6,
                maxBytes: 16_384,
            },
            baselineCaps: { maxPages: 6, maxBytes: 16_384 },
            runnerError: null,
        };
        const verdict = evaluateRecommendation(recInput);

        const regressions: RegressionItem[] = [];
        for (let i = 0; i < heldoutQueries.length; i += 1) {
            const q = heldoutQueries[i];
            const cLex = lex.cases[i];
            const cBnd = bnd.cases[i];
            const cPpr = ppr.cases[i];
            if (!q || !cLex || !cBnd || !cPpr) continue;
            const bestRecall = Math.max(cLex.sourceRecall, cBnd.sourceRecall);
            const bestCit = Math.max(cLex.citationCorrectness ?? 0, cBnd.citationCorrectness ?? 0);
            if (cPpr.sourceRecall < bestRecall) {
                regressions.push({
                    id: q.id,
                    category: q.category,
                    lang: q.lang,
                    candidateRecall: cPpr.sourceRecall,
                    strongestBaselineRecall: bestRecall,
                    candidateCitation: cPpr.citationCorrectness,
                    strongestBaselineCitation: bestCit,
                    reason: 'source recall regression vs strongest baseline',
                });
            } else if (
                q.category !== 'unanswerable' &&
                (cPpr.citationCorrectness ?? 0) < bestCit
            ) {
                regressions.push({
                    id: q.id,
                    category: q.category,
                    lang: q.lang,
                    candidateRecall: cPpr.sourceRecall,
                    strongestBaselineRecall: bestRecall,
                    candidateCitation: cPpr.citationCorrectness,
                    strongestBaselineCitation: bestCit,
                    reason: 'citation correctness regression vs strongest baseline',
                });
            }
        }

        const artifact: ComparisonArtifact = {
            evaluatedAt: new Date().toISOString(),
            task: '0481',
            environment: {
                bunVersion: Bun.version,
                platform: process.platform,
                arch: process.arch,
                gitHead,
            },
            hashes: {
                fixtureModuleSha256: sha256Text(fixtureSource),
                devSplitSha256: sha256Text(JSON.stringify(devQueries)),
                heldoutSplitSha256: sha256Text(JSON.stringify(heldoutQueries)),
                corpusSha256: sha256Text(corpusText),
                rankingModuleSha256: sha256Text(rankingSource),
            },
            parameters: {
                baselineLexical: {
                    seedLimit: 3,
                    excerptChars: 200,
                    note: 'Asymmetry preserved from I2 evaluator: excerpts only vs 6 full pages / 16 KiB.',
                },
                boundedGraphContext: { depth: 2, maxPages: 6, maxBytes: 16_384, seedLimit: 3 },
                seededPageRank: { ...DEFAULT_PPR_PARAMS, maxPages: 6, maxBytes: 16_384 },
                timing: { warmups: 5, measuredRepetitions: 20, alternatingOrder: true },
            },
            corpusSize: index.pages.length,
            indexBuildTimeMs: idxEnd - idxStart,
            splits: {
                dev: { queryCount: devQueries.length, strategies: devReports },
                heldout: { queryCount: heldoutQueries.length, strategies: heldoutReports },
            },
            regressions,
            verdict,
        };

        mkdirSync(outDir, { recursive: true });
        writeFileSync(join(outDir, 'wiki-graph-retrieval-comparison.json'), `${JSON.stringify(artifact, null, 2)}\n`);
        writeFileSync(join(outDir, 'interpretation.md'), `${formatInterpretation(artifact)}\n`);
        return artifact;
    } finally {
        rmSync(tempVault, { recursive: true, force: true });
    }
}

if (import.meta.main) {
    const idx = process.argv.indexOf('--out');
    const outDir = idx >= 0 ? process.argv[idx + 1] : undefined;
    if (!outDir) {
        console.error('Usage: bun graph-retrieval-eval-runner.ts --out <dir>');
        process.exit(2);
    }
    try {
        const artifact = await runComparison(outDir);
        console.log(
            JSON.stringify({
                outDir,
                verdict: artifact.verdict,
                corpusSize: artifact.corpusSize,
                heldoutQueries: artifact.splits.heldout.queryCount,
            }),
        );
    } catch (error) {
        console.error(error instanceof Error ? error.message : String(error));
        process.exit(1);
    }
}
