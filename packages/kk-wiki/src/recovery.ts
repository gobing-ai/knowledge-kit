import { randomUUID } from 'node:crypto';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { createNodeFileSystem, type FileSystem } from '@gobing-ai/ts-runtime';

/**
 * Vault-local lock, preimage verification, atomic per-file replacement, and crash recovery
 * (ADR-063, docs/design/kk-wiki-workspace.md §§2, 5).
 *
 * All file I/O flows through `@gobing-ai/ts-runtime`'s `FileSystem` seam.
 */

/** Thrown when another live process holds the vault write lock. */
export class VaultLockError extends Error {
    constructor(
        readonly lockPath: string,
        readonly holder: { owner: string; pid: number; operationId: string; acquiredAt: string } | null,
    ) {
        const detail = holder ? `${holder.owner} (pid ${holder.pid}, op ${holder.operationId})` : 'unknown holder';
        super(`vault write lock is held by ${detail} (${lockPath})`);
        this.name = 'VaultLockError';
    }
}

/** Thrown when a target path resolves outside the configured vault root. */
export class VaultPathEscapeError extends Error {
    constructor(
        readonly targetPath: string,
        readonly rootDir: string,
    ) {
        super(`target path '${targetPath}' escapes vault root '${rootDir}'`);
        this.name = 'VaultPathEscapeError';
    }
}

/** Handle returned by `acquireVaultLock`. Always call `release()` in a `finally` block. */
export interface VaultLockHandle {
    lockPath: string;
    release(): Promise<void>;
}

/** One planned file replacement within an operation. */
export interface PlannedFileWrite {
    /** Path relative to `contentDir`. */
    path: string;
    /** Full replacement UTF-8 content. */
    content: string;
    /** Expected SHA-256 hex digest of the current on-disk file, or `null` if file must not exist. */
    preimageSha256: string | null;
}

/** Durable per-target state inside an operation manifest. */
export interface OperationTarget {
    path: string;
    preimageSha256: string | null;
    plannedSha256: string;
    applied: boolean;
    payloadFile: string;
}

/** Durable operation manifest stored under `.kk/wiki/operations/<operationId>/manifest.json`. */
export interface OperationManifest {
    version: 1;
    operationId: string;
    kind: string;
    status: 'planned' | 'applying' | 'completed' | 'conflicted';
    createdAt: string;
    updatedAt: string;
    contentDir: string;
    targets: OperationTarget[];
}

/** One detected preimage/recovery conflict. */
export interface OperationConflict {
    path: string;
    expectedPreimageSha256: string | null;
    plannedSha256: string;
    actualSha256: string | null;
}

/** Result of `applyManagedWrites` or `recoverOperation`. */
export interface ApplyOperationResult {
    status: 'completed' | 'conflicted';
    operationId: string;
    applied: string[];
    skippedAlreadyApplied: string[];
    conflicts: OperationConflict[];
}

interface LockPayload {
    owner: string;
    pid: number;
    operationId: string;
    acquiredAt: string;
    token?: string;
}

/** Compute lowercase SHA-256 hex digest of UTF-8 text. */
export function sha256Hex(content: string): string {
    const hasher = new Bun.CryptoHasher('sha256');
    hasher.update(content);
    return hasher.digest('hex');
}

/** Return the vault-local metadata directory (`.kk/wiki`). */
export function vaultMetaDir(vaultRoot: string): string {
    return join(vaultRoot, '.kk', 'wiki');
}

function isPidAlive(pid: number): boolean {
    if (!Number.isInteger(pid) || pid <= 0) return false;
    try {
        process.kill(pid, 0);
        return true;
    } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        return code === 'EPERM';
    }
}

