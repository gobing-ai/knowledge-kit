import { describe, expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Every shipped workflow must pass `spur workflow validate` against the INSTALLED spur.
 * Spur tightens its validator between releases (e.g. 1233 R1 completion contracts); per-workflow
 * shape tests read YAML text and cannot see that, which is how kk-daily-ai-voice went invalid
 * unnoticed. Heavy tier (`*-installed.test.ts`): spawns the real `spur` binary.
 */
const repoRoot = join(import.meta.dir, '../../..');
const workflowsDir = join(repoRoot, 'plugins/kk/workflows');
const files = readdirSync(workflowsDir).filter((f) => f.endsWith('.yaml'));

describe('shipped workflows validate against installed spur', () => {
    test('workflow directory is not empty', () => {
        expect(files.length).toBeGreaterThan(0);
    });

    for (const file of files) {
        test(file, () => {
            const proc = Bun.spawnSync(['spur', 'workflow', 'validate', join(workflowsDir, file), '--json'], {
                // decision catalogs (plugins/kk/decisions) resolve from the project root
                cwd: repoRoot,
            });
            const out = proc.stdout.toString();
            const result = JSON.parse(out) as { valid?: boolean; errors?: string[] };
            expect({ file, valid: result.valid, errors: result.errors ?? [] }).toEqual({
                file,
                valid: true,
                errors: [],
            });
        }, 30_000);
    }
});
