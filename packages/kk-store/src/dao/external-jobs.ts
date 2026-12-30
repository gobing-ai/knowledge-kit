import type { DbAdapter } from '@gobing-ai/ts-db';
import { EntityDao } from '@gobing-ai/ts-db';
import { type externalJobSessions, externalJobs } from '../schema/external-jobs';

/** Where an external job is in its lifecycle (`succeeded`/`failed` are terminal). */
export type ExternalJobState = 'pending' | 'running' | 'succeeded' | 'failed';

/** One `external_jobs` row as stored. */
export type ExternalJobRecord = typeof externalJobs.$inferSelect;

/** One `external_job_sessions` row as stored. */
export type ExternalJobSessionRecord = typeof externalJobSessions.$inferSelect;

/** The immutable identity a submit call writes on first sight of a key. */
export interface ExternalJobSubmitInput {
    key: string;
    jobId: string;
    kind: string;
    requestPath: string;
    requestHash: string;
    outputPath: string;
    worksRoot: string;
    supervisorToken: string;
    deadlineAt: number;
    now?: number;
}

/** Non-terminal states; a job in one of these may still be cleaned up. */
const ACTIVE_STATES = "('pending','running')";

/**
 * DAO for `external_jobs` + `external_job_sessions` — durable identity for Spur external jobs
 * (ADR-066).
 *
 * Every state transition is a conditional single statement, because the writers are separate
 * processes: the submitter, the detached supervisor, `status` reconciliation and `cancel`. The
 * conditions are the correctness contract:
 *
 * - The unique-key insert is the submitter ELECTION (one winner, every duplicate reads it back).
 * - `markRunning`/`finish` refuse once `cancel_requested` is set, so cancellation cannot be
 *   overwritten by a late exit 0.
 * - `markSettled` returns `true` at most once per session, so a repeated settle can never refund
 *   the budget twice.
 * - `claimCleanup` is a TTL lease, so `status` and `cancel` cannot both tear the same job down and
 *   a crashed cleaner can be reclaimed after expiry.
 */
export class ExternalJobsDao extends EntityDao<typeof externalJobs, typeof externalJobs.key> {
    constructor(adapter: DbAdapter) {
        super(adapter, externalJobs, [externalJobs.key], 'external_jobs');
    }

    /**
     * Elect this caller as the job's only submitter, or return the row that already owns `key`.
     *
     * @returns `elected: false` when the key exists — the caller must then compare the stored
     *   identity against its own and refuse a mismatch instead of spawning a second render.
     */
    async elect(input: ExternalJobSubmitInput): Promise<{ elected: boolean; row: ExternalJobRecord }> {
        const now = input.now ?? Date.now();
        const inserted = await this.adapter.queryFirst<{ key: string }>(
            `INSERT INTO external_jobs ("key", "job_id", "kind", "request_path", "request_hash",
                "output_path", "works_root", "supervisor_token", "state", "cancel_requested",
                "deadline_at", "created_at", "updated_at")
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?, ?)
             ON CONFLICT("key") DO NOTHING
             RETURNING "key"`,
            input.key,
            input.jobId,
            input.kind,
            input.requestPath,
            input.requestHash,
            input.outputPath,
            input.worksRoot,
            input.supervisorToken,
            input.deadlineAt,
            now,
            now,
        );
        const row = await this.findByKey(input.key);
        if (row === undefined) {
            throw new Error(`external job ${input.key} vanished between insert and read`);
        }
        return { elected: inserted != null, row };
    }

    /** The supervisor claims its own identity so an immediate startup cannot race the parent. */
    claimSupervisor(jobId: string, pid: number, now = Date.now()): Promise<boolean> {
        return this.cas(
            `UPDATE external_jobs SET "supervisor_pid" = ?, "updated_at" = ?
             WHERE "job_id" = ? AND "state" = 'pending' AND "supervisor_pid" IS NULL
             RETURNING "key"`,
            pid,
            now,
            jobId,
        );
    }

    /** Record the owned `kk executor run` child before waiting on it. */
    recordExecutor(jobId: string, pid: number, now = Date.now()): Promise<boolean> {
        return this.cas(
            `UPDATE external_jobs SET "executor_pid" = ?, "updated_at" = ?
             WHERE "job_id" = ? AND "state" IN ${ACTIVE_STATES}
             RETURNING "key"`,
            pid,
            now,
            jobId,
        );
    }

    /**
     * Set a pending job's deadline once it actually gets its local-model slot (0588).
     * Returns false when the row is no longer pending (cancelled or started elsewhere).
     */
    startDeadline(jobId: string, deadlineAt: number, now = Date.now()): Promise<boolean> {
        return this.cas(
            `UPDATE external_jobs SET "deadline_at" = ?, "updated_at" = ?
             WHERE "job_id" = ? AND "state" = 'pending' AND "cancel_requested" = 0
             RETURNING "key"`,
            deadlineAt,
            now,
            jobId,
        );
    }

