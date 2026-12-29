/**
 * Task 0577 — Serialize local voice and image generation on each host (AC1, R6).
 *
 * Heavy tier (scripts/test-suites.ts): real child processes race VoxCPM's resident worker and
 * direct H3 provider invocations against instrumented local model stubs. No real model, network
 * or operator lease path is touched; every process pins KK_LOCAL_GENERATION_LEASE_PATH at a
 * disposable fixture file.
 */

import { afterEach, describe, expect, test } from 'bun:test';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const REPO_ROOT = join(import.meta.dir, '..', '..');
const H3_LOCAL_URL = pathToFileURL(join(REPO_ROOT, 'plugins/generations/image-gen/src/providers/h3-local.ts')).href;
const LEASE_MODULE_URL = pathToFileURL(join(REPO_ROOT, 'packages/kk-core/src/local-generation-lease.ts')).href;
const VOX_ENTRY = join(REPO_ROOT, 'plugins/generations/voxcpm-tts/src/index.ts');
const BUN = process.execPath;

const fixtures: string[] = [];
const spawned: Bun.Subprocess[] = [];

afterEach(async () => {
    for (const proc of spawned.splice(0)) {
        if (proc.exitCode !== null) continue;
        try {
            proc.kill('SIGTERM');
        } catch {
            // already gone
        }
        const deadline = Date.now() + 2000;
        while (proc.exitCode === null && Date.now() < deadline) await Bun.sleep(20);
        if (proc.exitCode === null) {
            try {
                proc.kill('SIGKILL');
            } catch {
                // already gone
            }
            await proc.exited;
        }
    }
    while (fixtures.length > 0) {
        rmSync(fixtures.pop() as string, { recursive: true, force: true });
    }
});

interface Fixture {
    dir: string;
    leasePath: string;
    logPath: string;
    h3Wrapper: string;
    h3Driver: string;
    voxWorker: string;
    voxShim: string;
    voxProfile: string;
    forgeScript: string;
}

const H3_WRAPPER_TS = `
import { appendFileSync, writeFileSync } from 'node:fs';
const log = process.env.ADMISSION_EVENT_LOG ?? '';
const record = (phase, extra = {}) => {
    if (log !== '') appendFileSync(log, JSON.stringify({ kind: 'h3', phase, ts: Date.now(), pid: process.pid, ...extra }) + '\\n');
};
record('start');
const index = process.argv.indexOf('--output');
const output = index === -1 ? '' : (process.argv[index + 1] ?? '');
const ms = Number(process.env.H3_STUB_MS ?? '300');
await Bun.sleep(ms);
if (output !== '') writeFileSync(output, Uint8Array.from([137, 80, 78, 71, 79, 75]));
record('end');
process.exit(0);
`;

const VOX_WORKER_TS = `
import { appendFileSync, writeFileSync } from 'node:fs';
const log = process.env.ADMISSION_EVENT_LOG ?? '';
let ended = false;
const record = (phase: string, extra: Record<string, unknown> = {}) => {
    if (log !== '') appendFileSync(log, JSON.stringify({ kind: 'voxcpm', phase, ts: Date.now(), pid: process.pid, ...extra }) + '\\n');
};
const finish = (code = 0) => {
    if (!ended) {
        ended = true;
        record('end');
    }
    process.exit(code);
};
const mode = process.env.FAKE_VOX_MODE ?? 'ok';
if (mode === 'exit') process.exit(3);
process.on('SIGTERM', () => finish(0));
process.on('SIGINT', () => finish(0));
record('start');
function wavBytes(): Uint8Array {
    const rate = 48000;
    const samples = rate;
    const buf = new Uint8Array(44 + samples * 2);
    const view = new DataView(buf.buffer);
    const ascii = (off: number, text: string) => {
        for (let i = 0; i < text.length; i++) buf[off + i] = text.charCodeAt(i);
    };
    ascii(0, 'RIFF');
    view.setUint32(4, 36 + samples * 2, true);
    ascii(8, 'WAVE');
    ascii(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, rate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    ascii(36, 'data');
    view.setUint32(40, samples * 2, true);
    for (let i = 0; i < samples; i++) view.setInt16(44 + i * 2, i % 2 === 0 ? 3000 : -3000, true);
    return buf;
}
const decoder = new TextDecoder();
let buffer = '';
for await (const chunk of Bun.stdin.stream()) {
    buffer += decoder.decode(chunk as Uint8Array, { stream: true });
    let newline = buffer.indexOf('\\n');
    while (newline !== -1) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf('\\n');
        if (line.trim() === '') continue;
        const request = JSON.parse(line) as { id: number; op: string; dest?: string };
        if (request.op === 'health') {
            process.stdout.write(JSON.stringify({ id: request.id, ok: true }) + '\\n');
        } else {
            record('render', { id: request.id });
            const ms = Number(process.env.VOX_STUB_MS ?? '300');
            await Bun.sleep(ms);
            if (request.dest !== undefined) writeFileSync(request.dest, wavBytes());
            process.stdout.write(JSON.stringify({ id: request.id, ok: true, wav_path: request.dest, duration: 1 }) + '\\n');
        }
    }
}
finish(0);
`;

