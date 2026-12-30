import { afterAll, describe, expect, it } from 'bun:test';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '@gobing-ai/kk-store';
import { createNodeFileSystem, type PipeProcess } from '@gobing-ai/ts-runtime';
import { resolveJobWorkspace, submitJob } from '../src/job';
import { outputIsFresh, SUPERVISOR_NOT_OWNER, superviseJob } from '../src/job-supervisor';
import { LOCAL_SLOT } from '../src/local-slot';

/** 0464 R3 — supervisor ownership refusal and the fresh-output rule. */

const dirs: string[] = [];
function tempDir(): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-job-sup-')));
    dirs.push(dir);
    return dir;
}
afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe('supervisor ownership and output freshness', () => {
    async function seed(works: string, key: string) {
        const fs = createNodeFileSystem();
        const request = join(works, 'request.json');
        await fs.writeFile(request, '{"topic":"t"}');
        const output = join(works, 'content.json');
        const { jobId } = await submitJob({
            kind: 'video-gen',
            requestPath: request,
            outputPath: output,
            worksDir: works,
            key,
            deps: { spawnSupervisor: () => 4321 },
        });
        return { jobId, output };
    }

    it('refuses a supervisor whose token does not own the job', async () => {
        const works = tempDir();
        const { jobId } = await seed(works, 'k-token');
        const code = await superviseJob({ kind: 'video-gen', jobId, worksDir: works, token: 'wrong-token' });
        expect(code).toBe(SUPERVISOR_NOT_OWNER);

        // Nothing was started: the row is still pending with the submitter's pid.
        const store = await openStore({ path: resolveJobWorkspace(works, 'video-gen').storePath });
        try {
            const row = await store.externalJobs.findByJobId(jobId);
            expect(row?.state).toBe('pending');
            expect(row?.supervisorPid).toBe(4321);
        } finally {
            await store.close();
        }
    });

    it('accepts only a fresh, parseable output as evidence of success', async () => {
        const works = tempDir();
        const { jobId, output } = await seed(works, 'k-fresh');
        const fs = createNodeFileSystem();
        const store = await openStore({ path: resolveJobWorkspace(works, 'video-gen').storePath });
        try {
            const row = await store.externalJobs.findByJobId(jobId);
            if (row === undefined) throw new Error('seeded job missing');

            // Missing output.
            expect(await outputIsFresh(fs, row)).toBe(false);
            // Present but unparseable.
            await fs.writeFile(output, 'not json');
            expect(await outputIsFresh(fs, row)).toBe(false);
            // Present and parseable but EMPTY.
            await fs.writeFile(output, '{}');
            expect(await outputIsFresh(fs, row)).toBe(false);
            // Present, parseable and non-empty.
            await fs.writeFile(output, '{"body":"ok"}');
            expect(await outputIsFresh(fs, row)).toBe(true);
            // Present, parseable, but written BEFORE the job started: the stale-render case.
            const stale = { ...row, startedAt: Date.now() + 60_000 };
            expect(await outputIsFresh(fs, stale)).toBe(false);
        } finally {
            await store.close();
        }
    });
});

