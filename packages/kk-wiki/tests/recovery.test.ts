import { afterAll, describe, expect, it } from 'bun:test';
import {
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    realpathSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    acquireVaultLock,
    applyManagedWrites,
    listIncompleteOperations,
    recoverOperation,
    resolveSafeVaultPath,
    sha256Hex,
    VaultLockError,
    VaultPathEscapeError,
} from '../src/recovery';

const dirs: string[] = [];
function makeVault(files: Record<string, string> = {}): { vaultRoot: string; contentDir: string } {
    const vaultRoot = realpathSync(mkdtempSync(join(tmpdir(), 'kk-wiki-recovery-')));
    dirs.push(vaultRoot);
    const contentDir = join(vaultRoot, 'content');
    mkdirSync(contentDir, { recursive: true });
    for (const [rel, body] of Object.entries(files)) {
        const full = join(contentDir, rel);
        mkdirSync(join(full, '..'), { recursive: true });
        writeFileSync(full, body);
    }
    return { vaultRoot, contentDir };
}

afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe('vault lock and path containment', () => {
    it('refuses a competing live writer and recovers a stale dead-PID lock', async () => {
        const { vaultRoot } = makeVault();
        const lock = await acquireVaultLock(vaultRoot, 'writer-1', 'op-1');
        await expect(acquireVaultLock(vaultRoot, 'writer-2', 'op-2')).rejects.toThrow(VaultLockError);
        await lock.release();

        // Simulate stale lock from a dead PID
        mkdirSync(join(vaultRoot, '.kk', 'wiki'), { recursive: true });
        writeFileSync(
            join(vaultRoot, '.kk', 'wiki', 'lock.json'),
            JSON.stringify({ owner: 'crashed', pid: 999999999, operationId: 'op-old', acquiredAt: '2026-01-01' }),
        );
        const recovered = await acquireVaultLock(vaultRoot, 'writer-3', 'op-3');
        await recovered.release();
    });

    it('rejects traversal paths and symlinks escaping the vault root', () => {
        const { vaultRoot, contentDir } = makeVault();
        expect(() => resolveSafeVaultPath(contentDir, '../outside.md')).toThrow(VaultPathEscapeError);

        const outside = join(vaultRoot, 'outside.md');
        writeFileSync(outside, 'secret');
        symlinkSync(outside, join(contentDir, 'escape-link.md'));
        expect(() => resolveSafeVaultPath(contentDir, 'escape-link.md')).toThrow(VaultPathEscapeError);
    });
});