const H3_DRIVER_TS = `
import { createH3Local } from ${JSON.stringify(H3_LOCAL_URL)};
try {
    const result = await createH3Local().generate({ prompt: 'fixture', model: 'h3' });
    console.log(JSON.stringify({ ok: true, bytes: result.bytes.length, provider: result.provider }));
} catch (error: unknown) {
    const failure = error as { code?: string; reason?: string; message?: string };
    console.log(JSON.stringify({
        ok: false,
        code: failure.code ?? null,
        reason: failure.reason ?? null,
        message: failure.message ?? String(error),
    }));
    process.exitCode = 1;
}
`;

const FORGE_SCRIPT_TS = `
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { readBootId, readProcessStart } from ${JSON.stringify(LEASE_MODULE_URL)};
const [leasePath, pgidArg] = process.argv.slice(2);
const pgid = Number(pgidArg);
const bootId = await readBootId();
const groupStart = await readProcessStart(pgid);
if (groupStart === null) throw new Error('group leader not observable');
const now = new Date().toISOString();
writeFileSync(
    leasePath,
    JSON.stringify({
        schemaVersion: 1,
        token: 'dead-owner-' + randomBytes(4).toString('hex'),
        label: 'dead-owner',
        hostname: 'fixture',
        pid: 999998,
        start: 'gone-start',
        bootId,
        createdAt: now,
        heartbeatAt: now,
        group: { bootId, pgid, start: groupStart },
    }),
    { mode: 0o600 },
);
console.log('forged');
`;

function createFixture(): Fixture {
    const dir = mkdtempSync(join(tmpdir(), 'kk-local-admission-'));
    fixtures.push(dir);
    const leasePath = join(dir, 'local-generation.lease');
    const logPath = join(dir, 'events.jsonl');
    writeFileSync(logPath, '');

    const h3Dir = join(dir, 'h3');
    mkdirSync(join(h3Dir, '.venv', 'bin'), { recursive: true });
    writeFileSync(join(h3Dir, '.venv', 'bin', 'h3-image-mlx'), '#!/bin/sh\nexit 0\n');
    chmodSync(join(h3Dir, '.venv', 'bin', 'h3-image-mlx'), 0o755);
    const weights = join(h3Dir, 'weights');
    writeFileSync(join(h3Dir, '.env'), `H3_MODELS_DIR=${weights}\n`);
    for (const component of ['diffusion_models', 'text_encoders', 'vae']) {
        mkdirSync(join(weights, component), { recursive: true });
        writeFileSync(join(weights, component, 'model.safetensors'), 'weights');
    }
    writeFileSync(join(weights, 'tokenizer.json'), '{}');
    const h3Wrapper = join(h3Dir, 'h3gen.mjs');
    writeFileSync(h3Wrapper, `#!${BUN}\n${H3_WRAPPER_TS}`, { mode: 0o755 });
    const h3Driver = join(dir, 'run-h3.ts');
    writeFileSync(h3Driver, H3_DRIVER_TS);

    const voxWorker = join(dir, 'vox-worker.ts');
    writeFileSync(voxWorker, VOX_WORKER_TS);
    const shimDir = join(dir, 'shim');
    mkdirSync(shimDir, { recursive: true });
    const voxShim = join(shimDir, 'uv');
    writeFileSync(voxShim, `#!/bin/sh\nexec '${BUN}' '${voxWorker}'\n`, { mode: 0o755 });
    writeFileSync(join(dir, 'ref.wav'), 'fixture-reference');
    const voxProfile = join(dir, 'profiles.json');
    writeFileSync(
        voxProfile,
        JSON.stringify({
            profiles: [{ id: 'robin-news', name: 'robin-news', mode: 'reference', reference_wav_path: 'ref.wav' }],
        }),
    );
    const forgeScript = join(dir, 'forge-owner.ts');
    writeFileSync(forgeScript, FORGE_SCRIPT_TS);
    return { dir, leasePath, logPath, h3Wrapper, h3Driver, voxWorker, voxShim, voxProfile, forgeScript };
}

