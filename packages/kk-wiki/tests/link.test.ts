import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildVaultIndex, extractLinks } from '../src/graph';
import { findMentions, fixLinks, linkTitlesInText } from '../src/link';

const dirs: string[] = [];
/** The temp vault the `vault()` helper builds: `<root>/content`, so the root is its parent. */
const vaultRootOf = (contentDir: string): string => join(contentDir, '..');
function vault(files: Record<string, string>): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-wiki-link-')));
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

describe('findMentions', () => {
    it('reports a prose mention of an existing title', async () => {
        const dir = vault({
            'a.md': page('Alpha', 'x'),
            'k.md': page('Karakeep', 'x'),
            'b.md': page('Beta', 'Karakeep stores captures.'),
        });
        const mentions = findMentions(await buildVaultIndex(dir));
        expect(mentions).toEqual([
            { path: 'b.md', line: 7, slug: 'karakeep', targetPath: 'k.md', surface: 'Karakeep', text: 'Karakeep' },
        ]);
    });

    it('ignores an already linked mention, fenced blocks and inline code', async () => {
        const dir = vault({
            'k.md': page('Karakeep', 'x'),
            'b.md': page('Beta', 'see [Karakeep](./k.md)\n```\nKarakeep\n```\n`Karakeep`'),
        });
        expect(findMentions(await buildVaultIndex(dir))).toEqual([]);
    });

    it('ignores a title that appears only inside a URL, a Markdown link or an autolink', async () => {
        const dir = vault({
            'k.md': page('OpenAI', 'x'),
            'b.md': page(
                'Beta',
                [
                    'See https://example.com/OpenAI-report for details.',
                    'Read [the OpenAI post](https://example.com/blog).',
                    'Or [blog](https://example.com/OpenAI/x).',
                    'Also <https://example.com/OpenAI>.',
                ].join('\n'),
            ),
        });
        expect(findMentions(await buildVaultIndex(dir))).toEqual([]);
    });

    it('does not match a title inside a longer word', async () => {
        const dir = vault({ 'k.md': page('Alpha', 'x'), 'b.md': page('Beta', 'Alphabet soup.') });
        expect(findMentions(await buildVaultIndex(dir))).toEqual([]);
    });
});

