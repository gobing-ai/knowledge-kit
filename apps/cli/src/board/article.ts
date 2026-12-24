import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type {
    ArticleArtifact,
    ArticleArtifactDocument,
    ArticleJudge,
    ArticleRunDigest,
    ArticleRunSummary,
    ArticleStage,
    ArticleWindow,
    BoardDiagnostic,
    Recipe,
} from '@gobing-ai/kk-board/contracts';
import type { FileSystem } from '@gobing-ai/ts-runtime';
import { PublishWindowSchema } from '../publish-core';
import { progressPayload, statusSummary } from '../status-progress';
import { parseActionLog } from './action-plane';
import { ARTICLE_EDIT_ARTIFACTS, articleDraftRelative, recipeOf, SLUG_PATTERN } from './actions';
import { observeRelative } from './collect';
import { isPublicHttpUrl } from './daily-voice';
import { type DayContext, type DayNotFound, parseDurations, worksRootOf } from './day';
import { bundleEvidence, publishingEvidence } from './news';

/**
 * The IT Content run projection (G88, task 0563 — docs/design/kk-desk-interim-consoles.md §4).
 *
 * One content folder `<works>/kk-article-generate/<slug>/` is one run. Every read goes through
 * `observeRelative` (canonicalized, contained to the run folder, capped at `MAX_PREVIEW_BYTES`);
 * the artifact set is a fixed allowlist, so a client never names a path. A file the run did not
 * record, or recorded malformed, projects as absent/null with a diagnostic naming it — never
 * inferred.
 */

const WINDOWS: readonly string[] = PublishWindowSchema.options;
const RUNS_DIR = 'kk-article-generate';
const MAX_RUNS = 200;
const MAX_DIAGNOSTICS = 16;
const MAX_TEXT = 480;
/** A `5-report/` file name the allowlist admits (the id is `report.<name>`). */
const REPORT_NAME = /^[a-z0-9][a-z0-9._-]{0,95}$/;

/** The fixed artifacts of a run, in pipeline order; windows and reports are appended per run. */
const FIXED_ARTIFACTS: readonly { id: string; stage: ArticleStage; path: string }[] = [
    { id: 'request', stage: 'brief', path: 'request.json' },
    { id: 'brief', stage: 'brief', path: 'brief.md' },
    { id: 'docs', stage: 'brief', path: 'docs.json' },
    { id: 'outline', stage: 'outline', path: '2-outline/outline-approved.md' },
    ...ARTICLE_EDIT_ARTIFACTS.map((id) => ({ id, stage: 'draft' as const, path: articleDraftRelative(id) })),
    { id: 'verdict', stage: 'judge', path: '.itc-verdict.json' },
    { id: 'bundle', stage: 'publish', path: '4-publish/bundle.json' },
    ...WINDOWS.flatMap((window) =>
        (['plan', 'check', 'outcome'] as const).map((file) => ({
            id: `${file}.${window}`,
            stage: 'publish' as const,
            path: `4-publish/${file}.${window}.json`,
        })),
    ),
];

function asRecord(value: unknown): Record<string, unknown> | null {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : null;
}

function stringOrNull(value: unknown): string | null {
    return typeof value === 'string' && value !== '' ? value : null;
}

function bounded(value: unknown): string | null {
    const text = stringOrNull(value)?.trim().replace(/\s+/g, ' ') ?? null;
    return text !== null && text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text;
}

/** Parse a JSON object; `undefined` when the text is absent, `null` when it is not an object. */
function parseObject(text: string | undefined): Record<string, unknown> | null | undefined {
    if (text === undefined) return undefined;
    try {
        return asRecord(JSON.parse(text));
    } catch {
        return null;
    }
}

function runDirOf(ctx: DayContext, slug: string): string {
    return join(worksRootOf(ctx), RUNS_DIR, slug);
}

/** The artifact an id names, or null when the id is outside the allowlist. */
function artifactSpec(id: string): { id: string; stage: ArticleStage; path: string } | null {
    const fixed = FIXED_ARTIFACTS.find((spec) => spec.id === id);
    if (fixed !== undefined) return fixed;
    const name = id.startsWith('report.') ? id.slice('report.'.length) : null;
    return name !== null && REPORT_NAME.test(name) ? { id, stage: 'report', path: `5-report/${name}.md` } : null;
}

/** The run's `5-report/*.md` artifact ids, sorted; names outside the allowlist are skipped. */
async function reportIds(fs: FileSystem, dir: string): Promise<string[]> {
    try {
        return (await fs.readDir(join(dir, '5-report')))
            .filter((name) => name.endsWith('.md') && REPORT_NAME.test(name.slice(0, -3)))
            .map((name) => `report.${name.slice(0, -3)}`)
            .sort();
    } catch {
        return [];
    }
}

async function statOf(fs: FileSystem, path: string) {
    try {
        return await fs.stat(path);
    } catch {
        return null;
    }
}

