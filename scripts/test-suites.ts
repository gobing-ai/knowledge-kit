/**
 * Single-source-of-truth test-suite split between the fast unit tier (`bun run test`) and the
 * heavy browser/Playwright/e2e/subprocess-workflow tier (`bun run test:heavy`, task 0429).
 *
 * WHY: Running all ~369 test files serially in one `bun run test` pass took >30 min because
 * real-Chromium DOM fixtures, subprocess workflow e2e tests, and multi-spawn integration suites
 * dominate wall time while contributing zero in-process coverage. Splitting them through one
 * exported classification guarantees `fast ∩ heavy = ∅` and `fast ∪ heavy = all workspace
 * *.test.ts`, while keeping `bun run test` strictly at the 90% per-file line and function
 * coverage floor and keeping `bun run test:heavy` from clobbering `.coverage/lcov.info`.
 *
 * Usage:
 *   bun scripts/test-suites.ts fast [-- <extra bun test args>]
 *   bun scripts/test-suites.ts heavy [-- <extra bun test args>]
 */
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { Glob } from 'bun';

/** Workspace top-level roots scanned for `*.test.ts` files. */
export const WORKSPACE_TEST_ROOTS = ['apps', 'packages', 'plugins', 'scripts'] as const;

/** Generated Bun config used by `heavy` runs to disable coverage without touching `bunfig.toml`. */
export const HEAVY_BUNFIG_PATH = join('.works', 'tmp', 'heavy-bunfig.toml');

/**
 * Repo-relative glob patterns and explicit paths routed to `bun run test:heavy`.
 *
 * Criteria: real-Chromium / Playwright DOM runners, installed-bundle / dogfood suites, and
 * subprocess-only workflow e2e tests whose removal from `fast` preserves >= 90% per-file line
 * and function coverage across all production `src/` files.
 */
export const HEAVY_TEST_PATTERNS: readonly string[] = [
    '**/*-dom.test.ts',
    '**/*-dogfood.test.ts',
    '**/*-installed.test.ts',
    '**/installed-*.test.ts',
    'plugins/generations/image-gen/tests/compose-e2e.test.ts',
    'plugins/generations/video-gen/tests/render-e2e.test.ts',
    // 0457: the standalone video stages run real ffmpeg/ffprobe media and a real `bun` child.
    'plugins/kk/tests/video-stages.test.ts',
    // 0458: the ComfyUI cache provisioner's fixture suite runs through the plugin's uv environment.
    'plugins/generations/video-gen/tests/comfyui-cache.test.ts',
    'plugins/generations/video-gen/tests/render-wan-e2e.test.ts',
    'plugins/generations/video-gen/tests/render-avatar-e2e.test.ts',
    'apps/cli/tests/content-generate.e2e.test.ts',
    'apps/cli/tests/kk-publish.e2e.test.ts',
    'apps/cli/tests/kk-news-generate.e2e.test.ts',
    'apps/cli/tests/kk-article.e2e.test.ts',
    'apps/cli/tests/daily-script-ordering-e2e.test.ts',
    'apps/cli/tests/schedule-no-scripts.e2e.test.ts',
    'apps/cli/tests/kk-collect.test.ts',
    // 0464 R8: real `kk job` subprocesses, the detached supervisor, a real Spur daemon-wait run
    // and the video-gen runner against a fake Colab boundary only.
    'apps/cli/tests/commands/job.heavy.test.ts',
    // 0464 R8/AC5: real Spur server + real Chromium over the Board's external-jobs projection.
    'apps/board/tests/external-jobs.heavy.test.ts',
    'apps/cli/tests/kk-workflow-stages.test.ts',
    'apps/cli/tests/kk-daily-ai-voice-content-quality.test.ts',
    'apps/cli/tests/daily-cache-recovery.test.ts',
    'apps/cli/tests/daily-generate-sections.test.ts',
    'plugins/kk/tests/daily-triage.test.ts',
    'plugins/kk/tests/daily-extract-ladder.test.ts',
    'plugins/kk/tests/daily-publish-path-0329.test.ts',
    'plugins/kk/tests/daily-floor-gate.test.ts',
    'plugins/kk/tests/kk-music-workflow.test.ts',
    'plugins/kk/tests/kk-workflow-stages.test.ts',
    'plugins/kk/tests/safety-retry-preserves-artifacts.test.ts',
    'plugins/kk/tests/news-localize-bundle.test.ts',
    'plugins/kk/tests/daily-script-retry-regression.test.ts',
    // 0306/0466/0468: the real-Chromium half of the publish-harness replay suite. It launched a
    // browser per case inside the fast tier's --parallel=8 pool and every case crossed its 30s/60s
    // budget on 2026-12-05 (bun then killed the hung processes). The browser-free half keeps the
    // module's fast-tier coverage; this half runs serially.
    'packages/publish-harness/tests/bot-replay-browser.test.ts',
    // 0554: a real `spur self serve --gateway` child process plus the lazily-spawned project server
    // (disposable HOME/registry); the fake-gateway failure contract stays in the fast tier.
    'scripts/tests/guard-news-scheduler.heavy.test.ts',
    // 0577: real child processes race VoxCPM resident workers and direct H3 stages against
    // instrumented local model stubs under the shared host generation lease.
    'scripts/tests/daily-local-admission.heavy.test.ts',
    // 0582: integrated daily recovery drill over real kk/Spur processes, authenticated loopback
    // publisher/Gemini endpoints, instrumented generation children and installed Chromium Board.
    'scripts/tests/daily-review-recovery.heavy.test.ts',
];

export type TestSuiteMode = 'fast' | 'heavy';

const COMPILED_HEAVY_GLOBS = HEAVY_TEST_PATTERNS.map((pattern) => new Glob(pattern));

