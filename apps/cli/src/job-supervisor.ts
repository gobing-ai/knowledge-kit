import { join } from 'node:path';
import { type ExternalJobRecord, openStore, type Store } from '@gobing-ai/kk-store';
import {
    createNodeFileSystem,
    type FileSystem,
    NodeProcessExecutor,
    type PipeProcess,
    type ProcessExecutor,
} from '@gobing-ai/ts-runtime';
import { configPath, readConfig } from './commands/content';
import { killProcessTree, pluginProcessEnv } from './invoke';
import {
    JOB_KIND_SPECS,
    JOB_LOG_NAME,
    type JobDeps,
    type JobKind,
    type JobWorkspace,
    jobOutputs,
    reconcile,
    resolveJobWorkspace,
    SUPERVISOR_HEARTBEAT_MS,
    stopOpenSessions,
    supervisorOwns,
} from './job';
import {
    LOCAL_SLOT,
    LOCAL_SLOT_TTL_MS,
    localSlotDir,
    mayStart,
    needsLocalSlot,
    protectedStart,
    SLOT_POLL_MS,
} from './local-slot';
import { consoleOutput } from './output';

/**
 * `kk job __supervise <kind> <jobId>` — the detached owner of one durable render (task 0464 R3,
 * kinds video-gen/voice/image since 0577).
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
export async function superviseJob(options: {
    kind: JobKind;
    jobId: string;
    worksDir: string;
    token: string;
    deps?: SuperviseDeps;
}): Promise<number> {
    const deps = options.deps ?? {};
    const workspace = resolveJobWorkspace(options.worksDir, options.kind);
    const store = await openStore({ path: workspace.storePath });
    const timers: ReturnType<typeof setTimeout>[] = [];
    let child: PipeProcess | undefined;
    let cancelled = false;
    // The SIGTERM/deadline handlers start cleanup as a floating promise; the run must not close the
    // store out from under it (2026-12-01: `cccc` — "Cannot use a closed database" on SIGTERM).
    let stopping: Promise<void> | undefined;
    let slotStore: Awaited<ReturnType<typeof openStore>> | undefined;
    try {
        const row = await store.externalJobs.findByJobId(options.jobId);
        if (row === undefined || row.kind !== options.kind) return 2;
        // The token is the ownership nonce: a stale or foreign invocation must not touch this job.
        if (row.supervisorToken !== options.token) return SUPERVISOR_NOT_OWNER;
        if (row.state === 'succeeded' || row.state === 'failed') return 0;
        if (row.supervisorPid !== null && row.supervisorPid !== process.pid) return SUPERVISOR_NOT_OWNER;

        await store.externalJobs.claimSupervisor(options.jobId, process.pid);
        const clock = deps.now ?? Date.now;
        const fs = deps.fs ?? createNodeFileSystem();
        await fs.ensureDir(join(workspace.jobDir, options.jobId));
        const logPath = join(workspace.jobDir, options.jobId, JOB_LOG_NAME);
        // 0577: the plugin comes from job.json beside the snapshot (missing file = legacy video-gen).
        const identity = await jobIdentity(workspace.jobDir, options.jobId, options.kind, fs);
        const needsSlot = needsLocalSlot(
            identity.kind,
            identity.target,
            await readImageGen(fs, row.requestPath),
            // The env the plugin child runs with, so a provider set in the config env block counts.
            pluginProcessEnv('generator', identity.plugin),
        );
        let slotHeld = false;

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

        // 0578: the heartbeat (and slot renewal) starts before any wait, so a waiting job is not
        // treated as lost and can be cancelled cleanly.
        timers.push(
            setInterval(() => {
                void (async () => {
                    try {
                        await store.externalJobs.heartbeat(options.jobId, clock());
                        if (slotHeld && slotStore !== undefined) {
                            const renewed = await slotStore.locks.acquire(
                                LOCAL_SLOT,
                                options.jobId,
                                LOCAL_SLOT_TTL_MS,
                                clock(),
                            );
                            if (!renewed) {
                                cancelled = true;
                                startStop('local model slot lost');
                            }
                        }
                    } catch {
                        // Transient store error: the next heartbeat or status reconciliation handles it.
                    }
                })();
            }, deps.heartbeatMs ?? SUPERVISOR_HEARTBEAT_MS),
        );

        // Start the liveness anchor before any wait so status does not treat a waiting job as lost.
        await store.externalJobs.heartbeat(options.jobId, clock());
        const deadlineMs = JOB_KIND_SPECS[identity.kind]?.deadlineMs ?? JOB_KIND_SPECS['video-gen'].deadlineMs;
        let deadline = row.deadlineAt;
        const cancelBeforeStart = async (): Promise<number> => {
            if (stopping !== undefined) {
                try {
                    await stopping;
                } catch {
                    // shutdown already logged its cleanup failure
                }
            } else {
                await reconcile(options.jobId, workspace, store, deps, 'cancelled before start');
            }
            return 0;
        };

        if (needsSlot) {
            const config = await safeReadConfig(fs);
            const windowStart = protectedStart(config);
            slotStore = await openStore({ path: join(localSlotDir(config, row.worksRoot), 'kk.db') });
            const sleep = deps.sleep ?? Bun.sleep;
            let acquired = false;
            while (!acquired) {
                if (cancelled) break;
                const waiting = await store.externalJobs.findByJobId(options.jobId);
                if (waiting === undefined) return 2;
                if (waiting.cancelRequested === 1) {
                    cancelled = true;
                    await reconcile(options.jobId, workspace, store, deps, 'cancelled by operator');
                    return 0;
                }
                if (mayStart(clock(), deadlineMs, windowStart)) {
                    const current = await slotStore.locks.current(LOCAL_SLOT);
                    if (
                        current !== undefined &&
                        current.ownerRun !== options.jobId &&
                        current.acquiredAt + current.ttlMs <= clock() &&
                        !current.ownerRun.startsWith('daily:')
                    ) {
                        // R5: a dead job is cleaned up before its expired claim is taken over.
                        if (!(await holderSettled(current.ownerRun, workspace, store, deps))) {
                            await sleep(SLOT_POLL_MS);
                            continue;
                        }
                    }
                    if (await slotStore.locks.acquire(LOCAL_SLOT, options.jobId, LOCAL_SLOT_TTL_MS, clock())) {
                        acquired = true;
                        break;
                    }
                }
                if (cancelled) break;
                await sleep(SLOT_POLL_MS);
            }
            if (!acquired) return await cancelBeforeStart();
            slotHeld = true;
            deadline = clock() + deadlineMs;
            await store.externalJobs.startDeadline(options.jobId, deadline);
        }
        if (cancelled) return await cancelBeforeStart();
        if (!(await store.externalJobs.markRunning(options.jobId, Date.now()))) {
            // Cancellation beat us to the start: nothing launched, nothing to bill.
            return await cancelBeforeStart();
        }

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
            args: [entry, 'executor', 'run', identity.plugin, '--in', row.requestPath, '--out', row.outputPath],
            // The managed child gets ONLY these two: its job identity (so every session row is
            // attributable) and the absolute works root (so it shares one ledger and one store).
            // Provider credentials stay in the executor's own environment, never in argv or a row.
            env: { KK_EXTERNAL_JOB_ID: options.jobId, KK_WORKS_DIR: row.worksRoot },
        });
        if (child.pid !== null) {
            await store.externalJobs.recordExecutor(options.jobId, child.pid);
        }
        // Child output goes to the run directory, never to the submitting shell (R3). Reading starts
        // at spawn (0577): a plugin that logs more than the pipe holds can no longer stall on exit.
        const stdoutText =
            child.stdout === null || child.stdout === undefined
                ? Promise.resolve('')
                : new Response(child.stdout).text();
        const stderrText =
            child.stderr === null || child.stderr === undefined
                ? Promise.resolve('')
                : new Response(child.stderr).text();
        const drain = async (): Promise<void> => {
            const [out, err] = await Promise.all([stdoutText, stderrText]);
            await fs.appendFile(logPath, `${out}${err}`);
        };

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
            // Same teardown as cancel: a stop that cannot be confirmed keeps the row active (and
            // this supervisor exits nonzero) so `status` reconciles it instead of leaking the session.
            await reconcile(
                options.jobId,
                workspace,
                store,
                deps,
                `executor exited without fresh Content at ${row.outputPath}`,
            );
            return 0;
        }
        // 0579 R5: a finished job settles its spend reservation (voice to its estimate; image to
        // the sum of priced providers). No row exists for free/operator jobs, so this is a no-op.
        try {
            const { settleSucceededJob } = await import('./job-spend');
            const config = await safeReadConfig(fs);
            await settleSucceededJob({
                store,
                key: row.key,
                kind: identity.kind,
                outputPath: row.outputPath,
                fs,
                config,
            });
        } catch {
            // Settlement failure keeps the estimate reservation (the conservative direction).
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
        if (stopping !== undefined) {
            try {
                await stopping;
            } catch {
                // shutdown reported its own failure
            }
        }
        if (slotStore !== undefined) {
            try {
                await slotStore.locks.release(LOCAL_SLOT, options.jobId);
            } catch {
                // A failed release leaves the claim to expire at its TTL.
            }
            try {
                await slotStore.close();
            } catch {
                // Closing a failed store is best effort.
            }
        }
        await store.close();
    }
}

/**
 * Settle the job behind an expired slot claim. `false` = keep waiting: its supervisor is still alive
 * (a sleeping Mac expires a healthy claim), another cleaner owns it, or its cleanup is incomplete.
 */
