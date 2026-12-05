import { afterAll, describe, expect, it } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main } from '../src/main';
import { runSynthesize } from '../src/wiki/write-verbs';
import { captureOutput } from './capture';

/**
 * Feature I7 / ADR-068 (task 0492): authored tags carried through `kk wiki synthesize`.
 *
 * Real `main()`, real filesystem, real scratch vaults — synthesizePage, tag normalization, vault
 * indexing and managed writes are never mocked. Replay: `bun test apps/cli/tests/wiki-tags-dogfood.test.ts`.
 */

const dirs: string[] = [];
function vault(files: Record<string, string> = {}): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-wiki-tags-')));
    dirs.push(dir);
    for (const [name, body] of Object.entries(files)) {
        const full = join(dir, 'content', name);
        mkdirSync(join(full, '..'), { recursive: true });
        writeFileSync(full, body);
    }
    return dir;
}
afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

const page = (title: string, body: string, extra = '') =>
    `---\ntitle: ${title}\ntype: concept\nupdated_at: 2026-11-10\n${extra}---\n\n${body}\n`;

async function run(args: string[], cwd: string): Promise<{ code: number; out: string; err: string }> {
    const previous = process.cwd();
    const capture = captureOutput();
    process.chdir(cwd);
    try {
        const code = await main(['node', 'kk', ...args]);
        return { code, out: capture.read(), err: capture.readErr() };
    } finally {
        process.chdir(previous);
        capture.restore();
    }
}

/** Frontmatter `tags` block exactly as rendered, so order and absence are both observable. */
function tagsBlock(text: string): string[] {
    const block = /^tags:\n((?: {2}- .*\n)*)/m.exec(text)?.[1] ?? '';
    return block
        .split('\n')
        .filter((line) => line.startsWith('  - '))
        .map((line) => line.slice(4).replace(/^"(.*)"$/, '$1'));
}

