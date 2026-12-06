import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compileIndex, lintCompiledMap, needsWrite, renderIndexMarkers } from '../src/compile';
import { buildVaultIndex } from '../src/graph';

const dirs: string[] = [];
function vault(files: Record<string, string>): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-wiki-compile-')));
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

const page = (title: string, type: string, body: string, tags = '') =>
    `---\ntitle: ${title}\ntype: ${type}\nupdated_at: 2026-11-10\n${tags}---\n\n${body}\n`;

describe('compileIndex', () => {
    it('lists every page with a relative Markdown link and a summary, grouped by type', async () => {
        const index = await buildVaultIndex(
            vault({
                'index.md': page('Home', 'index', 'welcome'),
                'concepts/a.md': page('Alpha', 'concept', 'first line summary\n\nmore'),
                'entities/b.md': page('Beta', 'entity', 'tool body', 'tags:\n  - tooling\n'),
            }),
        );
        const compiled = compileIndex(index.pages, { date: '2026-11-10' });
        expect(compiled.index).toContain('- [Alpha](./concepts/a.md) — first line summary');
        expect(compiled.index).not.toContain('[[');
        expect(compiled.index).toContain('## entity');
        expect(compiled.map).toContain('concepts/a.md → alpha (tags: —)');
        expect(compiled.map).toContain('entities/b.md → beta (tags: tooling)');
        // One blank line before each section heading: the compiled file is published as-is, and a
        // bullet running straight into `## type` is not valid Markdown hygiene (and trips
        // formatters such as Prettier in a vault that gates on them).
        expect(compiled.map).toContain('- concepts/a.md → alpha (tags: —)\n\n## entity');
    });

    it('flattens page links inside the summary text', async () => {
        const index = await buildVaultIndex(
            vault({ 'concepts/a.md': page('Alpha', 'concept', 'see [Beta](./b.md) and [[Gamma]]') }),
        );
        const compiled = compileIndex(index.pages, { date: '2026-11-10' });
        expect(compiled.index).toContain('- [Alpha](./concepts/a.md) — see Beta and Gamma');
        expect(compiled.index).not.toContain('[[');
    });

    it('is byte-identical across consecutive renders', async () => {
        const index = await buildVaultIndex(vault({ 'concepts/a.md': page('Alpha', 'concept', 'x') }));
        const first = compileIndex(index.pages, { date: '2026-11-10' });
        const second = compileIndex(index.pages, { date: '2026-11-10' });
        expect(first).toEqual(second);
    });

    it('falls back to a placeholder summary for an empty body', async () => {
        const index = await buildVaultIndex(vault({ 'concepts/a.md': page('Alpha', 'concept', '') }));
        expect(compileIndex(index.pages, { date: '2026-11-10' }).index).toContain('No summary yet.');
    });

    it('reports whether a write is needed', () => {
        expect(needsWrite('same', 'same')).toBe(false);
        expect(needsWrite(null, 'x')).toBe(true);
    });

    it('produces index.md and MAP.md that lint cleanly alongside log.md without fake page frontmatter', async () => {
        const { lintExitCode, lintPages } = await import('../src/lint');
        const contentDir = vault({
            'concepts/a.md': page('Alpha', 'concept', 'Alpha summary'),
            'log.md': '# Operation Log\n\n- 2026-11-30 captured source\n',
        });
        const initial = await buildVaultIndex(contentDir);
        const compiled = compileIndex(initial.pages, { date: '2026-11-30' });
        writeFileSync(join(contentDir, 'index.md'), compiled.index);
        writeFileSync(join(contentDir, 'MAP.md'), compiled.map);

        const afterCompile = await buildVaultIndex(contentDir);
        expect(afterCompile.reserved.map((doc) => doc.kind).sort()).toEqual(['index', 'log', 'map']);
        const findings = lintPages(afterCompile);
        expect(findings).toEqual([]);
        expect(lintExitCode(findings)).toBe(0);
    });
});

describe('lintCompiledMap', () => {
    it('reports a stale routing table, and nothing for an absent or matching one', async () => {
        const content = vault({ 'concepts/a.md': page('Alpha', 'concept', 'body', 'tags:\n  - x\n') });
        const index = await buildVaultIndex(content);
        const { map } = compileIndex(index.pages, { date: '2026-12-05' });
        expect(lintCompiledMap(index.pages, map)).toEqual([]);
        expect(lintCompiledMap(index.pages, null)).toEqual([]);
        expect(lintCompiledMap(index.pages, '# MAP\n')).toEqual([
            {
                code: 'stale-compiled',
                path: 'MAP.md',
                line: 1,
                message: 'compiled routing table is stale; run `kk wiki compile`',
            },
        ]);
    });
});

