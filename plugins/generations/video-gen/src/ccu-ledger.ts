import { dirname, join, resolve } from 'node:path';
import type { FileSystem } from '@gobing-ai/ts-runtime';
import type { RunProcess } from './process';

/**
 * Rolling Colab compute-unit ledger (`0451 R3`).
 *
 * The numbers are an *estimate* by design: Google exposes no per-job CCU query, so the ledger
 * multiplies wall-clock GPU time by a conservative hourly burn rate. It lives under the works dir
 * (ADR-042: disposable, not mission-critical config) — losing it costs the operator a manual
 * re-estimate, nothing more.
 */

/** Conservative burn factors per accelerator, in compute units per hour. */
export const CCU_PER_HOUR = { T4: 2, L4: 3, A100: 7 } as const;

/** Accelerators this plugin can request. */
export type ColabGpu = keyof typeof CCU_PER_HOUR;

/** One ledger line. */
export interface CcuLedgerEntry {
    timestamp: string;
    gpu: ColabGpu;
    durationSec: number;
    estimatedCcu: number;
    jobType: string;
    status: 'ok' | 'failed' | 'timeout';
    /**
     * Typed accounting (task 0464 R5). Omitted on every legacy line, which is summed exactly as
     * before. `reserve` is the full projected budget window written BEFORE allocation; `settle` is
     * the once-only delta between what the render actually spent and that reservation.
     */
    kind?: 'reserve' | 'settle';
    /** Session reservation this line belongs to; the pairing key of the rolling window. */
    ref?: string;
}

/** Ledger file name under the works root. */
export const LEDGER_FILE_NAME = 'colab-ccu-ledger.jsonl';

/**
 * Where the ledger lives: the works root, never the per-run directory.
 *
 * WHY the works root: the rolling 30-day window only means anything if consecutive daily runs append
 * to the SAME file. A ledger inside `<works>/<run>/` resets every day, so the cap would never guard a
 * launch. `KK_WORKS_DIR` wins when the caller knows the root; otherwise the run dir's parent is used
 * (ADR-042 layout: `<works_dir>/<workflow>/<run>`).
 */
export function resolveLedgerPath(workDir: string, env: Record<string, string | undefined> = {}): string {
    const explicit = env.KK_WORKS_DIR;
    if (typeof explicit === 'string' && explicit.trim() !== '') {
        return join(resolve(explicit.trim()), LEDGER_FILE_NAME);
    }
    return join(resolve(workDir, '..'), LEDGER_FILE_NAME);
}

/** Rolling window the cap is measured over. */
export const LEDGER_WINDOW_DAYS = 30;

/** Default monthly cap, leaving headroom under Google AI Pro's ~200 CCU/month. */
export const DEFAULT_MAX_MONTHLY_CCU = 180;

/** Estimate one job's compute units from its wall clock and accelerator. */
export function estimateCcu(gpu: ColabGpu, durationSec: number): number {
    const hours = Math.max(durationSec, 0) / 3600;
    return Number((hours * CCU_PER_HOUR[gpu]).toFixed(4));
}

function asEntry(raw: unknown): CcuLedgerEntry | null {
    if (typeof raw !== 'object' || raw === null) return null;
    const record = raw as Record<string, unknown>;
    const estimated = record.estimatedCcu;
    if (typeof estimated !== 'number' || !Number.isFinite(estimated)) return null;
    const timestamp = typeof record.timestamp === 'string' ? record.timestamp : '';
    if (Number.isNaN(Date.parse(timestamp))) return null;
    const kind = record.kind === 'reserve' || record.kind === 'settle' ? record.kind : undefined;
    const ref = typeof record.ref === 'string' && record.ref !== '' ? record.ref : undefined;
    return {
        timestamp,
        gpu: (typeof record.gpu === 'string' ? record.gpu : 'T4') as ColabGpu,
        durationSec: typeof record.durationSec === 'number' ? record.durationSec : 0,
        estimatedCcu: estimated,
        jobType: typeof record.jobType === 'string' ? record.jobType : 'unknown',
        status: record.status === 'ok' || record.status === 'timeout' ? record.status : 'failed',
        ...(kind === undefined || ref === undefined ? {} : { kind, ref }),
    };
}

/**
 * What one reservation actually costs the window.
 *
 * A reservation is accounted at the moment it was TAKEN, and its settle line only corrects that
 * same reservation — never the current window. That is what stops an expired reservation from
 * turning into a negative credit months later: an orphan `settle` (no visible `reserve`) is
 * ignored, and a pair whose reserve is outside the window contributes nothing at all.
 */