describe('applyManagedWrites and recoverOperation', () => {
    it('detects preimage conflict before writing and leaves human edits intact', async () => {
        const { vaultRoot, contentDir } = makeVault({ 'a.md': 'v1\n', 'b.md': 'b1\n' });
        const staleHash = sha256Hex('v0-old\n');
        const outcome = await applyManagedWrites({
            vaultRoot,
            contentDir,
            kind: 'merge',
            writes: [
                { path: 'a.md', content: 'v2\n', preimageSha256: staleHash },
                { path: 'b.md', content: 'b2\n', preimageSha256: sha256Hex('b1\n') },
            ],
        });
        expect(outcome.status).toBe('conflicted');
        expect(outcome.conflicts.map((c) => c.path)).toEqual(['a.md']);
        expect(readFileSync(join(contentDir, 'a.md'), 'utf8')).toBe('v1\n');
        expect(readFileSync(join(contentDir, 'b.md'), 'utf8')).toBe('b1\n');
    });

    it('recovers an interrupted multi-file apply without duplicating already-applied targets', async () => {
        const { vaultRoot, contentDir } = makeVault({ 'a.md': 'a0\n', 'b.md': 'b0\n', 'c.md': 'c0\n' });
        const writes = [
            { path: 'a.md', content: 'a1\n', preimageSha256: sha256Hex('a0\n') },
            { path: 'b.md', content: 'b1\n', preimageSha256: sha256Hex('b0\n') },
            { path: 'c.md', content: 'c1\n', preimageSha256: sha256Hex('c0\n') },
        ];
        await expect(
            applyManagedWrites({
                vaultRoot,
                contentDir,
                kind: 'merge',
                operationId: 'op-interrupt',
                writes,
                onAfterFileWrite: (index) => {
                    if (index === 0) throw new Error('simulated crash after file 1');
                },
            }),
        ).rejects.toThrow('simulated crash after file 1');

        // Incomplete manifest is visible to read paths
        const incomplete = await listIncompleteOperations(vaultRoot);
        expect(incomplete.map((m) => m.operationId)).toEqual(['op-interrupt']);
        expect(readFileSync(join(contentDir, 'a.md'), 'utf8')).toBe('a1\n');
        expect(readFileSync(join(contentDir, 'b.md'), 'utf8')).toBe('b0\n');

        // Recovery converges remaining targets and skips already-applied a.md
        const recovered = await recoverOperation({ vaultRoot, operationId: 'op-interrupt' });
        expect(recovered.status).toBe('completed');
        expect(recovered.skippedAlreadyApplied).toEqual(['a.md']);
        expect(recovered.applied).toEqual(['b.md', 'c.md']);
        expect(readFileSync(join(contentDir, 'a.md'), 'utf8')).toBe('a1\n');
        expect(readFileSync(join(contentDir, 'b.md'), 'utf8')).toBe('b1\n');
        expect(readFileSync(join(contentDir, 'c.md'), 'utf8')).toBe('c1\n');
        expect(await listIncompleteOperations(vaultRoot)).toEqual([]);
    });

    it('prunes preimage payloads once an operation completes and keeps them while recovery is possible', async () => {
        const { vaultRoot, contentDir } = makeVault({ 'a.md': 'a0\n', 'b.md': 'b0\n' });
        const opDir = join(vaultRoot, '.kk', 'wiki', 'operations', 'op-complete');

        await applyManagedWrites({
            vaultRoot,
            contentDir,
            kind: 'merge',
            operationId: 'op-complete',
            writes: [
                { path: 'a.md', content: 'a1\n', preimageSha256: sha256Hex('a0\n') },
                { path: 'b.md', content: 'b1\n', preimageSha256: sha256Hex('b0\n') },
            ],
        });

        // Completed: the manifest stays as audit evidence, the preimages are dead weight.
        expect(readdirSync(opDir).sort()).toEqual(['manifest.json']);
        const manifest = JSON.parse(readFileSync(join(opDir, 'manifest.json'), 'utf8'));
        expect(manifest.status).toBe('completed');
        expect(manifest.targets.map((t: { path: string }) => t.path)).toEqual(['a.md', 'b.md']);

        // Interrupted: the payloads are what recovery replays from, so they must survive.
        await expect(
            applyManagedWrites({
                vaultRoot,
                contentDir,
                kind: 'merge',
                operationId: 'op-unfinished',
                writes: [
                    { path: 'a.md', content: 'a2\n', preimageSha256: sha256Hex('a1\n') },
                    { path: 'b.md', content: 'b2\n', preimageSha256: sha256Hex('b1\n') },
                ],
                onAfterFileWrite: (index) => {
                    if (index === 0) throw new Error('simulated crash after file 1');
                },
            }),
        ).rejects.toThrow('simulated crash after file 1');
        const unfinishedDir = join(vaultRoot, '.kk', 'wiki', 'operations', 'op-unfinished');
        expect(readdirSync(unfinishedDir).sort()).toEqual(['manifest.json', 'payload-0.md', 'payload-1.md']);
    });

    it('refuses recovery when a human edited a target after interruption and retains manifest', async () => {
        const { vaultRoot, contentDir } = makeVault({ 'a.md': 'a0\n', 'b.md': 'b0\n' });
        await expect(
            applyManagedWrites({
                vaultRoot,
                contentDir,
                kind: 'merge',
                operationId: 'op-human-edit',
                writes: [
                    { path: 'a.md', content: 'a1\n', preimageSha256: sha256Hex('a0\n') },
                    { path: 'b.md', content: 'b1\n', preimageSha256: sha256Hex('b0\n') },
                ],
                onAfterFileWrite: (index) => {
                    if (index === 0) throw new Error('crash');
                },
            }),
        ).rejects.toThrow('crash');

        // Human edits b.md before recovery runs
        writeFileSync(join(contentDir, 'b.md'), 'human-protected-edit\n');
        const recovered = await recoverOperation({ vaultRoot, operationId: 'op-human-edit' });
        expect(recovered.status).toBe('conflicted');
        expect(recovered.conflicts.map((c) => c.path)).toEqual(['b.md']);
        expect(readFileSync(join(contentDir, 'b.md'), 'utf8')).toBe('human-protected-edit\n');
        // Manifest retained as conflicted
        expect((await listIncompleteOperations(vaultRoot)).map((m) => m.operationId)).toEqual(['op-human-edit']);
    });
});