describe('supervisor local-model slot branches (0588)', () => {
    const fixedNoon = new Date(2026, 5, 15, 12, 0, 0, 0).getTime();
    const fakeExec = (outputPath: string, delayMs = 0) => {
        const fake: PipeProcess = {
            pid: 6001,
            stdout: null,
            stderr: null,
            exited: (async () => {
                if (delayMs > 0) await Bun.sleep(delayMs);
                writeFileSync(outputPath, JSON.stringify({ title: 'done', format: 'markdown', body: 'ok' }));
                return 0;
            })(),
            writeStdin: () => undefined,
            endStdin: () => undefined,
            kill: () => undefined,
        };
        return {
            run: async () => ({ exitCode: 0, stdout: '', stderr: '' }),
            runStreaming: () => fake,
        } as never;
    };

    async function seedLocal(works: string, configFile: string, key: string) {
        writeFileSync(configFile, `works_dir: ${works}\n`);
        writeFileSync(join(works, 'req.json'), JSON.stringify([{ id: 'd', body: 'hello' }]));
        const outputPath = join(works, `${key}-out.json`);
        const { jobId } = await submitJob({
            kind: 'voice',
            engine: 'omnivoice',
            requestPath: join(works, 'req.json'),
            outputPath,
            worksDir: works,
            key,
            deps: { spawnSupervisor: () => process.pid },
        });
        const store = await openStore({ path: resolveJobWorkspace(works, 'voice').storePath });
        const row = await store.externalJobs.findByJobId(jobId);
        await store.close();
        if (row === undefined) throw new Error('row missing');
        return { jobId, outputPath, token: row.supervisorToken, row };
    }

    it('cleans up an expired dead holder, acquires the slot, sets the deadline and releases on success', async () => {
        const works = tempDir();
        const configFile = join(works, 'config.yaml');
        const previous = process.env.KK_CONFIG;
        process.env.KK_CONFIG = configFile;
        try {
            writeFileSync(configFile, `works_dir: ${works}\n`);
            const store = await openStore({ path: join(works, 'kk.db') });
            await store.externalJobs.elect({
                key: 'dead',
                jobId: 'voice-dead',
                kind: 'voice',
                requestPath: join(works, 'dead.json'),
                requestHash: 'sha256:dead',
                outputPath: join(works, 'dead-out.json'),
                worksRoot: works,
                supervisorToken: 'dead-tok',
                deadlineAt: fixedNoon,
                now: fixedNoon,
            });
            await store.locks.acquire(LOCAL_SLOT, 'voice-dead', 1000, fixedNoon - 5000);
            await store.close();
            const { jobId, outputPath, token } = await seedLocal(works, configFile, 'slot-ok');
            const code = await superviseJob({
                kind: 'voice',
                jobId,
                worksDir: works,
                token,
                deps: {
                    now: () => fixedNoon,
                    sleep: async () => undefined,
                    heartbeatMs: 500_000,
                    processExecutor: fakeExec(outputPath),
                },
            });
            expect(code).toBe(0);
            const check = await openStore({ path: join(works, 'kk.db') });
            expect((await check.externalJobs.findByJobId(jobId))?.state).toBe('succeeded');
            expect((await check.externalJobs.findByJobId('voice-dead'))?.state).toBe('failed');
            expect(await check.locks.current(LOCAL_SLOT)).toBeUndefined();
            await check.close();
        } finally {
            if (previous === undefined) delete process.env.KK_CONFIG;
            else process.env.KK_CONFIG = previous;
        }
    }, 30_000);

    // R5: an expired claim is not enough; the holder must be settled before the slot is taken.
    it.each(['cleanup incomplete', 'supervisor alive'])(
        'keeps waiting on an expired holder: %s',
        async (reason) => {
            const works = tempDir();
            const configFile = join(works, 'config.yaml');
            const previous = process.env.KK_CONFIG;
            process.env.KK_CONFIG = configFile;
            try {
                const { jobId, outputPath, token } = await seedLocal(works, configFile, 'slot-r5');
                const store = await openStore({ path: join(works, 'kk.db') });
                await store.externalJobs.elect({
                    key: 'holder',
                    jobId: 'voice-holder',
                    kind: 'voice',
                    requestPath: join(works, 'holder.json'),
                    requestHash: 'sha256:holder',
                    outputPath: join(works, 'holder-out.json'),
                    worksRoot: works,
                    supervisorToken: 'holder-tok',
                    deadlineAt: fixedNoon,
                    now: fixedNoon,
                });
                let ps = '';
                if (reason === 'supervisor alive') {
                    await store.externalJobs.claimSupervisor('voice-holder', process.pid, fixedNoon);
                    ps = 'kk job __supervise voice voice-holder --token holder-tok';
                } else {
                    await store.externalJobs.claimCleanup('voice-holder', 'another-cleaner', 600_000, fixedNoon);
                }
                await store.locks.acquire(LOCAL_SLOT, 'voice-holder', 1000, fixedNoon - 5000);
                let sleeps = 0;
                await superviseJob({
                    kind: 'voice',
                    jobId,
                    worksDir: works,
                    token,
                    deps: {
                        now: () => fixedNoon,
                        sleep: async () => {
                            sleeps += 1;
                            if (sleeps >= 2) await store.externalJobs.requestCancel(jobId, fixedNoon);
                        },
                        heartbeatMs: 500_000,
                        processExecutor: {
                            ...(fakeExec(outputPath) as object),
                            run: async () => ({ exitCode: 0, stdout: ps, stderr: '' }),
                        } as never,
                    },
                });
                expect(sleeps).toBeGreaterThanOrEqual(2);
                expect((await store.externalJobs.findByJobId('voice-holder'))?.state).toBe('pending');
                expect((await store.locks.current(LOCAL_SLOT))?.ownerRun).toBe('voice-holder');
                expect((await store.externalJobs.findByJobId(jobId))?.state).toBe('failed');
                await store.close();
            } finally {
                if (previous === undefined) delete process.env.KK_CONFIG;
                else process.env.KK_CONFIG = previous;
            }
        },
        30_000,
    );

    it('waits while the daily run holds the slot and settles cancelled while waiting', async () => {
        const works = tempDir();
        const configFile = join(works, 'config.yaml');
        const previous = process.env.KK_CONFIG;
        process.env.KK_CONFIG = configFile;
        try {
            const { jobId, outputPath, token } = await seedLocal(works, configFile, 'slot-wait');
            const store = await openStore({ path: join(works, 'kk.db') });
            await store.locks.acquire(LOCAL_SLOT, 'daily:other', 60_000, fixedNoon);
            let sleeps = 0;
            const code = await superviseJob({
                kind: 'voice',
                jobId,
                worksDir: works,
                token,
                deps: {
                    now: () => fixedNoon,
                    sleep: async () => {
                        sleeps += 1;
                        if (sleeps >= 2) await store.externalJobs.requestCancel(jobId, fixedNoon);
                    },
                    heartbeatMs: 500_000,
                    processExecutor: fakeExec(outputPath),
                },
            });
            expect(code).toBe(0);
            expect(sleeps).toBeGreaterThanOrEqual(2);
            expect((await store.externalJobs.findByJobId(jobId))?.state).toBe('failed');
            await store.locks.release(LOCAL_SLOT, 'daily:other');
            await store.close();
        } finally {
            if (previous === undefined) delete process.env.KK_CONFIG;
            else process.env.KK_CONFIG = previous;
        }
    }, 30_000);

    it("takes the slot when only the image plugin's config env selects h3-local", async () => {
        const works = tempDir();
        const configFile = join(works, 'config.yaml');
        const previous = process.env.KK_CONFIG;
        process.env.KK_CONFIG = configFile;
        try {
            writeFileSync(
                configFile,
                `works_dir: ${works}\nplugins:\n  generations:\n    image-gen:\n      env: { IMAGE_GEN_PROVIDER: h3-local }\n`,
            );
            writeFileSync(join(works, 'req.json'), JSON.stringify([{ id: 'd', body: 'hello' }]));
            const outputPath = join(works, 'image-out.json');
            const { jobId } = await submitJob({
                kind: 'image',
                // Only desk has no default provider, so image-gen's env decides.
                route: 'desk',
                requestPath: join(works, 'req.json'),
                outputPath,
                worksDir: works,
                key: 'slot-image-env',
                deps: { spawnSupervisor: () => process.pid },
            });
            const store = await openStore({ path: join(works, 'kk.db') });
            const token = (await store.externalJobs.findByJobId(jobId))?.supervisorToken ?? '';
            await store.locks.acquire(LOCAL_SLOT, 'daily:other', 60_000, fixedNoon);
            let sleeps = 0;
            await superviseJob({
                kind: 'image',
                jobId,
                worksDir: works,
                token,
                deps: {
                    now: () => fixedNoon,
                    sleep: async () => {
                        sleeps += 1;
                        if (sleeps >= 2) await store.externalJobs.requestCancel(jobId, fixedNoon);
                    },
                    heartbeatMs: 500_000,
                    processExecutor: fakeExec(outputPath),
                },
            });
            expect(sleeps).toBeGreaterThanOrEqual(2);
            await store.close();
        } finally {
            if (previous === undefined) delete process.env.KK_CONFIG;
            else process.env.KK_CONFIG = previous;
        }
    }, 30_000);

    it('waits inside the protected window and cancels before start', async () => {
        const works = tempDir();
        const configFile = join(works, 'config.yaml');
        const previous = process.env.KK_CONFIG;
        process.env.KK_CONFIG = configFile;
        try {
            const { jobId, outputPath, token } = await seedLocal(works, configFile, 'slot-window');
            // Protected start 13:00 local: at fixed noon a 2 h voice job would end 14:00 > 13:00.
            writeFileSync(configFile, `works_dir: ${works}\njobs:\n  protected_start: "13:00"\n`);
            const store = await openStore({ path: join(works, 'kk.db') });
            let sleeps = 0;
            const code = await superviseJob({
                kind: 'voice',
                jobId,
                worksDir: works,
                token,
                deps: {
                    now: () => fixedNoon,
                    sleep: async () => {
                        sleeps += 1;
                        if (sleeps >= 2) await store.externalJobs.requestCancel(jobId, fixedNoon);
                    },
                    heartbeatMs: 500_000,
                    processExecutor: fakeExec(outputPath),
                },
            });
            expect(code).toBe(0);
            expect(sleeps).toBeGreaterThanOrEqual(2);
            expect((await store.externalJobs.findByJobId(jobId))?.state).toBe('failed');
            await store.close();
        } finally {
            if (previous === undefined) delete process.env.KK_CONFIG;
            else process.env.KK_CONFIG = previous;
        }
    }, 30_000);

    it('stops the render when the deadline timer fires', async () => {
        const works = tempDir();
        const seedNow = Date.now();
        const fs = createNodeFileSystem();
        await fs.writeFile(join(works, 'vreq.json'), '{"topic":"t"}');
        const outputPath = join(works, 'vout.json');
        const { jobId } = await submitJob({
            kind: 'video-gen',
            requestPath: join(works, 'vreq.json'),
            outputPath,
            worksDir: works,
            key: 'deadline-key',
            deps: { spawnSupervisor: () => process.pid, now: () => seedNow },
        });
        const store = await openStore({ path: resolveJobWorkspace(works, 'video-gen').storePath });
        const row = await store.externalJobs.findByJobId(jobId);
        await store.close();
        if (row === undefined) throw new Error('row missing');
        const code = await superviseJob({
            kind: 'video-gen',
            jobId,
            worksDir: works,
            token: row.supervisorToken,
            deps: {
                now: () => seedNow + 8_000_000,
                heartbeatMs: 500_000,
                processExecutor: fakeExec(outputPath, 80),
            },
        });
        expect(code).toBe(0);
        const after = await openStore({ path: resolveJobWorkspace(works, 'video-gen').storePath });
        expect((await after.externalJobs.findByJobId(jobId))?.state).toBe('failed');
        await after.close();
    }, 30_000);

    it('handles SIGTERM while the child runs', async () => {
        const works = tempDir();
        const { jobId, outputPath, token } = await (async () => {
            const cfg = join(works, 'c.yaml');
            const prev = process.env.KK_CONFIG;
            process.env.KK_CONFIG = cfg;
            writeFileSync(cfg, `works_dir: ${works}\n`);
            const { jobId, outputPath, token } = await (async () => {
                writeFileSync(join(works, 'req2.json'), '{"topic":"t"}');
                const out = join(works, 'out2.json');
                const { jobId } = await submitJob({
                    kind: 'video-gen',
                    requestPath: join(works, 'req2.json'),
                    outputPath: out,
                    worksDir: works,
                    key: 'sigterm-key',
                    deps: { spawnSupervisor: () => process.pid },
                });
                const st = await openStore({ path: resolveJobWorkspace(works, 'video-gen').storePath });
                const row = await st.externalJobs.findByJobId(jobId);
                await st.close();
                if (row === undefined) throw new Error('row missing');
                return { jobId, outputPath: out, token: row.supervisorToken };
            })();
            if (prev === undefined) delete process.env.KK_CONFIG;
            else process.env.KK_CONFIG = prev;
            return { jobId, outputPath, token };
        })();
        const promise = superviseJob({
            kind: 'video-gen',
            jobId,
            worksDir: works,
            token,
            deps: { heartbeatMs: 500_000, processExecutor: fakeExec(outputPath, 120) },
        });
        await Bun.sleep(35);
        process.emit('SIGTERM' as never);
        await promise;
    }, 30_000);

    it('stops the render when a heartbeat loses the slot renewal', async () => {
        const works = tempDir();
        const configFile = join(works, 'config.yaml');
        const previous = process.env.KK_CONFIG;
        process.env.KK_CONFIG = configFile;
        try {
            const { jobId, outputPath, token } = await seedLocal(works, configFile, 'slot-lost');
            const promise = superviseJob({
                kind: 'voice',
                jobId,
                worksDir: works,
                token,
                deps: {
                    now: () => fixedNoon,
                    sleep: async () => undefined,
                    heartbeatMs: 8,
                    processExecutor: fakeExec(outputPath, 120),
                },
            });
            await Bun.sleep(30);
            const store = await openStore({ path: join(works, 'kk.db') });
            await store.locks.release(LOCAL_SLOT, jobId);
            await store.locks.acquire(LOCAL_SLOT, 'intruder', 600_000, fixedNoon);
            await promise;
            expect((await store.externalJobs.findByJobId(jobId))?.state).toBe('failed');
            await store.locks.release(LOCAL_SLOT, 'intruder');
            await store.close();
        } finally {
            if (previous === undefined) delete process.env.KK_CONFIG;
            else process.env.KK_CONFIG = previous;
        }
    }, 30_000);
});
