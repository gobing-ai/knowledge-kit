import type {
    DeskArtifactContent,
    DeskArtifactEntry,
    DeskRunCategory,
    DeskRunDetail,
    DeskRunStatus,
    DeskRunSummary,
    DeskStepStatus,
} from './client';

/**
 * Run Inspector view model (G87 R8 / task 0557).
 *
 * Kit-free on purpose: the panel component imports `@gobing-ai/spur/board/ui` (a types-only host
 * module `bun test` cannot resolve at runtime), so every rule the Inspector applies — which runs a
 * filter keeps, how the waterfall is measured, how a diff reads, what a repro command is, and when a
 * retry may be offered — lives here as a pure function the unit tests assert directly.
 */

/** Category pill filter: `all` plus the three indexed run families. */
export type RunCategoryFilter = 'all' | DeskRunCategory;

/** The Run History filters the sidebar holds. */
export interface RunListFilter {
    category: RunCategoryFilter;
    failedOnly: boolean;
    /** Case-insensitive substring over run id, workflow, item and failed step. */
    query?: string;
}

/** The category pills in render order. */
export const RUN_CATEGORY_FILTERS: readonly { id: RunCategoryFilter; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'generation', label: 'Generation' },
    { id: 'publish', label: 'Publish' },
    { id: 'fetch', label: 'Bot Fetch' },
];

/** Display names for the three run families. */
export const RUN_CATEGORY_LABELS: Record<DeskRunCategory, string> = {
    generation: 'Generation',
    publish: 'Publish',
    fetch: 'Bot Fetch',
};

/** Display names for the four run states. */
export const RUN_STATUS_LABELS: Record<DeskRunStatus, string> = {
    running: 'RUNNING',
    paused: 'PAUSED',
    failed: 'FAILED',
    succeeded: 'SUCCEEDED',
};

/** Glyph per step status in the waterfall. */
export const STEP_STATUS_ICONS: Record<DeskStepStatus, string> = {
    succeeded: '✓',
    failed: '✕',
    paused: '●',
    running: '◌',
    skipped: '—',
};

/** How many lines each side of a diff may contribute (keeps the LCS table bounded). */
// shortcut: a diff over more than 400 lines per side is truncated; upgrade when a viewer needs full-file diffs.
const MAX_DIFF_LINES = 400;

/** Keep the runs matching the category pill, the Failed-only toggle and the optional search query. */
export function filterRuns(runs: readonly DeskRunSummary[], filter: RunListFilter): DeskRunSummary[] {
    const query = (filter.query ?? '').trim().toLowerCase();
    return runs.filter((run) => {
        if (filter.category !== 'all' && run.category !== filter.category) return false;
        if (filter.failedOnly && run.status !== 'failed') return false;
        if (query === '') return true;
        return [run.runId, run.workflow, run.itemTitle, run.itemId, run.failedStep, run.workDir]
            .filter((value): value is string => typeof value === 'string' && value !== '')
            .some((value) => value.toLowerCase().includes(query));
    });
}

/** Human duration: `840ms`, `1.2s`, `2m 11s`; `—` when the run recorded none. */
export function formatDuration(durationMs: number | undefined): string {
    if (durationMs === undefined || !Number.isFinite(durationMs) || durationMs < 0) return '—';
    if (durationMs < 1000) return `${Math.round(durationMs)}ms`;
    if (durationMs < 60_000) return `${(durationMs / 1000).toFixed(1)}s`;
    const totalSeconds = Math.round(durationMs / 1000);
    return `${Math.floor(totalSeconds / 60)}m ${totalSeconds % 60}s`;
}

/** One node row of the execution waterfall. */
export interface StepWaterfallRow {
    id: string;
    status: DeskStepStatus;
    icon: string;
    durationLabel: string;
    /** Bar width relative to the slowest step (6–100); 0 when the node recorded no duration. */
    widthPercent: number;
    artifacts: readonly string[];
    error?: string;
}