async function readLockPayload(fs: FileSystem, lockPath: string): Promise<LockPayload | null> {
    if (!(await fs.exists(lockPath))) return null;
    try {
        const parsed = JSON.parse(await fs.readFile(lockPath)) as Record<string, unknown>;
        if (typeof parsed.owner === 'string' && typeof parsed.pid === 'number') {
            return {
                owner: parsed.owner,
                pid: parsed.pid,
                operationId: typeof parsed.operationId === 'string' ? parsed.operationId : '',
                acquiredAt: typeof parsed.acquiredAt === 'string' ? parsed.acquiredAt : '',
                token: typeof parsed.token === 'string' ? parsed.token : undefined,
            };
        }
        return null;
    } catch {
        return null;
    }
}

/** Acquire the per-vault exclusive write lock, recovering stale locks only after PID liveness check. */
export async function acquireVaultLock(
    vaultRoot: string,
    owner: string,
    operationId: string,
    fileSystem: FileSystem = createNodeFileSystem(),
): Promise<VaultLockHandle> {
    const metaDir = vaultMetaDir(vaultRoot);
    await fileSystem.ensureDir(metaDir);
    const lockPath = join(metaDir, 'lock.json');

    const existing = await readLockPayload(fileSystem, lockPath);
    if (existing !== null) {
        if (isPidAlive(existing.pid)) {
            throw new VaultLockError(lockPath, existing);
        }
        await fileSystem.deleteFile(lockPath);
    }

    const token = randomUUID();
    const tmpPath = join(metaDir, `lock.${process.pid}.${token}.tmp`);
    const payload: LockPayload = {
        owner,
        pid: process.pid,
        operationId,
        acquiredAt: new Date().toISOString(),
        token,
    };
    await fileSystem.writeFile(tmpPath, `${JSON.stringify(payload)}\n`);
    await fileSystem.rename(tmpPath, lockPath);

    const winner = await readLockPayload(fileSystem, lockPath);
    if (winner?.token !== token) {
        throw new VaultLockError(lockPath, winner);
    }

    return {
        lockPath,
        async release() {
            const current = await readLockPayload(fileSystem, lockPath);
            if (current?.token === token) {
                await fileSystem.deleteFile(lockPath);
            }
        },
    };
}

