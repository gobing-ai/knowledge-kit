import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '../..');
// Set KK_UPDATE_WIKI_EVIDENCE=1 on the owning suites to refresh tracked snapshots explicitly.
const EVIDENCE = [
    'apps/cli/tests/artifacts/wiki-normalize-audio/audio-normalization.json',
    'apps/cli/tests/artifacts/wiki-normalize-document/normalization-replay.json',
    'docs/evidence/I5/0486/computation-execution.json',
    'docs/evidence/I5/0487/computation-attestation.json',
    'docs/evidence/I5/0488/computation-reader-flow.json',
];

test('normal wiki evidence replays preserve checked-in evidence bytes', async () => {
    const before = await Promise.all(EVIDENCE.map((path) => Bun.file(join(ROOT, path)).text()));
    const scratch = mkdtempSync(join(tmpdir(), 'kk-wiki-evidence-check-'));
    try {
        const config = join(scratch, 'bunfig.toml');
        // Subprocess coverage is not attributable to this invariant check.
        await Bun.write(config, '[test]\ncoverage = false\n');
        const env = { ...process.env };
        delete env.KK_UPDATE_WIKI_EVIDENCE;
        const child = Bun.spawn(
            [
                'bun',
                `--config=${config}`,
                'test',
                '--timeout',
                '120000',
                'apps/cli/tests/wiki-normalize-audio.e2e.test.ts',
                'apps/cli/tests/wiki-normalize-document.e2e.test.ts',
                'apps/cli/tests/wiki-computation-execution-dogfood.test.ts',
                'apps/cli/tests/wiki-computation-attestation-dogfood.test.ts',
                'apps/cli/tests/board/wiki-computations.test.ts',
            ],
            { cwd: ROOT, env, stdout: 'pipe', stderr: 'pipe' },
        );
        const [exit, stdout, stderr] = await Promise.all([
            child.exited,
            new Response(child.stdout).text(),
            new Response(child.stderr).text(),
        ]);
        expect({ exit, failure: exit === 0 ? '' : `${stdout}\n${stderr}` }).toEqual({ exit: 0, failure: '' });
        const changed: string[] = [];
        for (const [index, path] of EVIDENCE.entries()) {
            if ((await Bun.file(join(ROOT, path)).text()) !== before[index]) changed.push(path);
        }
        expect(changed).toEqual([]);
    } finally {
        rmSync(scratch, { recursive: true, force: true });
    }
}, 180_000);
