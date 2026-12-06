import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { snapshotTokens } from '../src/gc';
import { buildVaultIndex } from '../src/graph';
import { lintExitCode, lintPages } from '../src/lint';

const dirs: string[] = [];
function vault(files: Record<string, string>): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-wiki-lint-')));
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

/** A structured `sources` block: one ref per id (id === snapshot id, uri is its raw path). */
const refs = (...ids: string[]) =>
    `sources:\n${ids.map((id) => `  - id: ${id}\n    uri: raw/html/${id}.md`).join('\n')}\n`;

describe('lintPages', () => {
    it('reports a broken link with its line', async () => {
        const dir = vault({ 'a.md': page('A', 'see [Missing](./missing-page.md)') });
        const findings = lintPages(await buildVaultIndex(dir));
        const broken = findings.find((finding) => finding.code === 'broken-link');
        expect(broken).toMatchObject({ path: 'a.md', message: '[Missing](./missing-page.md) resolves to no page' });
        expect(broken?.line).toBeGreaterThan(1); // file-relative, not body-relative
    });

    it('reports an orphan page but exempts index', async () => {
        const dir = vault({ 'index.md': page('Home', 'no links'), 'concepts/orphan.md': page('Orphan', 'x') });
        const findings = lintPages(await buildVaultIndex(dir));
        expect(findings.filter((finding) => finding.code === 'orphan').map((finding) => finding.path)).toEqual([
            'concepts/orphan.md',
        ]);
    });

    it('returns a clean list for a linked vault and exits 0', async () => {
        const dir = vault({ 'index.md': page('Home', '[A](./a.md)'), 'a.md': page('A', 'back to [Home](./index.md)') });
        const findings = lintPages(await buildVaultIndex(dir));
        expect(findings).toEqual([]);
        expect(lintExitCode(findings)).toBe(0);
    });

    it('exits 1 when any finding exists', async () => {
        const dir = vault({ 'a.md': page('A', '[Nope](./nope.md)') });
        expect(lintExitCode(lintPages(await buildVaultIndex(dir)))).toBe(1);
    });

    it('reports a legacy wikilink as legacy-format, not as a broken link, without touching the file', async () => {
        const raw = page('A', 'see [[other]] and `[[code]]`');
        const dir = vault({ 'a.md': raw, 'b.md': page('Other', 'x') });
        const index = await buildVaultIndex(dir);
        const codes = lintPages(index).map((finding) => finding.code);
        expect(codes).toContain('legacy-format');
        expect(codes).not.toContain('broken-link');
        expect(readFileSync(join(dir, 'a.md'), 'utf8')).toBe(raw);
    });

    it('skips the dead-source check when no raw snapshots are supplied', async () => {
        const dir = vault({ 'a.md': page('A', 'x', refs('nosuchsnapshot')) });
        const findings = lintPages(await buildVaultIndex(dir));
        expect(findings.filter((finding) => finding.code === 'dead-source')).toEqual([]);
    });

    it('flags a snapshot claim matching no raw snapshot and hints for legacy page slugs', async () => {
        const dir = vault({
            'legacy-page.md': page('Legacy Page', 'x'),
            'a.md': page('A', 'x', refs('nosuchsnapshot', 'legacy-page', 'valid123')),
        });
        const snapshots = snapshotTokens(['/vault/raw/html/valid123.md']);
        const findings = lintPages(await buildVaultIndex(dir), snapshots);
        const dead = findings.filter((finding) => finding.code === 'dead-source');
        expect(dead).toHaveLength(2);
        expect(dead[0]).toMatchObject({ path: 'a.md', line: 1, message: expect.stringContaining('nosuchsnapshot') });
        expect(dead[1]?.message).toContain('move it to merged_from');
    });

    it('never reports an external-uri ref without a snapshotId as dead', async () => {
        const dir = vault({
            'a.md': page('A', 'x', 'sources:\n  - id: spec\n    uri: https://example.com/spec\n'),
        });
        const findings = lintPages(await buildVaultIndex(dir), snapshotTokens(['/vault/raw/html/other.md']));
        expect(findings.filter((finding) => finding.code === 'dead-source')).toEqual([]);
    });

    it('excludes a legacy flat-sources page with a legacy-format finding and leaves its bytes alone', async () => {
        const raw = '---\ntitle: Legacy\ntype: concept\nsources:\n  - snap-1\n---\n\nbody\n';
        const dir = vault({ 'legacy.md': raw, 'a.md': page('A', 'x') });
        const index = await buildVaultIndex(dir);
        expect(index.pages.map((p) => p.path)).toEqual(['a.md']);
        expect(index.findings).toEqual([
            {
                code: 'legacy-format',
                path: 'legacy.md',
                line: 1,
                message: "legacy flat 'sources' entries; run `kk wiki migrate-okf`",
            },
        ]);
        expect(readFileSync(join(dir, 'legacy.md'), 'utf8')).toBe(raw);
        expect(lintPages(index).filter((finding) => finding.code === 'dead-source')).toEqual([]);
    });

    it('reports an untagged page only when tags are required, and never for a reserved document', async () => {
        const dir = vault({
            'index.md': page('Home', '[A](./a.md)', 'tags:\n  - home\n'),
            'a.md': page('A', '[Home](./index.md)', 'tags:\n  - x\n'),
            'b.md': page('B', '[Home](./index.md)'),
        });
        const index = await buildVaultIndex(dir);
        expect(lintPages(index).filter((finding) => finding.code === 'untagged')).toEqual([]);
        expect(lintPages(index, undefined, { requireTags: true }).filter((f) => f.code === 'untagged')).toEqual([
            { code: 'untagged', path: 'b.md', line: 1, message: 'no tags; run `kk wiki tag --pending --json`' },
        ]);
        // The opt-in check is a finding like any other for the exit contract.
        expect(lintExitCode(lintPages(index, undefined, { requireTags: true }))).toBe(1);
    });
});
