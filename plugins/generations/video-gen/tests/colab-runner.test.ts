import { describe, expect, it } from 'bun:test';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';
import {
    BUDGET_LOCK_NAME,
    budgetLeaseTtlMs,
    budgetWindowMs,
    buildLockAcquireArgv,
    buildLockReleaseArgv,
    createKkBudgetLock,
    LOCK_OP_ALLOWANCE_MS,
    parseLockAcquire,
    SETTLEMENT_ALLOWANCE_MS,
    TEARDOWN_CAP_MS,
} from '../src/ccu-ledger';
import {
    buildColabArgv,
    buildDownloadArgv,
    buildStopArgv,
    COLAB_ALLOCATE_TIMEOUT_MS,
    COLAB_DRIVE_TOKEN_PATH,
    type ColabJob,
    DEFAULT_COLAB_CACHE_DIR,
    LOCAL_KILL_GRACE_MS,
    parseMusetalkTiming,
    parseWorkerResult,
    remoteArtifactName,
    runColabJob,
    sessionName,
    WORKER_LOG_MAX_BYTES,
    WORKER_RESULT_MARKER,
    workerLogPath,
} from '../src/colab-runner';

import type { RunProcess } from '../src/process';
import { WAN21_SUPPORT_FILES } from '../src/visual-provider';
import { fakeBudgetLock } from './fixtures';

/**
 * AC2 (R1/R2/R3) — the Colab runner against a recording fake `colab`: the frozen argv, the cache
 * env, the download path, unconditional teardown, and one ledger line per job.
 */

const fs = createNodeFileSystem();

function job(overrides: Partial<ColabJob> = {}): ColabJob {
    return {
        jobType: 'wan21-i2v',
        gpu: 'A100',
        script: '/plugins/video-gen/python/colab_wan21_i2v.py',
        inputPaths: ['/local/cover.png'],
        outputNames: ['clip-0.mp4'],
        remoteDir: '/content/kk-video',
        runDate: '20261126',
        timeoutMs: 600_000,
        ...overrides,
    };
}

/** Observed 2026-12-04 on a fresh VM: `colab upload` creates no parent directory and reports on stdout. */
const PROXY_TOKEN = 'eyJhbGciOiJFUzI1NiJ9.proxy-token-0463';
function colabUploadIntoMissingDir(remote: string) {
    return {
        code: 1,
        stdout: `[colab] Upload failed: 500 Server Error: Internal Server Error for url: https://8080-m-s-x.prod.colab.dev/api/contents${remote}?authuser=0&colab-runtime-proxy-token=${PROXY_TOKEN}\n`,
        stderr: '',
    };
}

function scratch(): { runProcess: RunProcess; calls: { argv: string[]; timeoutMs?: number }[]; outputs: () => string } {
    const outputs = mkdtempSync(join(tmpdir(), 'kk-colab-out-'));
    const calls: { argv: string[]; timeoutMs?: number }[] = [];
    const runProcess: RunProcess = async (argv, options) => {
        calls.push({ argv, ...(options?.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }) });
        if (argv[1] === 'exec') {
            return {
                code: 0,
                stdout: `booting\n${WORKER_RESULT_MARKER}{"cache":"drive","outputs":["/content/kk-video/clip-0.mp4"]}\n`,
                stderr: '',
            };
        }
        if (argv[1] === 'download') {
            writeFileSync(argv[3] as string, 'mp4');
            return { code: 0, stdout: '', stderr: '' };
        }
        if (argv[1] === 'upload' && dirname(argv[3] as string) !== '/content') {
            return colabUploadIntoMissingDir(argv[3] as string);
        }
        return { code: 0, stdout: '', stderr: '' };
    };
    return { runProcess, calls, outputs: () => outputs };
}

const deps = (harness: ReturnType<typeof scratch>, now?: () => number) => ({
    runProcess: harness.runProcess,
    fs,
    ledgerPath: join(harness.outputs(), 'works', 'colab-ccu-ledger.jsonl'),
    outputDir: harness.outputs(),
    now: now ?? (() => Date.parse('2026-11-27T12:00:00.000Z')),
    budgetLock: fakeBudgetLock().lock,
});

describe('frozen argv (step-0 spike)', () => {
    it('runs the worker in the selected session with a timeout and cache env', () => {
        const session = sessionName(job());
        const argv = buildColabArgv(job(), session);
        expect(argv.slice(0, 2)).toEqual([process.env.KK_COLAB_BIN ?? 'colab', 'exec']);
        expect(argv[argv.indexOf('--file') + 1]).toBe('/plugins/video-gen/python/colab_wan21_i2v.py');
        expect(argv[argv.indexOf('--session') + 1]).toBe(session);
        // A 600 000 ms job is 600 s; the CLI default (30 s) must never be inherited.
        expect(argv[argv.indexOf('--timeout') + 1]).toBe('600');
        expect(argv.join(' ')).toContain(`--env KK_COLAB_CACHE_DIR=${DEFAULT_COLAB_CACHE_DIR}`);
        expect(session).toMatch(/^kk-video-20261126-wan21-i2v-/);
    });

    it('carries extra env pairs and the CLI transfer verbs', () => {
        const argv = buildColabArgv(job({ env: { KK_WAN21_STEPS: '20' } }), 's1', '/drive/cache');
        expect(argv.join(' ')).toContain('--env KK_WAN21_STEPS=20');
        expect(argv.join(' ')).toContain('--env KK_COLAB_CACHE_DIR=/drive/cache');
        expect(buildDownloadArgv('s1', '/content/kk-video/clip-0.mp4', '/tmp/clip-0.mp4')).toEqual([
            process.env.KK_COLAB_BIN ?? 'colab',
            'download',
            '/content/kk-video/clip-0.mp4',
            '/tmp/clip-0.mp4',
            '--session',
            's1',
        ]);
        expect(buildStopArgv('s1')).toContain('stop');
        expect(buildStopArgv('s1')).toContain('s1');
    });
});

