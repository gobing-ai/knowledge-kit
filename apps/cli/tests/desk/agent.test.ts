import { describe, expect, it } from 'bun:test';
import { deskRunnersFromAgent, extractJson, spurAgentRunner } from '../../src/desk/agent';

describe('extractJson', () => {
    it('reads a bare object, a fenced block, and an object followed by prose', () => {
        expect(extractJson('{"a":1}')).toEqual({ a: 1 });
        expect(extractJson('here you go:\n```json\n{"a":2}\n```\ndone')).toEqual({ a: 2 });
        expect(extractJson('{"a":3} that is all')).toEqual({ a: 3 });
        expect(extractJson('[{"a":4}]')).toEqual([{ a: 4 }]);
    });

    it('fails loud when the answer carries no JSON', () => {
        expect(() => extractJson('no json here')).toThrow(/no JSON/);
    });
});

describe('spurAgentRunner', () => {
    it('shells the agent and parses its JSON, and surfaces a non-zero exit', async () => {
        const calls: string[][] = [];
        const runner = spurAgentRunner({
            executor: {
                run: async (options: { args: string[] }) => {
                    calls.push(options.args);
                    return { exitCode: 0, stdout: '{"ok":true}', stderr: '' };
                },
            } as never,
        });
        expect(await runner.run({ skill: 'kk:desk-authoring', prompt: 'p' })).toEqual({ ok: true });
        expect(calls[0]?.slice(0, 3)).toEqual(['agent', 'run', 'kk:desk-authoring']);
        // Prose answers bypass the JSON parser entirely.
        expect(await runner.runText({ skill: 'x', prompt: 'p' })).toBe('{"ok":true}');

        const failing = spurAgentRunner({
            executor: { run: async () => ({ exitCode: 3, stdout: '', stderr: 'boom' }) } as never,
        });
        await expect(failing.run({ skill: 'x', prompt: 'p' })).rejects.toThrow(/exited 3: boom/);
        await expect(failing.runText({ skill: 'x', prompt: 'p' })).rejects.toThrow(/exited 3: boom/);
    });
});

describe('deskRunnersFromAgent', () => {
    const agent = {
        runText: async ({ prompt }: { skill: string; prompt: string }) =>
            prompt.includes('Draft the section') ? 'section body' : 'plain answer',
        run: async ({ prompt }: { skill: string; prompt: string }) => {
            if (prompt.includes('Produce ONE article plan')) {
                return {
                    title: 'T',
                    coverText: 'c',
                    facts: ['a', 'b', 'c'],
                    outline: ['H1', 'H2', 'H3'],
                    cover: 'cv',
                    images: [],
                };
            }
            if (prompt.includes('Revise the article surgically')) return { patches: [{ find: 'a', replace: 'b' }] };
            if (prompt.includes('Extract a reusable style card')) return { name: 'S', tone: 'dry' };
            if (prompt.includes('Draft the section')) return 'section body';
            return { path: '' };
        },
    };
    const runners = deskRunnersFromAgent(agent);

    it('routes plan, draft, revise and style prompts to the right contracts', async () => {
        const plan = await runners.produce.plan({
            item: { title: 'T', body: '' } as never,
            voice: 'terse',
        });
        expect(plan).toMatchObject({ title: 'T' });
        expect(await runners.produce.draft({ plan: plan as never, section: 'H1', voice: '' })).toBe('section body');
        expect(await runners.revise.revise({ body: 'a', message: 'm' })).toEqual({
            patches: [{ find: 'a', replace: 'b' }],
        });
        expect(await runners.style.extract({ samples: ['x'], locale: 'en' })).toEqual({ name: 'S', tone: 'dry' });
    });

    it('refuses an image answer with no path', async () => {
        await expect(runners.produce.image({ prompt: 'p', filename: 'f.png' })).rejects.toThrow(/no path/);
    });
});
