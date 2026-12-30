import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNodeFileSystem, NodeProcessExecutor } from '@gobing-ai/ts-runtime';
import { type ImageRoute, resolveImageRoute } from '../image-routes';
import { resolveKkConfigPath } from '../invoke';
import { readConfig } from '../kk-config';
import type { AdaptRunner } from './freeze';
import type { DeskImageRequest, ProduceRunners } from './produce';
import type { DeskJudgeSkill, JudgeVerdict, QualityRunners } from './quality';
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
 * The child-process seam. `NodeProcessExecutor` satisfies it structurally; tests pass a fake so no
 * suite ever spawns `kk` or a provider.
 */
export interface ProcessRunner {
    run(input: { command: string; args: string[]; timeout: number }): Promise<{
        exitCode: number;
        stdout: string;
        stderr: string;
    }>;
}

/** Options for {@link runImageGenExecutor}. */
export interface ImageGenOptions {
    /** `kk` binary; tests pass the repo entry. */
    bin?: string;
    executor?: ProcessRunner;
    timeoutMs?: number;
    /** Explicit desk route (tests); absent reads the kk config's `image_routes.desk` per request. */
    route?: ImageRoute;
}

/**
 * Render one image through the shipped `image-gen` generator plugin (`kk executor run image-gen`).
 *
 * WHY not `spur agent run kk:image-gen`: no such skill exists. Image generation is a generator
 * plugin (ADR-009/010) with presets, providers, budgets and binary artefacts, and the executor is
 * the only surface that runs it — going through it keeps the desk on the seam every other noun uses
 * and stops a rename in `plugins/` from silently breaking the producer.
 */
export function runImageGenExecutor(options: ImageGenOptions = {}): (input: DeskImageRequest) => Promise<Uint8Array> {
    const fs = createNodeFileSystem();
    const executor = options.executor ?? new NodeProcessExecutor();
    const bin = options.bin ?? 'kk';
    return async (input) => {
        // B9 / 0585: resolved from the kk config on every request, so a config edit needs no
        // Board restart. Without a desk route the request names no provider, as today.
        const route = options.route ?? resolveImageRoute('desk', await readConfig(resolveKkConfigPath(), fs));
        const dir = join(tmpdir(), `kk-desk-image-${randomUUID()}`);
        const inPath = join(dir, 'in.json');
        const outPath = join(dir, 'out.json');
        try {
            await fs.ensureDir(dir);
            // The frozen `--in` envelope (0104): one job spec rides on the first doc's metadata.
            await fs.writeFile(
                inPath,
                JSON.stringify([
                    {
                        id: 'desk-image',
                        title: input.filename,
                        body: input.prompt,
                        metadata: {
                            imageGen: {
                                job: input.job ?? 'illustration',
                                format: input.format ?? input.job ?? 'illustration',
                                ...(input.style === undefined ? {} : { style: input.style }),
                                extra: input.prompt,
                                outputStem: input.filename.replace(/\.[^.]+$/, ''),
                                ...(route === undefined ? {} : { provider: route.provider }),
                                ...(route === undefined || route.model === '' ? {} : { model: route.model }),
                                ...(route === undefined || route.fallback === ''
                                    ? {}
                                    : {
                                          fallback:
                                              route.fallback === 'true'
                                                  ? true
                                                  : route.fallback
                                                        .split(',')
                                                        .map((name) => name.trim())
                                                        .filter((name) => name !== ''),
                                      }),
                            },
                            // The illustration branch validates its anchor plan before it spends
                            // anything: one figure anchored on its own prompt line (0169).
                            ...((input.job ?? 'illustration') === 'illustration' ? { positions: [input.prompt] } : {}),
                        },
                    },
                ]),
            );
            const result = await executor.run({
                command: bin,
                args: ['executor', 'run', 'image-gen', '--in', inPath, '--out', outPath],
                timeout: options.timeoutMs ?? 600_000,
            });
            if (result.exitCode !== 0) {
                throw new Error(
                    `kk.desk.image.failed: image-gen exited ${result.exitCode}: ${result.stderr.trim().slice(0, 400)}`,
                );
            }
            const content = JSON.parse(await fs.readFile(outPath)) as {
                metadata?: { images?: { path?: string }[] };
            };
            const path = content.metadata?.images?.[0]?.path;
            if (typeof path !== 'string' || path === '') {
                throw new Error('kk.desk.image.invalid: image-gen wrote no artefact path');
            }
            return new Uint8Array(await Bun.file(path).arrayBuffer());
        } finally {
            if (await fs.exists(dir)) await fs.deleteFile(dir);
        }
    };
}

/**
 * Adapt an {@link AgentRun} to the three desk runner seams: production, revision and style
 * extraction. Each adapter owns only its prompt and its JSON contract; the skill owns the judgement.
 *
 * Images do NOT go through the agent: they go through the shipped `image-gen` generator (see
 * {@link runImageGenExecutor}). `image` is injectable so a test can answer with deterministic bytes.
 *
 * @param agent - the agent seam (real `spur agent run` or a test fake).
 * @param options - the image seam; defaults to `kk executor run image-gen`.
 */
export function deskRunnersFromAgent(
    agent: AgentRun,
    options: { image?: (input: DeskImageRequest) => Promise<Uint8Array> } = {},
): {
    produce: ProduceRunners;
    revise: ReviseRunners;
    style: StyleRunners;
    judge: QualityRunners;
    adapt: AdaptRunner;
} {
    const image = options.image ?? runImageGenExecutor();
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
            image: (input) => image(input),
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
            image: (input) => image(input),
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
        judge: {
            judge: async ({ skill, title, body }) => {
                const answer = await agent.run({
                    skill: `kk:${skill}`,
                    prompt: [
                        `Judge this article with the ${skill} rubric.`,
                        'Answer with JSON only: {"verdict":"PASS"|"FAIL"|"NEEDS_REVISION","findings":["..."]}',
                        `Title: ${title}`,
                        body.slice(0, 20_000),
                    ].join('\n\n'),
                });
                return { skill, ...judgeAnswer(skill, answer) };
            },
        },
        adapt: {
            adapt: async ({ title, body, locale }) => {
                const answer = await agent.run({
                    skill: DESK_SKILLS.adapt,
                    prompt: [
                        `Translate and adapt this article for locale ${locale}.`,
                        'Preserve code blocks, URLs, numbers and references; apply the platform limits the skill defines.',
                        'Answer with JSON only: {"title","body"}',
                        `Title: ${title}`,
                        body.slice(0, 20_000),
                    ].join('\n\n'),
                });
                const parsed = answer as { title?: unknown; body?: unknown };
                if (typeof parsed.title !== 'string' || typeof parsed.body !== 'string' || parsed.body === '') {
                    throw new Error('kk.desk.adapt.invalid: the adapter returned no title/body');
                }
                return { title: parsed.title, body: parsed.body };
            },
        },
    };
}

/** Validate one judge answer, failing loud on anything outside the verdict vocabulary. */
function judgeAnswer(skill: DeskJudgeSkill, answer: unknown): { verdict: JudgeVerdict; findings: string[] } {
    const parsed = answer as { verdict?: unknown; findings?: unknown };
    const verdict = parsed.verdict;
    if (verdict !== 'PASS' && verdict !== 'FAIL' && verdict !== 'NEEDS_REVISION') {
        throw new Error(`kk.desk.judge.invalid: ${skill} returned verdict '${String(verdict)}'`);
    }
    const findings = Array.isArray(parsed.findings)
        ? parsed.findings.filter((entry): entry is string => typeof entry === 'string')
        : [];
    return { verdict, findings };
}