describe('kk wiki synthesize --tag (feature I7)', () => {
    it('AC1 persists authored tags in order and reports them in JSON', async () => {
        const dir = vault({ 'index.md': page('Home', 'x') });
        writeFileSync(join(dir, 'text.md'), 'Benchmark notes.\n');
        const result = await run(
            [
                'wiki',
                'synthesize',
                'Agentic Evals',
                '--from',
                'text.md',
                '--tag',
                'agent-ambition',
                '--tag',
                'agent-skills',
                '--json',
            ],
            dir,
        );
        expect(result.code).toBe(0);
        const payload = JSON.parse(result.out) as { path: string; tags: string[]; tagsSkipped: boolean };
        expect(payload.tags).toEqual(['agent-ambition', 'agent-skills']);
        expect(payload.tagsSkipped).toBe(false);
        const text = readFileSync(join(dir, 'content', payload.path), 'utf8');
        expect(tagsBlock(text)).toEqual(['agent-ambition', 'agent-skills']);
    });

    it('AC2 unions authored tags after existing ones and stays idempotent', async () => {
        const dir = vault({ 'a.md': page('Alpha', 'body', 'tags:\n  - retrieval\n  - ann\n') });
        writeFileSync(join(dir, 'text.md'), 'more\n');
        const first = await run(
            ['wiki', 'synthesize', 'Alpha', '--from', 'text.md', '--tag', 'ANN', '--tag', 'hnsw', '--json'],
            dir,
        );
        expect(first.code).toBe(0);
        expect((JSON.parse(first.out) as { tags: string[] }).tags).toEqual(['retrieval', 'ann', 'hnsw']);
        expect(tagsBlock(readFileSync(join(dir, 'content', 'a.md'), 'utf8'))).toEqual(['retrieval', 'ann', 'hnsw']);
        const second = await run(
            ['wiki', 'synthesize', 'Alpha', '--from', 'text.md', '--tag', 'ANN', '--tag', 'hnsw', '--json'],
            dir,
        );
        expect(second.code).toBe(0);
        expect((JSON.parse(second.out) as { tags: string[] }).tags).toEqual(['retrieval', 'ann', 'hnsw']);
        expect(tagsBlock(readFileSync(join(dir, 'content', 'a.md'), 'utf8'))).toEqual(['retrieval', 'ann', 'hnsw']);
    });

    it('AC3 --skip-tags writes an empty list on create and says it skipped', async () => {
        const dir = vault({ 'index.md': page('Home', 'x') });
        writeFileSync(join(dir, 'text.md'), 'notes\n');
        const result = await run(
            ['wiki', 'synthesize', 'Agentic Evals', '--from', 'text.md', '--skip-tags', '--json'],
            dir,
        );
        expect(result.code).toBe(0);
        const payload = JSON.parse(result.out) as { path: string; tags: string[]; tagsSkipped: boolean };
        expect(payload.tagsSkipped).toBe(true);
        expect(payload.tags).toEqual([]);
        expect(tagsBlock(readFileSync(join(dir, 'content', payload.path), 'utf8'))).toEqual([]);
    });

    it('AC3 --skip-tags keeps a legacy page’s noncanonical tags verbatim, guarded or not', async () => {
        const dir = vault({
            'guarded.md': page(
                'Guarded',
                'operator prose',
                'tags:\n  - HNSW_Search\n  - "#Legacy"\nuser_edited: true\n',
            ),
            'plain.md': page('Plain', 'body', 'tags:\n  - HNSW_Search\n  - "#Legacy"\n'),
        });
        writeFileSync(join(dir, 'text.md'), 'more\n');
        for (const target of ['Guarded', 'Plain']) {
            const result = await run(['wiki', 'synthesize', target, '--from', 'text.md', '--skip-tags', '--json'], dir);
            expect(result.code).toBe(0);
            expect((JSON.parse(result.out) as { tags: string[] }).tags).toEqual(['HNSW_Search', '#Legacy']);
        }
        expect(tagsBlock(readFileSync(join(dir, 'content', 'guarded.md'), 'utf8'))).toEqual(['HNSW_Search', '#Legacy']);
        expect(tagsBlock(readFileSync(join(dir, 'content', 'plain.md'), 'utf8'))).toEqual(['HNSW_Search', '#Legacy']);
    });

    it('AC3 omitting the flag leaves existing tags untouched and reports tagsSkipped false', async () => {
        const dir = vault({ 'a.md': page('Alpha', 'body', 'tags:\n  - HNSW_Search\n') });
        writeFileSync(join(dir, 'text.md'), 'more\n');
        const result = await run(['wiki', 'synthesize', 'Alpha', '--from', 'text.md', '--json'], dir);
        expect(result.code).toBe(0);
        expect(JSON.parse(result.out)).toMatchObject({ tags: ['HNSW_Search'], tagsSkipped: false });
        expect(tagsBlock(readFileSync(join(dir, 'content', 'a.md'), 'utf8'))).toEqual(['HNSW_Search']);
    });

    it('AC4 refuses --skip-tags with --tag as a usage error before reading material', async () => {
        const dir = vault({ 'index.md': page('Home', 'x') });
        writeFileSync(join(dir, 'text.md'), 'never read\n');
        const before = readFileSync(join(dir, 'content', 'index.md'), 'utf8');
        const result = await run(
            ['wiki', 'synthesize', 'Agentic Evals', '--from', 'text.md', '--tag', 'x', '--skip-tags', '--json'],
            dir,
        );
        expect(result.code).toBe(2);
        expect(result.out + result.err).toContain('--tag');
        expect(result.out + result.err).toContain('--skip-tags');
        expect(existsSync(join(dir, 'content', 'concepts', 'agentic-evals.md'))).toBe(false);
        expect(readFileSync(join(dir, 'content', 'index.md'), 'utf8')).toBe(before);

        let stdinRead = false;
        const outcome = await runSynthesize({
            cwd: dir,
            env: {},
            target: 'Agentic Evals',
            from: '-',
            tags: ['x'],
            skipTags: true,
            readStdin: async () => {
                stdinRead = true;
                return 'text\n';
            },
        });
        expect(outcome.code).toBe(2);
        expect(stdinRead).toBe(false);
    });

    it('AC5 normalises tokens deterministically and collapses duplicates', async () => {
        const dir = vault({ 'index.md': page('Home', 'x') });
        writeFileSync(join(dir, 'text.md'), 'notes\n');
        const create = await run(
            [
                'wiki',
                'synthesize',
                'Agent Skills',
                '--from',
                'text.md',
                '--tag',
                '#Agent Skills',
                '--tag',
                'agent_skills',
                '--tag',
                'Agent  Skills',
                '--tag',
                '评测',
                '--json',
            ],
            dir,
        );
        expect(create.code).toBe(0);
        expect((JSON.parse(create.out) as { tags: string[] }).tags).toEqual(['agent-skills', '评测']);
        const extend = await run(
            [
                'wiki',
                'synthesize',
                'Agent Skills',
                '--from',
                'text.md',
                '--tag',
                '#Agent Skills',
                '--tag',
                'agent_skills',
                '--tag',
                '评测',
                '--json',
            ],
            dir,
        );
        expect(extend.code).toBe(0);
        expect((JSON.parse(extend.out) as { tags: string[] }).tags).toEqual(['agent-skills', '评测']);
        expect(tagsBlock(readFileSync(join(dir, 'content', 'concepts', 'agent-skills.md'), 'utf8'))).toEqual([
            'agent-skills',
            '评测',
        ]);
    });

    it('AC6 fails an unusable token before any file changes', async () => {
        const dir = vault({ 'a.md': page('Alpha', 'body', 'tags:\n  - kept\n') });
        writeFileSync(join(dir, 'text.md'), 'more\n');
        const before = readFileSync(join(dir, 'content', 'a.md'), 'utf8');
        for (const token of ['#', '---', '']) {
            const result = await run(
                ['wiki', 'synthesize', 'Alpha', '--from', 'text.md', '--tag', token, '--json'],
                dir,
            );
            expect(result.code).toBe(2);
            expect(result.out + result.err).toContain(`'${token}'`);
            expect(readFileSync(join(dir, 'content', 'a.md'), 'utf8')).toBe(before);
        }
        expect(existsSync(join(dir, '.kk', 'wiki', 'operations'))).toBe(false);
    });

    it('AC7 groups the tagged page under its tags in MAP.md and finds it by a tag-only term', async () => {
        const dir = vault({ 'index.md': page('Home', '[Alpha](./concepts/alpha.md)') });
        writeFileSync(join(dir, 'text.md'), 'prose without the term\n');
        const created = await run(
            ['wiki', 'synthesize', 'Alpha', '--from', 'text.md', '--tag', 'agent-skills', '--tag', 'evals', '--json'],
            dir,
        );
        expect(created.code).toBe(0);
        const compile = await run(['wiki', 'compile', '--json'], dir);
        expect(compile.code).toBe(0);
        expect(readFileSync(join(dir, 'content', 'MAP.md'), 'utf8')).toContain('(tags: agent-skills, evals)');

        writeFileSync(join(dir, 'text.md'), 'unrelated words\n');
        const tagged = await run(
            ['wiki', 'synthesize', 'Keyboard', '--from', 'text.md', '--tag', 'ziggurat-index', '--json'],
            dir,
        );
        expect(tagged.code).toBe(0);
        const query = await run(['wiki', 'query', 'ziggurat-index', '--json'], dir);
        expect(query.code).toBe(0);
        expect(query.out).toContain('keyboard');
    });

    it('AC8 lint still exits 0 on a vault containing an untagged page', async () => {
        const dir = vault({
            'index.md': page('Home', 'see [Alpha](./concepts/alpha.md)'),
            'concepts/alpha.md': page('Alpha', 'back to [Home](../index.md)'),
        });
        const result = await run(['wiki', 'lint'], dir);
        expect(result.code).toBe(0);
        expect(result.out).toContain('vault is clean');
    });
});