function tempSubdir(fixture: Fixture, name: string): string {
    const path = join(fixture.dir, `tmp-${name}`);
    mkdirSync(path, { recursive: true });
    return path;
}

function baseEnv(fixture: Fixture, tmp: string, extra: Record<string, string> = {}): Record<string, string> {
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env)) {
        if (value !== undefined) env[key] = value;
    }
    return {
        ...env,
        TMPDIR: tmp,
        ADMISSION_EVENT_LOG: fixture.logPath,
        KK_LOCAL_GENERATION_LEASE_PATH: fixture.leasePath,
        ...extra,
    };
}

function track(proc: Bun.Subprocess): Bun.Subprocess {
    spawned.push(proc);
    return proc;
}

function spawnTracked(
    command: string[],
    options: { cwd?: string; env: Record<string, string>; stdout?: 'pipe'; stderr?: 'pipe' },
): { proc: Bun.Subprocess; stdout: Promise<string>; stderr: Promise<string> } {
    const proc = track(
        Bun.spawn(command, {
            cwd: options.cwd,
            env: options.env,
            stdout: options.stdout ?? 'pipe',
            stderr: options.stderr ?? 'pipe',
        }),
    );
    return {
        proc,
        stdout: new Response(proc.stdout as ReadableStream<Uint8Array>).text(),
        stderr: new Response(proc.stderr as ReadableStream<Uint8Array>).text(),
    };
}

interface ChildRun {
    exitCode: number;
    stdout: string;
    stderr: string;
    pid: number;
}

async function runChild(command: string[], options: { cwd?: string; env: Record<string, string> }): Promise<ChildRun> {
    const child = spawnTracked(command, options);
    const exitCode = await child.proc.exited;
    return { exitCode, stdout: await child.stdout, stderr: await child.stderr, pid: child.proc.pid };
}

function runH3(
    fixture: Fixture,
    options: { queueMs: string; stubMs: string; extra?: Record<string, string>; cwd?: string },
): Promise<ChildRun> {
    const tmp = tempSubdir(fixture, `h3-${Math.random().toString(16).slice(2)}`);
    return runChild([BUN, fixture.h3Driver], {
        cwd: options.cwd ?? fixture.dir,
        env: baseEnv(fixture, tmp, {
            H3_IMAGE_MLX_BIN: fixture.h3Wrapper,
            H3_LOCAL_QUEUE_MS: options.queueMs,
            H3_STUB_MS: options.stubMs,
            ...(options.extra ?? {}),
        }),
    });
}

interface VoxRunOptions {
    docCount: number;
    stubMs: string;
    mode?: 'ok' | 'exit';
    cwd?: string;
}

function voxArgs(fixture: Fixture, docCount: number): { args: string[]; outputs: string[] } {
    const outputs = Array.from({ length: docCount }, (_, index) => join(fixture.dir, `vox-out-${index}.json`));
    if (docCount === 1) {
        const docs = join(fixture.dir, 'vox-docs.json');
        writeFileSync(
            docs,
            JSON.stringify([
                {
                    id: 'd1',
                    sourceUri: 'https://example.com/plain',
                    title: 'Daily',
                    body: '你好世界。这是一条新闻播报。',
                    metadata: { voiceProfile: 'robin-news' },
                },
            ]),
        );
        return { args: ['--in', docs, '--out', outputs[0] as string], outputs };
    }
    const entries: { in: string; out: string }[] = [];
    for (let index = 0; index < docCount; index++) {
        const docs = join(fixture.dir, `vox-docs-${index}.json`);
        writeFileSync(
            docs,
            JSON.stringify([
                {
                    id: `d${index}`,
                    sourceUri: `https://example.com/plain-${index}`,
                    title: 'Daily',
                    body: '你好世界。这是一条新闻播报。',
                    metadata: { voiceProfile: 'robin-news' },
                },
            ]),
        );
        entries.push({ in: docs, out: outputs[index] as string });
    }
    const manifest = join(fixture.dir, 'vox-batch.json');
    writeFileSync(manifest, JSON.stringify(entries));
    return { args: ['--batch', manifest], outputs };
}

