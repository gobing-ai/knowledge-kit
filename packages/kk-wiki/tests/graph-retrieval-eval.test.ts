import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { packContext } from '../src/context';
import { buildVaultIndex } from '../src/graph';
import {
    evaluateRecommendation,
    packRanked,
    type RecommendationInput,
    rankBySeededPageRank,
} from './fixtures/graph-ranking';

const tempDirs: string[] = [];

async function makeTempVault(files: Record<string, string>): Promise<string> {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-wiki-ppr-')));
    tempDirs.push(dir);
    for (const [relPath, content] of Object.entries(files)) {
        const full = join(dir, relPath);
        mkdirSync(join(full, '..'), { recursive: true });
        writeFileSync(full, content);
    }
    return dir;
}

afterEach(() => {
    while (tempDirs.length > 0) {
        const dir = tempDirs.pop();
        if (dir) rmSync(dir, { recursive: true, force: true });
    }
});

function fm(title: string, tags: string[], sources: string[]): string {
    return [
        '---',
        `title: ${title}`,
        'type: concept',
        `tags: [${tags.join(', ')}]`,
        'sources:',
        ...sources.flatMap((source) => [`  - id: "${source}"`, `    uri: "${source}"`]),
        'updated_at: 2026-12-01',
        '---',
        '',
    ].join('\n');
}

describe('rankBySeededPageRank & packRanked (task 0481)', () => {
    test('returns empty array when no lexical seeds match', async () => {
        const root = await makeTempVault({
            'alpha.md': `${fm('Alpha', ['one'], ['src:a'])}Alpha body.\n`,
        });
        const index = await buildVaultIndex(root);
        const hits = rankBySeededPageRank(index, 'completely unrelated zzzqqq');
        expect(hits).toEqual([]);
    });

    test('conserves dangling mass so PageRank scores sum to 1', async () => {
        const root = await makeTempVault({
            'a.md': `${fm('Seed Alpha', ['seed'], ['src:a'])}Seed alpha links to [Beta](./b.md).\n`,
            'b.md': `${fm('Dangling Beta', ['leaf'], ['src:b'])}Dangling node with no outgoing links.\n`,
        });
        const index = await buildVaultIndex(root);
        const hits = rankBySeededPageRank(index, 'Seed Alpha');
        expect(hits.length).toBe(2);
        const total = hits.reduce((sum, h) => sum + h.score, 0);
        expect(total).toBeCloseTo(1, 6);
    });

    test('terminates on cycles and self-links with deterministic path tie-breaking', async () => {
        const root = await makeTempVault({
            'a.md': `${fm('Cycle Root', ['cycle'], ['src:a'])}[A](./a.md) [B](./b.md) [C](./c.md)\n`,
            'b.md': `${fm('Peer Beta', ['peer'], ['src:b'])}[A](./a.md) [B](./b.md)\n`,
            'c.md': `${fm('Peer Gamma', ['peer'], ['src:c'])}[A](./a.md) [C](./c.md)\n`,
        });
        const index = await buildVaultIndex(root);
        const hits1 = rankBySeededPageRank(index, 'Cycle Root');
        const hits2 = rankBySeededPageRank(index, 'Cycle Root');
        expect(hits1).toEqual(hits2);
        expect(hits1.map((h) => h.path)).toEqual(['a.md', 'b.md', 'c.md']);
        expect(hits1.reduce((sum, h) => sum + h.score, 0)).toBeCloseTo(1, 6);
    });

    test('enforces 200-page candidate cap during BFS expansion', async () => {
        const files: Record<string, string> = {};
        const links = Array.from(
            { length: 220 },
            (_, i) => `[Leaf ${String(i).padStart(3, '0')}](./p${String(i).padStart(3, '0')}.md)`,
        ).join(' ');
        files['hub.md'] = `${fm('Mega Hub', ['hub'], ['src:hub'])}${links}\n`;
        for (let i = 0; i < 220; i += 1) {
            const id = String(i).padStart(3, '0');
            files[`p${id}.md`] = `${fm(`Leaf ${id}`, ['leaf'], [`src:${id}`])}Leaf body ${id}.\n`;
        }
        const root = await makeTempVault(files);
        const index = await buildVaultIndex(root);
        const hits = rankBySeededPageRank(index, 'Mega Hub');
        expect(hits.length).toBe(200);
        expect(hits.reduce((sum, h) => sum + h.score, 0)).toBeCloseTo(1, 6);
    });

    test('packRanked matches packContext page and byte caps on the same pages', async () => {
        const longBody = 'x'.repeat(5000);
        const root = await makeTempVault({
            'a.md': `${fm('Alpha', ['t'], ['src:a'])}${longBody}\n\n[Beta](./b.md) [Gamma](./c.md) [Delta](./d.md)\n`,
            'b.md': `${fm('Beta', ['t'], ['src:b'])}${longBody}\n`,
            'c.md': `${fm('Gamma', ['t'], ['src:c'])}${longBody}\n`,
            'd.md': `${fm('Delta', ['t'], ['src:d'])}${longBody}\n`,
        });
        const index = await buildVaultIndex(root);
        const ctx = packContext(index, 'a.md', { depth: 1, maxPages: 6, maxBytes: 16_384 });
        expect(ctx.pages.length).toBeGreaterThan(0);
        const ranked = packRanked(index, ctx.pages, { maxPages: 6, maxBytes: 16_384 });
        expect(ranked.pages).toEqual(ctx.pages);
        expect(ranked.bytes).toBe(ctx.bytes);
        expect(ranked.sources).toEqual(ctx.sources);
    });
});

