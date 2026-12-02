import { createHash } from 'node:crypto';
import { isAbsolute, join, resolve } from 'node:path';
import { type ExternalJobRecord, type ExternalJobSessionRecord, openStore, type Store } from '@gobing-ai/kk-store';
import {
    createNodeFileSystem,
    type FileSystem,
    NodeProcessExecutor,
    type ProcessExecutor,
} from '@gobing-ai/ts-runtime';
import { killProcessTree } from './invoke';
import { launchDetachedSupervisor } from './job-detached';
import { consoleOutput } from './output';

/**
 * `kk job` — the `spur.job/v1` external-job contract for kk's long renders (ADR-066, task 0464).
 *
 * Spur owns the durable lifecycle: it records the job id before polling, re-polls on recovery
 * (never resubmitting), releases its worker when `wait: daemon`, and holds the resource lease.
 * kk owns the three argv commands Spur calls (`submit`/`status`/`cancel`) plus a hidden detached
 * supervisor that spawns the EXISTING `kk executor run` and owns its child tree.
 *
 * Accounting boundary: the plugin's `runColabJob` owns reservation and settlement (R5) because
 * it is on the only path that knows what a session actually spent. Cleanup here stops remote
 * sessions and persists the terminal state; it never writes the CCU ledger, so a crashed
 * settlement overcounts rather than undercounts (the conservative direction).
 */

/** Job kinds this contract serves. Video rendering is the only blocking Colab render today. */
export const JOB_KINDS = ['video-gen'] as const;
/** A kind accepted by `kk job submit|status|cancel`. */
export type JobKind = (typeof JOB_KINDS)[number];

/** Provider recorded on the submit response and in the job row. */
export const VIDEO_JOB_PROVIDER = 'colab';

/** The persisted deadline for one video render: 2 h, matching aided H3/UGC worst cases. */
export const VIDEO_JOB_DEADLINE_MS = 7_200_000;
/** Supervisor heartbeat cadence (R3). */
export const SUPERVISOR_HEARTBEAT_MS = 15_000;
/** How stale a heartbeat may be before `status` treats the supervisor as lost (R3). */
export const SUPERVISOR_STALE_MS = 30_000;
/** Startup grace before reconciliation may touch a pending job (R2). */
export const SUPERVISOR_STARTUP_GRACE_MS = 30_000;
/** Cancellation cleanup lease TTL, renewed while a cleaner works (R6). */
export const CLEANUP_LEASE_TTL_MS = 120_000;
/** Per-session remote stop bound (R6). */
export const SESSION_STOP_TIMEOUT_MS = 60_000;
/** How long `cancel` waits for a signalled supervisor to settle before reconciling (R6). */
export const CANCEL_SETTLE_WAIT_MS = 20_000;
/** Signed settle/stop carry no credentials; the run-local log name is fixed. */
export const JOB_LOG_NAME = 'executor.log';

/** A usage error: the caller's argv or payload is wrong. Maps to exit 2, never to a job state. */
export class JobUsageError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'JobUsageError';
    }
}

/** The Spur `spur.job/v1` status payload this contract emits. */
export interface SpurJobStatus {
    state: 'pending' | 'running' | 'succeeded' | 'failed';
    progress?: number;
    message?: string;
    outputs?: Record<string, string>;
    error?: string;
}

/** Everything a job verb resolves before touching the store. */
export interface JobWorkspace {
    worksDir: string;
    storePath: string;
    jobDir: string;
}

/** Injectable seams so the E2E can drive real subprocesses while unit tests stay in-process. */
export interface JobDeps {
    fs?: FileSystem;
    processExecutor?: ProcessExecutor;
    now?: () => number;
    /** Spawn the detached supervisor; returns its pid. Tests replace it. */
    spawnSupervisor?: (args: { jobId: string; worksDir: string; token: string; logPath: string }) => number;
    /** Send a signal to a pid; tests record it instead. */
    signal?: (pid: number, signal: 'SIGTERM' | 'SIGKILL') => void;
    /** Sleep between bounded polls. */
    sleep?: (ms: number) => Promise<void>;
}

