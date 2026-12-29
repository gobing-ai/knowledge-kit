import type { DbAdapter } from '@gobing-ai/ts-db';

/** One spend reservation row (`job_spend`, migration 0007). */
export interface JobSpendRecord {
    key: string;
    requestHash: string;
    provider: string;
    estimateUsd: number;
    settledUsd: number | null;
    createdAt: number;
}

/** Input for {@link JobSpendDao.reserve}. */
export interface JobSpendReserveInput {
    key: string;
    requestHash: string;
    provider: string;
    estimateUsd: number;
}

/** Outcome of one atomic reservation attempt. */
export type JobSpendReserveResult =
    | { status: 'reserved' }
    /** The key already holds the same request hash — a retry proceeds without a second reservation. */
    | { status: 'retry' }
    /** The key exists with a different request hash. */
    | { status: 'conflict' }
    /** The 30-day cap would be exceeded; `spentUsd` is the recorded spend before this estimate. */
    | { status: 'over-cap'; spentUsd: number };

const SPEND_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * DAO for `job_spend` — agent-mode spending reservations (B81 / 0579, ADR-074).
 *
 * The cap check and the insert are ONE conditional statement, so two concurrent submits cannot
 * both pass a cap that fits only one. A settled row counts its settled amount; an unsettled row
 * counts its estimate, so a failed, crashed or cancelled job keeps its reservation.
 */
export class JobSpendDao {
    private readonly adapter: DbAdapter;

    constructor(adapter: DbAdapter) {
        this.adapter = adapter;
    }

    /** Atomically reserve `input.estimateUsd` when the 30-day spend plus it stays within `capUsd`. */
    async reserve(input: JobSpendReserveInput, capUsd: number, now = Date.now()): Promise<JobSpendReserveResult> {
        const windowStart = now - SPEND_WINDOW_MS;
        const inserted = await this.adapter.queryFirst<{ key: string }>(
            `INSERT INTO job_spend ("key", "request_hash", "provider", "estimate_usd", "created_at")
             SELECT ?, ?, ?, ?, ?
             WHERE (SELECT COALESCE(SUM(COALESCE(settled_usd, estimate_usd)), 0) FROM job_spend WHERE created_at > ?)
                   + ? <= ?
             ON CONFLICT("key") DO NOTHING
             RETURNING "key"`,
            input.key,
            input.requestHash,
            input.provider,
            input.estimateUsd,
            now,
            windowStart,
            input.estimateUsd,
            capUsd,
        );
        if (inserted != null) return { status: 'reserved' };
        const existing = await this.findByKey(input.key);
        if (existing !== undefined) {
            return existing.requestHash === input.requestHash ? { status: 'retry' } : { status: 'conflict' };
        }
        return { status: 'over-cap', spentUsd: await this.spentUsd(now) };
    }

    /** Recorded spend over the last 30 days: settled amount when present, else the estimate. */
    async spentUsd(now = Date.now()): Promise<number> {
        const row = await this.adapter.queryFirst<{ total: number }>(
            `SELECT COALESCE(SUM(COALESCE(settled_usd, estimate_usd)), 0) AS "total"
             FROM job_spend WHERE created_at > ?`,
            now - SPEND_WINDOW_MS,
        );
        return row?.total ?? 0;
    }

    /** Settle a reservation once; a settled row is never rewritten. */
    async settle(key: string, settledUsd: number): Promise<boolean> {
        const row = await this.adapter.queryFirst<{ key: string }>(
            `UPDATE job_spend SET settled_usd = ? WHERE key = ? AND settled_usd IS NULL RETURNING "key"`,
            settledUsd,
            key,
        );
        return row != null;
    }

    /** Settle a reservation to its own stored estimate (voice keeps its estimate). */
    async settleToEstimate(key: string): Promise<boolean> {
        const row = await this.adapter.queryFirst<{ key: string }>(
            `UPDATE job_spend SET settled_usd = estimate_usd WHERE key = ? AND settled_usd IS NULL RETURNING "key"`,
            key,
        );
        return row != null;
    }

    async findByKey(key: string): Promise<JobSpendRecord | undefined> {
        const row = await this.adapter.queryFirst<{
            key: string;
            request_hash: string;
            provider: string;
            estimate_usd: number;
            settled_usd: number | null;
            created_at: number;
        }>(`SELECT * FROM job_spend WHERE key = ?`, key);
        if (row == null) return undefined;
        return {
            key: row.key,
            requestHash: row.request_hash,
            provider: row.provider,
            estimateUsd: row.estimate_usd,
            settledUsd: row.settled_usd,
            createdAt: row.created_at,
        };
    }
}