/** True when a repo-relative POSIX test path belongs to the `heavy` tier. */
export function isHeavyTest(repoRelPath: string): boolean {
    const normalized = repoRelPath.replaceAll('\\', '/').replace(/^\.\//, '');
    return COMPILED_HEAVY_GLOBS.some((glob) => glob.match(normalized));
}

/** Partition a list of repo-relative test paths into disjoint `fast` and `heavy` arrays. */
export function classifyTestFiles(files: readonly string[]): { fast: string[]; heavy: string[] } {
    const fast: string[] = [];
    const heavy: string[] = [];
    for (const file of files) {
        if (isHeavyTest(file)) heavy.push(file);
        else fast.push(file);
    }
    return { fast, heavy };
}

/** Discover all workspace `*.test.ts` files under {@link WORKSPACE_TEST_ROOTS}, sorted deterministically. */
export async function discoverWorkspaceTests(root: string = process.cwd()): Promise<string[]> {
    const found: string[] = [];
    const pattern = `{${WORKSPACE_TEST_ROOTS.join(',')}}/**/*.test.ts`;
    const glob = new Glob(pattern);
    for await (const rel of glob.scan({ cwd: root, onlyFiles: true })) {
        const normalized = rel.replaceAll('\\', '/');
        if (normalized.includes('/node_modules/') || normalized.startsWith('vendors/')) continue;
        found.push(normalized);
    }
    return found.sort();
}

/** Write the minimal Bun test config that disables coverage for `heavy` runs while keeping the preload. */
export function ensureHeavyBunfig(root: string = process.cwd()): string {
    const configPath = resolve(root, HEAVY_BUNFIG_PATH);
    mkdirSync(dirname(configPath), { recursive: true });
    writeFileSync(
        configPath,
        ['[test]', 'preload = ["./scripts/test-silence-output.ts"]', 'coverage = false', ''].join('\n'),
    );
    return configPath;
}

/**
 * Per-test budget for the fast tier.
 *
 * WHY 60s and not 20s: the tier runs 376 files with `--parallel=8`, and several suites spawn the CLI
 * dozens of times. Their runtime is dominated by process startup, so a case that takes ~6s alone can
 * cross a 20s bound under that load (`fanout interior concurrency` R1/AC1 exceeded it twice on
 * 2026-11-28, and the same file is red on a bare `bun test` run with bun's 5s default). A case that
 * wants a tighter bound declares its own; this only moves a default spawn-heavy suites should not
 * inherit. Mirrors `CHANGED_SCOPE_TIMEOUT_MS` in `scripts/test-changed.ts`.
 */
export const FAST_TIER_TIMEOUT_MS = 60_000;

/** Build the `bun test` argv for the selected tier. */
export function buildTestArgv(
    mode: TestSuiteMode,
    files: readonly string[],
    extraArgs: readonly string[] = [],
    heavyConfigPath: string = HEAVY_BUNFIG_PATH,
): string[] {
    if (mode === 'fast') {
        return [
            'bun',
            'test',
            '--parallel=8',
            '--dots',
            '--coverage',
            '--coverage-dir=.coverage',
            '--coverage-reporter=lcov',
            '--coverage-reporter=text',
            '--timeout',
            String(FAST_TIER_TIMEOUT_MS),
            ...extraArgs,
            ...files,
        ];
    }
    return ['bun', `--config=${heavyConfigPath}`, 'test', '--dots', '--timeout', '120000', ...extraArgs, ...files];
}

/** CLI entrypoint: discover, partition, and execute the requested suite tier. */
export async function main(
    argv: string[],
    root: string = process.cwd(),
    spawn: typeof Bun.spawnSync = Bun.spawnSync,
): Promise<number> {
    const mode = argv[0];
    if (mode !== 'fast' && mode !== 'heavy') {
        process.stderr.write('usage: bun scripts/test-suites.ts <fast|heavy> [extra bun test args...]\n');
        return 2;
    }
    const extraArgs = argv[1] === '--' ? argv.slice(2) : argv.slice(1);
    const allFiles = await discoverWorkspaceTests(root);
    const { fast, heavy } = classifyTestFiles(allFiles);
    const selected = mode === 'fast' ? fast : heavy;
    if (selected.length === 0) {
        process.stderr.write(`test-suites: no ${mode} test files found under ${root}\n`);
        return 1;
    }
    const heavyConfig = mode === 'heavy' ? ensureHeavyBunfig(root) : HEAVY_BUNFIG_PATH;
    // Keep fixtures outside checkouts without Bun scanning macOS's large per-user temp ancestry.
    const env: Record<string, string | undefined> = {
        ...process.env,
        TMPDIR: process.platform === 'darwin' ? realpathSync('/tmp') : process.env.TMPDIR,
        NODE_ENV: 'test',
        NO_COLOR: '1',
    };
    delete env.FORCE_COLOR;
    delete env.CLICOLOR_FORCE;
    const registryDir =
        env.SPUR_PROJECTS_FILE && env.SPUR_SLASH_COMMANDS_FILE
            ? null
            : mkdtempSync(join(tmpdir(), 'kk-spur-registry-'));
    if (registryDir !== null) {
        env.SPUR_PROJECTS_FILE ??= join(registryDir, 'projects.json');
        env.SPUR_SLASH_COMMANDS_FILE ??= join(registryDir, 'slash_commands.json');
    }
    try {
        const result = spawn(buildTestArgv(mode, selected, extraArgs, heavyConfig), {
            cwd: root,
            stdout: 'inherit',
            stderr: 'inherit',
            env,
        });
        return result.exitCode ?? 1;
    } finally {
        if (registryDir !== null) rmSync(registryDir, { recursive: true, force: true });
    }
}

if (import.meta.main) {
    process.exit(await main(Bun.argv.slice(2)));
}
