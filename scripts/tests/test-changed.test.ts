/**
 * 0383 — the changed-scope test run must not write the repo-wide coverage corpus.
 *
 * Failures enumerated before the implementation:
 *  1. The scoped run writes `.coverage/` at the repo root and the next gate's coverage rule reads a
 *     partial lcov, failing every untouched file.
 *  2. Numbers from two different scopes accumulate in one directory.
 *  3. An empty workspace argument still launches a test run.
 */

import { describe, expect, it } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { CHANGED_SCOPE_TIMEOUT_MS, main, SCOPED_COVERAGE_DIR, testArgv } from '../test-changed';
import { captureMain, captureSpawn } from './capture-output';

describe('test-changed (0383 R3)', () => {
    it('sends coverage to a scratch directory, never to the repo-wide corpus', () => {
        const argv = testArgv(['tests/a.test.ts'], '/tmp/scratch-cov');
        expect(argv).toContain('--coverage-dir=/tmp/scratch-cov');
        expect(argv.join(' ')).not.toContain('--coverage-dir=.coverage');
        expect(SCOPED_COVERAGE_DIR).not.toBe('.coverage');
        // The spawn-heavy suites the light gate selects share one process: their default budget must
        // not be bun's 5s (2026-11-27, task 0457 — four different cases timed out across runs).
        expect(argv).toContain(`--timeout`);
        expect(argv[argv.indexOf('--timeout') + 1]).toBe(String(CHANGED_SCOPE_TIMEOUT_MS));
    });

    it('refuses an empty workspace instead of running the whole suite', () => {
        const empty = captureMain(() => main(['']));
        expect(empty.code).toBe(2);
        expect(empty.stderr).toContain('usage:');
        const missing = captureMain(() => main([]));
        expect(missing.code).toBe(2);
        expect(missing.stderr).toContain('usage:');
    });

    it('clears a previous scoped corpus so two scopes never mix, then runs in the workspace', () => {
        const root = mkdtempSync(join(tmpdir(), 'kk-test-changed-'));
        const workspace = join(root, 'w');
        mkdirSync(join(workspace, 'tests'), { recursive: true });
        writeFileSync(
            join(workspace, 'tests', 'ok.test.ts'),
            "import { expect, it } from 'bun:test';\nit('passes', () => expect(1).toBe(1));\n",
        );
        const stale = resolve(root, SCOPED_COVERAGE_DIR);
        mkdirSync(stale, { recursive: true });
        writeFileSync(join(stale, 'lcov.info'), 'stale\n');

        const output = { stdout: '', stderr: '' };
        const code = main(['w', 'tests/ok.test.ts'], root, captureSpawn(output));
        expect(code).toBe(0);
        expect(output.stdout + output.stderr).toContain('1 pass');
        expect(output.stdout + output.stderr).toContain('0 fail');
        rmSync(root, { recursive: true, force: true });
    }, 60_000);

    it('isolates SPUR_PROJECTS_FILE and SPUR_SLASH_COMMANDS_FILE when unset and removes the scratch dir', () => {
        const prevProjects = process.env.SPUR_PROJECTS_FILE;
        const prevSlash = process.env.SPUR_SLASH_COMMANDS_FILE;
        delete process.env.SPUR_PROJECTS_FILE;
        delete process.env.SPUR_SLASH_COMMANDS_FILE;
        let spawnedEnv: Record<string, string | undefined> = {};
        try {
            const code = main(['scripts', 'tests/test-changed.test.ts'], process.cwd(), ((
                _cmd: string[],
                options: { env: Record<string, string | undefined> },
            ) => {
                spawnedEnv = options.env;
                expect(spawnedEnv.SPUR_PROJECTS_FILE).toBeDefined();
                expect(spawnedEnv.SPUR_SLASH_COMMANDS_FILE).toBeDefined();
                expect(existsSync(dirname(spawnedEnv.SPUR_PROJECTS_FILE ?? ''))).toBe(true);
                return { exitCode: 0 } as ReturnType<typeof Bun.spawnSync>;
            }) as typeof Bun.spawnSync);
            expect(code).toBe(0);
            expect(existsSync(dirname(spawnedEnv.SPUR_PROJECTS_FILE ?? ''))).toBe(false);
        } finally {
            if (prevProjects === undefined) delete process.env.SPUR_PROJECTS_FILE;
            else process.env.SPUR_PROJECTS_FILE = prevProjects;
            if (prevSlash === undefined) delete process.env.SPUR_SLASH_COMMANDS_FILE;
            else process.env.SPUR_SLASH_COMMANDS_FILE = prevSlash;
        }
    });
});
