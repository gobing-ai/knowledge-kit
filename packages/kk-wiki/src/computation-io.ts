import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { ComputationError } from './computation-contract';
import { vaultMetaDir } from './recovery';

/** ComputationLockHandle (ADR-065 wiki attested computation). */
export interface ComputationLockHandle {
    lockPath: string;
    owner: string;
    operationId: string;
    release(): Promise<void>;
}

/** ComputationIo (ADR-065 wiki attested computation). */
export interface ComputationIo {
    acquireLock(vaultRoot: string, owner: string, operationId: string): Promise<ComputationLockHandle>;
    writeExclusiveSync(filePath: string, content: string): Promise<void>;
    writeAtomicSync(filePath: string, content: string): Promise<void>;
    syncFileAndParent(filePath: string): Promise<void>;
}

async function syncDirBestEffort(dirPath: string): Promise<void> {
    try {
        const handle = await open(dirPath, 'r');
        try {
            await handle.sync();
        } finally {
            await handle.close();
        }
    } catch {
        // Best-effort directory sync on platforms where O_RDONLY dir sync is restricted.
    }
}

/** syncFileAndParentDefault (ADR-065 wiki attested computation). */
export async function syncFileAndParentDefault(filePath: string): Promise<void> {
    const handle = await open(filePath, 'r+');
    try {
        await handle.sync();
    } finally {
        await handle.close();
    }
    await syncDirBestEffort(dirname(filePath));
}

/** writeExclusiveSyncDefault (ADR-065 wiki attested computation). */
export async function writeExclusiveSyncDefault(filePath: string, content: string): Promise<void> {
    await mkdir(dirname(filePath), { recursive: true });
    const handle = await open(filePath, 'wx');
    try {
        await handle.writeFile(content, 'utf8');
        await handle.sync();
    } finally {
        await handle.close();
    }
    await syncDirBestEffort(dirname(filePath));
}

/** writeAtomicSyncDefault (ADR-065 wiki attested computation). */
export async function writeAtomicSyncDefault(filePath: string, content: string): Promise<void> {
    const dir = dirname(filePath);
    await mkdir(dir, { recursive: true });
    const tmpPath = join(dir, `.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`);
    const handle = await open(tmpPath, 'wx');
    try {
        await handle.writeFile(content, 'utf8');
        await handle.sync();
    } finally {
        await handle.close();
    }
    await rename(tmpPath, filePath);
    await syncDirBestEffort(dir);
}

/** acquireComputationLockDefault (ADR-065 wiki attested computation). */
export async function acquireComputationLockDefault(
    vaultRoot: string,
    owner: string,
    operationId: string,
): Promise<ComputationLockHandle> {
    const lockPath = join(vaultMetaDir(vaultRoot), 'computations', 'lock.json');
    await mkdir(dirname(lockPath), { recursive: true });
    const payload = JSON.stringify({ owner, operationId, pid: process.pid, acquiredAt: new Date().toISOString() });
    try {
        const handle = await open(lockPath, 'wx');
        try {
            await handle.writeFile(`${payload}\n`, 'utf8');
            await handle.sync();
        } finally {
            await handle.close();
        }
        await syncDirBestEffort(dirname(lockPath));
    } catch (err) {
        const code = (err as NodeJS.ErrnoException)?.code;
        if (code === 'EEXIST') {
            let holder = 'unknown';
            try {
                holder = (await readFile(lockPath, 'utf8')).trim();
            } catch {
                // Unreadable lock file.
            }
            throw new ComputationError('computation.lock.held', `Computation lock held at ${lockPath} (${holder})`, 1);
        }
        throw err;
    }

    return {
        lockPath,
        owner,
        operationId,
        async release() {
            const raw = await readFile(lockPath, 'utf8');
            const parsed = JSON.parse(raw) as { owner?: string; operationId?: string };
            if (parsed.owner !== owner || parsed.operationId !== operationId) {
                throw new ComputationError(
                    'computation.lock.mismatch',
                    `Refusing to release lock owned by ${parsed.owner ?? 'unknown'}`,
                    1,
                );
            }
            await unlink(lockPath);
            await syncDirBestEffort(dirname(lockPath));
        },
    };
}

/** defaultComputationIo (ADR-065 wiki attested computation). */
export const defaultComputationIo: ComputationIo = {
    acquireLock: acquireComputationLockDefault,
    writeExclusiveSync: writeExclusiveSyncDefault,
    writeAtomicSync: writeAtomicSyncDefault,
    syncFileAndParent: syncFileAndParentDefault,
};
