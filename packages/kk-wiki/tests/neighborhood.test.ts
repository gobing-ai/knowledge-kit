import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildVaultIndex } from '../src/graph';
import {
    buildGraphNeighborhood,
    GRAPH_NEIGHBORHOOD_MAX_EDGES,
    GRAPH_NEIGHBORHOOD_MAX_NODES,
} from '../src/neighborhood';

/**
 * 0480 R1 — bounded, deterministic wiki neighborhoods.
 *
 * Failure list this suite is written against (before the implementation):
 * 1. A cycle (A→B→A) recurses forever instead of terminating on `seen`.
 * 2. A self-link counts as a neighbor.
 * 3. A redirect chain or an alias resolves twice, producing duplicate nodes.
 * 4. Two pages with the same title collide (identity must be the canonical path).
 * 5. Truncation is silent: >50 nodes or >200 edges must be reported, not dropped.
 * 6. Unresolved links vanish instead of being reported as diagnostics.
 * 7. Depth 0 returns neighbors; depth outside 0–2 is silently accepted.
 * 8. Node/edge order depends on filesystem iteration, so two builds differ.
 * 9. A root that is not in the index returns a half-built neighborhood instead of `undefined`.
 */

const dirs: string[] = [];
function vault(files: Record<string, string>): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-wiki-nb-')));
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

const page = (title: string, body: string) =>
    `---\ntitle: ${title}\ntype: concept\nupdated_at: 2026-11-10\n---\n\n${body}\n`;

