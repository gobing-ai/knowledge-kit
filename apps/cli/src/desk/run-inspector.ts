import { extname, join, relative, resolve, sep } from 'node:path';
import type { DeskStore } from '@gobing-ai/kk-store';
import { type FileSystem, walkDir } from '@gobing-ai/ts-runtime';
import { type Receipt, ReceiptSchema } from '../publish-core';

/**
 * The Run Trace & Intermediate Artifact Inspector backend (G87 R8 / task 0557).
 *
 * One read model over the three run families the Media Desk produces — Generation, Publish and Bot
 * Fetch — and one bounded reader for their intermediate files. Every artifact read is jailed twice:
 * the run's `workDir` must sit under an allowlisted root family, and the resolved file must stay
 * inside that `workDir` after symlinks are followed. Nothing here spawns a process or sends a
 * request; the retry seams are injected by the Board route.
 */

/** Records bounded reads to the first 256 KiB so a huge log cannot wedge a tab (R2). */
export const MAX_ARTIFACT_BYTES = 262_144;

/** Extensions the inspector will read. Config/database/binary artifacts are refused (R2). */
export const ALLOWED_ARTIFACT_EXTENSIONS: ReadonlySet<string> = new Set([
    '.json',
    '.md',
    '.yaml',
    '.yml',
    '.txt',
    '.log',
    '.vtt',
]);

/** `<worksDir>/<workflow>/<run>` families a generation run's `workDir` may live under. */
export const DESK_WORKFLOW_DIRS = [
    'kk-music',
    'kk-solo-podcast',
    'kk-video-generate',
    'kk-article-generate',
    'kk-news-generate',
] as const;

/** Workflows whose Spur state files belong to the Run Inspector index. */
const DESK_WORKFLOW_NAMES: ReadonlySet<string> = new Set<string>([...DESK_WORKFLOW_DIRS, 'kk-publish']);

/** Board-side ceiling for `GET /api/desk/runs` (bounds the response). */
export const DESK_RUN_LIMIT_DEFAULT = 50;
/** Largest `limit` the runs route accepts. */
export const DESK_RUN_LIMIT_MAX = 100;

/** Most files one artifact walk will list. */
const MAX_LISTED_ARTIFACTS = 200;

/** Run families the inspector indexes. */
export type DeskRunCategory = 'generation' | 'publish' | 'fetch';

/** Run-level status shown on the history row. */
export type DeskRunStatus = 'running' | 'paused' | 'failed' | 'succeeded';

/** One step's status in the node execution waterfall. */
export type DeskStepStatus = 'succeeded' | 'failed' | 'paused' | 'skipped' | 'running';

/** Classified artifact kind (drives the viewer tab). */
export type DeskArtifactKind = 'json' | 'markdown' | 'yaml' | 'log' | 'text';

/** One row of the Run History sidebar. */
export interface DeskRunSummary {
    runId: string;
    category: DeskRunCategory;
    workflow: string;
    status: DeskRunStatus;
    itemId?: string;
    itemTitle?: string;
    workDir?: string;
    failedStep?: string;
    startedAt?: string;
    finishedAt?: string;
    durationMs?: number;
    /** The platforms a bot-fetch run collected (from `run.json`), for per-collector attribution. */
    platforms?: string[];
}

/** One node execution waterfall row. */
export interface DeskRunStep {
    id: string;
    status: DeskStepStatus;
    durationMs?: number;
    startedAt?: string;
    finishedAt?: string;
    error?: string;
    artifacts: readonly string[];
}

/** One artifact listing row (`availability: 'missing'` is explicit, never synthesized). */
export interface DeskArtifactEntry {
    /** `workDir`-relative POSIX path. */
    path: string;
    kind: DeskArtifactKind;
    availability: 'available' | 'missing';
    sizeBytes?: number;
    stepId?: string;
}

/** One artifact body: the capped text plus parsed JSON only when the whole body was read. */
export interface DeskArtifactContent {
    path: string;
    availability: 'available' | 'missing';
    sizeBytes: number;
    truncated: boolean;
    content?: string;
    parsedJson?: unknown;
}

/** One deterministic diagnostic banner row. */
export interface DeskRunDiagnostic {
    code: string;
    severity: 'error' | 'warning' | 'info';
    message: string;
    stepId?: string;
}

/** One publish target that passed the `ReceiptSchema` retry gate. */
export interface DeskRetryTarget {
    target: string;
    receiptPath: string;
    plugin: string;
    profile: string;
    mode: 'draft' | 'live';
}

/** Retry verdict for a run: `safe` carries the targets; otherwise a code the route maps to HTTP. */
export type DeskRetrySafety =
    | { safe: true; category: DeskRunCategory; workDir: string; targets: DeskRetryTarget[] }
    | { safe: false; code: string; reason: string };

