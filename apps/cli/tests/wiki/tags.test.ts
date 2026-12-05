import { afterAll, describe, expect, it } from 'bun:test';
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    realpathSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { acquireVaultLock } from '@gobing-ai/kk-wiki';
import { createNodeFileSystem, type FileSystem } from '@gobing-ai/ts-runtime';
import { main } from '../../src/main';
import { runTag } from '../../src/wiki/tags';
import { captureOutput } from '../capture';

/**
 * Feature I7 / ADR-068 (task 0493 R4): the two write-safety paths of `kk wiki tag` that a
 * green-path CLI test cannot force — a preimage race and a held vault lock.
 *
 * The wrapper only interleaves a raw-file edit; `applyManagedWrites`, `renderPage` and the real
 * lock are the production ones.
 */

const dirs: string[] = [];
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

/** Frontmatter `tags` block exactly as rendered, so order and quoting are both observable. */
function tagsBlock(text: string): string[] {
    const block = /^tags:\n((?: {2}- .*\n)*)/m.exec(text)?.[1] ?? '';
    return block
        .split('\n')
        .filter((line) => line.startsWith('  - '))
        .map((line) => line.slice(4).replace(/^"(.*)"$/, '$1'));
}

const PAGE = '---\ntitle: Alpha\ntype: concept\ntags:\n  - old\nupdated_at: 2026-11-10\n---\n\nbody line   \n\n\ntail';

function vault(): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-wiki-tag-safe-')));
    dirs.push(dir);
    mkdirSync(join(dir, 'content'), { recursive: true });
    writeFileSync(join(dir, 'content', 'a.md'), PAGE);
    return dir;
}

/** Reads pass through; the first read of the target page writes an interleaved edit to disk. */
function racingFileSystem(targetPath: string, interleave: string): FileSystem {
    const base = createNodeFileSystem();
    let reads = 0;
    return {
        ...base,
        readFile: async (path: string) => {
            const text = await base.readFile(path);
            // Read 1 is the index build, read 2 is the planning read the preimage digest comes from.
            if (path.endsWith(targetPath) && ++reads === 2) await base.writeFile(path, interleave);
            return text;
        },
    } as FileSystem;
}

describe('kk wiki tag write safety', () => {
    it('exits 1 on a preimage race and keeps the intervening bytes', async () => {
        const dir = vault();
        const interleaved = '---\ntitle: Alpha\ntype: concept\nupdated_at: 2026-12-01\n---\n\noperator edit\n';
        const outcome = await runTag({
            cwd: dir,
            env: {},
            target: 'a.md',
            tags: ['agent-skills'],
            apply: true,
            fileSystem: racingFileSystem('content/a.md', interleaved),
        });
        expect(outcome.code).toBe(1);
        const payload = outcome.payload as { error: string; operationId?: string; conflicts?: unknown[] };
        expect(payload.operationId).toBeString();
        expect(payload.conflicts?.length).toBe(1);
        expect(readFileSync(join(dir, 'content', 'a.md'), 'utf8')).toBe(interleaved);
    });

    it('exits 1 when another operation holds the vault lock', async () => {
        const dir = vault();
        const handle = await acquireVaultLock(dir, 'test-holder', 'op-held');
        try {
            const outcome = await runTag({ cwd: dir, env: {}, target: 'a.md', tags: ['agent-skills'], apply: true });
            expect(outcome.code).toBe(1);
            expect((outcome.payload as { error: string }).error).toContain('lock');
            expect(readFileSync(join(dir, 'content', 'a.md'), 'utf8')).toBe(PAGE);
        } finally {
            await handle.release();
        }
    });
});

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

    it('AC1 prints the pending page list and an empty human report after tagging', async () => {
        const dir = rawVault({ 'a.md': page('Alpha', 'body') });
        const pending = await run(['wiki', 'tag', '--pending'], dir);
        expect(pending.code).toBe(0);
        expect(pending.out).toContain('1 untagged page(s):');
        expect(pending.out).toContain('a.md — Alpha');
        expect((await run(['wiki', 'tag', 'a.md', '--tag', 'x', '--apply'], dir)).code).toBe(0);
        const empty = await run(['wiki', 'tag', '--pending'], dir);
        expect(empty.code).toBe(0);
        expect(empty.out).toContain('no untagged pages');
    });

    it('AC3 reports invalid vault configuration with exit 1 and leaves pages unchanged', async () => {
        const dir = rawVault({ 'a.md': page('Alpha', 'body') });
        const before = readFileSync(join(dir, 'content', 'a.md'), 'utf8');
        writeFileSync(join(dir, 'kk.config.json'), JSON.stringify({ wiki: { unsupported: true } }));
        const result = await run(['wiki', 'tag', 'a.md', '--tag', 'x', '--apply', '--json'], dir);
        expect(result.code).toBe(1);
        expect(result.out).toContain('unsupported key wiki.unsupported');
        expect(readFileSync(join(dir, 'content', 'a.md'), 'utf8')).toBe(before);
        expect(existsSync(join(dir, '.kk', 'wiki', 'operations'))).toBe(false);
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

    it('AC2 preserves explicit false metadata and BOM while replacing tags', async () => {
        const original = `\uFEFF${suffixPage(['old'], '\n\nBody  \n\ntail').replace('user_edited: true', 'user_edited: false')}`;
        const dir = rawVault({ 'a.md': original });
        const result = await run(['wiki', 'tag', 'a.md', '--tag', 'new', '--apply', '--json'], dir);
        expect(result.code).toBe(0);
        const after = readFileSync(join(dir, 'content', 'a.md'), 'utf8');
        expect(after.startsWith('\uFEFF')).toBe(true);
        expect(after).toContain('user_edited: false\n');
        expect(after.slice(after.indexOf('\n---') + 4)).toBe(original.slice(original.indexOf('\n---') + 4));
        expect(tagsBlock(after)).toEqual(['new']);
    });

    it('AC2 resolves an absolute path inside a nested folder named content without selecting another page', async () => {
        const dir = rawVault({
            'a.md': page('Root', 'root body'),
            'content/a.md': page('Nested', 'nested body'),
        });
        const rootBefore = readFileSync(join(dir, 'content', 'a.md'), 'utf8');
        const target = join(dir, 'content', 'content', 'a.md');
        const result = await run(['wiki', 'tag', target, '--tag', 'nested', '--apply', '--json'], dir);
        expect(result.code).toBe(0);
        expect(JSON.parse(result.out)).toMatchObject({ path: 'content/a.md', tags: ['nested'], applied: true });
        expect(readFileSync(join(dir, 'content', 'a.md'), 'utf8')).toBe(rootBefore);
        expect(tagsBlock(readFileSync(target, 'utf8'))).toEqual(['nested']);
    });

    it('AC3 refuses a symlink outside content in both preview and apply modes', async () => {
        const dir = rawVault({ 'a.md': page('Alpha', 'body') });
        const outside = join(dir, 'outside.md');
        const original = page('Outside', 'outside body');
        writeFileSync(outside, original);
        symlinkSync(outside, join(dir, 'content', 'escape.md'));
        for (const apply of [[], ['--apply']]) {
            const result = await run(['wiki', 'tag', 'escape.md', '--tag', 'x', ...apply, '--json'], dir);
            expect(result.code).toBe(2);
            expect(result.out).toContain('escapes vault root');
        }
        expect(readFileSync(outside, 'utf8')).toBe(original);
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