/** Resolve the works root and its store; every path must be absolute (R1). */
export function resolveJobWorkspace(worksDir: string, kind: string): JobWorkspace {
    if (!isAbsolute(worksDir)) {
        throw new JobUsageError(`--works-dir must be an absolute path (got '${worksDir}')`);
    }
    const root = resolve(worksDir);
    return { worksDir: root, storePath: join(root, 'kk.db'), jobDir: join(root, 'external-jobs', kind) };
}

/** Reject an unknown kind before any store or filesystem work. */
export function assertJobKind(kind: string): JobKind {
    if (!(JOB_KINDS as readonly string[]).includes(kind)) {
        throw new JobUsageError(`unknown job kind '${kind}' (known: ${JOB_KINDS.join(', ')})`);
    }
    return kind as JobKind;
}

/** Content hash of a request payload — the identity a repeated key must match (R2). */
export function requestHash(text: string): string {
    return `sha256:${createHash('sha256').update(text).digest('hex')}`;
}

/** A durable job id; `vg-` for video renders, no ULID dependency. */
export function newJobId(kind: JobKind): string {
    return `${kind === 'video-gen' ? 'vg' : kind}-${crypto.randomUUID()}`;
}

/** Absolute output path a successful job binds into its outputs map. */
export function jobOutputs(outputPath: string): Record<string, string> {
    return { content_path: outputPath };
}

/** The submit response Spur records before polling. */
export interface SubmitVideoJobOptions {
    requestPath: string;
    outputPath: string;
    worksDir: string;
    key: string;
    deps?: JobDeps;
}

/** The submit response body. */
export interface SubmitJobResult {
    jobId: string;
    provider: string;
}

/**
 * `kk job submit video-gen` — elect one submitter per `SPUR_JOB_KEY`, snapshot the request, and
 * start the detached supervisor.
 *
 * A repeated key returns the SAME job id (Spur's recovery contract) and never respawns. A
 * repeated key whose payload differs is refused, still without spawning or mutating artifacts.
 */
export async function submitVideoJob(options: SubmitVideoJobOptions): Promise<SubmitJobResult> {
    const deps = options.deps ?? {};
    const fs = deps.fs ?? createNodeFileSystem();
    const now = deps.now ?? Date.now;
    const key = options.key.trim();
    if (key === '') {
        throw new JobUsageError('SPUR_JOB_KEY is required (Spur passes the job key in the environment)');
    }
    const workspace = resolveJobWorkspace(options.worksDir, 'video-gen');
    const requestPath = resolve(options.requestPath);
    const outputPath = resolve(options.outputPath);
    if (requestPath === outputPath) {
        throw new JobUsageError(`--in and --out must differ (both resolve to ${requestPath})`);
    }
    if (!(await fs.exists(requestPath))) {
        throw new JobUsageError(`request file not found: ${requestPath}`);
    }
    const requestText = await fs.readFile(requestPath);
    try {
        JSON.parse(requestText);
    } catch (thrown) {
        throw new JobUsageError(
            `request is not valid JSON (${requestPath}): ${thrown instanceof Error ? thrown.message : String(thrown)}`,
        );
    }
    const hash = requestHash(requestText);

    const store = await openStore({ path: workspace.storePath });
    try {
        const jobId = newJobId('video-gen');
        const deadlineAt = now() + VIDEO_JOB_DEADLINE_MS;
        // The child reads only this immutable snapshot, so a later caller cannot change the
        // queued input, and the stored request path is never a path the caller can rewrite.
        const snapshotDir = join(workspace.jobDir, jobId);
        const snapshotPath = join(snapshotDir, 'request.json');
        const { elected, row } = await store.externalJobs.elect({
            key,
            jobId,
            kind: 'video-gen',
            requestPath: snapshotPath,
            requestHash: hash,
            outputPath,
            worksRoot: workspace.worksDir,
            supervisorToken: crypto.randomUUID(),
            deadlineAt,
            now: now(),
        });
        if (!elected) {
            // The stored identity is immutable; a different payload under the same key is a
            // caller error, not a second render. The payload hash — not the caller's path — is
            // the identity, so the same request file at a new path is still the same job.
            if (row.requestHash !== hash || row.outputPath !== outputPath) {
                throw new JobUsageError(
                    `job key '${key}' already names ${row.jobId} with a different request/output identity; refusing to spawn`,
                );
            }
            return { jobId: row.jobId, provider: VIDEO_JOB_PROVIDER };
        }

        // Only the elected submitter writes: a losing key never mutates an artifact.
        await fs.ensureDir(snapshotDir);
        await fs.writeFile(snapshotPath, requestText);

        const logPath = join(snapshotDir, JOB_LOG_NAME);
        const token = row.supervisorToken;
        try {
            // The detached launcher is the default; tests inject a recorder instead of spawning.
            const spawn = deps.spawnSupervisor ?? launchDetachedSupervisor;
            const pid = spawn({ jobId: row.jobId, worksDir: workspace.worksDir, token, logPath });
            await store.externalJobs.claimSupervisor(row.jobId, pid, now());
        } catch (thrown) {
            // A submitter that cannot start its supervisor records the failure; the row is never
            // respawned under the same key, so recovery cannot double-submit.
            await store.externalJobs.finish(
                row.jobId,
                'failed',
                { error: `supervisor failed to start: ${thrown instanceof Error ? thrown.message : String(thrown)}` },
                now(),
            );
            throw new Error(`kk.job.submit.failed: could not start the supervisor for ${row.jobId}`);
        }
        return { jobId: row.jobId, provider: VIDEO_JOB_PROVIDER };
    } finally {
        await store.close();
    }
}