/** The measured waterfall: rows plus the totals its header prints. */
export interface StepWaterfall {
    rows: StepWaterfallRow[];
    /** Sum of the recorded step durations, or `undefined` when no node recorded one. */
    totalDurationMs: number | undefined;
    totalLabel: string;
    summaryLabel: string;
}

/** Measure the node execution waterfall: row widths scale against the slowest recorded step. */
export function buildStepWaterfall(detail: Pick<DeskRunDetail, 'timeline' | 'run'>): StepWaterfall {
    const recorded = detail.timeline
        .map((step) => step.durationMs)
        .filter((value): value is number => typeof value === 'number' && value > 0);
    const maxMs = recorded.length === 0 ? 0 : Math.max(...recorded);
    const rows: StepWaterfallRow[] = detail.timeline.map((step) => {
        const durationMs = step.durationMs;
        const hasDuration = durationMs !== undefined;
        const durationLabel = hasDuration
            ? formatDuration(durationMs)
            : step.status === 'paused'
              ? 'waiting'
              : step.status === 'running'
                ? 'running'
                : '—';
        return {
            id: step.id,
            status: step.status,
            icon: STEP_STATUS_ICONS[step.status],
            durationLabel,
            widthPercent:
                hasDuration && durationMs > 0 && maxMs > 0 ? Math.max(6, Math.round((durationMs / maxMs) * 100)) : 0,
            artifacts: step.artifacts,
            ...(step.error === undefined ? {} : { error: step.error }),
        };
    });
    const totalDurationMs = recorded.length === 0 ? undefined : recorded.reduce((sum, ms) => sum + ms, 0);
    const runDuration = detail.run.durationMs ?? totalDurationMs;
    return {
        rows,
        totalDurationMs,
        totalLabel: formatDuration(runDuration),
        summaryLabel: `Total: ${formatDuration(runDuration)} · ${rows.length} node${rows.length === 1 ? '' : 's'}`,
    };
}

/** One line of an input → output diff. */
export interface DiffLine {
    kind: 'same' | 'added' | 'removed';
    text: string;
}

/** Split text into lines, normalizing CRLF and dropping one trailing newline. */
function splitLines(text: string): string[] {
    if (text === '') return [];
    const lines = text.replace(/\r\n/g, '\n').split('\n');
    if (lines.at(-1) === '') lines.pop();
    return lines;
}

/** Longest-common-subsequence lengths for the two line lists. */
function lcsTable(before: readonly string[], after: readonly string[]): number[][] {
    const table = Array.from({ length: before.length + 1 }, () => new Array<number>(after.length + 1).fill(0));
    for (let i = before.length - 1; i >= 0; i -= 1) {
        for (let j = after.length - 1; j >= 0; j -= 1) {
            const row = table[i] as number[];
            row[j] =
                before[i] === after[j]
                    ? (table[i + 1]?.[j + 1] ?? 0) + 1
                    : Math.max(table[i + 1]?.[j] ?? 0, table[i]?.[j + 1] ?? 0);
        }
    }
    return table;
}

/** Line-level input → output diff (bounded LCS), same order as the input with additions inline. */
export function computeLineDiff(before: string, after: string): DiffLine[] {
    const a = splitLines(before).slice(0, MAX_DIFF_LINES);
    const b = splitLines(after).slice(0, MAX_DIFF_LINES);
    const table = lcsTable(a, b);
    const out: DiffLine[] = [];
    let i = 0;
    let j = 0;
    while (i < a.length && j < b.length) {
        const left = a[i] ?? '';
        const right = b[j] ?? '';
        if (left === right) {
            out.push({ kind: 'same', text: left });
            i += 1;
            j += 1;
        } else if ((table[i + 1]?.[j] ?? 0) >= (table[i]?.[j + 1] ?? 0)) {
            out.push({ kind: 'removed', text: left });
            i += 1;
        } else {
            out.push({ kind: 'added', text: right });
            j += 1;
        }
    }
    while (i < a.length) {
        out.push({ kind: 'removed', text: a[i] ?? '' });
        i += 1;
    }
    while (j < b.length) {
        out.push({ kind: 'added', text: b[j] ?? '' });
        j += 1;
    }
    return out;
}

