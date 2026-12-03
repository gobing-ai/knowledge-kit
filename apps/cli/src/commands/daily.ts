import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { WorkflowName } from '@gobing-ai/kk-board/contracts';
import { openStore, resolveStorePath } from '@gobing-ai/kk-store';
import { type Command, CommanderError } from 'commander';
import { captureRun, parseSetting } from '../board/capture';
import { WORKFLOW_NAMES } from '../board/manifest';
import { resolveKkConfigPath, runInvoke } from '../invoke';
import { consoleOutput } from '../output';
import {
    appendSelectionAttempts,
    parseSelectionAttempts,
    type SelectionAttemptsView,
    selectionAttemptsNote,
} from '../topic-attempts';

/** JSON parse bound locally: `cli-no-parse-at-module-scope` cannot tell a JSON parse from commander's
 * program parse (same rationale as `store.ts`); `parseJson` keeps the contract readable. */
const parseJson: (raw: string) => unknown = JSON.parse;

/**
 * The `daily` command group — the deterministic body of the daily AI-voice pipeline, owned by the
 * CLI instead of the shared stage runner (task 0211 R7).
 *
 * The two steps a DAG node needs as ONE `kk` command live here: `prepare` (ledger sync + workspace
 * composition + the fixed anchor files the read chain projects into vars) and `run-report` (the run
 * report, plus the `no-content` record an empty store pool produces). Both bodies are shared with
 * the visible `kk news` verbs (`apps/cli/src/commands/content-generate.ts`); the retired
 * `publish-classify` verb went with the voice1/v2 publish tail (2026-12-02, design §8) — the live
 * classification is `publish-matrix`'s, reached through `kk news publish`.
 */

/** Artifact directories of a daily run workspace (the same layout the stage runner composes). */
const DAILY_DIRS = [
    '10-ingest',
    '20-facts',
    '21-plan',
    '22-article',
    '23-cover',
    '25-xhs',
    '24-script',
    '30-audio',
    '31-publish',
] as const;

/** Report/QC thresholds `kk daily run-report` forwards to news-report-gen as env. */
const NEWS_REPORT_PLUGIN = 'news-report-gen';

/** Options accepted by `kk daily prepare`. */
interface DailyPrepareOptions {
    workflow: string;
    workDir?: string;
    runDate?: string;
    ledgerSync?: boolean;
    worksDir?: string;
    /** Engine-injected run id; its presence enables Board capture (no flag = current behaviour). */
    run?: string;
    /** Engine-injected definition digest, forwarded to the capture when present. */
    definitionDigest?: string;
    /** Repeatable allowlisted `key=value` effective settings. */
    setting?: string[];
}

/** Options accepted by `kk daily run-report`. */
interface RunReportOptions {
    workDir: string;
    runDate: string;
    pluginsPath?: string;
    qcMinQuality?: string;
    qcMinImportance?: string;
    qcMinUrgency?: string;
    qcMinImpact?: string;
    pool?: string;
    candidates?: string;
}

/**
 * Fail loud: print the `kk.daily.<reason>` contract line and throw a `CommanderError` that
 * `main()` maps to exit code 1 (command modules never terminate the process directly).
 */
function failLoud(code: string, error: unknown): never {
    const cause = error instanceof Error ? error.message : String(error);
    const message = `${code}: ${cause}`;
    consoleOutput.error(message);
    throw new CommanderError(1, code, message);
}

// The works-root resolver lives in `src/works-dir.ts` (shared with the plugin invocation boundary);
// re-exported so existing `daily` callers keep their import.
import { resolveWorksDir } from '../works-dir';

export { resolveWorksDir };

/** `date +%Y%m%d` — the digits-only run-date stamp the artifact names carry. */
function formatRunDate(now: Date = new Date()): string {
    const month = `${now.getMonth() + 1}`.padStart(2, '0');
    const day = `${now.getDate()}`.padStart(2, '0');
    return `${now.getFullYear()}${month}${day}`;
}