describe('per-stage timing and worker timings (0531 R2/R3)', () => {
    it('parses the worker bootstrap and inference lines, and never guesses', () => {
        const timing = parseMusetalkTiming(
            'musetalk: bootstrap ok\nenv ready after 145.2s\ninference done after 370.4s\n',
        );
        expect(timing).toEqual({ bootstrapSec: 145.2, inferenceSec: 225.2 });
        // Inference is measured from worker start, so Y alone is not the inference time.
        expect(parseMusetalkTiming('env ready after 100s\n').inferenceSec).toBeNull();
        expect(parseMusetalkTiming('env ready after 100s\n').bootstrapSec).toBe(100);
        expect(parseMusetalkTiming('inference done after 300s\n')).toEqual({
            bootstrapSec: null,
            inferenceSec: null,
        });
        expect(parseMusetalkTiming('no metrics here\n')).toEqual({ bootstrapSec: null, inferenceSec: null });
        // A clock that went backwards is unreadable, not a negative duration.
        expect(parseMusetalkTiming('env ready after 300s\ninference done after 200s\n').inferenceSec).toBeNull();
    });

    it('returns measured stage seconds and the worker log on success', async () => {
        const harness = scratch();
        let clock = 1_000;
        const runProcess: RunProcess = async (argv) => {
            harness.calls.push({ argv });
            // Each verb advances the fake clock by a distinct amount.
            clock += { new: 1_000, upload: 2_000, exec: 30_000, download: 4_000, stop: 500 }[argv[1] as string] ?? 0;
            if (argv[1] === 'exec') {
                return {
                    code: 0,
                    stdout: `${WORKER_RESULT_MARKER}{"cache":"drive","outputs":["/content/kk-video/clip-0.mp4"]}\n`,
                    stderr: 'env ready after 145.2s\ninference done after 370.4s\n',
                };
            }
            // The runner reads the downloaded file back; a missing one fails the job.
            if (argv[1] === 'download') writeFileSync(argv[3] as string, 'mp4');
            return { code: 0, stdout: '', stderr: '' };
        };
        const result = await runColabJob(job(), { ...deps(harness), runProcess, now: () => clock });
        expect(result.error ?? '').toBe('');
        expect(result.ok).toBe(true);
        expect(result.stageSec).toEqual({ allocate: 1, upload: 2, exec: 30, download: 4, stop: 0.5 });
        expect(parseMusetalkTiming(result.workerLog ?? '')).toEqual({ bootstrapSec: 145.2, inferenceSec: 225.2 });
    });

    it('measures the stages it reached on a failed job too', async () => {
        const harness = scratch();
        let clock = 1_000;
        const runProcess: RunProcess = async (argv) => {
            harness.calls.push({ argv });
            clock += { new: 1_000, upload: 1_000, exec: 5_000, stop: 500 }[argv[1] as string] ?? 0;
            return argv[1] === 'exec'
                ? { code: 1, stdout: '', stderr: 'CUDA out of memory' }
                : { code: 0, stdout: '', stderr: '' };
        };
        const result = await runColabJob(job(), { ...deps(harness), runProcess, now: () => clock });
        expect(result.ok).toBe(false);
        expect(Object.keys(result.stageSec ?? {}).sort()).toEqual(['allocate', 'exec', 'stop', 'upload']);
        expect(result.stageSec?.download).toBeUndefined();
        expect(result.workerLog).toBeUndefined();
    });
});

describe('worker log naming (0530 R4)', () => {
    it('keeps one log per presenter window and the legacy name for a single job', () => {
        expect(workerLogPath('/out', 'musetalk')).toBe(join('/out', 'colab-musetalk-worker.log'));
        expect(workerLogPath('/out', 'musetalk', '-1')).toBe(join('/out', 'colab-musetalk-worker-1.log'));
        expect(workerLogPath('/out', 'musetalk', '-2')).toBe(join('/out', 'colab-musetalk-worker-2.log'));
    });
});

describe('worker result parsing', () => {
    it('reads the last marker line and tolerates silence or junk', () => {
        expect(parseWorkerResult(`${WORKER_RESULT_MARKER}{"cache":"local"}`)).toEqual({ cache: 'local' });
        expect(parseWorkerResult('no marker here')).toBeNull();
        expect(parseWorkerResult(`${WORKER_RESULT_MARKER}not-json`)).toBeNull();
        expect(parseWorkerResult(`${WORKER_RESULT_MARKER}{"cache":"drive","outputs":["a","b"]}`)).toEqual({
            cache: 'drive',
            outputs: ['a', 'b'],
        });
    });

    it('keeps the H3 worker provenance typed and drops malformed fields', () => {
        const pin = '5f0d863aa0c52425ff27d48747bc45f9ab83c454';
        const line = `${WORKER_RESULT_MARKER}${JSON.stringify({
            cache: 'drive',
            outputs: ['/content/kk-video/clip-0.mp4'],
            comfyuiCommit: pin,
            comfyuiRuntimeCommit: null,
            modelCache: { verified: true, restored: 4 },
        })}`;
        expect(parseWorkerResult(line)?.provenance).toEqual({
            comfyuiCommit: pin,
            comfyuiRuntimeCommit: null,
            modelCache: { verified: true, restored: 4 },
        });
        const junk = `${WORKER_RESULT_MARKER}{"cache":"drive","comfyuiCommit":7,"modelCache":{"verified":"yes"}}`;
        expect(parseWorkerResult(junk)).toEqual({ cache: 'drive' });
    });
});

