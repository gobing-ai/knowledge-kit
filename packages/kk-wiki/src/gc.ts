import { dirname, isAbsolute, join, relative } from 'node:path';
import type { FileSystem } from '@gobing-ai/ts-runtime';
import type { VaultIndex } from './graph';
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
            for (const key of ['snapshotId', 'snapshot_id', 'id', 'resource', 'path']) {
                if (typeof record[key] === 'string') addReferenceTokens(referenced, record[key], root);
            }
        }
    }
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
    const referenced = new Set<string>();

    for (const page of index.pages) {
        for (const source of page.frontmatter.sources) addReferenceTokens(referenced, source, root);
        if (page.extensions !== undefined) {
            collectStructuredRefs(page.extensions.source_refs, referenced, root);
            collectStructuredRefs(page.extensions.sources, referenced, root);
        }
    }

    if (options.pendingSnapshotIds !== undefined) {
        for (const id of options.pendingSnapshotIds) addReferenceTokens(referenced, id, root);
    }

    for (const op of await listIncompleteOperations(root, fs)) {
        for (const target of op.targets) addReferenceTokens(referenced, target.path, root);
    }

    const candidates: string[] = [];
    for (const type of ['url', 'pdf', 'html', 'rss']) {
        const dir = join(options.rawDir, type);
        if (!(await fs.exists(dir))) continue;
        for (const name of await fs.readDir(dir)) candidates.push(join(dir, name));
    }
    const tmpDir = join(options.rawDir, 'tmp');
    if (await fs.exists(tmpDir)) {
        for (const name of await fs.readDir(tmpDir)) candidates.push(join(tmpDir, name));
    }
    const skippedMirrors = (options.mirrors ?? []).filter((_, idx) => {
        const path = mirrorPaths[idx];
        return path !== undefined && (fs.exists(path) as boolean);
    });

    const hasIndexDefect = index.findings.some(
        (finding) => finding.code === 'invalid-frontmatter' || finding.code === 'missing-frontmatter',
    );

    const plan: GcPlan = {
        delete: [],
        keep: [],
        skippedMirrors,
        ...(hasIndexDefect
            ? { blockedReason: 'vault index contains malformed or unparseable pages; destructive GC refused' }
            : {}),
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

/** Delete the planned files (callers gate this behind an explicit `--yes` and clean index integrity). */
export async function applyGc(plan: GcPlan, fileSystem: FileSystem): Promise<{ deleted: string[] }> {
    if (plan.blockedReason !== undefined) {
        throw new Error(plan.blockedReason);
    }
    for (const path of plan.delete) await fileSystem.deleteFile(path);
    return { deleted: [...plan.delete] };
}
