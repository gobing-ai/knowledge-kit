import { join } from 'node:path';
import { type ExternalJobRecord, openStore } from '@gobing-ai/kk-store';
import {
    createNodeFileSystem,
    type FileSystem,
    NodeProcessExecutor,
    type PipeProcess,
    type ProcessExecutor,
} from '@gobing-ai/ts-runtime';
import { killProcessTree } from './invoke';
import {
    JOB_LOG_NAME,
    type JobDeps,
    jobOutputs,
    reconcile,
    resolveJobWorkspace,
    SUPERVISOR_HEARTBEAT_MS,
    stopOpenSessions,
} from './job';
import { consoleOutput } from './output';

/**
 * `kk job __supervise video-gen <jobId>` — the detached owner of one video render (task 0464 R3).
 *
 * It is hidden on purpose: the only supported way to start one is `kk job submit`, which is the
 * call that elects the submitter and records the durable row. The supervisor:
 *
 * 1. claims its own identity with the ownership token from its argv (never a credential),
 * 2. spawns the EXISTING `kk executor run video-gen` as an async child in this process's group,
 * 3. heartbeats every 15 s and enforces the persisted deadline,
 * 4. writes the terminal state only after fresh output validation or a completed cleanup.
 *
 * Killing Spur's worker leaves this process alive; killing this process leaves the job recoverable
 * through `kk job status`, which reconciles — it never resubmits.
 */

/** Exit code when another supervisor already owns the job. */
export const SUPERVISOR_NOT_OWNER = 3;

/** Injectable seams for the supervisor's own tests (an E2E drives the real subprocesses). */
export interface SuperviseDeps extends JobDeps {
    processExecutor?: ProcessExecutor;
    /** Heartbeat cadence; defaults to {@link SUPERVISOR_HEARTBEAT_MS}. */
    heartbeatMs?: number;
    /** Resolve the CLI entry the executor child runs; defaults to this process's entry. */
    cliEntry?: string;
    /** The runtime that executes the entry; defaults to this process's runtime. */
    cliRuntime?: string;
}

