import { basename, dirname, extname, join } from 'node:path';
import { type RenderProvenance, RenderProvenanceSchema, type VideoRenderProvider } from '@gobing-ai/kk-core';
import { type ExternalJobsDao, openStore } from '@gobing-ai/kk-store';
import type { FileSystem } from '@gobing-ai/ts-runtime';
import {
    appendLedger,
    assertBudget,
    BUDGET_LOCK_NAME,
    type BudgetLock,
    budgetLeaseTtlMs,
    budgetWindowMs,
    type ColabGpu,
    createKkBudgetLock,
    DEFAULT_MAX_MONTHLY_CCU,
    estimateCcu,
    LOCK_DB_NAME,
    readRolling30d,
} from './ccu-ledger';
import type { ProcessResult, RunProcess } from './process';

/**
 * `google-colab-cli` batch runner (0451 R1/R2).
 *
 * Create the session before inference so local media can be uploaded to the fresh VM.
 */

/** Job kinds this runner can dispatch (0452 adds the avatar workers). */
export type ColabJobType = Exclude<VideoRenderProvider, 'local-ken-burns'>;

/** One GPU job. */
export interface ColabJob {
    jobType: ColabJobType;
    gpu: ColabGpu;
    /** Local path of the worker script that is uploaded and executed. */
    script: string;
    /** Local media, ordered as stills for Wan or portrait then audio for a presenter. */
    inputPaths: string[];
    /** Files the worker imports or reads beside itself, staged into `COLAB_SUPPORT_DIR` by basename. */
    supportPaths?: string[];
    /** Local Drive OAuth token file to upload to `COLAB_DRIVE_TOKEN_PATH` (never passed in argv). */
    driveTokenPath?: string;
    /** Local output file names. */
    outputNames: string[];
    /** Remote directory the worker writes into. */
    remoteDir: string;
    /** Absolute episode run date, used in the session name. */
    runDate: string;
    /** Hard local cap; the CLI also gets `--timeout` and the seam kills the group at this + 60s. */
    timeoutMs: number;
    /** Extra `--env KEY=VALUE` pairs (the cache dir is added by the runner). */
    env?: Record<string, string>;
    /** H3 only: native frames at 24 fps for the generated clip. */
    frames?: number;
    /** Appended to the worker log name so per-window jobs keep their own log (0530). */
    logSuffix?: string;
}

/** Worker-reported provenance beyond the cache mode (H3 today); every field is optional. */
export type WorkerProvenance = Omit<RenderProvenance, 'cache'>;

/** Outcome of one job; `ok:false` never throws — the caller falls back (R5). */
/** Per-stage wall-clock seconds, measured with the runner's own clock (0531 R2). */
export interface ColabStageSec {
    allocate: number;
    upload: number;
    exec: number;
    download: number;
    stop: number;
}

export interface ColabJobResult {
    ok: boolean;
    outputs: string[];
    durationSec: number;
    cache: 'drive' | 'local';
    estimatedCcu: number;
    provenance?: WorkerProvenance;
    error?: string;
    /** Measured stage seconds; a stage that never ran is absent (0531 R2). */
    stageSec?: Partial<ColabStageSec>;
    /** Bounded worker stderr of a successful run, where the worker prints its own timings (0531 R3). */
    workerLog?: string;
}

/** Worker self-timings parsed out of its stderr; a line that is missing or unusable is `null`. */
export interface MusetalkTiming {
    bootstrapSec: number | null;
    inferenceSec: number | null;
}

const ENV_READY = /env ready after ([\d.]+)s/;
const INFERENCE_DONE = /inference done after ([\d.]+)s/;

/**
 * Read the MuseTalk worker's own timings (0531 R3). Both numbers are measured from worker start
 * (`python/colab_musetalk.py` takes one `time.monotonic()` before the bootstrap), so inference is the
 * second minus the first. A missing or unreadable line yields `null` — the timing record never guesses.
 */
