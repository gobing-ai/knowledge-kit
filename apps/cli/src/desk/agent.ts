import { NodeProcessExecutor } from '@gobing-ai/ts-runtime';
import type { ProduceRunners } from './produce';
import type { ReviseRunners } from './revise';
import type { StyleRunners } from './style-extract';

/**
 * The one model seam for kk-desk (ADR-007: LLM work is not a plugin kind, so it goes through
 * `spur agent run`, never an in-process provider call).
 *
 * Every authoring call is "run this skill over this prompt, return JSON". Tests inject a fake
 * {@link AgentRun}, so no test spawns an agent and no provider is ever called from a suite.
 */

/**
 * One agent invocation: a skill name and a prompt.
 *
 * `run` parses the answer as JSON; `runText` returns the raw prose. Drafting is prose, so it must
 * not go through the JSON parser — a model that answered a paragraph would otherwise be a hard
 * failure (`kk.desk.agent.json: the answer carried no JSON`).
 */
export interface AgentRun {
    run(input: { skill: string; prompt: string }): Promise<unknown>;
    runText(input: { skill: string; prompt: string }): Promise<string>;
}

/** The skills the desk calls (all shipped in `plugins/kk/skills/`). */
export const DESK_SKILLS = {
    authoring: 'kk:desk-authoring',
    judge: 'kk:content-judge',
    safety: 'kk:content-safety',
    unslop: 'kk:taste-unslop',
    adapt: 'kk:article-adapt',
} as const;

