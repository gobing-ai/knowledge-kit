import { dirname, isAbsolute, join, relative } from 'node:path';
import type { FileSystem } from '@gobing-ai/ts-runtime';
import type { VaultIndex } from './graph';

/**
 * `gc` mechanics (task 0358): reclaim unreferenced layer-1 snapshots.
 *
 * Scope is deliberately narrow. Only `raw/<type>/` snapshots this tool wrote and `raw/tmp/` are
 * candidates; any directory listed in `wiki.mirrors` is skipped wholesale, because an external
 * mirror (rclone into the treasury vault) owns those files and would simply re-download them.
 */

/** Files that would be deleted and files that are kept, with the mirrors skipped. */
export interface GcPlan {
    delete: string[];
    keep: string[];
    skippedMirrors: string[];
    /** Page `sources[]` entries that resolve to no snapshot; deleting mode refuses while non-empty. */
    unresolved: { page: string; entry: string }[];
}

/** Enumerate the snapshot paths gc may reclaim: `raw/<type>/*.md` plus the `raw/tmp/` tree. */
export async function listRawSnapshotPaths(rawDir: string, fileSystem: FileSystem): Promise<string[]> {
    const fs = fileSystem;
    const paths: string[] = [];
    for (const type of ['url', 'pdf', 'html', 'rss']) {
        const dir = join(rawDir, type);
        if (!(await fs.exists(dir))) continue;
        for (const name of await fs.readDir(dir)) paths.push(join(dir, name));
    }
    const tmpDir = join(rawDir, 'tmp');
    if (await fs.exists(tmpDir)) {
        for (const name of await fs.readDir(tmpDir)) paths.push(join(tmpDir, name));
    }
    return paths;
}

/**
 * The `sources[]` tokens that resolve to one of `paths`: the bare snapshot id, the absolute path
 * and the vault-relative path. Shared by `gc` keep/refuse decisions and `lint` dead-source checks.
 */
export function snapshotTokens(paths: string[], root?: string): Set<string> {
    const tokens = new Set<string>();
    for (const path of paths) {
        tokens.add(path);
        tokens.add(path.split('/').pop()?.replace(/\.md$/, '') ?? path);
        if (root !== undefined) {
            const rel = relative(root, path);
            tokens.add(rel);
            tokens.add(rel.replace(/\.md$/, ''));
        }
    }
    return tokens;
}

/** Compute the gc plan from the index and the raw tree. */
export async function planGc(
    index: VaultIndex,
    options: { rawDir: string; mirrors?: string[]; fileSystem: FileSystem },
): Promise<GcPlan> {
    const fs = options.fileSystem;
    const root = dirname(options.rawDir);
    // Mirrors are declared vault-relative (`raw/karakeep`); resolve them once for both the skip
    // list and the per-candidate check.
    const mirrorPaths = (options.mirrors ?? []).map((mirror) => (isAbsolute(mirror) ? mirror : join(root, mirror)));
    const candidates = await listRawSnapshotPaths(options.rawDir, fs);
    const tokens = snapshotTokens(candidates, root);
    const referenced = new Set<string>();
    const unresolved: { page: string; entry: string }[] = [];
    for (const page of index.pages) {
        for (const source of page.frontmatter.sources) {
            const entry = source.trim();
            referenced.add(entry);
            if (!tokens.has(entry)) unresolved.push({ page: page.path, entry: source });
        }
    }
    const skippedMirrors = (options.mirrors ?? []).filter((_, index) => {
        const path = mirrorPaths[index];
        return path !== undefined && (fs.exists(path) as boolean);
    });
    const plan: GcPlan = { delete: [], keep: [], skippedMirrors, unresolved };
    for (const path of candidates) {
        if (mirrorPaths.some((mirror) => path.startsWith(mirror))) continue;
        const snapshotId = path.split('/').pop()?.replace(/\.md$/, '') ?? path;
        const rel = relative(root, path);
        if (
            referenced.has(snapshotId) ||
            referenced.has(path) ||
            referenced.has(rel) ||
            referenced.has(rel.replace(/\.md$/, ''))
        ) {
            plan.keep.push(path);
        } else {
            plan.delete.push(path);
        }
    }
    plan.delete.sort();
    plan.keep.sort();
    return plan;
}

/**
 * Delete the planned files (callers gate this behind an explicit `--yes`).
 *
 * Refuses while any page's `sources[]` entry resolves to no snapshot: an unresolvable reference
 * means the page's provenance cannot be trusted and a wrong delete is unrecoverable.
 */
export async function applyGc(plan: GcPlan, fileSystem: FileSystem): Promise<{ deleted: string[] }> {
    const [first] = plan.unresolved;
    if (first !== undefined) {
        throw new Error(`gc refused: ${first.page} sources entry '${first.entry}' matches no raw snapshot`);
    }
    for (const path of plan.delete) await fileSystem.deleteFile(path);
    return { deleted: [...plan.delete] };
}