export function parseMusetalkTiming(log: string): MusetalkTiming {
    const bootstrap = ENV_READY.exec(log);
    const inference = INFERENCE_DONE.exec(log);
    const bootstrapSec = bootstrap === null ? null : Number.parseFloat(bootstrap[1] as string);
    const inferenceAt = inference === null ? null : Number.parseFloat(inference[1] as string);
    const usable = (value: number | null): value is number => value !== null && Number.isFinite(value);
    return {
        bootstrapSec: usable(bootstrapSec) ? bootstrapSec : null,
        inferenceSec:
            usable(bootstrapSec) && usable(inferenceAt) && inferenceAt >= bootstrapSec
                ? Number((inferenceAt - bootstrapSec).toFixed(2))
                : null,
    };
}

/** Everything the runner touches that a test can replace. */
export interface ColabDeps {
    runProcess: RunProcess;
    fs: FileSystem;
    /** `<works_dir>/colab-ccu-ledger.jsonl`. */
    ledgerPath: string;
    /** Local directory downloaded outputs land in. */
    outputDir: string;
    /** Cache directory handed to the worker (Drive path by default). */
    cacheDir?: string;
    maxMonthlyCcu?: number;
    /** Extra wall-clock allowance on top of `timeoutMs` before the group is killed. */
    killGraceMs?: number;
    now?: () => number;
    /** Works root shared by every video workflow. Defaults to the ledger's own directory. */
    worksRoot?: string;
    /** Admission claim seam; defaults to `kk lock` against `<worksRoot>/kk.db`. */
    budgetLock?: BudgetLock;
    /** Lease TTL override (tests pin a short one). */
    lockTtlMs?: number;
    /**
     * Durable per-session reservation rows (ADR-066 R5). Opens `<worksRoot>/kk.db` by default;
     * tests inject the DAO so no store file is created.
     */
    externalJobs?: ExternalJobsDao;
    /** Explicit store path override for the reservation rows. */
    storePath?: string;
    /** The managed external job this session belongs to (null for a direct caller). */
    jobId?: string | null;
}

/** How long one reserve/settle critical section holds the budget claim (R5: SHORT claims only). */
export const BUDGET_CLAIM_HOLD_MS = 60_000;
/** Bounded retries for claim contention — a short claim is worth waiting for, never bypassing. */
export const BUDGET_CLAIM_ATTEMPTS = 5;
/** Delay between claim attempts. */
export const BUDGET_CLAIM_RETRY_MS = 200;

/** Default Drive cache path inside a Colab VM (R2). */
export const DEFAULT_COLAB_CACHE_DIR = '/content/drive/MyDrive/kk-video-cache';
/** Local allowance on top of the job deadline before the process group is killed (R1). */
export const LOCAL_KILL_GRACE_MS = 60_000;
/** Marker the worker prints on its last line with its JSON result. */
export const WORKER_RESULT_MARKER = 'KK_COLAB_RESULT ';
/**
 * `colab exec --file` ships only the worker source; its siblings are staged here (the worker's default).
 * Flat under `/content` because `colab upload` creates no parent directory: a nested target 500s on a
 * fresh VM (observed 2026-12-04, the first live H3 run).
 */
export const COLAB_SUPPORT_DIR = '/content';
/** Remote path where the runner uploads the operator's Drive token file (0463 R1). */
export const COLAB_DRIVE_TOKEN_PATH = '/content/kk-drive-token.json';
/** Cap for `colab new`: a live A100 allocation took 2m45s, so the 120s per-stage cap is too short. */
export const COLAB_ALLOCATE_TIMEOUT_MS = 600_000;
/** Bytes kept per stream in the worker log of a failed run (0453 R3). */
export const WORKER_LOG_MAX_BYTES = 1_048_576;
const STAGE_TIMEOUT_MS = 120_000;

/**
 * The remote artifact name one job type writes for output `index` (D91 R7, 0459).
 *
 * WHY explicit instead of a `wan21 ? clip : presenter` branch: the H3 job also writes clips, and the
 * old branch would have downloaded `presenter.mp4` for it. The mapping is the runner's contract with
 * each worker script, so it is data with a validation pass rather than a ternary.
 */
