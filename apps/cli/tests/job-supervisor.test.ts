import { afterAll, describe, expect, it } from 'bun:test';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '@gobing-ai/kk-store';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';
import { resolveJobWorkspace, submitVideoJob } from '../src/job';
import { outputIsFresh, SUPERVISOR_NOT_OWNER, superviseVideoJob } from '../src/job-supervisor';

/** 0464 R3 — supervisor ownership refusal and the fresh-output rule. */

const dirs: string[] = [];
function tempDir(): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-job-sup-')));
    dirs.push(dir);
    return dir;
}
afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe('supervisor ownership and output freshness', () => {
    async function seed(works: string, key: string) {
        const fs = createNodeFileSystem();
        const request = join(works, 'request.json');
        await fs.writeFile(request, '{"topic":"t"}');
        const output = join(works, 'content.json');
        const { jobId } = await submitVideoJob({
            requestPath: request,
            outputPath: output,
            worksDir: works,
            key,
            deps: { spawnSupervisor: () => 4321 },
        });
        return { jobId, output };
    }

    it('refuses a supervisor whose token does not own the job', async () => {
        const works = tempDir();
        const { jobId } = await seed(works, 'k-token');
        const code = await superviseVideoJob({ jobId, worksDir: works, token: 'wrong-token' });
        expect(code).toBe(SUPERVISOR_NOT_OWNER);

        // Nothing was started: the row is still pending with the submitter's pid.
        const store = await openStore({ path: resolveJobWorkspace(works, 'video-gen').storePath });
        try {
            const row = await store.externalJobs.findByJobId(jobId);
            expect(row?.state).toBe('pending');
            expect(row?.supervisorPid).toBe(4321);
        } finally {
            await store.close();
        }
    });

    it('accepts only a fresh, parseable output as evidence of success', async () => {
        const works = tempDir();
        const { jobId, output } = await seed(works, 'k-fresh');
        const fs = createNodeFileSystem();
        const store = await openStore({ path: resolveJobWorkspace(works, 'video-gen').storePath });
        try {
            const row = await store.externalJobs.findByJobId(jobId);
            if (row === undefined) throw new Error('seeded job missing');

            // Missing output.
            expect(await outputIsFresh(fs, row)).toBe(false);
            // Present but unparseable.
            await fs.writeFile(output, 'not json');
            expect(await outputIsFresh(fs, row)).toBe(false);
            // Present and parseable but EMPTY.
            await fs.writeFile(output, '{}');
            expect(await outputIsFresh(fs, row)).toBe(false);
            // Present, parseable and non-empty.
            await fs.writeFile(output, '{"body":"ok"}');
            expect(await outputIsFresh(fs, row)).toBe(true);
            // Present, parseable, but written BEFORE the job started: the stale-render case.
            const stale = { ...row, startedAt: Date.now() + 60_000 };
            expect(await outputIsFresh(fs, stale)).toBe(false);
        } finally {
            await store.close();
        }
    });
});
