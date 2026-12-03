import type { PackedContext } from '../../src/context';
import type { EvalCategory } from '../../src/eval';
import { resolveLink, type VaultIndex, type VaultPageEntry } from '../../src/graph';
import { type QueryHit, rankPages } from '../../src/query';

export interface SeededPageRankParams {
    alpha?: number;
    maxIterations?: number;
    tolerance?: number;
    maxCandidates?: number;
}

export const DEFAULT_PPR_PARAMS: Required<SeededPageRankParams> = {
    alpha: 0.15,
    maxIterations: 20,
    tolerance: 1e-9,
    maxCandidates: 200,
};

function canonicalNeighborsOf(index: VaultIndex, page: VaultPageEntry): string[] {
    const out = new Set<string>();
    for (const link of page.links) {
        const target = resolveLink(index, link, page.path);
        if (target !== undefined && target.path !== page.path) {
            out.add(target.path);
        }
    }
    for (const backPath of index.backlinks?.get(page.path) ?? []) {
        if (backPath !== page.path && index.byPath?.has(backPath)) {
            out.add(backPath);
        }
    }
    return [...out].sort((a, b) => a.localeCompare(b));
}

function firstBodyLine(page: VaultPageEntry): string {
    for (const line of page.body.split('\n')) {
        const trimmed = line.trim();
        if (trimmed !== '' && !trimmed.startsWith('#')) {
            return trimmed.slice(0, 200);
        }
    }
    return '';
}

/**
 * Test-only seeded Personalized PageRank over a BFS-bounded candidate subgraph (<=200 pages).
 * Does not modify production retrieval or add dependencies.
 */
export function rankBySeededPageRank(
    index: VaultIndex,
    prompt: string,
    params: SeededPageRankParams = {},
): QueryHit[] {
    const alpha = params.alpha ?? DEFAULT_PPR_PARAMS.alpha;
    const maxIterations = params.maxIterations ?? DEFAULT_PPR_PARAMS.maxIterations;
    const tolerance = params.tolerance ?? DEFAULT_PPR_PARAMS.tolerance;
    const maxCandidates = params.maxCandidates ?? DEFAULT_PPR_PARAMS.maxCandidates;

    const seeds = rankPages(index, prompt, { limit: maxCandidates });
    if (seeds.length === 0) return [];

    const seedScoreSum = seeds.reduce((acc, hit) => acc + Math.max(0, hit.score), 0);
    if (seedScoreSum <= 0) return [];

    const seedByPath = new Map<string, QueryHit>();
    for (const hit of seeds) {
        seedByPath.set(hit.path, hit);
    }

    // BFS from seeds in canonical path order within each distance ring, capped at maxCandidates.
    const sortedSeedPaths = seeds.map((s) => s.path).sort((a, b) => a.localeCompare(b));
    const visited = new Set<string>();
    const candidatePaths: string[] = [];
    let frontier: string[] = [];

    for (const path of sortedSeedPaths) {
        if (candidatePaths.length >= maxCandidates) break;
        if (visited.has(path)) continue;
        visited.add(path);
        candidatePaths.push(path);
        frontier.push(path);
    }

    while (frontier.length > 0 && candidatePaths.length < maxCandidates) {
        const nextRing = new Set<string>();
        for (const path of frontier) {
            const page = index.byPath?.get(path);
            if (page === undefined) continue;
            for (const neighborPath of canonicalNeighborsOf(index, page)) {
                if (!visited.has(neighborPath)) {
                    nextRing.add(neighborPath);
                }
            }
        }
        const sortedRing = [...nextRing].sort((a, b) => a.localeCompare(b));
        frontier = [];
        for (const path of sortedRing) {
            if (candidatePaths.length >= maxCandidates) break;
            visited.add(path);
            candidatePaths.push(path);
            frontier.push(path);
        }
    }

    const n = candidatePaths.length;
    const idxByPath = new Map<string, number>();
    for (let i = 0; i < n; i += 1) {
        const p = candidatePaths[i];
        if (p !== undefined) idxByPath.set(p, i);
    }

    // Induced undirected adjacency list over the candidate set (excluding self-loops).
    const adj: number[][] = Array.from({ length: n }, () => []);
    for (let i = 0; i < n; i += 1) {
        const path = candidatePaths[i];
        if (path === undefined) continue;
        const page = index.byPath?.get(path);
        if (page === undefined) continue;
        const neighbors = new Set<number>();
        for (const neighborPath of canonicalNeighborsOf(index, page)) {
            const j = idxByPath.get(neighborPath);
            if (j !== undefined && j !== i) {
                neighbors.add(j);
            }
        }
        adj[i] = [...neighbors];
    }

    const restart = new Float64Array(n);
    for (let i = 0; i < n; i += 1) {
        const path = candidatePaths[i];
        if (path === undefined) continue;
        const hit = seedByPath.get(path);
        restart[i] = hit !== undefined ? Math.max(0, hit.score) / seedScoreSum : 0;
    }

    let curr = new Float64Array(restart);
    for (let iter = 0; iter < maxIterations; iter += 1) {
        const next = new Float64Array(n);
        let danglingMass = 0;

        for (let i = 0; i < n; i += 1) {
            const neighbors = adj[i] ?? [];
            const mass = curr[i] ?? 0;
            if (neighbors.length === 0) {
                danglingMass += mass;
                continue;
            }
            const share = ((1 - alpha) * mass) / neighbors.length;
            for (const j of neighbors) {
                next[j] = (next[j] ?? 0) + share;
            }
        }

        let delta = 0;
        for (let i = 0; i < n; i += 1) {
            const teleport = (alpha + (1 - alpha) * danglingMass) * (restart[i] ?? 0);
            next[i] = (next[i] ?? 0) + teleport;
            delta += Math.abs((next[i] ?? 0) - (curr[i] ?? 0));
        }

        curr = next;
        if (delta < tolerance) break;
    }

    const hits: QueryHit[] = [];
    for (let i = 0; i < n; i += 1) {
        const path = candidatePaths[i];
        if (path === undefined) continue;
        const page = index.byPath?.get(path);
        if (page === undefined) continue;
        const seedHit = seedByPath.get(path);
        hits.push({
            path: page.path,
            title: page.frontmatter.title,
            excerpt: seedHit?.excerpt ?? firstBodyLine(page),
            score: curr[i] ?? 0,
            ...(page.frontmatter.sources.length > 0
                ? { sources: page.frontmatter.sources.map((ref) => ref.snapshotId ?? ref.uri) }
                : {}),
        });
    }

    return hits.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
}