export function remoteArtifactName(jobType: ColabJob['jobType'], index: number, totalOutputs = 1): string {
    if (!Number.isInteger(index) || index < 0) {
        throw new Error(`colab: output index must be a non-negative integer (got ${index})`);
    }
    if (jobType === 'wan21-i2v' || jobType === 'comfyui-minimax-h3') return `clip-${index}.mp4`;
    // A batched presenter job renders ordered segments in one session; each needs its own remote name.
    return totalOutputs > 1 ? `presenter-${index + 1}.mp4` : 'presenter.mp4';
}

/** Transfer only unique, expected basenames: a worker cannot make the runner fetch an arbitrary path. */
export function assertTransferableArtifact(name: string): string {
    const base = name.split('/').pop() ?? '';
    if (base === '' || base !== name || base.startsWith('.') || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(base)) {
        throw new Error(`colab: refusing to transfer unexpected artifact name ${JSON.stringify(name)}`);
    }
    return base;
}

/** A distinct session for each attempt, including retries for the same date and provider. */
export function sessionName(job: ColabJob): string {
    return `kk-video-${job.runDate}-${job.jobType}-${crypto.randomUUID()}`;
}

/** Native H3 clip length in frames at 24 fps (the pinned graph's baseline; ~3 s). */
export const H3_DEFAULT_FRAMES = 73;

function presenterInputError(job: ColabJob): string | undefined {
    if (job.jobType !== 'musetalk' && job.jobType !== 'echomimic-v2') return;
    const audioCount = job.inputPaths.length - 1;
    if (
        audioCount < 1 ||
        audioCount !== job.outputNames.length ||
        (job.jobType === 'echomimic-v2' && audioCount !== 1)
    ) {
        return `colab: ${job.jobType} presenter requires a portrait and ${job.jobType === 'musetalk' ? 'one or more audio/output pairs' : 'one audio/output pair'}`;
    }
}

/** Execute the local worker in the session where the media has been staged. */
export function buildColabArgv(job: ColabJob, session: string, cacheDir: string = DEFAULT_COLAB_CACHE_DIR): string[] {
    const error = presenterInputError(job);
    if (error) throw new Error(error);
    const inputs = job.inputPaths.map((path, index) => `/content/kk-input-${index}${extname(path)}`);
    // Each worker's argv is its own contract: Wan and H3 take stills and write clip-N.mp4; a
    // presenter worker takes portrait + audio and writes presenter.mp4.
    const scriptArgs =
        job.jobType === 'wan21-i2v'
            ? ['--images', ...inputs, '--out-dir', job.remoteDir]
            : job.jobType === 'comfyui-minimax-h3'
              ? [
                    '--first-frame',
                    inputs[0],
                    '--out-dir',
                    job.remoteDir,
                    '--frames',
                    String(job.frames ?? H3_DEFAULT_FRAMES),
                ]
              : [
                    '--portrait',
                    inputs[0],
                    // One portrait + N numbered chunk WAVs, paired with N ordered remote outputs (0549).
                    ...inputs
                        .slice(1)
                        .flatMap((audio, index) => [
                            '--audio',
                            audio,
                            '--out',
                            join(job.remoteDir, remoteArtifactName(job.jobType, index, job.outputNames.length)),
                        ]),
                ];
    const env = {
        KK_COLAB_CACHE_DIR: cacheDir,
        ...(job.driveTokenPath === undefined ? {} : { KK_DRIVE_TOKEN_FILE: COLAB_DRIVE_TOKEN_PATH }),
        ...job.env,
        KK_COLAB_ARGS: JSON.stringify(scriptArgs),
    };
    const envFlags = Object.entries(env).flatMap(([key, value]) => ['--env', `${key}=${value}`]);
    return [
        process.env.KK_COLAB_BIN ?? 'colab',
        'exec',
        '--file',
        job.script,
        '--session',
        session,
        // The CLI's own timeout is an inactivity timeout; it is seconds, and 0 means unlimited.
        '--timeout',
        String(Math.max(1, Math.round(job.timeoutMs / 1000))),
        ...envFlags,
    ];
}

/** The download argv for one output (the CLI's own transfer verb). */
export function buildDownloadArgv(session: string, remotePath: string, localPath: string): string[] {
    return [process.env.KK_COLAB_BIN ?? 'colab', 'download', remotePath, localPath, '--session', session];
}

