import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { packContext } from '../src/context';
import { evaluateBilingualRetrieval, type RetrievalEvalQuery } from '../src/eval';
import { buildVaultIndex } from '../src/graph';
import { rankPages } from '../src/query';

const dirs: string[] = [];
function vault(files: Record<string, string>): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-wiki-eval-')));
    dirs.push(dir);
    for (const [name, body] of Object.entries(files)) {
        const full = join(dir, 'content', name);
        mkdirSync(join(full, '..'), { recursive: true });
        writeFileSync(full, body);
    }
    return join(dir, 'content');
}
afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe('bilingual retrieval and evaluation harness (0479)', () => {
    it('retrieves Chinese and English pages, expands two-hop context with byte/page caps, and abstains on unanswerable queries', async () => {
        const contentDir = vault({
            'concepts/zh-graph.md':
                '---\ntitle: 知识图谱检索\ntype: concept\nsources:\n  - id: raw/url/s-zh1\n    uri: raw/url/s-zh1\nupdated_at: 2026-11-30\n---\n\n知识图谱检索依赖 [Hop Mid](./hop-mid.md) 进行证据关联。\n',
            'concepts/hop-mid.md':
                '---\ntitle: Hop Mid\ntype: concept\nsources:\n  - id: raw/url/s-mid\n    uri: raw/url/s-mid\nupdated_at: 2026-11-30\n---\n\nBridges to [Hop Leaf](./hop-leaf.md).\n',
            'concepts/hop-leaf.md':
                '---\ntitle: Hop Leaf\ntype: concept\nsources:\n  - id: raw/url/s-leaf\n    uri: raw/url/s-leaf\nupdated_at: 2026-11-30\n---\n\nFinal primary evidence.\n',
            'concepts/correction.md':
                '---\ntitle: Cache Policy\ntype: concept\nsources:\n  - id: raw/url/s-v2\n    uri: raw/url/s-v2\nupdated_at: 2026-11-30\n---\n\nSupersedes earlier TTL assumption; current TTL is 60s.\n',
            'concepts/conflict.md':
                '---\ntitle: Rate Limit Conflict\ntype: concept\nsources:\n  - id: raw/url/s-c1\n    uri: raw/url/s-c1\n  - id: raw/url/s-c2\n    uri: raw/url/s-c2\nupdated_at: 2026-11-30\n---\n\nSource C1 says 100 rpm; Source C2 says 60 rpm (unresolved conflict).\n',
            'concepts/stale.md':
                '---\ntitle: Legacy Auth\ntype: concept\nsources:\n  - id: raw/url/s-old\n    uri: raw/url/s-old\nupdated_at: 2026-01-01\n---\n\nNeeds reverification after OAuth update.\n',
        });

        const index = await buildVaultIndex(contentDir);
        // Chinese query retrieves Chinese page
        const zhHits = rankPages(index, '知识图谱 检索');
        expect(zhHits[0]?.path).toBe('concepts/zh-graph.md');

        // Bounded byte/page cap works deterministically
        const capped = packContext(index, 'concepts/zh-graph.md', { depth: 2, maxPages: 2 });
        expect(capped.pages).toEqual(['concepts/zh-graph.md', 'concepts/hop-mid.md']);

        const queries: RetrievalEvalQuery[] = [
            {
                id: 'q1-zh-direct',
                lang: 'zh',
                category: 'direct',
                query: '知识图谱',
                expectedPaths: ['concepts/zh-graph.md'],
                expectedSources: ['raw/url/s-zh1'],
            },
            {
                id: 'q2-zh-multihop',
                lang: 'zh',
                category: 'multi-hop',
                query: '知识图谱',
                expectedPaths: ['concepts/zh-graph.md', 'concepts/hop-mid.md', 'concepts/hop-leaf.md'],
                expectedSources: ['raw/url/s-zh1', 'raw/url/s-leaf'],
            },
            {
                id: 'q3-correction',
                lang: 'en',
                category: 'correction',
                query: 'Cache Policy TTL',
                expectedPaths: ['concepts/correction.md'],
                expectedSources: ['raw/url/s-v2'],
            },
            {
                id: 'q4-conflict',
                lang: 'en',
                category: 'conflict',
                query: 'Rate Limit Conflict',
                expectedPaths: ['concepts/conflict.md'],
                expectedSources: ['raw/url/s-c1', 'raw/url/s-c2'],
            },
            {
                id: 'q5-stale',
                lang: 'en',
                category: 'stale-verification',
                query: 'Legacy Auth OAuth',
                expectedPaths: ['concepts/stale.md'],
                expectedSources: ['raw/url/s-old'],
            },
            {
                id: 'q6-unanswerable',
                lang: 'en',
                category: 'unanswerable',
                query: 'quantum teleportation recipe',
                expectedPaths: [],
                expectedSources: [],
            },
        ];

        const report = evaluateBilingualRetrieval(index, queries, { depth: 2, maxPages: 6, maxBytes: 16_384 });
        expect(report.queryCount).toBe(6);
        expect(report.boundedGraph.passRate).toBe(1);
        expect(report.boundedGraph.meanSourceRecall).toBeGreaterThan(report.baseline.meanSourceRecall);
        expect(report.baseline.failures.map((f) => f.id)).toEqual(['q2-zh-multihop']);
        expect(report.boundedGraph.observableCost).toBeNull();
        expect(report.judgments.deferredInfrastructure).toContain('I3');
    });
});