    /** pending → running, unless a cancellation already arrived. */
    markRunning(jobId: string, now = Date.now()): Promise<boolean> {
        return this.cas(
            `UPDATE external_jobs SET "state" = 'running', "started_at" = COALESCE("started_at", ?),
                "heartbeat_at" = ?, "updated_at" = ?
             WHERE "job_id" = ? AND "state" IN ${ACTIVE_STATES} AND "cancel_requested" = 0
             RETURNING "key"`,
            now,
            now,
            now,
            jobId,
        );
    }

    /** Refresh the liveness anchor the reconciliation grace window reads. */
    heartbeat(jobId: string, now = Date.now()): Promise<boolean> {
        return this.cas(
            `UPDATE external_jobs SET "heartbeat_at" = ?, "updated_at" = ?
             WHERE "job_id" = ? AND "state" IN ${ACTIVE_STATES}
             RETURNING "key"`,
            now,
            now,
            jobId,
        );
    }

    /**
     * Record a terminal state. A cancelled job refuses the write, so a late success cannot
     * overwrite the cancellation the operator asked for.
     */
    finish(
        jobId: string,
        state: Extract<ExternalJobState, 'succeeded' | 'failed'>,
        result: { outputsJson?: string; error?: string } = {},
        now = Date.now(),
    ): Promise<boolean> {
        return this.cas(
            `UPDATE external_jobs SET "state" = ?, "outputs_json" = COALESCE(?, "outputs_json"),
                "error" = ?, "updated_at" = ?
             WHERE "job_id" = ? AND "state" IN ${ACTIVE_STATES} AND "cancel_requested" = 0
             RETURNING "key"`,
            state,
            result.outputsJson ?? null,
            result.error ?? null,
            now,
            jobId,
        );
    }

    /** Persist the cancellation intent BEFORE any signal is sent. */
    async requestCancel(jobId: string, now = Date.now()): Promise<ExternalJobRecord | undefined> {
        await this.cas(
            `UPDATE external_jobs SET "cancel_requested" = 1, "updated_at" = ? WHERE "job_id" = ? RETURNING "key"`,
            now,
            jobId,
        );
        return this.findByJobId(jobId);
    }

    /** Force the terminal `failed` state for a job whose cleanup already stopped everything. */
    async finishCancelled(jobId: string, error: string, now = Date.now()): Promise<boolean> {
        return this.cas(
            `UPDATE external_jobs SET "state" = 'failed', "error" = ?, "updated_at" = ?
             WHERE "job_id" = ? AND "state" IN ${ACTIVE_STATES}
             RETURNING "key"`,
            error,
            now,
            jobId,
        );
    }

    /** Take the cleanup lease: `true` means this caller owns teardown for `jobId`. */
    claimCleanup(jobId: string, owner: string, ttlMs: number, now = Date.now()): Promise<boolean> {
        return this.cas(
            `UPDATE external_jobs SET "cleanup_owner" = ?, "cleanup_expires_at" = ?, "updated_at" = ?
             WHERE "job_id" = ?
               AND ("cleanup_owner" IS NULL OR "cleanup_expires_at" IS NULL OR "cleanup_expires_at" <= ?)
             RETURNING "key"`,
            owner,
            now + ttlMs,
            now,
            jobId,
            now,
        );
    }

    /** Extend a held cleanup lease; `false` means the lease was lost to another cleaner. */
    renewCleanup(jobId: string, owner: string, ttlMs: number, now = Date.now()): Promise<boolean> {
        return this.cas(
            `UPDATE external_jobs SET "cleanup_expires_at" = ?, "updated_at" = ?
             WHERE "job_id" = ? AND "cleanup_owner" = ?
             RETURNING "key"`,
            now + ttlMs,
            now,
            jobId,
            owner,
        );
    }

    /** Give the lease back so a later reconcile can retry. */
    releaseCleanup(jobId: string, owner: string, now = Date.now()): Promise<boolean> {
        return this.cas(
            `UPDATE external_jobs SET "cleanup_owner" = NULL, "cleanup_expires_at" = NULL, "updated_at" = ?
             WHERE "job_id" = ? AND "cleanup_owner" = ?
             RETURNING "key"`,
            now,
            jobId,
            owner,
        );
    }

    /** Look up by kk's own job id (the id Spur stores and re-polls). */
    findByJobId(jobId: string): Promise<ExternalJobRecord | undefined> {
        return this.findBy(externalJobs.jobId, jobId);
    }