/** Full Run Inspector detail for one run. */
export interface DeskRunDetail {
    run: DeskRunSummary;
    workDir?: string;
    timeline: DeskRunStep[];
    artifacts: DeskArtifactEntry[];
    diagnostics: DeskRunDiagnostic[];
    retry: DeskRetrySafety;
}

/** Injectable dependencies: the fs seam, the desk store, and the two roots the jail anchors to. */
export interface RunInspectorDeps {
    fs: FileSystem;
    store: DeskStore;
    worksDir: string;
    projectPath: string;
    /** Realpath seam; defaults to `fs.realPath` when the fs exposes it. */
    realpath?: (path: string) => Promise<string>;
    /** Bounded prefix reader; defaults to a handle read so a >cap file is never fully loaded. */
    readPrefix?: (path: string, maxBytes: number) => Promise<Uint8Array>;
}

/** Query filters for `GET /api/desk/runs`. */
export interface DeskRunFilter {
    category?: DeskRunCategory;
    status?: DeskRunStatus;
    itemId?: string;
    limit?: number;
}

/** Input of the publish retry seam. */
export interface DeskRetryInput {
    runId: string;
    workDir: string;
    target: string;
    mode: 'draft' | 'live';
}

/** Input of the bot-fetch retry seam. */
export interface DeskFetchRetryInput {
    runId: string;
    workDir: string;
}

/** What a retry seam returns after dispatching. */
export interface DeskRetryDispatch {
    runId: string;
    status: string;
}

/** Injected publish-retry seam (defaults to the publish launcher). */
export type RetryPublish = (input: DeskRetryInput) => Promise<DeskRetryDispatch>;
/** Injected bot-fetch retry seam (defaults to the readback runner). */
export type RetryFetch = (input: DeskFetchRetryInput) => Promise<DeskRetryDispatch>;

/** A refusal the Board route maps straight to its HTTP status (`400`/`403`/`404`). */
export class DeskRunInspectorError extends Error {
    readonly code: string;
    readonly status: number;

    constructor(code: string, message: string, status: number) {
        super(message);
        this.name = 'DeskRunInspectorError';
        this.code = code;
        this.status = status;
    }
}

interface RunSeed {
    runId: string;
    category: DeskRunCategory;
    workflow: string;
    status: DeskRunStatus;
    itemId?: string;
    itemTitle?: string;
    workDir?: string;
    failedStep?: string;
    startedAt?: string;
    finishedAt?: string;
    durationMs?: number;
    platforms?: string[];
}

interface ReceiptEntry {
    key: string;
    path: string;
    receipt?: Receipt;
}

interface TimingRecord {
    step: string;
    startedAt?: string;
    endedAt?: string;
    exitCode?: number;
}

/** Canonical (symlink-free) absolute path, falling back to the lexical one when realpath throws. */
async function canonical(deps: RunInspectorDeps, path: string): Promise<string> {
    const absolute = resolve(path);
    try {
        if (deps.realpath !== undefined) return await deps.realpath(absolute);
        const seam = deps.fs.realPath;
        return seam === undefined ? absolute : resolve(seam(absolute));
    } catch {
        return absolute;
    }
}

/** Canonical allowlisted root families a run `workDir` must live under. */
async function allowlistedRoots(deps: RunInspectorDeps): Promise<string[]> {
    const raw = [
        join(deps.worksDir, 'kk-desk', 'articles'),
        join(deps.worksDir, 'kk-desk', 'readback-runs'),
        ...DESK_WORKFLOW_DIRS.map((name) => join(deps.worksDir, name)),
        join(deps.projectPath, '.spur', 'run'),
    ];
    return Promise.all(raw.map((root) => canonical(deps, root)));
}

/** Validate a run `workDir` against the allowlisted root families; refuses with 403 otherwise. */
async function resolveAllowedWorkDir(deps: RunInspectorDeps, workDir: string): Promise<string> {
    const real = await canonical(deps, workDir);
    const roots = await allowlistedRoots(deps);
    if (!roots.some((root) => real.startsWith(`${root}${sep}`))) {
        throw new DeskRunInspectorError(
            'desk.artifact.outside_root',
            `Run directory '${workDir}' is outside the allowlisted run roots`,
            403,
        );
    }
    return real;
}

/** Read one JSON object, treating a missing or malformed file as an empty object. */
async function readJsonObject(fs: FileSystem, path: string): Promise<Record<string, unknown>> {
    if (!(await fs.exists(path))) return {};
    try {
        return asObject(JSON.parse(await fs.readFile(path)));
    } catch {
        return {};
    }
}

function asObject(value: unknown): Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : {};
}

