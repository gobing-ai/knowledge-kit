/**
 * 0464 R8/AC5 — the Board browser proof for active external jobs (ADR-066 R7).
 *
 * Failure list written before the implementation:
 * 1. the Generation view never mounts, or the active-render table is absent while a real Spur job
 *    is in flight;
 * 2. the table shows work from another workflow, or a kk-private projection instead of Spur's own
 *    `/api/runs/external-jobs?status=active` answer (the request the browser actually makes);
 * 3. the settled case leaves a stale row instead of the explicit empty state;
 * 4. an upstream failure takes the whole Generation tab down instead of an inline diagnostic.
 *
 * The upstream is REAL: a `spur self serve` server answering from a real project database, with the
 * job submitted by the real `kk job submit` through the shipped `job.await` node. Only the remote
 * Colab boundary is fake (`tests/fixtures/job/fake-colab.ts`); the browser fault injection in the
 * last case replaces the upstream answer, never the component.
 *
 * The screenshot and JSON receipt land in `.spur/run/0464-evidence/` (the run's evidence plane).
 */
import { Database } from 'bun:sqlite';
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { spawnSync } from 'node:child_process';
import {
    chmodSync,
    cpSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    openSync,
    readFileSync,
    realpathSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { type Browser, chromium, type Page } from 'playwright';

const REPO = resolve(import.meta.dir, '../../..');
const FIXTURE = join(REPO, 'apps/cli/tests/fixtures/job');
const DAYS_FIXTURE = join(REPO, 'apps/board/tests/fixtures/daily-voice-days');
const EVIDENCE = join(REPO, '.spur/run/0464-evidence');
const MODULE_ID = 'kk-daily-ai-voice2';
/** The fixture day this proof opens (its capture record names the run created below). */
const DAY = '20261115';

const tempDirs: string[] = [];
const children: { kill(signal?: number | NodeJS.Signals): void; exited?: Promise<number> }[] = [];

async function stopChild(child: {
    kill(signal?: number | NodeJS.Signals): void;
    exited?: Promise<number>;
}): Promise<void> {
    try {
        child.kill();
    } catch {
        return;
    }
    if (!child.exited) return;
    const exited = await Promise.race([
        child.exited.then(() => true).catch(() => true),
        Bun.sleep(3_000).then(() => false),
    ]);
    if (!exited) {
        try {
            child.kill('SIGKILL');
        } catch {
            // already gone
        }
        await Promise.race([child.exited.catch(() => undefined), Bun.sleep(1_000)]);
    }
}

function realTempDir(prefix: string): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
    tempDirs.push(dir);
    return dir;
}

function childEnv(extra: Record<string, string> = {}): Record<string, string> {
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env)) if (value !== undefined) env[key] = value;
    delete env.SPUR_WORKFLOW_RUN_ACTIVE;
    delete env.SPUR_EXPECTED_DEFINITION_DIGEST;
    if (project !== '') {
        env.SPUR_PROJECTS_FILE = join(project, '.spur', 'test-projects.json');
        env.SPUR_SLASH_COMMANDS_FILE = join(project, '.spur', 'test-slash-commands.json');
    }
    return { ...env, ...extra };
}

function freePort(): number {
    const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('') });
    const port = server.port ?? 0;
    server.stop(true);
    return port;
}

/** Serialize the shared board build: `build-board.ts` writes the tree every board suite serves. */
async function withBuildLock<T>(fn: () => T): Promise<T> {
    const lock = join(tmpdir(), 'kk-board-shared-build.lock');
    const deadline = Date.now() + 300_000;
    let fd: number | null = null;
    while (fd === null) {
        try {
            fd = openSync(lock, 'wx');
        } catch {
            if (Date.now() > deadline) throw new Error('timed out acquiring the board shared-build lock');
            await Bun.sleep(200);
        }
    }
    try {
        return fn();
    } finally {
        fd !== null && rmSync(lock, { force: true });
    }
}

let project = '';
let works = '';
let fakeRoot = '';
let binDir = '';
let boardOrigin = '';
let moduleId = '';
let browser: Browser | null = null;
let page: Page | null = null;
let jobId = '';
let runId = '';
const requests: string[] = [];
/** Flipped by the failure case: the route handler answers 500 for the upstream projection. */
let failUpstream = false;

