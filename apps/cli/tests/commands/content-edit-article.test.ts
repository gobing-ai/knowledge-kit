/**
 * G88/0564 — `kk article edit` end to end against the real binary (feature R7).
 *
 * Failure list (every refusal leaves the draft byte-identical and creates no `edits/` entry):
 * 1. a news artifact id (`article`, `script`) on the article noun is refused as unknown;
 * 2. a slug that is not a lowercase slug, and a slug with no run folder, are refused;
 * 3. a stale `--base-sha` is refused with the current sha;
 * 4. a frozen article bundle (`4-publish/bundle.json` carrying `contentType`) is refused;
 * 5. a successful edit writes exactly the locale draft and backs up the old bytes; a revert restores them.
 */

import { describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const REPO = resolve(import.meta.dir, '../../../..');
const CLI_ENTRY = join(REPO, 'apps/cli/src/index.ts');
const SLUG = 'a2ui-intro';
const TEST_TIMEOUT = 60_000;

interface Fixture {
    root: string;
    runDir: string;
    config: string;
    draft: string;
    draftJa: string;
}

function fixture(): Fixture {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'kk-article-edit-')));
    const runDir = join(root, 'works', 'kk-article-generate', SLUG);
    const config = join(root, 'config.yaml');
    mkdirSync(runDir, { recursive: true });
    mkdirSync(join(root, 'home'), { recursive: true });
    writeFileSync(config, ['works_dir: works', 'store:', `  db_path: ${join(root, 'kk.db')}`, ''].join('\n'));
    const draft = join(runDir, '3-draft-draft-article.md');
    const draftJa = join(runDir, '3-draft-draft-article.ja.md');
    writeFileSync(draft, '# A2UI\n\nEnglish draft.\n');
    writeFileSync(draftJa, '# A2UI\n\n日本語の下書き。\n');
    return { root, runDir, config, draft, draftJa };
}

function kk(fx: Fixture, args: string[], stdin?: string) {
    const child = Bun.spawnSync([process.execPath, CLI_ENTRY, ...args], {
        cwd: fx.root,
        stdin: stdin === undefined ? 'ignore' : new TextEncoder().encode(stdin),
        stdout: 'pipe',
        stderr: 'pipe',
        env: { ...(process.env as Record<string, string>), HOME: join(fx.root, 'home'), KK_CONFIG: fx.config },
    });
    return { code: child.exitCode ?? 1, out: child.stdout?.toString() ?? '', err: child.stderr?.toString() ?? '' };
}

function shaOf(path: string): string {
    return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function backups(fx: Fixture): string[] {
    const dir = join(fx.runDir, 'edits');
    return existsSync(dir) ? readdirSync(dir).sort() : [];
}

function edit(fx: Fixture, artifact: string, sha: string, slug = SLUG) {
    return kk(
        fx,
        ['article', 'edit', '--slug', slug, '--artifact', artifact, '--from-file', '-', '--base-sha', sha],
        '# A2UI\n\n修正済み。\n',
    );
}

describe('kk article edit (R7)', () => {
    it(
        'replaces the locale draft, backs up the old bytes, and a revert restores them',
        () => {
            const fx = fixture();
            const before = readFileSync(fx.draftJa, 'utf8');
            const english = readFileSync(fx.draft, 'utf8');
            const result = edit(fx, 'draft-ja', shaOf(fx.draftJa));
            expect(result.code).toBe(0);
            const record = JSON.parse(result.out.trim().split('\n').at(-1) ?? '{}') as {
                backup: string;
                sha256: string;
            };
            expect(readFileSync(fx.draftJa, 'utf8')).toBe('# A2UI\n\n修正済み。\n');
            expect(record.sha256).toBe(shaOf(fx.draftJa));
            expect(readFileSync(record.backup, 'utf8')).toBe(before);
            expect(readFileSync(fx.draft, 'utf8')).toBe(english);
            expect(backups(fx)).toEqual([expect.stringMatching(/-draft-ja\.md$/)]);

            const revert = kk(fx, ['article', 'edit', '--slug', SLUG, '--artifact', 'draft-ja', '--revert']);
            expect(revert.code).toBe(0);
            expect(readFileSync(fx.draftJa, 'utf8')).toBe(before);
        },
        TEST_TIMEOUT,
    );
});

describe('kk article edit refusals change nothing (R7)', () => {
    const refused = (fx: Fixture, result: { code: number; err: string }, code: string) => {
        expect(result.code).not.toBe(0);
        expect(result.err).toContain(code);
        expect(backups(fx)).toEqual([]);
    };

    it(
        'refuses a news artifact id on the article noun',
        () => {
            const fx = fixture();
            refused(fx, edit(fx, 'article', shaOf(fx.draft)), 'news.edit.artifact.unknown');
            refused(fx, edit(fx, 'script', shaOf(fx.draft)), 'news.edit.artifact.unknown');
        },
        TEST_TIMEOUT,
    );

    it(
        'refuses a malformed slug and a slug with no run folder',
        () => {
            const fx = fixture();
            refused(fx, edit(fx, 'draft', shaOf(fx.draft), '../a2ui-intro'), 'news.edit.day.invalid');
            refused(fx, edit(fx, 'draft', shaOf(fx.draft), 'missing-run'), 'news.edit.source.unreadable');
        },
        TEST_TIMEOUT,
    );

    it(
        'refuses a stale base sha with the current sha',
        () => {
            const fx = fixture();
            const before = readFileSync(fx.draft, 'utf8');
            const result = edit(fx, 'draft', 'a'.repeat(64));
            refused(fx, result, 'news.edit.base-sha.mismatch');
            expect(result.err).toContain(`current=${shaOf(fx.draft)}`);
            expect(readFileSync(fx.draft, 'utf8')).toBe(before);
        },
        TEST_TIMEOUT,
    );

    it(
        'refuses a frozen article bundle',
        () => {
            const fx = fixture();
            mkdirSync(join(fx.runDir, '4-publish'), { recursive: true });
            writeFileSync(join(fx.runDir, '4-publish', 'bundle.json'), '{"contentType":"itc"}');
            const before = readFileSync(fx.draft, 'utf8');
            refused(fx, edit(fx, 'draft', shaOf(fx.draft)), 'news.edit.frozen');
            expect(readFileSync(fx.draft, 'utf8')).toBe(before);
        },
        TEST_TIMEOUT,
    );

    it(
        'registers --slug on kk article edit',
        () => {
            const fx = fixture();
            const help = kk(fx, ['article', 'edit', '--help']);
            expect(help.code).toBe(0);
            expect(help.out).toContain('--slug');
            expect(help.out).toContain('draft|draft-ja|draft-zh');
            expect(help.out).not.toContain('--run-date');
        },
        TEST_TIMEOUT,
    );
});