function parseJsonObject(raw: string | null): Record<string, unknown> {
    if (raw === null || raw.trim() === '') return {};
    try {
        return asObject(JSON.parse(raw));
    } catch {
        return {};
    }
}

const STATUS_ALIASES: Record<string, DeskRunStatus> = {
    done: 'succeeded',
    succeeded: 'succeeded',
    completed: 'succeeded',
    finalized: 'succeeded',
    failed: 'failed',
    error: 'failed',
    paused: 'paused',
    running: 'running',
    queued: 'running',
    pending: 'running',
    in_progress: 'running',
};

/** Map a stored production, Spur or `run.json` status onto the inspector's four states. */
function statusOf(raw: unknown, fallback: DeskRunStatus = 'running'): DeskRunStatus {
    return typeof raw === 'string' ? (STATUS_ALIASES[raw.toLowerCase()] ?? fallback) : fallback;
}

function categoryOfWorkflow(workflow: string): DeskRunCategory {
    if (workflow === 'kk-publish') return 'publish';
    if (workflow === 'kk-bot-readback') return 'fetch';
    return 'generation';
}

function durationBetween(startedAt: string | undefined, finishedAt: string | undefined): number | undefined {
    if (startedAt === undefined || finishedAt === undefined) return undefined;
    const start = Date.parse(startedAt);
    const end = Date.parse(finishedAt);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return undefined;
    return end - start;
}

/**
 * Index every run the inspector knows about: desk production rows, Bot Fetch directories and the
 * matching Spur run states. Returns a map keyed by `runId` (later sources only enrich earlier ones).
 */
async function indexRuns(deps: RunInspectorDeps): Promise<Map<string, RunSeed>> {
    const seeds = new Map<string, RunSeed>();
    for (const item of await deps.store.listItems()) {
        const slug = item.slug === '' ? item.id : item.slug;
        const articleDir = join(deps.worksDir, 'kk-desk', 'articles', slug);
        const hasArticleDir = await deps.fs.exists(articleDir);
        for (const production of await deps.store.listProductions(item.id)) {
            if (production.workflowRunId === null) continue;
            const recorded = parseJsonObject(production.outputJson);
            const recordedWorkDir = typeof recorded.workDir === 'string' ? recorded.workDir : undefined;
            const workDir = recordedWorkDir ?? (hasArticleDir ? articleDir : undefined);
            const publish = production.kind === 'publish';
            const status = statusOf(production.status);
            const done = status === 'succeeded';
            seeds.set(production.workflowRunId, {
                runId: production.workflowRunId,
                category: publish ? 'publish' : 'generation',
                workflow: publish ? 'kk-publish' : `kk-desk-${production.kind}`,
                status,
                itemId: production.itemId,
                itemTitle: item.title,
                ...(workDir === undefined ? {} : { workDir }),
                startedAt: new Date(production.createdAt).toISOString(),
                ...(done ? { finishedAt: new Date(production.updatedAt).toISOString() } : {}),
            });
        }
    }

    const readbackDir = join(deps.worksDir, 'kk-desk', 'readback-runs');
    if (await deps.fs.exists(readbackDir)) {
        for (const entry of await deps.fs.readDir(readbackDir)) {
            const dir = join(readbackDir, entry);
            const stat = await deps.fs.stat(dir);
            if (stat === null || !stat.isDirectory()) continue;
            const raw = await readJsonObject(deps.fs, join(dir, 'run.json'));
            const runId = typeof raw.runId === 'string' && raw.runId !== '' ? raw.runId : entry;
            if (seeds.has(runId)) continue;
            seeds.set(runId, {
                runId,
                category: 'fetch',
                workflow: typeof raw.workflow === 'string' ? raw.workflow : 'kk-bot-readback',
                status: statusOf(raw.status),
                workDir: dir,
                ...(typeof raw.itemId === 'string' ? { itemId: raw.itemId } : {}),
                ...(typeof raw.itemTitle === 'string' ? { itemTitle: raw.itemTitle } : {}),
                ...(typeof raw.failedStep === 'string' ? { failedStep: raw.failedStep } : {}),
                ...(Array.isArray(raw.platforms)
                    ? { platforms: raw.platforms.filter((value): value is string => typeof value === 'string') }
                    : {}),
                ...(typeof raw.startedAt === 'string' ? { startedAt: raw.startedAt } : {}),
                ...(typeof raw.finishedAt === 'string' ? { finishedAt: raw.finishedAt } : {}),
                ...(typeof raw.durationMs === 'number' ? { durationMs: raw.durationMs } : {}),
            });
        }
    }

    const stateDir = join(deps.projectPath, '.spur', 'memory', 'runs');
    if (await deps.fs.exists(stateDir)) {
        for (const name of (await deps.fs.readDir(stateDir)).filter((file) => file.endsWith('.state.json'))) {
            const state = await readJsonObject(deps.fs, join(stateDir, name));
            const runId = typeof state.runId === 'string' ? state.runId : name.slice(0, -'.state.json'.length);
            const workflow = typeof state.workflowName === 'string' ? state.workflowName : 'spur';
            const existing = seeds.get(runId);
            if (existing === undefined && !DESK_WORKFLOW_NAMES.has(workflow)) continue;
            const status = existing === undefined ? statusOf(state.status) : statusOf(state.status, existing.status);
            const startedAt =
                existing?.startedAt ?? (typeof state.startedAt === 'string' ? state.startedAt : undefined);
            const finishedRaw = state.finalizedAt ?? state.updatedAt;
            const finishedAt =
                existing?.finishedAt ??
                (typeof finishedRaw === 'string' && (status === 'succeeded' || status === 'failed')
                    ? finishedRaw
                    : undefined);
            seeds.set(runId, {
                runId,
                category: existing?.category ?? categoryOfWorkflow(workflow),
                workflow: existing?.workflow ?? workflow,
                status,
                ...(existing?.itemId === undefined ? {} : { itemId: existing.itemId }),
                ...(existing?.itemTitle === undefined ? {} : { itemTitle: existing.itemTitle }),
                ...(existing?.workDir === undefined ? {} : { workDir: existing.workDir }),
                ...(existing?.failedStep === undefined ? {} : { failedStep: existing.failedStep }),
                ...(existing?.platforms === undefined ? {} : { platforms: existing.platforms }),
                ...(startedAt === undefined ? {} : { startedAt }),
                ...(finishedAt === undefined ? {} : { finishedAt }),
                ...(existing?.durationMs === undefined ? {} : { durationMs: existing.durationMs }),
            });
        }
    }

    // A Spur run's own directory is the only workDir it leaves behind; fill it when nothing recorded one.
    for (const seed of seeds.values()) {
        if (seed.workDir !== undefined) continue;
        const runDir = join(deps.projectPath, '.spur', 'run', seed.runId);
        if (await deps.fs.exists(runDir)) seed.workDir = runDir;
    }
    return seeds;
}