/**
 * Pack pre-ranked paths using the exact block format and page/byte caps of `packContext`.
 */
export function packRanked(
    index: VaultIndex,
    paths: readonly string[],
    options: { maxPages?: number; maxBytes?: number } = {},
): PackedContext {
    const maxPages = Math.max(1, options.maxPages ?? 6);
    const maxBytes = options.maxBytes ?? 16_384;

    const blocks: string[] = [];
    const keptPages: VaultPageEntry[] = [];
    let totalBytes = 0;

    for (const path of paths) {
        if (keptPages.length >= maxPages) break;
        const page = index.byPath?.get(path);
        if (page === undefined) continue;
        const block = `## ${page.path}\n\n${page.body.trim()}\n`;
        const blockBytes = Buffer.byteLength(block, 'utf8') + (blocks.length > 0 ? 1 : 0);
        if (blocks.length > 0 && totalBytes + blockBytes > maxBytes) break;
        blocks.push(block);
        keptPages.push(page);
        totalBytes += blockBytes;
    }

    if (blocks.length === 0) {
        return { markdown: '', pages: [] };
    }

    const markdown = `${blocks.join('\n').trimEnd()}\n`;
    const sources = [
        ...new Set(keptPages.flatMap((p) => p.frontmatter.sources.map((ref) => ref.snapshotId ?? ref.uri))),
    ].sort();
    return {
        markdown,
        pages: keptPages.map((p) => p.path),
        ...(sources.length > 0 ? { sources } : {}),
        bytes: Buffer.byteLength(markdown, 'utf8'),
    };
}

export interface StrategyHeldoutSummary {
    multiHopRecall: number | null;
    otherCategoryRecall: Partial<Record<Exclude<EvalCategory, 'multi-hop' | 'unanswerable'>, number | null>>;
    otherCategoryCitationCorrectness: Partial<Record<Exclude<EvalCategory, 'multi-hop' | 'unanswerable'>, number | null>>;
    citationCorrectness: number | null;
    noAnswerLeakage: number | null;
    warmP95Ms: number | null;
}

export interface RecommendationInput {
    heldoutCounts: Partial<Record<EvalCategory, number>>;
    baselineStrongest: StrategyHeldoutSummary;
    candidate: StrategyHeldoutSummary & { maxPages: number; maxBytes: number };
    baselineCaps: { maxPages: number; maxBytes: number };
    runnerError: string | null;
}

export interface RecommendationVerdict {
    decision: 'accept' | 'reject' | 'inconclusive';
    reasons: string[];
}

const ALL_CATEGORIES: EvalCategory[] = [
    'direct',
    'multi-hop',
    'correction',
    'conflict',
    'stale-verification',
    'unanswerable',
];

const OTHER_ANSWERABLE_CATEGORIES: Exclude<EvalCategory, 'multi-hop' | 'unanswerable'>[] = [
    'direct',
    'correction',
    'conflict',
    'stale-verification',
];

