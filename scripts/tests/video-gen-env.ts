/**
 * Resolve a provisioned video-gen `uv` environment for the video/wiki audio tests.
 *
 * A fresh linked worktree has no `plugins/generations/video-gen/.venv` (untracked, and the bundled
 * copy prunes it), so the real caption/wiki worker tests would fail there unless a venv exists.
 * When a root has no valid local venv, a linked worktree may reuse its primary checkout's venv —
 * but only when the project manifest and lock are byte-identical, so a divergent lock can never be
 * synced into the primary venv. A caller-set `UV_PROJECT_ENVIRONMENT` (including an empty string)
 * always wins and is never touched.
 *
 * Test-only: this never provisions a venv, never mutates the input env or `process.env`, and is
 * applied by callers only to the specific video/wiki uv calls — other uv projects keep their own.
 */
import { readFileSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';

const UV_KEY = 'UV_PROJECT_ENVIRONMENT';
const VIDEO_GEN_REL = join('plugins', 'generations', 'video-gen');

/** Absolute provisioned venv path for a root, or undefined when its config or interpreter is absent. */
function provisionedVenv(root: string): string | undefined {
    const venv = join(root, VIDEO_GEN_REL, '.venv');
    // stat follows symlinks and rejects missing files and directory placeholders.
    try {
        return statSync(join(venv, 'pyvenv.cfg')).isFile() && statSync(join(venv, 'bin', 'python')).isFile()
            ? venv
            : undefined;
    } catch {
        return undefined;
    }
}

/** Absolute `--git-common-dir` for a normal or linked checkout; undefined on failure or odd layouts. */
function gitCommonDir(root: string): string | undefined {
    try {
        const result = Bun.spawnSync(['git', '-C', root, 'rev-parse', '--path-format=absolute', '--git-common-dir']);
        if (result.exitCode !== 0) return undefined;
        const dir = result.stdout.toString().trim();
        if (!dir || !isAbsolute(dir) || basename(dir) !== '.git') return undefined;
        if (!statSync(dir).isDirectory()) return undefined;
        const bare = Bun.spawnSync(['git', '--git-dir', dir, 'rev-parse', '--is-bare-repository']);
        return bare.exitCode === 0 && bare.stdout.toString().trim() === 'false' ? dir : undefined;
    } catch {
        return undefined;
    }
}

function identicalBytes(a: string, b: string): boolean {
    try {
        return readFileSync(a).equals(readFileSync(b));
    } catch {
        return false;
    }
}

/**
 * Return a copy of `env` carrying the absolute `UV_PROJECT_ENVIRONMENT` to use for video-gen uv
 * test calls: a caller override as-is, else the root's provisioned venv, else a compatible
 * provisioned primary-checkout venv, else the variable stays absent.
 */
export function videoGenTestEnv(
    repoRoot: string,
    env: Record<string, string | undefined> = process.env,
): Record<string, string | undefined> {
    const out = { ...env };
    if (env[UV_KEY] !== undefined) return out;
    delete out[UV_KEY];
    const root = resolve(repoRoot);
    let venv = provisionedVenv(root);
    if (venv === undefined) {
        const commonDir = gitCommonDir(root);
        const primary = commonDir === undefined ? undefined : dirname(commonDir);
        if (primary !== undefined && primary !== root) {
            const primaryVenv = provisionedVenv(primary);
            if (
                primaryVenv !== undefined &&
                identicalBytes(
                    join(root, VIDEO_GEN_REL, 'pyproject.toml'),
                    join(primary, VIDEO_GEN_REL, 'pyproject.toml'),
                ) &&
                identicalBytes(join(root, VIDEO_GEN_REL, 'uv.lock'), join(primary, VIDEO_GEN_REL, 'uv.lock'))
            ) {
                venv = primaryVenv;
            }
        }
    }
    if (venv !== undefined) out[UV_KEY] = venv;
    return out;
}
