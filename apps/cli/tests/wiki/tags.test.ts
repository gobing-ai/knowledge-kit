import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { acquireVaultLock } from '@gobing-ai/kk-wiki';
import { createNodeFileSystem, type FileSystem } from '@gobing-ai/ts-runtime';
import { runTag } from '../../src/wiki/tags';

/**
 * Feature I7 / ADR-068 (task 0493 R4): the two write-safety paths of `kk wiki tag` that a
 * green-path CLI test cannot force — a preimage race and a held vault lock.
 *
 * The wrapper only interleaves a raw-file edit; `applyManagedWrites`, `renderPage` and the real
 * lock are the production ones.
 */

const dirs: string[] = [];
afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

const PAGE = '---\ntitle: Alpha\ntype: concept\ntags:\n  - old\nupdated_at: 2026-11-10\n---\n\nbody line   \n\n\ntail';

function vault(): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-wiki-tag-safe-')));
    dirs.push(dir);
    mkdirSync(join(dir, 'content'), { recursive: true });
    writeFileSync(join(dir, 'content', 'a.md'), PAGE);
    return dir;
}

/** Reads pass through; the first read of the target page writes an interleaved edit to disk. */
function racingFileSystem(targetPath: string, interleave: string): FileSystem {
    const base = createNodeFileSystem();
    let reads = 0;
    return {
        ...base,
        readFile: async (path: string) => {
            const text = await base.readFile(path);
            // Read 1 is the index build, read 2 is the planning read the preimage digest comes from.
            if (path.endsWith(targetPath) && ++reads === 2) await base.writeFile(path, interleave);
            return text;
        },
    } as FileSystem;
}

describe('kk wiki tag write safety', () => {
    it('exits 1 on a preimage race and keeps the intervening bytes', async () => {
        const dir = vault();
        const interleaved = '---\ntitle: Alpha\ntype: concept\nupdated_at: 2026-12-01\n---\n\noperator edit\n';
        const outcome = await runTag({
            cwd: dir,
            env: {},
            target: 'a.md',
            tags: ['agent-skills'],
            apply: true,
            fileSystem: racingFileSystem('content/a.md', interleaved),
        });
        expect(outcome.code).toBe(1);
        const payload = outcome.payload as { error: string; operationId?: string; conflicts?: unknown[] };
        expect(payload.operationId).toBeString();
        expect(payload.conflicts?.length).toBe(1);
        expect(readFileSync(join(dir, 'content', 'a.md'), 'utf8')).toBe(interleaved);
    });

    it('exits 1 when another operation holds the vault lock', async () => {
        const dir = vault();
        const handle = await acquireVaultLock(dir, 'test-holder', 'op-held');
        try {
            const outcome = await runTag({ cwd: dir, env: {}, target: 'a.md', tags: ['agent-skills'], apply: true });
            expect(outcome.code).toBe(1);
            expect((outcome.payload as { error: string }).error).toContain('lock');
            expect(readFileSync(join(dir, 'content', 'a.md'), 'utf8')).toBe(PAGE);
        } finally {
            await handle.release();
        }
    });
});
