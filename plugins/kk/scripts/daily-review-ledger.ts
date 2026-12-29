/**
 * Durable review ledger: bounded attempts, reserved spend and verified decisions keyed by review
 * identity. Holds hashes, counts, redacted usage/cost and decision verdicts only — never
 * credentials or request payloads.
 */
import { Database } from 'bun:sqlite';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

type Data = Record<string, unknown>;

export const REVIEW_LEDGER_FILE = 'review-ledger.sqlite';
/** One initial attempt plus at most two transient retries per request, shared across restarts. */
export const MAX_REVIEW_ATTEMPTS = 3;
export const REVIEW_ADAPTER_REVISION = '1';
export const REVIEW_PROMPT_REVISION = '1';
export const INPUT_USD_PER_MILLION_TOKENS = 0.25;
export const OUTPUT_USD_PER_MILLION_TOKENS = 1.5;

const isObject = (value: unknown): value is Data =>
    value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');

/** Path of the edition-scoped ledger shared by review attempts regardless of attempt ID. */
export function reviewLedgerPath(dir: string): string {
    return join(dir, REVIEW_LEDGER_FILE);
}

/**
 * Decision identity covers role, image bytes and crop, ordered deck (final cards only), source
 * bindings, checks, prompt/editorial projection, model, policy revision and adapter revision.
 */
export function reviewDecisionKey(request: Data): string {
    const context = isObject(request.context) ? { ...request.context } : {};
    const group = text(request.group);
    const key = text(request.key);
    const deck =
        group === 'cards' && key.endsWith('-final') && Array.isArray(context.deck)
            ? context.deck.map((entry) => (isObject(entry) ? text(entry.sha256) : ''))
            : null;
    // Deck order is bound only where relevant (final cards) through the deck component above.
    delete context.deck;
    const crop = isObject(context.rect) ? context.rect : null;
    const bindings = isObject(request.bindings)
        ? Object.entries(request.bindings)
              .map(([file, digest]) => [file, text(digest)] as const)
              .sort(([left], [right]) => left.localeCompare(right))
        : [];
    const policy = isObject(request.reviewPolicy) ? request.reviewPolicy : {};
    return sha256(
        JSON.stringify([
            1,
            `${group}/${key}`,
            text(request.sha256),
            crop,
            deck,
            bindings,
            Array.isArray(request.checks) ? request.checks : [],
            REVIEW_PROMPT_REVISION,
            sha256(JSON.stringify(context)),
            text(policy.model),
            text(policy.revision),
            REVIEW_ADAPTER_REVISION,
        ]),
    );
}

export interface ReviewCostBound {
    inputTokens: number;
    outputTokens: number;
    worstCaseUsd: number;
}

/** Worst-case billed bound for one request from text size, bound pixels and output cap. */
export function reviewCostBound(
    textChars: number,
    images: Array<{ width: number; height: number }>,
    maxOutputTokens: number,
): ReviewCostBound {
    const tiles = images.reduce((total, image) => {
        const cols = Math.max(1, Math.ceil(image.width / 768));
        const rows = Math.max(1, Math.ceil(image.height / 768));
        return total + cols * rows;
    }, 0);
    // One token per text character is an upper bound; each 768px tile is billed at most 258 tokens.
    const inputTokens = Math.max(1, Math.ceil(textChars)) + tiles * 258;
    const worstCaseUsd =
        (inputTokens * INPUT_USD_PER_MILLION_TOKENS + maxOutputTokens * OUTPUT_USD_PER_MILLION_TOKENS) / 1_000_000;
    return { inputTokens, outputTokens: maxOutputTokens, worstCaseUsd };
}

/** Estimated billed cost for known token counts; unknown tokens return null and stay reserved. */
export function knownUsageCostUsd(usage: { inputTokens: number | null; outputTokens: number | null }): number | null {
    if (usage.inputTokens === null || usage.outputTokens === null) return null;
    return (
        (usage.inputTokens * INPUT_USD_PER_MILLION_TOKENS + usage.outputTokens * OUTPUT_USD_PER_MILLION_TOKENS) /
        1_000_000
    );
}

export interface LedgerUsageTokens {
    inputTokens: number | null;
    outputTokens: number | null;
    totalTokens: number | null;
}