/**
 * Name every OTHER run that still holds `selected` rows for `workflow` (R7) — one stderr line per
 * run, each carrying the exact `kk store release --run <id>` that frees it.
 *
 * A run that promoted its rows with `kk store mark-published` did publish; any run still holding
 * `selected` rows did not, so no spur-trace reading is needed. `prepare` runs before this run's own
 * `select`, so it never names itself. Best-effort and read-only: a store that is missing or fails to
 * open prints nothing and never fails `prepare`.
 *
 * It opens with `migrate: false` so the probe cannot upgrade the store it is only reading (0242 R6).
 * A store whose journal is behind therefore fails its query instead of being migrated, which the
 * catch below already treats as "nothing to warn about".
 */
async function warnUnreleasedRuns(workflow: string): Promise<void> {
    try {
        const dbPath = await resolveStorePath(resolveKkConfigPath());
        if (!existsSync(dbPath)) return;
        const store = await openStore({ path: dbPath, migrate: false });
        try {
            for (const runId of await store.selections.selectedRuns(workflow)) {
                consoleOutput.error(
                    `kk.daily.prepare.unreleased-run: run '${runId}' still holds selected items for '${workflow}' — free them with: kk store release --run ${runId}`,
                );
            }
        } finally {
            await store.close();
        }
    } catch {
        // R7: an unopenable store is not a prepare failure — the workspace is already composed.
    }
}

/**
 * Bind the composing run to its workspace + sanitized settings through the shared `captureRun`
 * seam (§9). Skipped entirely without a run id, so voice1 and direct callers keep their behaviour.
 *
 * A refused revocation or an invalid input THROWS (the caller must not overwrite results); the
 * optional record write after revocation only warns.
 */
async function captureForBoard(
    input: Pick<DailyPrepareOptions, 'workflow' | 'run' | 'definitionDigest' | 'setting'>,
    workDir: string,
    stamp: string,
    worksRoot: string,
): Promise<void> {
    const runId = input.run;
    if (runId === undefined || runId === '') return;
    const settings: Record<string, string> = {};
    if (WORKFLOW_NAMES.includes(input.workflow as WorkflowName)) {
        for (const raw of input.setting ?? []) {
            const parsed = parseSetting(input.workflow as WorkflowName, raw);
            if (parsed !== null) settings[parsed.key] = parsed.value;
        }
    }
    try {
        const outcome = await captureRun(
            {
                workflow: input.workflow as WorkflowName,
                runId,
                workDir,
                stamp,
                settings,
                ...(input.definitionDigest === undefined || input.definitionDigest === ''
                    ? {}
                    : { definitionDigest: input.definitionDigest }),
            },
            { trustedWorksRoot: worksRoot },
        );
        for (const diagnostic of outcome.diagnostics) {
            consoleOutput.error(`kk.daily.prepare.${diagnostic.code}: ${diagnostic.message}`);
        }
    } catch (error) {
        // §9: refuse to mutate results when the workspace cannot be bound to this run.
        failLoud('kk.daily.prepare.capture-failed', error);
    }
}

/**
 * `kk daily prepare --workflow <w> [--work-dir <dir>] [--run-date <stamp>] [--ledger-sync]` —
 * compose the run workspace and anchor it for the workflow's read chain.
 *
 * A dashed or digits-only `--run-date` names the workspace the same way (dashes stripped), so a
 * resumed run whose persisted `run_date` var already carries the digits-only `run-date.txt` value
 * re-derives the same directory. Writes `<work_dir>/run-date.txt`, the safety revise budget,
 * the `kk --version` stamp, `.spur/runs/<workflow>/work-dir.txt` (the cwd-relative anchor the
 * workflow's `file.read.into-var` node reads — shell actions cannot set vars) and voice1's
 * `10-ingest/*` source configs. It also names, on stderr, every other run still holding `selected`
 * rows for the workflow and the `kk store release --run <id>` that frees it (R7). `--ledger-sync`
 * additionally appends every finished run of the workflow that the ledger does not record yet; a
 * failed sync is a warning, never an aborted run.
 */