function runVoxPlugin(fixture: Fixture, options: VoxRunOptions): Promise<ChildRun> {
    const { args } = voxArgs(fixture, options.docCount);
    const tmp = tempSubdir(fixture, `vox-${Math.random().toString(16).slice(2)}`);
    const path = `${join(fixture.dir, 'shim')}${delimiter}${process.env.PATH ?? ''}`;
    return runChild([BUN, VOX_ENTRY, ...args], {
        cwd: options.cwd ?? fixture.dir,
        env: baseEnv(fixture, tmp, {
            PATH: path,
            VOXCPM_DEVICE: 'cpu',
            VOXCPM_PROFILES_PATH: fixture.voxProfile,
            KK_LOCAL_GENERATION_LEASE_WAIT_MS: '15000',
            VOX_STUB_MS: options.stubMs,
            FAKE_VOX_MODE: options.mode ?? 'ok',
        }),
    });
}

function spawnVoxPlugin(
    fixture: Fixture,
    options: VoxRunOptions,
): { child: ReturnType<typeof spawnTracked>; outputs: string[] } {
    const { args, outputs } = voxArgs(fixture, options.docCount);
    const tmp = tempSubdir(fixture, `vox-${Math.random().toString(16).slice(2)}`);
    const path = `${join(fixture.dir, 'shim')}${delimiter}${process.env.PATH ?? ''}`;
    const child = spawnTracked([BUN, VOX_ENTRY, ...args], {
        cwd: options.cwd ?? fixture.dir,
        env: baseEnv(fixture, tmp, {
            PATH: path,
            VOXCPM_DEVICE: 'cpu',
            VOXCPM_PROFILES_PATH: fixture.voxProfile,
            KK_LOCAL_GENERATION_LEASE_WAIT_MS: '15000',
            VOX_STUB_MS: options.stubMs,
            FAKE_VOX_MODE: options.mode ?? 'ok',
        }),
    });
    return { child, outputs };
}

function spawnH3(
    fixture: Fixture,
    options: { queueMs: string; stubMs: string; extra?: Record<string, string> },
): ReturnType<typeof spawnTracked> {
    const tmp = tempSubdir(fixture, `h3-${Math.random().toString(16).slice(2)}`);
    return spawnTracked([BUN, fixture.h3Driver], {
        cwd: fixture.dir,
        env: baseEnv(fixture, tmp, {
            H3_IMAGE_MLX_BIN: fixture.h3Wrapper,
            H3_LOCAL_QUEUE_MS: options.queueMs,
            H3_STUB_MS: options.stubMs,
            ...(options.extra ?? {}),
        }),
    });
}

interface EventRecord {
    kind: string;
    phase: string;
    ts: number;
    pid: number;
    id?: number;
}

function readEvents(fixture: Fixture): EventRecord[] {
    const text = readFileSync(fixture.logPath, 'utf8');
    return text
        .split('\n')
        .filter((line) => line.trim() !== '')
        .map((line) => JSON.parse(line) as EventRecord);
}

async function waitFor(predicate: () => boolean, label: string, timeoutMs = 10_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        if (predicate()) return;
        await Bun.sleep(20);
    }
    throw new Error(`timed out waiting for ${label}`);
}

async function waitForEvent(
    fixture: Fixture,
    predicate: (event: EventRecord) => boolean,
    label: string,
): Promise<EventRecord> {
    let found: EventRecord | undefined;
    await waitFor(() => {
        found = readEvents(fixture).find(predicate);
        return found !== undefined;
    }, label);
    if (found === undefined) throw new Error(`missing ${label}`);
    return found;
}