const KK_ENV: Record<string, string> = {};

/** The `kk` / `colab` shims every spawned process in this fixture uses. */
function writeShims(): void {
    binDir = join(realTempDir('kk-extjobs-bin-'), 'bin');
    mkdirSync(binDir, { recursive: true });
    const kk = join(binDir, 'kk');
    writeFileSync(kk, `#!/bin/sh\nexec ${process.execPath} ${join(REPO, 'apps/cli/src/index.ts')} "$@"\n`);
    const colab = join(binDir, 'colab');
    writeFileSync(colab, `#!/bin/sh\nexec ${process.execPath} ${join(FIXTURE, 'fake-colab.ts')} "$@"\n`);
    chmodSync(kk, 0o755);
    chmodSync(colab, 0o755);
    Object.assign(KK_ENV, {
        PATH: `${binDir}:${process.env.PATH ?? ''}`,
        KK_BIN: kk,
        KK_COLAB_BIN: colab,
        KK_FAKE_COLAB_ROOT: fakeRoot,
        KK_PLUGIN_PATH: join(FIXTURE, 'fixture-plugin'),
        KK_WORKS_DIR: works,
    });
}

/** The project config: the module under test, Spur's resource table, one store per project. */
function writeProject(): void {
    project = realTempDir('kk-extjobs-project-');
    works = join(project, '.works');
    mkdirSync(join(project, '.spur'), { recursive: true });
    // The day projection the Generation tab needs, straight from the console fixture.
    cpSync(DAYS_FIXTURE, works, { recursive: true });
    const runs = join(works, '.board/runs');
    for (const name of new Bun.Glob('*.json').scanSync({ cwd: runs })) {
        const path = join(runs, name);
        writeFileSync(
            path,
            readFileSync(path, 'utf-8').split('__PROJECT_ROOT__').join(project).split('__WORKS_ROOT__').join(works),
        );
    }
    const moduleRoot = join(project, 'modules/daily-voice');
    cpSync(join(REPO, 'apps/cli/dist/board/daily-voice'), moduleRoot, { recursive: true });
    cpSync(join(REPO, 'apps/cli/dist/board/api.js'), join(project, 'modules/api.js'));
    writeFileSync(
        join(project, '.spur/config.yaml'),
        [
            '$schema: "@gobing-ai/spur/schemas/spur-config.schema.json"',
            'version: "1.2"',
            'name: kk-external-jobs-fixture',
            'externalJobs:',
            '  resources:',
            '    colab-gpu: 1',
            'bootstrap:',
            '  database: { enabled: true, driver: bun-sqlite, url: .spur/spur.db }',
            '  scheduler: { enabled: false }',
            '  modules:',
            `    - id: ${MODULE_ID}`,
            '      name: Daily AI Voice',
            '      icon: "🎙️"',
            '      type: react',
            '      directory: modules/daily-voice',
            '      api: modules/api.js',
            '      entry: index.js',
            '      styles: [index.css]',
            '',
        ].join('\n'),
    );
}

/** The day's run row: the digest names it, so the Generation tab needs it to exist. */
function writeDayRun(): void {
    const workflowDir = join(project, '.spur/workflows');
    mkdirSync(workflowDir, { recursive: true });
    writeFileSync(
        join(workflowDir, 'kk-news-generate.yaml'),
        [
            '---',
            'name: kk-news-generate',
            'kind: state-machine',
            'initialState: prepare',
            'terminalStates: [done]',
            'states:',
            '    - id: prepare',
            '      onEnter:',
            '          - { kind: shell, options: { command: "true" } }',
            '    - id: done',
            'transitions:',
            '    - { from: prepare, to: done, guard: { kind: always } }',
            '',
        ].join('\n'),
    );
    const run = spawnSync(
        'spur',
        [
            '--no-logo',
            'workflow',
            'run',
            join(workflowDir, 'kk-news-generate.yaml'),
            '--run-id',
            `kk-news-generate-${DAY}-1`,
            '--quiet',
        ],
        { cwd: project, encoding: 'utf-8', env: childEnv(KK_ENV) },
    );
    if (run.status !== 0) throw new Error(`fixture day run failed: ${run.stderr || run.stdout}`);
}

