import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildVaultIndex } from '../src/graph';
import { parsePage } from '../src/page';
import { SynthesizeTargetError, synthesizePage } from '../src/synthesize';

const dirs: string[] = [];
function vault(files: Record<string, string>): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-wiki-syn-')));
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

describe('synthesizePage', () => {
    it('creates a concept page with schema-valid frontmatter', async () => {
        const dir = vault({ 'index.md': page('Home', 'x') });
        const index = await buildVaultIndex(dir);
        const result = synthesizePage(index, { target: 'Vector index', material: 'HNSW notes.', date: '2026-11-10' });
        expect(result.created).toBe(true);
        expect(result.path).toBe('concepts/vector-index.md');
        const parsed = parsePage(result.text, result.path);
        expect(parsed.frontmatter.title).toBe('Vector index');
        expect(parsed.frontmatter.type).toBe('concept');
        expect(parsed.body).toContain('HNSW notes.');
    });

    it('honours an entity type for the folder', async () => {
        const dir = vault({ 'index.md': page('Home', 'x') });
        const index = await buildVaultIndex(dir);
        const result = synthesizePage(index, {
            target: 'Karakeep',
            material: 'capture tool',
            type: 'entity',
            date: '2026-11-10',
        });
        expect(result.path).toBe('entities/karakeep.md');
    });

    it('places hub and moc pages under hubs/ and accepts open page types', async () => {
        const dir = vault({ 'index.md': page('Home', 'x') });
        const index = await buildVaultIndex(dir);
        const hub = synthesizePage(index, {
            target: 'AI Engineering',
            material: 'Domain hub.',
            type: 'hub',
            date: '2026-12-05',
        });
        expect(hub.path).toBe('hubs/ai-engineering.md');
        expect(parsePage(hub.text, hub.path).frontmatter.type).toBe('hub');

        const moc = synthesizePage(index, {
            target: 'Systems MOC',
            material: 'Map of content.',
            type: 'moc',
            date: '2026-12-05',
        });
        expect(moc.path).toBe('hubs/systems-moc.md');
    });

    it('extends an existing page without discarding its sections', async () => {
        const dir = vault({ 'a.md': page('Alpha', 'intro\n\n## Detail\n\nkept') });
        const index = await buildVaultIndex(dir);
        const result = synthesizePage(index, { target: 'Alpha', material: 'more', date: '2026-11-10' });
        expect(result.created).toBe(false);
        expect(result.text).toContain('## Detail');
        expect(result.text).toContain('kept');
        expect(result.text).toContain('more');
    });

    it('extends an existing page addressed as a content/-prefixed path', async () => {
        const dir = vault({ 'concepts/existing-page.md': page('Existing', 'intro') });
        const index = await buildVaultIndex(dir);
        const result = synthesizePage(index, {
            target: 'content/concepts/existing-page.md',
            material: 'more',
            date: '2026-11-10',
        });
        expect(result.created).toBe(false);
        expect(result.path).toBe('concepts/existing-page.md');
    });

    it('extends an existing page addressed with a ./-prefixed path', async () => {
        const dir = vault({ 'concepts/existing-page.md': page('Existing', 'intro') });
        const index = await buildVaultIndex(dir);
        const result = synthesizePage(index, {
            target: './concepts/existing-page.md',
            material: 'more',
            date: '2026-11-10',
        });
        expect(result.created).toBe(false);
        expect(result.path).toBe('concepts/existing-page.md');
    });

    it('extends an existing page addressed with an absolute path inside the content dir', async () => {
        const dir = vault({ 'concepts/existing-page.md': page('Existing', 'intro') });
        const index = await buildVaultIndex(dir);
        const result = synthesizePage(index, {
            target: join(dir, 'concepts/existing-page.md'),
            material: 'more',
            date: '2026-11-10',
        });
        expect(result.created).toBe(false);
        expect(result.path).toBe('concepts/existing-page.md');
    });

    it('throws instead of creating a page for a path-shaped target with no page', async () => {
        const dir = vault({ 'index.md': page('Home', 'x') });
        const index = await buildVaultIndex(dir);
        expect(() =>
            synthesizePage(index, { target: 'concepts/missing-page.md', material: 'x', date: '2026-11-10' }),
        ).toThrow(SynthesizeTargetError);
        expect(() =>
            synthesizePage(index, { target: 'concepts/missing-page.md', material: 'x', date: '2026-11-10' }),
        ).toThrow("no page at 'concepts/missing-page.md'");
        expect(index.pages.find((p) => p.path === 'concepts/missing-page.md')).toBeUndefined();
    });

    it('records the given structured sources on a created page', async () => {
        const index = await buildVaultIndex(vault({ 'index.md': page('Home', 'x') }));
        const result = synthesizePage(index, {
            target: 'Vector index',
            material: 'HNSW notes.',
            sources: [
                { id: 'abc', uri: 'raw/html/abc.md', snapshotId: 'abc' },
                { id: 'def', uri: 'raw/html/def.md' },
            ],
            date: '2026-11-10',
        });
        expect(parsePage(result.text, result.path).frontmatter.sources).toEqual([
            { id: 'abc', uri: 'raw/html/abc.md', snapshotId: 'abc' },
            { id: 'def', uri: 'raw/html/def.md' },
        ]);
    });

    it('unions sources into an existing page by snapshotId ?? uri, keeping order and dropping duplicates', async () => {
        const dir = vault({
            'concepts/a.md': page(
                'Alpha',
                'old',
                'sources:\n  - id: abc\n    uri: raw/html/abc.md\n    snapshotId: abc\n',
            ),
        });
        const result = synthesizePage(await buildVaultIndex(dir), {
            target: 'concepts/a.md',
            material: 'new',
            sources: [
                { id: 'def', uri: 'raw/html/def.md' },
                { id: 'abc', uri: 'raw/html/abc.md', snapshotId: 'abc' },
                { id: 'abc-again', uri: 'raw/html/abc.md', snapshotId: 'abc' },
            ],
            date: '2026-11-11',
        });
        expect(parsePage(result.text, result.path).frontmatter.sources).toEqual([
            { id: 'abc', uri: 'raw/html/abc.md', snapshotId: 'abc' },
            { id: 'def', uri: 'raw/html/def.md' },
        ]);
    });

    it('keeps existing sources when none are given', async () => {
        const dir = vault({
            'concepts/a.md': page('Alpha', 'old', 'sources:\n  - id: abc\n    uri: raw/html/abc.md\n'),
        });
        const result = synthesizePage(await buildVaultIndex(dir), {
            target: 'concepts/a.md',
            material: 'new',
            date: '2026-11-11',
        });
        expect(parsePage(result.text, result.path).frontmatter.sources).toEqual([
            { id: 'abc', uri: 'raw/html/abc.md' },
        ]);
    });

    it('yields identical bytes for identical input', async () => {
        const dir = vault({ 'index.md': page('Home', 'x') });
        const index = await buildVaultIndex(dir);
        const input = { target: 'Stable topic', material: 'same text', date: '2026-11-10' };
        expect(synthesizePage(index, input).text).toBe(synthesizePage(index, input).text);
    });

    it('links mentioned titles in the new body', async () => {
        const dir = vault({ 'k.md': page('Karakeep', 'x'), 'index.md': page('Home', 'y') });
        const index = await buildVaultIndex(dir);
        const result = synthesizePage(index, {
            target: 'Capture tools',
            material: 'Karakeep is one.',
            date: '2026-11-10',
        });
        expect(result.text).toContain('[Karakeep](../k.md)');
    });

    it('places appended material under the requested section and reports it', async () => {
        const dir = vault({ 'a.md': page('Alpha', 'intro\n\n## Mechanism\n\nkept\n\n## Later\n\ntail') });
        const index = await buildVaultIndex(dir);
        const result = synthesizePage(index, {
            target: 'Alpha',
            material: 'more',
            section: 'Mechanism',
            date: '2026-11-10',
        });
        expect(result.created).toBe(false);
        expect(result.section).toBe('Mechanism');
        expect(result.text.indexOf('more')).toBeGreaterThan(result.text.indexOf('## Mechanism'));
        expect(result.text.indexOf('more')).toBeLessThan(result.text.indexOf('## Later'));
        expect(result.text).not.toContain('## AI Updates');
    });

    it('reports the dated AI Updates section when no section is requested', async () => {
        const dir = vault({ 'a.md': page('Alpha', 'intro') });
        const index = await buildVaultIndex(dir);
        const result = synthesizePage(index, { target: 'Alpha', material: 'more', date: '2026-11-10' });
        expect(result.section).toBe('AI Updates (2026-11-10)');
    });

    it('a guarded page reports the dated section even when a section is requested', async () => {
        const dir = vault({ 'a.md': page('Alpha', 'operator prose', 'user_edited: true\n') });
        const index = await buildVaultIndex(dir);
        const result = synthesizePage(index, {
            target: 'Alpha',
            material: 'agent note',
            section: 'Mechanism',
            date: '2026-11-10',
        });
        expect(result.guard).toBe('appended');
        expect(result.section).toBe('AI Updates (2026-11-10)');
        expect(result.text).toContain('## AI Updates (2026-11-10)');
        expect(result.text).not.toContain('## Mechanism');
    });
});