export type LedgerAttemptState = 'active' | 'settled' | 'ambiguous' | 'stopped' | 'blocked';

export interface LedgerEntry {
    decisionKey: string;
    role: string;
    model: string;
    policyRevision: string;
    adapterRevision: string;
    attempt: number;
    state: LedgerAttemptState;
    outcome: string | null;
    reason: string | null;
    httpStatus: number | null;
    failureClass: string | null;
    reservedUsd: number;
    chargedUsd: number | 'unknown';
    usage: LedgerUsageTokens | 'unknown';
    createdAt: number;
    updatedAt: number;
    expiresAt: number;
}

export interface LedgerClaimInput {
    decisionKey: string;
    role: string;
    model: string;
    policyRevision: string;
    adapterRevision: string;
    reservedUsd: number;
    limitUsd: number;
    leaseMs?: number;
    now?: number;
}

export type LedgerClaimResult =
    | { status: 'claimed'; attemptId: number; attempt: number }
    | { status: 'cached'; decision: Data }
    | { status: 'busy'; waitMs: number }
    | { status: 'blocked'; reason: string };

export interface LedgerSettlementInput {
    attemptId: number;
    decisionKey: string;
    state: 'settled' | 'ambiguous' | 'stopped';
    outcome: 'accepted' | 'rejected' | 'pending';
    reason: string;
    usage?: LedgerUsageTokens | null;
    chargedUsd?: number | null;
    httpStatus?: number | null;
    failureClass?: string | null;
    decision?: Data | null;
    now?: number;
}

interface ClaimRow {
    decision_key: string;
    role: string;
    model: string;
    policy_revision: string;
    adapter_revision: string;
    state: string;
    outcome: string | null;
    reason: string;
    attempts: number;
    decision_json: string | null;
    created_at: number;
    updated_at: number;
}

interface AttemptRow {
    id: number;
    decision_key: string;
    attempt: number;
    state: LedgerAttemptState;
    outcome: string | null;
    reason: string | null;
    http_status: number | null;
    failure_class: string | null;
    usage_known: number;
    input_tokens: number | null;
    output_tokens: number | null;
    total_tokens: number | null;
    reserved_usd: number;
    charged_usd: number | null;
    charged_known: number;
    created_at: number;
    updated_at: number;
    expires_at: number;
    role: string;
    model: string;
    policy_revision: string;
    adapter_revision: string;
}

const SCHEMA = [
    `CREATE TABLE IF NOT EXISTS review_claims (
        decision_key TEXT PRIMARY KEY,
        role TEXT NOT NULL DEFAULT '',
        model TEXT NOT NULL DEFAULT '',
        policy_revision TEXT NOT NULL DEFAULT '',
        adapter_revision TEXT NOT NULL DEFAULT '',
        state TEXT NOT NULL DEFAULT 'pending',
        outcome TEXT,
        reason TEXT NOT NULL DEFAULT '',
        attempts INTEGER NOT NULL DEFAULT 0,
        decision_json TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS review_attempts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        decision_key TEXT NOT NULL,
        attempt INTEGER NOT NULL,
        state TEXT NOT NULL,
        outcome TEXT,
        reason TEXT,
        http_status INTEGER,
        failure_class TEXT,
        usage_known INTEGER NOT NULL DEFAULT 0,
        input_tokens INTEGER,
        output_tokens INTEGER,
        total_tokens INTEGER,
        reserved_usd REAL NOT NULL,
        charged_usd REAL,
        charged_known INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
    )`,
    'CREATE INDEX IF NOT EXISTS review_attempts_key ON review_attempts(decision_key)',
].join(';');

/** Edition-scoped SQLite ledger with one short immediate transaction per claim or settlement. */
export class ReviewLedger {
    private readonly db: Database;

    constructor(dir: string) {
        mkdirSync(dir, { recursive: true });
        this.db = new Database(reviewLedgerPath(dir));
        this.db.exec('PRAGMA busy_timeout=5000');
        this.db.exec(SCHEMA);
    }

    close(): void {
        this.db.close();
    }

    private immediate<T>(work: () => T): T {
        this.db.exec('BEGIN IMMEDIATE');
        try {
            const result = work();
            this.db.exec('COMMIT');
            return result;
        } catch (error) {
            this.db.exec('ROLLBACK');
            throw error;
        }
    }