/**
 * `kk job status` — read the job, reconcile a lost supervisor, and emit the Spur status shape.
 *
 * A terminal job is returned as stored. A non-terminal job whose supervisor is gone (dead pid or
 * a heartbeat older than the grace window) takes the SAME cleanup path `cancel` uses — reconcile
 * the evidence, never resubmit.
 */
export async function statusVideoJob(options: {
    jobId: string;
    worksDir: string;
    deps?: JobDeps;
}): Promise<SpurJobStatus> {
    const deps = options.deps ?? {};
    const workspace = resolveJobWorkspace(options.worksDir, 'video-gen');
    const store = await openStore({ path: workspace.storePath });
    try {
        const row = await store.externalJobs.findByJobId(options.jobId);
        if (row === undefined || row.kind !== 'video-gen') {
            throw new JobUsageError(`unknown video-gen job '${options.jobId}' in ${workspace.worksDir}`);
        }
        if (row.state === 'succeeded' || row.state === 'failed') {
            return toStatus(row);
        }
        if (await supervisorLost(row, deps)) {
            const reconciled = await reconcile(options.jobId, workspace, store, deps, 'supervisor lost');
            if (reconciled !== undefined) return toStatus(reconciled);
        }
        return toStatus(row);
    } finally {
        await store.close();
    }
}

/** Narrow a stored state string onto the four contract states (a corrupt row reads `failed`). */
function asJobState(state: string): SpurJobStatus['state'] {
    return state === 'pending' || state === 'running' || state === 'succeeded' ? state : 'failed';
}

/** Map a stored row onto the `spur.job/v1` status payload. */
export function toStatus(row: ExternalJobRecord): SpurJobStatus {
    const status: SpurJobStatus = { state: asJobState(row.state) };
    if (row.state === 'succeeded' && row.outputsJson !== null) {
        try {
            const parsed = JSON.parse(row.outputsJson) as Record<string, string>;
            status.outputs = parsed;
        } catch {
            // A corrupt outputs snapshot must not turn a terminal success into a status error.
        }
    }
    if (row.state === 'failed' && row.error !== null) status.error = row.error;
    if (row.state === 'running') status.message = 'render in progress';
    return status;
}

/**
 * `kk job cancel` — persist the intent, signal the verified supervisor, then reconcile.
 *
 * The intent is written BEFORE any signal so a supervisor that dies mid-cleanup cannot be read
 * as a success. A terminal job is a JSON no-op (`cancelled: false`), never an error.
 */