describe('synthesize tag documentation (AC9)', () => {
    const repo = join(import.meta.dir, '..', '..', '..');

    it('documents the flags, payload and authoring expectation in the command surface', () => {
        const design = readFileSync(join(repo, 'docs/04_DESIGN.md'), 'utf8');
        const command = design.split('\n').find((line) => line.startsWith('kk wiki synthesize')) ?? '';
        expect(command).toContain('--tag');
        expect(command).toContain('--skip-tags');
        const section = design.slice(
            design.indexOf('`wiki synthesize` tags'),
            design.indexOf('## 2. Configuration keys'),
        );
        expect(section).toContain('tagsSkipped');
    });

    it('documents authored tags and the explicit opt-out in the authoring skill', () => {
        const skill = readFileSync(join(repo, 'plugins/kk/skills/wiki-authoring/SKILL.md'), 'utf8');
        expect(skill).toContain('--tag');
        expect(skill).toContain('--skip-tags');
    });
});

/** Exact bytes, so the body suffix (line endings, blanks, trailing spaces, EOF state) is observable. */
function rawVault(files: Record<string, string>): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-wiki-tag-')));
    dirs.push(dir);
    for (const [name, body] of Object.entries(files)) {
        const full = join(dir, 'content', name);
        mkdirSync(join(full, '..'), { recursive: true });
        writeFileSync(full, body);
    }
    return dir;
}

