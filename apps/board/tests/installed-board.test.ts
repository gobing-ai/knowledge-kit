/**
 * G8/0255 — the installed-package Board acceptance check.
 *
 * The executable acceptance layer frozen in `docs/design/workflow-board-modules.md` §9: it packs
 * the CLI (honoring its `prepack` build hook), installs the tarball into a throwaway project,
 * starts the INSTALLED `spur` Board with that project's `bootstrap.modules` pointing at the
 * INSTALLED package's `dist/board/<entry>` tree, then drives the three native module routes and
 * Settings → Workflows with a real Chromium. No source-checkout import may satisfy the module
 * assets: the suite asserts the served bundles are byte-identical to the installed package's files.
 *
 * Fixtures are deterministic — the run rows come from real but trivially fast `spur workflow run`
 * executions and the artifacts are hand-written under a real captured workspace. A missing
 * Chromium runtime FAILS the setup with a clear message; it is never a silent skip.
 */

import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { spawnSync } from 'node:child_process';
import {
    closeSync,
    cpSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    openSync,
    readFileSync,
    realpathSync,
    renameSync,
    rmSync,
    statSync,
    symlinkSync,
    utimesSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDeskStore, openStore } from '@gobing-ai/kk-store';
import { type Browser, type ConsoleMessage, chromium, type Locator, type Page, type Request } from 'playwright';
import { spurPackageRootOf } from '../../../scripts/spur-env';
import { createIsolatedSpur } from '../../../scripts/tests/guard-fixture';
import { BOARD_AUTH_ENV, boardFetch, signIn } from './board-session';

const REPO = resolve(import.meta.dir, '../../..');
const CLI_DIR = join(REPO, 'apps/cli');
const INSTALLED = '@gobing-ai/knowledge-kit';
const PROJECT_NAME = 'kk-installed-board-fixture';
const MODULES = [
    { id: 'kk-collect', name: 'Collect', icon: '📥', entry: 'collect' },
    // Media Desk (ADR-069) replaced `IT Content`; `kk-daily-ai-voice2` and `kk-wiki` Board UI
    // modules are also retired, leaving `kk-collect` and `kk-desk`.
    { id: 'kk-desk', name: 'Media Desk', icon: '🗒️', entry: 'desk' },
    { id: 'kk-research', name: 'Online Research', icon: '🔎', entry: 'research' },
] as const;

/**
 * A hostname that is not a loopback name, resolved to 127.0.0.1 inside Chromium by
 * `--host-resolver-rules`, so the LAN-access case needs no real network. The Board allows it
 * through `SPUR_CORS_ORIGINS`.
 */
const LAN_HOST = 'lan.test';

/** Every long-running child + temp dir the suite owns, torn down in `afterAll`. */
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
/** Every long-running server, with the log file that captured its stdout+stderr. */
const servers: {
    name: string;
    label: string;
    logFile: string;
    child: { kill(): void; exited: Promise<number> };
}[] = [];
const tempDirs: string[] = [];

let project = '';
let installedPkg = '';
let cliEntry = '';
let boardOrigin = '';
/** G88/0566: a second Board over the same project with the action plane ON (previews only). */
let actionsOrigin = '';
let browser: Browser | null = null;
let page: Page | null = null;
let spur: string[] = [];

/**
 * Resolve the Spur package behind the `spur` on PATH — the same one `scripts/with-spur-env.ts` puts on
 * NODE_PATH. PATH comes first because `import.meta.resolve` walks ancestor `node_modules`, so a stale
 * `~/node_modules/@gobing-ai/spur` would otherwise shadow the single global install.
 */
function resolveSpurPackageRoot(): string {
    const which = Bun.which('spur');
    if (which !== null) {
        // `scripts/spur-env.ts` is the canonical resolver: it accepts a published install AND a
        // source checkout whose `spur` on PATH is a working copy (the workspace self-link case).
        const packageRoot = spurPackageRootOf(dirname(realpathSync(which)));
        if (packageRoot === undefined) throw new Error(`cannot locate the @gobing-ai/spur package behind ${which}`);
        return packageRoot;
    }
    try {
        return dirname(fileURLToPath(import.meta.resolve('@gobing-ai/spur/package.json')));
    } catch {
        throw new Error('cannot resolve the installed spur CLI; set SPUR_BIN to spur.js');
    }
}

/** Run a short command to completion; a non-zero exit is a loud setup failure. */
function shell(command: string, args: string[], cwd: string): string {
    const result = spawnSync(command, args, {
        cwd,
        encoding: 'utf-8',
        env: childEnv(),
        maxBuffer: 64 * 1024 * 1024,
    });
    if (result.status !== 0) {
        throw new Error(`${command} ${args.join(' ')} failed (${result.status}): ${result.stderr || result.stdout}`);
    }
    return result.stdout;
}

/** Run the installed `spur` CLI with `args`, resolving `spur.js` from the workspace or PATH. */
function spawnSpur(args: string[], cwd: string): string {
    const [command = process.execPath, ...rest] = spur;
    return shell(command, [...rest, ...args], cwd);
}

/** Resolve the installed `spur` CLI: `$SPUR_BIN`, then the PATH, then the module resolver. */
function resolveSpur(): string[] {
    const override = process.env.SPUR_BIN;
    if (override !== undefined && override !== '') return [process.execPath, override];
    return [process.execPath, join(resolveSpurPackageRoot(), 'spur.js')];
}

/** A fresh realpath'd temp dir the suite removes afterwards. */
function realTempDir(prefix: string): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
    tempDirs.push(dir);
    return dir;
}

/**
 * Serialize the shared workspace build/pack across test files with a cross-process lock. `bun pm
 * pack` runs the CLI `prepack` build, which writes the SHARED `apps/cli/dist` + `apps/board/dist`
 * trees; two test files packing/ building at once race over those files. The lock makes the suite
 * correct under `bun test` across files, not only when a single file runs in isolation.
 */
async function withBuildLock<T>(fn: () => T | Promise<T>): Promise<T> {
    const lock = join(tmpdir(), 'kk-board-shared-build.lock');
    const deadline = Date.now() + 300_000;
    let fd: number | null = null;
    while (fd === null) {
        try {
            fd = openSync(lock, 'wx');
        } catch {
            // A crashed holder leaves a stale lock; reclaim it after a grace period that stays BELOW the
            // 300s waiter deadline, else a SIGKILLed holder's lock is never reclaimed by any waiter. A real
            // pack/build holds the lock for seconds, so 120s never cuts a live holder.
            try {
                if (Date.now() - statSync(lock).mtimeMs > 120_000) rmSync(lock, { force: true });
            } catch {
                // the lock vanished between attempts — just retry
            }
            if (Date.now() > deadline) throw new Error('timed out acquiring the board shared-build lock');
            await Bun.sleep(200);
        }
    }
    try {
        return await fn();
    } finally {
        closeSync(fd);
        rmSync(lock, { force: true });
    }
}

/** A loopback port the OS reports free right now (a small, accepted TOCTOU window). */
function freePort(): number {
    const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('') });
    const port = server.port ?? 0;
    server.stop(true);
    return port;
}

/**
 * Child environment for every spawned CLI/server in this fixture.
 *
 * A nested `spur workflow run` is refused when `SPUR_WORKFLOW_RUN_ACTIVE` is inherited (the guard
 * that stops a pipeline from forking another pipeline). This file deliberately drives the CLI in a
 * throwaway project, so it must not inherit the guard from whatever pipeline is running the test
 * suite — a full `spur workflow run feature-verification.yaml` gate run failed exactly that way
 * (2026-10-13). Same treatment as `apps/cli/tests/kk-collect.test.ts`.
 */
function childEnv(): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: 'production' };
    delete env.SPUR_WORKFLOW_RUN_ACTIVE;
    delete env.SPUR_EXPECTED_DEFINITION_DIGEST;
    // The kk-desk module resolves its store from the CLI's managed works root
    // (`KK_WORKS_DIR` > config `works_dir` > `<cwd>/.works`). The operator's own config carries an
    // absolute `works_dir`, which would point the throwaway Board at the REAL desk store: pin the
    // fixture's own root so a seeded item is visible and no operator data is read or written.
    if (project !== '') env.KK_WORKS_DIR = join(project, '.works');
    // Same reason for the durable ideas root: an omitted `desk.root` resolves to the operator's
    // `~/kk-desk/ideas`, so an idea captured through the throwaway Board would land in the real vault.
    if (project !== '') env.KK_DESK_ROOT = join(project, 'desk-ideas');
    // Same class of leak as the works root: the action plane reads `board.actions.enabled` from
    // `KK_CONFIG` > `~/.config/kk/config.yaml`. Left unpinned, an operator whose own config enables
    // the plane makes the served Board render WITHOUT the "Mutations are disabled" banner this
    // suite asserts (and lets it mutate the operator's stores). A project-local path that does not
    // exist keeps the plane off, as the fixture intends.
    if (project !== '') env.KK_CONFIG = join(project, 'kk-config.yaml');
    if (project !== '') {
        env.SPUR_PROJECTS_FILE = join(project, '.spur', 'test-projects.json');
        env.SPUR_SLASH_COMMANDS_FILE = join(project, '.spur', 'test-slash-commands.json');
    }
    return env;
}

/**
 * Spawn a long-running server with its stdout+stderr captured to a readable log file — never
 * discarded. A server that exits before it listens is therefore diagnosable from the failure
 * message instead of a bare "Unable to connect".
 */
function spawnServer(
    name: string,
    label: string,
    args: string[],
    cwd: string,
    extraEnv: Record<string, string> = {},
): (typeof servers)[number] {
    const logFile = join(realTempDir(`kk-installed-${name}-`), 'server.log');
    const fd = openSync(logFile, 'a');
    const child = Bun.spawn({ cmd: args, cwd, stdout: fd, stderr: fd, env: { ...childEnv(), ...extraEnv } });
    children.push(child);
    const handle = { name, label, logFile, child };
    servers.push(handle);
    return handle;
}

/** The captured stdout+stderr of one server, trimmed for a failure message. */
function serverLog(server: { logFile: string }): string {
    if (!existsSync(server.logFile)) return '(no output captured)';
    return readFileSync(server.logFile, 'utf-8').trim() || '(no output captured)';
}

/**
 * Wait on a REAL readiness signal (the server answering `url`), not a fixed sleep. If the server
 * process exits first, fail immediately with its captured output as the cause.
 */
async function waitFor(
    url: string,
    server: { label: string; logFile: string; child: { exited: Promise<number> } },
    timeoutMs = 30_000,
): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    let exited: number | null = null;
    void server.child.exited.then((code) => {
        exited = code;
    });
    while (Date.now() < deadline) {
        try {
            if ((await boardFetch(url)).ok) return;
        } catch {
            // not listening yet
        }
        if (exited !== null) break;
        await Bun.sleep(150);
    }
    const reason = exited === null ? 'timed out' : `exited with code ${exited}`;
    throw new Error(`${server.label} never became ready at ${url} (${reason}); captured output:\n${serverLog(server)}`);
}

/** The installed package's module directory, relative to the throwaway project. */
function installedModuleDir(entry: string): string {
    return `node_modules/${INSTALLED}/dist/board/${entry}`;
}

/** Write the project config declaring the three modules against the installed package. */
function writeProjectConfig(): void {
    const lines = [
        '$schema: "@gobing-ai/spur/schemas/spur-config.schema.json"',
        'version: "1.2"',
        `name: ${PROJECT_NAME}`,
        'bootstrap:',
        '  database: { enabled: true, driver: bun-sqlite, url: .spur/spur.db }',
        '  scheduler: { enabled: false }',
        '  modules:',
    ];
    for (const module of MODULES) {
        lines.push(
            `    - id: ${module.id}`,
            `      name: ${module.name}`,
            `      icon: "${module.icon}"`,
            '      type: react',
            `      directory: ${installedModuleDir(module.entry)}`,
            `      api: node_modules/${INSTALLED}/dist/board/api.js`,
            '      entry: index.js',
            '      styles: [index.css]',
        );
    }
    mkdirSync(join(project, '.spur'), { recursive: true });
    writeFileSync(join(project, '.spur/config.yaml'), `${lines.join('\n')}\n`);
}

/** A minimal state machine named `name` with `states` onEnter shell actions each. */
function stateMachine(name: string, states: { id: string; actions: number }[]): string {
    const blocks = states.map((state) =>
        [
            `  - id: ${state.id}`,
            '    onEnter:',
            ...Array.from({ length: state.actions }, () => '      - { kind: shell, options: { command: "true" } }'),
        ].join('\n'),
    );
    const ids = [...states.map((state) => state.id), 'done'];
    const edges = ids
        .slice(0, -1)
        .map((id, index) => `  - { from: ${id}, to: ${ids[index + 1]}, guard: { kind: always } }`);
    return [
        '---',
        `name: ${name}`,
        'kind: state-machine',
        `initialState: ${states[0]?.id ?? 'done'}`,
        'terminalStates: [done]',
        'states:',
        ...blocks,
        '  - id: done',
        'transitions:',
        ...edges,
        '',
    ].join('\n');
}

/** Write the three workflow definitions so Settings discovery and `spur workflow run` both see them. */
function writeWorkflows(): void {
    const dir = join(project, '.spur/workflows');
    mkdirSync(dir, { recursive: true });
    writeFileSync(
        join(dir, 'kk-collect.yaml'),
        stateMachine('kk-collect', [
            { id: 'collect', actions: 2 },
            { id: 'store', actions: 1 },
            { id: 'label', actions: 1 },
        ]),
    );
    writeFileSync(
        join(dir, 'kk-daily-ai-voice2.yaml'),
        stateMachine('kk-daily-ai-voice2', [
            { id: 'extract', actions: 1 },
            { id: 'plan', actions: 1 },
            { id: 'qc-content', actions: 1 },
            { id: 'generate', actions: 1 },
            { id: 'safety', actions: 1 },
            { id: 'duration', actions: 1 },
            { id: 'publish-classify', actions: 1 },
            { id: 'run-report', actions: 1 },
        ]),
    );
    writeFileSync(join(dir, 'kk-desk.yaml'), stateMachine('kk-desk', [{ id: 'prepare', actions: 1 }]));
    // 0390 R3: the current news family. One state per producer node the news artifact manifest
    // names (`apps/cli/src/board/manifest.ts` NEWS_GENERATE_ARTIFACTS), so each hand-written file
    // is authorized by a real recorded producer success. Its run is created LAST (see
    // `ensureNewsFixture`), so the retired-layout assertions above keep testing the fallback.
    writeFileSync(
        join(dir, 'kk-news-generate.yaml'),
        stateMachine('kk-news-generate', [
            { id: 'prepare', actions: 1 },
            { id: 'curate', actions: 1 },
            { id: 'script-write', actions: 1 },
            { id: 'editorial-judge', actions: 1 },
            { id: 'render', actions: 1 },
            { id: 'safety', actions: 1 },
            { id: 'cards', actions: 1 },
            { id: 'safety-variants', actions: 1 },
            { id: 'voice', actions: 1 },
            { id: 'freeze', actions: 1 },
        ]),
    );
}

/** Execute one workflow in the fixture project under a deterministic run id. */
function runWorkflow(name: string, runId: string): void {
    spawnSpur(
        [
            '--no-logo',
            'workflow',
            'run',
            join(project, '.spur/workflows', `${name}.yaml`),
            '--run-id',
            runId,
            '--quiet',
        ],
        project,
    );
}

/** Capture one run's workspace + sanitized settings through the INSTALLED `kk board capture`. */
function capture(workflow: string, runId: string, workDir: string, stamp: string, settings: string[] = []): void {
    const args = [
        cliEntry,
        'board',
        'capture',
        '--workflow',
        workflow,
        '--run',
        runId,
        '--work-dir',
        workDir,
        '--stamp',
        stamp,
    ];
    for (const setting of settings) args.push('--setting', setting);
    shell(process.execPath, args, project);
}

/** Write the four allowlisted collect artifacts for one run workspace. */
function writeCollectArtifacts(workDirRel: string, stamp: string, variant: string): void {
    const dir = join(project, workDirRel);
    mkdirSync(join(dir, '10-ingest'), { recursive: true });
    mkdirSync(join(dir, '20-facts'), { recursive: true });
    writeFileSync(
        join(dir, '10-ingest', `${stamp}_02_collect_blended.json`),
        JSON.stringify([
            { id: `${variant}-1`, body: 'x', metadata: { sources: [{ file: 'aihot-ingest' }] } },
            { id: `${variant}-2`, body: 'y', metadata: { sources: [{ file: 'horizon-ingest' }] } },
        ]),
    );
    writeFileSync(join(dir, '20-facts', `${stamp}_02_collect_core-facts.md`), `# ${variant} facts\n- one\n`);
    writeFileSync(join(dir, 'store-result.json'), JSON.stringify({ inserted: 2, updated: 1, unchanged: 0 }));
    writeFileSync(
        join(dir, 'label-result.txt'),
        JSON.stringify({ verdict: 'PASS', confidence: 'HIGH', labeled: 2, model: 1, fallback: 1 }),
    );
}

