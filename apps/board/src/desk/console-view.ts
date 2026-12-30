/**
 * G88/0565 — the interim run consoles' pure view model.
 *
 * One `RunConsoleModel` feeds both consoles (Daily AI News, IT Content since 0566): only the
 * adapter differs. Every rule the panels apply lives here so `bun test` can assert it without JSX.
 * Restored from the retired `daily-voice/day-view.ts` (`5d8328ad4^`), generalised over the family.
 */
import type {
    ArticleRunDigest,
    ArticleWindow,
    ArtworkStatusEvidence,
    DailyActionLine,
    DailyDigest,
    DayNodeDuration,
    DayStatus,
    DaySummary,
    NewsPublishTargetEvidence,
    Recipe,
} from '../contracts';
import { formatDuration } from './run-inspector-view';
import { formatDeskHash, RUN_SLUG } from './view';

/** A text tone; the panel always renders the word too, never colour alone. */
export type ConsoleTone = 'success' | 'warn' | 'error' | 'info' | 'neutral';

/** One label/value fact. */
export interface ConsoleFact {
    label: string;
    value: string;
    tone: ConsoleTone;
}

/** One publish window as the Verification pane shows it. */
export interface ConsoleWindowRow {
    window: string;
    launch: string;
    recorded: string;
    tone: ConsoleTone;
    /** Why the window is unknown, when it is. */
    unknownReason: string | null;
    targets: NewsPublishTargetEvidence[];
}

/** One artifact the Artifacts pane can open. */
export interface ConsoleArtifact {
    id: string;
    label: string;
    editable: boolean;
}

/** The family-neutral console model. */
export interface RunConsoleModel {
    family: 'daily' | 'itc';
    /** The day (`YYYYMMDD`) or the slug. */
    key: string;
    title: string;
    status: { word: string; tone: ConsoleTone };
    /** Header facts, projected from the recorded `kk <noun> status` summary. */
    facts: ConsoleFact[];
    /** True while the recorded state is non-terminal (the refresh policy reads it). */
    running: boolean;
    timeline: DayNodeDuration[];
    windows: ConsoleWindowRow[];
    /** Gate verdicts: safety, judge. */
    gates: ConsoleFact[];
    /** Artwork delivery status (task 0579); absent for an older reader or non-daily digest. */
    artwork?: ArtworkStatusEvidence;
    attention: { severity: string; message: string }[];
    artifacts: ConsoleArtifact[];
    /** Routine recipes first, then attention recipes; one entry per distinct argv. */
    recipes: Recipe[];
    actionsEnabled: boolean;
    actionLog: DailyActionLine[];
    runId: string | null;
    diagnostics: { code: string; message: string }[];
}

const STATUS_WORDS: Record<DayStatus, { word: string; tone: ConsoleTone }> = {
    ok: { word: 'all clear', tone: 'success' },
    attention: { word: 'needs attention', tone: 'warn' },
    failed: { word: 'failed', tone: 'error' },
    running: { word: 'running', tone: 'info' },
    unknown: { word: 'unknown', tone: 'neutral' },
};

function record(value: unknown): Record<string, unknown> | null {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : null;
}

/**
 * Header facts from the recorded status summary (`kk news status` / `kk article status`): the
 * current stage, completed/total and elapsed. Nothing is re-derived; an unrecorded figure is the
 * explicit `unknown`, never `0`.
 */
export function summaryFacts(summary: Record<string, unknown> | undefined): ConsoleFact[] {
    const progress = record(summary?.progress);
    if (progress === null) return [{ label: 'progress', value: 'unknown', tone: 'warn' }];
    const running = progress.state === 'running';
    const stages = typeof progress.stages === 'number' ? progress.stages : null;
    const completed = typeof progress.completed === 'number' ? progress.completed : null;
    const elapsed = typeof progress.elapsedMs === 'number' ? formatDuration(progress.elapsedMs) : 'unknown';
    return [
        { label: 'state', value: String(progress.state ?? 'unknown'), tone: running ? 'info' : 'neutral' },
        { label: 'stage', value: typeof progress.current === 'string' ? progress.current : 'none', tone: 'info' },
        {
            label: 'progress',
            value: stages === null || completed === null ? 'unknown' : `${completed}/${stages}`,
            tone: 'info',
        },
        { label: 'elapsed', value: elapsed, tone: 'neutral' },
    ];
}

