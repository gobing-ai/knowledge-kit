import { describe, expect, it } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deskRunnersFromAgent, extractJson, runImageGenExecutor, spurAgentRunner } from '../../src/desk/agent';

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
            if (prompt.includes('Judge this article')) return { verdict: 'NEEDS_REVISION', findings: ['tighten'] };
            if (prompt.includes('Translate and adapt')) return { title: 'T-zh', body: 'B-zh' };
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

    it('renders images through the injected image seam, never through the agent', async () => {
        const asked: string[] = [];
        const withImage = deskRunnersFromAgent(agent, {
            image: async (input) => {
                asked.push(`${input.job ?? 'illustration'}:${input.prompt}`);
                return new Uint8Array([1, 2, 3]);
            },
        });
        const bytes = await withImage.produce.image({ prompt: 'a lamp', filename: 'cover-raw.png', job: 'cover' });
        expect([...bytes]).toEqual([1, 2, 3]);
        await withImage.revise.image?.({ prompt: 'a cable', filename: 'figure-1.png' });
        expect(asked).toEqual(['cover:a lamp', 'illustration:a cable']);
    });

    it('judges and adapts through the agent with validated verdicts', async () => {
        const judge = await runners.judge.judge({ skill: 'content-judge', title: 'T', body: 'B' });
        expect(judge.verdict).toBe('NEEDS_REVISION');
        const adapted = await runners.adapt.adapt({ title: 'T', body: 'B', locale: 'zh-CN' });
        expect(adapted).toEqual({ title: 'T-zh', body: 'B-zh' });
    });
});

describe('runImageGenExecutor (0511 R2 — images go through the generator plugin)', () => {
    function fakeExecutor(
        behaviour: (input: { command: string; args: string[] }) => {
            exitCode: number;
            stdout?: string;
            stderr?: string;
        },
        onRun?: (input: { command: string; args: string[] }) => void,
    ) {
        return {
            async run(input: { command: string; args: string[]; timeout: number }) {
                onRun?.(input);
                const answer = behaviour(input);
                return { stdout: '', stderr: '', ...answer, exitCode: answer.exitCode };
            },
        };
    }

    it('renders through `kk executor run image-gen` and returns the artefact bytes', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'kk-desk-image-test-'));
        try {
            const artifact = join(dir, 'out.png');
            writeFileSync(artifact, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
            const seen: string[][] = [];
            const render = runImageGenExecutor({
                bin: 'kk-test',
                executor: fakeExecutor(
                    (input) => {
                        const out = input.args[input.args.indexOf('--out') + 1] as string;
                        writeFileSync(out, JSON.stringify({ body: '', metadata: { images: [{ path: artifact }] } }));
                        return { exitCode: 0 };
                    },
                    (input) => seen.push([input.command, ...input.args]),
                ),
            });
            const bytes = await render({ prompt: 'a lamp', filename: 'cover-raw.png', job: 'cover' });
            expect([...bytes]).toEqual([0x89, 0x50, 0x4e, 0x47]);
            expect(seen[0]?.slice(0, 6)).toEqual([
                'kk-test',
                'executor',
                'run',
                'image-gen',
                '--in',
                seen[0]?.[5] as string,
            ]);
            expect(seen[0]).toContain('--out');
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it('carries the chosen job, format and style into the image-gen envelope (0513 R2)', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'kk-desk-image-test-'));
        try {
            const artifact = join(dir, 'out.png');
            writeFileSync(artifact, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
            const envelopes: { metadata: Record<string, unknown> }[][] = [];
            const render = runImageGenExecutor({
                executor: fakeExecutor((input) => {
                    const inPath = input.args[input.args.indexOf('--in') + 1] as string;
                    envelopes.push(JSON.parse(readFileSync(inPath, 'utf8')));
                    const out = input.args[input.args.indexOf('--out') + 1] as string;
                    writeFileSync(out, JSON.stringify({ body: '', metadata: { images: [{ path: artifact }] } }));
                    return { exitCode: 0 };
                }),
            });
            await render({ prompt: 'a lamp', filename: 'free-1.png', job: 'free', format: 'poster', style: 'ink' });
            await render({ prompt: 'a lamp', filename: 'figure-1.png', job: 'illustration' });

            expect(envelopes[0]?.[0]?.metadata).toEqual({
                imageGen: { job: 'free', format: 'poster', style: 'ink', extra: 'a lamp', outputStem: 'free-1' },
            });
            // Only the illustration branch carries an anchor plan; its format defaults to the job's own preset.
            expect(envelopes[1]?.[0]?.metadata).toEqual({
                imageGen: { job: 'illustration', format: 'illustration', extra: 'a lamp', outputStem: 'figure-1' },
                positions: ['a lamp'],
            });
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it('fails loud when the executor exits non-zero or writes no artefact path', async () => {
        const failing = runImageGenExecutor({
            executor: fakeExecutor(() => ({ exitCode: 2, stderr: 'provider refused' })),
        });
        await expect(failing({ prompt: 'p', filename: 'f.png' })).rejects.toThrow(
            /image-gen exited 2: provider refused/,
        );

        const empty = runImageGenExecutor({
            executor: fakeExecutor((input) => {
                const out = input.args[input.args.indexOf('--out') + 1] as string;
                writeFileSync(out, JSON.stringify({ body: '', metadata: {} }));
                return { exitCode: 0 };
            }),
        });
        await expect(empty({ prompt: 'p', filename: 'f.png' })).rejects.toThrow(/no artefact path/);
    });
});