/**
 * Write the daily run's recorded safety judge verdict. The `confidence` is the HIGH/MEDIUM/LOW
 * vocabulary the reader must enforce (an out-of-vocabulary value must never be echoed).
 */
function writeDailyConfidence(workDirRel: string, stamp: string, confidence: unknown): void {
    const dir = join(project, workDirRel, '24-script');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${stamp}_09_safety-judge_verdict.json`), JSON.stringify({ verdict: 'PASS', confidence }));
}

/** Write the daily run's final audio so its byte ranges are servable. */
function writeDailyAudio(workDirRel: string, stamp: string): void {
    const dir = join(project, workDirRel, '30-audio');
    mkdirSync(dir, { recursive: true });
    // 64 deterministic bytes: a real media payload, not `String(bytes)`.
    const bytes = new Uint8Array(Array.from({ length: 64 }, (_, index) => (index * 3) % 256));
    writeFileSync(join(dir, `${stamp}_11_generate_content.mp3`), bytes);
}

/**
 * G82/0320 — write one funnel-gate run's workspace. Every file is one of the fixed manifest
 * paths; the variant names the run so `d-funnel` is the measured refusal, `d-mismatch` the full
 * run whose stages disagree (pool 3 / annotated 7 / plan 6), and the rest one gate each.
 */
function writeDailyFunnelFiles(workDirRel: string, stamp: string, variant: string): void {
    const dir = join(project, workDirRel);
    const pool = (count: number): string =>
        JSON.stringify(
            Array.from({ length: count }, (_, index) => ({ id: `p${index}`, title: `Title p${index}`, body: 'body' })),
        );
    const write = (rel: string, body: string): void => {
        mkdirSync(dirname(join(dir, rel)), { recursive: true });
        writeFileSync(join(dir, rel), body);
    };
    write('10-collect/pool.json', pool(variant === 'd-empty' ? 0 : variant === 'd-mismatch' ? 3 : 4));
    write(`21-plan/${stamp}_04_quality-control-content_annotated.json`, pool(variant === 'd-mismatch' ? 7 : 4));
    write(
        `21-plan/${stamp}_04_quality-control-content_candidates.rejected.json`,
        JSON.stringify({ rejected: [{ doc: { id: 'x' }, reasons: ['low quality'] }, { doc: { id: 'y' } }], total: 2 }),
    );
    if (variant !== 'd-unk' && variant !== 'd-empty' && variant !== 'd-qce' && variant !== 'd-script') {
        write(
            `21-plan/${stamp}_04_quality-control-content_exclusions.json`,
            JSON.stringify({
                version: 1,
                runDate: stamp,
                excluded: [{ id: 'd', title: 'Secret title', rule: 'policy-dispute', matched: 'lawsuit' }],
                kept: ['a', 'b', 'c'],
            }),
        );
    }
    if (variant !== 'd-mismatch' && variant !== 'd-empty' && variant !== 'd-unk') {
        // Post-dedup survivors; a refusal clears the real file, so only runs without one carry docs.
        // d-qce's pre-refusal candidates are genuinely EMPTY (QC emptied the pool); d-funnel and
        // d-floor had theirs cleared by the refusal itself, so their docs bag is empty too.
        const docs =
            variant === 'd-qce'
                ? []
                : variant === 'd-funnel' || variant === 'd-floor'
                  ? []
                  : [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
        write(
            `21-plan/${stamp}_04_quality-control-content_candidates.json`,
            JSON.stringify({ metadata: { doc_count: docs.length, docs } }),
        );
    }
    if (variant === 'd-mismatch' || variant === 'd-funnel') {
        // 2026-10-21 planned 6 episodes; 2026-10-22 planned 3 before the duration refusal.
        write(`21-plan/${stamp}_03_plan_plan.json`, pool(variant === 'd-mismatch' ? 6 : 3));
    }
    if (variant === 'd-floor') {
        write(
            `21-plan/${stamp}_04_quality-control-content_floor-refusal.json`,
            JSON.stringify({ estimatedMinutes: 6.2, minMinutes: 15, candidateChars: 900 }),
        );
    }
    if (variant === 'd-script') {
        write(
            `30-audio/${stamp}_11_generate_content_duration-refusal.json`,
            JSON.stringify({ stage: 'script', estimatedMinutes: 5.1, minMinutes: 15, keptCount: 3 }),
        );
    }
    if (variant === 'd-funnel') {
        write(
            `30-audio/${stamp}_11_generate_content_duration-refusal.json`,
            JSON.stringify({
                measuredMinutes: 8.9,
                estimatedMinutes: 14.4,
                minMinutes: 15,
                keptCount: 3,
                candidateChars: 4300,
            }),
        );
    }
    write(
        `${stamp}_19_run-report_report.md`,
        `# Daily run report

no-content: the episode was refused (${variant})`,
    );
    if (variant === 'd-mismatch') {
        write(`31-publish/${stamp}_17_publish_publish-status.txt`, 'full');
    }
}

/** The throwaway project's kk store — the file the seeded DAOs write and the reader reads. */
function storeDbPath(): string {
    return join(project, '.works/kk.db');
}

/**
 * G864/0509 — seed one desk item into the throwaway project's shared kk.db (G869).
 *
 * The Studio walkthrough needs an item to open; writing it through the real `openDeskStore` seam (not
 * the HTTP action plane) keeps the case independent of `board.actions.enabled`, which the fixture
 * leaves off precisely so the lock banner is also exercised.
 *
 * @returns The item's id, for the deep link that reopens it in Studio.
 */
async function seedDeskItem(): Promise<string> {
    // The Board may already hold kk.db open; a later write to legacy desk.db would remain invisible.
    const store = await openDeskStore({ path: storeDbPath() });
    try {
        const item = await store.createItem({
            title: 'Seeded Media Desk idea',
            body: 'Seed body for the Studio walkthrough.',
        });
        // One imported metric row so the Insights tab renders its chart, bars and top pieces
        // instead of the empty state: the AC is about those views, not about being empty.
        const day = new Date().toISOString().slice(0, 10);
        await store.upsertMetric({ itemId: item.id, platform: 'xhs', day, views: 120, likes: 7 });
        return item.id;
    } finally {
        await store.close();
    }
}

/**
 * G81/0309 R1 — seed the throwaway project's store through the REAL kk-store DAOs.
 *
 * Fixture run `r-a` gets a `collect_runs` row (with the real `inserted`/`updated` counts from the
 * upsert), 27 items across two sources, three label observations (one per maker) and three
 * selections (`selected`, `published`, `dropped`); fixture run `r-b` gets NOTHING, so the Board
 * must render it as `no store row`. No raw SQL: every write goes through `CollectRunsDao`,
 * `ItemsDao`, `LabelsDao` and `SelectionsDao`, the same seams `kk store ingest/label` uses.
 */
async function seedCollectStore(): Promise<void> {
    const store = await openStore({ path: storeDbPath() });
    try {
        const sourceCounts = { 'aihot-ingest': 20, 'horizon-ingest': 7 };
        await store.collectRuns.start({ runId: 'r-a', startedAt: Date.now() - 3_600_000, sourceCounts });
        const docs = Array.from({ length: 27 }, (_, index) => ({
            id: `g81-seed-${index}`,
            title: `Seeded collect item ${index + 1}`,
            body: `Seeded body ${index + 1}`,
            // One item carries a canonical URL so the Items tab renders a link, and a second carries a long
            // unbroken URL so the Media Desk Collect inbox overflow regression stays covered.
            ...(index === 0
                ? { sourceUri: 'https://example.com/collect/first' }
                : index === 1
                  ? { sourceUri: `https://news.google.com/rss/articles/${'CBMi'.repeat(70)}` }
                  : {}),
            metadata: { source: index < 20 ? 'aihot-ingest' : 'horizon-ingest' },
        }));
        const stored = await store.items.upsertDocs('r-a', docs);
        const [first = '', second = '', third = '', fourth = ''] = stored.newIds;
        // `labels_current` joins on `items.content_hash`, so an observation must carry the hash it
        // was made against — the same value the real label pass stamps (design §3).
        const hashOf = async (itemId: string): Promise<string | null> =>
            (await store.items.findById(itemId))?.contentHash ?? null;
        const decisionId = 'kk-item-category';
        await store.labels.recordObservation({
            itemId: first,
            decisionId,
            value: 'ai-news',
            maker: 'heuristic',
            source: 'heuristic',
            runId: 'r-a',
            contentHash: await hashOf(first),
        });
        await store.labels.recordObservation({
            itemId: second,
            decisionId,
            value: 'ai-news',
            maker: 'model:interview',
            source: 'model',
            confidence: 'HIGH',
            rawConfidence: 0.9,
            runId: 'r-a',
            contentHash: await hashOf(second),
        });
        // A second model answer below `min_confidence`: the same value at MEDIUM, so the run's own
        // histogram carries all three confidence levels the UI must show (HIGH/MEDIUM/LOW).
        await store.labels.recordObservation({
            itemId: fourth,
            decisionId,
            value: 'ai-news',
            maker: 'model:interview',
            source: 'model',
            confidence: 'MEDIUM',
            rawConfidence: 0.6,
            runId: 'r-a',
            contentHash: await hashOf(fourth),
        });
        await store.labels.recordObservation({
            itemId: third,
            decisionId,
            value: 'other',
            maker: 'default',
            source: 'default',
            confidence: 'LOW',
            runId: 'r-a',
            contentHash: await hashOf(third),
        });
        await store.selections.insertMany([
            { topic: 'ai-news', itemId: first, runId: 'r-a', storyId: first, status: 'selected' },
            {
                topic: 'ai-news',
                itemId: second,
                runId: 'r-a',
                storyId: second,
                status: 'published',
                publishedAt: Date.now(),
            },
            { topic: 'ai-news', itemId: third, runId: 'r-a', storyId: third, status: 'dropped' },
        ]);
        await store.collectRuns.finish('r-a', {
            status: 'done',
            inserted: stored.inserted,
            updated: stored.updated,
            sourceCounts,
            finishedAt: Date.now(),
        });
    } finally {
        await store.close();
    }
}

/**
 * G82/0320 — seed the supply context for the d-funnel run: one positive `aihot-ingest` tick and
 * five items, both recorded 2 h before the run's own `startedAt`, i.e. INSIDE the configured
 * `[startedAt − 24h, startedAt)` window. `horizon-ingest` is deliberately absent from the window,
 * so the panel must show 0 recorded contributions and unknown health for it.
 */
async function seedDailySupply(): Promise<void> {
    const response = await boardFetch(`${boardOrigin}/api/runs/d-funnel`);
    expect(response.status).toBe(200);
    const run = ((await response.json()) as { run: { startedAt: string | null } }).run;
    const startedAt = run.startedAt === null || run.startedAt === undefined ? null : Date.parse(run.startedAt);
    if (startedAt === null || !Number.isFinite(startedAt)) throw new Error('d-funnel carries no startedAt');
    const at = startedAt - 2 * 3_600_000;
    const store = await openStore({ path: storeDbPath() });
    try {
        await store.collectRuns.start({
            runId: 'd-supply-tick',
            startedAt: at,
            sourceCounts: { 'aihot-ingest': 5 },
        });
        await store.collectRuns.finish('d-supply-tick', { status: 'done', finishedAt: at + 1 });
        await store.items.upsertDocs(
            'd-supply-tick',
            Array.from({ length: 5 }, (_, index) => ({
                id: `d-supply-${index}`,
                title: `Daily supply item ${index}`,
                body: `Supply body ${index}`,
                metadata: { source: 'aihot-ingest' },
            })),
            at,
        );
    } finally {
        await store.close();
    }
}

/**
 * G81/0319 — seed 35 extra tick days (one `collect_runs` row each) so the All range has more than
 * one 30-day aggregate page. Each row is a valid empty source-count map: the plugin table must show
 * the named plugins as zero, never invent a count.
 */
async function seedChannelTicks(): Promise<void> {
    const store = await openStore({ path: storeDbPath() });
    try {
        const now = Date.now();
        const dayMs = 86_400_000;
        for (let i = 0; i < 35; i += 1) {
            const startedAt = now - (i + 1) * dayMs;
            await store.collectRuns.start({ runId: `pg-${i}`, startedAt, sourceCounts: {} });
            await store.collectRuns.finish(`pg-${i}`, { status: 'done', finishedAt: startedAt + 1 });
        }
    } finally {
        await store.close();
    }
}

async function consoleErrorsDuring(fn: () => Promise<void>): Promise<string[]> {
    if (page === null) throw new Error('browser page not ready');
    const errors: string[] = [];
    // Installed `spur self serve` calls `Bun.serve` without `idleTimeout: 0` (default 10 s), while
    // its `/api/events/planning` SSE keepalive fires every 15 s. An idle host stream is therefore
    // cut with `net::ERR_INCOMPLETE_CHUNKED_ENCODING` around 10 s (e.g. right after the 9 s AC6
    // mid-flight switch test), emitting both a `requestfailed` and a console error anchored to that
    // exact host SSE URL. Filter ONLY that host-owned idle cut; every reader/module/other error
    // still fails the assertion.
    const planningSseUrl = `${boardOrigin}/api/events/planning`;
    const isHostPlanningSseIdleCut = (url: string, detail: string): boolean =>
        url === planningSseUrl && detail.includes('ERR_INCOMPLETE_CHUNKED_ENCODING');
    const onConsole = (message: ConsoleMessage): void => {
        if (message.type() !== 'error') return;
        const text = message.text();
        if (isHostPlanningSseIdleCut(message.location().url, text)) return;
        errors.push(text);
    };
    const onPageError = (error: Error): void => {
        errors.push(error.message);
    };
    // A console line names the failure but never the resource: `net::ERR_INCOMPLETE_CHUNKED_ENCODING`
    // failed this suite once (CI run 44852346749, 2026-11-21) and the text alone could not say which
    // response was cut, so the occurrence cost a rerun instead of a diagnosis. Requests the browser
    // cancels for its own reasons (a navigation, a superseded load) are not failures and stay silent.
    const onRequestFailed = (request: Request): void => {
        const failure = request.failure();
        if (failure === null || failure.errorText.includes('ERR_ABORTED')) return;
        if (isHostPlanningSseIdleCut(request.url(), failure.errorText)) return;
        errors.push(`${request.method()} ${request.url()} — ${failure.errorText}`);
    };
    page.on('console', onConsole);
    page.on('pageerror', onPageError);
    page.on('requestfailed', onRequestFailed);
    try {
        await fn();
    } finally {
        page.off('console', onConsole);
        page.off('pageerror', onPageError);
        page.off('requestfailed', onRequestFailed);
    }
    return errors;
}

/** The Overview table row for one run id (the run link text is the exact id). */
function overviewRow(runId: string): Locator {
    if (page === null) throw new Error('browser page not ready');
    return page
        .locator('.kk-collect-table tbody tr')
        .filter({ has: page.locator('.kk-collect-run-link', { hasText: new RegExp(`^${runId}$`) }) });
}

