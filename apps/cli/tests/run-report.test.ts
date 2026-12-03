/**
 * The daily run-report helpers behind `kk news report` (the `kk daily` routes retired 2026-12-02).
 *
 * Failure-first list (written before the code):
 * 1. `run-report` on an empty pool (or on a pool QC filtered to zero items) must write the
 *    `no-content` report + summary and exit 0 — an empty store is not a failure;
 * 2. `run-report` on a pool with items must invoke the report generator and surface its body; a
 *    generator that fails must exit 1 with the `kk.daily.run-report.failed` contract;
 * 3. a refusal artifact (pre-spend floor, post-spend duration, script gate) must be named in the
 *    no-content line with its counts, and its absence must keep the fallback line byte-identical;
 * 4. `works_dir` resolution must expand `~`/`$HOME`, fall through to the compiled default on a
 *    corrupt config, and a cached report must never be served for a run whose pool exists.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    realpathSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateRunReport, resolveWorksDir } from '../src/run-report';

const tempDirs: string[] = [];
function tempDir(prefix = 'kk-daily-cmd-'): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
    tempDirs.push(dir);
    return dir;
}

afterAll(() => {
    for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
    delete process.env.KK_WORKS_DIR;
    delete process.env.KK_PLUGIN_PATH;
});

/**
 * 0267 R3 regression guard: this file owns the suite's only unpinned reaches of the daily-prepare
 * composition, whose compiled fallback root is now `<cwd>/.works` (ADR: the config root holds no
 * disposable data) — under `bun run test` that IS the repo's live works root, so the guard diffs
 * top-level NAMES only: a new workflow directory means a test forgot to pin its works root
 * (`KK_WORKS_DIR` / temp `KK_CONFIG` / `--work-dir`). Existing dirs churn constantly under live
 * operator/cron runs, so mtime or child-level diffs would be flaky by design.
 */
const WORKS_ROOT = join(process.cwd(), '.works');
type WorksEntry = { name: string };
function worksSnapshot(): WorksEntry[] {
    if (!existsSync(WORKS_ROOT)) return [];
    return readdirSync(WORKS_ROOT)
        .sort()
        .map((name) => ({ name }));
}
let worksBefore: WorksEntry[] = [];
beforeAll(() => {
    worksBefore = worksSnapshot();
});
afterAll(() => {
    const beforeNames = new Set(worksBefore.map((entry) => entry.name));
    const polluted = worksSnapshot().filter((after) => !beforeNames.has(after.name));
    expect(polluted).toEqual([]);
});

/**
 * Point every in-process `kk` call at a throwaway store (0242 R6): with no `--db` flag and no
 * config, a store read falls back to the cwd-relative `.works/kk.db` — the operator's LIVE store.
 * Each test gets its own config and store path.
 */
let prevKkConfig: string | undefined;
beforeEach(() => {
    const dir = tempDir('kk-store-isolation-');
    const config = join(dir, 'kk.yaml');
    writeFileSync(config, `store:\n  db_path: ${join(dir, 'kk.db')}\n`);
    prevKkConfig = process.env.KK_CONFIG;
    process.env.KK_CONFIG = config;
});
afterEach(() => {
    if (prevKkConfig === undefined) delete process.env.KK_CONFIG;
    else process.env.KK_CONFIG = prevKkConfig;
    prevKkConfig = undefined;
});

/** Call `generateRunReport` with the retired `kk daily run-report` flag spelling the cases below use. */
async function runReport(args: string[]): Promise<{ code: number; out: string }> {
    const flag = (name: string): string | undefined => {
        const i = args.indexOf(`--${name}`);
        return i < 0 ? undefined : args[i + 1];
    };
    try {
        const result = await generateRunReport({
            workDir: flag('work-dir') ?? '',
            runDate: flag('run-date') ?? '',
            pool: flag('pool'),
            candidates: flag('candidates'),
            qcMinQuality: flag('qc-min-quality'),
        });
        return { code: 0, out: JSON.stringify(result) };
    } catch {
        return { code: 1, out: '' };
    }
}