export async function cancelVideoJob(options: {
    jobId: string;
    worksDir: string;
    deps?: JobDeps;
}): Promise<{ cancelled: boolean; message?: string }> {
    const deps = options.deps ?? {};
    const now = deps.now ?? Date.now;
    const workspace = resolveJobWorkspace(options.worksDir, 'video-gen');
    const store = await openStore({ path: workspace.storePath });
    try {
        const existing = await store.externalJobs.findByJobId(options.jobId);
        if (existing === undefined || existing.kind !== 'video-gen') {
            throw new JobUsageError(`unknown video-gen job '${options.jobId}' in ${workspace.worksDir}`);
        }
        if (existing.state === 'succeeded' || existing.state === 'failed') {
            return { cancelled: false, message: 'already terminal' };
        }
        const requested = await store.externalJobs.requestCancel(options.jobId, now());
        if (requested === undefined) {
            throw new JobUsageError(`unknown video-gen job '${options.jobId}' in ${workspace.worksDir}`);
        }
        const pid = requested.supervisorPid;
        if (pid !== null && (await supervisorOwns(pid, options.jobId, requested.supervisorToken, deps))) {
            (deps.signal ?? defaultSignal)(pid, 'SIGTERM');
            await waitSettled(options.jobId, store, deps);
        }
        const reconciled = await reconcile(options.jobId, workspace, store, deps, 'cancelled by operator');
        if (reconciled === undefined) {
            return { cancelled: false, message: 'job settled elsewhere before cleanup could claim it' };
        }
        return { cancelled: true };
    } finally {
        await store.close();
    }
}

/** Poll briefly for a signalled supervisor to write its own terminal state. */
async function waitSettled(jobId: string, store: Store, deps: JobDeps): Promise<void> {
    const now = deps.now ?? Date.now;
    const sleep = deps.sleep ?? ((ms: number) => Bun.sleep(ms));
    const started = now();
    while (now() - started < CANCEL_SETTLE_WAIT_MS) {
        const row = await store.externalJobs.findByJobId(jobId);
        if (row === undefined || row.state === 'succeeded' || row.state === 'failed') return;
        await sleep(250);
    }
}

/**
 * Tear one job down: reap the owned child tree, stop every unclosed remote session, and record
 * the terminal state. At most one cleaner runs — the lease is the mutual exclusion.
 *
 * @returns the updated row, or `undefined` when another cleaner owns the job.
 */
export async function reconcile(
    jobId: string,
    _workspace: JobWorkspace,
    store: Store,
    deps: JobDeps = {},
    reason: string,
): Promise<ExternalJobRecord | undefined> {
    const now = deps.now ?? Date.now;
    const owner = `cleanup:${process.pid}:${jobId}`;
    const claimed = await store.externalJobs.claimCleanup(jobId, owner, CLEANUP_LEASE_TTL_MS, now());
    if (!claimed) return undefined;
    const failures: string[] = [];
    try {
        const row = await store.externalJobs.findByJobId(jobId);
        if (row === undefined) return undefined;
        if (row.state === 'succeeded' || row.state === 'failed') return row;

        if (row.executorPid !== null) {
            try {
                await killProcessTree(row.executorPid);
            } catch (thrown) {
                failures.push(`executor tree: ${thrown instanceof Error ? thrown.message : String(thrown)}`);
            }
        }
        // Stop remote sessions AFTER the local tree is dead: a late allocation from a live child
        // would otherwise escape cancellation.
        failures.push(...(await stopOpenSessions(jobId, store, deps)));
        if (failures.length > 0) {
            // R6: an unconfirmed stop is a command failure, not a terminal row. Writing `failed`
            // here would turn every retry into an "already terminal" no-op and leak the session;
            // left active, the next cancel/status re-runs this cleanup.
            throw new Error(`${reason}; cleanup incomplete — ${failures.join('; ')} (reservation retained)`);
        }
        await store.externalJobs.finishCancelled(jobId, reason, now());
        return await store.externalJobs.findByJobId(jobId);
    } finally {
        await store.externalJobs.releaseCleanup(jobId, owner, now());
    }
}

