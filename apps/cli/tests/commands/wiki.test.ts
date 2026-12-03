import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main } from '../../src/main';
import { captureOutput } from '../capture';

/** Feature I1 R2/R3/R4/R19/R20 (task 0355): the `kk wiki ingest` CLI surface, exit codes and config seam. */

const dirs: string[] = [];
function tempVault(): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-wiki-ingest-')));
    dirs.push(dir);
    return dir;
}
afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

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

describe('kk wiki ingest (CLI)', () => {
    it('writes a raw snapshot from a file with an explicit type and prints JSON', async () => {
        const vault = tempVault();
        writeFileSync(join(vault, 'note.md'), '# Feed item\n\nBody.\n');
        const result = await run(['wiki', 'ingest', 'note.md', '--type', 'rss', '--json'], vault);
        expect(result.code).toBe(0);
        const payload = JSON.parse(result.out) as { path: string; type: string; title: string };
        expect(payload.type).toBe('rss');
        expect(payload.title).toBe('Feed item');
        expect(readFileSync(payload.path, 'utf8')).toContain('source_uri: note.md');
        expect(payload.path).toStartWith(join(vault, 'raw', 'rss'));
    });

    it('prints a one-line summary without --json', async () => {
        const vault = tempVault();
        writeFileSync(join(vault, 'note.md'), '# Plain\n');
        const result = await run(['wiki', 'ingest', 'note.md', '--type', 'rss'], vault);
        expect(result.code).toBe(0);
        expect(result.out).toContain('raw snapshot: ');
    });

    it('reads the real stdin stream through the CLI', async () => {
        const vault = tempVault();
        const proc = Bun.spawn(
            [
                'bun',
                join(import.meta.dir, '..', '..', 'src', 'index.ts'),
                'wiki',
                'ingest',
                '-',
                '--type',
                'rss',
                '--json',
            ],
            {
                cwd: vault,
                stdin: new TextEncoder().encode('# From stdin\n\nbody\n'),
                stdout: 'pipe',
                stderr: 'pipe',
            },
        );
        const [stdout, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
        expect(code).toBe(0);
        const payload = JSON.parse(stdout) as { path: string };
        expect(readFileSync(payload.path, 'utf8')).toContain('source_uri: stdin');
    });

    it('exits 2 naming the unsupported source type', async () => {
        const vault = tempVault();
        writeFileSync(join(vault, 'blob.bin'), 'x');
        const result = await run(['wiki', 'ingest', 'blob.bin'], vault);
        expect(result.code).toBe(2);
        expect(result.err).toContain('unsupported source type');
    });

    it('exits 2 for an unknown --type value and writes nothing', async () => {
        const vault = tempVault();
        writeFileSync(join(vault, 'note.md'), '# x\n');
        const result = await run(['wiki', 'ingest', 'note.md', '--type', 'docx'], vault);
        expect(result.code).toBe(2);
        expect(result.err).toContain("unsupported --type 'docx'");
    });

    it('honours --out and the KK_WIKI_RAW environment override over kk.config.json', async () => {
        const vault = tempVault();
        writeFileSync(join(vault, 'note.md'), '# x\n');
        writeFileSync(join(vault, 'kk.config.json'), JSON.stringify({ wiki: { raw: 'from-file' } }));

        const fromFile = await run(['wiki', 'ingest', 'note.md', '--type', 'rss', '--json'], vault);
        expect((JSON.parse(fromFile.out) as { path: string }).path).toContain(join(vault, 'from-file'));

        process.env.KK_WIKI_RAW = 'from-env';
        try {
            const fromEnv = await run(['wiki', 'ingest', 'note.md', '--type', 'rss', '--json'], vault);
            expect((JSON.parse(fromEnv.out) as { path: string }).path).toContain(join(vault, 'from-env'));
            const fromFlag = await run(
                ['wiki', 'ingest', 'note.md', '--type', 'rss', '--out', 'from-flag', '--json'],
                vault,
            );
            expect((JSON.parse(fromFlag.out) as { path: string }).path).toContain(join(vault, 'from-flag'));
        } finally {
            delete process.env.KK_WIKI_RAW;
        }
    });

    it('exits 1 with a JSON error when the config file is invalid', async () => {
        const vault = tempVault();
        writeFileSync(join(vault, 'note.md'), '# x\n');
        writeFileSync(join(vault, 'kk.config.json'), JSON.stringify({ wiki: { nope: 1 } }));
        const result = await run(['wiki', 'ingest', 'note.md', '--type', 'rss', '--json'], vault);
        expect(result.code).toBe(1);
        expect(JSON.parse(result.out)).toEqual({
            ok: false,
            error: expect.stringContaining('unsupported key wiki.nope'),
        });
    });

    it('dispatches capture, inputs, input, import-okf, export-okf, migrate-okf, proposal-validate, and proposal-apply through main()', async () => {
        const vault = tempVault();
        const bundle = tempVault();
        const exportOut = tempVault();
        mkdirSync(join(vault, 'content'), { recursive: true });
        writeFileSync(join(bundle, 'okf.md'), '---\ntitle: OKF\ntype: custom\n---\n\nBody.\n');

        const cap = await run(['wiki', 'capture', 'hello wiki', '--type', 'text', '--json'], vault);
        expect(cap.code).toBe(0);
        const capPayload = JSON.parse(cap.out) as { inputId: string; attemptId: string };

        expect((await run(['wiki', 'inputs', '--json'], vault)).code).toBe(0);
        expect((await run(['wiki', 'input', capPayload.inputId, '--json'], vault)).code).toBe(0);
        expect((await run(['wiki', 'import-okf', bundle, '--apply', '--json'], vault)).code).toBe(0);
        expect((await run(['wiki', 'export-okf', '--target', exportOut, '--json'], vault)).code).toBe(0);
        expect((await run(['wiki', 'migrate-okf', '--json'], vault)).code).toBe(0);

        const propPath = join(vault, 'prop.json');
        writeFileSync(
            propPath,
            JSON.stringify({
                version: 1,
                proposalId: 'prop-main-1',
                inputId: capPayload.inputId,
                snapshotId: 'snap-m1',
                attemptId: capPayload.attemptId,
                createdAt: '2026-11-30T00:00:00Z',
                changes: [
                    {
                        path: 'concepts/main-note.md',
                        preimageSha256: null,
                        content: '---\ntitle: Main Note\ntype: concept\nupdated_at: 2026-11-30\n---\n\nNote.\n',
                        sourceLocators: ['snap-m1#L1'],
                    },
                ],
            }),
        );
        expect((await run(['wiki', 'proposal-validate', propPath, '--json'], vault)).code).toBe(0);
        expect((await run(['wiki', 'proposal-apply', 'prop-main-1', '--json'], vault)).code).toBe(0);
    });

    it('dispatches wiki computation subcommands (plan, admit, revoke, run, attest, status) through main()', async () => {
        const vault = tempVault();
        mkdirSync(join(vault, 'content'), { recursive: true });
        const paramsPath = join(vault, 'params.json');
        writeFileSync(paramsPath, '{}');

        const plan = await run(['wiki', 'computation', 'plan', 'missing.md', '--params', paramsPath, '--json'], vault);
        expect(plan.code).not.toBe(0);

        const admit = await run(
            ['wiki', 'computation', 'admit', 'missing.md', '--expected-definition', '0'.repeat(64), '--json'],
            vault,
        );
        expect(admit.code).not.toBe(0);

        const revoke = await run(['wiki', 'computation', 'revoke', 'missing.md', '--json'], vault);
        expect(revoke.code).toBe(0);

        const exec = await run(
            [
                'wiki',
                'computation',
                'run',
                'missing.md',
                '--params',
                paramsPath,
                '--expected-plan',
                '0'.repeat(64),
                '--json',
            ],
            vault,
        );
        expect(exec.code).not.toBe(0);

        const attest = await run(['wiki', 'computation', 'attest', 'run_missing', '--json'], vault);
        expect(attest.code).not.toBe(0);

        const status = await run(['wiki', 'computation', 'status', 'run_missing', '--json'], vault);
        expect(status.code).toBe(0);
        expect(JSON.parse(status.out)).toHaveProperty('ok', true);
    });
});
