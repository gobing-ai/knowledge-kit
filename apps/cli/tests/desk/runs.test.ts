import { afterAll, describe, expect, it } from 'bun:test';
import { join } from 'node:path';
import type { ProcessRunner } from '../../src/desk/agent';
import {
    createSpurWorkflowLauncher,
    createSpurWorkflowRunner,
    launchDeskGeneration,
    type WorkflowLauncher,
} from '../../src/desk/runs';
import { cleanupEnv, openEnv } from './helpers';

afterAll(cleanupEnv);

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

describe('launchDeskGeneration (G866 R4 — async multi-format generation)', () => {
    function fakeLauncher(runId = 'gen-1') {
        const calls: { workflow: string; vars: Record<string, string> }[] = [];
        const launcher: WorkflowLauncher = {
            launch: async (input) => {
                calls.push(input);
                return { runId, status: 'launched' };
            },
        };
        return { calls, launcher };
    }

    it('launches kk-music from the idea file and links the run to a generate production', async () => {
        const env = await openEnv();
        const item = await env.store.createItem({
            title: 'rain song',
            slug: 'rain',
            outputType: 'song',
            sourcePath: '/ideas/rain.md',
        });
        const fake = fakeLauncher('gen-song');
        const result = await launchDeskGeneration(env.store, {
            itemId: item.id,
            worksDir: env.worksDir,
            launcher: fake.launcher,
        });
        expect(fake.calls).toEqual([
            {
                workflow: 'kk-music',
                vars: { topic: '', idea_file: '/ideas/rain.md', format: 'song', works: env.worksDir },
            },
        ]);
        expect(result).toMatchObject({ workflow: 'kk-music', runId: 'gen-song', status: 'launched' });
        const linked = await env.store.findProductionByRunId('gen-song');
        expect(linked).toMatchObject({ id: result.productionId, kind: 'generate', itemId: item.id });
    });

    it('launches kk-solo-podcast from the title when the item has no idea file', async () => {
        const env = await openEnv();
        const item = await env.store.createItem({ title: 'AI weekly', slug: 'ai-weekly', outputType: 'podcast' });
        const fake = fakeLauncher();
        await launchDeskGeneration(env.store, { itemId: item.id, worksDir: env.worksDir, launcher: fake.launcher });
        expect(fake.calls[0]).toEqual({
            workflow: 'kk-solo-podcast',
            vars: {
                topic: 'AI weekly',
                input_file: '',
                work_dir: join(env.worksDir, 'kk-solo-podcast', 'ai-weekly'),
            },
        });
    });

    it('refuses in-process formats, video without a brief and unknown items without launching or writing', async () => {
        const env = await openEnv();
        const article = await env.store.createItem({ title: 'a', outputType: 'article' });
        const video = await env.store.createItem({ title: 'v', outputType: 'video' });
        const fake = fakeLauncher();
        const go = (itemId: string) =>
            launchDeskGeneration(env.store, { itemId, worksDir: env.worksDir, launcher: fake.launcher });
        await expect(go(article.id)).rejects.toThrow(/kk\.desk\.generate\.in_process: .*\/api\/desk\/produce/);
        await expect(go(video.id)).rejects.toThrow(/kk\.desk\.generate\.brief_required/);
        await expect(go('missing')).rejects.toThrow(/kk\.desk\.generate: unknown item 'missing'/);
        expect(fake.calls).toEqual([]);
        expect(await env.store.listProductions(article.id)).toEqual([]);
    });

    it('writes no production when the launch itself fails', async () => {
        const env = await openEnv();
        const item = await env.store.createItem({ title: 's', outputType: 'song' });
        const launcher: WorkflowLauncher = {
            launch: async () => {
                throw new Error('spur down');
            },
        };
        await expect(
            launchDeskGeneration(env.store, { itemId: item.id, worksDir: env.worksDir, launcher }),
        ).rejects.toThrow('spur down');
        expect(await env.store.listProductions(item.id)).toEqual([]);
    });
});

describe('createSpurWorkflowLauncher (G866 R4)', () => {
    it('runs the shipped workflow with --async --json over no-shell argv and returns the run id', async () => {
        const fake = fakeRunner({ exitCode: 0, stdout: 'log line\n{"runId":"run-11"}', stderr: '' });
        const launcher = createSpurWorkflowLauncher({ bin: 'spur-test', executor: fake.executor, packageRoot: '/pkg' });
        const launched = await launcher.launch({ workflow: 'kk-music', vars: { topic: 't' } });
        expect(launched).toEqual({ runId: 'run-11', status: 'launched' });
        expect(fake.calls[0]?.command).toBe('spur-test');
        expect(fake.calls[0]?.args).toEqual([
            'workflow',
            'run',
            '/pkg/plugins/kk/workflows/kk-music.yaml',
            '--vars',
            '{"topic":"t"}',
            '--async',
            '--json',
        ]);
    });

    it('throws a named error when the launch exits nonzero', async () => {
        const fake = fakeRunner({ exitCode: 2, stdout: '', stderr: 'bad vars' });
        const launcher = createSpurWorkflowLauncher({ executor: fake.executor, packageRoot: '/pkg' });
        await expect(launcher.launch({ workflow: 'kk-music', vars: {} })).rejects.toThrow(
            /kk\.desk\.generate\.launch_failed: kk-music launch exited 2: bad vars/,
        );
    });
});