describe('runColabJob', () => {
    it('cleans up only the session assigned to each attempt for the same date and provider', async () => {
        const first = scratch();
        const second = scratch();
        const failedNew: RunProcess = async (argv) => {
            second.calls.push({ argv });
            return { code: argv[1] === 'new' ? 1 : 0, stdout: '', stderr: 'allocation refused' };
        };

        await runColabJob(job(), deps(first));
        await runColabJob(job(), { ...deps(second), runProcess: failedNew });

        const sessions = (harness: ReturnType<typeof scratch>) =>
            harness.calls.map(({ argv }) => argv[argv.indexOf('--session') + 1]);
        const firstSession = sessions(first)[0];
        const secondSession = sessions(second)[0];
        expect(firstSession).toMatch(/^kk-video-20261126-wan21-i2v-/);
        expect(secondSession).not.toBe(firstSession);
        expect(new Set(sessions(first))).toEqual(new Set([firstSession]));
        expect(sessions(second)).toEqual([secondSession, secondSession]);
        expect(second.calls.map(({ argv }) => argv[1])).toEqual(['new', 'stop']);
    });

    it('downloads the outputs, stops the session and appends a ledger line', async () => {
        const harness = scratch();
        const result = await runColabJob(job(), deps(harness));

        expect(result.ok).toBe(true);
        expect(result.outputs).toHaveLength(1);
        expect(result.cache).toBe('drive');
        expect(result.estimatedCcu).toBe(0);

        const programs = harness.calls.map((call) => call.argv[1]);
        // 0453 R2: no job type mounts Drive any more — the consent page was the cron blocker.
        expect(programs).toEqual(['new', 'upload', 'exec', 'download', 'stop']);
        // The local kill allowance rides the seam's deadline (R1).
        expect(harness.calls[2]?.timeoutMs).toBe(600_000 + LOCAL_KILL_GRACE_MS);
        // A live A100 allocation took 2m45s (2026-11-27); a 120s cap made every real Wan run fall back.
        expect(harness.calls[0]?.timeoutMs).toBe(COLAB_ALLOCATE_TIMEOUT_MS);
        expect(COLAB_ALLOCATE_TIMEOUT_MS).toBeGreaterThan(165_000);

        const lines = await ledgerLines(join(harness.outputs(), 'works', 'colab-ccu-ledger.jsonl'));
        // Task 0464 R5: one reservation before allocation and one settlement after teardown, both
        // keyed by the session the render actually used.
        expect(lines).toHaveLength(2);
        expect(lines[0]).toMatchObject({ gpu: 'A100', jobType: 'wan21-i2v', kind: 'reserve' });
        expect(lines[1]).toMatchObject({ kind: 'settle', status: 'ok' });
        expect(lines[0]?.ref).toBe(lines[1]?.ref);
        // The settle line is the DELTA against the reservation, so the pair cannot double-charge.
        expect(Number(lines[0]?.estimatedCcu)).toBeGreaterThan(0);
        expect(Number(lines[1]?.estimatedCcu)).toBeCloseTo(-Number(lines[0]?.estimatedCcu), 4);
    });

    it('uploads input media before executing the worker with VM-local arguments', async () => {
        const harness = scratch();
        const input = '/local/news cover.png';
        const result = await runColabJob(job({ inputPaths: [input] }), deps(harness));
        expect(result.ok).toBe(true);
        const [create, upload, execute, download, stop] = harness.calls.map((call) => call.argv);
        const session = create?.[3];
        expect(session).toMatch(/^kk-video-20261126-wan21-i2v-/);
        expect(create?.slice(1)).toEqual(['new', '--session', session, '--gpu', 'A100']);
        expect(upload?.slice(1, 4)).toEqual(['upload', input, '/content/kk-input-0.png']);
        expect(execute).toContain(
            'KK_COLAB_ARGS=["--images","/content/kk-input-0.png","--out-dir","/content/kk-video"]',
        );
        expect(download?.[2]).toBe('/content/kk-video/clip-0.mp4');
        expect(stop?.[1]).toBe('stop');
    });

    it('stages support files beside the worker before executing it', async () => {
        const harness = scratch();
        const support = ['/p/python/drive_client.py', '/p/python/comfyui-h3-models.json'];
        const result = await runColabJob(job({ supportPaths: support }), deps(harness));
        expect(result.ok).toBe(true);
        const programs = harness.calls.map((call) => call.argv);
        const uploads = programs.filter((argv) => argv[1] === 'upload').map((argv) => argv.slice(2, 4));
        expect(uploads).toContainEqual([support[0], '/content/drive_client.py']);
        expect(uploads).toContainEqual([support[1], '/content/comfyui-h3-models.json']);
        const execIndex = programs.findIndex((argv) => argv[1] === 'exec');
        expect(programs.findLastIndex((argv) => argv[1] === 'upload')).toBeLessThan(execIndex);
    });

    it('reports a failed upload from stdout without the session proxy token', async () => {
        const harness = scratch();
        const runProcess: RunProcess = async (argv) => {
            harness.calls.push({ argv });
            return argv[1] === 'upload'
                ? colabUploadIntoMissingDir('/content/x/y.png')
                : { code: 0, stdout: '', stderr: '' };
        };
        const result = await runColabJob(job(), { ...deps(harness), runProcess });
        expect(result.ok).toBe(false);
        expect(result.error).toContain('500 Server Error');
        expect(result.error).not.toContain(PROXY_TOKEN);
        expect(harness.calls.map((call) => call.argv[1]).at(-1)).toBe('stop');
    });

    it('keeps the cause line of a long CLI traceback, not its header', async () => {
        const harness = scratch();
        const traceback = `Traceback (most recent call last)\n${'  frame line in colab_cli/client.py\n'.repeat(40)}ColabRequestError: Failed to issue request POST https://colab.research.google.com/tun/m/assign?nbh=secret&accelerator=A100: Service Unavailable\n`;
        const runProcess: RunProcess = async (argv) => {
            harness.calls.push({ argv });
            return argv[1] === 'new' ? { code: 1, stdout: '', stderr: traceback } : { code: 0, stdout: '', stderr: '' };
        };
        const result = await runColabJob(job(), { ...deps(harness), runProcess });
        expect(result.error).toContain('Service Unavailable');
        expect(result.error).not.toContain('nbh=secret');
    });

    it('stops the session after a failed run and reports the cause', async () => {
        const harness = scratch();
        const runProcess: RunProcess = async (argv, options) => {
            harness.calls.push({ argv, ...(options?.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }) });
            if (argv[1] === 'exec') return { code: 1, stdout: '', stderr: 'CUDA out of memory' };
            return { code: 0, stdout: '', stderr: '' };
        };
        const result = await runColabJob(job(), { ...deps(harness), runProcess });
        expect(result.ok).toBe(false);
        expect(result.error).toContain('CUDA out of memory');
        expect(harness.calls.map((call) => call.argv[1])).toEqual(['new', 'upload', 'exec', 'stop']);
    });

    it('stops a session when input upload fails and never executes the worker', async () => {
        const harness = scratch();
        const runProcess: RunProcess = async (argv, options) => {
            if (argv[1] === 'upload') {
                harness.calls.push({ argv });
                return { code: 1, stdout: '', stderr: 'transfer failed' };
            }
            return harness.runProcess(argv, options);
        };
        const result = await runColabJob(job(), { ...deps(harness), runProcess });
        expect(result.ok).toBe(false);
        expect(result.error).toContain('transfer failed');
        expect(harness.calls.map((call) => call.argv[1])).toEqual(['new', 'upload', 'stop']);
    });

    it('reports a teardown refusal even when inference and download succeed', async () => {
        const harness = scratch();
        const runProcess: RunProcess = async (argv, options) =>
            argv[1] === 'stop'
                ? { code: 1, stdout: '', stderr: 'session stop refused' }
                : harness.runProcess(argv, options);
        const result = await runColabJob(job(), { ...deps(harness), runProcess });
        expect(result.ok).toBe(false);
        expect(result.error).toContain('session stop refused');
    });

    it('stops the session when the run times out, and records the timeout status', async () => {
        const harness = scratch();
        const runProcess: RunProcess = async (argv, options) => {
            harness.calls.push({ argv, ...(options?.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }) });
            if (argv[1] === 'exec') throw new Error('timeout: process group killed after 660000ms');
            return { code: 0, stdout: '', stderr: '' };
        };
        const result = await runColabJob(job(), { ...deps(harness), runProcess });
        expect(result.ok).toBe(false);
        expect(harness.calls.map((call) => call.argv[1])).toContain('stop');
        const lines = await ledgerLines(join(harness.outputs(), 'works', 'colab-ccu-ledger.jsonl'));
        // The settlement line keeps the attempt's own class, so a timeout is still auditable.
        expect(lines.at(-1)).toMatchObject({ kind: 'settle', status: 'timeout' });
    });

    it('refuses before launching when the rolling 30-day total is at the cap', async () => {
        const harness = scratch();
        const ledgerPath = join(harness.outputs(), 'works', 'colab-ccu-ledger.jsonl');
        await fs.ensureDir(join(harness.outputs(), 'works'));
        await fs.writeFile(
            ledgerPath,
            `${JSON.stringify({
                timestamp: '2026-11-20T00:00:00.000Z',
                gpu: 'A100',
                durationSec: 3600,
                estimatedCcu: 179,
                jobType: 'wan21-i2v',
                status: 'ok',
            })}\n`,
        );
        const result = await runColabJob(job(), { ...deps(harness), ledgerPath });

        expect(result.ok).toBe(false);
        expect(result.error).toContain('budget exhausted');
        // Zero invocations: the refusal happens before any spawn.
        expect(harness.calls).toHaveLength(0);
    });

    it('reports a missing worker result and a failed download as failures', async () => {
        const silent = scratch();
        const silentRun: RunProcess = async (argv, options) => {
            silent.calls.push({ argv, ...(options?.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }) });
            return { code: 0, stdout: 'booting only', stderr: '' };
        };
        const noResult = await runColabJob(job(), { ...deps(silent), runProcess: silentRun });
        expect(noResult.ok).toBe(false);
        expect(noResult.error).toContain('no KK_COLAB_RESULT');

        const broken = scratch();
        const brokenRun: RunProcess = async (argv, options) => {
            broken.calls.push({ argv, ...(options?.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }) });
            if (argv[1] === 'exec') {
                return { code: 0, stdout: `${WORKER_RESULT_MARKER}{"cache":"drive"}`, stderr: '' };
            }
            if (argv[1] === 'download') return { code: 1, stdout: '', stderr: 'no such file' };
            return { code: 0, stdout: '', stderr: '' };
        };
        const failedDownload = await runColabJob(job(), { ...deps(broken), runProcess: brokenRun });
        expect(failedDownload.ok).toBe(false);
        expect(failedDownload.error).toContain('download of clip-0.mp4 failed');
    });
});

