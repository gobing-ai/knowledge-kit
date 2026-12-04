import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNodeFileSystem, type FileSystem } from '@gobing-ai/ts-runtime';
import { main } from '../../src/main';
import { printLinkOutcome, runLink, type WikiLinkOutcome } from '../../src/wiki/link';
import { captureOutput } from '../capture';

/** Feature I1 R12/R22 (task 0356): `kk wiki link` report and `--fix`. */

const dirs: string[] = [];
function vault(files: Record<string, string>): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-wiki-link-cli-')));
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

const fixture = {
    'k.md': page('Karakeep', 'captures bookmarks'),
    'b.md': page('Beta', 'Karakeep stores captures.'),
};

describe('kk wiki link (CLI)', () => {
    it('reports the mention without editing the file', async () => {
        const dir = vault(fixture);
        const before = readFileSync(join(dir, 'content', 'b.md'), 'utf8');
        const result = await run(['wiki', 'link'], dir);
        expect(result.code).toBe(0);
        expect(result.out).toContain('Karakeep -> [Karakeep](./k.md)');
        expect(readFileSync(join(dir, 'content', 'b.md'), 'utf8')).toBe(before);
    });

    it('injects the relative Markdown link with --fix and names the changed page', async () => {
        const dir = vault(fixture);
        const result = await run(['wiki', 'link', '--fix'], dir);
        expect(result.code).toBe(0);
        expect(result.out).toContain('linked: b.md');
        expect(readFileSync(join(dir, 'content', 'b.md'), 'utf8')).toContain('[Karakeep](./k.md)');
    });

    it('records the fix as one recoverable operation under the vault lock', async () => {
        const dir = vault(fixture);
        const result = await run(['wiki', 'link', '--fix', '--json'], dir);
        const payload = JSON.parse(result.out) as { operationId?: string };
        expect(payload.operationId).toBeDefined();
        const opsDir = join(dir, '.kk', 'wiki', 'operations');
        expect(readdirSync(opsDir)).toEqual([payload.operationId as string]);
        expect(readdirSync(join(opsDir, payload.operationId as string))).toEqual(['manifest.json']);
    });

    it('refuses a guarded page without writing it', async () => {
        const dir = vault({
            'k.md': page('Karakeep', 'captures bookmarks'),
            'b.md': page('Beta', 'Karakeep stores captures.', 'user_edited: true\n'),
        });
        const before = readFileSync(join(dir, 'content', 'b.md'), 'utf8');
        const result = await run(['wiki', 'link', '--fix'], dir);
        expect(result.code).toBe(0);
        expect(result.out).toContain('guard: b.md');
        expect(readFileSync(join(dir, 'content', 'b.md'), 'utf8')).toBe(before);
    });

    it('prints one JSON document in both modes', async () => {
        const dir = vault(fixture);
        const report = await run(['wiki', 'link', '--json'], dir);
        expect((JSON.parse(report.out) as { mentions: unknown[] }).mentions).toHaveLength(1);
        const fixed = await run(['wiki', 'link', '--fix', '--json'], dir);
        expect((JSON.parse(fixed.out) as { changed: string[] }).changed).toEqual(['b.md']);
    });

    it('refuses a guarded page in the JSON payload without writing it', async () => {
        const dir = vault({
            'k.md': page('Karakeep', 'captures bookmarks'),
            'b.md': page('Beta', 'Karakeep stores captures.', 'user_edited: true\n'),
        });
        const before = readFileSync(join(dir, 'content', 'b.md'), 'utf8');
        const report = await run(['wiki', 'link', '--fix', '--json'], dir);
        expect((JSON.parse(report.out) as { refused: string[] }).refused).toEqual(['b.md']);
        expect(readFileSync(join(dir, 'content', 'b.md'), 'utf8')).toBe(before);
    });

    it('prints `no unlinked mentions` for a fix pass with nothing to link', async () => {
        const dir = vault({ 'k.md': page('Karakeep', 'captures bookmarks') });
        const result = await run(['wiki', 'link', '--fix'], dir);
        expect(result.code).toBe(0);
        expect(result.out).toContain('no unlinked mentions');
    });

    it('reports a concurrent edit as exit 1 with the recoverable operation id', async () => {
        const dir = vault(fixture);
        const fs = createNodeFileSystem();
        let reads = 0;
        const racing: FileSystem = {
            ...fs,
            readFile: async (path: string) => {
                if (path.endsWith('/content/b.md')) reads += 1;
                // Reads: index build → plan preimage → guarded preimage check. The third sees a
                // hand edit that landed between planning and apply.
                if (path.endsWith('/content/b.md') && reads === 3) {
                    return page('Beta', 'Karakeep stores captures, edited by hand.');
                }
                return fs.readFile(path);
            },
        };
        const outcome = await runLink({ cwd: dir, env: {}, fix: true, fileSystem: racing });
        expect(outcome.code).toBe(1);
        const payload = outcome.payload as { error: string; operationId: string; conflicts: string[] };
        expect(payload.conflicts).toEqual(['b.md']);
        expect(payload.error).toContain(`kk wiki recover ${payload.operationId}`);
        expect(readFileSync(join(dir, 'content', 'b.md'), 'utf8')).toContain('Karakeep stores captures.');
    });

    it('prints a payload error to stderr in text mode', () => {
        const capture = captureOutput();
        const outcome: WikiLinkOutcome = { ok: false, code: 1, payload: { error: 'bad config' } };
        try {
            printLinkOutcome(outcome, false);
        } finally {
            capture.restore();
        }
        expect(capture.readErr()).toContain('kk.wiki.link: bad config');
    });

    it('reports a config error as exit 1 for direct callers', async () => {
        const dir = vault(fixture);
        writeFileSync(join(dir, 'kk.config.json'), '{ bad json');
        const outcome = await runLink({ cwd: dir, env: {} });
        expect(outcome.code).toBe(1);
    });
});