function summarize(seed: RunSeed, overrides: { status?: DeskRunStatus; failedStep?: string } = {}): DeskRunSummary {
    const status = overrides.status ?? seed.status;
    const failedStep = overrides.failedStep ?? seed.failedStep;
    const durationMs = seed.durationMs ?? durationBetween(seed.startedAt, seed.finishedAt);
    return {
        runId: seed.runId,
        category: seed.category,
        workflow: seed.workflow,
        status,
        ...(seed.itemId === undefined ? {} : { itemId: seed.itemId }),
        ...(seed.itemTitle === undefined ? {} : { itemTitle: seed.itemTitle }),
        ...(seed.workDir === undefined ? {} : { workDir: seed.workDir }),
        ...(failedStep === undefined ? {} : { failedStep }),
        ...(seed.platforms === undefined ? {} : { platforms: seed.platforms }),
        ...(seed.startedAt === undefined ? {} : { startedAt: seed.startedAt }),
        ...(seed.finishedAt === undefined ? {} : { finishedAt: seed.finishedAt }),
        ...(durationMs === undefined ? {} : { durationMs }),
    };
}

/**
 * List indexed runs newest first, applying the `category`, `status`, `itemId` and `limit` filters.
 *
 * A missing `readback-runs/` tree yields zero fetch runs rather than throwing: Bot Fetch runs only
 * exist once something wrote them.
 */
export async function listDeskRuns(deps: RunInspectorDeps, filter: DeskRunFilter = {}): Promise<DeskRunSummary[]> {
    const seeds = await indexRuns(deps);
    const limit = Math.min(Math.max(filter.limit ?? DESK_RUN_LIMIT_DEFAULT, 1), DESK_RUN_LIMIT_MAX);
    return [...seeds.values()]
        .filter((seed) => filter.category === undefined || seed.category === filter.category)
        .filter((seed) => filter.status === undefined || seed.status === filter.status)
        .filter((seed) => filter.itemId === undefined || seed.itemId === filter.itemId)
        .map((seed) => summarize(seed))
        .sort((a, b) => (b.startedAt ?? '').localeCompare(a.startedAt ?? '') || a.runId.localeCompare(b.runId))
        .slice(0, limit);
}

