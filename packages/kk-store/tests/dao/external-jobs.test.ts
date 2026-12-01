import { afterAll, describe, expect, it } from 'bun:test';
import { cleanupTempState, makeTempDir, openTempStore } from '../helpers';

afterAll(cleanupTempState);

const T0 = 1_700_000_000_000;

function submitInput(key: string, overrides: Partial<Parameters<never>[0]> | Record<string, unknown> = {}) {
    return {
        key,
        jobId: `vg-${key}`,
        kind: 'video-gen',
        requestPath: '/works/request.json',
        requestHash: 'sha256:aaa',
        outputPath: '/works/content.json',
        worksRoot: '/works',
        supervisorToken: `token-${key}`,
        deadlineAt: T0 + 7_200_000,
        now: T0,
        ...overrides,
    };
}

describe('ExternalJobsDao — submitter election', () => {
    it('elects exactly one submitter per key and returns the same job row to every duplicate', async () => {
        const { store } = await openTempStore(makeTempDir(), 'jobs-elect.db');
        const first = await store.externalJobs.elect(submitInput('spur-key-1'));
        const second = await store.externalJobs.elect(submitInput('spur-key-1', { jobId: 'vg-other-token' }));

        expect(first.elected).toBe(true);
        expect(second.elected).toBe(false);
        expect(second.row.jobId).toBe(first.row.jobId);
        expect(second.row.key).toBe('spur-key-1');
        expect(first.row.state).toBe('pending');
        expect(first.row.cancelRequested).toBe(0);
    });

    it('keeps two different keys as two independent jobs', async () => {
        const { store } = await openTempStore(makeTempDir(), 'jobs-two.db');
        expect((await store.externalJobs.elect(submitInput('k-a'))).elected).toBe(true);
        expect((await store.externalJobs.elect(submitInput('k-b'))).elected).toBe(true);
        expect(await store.externalJobs.listActive()).toHaveLength(2);
    });

    it('surfaces the stored identity so a mismatched payload can be refused without spawning', async () => {
        const { store } = await openTempStore(makeTempDir(), 'jobs-identity.db');
        const created = await store.externalJobs.elect(submitInput('k-mismatch'));
        const replay = await store.externalJobs.elect(
            submitInput('k-mismatch', { requestHash: 'sha256:bbb', outputPath: '/works/other.json' }),
        );
        expect(replay.elected).toBe(false);
        expect(replay.row.requestHash).toBe('sha256:aaa');
        expect(replay.row.outputPath).toBe('/works/content.json');
        expect(replay.row.jobId).toBe(created.row.jobId);
    });
});

describe('ExternalJobsDao — supervisor ownership and terminal states', () => {
    it('lets the supervisor claim its identity once and records the executor child', async () => {
        const { store } = await openTempStore(makeTempDir(), 'jobs-supervisor.db');
        const { row } = await store.externalJobs.elect(submitInput('k-sup'));

        expect(await store.externalJobs.claimSupervisor(row.jobId, 4242, T0)).toBe(true);
        expect(await store.externalJobs.claimSupervisor(row.jobId, 9999, T0)).toBe(false);
        expect((await store.externalJobs.findByJobId(row.jobId))?.supervisorPid).toBe(4242);

        expect(await store.externalJobs.recordExecutor(row.jobId, 4343, T0)).toBe(true);
        expect((await store.externalJobs.findByJobId(row.jobId))?.executorPid).toBe(4343);
    });

    it('runs pending → running → succeeded and stamps the liveness anchors', async () => {
        const { store } = await openTempStore(makeTempDir(), 'jobs-run.db');
        const { row } = await store.externalJobs.elect(submitInput('k-run'));

        expect(await store.externalJobs.markRunning(row.jobId, T0 + 10)).toBe(true);
        expect(await store.externalJobs.heartbeat(row.jobId, T0 + 20)).toBe(true);
        expect(
            await store.externalJobs.finish(
                row.jobId,
                'succeeded',
                { outputsJson: '{"content_path":"/w/c.json"}' },
                T0 + 30,
            ),
        ).toBe(true);

        const settled = await store.externalJobs.findByJobId(row.jobId);
        expect(settled?.state).toBe('succeeded');
        expect(settled?.startedAt).toBe(T0 + 10);
        expect(settled?.heartbeatAt).toBe(T0 + 20);
        expect(settled?.outputsJson).toBe('{"content_path":"/w/c.json"}');
        // A second terminal write is refused — the job is already closed.
        expect(await store.externalJobs.finish(row.jobId, 'failed', {}, T0 + 40)).toBe(false);
    });

    it('refuses a late success once cancellation is requested', async () => {
        const { store } = await openTempStore(makeTempDir(), 'jobs-cancel.db');
        const { row } = await store.externalJobs.elect(submitInput('k-cancel'));
        await store.externalJobs.markRunning(row.jobId, T0 + 10);

        const cancelled = await store.externalJobs.requestCancel(row.jobId, T0 + 20);
        expect(cancelled?.cancelRequested).toBe(1);

        expect(await store.externalJobs.finish(row.jobId, 'succeeded', {}, T0 + 30)).toBe(false);
        expect(await store.externalJobs.markRunning(row.jobId, T0 + 30)).toBe(false);
        expect(await store.externalJobs.finishCancelled(row.jobId, 'cancelled by operator', T0 + 40)).toBe(true);

        const closed = await store.externalJobs.findByJobId(row.jobId);
        expect(closed?.state).toBe('failed');
        expect(closed?.error).toBe('cancelled by operator');
    });

    it('treats a repeated cancel request as an idempotent no-op', async () => {
        const { store } = await openTempStore(makeTempDir(), 'jobs-cancel-twice.db');
        const { row } = await store.externalJobs.elect(submitInput('k-cancel-2'));
        await store.externalJobs.requestCancel(row.jobId, T0 + 10);
        const again = await store.externalJobs.requestCancel(row.jobId, T0 + 20);
        expect(again?.cancelRequested).toBe(1);
        expect(again?.state).toBe('pending');
    });
});

