/**
 * B81 / 0587 — durable generation jobs for voice and image, keyed submits and the job identity
 * snapshot (the MCP surface is task 0590).
 *
 * Runs the real CLI entry and its detached supervisor against stub plugins in a temporary works
 * root with a temporary HOME/config; no provider keys exist, so nothing can spend.
 *
 * Failure list first:
 * 1. voice or image jobs are not accepted or reach the wrong plugin;
 * 2. an image snapshot stores the pre-route request, or re-resolves the route on a retry;
 * 3. a repeated key starts a second render, or a changed request/engine/route/output is accepted;
 * 4. --key / SPUR_JOB_KEY conflicts, missing keys or misplaced options are not exit 2;
 * 5. video-gen arguments, request hash, snapshot or output shape change;
 * 6. child output over a pipe buffer stalls the supervisor.
 */
import { afterAll, describe, expect, it } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { openStore } from '@gobing-ai/kk-store';
import type { PipeProcess } from '@gobing-ai/ts-runtime';
import { JobUsageError, submitJob } from '../src/job';
import { superviseJob } from '../src/job-supervisor';
import { LOCAL_SLOT, takeDailySlot } from '../src/local-slot';

const REPO = resolve(import.meta.dir, '../../..');
const CLI = join(REPO, 'apps/cli/src/index.ts');

const roots: string[] = [];
afterAll(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function stubPlugin(plugins: string, name: string, options: { big?: boolean; holdMs?: number } = {}): void {
    const dir = join(plugins, 'generations', name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
        join(dir, 'plugin.json'),
        JSON.stringify({ name, kind: 'generator', entry: 'entry.ts', version: '0.0.1' }),
    );
    const big = options.big === true;
    const holdMs = options.holdMs ?? 0;
    writeFileSync(
        join(dir, 'entry.ts'),
        `import { appendFileSync, writeFileSync } from 'node:fs';
const args = process.argv.slice(2);
const out = args[args.indexOf('--out') + 1];
const started = Date.now();
if (process.env.KK_STUB_LOG) appendFileSync(process.env.KK_STUB_LOG, JSON.stringify({ plugin: ${JSON.stringify(name)}, event: 'start', at: started }) + '\\n');
${holdMs > 0 ? `Bun.sleepSync(${holdMs});` : ''}
${big ? "process.stdout.write('BIG-STDOUT-' + 'x'.repeat(1024 * 1024) + '\\n');\nprocess.stderr.write('BIG-STDERR-' + 'y'.repeat(1024 * 1024) + '\\n');" : ''}
writeFileSync(out, JSON.stringify({ title: 'stub', format: 'markdown', body: 'stub output', metadata: { generator: 'kk:${name}' } }));
if (process.env.KK_STUB_LOG) appendFileSync(process.env.KK_STUB_LOG, JSON.stringify({ plugin: ${JSON.stringify(name)}, event: 'end', at: Date.now() }) + '\\n');
`,
    );
}

interface Fixture {
    root: string;
    works: string;
    plugins: string;
    home: string;
    config: string;
    log: string;
}

function makeFixture(): Fixture {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'kk-b81-jobs-')));
    roots.push(root);
    const works = join(root, 'works');
    const plugins = join(root, 'plugins');
    const home = join(root, 'home');
    mkdirSync(works, { recursive: true });
    mkdirSync(plugins, { recursive: true });
    mkdirSync(home, { recursive: true });
    for (const name of ['omni-voice-gen', 'image-gen', 'video-gen', 'gemini-tts']) stubPlugin(plugins, name);
    stubPlugin(plugins, 'voice-gen', { big: true });
    const config = join(root, 'config.yaml');
    const log = join(root, 'stub.log');
    writeFileSync(log, '');
    return { root, works, plugins, home, config, log };
}

function writeConfig(fixture: Fixture, route: { provider: string; model: string; fallback?: string[] }): void {
    writeFileSync(
        fixture.config,
        [
            `works_dir: ${fixture.works}`,
            'image_routes:',
            '  cover:',
            `    provider: ${route.provider}`,
            `    model: ${route.model}`,
            ...(route.fallback === undefined
                ? []
                : ['    fallback:', ...route.fallback.map((name) => `      - ${name}`)]),
            '',
        ].join('\n'),
    );
}

function cliEnv(fixture: Fixture, env: Record<string, string | undefined> = {}): Record<string, string> {
    const out: Record<string, string> = {
        ...(process.env as Record<string, string>),
        HOME: fixture.home,
        KK_CONFIG: fixture.config,
        KK_PLUGIN_PATH: fixture.plugins,
        KK_STUB_LOG: fixture.log,
    };
    delete out.SPUR_JOB_KEY;
    delete out.KK_WORKS_DIR;
    delete out.SPUR_WORKFLOW_RUN_ACTIVE;
    delete out.SPUR_EXPECTED_DEFINITION_DIGEST;
    for (const [key, value] of Object.entries(env)) {
        if (value === undefined) delete out[key];
        else out[key] = value;
    }
    return out;
}

function runCli(
    fixture: Fixture,
    args: string[],
    env: Record<string, string | undefined> = {},
): { code: number; out: string; err: string } {
    const proc = Bun.spawnSync([process.execPath, CLI, ...args], {
        cwd: fixture.root,
        env: cliEnv(fixture, env),
        stdout: 'pipe',
        stderr: 'pipe',
    });
    return {
        code: proc.exitCode ?? 1,
        out: proc.stdout?.toString() ?? '',
        err: proc.stderr?.toString() ?? '',
    };
}

function lastJson(out: string): Record<string, unknown> {
    const line = out
        .trim()
        .split('\n')
        .filter((entry) => entry.trim() !== '')
        .at(-1);
    return JSON.parse(line ?? '{}') as Record<string, unknown>;
}

function stubCalls(fixture: Fixture): string[] {
    return readFileSync(fixture.log, 'utf-8')
        .split('\n')
        .filter((line) => line.trim() !== '')
        .map((line) => JSON.parse(line) as { plugin: string; event?: string })
        .filter((entry) => entry.event === 'start' || entry.event === undefined)
        .map((entry) => entry.plugin);
}