/** The teardown argv. */
export function buildStopArgv(session: string): string[] {
    return [process.env.KK_COLAB_BIN ?? 'colab', 'stop', '--session', session];
}

/** Parse the worker's `KK_COLAB_RESULT {json}` line; a silent worker reports no result. */
export function parseWorkerResult(
    stdout: string,
): { cache: 'drive' | 'local'; outputs?: string[]; provenance?: WorkerProvenance } | null {
    for (const line of stdout.split('\n').reverse()) {
        const trimmed = line.trim();
        if (!trimmed.startsWith(WORKER_RESULT_MARKER)) continue;
        try {
            const parsed = JSON.parse(trimmed.slice(WORKER_RESULT_MARKER.length)) as Record<string, unknown>;
            const cache = parsed.cache === 'drive' ? 'drive' : 'local';
            const outputs = Array.isArray(parsed.outputs)
                ? parsed.outputs.filter((entry): entry is string => typeof entry === 'string')
                : undefined;
            // Each field is validated on its own, so one malformed key never discards the rest.
            const field = <K extends keyof WorkerProvenance>(key: K) => {
                const checked = RenderProvenanceSchema.shape[key].safeParse(parsed[key]);
                return checked.success && checked.data !== undefined ? { [key]: checked.data } : {};
            };
            const provenance: WorkerProvenance = {
                ...field('comfyuiCommit'),
                ...field('comfyuiRuntimeCommit'),
                ...field('modelCache'),
            };
            return {
                cache,
                ...(outputs === undefined ? {} : { outputs }),
                ...(Object.keys(provenance).length === 0 ? {} : { provenance }),
            };
        } catch {
            return null;
        }
    }
    return null;
}

/**
 * Where a failed run keeps the worker's complete output (0453 R3); named in the returned error.
 * `suffix` keeps one job's log from overwriting another's (0530 runs one MuseTalk job per window).
 */
export function workerLogPath(outputDir: string, jobType: ColabJobType, suffix = ''): string {
    return join(outputDir, `colab-${jobType}-worker${suffix}.log`);
}

/** Keep the tail: a Python traceback states its cause on its last line, after the frames. */
function tailBytes(text: string, maxBytes: number): string {
    const bytes = new TextEncoder().encode(text);
    if (bytes.length <= maxBytes) {
        return text;
    }
    // Skip a leading partial UTF-8 sequence, so a cut CJK or emoji character never decodes as U+FFFD.
    let start = bytes.length - maxBytes;
    while (start < bytes.length) {
        const lead = bytes[start];
        if (lead === undefined || (lead & 0xc0) !== 0x80) {
            break;
        }
        start += 1;
    }
    return `…${new TextDecoder().decode(bytes.subarray(start))}`;
}

/**
 * The error suffix naming the kept worker log, or the reason it is missing: the plugin has no
 * logger, so a log that could not be written rides on the returned error instead (0453 R3).
 */
async function logSuffix(deps: ColabDeps, job: ColabJob, result: ProcessResult): Promise<string> {
    const path = workerLogPath(deps.outputDir, job.jobType, job.logSuffix ?? '');
    // Unbounded, unlike the inline excerpt (this file is what an operator reads to find the frame), but
    // proxy-token queries are stripped all the same: the log lands in the shareable output dir.
    const body =
        `# colab worker log (exit ${result.code}); each stream keeps its last 1 MiB\n` +
        `--- stdout ---\n${tailBytes(stripUrlQueries(result.stdout), WORKER_LOG_MAX_BYTES)}\n` +
        `--- stderr ---\n${tailBytes(stripUrlQueries(result.stderr), WORKER_LOG_MAX_BYTES)}\n`;
    try {
        await deps.fs.writeFile(path, body);
        return `; full worker log: ${path}`;
    } catch (thrown: unknown) {
        const reason = thrown instanceof Error ? thrown.message : String(thrown);
        return `; worker log could not be written to ${path}: ${reason}`;
    }
}

/** The CLI echoes request URLs whose query carries the session's proxy token; keep the path only. */
function stripUrlQueries(text: string): string {
    return text.replace(/(https?:\/\/[^\s?]+)\?\S*/g, '$1');
}