export function reservationCost(entries: readonly CcuLedgerEntry[], cutoff: number): number {
    const reserves = new Map<string, CcuLedgerEntry>();
    const settles = new Map<string, CcuLedgerEntry>();
    for (const entry of entries) {
        if (entry.kind === undefined || entry.ref === undefined) continue;
        if (entry.kind === 'reserve') {
            const existing = reserves.get(entry.ref);
            // The earliest reserve is the one that guarded admission; later replays are noise.
            if (existing === undefined || Date.parse(entry.timestamp) < Date.parse(existing.timestamp)) {
                reserves.set(entry.ref, entry);
            }
            continue;
        }
        // At most one settle per reservation: the first one wins.
        if (!settles.has(entry.ref)) settles.set(entry.ref, entry);
    }
    let total = 0;
    for (const [ref, reserve] of reserves) {
        const reserveAt = Date.parse(reserve.timestamp);
        // An aged-out reservation is out of the window entirely — no reserve, no settle credit.
        if (reserveAt < cutoff) continue;
        const settle = settles.get(ref);
        const settleDelta = settle === undefined ? 0 : settle.estimatedCcu;
        // Clamp per reservation so a corrupted settle can never create budget headroom.
        total += Math.max(reserve.estimatedCcu + settleDelta, 0);
    }
    return Number(total.toFixed(4));
}

/**
 * Sum the ledger's estimate over the rolling 30 days ending at `now`. A missing file reads as 0; a
 * malformed line is skipped rather than failing the run (the ledger is an estimate, not evidence).
 */
export async function readRolling30d(
    path: string,
    now: number = Date.now(),
    fs: FileSystem,
): Promise<{ totalCcu: number; entries: number }> {
    if (!(await fs.exists(path))) return { totalCcu: 0, entries: 0 };
    const text = await fs.readFile(path);
    const cutoff = now - LEDGER_WINDOW_DAYS * 24 * 60 * 60 * 1000;
    let legacyCcu = 0;
    let entries = 0;
    const typed: CcuLedgerEntry[] = [];
    for (const line of text.split('\n')) {
        const trimmed = line.trim();
        if (trimmed === '') continue;
        let parsed: unknown;
        try {
            parsed = JSON.parse(trimmed) as unknown;
        } catch {
            continue;
        }
        const entry = asEntry(parsed);
        if (entry === null) continue;
        if (entry.kind === undefined || entry.ref === undefined) {
            // `entries` keeps its pre-0464 meaning: ledger LINES inside the window.
            if (Date.parse(entry.timestamp) < cutoff) continue;
            legacyCcu += entry.estimatedCcu;
            entries += 1;
            continue;
        }
        entries += 1;
        typed.push(entry);
    }
    // Typed lines are paired (reserve + its one settle) instead of summed; legacy lines keep the
    // pre-0464 behaviour so an existing ledger reads identically.
    const totalCcu = legacyCcu + reservationCost(typed, cutoff);
    return { totalCcu: Number(totalCcu.toFixed(4)), entries };
}

/** Append one ledger line, creating the directory when needed. */
export async function appendLedger(path: string, entry: CcuLedgerEntry, fs: FileSystem): Promise<void> {
    await fs.ensureDir(dirname(path));
    await fs.appendFile(path, `${JSON.stringify(entry)}\n`);
}

/**
 * Refuse a job whose projection would exceed the monthly cap. The refusal is returned (not thrown)
 * so the caller can fall back to the local provider with a named warning.
 */
export function assertBudget(args: {
    rollingCcu: number;
    projectedCcu: number;
    maxMonthlyCcu: number;
}): { ok: true } | { error: string } {
    const total = args.rollingCcu + args.projectedCcu;
    if (!Number.isFinite(args.maxMonthlyCcu) || args.maxMonthlyCcu <= 0) {
        return { error: `colab budget cap ${args.maxMonthlyCcu} is not a positive number of CCU` };
    }
    if (total > args.maxMonthlyCcu) {
        return {
            error: `colab CCU budget exhausted: ${args.rollingCcu.toFixed(1)} used in 30d + ${args.projectedCcu.toFixed(2)} projected exceeds the ${args.maxMonthlyCcu} CCU cap`,
        };
    }
    return { ok: true };
}

// ── shared GPU admission (D91 R8, 0456) ──────────────────────────────────────

/**
 * The works-root claim that serializes GPU admission across every video workflow.
 *
 * WHY a lock and not just the ledger: the ledger is read-then-appended, so two concurrent runs can
 * both see headroom and both spend it. The claim is taken in the works root's `kk.db` (the same
 * owner-checked lock table the scheduler uses), held across read → projection → lifecycle →
 * teardown → append, and released in a `finally`.
 */
export const BUDGET_LOCK_NAME = 'colab-video-budget';

/** The store the claim lives in, under the works root. */
export const LOCK_DB_NAME = 'kk.db';

