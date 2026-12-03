import { afterAll, describe, expect, it } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main } from '../../src/main';
import { runSummarize, runSynthesize } from '../../src/wiki/write-verbs';
import { captureOutput } from '../capture';

/** Feature I1 R5/R6/R7/R8/R9/R21 (task 0357): the two model-fed write verbs. */

const dirs: string[] = [];
function vault(files: Record<string, string>): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-wiki-write-cli-')));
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

describe('kk wiki synthesize (CLI)', () => {
    it('creates a page from a file-sourced body and reports it as created', async () => {
        const dir = vault({ 'index.md': page('Home', 'x') });
        writeFileSync(join(dir, 'text.md'), 'HNSW notes.\n');
        const result = await run(['wiki', 'synthesize', 'Vector index', '--from', 'text.md', '--json'], dir);
        expect(result.code).toBe(0);
        const payload = JSON.parse(result.out) as { created: boolean; path: string };
        expect(payload.created).toBe(true);
        expect(readFileSync(join(dir, 'content', payload.path), 'utf8')).toContain('HNSW notes.');
    });

    it('records repeated --source snapshot ids in the page frontmatter', async () => {
        const dir = vault({ 'index.md': page('Home', 'x') });
        mkdirSync(join(dir, 'raw', 'html'), { recursive: true });
        writeFileSync(join(dir, 'raw', 'html', 'abc.md'), 'snapshot\n');
        writeFileSync(join(dir, 'raw', 'html', 'def.md'), 'snapshot\n');
        writeFileSync(join(dir, 'text.md'), 'HNSW notes.\n');
        const result = await run(
            [
                'wiki',
                'synthesize',
                'Vector index',
                '--from',
                'text.md',
                '--source',
                'abc',
                '--source',
                'raw/html/def.md',
                '--json',
            ],
            dir,
        );
        expect(result.code).toBe(0);
        const payload = JSON.parse(result.out) as { path: string };
        expect(readFileSync(join(dir, 'content', payload.path), 'utf8')).toContain(
            'sources:\n  - id: abc\n    uri: raw/html/abc.md\n    snapshotId: abc\n  - id: def\n    uri: raw/html/def.md\n    snapshotId: def\n',
        );
    });

    it('refuses an unresolved --source with exit 2 and writes nothing', async () => {
        const dir = vault({ 'index.md': page('Home', 'x') });
        writeFileSync(join(dir, 'text.md'), 'HNSW notes.\n');
        const result = await run(
            ['wiki', 'synthesize', 'Vector index', '--from', 'text.md', '--source', 'missing', '--json'],
            dir,
        );
        expect(result.code).toBe(2);
        expect(result.out + result.err).toContain("'missing'");
        expect(existsSync(join(dir, 'content', 'concepts', 'vector-index.md'))).toBe(false);
    });

    it('extends an existing page and prints the guard decision', async () => {
        const dir = vault({ 'a.md': page('Alpha', 'intro') });
        writeFileSync(join(dir, 'text.md'), 'more\n');
        const result = await run(['wiki', 'synthesize', 'Alpha', '--from', 'text.md'], dir);
        expect(result.code).toBe(0);
        expect(result.out).toContain('guard: ');
    });

    it('reads stdin and keeps a guarded page body intact', async () => {
        const dir = vault({ 'a.md': page('Alpha', 'operator prose', 'user_edited: true\n') });
        const outcome = await runSynthesize({
            cwd: dir,
            env: {},
            target: 'Alpha',
            from: '-',
            readStdin: async () => 'agent note\n',
        });
        expect(outcome.code).toBe(0);
        expect(outcome.payload).toMatchObject({ guard: 'appended', created: false });
        const text = readFileSync(join(dir, 'content', 'a.md'), 'utf8');
        expect(text).toContain('## AI Updates (');
        expect(text.split('## AI Updates')[0]).toContain('operator prose');
    });

    it('extends an existing page via a content/-prefixed path', async () => {
        const dir = vault({ 'concepts/existing-page.md': page('Existing', 'intro') });
        writeFileSync(join(dir, 'text.md'), 'more\n');
        const result = await run(
            ['wiki', 'synthesize', 'content/concepts/existing-page.md', '--from', 'text.md', '--json'],
            dir,
        );
        expect(result.code).toBe(0);
        expect(JSON.parse(result.out)).toMatchObject({ created: false, path: 'concepts/existing-page.md' });
        expect(readFileSync(join(dir, 'content', 'concepts', 'existing-page.md'), 'utf8')).toContain('more');
    });

    it('exits 2 for a path-shaped target with no page and writes nothing', async () => {
        const dir = vault({ 'a.md': page('Alpha', 'intro') });
        writeFileSync(join(dir, 'text.md'), 'more\n');
        const result = await run(['wiki', 'synthesize', 'concepts/missing.md', '--from', 'text.md', '--json'], dir);
        expect(result.code).toBe(2);
        expect(JSON.parse(result.out)).toMatchObject({ error: "no page at 'concepts/missing.md'" });
        expect(existsSync(join(dir, 'content', 'concepts', 'missing.md'))).toBe(false);
    });

    it('exits 1 for a config defect', async () => {
        const dir = vault({ 'a.md': page('Alpha', 'x') });
        writeFileSync(join(dir, 'kk.config.json'), JSON.stringify({ wiki: { nope: 1 } }));
        const result = await run(['wiki', 'synthesize', 'Alpha', '--from', '-', '--json'], dir);
        expect(result.code).toBe(1);
        expect(result.out).toContain('unsupported key');
    });

    it('places --section material under the matching heading and reports the section', async () => {
        const dir = vault({ 'a.md': page('Alpha', 'intro\n\n## Mechanism\n\nkept\n\n## Later\n\ntail') });
        writeFileSync(join(dir, 'text.md'), 'more\n');
        const result = await run(
            ['wiki', 'synthesize', 'Alpha', '--from', 'text.md', '--section', 'Mechanism', '--json'],
            dir,
        );
        expect(result.code).toBe(0);
        expect(JSON.parse(result.out)).toMatchObject({ guard: 'clean', created: false, section: 'Mechanism' });
        const text = readFileSync(join(dir, 'content', 'a.md'), 'utf8');
        expect(text.indexOf('more')).toBeGreaterThan(text.indexOf('## Mechanism'));
        expect(text.indexOf('more')).toBeLessThan(text.indexOf('## Later'));
    });

    it('reports the dated AI Updates section in the JSON payload without --section', async () => {
        const dir = vault({ 'a.md': page('Alpha', 'intro') });
        writeFileSync(join(dir, 'text.md'), 'more\n');
        const result = await run(['wiki', 'synthesize', 'Alpha', '--from', 'text.md', '--json'], dir);
        expect(result.code).toBe(0);
        const payload = JSON.parse(result.out) as { section: string };
        expect(payload.section.startsWith('AI Updates (')).toBe(true);
    });
});