/** Build the whole fixture: install, runs, captures, artifacts, servers, browser. */
async function setup(): Promise<void> {
    spur = resolveSpur();
    // 1. Pack the CLI exactly as an install would (the `prepack` hook builds the board assets too),
    //    then extract it into the throwaway project — never the source checkout.
    const packDir = realTempDir('kk-installed-pack-');
    // `bun pm pack --quiet` prints the absolute tarball path as its final stdout line (the preceding
    // lines are its `prepack` build log). The pack runs `prepack` -> build into the SHARED workspace
    // trees, so it is serialized against any other packer with `withBuildLock`.
    const tarball = (
        await withBuildLock(() => shell('bun', ['pm', 'pack', '--destination', packDir, '--quiet'], CLI_DIR))
    )
        .trim()
        .split('\n')
        .pop()
        ?.trim();
    if (tarball === undefined || !tarball.endsWith('.tgz') || !existsSync(tarball)) {
        throw new Error(`bun pm pack produced an unexpected artifact: ${tarball ?? '(none)'}`);
    }
    project = realTempDir('kk-installed-project-');
    installedPkg = join(project, 'node_modules', INSTALLED);
    mkdirSync(installedPkg, { recursive: true });
    shell('tar', ['-xzf', tarball, '-C', installedPkg, '--strip-components=1'], project);
    cliEntry = join(installedPkg, 'dist/index.js');
    if (!existsSync(cliEntry)) throw new Error(`the packed install does not carry the CLI binary: ${cliEntry}`);
    for (const module of MODULES) {
        if (!existsSync(join(installedPkg, 'dist/board', module.entry, 'index.js'))) {
            throw new Error(`the packed install does not carry the ${module.entry} module`);
        }
    }

    // 2. Project config + workflow definitions.
    writeProjectConfig();
    writeWorkflows();

    // 3. Deterministic runs: two collect runs with different outputs, a same-workspace pair for
    //    supersession, a capture with no artifacts, and one daily run with final audio.
    for (const runId of ['r-a', 'r-b', 'r-sup-old', 'r-sup-new', 'r-empty']) runWorkflow('kk-collect', runId);
    runWorkflow('kk-daily-ai-voice2', 'd-audio');
    runWorkflow('kk-daily-ai-voice2', 'd-conf');
    // G82/0320: one run per funnel gate, plus the mismatched full run and the unknown run.
    for (const runId of ['d-funnel', 'd-mismatch', 'd-script', 'd-floor', 'd-empty', 'd-qce', 'd-unk']) {
        runWorkflow('kk-daily-ai-voice2', runId);
    }

    // 4. Captures + hand-written artifacts (the installed capture seam writes the record + marker).
    capture('kk-collect', 'r-a', '.works/kk-collect/S1', 'S1', ['limit=10']);
    writeCollectArtifacts('.works/kk-collect/S1', 'S1', 'alpha');
    capture('kk-collect', 'r-b', '.works/kk-collect/S2', 'S2', ['limit=20']);
    writeCollectArtifacts('.works/kk-collect/S2', 'S2', 'beta');
    capture('kk-collect', 'r-sup-old', '.works/kk-collect/S3', 'S3', ['limit=7']);
    writeCollectArtifacts('.works/kk-collect/S3', 'S3', 'superseded');
    capture('kk-collect', 'r-sup-new', '.works/kk-collect/S3', 'S3');
    capture('kk-collect', 'r-empty', '.works/kk-collect/S4', 'S4');
    capture('kk-daily-ai-voice2', 'd-audio', '.works/kk-daily-ai-voice2/D1', 'D1', ['publish_enabled=true']);
    writeDailyAudio('.works/kk-daily-ai-voice2/D1', 'D1');
    writeDailyConfidence('.works/kk-daily-ai-voice2/D1', 'D1', 'HIGH');
    capture('kk-daily-ai-voice2', 'd-conf', '.works/kk-daily-ai-voice2/D2', 'D2');
    writeDailyConfidence('.works/kk-daily-ai-voice2/D2', 'D2', 'HIGH');
    // G82/0320: funnel workspaces — every capture carries the configured window and episode bounds.
    const funnelSettings = ['window=24h', 'episode_min_minutes=15', 'episode_max_minutes=25'];
    const funnelDirs: Record<string, string> = {
        'd-funnel': 'F1',
        'd-mismatch': 'F2',
        'd-script': 'F3',
        'd-floor': 'F4',
        'd-empty': 'F5',
        'd-qce': 'F6',
        'd-unk': 'F7',
    };
    for (const [runId, stamp] of Object.entries(funnelDirs)) {
        capture(
            'kk-daily-ai-voice2',
            runId,
            `.works/kk-daily-ai-voice2/${stamp}`,
            stamp,
            runId === 'd-mismatch' ? [...funnelSettings, 'publish_enabled=true'] : funnelSettings,
        );
        writeDailyFunnelFiles(`.works/kk-daily-ai-voice2/${stamp}`, stamp, runId);
    }
    // 4b. G81/0309: the store plane, seeded through the real DAOs (r-a has a row, r-b none).
    await seedCollectStore();
    // 4c. G81/0319: 35 extra tick days so the All channel-yield aggregate spans multiple pages.
    await seedChannelTicks();
    // 4d. G88/0565: two Daily AI News days — today still running, yesterday settled.
    seedNewsDays();
    // 4e. G88/0566: two IT Content runs (one settled with a publish window, one still running).
    seedArticleRuns();

    // 5. The installed Board serves the browser contributions and their module API.
    const boardPort = freePort();
    boardOrigin = `http://127.0.0.1:${boardPort}`;
    const boardServer = spawnServer(
        'board',
        'installed Board (spur self serve)',
        [...spur, 'self', 'serve', '--port', String(boardPort), '--host', '127.0.0.1', '--no-open', '--cwd', project],
        project,
        // The LAN-origin case below reaches this same listener under a non-loopback hostname.
        { ...BOARD_AUTH_ENV, SPUR_CORS_ORIGINS: `http://${LAN_HOST}:${boardPort}` },
    );
    await waitFor(`${boardOrigin}/api/health`, boardServer);
    for (const module of MODULES) {
        await waitFor(`${moduleApi(module.id)}/api/health`, boardServer);
    }
    // 5a. G88/0566: Spur allows one server per project, so a sibling project (same modules, same
    // installed package, `KK_WORKS_DIR` pinned to THIS project's works root) serves the plane-ON Board.
    // The IT Content case previews real actions there without unlocking the plane-off Board every other
    // case asserts. A `kk` shim runs this packed CLI: the plane spawns `kk` from PATH, and an operator's
    // global install may predate the verbs under test. The case previews; `article-new` is its one launch.
    const twin = realTempDir('kk-installed-actions-');
    // A copy, not a symlink: Spur refuses module paths that resolve outside the project root.
    cpSync(join(installedPkg, 'dist/board'), join(twin, 'node_modules', INSTALLED, 'dist/board'), { recursive: true });
    mkdirSync(join(twin, '.spur'), { recursive: true });
    writeFileSync(
        join(twin, '.spur/config.yaml'),
        readFileSync(join(project, '.spur/config.yaml'), 'utf-8').replace(
            `name: ${PROJECT_NAME}`,
            `name: ${PROJECT_NAME}-actions`,
        ),
    );
    mkdirSync(join(twin, 'briefs'), { recursive: true });
    writeFileSync(join(twin, 'briefs/e2e-brief.md'), '# Zig build system\n\nA short brief for the E2E.\n');
    writeFileSync(join(twin, 'kk-config.yaml'), 'board:\n  actions:\n    enabled: true\n');
    const shimDir = join(twin, 'bin');
    mkdirSync(shimDir);
    writeFileSync(join(shimDir, 'kk'), `#!/bin/sh\nexec "${process.execPath}" "${cliEntry}" "$@"\n`, { mode: 0o755 });
    const actionsPort = freePort();
    actionsOrigin = `http://127.0.0.1:${actionsPort}`;
    const actionsServer = spawnServer(
        'board-actions',
        'installed Board with the action plane on',
        [...spur, 'self', 'serve', '--port', String(actionsPort), '--host', '127.0.0.1', '--no-open', '--cwd', twin],
        twin,
        {
            ...BOARD_AUTH_ENV,
            KK_CONFIG: join(twin, 'kk-config.yaml'),
            KK_WORKS_DIR: join(project, '.works'),
            PATH: `${shimDir}:${process.env.PATH ?? ''}`,
        },
    );
    await waitFor(`${actionsOrigin}/api/modules/kk-desk/api/health`, actionsServer);
    // 5b. G82/0320: in-window supply for d-funnel — a tick plus items BACKDATED to 2 h before the
    // run's own start, through the real DAOs (no raw SQL).
    await seedDailySupply();

    // 6. A real browser; a missing runtime fails the setup loudly.
    try {
        browser = await chromium.launch({ args: [`--host-resolver-rules=MAP ${LAN_HOST} 127.0.0.1`] });
    } catch (error) {
        const cause = error instanceof Error ? error.message : String(error);
        throw new Error(`Chromium is unavailable — run \`bunx playwright install chromium\`. Cause: ${cause}`);
    }
    page = await browser.newPage();
    // Cookies ignore ports, so this also signs the actions twin in; the LAN hostname needs its own.
    await signIn(page.context(), boardOrigin, [boardOrigin, `http://${LAN_HOST}:${boardPort}`]);
    page.setDefaultTimeout(15_000);
}

/**
 * A `YYYYMMDD` key `offset` days from today. `bun test` runs in UTC while Chromium uses the machine's
 * zone, so the seeded days sit one day back: inside the browser's last-31-local-days range either way.
 */
function localDayKey(offset: number): string {
    const now = new Date();
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    return `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
}

/** G88/0565: a running day (receipt + one open step) and a settled day with a publish plan. */
function seedNewsDays(): void {
    const days = [
        { day: localDayKey(-1), status: 'running', ended: false },
        { day: localDayKey(-2), status: 'done', ended: true },
    ];
    for (const { day, status, ended } of days) {
        const dir = join(project, '.works/kk-news-generate', day);
        mkdirSync(join(dir, '4-publish'), { recursive: true });
        const runId = `kk-news-generate-${day}-e2e`;
        writeFileSync(join(dir, 'schedule-receipt.json'), JSON.stringify({ schemaVersion: 1, runId, status }));
        const step = {
            step: 'extract',
            startedAt: '2026-12-20T12:00:00Z',
            ...(ended ? { endedAt: '2026-12-20T12:00:40Z' } : {}),
        };
        writeFileSync(join(dir, 'step-timing.json'), `${JSON.stringify(step)}\n`);
        writeFileSync(join(dir, '3-draft-article.md'), `# ${day}\n\nseeded draft\n`);
    }
}

/**
 * G88/0566: `bun-workspaces` — settled, judged, one after-generate window with two receipts and a
 * check (same shape as `apps/cli/tests/board/article.test.ts`); `rust-async` — older, still running.
 */
function seedArticleRuns(): void {
    const root = join(project, '.works/kk-article-generate');
    const json = (path: string, value: unknown) => {
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, JSON.stringify(value));
    };
    const running = join(root, 'rust-async');
    json(join(running, 'request.json'), { title: 'Rust async without tears' });
    writeFileSync(
        join(running, 'step-timing.json'),
        `${JSON.stringify({ step: 'outline', startedAt: '2026-12-20T09:00:00Z' })}\n`,
    );
    const past = new Date('2026-12-01T00:00:00Z');
    utimesSync(running, past, past);

    const dir = join(root, 'bun-workspaces');
    json(join(dir, 'request.json'), { title: 'Bun workspaces in practice', locale: 'en' });
    json(join(dir, 'schedule-receipt.json'), {
        schemaVersion: 1,
        runId: 'kk-article-generate-bun-workspaces-1',
        status: 'done',
    });
    writeFileSync(
        join(dir, 'step-timing.json'),
        `${[
            { step: 'draft', startedAt: '2026-12-20T10:00:00Z', endedAt: '2026-12-20T10:05:00Z' },
            { step: 'publish', startedAt: '2026-12-20T10:06:00Z', endedAt: '2026-12-20T10:07:00Z' },
        ]
            .map((row) => JSON.stringify(row))
            .join('\n')}\n`,
    );
    writeFileSync(join(dir, '3-draft-draft-article.md'), '# Bun workspaces\n\nseeded draft\n');
    json(join(dir, '.itc-verdict.json'), {
        verdict: 'PASS',
        confidence: 'MEDIUM',
        rubric: 'tech-accuracy',
        score: 0.8,
    });
    const parentRunId = 'kk-content-bun-workspaces';
    json(join(dir, '4-publish/bundle.json'), {
        runId: parentRunId,
        parentRunId,
        runDate: '2026-12-20',
        contentType: 'itc',
        variants: { article: {} },
    });
    writeFileSync(join(dir, '4-publish/run-date.txt'), '2026-12-20\n');
    const plan = JSON.stringify({
        schemaVersion: 1,
        window: 'after-generate',
        runDate: '2026-12-20',
        parentRunId,
        bundleRunId: parentRunId,
        presetName: 'itc',
        presetDigest: 'd',
        rows: ['medium-pub', 'infoq-pub'].map((id, index) => ({
            id,
            plugin: id,
            variant: 'article',
            tier: index + 1,
            window: 'after-generate',
            mode: index === 0 ? 'live' : 'draft',
            required: index === 0,
            approval: 'none',
            status: 'planned',
            payloadPath: `4-publish/payloads/${id}.json`,
            payloadDigest: 'p',
        })),
        excluded: [],
    });
    writeFileSync(join(dir, '4-publish/plan.after-generate.json'), plan);
    const planDigest = new Bun.CryptoHasher('sha256').update(plan).digest('hex');
    const receipt = (target: string, status: string, url: string) => ({
        schemaVersion: 1,
        target,
        plugin: target,
        window: 'after-generate',
        parentRunId,
        planDigest,
        payloadDigest: 'p',
        profile: 'article',
        mode: 'live',
        status,
        effect: status === 'succeeded' ? 'confirmed' : 'none',
        url,
        attemptId: 'attempt-1',
    });
    json(
        join(dir, '4-publish/receipts/medium-pub.json'),
        receipt('medium-pub', 'succeeded', 'https://medium.com/p/e2e'),
    );
    json(
        join(dir, '4-publish/receipts/infoq-pub.json'),
        receipt('infoq-pub', 'succeeded', 'https://www.infoq.com/e2e'),
    );
    json(join(dir, '4-publish/check.after-generate.json'), {
        schemaVersion: 1,
        window: 'after-generate',
        plugins: [
            { plugin: 'medium-pub', ok: true },
            { plugin: 'infoq-pub', ok: true },
        ],
    });
}

/** Open one module route (optionally with a query and a hash) and wait for its shell to mount. */
async function openModule(id: string, query = '', hash = ''): Promise<void> {
    if (page === null) throw new Error('browser page not ready');
    // A URL that differs from the current one only by its hash is a same-document navigation for the
    // browser, which never remounts the module: leave the page first so a hashed deep link is read on load.
    if (hash !== '') await page.goto('about:blank');
    const search = query === '' ? '' : `?${query}`;
    const fragment = hash === '' ? '' : `#${hash}`;
    await page.goto(`${boardOrigin}/board/modules/${id}${search}${fragment}`, {
        waitUntil: 'domcontentloaded',
    });
    // `.kk-board` is rendered by the module itself, so the host's own diagnostic (an unusable
    // `webModule`, a 404 page) shows up only as a bare selector timeout. Carry the rendered text and
    // the page errors into the failure so the cause is named.
    const errors: string[] = [];
    const onConsole = (message: ConsoleMessage): void => {
        if (message.type() === 'error') errors.push(message.text());
    };
    const onPageError = (error: Error): void => {
        errors.push(error.message);
    };
    page.on('console', onConsole);
    page.on('pageerror', onPageError);
    try {
        await page.waitForSelector('.kk-board', { timeout: 15_000 });
    } catch {
        const body = (await page.locator('body').innerText()).replace(/\s+/g, ' ').trim().slice(0, 400);
        const detail = errors.length === 0 ? '' : ` | errors: ${errors.join(' | ')}`;
        throw new Error(`module ${id} never mounted at ${page.url()}: ${body}${detail}`);
    } finally {
        page.off('console', onConsole);
        page.off('pageerror', onPageError);
    }
}

/** Wait until the run selector or table carries an option/row for `runId`. */
async function waitForRunOption(runId: string): Promise<void> {
    if (page === null) throw new Error('browser page not ready');
    const selector = page.locator(
        `.kk-board-run-selector select option[value="${runId}"], select[name="run"] option[value="${runId}"]`,
    );
    if ((await selector.count()) > 0) {
        await selector.first().waitFor({
            state: 'attached',
            timeout: 15_000,
        });
    } else {
        await page
            .locator('.kk-collect-table tbody tr, .kk-collect-run-link, .kk-card, .kk-stat-grid')
            .first()
            .waitFor({
                state: 'attached',
                timeout: 15_000,
            });
    }
}

/** Encode a module deep-link query. */
function query(params: Record<string, string> = {}): string {
    return new URLSearchParams(params).toString();
}

function moduleApi(id: string = 'kk-collect'): string {
    return `${boardOrigin}/api/modules/${id}`;
}

/** A reader request carrying the correct Board origin header. */
function readerFetch(path: string, init: RequestInit = {}): Promise<Response> {
    return boardFetch(`${moduleApi('kk-collect')}${path}`, {
        ...init,
        headers: { origin: boardOrigin, ...(init.headers as Record<string, string> | undefined) },
    });
}

/** The daily run's recorded safety confidence as the INSTALLED reader projects it. */
async function dailySafetyConfidence(runId: string): Promise<string | null> {
    const response = await readerFetch(`/api/workflows/kk-daily-ai-voice2/runs/${runId}/results`);
    expect(response.status, runId).toBe(200);
    const body = (await response.json()) as { summary: { safety: { confidence: string | null } | null } };
    return body.summary.safety?.confidence ?? null;
}

let ready = false;
beforeAll(async () => {
    await setup();
    ready = true;
}, 240_000);

afterAll(async () => {
    if (browser !== null) await browser.close().catch(() => undefined);
    await Promise.all(children.map(stopChild));
    for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
});

