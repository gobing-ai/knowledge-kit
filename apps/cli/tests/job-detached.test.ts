import { describe, expect, it } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type DetachedSupervisorArgs, launchDetachedSupervisor, supervisorArgv } from '../src/job-detached';

/**
 * 0464 R3 — the detached launch contract: argv only (never a shell string), and a hard refusal when
 * the CLI entry cannot be resolved. The heavy E2E owns the real detached child.
 */

const ARGS: DetachedSupervisorArgs = {
    kind: 'video-gen',
    jobId: 'vg-1234',
    worksDir: '/works',
    token: 'token-5678',
    logPath: '/works/external-jobs/video-gen/vg-1234/executor.log',
};

describe('supervisor argv (no shell string)', () => {
    it('names the hidden verb, the job, the works root and the ownership token', () => {
        const argv = supervisorArgv(ARGS, '/pkg/dist/index.js');
        expect(argv).toEqual([
            '/pkg/dist/index.js',
            'job',
            '__supervise',
            'video-gen',
            'vg-1234',
            '--works-dir',
            '/works',
            '--token',
            'token-5678',
        ]);
        // argv only: a path or token containing a space or a metacharacter is never reinterpreted.
        const nasty = supervisorArgv({ ...ARGS, worksDir: '/wo rks; rm -rf /' }, '/pkg/dist/index.js');
        expect(nasty).toContain('/wo rks; rm -rf /');
        expect(nasty.every((part) => typeof part === 'string')).toBe(true);
    });

    it('refuses to launch when the CLI entry cannot be resolved', () => {
        const original = process.argv[1] ?? '';
        try {
            // `process.argv[1]` is how the launcher finds the CLI; an empty one must not spawn.
            process.argv[1] = '';
            expect(() => launchDetachedSupervisor(ARGS)).toThrow(/cannot resolve the kk entry/);
        } finally {
            process.argv[1] = original;
        }
    });
});

describe('detached launch (real child)', () => {
    it('starts an unreferenced child with stdin closed and its output redirected to the run log', async () => {
        const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-detached-')));
        // A stand-in CLI entry: it prints one line and exits, so the launch is proven without running
        // a supervisor. `process.argv[1]` is how the launcher finds the entry.
        const entry = join(dir, 'entry.ts');
        writeFileSync(entry, "process.stdout.write('supervisor-booted\\n');\n");
        const logPath = join(dir, 'executor.log');
        const original = process.argv[1] ?? '';
        let pid: number | undefined;
        try {
            process.argv[1] = entry;
            pid = launchDetachedSupervisor({ ...ARGS, logPath });
        } finally {
            process.argv[1] = original;
        }
        expect(pid).toBeGreaterThan(0);

        // The log is the child's stdout, written by the child, not by this process.
        const deadline = Date.now() + 10_000;
        while (Date.now() < deadline) {
            if (existsSync(logPath) && readFileSync(logPath, 'utf-8').includes('supervisor-booted')) break;
            await Bun.sleep(50);
        }
        expect(readFileSync(logPath, 'utf-8')).toContain('supervisor-booted');
        rmSync(dir, { recursive: true, force: true });
    }, 20_000);
});