    claim(input: LedgerClaimInput): LedgerClaimResult {
        return this.immediate(() => this.claimInTransaction(input));
    }

    private claimInTransaction(input: LedgerClaimInput): LedgerClaimResult {
        const now = input.now ?? Date.now();
        const existing = this.db
            .query('SELECT * FROM review_claims WHERE decision_key = ?')
            .get(input.decisionKey) as ClaimRow | null;
        if (existing === null) {
            this.db
                .query(
                    `INSERT INTO review_claims (decision_key, role, model, policy_revision, adapter_revision, state, reason, attempts, created_at, updated_at)
                     VALUES (?, ?, ?, ?, ?, 'pending', '', 0, ?, ?)`,
                )
                .run(input.decisionKey, input.role, input.model, input.policyRevision, input.adapterRevision, now, now);
        } else if (existing.state === 'settled' && existing.decision_json !== null) {
            return { status: 'cached', decision: JSON.parse(existing.decision_json) as Data };
        } else if (existing.state === 'stopped') {
            return { status: 'blocked', reason: existing.reason || 'review-stopped' };
        }
        const active = this.db
            .query("SELECT id, attempt, expires_at FROM review_attempts WHERE decision_key = ? AND state = 'active'")
            .all(input.decisionKey) as Array<{ id: number; attempt: number; expires_at: number }>;
        let busyWaitMs = 0;
        for (const row of active) {
            if (row.expires_at > now) {
                busyWaitMs = Math.max(busyWaitMs, row.expires_at - now);
                continue;
            }
            this.db
                .query(
                    `UPDATE review_attempts SET state = 'ambiguous', outcome = 'pending', reason = 'process-interrupted',
                        charged_usd = NULL, charged_known = 0, updated_at = ? WHERE id = ?`,
                )
                .run(now, row.id);
            this.db
                .query(
                    `UPDATE review_claims SET state = 'pending', outcome = 'pending', reason = 'process-interrupted', updated_at = ? WHERE decision_key = ?`,
                )
                .run(now, input.decisionKey);
        }
        if (busyWaitMs > 0) return { status: 'busy', waitMs: busyWaitMs };

        const used = this.db
            .query('SELECT COUNT(*) AS count FROM review_attempts WHERE decision_key = ?')
            .get(input.decisionKey) as { count: number };
        const latest = this.db
            .query('SELECT reason FROM review_claims WHERE decision_key = ?')
            .get(input.decisionKey) as { reason: string };
        if (used.count >= MAX_REVIEW_ATTEMPTS) {
            const reason = latest.reason || 'retry-exhausted';
            this.db
                .query(
                    `UPDATE review_claims SET state = 'stopped', outcome = 'pending', reason = ?, updated_at = ? WHERE decision_key = ?`,
                )
                .run(reason, now, input.decisionKey);
            return { status: 'blocked', reason };
        }
        const spent = this.db
            .query(
                'SELECT COALESCE(SUM(CASE WHEN charged_known = 1 THEN charged_usd ELSE reserved_usd END), 0) AS total FROM review_attempts',
            )
            .get() as { total: number };
        if (!(input.limitUsd > 0) || spent.total + input.reservedUsd > input.limitUsd + 1e-9) {
            const attempt = used.count + 1;
            this.db
                .query(
                    `INSERT INTO review_attempts (decision_key, attempt, state, outcome, reason, failure_class, reserved_usd, charged_usd, charged_known, created_at, updated_at, expires_at)
                     VALUES (?, ?, 'blocked', 'pending', 'cost-ceiling-reached', 'budget', 0, 0, 1, ?, ?, 0)`,
                )
                .run(input.decisionKey, attempt, now, now);
            this.db
                .query(
                    `UPDATE review_claims SET state = 'stopped', outcome = 'pending', reason = 'cost-ceiling-reached', attempts = ?, updated_at = ? WHERE decision_key = ?`,
                )
                .run(attempt, now, input.decisionKey);
            return { status: 'blocked', reason: 'cost-ceiling-reached' };
        }
        const attempt = used.count + 1;
        const leaseMs = input.leaseMs ?? 65_000;
        const result = this.db
            .query(
                `INSERT INTO review_attempts (decision_key, attempt, state, outcome, reason, reserved_usd, created_at, updated_at, expires_at)
                 VALUES (?, ?, 'active', NULL, NULL, ?, ?, ?, ?)`,
            )
            .run(input.decisionKey, attempt, input.reservedUsd, now, now, now + leaseMs);
        this.db
            .query(
                `UPDATE review_claims SET state = 'active', role = ?, model = ?, policy_revision = ?, adapter_revision = ?, attempts = ?, updated_at = ? WHERE decision_key = ?`,
            )
            .run(input.role, input.model, input.policyRevision, input.adapterRevision, attempt, now, input.decisionKey);
        return { status: 'claimed', attemptId: Number(result.lastInsertRowid), attempt };
    }