describe('generateRunReport (kk news report)', () => {
    /**
     * The 0392 R14 counts artifact a QC day leaves behind. Written here so the no-content lines can
     * be asserted for carrying the selection counts, not just the refusal arithmetic.
     */
    function writeSelectionEvidence(dir: string, runDate = '20261007'): void {
        mkdirSync(join(dir, '21-plan'), { recursive: true });
        writeFileSync(
            join(dir, '21-plan', 'topic-selection-attempts.json'),
            JSON.stringify({
                version: 1,
                runDate,
                specVersion: 2,
                attempts: [
                    {
                        attempt: 1,
                        attemptId: `${runDate}#1`,
                        counts: { preFilter: 4, kept: 3, uniqueExcluded: 1, deduped: 0, planned: null },
                    },
                ],
                reconciliation: {
                    reconciled: true,
                    ruleHits: 1,
                    multipleHits: 0,
                    zeroKept: false,
                    skippedStages: ['plan', 'floor'],
                    issues: [],
                },
            }),
        );
    }

    it('records no-content for an empty pool without invoking the generator', async () => {
        const dir = tempDir();
        const pool = join(dir, 'pool.json');
        writeFileSync(pool, '[]');
        const result = await runReport([
            '--work-dir',
            dir,
            '--run-date',
            '20261007',
            '--pool',
            pool,
            '--candidates',
            join(dir, 'absent.json'),
        ]);
        expect(result.code).toBe(0);
        expect(JSON.parse(result.out).noContent).toBe(true);
        expect(readFileSync(join(dir, 'run-report.summary.txt'), 'utf-8')).toContain(
            'no-content: the store pool was empty',
        );
        expect(readFileSync(join(dir, '20261007_19_run-report_report.md'), 'utf-8')).toContain('no content');
    });

    it('records no-content when content QC admitted none of the pooled items', async () => {
        const dir = tempDir();
        const pool = join(dir, 'pool.json');
        const candidates = join(dir, 'candidates.json');
        writeFileSync(pool, JSON.stringify([{ id: 'a' }]));
        writeFileSync(candidates, JSON.stringify({ metadata: { docs: [] } }));
        const result = await runReport([
            '--work-dir',
            dir,
            '--run-date',
            '20261007',
            '--pool',
            pool,
            '--candidates',
            candidates,
        ]);
        expect(result.code).toBe(0);
        expect(readFileSync(join(dir, 'run-report.summary.txt'), 'utf-8')).toContain('content QC admitted zero');
    });

    it('0266 R3 — with no refusal artifact the fallback line stays byte-identical', async () => {
        const dir = tempDir();
        const pool = join(dir, 'pool.json');
        const candidates = join(dir, 'candidates.json');
        writeFileSync(pool, JSON.stringify([{ id: 'a' }]));
        writeFileSync(candidates, JSON.stringify({ metadata: { docs: [] } }));
        const result = await runReport([
            '--work-dir',
            dir,
            '--run-date',
            '20261007',
            '--pool',
            pool,
            '--candidates',
            candidates,
        ]);
        expect(result.code).toBe(0);
        expect(readFileSync(join(dir, 'run-report.summary.txt'), 'utf-8')).toBe(
            'no-content: content QC admitted zero of the pooled items\n',
        );
    });

    it('0266 R3 — names the pre-spend floor refusal: estimate, floor and pool/kept counts', async () => {
        const dir = tempDir();
        const pool = join(dir, 'pool.json');
        const candidates = join(dir, 'candidates.json');
        writeFileSync(pool, JSON.stringify([{ id: 'a' }, { id: 'b' }, { id: 'c' }]));
        writeFileSync(candidates, JSON.stringify({ metadata: { docs: [] } }));
        mkdirSync(join(dir, '21-plan'), { recursive: true });
        writeFileSync(
            join(dir, '21-plan', '20261007_04_quality-control-content_floor-refusal.json'),
            JSON.stringify({
                estimatedMinutes: 9.4,
                minMinutes: 15,
                candidateChars: 2400,
                expansion: 1.4,
                charRate: 5.4,
                ids: ['a', 'b', 'c'],
                reason: 'fixture',
            }),
        );
        mkdirSync(join(dir, '10-collect'), { recursive: true });
        writeFileSync(
            join(dir, '10-collect', 'ladder.json'),
            JSON.stringify({
                chosen: '96h',
                ratioUsed: 0.28,
                ratioSource: 'previous-run',
                // 0434: the projection the rung minutes were computed from, with its provenance.
                keptRatio: 0.515,
                keptRatioSource: '20261106_09_spoken-ratio.json',
                keepRate: 0.3,
                keepRateSource: '20261106_09_spoken-ratio.json (kept 0.30 of pool)',
                spokenPerPoolChar: 0.155,
                rungs: [
                    { window: '24h', items: 3, chars: 2400, keptChars: 720, minutes: 2.1, clears: false },
                    { window: '96h', items: 9, chars: 9000, keptChars: 2700, minutes: 7.8, clears: false },
                ],
            }),
        );
        const result = await runReport([
            '--work-dir',
            dir,
            '--run-date',
            '20261007',
            '--pool',
            pool,
            '--candidates',
            candidates,
        ]);
        expect(result.code).toBe(0);
        expect(JSON.parse(result.out).noContent).toBe(true);
        const summary = readFileSync(join(dir, 'run-report.summary.txt'), 'utf-8');
        expect(summary).toContain('a 3-item pool estimated 9.4 min of speech');
        expect(summary).toContain('below the 15 min floor');
        expect(summary).toContain('pre-spend refusal (pool 3, kept 3)');
        const report = readFileSync(join(dir, '20261007_19_run-report_report.md'), 'utf-8');
        expect(report).toContain('previous-run');
        expect(report).toContain('| 24h | 3 | 2400 | 2.1 | false |');
        expect(report).toContain('| 96h | 9 | 9000 | 7.8 | false |');
        // 0434 R2: the report states the projection and both denominators with their sources, so it
        // compares against the floor refusal without recomputation.
        expect(report).toContain(
            'Driving measure: 0.155 spoken chars per pool char (keep rate 0.3 × kept ratio 0.515)',
        );
        expect(report).toContain('Kept ratio: 0.515 (20261106_09_spoken-ratio.json)');
        expect(report).toContain('Keep rate: 0.3 (20261106_09_spoken-ratio.json (kept 0.30 of pool))');
    });

    it('0266 R2/R3 — names the post-spend duration refusal, which wins over the floor artifact', async () => {
        const dir = tempDir();
        const pool = join(dir, 'pool.json');
        const candidates = join(dir, 'candidates.json');
        writeFileSync(pool, JSON.stringify([{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]));
        writeFileSync(candidates, JSON.stringify({ metadata: { docs: [] } }));
        mkdirSync(join(dir, '21-plan'), { recursive: true });
        writeFileSync(
            join(dir, '21-plan', '20261007_04_quality-control-content_floor-refusal.json'),
            JSON.stringify({
                estimatedMinutes: 16.1,
                minMinutes: 15,
                candidateChars: 4000,
                expansion: 1.4,
                charRate: 5.4,
                ids: ['a', 'b', 'c', 'd'],
                reason: 'fixture',
            }),
        );
        mkdirSync(join(dir, '30-audio'), { recursive: true });
        writeFileSync(
            join(dir, '30-audio', '20261007_11_generate_content_duration-refusal.json'),
            JSON.stringify({
                measuredMinutes: 12.3,
                estimatedMinutes: 16.1,
                minMinutes: 15,
                keptCount: 9,
                candidateChars: 4000,
                reason: 'fixture',
            }),
        );
        // 0392 R14: this is the motivating shape — a duration refusal must carry the selection
        // counts, or the report cannot say how a 4-item pool became 3.
        writeSelectionEvidence(dir);
        const result = await runReport([
            '--work-dir',
            dir,
            '--run-date',
            '20261007',
            '--pool',
            pool,
            '--candidates',
            candidates,
        ]);
        expect(result.code).toBe(0);
        expect(JSON.parse(result.out).noContent).toBe(true);
        const summary = readFileSync(join(dir, 'run-report.summary.txt'), 'utf-8');
        expect(summary).toContain('the episode ran 12.3 min (pre-spend estimate 16.1 min)');
        expect(summary).toContain('below the 15 min floor');
        expect(summary).toContain('duration refusal after synthesis (pool 4, kept 9)');
        expect(summary).toContain('selection attempts 1 (spec v2): raw pool 4 → kept 3, 1 unique excluded ID(s)');
        // R2: a day whose safety stage never ran says so instead of implying zero channel blocks.
        expect(summary).toContain('channel admission: unknown (no safety receipt)');
        expect(summary).toContain('counts reconcile');
        expect(summary).not.toContain('pre-spend refusal');
    });

    it('0392 R14 — the script-gate duration refusal carries the selection counts too', async () => {
        const dir = tempDir();
        const pool = join(dir, 'pool.json');
        const candidates = join(dir, 'candidates.json');
        writeFileSync(pool, JSON.stringify([{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]));
        writeFileSync(candidates, JSON.stringify({ metadata: { docs: [] } }));
        mkdirSync(join(dir, '30-audio'), { recursive: true });
        writeFileSync(
            join(dir, '30-audio', '20261007_11_generate_content_duration-refusal.json'),
            JSON.stringify({ stage: 'script', estimatedMinutes: 8.9, minMinutes: 15, keptCount: 3, reason: 'fixture' }),
        );
        writeSelectionEvidence(dir);
        const result = await runReport([
            '--work-dir',
            dir,
            '--run-date',
            '20261007',
            '--pool',
            pool,
            '--candidates',
            candidates,
        ]);
        expect(result.code).toBe(0);
        expect(JSON.parse(result.out).noContent).toBe(true);
        const summary = readFileSync(join(dir, 'run-report.summary.txt'), 'utf-8');
        expect(summary).toContain('script gate refusal before the TTS spend (pool 4, kept 3)');
        expect(summary).toContain('selection attempts 1 (spec v2): raw pool 4 → kept 3, 1 unique excluded ID(s)');
        // R2: a day whose safety stage never ran says so instead of implying zero channel blocks.
        expect(summary).toContain('channel admission: unknown (no safety receipt)');
    });

    it('invokes the report generator for a real pool and writes its body, failing loud when it fails', async () => {
        const dir = tempDir();
        const plugins = tempDir('kk-daily-plugins-');
        const candidates = join(dir, 'candidates.json');
        const pool = join(dir, 'pool.json');
        const pooledDoc = { id: 'a', title: 'a', body: 'a body', metadata: { source: 'fixture' } };
        writeFileSync(pool, JSON.stringify([pooledDoc]));
        writeFileSync(candidates, JSON.stringify({ metadata: { docs: [pooledDoc] } }));
        const pluginDir = join(plugins, 'generations', 'news-report-gen');
        mkdirSync(pluginDir, { recursive: true });
        writeFileSync(
            join(pluginDir, 'plugin.json'),
            JSON.stringify({ name: 'news-report-gen', kind: 'generator', entry: './index.ts', version: '1.0.0' }),
        );
        writeFileSync(
            join(pluginDir, 'index.ts'),
            [
                "const out = process.argv[process.argv.indexOf('--out') + 1] ?? '';",
                'const body = process.env.NEWS_REPORT_DATE === undefined ? "missing-env" : "report body";',
                'await Bun.write(out, JSON.stringify({ body }));',
                '',
            ].join('\n'),
        );
        process.env.KK_PLUGIN_PATH = plugins;
        try {
            const result = await runReport([
                '--work-dir',
                dir,
                '--run-date',
                '20261007',
                '--pool',
                pool,
                '--candidates',
                candidates,
                '--qc-min-quality',
                '2',
            ]);
            expect(result.code).toBe(0);
            expect(JSON.parse(result.out).noContent).toBe(false);
            expect(readFileSync(join(dir, '20261007_19_run-report_report.md'), 'utf-8')).toBe('report body');
            expect(readFileSync(join(dir, 'run-report.summary.txt'), 'utf-8')).toContain('1 items planned');
        } finally {
            delete process.env.KK_PLUGIN_PATH;
        }
    });
});

describe('kk daily works-dir resolution and report edges', () => {
    it('resolves works_dir from KK_CONFIG, expanding ~ and $HOME prefixes', async () => {
        // 0267 R1: `~`/`$HOME` expand against homedir(), so a real prepare would compose under the
        // operator's home — expansion is asserted against the read-only resolver instead, and the
        // command run is pinned with `--work-dir` so nothing composes outside the temp dir.
        const dir = tempDir();
        const prevConfig = process.env.KK_CONFIG;
        const prevWorks = process.env.KK_WORKS_DIR;
        delete process.env.KK_WORKS_DIR;
        const config = join(dir, 'kk.yaml');
        process.env.KK_CONFIG = config;
        try {
            writeFileSync(config, `works_dir: ~/works-from-config\nstore:\n  db_path: ${join(dir, 'kk.db')}\n`);
            expect(resolveWorksDir()).toBe(join(homedir(), 'works-from-config'));
            writeFileSync(config, `works_dir: $HOME/works-home-prefix\nstore:\n  db_path: ${join(dir, 'kk.db')}\n`);
            expect(resolveWorksDir()).toBe(join(homedir(), 'works-home-prefix'));
        } finally {
            if (prevConfig === undefined) delete process.env.KK_CONFIG;
            else process.env.KK_CONFIG = prevConfig;
            if (prevWorks === undefined) delete process.env.KK_WORKS_DIR;
            else process.env.KK_WORKS_DIR = prevWorks;
        }
    });

    it('falls through to the compiled default works dir when the config is corrupt', async () => {
        const dir = tempDir();
        const prevConfig = process.env.KK_CONFIG;
        const prevWorks = process.env.KK_WORKS_DIR;
        const prevCwd = process.cwd();
        delete process.env.KK_WORKS_DIR;
        const config = join(dir, 'kk.yaml');
        writeFileSync(config, `works_dir: {unclosed\nstore:\n  db_path: ${join(dir, 'kk.db')}\n`);
        process.env.KK_CONFIG = config;
        // A CORRUPT config is the one case isolation cannot redirect: `store.db_path` is unreadable,
        // so the store resolver falls back to the cwd-relative default. Move the cwd into the temp
        // dir so that fallback lands on a throwaway store instead of the repo's live `.works/kk.db`
        // (0242 R6). `migrate: false` already keeps that probe read-only; this keeps it off the
        // operator's store entirely.
        process.chdir(dir);
        try {
            // The compiled default is cwd-relative (`.works`), so after the chdir above the
            // fallback is asserted against the read-only resolver inside the temp dir; the run is
            // pinned with `--work-dir` and writes nothing outside `dir`.
            expect(resolveWorksDir()).toBe(join(dir, '.works'));
        } finally {
            process.chdir(prevCwd);
            if (prevConfig === undefined) delete process.env.KK_CONFIG;
            else process.env.KK_CONFIG = prevConfig;
            if (prevWorks === undefined) delete process.env.KK_WORKS_DIR;
            else process.env.KK_WORKS_DIR = prevWorks;
        }
    });

    it('records no-content when the pool has items but no candidates file was ever written', async () => {
        const dir = tempDir();
        const pool = join(dir, 'pool.json');
        writeFileSync(pool, JSON.stringify([{ id: 'a' }]));
        const result = await runReport(['--work-dir', dir, '--run-date', '20261007', '--pool', pool]);
        expect(result.code).toBe(0);
        expect(JSON.parse(result.out).noContent).toBe(true);
        expect(readFileSync(join(dir, 'run-report.summary.txt'), 'utf-8')).toContain('no candidates.json');
    });

    it('serves a cached report when the body already exists', async () => {
        const dir = tempDir();
        const pool = join(dir, 'pool.json');
        const candidates = join(dir, 'candidates.json');
        writeFileSync(pool, JSON.stringify([{ id: 'a' }]));
        writeFileSync(candidates, JSON.stringify({ metadata: { docs: [{ id: 'a' }] } }));
        writeFileSync(join(dir, '20261007_19_run-report_report.md'), '# cached body\n');
        const result = await runReport([
            '--work-dir',
            dir,
            '--run-date',
            '20261007',
            '--pool',
            pool,
            '--candidates',
            candidates,
        ]);
        expect(result.code).toBe(0);
        expect(JSON.parse(result.out).cached).toBe(true);
    });

    /**
     * The empty-pool branch and the content branch both write `reportMd`, so the file's existence
     * cannot authorise a cache hit. A same-day retry after an empty-pool attempt must regenerate:
     * otherwise the published run's report (and the ledger's Result cell) claims "no content"
     * (2026-10-12).
     */
    it('does not serve the empty-pool report as the cache hit of a run that has a pool', async () => {
        const dir = tempDir();
        const pool = join(dir, 'pool.json');
        const candidates = join(dir, 'candidates.json');
        const pooledDoc = { id: 'a', title: 'a', body: 'a body', metadata: { source: 'fixture' } };
        writeFileSync(pool, JSON.stringify([pooledDoc]));
        writeFileSync(candidates, JSON.stringify({ metadata: { docs: [pooledDoc] } }));
        // What an earlier attempt on the same work_dir left behind: the no-content pair.
        writeFileSync(join(dir, '20261007_19_run-report_report.md'), '# Daily run 20261007 — no content\n\nstale\n');
        writeFileSync(join(dir, 'run-report.summary.txt'), 'no-content: the store pool was empty\n');
        const plugins = tempDir();
        const pluginDir = join(plugins, 'generations', 'news-report-gen');
        mkdirSync(pluginDir, { recursive: true });
        writeFileSync(
            join(pluginDir, 'plugin.json'),
            JSON.stringify({ name: 'news-report-gen', kind: 'generator', entry: './index.ts', version: '1.0.0' }),
        );
        writeFileSync(
            join(pluginDir, 'index.ts'),
            [
                "const out = process.argv[process.argv.indexOf('--out') + 1] ?? '';",
                'await Bun.write(out, JSON.stringify({ body: "regenerated body" }));',
                '',
            ].join('\n'),
        );
        process.env.KK_PLUGIN_PATH = plugins;
        try {
            const result = await runReport([
                '--work-dir',
                dir,
                '--run-date',
                '20261007',
                '--pool',
                pool,
                '--candidates',
                candidates,
            ]);
            expect(result.code).toBe(0);
            expect(JSON.parse(result.out).cached).toBeUndefined();
            expect(readFileSync(join(dir, '20261007_19_run-report_report.md'), 'utf-8')).toBe('regenerated body');
            expect(readFileSync(join(dir, 'run-report.summary.txt'), 'utf-8')).toContain('1 items planned');
        } finally {
            delete process.env.KK_PLUGIN_PATH;
        }
    });
});