async function prepareAction(options: DailyPrepareOptions): Promise<void> {
    try {
        const dirDate = options.runDate ? options.runDate.replaceAll('-', '') : formatRunDate();
        const workDir = resolve(
            options.workDir || join(options.worksDir ?? resolveWorksDir(), options.workflow, dirDate),
        );
        for (const dir of DAILY_DIRS) mkdirSync(join(workDir, dir), { recursive: true });
        writeFileSync(join(workDir, 'run-date.txt'), `${dirDate}\n`);
        // The remediation budget belongs to the attempt, not to the day: a fresh run (or a
        // same-day retry) starts with the full revise allowance.
        writeFileSync(join(workDir, '.safety-revise-count'), '0\n');
        const anchorDir = join('.spur', 'runs', options.workflow);
        mkdirSync(anchorDir, { recursive: true });
        writeFileSync(join(anchorDir, 'work-dir.txt'), `${workDir}\n`);
        // Voice1's collect inputs: the flat workflow's prepare state still composes them here.
        writeFileSync(join(workDir, '10-ingest/source.json'), `${JSON.stringify({})}\n`);
        writeFileSync(join(workDir, '10-ingest/last30days.json'), `${JSON.stringify({})}\n`);
        writeFileSync(join(workDir, '10-ingest/horizon.json'), `${JSON.stringify({})}\n`);
        consoleOutput.write(JSON.stringify({ workDir, runDate: dirDate, workflow: options.workflow }));

        // §9: bind this run to its canonical workspace and sanitized settings BEFORE any result
        // producer runs. No `--run` flag (voice1 and direct callers) keeps the current behaviour.
        await captureForBoard(
            {
                workflow: options.workflow,
                run: options.run,
                definitionDigest: options.definitionDigest,
                setting: options.setting,
            },
            workDir,
            dirDate,
            options.worksDir ?? resolveWorksDir(),
        );

        // R7: name the earlier runs whose planned items are still held, before this run selects.
        await warnUnreleasedRuns(options.workflow);

        if (options.ledgerSync === true) {
            try {
                const { syncLedger } = await import('./ledger');
                await syncLedger({ workflow: options.workflow, worksDir: '.works', workDir });
            } catch (error) {
                // Reporting only: a ledger failure must never abort a run before it has started.
                consoleOutput.error(
                    `kk.daily.prepare.ledger-sync-failed: ${error instanceof Error ? error.message : String(error)}`,
                );
            }
        }
    } catch (error) {
        failLoud('kk.daily.prepare.failed', error);
    }
}

/**
 * Whether the summary beside a report is the empty-pool branch's `no-content` line. The two branches
 * disagree about what a report file means, so its existence alone is not a cache hit: a run whose
 * first attempt found an empty pool writes "no content" to `reportMd`, and a later attempt on the
 * same day with a real pool then served that stale body as its own report — the published run's
 * report, and the ledger's Result cell, claiming nothing was produced (2026-10-12, the 04:30 job's
 * empty-pool attempt followed by the operator's retry on the same `work_dir`). The success path
 * always rewrites the summary as `<n> items planned`, so the prefix is the discriminator.
 */
function reportIsNoContent(summary: string): boolean {
    if (!existsSync(summary)) return false;
    try {
        return readFileSync(summary, 'utf-8').startsWith('no-content:');
    } catch {
        return false;
    }
}

/**
 * Item count of a pool/candidates JSON: a `Doc[]` array, or an object carrying `metadata.docs`.
 * An absent, empty or differently shaped file counts as 0 — the caller's question is "is there a
 * pool to report on?", and `undefined` is reserved for the option simply not being given.
 */