    /** Look up by the caller's idempotency key. */
    findByKey(key: string): Promise<ExternalJobRecord | undefined> {
        return this.findById(key);
    }

    /** Every non-terminal job, oldest first — the reconciliation input. */
    listActive(): Promise<ExternalJobRecord[]> {
        return this.list({
            where: { col: externalJobs.state, op: 'in', values: ['pending', 'running'] },
            orderBy: [{ col: externalJobs.createdAt, dir: 'asc' }],
        });
    }

    // ── per-session reservations ─────────────────────────────────────────────

    /**
     * Record one remote session BEFORE `colab new`, so an uncertain allocation is still stoppable.
     * Idempotent by `ref` (the unique session name).
     */
    async recordSession(input: {
        ref: string;
        jobId?: string | null;
        session: string;
        gpu: string;
        startedAt: number;
        reservedCcu: number;
        ledgerPath: string;
        now?: number;
    }): Promise<ExternalJobSessionRecord> {
        const now = input.now ?? Date.now();
        await this.adapter.queryFirst<{ ref: string }>(
            `INSERT INTO external_job_sessions ("ref", "job_id", "session", "gpu", "started_at",
                "reserved_ccu", "ledger_path", "created_at", "updated_at")
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT("ref") DO NOTHING
             RETURNING "ref"`,
            input.ref,
            input.jobId ?? null,
            input.session,
            input.gpu,
            input.startedAt,
            input.reservedCcu,
            input.ledgerPath,
            now,
            now,
        );
        const row = await this.findSession(input.ref);
        if (row === undefined) throw new Error(`external job session ${input.ref} vanished after insert`);
        return row;
    }

    /** Mark a session's remote teardown confirmed; `false` when it was already stopped. */
    markStopped(ref: string, now = Date.now()): Promise<boolean> {
        return this.cas(
            `UPDATE external_job_sessions SET "stopped_at" = ?, "updated_at" = ?
             WHERE "ref" = ? AND "stopped_at" IS NULL
             RETURNING "ref"`,
            now,
            now,
            ref,
        );
    }

    /**
     * Settle a session's reservation exactly once.
     *
     * @returns `true` only for the call that settled it — the caller appends the ledger delta on
     *   `true`, so a replay after a crash cannot refund the budget twice.
     */
    markSettled(ref: string, now = Date.now()): Promise<boolean> {
        return this.cas(
            `UPDATE external_job_sessions SET "settled_at" = ?, "updated_at" = ?
             WHERE "ref" = ? AND "settled_at" IS NULL
             RETURNING "ref"`,
            now,
            now,
            ref,
        );
    }

    /** Sessions recorded for a job, oldest first. */
    sessionsForJob(jobId: string): Promise<ExternalJobSessionRecord[]> {
        return this.selectSessions('WHERE "job_id" = ? ORDER BY "started_at" ASC', jobId);
    }

    /** Every session recorded for a job whose teardown is not yet confirmed. */
    openSessions(jobId: string): Promise<ExternalJobSessionRecord[]> {
        return this.selectSessions('WHERE "job_id" = ? AND "stopped_at" IS NULL ORDER BY "started_at" ASC', jobId);
    }

    /** One session by its reservation ref. */
    async findSession(ref: string): Promise<ExternalJobSessionRecord | undefined> {
        const rows = await this.selectSessions('WHERE "ref" = ?', ref);
        return rows[0];
    }

    /** Raw session read, mapped onto the camelCase record shape the DAO promises. */
    private async selectSessions(clause: string, ...params: unknown[]): Promise<ExternalJobSessionRecord[]> {
        const rows = await this.adapter.queryAll<Record<string, unknown>>(
            `SELECT * FROM external_job_sessions ${clause}`,
            ...params,
        );
        return rows.map((row) => ({
            ref: String(row.ref),
            jobId: row.job_id === null || row.job_id === undefined ? null : String(row.job_id),
            session: String(row.session),
            gpu: String(row.gpu),
            startedAt: Number(row.started_at),
            reservedCcu: Number(row.reserved_ccu),
            ledgerPath: String(row.ledger_path),
            stoppedAt: row.stopped_at === null || row.stopped_at === undefined ? null : Number(row.stopped_at),
            settledAt: row.settled_at === null || row.settled_at === undefined ? null : Number(row.settled_at),
            createdAt: Number(row.created_at),
            updatedAt: Number(row.updated_at),
        }));
    }

    /** Run one conditional statement; `true` when its `WHERE` admitted the write. */
    private async cas(sql: string, ...params: unknown[]): Promise<boolean> {
        const row = await this.adapter.queryFirst<Record<string, unknown>>(sql, ...params);
        return row != null;
    }
}
