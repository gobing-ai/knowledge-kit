import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main } from '../../src/main';
import { runLint } from '../../src/wiki/lint';
import { captureOutput } from '../capture';

/** Feature I1 R13/R23 (task 0356): `kk wiki lint` findings and exit code. */

const dirs: string[] = [];
function vault(files: Record<string, string>): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-wiki-lint-cli-')));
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

describe('kk wiki lint (CLI)', () => {
    it('exits 0 and prints a clean vault', async () => {
        const dir = vault({
            'index.md': page('Home', '[A](./a.md)'),
            'a.md': page('A', 'back to [Home](./index.md)'),
        });
        const result = await run(['wiki', 'lint'], dir);
        expect(result.code).toBe(0);
        expect(result.out).toContain('vault is clean');
        expect(result.out).toContain('tags: 0/2 pages tagged');
    });

    it('flags a stale compiled MAP.md and reports tag coverage without failing on it', async () => {
        const tagged = '---\ntitle: Tagged\ntype: concept\ntags:\n  - x\nupdated_at: 2026-11-10\n---\n\n[A](./a.md)\n';
        const dir = vault({
            'MAP.md': '# MAP\n\nRouting table: page type and tags.\n',
            'a.md': page('A', '[Tagged](./tagged.md)'),
            'tagged.md': tagged,
        });
        const result = await run(['wiki', 'lint', '--json'], dir);
        expect(result.code).toBe(1);
        const payload = JSON.parse(result.out) as {
            findings: { code: string; path: string; line: number; message: string }[];
            tagCoverage: unknown;
        };
        expect(payload.findings).toEqual([
            {
                code: 'stale-compiled',
                path: 'MAP.md',
                line: 1,
                message: 'compiled routing table is stale; run `kk wiki compile`',
            },
        ]);
        expect(payload.tagCoverage).toEqual({ pages: 2, tagged: 1, untagged: 1 });
        const human = await run(['wiki', 'lint'], dir);
        expect(human.out).toContain('tags: 1/2 pages tagged');
        expect(human.out).toContain('MAP.md:1 stale-compiled');

        // Compiling the same vault clears the finding and leaves the pages alone.
        expect((await run(['wiki', 'compile'], dir)).code).toBe(0);
        const after = await run(['wiki', 'lint', '--json'], dir);
        expect(after.code).toBe(0);
        expect((JSON.parse(after.out) as { findings: unknown[] }).findings).toEqual([]);
    });

    it('fails an untagged page only under --strict-tags, naming the backfill verb', async () => {
        const dir = vault({
            'index.md': page('Home', '[A](./a.md)', 'tags:\n  - home\n'),
            'a.md': page('A', '[Home](./index.md) and [B](./b.md)', 'tags:\n  - x\n'),
            'b.md': page('B', '[Home](./index.md)'),
        });
        const lenient = await run(['wiki', 'lint', '--json'], dir);
        expect(lenient.code).toBe(0);
        expect((JSON.parse(lenient.out) as { tagCoverage: unknown }).tagCoverage).toEqual({
            pages: 3,
            tagged: 2,
            untagged: 1,
        });

        const strict = await run(['wiki', 'lint', '--strict-tags', '--json'], dir);
        expect(strict.code).toBe(1);
        expect(JSON.parse(strict.out).findings).toEqual([
            { code: 'untagged', path: 'b.md', line: 1, message: 'no tags; run `kk wiki tag --pending --json`' },
        ]);
        expect((await run(['wiki', 'lint', '--strict-tags'], dir)).out).toContain('b.md:1 untagged');

        // The gate clears the moment the page is tagged.
        expect((await run(['wiki', 'tag', 'b.md', '--tag', 'y', '--apply'], dir)).code).toBe(0);
        expect((await run(['wiki', 'lint', '--strict-tags'], dir)).code).toBe(0);
    });

    it('exits 1 listing each finding with its path and line', async () => {
        const dir = vault({ 'a.md': page('A', 'see [Missing](./missing.md)') });
        const result = await run(['wiki', 'lint'], dir);
        expect(result.code).toBe(1);
        expect(result.out).toContain('a.md:');
        expect(result.out).toContain('broken-link');
    });

    it('prints one JSON document with the findings and page count', async () => {
        const dir = vault({ 'a.md': page('A', 'see [Missing](./missing.md)') });
        const result = await run(['wiki', 'lint', '--json'], dir);
        expect(result.code).toBe(1);
        const payload = JSON.parse(result.out) as { ok: boolean; pages: number; findings: { code: string }[] };
        expect(payload.ok).toBe(false);
        expect(payload.pages).toBe(1);
        expect(payload.findings.map((finding) => finding.code)).toContain('broken-link');
    });

    it('reports a config error as exit 1', async () => {
        const dir = vault({});
        writeFileSync(join(dir, 'kk.config.json'), JSON.stringify({ wiki: { nope: true } }));
        const result = await run(['wiki', 'lint', '--json'], dir);
        expect(result.code).toBe(1);
        expect(result.out).toContain('unsupported key wiki.nope');
    });

    it('exposes the outcome to direct callers', async () => {
        const dir = vault({ 'a.md': page('A', 'x') });
        const outcome = await runLint({ cwd: dir, env: {} });
        expect(outcome.code).toBe(1);
    });

    it('reports a sources entry matching no raw snapshot as dead-source (R: bug C)', async () => {
        const dir = vault({
            'a.md': '---\ntitle: A\ntype: concept\nupdated_at: 2026-11-10\nsources:\n  - id: nosuchsnapshot\n    uri: raw/html/nosuchsnapshot.md\n---\n\nx\n',
        });
        mkdirSync(join(dir, 'raw/html'), { recursive: true });
        writeFileSync(join(dir, 'raw/html/real123.md'), 'x');
        const result = await run(['wiki', 'lint'], dir);
        expect(result.code).toBe(1);
        expect(result.out).toContain('dead-source');
        expect(result.out).toContain('nosuchsnapshot');
    });

    it('passes a page whose sources reference an existing snapshot id', async () => {
        const dir = vault({
            'index.md': page('Home', 'see [A](./a.md)'),
            'a.md': '---\ntitle: A\ntype: concept\nupdated_at: 2026-11-10\nsources:\n  - id: real123\n    uri: raw/html/real123.md\n---\n\n[Home](./index.md)\n',
        });
        mkdirSync(join(dir, 'raw/html'), { recursive: true });
        writeFileSync(join(dir, 'raw/html/real123.md'), 'x');
        const result = await run(['wiki', 'lint'], dir);
        expect(result.code).toBe(0);
        expect(result.out).toContain('vault is clean');
    });
});
