import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    acquireLocalGenerationLease,
    defaultLocalGenerationLeasePath,
    inspectLocalGenerationLease,
    LOCAL_GENERATION_LEASE_PATH_ENV,
    LOCAL_GENERATION_LEASE_REASONS,
    LOCAL_GENERATION_LEASE_WAIT_ENV,
    LocalGenerationLeaseError,
    localGenerationLeasePath,
    readBootId,
    readProcessStart,
    withLocalGenerationLease,
} from '../src/index';

const dirs: string[] = [];

function fixtureDir(): string {
    const dir = mkdtempSync(join(tmpdir(), 'kk-local-lease-'));
    dirs.push(dir);
    return dir;
}

afterEach(() => {
    while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true });
});

async function currentIdentity() {
    const bootId = await readBootId();
    const start = await readProcessStart(process.pid);
    if (start === null) throw new Error('test process start identity unavailable');
    return { bootId, start };
}

function writeLease(path: string, record: Record<string, unknown>): void {
    writeFileSync(path, JSON.stringify(record), { mode: 0o600 });
}

async function deadOwnerRecord(overrides: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    const { bootId } = await currentIdentity();
    const now = new Date().toISOString();
    return {
        schemaVersion: 1,
        token: `dead-${Math.random().toString(16).slice(2)}`,
        label: 'fixture',
        hostname: 'host',
        pid: 999_998,
        start: 'gone-start',
        bootId,
        createdAt: now,
        heartbeatAt: now,
        group: { bootId, pgid: 999_999, start: 'gone-group' },
        ...overrides,
    };
}

function startSleeper(seconds = '30'): { pid: number; stop(): Promise<void> } {
    const child = Bun.spawn(['sleep', seconds], { detached: true, stdio: ['ignore', 'ignore', 'ignore'] });
    return {
        pid: child.pid,
        async stop() {
            try {
                process.kill(-child.pid, 'SIGKILL');
            } catch {
                // already gone
            }
            await child.exited;
        },
    };
}

async function waitGroupGone(pgid: number, timeoutMs = 5000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        try {
            process.kill(-pgid, 0);
        } catch {
            return;
        }
        await Bun.sleep(20);
    }
    throw new Error(`group ${pgid} still alive`);
}