describe('buildGraphNeighborhood', () => {
    it('returns the root alone at depth 0', async () => {
        const index = await buildVaultIndex(
            vault({
                'concepts/retrieval.md': page('Retrieval', 'links to [Chunking](./chunking.md)'),
                'concepts/chunking.md': page('Chunking', 'split documents'),
            }),
        );
        const neighborhood = buildGraphNeighborhood(index, 'concepts/retrieval.md', { depth: 0 });
        expect(neighborhood?.root).toBe('concepts/retrieval.md');
        expect(neighborhood?.depth).toBe(0);
        expect(neighborhood?.nodes).toEqual([{ path: 'concepts/retrieval.md', title: 'Retrieval', distance: 0 }]);
        expect(neighborhood?.edges).toEqual([]);
        expect(neighborhood?.truncated).toEqual({ nodes: false, edges: false });
        expect(neighborhood?.diagnostics).toEqual([]);
    });

    it('walks outgoing links and backlinks together at depth 1, with directed edges', async () => {
        const index = await buildVaultIndex(
            vault({
                'concepts/retrieval.md': page('Retrieval', 'cites [Chunking](./chunking.md)'),
                'concepts/chunking.md': page('Chunking', 'split documents'),
                'concepts/embedding.md': page('Embedding', 'see [Retrieval](./retrieval.md)'),
            }),
        );
        const neighborhood = buildGraphNeighborhood(index, 'concepts/retrieval.md');
        expect(neighborhood?.depth).toBe(1);
        expect(neighborhood?.nodes.map((node) => [node.path, node.distance])).toEqual([
            ['concepts/retrieval.md', 0],
            ['concepts/chunking.md', 1],
            ['concepts/embedding.md', 1],
        ]);
        // Directed: the root points at chunking, embedding points at the root.
        expect(neighborhood?.edges).toEqual([
            { from: 'concepts/embedding.md', to: 'concepts/retrieval.md' },
            { from: 'concepts/retrieval.md', to: 'concepts/chunking.md' },
        ]);
    });

    it('terminates on cycles and never counts a self-link as a neighbor', async () => {
        const index = await buildVaultIndex(
            vault({
                'a.md': page('A', 'see [B](./b.md) and [A](./a.md)'),
                'b.md': page('B', 'back to [A](./a.md)'),
            }),
        );
        const neighborhood = buildGraphNeighborhood(index, 'a.md', { depth: 2 });
        expect(neighborhood?.nodes.map((node) => node.path)).toEqual(['a.md', 'b.md']);
        expect(neighborhood?.edges).toEqual([
            { from: 'a.md', to: 'b.md' },
            { from: 'b.md', to: 'a.md' },
        ]);
    });

    it('resolves aliases and redirects to one canonical node', async () => {
        const index = await buildVaultIndex(
            vault({
                'root.md': page('Root', 'links [Old name](old-name) and [Chunking Title](./concepts/chunking.md)'),
                'concepts/chunking.md': page('Chunking Title', 'split'),
                'concepts/old.md':
                    '---\ntitle: Old\ntype: concept\nupdated_at: 2026-11-10\naliases:\n  - old-name\nredirect_to: concepts/chunking.md\n---\n\nmoved\n',
            }),
        );
        const neighborhood = buildGraphNeighborhood(index, 'root.md');
        const paths = neighborhood?.nodes.map((node) => node.path) ?? [];
        expect(paths).toEqual(['root.md', 'concepts/chunking.md']);
        // Alias and path links converge on one node and one deduped edge.
        expect(neighborhood?.edges).toEqual([{ from: 'root.md', to: 'concepts/chunking.md' }]);
    });

    it('reports unresolved links as sorted, deduped diagnostics', async () => {
        const index = await buildVaultIndex(
            vault({
                'a.md': page(
                    'A',
                    'dangling [Nowhere](./nowhere.md) and [Nowhere](./nowhere.md) and [Missing](./missing.md)',
                ),
            }),
        );
        const neighborhood = buildGraphNeighborhood(index, 'a.md');
        expect(neighborhood?.diagnostics).toEqual([
            { from: 'a.md', target: './missing.md', line: expect.any(Number), code: 'unresolved' },
            { from: 'a.md', target: './nowhere.md', line: expect.any(Number), code: 'unresolved' },
        ]);
    });

    it('truncates nodes at the cap and says so', async () => {
        const files: Record<string, string> = {
            'root.md': page(
                'Root',
                Array.from({ length: GRAPH_NEIGHBORHOOD_MAX_NODES + 5 }, (_, i) => `[N${i}](./n${i}.md)`).join(' '),
            ),
        };
        for (let i = 0; i < GRAPH_NEIGHBORHOOD_MAX_NODES + 5; i += 1) files[`n${i}.md`] = page(`N${i}`, 'leaf');
        const index = await buildVaultIndex(vault(files));
        const neighborhood = buildGraphNeighborhood(index, 'root.md');
        expect(neighborhood?.nodes).toHaveLength(GRAPH_NEIGHBORHOOD_MAX_NODES);
        expect(neighborhood?.truncated.nodes).toBe(true);
    });

    it('truncates edges at the cap and says so', async () => {
        // Dense but inside the node cap: 40 leaves each linking to six others, plus the hub — enough
        // edges to exceed the 200 cap while the node count stays under 50.
        const count = 40;
        const links = 6;
        const files: Record<string, string> = {};
        for (let i = 0; i < count; i += 1) {
            const targets = Array.from(
                { length: links },
                (_, k) => `[Leaf ${(i + k + 1) % count}](./leaf${(i + k + 1) % count}.md)`,
            ).join(' ');
            files[`leaf${i}.md`] = page(`Leaf ${i}`, targets);
        }
        files['root.md'] = page(
            'Root',
            Array.from({ length: count }, (_, j) => `[Leaf ${j}](./leaf${j}.md)`).join(' '),
        );
        const index = await buildVaultIndex(vault(files));
        const neighborhood = buildGraphNeighborhood(index, 'root.md', { depth: 2 });
        expect(neighborhood?.nodes.length).toBeLessThanOrEqual(GRAPH_NEIGHBORHOOD_MAX_NODES);
        expect(neighborhood?.edges.length).toBe(GRAPH_NEIGHBORHOOD_MAX_EDGES);
        expect(neighborhood?.truncated.edges).toBe(true);
    });

    it('is deterministic across two independent builds of the same vault', async () => {
        const files = {
            'root.md': page('Root', '[B](./b.md) [A](./a.md) [C](./c.md)'),
            'a.md': page('A', '[C](./c.md)'),
            'b.md': page('B', '[C](./c.md) [A](./a.md)'),
            'c.md': page('C', 'leaf'),
        };
        const contentDir = vault(files);
        const first = buildGraphNeighborhood(await buildVaultIndex(contentDir), 'root.md', { depth: 2 });
        const second = buildGraphNeighborhood(await buildVaultIndex(contentDir), 'root.md', { depth: 2 });
        expect(second).toEqual(first);
    });

    it('returns undefined for a root that is not in the index', async () => {
        const index = await buildVaultIndex(vault({ 'a.md': page('A', 'leaf') }));
        expect(buildGraphNeighborhood(index, 'missing.md')).toBeUndefined();
    });

    it('keeps CJK titles as canonical text and sorts each ring by path', async () => {
        const index = await buildVaultIndex(
            vault({
                'root.md': page('根', '[乙](./乙.md) [甲](./甲.md)'),
                '乙.md': page('乙', 'leaf'),
                '甲.md': page('甲', 'leaf'),
            }),
        );
        const neighborhood = buildGraphNeighborhood(index, 'root.md');
        expect(neighborhood?.nodes.map((node) => node.title)).toEqual(['根', '乙', '甲']);
        expect(neighborhood?.nodes.map((node) => node.path)).toEqual(['root.md', '乙.md', '甲.md']);
    });
});
