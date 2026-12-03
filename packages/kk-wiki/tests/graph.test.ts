import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildVaultIndex, extractLinks, scanLines } from '../src/graph';
import { parsePage, renderPage } from '../src/page';

const dirs: string[] = [];
function vault(files: Record<string, string>): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-wiki-graph-')));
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

const page = (title: string, body: string, extra = '') =>
    `---\ntitle: ${title}\ntype: concept\nupdated_at: 2026-11-10\n${extra}---\n\n${body}\n`;

describe('scanLines / extractLinks', () => {
    it('finds Markdown links only, ignoring legacy wikilinks', () => {
        const links = extractLinks('see [A](./a.md) and [B page](./b.md) and [[legacy|Legacy]]');
        expect(links).toEqual([
            { target: './a.md', surface: 'A', line: 1 },
            { target: './b.md', surface: 'B page', line: 1 },
        ]);
    });

    it('skips fenced blocks and inline code spans', () => {
        const body = 'real [A](./a.md)\n```\n[Fence](./inside-fence.md)\n```\ninline `[Code](./in-code.md)` end\n';
        expect(extractLinks(body).map((link) => link.target)).toEqual(['./a.md']);
    });

    it('numbers lines from the body', () => {
        expect(scanLines('one\ntwo [[x]]').map((line) => line.line)).toEqual([1, 2]);
    });
});

