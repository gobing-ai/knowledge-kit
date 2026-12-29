import { afterAll, describe, expect, it } from 'bun:test';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '@gobing-ai/kk-store';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';
import {
    CANCEL_SETTLE_WAIT_MS,
    cancelJob,
    JobUsageError,
    reconcile,
    requestHash,
    resolveJobWorkspace,
    SUPERVISOR_STALE_MS,
    statusJob,
    submitJob,
    VIDEO_JOB_PROVIDER,
} from '../src/job';
import { main } from '../src/main';
import { captureOutput } from './capture';

/**
 * 0464 R1/R2/R6 — the `kk job` core: submitter election, durable identity, status mapping and
 * cancellation reconciliation. The argv/exit-code surface lives in `tests/commands/job.test.ts`.
 */

const tempDirs: string[] = [];
function tempWorks(): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-job-')));
    tempDirs.push(dir);
    return dir;
}

afterAll(() => {
    for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

/** Run `kk …` in-process, returning the exit code plus the captured stdout/stderr. */
async function run(args: string[]): Promise<{ code: number; out: string; err: string }> {
    const capture = captureOutput();
    try {
        const code = await main(['node', 'kk', ...args]);
        return { code, out: capture.read(), err: capture.readErr() };
    } finally {
        capture.restore();
    }
}

/** A request payload the executor contract accepts (the shape only matters for hashing here). */
function writeRequest(worksDir: string): string {
    const path = join(worksDir, 'request.json');
    createNodeFileSystem().writeFile(path, JSON.stringify({ topic: 'daily', run: 1 }));
    return path;
}

/** Every public call must leave exactly one parseable JSON object on stdout. */
function onlyJsonObject(out: string): Record<string, unknown> {
    const trimmed = out.trim();
    const first = trimmed.indexOf('{');
    const last = trimmed.lastIndexOf('}');
    expect(first).toBeGreaterThanOrEqual(0);
    expect(trimmed.slice(0, first).trim()).toBe('');
    expect(trimmed.slice(last + 1).trim()).toBe('');
    return JSON.parse(trimmed.slice(first, last + 1)) as Record<string, unknown>;
}

describe('kk job — caller errors exit 2 without spawning', () => {
    it('refuses a submit with no SPUR_JOB_KEY', async () => {
        const works = tempWorks();
        const request = writeRequest(works);
        const result = await run([
            'job',
            'submit',
            'video-gen',
            '--in',
            request,
            '--out',
            join(works, 'content.json'),
            '--works-dir',
            works,
        ]);
        expect(result.code).toBe(2);
        expect(onlyJsonObject(result.out).error).toContain('SPUR_JOB_KEY');
    });

    it('refuses an unknown kind', async () => {
        const works = tempWorks();
        const result = await run(['job', 'status', 'image-gen', 'abc', '--works-dir', works]);
        expect(result.code).toBe(2);
        expect(onlyJsonObject(result.out).error).toContain('unknown job kind');
        expect(result.err).toContain('kk.job.status.failed');
    });

    it('refuses a relative --works-dir', async () => {
        const works = tempWorks();
        const request = writeRequest(works);
        const result = await run([
            'job',
            'submit',
            'video-gen',
            '--in',
            request,
            '--out',
            join(works, 'content.json'),
            '--works-dir',
            '.',
        ]);
        expect(result.code).toBe(2);
        expect(onlyJsonObject(result.out).error).toContain('absolute');
    });

    it('refuses malformed request JSON and a missing request file', async () => {
        const works = tempWorks();
        const bad = join(works, 'bad.json');
        createNodeFileSystem().writeFile(bad, '{ not json');
        const malformed = await submitJob({
            kind: 'video-gen',
            requestPath: bad,
            outputPath: join(works, 'content.json'),
            worksDir: works,
            key: 'k-bad',
            deps: { spawnSupervisor: () => 1 },
        }).catch((error: unknown) => error);
        expect(malformed).toBeInstanceOf(JobUsageError);

        const missing = await submitJob({
            kind: 'video-gen',
            requestPath: join(works, 'nope.json'),
            outputPath: join(works, 'content.json'),
            worksDir: works,
            key: 'k-missing',
            deps: { spawnSupervisor: () => 1 },
        }).catch((error: unknown) => error);
        expect(missing).toBeInstanceOf(JobUsageError);
    });

    it('refuses --in and --out that resolve to the same path', async () => {
        const works = tempWorks();
        const request = writeRequest(works);
        process.env.SPUR_JOB_KEY = 'key-alias';
        const result = await run([
            'job',
            'submit',
            'video-gen',
            '--in',
            request,
            '--out',
            request,
            '--works-dir',
            works,
        ]);
        delete process.env.SPUR_JOB_KEY;
        expect(result.code).toBe(2);
        expect(onlyJsonObject(result.out).error).toContain('must differ');
    });

    it('refuses an unknown job id for status and cancel', async () => {
        const works = tempWorks();
        const status = await run(['job', 'status', 'video-gen', 'vg-nope', '--works-dir', works]);
        expect(status.code).toBe(2);
        expect(onlyJsonObject(status.out).error).toContain('unknown video-gen job');
        const cancel = await run(['job', 'cancel', 'video-gen', 'vg-nope', '--works-dir', works]);
        expect(cancel.code).toBe(2);
    });
});

describe('kk job — submitter election', () => {
    it('elects one submitter per key, snapshots the request, and never respawns on a replay', async () => {
        const works = tempWorks();
        const request = writeRequest(works);
        const output = join(works, 'content.json');
        const spawned: string[] = [];
        const deps = {
            spawnSupervisor: (args: { jobId: string }) => {
                spawned.push(args.jobId);
                return 4_000;
            },
        };

        const first = await submitJob({
            kind: 'video-gen',
            requestPath: request,
            outputPath: output,
            worksDir: works,
            key: 'k-1',
            deps,
        });
        expect(first.provider).toBe(VIDEO_JOB_PROVIDER);
        expect(first.jobId.startsWith('vg-')).toBe(true);

        const replay = await submitJob({
            kind: 'video-gen',
            requestPath: request,
            outputPath: output,
            worksDir: works,
            key: 'k-1',
            deps,
        });
        expect(replay.jobId).toBe(first.jobId);
        expect(spawned).toHaveLength(1);

        const workspace = resolveJobWorkspace(works, 'video-gen');
        const snapshot = join(workspace.jobDir, first.jobId, 'request.json');
        expect(createNodeFileSystem().exists(snapshot)).toBe(true);
        // The child reads the immutable snapshot, never the caller's mutable path.
        const store = await openStore({ path: workspace.storePath });
        try {
            const row = await store.externalJobs.findByJobId(first.jobId);
            expect(row?.requestPath).toBe(snapshot);
            expect(row?.requestHash).toBe(requestHash(createNodeFileSystem().readFile(request) as string));
            expect(row?.supervisorPid).toBe(4_000);
            expect(row?.state).toBe('pending');
        } finally {
            await store.close();
        }
    });

    it('refuses a repeated key whose payload changed, without spawning or rewriting the row', async () => {
        const works = tempWorks();
        const request = writeRequest(works);
        const output = join(works, 'content.json');
        const spawned: string[] = [];
        const deps = {
            spawnSupervisor: () => {
                spawned.push('x');
                return 4_100;
            },
        };
        const first = await submitJob({
            kind: 'video-gen',
            requestPath: request,
            outputPath: output,
            worksDir: works,
            key: 'k-2',
            deps,
        });

        const otherOutput = join(works, 'other.json');
        const mismatch = await submitJob({
            kind: 'video-gen',
            requestPath: request,
            outputPath: otherOutput,
            worksDir: works,
            key: 'k-2',
            deps,
        }).catch((error: unknown) => error);
        expect(mismatch).toBeInstanceOf(JobUsageError);
        expect(spawned).toHaveLength(1);

        const store = await openStore({ path: resolveJobWorkspace(works, 'video-gen').storePath });
        try {
            const row = await store.externalJobs.findByJobId(first.jobId);
            expect(row?.outputPath).toBe(output);
        } finally {
            await store.close();
        }
    });

    it('records a failed job when the supervisor cannot start', async () => {
        const works = tempWorks();
        const request = writeRequest(works);
        const failed = await submitJob({
            kind: 'video-gen',
            requestPath: request,
            outputPath: join(works, 'content.json'),
            worksDir: works,
            key: 'k-3',
            deps: {
                spawnSupervisor: () => {
                    throw new Error('spawn refused');
                },
            },
        }).catch((error: unknown) => error);
        expect(failed).toBeInstanceOf(Error);

        const store = await openStore({ path: resolveJobWorkspace(works, 'video-gen').storePath });
        try {
            const row = await store.externalJobs.findByKey('k-3');
            expect(row?.state).toBe('failed');
            expect(row?.error).toContain('supervisor failed to start');
        } finally {
            await store.close();
        }
    });
});

describe('kk job — status and cancellation', () => {
    /** Seed a running job whose supervisor is this test process (alive, so no reconciliation). */
    async function seedRunning(works: string, key: string, supervisorPid = process.pid): Promise<string> {
        const request = writeRequest(works);
        const { jobId } = await submitJob({
            kind: 'video-gen',
            requestPath: request,
            outputPath: join(works, 'content.json'),
            worksDir: works,
            key,
            deps: { spawnSupervisor: () => supervisorPid },
        });
        return jobId;
    }

    it('reports pending/running as pending or running without reconciling a live supervisor', async () => {
        const works = tempWorks();
        const jobId = await seedRunning(works, 'k-status');
        const status = await statusJob({ kind: 'video-gen', jobId, worksDir: works });
        expect(status.state).toBe('pending');

        const store = await openStore({ path: resolveJobWorkspace(works, 'video-gen').storePath });
        try {
            await store.externalJobs.markRunning(jobId, Date.now());
        } finally {
            await store.close();
        }
        const running = await statusJob({ kind: 'video-gen', jobId, worksDir: works });
        expect(running.state).toBe('running');
        expect(running.message).toBe('render in progress');
    });

    it('returns the bound outputs of a succeeded job', async () => {
        const works = tempWorks();
        const jobId = await seedRunning(works, 'k-outputs');
        const output = join(works, 'content.json');
        const store = await openStore({ path: resolveJobWorkspace(works, 'video-gen').storePath });
        try {
            await store.externalJobs.finish(jobId, 'succeeded', {
                outputsJson: JSON.stringify({ content_path: output }),
            });
        } finally {
            await store.close();
        }
        const status = await statusJob({ kind: 'video-gen', jobId, worksDir: works });
        expect(status.state).toBe('succeeded');
        expect(status.outputs).toEqual({ content_path: output });
    });

    it('cancels an active job, stops its sessions, and settles the row as failed', async () => {
        const works = tempWorks();
        const jobId = await seedRunning(works, 'k-cancel');
        const storePath = resolveJobWorkspace(works, 'video-gen').storePath;
        const store = await openStore({ path: storePath });
        try {
            await store.externalJobs.recordSession({
                ref: 'session-a',
                jobId,
                session: 'kk-video-session-a',
                gpu: 'A100',
                startedAt: Date.now(),
                reservedCcu: 14,
                ledgerPath: join(works, 'colab-ccu-ledger.jsonl'),
            });
        } finally {
            await store.close();
        }

        const stopCalls: string[][] = [];
        const result = await cancelJob({
            kind: 'video-gen',
            jobId,
            worksDir: works,
            deps: {
                // A live supervisor that is NOT this job's (argv probe fails) is never signalled.
                processExecutor: {
                    run: async (options: { command: string; args?: string[] }) => {
                        stopCalls.push([options.command, ...(options.args ?? [])]);
                        return {
                            command: options.command,
                            args: options.args ?? [],
                            exitCode: 0,
                            stdout: '',
                            stderr: '',
                            durationMs: 0,
                        };
                    },
                    runStreaming: () => {
                        throw new Error('not used');
                    },
                },
                now: () => Date.now(),
                sleep: async () => undefined,
            },
        });
        expect(result).toEqual({ cancelled: true });

        const verify = await openStore({ path: storePath });
        try {
            const row = await verify.externalJobs.findByJobId(jobId);
            expect(row?.state).toBe('failed');
            expect(row?.cancelRequested).toBe(1);
            expect(row?.error).toContain('cancelled by operator');
            const session = await verify.externalJobs.findSession('session-a');
            expect(session?.stoppedAt).not.toBeNull();
        } finally {
            await verify.close();
        }
        expect(stopCalls.some((argv) => argv.includes('stop') && argv.includes('kk-video-session-a'))).toBe(true);
    });

    it('fails a cancel whose remote stop fails, keeps the job open, and finishes it on retry (R6/AC4)', async () => {
        const works = tempWorks();
        const jobId = await seedRunning(works, 'k-stop-fail');
        const storePath = resolveJobWorkspace(works, 'video-gen').storePath;
        const seed = await openStore({ path: storePath });
        try {
            await seed.externalJobs.recordSession({
                ref: 'session-f',
                jobId,
                session: 'kk-video-session-f',
                gpu: 'A100',
                startedAt: Date.now(),
                reservedCcu: 14,
                ledgerPath: join(works, 'colab-ccu-ledger.jsonl'),
            });
        } finally {
            await seed.close();
        }
        const stopWith = (exitCode: number) => ({
            processExecutor: {
                run: async (options: { command: string; args?: string[] }) => ({
                    command: options.command,
                    args: options.args ?? [],
                    exitCode,
                    stdout: '',
                    stderr: exitCode === 0 ? '' : 'quota service unavailable',
                    durationMs: 0,
                }),
                runStreaming: () => {
                    throw new Error('not used');
                },
            },
            now: () => Date.now(),
            sleep: async () => undefined,
        });

        // A failed stop is a command failure, never `{cancelled:true}` — and never a terminal row,
        // or the next cancel would answer "already terminal" and the session would leak for good.
        await expect(cancelJob({ kind: 'video-gen', jobId, worksDir: works, deps: stopWith(1) })).rejects.toThrow(
            /kk-video-session-f.*quota service unavailable.*reservation retained/,
        );
        const mid = await openStore({ path: storePath });
        try {
            const row = await mid.externalJobs.findByJobId(jobId);
            expect(row?.state).not.toBe('failed');
            expect(row?.cancelRequested).toBe(1);
            expect(row?.cleanupOwner).toBeNull();
            expect((await mid.externalJobs.findSession('session-f'))?.stoppedAt).toBeNull();
        } finally {
            await mid.close();
        }

        expect(await cancelJob({ kind: 'video-gen', jobId, worksDir: works, deps: stopWith(0) })).toEqual({
            cancelled: true,
        });
        const after = await openStore({ path: storePath });
        try {
            expect((await after.externalJobs.findByJobId(jobId))?.state).toBe('failed');
            expect((await after.externalJobs.findSession('session-f'))?.stoppedAt).not.toBeNull();
        } finally {
            await after.close();
        }
    });

    it('signals an owned supervisor, then reconciles when it never settles', async () => {
        const works = tempWorks();
        const jobId = await seedRunning(works, 'k-signalled');
        const signals: { pid: number; signal: string }[] = [];
        const result = await cancelJob({
            kind: 'video-gen',
            jobId,
            worksDir: works,
            deps: {
                // `ps` answers with this job's id AND token, so the pid is provably ours.
                processExecutor: {
                    run: async (options: { command: string; args?: string[] }) => ({
                        command: options.command,
                        args: options.args ?? [],
                        exitCode: 0,
                        stdout: `${options.command} job __supervise video-gen ${jobId} --token ${(await tokenOf(works, jobId)) ?? ''}`,
                        stderr: '',
                        durationMs: 0,
                    }),
                    runStreaming: () => {
                        throw new Error('not used');
                    },
                },
                signal: (pid, signal) => signals.push({ pid, signal }),
                // A clock that jumps past the settle budget: the supervisor never writes a state.
                now: (() => {
                    let tick = Date.now();
                    return () => (tick += CANCEL_SETTLE_WAIT_MS);
                })(),
                sleep: async () => undefined,
            },
        });
        expect(result.cancelled).toBe(true);
        expect(signals).toEqual([{ pid: process.pid, signal: 'SIGTERM' }]);
    });

    it('reconciles a job whose supervisor is gone instead of reporting it as running', async () => {
        const works = tempWorks();
        // A pid that cannot be alive: the supervisor died without writing a terminal state.
        const jobId = await seedRunning(works, 'k-lost', 999_999);
        // Far past the startup grace, with no live supervisor and a stale heartbeat.
        const later = Date.now() + SUPERVISOR_STALE_MS * 10;
        const status = await statusJob({
            kind: 'video-gen',
            jobId,
            worksDir: works,
            deps: { now: () => later, processExecutor: quietExecutor(), sleep: async () => undefined },
        });
        expect(status.state).toBe('failed');
        expect(status.error).toContain('supervisor lost');
    });

    it('treats a terminal job cancel as a JSON no-op', async () => {
        const works = tempWorks();
        const jobId = await seedRunning(works, 'k-terminal');
        const store = await openStore({ path: resolveJobWorkspace(works, 'video-gen').storePath });
        try {
            await store.externalJobs.finish(jobId, 'failed', { error: 'boom' });
        } finally {
            await store.close();
        }
        const result = await run(['job', 'cancel', 'video-gen', jobId, '--works-dir', works]);
        expect(result.code).toBe(0);
        expect(onlyJsonObject(result.out)).toEqual({ cancelled: false, message: 'already terminal' });
    });

    it('reconciles only once when two cleaners race for the same job', async () => {
        const works = tempWorks();
        const jobId = await seedRunning(works, 'k-race');
        const workspace = resolveJobWorkspace(works, 'video-gen');
        const storeA = await openStore({ path: workspace.storePath });
        const storeB = await openStore({ path: workspace.storePath });
        try {
            const quiet = { processExecutor: quietExecutor(), sleep: async () => undefined };
            const first = await reconcile(jobId, workspace, storeA, quiet, 'first cleaner');
            const second = await reconcile(jobId, workspace, storeB, quiet, 'second cleaner');
            expect(first?.state).toBe('failed');
            // The lease is released after cleanup, so a later reconcile reads the terminal row
            // instead of writing a second time.
            expect(second?.state).toBe('failed');
            expect(second?.error).toBe('first cleaner');
        } finally {
            await storeA.close();
            await storeB.close();
        }
    });
});

/** A ProcessExecutor double whose every command "succeeds" without touching the machine. */
function quietExecutor() {
    return {
        run: async (options: { command: string; args?: string[] }) => ({
            command: options.command,
            args: options.args ?? [],
            exitCode: 0,
            stdout: '',
            stderr: '',
            durationMs: 0,
        }),
        runStreaming: () => {
            throw new Error('not used');
        },
    };
}

/** The ownership token the submitter recorded for `jobId` (the supervisor's argv carries it). */
async function tokenOf(works: string, jobId: string): Promise<string | undefined> {
    const store = await openStore({ path: resolveJobWorkspace(works, 'video-gen').storePath });
    try {
        return (await store.externalJobs.findByJobId(jobId))?.supervisorToken;
    } finally {
        await store.close();
    }
}

describe('0464 R6 — the CLI stop argv cannot drift from the plugin', () => {
    it('matches the plugin’s buildStopArgv token for token', async () => {
        // `apps/cli` may not import plugin source (distribution boundary), so the teardown argv is
        // duplicated by design; this is the parity guard that makes the duplication safe.
        const { buildStopArgv } = await import('../../../plugins/generations/video-gen/src/colab-runner');
        const { colabStopArgv } = await import('../src/job');
        expect(colabStopArgv('kk-video-20260101-wan21-i2v-fixture')).toEqual(
            buildStopArgv('kk-video-20260101-wan21-i2v-fixture'),
        );
    });
});