function bounded(text: string): string {
    const flat = stripUrlQueries(text).replace(/\s+/g, ' ').trim();
    // Keep the tail: a Python traceback states its cause on the last line, after the frames.
    return flat.length <= 300 ? flat : `…${flat.slice(-300)}`;
}

/** A failed CLI verb's detail: the CLI reports some failures (e.g. `upload`) on stdout only. */
function failureDetail(result: { stdout: string; stderr: string }): string {
    return bounded(result.stderr) || bounded(result.stdout) || 'no output';
}

/**
 * Run one GPU job: **reserve** (short claim) → create → upload → execute → download → stop →
 * **settle** (short claim). Every failure mode returns `ok:false` with a cause the caller turns
 * into a fallback warning.
 *
 * WHY the claim is short and split in two (task 0464 R5): the ledger is read-then-appended, so a
 * cross-process claim must still serialize the read/append pair — but holding it for the whole
 * render serialized every direct caller behind a 30-minute job. A reservation written BEFORE
 * allocation is visible to the next reader, so correctness no longer depends on holding the claim
 * for the render, and the reservation is the number that guards admission.
 */
export async function runColabJob(job: ColabJob, deps: ColabDeps): Promise<ColabJobResult> {
    const inputError = presenterInputError(job);
    if (inputError) {
        return { ok: false, outputs: [], durationSec: 0, cache: 'local', estimatedCcu: 0, error: inputError };
    }
    const killGraceMs = deps.killGraceMs ?? LOCAL_KILL_GRACE_MS;
    const worksRoot = deps.worksRoot ?? dirname(deps.ledgerPath);
    const lock =
        deps.budgetLock ?? createKkBudgetLock({ runProcess: deps.runProcess, dbPath: join(worksRoot, LOCK_DB_NAME) });
    const session = sessionName(job);
    const ttlMs = deps.lockTtlMs ?? budgetLeaseTtlMs(job.timeoutMs, killGraceMs);
    const now = deps.now ?? Date.now;
    const maxMonthlyCcu = deps.maxMonthlyCcu ?? DEFAULT_MAX_MONTHLY_CCU;
    // The reservation is the same worst-case window the old whole-job claim projected, so
    // admission and accounting still agree about what one attempt may cost.
    const plannedCcu = estimateCcu(job.gpu, budgetWindowMs(job.timeoutMs, killGraceMs) / 1000);

    const reserved = await reserveBudget({ job, deps, lock, session, plannedCcu, now, maxMonthlyCcu, ttlMs });
    if ('error' in reserved) {
        // Includes a reservation whose claim could not be released: the claim would strand the
        // NEXT run until its TTL, and nothing has launched yet, so this is a refusal.
        // A refusal is a pre-allocation decision: nothing launches, nothing is billed.
        return {
            ok: false,
            outputs: [],
            durationSec: 0,
            cache: 'local',
            estimatedCcu: 0,
            error: reserved.error,
        };
    }

    const outcome = await runReservedJob(job, deps, { session, killGraceMs });
    // Stop before refund: a reservation whose teardown was not confirmed stays conservative.
    await settleBudget({ job, deps, lock, session, plannedCcu, outcome, now, ttlMs });
    return outcome.result;
}

/** The parts of one attempt settlement needs that only the runner knows. */
interface AttemptOutcome {
    result: ColabJobResult;
    /** The attempt's terminal class, carried into the settlement line. */
    status: 'ok' | 'failed' | 'timeout';
    /** A confirmed `colab stop`; anything else keeps the full reservation. */
    stopped: boolean;
}

/**
 * Reserve the full projected window under one short claim, then record the session row.
 *
 * The session row is persisted BEFORE `colab new`, so an uncertain allocation is still stoppable
 * from `kk job status`/`cancel` after a crash.
 */