function windowTone(launch: string): ConsoleTone {
    if (launch === 'done') return 'success';
    if (launch === 'failed' || launch === 'refused') return 'error';
    if (launch === 'running') return 'info';
    return launch === 'not-run' ? 'neutral' : 'warn';
}

/** Routine recipes, then attention recipes, keeping the first recipe for each distinct argv. */
function mergeRecipes(groups: readonly (readonly Recipe[])[]): Recipe[] {
    const seen = new Set<string>();
    const merged: Recipe[] = [];
    for (const recipe of groups.flat()) {
        const key = recipe.argv.join('\u0000');
        if (seen.has(key)) continue;
        seen.add(key);
        merged.push(recipe);
    }
    return merged;
}

/** Adapt one day's digest to the console model. */
export function fromDailyDigest(digest: DailyDigest): RunConsoleModel {
    const progress = record(digest.summary?.progress);
    const safety = digest.safety;
    const safetyTone: ConsoleTone =
        safety.verdict === 'pass' ? 'success' : safety.verdict === null ? 'neutral' : 'error';
    return {
        family: 'daily',
        key: digest.day,
        title: digest.generation.bundle?.title ?? `Daily AI News ${digest.day}`,
        status: STATUS_WORDS[digest.status],
        facts: summaryFacts(digest.summary),
        running: progress === null ? digest.status === 'running' : progress.state === 'running',
        timeline: digest.generation.durations,
        windows: digest.windows.map((window) => ({
            window: window.window,
            launch: window.launchStatus,
            recorded: window.recordedStatus ?? 'unknown',
            tone: windowTone(window.launchStatus),
            unknownReason: window.unknownReason,
            targets: window.targets,
        })),
        ...(digest.artwork === undefined ? {} : { artwork: digest.artwork }),
        gates: [
            {
                label: 'safety',
                value:
                    safety.verdict === null
                        ? `unknown${safety.unknownReason === null ? '' : ` (${safety.unknownReason})`}`
                        : `${safety.verdict}${safety.judge === null ? '' : ` (judge ${safety.judge})`}`,
                tone: safetyTone,
            },
        ],
        attention: digest.attention.map((item) => ({ severity: item.severity, message: item.message })),
        artifacts: [
            { id: 'article', label: 'article draft', editable: true },
            { id: 'script', label: 'podcast script', editable: true },
        ],
        recipes: mergeRecipes([digest.recipes ?? [], ...digest.attention.map((item) => item.recipes)]),
        actionsEnabled: digest.actions.enabled,
        actionLog: digest.actions.lines,
        runId: digest.generation.runId,
        diagnostics: digest.diagnostics.map((entry) => ({ code: entry.code, message: entry.message })),
    };
}

/** Per-window row for an article run: the recorded outcome and the pre-flight check, as recorded. */
function articleWindowRow(window: ArticleWindow): ConsoleWindowRow {
    const launch = window.recordedStatus ?? 'not-run';
    const tone: ConsoleTone =
        launch === 'full' ? 'success' : launch === 'partial' ? 'warn' : launch === 'not-run' ? 'neutral' : 'info';
    const passed = window.checks?.filter((check) => check.ok === true).length ?? 0;
    return {
        window: window.window,
        launch,
        recorded: window.checks === null ? 'no check recorded' : `check ${passed}/${window.checks.length} ok`,
        tone,
        unknownReason: null,
        targets: window.targets,
    };
}

/**
 * Adapt one IT Content run (0566 R1). Worst-of status: running, a failed target, a judge that did
 * not pass or any diagnostic, a settled run; anything else — no receipt, no timing — is `unknown`.
 */