// ── shared admission across video workflows (D91 R8, 0456) ───────────────────

const ledgerLines = async (path: string): Promise<Record<string, unknown>[]> => {
    if (!(await Bun.file(path).exists())) return [];
    return (await Bun.file(path).text())
        .split('\n')
        .filter((line) => line.trim() !== '')
        .map((line) => JSON.parse(line) as Record<string, unknown>);
};

describe('budget claim (R2)', () => {
    it('argues the claim through argv and parses both of its exits', () => {
        expect(
            buildLockAcquireArgv({
                kkBin: 'kk',
                dbPath: '/works/kk.db',
                name: BUDGET_LOCK_NAME,
                owner: 'session-1',
                ttlMs: 60_000,
            }),
        ).toEqual([
            'kk',
            'lock',
            'acquire',
            '--db',
            '/works/kk.db',
            '--name',
            'colab-video-budget',
            '--run',
            'session-1',
            '--ttl',
            '60000',
        ]);
        expect(
            buildLockReleaseArgv({ kkBin: 'kk', dbPath: '/works/kk.db', name: BUDGET_LOCK_NAME, owner: 'session-1' }),
        ).toEqual([
            'kk',
            'lock',
            'release',
            '--db',
            '/works/kk.db',
            '--name',
            'colab-video-budget',
            '--run',
            'session-1',
        ]);
        // Both outcomes exit 0, so the payload — not the exit code — is the result.
        expect(parseLockAcquire('{"acquired":true}\n')).toEqual({ acquired: true });
        expect(parseLockAcquire('{"skipped":"locked","holder":"run-7"}')).toEqual({ acquired: false, holder: 'run-7' });
        expect(parseLockAcquire('{"skipped":"locked"}')).toEqual({ acquired: false, holder: null });
        expect(parseLockAcquire('warning: legacy db\n')).toBeNull();
    });

    it('sizes the lease and the projection from the same bounded window', () => {
        const window = budgetWindowMs(600_000, LOCAL_KILL_GRACE_MS);
        expect(window).toBe(600_000 + LOCAL_KILL_GRACE_MS + TEARDOWN_CAP_MS + SETTLEMENT_ALLOWANCE_MS);
        expect(budgetLeaseTtlMs(600_000, LOCAL_KILL_GRACE_MS)).toBe(window + 2 * LOCK_OP_ALLOWANCE_MS);
        // The lease must outlive the window it guards, otherwise a slow teardown frees the claim early.
        expect(budgetLeaseTtlMs(600_000, LOCAL_KILL_GRACE_MS)).toBeGreaterThan(window);
    });

    it('refuses before allocation when another run holds the claim', async () => {
        const harness = scratch();
        const store = new Map([[BUDGET_LOCK_NAME, 'another-run']]);
        const result = await runColabJob(job(), { ...deps(harness), budgetLock: fakeBudgetLock(store).lock });

        expect(result.ok).toBe(false);
        expect(result.error).toContain('another-run');
        // Nothing launched and nothing was billed.
        expect(harness.calls.some((call) => call.argv[1] === 'new')).toBe(false);
        expect(await ledgerLines(join(harness.outputs(), 'works', 'colab-ccu-ledger.jsonl'))).toEqual([]);
    });

    it('serializes the reserve/settle critical sections without holding the claim for the render', async () => {
        // 0464 R5 changed the contract: the claim is held only for reserve and settle, so two
        // concurrent renders each reserve their own session instead of one being refused. The
        // ORDER is still serialized — a reservation is written before the next reader looks.
        const harness = scratch();
        const shared = fakeBudgetLock().lock;
        const first = runColabJob(job(), { ...deps(harness), budgetLock: shared });
        const second = runColabJob(job(), { ...deps(harness), budgetLock: shared });
        const results = await Promise.all([first, second]);

        expect(results.filter((result) => result.ok)).toHaveLength(2);
        expect(harness.calls.filter((call) => call.argv[1] === 'new')).toHaveLength(2);
        const lines = await ledgerLines(join(harness.outputs(), 'works', 'colab-ccu-ledger.jsonl'));
        // Two sessions → two reservations and two settlements, never a shared or doubled one.
        expect(lines.filter((line) => line.kind === 'reserve')).toHaveLength(2);
        expect(lines.filter((line) => line.kind === 'settle')).toHaveLength(2);
        expect(new Set(lines.map((line) => line.ref)).size).toBe(2);
        // The claim is free again once both renders settle.
        expect(shared.release({ name: BUDGET_LOCK_NAME, owner: 'nobody' })).resolves.toBe(false);
    });

    it('records one line for success, failure and timeout, and always releases', async () => {
        const cases = [
            {
                label: 'ok',
                exec: { code: 0, stdout: `${WORKER_RESULT_MARKER}{"cache":"drive"}`, stderr: '' },
                ok: true,
            },
            { label: 'failed', exec: { code: 1, stdout: '', stderr: 'muse failed' }, ok: false },
            { label: 'timeout', exec: { code: 0, stdout: '', stderr: 'colab job timed out after 600s' }, ok: false },
        ] as const;
        for (const entry of cases) {
            const harness = scratch();
            const lock = fakeBudgetLock();
            const runProcess: RunProcess = async (argv) => {
                if (argv[1] === 'exec') return { ...entry.exec };
                if (argv[1] === 'download') {
                    writeFileSync(argv[3] as string, 'mp4');
                }
                return { code: 0, stdout: '', stderr: '' };
            };
            const result = await runColabJob(job(), { ...deps(harness), runProcess, budgetLock: lock.lock });
            expect(`${entry.label}:${result.ok}`).toBe(`${entry.label}:${entry.ok}`);
            const lines = await ledgerLines(join(harness.outputs(), 'works', 'colab-ccu-ledger.jsonl'));
            // One reservation + one settlement per attempt, whatever the outcome was.
            expect(lines.map((line) => line.kind)).toEqual(['reserve', 'settle']);
            // The settlement line records the attempt's class: `ok` on success, `failed` for a
            // worker error (this case only REPORTS a timeout in stderr, it is not one).
            expect(lines[1]?.status).toBe(entry.label === 'ok' ? 'ok' : 'failed');
            // The claim is free again whatever the outcome was.
            expect(lock.store.has(BUDGET_LOCK_NAME)).toBe(false);
        }
    });

    it('reports a failed release instead of silently stranding the claim', async () => {
        const harness = scratch();
        const result = await runColabJob(job(), {
            ...deps(harness),
            budgetLock: {
                acquire: async () => ({ acquired: true }),
                release: async () => {
                    throw new Error('kk lock release failed (exit 1): db locked');
                },
            },
        });
        expect(result.ok).toBe(false);
        expect(result.error).toContain('could not be released');
        expect(result.error).toContain('db locked');
        // Nothing launched: the refusal is before allocation.
        expect(harness.calls.some((call) => call.argv[1] === 'new')).toBe(false);
    });

    it('drives the real kk lock client: acquire/release over argv, with refusals for failures', async () => {
        const calls: string[][] = [];
        const reply =
            (stdout: string, code = 0) =>
            async (argv: string[]) => {
                calls.push(argv);
                return { code, stdout: code === 0 ? stdout : '', stderr: code === 0 ? '' : 'kk: boom' };
            };

        const granted = createKkBudgetLock({
            runProcess: reply('{"acquired":true}\n'),
            dbPath: '/w/kk.db',
            kkBin: 'kk',
        });
        expect(await granted.acquire({ name: BUDGET_LOCK_NAME, owner: 'run-1', ttlMs: 60_000 })).toEqual({
            acquired: true,
        });
        expect(calls.at(-1)).toEqual(
            buildLockAcquireArgv({
                kkBin: 'kk',
                dbPath: '/w/kk.db',
                name: BUDGET_LOCK_NAME,
                owner: 'run-1',
                ttlMs: 60_000,
            }),
        );

        // A busy claim is a normal answer, not an error: the holder comes back for the refusal message.
        const busy = createKkBudgetLock({
            runProcess: reply('{"skipped":"locked","holder":"run-9"}'),
            dbPath: '/w/kk.db',
        });
        expect(await busy.acquire({ name: BUDGET_LOCK_NAME, owner: 'run-1', ttlMs: 1 })).toEqual({
            acquired: false,
            holder: 'run-9',
        });

        // Admitting a job on a broken guard would spend budget nobody can account for.
        const failed = createKkBudgetLock({ runProcess: reply('', 1), dbPath: '/w/kk.db' });
        await expect(failed.acquire({ name: BUDGET_LOCK_NAME, owner: 'r', ttlMs: 1 })).rejects.toThrow(
            /colab budget claim failed .*exit 1.*boom/,
        );
        const garbled = createKkBudgetLock({ runProcess: reply('warning: legacy db\n'), dbPath: '/w/kk.db' });
        await expect(garbled.acquire({ name: BUDGET_LOCK_NAME, owner: 'r', ttlMs: 1 })).rejects.toThrow(
            /printed no claim result/,
        );

        const released = createKkBudgetLock({ runProcess: reply('{"released":true}'), dbPath: '/w/kk.db' });
        expect(await released.release({ name: BUDGET_LOCK_NAME, owner: 'run-1' })).toBe(true);
        expect(calls.at(-1)).toEqual(
            buildLockReleaseArgv({ kkBin: 'kk', dbPath: '/w/kk.db', name: BUDGET_LOCK_NAME, owner: 'run-1' }),
        );
        // A stolen lease releases nothing (`released: false`), which is not an error.
        const stolen = createKkBudgetLock({ runProcess: reply('{"released":false}'), dbPath: '/w/kk.db' });
        expect(await stolen.release({ name: BUDGET_LOCK_NAME, owner: 'run-1' })).toBe(false);
        const releaseFailure = createKkBudgetLock({ runProcess: reply('', 2), dbPath: '/w/kk.db' });
        await expect(releaseFailure.release({ name: BUDGET_LOCK_NAME, owner: 'r' })).rejects.toThrow(
            /release failed .*exit 2/,
        );
    });
});

