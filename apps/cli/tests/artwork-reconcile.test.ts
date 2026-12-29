/**
 * Task 0580 — explicit enrollment queue IO, repair-state reads and the `kk news reconcile-artwork`
 * command surface. End-to-end due-step scenarios over a fake episode live in
 * `publish-matrix-send-repair.test.ts`.
 */
import { describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';
import {
    ARTWORK_REPAIR_STATE_REL,
    readArtworkRepairQueue,
    readArtworkRepairState,
    reconcileArtworkQueue,
    writeArtworkRepairQueue,
} from '../src/artwork-reconcile';
import { main } from '../src/main';
import { captureOutput } from './capture';

const fs = createNodeFileSystem();
const SHA = 'a'.repeat(64);

function withRoot<T>(fn: (root: string) => Promise<T>): Promise<T> {
    const root = mkdtempSync(join(tmpdir(), 'kk-artwork-reconcile-'));
    return fn(root).finally(() => rmSync(root, { recursive: true, force: true }));
}

function enrollment(over: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        edition: '20261121',
        workDir: 'work',
        parentRunId: 'parent-1',
        itemId: 'EP1',
        guid: 'EP1',
        url: 'https://feed.example.com/i/ep1/',
        revision: 'rev-1',
        approved: { cover: { sha256: SHA } },
        ...over,
    };
}

describe('artwork repair enrollment queue IO', () => {
    it('reads a missing queue as empty and round-trips an explicit queue atomically', async () => {
        await withRoot(async (root) => {
            const queuePath = join(root, 'queue.json');
            expect(await readArtworkRepairQueue(fs, queuePath)).toEqual({ schemaVersion: 1, records: [] });
            const queue = { schemaVersion: 1 as const, records: [enrollment()] };
            await writeArtworkRepairQueue(fs, queuePath, queue as never);
            expect(await readArtworkRepairQueue(fs, queuePath)).toEqual(queue as never);
        });
    });

    it('fails loud on malformed JSON or a schema-invalid queue', async () => {
        await withRoot(async (root) => {
            const queuePath = join(root, 'queue.json');
            await fs.writeFile(queuePath, '{broken');
            await expect(readArtworkRepairQueue(fs, queuePath)).rejects.toThrow('not valid JSON');
            await fs.writeFile(queuePath, JSON.stringify({ schemaVersion: 1, records: [{ edition: 'x' }] }));
            await expect(readArtworkRepairQueue(fs, queuePath)).rejects.toThrow('malformed');
        });
    });
});

describe('artwork repair state reads', () => {
    it('answers null for missing or malformed repair state and parses valid state', async () => {
        await withRoot(async (root) => {
            expect(await readArtworkRepairState(fs, root)).toBeNull();
            await fs.ensureDir(join(root, '4-publish'));
            const statePath = join(root, ARTWORK_REPAIR_STATE_REL);
            await fs.writeFile(statePath, '{broken');
            expect(await readArtworkRepairState(fs, root)).toBeNull();
            await fs.writeFile(statePath, JSON.stringify({ schemaVersion: 2 }));
            expect(await readArtworkRepairState(fs, root)).toBeNull();
            const valid = {
                schemaVersion: 1 as const,
                edition: '20261121',
                parentRunId: 'parent-1',
                itemId: 'EP1',
                guid: 'EP1',
                url: 'https://feed.example.com/i/ep1/',
                revision: 'rev-1',
                state: 'partial' as const,
                attempt: 1,
                maxAttempts: 4,
                dueAt: null,
                updatedAt: '2026-12-29T00:00:00.000Z',
                uploads: {},
            };
            await fs.writeFile(statePath, JSON.stringify(valid));
            expect(await readArtworkRepairState(fs, root)).toEqual(valid);
        });
    });
});

describe('kk news reconcile-artwork command surface', () => {
    async function runCli(args: string[]): Promise<{ code: number; out: string; err: string }> {
        const captured = captureOutput();
        try {
            const code = await main(['node', 'test', ...args]);
            return { code, out: captured.read(), err: captured.readErr() };
        } finally {
            captured.restore();
        }
    }

    it('prints an empty summary for a missing explicit queue without touching a store', async () => {
        await withRoot(async (root) => {
            const { code, out } = await runCli(['news', 'reconcile-artwork', '--queue', join(root, 'missing.json')]);
            expect(code).toBe(0);
            expect(JSON.parse(out)).toEqual({ queuePath: join(root, 'missing.json'), processed: [] });
        });
    });

    it('rejects an invalid --now and fails loud on a malformed queue', async () => {
        await withRoot(async (root) => {
            const badNow = await runCli([
                'news',
                'reconcile-artwork',
                '--queue',
                join(root, 'missing.json'),
                '--now',
                'not-a-date',
            ]);
            expect(badNow.code).not.toBe(0);
            expect(badNow.err).toContain('--now');

            const queuePath = join(root, 'bad.json');
            await fs.writeFile(queuePath, '{broken');
            const malformed = await runCli(['news', 'reconcile-artwork', '--queue', queuePath]);
            expect(malformed.code).not.toBe(0);
            expect(malformed.err).toContain('not valid JSON');
        });
    });
});

describe('reconcileArtworkQueue — queue-level no-op', () => {
    it('returns no processed entries for an empty queue and duplicate enrollments are deduped', async () => {
        await withRoot(async (root) => {
            const queuePath = join(root, 'queue.json');
            const storePath = join(root, 'store.db');
            const first = await reconcileArtworkQueue({ fs, queuePath, storePath, now: () => 1_000 });
            expect(first).toEqual({ queuePath, processed: [] });

            // Two enrollments for the same item + revision: the first is a skip (no status record),
            // the second is deduplicated within the same pass without touching the provider.
            await writeArtworkRepairQueue(fs, queuePath, {
                schemaVersion: 1,
                records: [enrollment(), enrollment()] as never,
            });
            const second = await reconcileArtworkQueue({ fs, queuePath, storePath, now: () => 1_000 });
            expect(second.processed.map((entry) => entry.status)).toEqual(['skipped', 'skipped']);
            expect(second.processed[0]?.reason).toBe('no-status-record');
            expect(second.processed[1]?.reason).toBe('duplicate-enrollment');
        });
    });
});