    settle(input: LedgerSettlementInput): void {
        this.immediate(() => this.settleInTransaction(input));
    }

    private settleInTransaction(input: LedgerSettlementInput): void {
        const now = input.now ?? Date.now();
        const usage = input.usage ?? null;
        const usageKnown =
            usage !== null && (usage.inputTokens !== null || usage.outputTokens !== null || usage.totalTokens !== null)
                ? 1
                : 0;
        const charged = typeof input.chargedUsd === 'number' && Number.isFinite(input.chargedUsd);
        this.db
            .query(
                `UPDATE review_attempts SET state = ?, outcome = ?, reason = ?, http_status = ?, failure_class = ?,
                    usage_known = ?, input_tokens = ?, output_tokens = ?, total_tokens = ?,
                    charged_usd = ?, charged_known = ?, updated_at = ? WHERE id = ?`,
            )
            .run(
                input.state,
                input.outcome,
                input.reason,
                input.httpStatus ?? null,
                input.failureClass ?? null,
                usageKnown,
                usage?.inputTokens ?? null,
                usage?.outputTokens ?? null,
                usage?.totalTokens ?? null,
                charged ? input.chargedUsd : null,
                charged ? 1 : 0,
                now,
                input.attemptId,
            );
        if (input.state === 'settled' && input.decision != null) {
            this.db
                .query(
                    `UPDATE review_claims SET state = 'settled', outcome = ?, reason = ?, decision_json = ?, updated_at = ? WHERE decision_key = ?`,
                )
                .run(input.outcome, input.reason, JSON.stringify(input.decision), now, input.decisionKey);
            return;
        }
        this.db
            .query(
                `UPDATE review_claims SET state = ?, outcome = 'pending', reason = ?, decision_json = NULL, updated_at = ? WHERE decision_key = ?`,
            )
            .run(input.state === 'stopped' ? 'stopped' : 'pending', input.reason, now, input.decisionKey);
    }

    entries(): LedgerEntry[] {
        const rows = this.db
            .query(
                `SELECT a.*, c.role, c.model, c.policy_revision, c.adapter_revision
                 FROM review_attempts a JOIN review_claims c ON c.decision_key = a.decision_key
                 ORDER BY a.id`,
            )
            .all() as AttemptRow[];
        return rows.map((row) => ({
            decisionKey: row.decision_key,
            role: row.role,
            model: row.model,
            policyRevision: row.policy_revision,
            adapterRevision: row.adapter_revision,
            attempt: row.attempt,
            state: row.state,
            outcome: row.outcome,
            reason: row.reason,
            httpStatus: row.http_status,
            failureClass: row.failure_class,
            reservedUsd: row.reserved_usd,
            chargedUsd: row.charged_known === 1 && row.charged_usd !== null ? row.charged_usd : 'unknown',
            usage:
                row.usage_known === 1
                    ? {
                          inputTokens: row.input_tokens,
                          outputTokens: row.output_tokens,
                          totalTokens: row.total_tokens,
                      }
                    : 'unknown',
            createdAt: row.created_at,
            updatedAt: row.updated_at,
            expiresAt: row.expires_at,
        }));
    }
}

/** Read the redacted ledger without creating it; empty when the edition has no attempts yet. */
export function inspectReviewLedger(dir: string): LedgerEntry[] {
    if (!existsSync(reviewLedgerPath(dir))) return [];
    const ledger = new ReviewLedger(dir);
    try {
        return ledger.entries();
    } finally {
        ledger.close();
    }
}