/** The run's stage stream (`step-timing.json`, one JSON object per line); malformed lines are skipped. */
async function readStepTiming(fs: FileSystem, workDir: string): Promise<TimingRecord[]> {
    const path = join(workDir, 'step-timing.json');
    if (!(await fs.exists(path))) return [];
    let text: string;
    try {
        text = await fs.readFile(path);
    } catch {
        return [];
    }
    const records: TimingRecord[] = [];
    for (const line of text.split('\n')) {
        const trimmed = line.trim();
        if (trimmed === '') continue;
        let parsed: unknown;
        try {
            parsed = JSON.parse(trimmed);
        } catch {
            continue;
        }
        const record = asObject(parsed);
        if (typeof record.step !== 'string' || record.step === '') continue;
        records.push({
            step: record.step,
            ...(typeof record.startedAt === 'string' ? { startedAt: record.startedAt } : {}),
            ...(typeof record.endedAt === 'string' ? { endedAt: record.endedAt } : {}),
            ...(typeof record.exitCode === 'number' ? { exitCode: record.exitCode } : {}),
        });
    }
    return records;
}

/** Every `4-publish/receipts/*.json`, each validated against the authoritative `ReceiptSchema`. */
async function readReceipts(fs: FileSystem, workDir: string): Promise<ReceiptEntry[]> {
    const dir = join(workDir, '4-publish', 'receipts');
    if (!(await fs.exists(dir))) return [];
    const names = (await fs.readDir(dir)).filter((name) => name.toLowerCase().endsWith('.json')).sort();
    const entries: ReceiptEntry[] = [];
    for (const name of names) {
        const parsed = ReceiptSchema.safeParse(await readJsonObject(fs, join(dir, name)));
        entries.push({
            key: name.slice(0, -'.json'.length),
            path: `4-publish/receipts/${name}`,
            ...(parsed.success ? { receipt: parsed.data } : {}),
        });
    }
    return entries;
}

function artifactKind(ext: string): DeskArtifactKind {
    if (ext === '.json') return 'json';
    if (ext === '.md') return 'markdown';
    if (ext === '.yaml' || ext === '.yml') return 'yaml';
    if (ext === '.log') return 'log';
    return 'text';
}

/** Which waterfall step owns a `workDir`-relative artifact path. */
function stepIdFor(relPath: string): string | undefined {
    const receipt = /^4-publish\/receipts\/(.+)\.json$/.exec(relPath);
    if (receipt !== null) return `publish:${receipt[1] ?? ''}`;
    if (relPath.startsWith('4-publish/')) return 'publish';
    return undefined;
}

/** List the run's readable artifacts, jail-checking each, plus the expected-but-missing rows. */
async function collectArtifacts(
    deps: RunInspectorDeps,
    workDir: string,
    category: DeskRunCategory,
): Promise<DeskArtifactEntry[]> {
    const entries: DeskArtifactEntry[] = [];
    const seen = new Set<string>();
    if (await deps.fs.exists(workDir)) {
        for (const file of await walkDir(workDir, deps.fs)) {
            if (entries.length >= MAX_LISTED_ARTIFACTS) break;
            const rel = relative(workDir, file).split(sep).join('/');
            const ext = extname(rel).toLowerCase();
            if (!ALLOWED_ARTIFACT_EXTENSIONS.has(ext)) continue;
            const real = await canonical(deps, file);
            if (!real.startsWith(`${workDir}${sep}`)) continue;
            const stat = await deps.fs.stat(file);
            const stepId = stepIdFor(rel);
            entries.push({
                path: rel,
                kind: artifactKind(ext),
                availability: 'available',
                ...(stat === null ? {} : { sizeBytes: stat.size }),
                ...(stepId === undefined ? {} : { stepId }),
            });
            seen.add(rel);
        }
    }
    for (const rel of expectedArtifacts(category)) {
        if (seen.has(rel)) continue;
        const stepId = stepIdFor(rel);
        entries.push({
            path: rel,
            kind: artifactKind(extname(rel).toLowerCase()),
            availability: 'missing',
            ...(stepId === undefined ? {} : { stepId }),
        });
        seen.add(rel);
    }
    return entries.sort((a, b) => a.path.localeCompare(b.path));
}

/** The artifacts a run of this category should have written. */
function expectedArtifacts(category: DeskRunCategory): string[] {
    const expected = ['step-timing.json'];
    if (category === 'publish') expected.push('4-publish/bundle.json');
    if (category === 'fetch') expected.push('run.json');
    return expected;
}

