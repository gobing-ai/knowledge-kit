import { createHash } from 'node:crypto';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { type ExternalJobRecord, type ExternalJobSessionRecord, openStore, type Store } from '@gobing-ai/kk-store';
import {
    createNodeFileSystem,
    type FileSystem,
    NodeProcessExecutor,
    type ProcessExecutor,
} from '@gobing-ai/ts-runtime';
import { findVoiceEngine, loadVoiceEngines, voiceEngineNames } from '../../../plugins/kk/scripts/voice-engines';
import { configPath, readConfig } from './commands/content';
import { ImageRoutesConfigError, type ImageRouteUse, resolveImageRoute } from './image-routes';
import { killProcessTree, pluginProcessEnv } from './invoke';
import { launchDetachedSupervisor } from './job-detached';
import { consoleOutput } from './output';
import { resolveStagesScript } from './stage';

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

/** Job kinds this contract serves: video, voice and image renders (B81 / 0577). */
export const JOB_KINDS = ['video-gen', 'voice', 'image'] as const;
/** A kind accepted by `kk job submit|status|cancel`. */
export type JobKind = (typeof JOB_KINDS)[number];

/** One kind's plugin lookup, provider label and deadline. */
export interface JobKindSpec {
    provider: string;
    deadlineMs: number;
    plugin(target?: string): string;
}

/** One table for every job kind: plugin lookup, provider label and deadline. */
export const JOB_KIND_SPECS: Record<JobKind, JobKindSpec> = {
    'video-gen': { provider: 'colab', deadlineMs: 7_200_000, plugin: () => 'video-gen' },
    voice: {
        // The provider label of a voice job is its canonical engine name (resolved at submit).
        provider: 'engine',
        deadlineMs: 7_200_000,
        plugin: (target) => voiceJobEngine(target).plugin,
    },
    image: { provider: 'image-gen', deadlineMs: 3_600_000, plugin: () => 'image-gen' },
};

/** Provider recorded on the submit response and in the job row. */
export const VIDEO_JOB_PROVIDER = JOB_KIND_SPECS['video-gen'].provider;

/** The persisted deadline for one video render: 2 h, matching aided H3/UGC worst cases. */
export const VIDEO_JOB_DEADLINE_MS = JOB_KIND_SPECS['video-gen'].deadlineMs;

/** Load the voice registry and resolve one engine (name or alias) to its canonical entry. */
function voiceJobEngine(target: string | undefined) {
    const file = join(dirname(resolveStagesScript()), 'voice-engines.json');
    let registry: ReturnType<typeof loadVoiceEngines>;
    try {
        registry = loadVoiceEngines(file);
    } catch (error) {
        throw new JobUsageError((error as Error).message);
    }
    const engine = target === undefined ? undefined : findVoiceEngine(registry, target);
    if (engine === undefined) {
        throw new JobUsageError(
            `voice job needs --engine <name or alias> (expected one of: ${voiceEngineNames(registry).join(', ')})`,
        );
    }
    return engine;
}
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
    kind: JobKind;
}

