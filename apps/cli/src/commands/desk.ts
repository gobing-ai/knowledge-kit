import { join } from 'node:path';
import type { DeskStore } from '@gobing-ai/kk-store';
import { openDeskStore } from '@gobing-ai/kk-store';
import { createNodeFileSystem, type FileSystem, NodeProcessExecutor } from '@gobing-ai/ts-runtime';
import { type Command, CommanderError } from 'commander';
import { deskRunnersFromAgent, extractJson, spurAgentRunner } from '../desk/agent';
import { readDeskConfig, upsertDeskRule, writeDeskStyles } from '../desk/config';
import { exportProduction } from '../desk/export';
import { type AdaptRunner, freezeDeskArticle } from '../desk/freeze';
import { importMetrics, learnRules, parseMetricsCsv } from '../desk/learn';
import { deskImageWriter, produceArticle, produceDraft, producePlan } from '../desk/produce';
import { type PublishLauncher, publishDeskArticle } from '../desk/publish';
import { runQualityGates } from '../desk/quality';
import { applyRevision } from '../desk/revise';
import { resolveDeskRoots } from '../desk/roots';
import {
    composeVoicePrompt,
    extractStyleFromSamples,
    extractStyleFromUrl,
    resolveStyleCard,
} from '../desk/style-extract';
import type { DeskStyleLocale } from '../desk/style-presets';
import { consoleOutput, toJson } from '../output';
import { resolvePackageRoot } from '../package-root';

/**
 * `kk desk` — the Media Desk CLI noun (ADR-069 R11 / task 0496 R3).
 *
 * Headless parity for every Board action, so a workflow or an agent drives the workbench with the
 * same state transitions the UI produces. Each verb is one call into `apps/cli/src/desk/*`; this
 * module owns flag parsing, the JSON envelope and exit codes only. `--json` prints one document;
 * a validation or guard failure throws `CommanderError(1)` with an actionable message, so a shell
 * consumer sees a non-zero exit instead of parsing prose.
 */

/** Where a verb reads its roots from: the desk store, the article dir and the config file. */
interface DeskContext {
    store: DeskStore;
    worksDir: string;
    articlesDir: string;
    filesDir: string;
    configPath: string;
    fs: FileSystem;
}

/** Options every verb accepts. */
interface CommonOptions {
    worksDir?: string;
    config?: string;
    json?: boolean;
}

/** Print the reason and exit 1: `main()` returns the code and prints nothing for a thrown error. */
function fail(message: string): never {
    consoleOutput.error(message);
    throw new CommanderError(1, 'desk.failed', message);
}

function emit(options: CommonOptions, payload: unknown, line: string): void {
    if (options.json === true) consoleOutput.write(toJson(payload));
    else consoleOutput.write(line);
}

/** Open the context for one invocation: resolve the config path, the works root and the store. */
async function contextFor(options: CommonOptions): Promise<DeskContext> {
    const roots = resolveDeskRoots(options.config, options.worksDir);
    const fs = createNodeFileSystem();
    await fs.ensureDir(roots.filesDir);
    await fs.ensureDir(roots.articlesDir);
    const store = await openDeskStore({ path: roots.dbPath });
    return { store, fs, ...roots };
}

/**
 * Run `body` against a fresh context and always close the store.
 *
 * This is also the verbs' single error boundary: `main()` rethrows a plain Error (fail-loud for
 * library misuse), so an engine refusal becomes a reported message plus exit 1 here instead.
 */
async function withContext<T>(options: CommonOptions, body: (ctx: DeskContext) => Promise<T>): Promise<T> {
    let ctx: DeskContext | undefined;
    try {
        ctx = await contextFor(options);
        return await body(ctx);
    } catch (error) {
        if (error instanceof CommanderError) throw error;
        return fail(error instanceof Error ? error.message : String(error));
    } finally {
        ctx?.store.close();
    }
}

/** The composed voice prompt for a style id + optional reference text. */
async function voiceFor(ctx: DeskContext, styleId: string | undefined, reference: string | undefined): Promise<string> {
    const config = await readDeskConfig(ctx.fs, ctx.configPath);
    const card =
        styleId === undefined
            ? { id: 'none', name: 'No style card', locale: 'zh-CN' as const, tone: '', directives: [], builtin: false }
            : await resolveStyleCard(ctx.fs, ctx.configPath, styleId);
    if (card === undefined) fail(`unknown style card '${styleId}' — run \`kk desk style list\``);
    return composeVoicePrompt(card, config.rules, reference).prompt;
}