async function reserveBudget(args: {
    job: ColabJob;
    deps: ColabDeps;
    lock: BudgetLock;
    session: string;
    plannedCcu: number;
    now: () => number;
    maxMonthlyCcu: number;
    ttlMs: number;
}): Promise<{ ok: true } | { error: string }> {
    const claim = await acquireBounded(args.lock, args.session, args.ttlMs);
    if (!claim.acquired) {
        return {
            error: `another video run holds the colab budget claim${claim.holder === undefined || claim.holder === null ? '' : ` (${claim.holder})`}; retry after it settles`,
        };
    }
    let outcome: { ok: true } | { error: string } = { ok: true };
    let releaseError: string | undefined;
    try {
        const rolling = await readRolling30d(args.deps.ledgerPath, args.now(), args.deps.fs);
        const budget = assertBudget({
            rollingCcu: rolling.totalCcu,
            projectedCcu: args.plannedCcu,
            maxMonthlyCcu: args.maxMonthlyCcu,
        });
        if ('error' in budget) {
            outcome = { error: budget.error };
        } else {
            const startedAt = args.now();
            await appendLedger(
                args.deps.ledgerPath,
                {
                    timestamp: new Date(startedAt).toISOString(),
                    gpu: args.job.gpu,
                    durationSec: 0,
                    estimatedCcu: args.plannedCcu,
                    jobType: args.job.jobType,
                    status: 'ok',
                    kind: 'reserve',
                    ref: args.session,
                },
                args.deps.fs,
            );
            await withExternalJobs(args.deps, (dao) =>
                dao.recordSession({
                    ref: args.session,
                    jobId: args.deps.jobId ?? null,
                    session: args.session,
                    gpu: args.job.gpu,
                    startedAt,
                    reservedCcu: args.plannedCcu,
                    ledgerPath: args.deps.ledgerPath,
                    now: startedAt,
                }),
            );
        }
    } finally {
        releaseError = await releaseQuietly(args.lock, args.session);
    }
    if (releaseError !== undefined) {
        // A stranded claim blocks the next run until its short TTL; name it instead of hiding it.
        return { error: `colab budget claim could not be released: ${releaseError}` };
    }
    return outcome;
}

/**
 * Settle the reservation exactly once: stop marked, then one `settle` delta line.
 *
 * A reservation is NOT refunded when teardown could not be confirmed — the operator pays for an
 * uncertain stop rather than getting budget credited for a session that may still be running.
 */
async function settleBudget(args: {
    job: ColabJob;
    deps: ColabDeps;
    lock: BudgetLock;
    session: string;
    plannedCcu: number;
    outcome: AttemptOutcome;
    now: () => number;
    ttlMs: number;
}): Promise<void> {
    if (!args.outcome.stopped) return;
    const claim = await acquireBounded(args.lock, args.session, args.ttlMs);
    if (!claim.acquired) return;
    try {
        const settledFirst = await withExternalJobs(args.deps, (dao) => dao.markSettled(args.session, args.now()));
        if (!settledFirst) return;
        const actual = estimateCcu(args.job.gpu, args.outcome.result.durationSec);
        await appendLedger(
            args.deps.ledgerPath,
            {
                timestamp: new Date(args.now()).toISOString(),
                gpu: args.job.gpu,
                durationSec: args.outcome.result.durationSec,
                // The delta against the reservation, not a second charge.
                estimatedCcu: Number((actual - args.plannedCcu).toFixed(4)),
                jobType: args.job.jobType,
                status: args.outcome.status,
                kind: 'settle',
                ref: args.session,
            },
            args.deps.fs,
        );
    } finally {
        await releaseQuietly(args.lock, args.session);
    }
}

/** Take the budget claim, retrying a bounded number of times for a short critical section. */
async function acquireBounded(
    lock: BudgetLock,
    session: string,
    ttlMs: number,
): Promise<{ acquired: boolean; holder?: string | null }> {
    let last: { acquired: boolean; holder?: string | null } = { acquired: false };
    for (let attempt = 0; attempt < BUDGET_CLAIM_ATTEMPTS; attempt += 1) {
        last = await lock.acquire({ name: BUDGET_LOCK_NAME, owner: session, ttlMs: BUDGET_CLAIM_HOLD_MS });
        if (last.acquired) return last;
        await Bun.sleep(BUDGET_CLAIM_RETRY_MS);
    }
    void ttlMs;
    return last;
}

/**
 * Release the claim.
 *
 * @returns the failure message, or `undefined` when the claim was freed. The reserve phase turns
 *   it into a pre-allocation refusal; the settle phase ignores it, because accounting has already
 *   landed and a stale claim expires on its own short TTL.
 */