function countItems(path: string | undefined): number | undefined {
    if (path === undefined) return undefined;
    if (!existsSync(path)) return 0;
    try {
        const parsed = parseJson(readFileSync(path, 'utf-8')) as unknown;
        if (Array.isArray(parsed)) return parsed.length;
        const docs = (parsed as { metadata?: { docs?: unknown } } | null)?.metadata?.docs;
        return Array.isArray(docs) ? docs.length : 0;
    } catch {
        return 0;
    }
}

/** `21-plan/topic-selection-attempts.json` beside the QC evidence it explains (0392 R14). */
export function selectionAttemptsPath(workDir: string): string {
    return join(workDir, '21-plan', 'topic-selection-attempts.json');
}

/**
 * Read the per-attempt counts artifact on this synchronous commander path (see the daily.ts
 * exemption in `.spur/rules/strict/runtime-boundaries.yaml`). Absent or unreadable is `null`.
 */
export function readSelectionAttempts(workDir: string): SelectionAttemptsView | null {
    const path = selectionAttemptsPath(workDir);
    if (!existsSync(path)) return null;
    try {
        return parseSelectionAttempts(readFileSync(path, 'utf-8'));
    } catch {
        return null;
    }
}

/**
 * The `no-content` reason line, naming the refusal artifact that explains the empty candidates
 * when one exists (0266 R3): the post-spend duration refusal first (it is the later, more specific
 * fact), then the pre-spend floor refusal, then the pool/QC fallbacks. A missing or unparsable
 * artifact — or one without its numeric fields — falls through to today's lines unchanged.
 */
export function noContentReason(workDir: string, runDate: string, poolCount: number | undefined): string {
    // R14: the refusal names the selection counts too, and whether they are unique IDs or rule hits
    // (0392) — a lost day must be explainable without opening the workspace.
    const attemptsNote = selectionAttemptsNote(readSelectionAttempts(workDir));
    const fallback = `${
        poolCount === 0
            ? 'no-content: the store pool was empty (kk store extract found no unused items)'
            : 'no-content: content QC admitted zero of the pooled items'
    }${attemptsNote}`;
    const readRefusal = (path: string): Record<string, number | string | string[] | null> | null => {
        if (!existsSync(path)) return null;
        try {
            const parsed = parseJson(readFileSync(path, 'utf-8')) as unknown;
            return parsed !== null && typeof parsed === 'object'
                ? (parsed as Record<string, number | string | string[] | null>)
                : null;
        } catch {
            return null;
        }
    };
    const num = (value: number | string | string[] | null | undefined): number | null =>
        typeof value === 'number' && Number.isFinite(value) ? value : null;
    const duration = readRefusal(join(workDir, '30-audio', `${runDate}_11_generate_content_duration-refusal.json`));
    const measured = num(duration?.measuredMinutes);
    const measuredEstimate = num(duration?.estimatedMinutes);
    const durationFloor = num(duration?.minMinutes);
    const keptCount = num(duration?.keptCount);
    if (measured !== null && measuredEstimate !== null && durationFloor !== null && keptCount !== null) {
        // 0392 R14: the motivating shape (4-item pool -> 3 kept, 8.9 min vs a 15 min floor) is a
        // DURATION refusal, so this branch carries the counts too — a refusal without them cannot
        // explain what the filter kept, and the report is the only place the operator sees it.
        return `no-content: the episode ran ${measured} min (pre-spend estimate ${measuredEstimate} min), below the ${durationFloor} min floor — duration refusal after synthesis (pool ${poolCount ?? 0}, kept ${keptCount})${attemptsNote}`;
    }
    // The same artifact written by `daily-generate`'s script gate: nothing was synthesized, so there
    // is no measured duration — the estimate is the authored script's own length (2026-10-22).
    if (duration?.stage === 'script' && measuredEstimate !== null && durationFloor !== null && keptCount !== null) {
        return `no-content: the authored script estimates ${measuredEstimate} min of speech, below the ${durationFloor} min floor — script gate refusal before the TTS spend (pool ${poolCount ?? 0}, kept ${keptCount})${attemptsNote}`;
    }
    const floor = readRefusal(join(workDir, '21-plan', `${runDate}_04_quality-control-content_floor-refusal.json`));
    const estimated = num(floor?.estimatedMinutes);
    const minMinutes = num(floor?.minMinutes);
    const ids = Array.isArray(floor?.ids) ? (floor?.ids as string[]) : null;
    if (estimated !== null && minMinutes !== null && ids !== null) {
        return `no-content: a ${ids.length}-item pool estimated ${estimated} min of speech, below the ${minMinutes} min floor — pre-spend refusal (pool ${poolCount ?? 0}, kept ${ids.length})${attemptsNote}`;
    }
    return fallback;
}

