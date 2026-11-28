import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { resolveKkConfigPath } from './invoke';

/**
 * The managed works root — `KK_WORKS_DIR` env > config `works_dir` > the compiled default
 * `<cwd>/.works` (ADR-042: the config root holds no disposable data; matches collect-prepare's
 * cwd-relative `.works`). An unreadable config falls through to the default; composition never fails
 * a run. Headless/cron callers must run from a stable cwd or pin `works_dir`, since the default
 * follows the caller's cwd.
 *
 * WHY its own module and not `commands/daily.ts`: the CLI's plugin invocation boundary needs the same
 * root, and a non-command helper must not live under `commands/` (runtime-boundaries rule). `daily`
 * re-exports it, so existing callers keep their import.
 */
export function resolveWorksDir(): string {
    const fromEnv = process.env.KK_WORKS_DIR;
    if (fromEnv) return fromEnv;
    const configPath = process.env.KK_CONFIG ?? resolveKkConfigPath();
    if (configPath !== '' && existsSync(configPath)) {
        try {
            const parsed = Bun.YAML.parse(readFileSync(configPath, 'utf-8')) as Record<string, unknown> | null;
            const worksDir = parsed !== null && typeof parsed === 'object' ? parsed.works_dir : undefined;
            if (typeof worksDir === 'string' && worksDir !== '') return expandHome(worksDir);
        } catch {
            // fall through to the compiled default
        }
    }
    return resolve(process.cwd(), '.works');
}

/**
 * The same root, absolute, resolved at the kk invocation root.
 *
 * Plugin children run with `cwd` = their package dir, so a cwd-relative `works_dir` would resolve to
 * a different directory inside the child. Handing them this value as `KK_WORKS_DIR` is what makes
 * the video-gen ledger (and its GPU budget claim) shared across every workflow (D91 R8).
 */
export function resolveAbsoluteWorksDir(): string {
    return resolve(process.cwd(), resolveWorksDir());
}

/** Expand the `~/` and `$HOME/` prefixes the kk config examples use. */
function expandHome(path: string): string {
    if (path.startsWith('~/')) return join(homedir(), path.slice(2));
    if (path.startsWith('$HOME/')) return join(homedir(), path.slice('$HOME/'.length));
    return path;
}
