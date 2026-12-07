/** The G861 cutover gate (task 0499 R1): fail closed, name every unmet condition. */
import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkCutoverReadiness, G86_EVIDENCE_PATH, G86_TASKS, spurTaskStatus } from '../../src/desk/readiness';
import { cleanupEnv, fs, tempDir } from './helpers';

afterAll(cleanupEnv);

function projectWithEvidence(status: string | null): string {
    const projectPath = tempDir('kk-desk-ready-');
    if (status === null) return projectPath;
    const dir = join(projectPath, '.spur/run/e2e');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'G86-desk-e2e.json'), JSON.stringify({ schemaVersion: 1, status }));
    return projectPath;
}

const allDone = async (): Promise<string> => 'done';

describe('checkCutoverReadiness', () => {
    it('is ready when every G86 task is done and the artifact records PASS', async () => {
        const projectPath = projectWithEvidence('PASS');
        const result = await checkCutoverReadiness({ projectPath, fs, taskStatus: allDone });
        expect(result.ready).toBe(true);
        expect(result.checks.map((check) => check.id)).toEqual(['tasks', 'evidence']);
        expect(await fs.readFile(join(projectPath, G86_EVIDENCE_PATH))).toContain('PASS');
    });

    it('refuses when a task is not done, naming it', async () => {
        const projectPath = projectWithEvidence('PASS');
        const result = await checkCutoverReadiness({
            projectPath,
            fs,
            taskStatus: async (wbs) => (wbs === '0497' ? 'wip' : 'done'),
        });
        expect(result.ready).toBe(false);
        expect(result.checks[0]?.detail).toContain('0497:wip');
    });

    it('refuses when the artifact is missing, failed or malformed', async () => {
        const missing = await checkCutoverReadiness({
            projectPath: projectWithEvidence(null),
            fs,
            taskStatus: allDone,
        });
        expect(missing.ready).toBe(false);
        expect(missing.checks[1]?.detail).toContain('missing acceptance evidence');

        const failing = await checkCutoverReadiness({
            projectPath: projectWithEvidence('FAIL'),
            fs,
            taskStatus: allDone,
        });
        expect(failing.ready).toBe(false);
        expect(failing.checks[1]?.detail).toContain('records FAIL');

        const malformedPath = projectWithEvidence(null);
        mkdirSync(join(malformedPath, '.spur/run/e2e'), { recursive: true });
        writeFileSync(join(malformedPath, G86_EVIDENCE_PATH), 'not json');
        const malformed = await checkCutoverReadiness({ projectPath: malformedPath, fs, taskStatus: allDone });
        expect(malformed.ready).toBe(false);
        expect(malformed.checks[1]?.detail).toContain('not readable JSON');
    });

    it('treats an unreadable task as not done rather than throwing', async () => {
        const projectPath = projectWithEvidence('PASS');
        const result = await checkCutoverReadiness({
            projectPath,
            fs,
            taskStatus: async (wbs) => {
                if (wbs === '0494') throw new Error('corpus unavailable');
                return 'done';
            },
        });
        expect(result.ready).toBe(false);
        expect(result.checks[0]?.detail).toContain('0494:unreadable');
    });

    it('defaults to the five G86 tasks and honours an explicit set', async () => {
        expect(G86_TASKS).toEqual(['0494', '0495', '0496', '0497', '0498']);
        const seen: string[] = [];
        await checkCutoverReadiness({
            projectPath: projectWithEvidence('PASS'),
            fs,
            tasks: ['0494'],
            taskStatus: async (wbs) => {
                seen.push(wbs);
                return 'done';
            },
        });
        expect(seen).toEqual(['0494']);
    });
});

describe('spurTaskStatus', () => {
    it('reads the status through the CLI and fails on a non-zero exit', async () => {
        const reader = spurTaskStatus({
            executor: {
                run: async () => ({ exitCode: 0, stdout: JSON.stringify({ status: 'done' }), stderr: '' }),
            } as never,
        });
        expect(await reader('0494')).toBe('done');

        const failing = spurTaskStatus({
            executor: { run: async () => ({ exitCode: 2, stdout: '', stderr: 'boom' }) } as never,
        });
        await expect(failing('0494')).rejects.toThrow(/exited 2/);
    });
});