/** `kk daily run-report`'s outcome: what it wrote, and whether the day had content at all. */
export interface GenerationReportResult {
    /** The report markdown path ('' when there was nothing to report on). */
    report: string;
    noContent: boolean;
    /** `no-content:` line when the day closed without content (design §3: the receipt's own words). */
    reason?: string;
    /** The report already existed and was reused. */
    cached?: boolean;
}

async function runReportAction(options: RunReportOptions): Promise<void> {
    try {
        const result = await generateRunReport(options);
        consoleOutput.write(
            JSON.stringify({
                runDate: options.runDate,
                noContent: result.noContent,
                ...(result.reason === undefined ? {} : { reason: result.reason }),
                report: result.report,
                ...(result.cached === true ? { cached: true } : {}),
            }),
        );
    } catch (error) {
        if (error instanceof CommanderError) throw error;
        failLoud('kk.daily.run-report.failed', error);
    }
}

/** Append the ladder's own measure and per-rung estimates (0377 R3) without disturbing report-free runs. */
function appendLadderReport(body: string, workDir: string): string {
    const path = join(workDir, '10-collect', 'ladder.json');
    if (!existsSync(path)) return body;
    try {
        const ladder = parseJson(readFileSync(path, 'utf-8')) as {
            ratioUsed?: unknown;
            ratioSource?: unknown;
            keptRatio?: unknown;
            keptRatioSource?: unknown;
            keepRate?: unknown;
            keepRateSource?: unknown;
            spokenPerPoolChar?: unknown;
            chosen?: unknown;
            rungs?: unknown;
        };
        const rungs = Array.isArray(ladder.rungs) ? ladder.rungs : [];
        const rows = rungs.flatMap((value) => {
            if (value === null || typeof value !== 'object' || Array.isArray(value)) return [];
            const rung = value as Record<string, unknown>;
            const cell = (key: string): string => String(rung[key] ?? '').replaceAll('|', '\\|');
            return [
                `| ${cell('window')} | ${cell('items')} | ${cell('chars')} | ${cell('minutes')} | ${cell('clears')} |`,
            ];
        });
        const section = [
            '## Pool ladder',
            '',
            // 0434 R2: the rung minutes convert a projected ADMITTED set, so the report names the
            // admission rate and both ratios with the path each came from — the same three numbers
            // the floor refusal prints, comparable without recomputing either artifact.
            `- Driving measure: ${String(ladder.spokenPerPoolChar ?? 'unknown')} spoken chars per pool char (keep rate ${String(ladder.keepRate ?? 'unknown')} × kept ratio ${String(ladder.keptRatio ?? 'unknown')})`,
            `- Keep rate: ${String(ladder.keepRate ?? 'unknown')} (${String(ladder.keepRateSource ?? 'unknown source')})`,
            `- Kept ratio: ${String(ladder.keptRatio ?? 'unknown')} (${String(ladder.keptRatioSource ?? 'unknown source')})`,
            `- Recorded pool ratio: ${String(ladder.ratioUsed ?? 'unknown')} (${String(ladder.ratioSource ?? 'unknown source')})`,
            `- Chosen window: ${String(ladder.chosen ?? 'unknown')}`,
            '',
            '| Window | Items | Characters | Estimated minutes | Clears floor |',
            '| --- | ---: | ---: | ---: | --- |',
            ...rows,
        ].join('\n');
        return `${body.trimEnd()}\n\n${section}\n`;
    } catch {
        return body;
    }
}