/** Injectable seams so the E2E can drive real subprocesses while unit tests stay in-process. */
export interface JobDeps {
    fs?: FileSystem;
    processExecutor?: ProcessExecutor;
    now?: () => number;
    /** Spawn the detached supervisor; returns its pid. Tests replace it. */
    spawnSupervisor?: (args: {
        jobId: string;
        worksDir: string;
        token: string;
        logPath: string;
        kind: JobKind;
    }) => number;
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
    return {
        worksDir: root,
        storePath: join(root, 'kk.db'),
        jobDir: join(root, 'external-jobs', kind),
        kind: kind as JobKind,
    };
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
export interface SubmitJobOptions {
    requestPath: string;
    outputPath: string;
    worksDir: string;
    /** `--key` flag value; falls back to SPUR_JOB_KEY (`envKey`). */
    key?: string;
    /** SPUR_JOB_KEY from the environment. */
    envKey?: string;
    kind: JobKind;
    /** `voice` only: engine name or alias from the voice registry. */
    engine?: string;
    /** `image` only: image route name (cover, card, figure, desk). */
    route?: string;
    /** Agent mode (0579/0580): paid jobs reserve against the jobs.spend cap before election. */
    agent?: boolean;
    deps?: JobDeps;
}

/** The `job.json` written beside the request snapshot (kind, plugin and resolved target). */
export interface JobIdentity {
    kind: JobKind;
    target: string | null;
    plugin: string;
}

/** The submit response body. */
export interface SubmitJobResult {
    jobId: string;
    provider: string;
}

/**
 * `kk job submit <kind>` — elect one submitter per key, snapshot the request, and start the
 * detached supervisor (B81 / 0577).
 *
 * A repeated key returns the SAME job id (Spur's recovery contract) and never respawns. A
 * repeated key whose payload, kind, target or output differs is refused, still without spawning
 * or mutating artifacts. Video keeps today's request hash; voice and image hash `[target, text]`.
 */
export async function submitJob(options: SubmitJobOptions): Promise<SubmitJobResult> {
    const deps = options.deps ?? {};
    const fs = deps.fs ?? createNodeFileSystem();
    const now = deps.now ?? Date.now;
    const kind = options.kind;
    if (!(JOB_KINDS as readonly string[]).includes(kind)) {
        throw new JobUsageError(`unknown job kind '${String(kind)}' (known: ${JOB_KINDS.join(', ')})`);
    }
    const flagKey = (options.key ?? '').trim();
    const envKey = (options.envKey ?? '').trim();
    if (flagKey !== '' && envKey !== '' && flagKey !== envKey) {
        throw new JobUsageError('--key and SPUR_JOB_KEY disagree; pass one job key');
    }
    const key = flagKey !== '' ? flagKey : envKey;
    if (options.agent !== true && key.startsWith('agent:')) {
        throw new JobUsageError("job keys starting 'agent:' are reserved for agent-mode jobs; choose another key");
    }
    if (key === '') {
        throw new JobUsageError('SPUR_JOB_KEY is required (Spur passes the job key in the environment) or pass --key');
    }
    const spec = JOB_KIND_SPECS[kind];
    // 0578 R6: a bad `jobs.protected_start` is refused (exit 2) before a job exists.
    {
        const config = await readConfig(configPath(), fs);
        const { protectedStart } = await import('./local-slot');
        protectedStart(config);
    }
    if (kind === 'voice') {
        if (options.route !== undefined) throw new JobUsageError('--route applies to an image job only');
        if (options.engine === undefined || options.engine.trim() === '') {
            throw new JobUsageError('a voice job needs --engine <name or alias>');
        }
    } else if (kind === 'image') {
        if (options.engine !== undefined) throw new JobUsageError('--engine applies to a voice job only');
        if (options.route === undefined || options.route.trim() === '') {
            throw new JobUsageError('an image job needs --route <cover|card|figure|desk>');
        }
    } else if (options.engine !== undefined || options.route !== undefined) {
        throw new JobUsageError('--engine and --route apply to voice and image jobs only');
    }

    const workspace = resolveJobWorkspace(options.worksDir, kind);
    const requestPath = resolve(options.requestPath);
    const outputPath = resolve(options.outputPath);
    if (requestPath === outputPath) {
        throw new JobUsageError(`--in and --out must differ (both resolve to ${requestPath})`);
    }
    if (!(await fs.exists(requestPath))) {
        throw new JobUsageError(`request file not found: ${requestPath}`);
    }
    const requestText = await fs.readFile(requestPath);
    let parsedRequest: unknown;
    try {
        parsedRequest = JSON.parse(requestText);
    } catch (thrown) {
        throw new JobUsageError(
            `request is not valid JSON (${requestPath}): ${thrown instanceof Error ? thrown.message : String(thrown)}`,
        );
    }

    // Resolve the target (canonical engine for voice, validated route for image) into the snapshot.
    let target: string | null = null;
    let plugin = '';
    let providerLabel = spec.provider;
    let snapshotRequest = requestText;
    if (kind === 'voice') {
        const engine = voiceJobEngine(options.engine?.trim());
        target = engine.name;
        plugin = engine.plugin;
        providerLabel = engine.name;
    } else if (kind === 'image') {
        plugin = spec.plugin();
        const route = options.route?.trim() as ImageRouteUse;
        if (!(['cover', 'card', 'figure', 'desk'] as readonly string[]).includes(route)) {
            throw new JobUsageError(
                `unknown image route '${String(options.route)}' (expected cover, card, figure or desk)`,
            );
        }
        target = route;
        try {
            const config = await readConfig(configPath(), fs);
            snapshotRequest = await buildImageSnapshot(requestText, parsedRequest, route, config);
        } catch (error) {
            if (error instanceof ImageRoutesConfigError) throw new JobUsageError(error.message);
            throw error;
        }
    } else {
        plugin = spec.plugin();
    }
    const hash = kind === 'video-gen' ? requestHash(requestText) : requestHash(JSON.stringify([target, requestText]));

    const store = await openStore({ path: workspace.storePath });
    try {
        const jobId = newJobId(kind);
        const deadlineAt = now() + spec.deadlineMs;
        // The child reads only this immutable snapshot, so a later caller cannot change the
        // queued input, and the stored request path is never a path the caller can rewrite.
        const snapshotDir = join(workspace.jobDir, jobId);
        const snapshotPath = join(snapshotDir, 'request.json');
        if (options.agent === true) {
            const config = await readConfig(configPath(), fs).catch(() => ({}));
            const { overCapError, priceAgentJob } = await import('./job-spend');
            // The image route is resolved into the snapshot (provider/model/fallback), so pricing
            // reads the snapshot's imageGen rather than the caller's pre-route request.
            const spendRequest =
                kind === 'image' && snapshotRequest !== requestText
                    ? (JSON.parse(snapshotRequest) as unknown)
                    : parsedRequest;
            // Price with the env the plugin child will actually run with (config env block included).
            const env = pluginProcessEnv('generator', plugin);
            const plan = priceAgentJob({ kind, target, parsedRequest: spendRequest, config, env });
            if (!plan.free) {
                const reservation = await store.jobSpend.reserve(
                    { key, requestHash: hash, provider: plan.provider, estimateUsd: plan.estimateUsd },
                    plan.capUsd30d,
                    now(),
                );
                if (reservation.status === 'conflict') {
                    throw new JobUsageError(
                        `job key '${key}' already names a different request identity; refusing to spawn; daily-run spending is not counted`,
                    );
                }
                if (reservation.status === 'over-cap') {
                    throw overCapError(plan.estimateUsd, reservation.spentUsd, plan.capUsd30d);
                }
            }
        }
        const { elected, row } = await store.externalJobs.elect({
            key,
            jobId,
            kind,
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
            if (row.kind !== kind || row.requestHash !== hash || row.outputPath !== outputPath) {
                throw new JobUsageError(
                    `job key '${key}' already names ${row.jobId} with a different request/output identity; refusing to spawn`,
                );
            }
            return { jobId: row.jobId, provider: providerLabel };
        }

        // Only the elected submitter writes: a losing key never mutates an artifact.
        await fs.ensureDir(snapshotDir);
        await fs.writeFile(snapshotPath, snapshotRequest);
        const identity: JobIdentity = { kind, target, plugin };
        await fs.writeFile(join(snapshotDir, 'job.json'), JSON.stringify(identity));

        const logPath = join(snapshotDir, JOB_LOG_NAME);
        const token = row.supervisorToken;
        try {
            // The detached launcher is the default; tests inject a recorder instead of spawning.
            const spawn = deps.spawnSupervisor ?? launchDetachedSupervisor;
            const pid = spawn({ jobId: row.jobId, worksDir: workspace.worksDir, token, logPath, kind });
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
        return { jobId: row.jobId, provider: providerLabel };
    } finally {
        await store.close();
    }
}

/**
 * The image snapshot (0577): put the route's resolved provider/model/fallback into
 * `docs[0].metadata.imageGen`. A request that already names provider/model/fallback is refused
 * (the route is the one source); an unset desk route leaves the request untouched.
 */
async function buildImageSnapshot(
    requestText: string,
    parsed: unknown,
    route: ImageRouteUse,
    config: Awaited<ReturnType<typeof readConfig>>,
): Promise<string> {
    if (!Array.isArray(parsed) || parsed.length === 0 || parsed[0] === null || typeof parsed[0] !== 'object') {
        throw new JobUsageError('an image request must be a non-empty Doc[] array');
    }
    const docs = parsed as Record<string, unknown>[];
    const doc = docs[0] as Record<string, unknown>;
    const metadata =
        doc.metadata !== null && typeof doc.metadata === 'object' && !Array.isArray(doc.metadata)
            ? (doc.metadata as Record<string, unknown>)
            : {};
    const imageGen =
        metadata.imageGen !== null && typeof metadata.imageGen === 'object' && !Array.isArray(metadata.imageGen)
            ? (metadata.imageGen as Record<string, unknown>)
            : {};
    for (const key of ['provider', 'model', 'fallback']) {
        if (Object.hasOwn(imageGen, key)) {
            throw new JobUsageError(`image request must not name '${key}' when --route is given`);
        }
    }
    let resolved: ReturnType<typeof resolveImageRoute>;
    try {
        resolved = resolveImageRoute(route, config);
    } catch (error) {
        if (error instanceof ImageRoutesConfigError) throw new JobUsageError(error.message);
        throw error;
    }
    if (resolved === undefined) return requestText;
    const nextImageGen: Record<string, unknown> = {
        ...imageGen,
        provider: resolved.provider,
        ...(resolved.model === '' ? {} : { model: resolved.model }),
        ...(resolved.fallback === ''
            ? {}
            : {
                  fallback:
                      resolved.fallback === 'true'
                          ? true
                          : resolved.fallback
                                .split(',')
                                .map((name) => name.trim())
                                .filter((name) => name !== ''),
              }),
    };
    const nextDocs = [{ ...doc, metadata: { ...metadata, imageGen: nextImageGen } }, ...docs.slice(1)];
    return JSON.stringify(nextDocs);
}

/**
 * `kk job status <kind> <jobId>` — read the job, reconcile a lost supervisor, and emit the Spur status shape.
 *
 * A terminal job is returned as stored. A non-terminal job whose supervisor is gone (dead pid or
 * a heartbeat older than the grace window) takes the SAME cleanup path `cancel` uses — reconcile
 * the evidence, never resubmit.
 */
export async function statusJob(options: {
    kind: JobKind;
    jobId: string;
    worksDir: string;
    deps?: JobDeps;
}): Promise<SpurJobStatus> {
    const deps = options.deps ?? {};
    const workspace = resolveJobWorkspace(options.worksDir, options.kind);
    const store = await openStore({ path: workspace.storePath });
    try {
        const row = await store.externalJobs.findByJobId(options.jobId);
        if (row === undefined || row.kind !== options.kind) {
            throw new JobUsageError(`unknown ${options.kind} job '${options.jobId}' in ${workspace.worksDir}`);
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
    if (row.state === 'pending' && row.heartbeatAt !== null) {
        status.message = 'waiting for the local model slot or the daily-run window';
    }
    return status;
}

/**
 * `kk job cancel <kind> <jobId>` — persist the intent, signal the verified supervisor, then reconcile.
 *
 * The intent is written BEFORE any signal so a supervisor that dies mid-cleanup cannot be read
 * as a success. A terminal job is a JSON no-op (`cancelled: false`), never an error.
 */
export async function cancelJob(options: {
    kind: JobKind;
    jobId: string;
    worksDir: string;
    deps?: JobDeps;
}): Promise<{ cancelled: boolean; message?: string }> {
    const deps = options.deps ?? {};
    const now = deps.now ?? Date.now;
    const workspace = resolveJobWorkspace(options.worksDir, options.kind);
    const store = await openStore({ path: workspace.storePath });
    try {
        const existing = await store.externalJobs.findByJobId(options.jobId);
        if (existing === undefined || existing.kind !== options.kind) {
            throw new JobUsageError(`unknown ${options.kind} job '${options.jobId}' in ${workspace.worksDir}`);
        }
        if (existing.state === 'succeeded' || existing.state === 'failed') {
            return { cancelled: false, message: 'already terminal' };
        }
        const requested = await store.externalJobs.requestCancel(options.jobId, now());
        if (requested === undefined) {
            throw new JobUsageError(`unknown ${options.kind} job '${options.jobId}' in ${workspace.worksDir}`);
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