describe('lease path and host identity probes', () => {
    test('default path is under the OS cache root and independent of env/cwd/tmpdir', () => {
        const darwin = defaultLocalGenerationLeasePath(
            { XDG_CACHE_HOME: '/tmp/ignored', TMPDIR: '/tmp/elsewhere' },
            'darwin',
        );
        expect(darwin).toBe(join(homedir(), 'Library', 'Caches', 'kk', 'local-generation.lease'));
        expect(defaultLocalGenerationLeasePath({ XDG_CACHE_HOME: '  /var/cache/x  ' }, 'linux')).toBe(
            join('/var/cache/x', 'kk', 'local-generation.lease'),
        );
        expect(defaultLocalGenerationLeasePath({}, 'linux')).toBe(
            join(homedir(), '.cache', 'kk', 'local-generation.lease'),
        );
        expect(localGenerationLeasePath({ leasePath: '/tmp/explicit/lease' })).toBe('/tmp/explicit/lease');
        expect(
            localGenerationLeasePath({
                env: { [LOCAL_GENERATION_LEASE_PATH_ENV]: '/tmp/env/lease' },
                leasePath: '  ',
            }),
        ).toBe('/tmp/env/lease');
        expect(localGenerationLeasePath({ env: { [LOCAL_GENERATION_LEASE_PATH_ENV]: '   ' }, leasePath: '' })).toBe(
            defaultLocalGenerationLeasePath(),
        );
        const savedNodeEnv = process.env.NODE_ENV;
        process.env.NODE_ENV = 'production';
        try {
            expect(
                localGenerationLeasePath({ env: { [LOCAL_GENERATION_LEASE_PATH_ENV]: '/tmp/ignored-in-prod' } }),
            ).toBe(defaultLocalGenerationLeasePath({}));
        } finally {
            process.env.NODE_ENV = savedNodeEnv;
        }
    });

    test('boot and process start probes read both platform identities', async () => {
        await expect(readBootId({ platform: 'linux', readFileText: async () => ' boot-1\n' })).resolves.toBe('boot-1');
        await expect(readBootId({ platform: 'linux', readFileText: async () => '   ' })).resolves.toContain(':');
        await expect(
            readBootId({
                platform: 'linux',
                readFileText: async () => {
                    throw new Error('no proc');
                },
            }),
        ).resolves.toContain(':');
        await expect(
            readBootId({ platform: 'darwin', run: async () => '{ sec = 1, usec = 2 } Mon Jan 1 00:00:00 2026' }),
        ).resolves.toBe('{ sec = 1, usec = 2 } Mon Jan 1 00:00:00 2026');
        await expect(readBootId({ platform: 'darwin', run: async () => '   ' })).resolves.toContain(':');
        await expect(
            readBootId({
                platform: 'darwin',
                run: async () => {
                    throw new Error('no sysctl');
                },
            }),
        ).resolves.toContain(':');

        const rest = ['S', ...Array(18).fill('0'), '424242', '0', '0'];
        await expect(
            readProcessStart(123, {
                platform: 'linux',
                readFileText: async () => `123 (comm (weird)) ${rest.join(' ')}\n`,
            }),
        ).resolves.toBe('424242');
        await expect(
            readProcessStart(123, { platform: 'linux', readFileText: async () => 'no-parens' }),
        ).resolves.toBeNull();
        await expect(
            readProcessStart(123, {
                platform: 'linux',
                readFileText: async () => '123 (short) S 1 2',
            }),
        ).resolves.toBeNull();
        await expect(
            readProcessStart(123, {
                platform: 'linux',
                readFileText: async () => {
                    throw new Error('no proc');
                },
            }),
        ).resolves.toBeNull();
        await expect(
            readProcessStart(123, {
                platform: 'darwin',
                run: async () => '  Mon   Jan 1   00:00:00  2026 ',
            }),
        ).resolves.toBe('Mon Jan 1 00:00:00 2026');
        await expect(readProcessStart(123, { platform: 'darwin', run: async () => '' })).resolves.toBeNull();
        // Exercise the default host probes on both platform branches.
        const linuxDefault = await readProcessStart(process.pid, { platform: 'linux' });
        const darwinDefault = await readProcessStart(process.pid, { platform: 'darwin' });
        expect(linuxDefault === null || linuxDefault !== '').toBe(true);
        expect(darwinDefault === null || darwinDefault !== '').toBe(true);

        await expect(
            readProcessStart(123, {
                platform: 'darwin',
                run: async () => {
                    throw new Error('no ps');
                },
            }),
        ).resolves.toBeNull();
    });
});

