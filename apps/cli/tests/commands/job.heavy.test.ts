/**
 * 0464 R8 — the recorded-provider heavy E2E for `kk job` (ADR-066).
 *
 * Real everything except the remote Colab boundary:
 *   - real `kk` CLI subprocesses (submit / status / cancel / executor run),
 *   - the real detached supervisor and the real `kk executor run` child it owns,
 *   - a real kk store (SQLite) and a real CCU ledger,
 *   - a real Spur project + run for the `job.await daemon` path (`spur workflow continue --wait`),
 *   - the fake `colab` binary is the ONLY mock (`tests/fixtures/job/fake-colab.ts`), and the
 *     production `runColabJob` seam is what calls it, so admission, accounting and the session
 *     rows under test are production code.
 *
 * Failure list written before the implementation (each maps to a test below):
 * 1. a repeated key (including two concurrent submitters) launches a second render;
 * 2. a killed supervisor is respawned, or its job stays `running` forever / reads as success;
 * 3. a failed attempt under the same key is never allowed a new attempt key;
 * 4. `wait: daemon` holds the Spur worker, or the settled output never binds into the run var;
 * 5. cancellation leaves the executor tree alive, skips the remote stop, or starts a fallback;
 * 6. a dead supervisor cannot be cancelled, or cancellation reports success it did not achieve;
 * 7. a budget refusal still allocates a GPU session;
 * 8. a direct `kk executor run` caller bypasses reservation/settlement or writes a non-null job id.
 *
 * Receipts land in `.spur/run/0464-evidence/` (JSON, one per scenario plus a summary).
 */
import { Database } from 'bun:sqlite';
import { afterAll, describe, expect, it } from 'bun:test';
import {
    chmodSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    realpathSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const REPO = resolve(import.meta.dir, '../../../..');
const CLI_ENTRY = join(REPO, 'apps/cli/src/index.ts');
const FIXTURE = join(REPO, 'apps/cli/tests/fixtures/job');
const EVIDENCE = join(REPO, '.spur/run/0464-evidence');

const roots: string[] = [];
const receipts: Record<string, unknown>[] = [];

/** A fresh realpath'd temp root, removed after the suite. */
function tempRoot(label: string): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), `kk-job-heavy-${label}-`)));
    roots.push(dir);
    return dir;
}

afterAll(() => {
    for (const dir of roots) rmSync(dir, { recursive: true, force: true });
    if (receipts.length === 0) return;
    mkdirSync(EVIDENCE, { recursive: true });
    writeFileSync(join(EVIDENCE, 'cli-job-heavy-summary.json'), `${JSON.stringify(receipts, null, 4)}\n`);
});

/** One isolated scenario: its own works root, fake Colab state and shim PATH. */
interface Harness {
    root: string;
    works: string;
    fake: string;
    bin: string;
    env: Record<string, string>;
}

function harness(label: string): Harness {
    const root = tempRoot(label);
    const works = join(root, 'works');
    const fake = join(root, 'fake');
    const bin = join(root, 'bin');
    for (const dir of [works, fake, bin]) mkdirSync(dir, { recursive: true });
    // The plugin's budget claim shells out to `kk`; the shim pins it to THIS checkout's source so
    // the run never measures whatever `kk` happens to be installed on the machine.
    const kk = join(bin, 'kk');
    writeFileSync(kk, `#!/bin/sh\nexec ${process.execPath} ${CLI_ENTRY} "$@"\n`);
    const colab = join(bin, 'colab');
    writeFileSync(colab, `#!/bin/sh\nexec ${process.execPath} ${join(FIXTURE, 'fake-colab.ts')} "$@"\n`);
    chmodSync(kk, 0o755);
    chmodSync(colab, 0o755);
    const env: Record<string, string> = {
        PATH: `${bin}:${process.env.PATH ?? ''}`,
        KK_COLAB_BIN: colab,
        KK_FAKE_COLAB_ROOT: fake,
        KK_PLUGIN_PATH: join(FIXTURE, 'fixture-plugin'),
        KK_WORKS_DIR: works,
        KK_BIN: kk,
    };
    return { root, works, fake, bin, env };
}

/** A spawned process env: the harness values plus the ambient one, minus the nested-run guards. */
function spawnEnv(h: Harness, extra: Record<string, string> = {}): Record<string, string> {
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env)) {
        if (value !== undefined) env[key] = value;
    }
    delete env.SPUR_WORKFLOW_RUN_ACTIVE;
    delete env.SPUR_EXPECTED_DEFINITION_DIGEST;
    return { ...env, ...h.env, ...extra };
}