function waitTerminal(fixture: Fixture, kind: string, jobId: string): Record<string, unknown> {
    const deadline = Date.now() + 30_000;
    for (;;) {
        const status = runCli(fixture, ['job', 'status', kind, jobId, '--works-dir', fixture.works]);
        const parsed = lastJson(status.out);
        if (parsed.state === 'succeeded' || parsed.state === 'failed') return parsed;
        if (Date.now() > deadline) throw new Error(`job ${jobId} did not settle: ${status.out}${status.err}`);
        Bun.sleepSync(100);
    }
}

function writeDocs(path: string, body: string, metadata: Record<string, unknown> = {}): void {
    writeFileSync(path, JSON.stringify([{ id: 'doc-1', title: 'Stub doc', body, metadata }]));
}

describe('B81/0587 — durable voice and image generation jobs', () => {
    it('R1/R2 — a voice job resolves its engine alias to the registry plugin and settles', () => {
        const fixture = makeFixture();
        writeConfig(fixture, { provider: 'openai', model: 'gpt-image-2' });
        const inPath = join(fixture.root, 'voice-in.json');
        const outPath = join(fixture.root, 'voice-out.json');
        writeDocs(inPath, 'Voice text');
        const created = runCli(
            fixture,
            [
                'job',
                'submit',
                'voice',
                '--in',
                inPath,
                '--out',
                outPath,
                '--works-dir',
                fixture.works,
                '--engine',
                'ominivoice',
            ],
            { SPUR_JOB_KEY: 'voice-alias' },
        );
        expect(created.code, created.err).toBe(0);
        const submit = lastJson(created.out);
        expect(String(submit.jobId).startsWith('voice-')).toBe(true);
        expect(submit.provider).toBe('omnivoice');

        const status = waitTerminal(fixture, 'voice', String(submit.jobId));
        expect(status.state, JSON.stringify(status)).toBe('succeeded');
        const snapshotDir = join(fixture.works, 'external-jobs', 'voice', String(submit.jobId));
        expect(JSON.parse(readFileSync(join(snapshotDir, 'job.json'), 'utf-8'))).toEqual({
            kind: 'voice',
            target: 'omnivoice',
            plugin: 'omni-voice-gen',
        });
        expect(JSON.parse(readFileSync(join(snapshotDir, 'request.json'), 'utf-8'))).toEqual(
            JSON.parse(readFileSync(inPath, 'utf-8')),
        );
        expect(existsSync(outPath)).toBe(true);
        expect(stubCalls(fixture)).toEqual(['omni-voice-gen']);
        expect(status.outputs).toEqual({ content_path: outPath });
    });

    it('R1/R2/R4 — an image job snapshots the route values and a repeated key survives a route edit', () => {
        const fixture = makeFixture();
        writeConfig(fixture, { provider: 'openai', model: 'gpt-image-2', fallback: ['google'] });
        const inPath = join(fixture.root, 'image-in.json');
        const outPath = join(fixture.root, 'image-out.json');
        writeDocs(inPath, 'A cover prompt');
        const created = runCli(
            fixture,
            [
                'job',
                'submit',
                'image',
                '--in',
                inPath,
                '--out',
                outPath,
                '--works-dir',
                fixture.works,
                '--route',
                'cover',
            ],
            { SPUR_JOB_KEY: 'image-cover' },
        );
        expect(created.code, created.err).toBe(0);
        const submit = lastJson(created.out);
        expect(String(submit.jobId).startsWith('image-')).toBe(true);
        expect(submit.provider).toBe('image-gen');
        const snapshotDir = join(fixture.works, 'external-jobs', 'image', String(submit.jobId));
        const snapshot = JSON.parse(readFileSync(join(snapshotDir, 'request.json'), 'utf-8')) as {
            metadata?: { imageGen?: Record<string, unknown> };
        }[];
        expect(snapshot[0]?.metadata?.imageGen).toEqual({
            provider: 'openai',
            model: 'gpt-image-2',
            fallback: ['google'],
        });
        expect(JSON.parse(readFileSync(join(snapshotDir, 'job.json'), 'utf-8'))).toEqual({
            kind: 'image',
            target: 'cover',
            plugin: 'image-gen',
        });
        expect(waitTerminal(fixture, 'image', String(submit.jobId)).state).toBe('succeeded');
        expect(stubCalls(fixture)).toEqual(['image-gen']);

        // The route's config changed in between: the same key and request still return the same job.
        writeConfig(fixture, { provider: 'minimax', model: 'image-01' });
        const replay = runCli(
            fixture,
            [
                'job',
                'submit',
                'image',
                '--in',
                inPath,
                '--out',
                outPath,
                '--works-dir',
                fixture.works,
                '--route',
                'cover',
            ],
            { SPUR_JOB_KEY: 'image-cover' },
        );
        expect(replay.code, replay.err).toBe(0);
        expect(lastJson(replay.out).jobId).toBe(submit.jobId);
        expect(stubCalls(fixture)).toEqual(['image-gen']);
        // The snapshot kept the originally resolved values.
        expect(
            (
                JSON.parse(readFileSync(join(snapshotDir, 'request.json'), 'utf-8')) as {
                    metadata?: { imageGen?: Record<string, unknown> };
                }[]
            )[0]?.metadata?.imageGen,
        ).toEqual({ provider: 'openai', model: 'gpt-image-2', fallback: ['google'] });
    });

    it('R3/R4 — key sources and a changed identity are refused with exit 2 and never respawn', () => {
        const fixture = makeFixture();
        writeConfig(fixture, { provider: 'minimax', model: 'image-01' });
        const inPath = join(fixture.root, 'a.json');
        const outPath = join(fixture.root, 'a-out.json');
        writeDocs(inPath, 'first request');
        const submit = (args: string[], env: Record<string, string | undefined> = {}) =>
            runCli(fixture, ['job', 'submit', ...args, '--works-dir', fixture.works], env);

        // Missing key.
        const missing = submit(['voice', '--in', inPath, '--out', outPath, '--engine', 'voicebox'], {});
        expect(missing.code).toBe(2);
        expect(String(lastJson(missing.out).error)).toContain('SPUR_JOB_KEY');

        // Two different key sources.
        const conflict = submit(
            ['voice', '--in', inPath, '--out', outPath, '--engine', 'voicebox', '--key', 'flag-key'],
            {
                SPUR_JOB_KEY: 'env-key',
            },
        );
        expect(conflict.code).toBe(2);
        expect(String(lastJson(conflict.out).error)).toContain('disagree');

        // --engine and --route are per-kind; unknown values are refused.
        for (const args of [
            ['voice', '--in', inPath, '--out', outPath],
            ['voice', '--in', inPath, '--out', outPath, '--engine', 'elevenlabs'],
            ['voice', '--in', inPath, '--out', outPath, '--engine', 'voicebox', '--route', 'cover'],
            ['image', '--in', inPath, '--out', outPath],
            ['image', '--in', inPath, '--out', outPath, '--route', 'banner'],
            ['image', '--in', inPath, '--out', outPath, '--route', 'cover', '--engine', 'voicebox'],
            ['video-gen', '--in', inPath, '--out', outPath, '--route', 'cover'],
        ]) {
            const result = submit(args, { SPUR_JOB_KEY: `misplaced-${args.join('-')}` });
            expect(result.code, args.join(' ')).toBe(2);
        }

        // First real submit establishes the key; then changed identity cases are refused.
        const key = 'same-key';
        const first = submit(['voice', '--in', inPath, '--out', outPath, '--engine', 'voicebox'], {
            SPUR_JOB_KEY: key,
        });
        expect(first.code, first.err).toBe(0);
        const jobId = String(lastJson(first.out).jobId);
        expect(waitTerminal(fixture, 'voice', jobId).state).toBe('succeeded');
        const callsAfterFirst = stubCalls(fixture);

        const differentRequest = join(fixture.root, 'b.json');
        writeDocs(differentRequest, 'second request');
        const differentOutput = join(fixture.root, 'b-out.json');
        for (const args of [
            ['voice', '--in', differentRequest, '--out', outPath, '--engine', 'voicebox'],
            ['voice', '--in', inPath, '--out', differentOutput, '--engine', 'voicebox'],
            ['voice', '--in', inPath, '--out', outPath, '--engine', 'gemini'],
            ['image', '--in', inPath, '--out', outPath, '--route', 'cover'],
        ]) {
            const refused = submit(args, { SPUR_JOB_KEY: key });
            expect(refused.code, args.join(' ')).toBe(2);
            expect(String(lastJson(refused.out).error)).toContain('different request/output identity');
        }
        expect(stubCalls(fixture)).toEqual(callsAfterFirst);
    });

    it('R2 — an image request that names a provider/model/fallback is refused with --route', () => {
        const fixture = makeFixture();
        writeConfig(fixture, { provider: 'minimax', model: 'image-01' });
        const inPath = join(fixture.root, 'named.json');
        const outPath = join(fixture.root, 'named-out.json');
        writeDocs(inPath, 'prompt', { imageGen: { job: 'cover', provider: 'minimax' } });
        const result = runCli(
            fixture,
            [
                'job',
                'submit',
                'image',
                '--in',
                inPath,
                '--out',
                outPath,
                '--works-dir',
                fixture.works,
                '--route',
                'cover',
            ],
            {
                SPUR_JOB_KEY: 'image-named',
            },
        );
        expect(result.code).toBe(2);
        expect(String(lastJson(result.out).error)).toContain("must not name 'provider'");
    });

    it('R5 — video-gen keeps its arguments, snapshot, provider and outputs unchanged', () => {
        const fixture = makeFixture();
        writeConfig(fixture, { provider: 'minimax', model: 'image-01' });
        const inPath = join(fixture.root, 'video-in.json');
        const outPath = join(fixture.root, 'video-out.json');
        writeDocs(inPath, 'video request');
        const inputBytes = readFileSync(inPath, 'utf-8');
        const created = runCli(
            fixture,
            ['job', 'submit', 'video-gen', '--in', inPath, '--out', outPath, '--works-dir', fixture.works],
            {
                SPUR_JOB_KEY: 'video-key',
            },
        );
        expect(created.code, created.err).toBe(0);
        const submit = lastJson(created.out);
        expect(String(submit.jobId).startsWith('vg-')).toBe(true);
        expect(submit.provider).toBe('colab');
        expect(waitTerminal(fixture, 'video-gen', String(submit.jobId)).state).toBe('succeeded');
        const snapshotDir = join(fixture.works, 'external-jobs', 'video-gen', String(submit.jobId));
        expect(readFileSync(join(snapshotDir, 'request.json'), 'utf-8')).toBe(inputBytes);
        expect(stubCalls(fixture)).toEqual(['video-gen']);
        // A terminal cancel is still a JSON no-op with exit 0.
        const cancelled = runCli(fixture, [
            'job',
            'cancel',
            'video-gen',
            String(submit.jobId),
            '--works-dir',
            fixture.works,
        ]);
        expect(cancelled.code).toBe(0);
        expect(lastJson(cancelled.out)).toMatchObject({ cancelled: false });
    });

    it('R1/R2/R3 — two local voice jobs never overlap; a hosted voice job runs beside them', () => {
        const fixture = makeFixture();
        stubPlugin(fixture.plugins, 'omni-voice-gen', { holdMs: 800 });
        writeConfig(fixture, { provider: 'minimax', model: 'image-01' });
        const inPath = join(fixture.root, 'slot-in.json');
        writeDocs(inPath, 'slot request');
        const submit = (key: string, engine: string, out: string) =>
            runCli(
                fixture,
                [
                    'job',
                    'submit',
                    'voice',
                    '--in',
                    inPath,
                    '--out',
                    out,
                    '--works-dir',
                    fixture.works,
                    '--engine',
                    engine,
                ],
                { SPUR_JOB_KEY: key },
            );
        const first = submit('local-1', 'omnivoice', join(fixture.root, 'out1.json'));
        const second = submit('local-2', 'omnivoice', join(fixture.root, 'out2.json'));
        const hosted = submit('hosted-1', 'gemini', join(fixture.root, 'out3.json'));
        expect(first.code, first.err).toBe(0);
        expect(second.code, second.err).toBe(0);
        expect(hosted.code, hosted.err).toBe(0);
        for (const [result, kind] of [
            [first, 'voice'],
            [second, 'voice'],
            [hosted, 'voice'],
        ] as const) {
            expect(waitTerminal(fixture, kind, String(lastJson(result.out).jobId)).state).toBe('succeeded');
        }
        const events = readFileSync(fixture.log, 'utf-8')
            .split('\n')
            .filter((line) => line.trim() !== '')
            .map((line) => JSON.parse(line) as { plugin: string; event: string; at: number })
            .filter((entry) => entry.plugin === 'omni-voice-gen');
        const spans: Array<{ start: number; end: number }> = [];
        for (let i = 0; i + 1 < events.length; i += 2) {
            expect(events[i]?.event).toBe('start');
            expect(events[i + 1]?.event).toBe('end');
            spans.push({ start: events[i]?.at ?? 0, end: events[i + 1]?.at ?? 0 });
        }
        expect(spans).toHaveLength(2);
        spans.sort((a, b) => a.start - b.start);
        expect((spans[0] as { end: number }).end).toBeLessThanOrEqual((spans[1] as { start: number }).start);
        expect(stubCalls(fixture)).toContain('gemini-tts');
    }, 30_000);

    it('R2/R3/R6 — a waiting job reports pending and cancels cleanly; a protected window makes jobs wait', () => {
        const fixture = makeFixture();
        stubPlugin(fixture.plugins, 'omni-voice-gen', { holdMs: 900 });
        writeConfig(fixture, { provider: 'minimax', model: 'image-01' });
        const inPath = join(fixture.root, 'wait-in.json');
        writeDocs(inPath, 'wait request');
        const submit = (key: string, out: string) =>
            runCli(
                fixture,
                [
                    'job',
                    'submit',
                    'voice',
                    '--in',
                    inPath,
                    '--out',
                    out,
                    '--works-dir',
                    fixture.works,
                    '--engine',
                    'omnivoice',
                ],
                { SPUR_JOB_KEY: key },
            );
        const holder = submit('holder', join(fixture.root, 'h.json'));
        expect(holder.code, holder.err).toBe(0);
        const waiter = submit('waiter', join(fixture.root, 'w.json'));
        expect(waiter.code, waiter.err).toBe(0);
        const waiterId = String(lastJson(waiter.out).jobId);
        const deadline = Date.now() + 10_000;
        let waitingMessage = '';
        while (Date.now() < deadline) {
            const status = lastJson(
                runCli(fixture, ['job', 'status', 'voice', waiterId, '--works-dir', fixture.works]).out,
            );
            if (status.state === 'pending' && typeof status.message === 'string') {
                waitingMessage = status.message;
                break;
            }
            if (status.state === 'succeeded' || status.state === 'failed') break;
            Bun.sleepSync(100);
        }
        expect(waitingMessage).toContain('waiting for the local model slot or the daily-run window');
        const cancelled = runCli(fixture, ['job', 'cancel', 'voice', waiterId, '--works-dir', fixture.works]);
        expect(cancelled.code, cancelled.err).toBe(0);
        expect(waitTerminal(fixture, 'voice', waiterId).state).toBe('failed');
        expect(waitTerminal(fixture, 'voice', String(lastJson(holder.out).jobId)).state).toBe('succeeded');

        // Protected start in a few minutes: a 2 h voice job cannot finish before it, so it waits.
        const fixture2 = makeFixture();
        writeConfig(fixture2, { provider: 'minimax', model: 'image-01' });
        // The supervisor reads local wall time; bun test runs this file in UTC, so ask a child
        // process for the local hour/minute three minutes ahead.
        const protectedAt = Bun.spawnSync([
            process.execPath,
            '-e',
            "const d=new Date(Date.now()+180000);console.log(String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0'))",
        ])
            .stdout.toString()
            .trim();
        writeFileSync(
            fixture2.config,
            [`works_dir: ${fixture2.works}`, 'jobs:', `  protected_start: "${protectedAt}"`, ''].join('\n'),
        );
        const held = runCli(
            fixture2,
            [
                'job',
                'submit',
                'voice',
                '--in',
                inPath,
                '--out',
                join(fixture2.root, 'p.json'),
                '--works-dir',
                fixture2.works,
                '--engine',
                'omnivoice',
            ],
            { SPUR_JOB_KEY: 'protected-wait' },
        );
        expect(held.code, held.err).toBe(0);
        const protectedId = String(lastJson(held.out).jobId);
        const until = Date.now() + 10_000;
        let pendingSeen = false;
        let lastStatus: Record<string, unknown> = {};
        while (Date.now() < until) {
            const statusRun = runCli(fixture2, ['job', 'status', 'voice', protectedId, '--works-dir', fixture2.works]);
            lastStatus = lastJson(statusRun.out);
            if (lastStatus.state === 'pending' && typeof lastStatus.message === 'string') {
                pendingSeen = true;
                break;
            }
            if (lastStatus.state === 'succeeded' || lastStatus.state === 'failed') break;
            Bun.sleepSync(100);
        }
        expect(pendingSeen, JSON.stringify(lastStatus)).toBe(true);
        expect(runCli(fixture2, ['job', 'cancel', 'voice', protectedId, '--works-dir', fixture2.works]).code).toBe(0);
        expect(waitTerminal(fixture2, 'voice', protectedId).state).toBe('failed');

        // Invalid jobs.protected_start refuses submit with exit 2 naming the setting.
        const fixture3 = makeFixture();
        writeFileSync(
            fixture3.config,
            [`works_dir: ${fixture3.works}`, 'jobs:', '  protected_start: "25:99"', ''].join('\n'),
        );
        const bad = runCli(
            fixture3,
            [
                'job',
                'submit',
                'voice',
                '--in',
                inPath,
                '--out',
                join(fixture3.root, 'b.json'),
                '--works-dir',
                fixture3.works,
                '--engine',
                'omnivoice',
            ],
            { SPUR_JOB_KEY: 'bad-setting' },
        );
        expect(bad.code).toBe(2);
        expect(String(lastJson(bad.out).error)).toContain('jobs.protected_start');
    }, 30_000);

    it('R4/R5 — the daily slot cleans up a dead holder before starting, and cancels a live holder', async () => {
        const fixture = makeFixture();
        stubPlugin(fixture.plugins, 'omni-voice-gen', { holdMs: 900 });
        writeConfig(fixture, { provider: 'minimax', model: 'image-01' });
        const inPath = join(fixture.root, 'dead-in.json');
        writeDocs(inPath, 'dead request');
        // A dead voice job holds an expired local-model claim.
        const store = await openStore({ path: join(fixture.works, 'kk.db') });
        await store.externalJobs.elect({
            key: 'dead-key',
            jobId: 'voice-dead',
            kind: 'voice',
            requestPath: join(fixture.works, 'x.json'),
            requestHash: 'sha256:dead',
            outputPath: join(fixture.works, 'x-out.json'),
            worksRoot: fixture.works,
            supervisorToken: 'dead-token',
            deadlineAt: Date.now() + 1000,
            now: Date.now(),
        });
        await store.locks.acquire(LOCAL_SLOT, 'voice-dead', 500, Date.now() - 5000);
        await store.close();
        const submitted = runCli(
            fixture,
            [
                'job',
                'submit',
                'voice',
                '--in',
                inPath,
                '--out',
                join(fixture.root, 'live.json'),
                '--works-dir',
                fixture.works,
                '--engine',
                'omnivoice',
            ],
            { SPUR_JOB_KEY: 'live-local' },
        );
        expect(submitted.code, submitted.err).toBe(0);
        expect(waitTerminal(fixture, 'voice', String(lastJson(submitted.out).jobId)).state).toBe('succeeded');
        const dead = waitTerminal(fixture, 'voice', 'voice-dead');
        expect(dead.state).toBe('failed');
        expect(String(dead.error)).toContain('local model slot holder died');

        // Daily take: a live job holding the slot is cancelled, then the daily claim is acquired.
        const fixture2 = makeFixture();
        stubPlugin(fixture2.plugins, 'omni-voice-gen', { holdMs: 5000 });
        writeConfig(fixture2, { provider: 'minimax', model: 'image-01' });
        const holder = runCli(
            fixture2,
            [
                'job',
                'submit',
                'voice',
                '--in',
                inPath,
                '--out',
                join(fixture2.root, 'daily.json'),
                '--works-dir',
                fixture2.works,
                '--engine',
                'omnivoice',
            ],
            { SPUR_JOB_KEY: 'daily-holder' },
        );
        expect(holder.code, holder.err).toBe(0);
        const holderId = String(lastJson(holder.out).jobId);
        const holderUntil = Date.now() + 10_000;
        while (Date.now() < holderUntil) {
            const state = lastJson(
                runCli(fixture2, ['job', 'status', 'voice', holderId, '--works-dir', fixture2.works]).out,
            ).state;
            if (state === 'running' || state === 'failed') break;
            Bun.sleepSync(100);
        }
        const warnings: string[] = [];
        const handle = await takeDailySlot({
            config: { works_dir: fixture2.works },
            worksDir: fixture2.works,
            owner: 'daily:20261113',
            warn: (message) => warnings.push(message),
        });
        expect(handle, warnings.join(' | ')).not.toBeNull();
        const check = await openStore({ path: join(fixture2.works, 'kk.db') });
        expect((await check.locks.current(LOCAL_SLOT))?.ownerRun).toBe('daily:20261113');
        await check.close();
        await handle?.release();
        const after = await openStore({ path: join(fixture2.works, 'kk.db') });
        expect(await after.locks.current(LOCAL_SLOT)).toBeUndefined();
        await after.close();
        expect(waitTerminal(fixture2, 'voice', holderId).state).toBe('failed');

        // A failing slot store only warns and the daily run continues without the slot.
        const brokenWarnings: string[] = [];
        const broken = await takeDailySlot({
            config: { works_dir: '/dev/null/not-a-dir' },
            worksDir: fixture2.works,
            owner: 'daily:broken',
            warn: (message) => brokenWarnings.push(message),
        });
        expect(broken).toBeNull();
        expect(brokenWarnings.length).toBeGreaterThan(0);
    }, 30_000);

    it('0589 — agent jobs reserve before election, refuse over cap/missing price, and settle on success', async () => {
        const fixture = makeFixture();
        writeDocs(join(fixture.root, 'paid-in.json'), 'x'.repeat(400));
        const paidIn = join(fixture.root, 'paid-in.json');
        const paidOut = join(fixture.root, 'paid-out.json');
        const configText = (extraLines: string[]) =>
            [
                `works_dir: ${fixture.works}`,
                'jobs:',
                '  spend:',
                '    cap_usd_30d: 0.09',
                '    voice_usd_per_1k_chars: { gemini: 0.05 }',
                // The plugin child reads this env block, so the estimate must too: 3 retries = 4 syntheses.
                'plugins:',
                '  generations:',
                '    gemini-tts:',
                '      env: { VOICEBOX_MAX_VERIFY_ATTEMPTS: 3 }',
                ...extraLines,
                '',
            ].join('\n');
        writeFileSync(fixture.config, configText([]));
        const previousConfig = process.env.KK_CONFIG;
        process.env.KK_CONFIG = fixture.config;
        try {
            let spawns = 0;
            const deps = {
                spawnSupervisor: () => {
                    spawns += 1;
                    return process.pid;
                },
            };
            const ok = await submitJob({
                kind: 'voice',
                engine: 'gemini',
                requestPath: paidIn,
                outputPath: paidOut,
                worksDir: fixture.works,
                key: 'agent-paid-1',
                agent: true,
                deps,
            });
            expect(ok.provider).toBe('gemini');
            expect(spawns).toBe(1);
            const store = await openStore({ path: join(fixture.works, 'kk.db') });
            const spendRow = await store.jobSpend.findByKey('agent-paid-1');
            expect(spendRow?.estimateUsd).toBeCloseTo(0.08, 10);
            expect(spendRow?.settledUsd).toBeNull();
            const row = await store.externalJobs.findByJobId(ok.jobId);
            expect(row?.state).toBe('pending');
            // Same key + request returns the same job without a new reservation or spawn.
            const retry = await submitJob({
                kind: 'voice',
                engine: 'gemini',
                requestPath: paidIn,
                outputPath: paidOut,
                worksDir: fixture.works,
                key: 'agent-paid-1',
                agent: true,
                deps,
            });
            expect(retry.jobId).toBe(ok.jobId);
            expect(spawns).toBe(1);

            // Same key with a different request is a conflict.
            const otherIn = join(fixture.root, 'paid-other.json');
            writeDocs(otherIn, 'y'.repeat(400));
            await expect(
                submitJob({
                    kind: 'voice',
                    engine: 'gemini',
                    requestPath: otherIn,
                    outputPath: paidOut,
                    worksDir: fixture.works,
                    key: 'agent-paid-1',
                    agent: true,
                    deps,
                }),
            ).rejects.toThrow(/different request identity/);

            // A second paid job exceeds the 0.09 cap: refused naming estimate, spend, cap and the daily-run note.
            const over = await submitJob({
                kind: 'voice',
                engine: 'gemini',
                requestPath: paidIn,
                outputPath: join(fixture.root, 'paid-2.json'),
                worksDir: fixture.works,
                key: 'agent-paid-2',
                agent: true,
                deps,
            }).catch((error: unknown) => error as JobUsageError);
            expect(over).toBeInstanceOf(JobUsageError);
            expect((over as JobUsageError).message).toContain('$0.0800');
            expect((over as JobUsageError).message).toContain('$0.09');
            expect((over as JobUsageError).message).toContain('daily-run spending is not counted');
            // Nothing was recorded for the refused key; its provider was never called.
            expect(await store.jobSpend.findByKey('agent-paid-2')).toBeUndefined();
            expect(await store.externalJobs.findByKey('agent-paid-2')).toBeUndefined();
            expect(stubCalls(fixture)).toEqual([]);

            // Missing price names the setting to add.
            writeFileSync(
                fixture.config,
                [
                    `works_dir: ${fixture.works}`,
                    'jobs:',
                    '  spend:',
                    '    cap_usd_30d: 1',
                    '    voice_usd_per_1k_chars: { }',
                    '',
                ].join('\n'),
            );
            const noPrice = await submitJob({
                kind: 'voice',
                engine: 'gemini',
                requestPath: paidIn,
                outputPath: join(fixture.root, 'paid-3.json'),
                worksDir: fixture.works,
                key: 'agent-no-price',
                agent: true,
                deps,
            }).catch((error: unknown) => error as JobUsageError);
            expect(noPrice).toBeInstanceOf(JobUsageError);
            expect((noPrice as JobUsageError).message).toContain('jobs.spend.voice_usd_per_1k_chars.gemini');
            expect((noPrice as JobUsageError).message).toContain('daily-run spending is not counted');

            // A free job skips the reservation entirely; an image route reserves the highest fallback price.
            writeFileSync(
                fixture.config,
                [
                    `works_dir: ${fixture.works}`,
                    'image_routes:',
                    '  cover:',
                    '    provider: minimax',
                    '    fallback: [google]',
                    '  card:',
                    '    provider: minimax',
                    '    fallback: true',
                    'jobs:',
                    '  spend:',
                    '    cap_usd_30d: 1',
                    '    image_usd: { minimax: 0.02, google: 0.05 }',
                    '',
                ].join('\n'),
            );
            const free = await submitJob({
                kind: 'voice',
                engine: 'omnivoice',
                requestPath: paidIn,
                outputPath: join(fixture.root, 'free-out.json'),
                worksDir: fixture.works,
                key: 'agent-free',
                agent: true,
                deps,
            });
            expect(await store.jobSpend.findByKey('agent-free')).toBeUndefined();
            expect(free.provider).toBe('omnivoice');
            const imageIn = join(fixture.root, 'image-agent.json');
            writeDocs(imageIn, 'a cover');
            const imageJob = await submitJob({
                kind: 'image',
                route: 'cover',
                requestPath: imageIn,
                outputPath: join(fixture.root, 'image-agent-out.json'),
                worksDir: fixture.works,
                key: 'agent-image-1',
                agent: true,
                deps,
            });
            const imageSpend = await store.jobSpend.findByKey('agent-image-1');
            expect(imageSpend?.provider).toBe('google');
            expect(imageSpend?.estimateUsd).toBeCloseTo(0.05, 10);
            const imageTrueFallback = await submitJob({
                kind: 'image',
                route: 'card',
                requestPath: imageIn,
                outputPath: join(fixture.root, 'image-agent-out2.json'),
                worksDir: fixture.works,
                key: 'agent-image-true-fallback',
                agent: true,
                deps,
            }).catch((error: unknown) => error as JobUsageError);
            expect(imageTrueFallback).toBeInstanceOf(JobUsageError);
            expect((imageTrueFallback as JobUsageError).message).toContain('fallback: true');

            // Settle the finished paid voice job: voice settles to its estimate.
            const token = row?.supervisorToken ?? '';
            const settleJob = async (kind: 'voice' | 'image', jobId: string, outputPath: string, content: string) => {
                const fake: PipeProcess = {
                    pid: 4242,
                    stdout: null,
                    stderr: null,
                    exited: (async () => {
                        await Bun.sleep(5);
                        writeFileSync(outputPath, content);
                        return 0;
                    })(),
                    writeStdin: () => undefined,
                    endStdin: () => undefined,
                    kill: () => undefined,
                };
                return superviseJob({
                    kind,
                    jobId,
                    worksDir: fixture.works,
                    token,
                    deps: {
                        processExecutor: {
                            run: async () => ({ exitCode: 0, stdout: '', stderr: '' }),
                            runStreaming: () => fake,
                        } as never,
                    },
                });
            };
            expect(await settleJob('voice', ok.jobId, paidOut, JSON.stringify({ title: 'done', body: 'ok' }))).toBe(0);
            expect((await store.jobSpend.findByKey('agent-paid-1'))?.settledUsd).toBeCloseTo(0.08, 10);

            // Image settlement sums the prices of the providers the Content names.
            const imageRow = await store.externalJobs.findByJobId(imageJob.jobId);
            const imageToken = imageRow?.supervisorToken ?? '';
            const imageOutput = join(fixture.root, 'image-agent-out.json');
            const fake: PipeProcess = {
                pid: 4243,
                stdout: null,
                stderr: null,
                exited: (async () => {
                    await Bun.sleep(5);
                    writeFileSync(
                        imageOutput,
                        JSON.stringify({ metadata: { images: [{ provider: 'minimax' }, { provider: 'google' }] } }),
                    );
                    return 0;
                })(),
                writeStdin: () => undefined,
                endStdin: () => undefined,
                kill: () => undefined,
            };
            expect(
                await superviseJob({
                    kind: 'image',
                    jobId: imageJob.jobId,
                    worksDir: fixture.works,
                    token: imageToken,
                    deps: {
                        processExecutor: {
                            run: async () => ({ exitCode: 0, stdout: '', stderr: '' }),
                            runStreaming: () => fake,
                        } as never,
                    },
                }),
            ).toBe(0);
            expect((await store.jobSpend.findByKey('agent-image-1'))?.settledUsd).toBeCloseTo(0.07, 10);
            await store.close();
        } finally {
            if (previousConfig === undefined) delete process.env.KK_CONFIG;
            else process.env.KK_CONFIG = previousConfig;
        }
    });

    it('0590 — agent mode builds requests under external-jobs, refuses bad params as exit-0 JSON, and keeps publishing out', async () => {
        const fixture = makeFixture();
        const agentStub = (name: 'omni-voice-gen' | 'image-gen' | 'video-gen') =>
            writeFileSync(
                join(fixture.plugins, 'generations', name, 'entry.ts'),
                `import { appendFileSync, writeFileSync } from 'node:fs';
const args = process.argv.slice(2);
const out = args[args.indexOf('--out') + 1];
if (process.env.KK_STUB_LOG) appendFileSync(process.env.KK_STUB_LOG, JSON.stringify({ plugin: ${JSON.stringify(name)}, event: 'start', at: Date.now() }) + '\\n');
${
    name === 'omni-voice-gen'
        ? "const side = out.replace(/\\.json$/, '.wav'); writeFileSync(side, 'RIFF');\nwriteFileSync(out, JSON.stringify({ title: 'voice', format: 'audio', body: 'ok', metadata: { audioPath: side } }));"
        : name === 'image-gen'
          ? "const side = out.replace(/\\.json$/, '.png'); writeFileSync(side, 'png');\nwriteFileSync(out, JSON.stringify({ title: 'image', format: 'image', body: 'ok', metadata: { images: [{ path: side, provider: 'minimax' }] } }));"
          : "writeFileSync(out, JSON.stringify({ title: 'video', format: 'video', body: 'ok', metadata: {} }));"
}
`,
            );
        agentStub('omni-voice-gen');
        agentStub('image-gen');
        agentStub('video-gen');
        const agentConfig = [
            `works_dir: ${fixture.works}`,
            'image_routes:',
            '  cover:',
            '    provider: minimax',
            '    model: image-01',
            '',
        ];
        writeFileSync(fixture.config, agentConfig.join('\n'));
        const agent = (args: string[], env: Record<string, string | undefined> = {}) =>
            runCli(fixture, ['job', ...args, '--agent', '--json'], { SPUR_JOB_KEY: undefined, ...env });
        const refused = (args: string[], env: Record<string, string | undefined> = {}) => {
            const result = agent(args, env);
            expect(result.code, result.err).toBe(0);
            const body = lastJson(result.out);
            expect(body.status).toBe('refused');
            return String(body.error);
        };

        // Misplaced options / missing settings: JSON refusal, exit 0, no provider call.
        expect(
            refused([
                'submit',
                'voice',
                '--kind',
                'voice',
                '--key',
                'k',
                '--text',
                'x',
                '--engine',
                'omnivoice',
                '--voice',
                'sample-narrator',
            ]),
        ).toContain('--kind');
        expect(
            refused([
                'submit',
                '--kind',
                'voice',
                '--key',
                'k',
                '--text',
                'x',
                '--engine',
                'omnivoice',
                '--voice',
                'sample-narrator',
                '--in',
                '/tmp/x',
            ]),
        ).toContain('--in');
        expect(refused(['submit', '--kind', 'voice', '--key', 'k', '--text', 'x', '--engine', 'omnivoice'])).toContain(
            'voice',
        );
        expect(refused(['submit', '--kind', 'image', '--key', 'k', '--text', 'x', '--route', 'banner'])).toContain(
            'route',
        );
        expect(
            refused([
                'submit',
                '--kind',
                'image',
                '--key',
                'k',
                '--text',
                'x',
                '--route',
                'cover',
                '--format',
                'illustration',
            ]),
        ).toContain('image format');
        expect(
            refused([
                'submit',
                '--kind',
                'video-gen',
                '--key',
                'k',
                '--text',
                'x',
                '--audio-job',
                'a',
                '--image-job',
                'b',
                '--format',
                'free',
            ]),
        ).toContain('editorial');
        // Gemini profile needs permission; the refusal names jobs.cloned_voices.
        expect(
            refused([
                'submit',
                '--kind',
                'voice',
                '--key',
                'k',
                '--text',
                'x',
                '--engine',
                'gemini',
                '--voice',
                'robin-news',
            ]),
        ).toContain('jobs.cloned_voices');
        expect(stubCalls(fixture)).toEqual([]);

        // Missing absolute works_dir refuses with a setting name.
        writeFileSync(fixture.config, 'works_dir: relative/works\n');
        expect(
            refused([
                'submit',
                '--kind',
                'voice',
                '--key',
                'k',
                '--text',
                'x',
                '--engine',
                'omnivoice',
                '--voice',
                'sample-narrator',
            ]),
        ).toContain('absolute works_dir');

        // Restore config with cloned_voices permission; a stock instruct voice needs none.
        writeFileSync(
            fixture.config,
            [
                ...agentConfig,
                'jobs:',
                '  cloned_voices: [robin-news]',
                '  spend:',
                '    cap_usd_30d: 1',
                '    voice_usd_per_1k_chars: { gemini: 0.05 }',
                '    image_usd: { minimax: 0.02 }',
                '',
            ].join('\n'),
        );
        const voice = agent([
            'submit',
            '--kind',
            'voice',
            '--key',
            'voice-key',
            '--text',
            'hello from an agent',
            '--engine',
            'omnivoice',
            '--voice',
            'sample-narrator',
        ]);
        expect(voice.code, voice.err).toBe(0);
        const voiceJob = lastJson(voice.out) as { jobId: string; provider: string };
        expect(voiceJob.jobId.startsWith('voice-')).toBe(true);
        expect(voiceJob.provider).toBe('omnivoice');
        const voiceStatus = waitTerminal(fixture, 'voice', voiceJob.jobId);
        expect(voiceStatus.state).toBe('succeeded');
        // The output path is external-jobs/agent-<16 hex>/content.json (the key decides it).
        expect(String((voiceStatus.outputs as Record<string, string>).content_path)).toMatch(
            /external-jobs\/agent-[0-9a-f]{16}\/content\.json$/,
        );
        // Agent status/cancel work over the agent surface; cancel on a terminal job is a JSON no-op.
        const status = agent(['status', '--kind', 'voice', '--job-id', voiceJob.jobId]);
        expect(status.code, status.err).toBe(0);
        expect(lastJson(status.out).state).toBe('succeeded');
        const cancelled = agent(['cancel', '--kind', 'voice', '--job-id', voiceJob.jobId]);
        expect(cancelled.code, cancelled.err).toBe(0);
        expect(lastJson(cancelled.out)).toMatchObject({ cancelled: false });

        // A permitted Gemini voice (cloned_voices) also runs.
        const gemini = agent([
            'submit',
            '--kind',
            'voice',
            '--key',
            'gemini-key',
            '--text',
            'gemini text',
            '--engine',
            'gemini',
            '--voice',
            'robin-news',
        ]);
        expect(gemini.code, gemini.err).toBe(0);
        expect(waitTerminal(fixture, 'voice', String(lastJson(gemini.out).jobId)).state).toBe('succeeded');

        // Image job via route: the resolved provider lands in the snapshot.
        const image = agent([
            'submit',
            '--kind',
            'image',
            '--key',
            'image-key',
            '--text',
            'a red bicycle',
            '--route',
            'cover',
            '--format',
            'free',
        ]);
        expect(image.code, image.err).toBe(0);
        const imageJob = lastJson(image.out) as { jobId: string };
        expect(waitTerminal(fixture, 'image', imageJob.jobId).state).toBe('succeeded');

        // Video job names the finished agent jobs; brief resolution uses video-prepare.
        const video = agent([
            'submit',
            '--kind',
            'video-gen',
            '--key',
            'video-key',
            '--text',
            'editorial short',
            '--audio-job',
            voiceJob.jobId,
            '--image-job',
            imageJob.jobId,
        ]);
        expect(video.code, video.err).toBe(0);
        const videoJob = lastJson(video.out) as { jobId: string };
        expect(videoJob.jobId.startsWith('vg-')).toBe(true);
        expect(waitTerminal(fixture, 'video-gen', videoJob.jobId).state).toBe('succeeded');

        // A named job must be an agent-mode job: an operator job is refused.
        writeDocs(join(fixture.root, 'op-in.json'), 'op');
        const operator = runCli(
            fixture,
            [
                'job',
                'submit',
                'voice',
                '--in',
                join(fixture.root, 'op-in.json'),
                '--out',
                join(fixture.root, 'op-out.json'),
                '--works-dir',
                fixture.works,
                '--engine',
                'gemini',
            ],
            { SPUR_JOB_KEY: 'operator-key' },
        );
        expect(operator.code, operator.err).toBe(0);
        const operatorId = String(lastJson(operator.out).jobId);
        expect(refused(['status', '--kind', 'voice', '--job-id', operatorId])).toContain('unknown agent');
        expect(refused(['cancel', '--kind', 'voice', '--job-id', operatorId])).toContain('unknown agent');
        // Operator mode refuses an agent:-prefixed key.
        const reservedKey = runCli(
            fixture,
            [
                'job',
                'submit',
                'voice',
                '--in',
                join(fixture.root, 'op-in.json'),
                '--out',
                join(fixture.root, 'op-out2.json'),
                '--works-dir',
                fixture.works,
                '--engine',
                'gemini',
                '--key',
                'agent:mine',
            ],
            { SPUR_JOB_KEY: undefined },
        );
        expect(reservedKey.code).toBe(2);
        expect(String(lastJson(reservedKey.out).error)).toContain('agent:');

        // A finished job whose artifact points outside external-jobs is refused.
        const voiceContent = String((voiceStatus.outputs as Record<string, string>).content_path);
        const outside = JSON.parse(readFileSync(voiceContent, 'utf-8')) as { metadata?: Record<string, unknown> };
        outside.metadata = { ...(outside.metadata ?? {}), audioPath: '/etc/passwd' };
        writeFileSync(voiceContent, JSON.stringify(outside));
        expect(
            refused([
                'submit',
                '--kind',
                'video-gen',
                '--key',
                'video-escape',
                '--text',
                'x',
                '--audio-job',
                voiceJob.jobId,
                '--image-job',
                imageJob.jobId,
            ]),
        ).toContain('outside external-jobs');
        expect(waitTerminal(fixture, 'voice', operatorId).state).toBe('succeeded');
    }, 60_000);

    it('R1 — a plugin that writes over a pipe buffer to stdout and stderr does not stall the supervisor', () => {
        const fixture = makeFixture();
        writeConfig(fixture, { provider: 'minimax', model: 'image-01' });
        const inPath = join(fixture.root, 'big.json');
        const outPath = join(fixture.root, 'big-out.json');
        writeDocs(inPath, 'big output request');
        const created = runCli(
            fixture,
            [
                'job',
                'submit',
                'voice',
                '--in',
                inPath,
                '--out',
                outPath,
                '--works-dir',
                fixture.works,
                '--engine',
                'voicebox',
            ],
            { SPUR_JOB_KEY: 'big-output' },
        );
        expect(created.code, created.err).toBe(0);
        const jobId = String(lastJson(created.out).jobId);
        expect(lastJson(created.out).provider).toBe('voicebox');
        const status = waitTerminal(fixture, 'voice', jobId);
        expect(status.state).toBe('succeeded');
        const log = readFileSync(join(fixture.works, 'external-jobs', 'voice', jobId, 'executor.log'), 'utf-8');
        expect(log).toContain('BIG-STDERR-');
        expect(log.length).toBeGreaterThanOrEqual(1_000_000);
        expect(stubCalls(fixture)).toEqual(['voice-gen']);
    });
});