describe('evaluateRecommendation (frozen held-out rule)', () => {
    const passingInput: RecommendationInput = {
        heldoutCounts: {
            direct: 2,
            'multi-hop': 2,
            correction: 2,
            conflict: 2,
            'stale-verification': 2,
            unanswerable: 2,
        },
        baselineStrongest: {
            otherCategoryCitationCorrectness: { direct: 1, correction: 1, conflict: 1, 'stale-verification': 1 },
            multiHopRecall: 0.5,
            otherCategoryRecall: {
                direct: 1.0,
                correction: 1.0,
                conflict: 0.75,
                'stale-verification': 1.0,
            },
            citationCorrectness: 0.85,
            noAnswerLeakage: 0.0,
            warmP95Ms: 1.5,
        },
        candidate: {
            otherCategoryCitationCorrectness: { direct: 1, correction: 1, conflict: 1, 'stale-verification': 1 },
            multiHopRecall: 0.8,
            otherCategoryRecall: {
                direct: 1.0,
                correction: 1.0,
                conflict: 0.75,
                'stale-verification': 1.0,
            },
            citationCorrectness: 0.9,
            noAnswerLeakage: 0.0,
            warmP95Ms: 2.5,
            maxPages: 6,
            maxBytes: 16_384,
        },
        baselineCaps: { maxPages: 6, maxBytes: 16_384 },
        runnerError: null,
    };

    test('returns accept when all held-out criteria pass', () => {
        const res = evaluateRecommendation(passingInput);
        expect(res.decision).toBe('accept');
        expect(res.reasons).toEqual([]);
    });

    test('returns reject naming each failed criterion', () => {
        const res = evaluateRecommendation({
            ...passingInput,
            candidate: {
                ...passingInput.candidate,
                multiHopRecall: 0.52, // < 0.50 + 0.05
                otherCategoryRecall: {
                    ...passingInput.candidate.otherCategoryRecall,
                    direct: 0.8, // regression
                },
                citationCorrectness: 0.7, // regression
                noAnswerLeakage: 0.5, // increased leakage
                warmP95Ms: 4.0, // > 2 * 1.5
                maxPages: 8, // cap mismatch
            },
        });
        expect(res.decision).toBe('reject');
        expect(res.reasons.some((r) => r.includes('multi-hop'))).toBe(true);
        expect(res.reasons.some((r) => r.includes('direct'))).toBe(true);
        expect(res.reasons.some((r) => r.includes('citation'))).toBe(true);
        expect(res.reasons.some((r) => r.includes('leakage'))).toBe(true);
        expect(res.reasons.some((r) => r.includes('p95'))).toBe(true);
        expect(res.reasons.some((r) => r.includes('cap'))).toBe(true);
    });

    test('rejects category citation regression even when aggregate citation improves', () => {
        const input = structuredClone(passingInput);
        input.candidate.otherCategoryCitationCorrectness.conflict = 0.5;
        const result = evaluateRecommendation(input);
        expect(result.decision).toBe('reject');
        expect(result.reasons.some((reason) => reason.includes('conflict citation'))).toBe(true);
    });

    test('returns inconclusive when a held-out category has <2 cases or metric is missing', () => {
        const thin = evaluateRecommendation({
            ...passingInput,
            heldoutCounts: { ...passingInput.heldoutCounts, conflict: 1 },
        });
        expect(thin.decision).toBe('inconclusive');

        const missingMetric = evaluateRecommendation({
            ...passingInput,
            candidate: { ...passingInput.candidate, citationCorrectness: null },
        });
        expect(missingMetric.decision).toBe('inconclusive');
        const missingCategory = structuredClone(passingInput);
        missingCategory.candidate.otherCategoryCitationCorrectness.conflict = null;
        expect(evaluateRecommendation(missingCategory).decision).toBe('inconclusive');
    });

    test('E2E: spawns standalone runner into temp dir and emits valid JSON and Markdown artifacts', async () => {
        const outDir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-wiki-e2e-out-')));
        tempDirs.push(outDir);
        const runnerPath = join(import.meta.dir, 'fixtures', 'graph-retrieval-eval-runner.ts');
        const proc = Bun.spawnSync(['bun', runnerPath, '--out', outDir], {
            stdout: 'pipe',
            stderr: 'pipe',
        });
        expect(proc.exitCode).toBe(0);

        const jsonRaw = await Bun.file(join(outDir, 'wiki-graph-retrieval-comparison.json')).text();
        const mdRaw = await Bun.file(join(outDir, 'interpretation.md')).text();
        const parsed = JSON.parse(jsonRaw);

        expect(parsed.task).toBe('0481');
        expect(parsed.corpusSize).toBeGreaterThanOrEqual(40);
        expect(parsed.hashes.fixtureModuleSha256).toMatch(/^[a-f0-9]{64}$/);
        expect(parsed.hashes.corpusSha256).toMatch(/^[a-f0-9]{64}$/);
        expect(parsed.splits.dev.queryCount).toBeGreaterThanOrEqual(18);
        expect(parsed.splits.heldout.queryCount).toBeGreaterThanOrEqual(12);
        expect(['accept', 'reject', 'inconclusive']).toContain(parsed.verdict.decision);
        expect(parsed.splits.heldout.strategies['seeded-ppr'].observableCost).toBeNull();
        expect(mdRaw).toContain('Replay Command');
        expect(mdRaw).toContain('Held-Out Comparison');
    });
});