/** The Doc[] envelope `kk executor run` validates a generator input against. */
function requestFile(h: Harness, name = 'request.json', metadata: Record<string, unknown> = {}): string {
    const path = join(h.root, name);
    const doc = [
        {
            id: 'fixture-request',
            body: 'fixture',
            format: 'json',
            metadata: { gpu: 'T4', timeoutMs: 20_000, ...metadata },
        },
    ];
    writeFileSync(path, `${JSON.stringify(doc)}\n`);
    return path;
}

function slowExec(h: Harness, ms: number): void {
    writeFileSync(join(h.fake, 'slow-exec'), `${ms}\n`);
}

function clearSlowExec(h: Harness): void {
    rmSync(join(h.fake, 'slow-exec'), { force: true });
}

interface CliResult {
    code: number;
    stdout: string;
    stderr: string;
}

/** Run one `kk` subprocess to completion. */
function kk(h: Harness, args: string[], extra: Record<string, string> = {}): CliResult {
    const proc = Bun.spawnSync({
        cmd: [process.execPath, CLI_ENTRY, ...args],
        cwd: h.root,
        env: spawnEnv(h, extra),
        stdout: 'pipe',
        stderr: 'pipe',
    });
    return {
        code: proc.exitCode ?? 1,
        stdout: proc.stdout.toString().trim(),
        stderr: proc.stderr.toString().trim(),
    };
}

/** Submit and parse the one JSON object the verb promises. */
function submit(
    h: Harness,
    key: string,
    out: string,
    requestPath = requestFile(h),
): { jobId: string; provider: string; raw: CliResult } {
    const raw = kk(h, ['job', 'submit', 'video-gen', '--in', requestPath, '--out', out, '--works-dir', h.works], {
        SPUR_JOB_KEY: key,
    });
    expect(raw.code).toBe(0);
    const parsed = JSON.parse(raw.stdout) as { jobId: string; provider: string };
    return { ...parsed, raw };
}

function status(
    h: Harness,
    jobId: string,
): { state: string; outputs?: Record<string, string>; error?: string } & CliResult {
    const raw = kk(h, ['job', 'status', 'video-gen', jobId, '--works-dir', h.works]);
    expect(raw.code).toBe(0);
    return { ...(JSON.parse(raw.stdout) as { state: string }), ...raw };
}

/** Parse the fake Colab CLI's event log: one JSON line per real invocation. */
function events(h: Harness): { verb: string; session: string; at: number; failed?: boolean }[] {
    const path = join(h.fake, 'events.jsonl');
    if (!existsSync(path)) return [];
    return readFileSync(path, 'utf-8')
        .split('\n')
        .filter((line) => line.trim() !== '')
        .map((line) => JSON.parse(line) as { verb: string; session: string; at: number });
}

function verbs(h: Harness, verb: string): number {
    return events(h).filter((event) => event.verb === verb).length;
}

/** One store row, read through a real SQLite connection (never a mocked DAO). */
function jobRows(h: Harness): Record<string, unknown>[] {
    // No store yet means nothing was ever submitted.
    if (!existsSync(join(h.works, 'kk.db'))) return [];
    const db = new Database(join(h.works, 'kk.db'), { readonly: true });
    try {
        return db.query('SELECT * FROM external_jobs').all() as Record<string, unknown>[];
    } finally {
        db.close();
    }
}

function sessionRows(h: Harness): Record<string, unknown>[] {
    const db = new Database(join(h.works, 'kk.db'), { readonly: true });
    try {
        return db.query('SELECT * FROM external_job_sessions').all() as Record<string, unknown>[];
    } finally {
        db.close();
    }
}

/**
 * Age a job row so the 30 s supervisor startup grace has provably passed.
 *
 * Reconciliation never touches a job younger than its grace window (that is the crash-before-spawn
 * protection), so proving a lost supervisor means "this job has been running for a while". The
 * test advances the recorded clock instead of sleeping 30 s; nothing about the reconciliation code
 * is replaced.
 */
function ageJobRow(h: Harness, jobId: string, byMs = 60_000): void {
    const db = new Database(join(h.works, 'kk.db'));
    try {
        db.run(
            `UPDATE external_jobs
                SET created_at = created_at - ?, heartbeat_at = COALESCE(heartbeat_at, created_at) - ?,
                    started_at = COALESCE(started_at, created_at) - ?
              WHERE job_id = ?`,
            [byMs, byMs, byMs, jobId],
        );
    } finally {
        db.close();
    }
}

