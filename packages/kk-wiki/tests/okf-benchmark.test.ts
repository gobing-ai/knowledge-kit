import { afterAll, describe, expect, it } from 'bun:test';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { OkfBenchmarkArtifact } from './fixtures/okf-benchmark-runner';

const dirs: string[] = [];
function tempDir(prefix: string): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
    dirs.push(dir);
    return dir;
}
afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

const RUNNER = join(import.meta.dir, 'fixtures', 'okf-benchmark-runner.ts');
const COMMITTED = join(import.meta.dir, 'artifacts', 'wiki-okf-default', 'benchmark.json');

function expectArtifact(artifact: OkfBenchmarkArtifact): void {
    expect(artifact.schemaVersion).toBe(1);
    expect(artifact.pageCount).toBe(200);
    expect(artifact.findings).toBe(0);
    expect(artifact.linkCount).toBeGreaterThan(0);
    expect(artifact.runs).toBe(5);
    expect(artifact.buildVaultIndexMs).toBeGreaterThan(0);
    expect(artifact.lintPagesMs).toBeGreaterThan(0);
    expect(artifact.resolveLinksMs).toBeGreaterThan(0);
    expect(artifact.environment.bun).toBeString();
    expect(artifact.environment.platform).toBeString();
    expect(artifact.environment.arch).toBeString();
}

describe('wiki OKF hot-path benchmark (task 0491)', () => {
    it('spawns the seeded 200-page runner into a temp dir and validates the artifact', () => {
        const outDir = tempDir('kk-okf-benchmark-out-');

        const proc = Bun.spawnSync(['bun', RUNNER, '--out', outDir], { stdout: 'pipe', stderr: 'pipe' });
        if (proc.exitCode !== 0) {
            throw new Error(`benchmark runner failed: ${new TextDecoder().decode(proc.stderr)}`);
        }

        const artifact = JSON.parse(readFileSync(join(outDir, 'benchmark.json'), 'utf8')) as OkfBenchmarkArtifact;
        expectArtifact(artifact);
        expect(JSON.parse(new TextDecoder().decode(proc.stdout))).toMatchObject({
            pageCount: artifact.pageCount,
            findings: 0,
        });
    });

    it('keeps the committed benchmark artifact valid and deterministic', () => {
        const committed = JSON.parse(readFileSync(COMMITTED, 'utf8')) as OkfBenchmarkArtifact;

        expectArtifact(committed);
        // The generator is seeded: the page graph is identical on every machine.
        expect(committed.linkCount).toBe(996);
    });
});