/** The agent seam every model-bearing verb uses; `--agent-bin` points it at another spur binary. */
function agentFor(options: { agentBin?: string }) {
    return deskRunnersFromAgent(
        spurAgentRunner({ ...(options.agentBin === undefined ? {} : { bin: options.agentBin }) }),
    );
}

/**
 * Register `kk desk` and its subcommands.
 *
 * @param parent - the root program.
 */
export function registerDeskCommand(parent: Command): void {
    const desk = parent.command('desk').description('Media Desk workbench (plan, revise, freeze, publish)');

    const common = (command: Command): Command =>
        command
            .option('--works-dir <dir>', 'Works root override (default: the configured works_dir)')
            .option('--config <path>', 'kk config file override')
            .option('--json', 'Print one JSON document instead of a one-line summary');

    common(desk.command('list'))
        .description('List workbench items, newest first')
        .option('--limit <n>', 'Maximum items', '50')
        .action(async (options: CommonOptions & { limit?: string }) => {
            const items = await withContext(options, (ctx) => ctx.store.listItems(Number(options.limit ?? 50)));
            emit(options, { items }, `${items.length} item(s)`);
        });

    common(desk.command('capture'))
        .description('Create an idea from a public URL or a title')
        .option('--url <url>', 'Public page to harvest')
        .option('--title <title>', 'Idea title')
        .option('--body <body>', 'Idea body')
        .action(async (options: CommonOptions & { url?: string; title?: string; body?: string }) => {
            const created = await withContext(options, async (ctx) => {
                if (options.url !== undefined) {
                    const { harvestPublicUrl } = await import('../desk/harvest');
                    const harvested = await harvestPublicUrl(options.url);
                    return ctx.store.createItem({
                        title: options.title ?? harvested.text.split('\n')[0]?.slice(0, 500) ?? options.url,
                        body: harvested.text,
                    });
                }
                if (options.title === undefined) fail('capture needs --url or --title');
                return ctx.store.createItem({
                    title: options.title,
                    ...(options.body === undefined ? {} : { body: options.body }),
                });
            });
            emit(options, { item: created }, `created item ${created.id}`);
        });

    common(desk.command('produce'))
        .description('Run plan-first production: --stage plan freezes the plan, --stage draft writes it')
        .requiredOption('--item <id>', 'Item id')
        .option('--stage <stage>', 'plan (freeze the plan only) | draft (write from the stored plan) | all')
        .option('--style <card>', 'Style card id')
        .option('--reference <text>', 'Raw sample text for the voice reference layer')
        .option('--agent-bin <bin>', 'spur binary to invoke for the agent stages', 'spur')
        .action(
            async (
                options: CommonOptions & {
                    item: string;
                    stage?: string;
                    style?: string;
                    reference?: string;
                    agentBin?: string;
                },
            ) => {
                const stage = options.stage ?? 'all';
                if (stage !== 'plan' && stage !== 'draft' && stage !== 'all') {
                    fail("--stage must be 'plan', 'draft' or 'all'");
                }
                const result = await withContext(options, async (ctx) => {
                    const voice = await voiceFor(ctx, options.style, options.reference);
                    // `--stage plan` stops after the frozen plan: the operator approves the facts and
                    // outline before any prose is paid for (the workflow's plan node). `draft` reads
                    // that stored plan, so the two stages cannot drift apart.
                    if (stage === 'plan') {
                        const planned = await producePlan(ctx.store, {
                            itemId: options.item,
                            voice,
                            runners: agentFor(options).produce,
                        });
                        return {
                            productionId: planned.productionId,
                            plan: planned.plan,
                            images: [] as { filename: string }[],
                        };
                    }
                    if (stage === 'draft') {
                        const drafted = await produceDraft(ctx.store, {
                            itemId: options.item,
                            voice,
                            runners: agentFor(options).produce,
                            saveImage: deskImageWriter(ctx.filesDir, ctx.fs),
                        });
                        return { productionId: drafted.productionId, plan: drafted.plan, images: drafted.images };
                    }
                    return produceArticle(ctx.store, {
                        itemId: options.item,
                        voice,
                        runners: agentFor(options).produce,
                        saveImage: deskImageWriter(ctx.filesDir, ctx.fs),
                    });
                });
                emit(
                    options,
                    { productionId: result.productionId, plan: result.plan, images: result.images },
                    `${stage === 'plan' ? 'planned' : 'produced'} ${options.item} (${result.plan.outline.length} section(s), ${result.images.length} figure(s))`,
                );
            },
        );

    common(desk.command('revise'))
        .description('Apply one scoped chat revision as surgical {find, replace} patches')
        .requiredOption('--item <id>', 'Item id')
        .requiredOption('--message <text>', 'The revision instruction')
        .option('--quote <passage>', 'Confine the revision to this passage')
        .option('--agent-bin <bin>', 'spur binary to invoke for the agent stage', 'spur')
        .action(
            async (options: CommonOptions & { item: string; message: string; quote?: string; agentBin?: string }) => {
                const result = await withContext(options, (ctx) =>
                    applyRevision(ctx.store, {
                        itemId: options.item,
                        message: options.message,
                        ...(options.quote === undefined ? {} : { quote: options.quote }),
                        runners: agentFor(options).revise,
                        saveImage: deskImageWriter(ctx.filesDir, ctx.fs),
                    }),
                );
                emit(
                    options,
                    result,
                    result.applied
                        ? `applied ${result.patches.length} edit(s)${result.regen.length > 0 ? `, regenerated ${result.regen.join(', ')}` : ''}`
                        : 'revision refused — nothing changed',
                );
            },
        );

    common(desk.command('quality'))
        .description('Run the voice, quality and safety judges and record their verdicts')
        .requiredOption('--item <id>', 'Item id')
        .option('--agent-bin <bin>', 'spur binary to invoke for the agent stages', 'spur')
        .action(async (options: CommonOptions & { item: string; agentBin?: string }) => {
            const outcome = await withContext(options, (ctx) =>
                runQualityGates(ctx.store, {
                    itemId: options.item,
                    runners: {
                        judge: async ({ skill, title, body }) => {
                            const answer = (await spurAgentRunner({
                                ...(options.agentBin === undefined ? {} : { bin: options.agentBin }),
                            }).run({
                                skill:
                                    skill === 'taste-unslop'
                                        ? 'kk:taste-unslop'
                                        : skill === 'content-safety'
                                          ? 'kk:content-safety'
                                          : 'kk:content-judge',
                                prompt: `Judge this article (${skill}). Answer with JSON {"verdict":"PASS|FAIL|NEEDS_REVISION","findings":["..."]}.\n\n# ${title}\n\n${body.slice(0, 20_000)}`,
                            })) as { verdict?: string; findings?: string[] };
                            const verdict = answer.verdict;
                            if (verdict !== 'PASS' && verdict !== 'FAIL' && verdict !== 'NEEDS_REVISION') {
                                throw new Error(`kk.desk.quality.invalid: ${skill} answered no verdict`);
                            }
                            return { skill, verdict, findings: answer.findings ?? [] };
                        },
                    },
                }),
            );
            emit(
                options,
                outcome,
                `${outcome.status} — ${outcome.verdicts.map((verdict) => `${verdict.skill}:${verdict.verdict}`).join(' ')}`,
            );
        });

    common(desk.command('freeze'))
        .description('Write the immutable 4-publish/bundle.json for the article')
        .requiredOption('--item <id>', 'Item id')
        .option(
            '--locale <locale>',
            'Locale to adapt into (repeatable)',
            (value: string, previous: string[]) => [...previous, value],
            [],
        )
        .option('--agent-bin <bin>', 'spur binary to invoke for the adaptation stage', 'spur')
        .action(async (options: CommonOptions & { item: string; locale?: string[]; agentBin?: string }) => {
            const adapt: AdaptRunner | undefined =
                options.locale === undefined || options.locale.length === 0
                    ? undefined
                    : {
                          adapt: async ({ title, body, locale }) => {
                              const answer = (await spurAgentRunner({
                                  ...(options.agentBin === undefined ? {} : { bin: options.agentBin }),
                              }).run({
                                  skill: 'kk:article-adapt',
                                  prompt: `Translate this article into ${locale}. Answer with JSON {"title","body"}.\n\n# ${title}\n\n${body}`,
                              })) as { title?: string; body?: string };
                              if (typeof answer.body !== 'string') {
                                  throw new Error('kk.desk.adapt.invalid: the adapter returned no body');
                              }
                              return { title: answer.title ?? title, body: answer.body };
                          },
                      };
            const result = await withContext(options, (ctx) =>
                freezeDeskArticle(ctx.store, {
                    itemId: options.item,
                    articlesDir: ctx.articlesDir,
                    fs: ctx.fs,
                    ...(options.locale === undefined ? {} : { locales: options.locale }),
                    ...(adapt === undefined ? {} : { adapt }),
                }),
            );
            emit(options, result, `froze ${Object.keys(result.variants).length} variant(s) at ${result.bundlePath}`);
        });

    common(desk.command('publish'))
        .description('Launch the shared kk-publish workflow over the frozen bundle (draft by default)')
        .requiredOption('--item <id>', 'Item id')
        .option('--preset <name>', 'Publish preset', 'desk')
        .option('--channels <list>', 'Comma-separated channel override')
        .option('--live', 'Send for real (default is a dummy window)')
        .option('--agent-bin <bin>', 'spur binary to launch the workflow with', 'spur')
        .action(
            async (
                options: CommonOptions & {
                    item: string;
                    preset?: string;
                    channels?: string;
                    live?: boolean;
                    agentBin?: string;
                },
            ) => {
                const launcher: PublishLauncher = {
                    launch: async (input) => {
                        // kk-desk owns no transport: the shared workflow is launched as a child, exactly
                        // as `kk article publish` does. `dummy` is a FLAG WORD (see content-launch.ts).
                        const workflowPath = join(await resolvePackageRoot(), 'plugins/kk/workflows/kk-publish.yaml');
                        const vars = JSON.stringify({
                            work_dir: input.workDir,
                            noun: input.noun,
                            preset: input.preset,
                            channels: input.channels ?? '',
                            dummy: input.dummy,
                        });
                        const child = await new NodeProcessExecutor().run({
                            command: options.agentBin ?? 'spur',
                            args: ['workflow', 'run', workflowPath, '--vars', vars, '--async', '--json'],
                            timeout: 60_000,
                        });
                        if (child.exitCode !== 0) {
                            fail(`kk-publish launch failed: ${child.stderr.trim().slice(0, 400)}`);
                        }
                        const launched = extractJson(child.stdout) as { runId?: string };
                        return { runId: launched.runId ?? '', status: 'launched' };
                    },
                };
                const result = await withContext(options, (ctx) =>
                    publishDeskArticle(ctx.store, {
                        itemId: options.item,
                        articlesDir: ctx.articlesDir,
                        fs: ctx.fs,
                        launcher,
                        ...(options.preset === undefined ? {} : { preset: options.preset }),
                        ...(options.channels === undefined ? {} : { channels: options.channels }),
                        ...(options.live === undefined ? {} : { live: options.live }),
                    }),
                );
                emit(options, result, `launched ${result.runId} (${result.dummy ? 'dummy' : 'live'})`);
            },
        );

    common(desk.command('export'))
        .description('Write the SHA-256-recorded local Markdown bundle, backing up hand edits')
        .requiredOption('--item <id>', 'Item id')
        .action(async (options: CommonOptions & { item: string }) => {
            const result = await withContext(options, async (ctx) => {
                const item = await ctx.store.getItem(options.item);
                if (item === null) fail(`unknown item '${options.item}'`);
                const outDir = join(ctx.articlesDir, item.slug === '' ? item.id : item.slug);
                return exportProduction(ctx.store, {
                    itemId: options.item,
                    outDir,
                    figuresDir: join(ctx.filesDir, options.item.replace(/[^A-Za-z0-9_-]/g, '_')),
                    fs: ctx.fs,
                });
            });
            emit(options, result, `exported ${result.files.length} file(s) to ${result.outDir}`);
        });

    const style = desk.command('style').description('Voice cards: list, add, extract from samples or a URL');
    common(style.command('list'))
        .description('List the merged card catalog (shipped presets + your cards)')
        .action(async (options: CommonOptions) => {
            const config = await withContext(options, (ctx) => readDeskConfig(ctx.fs, ctx.configPath));
            emit(
                options,
                { styles: config.styles, rules: config.rules },
                `${config.styles.length} card(s), ${config.rules.length} rule(s)`,
            );
        });
    common(style.command('add'))
        .description('Add or replace an operator style card')
        .requiredOption('--name <name>', 'Card name')
        .requiredOption('--tone <tone>', 'One-line tone summary')
        .option(
            '--directive <line>',
            'Directive (repeatable)',
            (value: string, previous: string[]) => [...previous, value],
            [],
        )
        .option('--locale <locale>', 'zh-CN | en', 'zh-CN')
        .action(
            async (options: CommonOptions & { name: string; tone: string; directive?: string[]; locale?: string }) => {
                const locale: DeskStyleLocale = options.locale === 'en' ? 'en' : 'zh-CN';
                const cards = await withContext(options, async (ctx) => {
                    const config = await readDeskConfig(ctx.fs, ctx.configPath);
                    const existing = config.styles.filter((card) => !card.builtin);
                    const id = `custom-${options.name.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, '-')}`;
                    const next = [
                        ...existing.filter((card) => card.id !== id),
                        {
                            id,
                            name: options.name,
                            locale,
                            tone: options.tone,
                            directives: options.directive ?? [],
                            builtin: false,
                        },
                    ];
                    await writeDeskStyles(ctx.fs, ctx.configPath, next);
                    return next;
                });
                emit(options, { styles: cards }, `saved card (${cards.length} operator card(s))`);
            },
        );
    common(style.command('extract'))
        .description('Extract a card from samples (--sample, repeatable) or a public --url')
        .option(
            '--sample <text>',
            'Writing sample (repeatable)',
            (value: string, previous: string[]) => [...previous, value],
            [],
        )
        .option('--url <url>', 'Public page to imitate')
        .option('--locale <locale>', 'zh-CN | en', 'zh-CN')
        .option('--agent-bin <bin>', 'spur binary to invoke for the agent stage', 'spur')
        .action(
            async (
                options: CommonOptions & { sample?: string[]; url?: string; locale?: string; agentBin?: string },
            ) => {
                const locale: DeskStyleLocale = options.locale === 'en' ? 'en' : 'zh-CN';
                const runners = agentFor(options).style;
                const card = await withContext(options, (ctx) => {
                    if (options.url !== undefined) {
                        return extractStyleFromUrl(options.url, {
                            fs: ctx.fs,
                            configPath: ctx.configPath,
                            runners,
                            locale,
                        });
                    }
                    return extractStyleFromSamples(options.sample ?? [], {
                        fs: ctx.fs,
                        configPath: ctx.configPath,
                        runners,
                        locale,
                    });
                });
                emit(options, { card }, `extracted card ${card.id}`);
            },
        );

    const insights = desk.command('insights').description('Performance metrics import and rule learning');
    common(insights.command('import'))
        .description('Import the insights CSV (platform,day,views,likes,comments,shares[,item_id])')
        .requiredOption('--csv <path>', 'CSV file, or - for stdin')
        .action(async (options: CommonOptions & { csv: string }) => {
            const fs = createNodeFileSystem();
            const text = options.csv === '-' ? await Bun.stdin.text() : await fs.readFile(options.csv);
            const result = await withContext(options, (ctx) => importMetrics(ctx.store, parseMetricsCsv(text)));
            emit(options, result, `imported ${result.imported} metric row(s)`);
        });
    common(insights.command('learn'))
        .description('Propose writing rules from edit ratios and imported metrics (stored inactive)')
        .action(async (options: CommonOptions) => {
            const result = await withContext(options, (ctx) => learnRules(ctx.store, ctx.fs, ctx.configPath));
            emit(options, result, `${result.proposed.length} rule proposal(s)`);
        });
    common(insights.command('rule'))
        .description('Activate or add a writing rule')
        .requiredOption('--id <id>', 'Rule id')
        .requiredOption('--text <text>', 'Rule text')
        .option('--activate', 'Mark the rule active')
        .action(async (options: CommonOptions & { id: string; text: string; activate?: boolean }) => {
            const rules = await withContext(options, (ctx) =>
                upsertDeskRule(ctx.fs, ctx.configPath, {
                    id: options.id,
                    text: options.text,
                    active: options.activate === true,
                }),
            );
            emit(options, { rules }, `rule ${options.id} saved`);
        });
}