/** Build the ordered waterfall plus the diagnostics that explain a failure. */
function buildTimeline(
    seed: RunSeed,
    timing: readonly TimingRecord[],
    receipts: readonly ReceiptEntry[],
    artifacts: readonly DeskArtifactEntry[],
): { timeline: DeskRunStep[]; failedStep?: string; failedTiming: string[] } {
    const steps = new Map<string, DeskRunStep>();
    const failedTiming: string[] = [];
    for (const record of timing) {
        const exitCode = record.exitCode !== undefined && record.exitCode !== 0 ? record.exitCode : undefined;
        const status: DeskStepStatus =
            exitCode !== undefined ? 'failed' : record.endedAt === undefined ? 'running' : 'succeeded';
        if (exitCode !== undefined) failedTiming.push(record.step);
        const durationMs = durationBetween(record.startedAt, record.endedAt);
        steps.set(record.step, {
            id: record.step,
            status,
            artifacts: [],
            ...(durationMs === undefined ? {} : { durationMs }),
            ...(record.startedAt === undefined ? {} : { startedAt: record.startedAt }),
            ...(record.endedAt === undefined ? {} : { finishedAt: record.endedAt }),
            ...(exitCode === undefined ? {} : { error: `exit code ${exitCode}` }),
        });
    }
    for (const entry of receipts) {
        const id = `publish:${entry.key}`;
        const receipt = entry.receipt;
        if (receipt === undefined) {
            steps.set(id, { id, status: 'failed', error: 'receipt is not schema-valid', artifacts: [] });
            continue;
        }
        steps.set(id, {
            id,
            status: receipt.status === 'succeeded' ? 'succeeded' : 'failed',
            artifacts: [],
            ...(receipt.durationMs === undefined ? {} : { durationMs: receipt.durationMs }),
            ...(receipt.startedAt === undefined ? {} : { startedAt: receipt.startedAt }),
            ...(receipt.finishedAt === undefined ? {} : { finishedAt: receipt.finishedAt }),
            ...(receipt.error === undefined ? {} : { error: receipt.error }),
        });
    }
    const publishArtifacts = artifacts.filter(
        (artifact) => artifact.stepId === 'publish' && artifact.availability === 'available',
    );
    if (publishArtifacts.length > 0 && !steps.has('publish')) {
        const failed = [...steps.values()].some((step) => step.status === 'failed');
        steps.set('publish', { id: 'publish', status: failed ? 'failed' : 'succeeded', artifacts: [] });
    }
    const failedStep = seed.failedStep ?? [...steps.values()].find((step) => step.status === 'failed')?.id ?? undefined;
    const marked = failedStep === undefined ? undefined : steps.get(failedStep);
    if (marked !== undefined) marked.status = 'failed';
    const timeline = [...steps.values()].map((step) => ({
        ...step,
        artifacts: artifacts.filter((artifact) => artifact.stepId === step.id).map((artifact) => artifact.path),
    }));
    return { timeline, ...(failedStep === undefined ? {} : { failedStep }), failedTiming };
}

function collectDiagnostics(
    seed: RunSeed,
    artifacts: readonly DeskArtifactEntry[],
    receipts: readonly ReceiptEntry[],
    timing: readonly TimingRecord[],
    runJson: Record<string, unknown>,
): DeskRunDiagnostic[] {
    const diagnostics: DeskRunDiagnostic[] = [];
    for (const artifact of artifacts) {
        if (artifact.availability !== 'missing') continue;
        diagnostics.push({
            code: 'desk.run.artifact_missing',
            severity: 'warning',
            message: `Expected artifact '${artifact.path}' is missing`,
            ...(artifact.stepId === undefined ? {} : { stepId: artifact.stepId }),
        });
    }
    for (const record of timing) {
        if (record.exitCode === undefined || record.exitCode === 0) continue;
        diagnostics.push({
            code: 'desk.step.failed',
            severity: 'error',
            message: `Step '${record.step}' exited with code ${record.exitCode}`,
            stepId: record.step,
        });
    }
    for (const entry of receipts) {
        const stepId = `publish:${entry.key}`;
        const receipt = entry.receipt;
        if (receipt === undefined) {
            diagnostics.push({
                code: 'desk.publish.receipt_invalid',
                severity: 'error',
                message: `Receipt '${entry.path}' is not schema-valid`,
                stepId,
            });
            continue;
        }
        if (receipt.status === 'succeeded') continue;
        if (receipt.status === 'failed' && receipt.effect === 'none') {
            diagnostics.push({
                code: 'desk.retry.available',
                severity: 'info',
                message: `Publish target '${entry.key}' failed with effect none — safe to retry`,
                stepId,
            });
        } else {
            diagnostics.push({
                code: 'desk.retry.unsafe',
                severity: 'error',
                message: `Publish target '${entry.key}' is status=${receipt.status} effect=${receipt.effect} — verify manually before retrying`,
                stepId,
            });
        }
    }
    if (typeof runJson.error === 'string' && runJson.error !== '') {
        const profileIssue = /profile|login|expired/i.test(runJson.error);
        diagnostics.push({
            code: profileIssue ? 'desk.fetch.bot_profile' : 'desk.fetch.failed',
            severity: 'error',
            message: profileIssue ? 'Bot profile may be expired — run `kk bot login`' : runJson.error,
        });
    }
    const hasBrief = artifacts.some(
        (artifact) => artifact.path === 'brief.yaml' && artifact.availability === 'available',
    );
    if (seed.workflow === 'kk-video-generate' && !hasBrief) {
        diagnostics.push({
            code: 'desk.run.brief_missing',
            severity: 'error',
            message: 'kk-video-generate run has no brief.yaml',
        });
    }
    return diagnostics;
}

