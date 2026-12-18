import { join, resolve } from 'node:path';
import type { DeskItemRecord, DeskStore } from '@gobing-ai/kk-store';
import { openDeskStore } from '@gobing-ai/kk-store';
import { createNodeFileSystem, type FileSystem } from '@gobing-ai/ts-runtime';
import { type Command, CommanderError } from 'commander';
import { deskRunnersFromAgent, spurAgentRunner } from '../desk/agent';
import { readDeskConfig, readDeskReadback, upsertDeskRule, writeDeskStyles } from '../desk/config';
import { exportProduction } from '../desk/export';
import { type AdaptRunner, freezeDeskArticle } from '../desk/freeze';
import { botReadbackImporter, externalCliImporter } from '../desk/importers';
import { importMetrics, learnRules, parseMetricsCsv } from '../desk/learn';
import { syncDeskStore, withDeskIdeaPersistence } from '../desk/markdown-store';
import { applyMigration, LEGACY_ITC_DIR, planMigration } from '../desk/migrate-itc';
import { deskImageWriter, produceArticle, produceDraft, producePlan } from '../desk/produce';
import { createWorkflowPublishLauncher, type PublishLauncher, publishDeskArticle } from '../desk/publish';
import { runQualityGates } from '../desk/quality';
import { syncDeskReadback } from '../desk/readback-sync';
import { checkCutoverReadiness } from '../desk/readiness';
import { applyRevision } from '../desk/revise';
import { resolveDeskRoots, safeArticleDir } from '../desk/roots';
import { latestCharacters, latestShots, renderStoryboard } from '../desk/storyboard';
import {
    composeVoicePrompt,
    extractStyleFromSamples,
    extractStyleFromUrl,
    resolveStyleCard,
} from '../desk/style-extract';
import type { DeskStyleLocale } from '../desk/style-presets';
import { DESK_OUTPUT_TYPES, listDeskTemplates, pickDeskTemplate, renderDeskTemplate } from '../desk/templates';
import { consoleOutput, toJson } from '../output';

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
    exportsDir: string;
    filesDir: string;
    ideasRoot: string;
    configPath: string;
    fs: FileSystem;
}

/** Options every verb accepts. */
interface CommonOptions {
    worksDir?: string;
    deskRoot?: string;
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
    const roots = resolveDeskRoots(options.config, options.worksDir, options.deskRoot);
    const fs = createNodeFileSystem();
    await fs.ensureDir(roots.filesDir);
    await fs.ensureDir(roots.articlesDir);
    const store = withDeskIdeaPersistence(
        await openDeskStore({ path: roots.dbPath, legacyDeskDbPath: roots.legacyDbPath }),
        {
            ideasRoot: roots.ideasRoot,
            fs,
        },
    );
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
        await ctx?.store.close();
    }
}

/**
 * Resolve `--item <id|slug>`: the id first, then the URL slug.
 *
 * Every item verb accepts either, so an operator can type the slug from the article URL instead of
 * copying a UUID out of the Board (0513 R3).
 */
async function resolveDeskItem(ctx: DeskContext, idOrSlug: string): Promise<DeskItemRecord> {
    const item = (await ctx.store.getItem(idOrSlug)) ?? (await ctx.store.getItemBySlug(idOrSlug));
    if (item === null) fail(`kk.desk.item.unknown: unknown item '${idOrSlug}'`);
    return item;
}

/** The composed voice prompt for a style id + optional reference text. */
async function voiceFor(ctx: DeskContext, styleId: string | undefined, reference: string | undefined): Promise<string> {
    const config = await readDeskConfig(ctx.fs, ctx.configPath);
    const cleanStyle = styleId?.trim() ? styleId.trim() : undefined;
    const card =
        cleanStyle === undefined
            ? { id: 'none', name: 'No style card', locale: 'zh-CN' as const, tone: '', directives: [], builtin: false }
            : await resolveStyleCard(ctx.fs, ctx.configPath, cleanStyle);
    if (card === undefined) fail(`unknown style card '${cleanStyle}' — run \`kk desk style list\``);
    return composeVoicePrompt(card, config.rules, reference).prompt;
}