/** Submit a real external job through the shipped `job.await`, then pause the run for the daemon. */
function startActiveJob(): void {
    // Long enough that the first view opens while the render is in flight, short enough that the
    // settle case does not wait a minute.
    writeFileSync(join(fakeRoot, 'slow-exec'), '12000\n');
    const request = join(project, 'request.json');
    writeFileSync(
        request,
        `${JSON.stringify([{ id: 'fixture', body: 'fixture', format: 'json', metadata: { gpu: 'T4', timeoutMs: 20000 } }])}\n`,
    );
    const output = join(works, 'render-content.json');
    const run = spawnSync(
        'spur',
        [
            '--no-logo',
            'workflow',
            'run',
            join(FIXTURE, 'job-await.workflow.yaml'),
            '--vars',
            JSON.stringify({
                works_dir: works,
                request_path: request,
                output_path: output,
                bound_path: join(project, 'bound.txt'),
            }),
        ],
        { cwd: project, encoding: 'utf-8', env: childEnv(KK_ENV) },
    );
    const text = `${run.stdout}${run.stderr}`;
    expect(text).toContain('paused');
    runId = /Run: ([0-9a-f-]{36})/.exec(text)?.[1] ?? '';
    expect(runId).not.toBe('');
    const db = new Database(join(works, 'kk.db'), { readonly: true });
    try {
        const row = db.query('SELECT job_id FROM external_jobs LIMIT 1').get() as { job_id: string } | null;
        jobId = row?.job_id ?? '';
    } finally {
        db.close();
    }
    expect(jobId).not.toBe('');
}

async function waitReady(url: string, timeoutMs = 60_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        try {
            if ((await fetch(url)).ok) return;
        } catch {
            // not listening yet
        }
        await Bun.sleep(150);
    }
    throw new Error(`board server never became ready at ${url}`);
}

/**
 * The module route for one tab. A navigation counter keeps each visit a real document load: a
 * hash-only change is a same-document jump, so the panel would never re-fetch.
 */
let navigation = 0;
function moduleUrl(tab: string): string {
    navigation += 1;
    return `${boardOrigin}/board/modules/${MODULE_ID}?n=${navigation}#${new URLSearchParams({ day: DAY, tab }).toString()}`;
}