function isInsideRoot(rootReal: string, candidateReal: string): boolean {
    const rel = relative(rootReal, candidateReal);
    return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

function canonicalPath(fs: FileSystem, target: string): string {
    return fs.realPath !== undefined ? fs.realPath(target) : resolve(target);
}

/** Resolve `relativePath` under `rootDir` and verify symlink/realpath containment inside `rootDir`. */
export function resolveSafeVaultPath(
    rootDir: string,
    relativePath: string,
    fileSystem: FileSystem = createNodeFileSystem(),
): string {
    if (isAbsolute(relativePath) || relativePath.trim() === '') {
        throw new VaultPathEscapeError(relativePath, rootDir);
    }
    const rootReal = canonicalPath(fileSystem, rootDir);
    const candidate = resolve(rootReal, relativePath);
    if (!isInsideRoot(rootReal, candidate)) {
        throw new VaultPathEscapeError(relativePath, rootDir);
    }
    if (fileSystem.exists(candidate) === true) {
        const candidateReal = canonicalPath(fileSystem, candidate);
        if (!isInsideRoot(rootReal, candidateReal)) {
            throw new VaultPathEscapeError(relativePath, rootDir);
        }
        return candidateReal;
    }
    let ancestor = dirname(candidate);
    while (fileSystem.exists(ancestor) !== true) {
        const parent = dirname(ancestor);
        if (parent === ancestor) break;
        ancestor = parent;
    }
    const ancestorReal = canonicalPath(fileSystem, ancestor);
    if (ancestorReal !== rootReal && !isInsideRoot(rootReal, ancestorReal)) {
        throw new VaultPathEscapeError(relativePath, rootDir);
    }
    return candidate;
}

async function hashDiskFile(fs: FileSystem, fullPath: string): Promise<string | null> {
    if (!(await fs.exists(fullPath))) return null;
    return sha256Hex(await fs.readFile(fullPath));
}

async function atomicWriteFile(fs: FileSystem, fullPath: string, content: string, tag: string): Promise<void> {
    await fs.ensureDir(dirname(fullPath));
    const tmpPath = `${fullPath}.tmp-${tag}`;
    await fs.writeFile(tmpPath, content);
    await fs.rename(tmpPath, fullPath);
}

async function writeManifest(fs: FileSystem, opDir: string, manifest: OperationManifest): Promise<void> {
    manifest.updatedAt = new Date().toISOString();
    await atomicWriteFile(fs, join(opDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'manifest');
}

/**
 * Drop the preimage payloads once every target is applied. They exist so `recover` can replay an
 * unfinished write; a completed operation keeps only its manifest, or every nightly run would leave
 * a copy of every page it touched in the vault forever.
 */
async function pruneOperationPayloads(fs: FileSystem, opDir: string, targets: OperationTarget[]): Promise<void> {
    for (const target of targets) {
        const payloadPath = join(opDir, target.payloadFile);
        if (await fs.exists(payloadPath)) await fs.deleteFile(payloadPath);
    }
}

/** Apply a planned set of canonical writes under the vault lock with durable recovery manifests. */
export async function applyManagedWrites(options: {
    vaultRoot: string;
    contentDir: string;
    kind: string;
    writes: PlannedFileWrite[];
    operationId?: string;
    owner?: string;
    fileSystem?: FileSystem;
    onAfterFileWrite?: (index: number, path: string) => void | Promise<void>;
}): Promise<ApplyOperationResult> {
    const fs = options.fileSystem ?? createNodeFileSystem();
    const operationId = options.operationId ?? randomUUID();
    const lock = await acquireVaultLock(options.vaultRoot, options.owner ?? `kk:${options.kind}`, operationId, fs);
    try {
        const resolved = options.writes.map((write) => ({
            ...write,
            fullPath: resolveSafeVaultPath(options.contentDir, write.path, fs),
            plannedSha256: sha256Hex(write.content),
        }));

        const conflicts: OperationConflict[] = [];
        for (const item of resolved) {
            const actualSha256 = await hashDiskFile(fs, item.fullPath);
            if (actualSha256 !== item.preimageSha256) {
                conflicts.push({
                    path: item.path,
                    expectedPreimageSha256: item.preimageSha256,
                    plannedSha256: item.plannedSha256,
                    actualSha256,
                });
            }
        }
        if (conflicts.length > 0) {
            return { status: 'conflicted', operationId, applied: [], skippedAlreadyApplied: [], conflicts };
        }

        const opDir = join(vaultMetaDir(options.vaultRoot), 'operations', operationId);
        await fs.ensureDir(opDir);
        const targets: OperationTarget[] = [];
        for (let idx = 0; idx < resolved.length; idx += 1) {
            const item = resolved[idx];
            if (item === undefined) continue;
            const payloadFile = `payload-${idx}.md`;
            await atomicWriteFile(fs, join(opDir, payloadFile), item.content, `payload-${idx}`);
            targets.push({
                path: item.path,
                preimageSha256: item.preimageSha256,
                plannedSha256: item.plannedSha256,
                applied: false,
                payloadFile,
            });
        }

        const now = new Date().toISOString();
        const manifest: OperationManifest = {
            version: 1,
            operationId,
            kind: options.kind,
            status: 'applying',
            createdAt: now,
            updatedAt: now,
            contentDir: canonicalPath(fs, options.contentDir),
            targets,
        };
        await writeManifest(fs, opDir, manifest);

        const applied: string[] = [];
        for (let i = 0; i < resolved.length; i += 1) {
            const item = resolved[i];
            const target = targets[i];
            if (item === undefined || target === undefined) continue;
            await atomicWriteFile(fs, item.fullPath, item.content, `${operationId}-${i}`);
            target.applied = true;
            await writeManifest(fs, opDir, manifest);
            applied.push(item.path);
            if (options.onAfterFileWrite !== undefined) {
                await options.onAfterFileWrite(i, item.path);
            }
        }

        manifest.status = 'completed';
        await writeManifest(fs, opDir, manifest);
        await pruneOperationPayloads(fs, opDir, targets);
        return { status: 'completed', operationId, applied, skippedAlreadyApplied: [], conflicts: [] };
    } finally {
        await lock.release();
    }
}

/** Reconcile an interrupted operation from its durable manifest without overwriting foreign edits. */
export async function recoverOperation(options: {
    vaultRoot: string;
    operationId: string;
    owner?: string;
    fileSystem?: FileSystem;
}): Promise<ApplyOperationResult> {
    const fs = options.fileSystem ?? createNodeFileSystem();
    const lock = await acquireVaultLock(options.vaultRoot, options.owner ?? 'kk:recover', options.operationId, fs);
    try {
        const opDir = join(vaultMetaDir(options.vaultRoot), 'operations', options.operationId);
        const manifestPath = join(opDir, 'manifest.json');
        if (!(await fs.exists(manifestPath))) {
            throw new Error(`no recovery manifest found for operation '${options.operationId}'`);
        }
        const manifest = JSON.parse(await fs.readFile(manifestPath)) as OperationManifest;
        const conflicts: OperationConflict[] = [];
        const skippedAlreadyApplied: string[] = [];
        const toApply: { target: OperationTarget; fullPath: string; content: string }[] = [];

        for (const target of manifest.targets) {
            const fullPath = resolveSafeVaultPath(manifest.contentDir, target.path, fs);
            const actualSha256 = await hashDiskFile(fs, fullPath);
            if (actualSha256 === target.plannedSha256) {
                target.applied = true;
                skippedAlreadyApplied.push(target.path);
            } else if (actualSha256 === target.preimageSha256) {
                const content = await fs.readFile(join(opDir, target.payloadFile));
                toApply.push({ target, fullPath, content });
            } else {
                conflicts.push({
                    path: target.path,
                    expectedPreimageSha256: target.preimageSha256,
                    plannedSha256: target.plannedSha256,
                    actualSha256,
                });
            }
        }

        if (conflicts.length > 0) {
            manifest.status = 'conflicted';
            await writeManifest(fs, opDir, manifest);
            return {
                status: 'conflicted',
                operationId: options.operationId,
                applied: [],
                skippedAlreadyApplied,
                conflicts,
            };
        }

        const applied: string[] = [];
        for (let i = 0; i < toApply.length; i += 1) {
            const item = toApply[i];
            if (item === undefined) continue;
            await atomicWriteFile(fs, item.fullPath, item.content, `${options.operationId}-rec-${i}`);
            item.target.applied = true;
            await writeManifest(fs, opDir, manifest);
            applied.push(item.target.path);
        }

        manifest.status = 'completed';
        await writeManifest(fs, opDir, manifest);
        await pruneOperationPayloads(fs, opDir, manifest.targets);
        return {
            status: 'completed',
            operationId: options.operationId,
            applied,
            skippedAlreadyApplied,
            conflicts: [],
        };
    } finally {
        await lock.release();
    }
}

/** Return all incomplete (`planned`, `applying`, `conflicted`) operation manifests in the vault. */
export async function listIncompleteOperations(
    vaultRoot: string,
    fileSystem: FileSystem = createNodeFileSystem(),
): Promise<OperationManifest[]> {
    const opsDir = join(vaultMetaDir(vaultRoot), 'operations');
    if (!(await fileSystem.exists(opsDir))) return [];
    const results: OperationManifest[] = [];
    for (const entry of (await fileSystem.readDir(opsDir)).sort()) {
        const manifestPath = join(opsDir, entry, 'manifest.json');
        if (!(await fileSystem.exists(manifestPath))) continue;
        try {
            const manifest = JSON.parse(await fileSystem.readFile(manifestPath)) as OperationManifest;
            if (manifest.status !== 'completed') results.push(manifest);
        } catch {
            // Skip unreadable partial manifest files
        }
    }
    return results;
}