async function exists(ctx: DayContext, slug: string): Promise<boolean> {
    return SLUG_PATTERN.test(slug) && (await statOf(ctx.fs, runDirOf(ctx, slug)))?.isDirectory() === true;
}

/**
 * The IT Content picker: every slug folder, newest first (folder mtime), at most {@link MAX_RUNS}.
 * Stray files (`ledger.md`) and names that are not lowercase slugs are skipped.
 */
export async function listArticleRuns(ctx: DayContext): Promise<ArticleRunSummary[]> {
    let names: string[];
    try {
        names = (await ctx.fs.readDir(join(worksRootOf(ctx), RUNS_DIR))).filter((name) => SLUG_PATTERN.test(name));
    } catch {
        return [];
    }
    const runs: (ArticleRunSummary & { mtime: number })[] = [];
    for (const slug of names) {
        const dir = runDirOf(ctx, slug);
        const stat = await statOf(ctx.fs, dir);
        if (stat?.isDirectory() !== true) continue;
        const request = parseObject((await observeRelative(ctx.fs, dir, 'request.json', 'json')).text);
        const receipt = parseObject((await observeRelative(ctx.fs, dir, 'schedule-receipt.json', 'json')).text);
        const progress = await progressPayload(ctx.fs, dir);
        const mtime = Number.isFinite(stat.mtimeMs) ? stat.mtimeMs : 0;
        runs.push({
            slug,
            title: stringOrNull(request?.title),
            updatedAt: mtime === 0 ? null : new Date(mtime).toISOString(),
            state: progress.state as ArticleRunSummary['state'],
            launchStatus: stringOrNull(receipt?.status),
            runId: stringOrNull(receipt?.runId),
            mtime,
        });
    }
    return runs
        .sort((left, right) => right.mtime - left.mtime || left.slug.localeCompare(right.slug))
        .slice(0, MAX_RUNS)
        .map(({ mtime: _mtime, ...run }) => run);
}

/** The routine recipes for a run, built here so a copied recipe and a clicked action are identical. */
function routineRecipes(slug: string, dir: string): Recipe[] {
    const recipes = [
        recipeOf('article-generate', 'generate (resume) the run', { slug }),
        ...WINDOWS.flatMap((window) => [
            recipeOf('article-publish-check', `check ${window}`, { slug, workDir: dir, window }),
            recipeOf('article-publish', `dummy-publish ${window}`, { slug, window, dummy: 'true' }),
            recipeOf('article-publish', `publish ${window}`, { slug, window }),
            recipeOf('article-publish-retry', `retry ${window}`, { slug, window }),
        ]),
    ];
    return recipes.filter((recipe): recipe is Recipe => recipe !== null);
}

/**
 * Project one run into the console digest; {@link DayNotFound} (with the folder it looked up) when
 * the slug is not a lowercase slug or the folder does not exist.
 */
