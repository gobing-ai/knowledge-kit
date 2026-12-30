/**
 * News-launch recovery module (`src/news-recovery.ts`): evidence-based classification
 * (receipt, edition lock, host lease, Spur attempt, policy pin, bundle, retained hashes,
 * settlement), the guarded publication handoff claim with readback reconciliation, and
 * retained-hash evidence. Launch-level crash integration stays in `launch-recovery.test.ts`.
 */
import { describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { itemId, openStore } from '@gobing-ai/kk-store';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';
import {
    classifyNewsRecovery,
    completePublishHandoff,
    publishHandoffPath,
    readPublishHandoffClaim,
    readPublishSettlement,
    reconcilePublishHandoff,
    writePublishHandoffClaim,
} from '../src/news-recovery';

const fs = createNodeFileSystem();

function scratch(): string {
    return mkdtempSync(join(tmpdir(), 'kk-news-recovery-'));
}

function receipt(runId: string, run: string, status: string): Record<string, unknown> {
    return {
        schemaVersion: 1,
        workflow: 'kk-news-generate',
        type: 'news',
        run,
        runId,
        executor: 'inline',
        checkoutCommit: 'abc',
        startedAt: '2026-12-25T06:00:00.000Z',
        workDir: '/tmp/nowhere',
        status,
        exitCode: 1,
    };
}

async function seed(storePath: string, docs: Array<{ id: string; title: string }>, runId: string): Promise<string[]> {
    const store = await openStore({ path: storePath });
    const seeded = docs.map((doc) => ({
        id: itemId({ id: doc.id, title: doc.title, body: doc.title, sourceUri: `https://example.com/${doc.id}` }),
        title: doc.title,
        body: doc.title,
        sourceUri: `https://example.com/${doc.id}`,
    }));
    await store.items.upsertDocs('seed', seeded, 1);
    await store.selections.insertMany(
        seeded.map((doc) => ({
            topic: 'ai-news',
            itemId: doc.id,
            runId,
            storyId: doc.id,
            workflow: 'kk-news-generate',
            status: 'selected' as const,
            selectedAt: 1,
        })),
        1,
    );
    await store.close();
    return seeded.map((doc) => doc.id);
}

function writeJsonFile(path: string, value: unknown): string {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
    return path;
}

function leaseAbsent() {
    return Promise.resolve({ leasePath: '/tmp/kk-test-lease', state: 'absent' as const });
}

function classifyBase(workDir: string, storePath: string, now: number) {
    return {
        fs,
        workDir,
        workflow: 'kk-news-generate',
        storePath,
        now: () => now,
        seams: { spurStatus: async () => null, lease: leaseAbsent },
    };
}
describe('classifyNewsRecovery — 0578 evidence and classification', () => {
    it('keeps the original Spur owner through repeated interrupted continuations', async () => {
        const dir = scratch();
        try {
            writeJsonFile(join(dir, 'schedule-receipt.json'), {
                ...receipt('second-launch', '20261217', 'running'),
                recovery: { resume: { strategy: 'continue', runId: 'original' } },
            });
            const base = classifyBase(dir, join(dir, 'store.db'), Date.now());
            for (const status of ['running', 'paused']) {
                const result = await classifyNewsRecovery({
                    ...base,
                    seams: { lease: leaseAbsent, spurStatus: async (id) => (id === 'original' ? { status } : null) },
                });
                if (status === 'running') expect(result.state).toBe('live');
                else expect(result.resume).toEqual({ strategy: 'continue', runId: 'original' });
            }
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it('requires an explicit missing trace before treating a failed lookup as absence', async () => {
        const dir = scratch();
        try {
            writeJsonFile(join(dir, 'schedule-receipt.json'), receipt('attempt', '20261217', 'running'));
            for (const [exitCode, stdout, stderr, expected] of [
                [1, '', 'Run not found: attempt', 'absent'],
                [1, '', 'database unavailable', 'unknown'],
                [0, '{', '', 'unknown'],
                [0, '{}', '', 'unknown'],
                [0, '{"run":{"status":"running"}}', '', 'running'],
                [0, '{"run":{"status":"new-state"}}', '', 'unknown'],
            ] as const) {
                const result = await classifyNewsRecovery({
                    ...classifyBase(dir, join(dir, 'store.db'), Date.now()),
                    seams: { lease: leaseAbsent },
                    spawn: {
                        async run() {
                            return {
                                command: 'spur',
                                args: [],
                                exitCode,
                                stdout,
                                stderr,
                                durationMs: 1,
                                outcome: 'exit',
                            };
                        },
                        runStreaming() {
                            throw new Error('unexpected stream');
                        },
                    },
                });
                expect(result.ownership.spur).toBe(expected);
                if (expected === 'unknown') expect(result.state).toBe('uncertain');
            }
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it('returns none for a missing or mismatched receipt and terminal for finished receipts', async () => {
        const root = scratch();
        const storePath = join(root, 'store.db');
        const now = Date.parse('2026-12-27T12:00:00.000Z');
        try {
            const empty = join(root, 'works', 'kk-news-generate', '20261201');
            mkdirSync(empty, { recursive: true });
            expect((await classifyNewsRecovery(classifyBase(empty, storePath, now))).state).toBe('none');
            writeJsonFile(join(empty, 'schedule-receipt.json'), {
                workflow: 'other-workflow',
                status: 'running',
                runId: 'x',
                run: '20261201',
            });
            expect((await classifyNewsRecovery(classifyBase(empty, storePath, now))).state).toBe('none');

            const doneDir = join(root, 'works', 'kk-news-generate', '20261202');
            writeJsonFile(join(doneDir, 'schedule-receipt.json'), receipt('done-run', '20261202', 'done'));
            const done = await classifyNewsRecovery({
                ...classifyBase(doneDir, storePath, now),
                workflow: 'kk-news-generate',
            });
            expect(done.state).toBe('terminal');
            expect(done.reason).toContain('already done');
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });

    it('classifies a proven dead launch as abandoned and preserves reservation hashes on resumable work', async () => {
        const root = scratch();
        const works = join(root, 'works');
        const storePath = join(root, 'store.db');
        const now = Date.parse('2026-12-27T12:00:00.000Z');
        try {
            const deadDir = join(works, 'kk-news-generate', '20261210');
            writeJsonFile(join(deadDir, 'schedule-receipt.json'), receipt('dead-2', '20261210', 'running'));
            const ids = await seed(
                storePath,
                [
                    { id: 'r-b', title: 'B' },
                    { id: 'r-a', title: 'A' },
                ],
                'dead-2',
            );
            const dead = await classifyNewsRecovery(classifyBase(deadDir, storePath, now));
            expect(dead.state).toBe('abandoned');
            expect(dead.parentRunId).toBe('dead-2');
            expect(dead.hashes.selections).toEqual([...ids].sort());
            expect(dead.hashes.reservationDigest).toMatch(/^[0-9a-f]{64}$/);

            const resumableDir = join(works, 'kk-news-generate', '20261211');
            writeJsonFile(join(resumableDir, 'schedule-receipt.json'), receipt('paused-run', '20261211', 'running'));
            writeJsonFile(join(resumableDir, '22-article', '20261211_06_article_content.json'), {
                schemaVersion: 1,
                body: 'approved',
            });
            const paused = await classifyNewsRecovery({
                ...classifyBase(resumableDir, storePath, now),
                seams: { spurStatus: async () => ({ status: 'paused' }), lease: leaseAbsent },
            });
            expect(paused.state).toBe('resumable');
            expect(paused.resume).toEqual({ strategy: 'continue', runId: 'paused-run' });
            expect(paused.hashes.artifacts.some((entry) => entry.startsWith('22-article/'))).toBe(true);

            const rerun = await classifyNewsRecovery(classifyBase(resumableDir, storePath, now));
            expect(rerun.state).toBe('resumable');
            expect(rerun.resume).toEqual({ strategy: 'rerun', runId: 'paused-run' });
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });

    it('keeps a frozen bundle for the guarded handoff and settles a marked window', async () => {
        const root = scratch();
        const storePath = join(root, 'store.db');
        const now = Date.parse('2026-12-27T12:00:00.000Z');
        try {
            const dir = join(root, 'works', 'kk-news-generate', '20261212');
            writeJsonFile(join(dir, 'schedule-receipt.json'), receipt('bundle-run', '20261212', 'running'));
            writeJsonFile(join(dir, '4-publish', 'bundle.json'), {
                schemaVersion: 1,
                runId: 'parent-run',
                runDate: '20261212',
                variants: {},
            });
            const frozen = await classifyNewsRecovery(classifyBase(dir, storePath, now));
            expect(frozen.state).toBe('resumable');
            expect(frozen.resume?.strategy).toBe('handoff');
            expect(frozen.parentRunId).toBe('parent-run');
            expect(frozen.bundle?.digest).toMatch(/^[0-9a-f]{64}$/);
            expect(frozen.hashes.bundleDigest).toBe(frozen.bundle?.digest);

            writeJsonFile(join(dir, '4-publish', 'settlement.after-generate.json'), {
                schemaVersion: 1,
                window: 'after-generate',
                parentRunId: 'parent-run',
                marked: true,
                unresolved: [],
            });
            const settled = await classifyNewsRecovery({
                ...classifyBase(dir, storePath, now),
                window: 'after-generate',
            });
            expect(settled.state).toBe('settled');
            expect(settled.settlement).toEqual([
                {
                    window: 'after-generate',
                    path: join(dir, '4-publish', 'settlement.after-generate.json'),
                    marked: true,
                    unresolved: 0,
                    parentRunId: 'parent-run',
                },
            ]);
            expect((await readPublishSettlement(fs, dir)).length).toBe(1);
            writeFileSync(join(dir, '4-publish', 'settlement.broken.json'), '{not json');
            writeJsonFile(join(dir, '4-publish', 'settlement.nowindow.json'), { marked: false, unresolved: [1, 2] });
            const list = await readPublishSettlement(fs, dir);
            expect(list.find((entry) => entry.window === 'nowindow')).toMatchObject({ marked: false, unresolved: 2 });
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });

    it('classifies a corrupt bundle as uncertain instead of bypassing the guard', async () => {
        const root = scratch();
        const storePath = join(root, 'store.db');
        const now = Date.parse('2026-12-27T12:00:00.000Z');
        try {
            const dir = join(root, 'works', 'kk-news-generate', '20261215');
            writeJsonFile(join(dir, 'schedule-receipt.json'), receipt('corrupt-run', '20261215', 'running'));
            mkdirSync(join(dir, '4-publish'), { recursive: true });
            writeFileSync(join(dir, '4-publish', 'bundle.json'), '{not json');
            const classified = await classifyNewsRecovery({
                ...classifyBase(dir, storePath, now),
                seams: { spurStatus: async () => ({ status: 'paused' }), lease: leaseAbsent },
            });
            expect(classified.state).toBe('uncertain');
            expect(classified.reason).toContain('bundle file is not valid JSON');
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });

    it('stops on live locks, host-lease liveness, running Spur attempts, and ambiguous leases', async () => {
        const root = scratch();
        const storePath = join(root, 'store.db');
        const now = Date.parse('2026-12-27T12:00:00.000Z');
        try {
            const dir = join(root, 'works', 'kk-news-generate', '20261213');
            writeJsonFile(join(dir, 'schedule-receipt.json'), receipt('live-case', '20261213', 'running'));
            const store = await openStore({ path: storePath });
            await store.locks.acquire('kk-news-generate-20261213', 'live-case', 60_000, now);
            await store.close();
            const locked = await classifyNewsRecovery(classifyBase(dir, storePath, now));
            expect(locked.state).toBe('live');
            expect(locked.ownership.lock).toBe('live');
            expect(locked.ownership.holder).toBe('live-case');

            const store2 = await openStore({ path: storePath });
            await store2.locks.release('kk-news-generate-20261213', 'live-case');
            await store2.close();
            const leased = await classifyNewsRecovery({
                ...classifyBase(dir, storePath, now),
                seams: { lease: async () => ({ leasePath: '/tmp/l', state: 'held', ownerPid: 42 }) },
            });
            expect(leased.state).toBe('live');
            expect(leased.ownership.lease).toBe('held');

            const spurLive = await classifyNewsRecovery({
                ...classifyBase(dir, storePath, now),
                seams: { spurStatus: async () => ({ status: 'running' }), lease: leaseAbsent },
            });
            expect(spurLive.state).toBe('live');
            expect(spurLive.ownership.spur).toBe('running');

            const unknownLease = await classifyNewsRecovery({
                ...classifyBase(dir, storePath, now),
                seams: {
                    lease: async () => ({
                        leasePath: '/tmp/l',
                        state: 'unknown',
                        reason: 'local-generation-unknown-ownership',
                    }),
                },
            });
            expect(unknownLease.state).toBe('uncertain');
            expect(unknownLease.reason).toContain('unknown-ownership');

            const activeGroup = await classifyNewsRecovery({
                ...classifyBase(dir, storePath, now),
                seams: { lease: async () => ({ leasePath: '/tmp/l', state: 'dead', groupActive: true }) },
            });
            expect(activeGroup.state).toBe('uncertain');

            const leaseThrow = await classifyNewsRecovery({
                ...classifyBase(dir, storePath, now),
                seams: {
                    lease: async () => {
                        throw new Error('lease unreadable');
                    },
                },
            });
            expect(leaseThrow.state).toBe('uncertain');

            const spurThrow = await classifyNewsRecovery({
                ...classifyBase(dir, storePath, now),
                seams: {
                    spurStatus: async () => {
                        throw new Error('spur unreachable');
                    },
                    lease: leaseAbsent,
                },
            });
            expect(spurThrow.state).toBe('uncertain');

            const foreign = await classifyNewsRecovery({
                ...classifyBase(dir, storePath, now),
                seams: { spurStatus: async () => ({ status: 'paused' }), lease: leaseAbsent },
            });
            expect(foreign.state).toBe('resumable');
            expect(foreign.ownership.spur).toBe('paused');
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });

    it('rechecks the 0574 policy pin and treats a changed unapproved revision as uncertain', async () => {
        const root = scratch();
        const storePath = join(root, 'store.db');
        const now = Date.parse('2026-12-27T12:00:00.000Z');
        try {
            const dir = join(root, 'works', 'kk-news-generate', '20261214');
            const pinned = receipt('policy-run', '20261214', 'running');
            pinned.reviewPolicy = { revision: 'old-revision' };
            writeJsonFile(join(dir, 'schedule-receipt.json'), pinned);
            writeJsonFile(join(dir, '22-article', '20261214_06_article_content.json'), { body: 'x' });
            const conflict = await classifyNewsRecovery({
                ...classifyBase(dir, storePath, now),
                seams: {
                    spurStatus: async () => ({ status: 'paused' }),
                    lease: leaseAbsent,
                    policyRevision: 'new-revision',
                },
            });
            expect(conflict.state).toBe('uncertain');
            expect(conflict.policy.conflict).toBe('old-revision');
            expect(conflict.policy.approved).toBe(false);

            writeJsonFile(join(dir, 'review-policy-approval.json'), { revision: 'new-revision' });
            const approved = await classifyNewsRecovery({
                ...classifyBase(dir, storePath, now),
                seams: {
                    spurStatus: async () => ({ status: 'paused' }),
                    lease: leaseAbsent,
                    policyRevision: 'new-revision',
                },
            });
            expect(approved.state).toBe('resumable');
            expect(approved.policy.approved).toBe(true);
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });

    it('keeps safety and duration refusals non-resumable and reports store failures', async () => {
        const root = scratch();
        const storePath = join(root, 'store.db');
        const now = Date.parse('2026-12-27T12:00:00.000Z');
        try {
            const durationDir = join(root, 'works', 'kk-news-generate', '20261215');
            writeJsonFile(join(durationDir, 'schedule-receipt.json'), receipt('dur-run', '20261215', 'running'));
            writeJsonFile(join(durationDir, '30-audio', '20261215_11_generate_content_duration-refusal.json'), {
                reason: 'below 15 min',
            });
            const duration = await classifyNewsRecovery(classifyBase(durationDir, storePath, now));
            expect(duration.state).toBe('abandoned');
            expect(duration.reason).toContain('duration-refusal.json');

            const safetyDir = join(root, 'works', 'kk-news-generate', '20261216');
            writeJsonFile(join(safetyDir, 'schedule-receipt.json'), receipt('safety-run', '20261216', 'running'));
            const safetyStatus = join(safetyDir, '24-script', '20261216_09_safety-verdict.status');
            mkdirSync(dirname(safetyStatus), { recursive: true });
            writeFileSync(safetyStatus, 'refuse');
            const safety = await classifyNewsRecovery(classifyBase(safetyDir, storePath, now));
            expect(safety.state).toBe('abandoned');
            expect(safety.reason).toContain('safety refusal');

            const brokenStore = join(root, 'missing-parent', 'store.db');
            const storeError = await classifyNewsRecovery({
                ...classifyBase(safetyDir, brokenStore, now),
                seams: { spurStatus: async () => null, lease: leaseAbsent },
            });
            expect(storeError.state).toBe('uncertain');
            expect(storeError.reason).toContain('store unavailable');
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });

    it('reconciles an ambiguous publish delivery by readback and never resends on unknown', async () => {
        const root = scratch();
        const storePath = join(root, 'store.db');
        const now = Date.parse('2026-12-27T12:00:00.000Z');
        try {
            const dir = join(root, 'works', 'kk-news-generate', '20261217');
            writeJsonFile(join(dir, '4-publish', 'bundle.json'), { runId: 'bundle-parent', runDate: '20261217' });
            writeJsonFile(join(dir, '4-publish', 'schedule-receipt.cn-peak.json'), {
                ...receipt('pub-run', '20261217', 'running'),
                workflow: 'kk-publish',
                window: 'cn-peak',
            });
            writeJsonFile(join(dir, '4-publish', 'receipts', 'podcast.json'), {
                parentRunId: 'bundle-parent',
                status: 'uncertain',
                effect: 'unknown',
                mode: 'live',
            });
            writePublishHandoffClaim(fs, publishHandoffPath(dir, 'cn-peak'), {
                schemaVersion: 1,
                window: 'cn-peak',
                parentRunId: 'bundle-parent',
                bundleDigest: 'digest',
                state: 'claimed',
                claimedAt: '2026-12-27T11:00:00.000Z',
            });
            await Bun.sleep(0);
            const base = {
                ...classifyBase(dir, storePath, now),
                workflow: 'kk-publish',
                window: 'cn-peak',
                receiptPath: join(dir, '4-publish', 'schedule-receipt.cn-peak.json'),
            };
            writeJsonFile(join(dir, '4-publish', 'receipts', 'dummy.json'), {
                parentRunId: 'bundle-parent',
                dummy: true,
                status: 'succeeded',
                effect: 'confirmed',
            });
            const unknown = await classifyNewsRecovery(base);
            expect(unknown.state).toBe('uncertain');
            expect(unknown.readback).toBe('unknown');
            expect(unknown.handoff?.state).toBe('claimed');

            const delivered = await classifyNewsRecovery({
                ...base,
                seams: {
                    spurStatus: async () => ({ status: 'paused' }),
                    lease: leaseAbsent,
                    readback: async () => 'delivered',
                },
            });
            expect(delivered.state).toBe('resumable');
            expect(delivered.resume?.strategy).toBe('continue');
            expect(delivered.readback).toBe('delivered');

            const notSent = await classifyNewsRecovery({
                ...base,
                seams: { spurStatus: async () => null, lease: leaseAbsent, readback: async () => 'not-sent' },
            });
            expect(notSent.state).toBe('resumable');
            expect(notSent.readback).toBe('not-sent');

            const readbackThrow = await classifyNewsRecovery({
                ...base,
                seams: {
                    spurStatus: async () => null,
                    lease: leaseAbsent,
                    readback: async () => {
                        throw new Error('remote down');
                    },
                },
            });
            expect(readbackThrow.state).toBe('uncertain');
            expect(readbackThrow.readback).toBe('unknown');
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });
});

describe('reconcilePublishHandoff — 0578 guarded publication handoff', () => {
    it('persists a claim before send, rejects another bundle, and reconciles by readback', async () => {
        const root = scratch();
        const now = Date.parse('2026-12-27T12:00:00.000Z');
        try {
            const dir = join(root, 'works', 'kk-news-generate', '20261218');
            mkdirSync(join(dir, '4-publish'), { recursive: true });
            const path = publishHandoffPath(dir, 'cn-peak');
            expect(await readPublishHandoffClaim(fs, path)).toBeNull();
            writeJsonFile(path, { schemaVersion: 1, window: 'cn-peak', state: 'bogus' });
            expect(await readPublishHandoffClaim(fs, path)).toBeNull();

            const first = await reconcilePublishHandoff({
                fs,
                workDir: dir,
                window: 'cn-peak',
                parentRunId: 'parent-1',
                bundleDigest: 'digest-1',
                now: () => now,
            });
            expect(first.action).toBe('launch');
            expect(first.claim).toMatchObject({ state: 'claimed', parentRunId: 'parent-1', bundleDigest: 'digest-1' });
            expect((await readPublishHandoffClaim(fs, path))?.state).toBe('claimed');

            const mismatch = await reconcilePublishHandoff({
                fs,
                workDir: dir,
                window: 'cn-peak',
                parentRunId: 'another-parent',
                bundleDigest: 'digest-1',
                now: () => now,
            });
            expect(mismatch.action).toBe('blocked');
            expect(mismatch.reason).toContain('another bundle');

            const ambiguous = await reconcilePublishHandoff({
                fs,
                workDir: dir,
                window: 'cn-peak',
                parentRunId: 'parent-1',
                bundleDigest: 'digest-1',
                now: () => now,
                readback: async () => 'unknown',
            });
            expect(ambiguous.action).toBe('blocked');
            expect((await readPublishHandoffClaim(fs, path))?.readback).toBe('unknown');

            const delivered = await reconcilePublishHandoff({
                fs,
                workDir: dir,
                window: 'cn-peak',
                parentRunId: 'parent-1',
                bundleDigest: 'digest-1',
                now: () => now,
                readback: async () => 'delivered',
            });
            expect(delivered.action).toBe('launch');
            expect(delivered.claim?.state).toBe('delivered');
            expect(delivered.claim?.readback).toBe('delivered');

            const notSent = await reconcilePublishHandoff({
                fs,
                workDir: dir,
                window: 'cn-peak',
                parentRunId: 'parent-1',
                bundleDigest: 'digest-1',
                now: () => now,
                readback: async () => 'not-sent',
            });
            expect(notSent.action).toBe('launch');
            expect(notSent.claim?.state).toBe('claimed');

            const settledClaim = await completePublishHandoff({
                fs,
                workDir: dir,
                claim: notSent.claim as NonNullable<typeof notSent.claim>,
                runId: 'pub-attempt',
                status: 'done',
                now: () => now,
            });
            expect(settledClaim.state).toBe('claimed');
            expect(settledClaim.attemptRunId).toBe('pub-attempt');

            writeJsonFile(join(dir, '4-publish', 'settlement.cn-peak.json'), {
                schemaVersion: 1,
                window: 'cn-peak',
                parentRunId: 'parent-1',
                marked: true,
                unresolved: [],
            });
            const completed = await completePublishHandoff({
                fs,
                workDir: dir,
                claim: settledClaim,
                runId: 'pub-attempt',
                status: 'done',
                now: () => now,
            });
            expect(completed.state).toBe('settled');

            writeJsonFile(join(dir, '4-publish', 'handoff.after-generate.json'), {
                schemaVersion: 1,
                window: 'after-generate',
                parentRunId: 'parent-1',
                bundleDigest: 'digest-1',
                state: 'claimed',
                claimedAt: '2026-12-27T11:00:00.000Z',
            });
            writeJsonFile(join(dir, '4-publish', 'schedule-receipt.after-generate.json'), {
                ...receipt('refused-run', '20261218', 'refused'),
                workflow: 'kk-publish',
                window: 'after-generate',
            });
            const neverSent = await reconcilePublishHandoff({
                fs,
                workDir: dir,
                window: 'after-generate',
                parentRunId: 'parent-1',
                bundleDigest: 'digest-1',
                now: () => now,
            });
            expect(neverSent.action).toBe('launch');
            expect(neverSent.claim?.readback).toBe('not-sent');

            const already = await reconcilePublishHandoff({
                fs,
                workDir: dir,
                window: 'cn-peak',
                parentRunId: 'parent-1',
                bundleDigest: 'digest-1',
                now: () => now,
            });
            expect(already.action).toBe('settled');
            expect(already.claim?.state).toBe('settled');

            const freshSettled = await reconcilePublishHandoff({
                fs,
                workDir: dir,
                window: 'overseas-rss',
                parentRunId: 'parent-1',
                bundleDigest: 'digest-1',
                now: () => now,
            });
            expect(freshSettled.action).toBe('launch');

            writeJsonFile(join(dir, '4-publish', 'settlement.overseas-rss.json'), {
                window: 'overseas-rss',
                parentRunId: 'parent-1',
                marked: true,
                unresolved: [],
            });
            const settledWithoutClaimPath = join(dir, '4-publish', 'handoff.overseas-rss.json');
            rmSync(settledWithoutClaimPath, { force: true });
            const noClaimSettled = await reconcilePublishHandoff({
                fs,
                workDir: dir,
                window: 'overseas-rss',
                parentRunId: 'parent-1',
                bundleDigest: 'digest-1',
                now: () => now,
            });
            expect(noClaimSettled.action).toBe('settled');
            expect((await readPublishHandoffClaim(fs, settledWithoutClaimPath))?.state).toBe('settled');
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });
});
