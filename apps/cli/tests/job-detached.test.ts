import { describe, expect, it } from 'bun:test';
import { type DetachedSupervisorArgs, launchDetachedSupervisor, supervisorArgv } from '../src/job-detached';

/**
 * 0464 R3 — the detached launch contract: argv only (never a shell string), and a hard refusal when
 * the CLI entry cannot be resolved. The heavy E2E owns the real detached child.
 */

const ARGS: DetachedSupervisorArgs = {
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