describe('local generation lease acquisition and release', () => {
    test('withLocalGenerationLease grants an owner-only record, heartbeats and releases', async () => {
        const dir = fixtureDir();
        const leasePath = join(dir, 'nested', 'cache', 'lease.json');
        expect((await inspectLocalGenerationLease({ leasePath })).state).toBe('absent');

        const result = await withLocalGenerationLease(
            {
                leasePath,
                label: 'test-label',
                pollMs: 5,
                heartbeatMs: 15,
                env: { [LOCAL_GENERATION_LEASE_WAIT_ENV]: 'soon' },
            },
            async (grant) => {
                const status = await inspectLocalGenerationLease({ leasePath });
                expect(status).toMatchObject({
                    state: 'held',
                    ownerPid: process.pid,
                    ownerLabel: 'test-label',
                });
                const firstHeartbeat = status.heartbeatAt;
                expect(firstHeartbeat).toBeDefined();
                const mode = statSync(leasePath).mode & 0o777;
                expect(mode).toBe(0o600);
                expect(statSync(join(dir, 'nested', 'cache')).mode & 0o777).toBe(0o700);
                for (let i = 0; i < 40; i++) {
                    await Bun.sleep(10);
                    const next = await inspectLocalGenerationLease({ leasePath });
                    if (next.heartbeatAt !== firstHeartbeat) break;
                }
                expect((await inspectLocalGenerationLease({ leasePath })).heartbeatAt).not.toBe(firstHeartbeat);
                expect(grant.token).not.toBe('');
                return 'leased';
            },
        );
        expect(result).toBe('leased');
        expect((await inspectLocalGenerationLease({ leasePath })).state).toBe('absent');
    });

    test('work failure still releases the lease', async () => {
        const dir = fixtureDir();
        const leasePath = join(dir, 'lease');
        await expect(
            withLocalGenerationLease({ leasePath, pollMs: 5 }, async () => {
                throw new Error('render exploded');
            }),
        ).rejects.toThrow('render exploded');
        expect((await inspectLocalGenerationLease({ leasePath })).state).toBe('absent');
    });

    test('a live owner blocks with a structured contention reason and is not stolen', async () => {
        const dir = fixtureDir();
        const leasePath = join(dir, 'lease');
        const grant = await acquireLocalGenerationLease({ leasePath, label: 'owner', heartbeatMs: 1000 });
        try {
            const failure = await acquireLocalGenerationLease({
                leasePath,
                env: { [LOCAL_GENERATION_LEASE_WAIT_ENV]: '30' },
                pollMs: 5,
            }).catch((error: unknown) => error);
            expect(failure).toBeInstanceOf(LocalGenerationLeaseError);
            const error = failure as LocalGenerationLeaseError;
            expect(error.reason).toBe('contention');
            expect(error.code).toBe(LOCAL_GENERATION_LEASE_REASONS.contention);
            expect(error.ownerPid).toBe(process.pid);
            expect(error.waitedMs).toBe(30);
            expect(error.message).toContain('local-generation-contention');
            expect(error.message).toContain('timed out');
            // The live owner still holds the same token.
            const record = JSON.parse(readFileSync(leasePath, 'utf8')) as { token: string };
            expect(record.token).toBe(grant.token);
        } finally {
            await grant.release();
        }
    });

    test('attachGroup records the group identity and release refuses while it is alive', async () => {
        const dir = fixtureDir();
        const leasePath = join(dir, 'lease');
        const grant = await acquireLocalGenerationLease({ leasePath, heartbeatMs: 1000 });
        const sleeper = startSleeper();
        try {
            await expect(grant.attachGroup(0)).rejects.toThrow('invalid pgid');
            await expect(grant.attachGroup(999_997)).rejects.toThrow('cannot observe process group leader');
            await grant.attachGroup(sleeper.pid);
            expect((await inspectLocalGenerationLease({ leasePath })).groupPgid).toBe(sleeper.pid);
            const [first, second] = await Promise.all([
                grant.release().catch((error: unknown) => error),
                grant.release().catch((error: unknown) => error),
            ]);
            expect(first).toBeInstanceOf(LocalGenerationLeaseError);
            expect(second).toBe(first);
            expect((first as LocalGenerationLeaseError).reason).toBe('group-active');
            expect((first as LocalGenerationLeaseError).code).toBe(LOCAL_GENERATION_LEASE_REASONS['group-active']);
            expect(statSync(leasePath).mode & 0o777).toBe(0o600);
            await sleeper.stop();
            await waitGroupGone(sleeper.pid);
            await grant.release();
            expect((await inspectLocalGenerationLease({ leasePath })).state).toBe('absent');
            await grant.release(); // idempotent after success
        } finally {
            await sleeper.stop();
        }
    });

    test('release refuses a lease no longer owned by this invocation', async () => {
        const dir = fixtureDir();
        const leasePath = join(dir, 'lease');
        const missingGrant = await acquireLocalGenerationLease({ leasePath });
        unlinkSync(leasePath);
        const missingError = await missingGrant.release().catch((error: unknown) => error);
        expect(missingError).toBeInstanceOf(LocalGenerationLeaseError);
        expect((missingError as LocalGenerationLeaseError).reason).toBe('unknown-ownership');

        const overwrittenGrant = await acquireLocalGenerationLease({ leasePath });
        writeLease(leasePath, await deadOwnerRecord({ token: 'other-owner' }));
        const overwrittenError = await overwrittenGrant.release().catch((error: unknown) => error);
        expect(overwrittenError).toBeInstanceOf(LocalGenerationLeaseError);
        expect((overwrittenError as LocalGenerationLeaseError).reason).toBe('unknown-ownership');
    });

    test('withLocalGenerationLease surfaces release failure and preserves the work failure', async () => {
        const dir = fixtureDir();
        const leasePath = join(dir, 'lease');
        const sleeper = startSleeper();
        try {
            const releaseFailure = await withLocalGenerationLease({ leasePath, heartbeatMs: 1000 }, async (grant) => {
                await grant.attachGroup(sleeper.pid);
                return 'ok';
            }).catch((error: unknown) => error);
            expect(releaseFailure).toBeInstanceOf(LocalGenerationLeaseError);
            expect((releaseFailure as LocalGenerationLeaseError).reason).toBe('group-active');
        } finally {
            await sleeper.stop();
            await waitGroupGone(sleeper.pid);
        }
        unlinkSync(leasePath);

        const sleeper2 = startSleeper();
        try {
            await expect(
                withLocalGenerationLease({ leasePath, heartbeatMs: 1000 }, async (grant) => {
                    await grant.attachGroup(sleeper2.pid);
                    throw new Error('work failed first');
                }),
            ).rejects.toThrow('work failed first');
        } finally {
            await sleeper2.stop();
            await waitGroupGone(sleeper2.pid);
        }
    });

    test('invalid record and missing group identity fail closed', async () => {
        const dir = fixtureDir();
        const leasePath = join(dir, 'lease');

        writeFileSync(leasePath, '{ not json');
        const corrupt = await acquireLocalGenerationLease({ leasePath, waitMs: 50, pollMs: 5 }).catch(
            (error: unknown) => error,
        );
        expect(corrupt).toBeInstanceOf(LocalGenerationLeaseError);
        expect((corrupt as LocalGenerationLeaseError).reason).toBe('unknown-ownership');
        expect((await inspectLocalGenerationLease({ leasePath })).state).toBe('unknown');

        writeLease(
            leasePath,
            await deadOwnerRecord({
                group: null,
            }),
        );
        const noGroup = await acquireLocalGenerationLease({ leasePath, waitMs: 50, pollMs: 5 }).catch(
            (error: unknown) => error,
        );
        expect(noGroup).toBeInstanceOf(LocalGenerationLeaseError);
        expect((noGroup as LocalGenerationLeaseError).reason).toBe('unknown-ownership');
        expect((noGroup as LocalGenerationLeaseError).message).toContain('recorded no process group');
        expect((await inspectLocalGenerationLease({ leasePath })).state).toBe('unknown');

        writeLease(leasePath, await deadOwnerRecord({ group: 'not-an-object' }));
        const badGroup = await acquireLocalGenerationLease({ leasePath, waitMs: 50, pollMs: 5 }).catch(
            (error: unknown) => error,
        );
        expect(badGroup).toBeInstanceOf(LocalGenerationLeaseError);
        expect((badGroup as LocalGenerationLeaseError).reason).toBe('unknown-ownership');
    });
});