describe('buildVaultIndex', () => {
    it('indexes pages, resolves links and counts inbound references', async () => {
        const dir = vault({
            'index.md': page('Home', '[Alpha](./concepts/alpha.md) and [Beta Page](./concepts/beta.md)'),
            'concepts/alpha.md': page('Alpha', 'no links'),
            'concepts/beta.md': page('Beta Page', 'links to [Alpha](./alpha.md)'),
        });
        const index = await buildVaultIndex(dir);
        expect(index.pages).toHaveLength(3);
        expect(index.bySlug.get('alpha')?.inbound).toBe(2);
        expect(index.bySlug.get('beta-page')?.inbound).toBe(1);
        expect(index.findings).toEqual([]);
    });

    it('does not read a Markdown label that starts with `[` as a legacy wikilink', async () => {
        // Writer output for a title like `Draft Foo` is `[[Draft\] Foo](./b.md)`: `[[` present, `]]` never.
        const dir = vault({
            'a.md': page('A', 'we use [[Draft\\] Foo](./b.md) daily.'),
            'b.md': page('Draft Foo', 'x'),
        });
        const index = await buildVaultIndex(dir);
        expect(index.findings.filter((finding) => finding.code === 'legacy-format')).toEqual([]);
        expect(index.bySlug.get('draft-foo')?.inbound).toBe(1);
    });

    it('records one legacy-format finding per wikilink line, creates no edge and keeps the page indexed', async () => {
        const legacy = page('A', 'see [[other]] and `[[code]]`\nmore prose');
        const dir = vault({ 'a.md': legacy, 'b.md': page('Other', 'x') });
        const before = readFileSync(join(dir, 'a.md'), 'utf8');
        const index = await buildVaultIndex(dir);
        const legacyFindings = index.findings.filter((finding) => finding.code === 'legacy-format');
        expect(legacyFindings).toHaveLength(1);
        expect(legacyFindings[0]).toMatchObject({ path: 'a.md', line: 7 });
        expect(legacyFindings[0]?.message).toContain('kk wiki migrate-okf');
        expect(index.pages.map((page) => page.path)).toEqual(['a.md', 'b.md']);
        expect(index.bySlug.get('other')?.inbound).toBe(0);
        expect(readFileSync(join(dir, 'a.md'), 'utf8')).toBe(before);
    });

    it('records missing frontmatter as a finding and keeps the other pages', async () => {
        const dir = vault({ 'a.md': '# no frontmatter\n', 'b.md': page('B', 'ok') });
        const index = await buildVaultIndex(dir);
        expect(index.pages).toHaveLength(1);
        expect(index.findings.map((finding) => finding.code)).toContain('missing-frontmatter');
    });

    it('records invalid frontmatter as a finding', async () => {
        const dir = vault({ 'a.md': '---\ntitle: A\n---\n\nbody\n' });
        const index = await buildVaultIndex(dir);
        expect(index.findings[0]?.code).toBe('invalid-frontmatter');
    });

    it('flags a duplicate slug across folders', async () => {
        const dir = vault({ 'concepts/x.md': page('Same', 'a'), 'entities/y.md': page('Same', 'b') });
        const index = await buildVaultIndex(dir);
        expect(index.findings.filter((finding) => finding.code === 'duplicate-slug')).toHaveLength(2);
    });

    it('derives the slug from the title regardless of the file name', async () => {
        const dir = vault({ 'concepts/file-name.md': page('My Page', 'x') });
        const index = await buildVaultIndex(dir);
        expect(index.bySlug.has('my-page')).toBe(true);
        expect(index.bySlug.has('file-name')).toBe(false);
    });

    it('resolves Chinese identities, Markdown relative/root links, aliases, anchors, redirects and backlinks', async () => {
        const dir = vault({
            'concepts/zh-graph.md': page(
                '知识图谱 检索',
                'See [Vector](../entities/vec.md#hnsw) and [Root](/concepts/en-note.md) and [Old Name](legacy-alias) and [Ext](https://example.com)',
            ),
            'entities/vec.md': page(
                'Vector Index',
                'Links back to [知识图谱 检索](../concepts/zh-graph.md) and `[[ignored-code]]`',
            ),
            'concepts/en-note.md': page(
                'English Note',
                'Points to [Old Stub](./old-stub.md)',
                'aliases:\n  - legacy-alias\n',
            ),
            'concepts/old-stub.md': page('Old Stub', 'redirect', 'redirect_to: vector-index\n'),
        });
        const index = await buildVaultIndex(dir);
        expect(index.bySlug.has('知识图谱-检索')).toBe(true);
        expect(index.findings).toEqual([]);
        expect(index.backlinks?.get('entities/vec.md')).toEqual(['concepts/en-note.md', 'concepts/zh-graph.md']);
        expect(index.backlinks?.get('concepts/zh-graph.md')).toEqual(['entities/vec.md']);
        expect(index.backlinks?.get('concepts/en-note.md')).toEqual(['concepts/zh-graph.md']);
    });

    it('indexes open-type, Attested Computation and undated OKF pages without invalid-frontmatter', async () => {
        const dir = vault({
            'concepts/policy.md':
                '---\ntitle: Trust Policy\ntype: governance-rule\nsources:\n  - id: s1\n    uri: https://example.com/spec\nprovenance:\n  generator: okf\n---\n\nPolicy body.\n',
            'metrics/big.md':
                '---\ntitle: Big Total\ntype: Attested Computation\nsources:\n  - id: ledger\n    uri: kk://wiki/inputs/in_1\n---\n\nComputation body.\n',
            'concepts/undated.md': '---\ntitle: Undated\ntype: concept\n---\n\nNo date.\n',
        });
        const index = await buildVaultIndex(dir);
        expect(index.findings).toEqual([]);
        expect(index.pages.map((page) => page.frontmatter.type).sort()).toEqual([
            'Attested Computation',
            'concept',
            'governance-rule',
        ]);
        for (const page of index.pages) {
            const roundTripped = parsePage(renderPage(page), page.path);
            expect(roundTripped.frontmatter).toEqual(page.frontmatter);
            expect(roundTripped.extensions).toEqual(page.extensions);
        }
        const undated = index.pages.find((page) => page.path === 'concepts/undated.md');
        expect(undated?.frontmatter.updated_at).toBeUndefined();
        if (undated === undefined) throw new Error('undated page missing from the index');
        expect(renderPage(undated)).not.toContain('updated_at:');
    });

    it('excludes a flat-string-sources page with legacy-format and never rewrites its bytes', async () => {
        const legacy = '---\ntitle: Legacy\ntype: concept\nsources:\n  - snap-1\n---\n\nbody\n';
        const dir = vault({ 'legacy.md': legacy, 'a.md': page('A', 'ok') });
        const before = readFileSync(join(dir, 'legacy.md'), 'utf8');
        const index = await buildVaultIndex(dir);
        expect(index.pages.map((page) => page.path)).toEqual(['a.md']);
        expect(index.findings).toEqual([
            {
                code: 'legacy-format',
                path: 'legacy.md',
                line: 1,
                message: "legacy flat 'sources' entries; run `kk wiki migrate-okf`",
            },
        ]);
        expect(readFileSync(join(dir, 'legacy.md'), 'utf8')).toBe(before);
    });

    it('detects redirect cycles without looping indefinitely', async () => {
        const dir = vault({
            'a.md': page('Alpha', 'loop', 'redirect_to: beta\n'),
            'b.md': page('Beta', 'loop', 'redirect_to: alpha\n'),
        });
        const index = await buildVaultIndex(dir);
        expect(index.findings.filter((f) => f.code === 'redirect-cycle')).toHaveLength(2);
    });
});
