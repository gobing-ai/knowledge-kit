import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defaultComputationIo } from '../src/computation-io';

const dirs: string[] = [];
afterEach(() => {
    while (dirs.length > 0) {
        const d = dirs.pop();
        if (d) rmSync(d, { recursive: true, force: true });
    }
});

describe('computation-io (task 0486)', () => {
    test('acquires and releases exclusive lock and refuses concurrent holder', async () => {
        const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-comp-io-')));
        dirs.push(dir);
        const lock = await defaultComputationIo.acquireLock(dir, 'owner1', 'op1');
        await expect(defaultComputationIo.acquireLock(dir, 'owner2', 'op2')).rejects.toThrow(/Computation lock held/);
        await lock.release();
        await defaultComputationIo.writeAtomicSync(join(dir, 'a.txt'), 'ok');
    });
});
