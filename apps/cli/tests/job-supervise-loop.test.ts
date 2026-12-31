import { afterAll, describe, expect, it } from 'bun:test';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '@gobing-ai/kk-store';
import { createNodeFileSystem, type PipeProcess } from '@gobing-ai/ts-runtime';
import { resolveJobWorkspace, submitJob, VIDEO_JOB_DEADLINE_MS } from '../src/job';
import { superviseJob } from '../src/job-supervisor';

/**
 * 0464 R3/R6 — the supervision loop itself: spawn the executor child, heartbeat, honour the
 * persisted deadline, refuse a foreign token, and store a terminal state only on fresh output.
 *
 * The child is a `PipeProcess` DOUBLE (a real `kk executor run` is the heavy E2E's job), so every
 * branch below runs in the fast suite: success, missing output, deadline, cancellation via SIGTERM,
 * and a child that dies after the supervisor started.
 */

const dirs: string[] = [];
function tempDir(): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-sup-')));
    dirs.push(dir);
    return dir;
}
afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

/** A fake executor child: writes `content` (when given) and then exits with `code`. */
function fakeChild(options: { content?: string; code?: number; delayMs?: number; pid?: number } = {}): PipeProcess {
    const exit = (async () => {
        if (options.delayMs !== undefined) await Bun.sleep(options.delayMs);
        if (options.content !== undefined) {
            const out = process.env.KK_FAKE_CHILD_OUT;
            if (out !== undefined) await createNodeFileSystem().writeFile(out, options.content);
        }
        return options.code ?? 0;
    })();
    return {
        pid: options.pid ?? 5150,
        stdout: null,
        stderr: null,
        exited: exit,
        writeStdin: () => undefined,
        endStdin: () => undefined,
        kill: () => undefined,
    };
}

async function seed(works: string, key: string, options: { pastDeadline?: boolean } = {}) {
    const fs = createNodeFileSystem();
    const request = join(works, 'request.json');
    await fs.writeFile(request, '{"topic":"t"}');
    const output = join(works, 'content.json');
    const { jobId } = await submitJob({
        kind: 'video-gen',
        requestPath: request,
        outputPath: output,
        worksDir: works,
        key,
        // The parent records the REAL child pid, so the supervisor's own `process.pid` matches it.
        deps: {
            spawnSupervisor: () => process.pid,
            ...(options.pastDeadline === true ? { now: () => Date.now() - VIDEO_JOB_DEADLINE_MS } : {}),
        },
    });
    return { jobId, output };
}

const executorThat = (child: PipeProcess) => ({
    run: async () => ({
        command: 'noop',
        args: [],
        exitCode: 0,
        stdout: '',
        stderr: '',
        durationMs: 0,
    }),
    runStreaming: () => child,
});