interface ChildInterval {
    kind: string;
    pid: number;
    startMs: number;
    endMs: number;
}

function childIntervals(events: EventRecord[]): ChildInterval[] {
    const starts = new Map<string, EventRecord>();
    const intervals: ChildInterval[] = [];
    for (const event of events) {
        if (event.kind !== 'h3' && event.kind !== 'voxcpm') continue;
        if (event.phase !== 'start' && event.phase !== 'end') continue;
        const key = `${event.kind}:${event.pid}`;
        if (event.phase === 'start') {
            starts.set(key, event);
            continue;
        }
        const start = starts.get(key);
        if (start !== undefined && event.ts >= start.ts) {
            intervals.push({ kind: event.kind, pid: event.pid, startMs: start.ts, endMs: event.ts });
            starts.delete(key);
        }
    }
    return intervals.sort((a, b) => a.startMs - b.startMs);
}

function expectNoOverlap(intervals: ChildInterval[]): void {
    for (let index = 1; index < intervals.length; index++) {
        const previous = intervals[index - 1] as ChildInterval;
        const current = intervals[index] as ChildInterval;
        expect(current.startMs).toBeGreaterThanOrEqual(previous.endMs);
    }
}

interface LeaseInterval {
    token: string;
    ownerPid: number;
    startMs: number;
    endMs: number;
}

function startLeaseMonitor(leasePath: string) {
    const intervals: LeaseInterval[] = [];
    let current: LeaseInterval | undefined;
    const sample = () => {
        const now = Date.now();
        let record: { token?: unknown; pid?: unknown };
        try {
            record = JSON.parse(readFileSync(leasePath, 'utf8')) as { token?: unknown; pid?: unknown };
        } catch {
            if (current !== undefined) {
                current.endMs = Math.max(current.endMs, now);
                current = undefined;
            }
            return;
        }
        if (typeof record.token !== 'string' || typeof record.pid !== 'number') return;
        if (current?.token === record.token) {
            current.endMs = Math.max(current.endMs, now);
            return;
        }
        if (current !== undefined) current.endMs = Math.max(current.endMs, now);
        current = { token: record.token, ownerPid: record.pid, startMs: now, endMs: now };
        intervals.push(current);
    };
    sample();
    const timer = setInterval(sample, 5);
    return {
        intervals,
        stop(): LeaseInterval[] {
            clearInterval(timer);
            sample();
            if (current !== undefined) current.endMs = Math.max(current.endMs, Date.now());
            return intervals;
        },
    };
}

function expectMonotonicLeases(intervals: LeaseInterval[]): void {
    for (let index = 1; index < intervals.length; index++) {
        const previous = intervals[index - 1] as LeaseInterval;
        const current = intervals[index] as LeaseInterval;
        expect(current.startMs).toBeGreaterThanOrEqual(previous.endMs);
        expect(current.token).not.toBe(previous.token);
    }
}

function leaseRecord(leasePath: string): { token: string; pid: number; group: { pgid: number } | null } {
    return JSON.parse(readFileSync(leasePath, 'utf8')) as {
        token: string;
        pid: number;
        group: { pgid: number } | null;
    };
}

async function groupGone(pgid: number, timeoutMs = 8000): Promise<void> {
    await waitFor(
        () => {
            try {
                process.kill(-pgid, 0);
                return false;
            } catch {
                return true;
            }
        },
        `group ${pgid} exit`,
        timeoutMs,
    );
}

async function processGone(pid: number, timeoutMs = 5000): Promise<void> {
    await waitFor(
        () => {
            try {
                process.kill(pid, 0);
                return false;
            } catch {
                return true;
            }
        },
        `pid ${pid} exit`,
        timeoutMs,
    );
}