function toRetryTarget(entry: ReceiptEntry, receipt: Receipt): DeskRetryTarget {
    return {
        target: entry.key,
        receiptPath: entry.path,
        plugin: receipt.plugin,
        profile: receipt.profile,
        mode: receipt.mode,
    };
}

function isRetryable(entry: ReceiptEntry): boolean {
    return entry.receipt !== undefined && entry.receipt.status === 'failed' && entry.receipt.effect === 'none';
}

async function classifySeed(deps: RunInspectorDeps, seed: RunSeed, target?: string): Promise<DeskRetrySafety> {
    if (seed.category === 'generation') {
        return {
            safe: false,
            code: 'desk.retry.use_resume',
            reason: `Run '${seed.runId}' is a generation run — resume it from Studio or POST /api/desk/runs/${seed.runId}/continue`,
        };
    }
    if (seed.workDir === undefined) {
        return { safe: false, code: 'desk.retry.unsafe', reason: `Run '${seed.runId}' has no recorded work directory` };
    }
    let workDir: string;
    try {
        workDir = await resolveAllowedWorkDir(deps, seed.workDir);
    } catch (error) {
        const failure = error as DeskRunInspectorError;
        return { safe: false, code: failure.code, reason: failure.message };
    }
    if (seed.category === 'fetch') return { safe: true, category: 'fetch', workDir, targets: [] };
    const receipts = await readReceipts(deps.fs, workDir);
    let chosen: ReceiptEntry[];
    if (target === undefined) {
        chosen = receipts.filter(isRetryable);
        if (chosen.length === 0) {
            return {
                safe: false,
                code: 'desk.retry.unsafe',
                reason: 'No publish receipt has status failed with effect none',
            };
        }
    } else {
        const match = receipts.find((entry) => entry.key === target || entry.receipt?.target === target);
        if (match === undefined) {
            return { safe: false, code: 'desk.retry.unsafe', reason: `No publish receipt matches target '${target}'` };
        }
        if (!isRetryable(match)) {
            const detail =
                match.receipt === undefined
                    ? 'receipt is not schema-valid'
                    : `status=${match.receipt.status} effect=${match.receipt.effect}`;
            return {
                safe: false,
                code: 'desk.retry.unsafe',
                reason: `Publish target '${target}' is not retryable (${detail}) — only status failed with effect none is retryable`,
            };
        }
        chosen = [match];
    }
    const targets = chosen.flatMap((entry) =>
        entry.receipt === undefined ? [] : [toRetryTarget(entry, entry.receipt)],
    );
    return { safe: true, category: 'publish', workDir, targets };
}

/**
 * Classify whether a run may be retried (`POST /api/desk/runs/:runId/retry`).
 *
 * Publish runs are safe ONLY for receipts whose `ReceiptSchema` fields are `status: 'failed'` and
 * `effect: 'none'`; an `effect: 'unknown'` or `'confirmed'` target is never retried. Fetch runs are
 * always safe (read-only collection). Generation runs are refused — they resume, not retry.
 */
export async function classifyRetrySafety(
    deps: RunInspectorDeps,
    runId: string,
    target?: string,
): Promise<DeskRetrySafety> {
    const seeds = await indexRuns(deps);
    const seed = seeds.get(runId);
    if (seed === undefined) return { safe: false, code: 'desk.run.unknown', reason: `No recorded run '${runId}'` };
    return classifySeed(deps, seed, target);
}

/**
 * Inspect one run: its waterfall timeline (`step-timing.json` + `4-publish/receipts/*.json` + Spur state),
 * its artifact listing with explicit availability, and its deterministic diagnostics.
 */
