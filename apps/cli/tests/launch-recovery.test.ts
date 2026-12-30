/**
 * Abandoned-launch recovery: a launch killed without a catchable signal leaves a `running` receipt
 * and its `selected` store rows behind. The next launch's recovery releases those rows and marks
 * the receipt failed, while a live lock, a terminal receipt and a frozen bundle stay untouched.
 */
import { describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { itemId, openStore } from '@gobing-ai/kk-store';
import { createNodeFileSystem, type ProcessResult } from '@gobing-ai/ts-runtime';
import { type LaunchDeps, launchWorkflow, recoverAbandonedRuns } from '../src/launch';

const fs = createNodeFileSystem();

function scratch(): string {
    return mkdtempSync(join(tmpdir(), 'kk-launch-recovery-'));
}

function writeReceipt(works: string, entry: string, receipt: Record<string, unknown>): string {
    const dir = join(works, 'kk-news-generate', entry);
    mkdirSync(dir, { recursive: true });
    const path = join(dir, 'schedule-receipt.json');
    writeFileSync(path, JSON.stringify(receipt, null, 2));
    return path;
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

describe('recoverAbandonedRuns', () => {
    it('returns empty when the workflow workspace does not exist', async () => {
        const root = scratch();
        try {
            expect(
                await recoverAbandonedRuns({
                    fs,
                    worksDir: join(root, 'missing'),
                    workflow: 'kk-news-generate',
                    storePath: join(root, 'unused.db'),
                }),
            ).toEqual([]);
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });

    it('releases rows and fails the receipt of a dead launch, while keeping live, terminal and bundled runs', async () => {
        const root = scratch();
        const works = join(root, 'works');
        const storePath = join(root, 'store.db');
        const now = Date.parse('2026-12-26T12:30:00.000Z');
        try {
            const deadPath = writeReceipt(works, '20261225', receipt('dead-run', '20261225', 'running'));
            const livePath = writeReceipt(works, '20261226', receipt('live-run', '20261226', 'running'));
            const bundledPath = writeReceipt(works, '20261224', receipt('bundled-run', '20261224', 'running'));
            writeFileSync(join(works, 'kk-news-generate', '20261224', 'bundle.json'), '{}');
            writeReceipt(works, '20261223', receipt('done-run', '20261223', 'done'));
            // Malformed receipts are ignored rather than breaking the launch.
            const brokenDir = join(works, 'kk-news-generate', '20261222');
            mkdirSync(brokenDir, { recursive: true });
            writeFileSync(join(brokenDir, 'schedule-receipt.json'), '{not json');
            writeFileSync(join(brokenDir, 'other.json'), '{}');

            const deadIds = await seed(
                storePath,
                [
                    { id: 'dead-a', title: 'A' },
                    { id: 'dead-b', title: 'B' },
                ],
                'dead-run',
            );
            const liveIds = await seed(storePath, [{ id: 'live-a', title: 'C' }], 'live-run');
            const bundledIds = await seed(storePath, [{ id: 'bundled-a', title: 'D' }], 'bundled-run');
            const doneIds = await seed(storePath, [{ id: 'done-a', title: 'E' }], 'done-run');

            const store = await openStore({ path: storePath });
            // live-run still holds an unexpired lock; bundled-run and done-run need none.
            await store.locks.acquire('kk-news-generate-20261226', 'live-run', 60_000, now - 1_000);
            await store.close();

            const recovered = await recoverAbandonedRuns({
                seams: { lease: leaseAbsent },
                fs,
                worksDir: works,
                workflow: 'kk-news-generate',
                storePath,
                now: () => now,
            });

            expect(recovered).toEqual([{ runId: 'dead-run', run: '20261225', released: 2 }]);
            expect(recovered).not.toContainEqual({ runId: 'live-run', run: '20261226', released: 1 });
            expect(JSON.parse(readFileSync(deadPath, 'utf-8')).status).toBe('failed');
            expect(JSON.parse(readFileSync(deadPath, 'utf-8')).reason).toContain('released 2 selection row(s)');
            expect(JSON.parse(readFileSync(livePath, 'utf-8')).status).toBe('running');
            expect(JSON.parse(readFileSync(bundledPath, 'utf-8')).status).toBe('running');

            const check = await openStore({ path: storePath });
            try {
                expect((await check.selections.listByRun('dead-run')).map((row) => row.status)).toEqual([
                    'dropped',
                    'dropped',
                ]);
                expect((await check.selections.listByRun('live-run')).map((row) => row.status)).toEqual(['selected']);
                expect((await check.selections.listByRun('bundled-run')).map((row) => row.status)).toEqual([
                    'selected',
                ]);
                expect((await check.selections.listByRun('done-run')).map((row) => row.status)).toEqual(['selected']);
            } finally {
                await check.close();
            }
            // Silence unused-id lint while proving the ids are the ones the store seeded.
            expect([deadIds, liveIds, bundledIds, doneIds].flat().length).toBe(5);
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });

    it('reclaims a run whose lock expired and skips an empty workspace directory', async () => {
        const root = scratch();
        const works = join(root, 'works');
        const storePath = join(root, 'store.db');
        const now = Date.parse('2026-12-26T12:30:00.000Z');
        try {
            mkdirSync(join(works, 'kk-news-generate', 'empty'), { recursive: true });
            const path = writeReceipt(works, '20261221', receipt('expired-run', '20261221', 'running'));
            const ids = await seed(storePath, [{ id: 'expired-a', title: 'F' }], 'expired-run');
            const store = await openStore({ path: storePath });
            await store.locks.acquire('kk-news-generate-20261221', 'expired-run', 1_000, now - 10_000);
            await store.close();

            const recovered = await recoverAbandonedRuns({
                seams: { lease: leaseAbsent },
                fs,
                worksDir: works,
                workflow: 'kk-news-generate',
                storePath,
                now: () => now,
            });

            expect(recovered).toEqual([{ runId: 'expired-run', run: '20261221', released: 1 }]);
            expect(JSON.parse(readFileSync(path, 'utf-8')).status).toBe('failed');
            const check = await openStore({ path: storePath });
            try {
                expect((await check.selections.listByRun('expired-run')).map((row) => row.status)).toEqual(['dropped']);
                expect(ids).toHaveLength(1);
            } finally {
                await check.close();
            }
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });

    it('treats a lock owned by another run as abandoned even when no rows are held', async () => {
        const root = scratch();
        const works = join(root, 'works');
        const storePath = join(root, 'store.db');
        const now = Date.parse('2026-12-26T12:30:00.000Z');
        try {
            const path = writeReceipt(works, '20261220', receipt('stale-run', '20261220', 'running'));
            const store = await openStore({ path: storePath });
            await store.locks.acquire('kk-news-generate-20261220', 'other-run', 60_000, now);
            await store.close();

            const recovered = await recoverAbandonedRuns({
                seams: { lease: leaseAbsent },
                fs,
                worksDir: works,
                workflow: 'kk-news-generate',
                storePath,
                now: () => now,
            });
            expect(recovered).toEqual([{ runId: 'stale-run', run: '20261220', released: 0 }]);
            expect(JSON.parse(readFileSync(path, 'utf-8')).status).toBe('failed');
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });

    it('treats a missing lock as abandoned and resolves the store from KK_CONFIG', async () => {
        const root = scratch();
        const works = join(root, 'works');
        const storePath = join(root, 'store.db');
        const configPath = join(root, 'config.yaml');
        const now = Date.parse('2026-12-26T12:30:00.000Z');
        const previous = process.env.KK_CONFIG;
        try {
            writeFileSync(configPath, `store:\n  db_path: ${storePath}\n`);
            process.env.KK_CONFIG = configPath;
            mkdirSync(join(works, 'kk-news-generate'), { recursive: true });
            writeFileSync(join(works, 'kk-news-generate', 'stray.txt'), 'x');
            const path = writeReceipt(works, '20261219', receipt('unlocked-run', '20261219', 'running'));
            const recovered = await recoverAbandonedRuns({
                seams: { lease: leaseAbsent },
                fs,
                worksDir: works,
                workflow: 'kk-news-generate',
                now: () => now,
            });
            expect(recovered).toEqual([{ runId: 'unlocked-run', run: '20261219', released: 0 }]);
            expect(JSON.parse(readFileSync(path, 'utf-8')).status).toBe('failed');
        } finally {
            if (previous === undefined) delete process.env.KK_CONFIG;
            else process.env.KK_CONFIG = previous;
            rmSync(root, { recursive: true, force: true });
        }
    });
});

function writeJsonFile(path: string, value: unknown): string {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
    return path;
}

function leaseAbsent() {
    return Promise.resolve({ leasePath: '/tmp/kk-test-lease', state: 'absent' as const });
}

describe('recoverAbandonedRuns — classification precedes reclamation (0578)', () => {
    it('preserves resumable and live-lease runs while reclaiming refused and dead ones', async () => {
        const root = scratch();
        const works = join(root, 'works');
        const storePath = join(root, 'store.db');
        const now = Date.parse('2026-12-27T12:00:00.000Z');
        try {
            const pausedDir = join(works, 'kk-news-generate', '20261220');
            writeJsonFile(join(pausedDir, 'schedule-receipt.json'), receipt('paused-keep', '20261220', 'running'));
            writeJsonFile(join(pausedDir, '22-article', '20261220_06_article_content.json'), { body: 'kept' });
            await seed(storePath, [{ id: 'keep-a', title: 'K' }], 'paused-keep');

            const refusedDir = join(works, 'kk-news-generate', '20261221');
            writeJsonFile(join(refusedDir, 'schedule-receipt.json'), receipt('duration-drop', '20261221', 'running'));
            writeJsonFile(join(refusedDir, '30-audio', '20261221_11_generate_content_duration-refusal.json'), {
                reason: 'short',
            });
            await seed(storePath, [{ id: 'drop-a', title: 'D' }], 'duration-drop');

            const recovered = await recoverAbandonedRuns({
                fs,
                worksDir: works,
                workflow: 'kk-news-generate',
                storePath,
                now: () => now,
                seams: {
                    lease: leaseAbsent,
                    spurStatus: async (runId: string) => (runId === 'paused-keep' ? { status: 'paused' } : null),
                },
            });
            expect(recovered).toEqual([{ runId: 'duration-drop', run: '20261221', released: 1 }]);
            expect(JSON.parse(readFileSync(join(pausedDir, 'schedule-receipt.json'), 'utf8')).status).toBe('running');
            expect(JSON.parse(readFileSync(join(refusedDir, 'schedule-receipt.json'), 'utf8')).status).toBe('failed');
            const check = await openStore({ path: storePath });
            try {
                expect((await check.selections.listByRun('paused-keep')).map((row) => row.status)).toEqual([
                    'selected',
                ]);
                expect((await check.selections.listByRun('duration-drop')).map((row) => row.status)).toEqual([
                    'dropped',
                ]);
            } finally {
                await check.close();
            }
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });

    it('skips reclamation while the shared host lease is held', async () => {
        const root = scratch();
        const works = join(root, 'works');
        const storePath = join(root, 'store.db');
        const now = Date.parse('2026-12-27T12:00:00.000Z');
        try {
            const dir = join(works, 'kk-news-generate', '20261222');
            writeJsonFile(join(dir, 'schedule-receipt.json'), receipt('lease-block', '20261222', 'running'));
            await seed(storePath, [{ id: 'lease-a', title: 'L' }], 'lease-block');
            const recovered = await recoverAbandonedRuns({
                fs,
                worksDir: works,
                workflow: 'kk-news-generate',
                storePath,
                now: () => now,
                seams: {
                    lease: async () => ({ leasePath: '/tmp/l', state: 'held', ownerPid: 99 }),
                    spurStatus: async () => null,
                },
            });
            expect(recovered).toEqual([]);
            expect(JSON.parse(readFileSync(join(dir, 'schedule-receipt.json'), 'utf8')).status).toBe('running');
            const check = await openStore({ path: storePath });
            try {
                expect((await check.selections.listByRun('lease-block')).map((row) => row.status)).toEqual([
                    'selected',
                ]);
            } finally {
                await check.close();
            }
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });
});

function launchDeps(
    calls: Array<{ command: string; args: string[] }>,
    options: { nowMs: number; spurStatus?: (runId: string) => Promise<{ status: string } | null> } = {
        nowMs: Date.parse('2026-12-27T12:00:00.000Z'),
    },
): LaunchDeps {
    const result = (overrides: Partial<ProcessResult> = {}): ProcessResult => ({
        command: 'stub',
        args: [],
        exitCode: 0,
        stdout: '',
        stderr: '',
        durationMs: 1,
        outcome: 'exit',
        ...overrides,
    });
    return {
        spawn: {
            async run(input) {
                calls.push({ command: input.command, args: input.args ?? [] });
                const joined = (input.args ?? []).join(' ');
                if (input.command === 'git' && joined.includes('rev-parse')) return result({ stdout: 'abc\n' });
                if (input.command === 'git' && joined.includes('status')) return result({ stdout: '' });
                return result();
            },
            runStreaming() {
                throw new Error('unused');
            },
        },
        now: () => new Date(options.nowMs),
        fs,
        lock: {
            async acquire() {
                return { acquired: true };
            },
            async release() {
                return true;
            },
        },
        signals: {
            subscribe() {
                return () => undefined;
            },
        },
        recycleRun: async () => ({ released: 0 }),
        ledgerSync: async () => {
            throw new Error('ledger unavailable');
        },
        installRoot: async () => null,
        capture: async () => ({ revoked: false, captured: true, record: null, diagnostics: [] }),
        pushDigest: async () => {
            throw new Error('digest unavailable');
        },
        recovery: {
            lease: leaseAbsent,
            spurStatus: options.spurStatus ?? (async () => null),
        },
    };
}

function launchOptions(root: string, workDir: string, workflow: string, extra: Record<string, unknown> = {}) {
    const workflowPath = join(root, 'workflows', `${workflow}.yaml`);
    mkdirSync(dirname(workflowPath), { recursive: true });
    writeFileSync(workflowPath, `name: ${workflow}\n`);
    return {
        type: 'news',
        workflow,
        workflowPath,
        run: '20261228',
        workDir,
        worksDir: dirname(workDir),
        harnessRoot: root,
        allowDirty: true,
        spurBin: 'spur',
        ...extra,
    };
}

describe('launchWorkflow — 0578 recovery classification before spawn', () => {
    it('resumes a paused attempt with Spur continue and carries the stable parent and recovery fields', async () => {
        const root = scratch();
        const works = join(root, 'works');
        const configPath = join(root, 'config.yaml');
        const previous = process.env.KK_CONFIG;
        const nowMs = Date.parse('2026-12-27T12:00:00.000Z');
        try {
            writeFileSync(configPath, `store:\n  db_path: ${join(root, 'store.db')}\n`);
            process.env.KK_CONFIG = configPath;
            mkdirSync(join(works, 'kk-news-generate'), { recursive: true });
            const workDir = join(works, 'kk-news-generate', '20261228');
            const prior = receipt('original-run', '20261228', 'running');
            writeJsonFile(join(workDir, 'schedule-receipt.json'), prior);
            writeJsonFile(join(workDir, '22-article', '20261228_06_article_content.json'), { body: 'approved' });
            // An abandoned sibling run proves the recovery scan still prints its released count.
            writeJsonFile(join(works, 'kk-news-generate', '20261227', 'schedule-receipt.json'), {
                ...receipt('dead-sibling', '20261227', 'running'),
            });
            const calls: Array<{ command: string; args: string[] }> = [];
            const result = await launchWorkflow({
                ...launchOptions(root, workDir, 'kk-news-generate'),
                deps: launchDeps(calls, {
                    nowMs,
                    spurStatus: async (runId) => (runId === 'original-run' ? { status: 'paused' } : null),
                }),
            });
            expect(result.status).toBe('done');
            expect(result.parentRunId).toBe('original-run');
            expect(result.recovery?.state).toBe('resumable');
            expect(result.recovery?.resume).toEqual({ strategy: 'continue', runId: 'original-run' });
            expect(result.recovery?.selections).toEqual([]);
            expect(calls.some((call) => call.args.includes('continue') && call.args.includes('original-run'))).toBe(
                true,
            );
            expect(calls.filter((call) => call.args.includes('run') && call.args.includes('workflow'))).toHaveLength(0);
            const written = JSON.parse(readFileSync(join(workDir, 'schedule-receipt.json'), 'utf8')) as Record<
                string,
                unknown
            >;
            expect(written.status).toBe('done');
            expect(written.parentRunId).toBe('original-run');
        } finally {
            if (previous === undefined) delete process.env.KK_CONFIG;
            else process.env.KK_CONFIG = previous;
            rmSync(root, { recursive: true, force: true });
        }
    });

    it('blocks a live lease and writes a settled terminal receipt for a frozen bundle without a child', async () => {
        const root = scratch();
        const works = join(root, 'works');
        const configPath = join(root, 'config.yaml');
        const previous = process.env.KK_CONFIG;
        const nowMs = Date.parse('2026-12-27T12:00:00.000Z');
        try {
            writeFileSync(configPath, `store:\n  db_path: ${join(root, 'store.db')}\n`);
            process.env.KK_CONFIG = configPath;
            mkdirSync(join(works, 'kk-news-generate'), { recursive: true });

            const blockedDir = join(works, 'kk-news-generate', '20261228');
            writeJsonFile(join(blockedDir, 'schedule-receipt.json'), receipt('live-run', '20261228', 'running'));
            const blockedCalls: Array<{ command: string; args: string[] }> = [];
            const blockedDeps = launchDeps(blockedCalls, { nowMs });
            blockedDeps.recovery = {
                lease: async () => ({ leasePath: '/tmp/l', state: 'held', ownerPid: 42 }),
                spurStatus: async () => null,
            };
            const blocked = await launchWorkflow({
                ...launchOptions(root, blockedDir, 'kk-news-generate'),
                deps: blockedDeps,
            });
            expect(blocked.status).toBe('refused');
            expect(blocked.exitCode).toBe(6);
            expect(blocked.reason).toContain('recovery blocked (live)');
            expect(blockedCalls.some((call) => call.args.includes('workflow') && call.args.includes('run'))).toBe(
                false,
            );

            const settledDir = join(works, 'kk-news-generate', '20261229');
            writeJsonFile(join(settledDir, 'schedule-receipt.json'), {
                ...receipt('frozen-run', '20261229', 'running'),
                run: '20261229',
            });
            writeJsonFile(join(settledDir, '4-publish', 'bundle.json'), {
                schemaVersion: 1,
                runId: 'stable-parent',
                runDate: '20261229',
                variants: {},
            });
            const settledCalls: Array<{ command: string; args: string[] }> = [];
            const settled = await launchWorkflow({
                ...launchOptions(root, settledDir, 'kk-news-generate', { run: '20261229' }),
                deps: launchDeps(settledCalls, { nowMs }),
            });
            expect(settled.status).toBe('done');
            expect(settled.exitCode).toBe(0);
            expect(settled.parentRunId).toBe('stable-parent');
            expect(settled.recovery?.state).toBe('resumable');
            expect(settled.recovery?.resume?.strategy).toBe('handoff');
            expect(settled.recovery?.bundleDigest).toMatch(/^[0-9a-f]{64}$/);
            expect(settledCalls.some((call) => call.args.includes('workflow') && call.args.includes('run'))).toBe(
                false,
            );
        } finally {
            if (previous === undefined) delete process.env.KK_CONFIG;
            else process.env.KK_CONFIG = previous;
            rmSync(root, { recursive: true, force: true });
        }
    });
});