/** The teardown cap the runner applies to `colab stop` (see `runColabJob`). */
export const TEARDOWN_CAP_MS = 60_000;
/** Deposit/settlement allowance after teardown (ledger append + rounding). */
export const SETTLEMENT_ALLOWANCE_MS = 15_000;
/** Per-call allowance for the bounded `kk lock` operations themselves. */
export const LOCK_OP_ALLOWANCE_MS = 15_000;

/**
 * The worst-case wall clock one attempt can hold the claim: the job deadline, the kill grace, the
 * teardown cap and the settlement allowance. Projected spend uses this same window, so admission and
 * accounting agree on what an attempt may cost.
 */
export function budgetWindowMs(jobWindowMs: number, killGraceMs: number): number {
    return jobWindowMs + killGraceMs + TEARDOWN_CAP_MS + SETTLEMENT_ALLOWANCE_MS;
}

/** The claim's lease TTL: the budget window plus the two bounded lock operations. */
export function budgetLeaseTtlMs(jobWindowMs: number, killGraceMs: number): number {
    return budgetWindowMs(jobWindowMs, killGraceMs) + 2 * LOCK_OP_ALLOWANCE_MS;
}

/** One claim attempt's outcome. `holder` names the run that holds it (for the refusal message). */
export interface BudgetClaim {
    acquired: boolean;
    holder?: string | null;
}

/** Claim/release seam, so a test can contend on its own store without spawning `kk`. */
export interface BudgetLock {
    acquire(args: { name: string; owner: string; ttlMs: number }): Promise<BudgetClaim>;
    release(args: { name: string; owner: string }): Promise<boolean>;
}

/** `kk lock acquire` argv — argv-based, never a shell string (owner-checked release symmetric). */
export function buildLockAcquireArgv(args: {
    kkBin: string;
    dbPath: string;
    name: string;
    owner: string;
    ttlMs: number;
}): string[] {
    return [
        args.kkBin,
        'lock',
        'acquire',
        '--db',
        args.dbPath,
        '--name',
        args.name,
        '--run',
        args.owner,
        '--ttl',
        String(args.ttlMs),
    ];
}

/** `kk lock release` argv. */
export function buildLockReleaseArgv(args: { kkBin: string; dbPath: string; name: string; owner: string }): string[] {
    return [args.kkBin, 'lock', 'release', '--db', args.dbPath, '--name', args.name, '--run', args.owner];
}

/**
 * Parse `kk lock acquire` stdout. Both outcomes exit 0 by design, so the runner must read the
 * payload: `{"acquired":true}` or `{"skipped":"locked","holder":"<run>"}`.
 */
export function parseLockAcquire(stdout: string): BudgetClaim | null {
    for (const line of stdout.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('{')) continue;
        try {
            const parsed = JSON.parse(trimmed) as Record<string, unknown>;
            if (parsed.acquired === true) return { acquired: true };
            if (parsed.skipped === 'locked') {
                return { acquired: false, holder: typeof parsed.holder === 'string' ? parsed.holder : null };
            }
        } catch {}
    }
    return null;
}

/**
 * The production claim: `kk lock acquire|release` against `<worksRoot>/kk.db`. A spawn failure or an
 * unparseable response is a refusal — admitting a job on a broken guard would spend budget nobody
 * can account for.
 */
export function createKkBudgetLock(args: {
    runProcess: RunProcess;
    dbPath: string;
    kkBin?: string;
    timeoutMs?: number;
}): BudgetLock {
    const kkBin = args.kkBin ?? process.env.KK_BIN ?? 'kk';
    const timeoutMs = args.timeoutMs ?? LOCK_OP_ALLOWANCE_MS;
    return {
        acquire: async ({ name, owner, ttlMs }) => {
            const result = await args.runProcess(
                buildLockAcquireArgv({ kkBin, dbPath: args.dbPath, name, owner, ttlMs }),
                {
                    timeoutMs,
                },
            );
            if (result.code !== 0) {
                throw new Error(
                    `colab budget claim failed (${kkBin} lock acquire, exit ${result.code}): ${result.stderr.trim() || 'no stderr'}`,
                );
            }
            const parsed = parseLockAcquire(result.stdout);
            if (parsed === null) {
                throw new Error(
                    `colab budget claim failed: ${kkBin} lock acquire printed no claim result (${result.stdout.trim() || 'empty'})`,
                );
            }
            return parsed;
        },
        release: async ({ name, owner }) => {
            const result = await args.runProcess(buildLockReleaseArgv({ kkBin, dbPath: args.dbPath, name, owner }), {
                timeoutMs,
            });
            if (result.code !== 0) {
                throw new Error(
                    `colab budget claim release failed (exit ${result.code}): ${result.stderr.trim() || 'no stderr'}`,
                );
            }
            // `released:false` means the lease was stolen past its TTL — nothing to free.
            return /"released"\s*:\s*true/.test(result.stdout);
        },
    };
}