describe('dead ownership, PID reuse and bounded waits', () => {
    test('dead owner with a proven-gone group is reclaimed', async () => {
        const dir = fixtureDir();
        const leasePath = join(dir, 'lease');
        const dead = await deadOwnerRecord();
        writeLease(leasePath, dead);
        expect(await inspectLocalGenerationLease({ leasePath })).toMatchObject({
            state: 'dead',
            groupActive: false,
        });
        const grant = await acquireLocalGenerationLease({ leasePath, waitMs: 500, pollMs: 5 });
        expect(grant.token).not.toBe(dead.token);
        expect((await inspectLocalGenerationLease({ leasePath })).state).toBe('held');
        await grant.release();
        expect((await inspectLocalGenerationLease({ leasePath })).state).toBe('absent');
    });

    test('a dead owner with a live group times out with a timeout reason, then recovers after group exit', async () => {
        const dir = fixtureDir();
        const leasePath = join(dir, 'lease');
        const sleeper = startSleeper();
        try {
            const start = await readProcessStart(sleeper.pid);
            expect(start).not.toBeNull();
            writeLease(
                leasePath,
                await deadOwnerRecord({
                    group: { bootId: (await currentIdentity()).bootId, pgid: sleeper.pid, start: start as string },
                }),
            );
            expect(await inspectLocalGenerationLease({ leasePath })).toMatchObject({
                state: 'dead',
                groupActive: true,
                reason: LOCAL_GENERATION_LEASE_REASONS.timeout,
            });
            const failure = await acquireLocalGenerationLease({ leasePath, waitMs: 60, pollMs: 5 }).catch(
                (error: unknown) => error,
            );
            expect(failure).toBeInstanceOf(LocalGenerationLeaseError);
            const error = failure as LocalGenerationLeaseError;
            expect(error.reason).toBe('timeout');
            expect(error.code).toBe(LOCAL_GENERATION_LEASE_REASONS.timeout);
            expect(error.ownerPid).toBe(999_998);
            expect(error.message).toContain('still alive');
            // The live group was never killed by the stale owner pid.
            expect(() => process.kill(sleeper.pid, 0)).not.toThrow();

            await sleeper.stop();
            await waitGroupGone(sleeper.pid);
            const grant = await acquireLocalGenerationLease({ leasePath, waitMs: 500, pollMs: 5 });
            await grant.release();
        } finally {
            await sleeper.stop();
        }
    });

    test('PID reuse is resolved by boot and start identity, including an EPERM group probe', async () => {
        const dir = fixtureDir();
        const leasePath = join(dir, 'lease');
        const sleeper = startSleeper();
        const originalKill = process.kill;
        try {
            // Same PID as a live process but a different start identity: the recorded owner is dead.
            writeLease(
                leasePath,
                await deadOwnerRecord({
                    pid: sleeper.pid,
                    start: 'reused-owner-start',
                    group: {
                        bootId: (await currentIdentity()).bootId,
                        pgid: sleeper.pid,
                        start: 'reused-group-start',
                    },
                }),
            );
            process.kill = ((pid: number, signal?: string | number) => {
                if (pid === -sleeper.pid && signal === 0) {
                    throw Object.assign(new Error('busy'), { code: 'EPERM' });
                }
                return originalKill.call(process, pid, signal);
            }) as typeof process.kill;
            const grant = await acquireLocalGenerationLease({ leasePath, waitMs: 300, pollMs: 5 });
            // The live process whose PID was reused is untouched.
            expect(() => originalKill.call(process, sleeper.pid, 0)).not.toThrow();
            await grant.release();
        } finally {
            process.kill = originalKill;
            await sleeper.stop();
            await waitGroupGone(sleeper.pid);
        }
    });

    test('claim records serialize reclaim and fail closed when unreadable', async () => {
        const dir = fixtureDir();
        const leasePath = join(dir, 'lease');
        const claimPath = `${leasePath}.claim`;

        writeLease(leasePath, await deadOwnerRecord());
        writeFileSync(
            claimPath,
            JSON.stringify({
                schemaVersion: 1,
                token: 'live-claim',
                hostname: 'host',
                pid: process.pid,
                start: (await currentIdentity()).start,
                bootId: (await currentIdentity()).bootId,
            }),
            { mode: 0o600 },
        );
        const liveClaim = await acquireLocalGenerationLease({ leasePath, waitMs: 60, pollMs: 5 }).catch(
            (error: unknown) => error,
        );
        expect(liveClaim).toBeInstanceOf(LocalGenerationLeaseError);
        expect((liveClaim as LocalGenerationLeaseError).reason).toBe('contention');
        expect((liveClaim as LocalGenerationLeaseError).message).toContain('remained contested');
        unlinkSync(claimPath);
        const reclaimed = await acquireLocalGenerationLease({ leasePath, waitMs: 300, pollMs: 5 });
        await reclaimed.release();

        writeLease(leasePath, await deadOwnerRecord());
        writeFileSync(claimPath, '{ bad claim', { mode: 0o600 });
        const invalidClaim = await acquireLocalGenerationLease({ leasePath, waitMs: 60, pollMs: 5 }).catch(
            (error: unknown) => error,
        );
        expect(invalidClaim).toBeInstanceOf(LocalGenerationLeaseError);
        expect((invalidClaim as LocalGenerationLeaseError).reason).toBe('unknown-ownership');
        expect((invalidClaim as LocalGenerationLeaseError).message).toContain('claim record is unreadable');
        unlinkSync(claimPath);

        writeLease(
            leasePath,
            await deadOwnerRecord({ group: { bootId: (await currentIdentity()).bootId, pgid: 999_999, start: 'x' } }),
        );
        writeFileSync(
            claimPath,
            JSON.stringify({
                schemaVersion: 1,
                token: 'dead-claim',
                hostname: 'host',
                pid: 999_996,
                start: 'gone',
                bootId: (await currentIdentity()).bootId,
            }),
            { mode: 0o600 },
        );
        const afterDeadClaim = await acquireLocalGenerationLease({ leasePath, waitMs: 300, pollMs: 5 });
        await afterDeadClaim.release();
    });
});
