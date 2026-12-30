import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { ArtworkStatusEvidence } from '@gobing-ai/kk-board/contracts';
import { ARTWORK_STATUS_REL, artworkStatusMarkdown, parseArtworkStatusText } from './artwork-status';
import { runInvoke } from './invoke';
import {
    appendSelectionAttempts,
    parseSelectionAttempts,
    type SelectionAttemptsView,
    selectionAttemptsNote,
} from './topic-attempts';

/** JSON parse bound locally: `cli-no-parse-at-module-scope` cannot tell a JSON parse from commander's
 * program parse (same rationale as `store.ts`); `parseJson` keeps the contract readable. */
const parseJson: (raw: string) => unknown = JSON.parse;

/**
 * Daily-news run-report helpers shared by the `kk news` verbs (`content-generate.ts`): the run report
 * plus the `no-content` record an empty store pool produces, and the topic-selection attempt ledger.
 * The hidden `kk daily prepare|publish-classify|run-report` routes that once wrapped them were the
 * voice2 DAG's node commands and retired with it (2026-12-02); `kk news prepare|report` are the
 * live entrypoints.
 */

/** Report/QC thresholds the run report forwards to news-report-gen as env. */
const NEWS_REPORT_PLUGIN = 'news-report-gen';

/** Inputs of `generateRunReport` (resolved by `kk news report`). */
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

// The works-root resolver lives in `src/works-dir.ts` (shared with the plugin invocation boundary);
// re-exported for callers that import it from here.
import { resolveWorksDir } from './works-dir';

export { resolveWorksDir };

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

/** The run report's outcome: what it wrote, and whether the day had content at all. */
export interface GenerationReportResult {
    /** The report markdown path ('' when there was nothing to report on). */
    report: string;
    noContent: boolean;
    /** `no-content:` line when the day closed without content (design §3: the receipt's own words). */
    reason?: string;
    /** The report already existed and was reused. */
    cached?: boolean;
    /** Artwork delivery status from `4-publish/artwork-status.json`; `unknown` when absent. */
    artwork: ArtworkStatusEvidence;
}

/** Read one edition's artwork-status record on the synchronous `kk news report` path. */
function readArtworkReport(workDir: string): ArtworkStatusEvidence {
    const path = join(workDir, ARTWORK_STATUS_REL);
    if (!existsSync(path)) return parseArtworkStatusText(undefined).view;
    try {
        return parseArtworkStatusText(readFileSync(path, 'utf-8')).view;
    } catch {
        return parseArtworkStatusText('{').view;
    }
}

/** Append the artwork section only when the edition recorded one (legacy reports stay byte-identical). */
function appendArtworkReport(body: string, artwork: ArtworkStatusEvidence): string {
    if (artwork.source === 'missing') return body;
    return `${body.trimEnd()}\n\n${artworkStatusMarkdown(artwork).join('\n')}\n`;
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
 * Assemble the per-run report (the `report` step of `kk news generate`) from the
 * artifacts that exist, and record the pool outcome next to it.
 *
 * An empty store pool (or a pool that content-QC filtered to zero items) is not a failure: the run
 * report says so and `<work_dir>/run-report.summary.txt` carries the one-line `no-content` result
 * the ledger's Result cell reads. The report itself is `news-report-gen`'s output, invoked through
 * the same plugin-entry seam every other kk command uses.
 *
 * Exported (task 0367) so `kk news report` calls this one implementation (design §1.4).
 */
export async function generateRunReport(options: RunReportOptions): Promise<GenerationReportResult> {
    const { workDir, runDate } = options;
    const reportMd = join(workDir, `${runDate}_19_run-report_report.md`);
    const summary = join(workDir, 'run-report.summary.txt');
    const poolCount = countItems(options.pool);
    const candidateCount = countItems(options.candidates);
    const artwork = readArtworkReport(workDir);
    mkdirSync(workDir, { recursive: true });
    if (poolCount === 0 || candidateCount === 0) {
        const reason = noContentReason(workDir, runDate, poolCount);
        const body = appendArtworkReport(
            appendLadderReport(
                `# Daily run ${runDate} — no content\n\n${reason}\n\nNo article, audio or publish\nartifact was produced; nothing was marked used.\n`,
                workDir,
            ),
            artwork,
        );
        writeFileSync(reportMd, body);
        writeFileSync(summary, `${reason}\n`);
        return { noContent: true, reason, report: reportMd, artwork };
    }
    if (existsSync(reportMd) && !reportIsNoContent(summary)) {
        if (artwork.source !== 'missing') {
            const prior = readFileSync(reportMd, 'utf-8');
            writeFileSync(reportMd, appendArtworkReport(prior.split('\n## Artwork\n')[0] ?? prior, artwork));
        }
        return { noContent: false, report: reportMd, cached: true, artwork };
    }
    if (candidateCount === undefined) {
        const reason = 'run-report: no candidates.json and no pool count — nothing to report';
        writeFileSync(summary, `${reason}\n`);
        return { noContent: true, reason, report: '', artwork };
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
        appendArtworkReport(
            appendSelectionAttempts(appendLadderReport(parsedReport.body, workDir), readSelectionAttempts(workDir)),
            artwork,
        ),
    );
    writeFileSync(summary, `${candidateCount} items planned\n`);
    return { noContent: false, report: reportMd, artwork };
}