describe('installed Board native modules (AC1/AC7)', () => {
    it('serves the two surviving modules at distinct host routes', async () => {
        if (!ready || page === null) throw new Error('setup did not complete');
        for (const module of MODULES) {
            await openModule(module.id, query());
            expect(await page.locator(`.kk-board-${module.entry}`).count(), module.id).toBe(1);
            const heading = await page.locator('h1').first().textContent();
            expect(heading?.trim(), module.id).toBe(module.name);
            // Collect keeps the legacy four-tab strip; Media Desk ships eight tabs on `ModuleTabs`
            // (0556: Hub & Pipeline, Editorial Studio, A/V Production, Publish Center, Schedule &
            // Ops, Run Inspector; G88/0565: the two interim content consoles).
            const tabCount = module.id === 'kk-desk' ? 8 : module.id === 'kk-research' ? 0 : 4;
            const selector = module.id === 'kk-desk' ? '[role="tab"]' : '.kk-board-tabs button';
            expect(await page.locator(selector).count(), module.id).toBe(tabCount);
        }
    }, 30_000);

    it('serves module assets from the installed package, not the checkout', async () => {
        if (!ready) throw new Error('setup did not complete');
        for (const module of MODULES) {
            const response = await boardFetch(`${boardOrigin}/modules/${module.id}/index.js`);
            expect(response.status, module.id).toBe(200);
            const served = await response.text();
            const installed = readFileSync(join(installedPkg, 'dist/board', module.entry, 'index.js'), 'utf-8');
            // Byte-identical to the packed file: no source-checkout import can be satisfying this.
            expect(served, module.id).toBe(installed);
            expect(installed, module.id).toContain('webModule');
            expect(
                installed.split('\n').filter((line) => line.startsWith('import ')).length,
                module.id,
            ).toBeGreaterThan(0);
        }
    }, 30_000);

    it('mounts Collect when the Board is opened on a non-loopback hostname', async () => {
        if (!ready || page === null) throw new Error('setup did not complete');
        const lanOrigin = `http://${LAN_HOST}:${new URL(boardOrigin).port}`;
        await page.goto(`${lanOrigin}/board/modules/kk-collect`, { waitUntil: 'commit' });
        await page.waitForSelector('.kk-board-collect', { timeout: 15_000 });
        const body = await page.locator('body').innerText();
        expect(body).not.toContain('could not be displayed');
        // Native reads still resolve: the same-origin store routes answer on the LAN hostname.
        await waitForRunOption('r-a');
    }, 30_000);
});

describe('run selection and deep links (AC2)', () => {
    it('restores a saved ?run=&tab= deep link and keeps both in the URL', async () => {
        if (!ready || page === null) throw new Error('setup did not complete');
        // G81/0308 keeps shipped `?tab=results` links alive: the alias resolves to Run Details.
        await openModule('kk-collect', query({ run: 'r-b', tab: 'results', range: '7d' }));
        await waitForRunOption('r-b');
        if ((await page.locator('.kk-board-run-selector select').count()) > 0) {
            expect(await page.locator('.kk-board-run-selector select').inputValue()).toBe('r-b');
        }
        expect((await page.locator('.kk-board-tabs button[aria-current="page"]').textContent())?.trim()).toBe(
            'Run Details',
        );
        const url = new URL(page.url());
        expect(url.searchParams.get('run')).toBe('r-b');
        expect(url.searchParams.get('tab')).toBe('runs');
        expect(url.searchParams.get('range')).toBe('7d');
    }, 30_000);

    it('retains the selected run across tab changes, a reload and back/forward', async () => {
        if (!ready || page === null) throw new Error('setup did not complete');
        await openModule('kk-collect', query({ run: 'r-b', tab: 'results' }));
        await waitForRunOption('r-b');
        // AC2 "across all tabs": visit every Collect tab, ending on selections for the reload below.
        for (const [tab, label] of [
            ['summary', 'Summary'],
            ['runs', 'Run Details'],
            ['items', 'Items'],
            ['selections', 'Selections'],
        ] as const) {
            await page.locator('.kk-board-tabs').getByRole('button', { name: label, exact: true }).click();
            await page.waitForTimeout(200);
            expect(new URL(page.url()).searchParams.get('tab'), tab).toBe(tab);
            expect(new URL(page.url()).searchParams.get('run'), tab).toBe('r-b');
            expect((await page.locator('.kk-board-tabs button[aria-current="page"]').textContent())?.trim()).toBe(
                label,
            );
        }
        await page.reload({ waitUntil: 'domcontentloaded' });
        await waitForRunOption('r-b');
        expect(new URL(page.url()).searchParams.get('tab')).toBe('selections');
        // A browser back/forward must not lose the module's own run/tab selection.
        await page.goto(`${boardOrigin}/board`, { waitUntil: 'domcontentloaded' });
        await page.goBack({ waitUntil: 'domcontentloaded' });
        await page.waitForSelector('.kk-board');
        expect(new URL(page.url()).searchParams.get('run')).toBe('r-b');
    }, 30_000);
});

describe('explicit states (AC3)', () => {
    it('states an empty workbench as empty, never with invented items or counts', async () => {
        if (!ready || page === null) throw new Error('setup did not complete');
        // G861: the retired `kk-itc` was the module that rendered "No runs recorded …". The desk is
        // the surviving article module, so the explicit-empty-state assertion moves to it: an empty
        // workbench must say so (0 streak, no items) rather than fabricate activity.
        await openModule('kk-desk', query());
        await page.waitForTimeout(600);
        const body = (await page.locator('.kk-board-desk').innerText()).replace(/\s+/g, ' ');
        // The hero KPI is the single streak statement (the duplicate line below the capture bar was
        // removed in 0514 R2).
        expect(body).toContain('Capture streak 0');
        expect(body).toContain('0 capture day(s)');
        expect(body).toContain('0 capture day(s)');
        expect(await page.locator('.kk-desk-column .kk-desk-card').count()).toBe(0);
    }, 30_000);

    it('marks a selected run with no artifacts as missing, never invented counts', async () => {
        if (!ready || page === null) throw new Error('setup did not complete');
        const results = (await (await readerFetch('/api/workflows/kk-collect/runs/r-empty/results')).json()) as {
            availability: string;
            summary: { inserted: unknown };
            artifacts: { availability: string }[];
        };
        expect(results.availability).toBe('missing');
        expect(results.summary.inserted).toBeNull();
        expect(results.artifacts.every((artifact) => artifact.availability === 'missing')).toBe(true);
        await openModule('kk-collect', query({ run: 'r-empty', tab: 'results' }));
        await page.waitForTimeout(800);
        await overviewRow('r-empty').getByRole('button', { name: 'Inspect' }).click();
        await page.locator('.kk-modal-card').waitFor();
        await page.locator('.kk-modal-card .kk-badge').first().waitFor({ state: 'attached', timeout: 15_000 });
        expect(await page.locator('body').innerText()).toContain('missing');
        await page.locator('.kk-modal-footer').getByRole('button', { name: 'Close' }).click();
        await page.locator('.kk-modal-backdrop').waitFor({ state: 'detached' });
    }, 30_000);
});

/** The Hub's layout figures, measured live in the browser. */
interface HubLayout {
    docScrollWidth: number;
    innerWidth: number;
    shellRight: number;
    maxRowRight: number;
    buttonsVisible: boolean;
    gapInput1To2: number;
    gapInput2ToBtn: number;
    cardBorderTopWidth: number;
    alignment: Record<'diagnostic' | 'hero' | 'capture' | 'inbox', { left: number; right: number }>;
}