const suffixPage = (tags: string[], suffix: string, eol = '\n') =>
    [
        '---',
        'title: Alpha',
        'type: concept',
        ...(tags.length > 0 ? ['tags:', ...tags.map((tag) => `  - ${tag}`)] : []),
        'updated_at: 2026-11-10',
        'user_edited: true',
        'custom_meta:',
        '  nested: 1',
        '---',
    ].join(eol) + suffix;

describe('kk wiki tag (feature I7)', () => {
    it('AC1 lists only untagged non-reserved pages in path order and exits 0 when empty', async () => {
        const dir = rawVault({
            'index.md': '---\ntitle: Home\ntype: index\n---\n\n[Alpha](./concepts/alpha.md)\n',
            'MAP.md': '# MAP\n',
            'log.md': '---\ntitle: Log\ntype: index\n---\n\nentries\n',
            'concepts/alpha.md': page('Alpha', 'body', 'tags:\n  - retrieval\n'),
            'concepts/beta.md': page('Beta', 'body'),
            'entities/zeta.md': page('Zeta', 'body'),
        });
        const result = await run(['wiki', 'tag', '--pending', '--json'], dir);
        expect(result.code).toBe(0);
        expect(JSON.parse(result.out)).toEqual({
            ok: true,
            pages: [
                { path: 'concepts/beta.md', title: 'Beta' },
                { path: 'entities/zeta.md', title: 'Zeta' },
            ],
        });

        const clean = rawVault({ 'a.md': page('Alpha', 'body', 'tags:\n  - x\n') });
        const empty = await run(['wiki', 'tag', '--pending', '--json'], clean);
        expect(empty.code).toBe(0);
        expect(JSON.parse(empty.out)).toEqual({ ok: true, pages: [] });
    });

    it('AC1 refuses mixed pending/edit modes without touching the vault', async () => {
        const dir = rawVault({ 'a.md': page('Alpha', 'body') });
        const before = readFileSync(join(dir, 'content', 'a.md'), 'utf8');
        for (const args of [
            ['wiki', 'tag', 'Alpha', '--pending', '--tag', 'x', '--json'],
            ['wiki', 'tag', '--pending', '--apply', '--json'],
        ]) {
            const result = await run(args, dir);
            expect(result.code).toBe(2);
            expect(result.out).toContain('--pending');
        }
        expect(readFileSync(join(dir, 'content', 'a.md'), 'utf8')).toBe(before);
    });

    it('AC2 stages replacement tags by default and writes nothing', async () => {
        const dir = rawVault({ 'a.md': suffixPage(['old', 'legacy_tag'], '\n\nBody line   \n\n\nno final newline') });
        const before = readFileSync(join(dir, 'content', 'a.md'), 'utf8');
        const result = await run(['wiki', 'tag', 'a.md', '--tag', '#Agent Skills', '--tag', 'evals', '--json'], dir);
        expect(result.code).toBe(0);
        expect(JSON.parse(result.out)).toEqual({
            ok: true,
            path: 'a.md',
            tags: ['agent-skills', 'evals'],
            applied: false,
        });
        expect(readFileSync(join(dir, 'content', 'a.md'), 'utf8')).toBe(before);
        expect(existsSync(join(dir, '.kk', 'wiki', 'operations'))).toBe(false);
    });

    it('AC2 applies replacement tags and preserves every byte after the closing fence', async () => {
        for (const [eol, suffix] of [
            ['\n', '\n\nBody line   \n\n\nno final newline'],
            ['\r\n', '\r\n\r\nCRLF body  \r\n'],
        ] as const) {
            const dir = rawVault({ 'a.md': suffixPage(['old', 'legacy_tag'], suffix, eol) });
            const before = readFileSync(join(dir, 'content', 'a.md'), 'utf8');
            const closing = before.indexOf(`---${eol}`, 4 + before.indexOf('title')) + 3;
            const result = await run(
                ['wiki', 'tag', 'a.md', '--tag', 'agent-skills', '--tag', '评测', '--apply', '--json'],
                dir,
            );
            expect(result.code).toBe(0);
            const payload = JSON.parse(result.out) as { applied: boolean; operationId?: string; tags: string[] };
            expect(payload).toMatchObject({ applied: true, tags: ['agent-skills', '评测'] });
            expect(payload.operationId).toBeString();
            const after = readFileSync(join(dir, 'content', 'a.md'), 'utf8');
            expect(after.slice(after.indexOf(`---${eol}`, 4 + after.indexOf('title')) + 3)).toBe(before.slice(closing));
            expect(after).toContain('updated_at: 2026-11-10');
            expect(after).toContain('user_edited: true');
            expect(after).toContain('custom_meta:');
            expect(tagsBlock(after)).toEqual(['agent-skills', '评测']);
        }
    });

    it('AC3 refuses unknown, reserved, escaping and malformed targets with exit 2 and no writes', async () => {
        const dir = rawVault({
            'index.md': '---\ntitle: Home\ntype: index\n---\n\nbody\n',
            'a.md': page('Alpha', 'body'),
            'broken.md': '---\ntitle: Broken\n---\n\nno type here\n',
        });
        const before = readFileSync(join(dir, 'content', 'a.md'), 'utf8');
        for (const target of [
            'missing.md',
            'index.md',
            '../outside.md',
            'concepts/../../outside.md',
            '/etc/passwd',
            'broken.md',
        ]) {
            const result = await run(['wiki', 'tag', target, '--tag', 'x', '--json'], dir);
            expect(result.code).toBe(2);
            expect(result.out).toContain('error');
        }
        expect(readFileSync(join(dir, 'content', 'a.md'), 'utf8')).toBe(before);
        expect(existsSync(join(dir, '.kk', 'wiki', 'operations'))).toBe(false);
    });

    it('AC3 refuses no page, no tags, --apply alone and unusable tokens with exit 2', async () => {
        const dir = rawVault({ 'a.md': page('Alpha', 'body') });
        const before = readFileSync(join(dir, 'content', 'a.md'), 'utf8');
        for (const args of [
            ['wiki', 'tag', '--tag', 'x', '--json'],
            ['wiki', 'tag', 'a.md', '--json'],
            ['wiki', 'tag', 'a.md', '--apply', '--json'],
            ['wiki', 'tag', 'a.md', '--tag', '#', '--json'],
            ['wiki', 'tag', 'a.md', '--tag', 'x', '--apply', '--tag', '---', '--json'],
        ]) {
            const result = await run(args, dir);
            expect(result.code).toBe(2);
            expect(result.out).toContain('error');
        }
        expect(readFileSync(join(dir, 'content', 'a.md'), 'utf8')).toBe(before);
    });

    it('AC2 reports a human one-liner without --json', async () => {
        const dir = rawVault({ 'a.md': page('Alpha', 'body') });
        const staged = await run(['wiki', 'tag', 'a.md', '--tag', 'agent-skills'], dir);
        expect(staged.code).toBe(0);
        expect(staged.out).toContain('a.md');
        expect(staged.out).toContain('agent-skills');
    });
});

describe('wiki tag documentation (AC2/AC5 review)', () => {
    const repo = join(import.meta.dir, '..', '..', '..');

    it('documents the registered signature, modes, payloads and byte-preservation limit', () => {
        const design = readFileSync(join(repo, 'docs/04_DESIGN.md'), 'utf8');
        const command = design.split('\n').find((line) => line.startsWith('kk wiki tag')) ?? '';
        expect(command).toContain('--pending');
        expect(command).toContain('--apply');
        const section = design.slice(
            design.indexOf('`wiki tag` — shipped'),
            design.indexOf('## 2. Configuration keys'),
        );
        expect(section).toContain('sett');
        expect(section).toContain('--pending');
        expect(section).toContain('operationId');
        expect(section).toContain('exit 2');
    });

    it('keeps the I7 design satellite aligned with the shipped verb', () => {
        const satellite = readFileSync(join(repo, 'docs/design/kk-wiki-tags.md'), 'utf8');
        expect(satellite).toContain('kk wiki tag --pending');
        expect(satellite).toContain("kind: 'wiki-tag'");
    });
});
