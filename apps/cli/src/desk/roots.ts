import { join, resolve } from 'node:path';
import { resolveKkConfigPath } from '../invoke';
import { resolveAbsoluteWorksDir } from '../works-dir';

/**
 * Where the desk workbench lives on this machine (ADR-042 / ADR-069).
 *
 * One resolver for the CLI and the Board, so a `--works-dir` override means the same thing on both
 * surfaces. The durable half (`styles.json` / `rules.json`) sits beside the kk config; the disposable
 * half (`desk.db`, `files/`, `articles/`) sits under `<works_dir>/kk-desk/`.
 */

/** The resolved desk roots, all absolute. */
export interface DeskRoots {
    worksDir: string;
    /** `<works_dir>/kk-desk`. */
    root: string;
    dbPath: string;
    filesDir: string;
    articlesDir: string;
    configPath: string;
}

const SAFE_SLUG = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;

/**
 * Resolve one article's workspace directory under `articlesDir`, refusing traversal slugs.
 *
 * @param articlesDir - the desk `articles/` root.
 * @param slug - the item slug.
 */
export function safeArticleDir(articlesDir: string, slug: string): string {
    if (!SAFE_SLUG.test(slug) || slug.includes('..')) {
        throw new Error(`kk.desk.slug: invalid article slug '${slug}'`);
    }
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
 */
export function resolveDeskRoots(configPath?: string, worksDir?: string): DeskRoots {
    const cleanWorks = worksDir?.trim() ? worksDir.trim() : undefined;
    const cleanConfig = configPath?.trim() ? configPath.trim() : undefined;
    const resolvedWorks = resolve(cleanWorks ?? resolveAbsoluteWorksDir());
    const root = resolve(resolvedWorks, 'kk-desk');
    return {
        worksDir: resolvedWorks,
        root,
        dbPath: join(root, 'desk.db'),
        filesDir: join(root, 'files'),
        articlesDir: join(root, 'articles'),
        configPath: cleanConfig ?? resolveKkConfigPath(),
    };
}