export async function inspectDeskRun(deps: RunInspectorDeps, runId: string): Promise<DeskRunDetail> {
    const seeds = await indexRuns(deps);
    const seed = seeds.get(runId);
    if (seed === undefined) throw new DeskRunInspectorError('desk.run.unknown', `No recorded run '${runId}'`, 404);
    const workDir = seed.workDir === undefined ? undefined : await resolveAllowedWorkDir(deps, seed.workDir);
    const timing = workDir === undefined ? [] : await readStepTiming(deps.fs, workDir);
    const receipts = workDir === undefined ? [] : await readReceipts(deps.fs, workDir);
    const runJson = workDir === undefined ? {} : await readJsonObject(deps.fs, join(workDir, 'run.json'));
    const artifacts = workDir === undefined ? [] : await collectArtifacts(deps, workDir, seed.category);
    const { timeline, failedStep } = buildTimeline(seed, timing, receipts, artifacts);
    const diagnostics = collectDiagnostics(seed, artifacts, receipts, timing, runJson);
    const derivedFailed = timeline.some((step) => step.status === 'failed');
    const status: DeskRunStatus =
        derivedFailed && (seed.status === 'running' || seed.status === 'succeeded') ? 'failed' : seed.status;
    const retry = await classifySeed(deps, seed);
    return {
        run: summarize(seed, { status, ...(failedStep === undefined ? {} : { failedStep }) }),
        ...(workDir === undefined ? {} : { workDir }),
        timeline,
        artifacts,
        diagnostics,
        retry,
    };
}

/**
 * Read one artifact of a run, `workDir`-relative, bounded and jailed (G87 R2).
 *
 * Order matters: 1) syntax of the relative path (400), 2) extension allowlist (403), 3) realpath
 * containment inside the run's allowlisted `workDir` (403), 4) missing on disk is an explicit
 * `availability: 'missing'`, 5) read at most {@link MAX_ARTIFACT_BYTES}, parsing JSON only when
 * the whole file fit.
 */
export async function readRunArtifact(
    deps: RunInspectorDeps,
    runId: string,
    relPath: string,
): Promise<DeskArtifactContent> {
    if (relPath === '' || relPath.includes('\u0000') || relPath.includes('\\') || relPath.startsWith('/')) {
        throw new DeskRunInspectorError('desk.artifact.invalid_path', 'Artifact path must be a relative path', 400);
    }
    if (relPath.split('/').some((segment) => segment === '' || segment === '.' || segment === '..')) {
        throw new DeskRunInspectorError(
            'desk.artifact.invalid_path',
            'Artifact path must not contain empty or parent segments',
            400,
        );
    }
    const ext = extname(relPath).toLowerCase();
    if (!ALLOWED_ARTIFACT_EXTENSIONS.has(ext)) {
        throw new DeskRunInspectorError(
            'desk.artifact.forbidden',
            `Artifact extension '${ext === '' ? '(none)' : ext}' is not readable`,
            403,
        );
    }
    const seeds = await indexRuns(deps);
    const seed = seeds.get(runId);
    if (seed === undefined) throw new DeskRunInspectorError('desk.run.unknown', `No recorded run '${runId}'`, 404);
    if (seed.workDir === undefined) {
        throw new DeskRunInspectorError('desk.artifact.outside_root', `Run '${runId}' has no run directory`, 403);
    }
    const workDir = await resolveAllowedWorkDir(deps, seed.workDir);
    const target = resolve(workDir, relPath);
    if (!target.startsWith(`${workDir}${sep}`)) {
        throw new DeskRunInspectorError('desk.artifact.outside_root', 'Artifact path escapes the run directory', 403);
    }
    const missing: DeskArtifactContent = { path: relPath, availability: 'missing', sizeBytes: 0, truncated: false };
    if (!(await deps.fs.exists(target))) return missing;
    const real = await canonical(deps, target);
    if (!real.startsWith(`${workDir}${sep}`)) {
        throw new DeskRunInspectorError(
            'desk.artifact.outside_root',
            'Artifact resolves outside the run directory',
            403,
        );
    }
    const stat = await deps.fs.stat(real);
    if (stat === null || !stat.isFile()) return missing;
    const sizeBytes = stat.size;
    const truncated = sizeBytes > MAX_ARTIFACT_BYTES;
    let content: string;
    if (truncated) {
        // WHY: the cap bounds the read too — fs.readFile would load a huge log in full before slicing.
        const bytes = await (deps.readPrefix ?? readPrefixFromDisk)(real, MAX_ARTIFACT_BYTES);
        content = new TextDecoder().decode(bytes.subarray(0, MAX_ARTIFACT_BYTES));
    } else {
        content = await deps.fs.readFile(real);
    }
    let parsedJson: unknown;
    if (!truncated && ext === '.json') {
        try {
            parsedJson = JSON.parse(content);
        } catch {
            parsedJson = undefined;
        }
    }
    return {
        path: relPath,
        availability: 'available',
        sizeBytes,
        truncated,
        content,
        ...(parsedJson === undefined ? {} : { parsedJson }),
    };
}

/** Read at most `maxBytes` from `path` through the Bun file API, never the whole file. */
async function readPrefixFromDisk(path: string, maxBytes: number): Promise<Uint8Array> {
    return new Uint8Array(await Bun.file(path).slice(0, maxBytes).arrayBuffer());
}
