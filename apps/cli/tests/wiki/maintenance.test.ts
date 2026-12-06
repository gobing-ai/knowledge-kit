import { afterAll, describe, expect, it } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main } from '../../src/main';
import { runCompile, runGc, runMerge } from '../../src/wiki/maintenance';
import { captureOutput } from '../capture';

/** Feature I1 R10/R11/R14 (task 0358): merge, compile and gc. */

const dirs: string[] = [];
function vault(files: Record<string, string>): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-wiki-maint-')));
    dirs.push(dir);
    for (const [name, body] of Object.entries(files)) {
        const full = join(dir, name);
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

describe('kk wiki compile (CLI)', () => {
    it('writes index.md and MAP.md, then reports an up-to-date second run', async () => {
        const dir = vault({ 'content/concepts/a.md': page('Alpha', 'summary line') });
        const first = await run(['wiki', 'compile', '--json'], dir);
        expect(first.code).toBe(0);
        expect((JSON.parse(first.out) as { written: string[] }).written).toEqual(['index.md', 'MAP.md']);
        const second = await run(['wiki', 'compile'], dir);
        expect(second.out).toContain('already up to date');
        expect(readFileSync(join(dir, 'content/index.md'), 'utf8')).toContain('[Alpha](./concepts/a.md)');
    });

    it('leaves a hand-written type: index page alone, writes MAP.md and reports the skip', async () => {
        const home =
            '---\ntitle: Home\ntype: index\nupdated_at: 2026-11-10\n---\n\nCurated: [Alpha](./concepts/a.md)\n';
        const dir = vault({ 'content/index.md': home, 'content/concepts/a.md': page('Alpha', 'summary line') });
        const first = await run(['wiki', 'compile', '--json'], dir);
        expect(first.code).toBe(0);
        expect(JSON.parse(first.out)).toMatchObject({ written: ['MAP.md'], skipped: ['index.md'] });
        expect(readFileSync(join(dir, 'content/index.md'), 'utf8')).toBe(home);
        const second = await run(['wiki', 'compile'], dir);
        expect(second.out).toContain('skipped: index.md (hand-written type: index page)');
        expect(second.out).toContain('already up to date');
    });

    it('refreshes kk:index marker blocks inside a type: index page and stays idempotent', async () => {
        const home = [
            '---',
            'title: Home',
            'type: index',
            'updated_at: 2026-12-05',
            '---',
            '',
            'Welcome to the vault.',
            '',
            '<!-- kk:index:hubs -->',
            'stale',
            '<!-- kk:index:end -->',
            '',
        ].join('\n');
        const dir = vault({
            'content/index.md': home,
            'content/hubs/core.md':
                '---\ntitle: Core Hub\ntype: hub\nupdated_at: 2026-12-05\n---\n\nCore domain hub.\n',
        });
        const first = await run(['wiki', 'compile', '--json'], dir);
        expect(first.code).toBe(0);
        expect(JSON.parse(first.out)).toMatchObject({ written: ['index.md', 'MAP.md'], skipped: [] });
        const updated = readFileSync(join(dir, 'content/index.md'), 'utf8');
        expect(updated).toContain('Welcome to the vault.');
        expect(updated).toContain('- [Core Hub](./hubs/core.md) — Core domain hub.');

        const second = await run(['wiki', 'compile', '--json'], dir);
        expect(second.code).toBe(0);
        expect(JSON.parse(second.out)).toMatchObject({ written: [], skipped: [] });
    });

    it('reports the planned writes under --dry-run and leaves the vault untouched', async () => {
        const dir = vault({ 'content/concepts/a.md': page('Alpha', 'summary line') });
        const preview = await run(['wiki', 'compile', '--dry-run', '--json'], dir);
        expect(preview.code).toBe(0);
        expect(JSON.parse(preview.out)).toEqual({
            ok: true,
            written: ['index.md', 'MAP.md'],
            skipped: [],
            applied: false,
        });
        expect(existsSync(join(dir, 'content/MAP.md'))).toBe(false);
        expect(existsSync(join(dir, '.kk', 'wiki', 'operations'))).toBe(false);

        const human = await run(['wiki', 'compile', '--dry-run'], dir);
        expect(human.out).toContain('would compile: MAP.md');
        expect(human.out).toContain('dry run — re-run without --dry-run to write');

        // Steady state: a compiled vault has nothing to preview.
        expect((await run(['wiki', 'compile'], dir)).code).toBe(0);
        const settled = await run(['wiki', 'compile', '--dry-run'], dir);
        expect(settled.code).toBe(0);
        expect(settled.out).toContain('already up to date');
    });
});

describe('kk wiki writers (AC1: OKF-compatible default output)', () => {
    it('emits relative Markdown links that the index resolves with no findings', async () => {
        const dir = vault({
            'content/concepts/alpha.md': page('Alpha', 'alpha body'),
            'content/entities/karakeep.md': page('Karakeep', 'captures bookmarks'),
            'content/concepts/gamma.md': page(
                'Gamma',
                'operator links [Alpha](../concepts/alpha.md)',
                'user_edited: true\n',
            ),
            'material.md': 'Karakeep stores captures.\n',
        });
        expect((await run(['wiki', 'synthesize', 'Capture tools', '--from', 'material.md'], dir)).code).toBe(0);
        expect((await run(['wiki', 'summarize', 'concepts/gamma.md', '--from', 'material.md'], dir)).code).toBe(0);
        const merge = await run(['wiki', 'merge', 'concepts/alpha.md', 'entities/karakeep.md', '--json'], dir);
        expect(merge.code).toBe(0);
        expect(JSON.parse(merge.out)).toMatchObject({ guardedInbound: ['concepts/gamma.md'] });

        expect((await run(['wiki', 'compile'], dir)).code).toBe(0);
        const first = readFileSync(join(dir, 'content/index.md'), 'utf8');
        expect((await run(['wiki', 'compile'], dir)).code).toBe(0);
        expect(readFileSync(join(dir, 'content/index.md'), 'utf8')).toBe(first);
        expect(first).toContain('[Karakeep](./entities/karakeep.md)');

        const lint = await run(['wiki', 'lint', '--json'], dir);
        const payload = JSON.parse(lint.out) as { findings: { code: string }[] };
        // The merged source stub is an orphan by design; the link grammar must raise nothing.
        expect(payload.findings.map((finding) => finding.code)).not.toContain('broken-link');
        expect(payload.findings.map((finding) => finding.code)).not.toContain('legacy-format');
        for (const rel of ['concepts/alpha.md', 'concepts/gamma.md', 'entities/karakeep.md', 'index.md']) {
            expect(readFileSync(join(dir, 'content', rel), 'utf8')).not.toContain('[[');
        }
        // The guarded inbound page keeps its exact bytes.
        expect(readFileSync(join(dir, 'content/concepts/gamma.md'), 'utf8')).toContain(
            'operator links [Alpha](../concepts/alpha.md)',
        );
    });
});

describe('kk wiki merge (CLI)', () => {
    it('merges two pages and writes the redirect stub', async () => {
        const dir = vault({
            'content/a.md': page('Alpha', 'alpha body'),
            'content/b.md': page('Beta', 'beta body'),
            'content/c.md': page('Gamma', 'see [Alpha](./a.md)'),
        });
        const result = await run(['wiki', 'merge', 'a.md', 'b.md', '--json'], dir);
        expect(result.code).toBe(0);
        expect(readFileSync(join(dir, 'content/b.md'), 'utf8')).toContain('alpha body');
        expect(readFileSync(join(dir, 'content/b.md'), 'utf8')).toContain('merged_from:');
        expect(readFileSync(join(dir, 'content/a.md'), 'utf8')).toContain('redirect_to: beta');
        expect(readFileSync(join(dir, 'content/c.md'), 'utf8')).toContain('see [Alpha](./b.md)');
    });

    it('refuses a guarded source page with exit 1', async () => {
        const dir = vault({
            'content/a.md': page('Alpha', 'operator', 'user_edited: true\n'),
            'content/b.md': page('Beta', 'beta body'),
        });
        const result = await run(['wiki', 'merge', 'a.md', 'b.md', '--json'], dir);
        expect(result.code).toBe(1);
        expect(result.out).toContain('merge refused');
    });
});

describe('kk wiki gc (CLI)', () => {
    it('prints the plan and deletes nothing without --yes', async () => {
        const dir = vault({ 'content/a.md': page('Alpha', 'x'), 'raw/html/orphan.md': 'y' });
        const result = await run(['wiki', 'gc', '--json'], dir);
        expect(result.code).toBe(0);
        const payload = JSON.parse(result.out) as { plan: { delete: string[] }; deleted: string[] };
        expect(payload.plan.delete).toHaveLength(1);
        expect(payload.deleted).toEqual([]);
        expect(readFileSync(join(dir, 'raw/html/orphan.md'), 'utf8')).toBe('y');
    });

    it('deletes with --yes and skips a declared mirror', async () => {
        const dir = vault({
            'content/a.md': page('Alpha', 'x'),
            'kk.config.json': JSON.stringify({ wiki: { mirrors: ['raw/karakeep'] } }),
            'raw/html/orphan.md': 'y',
            'raw/karakeep/item.md': 'mirror',
        });
        const result = await run(['wiki', 'gc', '--yes', '--json'], dir);
        expect(result.code).toBe(0);
        const payload = JSON.parse(result.out) as { deleted: string[]; plan: { skippedMirrors: string[] } };
        expect(payload.deleted).toHaveLength(1);
        expect(payload.plan.skippedMirrors).toEqual(['raw/karakeep']);
        expect(readFileSync(join(dir, 'raw/karakeep/item.md'), 'utf8')).toBe('mirror');
    });

    it('refuses --yes while a sources entry matches no raw snapshot, deleting nothing', async () => {
        const dir = vault({
            'content/a.md': page(
                'Alpha',
                'x',
                'sources:\n  - id: nosuchsnapshot\n    uri: raw/html/nosuchsnapshot.md\n',
            ),
            'raw/html/orphan.md': 'y',
        });
        const result = await run(['wiki', 'gc', '--yes', '--json'], dir);
        expect(result.code).toBe(1);
        const payload = JSON.parse(result.out) as { ok: boolean; error: string; deleted: string[] };
        expect(payload.ok).toBe(false);
        expect(payload.error).toContain('nosuchsnapshot');
        expect(payload.deleted).toEqual([]);
        expect(readFileSync(join(dir, 'raw/html/orphan.md'), 'utf8')).toBe('y');
    });

    it('exposes outcomes to direct callers and reports config defects', async () => {
        const dir = vault({ 'content/a.md': page('Alpha', 'x') });
        expect((await runMerge({ cwd: dir, env: {}, from: 'a.md', to: 'a.md' })).code).toBe(0);
        expect((await runCompile({ cwd: dir, env: {} })).code).toBe(0);
        expect((await runGc({ cwd: dir, env: {} })).code).toBe(0);
        writeFileSync(join(dir, 'kk.config.json'), '{ bad');
        expect((await runGc({ cwd: dir, env: {} })).code).toBe(1);
    });

    it('preserves nested extension metadata through summarize and passes compile then lint with log.md', async () => {
        const extended = `---
title: Alpha
type: concept
tags:
  - retrieval
sources:
  - id: s1
    uri: raw/url/s1.md
updated_at: 2026-11-10
okf_version: "0.2"
provenance:
  generator: wiki-authoring
  claims:
    - id: c1
      locator: "sec-1"
---

# Alpha

Original body.
`;
        const malformed = '---\ntitle: Broken\ntype: concept\nupdated_at: 2026-11-10\nbad: [1, 2\n---\nkeep bytes\n';
        const dir = vault({
            'content/concepts/alpha.md': extended,
            'content/log.md': '# Operation Log\n\n- 2026-11-30 init\n',
            'raw/url/s1.md': 'snapshot s1\n',
        });
        const summaryPath = join(dir, 'summary.txt');
        writeFileSync(summaryPath, 'Refined summary.');
        const sumResult = await run(['wiki', 'summarize', 'concepts/alpha.md', '--from', summaryPath, '--json'], dir);
        expect(sumResult.code).toBe(0);
        const rewritten = readFileSync(join(dir, 'content/concepts/alpha.md'), 'utf8');
        expect(rewritten).toContain('okf_version: "0.2"');
        expect(rewritten).toContain('generator: wiki-authoring');
        expect(rewritten).toContain('locator: sec-1');

        const compileResult = await run(['wiki', 'compile', '--json'], dir);
        expect(compileResult.code).toBe(0);
        const lintResult = await run(['wiki', 'lint', '--json'], dir);
        expect(lintResult.code).toBe(0);

        // Malformed frontmatter reports diagnostic without rewriting original bytes
        writeFileSync(join(dir, 'content/broken.md'), malformed);
        const badLint = await run(['wiki', 'lint', '--json'], dir);
        expect(badLint.code).toBe(1);
        expect(readFileSync(join(dir, 'content/broken.md'), 'utf8')).toBe(malformed);
    });

    it('recovers an interrupted operation via kk wiki recover without overwriting human edits', async () => {
        const { applyManagedWrites, sha256Hex } = await import('@gobing-ai/kk-wiki');
        const dir = vault({
            'content/a.md': page('Alpha', 'a0'),
            'content/b.md': page('Beta', 'b0'),
        });
        const a0 = readFileSync(join(dir, 'content/a.md'), 'utf8');
        const b0 = readFileSync(join(dir, 'content/b.md'), 'utf8');
        await expect(
            applyManagedWrites({
                vaultRoot: dir,
                contentDir: join(dir, 'content'),
                kind: 'merge',
                operationId: 'op-cli-rec',
                writes: [
                    { path: 'a.md', content: page('Alpha', 'a1'), preimageSha256: sha256Hex(a0) },
                    { path: 'b.md', content: page('Beta', 'b1'), preimageSha256: sha256Hex(b0) },
                ],
                onAfterFileWrite: (idx) => {
                    if (idx === 0) throw new Error('crash');
                },
            }),
        ).rejects.toThrow('crash');

        const rec = await run(['wiki', 'recover', 'op-cli-rec', '--json'], dir);
        expect(rec.code).toBe(0);
        const payload = JSON.parse(rec.out) as { status: string; applied: string[]; skippedAlreadyApplied: string[] };
        expect(payload.status).toBe('completed');
        expect(payload.skippedAlreadyApplied).toEqual(['a.md']);
        expect(payload.applied).toEqual(['b.md']);
        expect(readFileSync(join(dir, 'content/b.md'), 'utf8')).toContain('b1');

        const missing = await run(['wiki', 'recover', 'op-does-not-exist', '--json'], dir);
        expect(missing.code).toBe(1);

        const b1 = readFileSync(join(dir, 'content/b.md'), 'utf8');
        await expect(
            applyManagedWrites({
                vaultRoot: dir,
                contentDir: join(dir, 'content'),
                kind: 'merge',
                operationId: 'op-cli-conflict',
                writes: [
                    { path: 'a.md', content: page('Alpha', 'a2'), preimageSha256: sha256Hex(page('Alpha', 'a1')) },
                    { path: 'b.md', content: page('Beta', 'b2'), preimageSha256: sha256Hex(b1) },
                ],
                onAfterFileWrite: (idx) => {
                    if (idx === 0) throw new Error('crash-2');
                },
            }),
        ).rejects.toThrow('crash-2');
        writeFileSync(join(dir, 'content/b.md'), page('Beta', 'human-edit'));
        const conflicted = await run(['wiki', 'recover', 'op-cli-conflict', '--json'], dir);
        expect(conflicted.code).toBe(1);
        expect(JSON.parse(conflicted.out)).toMatchObject({ ok: false, status: 'conflicted' });

        const { printMaintenanceOutcome, runRecover } = await import('../../src/wiki/maintenance');
        expect((await runRecover({ cwd: dir, env: {}, operationId: '' })).code).toBe(2);
        writeFileSync(join(dir, 'content/broken.md'), '---\ntitle: [bad\n---\nx\n');
        const blockedGc = await runGc({ cwd: dir, env: {}, yes: true });
        expect(blockedGc.code).toBe(1);
        printMaintenanceOutcome(blockedGc, false);
        printMaintenanceOutcome({ ok: true, code: 0, payload: { written: ['index.md'] } }, false);
        printMaintenanceOutcome({ ok: true, code: 0, payload: { written: [] } }, false);
        printMaintenanceOutcome(
            { ok: true, code: 0, payload: { path: 'b.md', redirects: 1, rewritten: ['c.md'] } },
            false,
        );
        printMaintenanceOutcome(
            { ok: true, code: 0, payload: { plan: { delete: ['a'], keep: [], skippedMirrors: ['m'] }, deleted: [] } },
            false,
        );
    });
});