describe('Media Desk shell and Studio (G864, 0556)', () => {
    it('drives the six tabs, the Hub, both Pipeline modes, the Ops sub-tabs and Studio in both themes', async () => {
        if (!ready || page === null) throw new Error('setup did not complete');
        const target = page;
        const itemId = await seedDeskItem();
        // The Reference Inbox is collapsed once user ideas exist (0514 R3), so open it — and reopen
        // it after every remount of the Hub (a Studio swap), because that open state is not kept.
        const openInbox = async (): Promise<void> => {
            if ((await target.locator('[data-testid="ref-inbox-toggle"]').getAttribute('aria-expanded')) === 'false') {
                await target.locator('[data-testid="ref-inbox-toggle"]').click();
            }
            await target.locator('.kk-desk-inbox > li').first().waitFor({ timeout: 15_000 });
        };
        const measureHub = (): Promise<HubLayout> =>
            target.evaluate(() => {
                const shell = document.querySelector('.kk-board-desk > div');
                if (shell === null) throw new Error('missing ModuleShell');
                const shellRect = shell.getBoundingClientRect();
                const rows = Array.from(document.querySelectorAll('.kk-desk-inbox > li'));
                const maxRowRight = Math.max(...rows.map((row) => row.getBoundingClientRect().right));
                const buttons = Array.from(document.querySelectorAll('.kk-desk-inbox > li button'));
                // Each reference row offers TWO actions (Promote to Idea + Attach Ref), so the
                // assertion is "every action is visible inside the shell", not 1:1 with rows.
                const buttonsVisible =
                    buttons.length >= rows.length &&
                    buttons.every((btn) => {
                        const rect = btn.getBoundingClientRect();
                        return rect.width > 0 && rect.right <= shellRect.right + 1;
                    });
                const inputs = Array.from(document.querySelectorAll('.kk-desk-capture .input'));
                const captureBtn = document.querySelector('.kk-desk-capture button[type="submit"]');
                const typeSelect = document.querySelector('.kk-desk-capture select[aria-label="Output type"]');
                // select + title + notes; the type select must come first (0514 R1).
                if (inputs.length !== 3 || captureBtn === null || typeSelect === null) {
                    throw new Error('missing capture controls');
                }
                if (inputs[0] !== typeSelect) throw new Error('the output-type select must lead the capture bar');
                const firstInputRect = (inputs[1] as Element).getBoundingClientRect();
                const secondInputRect = (inputs[2] as Element).getBoundingClientRect();
                const captureBtnRect = captureBtn.getBoundingClientRect();
                const card = document.querySelector('.kk-desk-hero .card-border');
                if (card === null) throw new Error('missing hero card');
                const header = document.querySelector('.kk-board-desk > div > div:first-child');
                const diagnostic = document.querySelector('.kk-board-desk div[role="status"].m-4');
                const hero = document.querySelector('.kk-desk-hero');
                const capture = document.querySelector('.kk-desk-capture');
                const inbox = document.querySelector('.kk-desk-inbox');
                if (header === null || diagnostic === null || hero === null || capture === null || inbox === null) {
                    throw new Error('missing layout block for alignment check');
                }
                const headerRect = header.getBoundingClientRect();
                const alignDelta = (el: Element) => {
                    const rect = el.getBoundingClientRect();
                    return {
                        left: Math.abs(rect.left - headerRect.left),
                        right: Math.abs(rect.right - headerRect.right),
                    };
                };
                return {
                    docScrollWidth: document.documentElement.scrollWidth,
                    innerWidth: window.innerWidth,
                    shellRight: shellRect.right,
                    maxRowRight,
                    buttonsVisible,
                    gapInput1To2: secondInputRect.left - firstInputRect.right,
                    gapInput2ToBtn: captureBtnRect.left - secondInputRect.right,
                    cardBorderTopWidth: Number.parseFloat(getComputedStyle(card).borderTopWidth),
                    alignment: {
                        diagnostic: alignDelta(diagnostic),
                        hero: alignDelta(hero),
                        capture: alignDelta(capture),
                        inbox: alignDelta(inbox),
                    },
                };
            });
        const expectHubLayout = (layout: HubLayout, theme: string): void => {
            expect(layout.docScrollWidth, theme).toBeLessThanOrEqual(layout.innerWidth + 1);
            expect(layout.maxRowRight, theme).toBeLessThanOrEqual(layout.shellRight + 1);
            expect(layout.buttonsVisible, theme).toBe(true);
            expect(layout.gapInput1To2, theme).toBeLessThanOrEqual(24);
            expect(layout.gapInput2ToBtn, theme).toBeLessThanOrEqual(24);
            expect(layout.cardBorderTopWidth, theme).toBeGreaterThanOrEqual(1);
            for (const block of ['diagnostic', 'hero', 'capture', 'inbox'] as const) {
                expect(layout.alignment[block].left, `${theme} ${block}`).toBeLessThanOrEqual(1);
                expect(layout.alignment[block].right, `${theme} ${block}`).toBeLessThanOrEqual(1);
            }
        };
        /** `aria-selected` of the one tab named `name`: `"true"` while that tab is the active one. */
        const selectedTab = (name: string): Promise<string | null> =>
            target.getByRole('tab', { name, exact: true }).getAttribute('aria-selected');
        const errors = await consoleErrorsDuring(async () => {
            await openModule('kk-desk', query());

            // The strip is the kit's `ModuleTabs`, in contract order: Ideas and Content merged into
            // the Hub, and Schedule, Insights and Styles became Schedule & Ops sub-tabs (0556 R1).
            expect((await target.locator('[role="tab"]').allTextContents()).map((text) => text.trim())).toEqual([
                'Hub & Pipeline',
                'Editorial Studio',
                'A/V Production',
                'Publish Center',
                'Schedule & Ops',
                'Run Inspector',
                'Daily AI News · interim',
                'IT Content · interim',
            ]);
            // The Hub is the default tab; the seeded item's card is what settles the default state.
            expect(await selectedTab('Hub & Pipeline')).toBe('true');
            await target.locator('.kk-desk-card').first().waitFor({ timeout: 15_000 });
            await openInbox();
            expectHubLayout(await measureHub(), 'initial');

            // Needs Attention (0556 R2): four cards — three computed counts and the one shell-level
            // GPU render panel. The counts come from the item details, so they settle only once that
            // read has answered; until then the strip shows `…`, never a zero it has not counted.
            // Failed Runs and Paused Operator Gates have no producer yet (0556 F1): each prints an em
            // dash and says so rather than a zero that reads as "all clear", and keeps its action link.
            // Frozen Bundles Ready is counted from staged items, so its zero is a real one.
            expect(await target.locator('.kk-desk-hero .kk-desk-kpi-label').allTextContents()).toEqual([
                'Failed Runs',
                'Paused Operator Gates',
                'GPU renders in flight',
                'Frozen Bundles Ready',
            ]);
            expect(await target.locator('.kk-desk-hero > .card-border').count()).toBe(4);
            expect(await target.locator('.kk-desk-hero .kk-desk-attention-jobs').count()).toBe(1);
            await target.locator('.kk-desk-hero .kk-desk-kpi-value', { hasText: /^0$/ }).first().waitFor({
                timeout: 15_000,
            });
            expect(await target.locator('.kk-desk-hero .kk-desk-kpi-value').allTextContents()).toEqual(['—', '—', '0']);
            expect(await target.locator('.kk-desk-hero .kk-desk-hint').allTextContents()).toEqual([
                'Not reported yet — nothing records this.',
                'Not reported yet — nothing records this.',
            ]);
            expect(
                await target
                    .locator('.kk-desk-hero .kk-desk-attention-link')
                    .evaluateAll((links) => links.map((link) => [link.textContent?.trim(), link.getAttribute('href')])),
            ).toEqual([
                ['Open tab', '#tab=inspector'],
                ['Open tab', '#tab=av'],
                ['Open tab', '#tab=publish'],
            ]);
            // The strip's columns come from board.css, not from the host grid utilities the Hub
            // dropped (0556 F2): four tracks on a desktop, two on a tablet, one on a phone.
            const tracks = async (): Promise<number> =>
                target
                    .locator('.kk-desk-attention')
                    .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
            const viewport = target.viewportSize();
            if (viewport === null) throw new Error('the page has no viewport');
            expect(await tracks()).toBe(4);
            await target.setViewportSize({ width: 1000, height: viewport.height });
            expect(await tracks()).toBe(2);
            await target.setViewportSize({ width: 600, height: viewport.height });
            expect(await tracks()).toBe(1);
            await target.setViewportSize(viewport);
            expect(await tracks()).toBe(4);

            // Quick Capture: the six-format bar selects the capture template (0556 R3). Its buttons
            // sit inside the capture form, so each is `type="button"`: a format click must not submit.
            const formats = target.locator('.kk-desk-segment button');
            expect(await formats.count()).toBe(6);
            // Each label is preceded by its format glyph (`aria-hidden`), which is not part of the name.
            expect((await formats.allTextContents()).map((text) => text.trim().replace(/^[^\w]+/u, ''))).toEqual([
                'Article',
                'Image',
                'Storyboard',
                'Song',
                'Podcast',
                'Video',
            ]);
            expect(
                await formats.evaluateAll((buttons) =>
                    buttons.every((button) => (button as HTMLButtonElement).type === 'button'),
                ),
            ).toBe(true);
            await target.locator('.kk-desk-segment button', { hasText: 'Video' }).click();
            const pressed = await target.locator('.kk-desk-segment button[aria-pressed="true"]').allTextContents();
            expect(pressed).toHaveLength(1);
            expect(pressed[0]?.endsWith('Video')).toBe(true);
            expect(await target.locator('.kk-desk-capture select[aria-label="Output type"]').inputValue()).toBe(
                'video',
            );
            expect(await target.locator('.kk-desk-template-hint').innerText()).toContain('Video template:');
            expect(await target.locator('.kk-desk-notice').count()).toBe(0);

            // Pipeline (0556 R3): Board is the default and Table replaces it (never both at once).
            expect(await target.locator('.kk-desk-kanban').count()).toBe(1);
            expect(await target.locator('.kk-desk-column').count()).toBe(5);
            expect(await target.locator('.kk-desk-kanban .kk-desk-card').count()).toBe(1);
            expect(await target.locator('.kk-desk-toggle button[aria-pressed="true"]').innerText()).toBe('Board');
            await target.locator('.kk-desk-toggle button', { hasText: 'Table' }).click();
            expect(await target.locator('.kk-desk-kanban').count()).toBe(0);
            expect(await target.locator('table.kk-desk-table').count()).toBe(1);
            expect(await target.locator('table.kk-desk-table tbody tr').count()).toBe(1);
            expect(await target.locator('.kk-desk-toggle button[aria-pressed="true"]').innerText()).toBe('Table');
            await target.locator('.kk-desk-toggle button', { hasText: 'Board' }).click();
            expect(await target.locator('table.kk-desk-table').count()).toBe(0);
            expect(await target.locator('.kk-desk-kanban .kk-desk-card').count()).toBe(1);

            // The format pills filter the Pipeline and live in the hash.
            await target.locator('.kk-desk-format-pills button', { hasText: 'Image' }).click();
            await target.waitForURL((url) => url.hash === '#tab=hub&type=image');
            expect(await target.locator('.kk-desk-kanban .kk-desk-card').count()).toBe(0);
            expect(await target.locator('.kk-desk-column').count()).toBe(5);
            await target.locator('.kk-desk-format-pills button', { hasText: 'All formats' }).click();
            await target.waitForURL((url) => url.hash === '#tab=hub');
            expect(await target.locator('.kk-desk-kanban .kk-desk-card').count()).toBe(1);

            // Schedule & Ops: the three former tabs are sub-tabs on one route (0556 R1).
            await target.getByRole('tab', { name: 'Schedule & Ops' }).click();
            await target.waitForURL((url) => url.hash === '#tab=ops');
            const opsTabs = target.getByRole('tablist', { name: 'Schedule & Ops views' });
            expect((await opsTabs.getByRole('tab').allTextContents()).map((text) => text.trim())).toEqual([
                'Schedule',
                'Insights',
                'Collectors',
                'Brand & Styles',
            ]);
            // Schedule: a real seven-column month table above the horizontal queue dock (0561 R3).
            expect(await opsTabs.getByRole('tab', { name: 'Schedule' }).getAttribute('aria-selected')).toBe('true');
            expect(await target.locator('table.kk-desk-month').count()).toBe(1);
            expect(await target.locator('table.kk-desk-month th').count()).toBe(7);
            expect(await target.locator('.kk-desk-rail').count()).toBe(1);

            // Collectors (0561 R3): the readback fleet panel and the captured-feedback list. With no
            // readback.json in the throwaway config both render their empty states (read-only; the
            // action plane stays off).
            await opsTabs.getByRole('tab', { name: 'Collectors' }).click();
            await target.waitForURL((url) => url.hash === '#tab=ops&ops=collectors');
            expect(await target.locator('.kk-desk-collectors').count()).toBe(1);
            await target.locator('[data-testid="collectors-empty"]').waitFor({ timeout: 15_000 });
            expect(await target.locator('[data-testid="collectors-empty"]').count()).toBe(1);
            expect(await target.locator('[data-testid="feedback-empty"]').count()).toBe(1);

            // Insights: the KPI cards, then the chart/table toggle.
            await opsTabs.getByRole('tab', { name: 'Insights' }).click();
            await target.waitForURL((url) => url.hash === '#tab=ops&ops=insights');
            expect(await target.locator('.kk-desk-kpi-value').count()).toBe(3);
            // Insights renders the bare `kk-desk-hero` (no attention class), so it needs that rule's
            // own grid back: it was deleted with the Hub strip's rewrite and the cards stacked (0556 F2).
            expect(
                await target
                    .locator('.kk-desk-hero')
                    .filter({ has: target.locator('.kk-desk-kpi-value') })
                    .first()
                    .evaluate((el) => getComputedStyle(el).display),
            ).toBe('grid');
            expect(await target.locator('.kk-desk-chart svg').count()).toBe(1);

            // Brand & Styles: the extraction form is the sub-tab's one action.
            await opsTabs.getByRole('tab', { name: 'Brand & Styles' }).click();
            await target.waitForURL((url) => url.hash === '#tab=ops&ops=brand');
            expect(await target.locator('.kk-desk-extract input').count()).toBe(1);

            // The tabs tasks 0557-0561 own show their interim panels: the format-matched item picker
            // on the two Studio tabs, Publish Center behind its item selector, and two placeholders.
            await target.getByRole('tab', { name: 'Editorial Studio' }).click();
            await target.waitForURL((url) => url.hash === '#tab=editorial');
            expect(await target.locator('.kk-desk-item-picker > li').count()).toBe(1);
            await target.getByRole('tab', { name: 'A/V Production' }).click();
            await target.waitForURL((url) => url.hash === '#tab=av');
            expect(await target.locator('[data-testid="studio-picker-empty"]').count()).toBe(1);
            await target.getByRole('tab', { name: 'Publish Center' }).click();
            await target.waitForURL((url) => url.hash === '#tab=publish');
            expect(await target.locator('select[aria-label="Publish item"] option').count()).toBe(2);
            expect(await target.locator('[data-testid="publish-empty"]').count()).toBe(1);
            await target.getByRole('tab', { name: 'Run Inspector' }).click();
            await target.waitForURL((url) => url.hash === '#tab=inspector');
            expect(await target.locator('[data-testid="inspector-empty"]').count()).toBe(1);

            // Studio: opened from the Hub pipeline, carrying the selection in the hash. An article
            // item edits on Editorial Studio — the tab its format belongs to (0556 R1).
            await target.getByRole('tab', { name: 'Hub & Pipeline' }).click();
            await target.waitForURL((url) => url.hash === '#tab=hub');
            await target.locator('.kk-desk-card').first().click();
            await target.waitForSelector('.kk-desk-studio', { timeout: 15_000 });
            expect(new URL(target.url()).hash).toContain('tab=editorial&item=');
            expect(await selectedTab('Editorial Studio')).toBe('true');
            expect(await target.locator('.kk-desk-studio-rail textarea').count()).toBe(1);
            // G868 R6: the cover compositor moved into the format body (`studio-article`), so the
            // cover is located by its own class rather than by the header it used to sit in.
            expect(await target.locator('.kk-desk-cover canvas').count()).toBe(1);
            expect(
                (await target.locator('.kk-desk-hero-header .kk-desk-actions button').allTextContents()).map((text) =>
                    text.trim(),
                ),
            ).toEqual(['Save', 'Plan & Produce', 'Undo', 'Quality gates', 'Freeze', 'Export']);
            // 0560: the duplicate draft-publish button and bottom channel drawer are gone; Studio's
            // header links to the dedicated Publish Center for this item instead.
            expect(
                await target.locator('.kk-desk-studio-head a', { hasText: 'Publish Center' }).getAttribute('href'),
            ).toBe(`#tab=publish&item=${encodeURIComponent(itemId)}`);
            expect(await target.locator('[data-testid="publish-drawer"]').count()).toBe(0);
            // An article item renders the Editor | Split | Preview toggle defaulting to Preview-only;
            // the production mode picker is gone because the body itself is chosen by the item's format (G868 R6).
            expect(await target.locator('.kk-desk-studio-article .kk-desk-toggle button').count()).toBe(3);
            expect(
                await target
                    .locator('.kk-desk-studio-article button[aria-label="Preview"]')
                    .getAttribute('aria-pressed'),
            ).toBe('true');
            expect(await target.locator('[data-testid="desk-preview"]').count()).toBe(1);
            expect(await target.locator('.kk-desk-studio-body textarea').count()).toBe(1);
            expect(await target.locator('.kk-desk-studio-article .kk-desk-editor').count()).toBe(0);
            await target.screenshot({ path: join(REPO, '.spur/run/G869-board-studio.png') });
            // Switching to Split mounts the Markdown editor beside the preview.
            await target.locator('.kk-desk-studio-article button[aria-label="Split"]').click();
            expect(await target.locator('.kk-desk-studio-body textarea').count()).toBe(2);
            expect(await target.locator('.kk-desk-studio-article .kk-desk-editor').count()).toBe(1);
            await target.locator('.kk-desk-studio-article button[aria-label="Preview"]').click();
            // 0558: the 6-step lifecycle stepper and the three Quality & Safety judge cards render
            // even before a production or a verdict exists (UNKNOWN, never a silent pass).
            expect(await target.locator('.kk-desk-studio-steps .step').count()).toBe(6);
            expect(await target.locator('.kk-desk-judges .kk-desk-judge').count()).toBe(3);
            expect(await target.locator('.kk-desk-locale-tabs button').count()).toBe(1);

            // The action plane is off in this fixture, so the lock banner is the visible contract.
            expect((await target.locator('.kk-board-desk').innerText()).replace(/\s+/g, ' ')).toContain(
                'Mutations are disabled',
            );

            // Back returns to the tab the item was opened from.
            await target.locator('.kk-desk-studio-head button').first().click();
            await target.waitForURL((url) => url.hash === '#tab=hub');
            await target.locator('.kk-desk-studio').waitFor({ state: 'detached' });
            expect(await selectedTab('Hub & Pipeline')).toBe('true');
            expect(await target.locator('.kk-desk-hero').count()).toBe(1);

            // Both host themes: the module still renders, keeps the Hub's layout contract and raises
            // no console error.
            for (const theme of ['light', 'dark']) {
                await target.evaluate((value) => document.documentElement.setAttribute('data-theme', value), theme);
                expect(await target.locator('.kk-board-desk .kk-desk-capture').count(), theme).toBe(1);
                const ink = await target.evaluate(
                    () => getComputedStyle(document.querySelector('.kk-board-desk') as Element).color,
                );
                expect(ink, theme).not.toBe('');
                await openInbox();
                expectHubLayout(await measureHub(), theme);
            }

            // A v2 bookmark keeps working (0556): Ideas is the Hub, a v2 Studio deep link opens
            // Studio there, and Styles is Schedule & Ops on Brand & Styles — each rewritten to its
            // canonical v3 hash.
            await openModule('kk-desk', query(), 'tab=ideas');
            await target.waitForURL((url) => url.hash === '#tab=hub');
            expect(await selectedTab('Hub & Pipeline')).toBe('true');
            expect(await target.locator('.kk-desk-hub').count()).toBe(1);
            await openModule('kk-desk', query(), `tab=ideas&item=${itemId}`);
            await target.waitForSelector('.kk-desk-studio', { timeout: 15_000 });
            await target.waitForURL((url) => url.hash === `#tab=hub&item=${itemId}`);
            expect(await selectedTab('Hub & Pipeline')).toBe('true');
            await openModule('kk-desk', query(), 'tab=styles');
            await target.waitForURL((url) => url.hash === '#tab=ops&ops=brand');
            expect(await selectedTab('Schedule & Ops')).toBe('true');
            expect(await selectedTab('Brand & Styles')).toBe('true');
            expect(await target.locator('.kk-desk-extract input').count()).toBe(1);
        });
        expect(errors).toEqual([]);
    }, 120_000);

    it('names an unreadable item instead of counting around it, and rewrites a v2 link in place (0556 F3/F4)', async () => {
        if (!ready || page === null) throw new Error('setup did not complete');
        const target = page;
        // Seeded here, not borrowed from the walkthrough above: this case stands on its own.
        const itemId = await seedDeskItem();

        // Its detail read fails on this mount: the Hub still mounts, the strip settles without the
        // item, and the shell says so in one line that screen readers announce too.
        const detailUrl = `${moduleApi('kk-desk')}/api/desk/items/${itemId}`;
        await target.route(detailUrl, (route) =>
            route.fulfill({ status: 500, contentType: 'text/plain', body: 'unreadable' }),
        );
        const errors = await consoleErrorsDuring(async () => {
            await openModule('kk-desk', query());
            const unreadable = target.getByRole('status').filter({ hasText: /^1 item unreadable/ });
            await unreadable.waitFor({ timeout: 15_000 });
            expect((await unreadable.innerText()).replace(/\s+/g, ' ')).toBe(
                '1 item unreadable — Needs Attention and the quality pills leave it out; Reload reads it again.',
            );
            expect(await target.locator('.kk-desk-hero .kk-desk-kpi-value').allTextContents()).toEqual(['—', '—', '0']);
        });
        await target.unroute(detailUrl);
        // The stubbed read is the browser's own failed-resource line; nothing else may have errored.
        expect(errors.filter((text) => !text.includes('status of 500'))).toEqual([]);

        // A v2 link entered in the address bar names the state the module is already in under its
        // old spelling: the hash is rewritten in place, so Back returns to where the user was instead
        // of landing on the same state again.
        await target.getByRole('tab', { name: 'Editorial Studio', exact: true }).click();
        await target.waitForURL((url) => url.hash === '#tab=editorial');
        await target.evaluate((hash) => {
            globalThis.location.hash = hash;
        }, `#tab=ideas&item=${itemId}`);
        await target.waitForURL((url) => url.hash === `#tab=hub&item=${itemId}`);
        await target.goBack();
        await target.waitForURL((url) => url.hash === '#tab=editorial');
        expect(
            await target.getByRole('tab', { name: 'Editorial Studio', exact: true }).getAttribute('aria-selected'),
        ).toBe('true');
    }, 60_000);
});

describe('workspace supersession and reader isolation (AC4/AC5)', () => {
    it('marks a superseded earlier run without impersonating later outputs', async () => {
        if (!ready) throw new Error('setup did not complete');
        const results = (await (await readerFetch('/api/workflows/kk-collect/runs/r-sup-old/results')).json()) as {
            availability: string;
            artifacts: { availability: string }[];
        };
        expect(results.availability).toBe('superseded');
        expect(results.artifacts.every((artifact) => artifact.availability === 'superseded')).toBe(true);
        // The recorded config survives even though the artifacts are superseded (AC4).
        const config = (await (await readerFetch('/api/workflows/kk-collect/runs/r-sup-old/config')).json()) as {
            settings: Record<string, string>;
        };
        expect(config.settings).toEqual({ limit: '7' });
    }, 30_000);

    it('refuses foreign origins, unlisted artifacts, traversal and cross-workflow reads', async () => {
        if (!ready) throw new Error('setup did not complete');
        expect((await readerFetch('/api/workflows/kk-collect/runs/r-a/results')).status).toBe(200);
        // A foreign Origin is refused (403); a non-loopback Host would be too.
        const foreign = await boardFetch(`${moduleApi()}/api/workflows/kk-collect/runs/r-a/results`, {
            headers: { origin: 'http://evil.example' },
        });
        expect(foreign.status).toBe(403);
        expect((await readerFetch('/api/workflows/kk-collect/runs/r-a/artifacts/not-listed')).status).toBe(404);
        expect(
            (
                await readerFetch(
                    `/api/workflows/kk-collect/runs/r-a/artifacts/${encodeURIComponent('../../etc/passwd')}`,
                )
            ).status,
        ).toBe(404);
        // An allowlisted artifact whose bytes are a symlink escaping the workspace is refused too:
        // a normal read succeeds, and the same id 404s once its file is an out-of-tree symlink.
        const facts = join(project, '.works/kk-collect/S1', '20-facts', 'S1_02_collect_core-facts.md');
        const originalFacts = readFileSync(facts);
        expect((await readerFetch('/api/workflows/kk-collect/runs/r-a/artifacts/facts')).status).toBe(200);
        rmSync(facts);
        symlinkSync('/etc/passwd', facts);
        try {
            expect((await readerFetch('/api/workflows/kk-collect/runs/r-a/artifacts/facts')).status).toBe(404);
        } finally {
            rmSync(facts);
            writeFileSync(facts, originalFacts);
        }
        // The daily run is not readable under the collect workflow.
        expect((await readerFetch('/api/workflows/kk-collect/runs/d-audio/results')).status).toBe(404);
    }, 30_000);
});

