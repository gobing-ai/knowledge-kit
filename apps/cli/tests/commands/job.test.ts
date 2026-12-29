import { afterAll, describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';
import { requestHash, submitJob } from '../../src/job';
import { main } from '../../src/main';
import { captureOutput } from '../capture';

/**
 * 0464 R1/R2/R6 — the `kk job` external-job contract at the argv and function seams.
 *
 * The heavy E2E (`job.heavy.test.ts`) owns real detached supervisors, real Colab subprocesses and
 * the Spur daemon. These tests cover the contract that must hold before any spawn: one JSON object
 * per public call, exit 2 for caller errors, one submitter per key, and a cancel that reconciles
 * instead of resubmitting.
 */

const tempDirs: string[] = [];
function tempWorks(): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-job-')));
    tempDirs.push(dir);
    return dir;
}

afterAll(() => {
    for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

/** Run `kk …` in-process, returning the exit code plus the captured stdout/stderr. */
async function run(args: string[]): Promise<{ code: number; out: string; err: string }> {
    const capture = captureOutput();
    try {
        const code = await main(['node', 'kk', ...args]);
        return { code, out: capture.read(), err: capture.readErr() };
    } finally {
        capture.restore();
    }
}

/** A request payload the executor contract accepts (the shape only matters for hashing here). */
function writeRequest(worksDir: string): string {
    const path = join(worksDir, 'request.json');
    createNodeFileSystem().writeFile(path, JSON.stringify({ topic: 'daily', run: 1 }));
    return path;
}

/** Every public call must leave exactly one parseable JSON object on stdout. */
function onlyJsonObject(out: string): Record<string, unknown> {
    const trimmed = out.trim();
    const first = trimmed.indexOf('{');
    const last = trimmed.lastIndexOf('}');
    expect(first).toBeGreaterThanOrEqual(0);
    expect(trimmed.slice(0, first).trim()).toBe('');
    expect(trimmed.slice(last + 1).trim()).toBe('');
    return JSON.parse(trimmed.slice(first, last + 1)) as Record<string, unknown>;
}

describe('kk job — argv surface', () => {
    it('prints exactly one JSON object for a submit that fails after the store exists', async () => {
        const works = tempWorks();
        const request = writeRequest(works);
        const output = join(works, 'content.json');
        // Seed the row through the function seam so the argv call exercises only the mismatch path.
        await submitJob({
            kind: 'video-gen',
            requestPath: request,
            outputPath: output,
            worksDir: works,
            key: 'shared-key',
            deps: { spawnSupervisor: () => process.pid },
        });
        createNodeFileSystem().writeFile(join(works, 'other.json'), '{"different":true}');
        const result = await run([
            'job',
            'submit',
            'video-gen',
            '--in',
            request,
            '--out',
            join(works, 'other.json'),
            '--works-dir',
            works,
        ]);
        expect(result.code).toBe(2);
        expect(onlyJsonObject(result.out).error).toContain('kk.job.submit.failed');
        expect(result.err).toContain('kk.job.submit.failed');
    });

    it('exits nonzero and names the reason when __supervise cannot find the job', async () => {
        const works = tempWorks();
        // Supervision normally runs as a spawned child, so this is the only in-process proof that
        // the hidden verb reports a supervisor failure instead of exiting 0 (R6).
        const result = await run([
            'job',
            '__supervise',
            'video-gen',
            'missing-job',
            '--works-dir',
            works,
            '--token',
            'nonce',
        ]);
        expect(result.code).toBe(1);
        expect(result.err).toContain('kk.job.supervise.failed');
    });

    it('agent mode refuses misplaced args with exit-0 JSON and operator mode keeps exit 2', async () => {
        const works = tempWorks();
        const configFile = join(works, 'agent-config.yaml');
        writeFileSync(configFile, `works_dir: ${works}\n`);
        const previous = process.env.KK_CONFIG;
        process.env.KK_CONFIG = configFile;
        try {
            const refused = async (args: string[]) => {
                const result = await run(args);
                expect(result.code, result.err).toBe(0);
                return onlyJsonObject(result.out);
            };
            expect((await refused(['job', 'submit', 'voice', '--agent', '--json', '--kind', 'voice'])).status).toBe(
                'refused',
            );
            expect(
                (
                    await refused([
                        'job',
                        'submit',
                        '--agent',
                        '--json',
                        '--kind',
                        'voice',
                        '--key',
                        'k',
                        '--text',
                        't',
                        '--in',
                        'x',
                    ])
                ).status,
            ).toBe('refused');
            expect(
                (await refused(['job', 'submit', '--agent', '--json', '--kind', 'voice', '--key', 'k', '--text', 't']))
                    .error,
            ).toContain('engine');
            expect(
                (await refused(['job', 'status', 'voice', 'id', '--agent', '--json', '--kind', 'voice'])).status,
            ).toBe('refused');
            expect(
                (
                    await refused([
                        'job',
                        'status',
                        '--agent',
                        '--json',
                        '--kind',
                        'voice',
                        '--job-id',
                        'nope',
                        '--works-dir',
                        works,
                    ])
                ).status,
            ).toBe('refused');
            expect(
                (await refused(['job', 'status', '--agent', '--json', '--kind', 'voice', '--job-id', 'nope'])).error,
            ).toContain('unknown agent');
            expect((await refused(['job', 'cancel', 'voice', 'id', '--agent', '--json'])).status).toBe('refused');
            expect(
                (await refused(['job', 'cancel', '--agent', '--json', '--kind', 'voice', '--job-id', 'nope'])).error,
            ).toContain('unknown agent');
        } finally {
            if (previous === undefined) delete process.env.KK_CONFIG;
            else process.env.KK_CONFIG = previous;
        }

        // Operator mode errors stay exit 2 and name the missing pieces.
        const missingKind = await run(['job', 'submit', '--in', join(works, 'request.json')]);
        expect(missingKind.code).toBe(2);
        const missingPaths = await run(['job', 'submit', 'video-gen']);
        expect(missingPaths.code).toBe(2);
        expect(onlyJsonObject(missingPaths.out).error).toContain('operator mode needs');
        const missingStatus = await run(['job', 'status']);
        expect(missingStatus.code).toBe(2);
        const missingCancel = await run(['job', 'cancel']);
        expect(missingCancel.code).toBe(2);
    });

    it('hashes the request payload deterministically', () => {
        const hash = (text: string) => `sha256:${createHash('sha256').update(text).digest('hex')}`;
        expect(requestHash('{"a":1}')).toBe(hash('{"a":1}'));
        expect(requestHash('{"a":1}')).not.toBe(requestHash('{"a":2}'));
    });
});
