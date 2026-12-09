import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { configStringAt, resolveKkConfigPath } from '../invoke';
import { resolveAbsoluteWorksDir } from '../works-dir';

/**
 * Where the desk workbench lives on this machine (ADR-042 / ADR-069).
 *
 * One resolver for the CLI and the Board, so a `--works-dir` override means the same thing on both
 * surfaces. The durable half (`styles.json` / `rules.json`) sits beside the kk config; the disposable
 * half (`files/`, `articles/`, `exports/`) sits under `<works_dir>/kk-desk/`; the workbench's rows now
 * live in the shared `<works_dir>/kk.db` (ADR-069 amendment 2026-12-08), and a pre-merge
 * `kk-desk/desk.db` is folded in on first open and left in place.
 */

/** The resolved desk roots, all absolute. */
export interface DeskRoots {
    worksDir: string;
    /** `<works_dir>/kk-desk`. */
    root: string;
    /** `<works_dir>/kk.db` — the ONE store, shared with the collector (ADR-069 amendment). */
    dbPath: string;
    /** `<works_dir>/kk-desk/desk.db` — the pre-merge workbench database, folded in on first open. */
    legacyDbPath: string;
    filesDir: string;
    articlesDir: string;
    /** Human-readable exports — isolated from the frozen `articles/<slug>/4-publish/` bundles. */
    exportsDir: string;
    /** Durable `desk-idea/v1` Markdown snippets — outside the disposable works dir. */
    ideasRoot: string;
    configPath: string;
}

/** Where ideas live when nothing is configured. */
export const DEFAULT_DESK_IDEAS_ROOT = join(homedir(), 'kk-desk', 'ideas');

/** Inputs for {@link resolveDeskIdeasRoot}. */
export interface ResolveDeskIdeasRootOptions {
    /** The `--desk-root` flag value (highest precedence). */
    deskRoot?: string;
    /** The kk config file carrying `desk.root`. */
    configPath?: string;
    /** The resolved works dir — the disposable half a durable root must stay out of. */
    worksDir: string;
    /** Test-only escape hatch for isolated fixtures that keep everything under one tmp dir. */
    allowIdeasInWorksDir?: boolean;
    /** Env seam (defaults to `process.env`). */
    env?: NodeJS.ProcessEnv;
}

/**
 * Resolve the durable ideas root: `--desk-root` > `KK_DESK_ROOT` > config `desk.root` > `~/kk-desk/ideas`.
 *
 * A root inside `<works_dir>` is refused: that tree is disposable by contract (ADR-042), so storing
 * the canonical Markdown there would defeat the point of a durable SSOT. Tests that isolate
 * everything in one tmp dir opt in with `allowIdeasInWorksDir`.
 */
export function resolveDeskIdeasRoot(options: ResolveDeskIdeasRootOptions): string {
    const env = options.env ?? process.env;
    const candidate =
        firstNonEmpty([options.deskRoot, env.KK_DESK_ROOT, configDeskRoot(options.configPath)]) ??
        DEFAULT_DESK_IDEAS_ROOT;
    const target = resolve(expandHome(candidate));
    const works = resolve(options.worksDir);
    const insideWorks = target === works || target.startsWith(`${works}/`);
    if (insideWorks && options.allowIdeasInWorksDir !== true) {
        throw new Error(
            `kk.desk.root: ideas root '${target}' lives inside the disposable works dir '${works}' — set desk.root in the kk config, or KK_DESK_ROOT`,
        );
    }
    return target;
}

/**
 * The `desk.root` a kk config file declares, or `undefined` (an unreadable or missing config falls
 * through to the next precedence step).
 */
function configDeskRoot(configPath?: string): string | undefined {
    const path = configPath?.trim() ? configPath.trim() : resolveKkConfigPath();
    return configStringAt(['desk', 'root'], path);
}

function firstNonEmpty(values: readonly (string | undefined)[]): string | undefined {
    for (const value of values) {
        if (typeof value === 'string' && value.trim() !== '') return value.trim();
    }
    return undefined;
}

function expandHome(path: string): string {
    if (path.startsWith('~/')) return join(homedir(), path.slice(2));
    if (path.startsWith('$HOME/')) return join(homedir(), path.slice('$HOME/'.length));
    return path;
}

const SAFE_SLUG = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;

/** Reject a slug that is not a bare, traversal-free file name component. */
export function assertSafeDeskSlug(slug: string): string {
    if (!SAFE_SLUG.test(slug) || slug.includes('..')) {
        throw new Error(`kk.desk.slug: invalid article slug '${slug}'`);
    }
    return slug;
}

/**
 * Resolve one article's workspace directory under `articlesDir`, refusing traversal slugs.
 *
 * @param articlesDir - the desk `articles/` root.
 * @param slug - the item slug.
 */
export function safeArticleDir(articlesDir: string, slug: string): string {
    assertSafeDeskSlug(slug);
    const base = resolve(articlesDir);
    const target = resolve(base, slug);
    if (!target.startsWith(`${base}/`) && target !== base) {
        throw new Error(`kk.desk.slug: article slug '${slug}' escapes desk articles root`);
    }
    return target;
}

/**
 * Resolve the desk roots.
 *
 * @param configPath - kk config file override; defaults to the resolved config path.
 * @param worksDir - works root override; defaults to the configured (or compiled) works dir.
 * @param deskRoot - `--desk-root` override for the durable ideas root.
 */
export function resolveDeskRoots(configPath?: string, worksDir?: string, deskRoot?: string): DeskRoots {
    const cleanWorks = worksDir?.trim() ? worksDir.trim() : undefined;
    const cleanConfig = configPath?.trim() ? configPath.trim() : undefined;
    const resolvedWorks = resolve(cleanWorks ?? resolveAbsoluteWorksDir());
    const root = resolve(resolvedWorks, 'kk-desk');
    return {
        worksDir: resolvedWorks,
        root,
        dbPath: join(resolvedWorks, 'kk.db'),
        /** The pre-merge desk database this works root may still hold; the store folds it in. */
        legacyDbPath: join(root, 'desk.db'),
        filesDir: join(root, 'files'),
        articlesDir: join(root, 'articles'),
        exportsDir: join(root, 'exports'),
        ideasRoot: resolveDeskIdeasRoot({
            ...(cleanConfig === undefined ? {} : { configPath: cleanConfig }),
            ...(deskRoot === undefined ? {} : { deskRoot }),
            worksDir: resolvedWorks,
        }),
        configPath: cleanConfig ?? resolveKkConfigPath(),
    };
}
