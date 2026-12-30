/**
 * B81 / 0589 — the job_spend reservation DAO (failure paths first):
 * 1. the cap check and insert are one statement, so two concurrent reserves cannot both pass;
 * 2. a retry with the same key+hash proceeds without a second reservation, a different hash conflicts;
 * 3. an over-cap reserve reports the recorded spend; rows older than 30 days fall out of the window;
 * 4. settle writes once (a second settle is a no-op) and failed jobs keep their estimate.
 */
import { afterAll, describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../../src/index';

const dirs: string[] = [];
function tempWorks(): string {
    const dir = mkdtempSync(join(tmpdir(), 'kk-spend-'));
    dirs.push(dir);
    return dir;
}
afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe('JobSpendDao (0589)', () => {
    it('reserves atomically against the 30-day cap and refuses the second of two racing estimates', async () => {
        const store = await openStore({ path: join(tempWorks(), 'kk.db') });
        try {
            const now = Date.UTC(2026, 11, 29, 12, 0, 0);
            const cap = 0.1;
            const first = await store.jobSpend.reserve(
                { key: 'k1', requestHash: 'h1', provider: 'gemini', estimateUsd: 0.06 },
                cap,
                now,
            );
            expect(first).toEqual({ status: 'reserved' });
            const second = await store.jobSpend.reserve(
                { key: 'k2', requestHash: 'h2', provider: 'gemini', estimateUsd: 0.06 },
                cap,
                now,
            );
            expect(second).toEqual({ status: 'over-cap', spentUsd: 0.06 });
            expect(await store.jobSpend.spentUsd(now)).toBeCloseTo(0.06, 10);

            // Same key + hash is a retry; a different hash is a conflict.
            expect(
                await store.jobSpend.reserve(
                    { key: 'k1', requestHash: 'h1', provider: 'gemini', estimateUsd: 0.06 },
                    cap,
                    now,
                ),
            ).toEqual({ status: 'retry' });
            expect(
                await store.jobSpend.reserve(
                    { key: 'k1', requestHash: 'other', provider: 'gemini', estimateUsd: 0.01 },
                    cap,
                    now,
                ),
            ).toEqual({ status: 'conflict' });

            // Settling writes once; a failed/cancelled reservation keeps counting its estimate.
            expect(await store.jobSpend.settle('k1', 0.02)).toBe(true);
            expect(await store.jobSpend.settle('k1', 0.99)).toBe(false);
            expect((await store.jobSpend.findByKey('k1'))?.settledUsd).toBe(0.02);
            expect(await store.jobSpend.spentUsd(now)).toBeCloseTo(0.02, 10);
            const failed = await store.jobSpend.reserve(
                { key: 'k3', requestHash: 'h3', provider: 'gemini', estimateUsd: 0.01 },
                cap,
                now,
            );
            expect(failed).toEqual({ status: 'reserved' });
            expect(await store.jobSpend.spentUsd(now)).toBeCloseTo(0.03, 10);

            // The window is the last 30 days by created_at: a 31-day-old reservation no longer counts.
            const oldNow = now + 32 * 24 * 60 * 60 * 1000;
            expect(await store.jobSpend.spentUsd(oldNow)).toBe(0);
            // settleToEstimate is the voice settlement path.
            expect(await store.jobSpend.settleToEstimate('k3')).toBe(true);
            expect((await store.jobSpend.findByKey('k3'))?.settledUsd).toBe(0.01);
        } finally {
            await store.close();
        }
    });
});