/** Run one supervision session to completion. @returns the process exit code. */
export async function superviseVideoJob(options: {
    jobId: string;
    worksDir: string;
    token: string;
    deps?: SuperviseDeps;
}): Promise<number> {
    const deps = options.deps ?? {};
    const workspace = resolveJobWorkspace(options.worksDir, 'video-gen');
    const store = await openStore({ path: workspace.storePath });
    const timers: ReturnType<typeof setTimeout>[] = [];
    let child: PipeProcess | undefined;
    let cancelled = false;
    // The SIGTERM/deadline handlers start cleanup as a floating promise; the run must not close the
    // store out from under it (2026-12-01: `cccc` — "Cannot use a closed database" on SIGTERM).
    let stopping: Promise<void> | undefined;
    try {
        const row = await store.externalJobs.findByJobId(options.jobId);
        if (row === undefined || row.kind !== 'video-gen') return 2;
        // The token is the ownership nonce: a stale or foreign invocation must not touch this job.
        if (row.supervisorToken !== options.token) return SUPERVISOR_NOT_OWNER;
        if (row.state === 'succeeded' || row.state === 'failed') return 0;
        if (row.supervisorPid !== null && row.supervisorPid !== process.pid) return SUPERVISOR_NOT_OWNER;

        await store.externalJobs.claimSupervisor(options.jobId, process.pid);
        if (!(await store.externalJobs.markRunning(options.jobId, Date.now()))) {
            // Cancellation beat us to the start: nothing launched, nothing to bill.
            await reconcile(options.jobId, workspace, store, deps, 'cancelled before start');
            return 0;
        }

        const clock = deps.now ?? Date.now;
        timers.push(
            setInterval(() => {
                void store.externalJobs.heartbeat(options.jobId, clock());
            }, deps.heartbeatMs ?? SUPERVISOR_HEARTBEAT_MS),
        );

        // A cancelled job's supervisor is signalled, never killed outright: it must reap its own
        // child tree and stop remote sessions before the terminal state lands (R6/D7).
        // Cleanup failures are reported, never left as an unhandled rejection: a supervisor that
        // cannot tear its job down must still exit with a visible reason.
        const startStop = (reason?: string): void => {
            stopping ??= shutdown(reason).catch((thrown: unknown) => {
                consoleOutput.error(
                    `kk.job.supervise.cleanup-failed: ${thrown instanceof Error ? thrown.message : String(thrown)}`,
                );
            });
        };
        const onTerm = (): void => {
            cancelled = true;
            startStop();
        };
        process.on('SIGTERM', onTerm);

        const logPath = join(workspace.jobDir, options.jobId, JOB_LOG_NAME);
        const fs = deps.fs ?? createNodeFileSystem();
        await fs.ensureDir(join(workspace.jobDir, options.jobId));
        const executor = deps.processExecutor ?? new NodeProcessExecutor();
        const runtime = deps.cliRuntime ?? process.execPath;
        const entry = deps.cliEntry ?? process.argv[1] ?? '';
        if (entry === '') {
            await store.externalJobs.finish(options.jobId, 'failed', { error: 'cannot resolve the kk entry' });
            return 1;
        }

        // The executor runs the same discovery/config/freshness path a manual run would.
        child = executor.runStreaming({
            command: runtime,
            args: [entry, 'executor', 'run', 'video-gen', '--in', row.requestPath, '--out', row.outputPath],
            // The managed child gets ONLY these two: its job identity (so every session row is
            // attributable) and the absolute works root (so it shares one ledger and one store).
            // Provider credentials stay in the executor's own environment, never in argv or a row.
            env: { KK_EXTERNAL_JOB_ID: options.jobId, KK_WORKS_DIR: row.worksRoot },
        });
        if (child.pid !== null) {
            await store.externalJobs.recordExecutor(options.jobId, child.pid);
        }
        // Child output goes to the run directory, never to the submitting shell (R3).
        const drain = async (): Promise<void> => {
            const [out, err] = await Promise.all([
                child?.stdout === null || child?.stdout === undefined ? '' : new Response(child.stdout).text(),
                child?.stderr === null || child?.stderr === undefined ? '' : new Response(child.stderr).text(),
            ]);
            await fs.appendFile(logPath, `${out}${err}`);
        };

        const deadline = row.deadlineAt;
        const deadlineTimer = setTimeout(
            () => {
                cancelled = true;
                startStop('deadline exceeded');
            },
            Math.max(0, deadline - clock()),
        );
        timers.push(deadlineTimer);

        async function shutdown(reason = 'cancelled by operator'): Promise<void> {
            if (child !== undefined && child.pid !== null) {
                await killProcessTree(child.pid);
            }
            await reconcile(options.jobId, workspace, store, deps, reason);
        }

        try {
            await child.exited;
            await drain();
        } finally {
            clearTimeout(deadlineTimer);
            process.off('SIGTERM', onTerm);
        }

        const after = await store.externalJobs.findByJobId(options.jobId);
        if (after === undefined) return 1;
        const cancelledNow = cancelled || after.cancelRequested === 1;
        if (cancelledNow) {
            await reconcile(options.jobId, workspace, store, deps, 'cancelled by operator');
            return 0;
        }
        if (after.state === 'failed') return 0;

        const fresh = await outputIsFresh(fs, row);
        if (!fresh) {
            const failures = await stopOpenSessions(options.jobId, store, deps);
            const error =
                failures.length === 0
                    ? `executor exited without fresh Content at ${row.outputPath}`
                    : `executor exited without fresh Content at ${row.outputPath}; cleanup incomplete — ${failures.join('; ')}`;
            await store.externalJobs.finish(options.jobId, 'failed', { error });
            return 0;
        }
        // Output verification is the only licence to store terminal success.
        await store.externalJobs.finish(options.jobId, 'succeeded', {
            outputsJson: JSON.stringify(jobOutputs(row.outputPath)),
        });
        // A render may leave a session open after a successful download; stop it best-effort and
        // keep the success (the reservation stays conservative when a stop cannot be confirmed).
        await stopOpenSessions(options.jobId, store, deps);
        return 0;
    } finally {
        for (const timer of timers) clearTimeout(timer);
        // Drain an in-flight cleanup before releasing the store it writes to.
        await stopping?.catch(() => undefined);
        await store.close();
    }
}

/** A success must be THIS run's output: present, parseable, and written after the job started. */
export async function outputIsFresh(fs: FileSystem, row: ExternalJobRecord): Promise<boolean> {
    if (!(await fs.exists(row.outputPath))) return false;
    const stat = await fs.stat(row.outputPath);
    if (stat === null) return false;
    const startedAt = row.startedAt ?? row.createdAt;
    if (stat.mtimeMs < startedAt) return false;
    try {
        const parsed: unknown = JSON.parse(await fs.readFile(row.outputPath));
        return (
            typeof parsed === 'object' && parsed !== null && Object.keys(parsed as Record<string, unknown>).length > 0
        );
    } catch {
        return false;
    }
}
