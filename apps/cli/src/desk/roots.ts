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

/**
 * Resolve the desk roots.
 *
 * @param configPath - kk config file override; defaults to the resolved config path.
 * @param worksDir - works root override; defaults to the configured (or compiled) works dir.
 */
export function resolveDeskRoots(configPath?: string, worksDir?: string): DeskRoots {
    const root = resolve(worksDir ?? resolveAbsoluteWorksDir(), 'kk-desk');
    return {
        worksDir: resolve(worksDir ?? resolveAbsoluteWorksDir()),
        root,
        dbPath: join(root, 'desk.db'),
        filesDir: join(root, 'files'),
        articlesDir: join(root, 'articles'),
        configPath: configPath ?? resolveKkConfigPath(),
    };
}