describe('truthful refresh, usability and media (AC6/AC7)', () => {
    it('keeps a truthful view when the reader is unavailable', async () => {
        if (!ready || page === null) throw new Error('setup did not complete');
        const moduleRoutes = '**/api/modules/kk-collect/**';
        await page.route(moduleRoutes, (route) => route.abort());
        try {
            await openModule('kk-collect');
            await waitForRunOption('r-a');
            const banner = page.locator('.kk-board-reader-offline-banner');
            await banner.waitFor();
            expect(await banner.innerText()).toContain('Board module API unavailable');
        } finally {
            await page.unroute(moduleRoutes);
        }
    }, 30_000);

    it('is keyboard-usable at a narrow viewport', async () => {
        if (!ready || page === null) throw new Error('setup did not complete');
        await page.setViewportSize({ width: 480, height: 900 });
        try {
            await openModule('kk-collect', query({ run: 'r-a' }));
            expect(await page.locator('.kk-board-tabs').getAttribute('aria-label')).toBe('Collect tabs');
            const buttons = page.locator('.kk-board-tabs button');
            expect(await buttons.count()).toBe(4);
            await buttons.nth(1).focus();
            await page.keyboard.press('Enter');
            await page.waitForTimeout(200);
            expect((await page.locator('.kk-board-tabs button[aria-current="page"]').textContent())?.trim()).toBe(
                'Run Details',
            );
        } finally {
            await page.setViewportSize({ width: 1280, height: 900 });
        }
    }, 30_000);

    it('serves audio byte ranges with a correct Content-Range', async () => {
        if (!ready) throw new Error('setup did not complete');
        const path = '/api/workflows/kk-daily-ai-voice2/runs/d-audio/artifacts/audio';
        const whole = await readerFetch(path);
        expect(whole.status).toBe(200);
        expect(whole.headers.get('content-type')).toBe('audio/mpeg');
        const ranged = await readerFetch(path, { headers: { range: 'bytes=0-3' } });
        expect(ranged.status).toBe(206);
        expect(ranged.headers.get('content-range')).toMatch(/^bytes 0-3\/64$/);
        expect((await ranged.arrayBuffer()).byteLength).toBe(4);
        expect((await readerFetch(path, { headers: { range: 'bytes=9999-' } })).status).toBe(416);
    }, 30_000);
});

describe('settings and broken contributions (AC7/AC8)', () => {
    it('lists the workflow-backed modules once each under Settings → Workflows and links there from a module', async () => {
        if (!ready || page === null) throw new Error('setup did not complete');
        await page.goto(`${boardOrigin}/board/settings/workflows`, { waitUntil: 'domcontentloaded' });
        // The dropdown lists workflows only after the registry loads ("Loading registered
        // workflows…"), so wait for the kk entries to appear rather than reading an empty `<select>`.
        await page.waitForFunction(
            () => {
                const select = document.querySelector('select');
                if (select === null) return false;
                return Array.from(select.options).some((option) =>
                    option.textContent?.trim().startsWith('kk-collect '),
                );
            },
            undefined,
            { timeout: 15_000 },
        );
        const options = (await page.locator('select').first().locator('option').allTextContents()).map((text) =>
            text.trim(),
        );
        // Settings → Workflows lists WORKFLOW-BACKED modules only: `kk-desk` registers a Board
        // contribution but no workflow of its own (it drives kk-publish), so it is not in this list.
        for (const module of MODULES.filter(
            (candidate) => candidate.id !== 'kk-desk' && candidate.id !== 'kk-research',
        )) {
            expect(
                options.filter((text) => text.startsWith(`${module.id} `)),
                module.id,
            ).toHaveLength(1);
        }
        // The module keeps definitions in Settings rather than duplicating a viewer endpoint.
        await openModule('kk-collect', query({ run: 'r-a', tab: 'config' }));
        await page.waitForTimeout(400);
        await overviewRow('r-a').getByRole('button', { name: 'Inspect' }).click();
        await page.locator('.kk-modal-card').waitFor();
        const settingsLink = page.locator('.kk-modal-card a[href="/board/settings/workflows"]');
        await settingsLink.first().waitFor({ state: 'attached', timeout: 15_000 });
        expect(await settingsLink.count()).toBeGreaterThan(0);
        await page.locator('.kk-modal-footer').getByRole('button', { name: 'Close' }).click();
        await page.locator('.kk-modal-backdrop').waitFor({ state: 'detached' });
    }, 30_000);

    it('keeps built-in Board navigation usable when a contribution fails', async () => {
        if (!ready || page === null) throw new Error('setup did not complete');
        const bundle = join(installedPkg, 'dist/board/collect/index.js');
        const original = readFileSync(bundle);
        writeFileSync(bundle, 'throw new Error("broken contribution");\n');
        try {
            // The broken entry never mounts `.kk-board`: the host must show its containment panel.
            await page.goto(`${boardOrigin}/board/modules/kk-collect?${query()}`, { waitUntil: 'domcontentloaded' });
            await page.getByText('could not be displayed').first().waitFor({ timeout: 15_000 });
            const text = await page.locator('body').innerText();
            expect(text).toContain('could not be displayed');
            expect(text).toContain('Other modules stay usable');
            // The host shell (and its navigation) survives the failed contribution.
            const board = await page.goto(`${boardOrigin}/board`, { waitUntil: 'domcontentloaded' });
            expect(board?.status()).toBe(200);
            const navLink = page.locator('a[href^="/board"]').first();
            await navLink.waitFor({ state: 'visible', timeout: 15_000 });
            expect(await page.locator('a[href^="/board"]').count()).toBeGreaterThan(0);
            // A sibling contribution still renders.
            await openModule('kk-desk', query());
            expect((await page.locator('h1').first().textContent())?.trim()).toBe('Media Desk');
        } finally {
            writeFileSync(bundle, original);
        }
    }, 30_000);
});

describe('judge confidence vocabulary (AC3/AC7)', () => {
    it('accepts only HIGH/MEDIUM/LOW and reports anything else as an explicit unknown', async () => {
        if (!ready || page === null) throw new Error('setup did not complete');
        const verdict = join(project, '.works/kk-daily-ai-voice2/D2', '24-script', 'D2_09_safety-judge_verdict.json');
        // The three recognized levels round-trip through the installed reader unchanged.
        for (const level of ['HIGH', 'MEDIUM', 'LOW']) {
            writeFileSync(verdict, JSON.stringify({ verdict: 'PASS', confidence: level }));
            expect(await dailySafetyConfidence('d-conf'), level).toBe(level);
        }
        // An out-of-vocabulary or absent confidence is never echoed — it projects as null.
        for (const confidence of ['CERTAIN', 'high', 'HIGHEST', null, undefined]) {
            writeFileSync(
                verdict,
                JSON.stringify({ verdict: 'PASS', ...(confidence === undefined ? {} : { confidence }) }),
            );
            expect(await dailySafetyConfidence('d-conf'), String(confidence)).toBeNull();
        }
        // The console renders the verdict its digest carries (server-validated, G83/0439); the
        // retired Summary view's "Safety confidence" fact is gone with the run-centric module, so
        // the browser half of this case retires here and 0441 re-covers it on the per-run tabs.
    }, 30_000);
});

describe('Media Desk IT Content interim console (G88/0566)', () => {
    /** Open the Desk on the plane-ON Board (same project) at one hash, and wait for the shell. */
    async function openActionsDesk(view: Page, hash: string): Promise<void> {
        await view.goto('about:blank');
        await view.goto(`${actionsOrigin}/board/modules/kk-desk#${hash}`, { waitUntil: 'domcontentloaded' });
        await view.waitForSelector('.kk-board', { timeout: 15_000 });
    }

    it('picks a content folder, opens every pane, previews a live publish without sending it, creates a run from a brief, and reloads from the hash', async () => {
        if (!ready || page === null) throw new Error('setup did not complete');
        const view: Page = page;
        const artifacts = join(REPO, '.works/test-artifacts/g88');
        mkdirSync(artifacts, { recursive: true });
        const transcript: Record<string, unknown> = {};
        const sent: { url: string; body: unknown }[] = [];
        const onRequest = (request: Request): void => {
            if (request.method() === 'POST' && request.url().includes('/api/actions/')) {
                sent.push({ url: new URL(request.url()).pathname, body: request.postDataJSON() });
            }
        };
        view.on('request', onRequest);
        try {
            const errors = await consoleErrorsDuring(async () => {
                // 1. Plane-off Board: both interim tabs route; IT Content defaults to the newest folder.
                await openModule('kk-desk', query(), 'tab=itc');
                await view.getByTestId('console-header').waitFor();
                expect(await view.locator('#desk-itc-slug').inputValue()).toBe('bun-workspaces');
                expect(await view.locator('#desk-itc-slug option').allTextContents()).toEqual([
                    'bun-workspaces · settled · Bun workspaces in practice',
                    'rust-async · running · Rust async without tears',
                ]);
                expect(await view.getByTestId('console-actions').innerText()).toContain('Mutations are disabled');
                const lockedForm = view.getByTestId('itc-new-run');
                await lockedForm.locator('summary').click();
                expect(await lockedForm.getByRole('button', { name: 'Create run' }).isDisabled()).toBe(true);
                expect(await lockedForm.innerText()).toContain('Mutations are disabled.');
                await view.locator('#desk-itc-slug').selectOption('rust-async');
                await view.waitForFunction(() => globalThis.location.hash.includes('slug=rust-async'));
                await view.getByTestId('console-header').filter({ hasText: 'running' }).waitFor();
                transcript.runningHeader = await view.getByTestId('console-header').innerText();

                // 2. Plane-on Board, deep-linked to the settled run: header, timeline, verification, artifacts.
                await openActionsDesk(view, 'tab=itc&slug=bun-workspaces');
                const header = view.getByTestId('console-header');
                await header.waitFor();
                const headerText = await header.innerText();
                expect(headerText).toContain('all clear');
                expect(headerText).toContain('2/2');
                expect(await header.getByRole('link', { name: 'View trace' }).getAttribute('href')).toBe(
                    '#tab=inspector&run=kk-article-generate-bun-workspaces-1',
                );
                const timeline = await view.getByTestId('console-timeline').innerText();
                expect(timeline).toContain('draft');
                expect(timeline).toContain('publish');
                const verification = view.getByTestId('console-verification');
                const verificationText = await verification.innerText();
                expect(verificationText).toContain('PASS (MEDIUM, 0.8)');
                expect(verificationText).toContain('check 2/2 ok');
                expect(await verification.getByRole('link', { name: 'medium-pub' }).getAttribute('href')).toBe(
                    'https://medium.com/p/e2e',
                );
                const artifactPane = view.getByTestId('console-artifacts');
                await artifactPane.getByRole('button', { name: 'judge · verdict' }).click();
                await view.getByTestId('console-editor-verdict').waitFor();
                expect(await view.getByTestId('console-editor-verdict').innerText()).toContain('tech-accuracy');
                await artifactPane.getByRole('button', { name: 'draft · draft' }).click();
                const editor = view.getByTestId('console-editor-draft');
                await editor.waitFor();
                expect(await editor.locator('textarea').inputValue()).toContain('seeded draft');
                transcript.header = headerText;
                transcript.verification = verificationText;

                // 3. Preview the LIVE publish: a real server preview (dry-run argv + minted token); the
                //    run button stays locked until the slug is typed, and it is never clicked.
                const live = view
                    .getByTestId('console-action-article-publish')
                    .filter({ has: view.getByText('publish after-generate', { exact: true }) });
                const previewStarted = Date.now();
                await live.getByRole('button', { name: 'preview' }).click();
                // The plane spawns the real `kk … --dry-run` (cold bundle load): seconds, not a click away.
                await live.getByTestId('console-preview-argv').waitFor({ timeout: 45_000 });
                transcript.previewMs = Date.now() - previewStarted;
                expect(await live.getByTestId('console-preview-argv').innerText()).toBe(
                    'kk article publish --slug bun-workspaces --window after-generate',
                );
                expect(await live.getByRole('button', { name: 'run' }).isDisabled()).toBe(true);
                transcript.livePreviewDryRun = await live.locator('pre').allInnerTexts();
                await view.screenshot({ path: join(artifacts, 'itc-console-preview.png'), fullPage: true });
                await live.getByRole('button', { name: 'cancel' }).click();

                // 4. New run from a brief: the one launch in this case (local `kk article new`, no publish).
                const form = view.getByTestId('itc-new-run');
                await form.locator('summary').click();
                await form.getByRole('textbox', { name: 'slug' }).fill('Bad Slug');
                await form.getByRole('textbox', { name: 'brief (project-relative .md)' }).fill('briefs/e2e-brief.md');
                expect(await form.innerText()).toContain('slug must be lowercase');
                await form.getByRole('textbox', { name: 'slug' }).fill('zig-build');
                await form.getByRole('button', { name: 'Create run' }).click();
                await form.getByText('kk article new --slug zig-build --from briefs/e2e-brief.md accepted').waitFor();
                await view.waitForFunction(() => globalThis.location.hash.includes('slug=zig-build'));
                const created = join(project, '.works/kk-article-generate/zig-build/request.json');
                const deadline = Date.now() + 20_000;
                while (!existsSync(created) && Date.now() < deadline) await Bun.sleep(200);
                expect(existsSync(created)).toBe(true);
                transcript.createdRequest = JSON.parse(readFileSync(created, 'utf-8'));

                // 5. Hash reload lands on the same folder.
                await view.reload({ waitUntil: 'domcontentloaded' });
                await view.getByTestId('console-header').waitFor();
                expect(await view.locator('#desk-itc-slug').inputValue()).toBe('zig-build');
                await view.screenshot({ path: join(artifacts, 'itc-console-created.png'), fullPage: true });
            });
            expect(errors).toEqual([]);
        } finally {
            view.off('request', onRequest);
        }
        // Exactly one launch was sent, and it was the local `article-new`: every publish POST was a preview.
        const launches = sent.filter((entry) => typeof (entry.body as { token?: unknown }).token === 'string');
        expect(launches.map((entry) => entry.url.split('/').at(-1))).toEqual(['article-new']);
        expect(sent.filter((entry) => entry.url.endsWith('/article-publish')).length).toBe(1);
        transcript.actionPosts = sent;
        writeFileSync(join(artifacts, 'itc-console.json'), `${JSON.stringify(transcript, null, 4)}\n`);
    }, 150_000);
});

describe('Media Desk Daily AI News interim console (G88/0565)', () => {
    it('defaults to the newest day, shows the running header and copy-only routine actions, and survives a missing day', async () => {
        if (!ready || page === null) throw new Error('setup did not complete');
        const view: Page = page;
        const today = localDayKey(-1);
        const yesterday = localDayKey(-2);
        const artifacts = join(REPO, '.works/test-artifacts/g88');
        mkdirSync(artifacts, { recursive: true });
        const evidence: Record<string, unknown> = { today, yesterday };
        const errors = await consoleErrorsDuring(async () => {
            await openModule('kk-desk', query(), 'tab=daily');
            const header = view.getByTestId('console-header');
            await header.waitFor();
            expect(await view.locator('#desk-daily-day').inputValue()).toBe(today);
            const headerText = await header.innerText();
            expect(headerText).toContain('running');
            expect(headerText).toContain('extract');
            expect(await header.getByRole('link', { name: 'View trace' }).getAttribute('href')).toBe(
                `#tab=inspector&run=kk-news-generate-${today}-e2e`,
            );
            const actions = view.getByTestId('console-actions');
            const actionsText = await actions.innerText();
            // The fixture keeps the plane off: every routine command renders, none can be previewed.
            expect(actionsText).toContain('Mutations are disabled');
            expect(actionsText).toContain(`kk news publish --run-date ${today} --window cn-peak`);
            expect(actionsText).toContain('cancel run');
            expect(await actions.getByRole('button', { name: 'preview' }).count()).toBe(0);
            evidence.headerToday = headerText;
            evidence.routineActions = await view.locator('[data-testid^="console-action-"]').count();
            await view.screenshot({ path: join(artifacts, 'daily-console-today.png'), fullPage: true });

            await view.locator('#desk-daily-day').selectOption(yesterday);
            await view.waitForFunction((day) => globalThis.location.hash.includes(`day=${day}`), yesterday);
            await view.waitForFunction(
                () => !document.querySelector('[data-testid="console-header"]')?.textContent?.includes('refreshing'),
            );
            const settled = await view.getByTestId('console-header').innerText();
            expect(settled).toContain('settled');
            expect(await view.getByTestId('console-actions').innerText()).not.toContain('cancel run');
            evidence.headerYesterday = settled;

            await openModule('kk-desk', query(), 'tab=daily&day=19990101');
            await view.getByText('Could not load 19990101').waitFor();
            expect(await view.locator('#desk-daily-day').isEnabled()).toBe(true);
            await view.screenshot({ path: join(artifacts, 'daily-console-missing-day.png'), fullPage: true });
        });
        expect(errors.filter((message) => !message.includes('404'))).toEqual([]);
        writeFileSync(join(artifacts, 'daily-console.json'), `${JSON.stringify(evidence, null, 4)}\n`);
    }, 60_000);
});