async function waitForState(h: Harness, jobId: string, want: string, timeoutMs = 30_000): Promise<string> {
    const deadline = Date.now() + timeoutMs;
    let seen = 'pending';
    while (Date.now() < deadline) {
        const row = status(h, jobId);
        seen = row.state;
        if (seen === want) return seen;
        await Bun.sleep(100);
    }
    throw new Error(`job ${jobId} never reached ${want} (last state ${seen})`);
}

/** Wait until the fake Colab CLI has recorded `count` invocations of one verb. */
async function waitForEvent(h: Harness, verb: string, count = 1, timeoutMs = 30_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        if (verbs(h, verb) >= count) return;
        await Bun.sleep(50);
    }
    throw new Error(`fake colab never recorded ${count} '${verb}' event(s) (saw ${verbs(h, verb)})`);
}

function pidAlive(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch (thrown) {
        return (thrown as NodeJS.ErrnoException).code === 'EPERM';
    }
}

async function waitForDead(pid: number, timeoutMs = 10_000): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        if (!pidAlive(pid)) return true;
        await Bun.sleep(50);
    }
    return false;
}

function receipt(name: string, data: Record<string, unknown>): void {
    receipts.push({ scenario: name, at: new Date().toISOString(), ...data });
    mkdirSync(EVIDENCE, { recursive: true });
    writeFileSync(join(EVIDENCE, `cli-${name}.json`), `${JSON.stringify(data, null, 4)}\n`);
}

interface Scenario {
    harness: Harness;
    receipt: string;
    result: unknown;
}

const scenarios: Scenario[] = [];

function record(h: Harness, name: string, result: unknown): void {
    scenarios.push({ harness: h, receipt: name, result });
    receipt(name, result as Record<string, unknown>);
}

