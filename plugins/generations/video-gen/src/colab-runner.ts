import { basename, dirname, extname, join } from 'node:path';
import { type RenderProvenance, RenderProvenanceSchema } from '@gobing-ai/kk-core';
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
import type { RunProcess } from './process';

/**
 * `google-colab-cli` batch runner (0451 R1/R2).
 *
 * Create the session before inference so local media can be uploaded to the fresh VM.
 */

/** Job kinds this runner can dispatch (0452 adds the avatar workers). */
export type ColabJobType = 'wan21-i2v' | 'comfyui-minimax-h3' | 'musetalk' | 'echomimic-v2';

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
}

/** Worker-reported provenance beyond the cache mode (H3 today); every field is optional. */
export type WorkerProvenance = Omit<RenderProvenance, 'cache'>;

/** Outcome of one job; `ok:false` never throws — the caller falls back (R5). */
export interface ColabJobResult {
    ok: boolean;
    outputs: string[];
    durationSec: number;
    cache: 'drive' | 'local';
    estimatedCcu: number;
    provenance?: WorkerProvenance;
    error?: string;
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
}

/** Default Drive cache path inside a Colab VM (R2). */
export const DEFAULT_COLAB_CACHE_DIR = '/content/drive/MyDrive/kk-video-cache';
/** Local allowance on top of the job deadline before the process group is killed (R1). */
export const LOCAL_KILL_GRACE_MS = 60_000;
/** Marker the worker prints on its last line with its JSON result. */
export const WORKER_RESULT_MARKER = 'KK_COLAB_RESULT ';
/** `colab exec --file` ships only the worker source; its siblings are staged here (the worker's default). */
export const COLAB_SUPPORT_DIR = '/content/kk-support';
/** Cap for `colab new`: a live A100 allocation took 2m45s, so the 120s per-stage cap is too short. */
export const COLAB_ALLOCATE_TIMEOUT_MS = 600_000;
const STAGE_TIMEOUT_MS = 120_000;

/**
 * The remote artifact name one job type writes for output `index` (D91 R7, 0459).
 *
 * WHY explicit instead of a `wan21 ? clip : presenter` branch: the H3 job also writes clips, and the
 * old branch would have downloaded `presenter.mp4` for it. The mapping is the runner's contract with
 * each worker script, so it is data with a validation pass rather than a ternary.
 */