describe('Collect store views over a seeded store (G81/0309 R1)', () => {
    it('never shows the previous run funnel while the selected run is loading', async () => {
        if (!ready || page === null) throw new Error('setup did not complete');
        const view: Page = page;
        // The funnel lives in the Inspect modal, so the stale row it must never show is the previous
        // target's while the new target's store request is still in flight.
        await openModule('kk-collect', query({ run: 'r-a', tab: 'runs' }));
        await waitForRunOption('r-a');
        await view.locator('.kk-collect-table tbody tr').first().waitFor();
        await overviewRow('r-a').getByRole('button', { name: 'Inspect' }).click();
        await view.waitForSelector('.kk-modal-card .kk-collect-funnel .kk-stat-card');
        expect(await view.locator('.kk-modal-card .kk-collect-funnel').innerText()).toContain('aihot-ingest 20');
        await view.locator('.kk-modal-footer').getByRole('button', { name: 'Close' }).click();
        await view.route('**/runs/r-b/store', (route) => route.abort());
        try {
            await overviewRow('r-b').getByRole('button', { name: 'Inspect' }).click();
            await view.waitForSelector('.kk-modal-card');
            const modal = view.locator('.kk-modal-card');
            expect(await modal.innerText()).toContain('The store has not answered for this run yet.');
            expect(await modal.innerText()).not.toContain('aihot-ingest 20');
            const artifacts = join(REPO, '.works/test-artifacts/g81');
            mkdirSync(artifacts, { recursive: true });
            await view.screenshot({ path: join(artifacts, 'collect-run-switch.png') });
        } finally {
            await view.unroute('**/runs/r-b/store');
            if ((await view.locator('.kk-modal-card').count()) > 0) {
                await view.locator('.kk-modal-footer').getByRole('button', { name: 'Close' }).click();
                await view.locator('.kk-modal-backdrop').waitFor({ state: 'detached' });
            }
        }
    }, 30_000);

    it('joins the store onto the run page: banner, r-a counts, r-b has no store row', async () => {
        if (!ready || page === null) throw new Error('setup did not complete');
        const view: Page = page;
        // The collector stays attached for the WHOLE scenario: a console error raised by any
        // assertion step (not only the first load) fails the check.
        const errors = await consoleErrorsDuring(async () => {
            await openModule('kk-collect', query({ tab: 'runs' }));
            await waitForRunOption('r-a');
            await view.locator('.kk-collect-table tbody tr').first().waitFor();
            // The banner measures the seeded `finished_at` against the 6 h schedule.
            const banner = view.locator('.kk-collect-banner');
            expect((await banner.locator('.kk-collect-banner-value').first().innerText()).trim()).toBe('on schedule');
            expect(await banner.innerText()).toContain('since the last stored collection (schedule 6 h)');
            // Spur's own statuses still count what needs attention: the four fixture runs without a row.
            expect(await banner.innerText()).toContain('0 failed · 4 done without a store row · 0 in progress');
            // r-a: the stored columns, each naming its own unit in the header row.
            const cells = overviewRow('r-a').locator('td');
            expect((await cells.nth(3).innerText()).trim()).toBe('done');
            expect((await cells.nth(4).innerText()).trim()).toBe('aihot-ingest 20 · horizon-ingest 7');
            expect((await cells.nth(5).innerText()).trim()).toBe('27');
            expect((await cells.nth(6).innerText()).trim()).toBe('0');
            expect((await cells.nth(7).innerText()).trim()).toBe('4');
            expect((await cells.nth(8).innerText()).trim()).toBe('25%');
            expect((await cells.nth(9).innerText()).trim()).toBe('1 selected · 1 published · 1 dropped');
            // r-b: a done tick with no store row states it — never a fabricated zero.
            expect(await overviewRow('r-b').innerText()).toContain('no store row');
        });
        expect(errors).toEqual([]);
    }, 30_000);

    it('renders the Run Details funnel and label quality in the Inspect modal, including ?tab=results', async () => {
        if (!ready || page === null) throw new Error('setup did not complete');
        const view: Page = page;
        const errors = await consoleErrorsDuring(async () => {
            // A shipped `?tab=results` link resolves to Run Details (design §2).
            await openModule('kk-collect', query({ run: 'r-a', tab: 'results' }));
            await waitForRunOption('r-a');
            expect((await view.locator('.kk-board-tabs button[aria-current="page"]').textContent())?.trim()).toBe(
                'Run Details',
            );
            // The funnel and label quality are the run's drilldown, not a tab body.
            await overviewRow('r-a').getByRole('button', { name: 'Inspect' }).click();
            await view.waitForSelector('.kk-modal-card .kk-collect-funnel .kk-stat-card');
            const cards = view.locator('.kk-modal-card .kk-collect-funnel .kk-stat-card');
            expect(await cards.count()).toBe(4);
            // The stage label is uppercased by CSS, so the assertions read the flattened card text.
            const card = async (index: number): Promise<string> =>
                (await cards.nth(index).innerText()).trim().toLowerCase();
            // Every card names its own unit: items collected, stored, labeled, and yielded downstream.
            expect(await card(0)).toContain('collected');
            expect(await card(0)).toContain('27');
            expect(await card(0)).toContain('aihot-ingest 20 · horizon-ingest 7');
            expect(await card(1)).toContain('stored');
            expect(await card(1)).toContain('27 inserted · 0 updated · 0 unchanged');
            expect(await card(2)).toContain('labeled');
            expect(await card(2)).toContain('4 label rows: 1 heuristic · 2 model · 1 default');
            expect(await card(3)).toContain('downstream');
            expect(await card(3)).toContain('1 selected · 1 published · 1 dropped');
            // Label quality: this run's own rows, per decision, with the confidence histogram.
            const quality = view.locator('.kk-modal-card .kk-collect-quality');
            // The decision heading is uppercased by CSS like the funnel labels.
            expect((await quality.locator('h3').first().innerText()).trim().toLowerCase()).toBe('kk-item-category');
            // The histogram names the three levels the module reports (HIGH/MEDIUM/LOW) plus `none`.
            const headers = await quality.locator('thead th').allInnerTexts();
            expect(headers.map((text) => text.trim())).toEqual(['Value', 'HIGH', 'MEDIUM', 'LOW', 'none']);
            const histogram = async (value: string): Promise<string[]> => {
                const row = quality.locator('tbody tr').filter({ hasText: value });
                return (await row.locator('td').allInnerTexts()).map((text) => text.trim());
            };
            // ai-news: one HIGH model answer, one MEDIUM model answer, and a heuristic row with no level.
            expect(await histogram('ai-news')).toEqual(['ai-news', '1', '1', '0', '1']);
            expect(await histogram('other')).toEqual(['other', '0', '0', '1', '0']);
            // The toggle swaps to the effective (`labels_current`) distribution over the same items.
            await quality.getByRole('button', { name: 'Show effective labels' }).click();
            await view.waitForFunction(
                () =>
                    document.querySelector('.kk-collect-quality table thead th:nth-child(2)')?.textContent === 'Items',
                undefined,
                { timeout: 15_000 },
            );
            expect(await quality.innerText()).toContain('ai-news');
            await view.locator('.kk-modal-footer').getByRole('button', { name: 'Close' }).click();
            await view.locator('.kk-modal-backdrop').waitFor({ state: 'detached' });
        });
        expect(errors).toEqual([]);
    }, 30_000);

    it('pages the Items tab and filters it through the reader route', async () => {
        if (!ready || page === null) throw new Error('setup did not complete');
        const view: Page = page;
        const errors = await consoleErrorsDuring(async () => {
            await openModule('kk-collect', query({ run: 'r-a', tab: 'items' }));
            await waitForRunOption('r-a');
            await view.waitForSelector('.kk-collect-items-table');
            const rows = view.locator('.kk-collect-items-table tbody tr');
            const pager = view.locator('.kk-collect-pager');
            expect(await rows.count()).toBe(25);
            expect(await pager.innerText()).toContain('Page 1 of 2 · 27 items');
            // The one URL-carrying item is a safe link; the rest render as text.
            const link = view.locator('.kk-collect-items-table a[href="https://example.com/collect/first"]');
            expect(await link.count()).toBe(1);
            expect(await link.getAttribute('rel')).toBe('noreferrer');
            // Every row states something in the Labels column: a chip, or the explicit no-label dash.
            expect((await rows.first().locator('td').nth(4).innerText()).trim()).not.toBe('');
            // Page 2 carries the remaining two items.
            await pager.getByRole('button', { name: 'Next' }).click();
            await view.waitForFunction(
                () => document.querySelectorAll('.kk-collect-items-table tbody tr').length === 2,
                undefined,
                { timeout: 15_000 },
            );
            expect(await pager.innerText()).toContain('Page 2 of 2 · 27 items');
            // Switching runs on page 2 must not carry the page over (G81 / task 0312): stored, `r-b`
            // has no row, so the reader answers an available, empty page 1 — a fact 0308 §Items lets
            // the panel state, pager included. A surviving page 2 would show up in that pager; the
            // loading state in between has none, so waiting on the pager is what makes this
            // deterministic (asserting "no empty claim" instead raced the response: CI caught the
            // loaded page, local caught the loading one). Coming back to `r-a` restarts at page 1.
            await view
                .locator('.kk-collect-filter select[name="run"], .kk-board-run-selector select')
                .first()
                .selectOption('r-b');
            await view.waitForFunction(
                () => document.querySelector('.kk-collect-pager')?.textContent?.includes('0 items') ?? false,
                undefined,
                { timeout: 15_000 },
            );
            expect(await pager.innerText()).toContain('Page 1 of 1 · 0 items');
            expect(await rows.count()).toBe(0);
            await view
                .locator('.kk-collect-filter select[name="run"], .kk-board-run-selector select')
                .first()
                .selectOption('r-a');
            await view.waitForSelector('.kk-collect-items-table');
            expect(await pager.innerText()).toContain('Page 1 of 2 · 27 items');
            // One filter, sent to the 0307 route: a new filter restarts at page 1.
            await view.locator('.kk-collect-filter select[name="source"]').selectOption('horizon-ingest');
            await view.waitForFunction(
                () => document.querySelectorAll('.kk-collect-items-table tbody tr').length === 7,
                undefined,
                { timeout: 15_000 },
            );
            expect(await pager.innerText()).toContain('Page 1 of 1 · 7 items');
            const sources = await view.locator('.kk-collect-items-table tbody tr td:nth-child(2)').allInnerTexts();
            expect(sources.map((text) => text.trim())).toEqual(Array.from({ length: 7 }, () => 'horizon-ingest'));
        });
        expect(errors).toEqual([]);
    }, 30_000);
});

describe('Collect store views with the store file removed (G81/0309 R2)', () => {
    it('states board.store.missing, keeps Execution progress, and never creates the store', async () => {
        if (!ready || page === null) throw new Error('setup did not complete');
        const view: Page = page;
        const storePath = storeDbPath();
        // Read the Board's own progress projection first: Execution progress comes from Spur, so a
        // missing store must not change what the tab renders.
        const progress = (await (await boardFetch(`${boardOrigin}/api/runs/r-a/progress`)).json()) as {
            states?: unknown[];
        };
        const recorded = Array.isArray(progress.states) ? progress.states.length : 0;
        const away = `${storePath}.away`;
        // Stop the previous page's polling before moving an active SQLite fixture.
        await view.goto('about:blank');
        renameSync(storePath, away);
        try {
            // Run Details is the store-backed tab: it states the diagnostic instead of a zero.
            await openModule('kk-collect', query({ run: 'r-a', tab: 'runs' }));
            await waitForRunOption('r-a');
            const diagnostic = view.locator('.kk-collect-overview .kk-board-diagnostic').first();
            await diagnostic.waitFor();
            expect(await diagnostic.innerText()).toContain('no kk store at .works/kk.db');
            expect(await view.locator('.kk-collect-banner-value').first().innerText()).toContain('unknown');
            // Execution progress still renders its recorded states (or its explicit absence line) in the modal.
            await overviewRow('r-a').getByRole('button', { name: 'Inspect' }).click();
            await view.locator('.kk-modal-card').waitFor();
            const panel = view.locator('.kk-modal-card');
            if (recorded > 0) {
                await panel.locator('.kk-board-progress li').first().waitFor({ state: 'attached', timeout: 15_000 });
                expect(await panel.locator('.kk-board-progress li').count()).toBeGreaterThanOrEqual(recorded);
            }
            expect(await panel.locator('.kk-board-progress').innerText()).not.toContain('no kk store at .works/kk.db');
            await view.locator('.kk-modal-footer').getByRole('button', { name: 'Close' }).click();
            await view.locator('.kk-modal-backdrop').waitFor({ state: 'detached' });
            // The read must not create the file an open would otherwise materialize.
            expect(existsSync(storePath)).toBe(false);
        } finally {
            await view.goto('about:blank');
            renameSync(away, storePath);
        }
    }, 30_000);
});

describe('Collect channel yield over a seeded store (0319)', () => {
    it('serves both aggregate tables from one read-only route', async () => {
        if (!ready) throw new Error('setup did not complete');
        const now = Date.now();
        const dayMs = 86_400_000;
        const response = await readerFetch(
            `/api/workflows/kk-collect/store/channels?from=${now - 14 * dayMs}&until=${now + dayMs}&page=1`,
        );
        expect(response.status).toBe(200);
        const body = (await response.json()) as {
            availability: string;
            sources: string[];
            plugins: string[];
            bySource: Record<string, number>;
            byDay: { day: string; total: number; sources: Record<string, number> }[];
            runsByDay: { day: string; runs: number; plugins: Record<string, number> | null }[];
            lastPositiveAt: Record<string, number | null>;
        };
        expect(body.availability).toBe('available');
        expect(body.sources).toEqual(['aihot-ingest', 'horizon-ingest']);
        // 20 seeded collect items + the 5 daily-supply items seeded 2 h before d-funnel's start
        // (G82/0320) fall inside this 14-day window.
        expect(body.bySource).toEqual({ 'aihot-ingest': 25, 'horizon-ingest': 7 });
        expect(body.byDay.reduce((sum, day) => sum + day.total, 0)).toBe(32);
        expect(body.plugins).toContain('aihot-ingest');
        expect(body.plugins).toContain('horizon-ingest');
        expect(body.lastPositiveAt['aihot-ingest']).not.toBeNull();
        const tickTotals = body.runsByDay.reduce(
            (acc, day) => {
                if (day.plugins === null) return acc;
                for (const [plugin, count] of Object.entries(day.plugins)) acc[plugin] = (acc[plugin] ?? 0) + count;
                return acc;
            },
            {} as Record<string, number>,
        );
        expect(tickTotals['aihot-ingest']).toBeGreaterThanOrEqual(20);
        expect(tickTotals['horizon-ingest']).toBeGreaterThanOrEqual(7);
    }, 30_000);

    it('renders the two Summary tables, drops label/yield tiles, and keeps range on reload', async () => {
        if (!ready || page === null) throw new Error('setup did not complete');
        const view: Page = page;
        await openModule('kk-collect', query({ tab: 'summary', range: '7d' }));
        await view.waitForSelector('.kk-channel-yield-table');
        await view.waitForSelector('.kk-plugin-run-table');
        expect(new URL(view.url()).searchParams.get('range')).toBe('7d');
        const text = await view.locator('.kk-collect-overview').innerText();
        expect(text).toContain('New items by day and source');
        expect(text).toContain('Collection ticks and plugin contributions');
        expect(text).not.toContain('Label Decisions');
        expect(text).not.toContain('Selection Yield');
        await view.reload({ waitUntil: 'domcontentloaded' });
        await view.waitForSelector('.kk-channel-yield-table');
        expect(new URL(view.url()).searchParams.get('range')).toBe('7d');
        expect(new URL(view.url()).searchParams.get('tab')).toBe('summary');
    }, 30_000);

    it('pages the All aggregate at 30 days per page', async () => {
        if (!ready || page === null) throw new Error('setup did not complete');
        const view: Page = page;
        await openModule('kk-collect', query({ tab: 'summary', range: 'All' }));
        await view.waitForSelector('.kk-channel-yield-table');
        // 36 tick days (r-a plus 35 seeded) exceed one 30-day page.
        await view.waitForSelector('.kk-collect-pager');
        const pager = view.locator('.kk-collect-pager');
        expect(await pager.innerText()).toContain('Page 1 of');
        expect(await pager.innerText()).toContain('days');
        await pager.getByRole('button', { name: 'Next' }).click();
        await view.waitForFunction(
            () => document.querySelector('.kk-collect-pager')?.textContent?.includes('Page 2 of') ?? false,
            undefined,
            { timeout: 15_000 },
        );
    }, 30_000);

    it('degrades a missing store to a bounded diagnostic on the two panels only', async () => {
        if (!ready || page === null) throw new Error('setup did not complete');
        const view: Page = page;
        const storePath = storeDbPath();
        const away = `${storePath}.away`;
        await view.goto('about:blank');
        renameSync(storePath, away);
        try {
            await openModule('kk-collect', query({ tab: 'summary', range: '14d' }));
            const diagnostic = view.locator('.kk-collect-overview .kk-board-diagnostic').first();
            await diagnostic.waitFor();
            expect(await diagnostic.innerText()).toContain('no kk store at .works/kk.db');
            await waitForRunOption('r-a');
            expect(await view.locator('.kk-channel-yield-table').count()).toBe(0);
            expect(existsSync(storePath)).toBe(false);
        } finally {
            await view.goto('about:blank');
            renameSync(away, storePath);
        }
        // The Desk shell holds one cached connection to the same kk.db; the move above leaves it on a
        // stale file (SQLITE_IOERR_VNODE), and its reads must reopen rather than answer 500.
        for (const route of ['state', 'accounts']) {
            const answer = await boardFetch(`${boardOrigin}/api/modules/kk-desk/api/desk/${route}`);
            expect(`${route} ${answer.status}`).toBe(`${route} 200`);
        }
    }, 30_000);
});