describe('fixLinks', () => {
    it('injects the relative Markdown link and reports the changed page', async () => {
        const dir = vault({ 'k.md': page('Karakeep', 'x'), 'b.md': page('Beta', 'Karakeep stores captures.') });
        const index = await buildVaultIndex(dir);
        const result = await fixLinks(index, { date: '2026-11-10', contentDir: dir, vaultRoot: vaultRootOf(dir) });
        expect(result.changed).toEqual(['b.md']);
        expect(readFileSync(join(dir, 'b.md'), 'utf8')).toContain('[Karakeep](./k.md) stores captures.');
    });

    it('writes through one recovery operation and leaves no preimage behind', async () => {
        const dir = vault({ 'k.md': page('Karakeep', 'x'), 'b.md': page('Beta', 'Karakeep stores captures.') });
        const index = await buildVaultIndex(dir);
        const result = await fixLinks(index, { date: '2026-11-10', contentDir: dir, vaultRoot: vaultRootOf(dir) });
        expect(result.operationId).toBeDefined();
        const opsDir = join(vaultRootOf(dir), '.kk', 'wiki', 'operations');
        const operations = readdirSync(opsDir);
        expect(operations).toEqual([result.operationId as string]);
        expect(readdirSync(join(opsDir, operations[0] as string))).toEqual(['manifest.json']);
    });

    it('links the prose mention, not an earlier occurrence inside a URL on the same line', async () => {
        const dir = vault({
            'k.md': page('OpenAI', 'x'),
            'b.md': page('Beta', 'Per https://example.com/OpenAI-report, OpenAI shipped it.'),
        });
        const result = await fixLinks(await buildVaultIndex(dir), { date: '2026-11-11', vaultRoot: vaultRootOf(dir) });
        expect(result.changed).toEqual(['b.md']);
        expect(readFileSync(join(dir, 'b.md'), 'utf8')).toContain(
            'Per https://example.com/OpenAI-report, [OpenAI](./k.md) shipped it.',
        );
    });

    it('never writes a guarded page; it is refused with its bytes untouched', async () => {
        const dir = vault({
            'k.md': page('Karakeep', 'x'),
            'b.md': page('Beta', 'Karakeep stores captures.', 'user_edited: true\n'),
        });
        const index = await buildVaultIndex(dir);
        const before = readFileSync(join(dir, 'b.md'));
        const result = await fixLinks(index, { date: '2026-11-10', contentDir: dir, vaultRoot: vaultRootOf(dir) });
        expect(result.refused).toEqual(['b.md']);
        expect(result.changed).toEqual([]);
        expect(readFileSync(join(dir, 'b.md'))).toEqual(before);
    });

    it('reports a guarded page as refused in dry-run without writing', async () => {
        const dir = vault({
            'k.md': page('Karakeep', 'x'),
            'b.md': page('Beta', 'Karakeep stores captures.', 'user_edited: true\n'),
        });
        const index = await buildVaultIndex(dir);
        const before = readFileSync(join(dir, 'b.md'));
        const result = await fixLinks(index, {
            date: '2026-11-10',
            dryRun: true,
            contentDir: dir,
            vaultRoot: vaultRootOf(dir),
        });
        expect(result.refused).toEqual(['b.md']);
        expect(result.changed).toEqual([]);
        expect(readFileSync(join(dir, 'b.md'))).toEqual(before);
    });

    it('reports the plan without writing in dry-run mode', async () => {
        const dir = vault({ 'k.md': page('Karakeep', 'x'), 'b.md': page('Beta', 'Karakeep stores captures.') });
        const index = await buildVaultIndex(dir);
        const result = await fixLinks(index, {
            date: '2026-11-10',
            dryRun: true,
            contentDir: dir,
            vaultRoot: vaultRootOf(dir),
        });
        expect(result.changed).toEqual(['b.md']);
        expect(readFileSync(join(dir, 'b.md'), 'utf8')).not.toContain('](');
    });
});

describe('linkTitlesInText', () => {
    it('writes a dir-relative href from a nested page', async () => {
        const index = await buildVaultIndex(vault({ 'entities/k.md': page('Karakeep', 'x') }));
        expect(linkTitlesInText(index, 'Karakeep is a tool.', 'concepts/b.md')).toBe(
            '[Karakeep](../entities/k.md) is a tool.',
        );
    });

    it('escapes a closing bracket in the label', async () => {
        const index = await buildVaultIndex(vault({ 'k.md': page('Karakeep [beta]', 'x') }));
        expect(linkTitlesInText(index, 'Karakeep [beta] is a tool.', 'b.md')).toBe(
            '[Karakeep [beta\\]](./k.md) is a tool.',
        );
    });

    it('emits a link the hot path re-parses for an escaped label and a spaced path', async () => {
        const index = await buildVaultIndex(vault({ 'my page.md': page('Draft [beta]', 'x'), 'n.md': page('N', 'x') }));
        const text = linkTitlesInText(index, 'See Draft [beta] now.', 'n.md');
        expect(text).toBe('See [Draft [beta\\]](./my%20page.md) now.');
        expect(extractLinks(text)).toEqual([{ target: './my page.md', surface: 'Draft [beta\\]', line: 1 }]);
    });

    it('leaves URLs, Markdown links, inline code and fenced code untouched and links the prose', async () => {
        const index = await buildVaultIndex(vault({ 'k.md': page('OpenAI', 'x') }));
        const text = [
            'Source: https://example.com/OpenAI-report',
            'See [OpenAI blog](https://example.com/blog) and `OpenAI` in code.',
            '```',
            'OpenAI',
            '```',
            'OpenAI released a model.',
        ].join('\n');
        const linked = linkTitlesInText(index, text, 'b.md');
        expect(linked).toBe(text.replace('OpenAI released', '[OpenAI](./k.md) released'));
    });
});