async function releaseQuietly(lock: BudgetLock, session: string): Promise<string | undefined> {
    try {
        await lock.release({ name: BUDGET_LOCK_NAME, owner: session });
        return undefined;
    } catch (thrown) {
        return thrown instanceof Error ? thrown.message : String(thrown);
    }
}

/** Run `fn` against the reservation DAO, opening and closing `<worksRoot>/kk.db` when needed. */
async function withExternalJobs<T>(deps: ColabDeps, fn: (dao: ExternalJobsDao) => Promise<T>): Promise<T | undefined> {
    if (deps.externalJobs !== undefined) return fn(deps.externalJobs);
    try {
        const store = await openStore({
            path: deps.storePath ?? join(deps.worksRoot ?? dirname(deps.ledgerPath), LOCK_DB_NAME),
        });
        try {
            return await fn(store.externalJobs);
        } finally {
            await store.close();
        }
    } catch {
        // The ledger reservation already guarded admission; a store that cannot open must not
        // turn a booked render into a crash. Reconciliation then over-counts (conservative).
        return undefined;
    }
}

/** The reserved section: lifecycle → teardown. Accounting is the caller's reserve/settle pair. */
async function runReservedJob(
    job: ColabJob,
    deps: ColabDeps,
    claim: { session: string; killGraceMs: number },
): Promise<AttemptOutcome> {
    const now = deps.now ?? Date.now;
    const cacheDir = deps.cacheDir ?? DEFAULT_COLAB_CACHE_DIR;

    const session = claim.session;
    const startedAt = now();
    const deadline = startedAt + job.timeoutMs + claim.killGraceMs;
    // 0531 R2: measured, never derived. A stage that never runs leaves no key.
    const stageSec: Partial<ColabStageSec> = {};
    const timed = async <T>(stage: keyof ColabStageSec, fn: () => Promise<T>): Promise<T> => {
        const from = now();
        try {
            return await fn();
        } finally {
            stageSec[stage] = Number(((now() - from) / 1000).toFixed(2));
        }
    };
    const addTime = (stage: keyof ColabStageSec, from: number): void => {
        stageSec[stage] = Number(((stageSec[stage] ?? 0) + (now() - from) / 1000).toFixed(2));
    };
    let workerLog: string | undefined;
    const remaining = (): number => {
        const timeoutMs = deadline - now();
        if (timeoutMs <= 0) throw new Error('colab job timed out');
        return timeoutMs;
    };
    let outputs: string[] = [];
    let cache: 'drive' | 'local' = 'local';
    let provenance: WorkerProvenance | undefined;
    let error: string | undefined;
    let status: 'ok' | 'failed' | 'timeout' = 'failed';
    // Declared outside the teardown block because settlement reads it after the finally runs.
    let stopError: string | undefined;

    try {
        const cli = process.env.KK_COLAB_BIN ?? 'colab';
        const stage = async (argv: string[], capMs: number = STAGE_TIMEOUT_MS): Promise<void> => {
            const result = await deps.runProcess(argv, { timeoutMs: Math.min(capMs, remaining()) });
            if (result.code !== 0) {
                throw new Error(`colab ${argv[1]} failed (exit ${result.code}): ${failureDetail(result)}`);
            }
        };
        // No `drivemount` (0453 R2): the CLI's mount needs a per-VM browser consent, which no cron run
        // can give. Weights arrive through the Drive REST cache (Wan, H3) or a VM-local download.
        await timed('allocate', () =>
            stage([cli, 'new', '--session', session, '--gpu', job.gpu], COLAB_ALLOCATE_TIMEOUT_MS),
        );
        // Every upload is one `upload` stage: the VM is paid for while they run.
        const uploadFrom = now();
        for (const [index, path] of job.inputPaths.entries()) {
            await stage([cli, 'upload', path, `/content/kk-input-${index}${extname(path)}`, '--session', session]);
        }
        for (const path of job.supportPaths ?? []) {
            await stage([cli, 'upload', path, `${COLAB_SUPPORT_DIR}/${basename(path)}`, '--session', session]);
        }
        if (job.driveTokenPath !== undefined) {
            await stage([cli, 'upload', job.driveTokenPath, COLAB_DRIVE_TOKEN_PATH, '--session', session]);
        }
        addTime('upload', uploadFrom);
        const result = await timed('exec', () =>
            deps.runProcess(buildColabArgv(job, session, cacheDir), { timeoutMs: remaining() }),
        );
        if (result.code === 0) workerLog = tailBytes(stripUrlQueries(result.stderr), WORKER_LOG_MAX_BYTES);
        if (result.code !== 0) {
            error = `colab run failed (exit ${result.code}): ${failureDetail(result)}`;
            error += await logSuffix(deps, job, result);
        } else {
            const worker = parseWorkerResult(result.stdout);
            if (worker === null) {
                error = 'colab worker produced no KK_COLAB_RESULT line';
                error += await logSuffix(deps, job, result);
            } else {
                cache = worker.cache;
                provenance = worker.provenance;
                const downloaded: string[] = [];
                const seenRemote = new Set<string>();
                const downloadFrom = now();
                for (const [index, name] of job.outputNames.entries()) {
                    const localPath = join(deps.outputDir, name);
                    const remoteName = assertTransferableArtifact(
                        remoteArtifactName(job.jobType, index, job.outputNames.length),
                    );
                    if (seenRemote.has(remoteName)) {
                        error = `colab worker declared the same remote artifact twice: ${remoteName}`;
                        break;
                    }
                    seenRemote.add(remoteName);
                    // A stale local file from an earlier run must not satisfy this download.
                    if (await deps.fs.exists(localPath)) await deps.fs.deleteFile(localPath);
                    const download = await deps.runProcess(
                        buildDownloadArgv(session, join(job.remoteDir, remoteName), localPath),
                        { timeoutMs: Math.min(STAGE_TIMEOUT_MS, remaining()) },
                    );
                    if (download.code !== 0) {
                        error = `colab download of ${name} failed (exit ${download.code}): ${failureDetail(download)}`;
                        break;
                    }
                    const stat = await deps.fs.stat(localPath);
                    if (stat === null || !stat.isFile() || stat.size <= 0) {
                        error = `colab download of ${name} wrote no readable file at ${localPath}`;
                        break;
                    }
                    downloaded.push(localPath);
                }
                addTime('download', downloadFrom);
                if (error === undefined && downloaded.length !== job.outputNames.length) {
                    error = `colab produced ${downloaded.length}/${job.outputNames.length} outputs`;
                }
                if (error === undefined) {
                    outputs = downloaded;
                    status = 'ok';
                }
            }
        }
    } catch (thrown: unknown) {
        error = `colab run threw: ${thrown instanceof Error ? thrown.message : String(thrown)}`;
        status = /timeout/i.test(error) ? 'timeout' : 'failed';
    } finally {
        try {
            const stopFrom = now();
            const stopped = await deps.runProcess(buildStopArgv(session), { timeoutMs: 60_000 });
            addTime('stop', stopFrom);
            if (stopped.code !== 0) stopError = bounded(stopped.stderr) || `exit ${stopped.code}`;
        } catch (thrown: unknown) {
            stopError = thrown instanceof Error ? thrown.message : String(thrown);
        }
        if (stopError !== undefined) {
            error = `${error === undefined ? '' : `${error}. `}colab could not stop session ${session}: ${stopError}`;
            if (status === 'ok') status = 'failed';
        }
    }

    const durationSec = Number(((now() - startedAt) / 1000).toFixed(2));
    const estimatedCcu = estimateCcu(job.gpu, durationSec);
    return {
        status,
        // Teardown is the settlement precondition: an unconfirmed stop keeps the reservation.
        stopped: stopError === undefined,
        result: {
            ok: status === 'ok',
            outputs,
            durationSec,
            cache,
            estimatedCcu,
            ...(provenance === undefined ? {} : { provenance }),
            ...(error === undefined ? {} : { error }),
            ...(Object.keys(stageSec).length === 0 ? {} : { stageSec }),
            ...(workerLog === undefined ? {} : { workerLog }),
        },
    };
}