function isFiniteNumber(value: number | null | undefined): value is number {
    return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Frozen held-out recommendation rule (task 0481 / docs/design/kk-wiki-graph-exploration.md).
 */
export function evaluateRecommendation(input: RecommendationInput): RecommendationVerdict {
    if (input.runnerError !== null) {
        return { decision: 'inconclusive', reasons: [`runner error: ${input.runnerError}`] };
    }

    const inconclusiveReasons: string[] = [];
    for (const cat of ALL_CATEGORIES) {
        const count = input.heldoutCounts[cat] ?? 0;
        if (count < 2) {
            inconclusiveReasons.push(`held-out category ${cat} has ${count} cases (< 2 required)`);
        }
    }

    if (!isFiniteNumber(input.baselineStrongest.multiHopRecall) || !isFiniteNumber(input.candidate.multiHopRecall)) {
        inconclusiveReasons.push('missing multi-hop recall metric');
    }
    if (
        !isFiniteNumber(input.baselineStrongest.citationCorrectness) ||
        !isFiniteNumber(input.candidate.citationCorrectness)
    ) {
        inconclusiveReasons.push('missing citation correctness metric');
    }
    if (
        !isFiniteNumber(input.baselineStrongest.noAnswerLeakage) ||
        !isFiniteNumber(input.candidate.noAnswerLeakage)
    ) {
        inconclusiveReasons.push('missing no-answer leakage metric');
    }
    if (!isFiniteNumber(input.baselineStrongest.warmP95Ms) || !isFiniteNumber(input.candidate.warmP95Ms)) {
        inconclusiveReasons.push('missing warm p95 latency metric');
    }
    for (const cat of OTHER_ANSWERABLE_CATEGORIES) {
        if (
            !isFiniteNumber(input.baselineStrongest.otherCategoryCitationCorrectness[cat]) ||
            !isFiniteNumber(input.candidate.otherCategoryCitationCorrectness[cat])
        ) {
            inconclusiveReasons.push(`missing ${cat} citation correctness metric`);
        }
        if (
            !isFiniteNumber(input.baselineStrongest.otherCategoryRecall[cat]) ||
            !isFiniteNumber(input.candidate.otherCategoryRecall[cat])
        ) {
            inconclusiveReasons.push(`missing ${cat} recall metric`);
        }
    }

    if (inconclusiveReasons.length > 0) {
        return { decision: 'inconclusive', reasons: inconclusiveReasons };
    }

    const rejectReasons: string[] = [];
    const baseMh = input.baselineStrongest.multiHopRecall as number;
    const candMh = input.candidate.multiHopRecall as number;
    if (candMh < baseMh + 0.05 - 1e-12) {
        rejectReasons.push(
            `multi-hop recall ${(candMh * 100).toFixed(1)}% < strongest baseline ${(baseMh * 100).toFixed(1)}% + 5.0pp`,
        );
    }

    for (const cat of OTHER_ANSWERABLE_CATEGORIES) {
        const baseVal = input.baselineStrongest.otherCategoryRecall[cat] as number;
        const candVal = input.candidate.otherCategoryRecall[cat] as number;
        const baseCitation = input.baselineStrongest.otherCategoryCitationCorrectness[cat] as number;
        const candidateCitation = input.candidate.otherCategoryCitationCorrectness[cat] as number;
        if (candidateCitation < baseCitation - 1e-12) {
            rejectReasons.push(
                `${cat} citation correctness regression: ${(candidateCitation * 100).toFixed(1)}% < ${(baseCitation * 100).toFixed(1)}%`,
            );
        }
        if (candVal < baseVal - 1e-12) {
            rejectReasons.push(
                `${cat} recall regression: ${(candVal * 100).toFixed(1)}% < ${(baseVal * 100).toFixed(1)}%`,
            );
        }
    }

    const baseCit = input.baselineStrongest.citationCorrectness as number;
    const candCit = input.candidate.citationCorrectness as number;
    if (candCit < baseCit - 1e-12) {
        rejectReasons.push(
            `citation correctness regression: ${(candCit * 100).toFixed(1)}% < ${(baseCit * 100).toFixed(1)}%`,
        );
    }

    const baseLeak = input.baselineStrongest.noAnswerLeakage as number;
    const candLeak = input.candidate.noAnswerLeakage as number;
    if (candLeak > baseLeak + 1e-12) {
        rejectReasons.push(
            `no-answer leakage increased: ${(candLeak * 100).toFixed(1)}% > ${(baseLeak * 100).toFixed(1)}%`,
        );
    }

    if (
        input.candidate.maxPages !== input.baselineCaps.maxPages ||
        input.candidate.maxBytes !== input.baselineCaps.maxBytes
    ) {
        rejectReasons.push(
            `context cap mismatch: candidate (${input.candidate.maxPages} pages, ${input.candidate.maxBytes} B) != baseline (${input.baselineCaps.maxPages} pages, ${input.baselineCaps.maxBytes} B)`,
        );
    }

    const baseP95 = input.baselineStrongest.warmP95Ms as number;
    const candP95 = input.candidate.warmP95Ms as number;
    if (candP95 > 2 * baseP95 + 1e-12) {
        rejectReasons.push(`warm p95 latency ${candP95.toFixed(3)}ms > 2x baseline ${(2 * baseP95).toFixed(3)}ms`);
    }

    if (rejectReasons.length > 0) {
        return { decision: 'reject', reasons: rejectReasons };
    }

    return { decision: 'accept', reasons: [] };
}
