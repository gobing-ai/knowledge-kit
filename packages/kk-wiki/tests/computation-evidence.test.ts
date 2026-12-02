import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readVaultId, revokeComputation } from '../src/computation-evidence';

const dirs: string[] = [];
afterEach(() => {
    while (dirs.length > 0) {
        const d = dirs.pop();
        if (d) rmSync(d, { recursive: true, force: true });
    }
});

describe('computation-evidence (task 0486)', () => {
    test('returns null vaultId before admission and idempotently revokes missing admission', async () => {
        const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-comp-ev-')));
        dirs.push(dir);
        const { createNodeFileSystem } = await import('@gobing-ai/ts-runtime');
        expect(await readVaultId(dir, createNodeFileSystem())).toBeNull();
        expect(await revokeComputation({ vaultRoot: dir, pagePath: 'missing.md' })).toEqual({
            revoked: true,
            approvalEpoch: 0,
        });
    });
});