export async function projectArticleRun(ctx: DayContext, slug: string): Promise<ArticleRunDigest | DayNotFound> {
    const dir = runDirOf(ctx, SLUG_PATTERN.test(slug) ? slug : '');
    if (!(await exists(ctx, slug))) return { notFound: true, lookedUp: dir };
    const { fs } = ctx;
    const diagnostics: BoardDiagnostic[] = [];
    const sources: Record<string, string> = {};
    const push = (diagnostic: BoardDiagnostic) => {
        if (diagnostics.length < MAX_DIAGNOSTICS) diagnostics.push(diagnostic);
    };
    const malformed = (path: string) =>
        push({ code: 'board.article.file-invalid', message: `${path} is malformed; it is reported as unavailable.` });
    const observations = new Map<string, Awaited<ReturnType<typeof observeRelative>>>();
    const read = async (relative: string, kind: 'text' | 'json') => {
        const observation = await observeRelative(fs, dir, relative, kind);
        observations.set(relative, observation);
        return observation;
    };
    /** Read a JSON object; a present-but-malformed file is diagnosed and reads as null. */
    const readObject = async (relative: string): Promise<Record<string, unknown> | null> => {
        const parsed = parseObject((await read(relative, 'json')).text);
        if (parsed === null) malformed(relative);
        if (parsed) sources[relative] = relative;
        return parsed ?? null;
    };

    const request = await readObject('request.json');
    const receipt = await readObject('schedule-receipt.json');
    const timeline = parseDurations((await read('step-timing.json', 'text')).text).durations;
    if (timeline.length > 0) sources.timeline = 'step-timing.json';

    const verdict = await readObject('.itc-verdict.json');
    const judge: ArticleJudge | null =
        verdict === null
            ? null
            : {
                  verdict: stringOrNull(verdict.verdict),
                  confidence: stringOrNull(verdict.confidence),
                  rubric: stringOrNull(verdict.rubric),
                  score: typeof verdict.score === 'number' ? verdict.score : null,
                  summary: bounded(verdict.summary),
              };

    const bundleObservation = await read('4-publish/bundle.json', 'json');
    const bundle = bundleEvidence(bundleObservation.text, bundleObservation.state === 'present');
    if (bundle.invalid) malformed('4-publish/bundle.json');
    const runDate = (await read('4-publish/run-date.txt', 'text')).text?.trim() ?? bundle.bundle?.runDate ?? '';
    const runId = stringOrNull(receipt?.runId);
    const publishing = await publishingEvidence({
        runId: bundle.bundle?.parentRunId ?? runId ?? slug,
        stamp: runDate,
        markerOwned: true,
        bundle: bundle.bundle,
        readWorkspaceFile: read,
        pushDiagnostic: push,
    });
    const windows: ArticleWindow[] = [];
    for (const group of publishing.windows) {
        const checkPath = `4-publish/check.${group.window}.json`;
        const check = await readObject(checkPath);
        let checks: ArticleWindow['checks'] = null;
        if (check !== null) {
            if (Array.isArray(check.plugins)) {
                checks = check.plugins.flatMap((row) => {
                    const record = asRecord(row);
                    const plugin = stringOrNull(record?.plugin);
                    return plugin === null ? [] : [{ plugin, ok: typeof record?.ok === 'boolean' ? record.ok : null }];
                });
            } else {
                malformed(checkPath);
            }
        }
        windows.push({
            window: group.window,
            recordedStatus: group.recordedStatus,
            provenance: group.provenance,
            // R5: a receipt URL renders as a link only when it is a credential-free http(s) URL.
            targets: group.targets.map((target) => ({
                ...target,
                url: target.url !== null && isPublicHttpUrl(target.url) ? target.url : null,
            })),
            checks,
        });
    }

    const reports = await reportIds(fs, dir);
    const artifacts: ArticleArtifact[] = [];
    for (const spec of [...FIXED_ARTIFACTS, ...reports.flatMap((id) => artifactSpec(id) ?? [])]) {
        const observation =
            observations.get(spec.path) ??
            (await observeRelative(fs, dir, spec.path, spec.path.endsWith('.json') ? 'json' : 'text'));
        artifacts.push({
            id: spec.id,
            stage: spec.stage,
            path: spec.path,
            state: observation.state,
            bytes: observation.bytes ?? null,
        });
    }

    return {
        schemaVersion: 1,
        slug,
        title: stringOrNull(request?.title),
        locale: stringOrNull(request?.locale),
        tags: Array.isArray(request?.tags) ? request.tags.filter((tag): tag is string => typeof tag === 'string') : [],
        runId,
        status: await statusSummary(fs, dir, 'itc'),
        timeline,
        artifacts,
        judge,
        windows,
        reports,
        actions: {
            enabled: ctx.actionsEnabled === true,
            lines: parseActionLog((await read('actions.jsonl', 'text')).text),
        },
        recipes: routineRecipes(slug, dir),
        sources,
        diagnostics,
    };
}

/**
 * One allowlisted artifact's bytes. Null when the id is outside the allowlist; {@link DayNotFound}
 * when the run does not exist. Drafts carry the sha and edit/revert recipes computed here.
 */
export async function articleArtifact(
    ctx: DayContext,
    slug: string,
    id: string,
): Promise<ArticleArtifactDocument | DayNotFound | null> {
    const spec = artifactSpec(id);
    if (spec === null) return null;
    const dir = runDirOf(ctx, SLUG_PATTERN.test(slug) ? slug : '');
    if (!(await exists(ctx, slug))) return { notFound: true, lookedUp: dir };
    const observation = await observeRelative(ctx.fs, dir, spec.path, spec.path.endsWith('.json') ? 'json' : 'text');
    const text = observation.state === 'present' ? (observation.text ?? null) : null;
    const sha256 = text === null ? null : createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');
    const draft = (ARTICLE_EDIT_ARTIFACTS as readonly string[]).includes(id);
    let backup: string | null = null;
    if (draft) {
        try {
            backup =
                (await ctx.fs.readDir(join(dir, 'edits')))
                    .filter((name) => name.endsWith(`-${id}.md`))
                    .sort()
                    .at(-1) ?? null;
        } catch {
            backup = null;
        }
    }
    return {
        schemaVersion: 1,
        slug,
        id,
        path: spec.path,
        state: observation.state,
        bytes: observation.bytes ?? null,
        text,
        sha256,
        recipe:
            draft && sha256 !== null
                ? recipeOf('article-edit', `edit the ${id}`, { slug, artifact: id, baseSha: sha256 })
                : null,
        revertRecipe:
            draft && backup !== null ? recipeOf('article-revert', `revert the ${id}`, { slug, artifact: id }) : null,
        backup,
        editable: ctx.actionsEnabled === true,
    };
}