/** Extract the first JSON object/array from a model answer (it may wrap it in prose or a fence). */
export function extractJson(text: string): unknown {
    const fenced = /```(?:json)?\s*\n([\s\S]*?)```/i.exec(text);
    const candidate = fenced?.[1]?.trim() ?? text.trim();
    const start = candidate.search(/[[{]/);
    if (start < 0) throw new Error('kk.desk.agent.json: the answer carried no JSON');
    const slice = candidate.slice(start);
    try {
        return JSON.parse(slice) as unknown;
    } catch {
        // Fall back to the longest decodable prefix — a trailing sentence must not lose the object.
        for (let end = slice.length - 1; end > 0; end -= 1) {
            const head = slice.slice(0, end);
            if (!head.endsWith('}') && !head.endsWith(']')) continue;
            try {
                return JSON.parse(head) as unknown;
            } catch {}
        }
        throw new Error('kk.desk.agent.json: the answer was not valid JSON');
    }
}

/** A runner that shells `spur agent run <skill> --prompt <text>` and parses its JSON. */
export function spurAgentRunner(
    options: { bin?: string; executor?: NodeProcessExecutor; timeoutMs?: number } = {},
): AgentRun {
    const executor = options.executor ?? new NodeProcessExecutor();
    const bin = options.bin ?? 'spur';
    async function invoke(skill: string, prompt: string): Promise<string> {
        const result = await executor.run({
            command: bin,
            args: ['agent', 'run', skill, '--prompt', prompt, '--json'],
            timeout: options.timeoutMs ?? 600_000,
        });
        if (result.exitCode !== 0) {
            throw new Error(
                `kk.desk.agent.failed: ${skill} exited ${result.exitCode}: ${result.stderr.trim().slice(0, 400)}`,
            );
        }
        return result.stdout;
    }
    return {
        async runText({ skill, prompt }) {
            return (await invoke(skill, prompt)).trim();
        },
        async run({ skill, prompt }) {
            return extractJson(await invoke(skill, prompt));
        },
    };
}

/** The plan contract the authoring skill must answer with (mirrors `DeskPlanSchema`). */
function planPrompt(title: string, body: string, voice: string): string {
    return [
        `Produce ONE article plan for the item titled "${title}".`,
        'Answer with JSON only: {"title","coverText","facts":[3-6],"outline":[3-5],"cover","images":[{"anchor","caption","prompt"}]}',
        'Each outline entry must be an H2 claim, and each image anchor must equal one outline entry.',
        voice === '' ? '' : `Voice contract:\n${voice}`,
        body === '' ? '' : `Existing material:\n${body.slice(0, 6000)}`,
    ]
        .filter((line) => line !== '')
        .join('\n\n');
}

/**
 * Adapt an {@link AgentRun} to the three desk runner seams: production, revision and style
 * extraction. Each adapter owns only its prompt and its JSON contract; the skill owns the judgement.
 *
 * @param agent - the agent seam (real `spur agent run` or a test fake).
 */
export function deskRunnersFromAgent(agent: AgentRun): {
    produce: ProduceRunners;
    revise: ReviseRunners;
    style: StyleRunners;
} {
    return {
        produce: {
            plan: ({ item, voice }) =>
                agent.run({ skill: DESK_SKILLS.authoring, prompt: planPrompt(item.title, item.body, voice) }),
            draft: async ({ plan, section, voice }) => {
                const answer = await agent.runText({
                    skill: DESK_SKILLS.authoring,
                    prompt: [
                        `Draft the section "${section}" of the article "${plan.title}".`,
                        `Shared facts (restate, never invent): ${plan.facts.join(' | ')}`,
                        `Full outline: ${plan.outline.join(' | ')}`,
                        'Answer with the section body in Markdown, no heading, no summary paragraph.',
                        voice === '' ? '' : `Voice contract:\n${voice}`,
                    ]
                        .filter((line) => line !== '')
                        .join('\n\n'),
                });
                return typeof answer === 'string' ? answer : ((answer as { body?: string }).body ?? '');
            },
            image: async ({ prompt }) => {
                const answer = await agent.run({
                    skill: 'kk:image-gen',
                    prompt: `Render one figure (no text in the image): ${prompt}. Answer with {"path"} pointing at the written file.`,
                });
                const path = (answer as { path?: string }).path;
                if (typeof path !== 'string' || path.trim() === '') {
                    throw new Error('kk.desk.image.invalid: the runner returned no path');
                }
                return new Uint8Array(await Bun.file(path).arrayBuffer());
            },
        },
        revise: {
            revise: ({ body, message, quote }) =>
                agent.run({
                    skill: DESK_SKILLS.authoring,
                    prompt: [
                        'Revise the article surgically. Answer with JSON only:',
                        '{"patches":[{"find","replace"}],"title"?,"coverText"?,"imagePrompts"?{anchor:prompt}}',
                        'Each "find" must appear exactly once in the article. Never return a rewritten article.',
                        `Instruction: ${message}`,
                        quote === undefined ? '' : `Confine edits to this passage: ${quote}`,
                        `Article:\n${body.slice(0, 20_000)}`,
                    ]
                        .filter((line) => line !== '')
                        .join('\n\n'),
                }) as Promise<{ patches: { find: string; replace: string }[] }>,
            image: async ({ prompt }) => {
                const answer = await agent.run({
                    skill: 'kk:image-gen',
                    prompt: `Render one figure (no text in the image): ${prompt}. Answer with {"path"} pointing at the written file.`,
                });
                const path = (answer as { path?: string }).path;
                if (typeof path !== 'string' || path.trim() === '') {
                    throw new Error('kk.desk.image.invalid: the runner returned no path');
                }
                return new Uint8Array(await Bun.file(path).arrayBuffer());
            },
        },
        style: {
            extract: async ({ samples, locale }) => {
                const answer = await agent.run({
                    skill: DESK_SKILLS.authoring,
                    prompt: [
                        `Extract a reusable style card (locale ${locale ?? 'zh-CN'}) from these samples.`,
                        'Answer with JSON only: {"name","tone","directives":["..."]}',
                        "Describe the voice; never copy the samples' claims.",
                        '<samples>',
                        samples.join('\n\n---\n\n').slice(0, 12_000),
                        '</samples>',
                    ].join('\n'),
                });
                return answer;
            },
        },
    };
}