/**
 * `kk daily run-report --work-dir <dir> --run-date <stamp> …` — assemble the per-run report from the
 * artifacts that exist, and record the pool outcome next to it.
 *
 * An empty store pool (or a pool that content-QC filtered to zero items) is not a failure: the run
 * report says so and `<work_dir>/run-report.summary.txt` carries the one-line `no-content` result
 * the ledger's Result cell reads. The report itself is `news-report-gen`'s output, invoked through
 * the same plugin-entry seam every other kk command uses.
 *
 * Exported (task 0367) so `kk news report` calls this same function instead of keeping a second
 * implementation (design §1.4); the hidden `kk daily run-report` route is a thin printer over it.
 */
export async function generateRunReport(options: RunReportOptions): Promise<GenerationReportResult> {
    const { workDir, runDate } = options;
    const reportMd = join(workDir, `${runDate}_19_run-report_report.md`);
    const summary = join(workDir, 'run-report.summary.txt');
    const poolCount = countItems(options.pool);
    const candidateCount = countItems(options.candidates);
    mkdirSync(workDir, { recursive: true });
    if (poolCount === 0 || candidateCount === 0) {
        const reason = noContentReason(workDir, runDate, poolCount);
        const body = appendLadderReport(
            `# Daily run ${runDate} — no content\n\n${reason}\n\nNo article, audio or publish\nartifact was produced; nothing was marked used.\n`,
            workDir,
        );
        writeFileSync(reportMd, body);
        writeFileSync(summary, `${reason}\n`);
        return { noContent: true, reason, report: reportMd };
    }
    if (existsSync(reportMd) && !reportIsNoContent(summary)) {
        return { noContent: false, report: reportMd, cached: true };
    }
    if (candidateCount === undefined) {
        const reason = 'run-report: no candidates.json and no pool count — nothing to report';
        writeFileSync(summary, `${reason}\n`);
        return { noContent: true, reason, report: '' };
    }
    const cands = join(workDir, '21-plan', `${runDate}_19_run-report_episode-plan.json`);
    const reportJson = join(workDir, `${runDate}_19_run-report_report.json`);
    mkdirSync(dirname(cands), { recursive: true });
    const candidates = options.candidates as string;
    const parsed = parseJson(readFileSync(candidates, 'utf-8')) as { metadata?: { docs?: unknown } };
    writeFileSync(cands, `${JSON.stringify((parsed.metadata?.docs ?? []) as unknown, null, 2)}`);
    // Plugin env paths must be absolute: plugins run with cwd = their package dir, so a relative
    // workDir silently misses every best-effort read.
    const absWorkDir = resolve(workDir);
    const env: Record<string, string> = {
        QC_MIN_QUALITY: options.qcMinQuality ?? '',
        QC_MIN_IMPORTANCE: options.qcMinImportance ?? '',
        QC_MIN_URGENCY: options.qcMinUrgency ?? '',
        QC_MIN_IMPACT: options.qcMinImpact ?? '',
        NEWS_REPORT_REJECTED_FILE: join(
            absWorkDir,
            '21-plan',
            `${runDate}_04_quality-control-content_candidates.rejected.json`,
        ),
        NEWS_REPORT_TIMING_FILE: join(absWorkDir, 'step-timing.json'),
        NEWS_REPORT_QC_FILE: join(absWorkDir, '30-audio', `${runDate}_11_generate_content.json`),
        NEWS_REPORT_PLAN_AUDIT_FILE: join(absWorkDir, '21-plan', `${runDate}_03_plan_plan.json.audit.json`),
        NEWS_REPORT_BLENDED_FILE: join(absWorkDir, '10-ingest', `${runDate}_02_collect_blended.json`),
        NEWS_REPORT_SCRIPT_FILE: join(absWorkDir, '24-script', `${runDate}_08_script_content.json`),
        NEWS_REPORT_DATE: runDate,
    };
    const previous = new Map<string, string | undefined>();
    for (const [key, value] of Object.entries(env)) {
        previous.set(key, process.env[key]);
        process.env[key] = value;
    }
    let code: number;
    try {
        code = await runInvoke({
            plugin: NEWS_REPORT_PLUGIN,
            inPath: cands,
            outPath: reportJson,
            ...(options.pluginsPath === undefined || options.pluginsPath === ''
                ? {}
                : { pluginsPath: [options.pluginsPath] }),
        });
    } finally {
        for (const [key, value] of previous) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
    }
    if (code !== 0) throw new Error(`${NEWS_REPORT_PLUGIN} exited ${code}`);
    const parsedReport = parseJson(readFileSync(reportJson, 'utf-8')) as { body?: unknown };
    if (typeof parsedReport.body !== 'string') throw new Error(`${reportJson} has no string body`);
    writeFileSync(
        reportMd,
        appendSelectionAttempts(appendLadderReport(parsedReport.body, workDir), readSelectionAttempts(workDir)),
    );
    writeFileSync(summary, `${candidateCount} items planned\n`);
    return { noContent: false, report: reportMd };
}