export function fromArticleDigest(digest: ArticleRunDigest): RunConsoleModel {
    const progress = record(digest.status.progress);
    const running = progress?.state === 'running';
    const judge = digest.judge;
    const failed = digest.windows.some((window) => window.targets.some((target) => target.status === 'failed'));
    const judged = judge?.verdict ?? null;
    const status =
        STATUS_WORDS[
            running
                ? 'running'
                : failed
                  ? 'failed'
                  : (judged !== null && judged !== 'PASS') || digest.diagnostics.length > 0
                    ? 'attention'
                    : progress?.state === 'settled'
                      ? 'ok'
                      : 'unknown'
        ];
    const judgeDetail = judge === null ? [] : [judge.confidence, judge.score?.toString() ?? null].filter(Boolean);
    return {
        family: 'itc',
        key: digest.slug,
        title: digest.title ?? digest.slug,
        status,
        facts: summaryFacts(digest.status),
        running,
        timeline: digest.timeline,
        windows: digest.windows.map(articleWindowRow),
        gates: [
            {
                label: 'judge',
                value:
                    judged === null
                        ? 'unknown (no verdict)'
                        : `${judged}${judgeDetail.length === 0 ? '' : ` (${judgeDetail.join(', ')})`}`,
                tone: judged === null ? 'neutral' : judged === 'PASS' ? 'success' : 'warn',
            },
        ],
        attention: [],
        // An absent artifact has nothing to open; only the drafts (any locale) have `kk article edit`.
        artifacts: digest.artifacts
            .filter((artifact) => artifact.state !== 'absent')
            .map((artifact) => ({
                id: artifact.id,
                label: `${artifact.stage} · ${artifact.id}`,
                editable: artifact.stage === 'draft',
            })),
        recipes: mergeRecipes([digest.recipes]),
        actionsEnabled: digest.actions.enabled,
        actionLog: digest.actions.lines,
        runId: digest.runId,
        diagnostics: digest.diagnostics.map((entry) => ({ code: entry.code, message: entry.message })),
    };
}

/** The server's `article-new` brief rule (`actions.ts` BRIEF_PATTERN): a project-relative `.md` path. */
const BRIEF_PATH = /^(?:[A-Za-z0-9_][A-Za-z0-9._-]*\/)*[A-Za-z0-9_][A-Za-z0-9._-]*\.md$/;

/** Client-side check for the new-run form (0566 R2); the server stays the authority. */
export function briefFormError(slug: string, from: string): string | null {
    if (!RUN_SLUG.test(slug)) return 'slug must be lowercase words joined by single hyphens (at most 96 characters)';
    if (!BRIEF_PATH.test(from)) return 'brief must be a project-relative .md path (no leading / or ..)';
    return null;
}

/** Refresh while the selected run is non-terminal; stop once it settles (R5). */
export function consoleRefreshes(model: RunConsoleModel | null): boolean {
    return model?.running === true;
}

/** The newest day of a list (the picker's default); `null` for an empty list. */
export function latestDay(days: readonly DaySummary[]): string | null {
    return days.reduce<string | null>((latest, row) => (latest === null || row.day > latest ? row.day : latest), null);
}

/** `YYYYMMDD` for a local date. */
function dayKey(date: Date): string {
    const pad = (value: number) => String(value).padStart(2, '0');
    return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
}

/** The picker's range: the last 31 local days ending `now` (the reader's `MAX_DAY_RANGE`). */
export function recentDayRange(now: Date): { from: string; until: string } {
    const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 30);
    return { from: dayKey(from), until: dayKey(now) };
}

/** The Run Inspector link for a recorded run id; `null` without one (R5). */
export function traceHref(runId: string | null): string | null {
    return runId === null ? null : formatDeskHash({ tab: 'inspector', runId });
}

/** A recipe's argv as a copyable shell line. */
export function recipeText(argv: readonly string[]): string {
    return argv.map(quoteArg).join(' ');
}

/** POSIX-quote one argument; a plain token passes through unchanged. */
function quoteArg(argument: string): string {
    if (argument !== '' && /^[A-Za-z0-9_./:=@%+,-]+$/.test(argument)) return argument;
    return `'${argument.replace(/'/g, `'\\''`)}'`;
}