describe('daily local generation admission (0577 AC1)', () => {
    test('resident VoxCPM batch and direct H3 stages serialize with monotonic lease and child intervals', async () => {
        const fixture = createFixture();
        const monitor = startLeaseMonitor(fixture.leasePath);
        try {
            // Out-of-tree cwd and separate TMPDIRs: the host lease must not depend on either.
            const otherCwd = join(fixture.dir, 'cwd-other');
            mkdirSync(otherCwd, { recursive: true });
            const vox = spawnVoxPlugin(fixture, { docCount: 2, stubMs: '500', cwd: otherCwd });
            const firstRender = await waitForEvent(
                fixture,
                (event) => event.kind === 'voxcpm' && event.phase === 'render',
                'first VoxCPM render',
            );
            const h3A = spawnH3(fixture, { queueMs: '15000', stubMs: '300' });
            const h3B = spawnH3(fixture, { queueMs: '15000', stubMs: '300' });
            const [voxCode, h3AExit, h3BExit] = await Promise.all([
                vox.child.proc.exited,
                h3A.proc.exited,
                h3B.proc.exited,
            ]);
            const [h3AOut, h3BOut, h3AErr, h3BErr] = await Promise.all([
                h3A.stdout,
                h3B.stdout,
                h3A.stderr,
                h3B.stderr,
            ]);
            expect(voxCode, await vox.child.stderr).toBe(0);
            expect(h3AExit, h3AErr).toBe(0);
            expect(h3BExit, h3BErr).toBe(0);
            expect(JSON.parse(h3AOut.trim().split('\n').at(-1) as string)).toMatchObject({ ok: true, bytes: 6 });
            expect(JSON.parse(h3BOut.trim().split('\n').at(-1) as string)).toMatchObject({ ok: true, bytes: 6 });

            // Voice and image artifacts stayed local to the fixture.
            for (const output of vox.outputs) {
                expect(existsSync(output)).toBe(true);
                const content = JSON.parse(readFileSync(output, 'utf8')) as { metadata?: { audioPath?: string } };
                expect(content.metadata?.audioPath).toBe(output.replace(/\.json$/, '.wav'));
                expect(existsSync(content.metadata?.audioPath as string)).toBe(true);
            }

            const events = readEvents(fixture);
            expect(events.every((event) => event.kind === 'h3' || event.kind === 'voxcpm')).toBe(true);
            // One resident VoxCPM worker served both renders; the grant never switched between them.
            expect(events.filter((event) => event.kind === 'voxcpm' && event.phase === 'start')).toHaveLength(1);
            expect(events.filter((event) => event.kind === 'voxcpm' && event.phase === 'end')).toHaveLength(1);
            const renders = events.filter((event) => event.kind === 'voxcpm' && event.phase === 'render');
            expect(renders).toHaveLength(2);
            expect(renders[1]?.ts).toBeGreaterThanOrEqual(firstRender.ts);

            const heavy = childIntervals(events);
            expect(heavy).toHaveLength(3);
            expectNoOverlap(heavy);

            const leases = monitor.stop();
            expectMonotonicLeases(leases);
            expect(leases).toHaveLength(heavy.length);
            for (let index = 0; index < leases.length; index++) {
                const lease = leases[index] as LeaseInterval;
                const child = heavy[index] as ChildInterval;
                expect(lease.startMs).toBeLessThanOrEqual(child.startMs + 75);
                expect(lease.endMs).toBeGreaterThanOrEqual(child.endMs - 75);
            }
            const voxLease = leases.find(
                (lease) => lease.ownerPid === vox.child.proc.pid && lease.endMs >= (renders.at(-1)?.ts ?? 0),
            );
            expect(voxLease).toBeDefined();
            expect(voxLease?.startMs).toBeLessThanOrEqual(firstRender.ts + 75);
        } finally {
            monitor.stop();
        }
    }, 60_000);

    test('a live resident lease returns a contention reason and is never stolen', async () => {
        const fixture = createFixture();
        const monitor = startLeaseMonitor(fixture.leasePath);
        try {
            const vox = spawnVoxPlugin(fixture, { docCount: 1, stubMs: '1500' });
            await waitForEvent(fixture, (event) => event.kind === 'voxcpm' && event.phase === 'render', 'vox render');
            const before = leaseRecord(fixture.leasePath);
            expect(before.pid).toBe(vox.child.proc.pid);

            const contention = await runH3(fixture, { queueMs: '250', stubMs: '200' });
            expect(contention.exitCode).not.toBe(0);
            const block = JSON.parse(contention.stdout.trim().split('\n').at(-1) as string) as {
                ok: boolean;
                code: string;
                reason: string;
                message: string;
            };
            expect(block.ok).toBe(false);
            expect(block.code).toBe('local-generation-contention');
            expect(block.reason).toBe('contention');
            expect(block.message).toContain('local-generation-contention');
            expect(block.message).toContain('GPU queue timed out');
            // The live lease is untouched and the resident worker keeps running.
            expect(leaseRecord(fixture.leasePath).token).toBe(before.token);
            expect(() => process.kill(before.pid, 0)).not.toThrow();

            expect(await vox.child.proc.exited, await vox.child.stderr).toBe(0);
            const after = await runH3(fixture, { queueMs: '5000', stubMs: '200' });
            expect(after.exitCode, after.stderr).toBe(0);

            const heavy = childIntervals(readEvents(fixture));
            expect(heavy).toHaveLength(2);
            expectNoOverlap(heavy);
            const leases = monitor.stop();
            expectMonotonicLeases(leases);
            expect(leases).toHaveLength(2);
            expect((leases[0] as LeaseInterval).ownerPid).toBe(vox.child.proc.pid);
            expect((leases[1] as LeaseInterval).ownerPid).toBe(after.pid);
        } finally {
            monitor.stop();
        }
    }, 60_000);

    test('a dead owner with a live group times out without killing a stale pid, then recovers after exit', async () => {
        const fixture = createFixture();
        const sleeper = track(Bun.spawn(['sleep', '30'], { detached: true, stdio: ['ignore', 'ignore', 'ignore'] }));
        let killed = false;
        try {
            const forge = await runChild([BUN, fixture.forgeScript, fixture.leasePath, String(sleeper.pid)], {
                cwd: fixture.dir,
                env: baseEnv(fixture, tempSubdir(fixture, 'forge')),
            });
            expect(forge.exitCode, forge.stderr).toBe(0);
            const forged = leaseRecord(fixture.leasePath);

            const timedOut = await runH3(fixture, { queueMs: '300', stubMs: '200' });
            expect(timedOut.exitCode).not.toBe(0);
            const block = JSON.parse(timedOut.stdout.trim().split('\n').at(-1) as string) as {
                ok: boolean;
                code: string;
                reason: string;
                message: string;
            };
            expect(block.ok).toBe(false);
            expect(block.code).toBe('local-generation-timeout');
            expect(block.reason).toBe('timeout');
            expect(block.message).toContain('still alive');
            expect(leaseRecord(fixture.leasePath).token).toBe(forged.token);
            expect(() => process.kill(sleeper.pid, 0)).not.toThrow();

            process.kill(-sleeper.pid, 'SIGKILL');
            killed = true;
            await sleeper.exited;
            await groupGone(sleeper.pid);
            const recovered = spawnH3(fixture, { queueMs: '5000', stubMs: '400' });
            await waitForEvent(fixture, (event) => event.kind === 'h3' && event.phase === 'start', 'h3 start');
            const reclaimed = leaseRecord(fixture.leasePath);
            expect(reclaimed.token).not.toBe(forged.token);
            expect(reclaimed.pid).toBe(recovered.proc.pid);
            expect(await recovered.proc.exited, await recovered.stderr).toBe(0);
            await waitFor(() => !existsSync(fixture.leasePath), 'lease release after timeout recovery');
        } finally {
            if (!killed) {
                try {
                    process.kill(-sleeper.pid, 'SIGKILL');
                } catch {
                    // already gone
                }
            }
        }
    }, 60_000);

    test('killing an owner recovers dead ownership after the wrapper group exits', async () => {
        const fixture = createFixture();
        const monitor = startLeaseMonitor(fixture.leasePath);
        try {
            const first = spawnH3(fixture, { queueMs: '15000', stubMs: '5000' });
            const startEvent = await waitForEvent(
                fixture,
                (event) => event.kind === 'h3' && event.phase === 'start',
                'h3 start',
            );
            const lease = leaseRecord(fixture.leasePath);
            expect(lease.pid).toBe(first.proc.pid);
            expect(lease.group?.pgid).toBeDefined();
            const pgid = (lease.group as { pgid: number }).pgid;

            process.kill(first.proc.pid, 'SIGKILL');
            await first.proc.exited;
            await groupGone(pgid);
            await processGone(startEvent.pid);
            expect(leaseRecord(fixture.leasePath).token).toBe(lease.token);

            const replacement = spawnH3(fixture, { queueMs: '5000', stubMs: '400' });
            await waitFor(
                () => readEvents(fixture).filter((event) => event.kind === 'h3' && event.phase === 'start').length >= 2,
                'replacement h3 start',
            );
            const reclaimed = leaseRecord(fixture.leasePath);
            expect(reclaimed.token).not.toBe(lease.token);
            expect(reclaimed.pid).toBe(replacement.proc.pid);
            expect(await replacement.proc.exited, await replacement.stderr).toBe(0);

            const events = readEvents(fixture);
            const intervals = childIntervals(events);
            expect(intervals).toHaveLength(1);
            expect(intervals[0]).toMatchObject({ kind: 'h3' });
            const leases = monitor.stop();
            expectMonotonicLeases(leases);
            expect(leases.at(-1)?.ownerPid).toBe(replacement.proc.pid);
        } finally {
            monitor.stop();
        }
    }, 60_000);

    test('cancellation reaps the group and releases the lease for the next stage', async () => {
        const fixture = createFixture();
        const monitor = startLeaseMonitor(fixture.leasePath);
        try {
            const cancelled = spawnH3(fixture, { queueMs: '15000', stubMs: '5000' });
            const startEvent = await waitForEvent(
                fixture,
                (event) => event.kind === 'h3' && event.phase === 'start',
                'h3 start before cancellation',
            );
            const pgid = (leaseRecord(fixture.leasePath).group as { pgid: number }).pgid;
            process.kill(cancelled.proc.pid, 'SIGTERM');
            await cancelled.proc.exited;
            await groupGone(pgid);
            await processGone(startEvent.pid);
            await waitFor(() => !existsSync(fixture.leasePath), 'lease release after cancellation');

            const next = await runH3(fixture, { queueMs: '3000', stubMs: '200' });
            expect(next.exitCode, next.stderr).toBe(0);
            const heavy = childIntervals(readEvents(fixture));
            expect(heavy).toHaveLength(1);
            const leases = monitor.stop();
            expectMonotonicLeases(leases);
            expect(leases.at(-1)?.ownerPid).toBe(next.pid);
        } finally {
            monitor.stop();
        }
    }, 60_000);

    test('failed VoxCPM startup releases the lease and cancellation reaps its resident worker', async () => {
        const fixture = createFixture();
        const monitor = startLeaseMonitor(fixture.leasePath);
        try {
            const failed = await runVoxPlugin(fixture, { docCount: 1, stubMs: '200', mode: 'exit' });
            expect(failed.exitCode).not.toBe(0);
            await waitFor(() => !existsSync(fixture.leasePath), 'lease release after failed startup');
            expect(readEvents(fixture).filter((event) => event.kind === 'voxcpm')).toHaveLength(0);

            const afterFailure = await runH3(fixture, { queueMs: '3000', stubMs: '200' });
            expect(afterFailure.exitCode, afterFailure.stderr).toBe(0);

            const resident = spawnVoxPlugin(fixture, { docCount: 1, stubMs: '5000' });
            const voxStart = await waitForEvent(
                fixture,
                (event) => event.kind === 'voxcpm' && event.phase === 'start',
                'vox worker start',
            );
            await waitForEvent(fixture, (event) => event.kind === 'voxcpm' && event.phase === 'render', 'vox render');
            expect(leaseRecord(fixture.leasePath).pid).toBe(resident.child.proc.pid);
            process.kill(resident.child.proc.pid, 'SIGTERM');
            await resident.child.proc.exited;
            await processGone(voxStart.pid);
            await waitFor(() => !existsSync(fixture.leasePath), 'lease release after VoxCPM cancellation');

            const afterCancel = await runH3(fixture, { queueMs: '3000', stubMs: '200' });
            expect(afterCancel.exitCode, afterCancel.stderr).toBe(0);
            const heavy = childIntervals(readEvents(fixture));
            expect(heavy.every((interval) => interval.kind === 'voxcpm' || interval.kind === 'h3')).toBe(true);
            expectNoOverlap(heavy);
            const leases = monitor.stop();
            expectMonotonicLeases(leases);
            expect(leases.at(-1)?.ownerPid).toBe(afterCancel.pid);
        } finally {
            monitor.stop();
        }
    }, 60_000);
});