describe('H3 Drive credential delivery (0463 R1)', () => {
    it('uploads the Drive token to COLAB_DRIVE_TOKEN_PATH, forwards env, skips drivemount, and never leaks the secret', async () => {
        const harness = scratch();
        const sentinel = 'sentinel-secret-access-token-0463';
        const tokenPath = join(harness.outputs(), 'drive-token.json');
        writeFileSync(tokenPath, JSON.stringify({ access_token: sentinel }));
        const folderId = 'folder-0463-test';

        const result = await runColabJob(
            job({
                jobType: 'comfyui-minimax-h3',
                script: '/plugins/video-gen/python/colab_comfyui_h3.py',
                driveTokenPath: tokenPath,
                env: { KK_DRIVE_CACHE_FOLDER_ID: folderId },
            }),
            deps(harness),
        );
        expect(result.ok).toBe(true);

        const verbs = harness.calls.map((c) => c.argv[1]);
        expect(verbs).not.toContain('drivemount');

        const tokenUpload = harness.calls.find(
            (c) => c.argv[1] === 'upload' && c.argv[2] === tokenPath && c.argv[3] === COLAB_DRIVE_TOKEN_PATH,
        );
        expect(tokenUpload).toBeDefined();
        expect(COLAB_DRIVE_TOKEN_PATH).toBe('/content/kk-drive-token.json');

        const execCall = harness.calls.find((c) => c.argv[1] === 'exec');
        expect(execCall).toBeDefined();
        const execJoined = (execCall?.argv ?? []).join(' ');
        expect(execJoined).toContain(`--env KK_DRIVE_TOKEN_FILE=${COLAB_DRIVE_TOKEN_PATH}`);
        expect(execJoined).toContain(`--env KK_DRIVE_CACHE_FOLDER_ID=${folderId}`);

        const allArgv = harness.calls.map((c) => c.argv.join(' ')).join('\n');
        expect(allArgv).not.toContain(sentinel);
        expect(JSON.stringify(result)).not.toContain(sentinel);
        const ledger = await fs.readFile(join(harness.outputs(), 'works', 'colab-ccu-ledger.jsonl'));
        expect(ledger).not.toContain(sentinel);
    });
});