async function holderSettled(
    holderId: string,
    workspace: JobWorkspace,
    store: Store,
    deps: SuperviseDeps,
): Promise<boolean> {
    const holder = await store.externalJobs.findByJobId(holderId);
    // No row here: nothing this store can clean up, so the expired claim is simply free.
    if (holder === undefined || holder.state === 'succeeded' || holder.state === 'failed') return true;
    if (
        holder.supervisorPid !== null &&
        (await supervisorOwns(holder.supervisorPid, holderId, holder.supervisorToken, deps))
    ) {
        return false;
    }
    try {
        const cleaned = await reconcile(holderId, workspace, store, deps, 'local model slot holder died');
        return cleaned !== undefined && cleaned.state !== 'pending' && cleaned.state !== 'running';
    } catch {
        return false;
    }
}

/** Read the kk config for the slot store/window and settlement; an unreadable config is empty. */
async function safeReadConfig(fs: FileSystem): Promise<Awaited<ReturnType<typeof readConfig>>> {
    try {
        return await readConfig(configPath(), fs);
    } catch {
        return {};
    }
}

/** The identity written in `job.json` beside the snapshot; a missing file reads as legacy video-gen. */
async function jobIdentity(
    jobDir: string,
    jobId: string,
    fallbackKind: JobKind,
    fs: FileSystem,
): Promise<{ kind: JobKind; target: string | null; plugin: string }> {
    const path = join(jobDir, jobId, 'job.json');
    if (!(await fs.exists(path))) {
        return { kind: fallbackKind, target: null, plugin: fallbackKind === 'video-gen' ? 'video-gen' : '' };
    }
    try {
        const parsed = JSON.parse(await fs.readFile(path)) as {
            kind?: unknown;
            target?: unknown;
            plugin?: unknown;
        };
        const kind =
            typeof parsed.kind === 'string' &&
            (['video-gen', 'voice', 'image'] as readonly string[]).includes(parsed.kind)
                ? (parsed.kind as JobKind)
                : fallbackKind;
        return {
            kind,
            target: typeof parsed.target === 'string' ? parsed.target : null,
            plugin:
                typeof parsed.plugin === 'string' && parsed.plugin.trim() !== ''
                    ? parsed.plugin
                    : fallbackKind === 'video-gen'
                      ? 'video-gen'
                      : '',
        };
    } catch {
        return { kind: fallbackKind, target: null, plugin: fallbackKind === 'video-gen' ? 'video-gen' : '' };
    }
}

/** The `metadata.imageGen` of the first request Doc (image jobs only; undefined otherwise). */
async function readImageGen(fs: FileSystem, requestPath: string): Promise<unknown> {
    try {
        const parsed = JSON.parse(await fs.readFile(requestPath)) as unknown;
        if (Array.isArray(parsed) && parsed[0] !== null && typeof parsed[0] === 'object') {
            const metadata = (parsed[0] as { metadata?: unknown }).metadata;
            if (metadata !== null && typeof metadata === 'object') {
                return (metadata as { imageGen?: unknown }).imageGen;
            }
        }
    } catch {
        // Unreadable snapshot: no imageGen (hosted / not an image job).
    }
    return undefined;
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