/** The storyboard instruction appended to the voice prompt, so the plan carries `mode`/`shots`. */
function storyboardHint(mode: string | undefined, shots: number | undefined): string {
    if (mode !== 'script-storyboard') return '';
    return [
        'MODE: script-storyboard.',
        `Produce exactly ${shots ?? 6} shots, each with {no, shot, visual, voice, seconds, prompt}.`,
        'Also produce `characters`: the locked character and setting sheet shared by every frame.',
    ].join('\n');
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
            .option('--desk-root <dir>', 'Durable ideas root override (default: config desk.root)')
            .option('--config <path>', 'kk config file override')
            .option('--json', 'Print one JSON document instead of a one-line summary');

    common(desk.command('list'))
        .description('List workbench items, newest first')
        .option('--limit <n>', 'Maximum items', '50')
        .option('--status <status>', 'Only items in this status (idea|drafting|review|ready|published|archived)')
        .option('--type <type>', 'Only items of this output_type (article|image|storyboard|song|podcast|video)')
        .action(async (options: CommonOptions & { limit?: string; status?: string; type?: string }) => {
            const items = await withContext(options, async (ctx) => {
                const listed = await ctx.store.listItems(Number(options.limit ?? 50));
                return listed.filter(
                    (item) =>
                        (options.status === undefined || item.status === options.status) &&
                        (options.type === undefined || item.outputType === options.type),
                );
            });
            emit(options, { items }, `${items.length} item(s)`);
        });

    common(desk.command('capture'))
        .description('Create an idea from a public URL or a title')
        .option('--url <url>', 'Public page to harvest')
        .option('--title <title>', 'Idea title')
        .option('--body <body>', "Idea body (default: the output type's template)")
        .option('--type <type>', 'output_type: article|image|storyboard|song|podcast|video', 'article')
        .option('--template <id>', "Template id (default: the output type's own template)")
        .option(
            '--ref <ref>',
            'Reference to attach: a URL or a collect item id (repeatable)',
            (value: string, all: string[]) => [...all, value],
            [] as string[],
        )
        .action(
            async (
                options: CommonOptions & {
                    url?: string;
                    title?: string;
                    body?: string;
                    type?: string;
                    template?: string;
                    ref?: string[];
                },
            ) => {
                const outputType = options.type ?? 'article';
                if (!DESK_OUTPUT_TYPES.includes(outputType as (typeof DESK_OUTPUT_TYPES)[number])) {
                    fail(`--type must be one of ${DESK_OUTPUT_TYPES.join('|')}`);
                }
                const refs = (options.ref ?? []).map((ref) =>
                    /^https?:\/\//i.test(ref)
                        ? { kind: 'url' as const, url: ref }
                        : { kind: 'collect' as const, itemId: ref },
                );
                const created = await withContext(options, async (ctx) => {
                    let title = options.title;
                    let body = options.body;
                    if (options.url !== undefined) {
                        const { harvestPublicUrl, resolvePublicHostAddresses } = await import('../desk/harvest');
                        const harvested = await harvestPublicUrl(options.url, {
                            resolveDns: resolvePublicHostAddresses,
                        });
                        title = title ?? harvested.text.split('\n')[0]?.slice(0, 500) ?? options.url;
                        body = body ?? harvested.text;
                        refs.push({ kind: 'url', url: options.url });
                    }
                    if (title === undefined) fail('capture needs --url or --title');
                    if (body === undefined) {
                        const templates = await listDeskTemplates(ctx.fs, ctx.configPath);
                        const template = pickDeskTemplate(
                            templates,
                            outputType as (typeof DESK_OUTPUT_TYPES)[number],
                            options.template,
                        );
                        body = renderDeskTemplate(template.body, { title });
                    }
                    return ctx.store.createItem({
                        title,
                        body,
                        outputType,
                        ...(options.template === undefined ? {} : { templateId: options.template }),
                        ...(refs.length === 0 ? {} : { refsJson: JSON.stringify(refs) }),
                    });
                });
                emit(options, { item: created }, `created item ${created.id}`);
            },
        );

    common(desk.command('sync'))
        .description('Reconcile the durable desk.root Markdown with the SQLite index (both directions)')
        .action(async (options: CommonOptions) => {
            const result = await withContext(options, (ctx) => syncDeskStore(ctx.store, ctx.ideasRoot, ctx.fs));
            emit(
                options,
                result,
                `scanned ${result.scanned}: ${result.adopted} adopted, ${result.updated} updated, ${result.pruned} pruned`,
            );
        });

    common(desk.command('delete'))
        .description('Delete one item and its durable Markdown file')
        .requiredOption('--item <id|slug>', 'Item id or slug')
        .action(async (options: CommonOptions & { item: string }) => {
            const result = await withContext(options, async (ctx) => {
                const item = await resolveDeskItem(ctx, options.item);
                const deleted = await ctx.store.deleteItem(item.id);
                if (!deleted) fail(`kk.desk.item.unknown: unknown item '${options.item}'`);
                return { id: item.id, slug: item.slug, deleted };
            });
            emit(options, result, `deleted item ${result.id}`);
        });

    common(desk.command('produce'))
        .description('Run plan-first production: --stage plan freezes the plan, --stage draft writes it')
        .requiredOption('--item <id>', 'Item id')
        .option('--stage <stage>', 'plan (freeze the plan only) | draft (write from the stored plan) | all')
        .option('--mode <mode>', 'article (default) | script-storyboard')
        .option('--shots <n>', 'Storyboard shot count (1-12) — requires --mode script-storyboard')
        .option('--style <card>', 'Style card id')
        .option('--reference <text>', 'Raw sample text for the voice reference layer')
        .option('--agent-bin <bin>', 'spur binary to invoke for the agent stages', 'spur')
        .action(
            async (
                options: CommonOptions & {
                    item: string;
                    stage?: string;
                    mode?: string;
                    shots?: string;
                    style?: string;
                    reference?: string;
                    agentBin?: string;
                },
            ) => {
                const stage = options.stage ?? 'all';
                if (stage !== 'plan' && stage !== 'draft' && stage !== 'all') {
                    fail("--stage must be 'plan', 'draft' or 'all'");
                }
                if (options.mode !== undefined && options.mode !== 'article' && options.mode !== 'script-storyboard') {
                    fail("--mode must be 'article' or 'script-storyboard'");
                }
                const shotCount = options.shots === undefined ? undefined : Number(options.shots);
                if (shotCount !== undefined && (!Number.isInteger(shotCount) || shotCount < 1 || shotCount > 12)) {
                    fail('--shots must be an integer between 1 and 12');
                }
                if (shotCount !== undefined && options.mode !== 'script-storyboard') {
                    fail('--shots requires --mode script-storyboard');
                }
                const result = await withContext(options, async (ctx) => {
                    const voice = await voiceFor(
                        ctx,
                        options.style,
                        [options.reference ?? '', storyboardHint(options.mode, shotCount)]
                            .filter((part) => part !== '')
                            .join('\n\n'),
                    );
                    // `--stage plan` stops after the frozen plan: the operator approves the facts and
                    // outline before any prose is paid for (the workflow's plan node). `draft` reads
                    // that stored plan, so the two stages cannot drift apart.
                    if (stage === 'plan') {
                        const planned = await producePlan(ctx.store, {
                            itemId: (await resolveDeskItem(ctx, options.item)).id,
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
                            itemId: (await resolveDeskItem(ctx, options.item)).id,
                            voice,
                            runners: agentFor(options).produce,
                            saveImage: deskImageWriter(ctx.filesDir, ctx.fs),
                        });
                        return { productionId: drafted.productionId, plan: drafted.plan, images: drafted.images };
                    }
                    return produceArticle(ctx.store, {
                        itemId: (await resolveDeskItem(ctx, options.item)).id,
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
                const result = await withContext(options, async (ctx) =>
                    applyRevision(ctx.store, {
                        itemId: (await resolveDeskItem(ctx, options.item)).id,
                        message: options.message,
                        ...(options.quote === undefined ? {} : { quote: options.quote }),
                        runners: agentFor(options).revise,
                        saveImage: deskImageWriter(ctx.filesDir, ctx.fs),
                        // A storyboard turn that rewrites shot prompts re-renders exactly those
                        // frames, against the production's locked characters sheet.
                        renderShots: async ({ itemId, changes }) => {
                            const shots = await latestShots(ctx.store, itemId);
                            const characters = await latestCharacters(ctx.store, itemId);
                            if (characters === '' || shots.length === 0) return [];
                            const wanted = changes.map((change) => change.no);
                            const next = shots
                                .filter((shot) => wanted.includes(shot.no))
                                .map((shot) => ({
                                    no: shot.no,
                                    shot: shot.shot,
                                    visual: shot.visual,
                                    voice: shot.voice,
                                    seconds: shot.seconds,
                                    prompt: changes.find((change) => change.no === shot.no)?.prompt ?? shot.prompt,
                                }));
                            if (next.length === 0) return [];
                            const rendered = await renderStoryboard(ctx.store, {
                                itemId,
                                characters,
                                shots: next,
                                runner: { image: (input) => agentFor(options).produce.image(input) },
                                saveImage: deskImageWriter(ctx.filesDir, ctx.fs),
                                only: wanted,
                            });
                            return rendered.rendered;
                        },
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
            const outcome = await withContext(options, async (ctx) =>
                runQualityGates(ctx.store, {
                    itemId: (await resolveDeskItem(ctx, options.item)).id,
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
            const result = await withContext(options, async (ctx) =>
                freezeDeskArticle(ctx.store, {
                    itemId: (await resolveDeskItem(ctx, options.item)).id,
                    articlesDir: ctx.articlesDir,
                    fs: ctx.fs,
                    ...(options.locale === undefined ? {} : { locales: options.locale }),
                    ...(adapt === undefined ? {} : { adapt }),
                }),
            );
            emit(options, result, `froze ${Object.keys(result.variants).length} variant(s) at ${result.bundlePath}`);
        });

    common(desk.command('publish'))
        .description('Launch the shared kk-publish workflow over the frozen bundle (Rehearsal by default)')
        .requiredOption('--item <id>', 'Item id')
        .option('--preset <name>', "Publish preset (default: the item format's desk-* preset)")
        .option('--channels <list>', 'Comma-separated channel override')
        .option('--mode <mode>', 'Publish window: dummy (Rehearsal), draft, or live')
        .option('--live', 'Shorthand for a live window (send for real)')
        .option('--agent-bin <bin>', 'spur binary to launch the workflow with', 'spur')
        .action(
            async (
                options: CommonOptions & {
                    item: string;
                    preset?: string;
                    channels?: string;
                    mode?: string;
                    live?: boolean;
                    agentBin?: string;
                },
            ) => {
                const mode = options.mode;
                if (mode !== undefined && mode !== 'dummy' && mode !== 'draft' && mode !== 'live') {
                    throw new Error(`publish: --mode must be dummy, draft or live (got '${mode}')`);
                }
                const launcher: PublishLauncher = createWorkflowPublishLauncher({
                    ...(options.agentBin === undefined ? {} : { bin: options.agentBin }),
                });
                const result = await withContext(options, async (ctx) =>
                    publishDeskArticle(ctx.store, {
                        itemId: (await resolveDeskItem(ctx, options.item)).id,
                        articlesDir: ctx.articlesDir,
                        fs: ctx.fs,
                        launcher,
                        ...(options.preset === undefined ? {} : { preset: options.preset }),
                        ...(options.channels === undefined ? {} : { channels: options.channels }),
                        ...(mode === undefined ? {} : { mode }),
                        ...(options.live === undefined ? {} : { live: options.live }),
                    }),
                );
                emit(options, result, `launched ${result.runId} (${result.mode})`);
            },
        );

    common(desk.command('export'))
        .description('Write the SHA-256-recorded local Markdown bundle, backing up hand edits')
        .requiredOption('--item <id>', 'Item id')
        .option('--out <dir>', 'Export directory (default: <works_dir>/kk-desk/exports/<slug>)')
        .action(async (options: CommonOptions & { item: string; out?: string }) => {
            const result = await withContext(options, async (ctx) => {
                const item = await resolveDeskItem(ctx, options.item);
                // Exports are human-readable copies: they never land in the frozen
                // `articles/<slug>/` workspace, whose digests a later publish verifies (0512 R2).
                const outDir = options.out?.trim()
                    ? resolve(options.out.trim())
                    : safeArticleDir(ctx.exportsDir, item.slug === '' ? item.id : item.slug);
                return exportProduction(ctx.store, {
                    itemId: (await resolveDeskItem(ctx, options.item)).id,
                    outDir,
                    figuresDir: join(ctx.filesDir, options.item.replace(/[^A-Za-z0-9_-]/g, '_')),
                    fs: ctx.fs,
                });
            });
            emit(options, result, `exported ${result.files.length} file(s) to ${result.outDir}`);
        });

    common(desk.command('readiness'))
        .description('G861 cutover gate: G86 tasks done and the G86 acceptance artifact PASS')
        .option('--project <path>', 'Project root owning .spur/run (default: cwd)')
        .action(async (options: CommonOptions & { project?: string }) => {
            const projectPath = options.project ?? process.cwd();
            const result = await checkCutoverReadiness({ projectPath, fs: createNodeFileSystem() });
            if (!result.ready) {
                const failures = result.checks.filter((check) => !check.ok).map((check) => check.detail);
                fail(`cutover refused:\n- ${failures.join('\n- ')}`);
            }
            emit(options, result, result.checks.map((check) => check.detail).join(' · '));
        });

    common(desk.command('migrate-itc'))
        .description(`Import legacy ${LEGACY_ITC_DIR} workspaces (dry run unless --apply)`)
        .option('--apply', 'Write the import (the legacy workspace is only ever read)')
        .action(async (options: CommonOptions & { apply?: boolean }) => {
            const result = await withContext(options, async (ctx) => {
                if (options.apply !== true) {
                    return { dryRun: true as const, rows: await planMigration({ worksDir: ctx.worksDir, fs: ctx.fs }) };
                }
                const applied = await applyMigration({
                    worksDir: ctx.worksDir,
                    fs: ctx.fs,
                    store: ctx.store,
                    filesDir: ctx.filesDir,
                });
                return { dryRun: false as const, ...applied };
            });
            const rows = result.rows;
            const summary = result.dryRun
                ? `${rows.filter((row) => row.status === 'importable').length} importable, ${rows.filter((row) => row.status === 'skipped').length} skipped (dry run)`
                : `${result.imported.length} imported, ${result.skipped.length} skipped`;
            emit(options, result, summary);
        });

    const style = desk.command('style').description('Voice cards: list, add, extract from samples or a URL');
    common(style.command('list'))
        .description('List the merged card catalog (shipped presets + your cards)')
        .action(async (options: CommonOptions) => {
            const config = await withContext(options, async (ctx) => readDeskConfig(ctx.fs, ctx.configPath));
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
                const card = await withContext(options, async (ctx) => {
                    if (options.url !== undefined) {
                        const { resolvePublicHostAddresses } = await import('../desk/harvest');
                        return extractStyleFromUrl(options.url, {
                            fs: ctx.fs,
                            configPath: ctx.configPath,
                            runners,
                            locale,
                            resolveDns: resolvePublicHostAddresses,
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
            const result = await withContext(options, async (ctx) => {
                const text = options.csv === '-' ? await Bun.stdin.text() : await ctx.fs.readFile(options.csv);
                return importMetrics(ctx.store, parseMetricsCsv(text));
            });
            emit(options, result, `imported ${result.imported} metric row(s)`);
        });
    common(insights.command('sync'))
        .description('Sync one account or every connected account into a Bot Fetch run (bot readback by default)')
        .option('--platform <platform>', 'canonical publish-plugin id: xhs | wechatmp | juejin | x | medium | …')
        .option('--handle <handle>', 'Account handle')
        .option('--all', 'Sync every connected account in one Bot Fetch run')
        .option('--importer <id>', 'bot-readback (default, sources from <config>/desk/readback.json) | external-cli')
        .option('--bin <bin>', 'external-cli: the vendor binary (argv only, never a shell)')
        .option(
            '--arg <value>',
            'external-cli: one argv entry ({handle} is substituted)',
            (value: string, previous: string[]) => [...previous, value],
            [],
        )
        .action(
            async (
                options: CommonOptions & {
                    platform?: string;
                    handle?: string;
                    all?: boolean;
                    importer?: string;
                    bin?: string;
                    arg?: string[];
                },
            ) => {
                const wantsAll = options.all === true;
                if (wantsAll && (options.platform !== undefined || options.handle !== undefined)) {
                    fail('pass --all alone, or a single --platform and --handle');
                }
                if (!wantsAll && (options.platform === undefined || options.handle === undefined)) {
                    fail('pass --all, or both --platform and --handle');
                }
                if (wantsAll && options.importer === 'external-cli') {
                    fail('external-cli syncs one account at a time; drop --all');
                }
                const external =
                    options.importer === 'external-cli'
                        ? options.bin === undefined || (options.arg ?? []).length === 0
                            ? fail('external-cli needs --bin and at least one --arg')
                            : externalCliImporter({ bin: options.bin, args: options.arg ?? [] })
                        : null;
                const result = await withContext(options, async (ctx) =>
                    syncDeskReadback({
                        store: ctx.store,
                        worksDir: ctx.worksDir,
                        fs: ctx.fs,
                        importer:
                            external ??
                            botReadbackImporter({ loadSources: () => readDeskReadback(ctx.fs, ctx.configPath) }),
                        ...(wantsAll ? { all: true } : {}),
                        ...(options.platform === undefined ? {} : { platform: options.platform }),
                        ...(options.handle === undefined ? {} : { handle: options.handle }),
                    }),
                );
                const single = result.results[0];
                // Single-account sync keeps the `{ platform, handle, available, inserted, ... }` shape
                // existing callers parse; `--all` adds the per-account `results` list.
                const payload = wantsAll
                    ? result
                    : { runId: result.runId, status: result.status, artifactDir: result.artifactDir, ...single };
                const line = wantsAll
                    ? `readback ${result.runId}: ${result.results.length} account(s), ${result.status}`
                    : single === undefined
                      ? `readback ${result.runId}: no account synced, ${result.status}`
                      : single.available
                        ? `${single.platform}/${single.handle}: ${single.inserted} new, ${single.updated} updated (run ${result.runId})`
                        : `${single.platform}/${single.handle}: unavailable — ${single.reason ?? 'unknown reason'} (run ${result.runId})`;
                emit(options, payload, line);
            },
        );

    common(insights.command('learn'))
        .description('Propose writing rules from edit ratios and imported metrics (stored inactive)')
        .action(async (options: CommonOptions) => {
            const result = await withContext(options, async (ctx) => learnRules(ctx.store, ctx.fs, ctx.configPath));
            emit(options, result, `${result.proposed.length} rule proposal(s)`);
        });
    common(insights.command('rule'))
        .description('Activate or add a writing rule')
        .requiredOption('--id <id>', 'Rule id')
        .requiredOption('--text <text>', 'Rule text')
        .option('--activate', 'Mark the rule active')
        .action(async (options: CommonOptions & { id: string; text: string; activate?: boolean }) => {
            const rules = await withContext(options, async (ctx) =>
                upsertDeskRule(ctx.fs, ctx.configPath, {
                    id: options.id,
                    text: options.text,
                    active: options.activate === true,
                }),
            );
            emit(options, { rules }, `rule ${options.id} saved`);
        });
}