describe('no job type mounts Drive; Wan stages its manifest cache (0453 R2, AC3)', () => {
    it('never records drivemount, even when the cache dir is the Drive path', async () => {
        for (const [jobType, inputPaths] of [
            ['wan21-i2v', ['/local/cover.png']],
            ['musetalk', ['/local/portrait.png', '/local/audio.wav']],
            ['comfyui-minimax-h3', ['/local/cover.png']],
        ] as const) {
            const harness = scratch();
            const result = await runColabJob(job({ jobType, inputPaths }), deps(harness));
            expect(result.ok).toBe(true);
            expect(harness.calls.some((call) => call.argv.includes('drivemount'))).toBe(false);
            // The Drive-path cache env is still forwarded; the workers probe writability themselves.
            const execArgv = harness.calls.find((call) => call.argv[1] === 'exec')?.argv.join(' ') ?? '';
            expect(execArgv).toContain(`--env KK_COLAB_CACHE_DIR=${DEFAULT_COLAB_CACHE_DIR}`);
        }
    });

    it('uploads the Wan manifest, its support files and the Drive token before the worker, and forwards the env', async () => {
        const harness = scratch();
        const sentinel = 'sentinel-secret-access-token-0453';
        const tokenPath = join(harness.outputs(), 'drive-token.json');
        writeFileSync(tokenPath, JSON.stringify({ access_token: sentinel }));
        // The provider's own list (0492 AC3): the distill LoRA manifest travels with the base snapshot's.
        const support = WAN21_SUPPORT_FILES.map((name) => `/p/python/${name}`);
        const result = await runColabJob(
            job({ supportPaths: support, driveTokenPath: tokenPath, env: { KK_DRIVE_CACHE_FOLDER_ID: 'folder-0453' } }),
            deps(harness),
        );
        expect(result.ok).toBe(true);

        const uploads = harness.calls.filter((c) => c.argv[1] === 'upload').map((c) => c.argv.slice(2, 4));
        expect(uploads).toContainEqual([support[0], '/content/wan21-i2v-models.json']);
        expect(uploads).toContainEqual([support[1], '/content/comfyui_model_cache.py']);
        expect(uploads).toContainEqual([support[2], '/content/drive_client.py']);
        expect(uploads).toContainEqual([
            '/p/python/wan21-i2v-distill-lora.json',
            '/content/wan21-i2v-distill-lora.json',
        ]);
        expect(uploads).toContainEqual([tokenPath, COLAB_DRIVE_TOKEN_PATH]);

        const execIndex = harness.calls.findIndex((c) => c.argv[1] === 'exec');
        expect(harness.calls.findLastIndex((c) => c.argv[1] === 'upload')).toBeLessThan(execIndex);
        const execJoined = harness.calls[execIndex]?.argv.join(' ') ?? '';
        expect(execJoined).toContain(`--env KK_DRIVE_TOKEN_FILE=${COLAB_DRIVE_TOKEN_PATH}`);
        expect(execJoined).toContain('--env KK_DRIVE_CACHE_FOLDER_ID=folder-0453');
        expect(harness.calls.map((c) => c.argv.join(' ')).join('\n')).not.toContain(sentinel);
    });
});

