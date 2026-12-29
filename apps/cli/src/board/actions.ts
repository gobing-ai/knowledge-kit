import { basename, dirname } from 'node:path';
import type { ActionKind, Recipe } from '@gobing-ai/kk-board/contracts';
import { PublishWindowSchema } from '../publish-core';

/**
 * The action-argv resolver (G83, task 0439 — docs/design/daily-voice-ops-console.md §5–§6).
 *
 * One mapping serves both surfaces: the digest renders a recipe's argv, and the action plane
 * executes exactly the same argv. Params are validated here and nowhere else — a kind's key set is
 * closed, every value is checked against its own domain, and no free text is ever accepted.
 */

/** The day key every parameter binds to: the `kk-news-generate` work-dir basename. */
export const DAY_PATTERN = /^\d{8}$/;

/** A run id is one safe path segment. */
const RUN_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

/** A workflow node id, as the topology records it. */
const NODE_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** A publish channel id (`<plugin>.<operation>`), as a publish plan row records it. */
const CHANNEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

/** A content digest, as `kk news edit --base-sha` takes it. */
const SHA256_PATTERN = /^[0-9a-f]{64}$/;

/** An article run slug, as `kk article new --slug` accepts it, bounded to one path segment. */
export const SLUG_PATTERN = /^(?=.{1,96}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** A project-relative Markdown brief: safe segments only, no `..`, no absolute path. */
const BRIEF_PATTERN = /^(?:[A-Za-z0-9_][A-Za-z0-9._-]*\/)*[A-Za-z0-9_][A-Za-z0-9._-]*\.md$/;

/** The article drafts `article-edit` / `article-revert` may touch (G88, task 0564). */
export const ARTICLE_EDIT_ARTIFACTS = ['draft', 'draft-ja', 'draft-zh'] as const;

/** The workflow folder every article run lives under; a `workDir` outside it is refused. */
const ARTICLE_RUNS_DIR = 'kk-article-generate';

/** The steps `rerender-step` can re-render, each with its own verb. */
export const RERENDER_STEPS = ['voice', 'cards', 'render'] as const;

/** The drafts `edit-artifact` / `revert-artifact` may touch (G84, task 0444 — design §10). */
export const EDIT_ARTIFACTS = ['article', 'script'] as const;

/** One editable artifact id. */
export type EditableArtifactId = (typeof EDIT_ARTIFACTS)[number];

/** The edit body cap: checked by the plane before hashing and by the verb before writing. */
export const EDIT_BODY_CAP_BYTES = 256 * 1024;

/** The publish windows the matrix plans (the frozen `PublishWindowSchema` vocabulary). */
const PUBLISH_WINDOWS: readonly string[] = PublishWindowSchema.options;

/** The closed action-kind allowlist, in the order the console offers them. */
export const ACTION_KINDS: readonly ActionKind[] = [
    'publish-retry',
    'publish-window',
    'generate-from-node',
    'rerender-step',
    'cancel-run',
    'store-release',
    'edit-artifact',
    'revert-artifact',
    'news-publish-check',
    'article-new',
    'article-generate',
    'article-publish',
    'article-publish-retry',
    'article-publish-check',
    'article-edit',
    'article-revert',
];

/** The keys each kind accepts; anything else is refused rather than ignored. */
const ALLOWED_KEYS: Record<ActionKind, readonly string[]> = {
    'generate-from-node': ['node', 'runId'],
    'publish-retry': ['day', 'window', 'channels'],
    'publish-window': ['day', 'window', 'dummy'],
    'rerender-step': ['day', 'dayDir', 'step', 'engine'],
    'cancel-run': ['runId'],
    'store-release': ['runId'],
    'edit-artifact': ['day', 'artifact', 'baseSha'],
    'revert-artifact': ['day', 'artifact'],
    'news-publish-check': ['day', 'dayDir', 'window'],
    'article-new': ['slug', 'from'],
    'article-generate': ['slug'],
    'article-publish': ['slug', 'window', 'dummy'],
    'article-publish-retry': ['slug', 'window', 'channels'],
    'article-publish-check': ['slug', 'workDir', 'window'],
    'article-edit': ['slug', 'artifact', 'baseSha'],
    'article-revert': ['slug', 'artifact'],
};

/** A refused action parameter: the offending key, named, with nothing of its value echoed. */
export class ActionParamError extends Error {
    /** The parameter that failed validation. */
    readonly param: string;

    constructor(param: string, message: string) {
        super(message);
        this.name = 'ActionParamError';
        this.param = param;
    }
}

/** One resolved action: the argv, its optional dry-run preview and whether it can send live. */
export interface ResolvedAction {
    argv: string[];
    dryRunArgv?: string[];
    live: boolean;
    /**
     * True for the two edit kinds: their confirmation binds the request body as well as the argv
     * (G84), and their preview is a server-computed diff rather than a dry-run command.
     */
    bodyBound?: boolean;
    /** True only for `edit-artifact`: the new text arrives on the child's stdin. */
    stdinBody?: boolean;
}

function allow(kind: ActionKind, params: Record<string, string>): void {
    const allowed = ALLOWED_KEYS[kind];
    if (allowed === undefined) throw new ActionParamError('kind', `Unknown action kind '${kind}'.`);
    for (const key of Object.keys(params)) {
        if (!allowed.includes(key)) throw new ActionParamError(key, `'${key}' is not a parameter of '${kind}'.`);
    }
}

function required(params: Record<string, string>, key: string): string {
    const value = params[key];
    if (value === undefined || value === '') throw new ActionParamError(key, `'${key}' is required.`);
    return value;
}

function match(params: Record<string, string>, key: string, pattern: RegExp, expected: string): string {
    const value = required(params, key);
    if (!pattern.test(value)) throw new ActionParamError(key, `'${key}' must be ${expected}.`);
    return value;
}

function oneOf(params: Record<string, string>, key: string, values: readonly string[]): string {
    const value = required(params, key);
    if (!values.includes(value)) throw new ActionParamError(key, `'${key}' must be one of ${values.join(', ')}.`);
    return value;
}

/** A voice engine name or alias from the registry list the caller loaded; absent list refuses. */
function voiceEngineOf(params: Record<string, string>, key: string, engines?: readonly string[]): string {
    const value = required(params, key);
    if (engines === undefined || engines.length === 0) {
        throw new ActionParamError(key, `'${key}' needs the voice engine registry list.`);
    }
    if (!engines.includes(value)) throw new ActionParamError(key, `'${key}' must be one of ${engines.join(', ')}.`);
    return value;
}

/** An absolute directory named exactly for the run it belongs to (a day or an article slug). */
function runDir(params: Record<string, string>, key: string, name: string, parent?: string): string {
    const value = required(params, key);
    if (!value.startsWith('/') && !/^[A-Za-z]:[\\/]/.test(value)) {
        throw new ActionParamError(key, `'${key}' must be an absolute path.`);
    }
    if (basename(value) !== name) throw new ActionParamError(key, `'${key}' must end with the run it names.`);
    if (parent !== undefined && basename(dirname(value)) !== parent) {
        throw new ActionParamError(key, `'${key}' must live under ${parent}.`);
    }
    return value;
}

/** A day-bound directory: absolute, and named exactly for the day it belongs to. */
function dayDir(params: Record<string, string>, day: string): string {
    return runDir(params, 'dayDir', day);
}

/** The `dummy` flag: absent, 'true' or 'false' — anything else is refused. */
function dummyOf(params: Record<string, string>): boolean {
    if (params.dummy !== undefined && params.dummy !== 'true' && params.dummy !== 'false') {
        throw new ActionParamError('dummy', "'dummy' must be 'true' or 'false'.");
    }
    return params.dummy === 'true';
}

/** The channels of a retry, as the plan's `--channels` csv: safe tokens, bounded count. */
function channels(params: Record<string, string>): string[] {
    const raw = required(params, 'channels');
    const list = raw.split(',').map((entry) => entry.trim());
    if (list.length > 16) throw new ActionParamError('channels', 'At most 16 channels are accepted.');
    for (const channel of list) {
        if (!CHANNEL_PATTERN.test(channel)) throw new ActionParamError('channels', "'channels' must be channel ids.");
    }
    return list;
}

/**
 * Resolve one action kind's argv from validated params.
 *
 * Throws {@link ActionParamError} naming the offending key; nothing is spawned here, and a caller
 * that cannot satisfy the parameter domain must not emit the recipe. The voice engine list is
 * loaded by the caller and passed in — only a request carrying an `engine` parameter needs it; an
 * absent list refuses that value.
 */
export function resolveArgv(
    kind: ActionKind,
    params: Record<string, string>,
    voiceEngines?: readonly string[],
): ResolvedAction {
    allow(kind, params);
    switch (kind) {
        case 'generate-from-node': {
            const node = match(params, 'node', NODE_PATTERN, 'a workflow node id');
            const runId = match(params, 'runId', RUN_ID_PATTERN, 'a run id');
            return {
                argv: [
                    'spur',
                    'workflow',
                    'run',
                    'plugins/kk/workflows/kk-news-generate.yaml',
                    '--from',
                    node,
                    '--from-run',
                    runId,
                    '--async',
                    '--json',
                ],
                live: false,
            };
        }
        case 'publish-retry': {
            const day = match(params, 'day', DAY_PATTERN, 'a YYYYMMDD day');
            const window = oneOf(params, 'window', PUBLISH_WINDOWS);
            const retry = ['kk', 'news', 'publish', '--run-date', day, '--window', window, '--retry'];
            const list = params.channels === undefined ? [] : ['--channels', channels(params).join(',')];
            return { argv: [...retry, ...list], dryRunArgv: [...retry, ...list, '--dry-run'], live: true };
        }
        case 'publish-window': {
            const day = match(params, 'day', DAY_PATTERN, 'a YYYYMMDD day');
            const window = oneOf(params, 'window', PUBLISH_WINDOWS);
            const dummy = dummyOf(params);
            return {
                argv: ['kk', 'news', 'publish', '--run-date', day, '--window', window, ...(dummy ? ['--dummy'] : [])],
                live: !dummy,
            };
        }
        case 'rerender-step': {
            const day = match(params, 'day', DAY_PATTERN, 'a YYYYMMDD day');
            const dir = dayDir(params, day);
            const step = oneOf(params, 'step', RERENDER_STEPS);
            const engine =
                params.engine === undefined ? [] : ['--engine', voiceEngineOf(params, 'engine', voiceEngines)];
            if (engine.length > 0 && step !== 'voice') {
                throw new ActionParamError('engine', "'engine' applies to the voice step only.");
            }
            return { argv: ['kk', 'news', `generate-${step}`, '--work-dir', dir, ...engine], live: false };
        }
        case 'cancel-run': {
            const runId = match(params, 'runId', RUN_ID_PATTERN, 'a run id');
            return { argv: ['spur', 'workflow', 'cancel', runId, '--json'], live: false };
        }
        case 'store-release': {
            const runId = match(params, 'runId', RUN_ID_PATTERN, 'a run id');
            return { argv: ['kk', 'store', 'release', '--run', runId], live: false };
        }
        case 'edit-artifact': {
            const day = match(params, 'day', DAY_PATTERN, 'a YYYYMMDD day');
            const artifact = oneOf(params, 'artifact', EDIT_ARTIFACTS);
            const baseSha = match(params, 'baseSha', SHA256_PATTERN, 'a sha256 hex digest');
            // `--from-file -` binds the body to stdin: the plane writes it to the child and never
            // through argv, so the audited argv carries no draft text.
            return {
                argv: [
                    'kk',
                    'news',
                    'edit',
                    '--run-date',
                    day,
                    '--artifact',
                    artifact,
                    '--from-file',
                    '-',
                    '--base-sha',
                    baseSha,
                ],
                live: false,
                bodyBound: true,
                stdinBody: true,
            };
        }
        case 'revert-artifact': {
            const day = match(params, 'day', DAY_PATTERN, 'a YYYYMMDD day');
            const artifact = oneOf(params, 'artifact', EDIT_ARTIFACTS);
            return {
                argv: ['kk', 'news', 'edit', '--run-date', day, '--artifact', artifact, '--revert'],
                live: false,
                bodyBound: true,
            };
        }
        case 'news-publish-check': {
            const day = match(params, 'day', DAY_PATTERN, 'a YYYYMMDD day');
            const dir = dayDir(params, day);
            const window = oneOf(params, 'window', PUBLISH_WINDOWS);
            return { argv: ['kk', 'news', 'publish-check', '--work-dir', dir, '--window', window], live: false };
        }
        case 'article-new': {
            const slug = match(params, 'slug', SLUG_PATTERN, 'a lowercase slug');
            const from = match(params, 'from', BRIEF_PATTERN, 'a project-relative .md path');
            // `kk article new` is idempotent on an existing request.json, so no existence check here.
            return { argv: ['kk', 'article', 'new', '--slug', slug, '--from', from], live: false };
        }
        case 'article-generate': {
            const slug = match(params, 'slug', SLUG_PATTERN, 'a lowercase slug');
            const argv = ['kk', 'article', 'generate', '--slug', slug, '--auto'];
            return { argv, dryRunArgv: [...argv, '--dry-run'], live: false };
        }
        case 'article-publish': {
            const slug = match(params, 'slug', SLUG_PATTERN, 'a lowercase slug');
            const window = oneOf(params, 'window', PUBLISH_WINDOWS);
            const dummy = dummyOf(params);
            const argv = [
                'kk',
                'article',
                'publish',
                '--slug',
                slug,
                '--window',
                window,
                ...(dummy ? ['--dummy'] : []),
            ];
            return { argv, dryRunArgv: [...argv, '--dry-run'], live: !dummy };
        }
        case 'article-publish-retry': {
            const slug = match(params, 'slug', SLUG_PATTERN, 'a lowercase slug');
            const window = oneOf(params, 'window', PUBLISH_WINDOWS);
            const retry = ['kk', 'article', 'publish', '--slug', slug, '--window', window, '--retry'];
            const list = params.channels === undefined ? [] : ['--channels', channels(params).join(',')];
            return { argv: [...retry, ...list], dryRunArgv: [...retry, ...list, '--dry-run'], live: true };
        }
        case 'article-publish-check': {
            const slug = match(params, 'slug', SLUG_PATTERN, 'a lowercase slug');
            const dir = runDir(params, 'workDir', slug, ARTICLE_RUNS_DIR);
            const window = oneOf(params, 'window', PUBLISH_WINDOWS);
            return { argv: ['kk', 'article', 'publish-check', '--work-dir', dir, '--window', window], live: false };
        }
        case 'article-edit': {
            const slug = match(params, 'slug', SLUG_PATTERN, 'a lowercase slug');
            const artifact = oneOf(params, 'artifact', ARTICLE_EDIT_ARTIFACTS);
            const baseSha = match(params, 'baseSha', SHA256_PATTERN, 'a sha256 hex digest');
            return {
                argv: [
                    'kk',
                    'article',
                    'edit',
                    '--slug',
                    slug,
                    '--artifact',
                    artifact,
                    '--from-file',
                    '-',
                    '--base-sha',
                    baseSha,
                ],
                live: false,
                bodyBound: true,
                stdinBody: true,
            };
        }
        case 'article-revert': {
            const slug = match(params, 'slug', SLUG_PATTERN, 'a lowercase slug');
            const artifact = oneOf(params, 'artifact', ARTICLE_EDIT_ARTIFACTS);
            return {
                argv: ['kk', 'article', 'edit', '--slug', slug, '--artifact', artifact, '--revert'],
                live: false,
                bodyBound: true,
            };
        }
    }
}

/** The run-relative path of one article draft (`kk article edit` and the plane's preview share it). */
export function articleDraftRelative(artifact: string): string {
    const locale = artifact === 'draft-ja' ? '.ja' : artifact === 'draft-zh' ? '.zh' : '';
    return `3-draft-draft-article${locale}.md`;
}

/**
 * The day-relative path of one editable artifact — the single derivation both the verb and the
 * plane's diff preview use, so a preview can never describe a different file than the write.
 */
export function editArtifactRelative(day: string, artifact: string): string {
    return artifact === 'article'
        ? `22-article/${day}_06_article-write_body.md`
        : `24-script/${day}_08_script_voicescript.yaml`;
}

/**
 * Build one recipe, or null when the params cannot satisfy its kind.
 *
 * A recipe that cannot resolve is never emitted half-valid: an item without a recipe says so in its
 * message instead of offering a command that would be refused.
 */
export function recipeOf(kind: ActionKind, label: string, params: Record<string, string>): Recipe | null {
    let resolved: ResolvedAction;
    try {
        resolved = resolveArgv(kind, params);
    } catch (error) {
        if (error instanceof ActionParamError) return null;
        throw error;
    }
    return {
        kind,
        label,
        params,
        argv: resolved.argv,
        ...(resolved.dryRunArgv === undefined ? {} : { dryRunArgv: resolved.dryRunArgv }),
        live: resolved.live,
    };
}
