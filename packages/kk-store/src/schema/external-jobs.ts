import { defineTable, integer, standardColumns, text } from '@gobing-ai/ts-db/schema';
import { real } from 'drizzle-orm/sqlite-core';

/**
 * One Spur external job (`spur.job/v1`) owned by kk — ADR-066, task 0464.
 *
 * `key` is the caller's idempotency key (`SPUR_JOB_KEY`): the atomic unique insert IS the
 * submitter election, so a repeated key (including a concurrent one) returns the same job
 * instead of launching a second render. `job_id` is kk's own durable identity; Spur records it
 * before polling and re-polls it on recovery, never resubmitting.
 *
 * Identity columns are immutable after insert (`request_path`, `request_hash`, `output_path`,
 * `works_root`): a caller that reuses a key with a different payload is refused rather than
 * silently retargeted.
 */
export const externalJobsTable = defineTable('external_jobs', {
    key: text('key').primaryKey(),
    jobId: text('job_id').notNull().unique(),
    kind: text('kind').notNull(),
    requestPath: text('request_path').notNull(),
    requestHash: text('request_hash').notNull(),
    outputPath: text('output_path').notNull(),
    worksRoot: text('works_root').notNull(),
    /** The detached `kk job __supervise` child; null until it claims its own identity. */
    supervisorPid: integer('supervisor_pid'),
    /** Ownership nonce in the supervisor's argv; never a credential. */
    supervisorToken: text('supervisor_token').notNull(),
    /** The `kk executor run` grandchild the supervisor owns and must reap. */
    executorPid: integer('executor_pid'),
    /** `pending | running | succeeded | failed`. */
    state: text('state').notNull(),
    /** Set before any signal is sent; a cancelled job never records a late success. */
    cancelRequested: integer('cancel_requested').notNull().default(0),
    startedAt: integer('started_at'),
    heartbeatAt: integer('heartbeat_at'),
    /** Absolute deadline the supervisor enforces; a persisted deadline beats a late exit 0. */
    deadlineAt: integer('deadline_at').notNull(),
    /** Cleanup election: `cancel` and `status` reconciliation cannot both settle one job. */
    cleanupOwner: text('cleanup_owner'),
    cleanupExpiresAt: integer('cleanup_expires_at'),
    outputsJson: text('outputs_json'),
    error: text('error'),
    ...standardColumns,
});

/**
 * One remote Colab session owned by a job — recorded BEFORE allocation, so an uncertain
 * `colab new` is still stoppable after a crash.
 *
 * `ref` is the unique session name and the idempotency key of the reservation; `job_id` is null
 * for a direct `kk executor run` caller that holds a budget reservation but no external job.
 */
export const externalJobSessionsTable = defineTable('external_job_sessions', {
    ref: text('ref').primaryKey(),
    jobId: text('job_id'),
    session: text('session').notNull(),
    gpu: text('gpu').notNull(),
    startedAt: integer('started_at').notNull(),
    /** The full projected budget window reserved before allocation, in CCU. */
    reservedCcu: real('reserved_ccu').notNull(),
    ledgerPath: text('ledger_path').notNull(),
    stoppedAt: integer('stopped_at'),
    settledAt: integer('settled_at'),
    ...standardColumns,
});

/** The Drizzle tables for DAOs/queries. */
export const externalJobs = externalJobsTable.table;
/** See {@link externalJobSessionsTable}. */
export const externalJobSessions = externalJobSessionsTable.table;
