import { describe, expect, it } from 'bun:test';
import type { ProcessRunner } from '../../src/desk/agent';
import { createSpurWorkflowRunner } from '../../src/desk/runs';

function fakeRunner(result: { exitCode: number; stdout: string; stderr: string }) {
    const calls: { command: string; args: string[]; timeout: number }[] = [];
    const executor: ProcessRunner = {
        run: async (input) => {
            calls.push(input);
            return result;
        },
    };
    return { calls, executor };
}

describe('createSpurWorkflowRunner (G866 R5)', () => {
    it('forwards a confirm answer as --answer and reports the run status', async () => {
        const fake = fakeRunner({ exitCode: 0, stdout: '{"runId":"run-7","status":"running"}', stderr: '' });
        const runner = createSpurWorkflowRunner({ bin: 'spur-test', executor: fake.executor });
        const resumed = await runner.continue({ runId: 'run-7', answer: 'yes' });
        expect(resumed).toEqual({ runId: 'run-7', status: 'running' });
        expect(fake.calls[0]?.command).toBe('spur-test');
        expect(fake.calls[0]?.args).toEqual([
            'workflow',
            'continue',
            'run-7',
            '--yes',
            '--no-logo',
            '--json',
            '--answer',
            'yes',
        ]);
    });

    it('forwards free text as --answer-text and keeps the dispatched run id when the reply omits it', async () => {
        const fake = fakeRunner({ exitCode: 0, stdout: '{"status":"paused"}', stderr: '' });
        const runner = createSpurWorkflowRunner({ executor: fake.executor });
        const resumed = await runner.continue({ runId: 'run-8', answerText: 'shorter take' });
        expect(resumed).toEqual({ runId: 'run-8', status: 'paused' });
        expect(fake.calls[0]?.args).toContain('--answer-text');
        expect(fake.calls[0]?.args.at(-1)).toBe('shorter take');
    });

    it('throws a named error when the CLI refuses the resume', async () => {
        const fake = fakeRunner({ exitCode: 1, stdout: '', stderr: 'work-item receipt could not be read' });
        const runner = createSpurWorkflowRunner({ executor: fake.executor });
        await expect(runner.continue({ runId: 'run-9', answer: 'yes' })).rejects.toThrow(
            /kk\.desk\.runs\.continue_failed: spur workflow continue exited 1/,
        );
    });
});