/**
 * The G82 funnel/supply panels and the 0390 run-centric Summary/Generation/Publishing news views
 * were retired with the run-centric module (G83/0440, feature R2): their layouts no longer exist, so
 * their Chromium cases are gone rather than skipped. The day-centric console's own E2E (Today,
 * Generation, Publishing, History renders plus one previewed action) is task 0443, and the per-run
 * drill-down coverage returns with 0441 on the existing per-run routes. The reader-level assertions
 * these cases also made survive above (`judge confidence vocabulary` keeps the projection round-trip).
 */

describe('podcast artwork delivery status in CLI and Board (0579 AC1)', () => {
    const partialRecord = (overrides: Record<string, unknown> = {}) => {
        const now = Date.now();
        return {
            schemaVersion: 1,
            runDate: '20261229',
            parentRunId: 'parent-0579',
            bundleDigest: 'd'.repeat(64),
            reviewerRevision: 'rev-0579',
            deliveryIdentity: {
                runDate: '20261229',
                episodeIdentity: {
                    version: 1,
                    date: '20261229',
                    issue: '261229',
                    headline: '测试标题',
                    title: '第261229期 · 测试标题',
                    coverHeadline: '测试标题',
                    supportingSourceIds: ['story-a'],
                    status: 'frozen',
                },
            },
            intent: {
                cover: true,
                social: true,
                cards: ['card-01', 'card-02', 'card-03', 'card-04', 'card-05', 'card-06'],
            },
            assets: [
                {
                    group: 'cover',
                    key: 'cover',
                    path: '23-cover/20261229_07_cover_cover.png',
                    accepted: false,
                    reason: 'pending',
                },
                {
                    group: 'social',
                    key: 'social',
                    path: '23-cover/20261229_07_cover_social.jpg',
                    accepted: false,
                    reason: 'pending',
                },
                ...['01', '02', '03', '04', '05', '06'].map((index) => ({
                    group: 'cards',
                    key: `card-${index}`,
                    path: `25-xhs/cards/card-${index}.png`,
                    accepted: false,
                    reason: 'pending',
                })),
            ],
            state: 'partial',
            attempt: 1,
            maxAttempts: 3,
            nextAction: 'reconcile-artwork',
            dueAt: new Date(now + 13 * 60_000).toISOString(),
            createdAt: new Date(now - 120_000).toISOString(),
            updatedAt: new Date(now - 120_000).toISOString(),
            ...overrides,
        };
    };

    const completeRecord = () => {
        const base = partialRecord();
        return {
            ...base,
            state: 'complete',
            attempt: 0,
            nextAction: 'none',
            dueAt: null,
            assets: base.assets.map((asset) => ({ ...asset, accepted: true, reason: undefined })),
        };
    };

    it('shows partial artwork reasons, age and retry state in Publish Center, the news console and CLI output until verified', async () => {
        if (!ready || page === null) throw new Error('setup did not complete');
        const target = page;

        // 1. A frozen desk item with a partial artwork record: Publish Center shows the status.
        const store = await openDeskStore({ path: storeDbPath() });
        const item = await store.createItem({ title: 'Artwork partial episode', outputType: 'podcast' });
        await store.close();
        const deskWorkDir = join(project, '.works/kk-desk/articles', item.slug === '' ? item.id : item.slug);
        mkdirSync(join(deskWorkDir, '4-publish'), { recursive: true });
        writeFileSync(
            join(deskWorkDir, '4-publish/bundle.json'),
            JSON.stringify({
                schemaVersion: 1,
                runId: 'artwork-0579',
                runDate: '2026-12-29',
                contentType: 'news',
                episode: { title: '第261229期 · 测试标题' },
                variants: { episode: { path: '30-variants/episode.content.json', sha256: 'a'.repeat(64) } },
            }),
        );
        writeFileSync(join(deskWorkDir, '4-publish/artwork-status.json'), JSON.stringify(partialRecord()));
        const errors = await consoleErrorsDuring(async () => {
            await openModule('kk-desk', query(), `tab=publish&item=${encodeURIComponent(item.id)}`);
            const card = target.getByTestId('publish-artwork');
            await card.waitFor({ timeout: 15_000 });
            expect(await target.getByTestId('publish-artwork-state').innerText()).toBe('partial');
            const reasons = await target.getByTestId('publish-artwork-reasons').innerText();
            expect(reasons).toContain('cover/cover: pending');
            expect(reasons).toContain('cards/card-01: pending');
            expect(reasons).toContain('cards/card-06: pending');
            expect(await target.getByTestId('publish-artwork-next').innerText()).toContain('reconcile artwork');
            expect(await target.getByTestId('publish-artwork-age').innerText()).toMatch(/age: \d+[smhd] ago/);
            expect(await target.getByTestId('publish-artwork-retry').innerText()).toBe('retryable · attempt 1/3');
            expect(await target.getByTestId('publish-artwork-accepted').innerText()).toContain(
                '0 accepted · 8 withheld · 6 card(s) requested',
            );
            expect(await target.getByTestId('publish-artwork-due').innerText()).toContain('第261229期 · 测试标题');

            // Verification (the complete record) clears partial: the status is not sticky.
            writeFileSync(join(deskWorkDir, '4-publish/artwork-status.json'), JSON.stringify(completeRecord()));
            await openModule('kk-desk', query(), `tab=publish&item=${encodeURIComponent(item.id)}`);
            await target.getByTestId('publish-artwork').waitFor({ timeout: 15_000 });
            expect(await target.getByTestId('publish-artwork-state').innerText()).toBe('complete');
            expect(await target.getByTestId('publish-artwork-reasons').count()).toBe(0);
            expect(await target.getByTestId('publish-artwork-retry').innerText()).toBe('no retry needed');
        });
        expect(errors).toEqual([]);

        // 2. The daily edition: CLI `kk news report`, Board API and the Daily news console agree on partial.
        const day = localDayKey(-2);
        const dayDir = join(project, '.works/kk-news-generate', day);
        const record = { ...partialRecord(), runDate: day, parentRunId: `kk-news-generate-${day}-e2e` };
        record.deliveryIdentity.runDate = day;
        mkdirSync(join(dayDir, '4-publish'), { recursive: true });
        mkdirSync(join(dayDir, '10-collect'), { recursive: true });
        writeFileSync(join(dayDir, '10-collect/pool.json'), '[]');
        writeFileSync(join(dayDir, '4-publish/artwork-status.json'), JSON.stringify(record));

        const cliOut = shell(process.execPath, [cliEntry, 'news', 'report', '--work-dir', dayDir], project);
        const cliPayload = JSON.parse(cliOut.trim().split('\n').pop() ?? '{}') as {
            report: string;
            artwork: {
                state: string;
                retryState: string;
                nextAction: string;
                attempt: number;
                maxAttempts: number;
                dueAt: string | null;
                reasons: { group: string; asset: string; reason: string }[];
            };
        };
        expect(cliPayload.artwork).toMatchObject({
            state: 'partial',
            retryState: 'retryable',
            nextAction: 'reconcile-artwork',
            attempt: 1,
            maxAttempts: 3,
            dueAt: record.dueAt,
        });
        expect(cliPayload.artwork.reasons).toHaveLength(8);
        expect(await Bun.file(join(dayDir, '5-report/generation.md')).text()).toContain('## Artwork');
        expect(await Bun.file(join(dayDir, '5-report/generation.md')).text()).toContain(
            'withheld cards/card-06: pending',
        );

        const apiResponse = await boardFetch(`${moduleApi('kk-desk')}/api/days/${day}`, {
            headers: { origin: boardOrigin },
        });
        expect(apiResponse.status).toBe(200);
        const digest = (await apiResponse.json()) as {
            artwork: {
                state: string;
                retryState: string;
                nextAction: string;
                reasons: { group: string; asset: string; reason: string }[];
                ageMs: number | null;
                deliveryIdentity: { episodeIdentity: { title: string | null } | null } | null;
            };
            sources: Record<string, string>;
        };
        expect(digest.artwork).toMatchObject({
            state: 'partial',
            retryState: 'retryable',
            nextAction: 'reconcile-artwork',
            reasons: cliPayload.artwork.reasons,
        });
        expect(digest.artwork.ageMs).not.toBeNull();
        expect(digest.artwork.deliveryIdentity?.episodeIdentity?.title).toBe('第261229期 · 测试标题');
        expect(digest.sources.artwork).toBe('4-publish/artwork-status.json');

        const consoleErrors = await consoleErrorsDuring(async () => {
            await openModule('kk-desk', query(), `tab=daily&day=${day}`);
            const consoleArtwork = target.getByTestId('console-artwork');
            await consoleArtwork.waitFor({ timeout: 15_000 });
            const text = (await consoleArtwork.innerText()).replace(/\s+/g, ' ');
            expect(text).toContain('partial');
            expect(text).toContain('cover/cover: pending');
            expect(text).toContain('cards/card-06: pending');
            expect(text).toContain('next: reconcile artwork');
            expect(text).toMatch(/age: \d+[smhd] ago/);
            expect(text).toContain('retryable · attempt 1/3');

            writeFileSync(
                join(dayDir, '4-publish/artwork-status.json'),
                JSON.stringify({ ...record, ...completeRecord(), deliveryIdentity: record.deliveryIdentity }),
            );
            await openModule('kk-desk', query(), `tab=daily&day=${day}`);
            await target.getByTestId('console-artwork').waitFor({ timeout: 15_000 });
            expect(await target.getByTestId('console-artwork').getAttribute('data-state')).toBe('complete');
            expect((await target.getByTestId('console-artwork').innerText()).replace(/\s+/g, ' ')).toContain(
                'complete',
            );
        });
        expect(consoleErrors).toEqual([]);
    }, 120_000);
});

it('runs research through the project gateway and reopens its evidence', async () => {
    if (!browser) throw new Error('Chromium unavailable');
    const host = await createIsolatedSpur();
    const view = await browser.newPage();
    view.setDefaultTimeout(12000);
    const base = `${host.origin}/${host.label}`;
    const root = host.project;
    const pkg = join(root, 'node_modules', INSTALLED);
    const config = join(root, 'kk-config.yaml');
    const bin = join(root, 'bin');
    const trace: string[] = [];
    const evidence = join(REPO, '.spur/run/0593-research');
    mkdirSync(dirname(evidence), { recursive: true });
    try {
        const legacy = join(project, '.works/kk-storm-research/legacy');
        mkdirSync(legacy, { recursive: true });
        writeFileSync(join(legacy, 'topic.json'), JSON.stringify({ topic: 'Archived question', fixture: true }));
        writeFileSync(join(legacy, 'content.md'), 'Archived answer');
        await signIn(view.context(), boardOrigin);
        await view.goto(`${boardOrigin}/board/modules/kk-research`);
        await view.getByText('Archived question', { exact: true }).click();
        await view.getByText('Archived answer', { exact: true }).waitFor();
        expect(await view.getByRole('button', { name: 'New research' }).isDisabled()).toBe(true);

        cpSync(installedPkg, pkg, { recursive: true });
        writeFileSync(
            join(root, '.spur/config.yaml'),
            readFileSync(join(project, '.spur/config.yaml'), 'utf8').replace(PROJECT_NAME, host.label),
        );
        writeFileSync(config, 'board:\n  actions:\n    enabled: true\n');
        mkdirSync(bin);
        // Keep the packed CLI and workflow. Stub only the two external provider boundaries.
        writeFileSync(
            join(bin, 'kk'),
            `#!/bin/sh
set -eu
case "$1 $2 $3" in
  "stage run prepare-storm") set -- "$1" "$2" "$3" "$4" "$5" "$6" "$7" true ;;
  "executor run web-search") jq -e '.fixture == true' "$5" >/dev/null ;;
  "executor run content-gen")
    sleep 2
    if test -f "${root}/fail"; then exit 1; fi
    jq -e 'any(.[]; .sourceUri == "https://example.org/research/storm-overview")' "$5" >/dev/null
    echo '{"body":"Gateway findings <img src=https://example.invalid/tracker>","format":"markdown"}' > "$7"
    exit 0 ;;
  "stage run render-storm") ;;
  *) exit 2 ;;
esac
exec "${process.execPath}" "${pkg}/dist/index.js" "$@"
`,
            { mode: 0o755 },
        );
        await host.startGateway({
            ...BOARD_AUTH_ENV,
            KK_CONFIG: config,
            KK_WORKS_DIR: join(root, '.works'),
            PATH: `${bin}:${process.env.PATH}`,
        });
        await signIn(view.context(), base, [host.origin]);
        view.on('request', (req) => {
            if (req.url().includes('/api/research')) trace.push(req.url());
        });
        await view.route('**/*', (route) =>
            new URL(route.request().url()).origin === host.origin ? route.continue() : route.abort(),
        );
        for (const sibling of ['collect', 'desk']) {
            await view.goto(`${base}/board/modules/kk-${sibling}`);
            await view.locator(`.kk-board-${sibling}`).waitFor();
        }
        await view.goto(`${base}/board/modules/kk-research`);
        const button = (name: string) => view.getByRole('button', { name, exact: true }).first();
        await button('New research').click();
        const question = 'What is “STORM” 研究?';
        await view.getByLabel('Research question', { exact: true }).fill(question);
        const submit = async () => {
            const response = view.waitForResponse(
                (r) => r.request().method() === 'POST' && r.url().endsWith('/research/requests'),
            );
            await button('Submit').click();
            const res = await response;
            expect(res.status(), await res.text()).toBe(202);
            const row = await res.json();
            expect(row.runId, JSON.stringify(row)).toBeTruthy();
            await view.waitForURL((url) => url.searchParams.get('request') === row.id);
            return row;
        };
        const first = await submit();
        await view.reload();
        const detail = view.locator('.kk-research-detail');
        await detail.locator('.status-complete').waitFor();
        expect(await detail.innerText()).toContain('Gateway findings');
        expect(await detail.locator('img').count()).toBe(0);
        await detail.locator('.mode-fixture').waitFor();
        await view.getByLabel('Search questions').fill('no-such-question');
        await view.getByText('No research requests match this view.').waitFor();
        await view.getByLabel('Search questions').fill('STORM');
        await view.locator('.kk-research-row').press('Enter');
        await view.getByRole('tab', { name: /Sources/ }).click();
        await detail.locator('a[href="https://example.org/research/storm-overview"]').waitFor();
        const report = join(root, '.works/kk-storm-research', first.id, 'output/content.md');
        const original = readFileSync(report, 'utf8');
        await view.screenshot({ path: `${evidence}-sources.png` });
        writeFileSync(join(root, 'fail'), '');
        await button('Run again').click();
        const second = await submit();
        await detail.locator('.status-failed').waitFor();
        renameSync(join(root, 'fail'), join(root, 'failed-once'));
        await button('Retry').click();
        const third = await submit();
        await detail.locator('.status-complete').waitFor();
        expect(new Set([first.runId, second.runId, third.runId]).size).toBe(3);
        expect(readFileSync(report, 'utf8')).toBe(original);
        expect(trace.every((url) => url.startsWith(`${base}/api/modules/kk-research/`))).toBe(true);
        await view.setViewportSize({ width: 390, height: 812 });
        await button('Back').click();
        await view.locator('.kk-research-row').last().press('Enter');
        await view.waitForURL((url) => url.searchParams.get('request') === first.id);
        await detail.locator('.status-complete').waitFor();
        await view.screenshot({ path: `${evidence}-report.png`, animations: 'disabled' });
        const requestId = crypto.randomUUID();
        const interrupted = join(root, '.works/kk-storm-research', `board-${requestId}`);
        mkdirSync(interrupted);
        writeFileSync(
            join(interrupted, 'request.json'),
            JSON.stringify({
                requestId,
                question,
                createdAt: new Date().toISOString(),
                mode: 'live',
                launchState: 'reserving',
            }),
        );
        await view.goto(`${base}/board/modules/kk-research?request=board-${requestId}`);
        await view.reload();
        await detail.locator('.status-unknown').waitFor();
        expect(await detail.innerText()).toContain('duplicate cost');
        await Bun.write(
            `${evidence}.json`,
            JSON.stringify({
                runs: [first, second, third].map((row) => row.runId),
                requests: trace.map((url) => new URL(url).pathname),
                sha256: new Bun.CryptoHasher('sha256').update(original).digest('hex'),
            }),
        );
    } finally {
        await view.close();
        host.dispose();
    }
}, 90000);