/**
 * Register the `daily` command group: the two deterministic daily steps a voice DAG node needs as a
 * single `kk` command (R7/AC4).
 */
export function registerDailyCommand(program: Command): void {
    const daily = program
        // Hidden compatibility route (ADR-037, task 0369 R5): `kk news` is the visible noun.
        .command('daily', { hidden: true })
        .description('Run the daily AI-voice pipeline steps');

    daily
        .command('prepare')
        .description('Compose the run workspace, write its anchor files, and optionally sync the ledger')
        .requiredOption('--workflow <name>', 'Workflow the workspace and anchor belong to')
        .option('--work-dir <dir>', 'Explicit work dir (default: <works_dir>/<workflow>/<run-date>)')
        .option('--run-date <stamp>', 'Run date (dashed or digits; default: today, UTC-independent)')
        .option('--ledger-sync', 'Also append finished runs the workflow ledger is missing (warn-only on failure)')
        .option('--run <id>', 'Engine run id; its presence captures the run for the Board')
        .option('--definition-digest <digest>', 'Executed definition digest sha256:<64 hex> (Board capture)')
        .option(
            '--setting <key=value>',
            'Allowlisted effective setting (Board capture; repeatable)',
            collectSetting,
            [],
        )
        .action(prepareAction);
    daily
        .command('run-report')
        .description('Assemble the run report; records no-content when the pool/QC produced nothing')
        .requiredOption('--work-dir <dir>', 'Run work dir')
        .requiredOption('--run-date <stamp>', 'Digits-only run-date stamp')
        .option('--plugins-path <dir>', 'Additive plugin root for the report generator')
        .option('--pool <path>', 'Pool Doc[] the run extracted (the no-content signal)')
        .option('--candidates <path>', 'QC candidates file (the report input)')
        .option('--qc-min-quality <n>', 'QC quality threshold forwarded to the report generator')
        .option('--qc-min-importance <n>', 'QC importance threshold forwarded to the report generator')
        .option('--qc-min-urgency <n>', 'QC urgency threshold forwarded to the report generator')
        .option('--qc-min-impact <n>', 'QC impact threshold forwarded to the report generator')
        .action(runReportAction);
}

/** Collect repeated `--setting key=value` values in order. */
function collectSetting(value: string, previous: string[]): string[] {
    return [...previous, value];
}
