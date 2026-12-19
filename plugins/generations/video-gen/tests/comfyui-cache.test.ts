import { describe, expect, it } from 'bun:test';
import { join } from 'node:path';
import { videoGenTestEnv } from '../../../../scripts/tests/video-gen-env';
import { runtimeRunProcess } from '../src/process';

/**
 * D91 R6 (0458) — the ComfyUI Drive cache provisioner runs its own fixture suite: `populate` resumes
 * from Drive's confirmed offset after a dropped chunk, `restore` installs verified bytes into a fresh
 * runtime and refuses a corrupt object, and the manifest refuses unsafe paths, unknown fields and bad
 * digests. The fixture uses tiny payloads and an in-memory Drive, so no network or quota is involved.
 *
 * Heavy tier (it spawns the plugin's `uv` environment), registered in `scripts/test-suites.ts`.
 */
const PLUGIN_ROOT = join(import.meta.dir, '..');
const REPO_ROOT = join(import.meta.dir, '..', '..', '..', '..');

describe('ComfyUI model cache (python fixture)', () => {
    it('passes the populate/restore fixture suite', async () => {
        const result = await runtimeRunProcess(
            [
                'uv',
                'run',
                '--project',
                PLUGIN_ROOT,
                '--offline',
                '--no-dev',
                'python',
                '-m',
                'unittest',
                'discover',
                '-s',
                'python/tests',
                '-p',
                'test_*.py',
                '-v',
            ],
            // The suite's discovery path is plugin-relative; run it from the plugin, not the repo root.
            { timeoutMs: 300_000, cwd: PLUGIN_ROOT, env: videoGenTestEnv(REPO_ROOT) },
        );
        // One assertion on the outcome, one on the scenario count: a silently skipped suite would
        // otherwise read as green. The suites are the cache fixture (0458) and the H3 worker (0459).
        const output = `${result.stderr}${result.stdout}`;
        expect(output).toContain('OK');
        expect(result.code).toBe(0);
        const ran = /Ran (\d+) tests/.exec(output);
        expect(ran).not.toBeNull();
        expect(Number(ran?.[1])).toBeGreaterThanOrEqual(14);
    }, 300_000);
});