describe('ExternalJobsDao — cleanup lease', () => {
    it('admits one cleaner at a time and lets a later caller reclaim an expired lease', async () => {
        const { store } = await openTempStore(makeTempDir(), 'jobs-cleanup.db');
        const { row } = await store.externalJobs.elect(submitInput('k-clean'));

        expect(await store.externalJobs.claimCleanup(row.jobId, 'status', 120_000, T0)).toBe(true);
        expect(await store.externalJobs.claimCleanup(row.jobId, 'cancel', 120_000, T0 + 1_000)).toBe(false);
        expect(await store.externalJobs.renewCleanup(row.jobId, 'status', 120_000, T0 + 60_000)).toBe(true);
        expect(await store.externalJobs.claimCleanup(row.jobId, 'cancel', 120_000, T0 + 179_000)).toBe(false);
        // Past the renewed expiry, the next cleaner takes over a lease its owner no longer holds.
        expect(await store.externalJobs.claimCleanup(row.jobId, 'cancel', 120_000, T0 + 180_000)).toBe(true);
        expect(await store.externalJobs.releaseCleanup(row.jobId, 'cancel', T0 + 181_000)).toBe(true);
        expect(await store.externalJobs.claimCleanup(row.jobId, 'status', 120_000, T0 + 182_000)).toBe(true);
    });
});

describe('ExternalJobsDao — per-session reservations', () => {
    it('records one reservation per session ref and settles it exactly once', async () => {
        const { store } = await openTempStore(makeTempDir(), 'jobs-sessions.db');
        const { row } = await store.externalJobs.elect(submitInput('k-sessions'));

        const session = await store.externalJobs.recordSession({
            ref: 'kk-video-2026-12-01-wan21-i2v-abc',
            jobId: row.jobId,
            session: 'kk-video-2026-12-01-wan21-i2v-abc',
            gpu: 'A100',
            startedAt: T0,
            reservedCcu: 14.02,
            ledgerPath: '/works/colab-ccu-ledger.jsonl',
            now: T0,
        });
        expect(session.reservedCcu).toBeCloseTo(14.02, 4);

        // A duplicate record for the same session is the same reservation, never a second one.
        const replay = await store.externalJobs.recordSession({
            ref: 'kk-video-2026-12-01-wan21-i2v-abc',
            jobId: row.jobId,
            session: 'kk-video-2026-12-01-wan21-i2v-abc',
            gpu: 'A100',
            startedAt: T0 + 1,
            reservedCcu: 99,
            ledgerPath: '/works/colab-ccu-ledger.jsonl',
            now: T0 + 1,
        });
        expect(replay.reservedCcu).toBeCloseTo(14.02, 4);
        expect(await store.externalJobs.sessionsForJob(row.jobId)).toHaveLength(1);

        expect(await store.externalJobs.markStopped(session.ref, T0 + 100)).toBe(true);
        expect(await store.externalJobs.markStopped(session.ref, T0 + 200)).toBe(false);
        expect(await store.externalJobs.openSessions(row.jobId)).toHaveLength(0);

        expect(await store.externalJobs.markSettled(session.ref, T0 + 300)).toBe(true);
        expect(await store.externalJobs.markSettled(session.ref, T0 + 400)).toBe(false);
    });

    it('records a direct caller reservation with no job id', async () => {
        const { store } = await openTempStore(makeTempDir(), 'jobs-direct.db');
        const session = await store.externalJobs.recordSession({
            ref: 'kk-video-direct-1',
            session: 'kk-video-direct-1',
            gpu: 'T4',
            startedAt: T0,
            reservedCcu: 2,
            ledgerPath: '/works/colab-ccu-ledger.jsonl',
            now: T0,
        });
        expect(session.jobId).toBeNull();
        expect(await store.externalJobs.findSession('kk-video-direct-1')).toBeDefined();
    });
});