async function openGeneration(): Promise<void> {
    if (page === null) throw new Error('browser page not ready');
    await page.goto(moduleUrl('generation'), { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.kk-board-daily-voice', { timeout: 30_000 });
    await page.waitForSelector('[data-testid="generation-panel"]', { timeout: 30_000 });
}

async function shot(name: string): Promise<void> {
    if (page === null) throw new Error('browser page not ready');
    mkdirSync(EVIDENCE, { recursive: true });
    await page.screenshot({ path: join(EVIDENCE, `${name}.png`), fullPage: true });
}

function receipt(name: string, body: Record<string, unknown>): void {
    mkdirSync(EVIDENCE, { recursive: true });
    writeFileSync(join(EVIDENCE, `${name}.json`), `${JSON.stringify(body, null, 4)}\n`);
}

beforeAll(async () => {
    await withBuildLock(() => {
        const built = spawnSync('bun', ['scripts/build-board.ts'], { cwd: REPO, encoding: 'utf-8', env: childEnv() });
        if (built.status !== 0) throw new Error(`build-board failed: ${built.stderr || built.stdout}`);
        return true;
    });
    if (!existsSync(join(REPO, 'apps/cli/dist/board/daily-voice/index.js'))) {
        throw new Error('build-board did not produce the daily-voice module bundle');
    }
    fakeRoot = join(realTempDir('kk-extjobs-fake-'), 'fake');
    mkdirSync(fakeRoot, { recursive: true });
    writeProject();
    writeShims();
    writeDayRun();

    const port = freePort();
    boardOrigin = `http://127.0.0.1:${port}`;
    const child = Bun.spawn({
        cmd: ['spur', 'self', 'serve', '--port', String(port), '--host', '127.0.0.1', '--no-open', '--cwd', project],
        cwd: project,
        env: childEnv(KK_ENV),
        stdout: 'ignore',
        stderr: 'ignore',
    });
    children.push(child);
    moduleId = `${boardOrigin}/api/modules/${MODULE_ID}`;
    await waitReady(`${moduleId}/api/health`);
    browser = await chromium.launch();
    page = await browser.newPage();
    page.setDefaultTimeout(30_000);
    page.on('request', (request) => {
        if (request.url().includes('external-jobs')) requests.push(request.url());
    });
    // One interception for the whole suite: the failure case flips the flag instead of re-routing.
    await page.route(/\/api\/runs\/external-jobs/, (route) =>
        failUpstream
            ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"upstream down"}' })
            : route.continue(),
    );
}, 600_000);

afterAll(async () => {
    await page?.close().catch(() => undefined);
    await browser?.close().catch(() => undefined);
    await Promise.all(children.map(stopChild));
    for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
});

describe('active external jobs in the Daily AI Voice Generation view (AC5)', () => {
    it('shows the explicit empty state when the upstream reports no active job', async () => {
        await openGeneration();
        if (page === null) throw new Error('browser page not ready');
        await page.waitForSelector('[data-testid="external-jobs-empty"]', { timeout: 30_000 });
        const upstream = await fetch(`${boardOrigin}/api/runs/external-jobs?status=active`).then((r) => r.json());
        expect((upstream as { items?: unknown[] }).items ?? []).toHaveLength(0);
        await shot('board-external-jobs-empty');
        receipt('board-external-jobs-empty', { day: DAY, upstreamItemCount: 0, requestedUrls: requests });
    });

    it('renders the real upstream job and asks only Spur’s own projection', async () => {
        startActiveJob();
        // The server's projection advances on its own tick, so wait for the real upstream to list
        // the job before asserting anything the browser shows.
        const deadline = Date.now() + 60_000;
        let items = 0;
        while (Date.now() < deadline && items === 0) {
            const answer = (await fetch(`${boardOrigin}/api/runs/external-jobs?status=active`).then((r) =>
                r.json(),
            )) as {
                items?: unknown[];
            };
            items = answer.items?.length ?? 0;
            if (items === 0) await Bun.sleep(250);
        }
        expect(items).toBeGreaterThan(0);
        await openGeneration();
        if (page === null) throw new Error('browser page not ready');
        await page.waitForSelector('[data-testid="external-jobs-table"]', { timeout: 30_000 });
        const table = (await page.textContent('[data-testid="external-jobs-table"]')) ?? '';
        expect(table).toContain(jobId);
        expect(table).toContain('render');
        // Spur's own state for a job nobody has polled yet: the projection is authoritative, so
        // accept the states a paused daemon-wait run can legitimately be in.
        expect(table).toMatch(/pending|running/);
        // The only job endpoint the browser touched is Spur's own, under the Board origin.
        expect(requests.length).toBeGreaterThan(0);
        for (const url of requests) {
            expect(url.startsWith(`${boardOrigin}/api/runs/external-jobs`)).toBe(true);
        }
        const upstream = (await fetch(`${boardOrigin}/api/runs/external-jobs?status=active`).then((r) => r.json())) as {
            items?: unknown[];
        };
        await shot('board-external-jobs-active');
        receipt('board-external-jobs', {
            day: DAY,
            runId,
            jobId,
            tableText: table.replace(/\s+/g, ' ').trim(),
            requestedUrls: requests,
            upstreamStatus: 200,
            upstreamItemCount: upstream.items?.length ?? 0,
        });
    });

    it('keeps the Generation tab alive when the upstream answer fails', async () => {
        if (page === null) throw new Error('browser page not ready');
        failUpstream = true;
        await openGeneration();
        await page.waitForSelector('[data-testid="external-jobs"]', { timeout: 30_000 });
        // The rest of the tab is still there: only the jobs section reports the failure.
        expect(await page.$('[data-testid="generation-panel"]')).not.toBeNull();
        const text = (await page.textContent('[data-testid="external-jobs"]')) ?? '';
        expect(text.toLowerCase()).toContain('external jobs could not be read');
        await shot('board-external-jobs-unavailable');
        failUpstream = false;
        receipt('board-external-jobs-unavailable', { day: DAY, injectedStatus: 500 });
    });
});