export function remoteArtifactName(jobType: ColabJob['jobType'], index: number): string {
    if (!Number.isInteger(index) || index < 0) {
        throw new Error(`colab: output index must be a non-negative integer (got ${index})`);
    }
    return jobType === 'wan21-i2v' || jobType === 'comfyui-minimax-h3' ? `clip-${index}.mp4` : 'presenter.mp4';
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

/** Execute the local worker in the session where the media has been staged. */
export function buildColabArgv(job: ColabJob, session: string, cacheDir: string = DEFAULT_COLAB_CACHE_DIR): string[] {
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
              : ['--portrait', inputs[0], '--audio', inputs[1], '--out', join(job.remoteDir, 'presenter.mp4')];
    const env = {
        KK_COLAB_CACHE_DIR: cacheDir,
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

function bounded(text: string): string {
    return text.replace(/\s+/g, ' ').trim().slice(0, 300);
}

/**
 * Run one GPU job: **admission claim** → budget check → create → upload → execute → download →
 * stop → ledger → release. Every failure mode returns `ok:false` with a cause the caller turns into
 * a fallback warning.
 *
 * WHY the claim wraps everything: the ledger is read-then-appended, so without a cross-process claim
 * two video workflows can both see headroom and both spend it (D91 R8). The claim is taken before
 * the read and released only after the ledger line lands, so the amount the next run sees is the
 * amount this one actually spent.
 */
export async function runColabJob(job: ColabJob, deps: ColabDeps): Promise<ColabJobResult> {
    const killGraceMs = deps.killGraceMs ?? LOCAL_KILL_GRACE_MS;
    const worksRoot = deps.worksRoot ?? dirname(deps.ledgerPath);
    const lock =
        deps.budgetLock ?? createKkBudgetLock({ runProcess: deps.runProcess, dbPath: join(worksRoot, LOCK_DB_NAME) });
    const session = sessionName(job);
    const ttlMs = deps.lockTtlMs ?? budgetLeaseTtlMs(job.timeoutMs, killGraceMs);
    const claim = await lock.acquire({ name: BUDGET_LOCK_NAME, owner: session, ttlMs });
    if (!claim.acquired) {
        // A busy claim is a pre-allocation refusal: nothing launches, nothing is billed.
        return {
            ok: false,
            outputs: [],
            durationSec: 0,
            cache: 'local',
            estimatedCcu: 0,
            error: `another video run holds the colab budget claim${claim.holder === undefined || claim.holder === null ? '' : ` (${claim.holder})`}; retry after it settles`,
        };
    }

    let releaseError: string | undefined;
    const result = await (async (): Promise<ColabJobResult> => {
        try {
            return await runClaimedJob(job, deps, { session, killGraceMs });
        } finally {
            try {
                await lock.release({ name: BUDGET_LOCK_NAME, owner: session });
            } catch (thrown: unknown) {
                releaseError = thrown instanceof Error ? thrown.message : String(thrown);
            }
        }
    })();
    if (releaseError === undefined) return result;
    // A stale claim blocks the next run until its lease expires; name it instead of hiding it.
    return {
        ...result,
        ok: false,
        error: `${result.error === undefined ? '' : `${result.error}. `}colab budget claim could not be released: ${releaseError}`,
    };
}

/** The claim-held section: budget read → projection → lifecycle → teardown → ledger append. */
async function runClaimedJob(
    job: ColabJob,
    deps: ColabDeps,
    claim: { session: string; killGraceMs: number },
): Promise<ColabJobResult> {
    const now = deps.now ?? Date.now;
    const cacheDir = deps.cacheDir ?? DEFAULT_COLAB_CACHE_DIR;
    const maxMonthlyCcu = deps.maxMonthlyCcu ?? DEFAULT_MAX_MONTHLY_CCU;
    // Projected spend counts the same worst-case window the claim's lease covers, so admission and
    // accounting never disagree about what one attempt may cost.
    const plannedCcu = estimateCcu(job.gpu, budgetWindowMs(job.timeoutMs, claim.killGraceMs) / 1000);
    const rolling = await readRolling30d(deps.ledgerPath, now(), deps.fs);
    const budget = assertBudget({ rollingCcu: rolling.totalCcu, projectedCcu: plannedCcu, maxMonthlyCcu });
    if ('error' in budget) {
        // A budget refusal is not a job: nothing launches, nothing is billed.
        return { ok: false, outputs: [], durationSec: 0, cache: 'local', estimatedCcu: 0, error: budget.error };
    }

    const session = claim.session;
    const startedAt = now();
    const deadline = startedAt + job.timeoutMs + claim.killGraceMs;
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

    try {
        const cli = process.env.KK_COLAB_BIN ?? 'colab';
        const stage = async (argv: string[], capMs: number = STAGE_TIMEOUT_MS): Promise<void> => {
            const result = await deps.runProcess(argv, { timeoutMs: Math.min(capMs, remaining()) });
            if (result.code !== 0) {
                throw new Error(
                    `colab ${argv[1]} failed (exit ${result.code}): ${bounded(result.stderr) || 'no stderr'}`,
                );
            }
        };
        await stage([cli, 'new', '--session', session, '--gpu', job.gpu], COLAB_ALLOCATE_TIMEOUT_MS);
        const requestedCache = job.env?.KK_COLAB_CACHE_DIR ?? cacheDir;
        if (requestedCache === '/content/drive' || requestedCache.startsWith('/content/drive/')) {
            // Colab's CLI brokers Drive credentials. An unavailable mount leaves the worker on its local cache.
            await stage([cli, 'drivemount', '/content/drive', '--session', session]).catch(() => undefined);
        }
        for (const [index, path] of job.inputPaths.entries()) {
            await stage([cli, 'upload', path, `/content/kk-input-${index}${extname(path)}`, '--session', session]);
        }
        for (const path of job.supportPaths ?? []) {
            await stage([cli, 'upload', path, `${COLAB_SUPPORT_DIR}/${basename(path)}`, '--session', session]);
        }
        const result = await deps.runProcess(buildColabArgv(job, session, cacheDir), {
            timeoutMs: remaining(),
        });
        if (result.code !== 0) {
            error = `colab run failed (exit ${result.code}): ${bounded(result.stderr) || 'no stderr'}`;
        } else {
            const worker = parseWorkerResult(result.stdout);
            if (worker === null) {
                error = 'colab worker produced no KK_COLAB_RESULT line';
            } else {
                cache = worker.cache;
                provenance = worker.provenance;
                const downloaded: string[] = [];
                const seenRemote = new Set<string>();
                for (const [index, name] of job.outputNames.entries()) {
                    const localPath = join(deps.outputDir, name);
                    const remoteName = assertTransferableArtifact(remoteArtifactName(job.jobType, index));
                    if (seenRemote.has(remoteName)) {
                        error = `colab worker declared the same remote artifact twice: ${remoteName}`;
                        break;
                    }
                    seenRemote.add(remoteName);
                    const download = await deps.runProcess(
                        buildDownloadArgv(session, join(job.remoteDir, remoteName), localPath),
                        { timeoutMs: Math.min(STAGE_TIMEOUT_MS, remaining()) },
                    );
                    if (download.code !== 0) {
                        error = `colab download of ${name} failed (exit ${download.code}): ${bounded(download.stderr) || 'no stderr'}`;
                        break;
                    }
                    downloaded.push(localPath);
                }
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
        let stopError: string | undefined;
        try {
            const stopped = await deps.runProcess(buildStopArgv(session), { timeoutMs: 60_000 });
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
    await appendLedger(
        deps.ledgerPath,
        {
            timestamp: new Date(now()).toISOString(),
            gpu: job.gpu,
            durationSec,
            estimatedCcu,
            jobType: job.jobType,
            status,
        },
        deps.fs,
    );

    return {
        ok: status === 'ok',
        outputs,
        durationSec,
        cache,
        estimatedCcu,
        ...(provenance === undefined ? {} : { provenance }),
        ...(error === undefined ? {} : { error }),
    };
}