describe('failed worker output is kept in full (0453 R3, AC5)', () => {
    // Longer than the 300-char excerpt the inline error keeps: only the log file can hold the frames.
    const LONG_STDERR = `${Array.from({ length: 120 }, (_, i) => `frame ${i}: traceback line\n`).join('')}RuntimeError: CUDA out of memory`;

    it('writes the complete stdout+stderr beside the outputs on a nonzero exec exit and names the log', async () => {
        const harness = scratch();
        const runProcess: RunProcess = async (argv, options) =>
            argv[1] === 'exec'
                ? { code: 1, stdout: 'loading weights\nstep 3/40\n', stderr: LONG_STDERR }
                : harness.runProcess(argv, options);
        const result = await runColabJob(
            job({ jobType: 'musetalk', inputPaths: ['/local/host.png', '/local/voice.wav'] }),
            { ...deps(harness), runProcess },
        );
        expect(result.ok).toBe(false);

        const logPath = join(harness.outputs(), 'colab-musetalk-worker.log');
        const log = await fs.readFile(logPath);
        expect(log).toContain('loading weights\nstep 3/40\n');
        expect(log).toContain(LONG_STDERR);
        expect(result.error).toContain(logPath);
        expect(result.error).toContain('CUDA out of memory');
        // The inline error carries only the bounded tail; the first frames live in the log alone.
        expect(result.error).not.toContain('frame 0: traceback line');
        expect((result.error ?? '').length).toBeLessThan(logPath.length + 400);
    });

    it('strips proxy-token query strings from the kept log, as the inline error does', async () => {
        const harness = scratch();
        const leak = 'GET https://colab.example/tun/m/proxy/abc?authuser=0&token=SECRET-PROXY-TOKEN failed';
        const runProcess: RunProcess = async (argv, options) =>
            argv[1] === 'exec' ? { code: 1, stdout: leak, stderr: leak } : harness.runProcess(argv, options);
        await runColabJob(job(), { ...deps(harness), runProcess });
        const log = await fs.readFile(join(harness.outputs(), 'colab-wan21-i2v-worker.log'));
        expect(log).not.toContain('SECRET-PROXY-TOKEN');
        expect(log).toContain('https://colab.example/tun/m/proxy/abc failed');
    });

    it('keeps the log when exec exits 0 without a result line, caps each stream at 1 MiB, and writes nothing on success', async () => {
        const harness = scratch();
        const stderr = 'x'.repeat(WORKER_LOG_MAX_BYTES + 5000);
        const runProcess: RunProcess = async (argv, options) =>
            argv[1] === 'exec' ? { code: 0, stdout: 'booting only', stderr } : harness.runProcess(argv, options);
        const result = await runColabJob(job(), { ...deps(harness), runProcess });
        expect(result.ok).toBe(false);
        const logPath = join(harness.outputs(), 'colab-wan21-i2v-worker.log');
        expect(result.error).toContain('no KK_COLAB_RESULT');
        expect(result.error).toContain(logPath);

        const log = await fs.readFile(logPath);
        expect(log).toContain('booting only');
        // Each stream keeps its own tail (the cause sits after the frames), so stdout survives a huge stderr.
        expect(log.startsWith('# colab worker log')).toBe(true);
        expect(log).toContain('…');
        expect(log.length).toBeLessThanOrEqual(2 * WORKER_LOG_MAX_BYTES + 200);

        const clean = scratch();
        expect((await runColabJob(job(), deps(clean))).ok).toBe(true);
        expect(await fs.exists(join(clean.outputs(), 'colab-wan21-i2v-worker.log'))).toBe(false);
    });

    it('caps by bytes without splitting a multi-byte character', async () => {
        // '中' is 3 bytes in UTF-8: the 1 MiB boundary falls inside one unless the cut skips its lead bytes.
        const harness = scratch();
        const stderr = `${'中'.repeat(Math.floor(WORKER_LOG_MAX_BYTES / 3) + 10)}\nRuntimeError: boom`;
        const runProcess: RunProcess = async (argv, options) =>
            argv[1] === 'exec' ? { code: 1, stdout: '', stderr } : harness.runProcess(argv, options);
        expect((await runColabJob(job(), { ...deps(harness), runProcess })).ok).toBe(false);

        // The section's own text: without the `…` marker and the closing newline the log template adds.
        const tail = (await fs.readFile(join(harness.outputs(), 'colab-wan21-i2v-worker.log')))
            .split('--- stderr ---\n')[1]
            ?.slice(1, -1);
        expect(tail?.endsWith('RuntimeError: boom')).toBe(true);
        expect(tail).not.toContain('\uFFFD');
        expect(new TextEncoder().encode(tail ?? '').length).toBeLessThanOrEqual(WORKER_LOG_MAX_BYTES);
    });

    it('still reports the worker failure when the log itself cannot be written', async () => {
        const harness = scratch();
        const runProcess: RunProcess = async (argv, options) =>
            argv[1] === 'exec'
                ? { code: 1, stdout: '', stderr: 'CUDA out of memory' }
                : harness.runProcess(argv, options);
        const diskFull = new Proxy(fs, {
            get: (target, key) =>
                key === 'writeFile'
                    ? async () => {
                          throw new Error('disk full');
                      }
                    : Reflect.get(target, key),
        }) as typeof fs;
        const result = await runColabJob(job(), { ...deps(harness), runProcess, fs: diskFull });
        expect(result.ok).toBe(false);
        expect(result.error).toContain('CUDA out of memory');
        expect(result.error).not.toContain('full worker log');
        // The plugin has no logger: the reason rides on the returned error, never a console line.
        expect(result.error).toContain(
            `worker log could not be written to ${join(harness.outputs(), 'colab-wan21-i2v-worker.log')}: disk full`,
        );
    });
});

// ── 0549 AC4: batched MuseTalk segments in one Colab session ─────────────────