describe('kk wiki summarize (CLI)', () => {
    it('places a summary into an existing page', async () => {
        const dir = vault({ 'a.md': page('Alpha', 'body') });
        writeFileSync(join(dir, 'text.md'), 'short summary\n');
        const result = await run(['wiki', 'summarize', 'a.md', '--from', 'text.md', '--json'], dir);
        expect(result.code).toBe(0);
        expect(JSON.parse(result.out)).toMatchObject({ guard: 'clean', links: 0 });
        expect(readFileSync(join(dir, 'content', 'a.md'), 'utf8')).toContain('## Summary');
    });

    it('exits 1 when the target page does not exist', async () => {
        const dir = vault({ 'a.md': page('Alpha', 'body') });
        writeFileSync(join(dir, 'text.md'), 'x\n');
        const result = await run(['wiki', 'summarize', 'missing.md', '--from', 'text.md', '--json'], dir);
        expect(result.code).toBe(1);
        expect(result.out).toContain("no page at 'missing.md'");
    });

    it('prints the missing-page error on stderr when --json is omitted', async () => {
        const dir = vault({ 'a.md': page('Alpha', 'body') });
        writeFileSync(join(dir, 'text.md'), 'x\n');
        const result = await run(['wiki', 'summarize', 'missing.md', '--from', 'text.md'], dir);
        expect(result.code).toBe(1);
        expect(result.err).toContain("no page at 'missing.md'");
    });

    it('exposes outcomes to direct callers', async () => {
        const dir = vault({ 'a.md': page('Alpha', 'body') });
        writeFileSync(join(dir, 'text.md'), 'summary\n');
        const outcome = await runSummarize({ cwd: dir, env: {}, target: 'a.md', from: 'text.md' });
        expect(outcome.ok).toBe(true);
    });
});