/**
 * Stop one remote Colab session. `true` = confirmed stopped, a string = the failure to report,
 * `false` = nothing to do (already gone).
 *
 * WHY the argv is built here instead of importing the plugin: `apps/cli` must not depend on a
 * plugin's source (distribution + `no-direct-import` boundary). `colabStopArgv` is asserted
 * equal to the plugin's `buildStopArgv` by a parity test, so the contract cannot drift silently.
 */
export function colabStopArgv(session: string, colabBin: string = process.env.KK_COLAB_BIN ?? 'colab'): string[] {
    return [colabBin, 'stop', '--session', session];
}

/**
 * Stop every unclosed remote session of one job and mark each confirmed stop.
 *
 * @returns one line per failure — a session whose stop could not be confirmed keeps its
 *   reservation, so the caller records an actionable error instead of a clean cancellation.
 */
export async function stopOpenSessions(jobId: string, store: Store, deps: JobDeps = {}): Promise<string[]> {
    const now = deps.now ?? Date.now;
    const failures: string[] = [];
    for (const session of await store.externalJobs.openSessions(jobId)) {
        const stopped = await stopSession(session, deps);
        if (stopped === true) {
            await store.externalJobs.markStopped(session.ref, now());
        } else if (typeof stopped === 'string') {
            failures.push(`session ${session.session}: ${stopped}`);
        }
    }
    return failures;
}

async function stopSession(session: ExternalJobSessionRecord, deps: JobDeps): Promise<true | string | false> {
    const [command = 'colab', ...args] = colabStopArgv(session.session);
    const executor = deps.processExecutor ?? new NodeProcessExecutor();
    try {
        const result = await executor.run({ command, args, timeout: SESSION_STOP_TIMEOUT_MS });
        if (result.exitCode === 0) return true;
        return `colab stop exit ${result.exitCode}: ${(result.stderr ?? '').trim().slice(0, 200) || 'no stderr'}`;
    } catch (thrown) {
        return thrown instanceof Error ? thrown.message : String(thrown);
    }
}

/** True when the recorded supervisor is provably gone AND the startup grace has passed. */
async function supervisorLost(row: ExternalJobRecord, deps: JobDeps): Promise<boolean> {
    const now = deps.now ?? Date.now;
    if (now() - row.createdAt < SUPERVISOR_STARTUP_GRACE_MS) return false;
    const heartbeat = row.heartbeatAt ?? row.startedAt;
    if (heartbeat !== null && now() - heartbeat < SUPERVISOR_STALE_MS) return false;
    if (row.supervisorPid !== null && pidAlive(row.supervisorPid)) return false;
    return true;
}

/** Whether a pid exists. Permission errors mean "alive, but not ours" — never "dead". */
export function pidAlive(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch (thrown) {
        return (thrown as NodeJS.ErrnoException).code === 'EPERM';
    }
}

/**
 * Verify the pid really is this job's supervisor before signalling it. A reused pid that happens
 * to match is the failure mode this check exists for: the supervisor's argv carries both the job
 * id and its ownership token.
 */
export async function supervisorOwns(pid: number, jobId: string, token: string, deps: JobDeps = {}): Promise<boolean> {
    if (!pidAlive(pid)) return false;
    const executor = deps.processExecutor ?? new NodeProcessExecutor();
    try {
        const result = await executor.run({
            command: 'ps',
            args: ['-o', 'command=', '-p', String(pid)],
            timeout: 10_000,
        });
        const command = (result.stdout ?? '').trim();
        if (command === '') return false;
        return command.includes(jobId) && command.includes(token);
    } catch {
        // An unreadable command line is not proof of ownership.
        return false;
    }
}

/** The default signal: a graceful SIGTERM so the supervisor can reap its own tree first. */
function defaultSignal(pid: number, signal: 'SIGTERM' | 'SIGKILL'): void {
    try {
        process.kill(pid, signal);
    } catch {
        // Already gone — reconciliation handles the terminal state.
    }
}

/** Console sink for the job noun; every verb prints exactly one JSON object. */
export function emitJobJson(payload: unknown): void {
    consoleOutput.write(JSON.stringify(payload));
}