describe('renderIndexMarkers', () => {
    it('refreshes hubs, recent, top-linked, by-type and stats blocks while preserving surrounding prose', async () => {
        const contentDir = vault({
            'index.md': [
                '---',
                'title: Home',
                'type: index',
                'updated_at: 2026-12-05',
                '---',
                '',
                'Curated intro.',
                '',
                '<!-- kk:index:stats -->',
                'old stats',
                '<!-- kk:index:end -->',
                '',
                '<!-- kk:index:hubs -->',
                'old hubs',
                '<!-- kk:index:end -->',
                '',
                '<!-- kk:index:recent limit=2 -->',
                'old recent',
                '<!-- kk:index:end -->',
                '',
                '<!-- kk:index:top-linked limit=2 -->',
                'old top',
                '<!-- kk:index:end -->',
                '',
                '<!-- kk:index:by-type -->',
                'old types',
                '<!-- kk:index:end -->',
                '',
                '<!-- kk:index:unknown -->',
                'leave me alone',
                '<!-- kk:index:end -->',
                '',
            ].join('\n'),
            'hubs/ai.md':
                '---\ntitle: AI Hub\ntype: hub\ntags:\n  - ai\nupdated_at: 2026-12-05\n---\n\nOverview of [Alpha](../concepts/a.md) and [Beta](../entities/b.md).\n',
            'concepts/a.md':
                '---\ntitle: Alpha\ntype: concept\ntags:\n  - ai\n  - agents\nupdated_at: 2026-12-04\n---\n\nAlpha concept linked to [Beta](../entities/b.md).\n',
            'entities/b.md':
                '---\ntitle: Beta\ntype: entity\ntags:\n  - tools\nupdated_at: 2026-12-03\n---\n\nBeta entity.\n',
        });
        const index = await buildVaultIndex(contentDir);
        const raw = await Bun.file(join(contentDir, 'index.md')).text();
        const first = renderIndexMarkers(raw, index.pages, { backlinks: index.backlinks });
        expect(first.updatedBlocks).toBe(5);
        expect(first.rendered).toContain('Curated intro.');
        expect(first.rendered).toContain('**3 pages** (1 concept, 1 entity, 1 hub) · **3 tags**');
        expect(first.rendered).toContain('- [AI Hub](./hubs/ai.md) — Overview of Alpha and Beta.');
        expect(first.rendered).toContain('- [AI Hub](./hubs/ai.md) (2026-12-05) — Overview of Alpha and Beta.');
        expect(first.rendered).toContain('- [Alpha](./concepts/a.md) (2026-12-04) — Alpha concept linked to Beta.');
        expect(first.rendered).not.toContain('(2026-12-03)');
        expect(first.rendered).toContain('- [Beta](./entities/b.md) (2 links) — Beta entity.');
        expect(first.rendered).toContain('- [Alpha](./concepts/a.md) (1 link) — Alpha concept linked to Beta.');
        expect(first.rendered).toContain('### hub');
        expect(first.rendered).toContain('<!-- kk:index:unknown -->\nleave me alone\n<!-- kk:index:end -->');

        // Idempotent second pass, and `exclude=hub` filters hubs out of recent.
        const second = renderIndexMarkers(first.rendered, index.pages, { backlinks: index.backlinks });
        expect(second.rendered).toBe(first.rendered);
        const excluded = renderIndexMarkers(
            '<!-- kk:index:recent limit=2 exclude=hub -->\n<!-- kk:index:end -->\n',
            index.pages,
        );
        expect(excluded.rendered).not.toContain('AI Hub');
        expect(excluded.rendered).toContain('[Alpha](./concepts/a.md)');
    });

    it('renders empty fallbacks and reports updatedBlocks: 0 when no recognized markers exist', async () => {
        const index = await buildVaultIndex(vault({ 'index.md': page('Home', 'index', 'plain curated page') }));
        const plain = renderIndexMarkers('plain curated page', index.pages);
        expect(plain.updatedBlocks).toBe(0);
        expect(plain.rendered).toBe('plain curated page');

        const emptyMarkers = [
            '<!-- kk:index:stats -->',
            '<!-- kk:index:end -->',
            '<!-- kk:index:hubs -->',
            '<!-- kk:index:end -->',
            '<!-- kk:index:recent -->',
            '<!-- kk:index:end -->',
            '<!-- kk:index:top-linked -->',
            '<!-- kk:index:end -->',
            '<!-- kk:index:by-type -->',
            '<!-- kk:index:end -->',
        ].join('\n');
        const res = renderIndexMarkers(emptyMarkers, index.pages);
        expect(res.updatedBlocks).toBe(5);
        expect(res.rendered).toContain('**0 pages** · **0 tags**');
        expect(res.rendered).toContain('_No hubs yet._');
        expect(res.rendered).toContain('_No pages yet._');
        expect(res.rendered).toContain('_No linked pages yet._');
    });
});