describe('kk job — recorded-provider heavy E2E', () => {
    it('a repeated key, including two concurrent submitters, launches exactly one render', async () => {
        const h = harness('repeat');
        const out = join(h.works, 'content.json');
        const request = requestFile(h);
        // Two real processes race for the same SPUR_JOB_KEY.
        const race = await Promise.all([
            Promise.resolve()
                .then(() =>
                    kk(h, ['job', 'submit', 'video-gen', '--in', request, '--out', out, '--works-dir', h.works], {
                        SPUR_JOB_KEY: 'key-race',
                    }),
                )
                .catch((error: unknown) => ({ code: 1, stdout: '', stderr: String(error) })),
            Promise.resolve()
                .then(() =>
                    kk(h, ['job', 'submit', 'video-gen', '--in', request, '--out', out, '--works-dir', h.works], {
                        SPUR_JOB_KEY: 'key-race',
                    }),
                )
                .catch((error: unknown) => ({ code: 1, stdout: '', stderr: String(error) })),
        ]);
        for (const one of race) expect(one.code).toBe(0);
        const ids = race.map((one) => (JSON.parse(one.stdout) as { jobId: string }).jobId);
        expect(new Set(ids).size).toBe(1);

        const settled = await waitForState(h, ids[0] as string, 'succeeded');
        const final = status(h, ids[0] as string);
        expect(final.outputs?.content_path).toBe(out);
        expect(existsSync(out)).toBe(true);
        expect(verbs(h, 'new')).toBe(1);
        expect(verbs(h, 'exec')).toBe(1);
        expect(jobRows(h)).toHaveLength(1);
        expect(sessionRows(h)).toHaveLength(1);
        // A confirmed stop settles the attempt: the delta line pairs with the reservation.
        const ledger = readFileSync(join(h.works, 'colab-ccu-ledger.jsonl'), 'utf-8')
            .split('\n')
            .filter((line) => line.trim() !== '')
            .map((line) => JSON.parse(line) as { kind: string; ref: string });
        const ref = ledger[0]?.ref;
        expect(ledger.filter((entry) => entry.kind === 'reserve' && entry.ref === ref)).toHaveLength(1);
        expect(ledger.filter((entry) => entry.kind === 'settle' && entry.ref === ref)).toHaveLength(1);

        record(h, 'repeated-key', {
            jobId: ids[0],
            state: settled,
            allocates: verbs(h, 'new'),
            executions: verbs(h, 'exec'),
            rows: jobRows(h).length,
            ledgerEntries: ledger.length,
            contentPath: final.outputs?.content_path,
        });
    }, 60_000);

    it('reconciles a killed supervisor without resubmitting', async () => {
        const h = harness('kill');
        slowExec(h, 30_000);
        const out = join(h.works, 'content.json');
        const first = submit(h, 'key-kill', out);
        await waitForState(h, first.jobId, 'running');
        // The supervisor marks `running` before its child allocates; wait for the real allocation so
        // this scenario kills a supervisor that owns a live session.
        await waitForEvent(h, 'new');
        const row = jobRows(h).find((entry) => entry.job_id === first.jobId) as {
            supervisor_pid: number;
            executor_pid: number;
        };
        process.kill(row.supervisor_pid, 'SIGKILL');
        expect(await waitForDead(row.supervisor_pid)).toBe(true);
        ageJobRow(h, first.jobId);

        const reconciled = status(h, first.jobId);
        expect(reconciled.state).toBe('failed');
        // The open session was stopped during reconciliation, and nothing was resubmitted.
        expect(verbs(h, 'new')).toBe(1);
        expect(verbs(h, 'stop')).toBeGreaterThanOrEqual(1);
        expect(await waitForDead(row.executor_pid)).toBe(true);

        const again = submit(h, 'key-kill', out);
        expect(again.jobId).toBe(first.jobId);
        expect(verbs(h, 'new')).toBe(1);
        clearSlowExec(h);

        record(h, 'killed-supervisor', {
            jobId: first.jobId,
            state: reconciled.state,
            error: reconciled.error ?? null,
            allocates: verbs(h, 'new'),
            stops: verbs(h, 'stop'),
            executorReaped: !pidAlive(row.executor_pid),
            resubmitReturnedSameId: again.jobId === first.jobId,
        });
    }, 60_000);

    it('allows a failed attempt a new attempt key, and exactly one more render', async () => {
        const h = harness('retry');
        // Force the first attempt to fail at the remote boundary.
        writeFileSync(join(h.fake, 'fail-new'), '1\n');
        const out = join(h.works, 'content.json');
        const failed = submit(h, 'key-attempt', out);
        await waitForState(h, failed.jobId, 'failed');
        expect(verbs(h, 'new')).toBe(1);
        rmSync(join(h.fake, 'fail-new'), { force: true });

        const retried = submit(h, 'key-attempt#2', out);
        expect(retried.jobId).not.toBe(failed.jobId);
        await waitForState(h, retried.jobId, 'succeeded');
        expect(verbs(h, 'new')).toBe(2);
        expect(jobRows(h)).toHaveLength(2);

        record(h, 'new-attempt-key', {
            failedJobId: failed.jobId,
            retryJobId: retried.jobId,
            allocates: verbs(h, 'new'),
            rows: jobRows(h).length,
        });
    }, 60_000);

    it('daemon wait releases the Spur worker and binds the settled output into the run', async () => {
        const h = harness('daemon');
        const project = join(h.root, 'spur-project');
        mkdirSync(join(project, '.spur'), { recursive: true });
        writeFileSync(
            join(project, '.spur/config.yaml'),
            [
                '$schema: "@gobing-ai/spur/schemas/spur-config.schema.json"',
                'version: "1.2"',
                'name: kk-job-daemon-fixture',
                'externalJobs:',
                '  resources:',
                '    colab-gpu: 1',
                '',
            ].join('\n'),
        );
        const out = join(h.works, 'daemon-content.json');
        const bound = join(h.root, 'bound-output.txt');
        const request = requestFile(h);
        // Slow enough that the run pauses while the render is still in flight.
        slowExec(h, 4_000);

        const run = Bun.spawnSync({
            cmd: [
                'spur',
                '--no-logo',
                'workflow',
                'run',
                join(FIXTURE, 'job-await.workflow.yaml'),
                '--vars',
                JSON.stringify({
                    works_dir: h.works,
                    request_path: request,
                    output_path: out,
                    bound_path: bound,
                }),
            ],
            cwd: project,
            env: spawnEnv(h, {}),
            stdout: 'pipe',
            stderr: 'pipe',
        });
        const output = `${run.stdout.toString()}${run.stderr.toString()}`;
        expect(output).toContain('paused');
        const runId = /Run: ([0-9a-f-]{36})/.exec(output)?.[1];
        expect(runId).toBeDefined();

        // The worker is gone while the job is still running: that is the daemon-wait contract.
        // `running` is written by the detached supervisor after submit returns (job-detached.ts), so
        // poll instead of sampling — under CI load the supervisor has not opened the store yet.
        const running = jobRows(h);
        expect(running).toHaveLength(1);
        const jobId = running[0]?.job_id as string;
        await waitForState(h, jobId, 'running');

        await waitForState(h, jobId, 'succeeded', 60_000);
        clearSlowExec(h);
        const resumed = Bun.spawnSync({
            cmd: ['spur', '--no-logo', 'workflow', 'continue', runId as string, '--wait', '--answer', 'yes'],
            cwd: project,
            env: spawnEnv(h, {}),
            stdout: 'pipe',
            stderr: 'pipe',
        });
        expect(`${resumed.stdout.toString()}${resumed.stderr.toString()}`).toContain('done');

        // The verify node wrote the bound run var: the job's content path reached the workflow.
        expect(existsSync(bound)).toBe(true);
        expect(readFileSync(bound, 'utf-8')).toBe(out);
        expect(verbs(h, 'new')).toBe(1);

        record(h, 'daemon-wait', {
            runId,
            jobId,
            state: 'succeeded',
            boundVar: readFileSync(bound, 'utf-8'),
            allocates: verbs(h, 'new'),
            pausedWhileRunning: true,
        });
    }, 60_000);

    it('cancellation reaps the owned tree, stops the session, and never starts a fallback', async () => {
        const h = harness('cancel');
        slowExec(h, 30_000);
        const out = join(h.works, 'content.json');
        const job = submit(h, 'key-cancel', out);
        await waitForState(h, job.jobId, 'running');
        // Cancel during `exec`, not before allocation: the tree and the session both exist.
        await waitForEvent(h, 'exec');
        const row = jobRows(h).find((entry) => entry.job_id === job.jobId) as {
            supervisor_pid: number;
            executor_pid: number;
        };

        const cancelled = kk(h, ['job', 'cancel', 'video-gen', job.jobId, '--works-dir', h.works]);
        expect(cancelled.code).toBe(0);
        expect(JSON.parse(cancelled.stdout)).toEqual({ cancelled: true });
        expect(status(h, job.jobId).state).toBe('failed');
        expect(await waitForDead(row.executor_pid)).toBe(true);
        expect(verbs(h, 'new')).toBe(1);
        expect(verbs(h, 'stop')).toBeGreaterThanOrEqual(1);
        // Cancellation is fatal to the render: no fallback render was ever launched.
        expect(verbs(h, 'exec')).toBeLessThanOrEqual(1);

        const again = kk(h, ['job', 'cancel', 'video-gen', job.jobId, '--works-dir', h.works]);
        expect(JSON.parse(again.stdout)).toEqual({ cancelled: false, message: 'already terminal' });
        clearSlowExec(h);

        record(h, 'cancellation', {
            jobId: job.jobId,
            allocates: verbs(h, 'new'),
            stops: verbs(h, 'stop'),
            executorReaped: !pidAlive(row.executor_pid),
            secondCancel: JSON.parse(again.stdout),
        });
    }, 60_000);

    it('a failed remote stop fails the cancel, keeps the reservation, and a retry finishes it', async () => {
        const h = harness('stop-fail');
        slowExec(h, 30_000);
        const job = submit(h, 'key-stop-fail', join(h.works, 'content.json'));
        await waitForState(h, job.jobId, 'running');
        await waitForEvent(h, 'exec');
        const row = jobRows(h).find((entry) => entry.job_id === job.jobId) as { executor_pid: number };
        writeFileSync(join(h.fake, 'fail-stop'), '1\n');

        const failed = kk(h, ['job', 'cancel', 'video-gen', job.jobId, '--works-dir', h.works]);
        // AC4/AC6: a cleanup failure is a nonzero command with one JSON error, never `{cancelled:true}`.
        expect(failed.code).toBe(1);
        expect(String((JSON.parse(failed.stdout) as { error: string }).error)).toContain('reservation retained');
        expect(status(h, job.jobId).state).not.toBe('failed');
        expect(await waitForDead(row.executor_pid)).toBe(true);
        const openSession = sessionRows(h)[0] as { stopped_at: number | null; settled_at: number | null };
        expect(openSession.stopped_at).toBeNull();
        expect(openSession.settled_at).toBeNull();

        rmSync(join(h.fake, 'fail-stop'), { force: true });
        const retried = kk(h, ['job', 'cancel', 'video-gen', job.jobId, '--works-dir', h.works]);
        expect(retried.code).toBe(0);
        expect(JSON.parse(retried.stdout)).toEqual({ cancelled: true });
        expect(status(h, job.jobId).state).toBe('failed');
        expect((sessionRows(h)[0] as { stopped_at: number | null }).stopped_at).not.toBeNull();
        expect(verbs(h, 'new')).toBe(1);
        clearSlowExec(h);

        record(h, 'stop-failure-cancel', {
            jobId: job.jobId,
            firstCancelExit: failed.code,
            retryCancel: JSON.parse(retried.stdout),
            stopAttempts: verbs(h, 'stop'),
            allocates: verbs(h, 'new'),
        });
    }, 120_000);

    it('admits one colab-gpu job at a time across two separate Spur runs', async () => {
        const h = harness('admission');
        const project = join(h.root, 'spur-project');
        mkdirSync(join(project, '.spur'), { recursive: true });
        writeFileSync(
            join(project, '.spur/config.yaml'),
            [
                '$schema: "@gobing-ai/spur/schemas/spur-config.schema.json"',
                'version: "1.2"',
                'name: kk-job-admission-fixture',
                'externalJobs:',
                '  resources:',
                '    colab-gpu: 1',
                '',
            ].join('\n'),
        );
        slowExec(h, 3_000);
        const runArgv = (name: string) => [
            'spur',
            '--no-logo',
            'workflow',
            'run',
            join(FIXTURE, 'job-await.workflow.yaml'),
            '--vars',
            JSON.stringify({
                works_dir: h.works,
                request_path: requestFile(h, `${name}-request.json`),
                output_path: join(h.works, `${name}-content.json`),
                bound_path: join(h.root, `${name}-bound.txt`),
            }),
        ];
        const runIdOf = (output: string): string => {
            const runId = /Run: ([0-9a-f-]{36})/.exec(output)?.[1];
            expect(runId).toBeDefined();
            return runId as string;
        };
        const resume = (runId: string): string => {
            const proc = Bun.spawnSync({
                cmd: ['spur', '--no-logo', 'workflow', 'continue', runId, '--wait', '--answer', 'yes'],
                cwd: project,
                env: spawnEnv(h, {}),
                stdout: 'pipe',
                stderr: 'pipe',
                timeout: 90_000,
            });
            return `${proc.stdout.toString()}${proc.stderr.toString()}`;
        };

        // Run A takes the one slot, submits, and pauses on its daemon wait (lease still held).
        const firstRun = Bun.spawnSync({
            cmd: runArgv('first'),
            cwd: project,
            env: spawnEnv(h, {}),
            stdout: 'pipe',
            stderr: 'pipe',
            timeout: 60_000,
        });
        const firstOutput = `${firstRun.stdout.toString()}${firstRun.stderr.toString()}`;
        expect(firstOutput).toContain('paused');
        const firstRunId = runIdOf(firstOutput);

        // Run B is a separate process asking for the same slot: Spur parks it on admission.
        const secondProc = Bun.spawn({
            cmd: runArgv('second'),
            cwd: project,
            env: spawnEnv(h, {}),
            stdout: 'pipe',
            stderr: 'pipe',
        });
        const secondText = new Response(secondProc.stdout).text();
        const secondErr = new Response(secondProc.stderr).text();
        await Bun.sleep(5_000);
        expect(jobRows(h)).toHaveLength(1);
        expect(verbs(h, 'new')).toBe(1);
        const parkedWhileHeld = jobRows(h).length === 1;

        // Settling A (continue --wait) releases the lease; only then may B submit its own render.
        const firstResumed = resume(firstRunId);
        // Recorded, not asserted: Spur 0.4.54 leaves A's lease until TTL expiry after `continue --wait`.
        const spurDb = new Database(join(project, '.spur/spur.db'), { readonly: true });
        const leaseHeldAfterDone =
            (spurDb.query('SELECT COUNT(*) AS n FROM resource_leases').get() as { n: number }).n > 0;
        spurDb.close();
        expect(firstResumed).toContain('workflow done');
        clearSlowExec(h);
        const secondExit = await Promise.race([secondProc.exited, Bun.sleep(90_000).then(() => 'timeout' as const)]);
        if (secondExit === 'timeout') secondProc.kill();
        const secondOutput = `${await secondText}${await secondErr}`;
        expect(secondExit).not.toBe('timeout');
        const secondRunId = runIdOf(secondOutput);
        if (!secondOutput.includes('workflow done')) expect(resume(secondRunId)).toContain('workflow done');

        expect(jobRows(h)).toHaveLength(2);
        expect(readFileSync(join(h.root, 'second-bound.txt'), 'utf-8')).toBe(join(h.works, 'second-content.json'));
        // Intervals from the fake Colab event log: session B is allocated only after session A stopped.
        const log = events(h);
        const sessions = [...new Set(log.filter((e) => e.verb === 'new').map((e) => e.session))];
        expect(sessions).toHaveLength(2);
        const span = (session: string) => {
            const own = log.filter((e) => e.session === session).map((e) => e.at);
            return { from: Math.min(...own), to: Math.max(...own) };
        };
        const [a, b] = sessions.map((session) => span(session as string)).sort((x, y) => x.from - y.from);
        expect((b as { from: number }).from).toBeGreaterThanOrEqual((a as { to: number }).to);

        record(h, 'admission', {
            runs: [firstRunId, secondRunId],
            parkedWhileHeld,
            leaseHeldAfterDone,
            intervals: [a, b],
            overlapMs: Math.max(0, (a as { to: number }).to - (b as { from: number }).from),
        });
    }, 120_000);

    it('the daily video pair stays optional: off, a failed preparation and a failed render keep the episode', () => {
        const h = harness('daily');
        const project = join(h.root, 'spur-project');
        mkdirSync(join(project, '.spur'), { recursive: true });
        writeFileSync(join(project, '.spur/config.yaml'), 'version: "1.2"\nname: kk-job-daily-fixture\n');
        // The REAL `video-request` + `video` nodes, lifted from the shipped daily workflow; only the
        // upstream edges are cut to one stand-in `cards`, and a stand-in `variants` records that the
        // episode carried on. Like the shipped `variants`, it also depends on a done node: a node whose
        // dependencies were ALL skipped is skipped, a done+skipped mix still runs.
        const daily = Bun.YAML.parse(
            readFileSync(join(REPO, 'plugins/kk/workflows/kk-news-generate.yaml'), 'utf-8'),
        ) as {
            vars: Record<string, string>;
            nodes: { id: string; dependsOn?: string[] }[];
        };
        const pick = (id: string) => structuredClone(daily.nodes.find((node) => node.id === id));
        const request = { ...pick('video-request'), dependsOn: ['cards'] };
        const video = pick('video');
        const fixture = {
            name: 'kk-news-generate-video-fixture',
            kind: 'dag',
            version: '1',
            description: '0464 AC2 — the shipped daily video pair under a real Spur run.',
            vars: { work_dir: '', run_date: '20260101', video: 'off', works_root: '', daily_video_content_path: '' },
            nodes: [
                { id: 'cards', action: { kind: 'shell', options: { command: 'true' } } },
                request,
                video,
                {
                    id: 'variants',
                    dependsOn: ['cards', 'video'],
                    action: {
                        kind: 'shell',
                        options: { command: `printf episode > "\${vars.work_dir}/variants.marker"` },
                    },
                },
            ],
        };
        const workflowPath = join(h.root, 'daily-video.workflow.yaml');
        writeFileSync(workflowPath, Bun.YAML.stringify(fixture));

        const runDaily = (label: string, videoMode: string, prepare: (workDir: string) => void) => {
            const workDir = join(h.root, `run-${label}`);
            mkdirSync(workDir, { recursive: true });
            writeFileSync(join(workDir, 'pool-gate.json'), '{"status":"PASS"}\n');
            prepare(workDir);
            const proc = Bun.spawnSync({
                cmd: [
                    'spur',
                    '--no-logo',
                    'workflow',
                    'run',
                    workflowPath,
                    '--vars',
                    JSON.stringify({ work_dir: workDir, run_date: '20260101', video: videoMode, works_root: h.works }),
                ],
                cwd: project,
                env: spawnEnv(h, {}),
                stdout: 'pipe',
                stderr: 'pipe',
                timeout: 120_000,
            });
            return {
                exit: proc.exitCode,
                output: `${proc.stdout.toString()}${proc.stderr.toString()}`,
                episode: existsSync(join(workDir, 'variants.marker')),
            };
        };

        // 1. Default day: video off — nothing is prepared or submitted, the episode continues.
        const off = runDaily('off', 'off', () => undefined);
        expect(off.episode).toBe(true);
        expect(jobRows(h)).toHaveLength(0);

        // 2. Preparation fails for real (a file squats on `32-video/`, so the stage's mkdir throws):
        //    no request is written and the render node is never entered.
        const prepFail = runDaily('prep-fail', 'on', (workDir) => writeFileSync(join(workDir, '32-video'), 'x'));
        expect(prepFail.episode).toBe(true);
        expect(jobRows(h)).toHaveLength(0);

        // 3. The provider fails: a real job is submitted and fails; the episode still continues.
        writeFileSync(join(h.fake, 'fail-new'), '1\n');
        const providerFail = runDaily('provider-fail', 'on', () => undefined);
        rmSync(join(h.fake, 'fail-new'), { force: true });
        expect(providerFail.episode).toBe(true);
        const rows = jobRows(h);
        expect(rows).toHaveLength(1);
        expect(rows[0]?.state).toBe('failed');

        record(h, 'daily-optional-video', {
            off: { exit: off.exit, episode: off.episode },
            preparationFailure: { exit: prepFail.exit, episode: prepFail.episode },
            providerFailure: { exit: providerFail.exit, episode: providerFail.episode, jobState: rows[0]?.state },
        });
    }, 120_000);

    it('cancels a job whose supervisor is already dead', async () => {
        const h = harness('dead-cancel');
        slowExec(h, 30_000);
        const job = submit(h, 'key-dead', join(h.works, 'content.json'));
        await waitForState(h, job.jobId, 'running');
        await waitForEvent(h, 'new');
        const row = jobRows(h).find((entry) => entry.job_id === job.jobId) as {
            supervisor_pid: number;
            executor_pid: number;
        };
        process.kill(row.supervisor_pid, 'SIGKILL');
        expect(await waitForDead(row.supervisor_pid)).toBe(true);

        const cancelled = kk(h, ['job', 'cancel', 'video-gen', job.jobId, '--works-dir', h.works]);
        expect(cancelled.code).toBe(0);
        expect(JSON.parse(cancelled.stdout)).toEqual({ cancelled: true });
        expect(status(h, job.jobId).state).toBe('failed');
        expect(await waitForDead(row.executor_pid)).toBe(true);
        expect(verbs(h, 'new')).toBe(1);
        clearSlowExec(h);

        record(h, 'dead-supervisor-cancel', {
            jobId: job.jobId,
            allocates: verbs(h, 'new'),
            stops: verbs(h, 'stop'),
            executorReaped: !pidAlive(row.executor_pid),
        });
    }, 60_000);

    it('a budget refusal never allocates a GPU session', async () => {
        const h = harness('budget');
        // A cap so small that the projection cannot fit: the refusal happens before allocation.
        const request = requestFile(h, 'request.json', { maxMonthlyCcu: 0.0001 });
        const job = submit(h, 'key-budget', join(h.works, 'content.json'), request);
        await waitForState(h, job.jobId, 'failed');
        expect(verbs(h, 'new')).toBe(0);
        expect(sessionRows(h)).toHaveLength(0);

        record(h, 'budget-refusal', {
            jobId: job.jobId,
            allocates: verbs(h, 'new'),
            sessions: sessionRows(h).length,
            error: status(h, job.jobId).error ?? null,
        });
    }, 60_000);

    it('a direct executor run reserves, settles and records a null job id', async () => {
        const h = harness('direct');
        const out = join(h.works, 'direct-content.json');
        const request = requestFile(h);
        const run = kk(h, ['executor', 'run', 'video-gen', '--in', request, '--out', out]);
        expect(run.code).toBe(0);
        expect(existsSync(out)).toBe(true);

        const ledger = readFileSync(join(h.works, 'colab-ccu-ledger.jsonl'), 'utf-8')
            .split('\n')
            .filter((line) => line.trim() !== '')
            .map((line) => JSON.parse(line) as { kind: string; ref: string; estimatedCcu: number });
        expect(ledger.map((entry) => entry.kind).sort()).toEqual(['reserve', 'settle']);
        const net = ledger.reduce((sum, entry) => sum + entry.estimatedCcu, 0);
        // The settle line is the delta (actual − reserved), so the pair can never double-charge.
        expect(net).toBeGreaterThanOrEqual(0);
        expect(net).toBeLessThan(ledger[0]?.estimatedCcu ?? 0 + 1);
        const sessions = sessionRows(h);
        expect(sessions).toHaveLength(1);
        expect(sessions[0]?.job_id).toBeNull();
        expect(sessions[0]?.settled_at).not.toBeNull();

        record(h, 'direct-call', {
            ledgerKinds: ledger.map((entry) => entry.kind),
            netCcu: net,
            jobIdOnSession: sessions[0]?.job_id ?? null,
            allocates: verbs(h, 'new'),
        });
    }, 60_000);

    it('exposes the active job as an exit-0 status and a clean 2 for caller errors', () => {
        const h = harness('surface');
        const out = join(h.works, 'content.json');
        const request = requestFile(h);
        // Unknown kind, missing key and unknown job are caller errors: exit 2, one JSON object.
        const badKind = kk(h, ['job', 'submit', 'not-a-kind', '--in', request, '--out', out, '--works-dir', h.works], {
            SPUR_JOB_KEY: 'key-surface',
        });
        expect(badKind.code).toBe(2);
        expect(JSON.parse(badKind.stdout)).toHaveProperty('error');
        const noKey = kk(h, ['job', 'submit', 'video-gen', '--in', request, '--out', out, '--works-dir', h.works]);
        expect(noKey.code).toBe(2);
        const unknown = kk(h, ['job', 'status', 'video-gen', 'vg-missing', '--works-dir', h.works]);
        expect(unknown.code).toBe(2);
        const relative = kk(h, ['job', 'status', 'video-gen', 'vg-missing', '--works-dir', 'works']);
        expect(relative.code).toBe(2);

        record(h, 'cli-contract', {
            badKindExit: badKind.code,
            noKeyExit: noKey.code,
            unknownJobExit: unknown.code,
            relativeWorksDirExit: relative.code,
        });
    }, 60_000);
});