/** The artifact the Diff viewer diffs the selection against: the previous available one in its step. */
export function previousArtifactPath(
    artifacts: readonly DeskArtifactEntry[],
    selectedPath: string,
): string | undefined {
    const index = artifacts.findIndex((entry) => entry.path === selectedPath);
    if (index <= 0) return undefined;
    const selected = artifacts[index];
    if (selected === undefined) return undefined;
    for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
        const candidate = artifacts[cursor];
        if (candidate === undefined) continue;
        if (candidate.stepId === selected.stepId && candidate.availability === 'available') return candidate.path;
    }
    return undefined;
}

/** What the viewer shows for one fetched artifact body. */
export interface ArtifactDisplay {
    mode: 'loading' | 'missing' | 'truncated' | 'json' | 'text';
    text: string;
    /** Banner text (truncation or missing notice), never a fabricated body. */
    banner?: string;
}

/**
 * Decide how an artifact body renders. Missing stays missing, a truncated body renders as raw text
 * with an explicit banner (never parsed as JSON), and only a full `.json` body prints pretty JSON.
 */
export function artifactDisplay(content: DeskArtifactContent | null): ArtifactDisplay {
    if (content === null) return { mode: 'loading', text: '' };
    if (content.availability === 'missing') {
        return { mode: 'missing', text: '', banner: 'Artifact is missing on disk — nothing was synthesized.' };
    }
    const raw = content.content ?? '';
    if (content.truncated) {
        return {
            mode: 'truncated',
            text: raw,
            banner: `Truncated: file is ${Math.ceil(content.sizeBytes / 1024)} KB — showing the first 256 KB as raw text (JSON not parsed).`,
        };
    }
    if (content.parsedJson !== undefined) {
        return { mode: 'json', text: JSON.stringify(content.parsedJson, null, 2) };
    }
    return { mode: 'text', text: raw };
}

function shellQuote(value: string): string {
    return `'${value.replaceAll("'", "'\\''")}'`;
}

/**
 * The copyable CLI command that reproduces or advances this run (the prototype's Copy Repro CLI).
 *
 * Publish re-launches `kk-publish` with `retry: true` over the recorded work dir; a paused
 * generation run resumes its workflow with `continue`; any other generation run re-invokes its
 * workflow file; a bot fetch points at the batch sync runner.
 */
export function buildReproCliCommand(run: DeskRunSummary): string {
    if (run.category === 'publish') {
        const vars = JSON.stringify({
            ...(run.workDir === undefined ? {} : { work_dir: run.workDir }),
            retry: 'true',
        });
        return `spur workflow run plugins/kk/workflows/kk-publish.yaml --vars ${shellQuote(vars)}`;
    }
    if (run.category === 'fetch') return 'kk desk insights sync --all';
    if (run.status === 'paused') return `spur workflow continue ${shellQuote(run.runId)} --yes --no-logo`;
    const vars = JSON.stringify({
        ...(run.workDir === undefined ? {} : { work_dir: run.workDir }),
        ...(run.itemId === undefined ? {} : { item_id: run.itemId }),
    });
    return `spur workflow run plugins/kk/workflows/${run.workflow}.yaml --vars ${shellQuote(vars)}`;
}

/** True only when the server's retry verdict says this run is safe to retry (G87 R3). */
export function canRetryRun(detail: Pick<DeskRunDetail, 'retry'> | null | undefined): boolean {
    return detail?.retry.safe === true;
}

/**
 * True only for a paused generation run: its HITL gate can be answered from the Inspector through
 * `POST /api/desk/runs/:runId/continue`. Publish and fetch runs never resume this way.
 */