describe('superviseJob', () => {
    it('stores succeeded with the bound content_path after a fresh output lands', async () => {
        const works = tempDir();
        const { jobId, output } = await seed(works, 'k-success');
        process.env.KK_FAKE_CHILD_OUT = output;
        const code = await superviseJob({
            kind: 'video-gen',
            jobId,
            worksDir: works,
            token: (await tokenOf(works, jobId)) ?? '',
            deps: { processExecutor: executorThat(fakeChild({ content: '{"body":"ok"}' })) },
        });
        delete process.env.KK_FAKE_CHILD_OUT;
        expect(code).toBe(0);

        const store = await openStore({ path: resolveJobWorkspace(works, 'video-gen').storePath });
        try {
            const row = await store.externalJobs.findByJobId(jobId);
            expect(row?.state).toBe('succeeded');
            expect(row?.executorPid).toBe(5150);
            expect(JSON.parse(row?.outputsJson ?? '{}')).toEqual({ content_path: output });
        } finally {
            await store.close();
        }
    });

    it('fails the job when the executor leaves no fresh Content', async () => {
        const works = tempDir();
        const { jobId } = await seed(works, 'k-no-output');
        const code = await superviseJob({
            kind: 'video-gen',
            jobId,
            worksDir: works,
            token: (await tokenOf(works, jobId)) ?? '',
            deps: { processExecutor: executorThat(fakeChild({ code: 0 })) },
        });
        expect(code).toBe(0);
        const store = await openStore({ path: resolveJobWorkspace(works, 'video-gen').storePath });
        try {
            const row = await store.externalJobs.findByJobId(jobId);
            expect(row?.state).toBe('failed');
            expect(row?.error).toContain('without fresh Content');
        } finally {
            await store.close();
        }
    });

    it('settles past its persisted deadline while the child is still running', async () => {
        const works = tempDir();
        const { jobId } = await seed(works, 'k-deadline', { pastDeadline: true });
        // Submitting two hours "ago" puts the persisted 2 h deadline in the past, so the supervisor's
        // own timer fires on its first tick — the same path a real expired render takes.
        const code = await superviseJob({
            kind: 'video-gen',
            jobId,
            worksDir: works,
            token: (await tokenOf(works, jobId)) ?? '',
            deps: {
                processExecutor: executorThat(fakeChild({ content: '{"body":"late"}', delayMs: 400 })),
                heartbeatMs: 5,
                now: () => Date.now(),
            },
        });
        expect(code).toBe(0);
        const verify = await openStore({ path: resolveJobWorkspace(works, 'video-gen').storePath });
        try {
            const row = await verify.externalJobs.findByJobId(jobId);
            expect(row?.state).toBe('failed');
            expect(row?.error).toContain('deadline exceeded');
        } finally {
            await verify.close();
        }
    }, 20_000);

    it('refuses to supervise a job it does not own, and touches nothing', async () => {
        const works = tempDir();
        const { jobId } = await seed(works, 'k-owner');
        const code = await superviseJob({
            kind: 'video-gen',
            jobId,
            worksDir: works,
            token: 'not-the-token',
            deps: { processExecutor: executorThat(fakeChild({ content: '{}' })) },
        });
        expect(code).toBe(3);
        const store = await openStore({ path: resolveJobWorkspace(works, 'video-gen').storePath });
        try {
            expect((await store.externalJobs.findByJobId(jobId))?.state).toBe('pending');
        } finally {
            await store.close();
        }
    });

    it('exits cleanly for an already-terminal job instead of re-running it', async () => {
        const works = tempDir();
        const { jobId } = await seed(works, 'k-terminal');
        const store = await openStore({ path: resolveJobWorkspace(works, 'video-gen').storePath });
        try {
            await store.externalJobs.finish(jobId, 'failed', { error: 'earlier attempt' });
        } finally {
            await store.close();
        }
        const code = await superviseJob({
            kind: 'video-gen',
            jobId,
            worksDir: works,
            token: (await tokenOf(works, jobId)) ?? '',
            deps: { processExecutor: executorThat(fakeChild({ content: '{"body":"never"}' })) },
        });
        expect(code).toBe(0);
        const verify = await openStore({ path: resolveJobWorkspace(works, 'video-gen').storePath });
        try {
            expect((await verify.externalJobs.findByJobId(jobId))?.error).toBe('earlier attempt');
        } finally {
            await verify.close();
        }
    });

    it('fails closed when the CLI entry cannot be resolved', async () => {
        const works = tempDir();
        const { jobId } = await seed(works, 'k-no-entry');
        const code = await superviseJob({
            kind: 'video-gen',
            jobId,
            worksDir: works,
            token: (await tokenOf(works, jobId)) ?? '',
            deps: { processExecutor: executorThat(fakeChild({ content: '{}' })), cliEntry: '' },
        });
        expect(code).toBe(1);
        const store = await openStore({ path: resolveJobWorkspace(works, 'video-gen').storePath });
        try {
            const row = await store.externalJobs.findByJobId(jobId);
            expect(row?.state).toBe('failed');
            expect(row?.error).toContain('cannot resolve the kk entry');
        } finally {
            await store.close();
        }
    });

    it('reaps the child and settles when SIGTERM arrives mid-render', async () => {
        const works = tempDir();
        const { jobId } = await seed(works, 'k-sigterm');
        const killed: number[] = [];
        const slow = fakeChild({ content: '{"body":"too late"}', delayMs: 5_000, pid: 6161 });
        const running = superviseJob({
            kind: 'video-gen',
            jobId,
            worksDir: works,
            token: (await tokenOf(works, jobId)) ?? '',
            deps: {
                processExecutor: executorThat({ ...slow, kill: (signal) => killed.push(signal === undefined ? 0 : 1) }),
            },
        });
        // Let the supervisor reach its await, then signal it the way `kk job cancel` does.
        await Bun.sleep(150);
        process.emit('SIGTERM');
        expect(await running).toBe(0);
        const store = await openStore({ path: resolveJobWorkspace(works, 'video-gen').storePath });
        try {
            const row = await store.externalJobs.findByJobId(jobId);
            expect(row?.state).toBe('failed');
            expect(row?.error).toContain('cancelled');
        } finally {
            await store.close();
        }
    }, 20_000);

    it('settles a job cancelled before start without ever spawning the executor (AC4: before allocation)', async () => {
        const works = tempDir();
        const { jobId } = await seed(works, 'k-cancel-during');
        let spawned = 0;
        const store = await openStore({ path: resolveJobWorkspace(works, 'video-gen').storePath });
        try {
            await store.externalJobs.requestCancel(jobId, Date.now());
        } finally {
            await store.close();
        }
        const code = await superviseJob({
            kind: 'video-gen',
            jobId,
            worksDir: works,
            token: (await tokenOf(works, jobId)) ?? '',
            deps: {
                processExecutor: {
                    ...executorThat(fakeChild({ content: '{"body":"late"}' })),
                    runStreaming: () => {
                        spawned += 1;
                        return fakeChild({ content: '{"body":"late"}' });
                    },
                },
            },
        });
        expect(code).toBe(0);
        // No executor child means no `colab new`: nothing was allocated, so nothing needs a stop.
        expect(spawned).toBe(0);
        const verify = await openStore({ path: resolveJobWorkspace(works, 'video-gen').storePath });
        try {
            const row = await verify.externalJobs.findByJobId(jobId);
            expect(row?.state).toBe('failed');
            expect(row?.error).toBe('cancelled before start');
            expect(row?.executorPid).toBeNull();
        } finally {
            await verify.close();
        }
    });
});

/** The ownership token the submitter recorded (the supervisor's argv carries it in production). */
async function tokenOf(works: string, jobId: string): Promise<string | undefined> {
    const store = await openStore({ path: resolveJobWorkspace(works, 'video-gen').storePath });
    try {
        return (await store.externalJobs.findByJobId(jobId))?.supervisorToken;
    } finally {
        await store.close();
    }
}