describe('batched MuseTalk outputs in one session (0549 AC4)', () => {
    const batchJob = (overrides: Partial<ColabJob> = {}): ColabJob =>
        job({
            jobType: 'musetalk',
            gpu: 'T4',
            script: '/plugins/video-gen/python/colab_musetalk.py',
            inputPaths: ['/local/host.png', '/local/chunk-1.wav', '/local/chunk-2.wav', '/local/chunk-3.wav'],
            outputNames: ['standalone_presenter-1.mp4', 'standalone_presenter-2.mp4', 'standalone_presenter-3.mp4'],
            timeoutMs: 2_400_000,
            ...overrides,
        });

    it('rejects unpaired presenter audio before building argv or reserving a session', async () => {
        for (const invalid of [
            batchJob({ outputNames: ['only.mp4'] }),
            batchJob({ inputPaths: ['/local/host.png'], outputNames: [] }),
            batchJob({ inputPaths: ['/local/host.png', '/local/a.wav'], outputNames: ['a.mp4', 'b.mp4'] }),
            batchJob({ jobType: 'echomimic-v2' }),
        ]) {
            const harness = scratch();
            const options = deps(harness);
            expect(() => buildColabArgv(invalid, 'bad')).toThrow(/presenter/);
            const result = await runColabJob(invalid, options);
            expect(result.ok).toBe(false);
            expect(result.error).toContain('presenter');
            expect(result.estimatedCcu).toBe(0);
            expect(harness.calls).toHaveLength(0);
            expect(existsSync(options.ledgerPath)).toBe(false);
        }
    });

    it('pairs the portrait with numbered WAVs and ordered remote outputs under one allocation and stop', async () => {
        const harness = scratch();
        const result = await runColabJob(batchJob(), deps(harness));

        expect(result.ok).toBe(true);
        expect(result.outputs).toEqual([1, 2, 3].map((n) => join(harness.outputs(), `standalone_presenter-${n}.mp4`)));
        const verbs = harness.calls.map((call) => call.argv[1]);
        expect(verbs.filter((verb) => verb === 'new')).toHaveLength(1);
        expect(verbs.filter((verb) => verb === 'exec')).toHaveLength(1);
        expect(verbs.filter((verb) => verb === 'stop')).toHaveLength(1);
        expect(harness.calls.find((call) => call.argv[1] === 'new')?.argv.join(' ')).toContain('--gpu T4');
        expect(harness.calls.find((call) => call.argv[1] === 'exec')?.argv.join(' ')).toContain('--timeout 2400');

        const uploads = harness.calls.filter((call) => call.argv[1] === 'upload').map((call) => call.argv.slice(2, 4));
        expect(uploads).toEqual([
            ['/local/host.png', '/content/kk-input-0.png'],
            ['/local/chunk-1.wav', '/content/kk-input-1.wav'],
            ['/local/chunk-2.wav', '/content/kk-input-2.wav'],
            ['/local/chunk-3.wav', '/content/kk-input-3.wav'],
        ]);
        const execArgv = harness.calls.find((call) => call.argv[1] === 'exec')?.argv ?? [];
        const argsLine = execArgv.find((arg) => arg.startsWith('KK_COLAB_ARGS='));
        expect(JSON.parse((argsLine as string).slice('KK_COLAB_ARGS='.length))).toEqual([
            '--portrait',
            '/content/kk-input-0.png',
            '--audio',
            '/content/kk-input-1.wav',
            '--out',
            '/content/kk-video/presenter-1.mp4',
            '--audio',
            '/content/kk-input-2.wav',
            '--out',
            '/content/kk-video/presenter-2.mp4',
            '--audio',
            '/content/kk-input-3.wav',
            '--out',
            '/content/kk-video/presenter-3.mp4',
        ]);
        const downloads = harness.calls.filter((call) => call.argv[1] === 'download').map((call) => call.argv[2]);
        expect(downloads).toEqual([
            '/content/kk-video/presenter-1.mp4',
            '/content/kk-video/presenter-2.mp4',
            '/content/kk-video/presenter-3.mp4',
        ]);
        const lines = await ledgerLines(join(harness.outputs(), 'works', 'colab-ccu-ledger.jsonl'));
        expect(lines.map((line) => line.kind)).toEqual(['reserve', 'settle']);
    });

    it('fails safely on a missing output, deletes a stale local file first, and still stops the session', async () => {
        const harness = scratch();
        const stale = join(harness.outputs(), 'standalone_presenter-2.mp4');
        writeFileSync(stale, 'STALE');
        const runProcess: RunProcess = async (argv) => {
            harness.calls.push({ argv });
            if (argv[1] === 'exec') {
                return { code: 0, stdout: `${WORKER_RESULT_MARKER}{"cache":"drive"}`, stderr: '' };
            }
            if (argv[1] === 'download') {
                if ((argv[2] as string).endsWith('presenter-2.mp4')) {
                    return { code: 1, stdout: '', stderr: 'no such file' };
                }
                writeFileSync(argv[3] as string, 'mp4');
                return { code: 0, stdout: '', stderr: '' };
            }
            return { code: 0, stdout: '', stderr: '' };
        };
        const result = await runColabJob(batchJob(), { ...deps(harness), runProcess });
        expect(result.ok).toBe(false);
        expect(result.outputs).toEqual([]);
        expect(result.error).toContain('download of standalone_presenter-2.mp4 failed');
        expect(existsSync(stale)).toBe(false);
        expect(harness.calls.map((call) => call.argv[1]).at(-1)).toBe('stop');
    });

    it('rejects a download that exits 0 without writing a readable file', async () => {
        const harness = scratch();
        const runProcess: RunProcess = async (argv) => {
            harness.calls.push({ argv });
            if (argv[1] === 'exec') {
                return { code: 0, stdout: `${WORKER_RESULT_MARKER}{"cache":"drive"}`, stderr: '' };
            }
            if (argv[1] === 'download' && (argv[2] as string).endsWith('presenter-3.mp4')) {
                return { code: 0, stdout: '', stderr: '' };
            }
            if (argv[1] === 'download') {
                writeFileSync(argv[3] as string, 'mp4');
            }
            return { code: 0, stdout: '', stderr: '' };
        };
        const result = await runColabJob(batchJob(), { ...deps(harness), runProcess });
        expect(result.ok).toBe(false);
        expect(result.outputs).toEqual([]);
        expect(result.error).toContain('wrote no readable file');
        expect(result.error).toContain('standalone_presenter-3.mp4');
    });

    it('names numbered remote artifacts for batched presenter jobs and keeps presenter.mp4 for a single output', () => {
        expect(remoteArtifactName('musetalk', 0, 3)).toBe('presenter-1.mp4');
        expect(remoteArtifactName('musetalk', 2, 3)).toBe('presenter-3.mp4');
        expect(remoteArtifactName('musetalk', 0, 1)).toBe('presenter.mp4');
        expect(remoteArtifactName('echomimic-v2', 1, 2)).toBe('presenter-2.mp4');
        expect(remoteArtifactName('wan21-i2v', 1, 3)).toBe('clip-1.mp4');
        expect(() => remoteArtifactName('musetalk', -1)).toThrow(/non-negative integer/);
    });
});