export function canResumeRun(detail: Pick<DeskRunDetail, 'run'> | null | undefined): boolean {
    return detail?.run.status === 'paused' && detail.run.category === 'generation';
}

/** One retry button the recovery row renders; `target` is omitted for the whole-fetch retry. */
export interface RetryAction {
    target: string | undefined;
    label: string;
}

/**
 * The retry buttons a run may show, in order. A safe publish run offers one button per
 * `status: 'failed' && effect: 'none'` receipt; a safe fetch run offers one collection re-run.
 */
export function retryActions(detail: Pick<DeskRunDetail, 'retry'>): RetryAction[] {
    if (!detail.retry.safe) return [];
    if (detail.retry.category === 'fetch') return [{ target: undefined, label: 'Retry bot fetch' }];
    return detail.retry.targets.map((target) => ({
        target: target.target,
        label: `Retry ${target.target} (effect: none)`,
    }));
}

/** Title of one run: its workflow, plus the item title when the run belongs to an item. */
export function runTitle(run: DeskRunSummary): string {
    return run.itemTitle === undefined || run.itemTitle === '' ? run.workflow : `${run.workflow} · ${run.itemTitle}`;
}

/** Status label, naming the failing step when one was identified. */
export function runStatusLabel(run: DeskRunSummary): string {
    return run.failedStep === undefined
        ? RUN_STATUS_LABELS[run.status]
        : `${RUN_STATUS_LABELS[run.status]} @ ${run.failedStep}`;
}

/** Syntax token category emitted by `tokenizeJson`. */
export type JsonTokenKind = 'key' | 'string' | 'number' | 'boolean' | 'null' | 'punct' | 'plain';

/** One contiguous slice of formatted JSON text. */
export interface JsonToken {
    kind: JsonTokenKind;
    text: string;
    start: number;
}

const JSON_TOKEN_PATTERN =
    /("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false)\b|\b(null)\b|([{}[\],:])/g;

/**
 * Lossless zero-dependency JSON tokenizer for syntax highlighting inside the Inspector viewer.
 * Concatenating every returned token's `text` always reproduces the input byte for byte.
 */
export function tokenizeJson(text: string): JsonToken[] {
    if (text.length === 0) return [];
    const tokens: JsonToken[] = [];
    let cursor = 0;
    JSON_TOKEN_PATTERN.lastIndex = 0;
    let match = JSON_TOKEN_PATTERN.exec(text);
    while (match !== null) {
        if (match.index > cursor) {
            tokens.push({ kind: 'plain', text: text.slice(cursor, match.index), start: cursor });
        }
        if (match[1] !== undefined) {
            if (match[2] !== undefined) {
                tokens.push({ kind: 'key', text: match[1], start: match.index });
                const afterKey = match.index + match[1].length;
                if (match[2].length > 1) {
                    tokens.push({ kind: 'plain', text: match[2].slice(0, -1), start: afterKey });
                }
                tokens.push({ kind: 'punct', text: ':', start: afterKey + match[2].length - 1 });
            } else {
                tokens.push({ kind: 'string', text: match[1], start: match.index });
            }
        } else if (match[3] !== undefined) {
            tokens.push({ kind: 'number', text: match[3], start: match.index });
        } else if (match[4] !== undefined) {
            tokens.push({ kind: 'boolean', text: match[4], start: match.index });
        } else if (match[5] !== undefined) {
            tokens.push({ kind: 'null', text: match[5], start: match.index });
        } else {
            tokens.push({ kind: 'punct', text: match[6] ?? match[0], start: match.index });
        }
        cursor = match.index + match[0].length;
        match = JSON_TOKEN_PATTERN.exec(text);
    }
    if (cursor < text.length) {
        tokens.push({ kind: 'plain', text: text.slice(cursor), start: cursor });
    }
    return tokens;
}
