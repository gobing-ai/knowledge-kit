import { dirname, isAbsolute, join, relative } from 'node:path';
import type { FileSystem } from '@gobing-ai/ts-runtime';
import type { VaultIndex } from './graph';
import { extractSourceTokens, isSnapshotClaim } from './page';
import { listIncompleteOperations } from './recovery';

/**
 * `gc` mechanics (task 0358, hardened by task 0472 / ADR-063): reclaim unreferenced layer-1 snapshots.
 *
 * Resolves bare snapshot IDs, vault-relative paths, absolute paths, structured source references,
 * pending snapshot IDs, and recovery-owned snapshots. Fails destructive reclamation closed whenever
 * the vault index contains malformed/unparseable pages whose references cannot be established.
 */

/** Files that would be deleted and files that are kept, with the mirrors skipped. */
export interface GcPlan {
    delete: string[];
    keep: string[];
    skippedMirrors: string[];
    /** Set when index integrity defects block destructive deletion. */
    blockedReason?: string;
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
 * Every `sources[]` token that resolves to one of `paths` — the bare snapshot id, the absolute and
 * the vault-relative path — mapped to the snapshot path it names. First writer wins.
 */
export function snapshotTokenMap(paths: string[], root?: string): Map<string, string> {
    const map = new Map<string, string>();
    for (const path of paths) {
        const tokens = [path, path.split('/').pop()?.replace(/\.md$/, '') ?? path];
        if (root !== undefined) {
            const rel = relative(root, path);
            tokens.push(rel, rel.replace(/\.md$/, ''));
        }
        for (const token of tokens) if (!map.has(token)) map.set(token, path);
    }
    return map;
}

/**
 * The `sources[]` tokens that resolve to one of `paths`: the bare snapshot id, the absolute path
 * and the vault-relative path. Shared by `gc` keep/refuse decisions and `lint` dead-source checks.
 */
export function snapshotTokens(paths: string[], root?: string): Set<string> {
    return new Set(snapshotTokenMap(paths, root).keys());
}

function addReferenceTokens(referenced: Set<string>, rawRef: string, root: string): void {
    const trimmed = rawRef.trim();
    if (trimmed === '') return;
    referenced.add(trimmed);
    const normalized = trimmed.replace(/\\/g, '/').replace(/^\.\//, '');
    referenced.add(normalized);
    referenced.add(normalized.replace(/\.md$/, ''));
    const base = normalized.split('/').pop() ?? normalized;
    referenced.add(base);
    referenced.add(base.replace(/\.md$/, ''));
    if (!isAbsolute(normalized)) {
        const joined = join(root, normalized);
        referenced.add(joined);
        if (!joined.endsWith('.md')) referenced.add(`${joined}.md`);
    }
}

function collectStructuredRefs(value: unknown, referenced: Set<string>, root: string): void {
    if (!Array.isArray(value)) return;
    for (const item of value) {
        if (typeof item === 'string') {
            addReferenceTokens(referenced, item, root);
        } else if (typeof item === 'object' && item !== null) {
            const record = item as Record<string, unknown>;
            for (const key of ['snapshotId', 'snapshot_id', 'captureId', 'id', 'resource', 'path']) {
                if (typeof record[key] === 'string') addReferenceTokens(referenced, record[key], root);
            }
        }
    }
}

async function collectComputationRefs(
    root: string,
    fs: FileSystem,
    referenced: Set<string>,
): Promise<string | undefined> {
    const compRoot = join(root, '.kk', 'wiki', 'computations');
    if (!(await fs.exists(compRoot))) return undefined;

    const admissionsDir = join(compRoot, 'admissions');
    if (await fs.exists(admissionsDir)) {
        for (const name of await fs.readDir(admissionsDir)) {
            if (!name.endsWith('.json')) continue;
            try {
                const parsed = JSON.parse(await fs.readFile(join(admissionsDir, name))) as Record<string, unknown>;
                if (typeof parsed !== 'object' || parsed === null || typeof parsed.pagePath !== 'string') {
                    return `computation admission manifest '${name}' is malformed; destructive GC refused`;
                }
            } catch {
                return `computation admission manifest '${name}' is corrupt or unreadable; destructive GC refused`;
            }
        }
    }

    const runsDir = join(compRoot, 'runs');
    if (await fs.exists(runsDir)) {
        for (const runId of await fs.readDir(runsDir)) {
            const runPath = join(runsDir, runId);
            const receiptPath = join(runPath, 'receipt.json');
            const regPath = join(runPath, 'registration.json');
            if (!(await fs.exists(receiptPath)) || !(await fs.exists(regPath))) {
                return `computation run '${runId}' is missing required manifest files; destructive GC refused`;
            }
            try {
                const receipt = JSON.parse(await fs.readFile(receiptPath)) as Record<string, unknown>;
                const reg = JSON.parse(await fs.readFile(regPath)) as Record<string, unknown>;
                if (
                    typeof receipt !== 'object' ||
                    receipt === null ||
                    typeof reg !== 'object' ||
                    reg === null ||
                    !Array.isArray(receipt.sources)
                ) {
                    return `computation run '${runId}' manifest is malformed; destructive GC refused`;
                }
                for (const src of receipt.sources) {
                    if (typeof src !== 'object' || src === null) {
                        return `computation run '${runId}' sources entry is malformed; destructive GC refused`;
                    }
                    const rec = src as Record<string, unknown>;
                    for (const key of ['inputId', 'captureId', 'snapshotId', 'path', 'uri']) {
                        if (typeof rec[key] === 'string') {
                            addReferenceTokens(referenced, rec[key], root);
                            if (key === 'uri' && rec[key].startsWith('wiki://raw/')) {
                                addReferenceTokens(referenced, rec[key].slice('wiki://raw/'.length), root);
                            }
                        }
                    }
                }
            } catch {
                return `computation run '${runId}' manifest is corrupt or unreadable; destructive GC refused`;
            }
        }
    }
    return undefined;
}

/** Compute the gc plan from the index and the raw tree. */
export async function planGc(
    index: VaultIndex,
    options: {
        rawDir: string;
        mirrors?: string[];
        vaultRoot?: string;
        pendingSnapshotIds?: Iterable<string>;
        fileSystem: FileSystem;
    },
): Promise<GcPlan> {
    const fs = options.fileSystem;
    const root = options.vaultRoot ?? dirname(options.rawDir);
    const mirrorPaths = (options.mirrors ?? []).map((mirror) => (isAbsolute(mirror) ? mirror : join(root, mirror)));
    const candidates = await listRawSnapshotPaths(options.rawDir, fs);
    const tokens = snapshotTokens(candidates, root);
    const referenced = new Set<string>();
    const unresolved: { page: string; entry: string }[] = [];

    for (const page of index.pages) {
        for (const ref of page.frontmatter.sources) {
            const refTokens = extractSourceTokens(ref);
            for (const token of refTokens) addReferenceTokens(referenced, token, root);
            // Only a snapshot claim can be unresolved; an external-`uri` citation resolves elsewhere.
            if (isSnapshotClaim(ref) && !refTokens.some((token) => tokens.has(token))) {
                unresolved.push({ page: page.path, entry: ref.id });
            }
        }
        if (page.extensions !== undefined) collectStructuredRefs(page.extensions.source_refs, referenced, root);
    }

    if (options.pendingSnapshotIds !== undefined) {
        for (const id of options.pendingSnapshotIds) addReferenceTokens(referenced, id, root);
    }

    for (const op of await listIncompleteOperations(root, fs)) {
        for (const target of op.targets) addReferenceTokens(referenced, target.path, root);
    }

    const computationDefect = await collectComputationRefs(root, fs, referenced);
    const skippedMirrors = (options.mirrors ?? []).filter((_, idx) => {
        const path = mirrorPaths[idx];
        return path !== undefined && (fs.exists(path) as boolean);
    });
    const hasIndexDefect = index.findings.some(
        (finding) =>
            finding.code === 'invalid-frontmatter' ||
            finding.code === 'missing-frontmatter' ||
            finding.code === 'legacy-format',
    );
    const blockedReason = hasIndexDefect
        ? 'vault index contains malformed, unparseable or legacy-format pages; destructive GC refused (run `kk wiki migrate-okf` for legacy pages)'
        : computationDefect;

    const plan: GcPlan = {
        delete: [],
        keep: [],
        skippedMirrors,
        unresolved,
        ...(blockedReason !== undefined ? { blockedReason } : {}),
    };

    for (const path of candidates) {
        if (mirrorPaths.some((mirror) => path.startsWith(mirror))) continue;
        const snapshotId = path.split('/').pop()?.replace(/\.md$/, '') ?? path;
        const relPath = relative(root, path).replace(/\\/g, '/');
        if (
            referenced.has(snapshotId) ||
            referenced.has(path) ||
            referenced.has(relPath) ||
            referenced.has(relPath.replace(/\.md$/, ''))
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
 * Delete the planned files (callers gate this behind an explicit `--yes` and clean index integrity).
 *
 * Refuses while the index/computation state is malformed or any page's `sources[]` entry resolves
 * to no snapshot: an unresolvable reference means provenance cannot be trusted and a wrong delete
 * is unrecoverable.
 */
export async function applyGc(plan: GcPlan, fileSystem: FileSystem): Promise<{ deleted: string[] }> {
    if (plan.blockedReason !== undefined) {
        throw new Error(plan.blockedReason);
    }
    const [first] = plan.unresolved;
    if (first !== undefined) {
        throw new Error(`gc refused: ${first.page} sources entry '${first.entry}' matches no raw snapshot`);
    }
    for (const path of plan.delete) await fileSystem.deleteFile(path);
    return { deleted: [...plan.delete] };
}
