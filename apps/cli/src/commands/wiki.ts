import { type Command, CommanderError } from 'commander';
import { consoleOutput, toJson } from '../output';
import {
    printComputationOutcome,
    runComputationAdmit,
    runComputationAttest,
    runComputationExec,
    runComputationPlan,
    runComputationRevoke,
    runComputationStatus,
} from '../wiki/computation';
import { runIngest } from '../wiki/ingest';
import { printInputOutcome, runCapture, runInputShow, runInputsList } from '../wiki/inputs';
import { printLinkOutcome, runLink } from '../wiki/link';
import { printLintOutcome, runLint } from '../wiki/lint';
import { printMaintenanceOutcome, runCompile, runGc, runMerge, runRecover } from '../wiki/maintenance';
import { printMigrateOkfOutcome, runMigrateOkf } from '../wiki/migrate-okf';
import { printOkfOutcome, runExportOkf, runImportOkf } from '../wiki/okf';
import { printProposalOutcome, runProposalApply, runProposalValidate } from '../wiki/proposal';
import { printRetrievalOutcome, runContext, runPublish, runQuery, runSync } from '../wiki/retrieval';
import { printTagOutcome, runTag, type TagMode } from '../wiki/tags';
import { printWriteOutcome, runSummarize, runSynthesize } from '../wiki/write-verbs';

/** Options accepted by `kk wiki ingest`. */
interface WikiIngestOptions {
    type?: string;
    out?: string;
    json?: boolean;
}

/**
 * `kk wiki ingest <source|-> [--type=url|pdf|html|rss] [--out <dir>] [--json]` (feature I1, task 0355).
 *
 * The verb normalises one file, URL or stdin body into a layer-1 raw snapshot. It never calls a
 * model: html/pdf/url go through the markitdown normaliser, everything else is written as given.
 */
async function ingestAction(source: string, options: WikiIngestOptions): Promise<void> {
    const outcome = await runIngest({ source, type: options.type, out: options.out, json: options.json });
    if (outcome.ok) {
        if (options.json === true) consoleOutput.write(toJson(outcome.payload));
        else consoleOutput.write(`raw snapshot: ${outcome.payload.path}`);
        return;
    }
    const message = `kk.wiki.ingest: ${outcome.payload.error}`;
    if (options.json === true) consoleOutput.write(toJson({ ok: false, error: outcome.payload.error }));
    consoleOutput.error(message);
    throw new CommanderError(outcome.code, 'kk.wiki.ingest', message);
}

/** `kk wiki link [--fix]`: report unlinked mentions of page titles, or inject them. */
async function linkAction(options: { fix?: boolean; json?: boolean }): Promise<void> {
    const outcome = await runLink({ fix: options.fix === true, json: options.json === true });
    printLinkOutcome(outcome, options.json === true);
    if (!outcome.ok) throw new CommanderError(outcome.code, 'kk.wiki.link', 'kk.wiki.link failed');
}

/** `kk wiki lint`: audit the vault; exits 1 when findings exist. */
async function lintAction(options: { json?: boolean; strictTags?: boolean }): Promise<void> {
    const outcome = await runLint({ json: options.json === true, strictTags: options.strictTags === true });
    printLintOutcome(outcome, options.json === true);
    if (outcome.code !== 0) throw new CommanderError(outcome.code, 'kk.wiki.lint', 'kk.wiki.lint findings');
}

/** `kk wiki summarize <file> --from <-|path>`: place authored text into a summary section. */
async function summarizeAction(target: string, options: { from: string; json?: boolean }): Promise<void> {
    const outcome = await runSummarize({ target, from: options.from, json: options.json === true });
    printWriteOutcome(outcome, options.json === true);
    if (!outcome.ok) throw new CommanderError(outcome.code, 'kk.wiki.summarize', 'kk.wiki.summarize failed');
}

/** `kk wiki synthesize <topic|file> --from <-|path>`: create or extend a page from authored text. */
async function synthesizeAction(
    target: string,
    options: {
        from: string;
        type?: string;
        section?: string;
        source?: string[];
        tag?: string[];
        skipTags?: boolean;
        json?: boolean;
    },
): Promise<void> {
    const outcome = await runSynthesize({
        target,
        from: options.from,
        type: options.type,
        section: options.section,
        sources: options.source,
        tags: options.tag,
        skipTags: options.skipTags === true,
        json: options.json === true,
    });
    printWriteOutcome(outcome, options.json === true);
    if (!outcome.ok) throw new CommanderError(outcome.code, 'kk.wiki.synthesize', 'kk.wiki.synthesize failed');
}

/** `kk wiki tag [page] --pending | --vocabulary | --from <file> | --tag <t>… [--apply]`. */
async function tagAction(
    page: string | undefined,
    options: {
        pending?: boolean;
        vocabulary?: boolean;
        tag?: string[];
        from?: string;
        apply?: boolean;
        json?: boolean;
    },
): Promise<void> {
    const mode: TagMode =
        options.vocabulary === true
            ? 'vocabulary'
            : options.pending === true
              ? 'pending'
              : options.from !== undefined
                ? 'batch'
                : 'page';
    const outcome = await runTag({
        target: page,
        pending: options.pending === true,
        vocabulary: options.vocabulary === true,
        tags: options.tag,
        from: options.from,
        apply: options.apply === true,
        json: options.json === true,
    });
    printTagOutcome(outcome, options.json === true, mode);
    if (!outcome.ok) throw new CommanderError(outcome.code, 'kk.wiki.tag', 'kk.wiki.tag failed');
}

/** `kk wiki merge <source> <target>`. */
async function mergeAction(source: string, target: string, options: { json?: boolean }): Promise<void> {
    const outcome = await runMerge({ from: source, to: target, json: options.json === true });
    printMaintenanceOutcome(outcome, options.json === true);
    if (!outcome.ok) throw new CommanderError(outcome.code, 'kk.wiki.merge', 'kk.wiki.merge failed');
}

/** `kk wiki compile [--dry-run]`. */
async function compileAction(options: { dryRun?: boolean; json?: boolean }): Promise<void> {
    const outcome = await runCompile({ dryRun: options.dryRun === true, json: options.json === true });
    printMaintenanceOutcome(outcome, options.json === true);
    if (!outcome.ok) throw new CommanderError(outcome.code, 'kk.wiki.compile', 'kk.wiki.compile failed');
}

/** `kk wiki gc [--yes]`. */
async function gcAction(options: { yes?: boolean; json?: boolean }): Promise<void> {
    const outcome = await runGc({ yes: options.yes === true, json: options.json === true });
    printMaintenanceOutcome(outcome, options.json === true);
    if (!outcome.ok) throw new CommanderError(outcome.code, 'kk.wiki.gc', 'kk.wiki.gc failed');
}

/** `kk wiki publish --target <dir>`. */
async function publishAction(options: { target: string; json?: boolean }): Promise<void> {
    const outcome = await runPublish({ value: options.target, json: options.json === true });
    printRetrievalOutcome(outcome, options.json === true);
    if (!outcome.ok) throw new CommanderError(outcome.code, 'kk.wiki.publish', 'kk.wiki.publish failed');
}

/** `kk wiki sync <remote> [--dry-run]`. */
async function syncAction(remote: string, options: { dryRun?: boolean; json?: boolean }): Promise<void> {
    const outcome = await runSync({ value: remote, dryRun: options.dryRun === true, json: options.json === true });
    printRetrievalOutcome(outcome, options.json === true);
    if (!outcome.ok) throw new CommanderError(outcome.code, 'kk.wiki.sync', 'kk.wiki.sync failed');
}

/** `kk wiki query <prompt>`. */
async function queryAction(prompt: string, options: { limit?: string; json?: boolean }): Promise<void> {
    const outcome = await runQuery({
        value: prompt,
        limit: options.limit === undefined ? undefined : Number(options.limit),
        json: options.json === true,
    });
    printRetrievalOutcome(outcome, options.json === true);
    if (!outcome.ok) throw new CommanderError(outcome.code, 'kk.wiki.query', 'kk.wiki.query failed');
}

/** `kk wiki context <topic>`. */
async function contextAction(topic: string, options: { depth?: string; json?: boolean }): Promise<void> {
    const outcome = await runContext({
        value: topic,
        depth: options.depth === undefined ? undefined : Number(options.depth),
        json: options.json === true,
    });
    printRetrievalOutcome(outcome, options.json === true);
    if (!outcome.ok) throw new CommanderError(outcome.code, 'kk.wiki.context', 'kk.wiki.context failed');
}

/** `kk wiki recover <operationId>`. */
async function recoverAction(operationId: string, options: { json?: boolean }): Promise<void> {
    const outcome = await runRecover({ operationId, json: options.json === true });
    printMaintenanceOutcome(outcome, options.json === true);
    if (!outcome.ok) throw new CommanderError(outcome.code, 'kk.wiki.recover', 'kk.wiki.recover failed');
}

/**
 * `kk wiki migrate-okf [--apply] [--include-user-edited]`: explicit legacy → canonical migration.
 * Exit 1 names the operation and the `kk wiki recover <operationId>` follow-up on conflict.
 */
async function migrateOkfAction(options: {
    apply?: boolean;
    includeUserEdited?: boolean;
    vault?: string;
    json?: boolean;
}): Promise<void> {
    const outcome = await runMigrateOkf({
        apply: options.apply === true,
        includeUserEdited: options.includeUserEdited === true,
        vault: options.vault,
        json: options.json === true,
    });
    printMigrateOkfOutcome(outcome, options.json === true);
    if (!outcome.ok) {
        throw new CommanderError(outcome.code, 'kk.wiki.migrate-okf', 'kk.wiki.migrate-okf failed');
    }
}

/** `kk wiki import-okf <bundle> [--apply]`. */
async function importOkfAction(bundle: string, options: { apply?: boolean; json?: boolean }): Promise<void> {
    const outcome = await runImportOkf({ bundle, apply: options.apply === true, json: options.json === true });
    printOkfOutcome(outcome, options.json === true);
    if (!outcome.ok) throw new CommanderError(outcome.code, 'kk.wiki.import-okf', 'kk.wiki.import-okf failed');
}

/** `kk wiki export-okf --target <dir>`. */
async function exportOkfAction(options: { target: string; json?: boolean }): Promise<void> {
    const outcome = await runExportOkf({ target: options.target, json: options.json === true });
    printOkfOutcome(outcome, options.json === true);
    if (!outcome.ok) throw new CommanderError(outcome.code, 'kk.wiki.export-okf', 'kk.wiki.export-okf failed');
}

/** `kk wiki capture <source|-> --type <url|text>`. */
async function captureAction(source: string, options: { type: string; json?: boolean }): Promise<void> {
    const outcome = await runCapture({ source, type: options.type, json: options.json === true });
    printInputOutcome(outcome, options.json === true);
    if (!outcome.ok) throw new CommanderError(outcome.code, 'kk.wiki.capture', 'kk.wiki.capture failed');
}

/** `kk wiki inputs`. */
async function inputsAction(options: { json?: boolean }): Promise<void> {
    const outcome = await runInputsList({ json: options.json === true });
    printInputOutcome(outcome, options.json === true);
    if (!outcome.ok) throw new CommanderError(outcome.code, 'kk.wiki.inputs', 'kk.wiki.inputs failed');
}

/** `kk wiki input <id>`. */
async function inputShowAction(id: string, options: { json?: boolean }): Promise<void> {
    const outcome = await runInputShow({ inputId: id, json: options.json === true });
    printInputOutcome(outcome, options.json === true);
    if (!outcome.ok) throw new CommanderError(outcome.code, 'kk.wiki.input', 'kk.wiki.input failed');
}

/** `kk wiki proposal validate <file>`. */
async function proposalValidateAction(file: string, options: { json?: boolean }): Promise<void> {
    const outcome = await runProposalValidate({ file, json: options.json === true });
    printProposalOutcome(outcome, options.json === true);
    if (!outcome.ok) throw new CommanderError(outcome.code, 'kk.wiki.proposal', 'kk.wiki.proposal validate failed');
}

/** `kk wiki proposal apply <id> [--reject]`. */
async function proposalApplyAction(id: string, options: { reject?: boolean; json?: boolean }): Promise<void> {
    const outcome = await runProposalApply({
        proposalId: id,
        reject: options.reject === true,
        json: options.json === true,
    });
    printProposalOutcome(outcome, options.json === true);
    if (!outcome.ok) throw new CommanderError(outcome.code, 'kk.wiki.proposal', 'kk.wiki.proposal apply failed');
}

/** Register the `wiki` noun. One subcommand module per verb (docs/design/kk-wiki.md §1). */
export function registerWikiCommand(parent: Command): void {
    const wiki = parent.command('wiki').description('Deterministic Markdown vault mechanics (ADR-048)');

    wiki.command('ingest')
        .description('Normalise a file, URL or stdin body into a layer-1 raw snapshot')
        .argument('<source>', 'File path, http(s) URL, or - for stdin')
        .option('--type <type>', 'Source type: url | pdf | html | rss (default: from the extension)')
        .option('--out <dir>', 'Raw directory override (default: wiki.raw from kk.config.json)')
        .option('--json', 'Print one JSON document instead of a one-line summary')
        .action(ingestAction);

    wiki.command('link')
        .description('Report unlinked mentions of existing page titles; --fix injects them')
        .option('--fix', 'Rewrite the reported mentions to [Surface](path)')
        .option('--json', 'Print one JSON document')
        .action(linkAction);

    wiki.command('summarize')
        .description('Place authored summary text into a page and link the references it mentions')
        .argument('<target>', 'Vault-relative page path, e.g. concepts/vector-index.md')
        .requiredOption('--from <source>', 'Text source: - for stdin, or a file path')
        .option('--json', 'Print one JSON document')
        .action(summarizeAction);

    wiki.command('synthesize')
        .description('Create a page for a new topic, or extend an existing page, from authored text')
        .argument(
            '<target>',
            'Topic title or vault-relative page path (relative to the content dir; content/-prefixed and absolute paths inside the vault are accepted)',
        )
        .requiredOption('--from <source>', 'Text source: - for stdin, or a file path')
        .option(
            '--type <pageType>',
            'Page class for a created page (open string, e.g. concept | entity | hub | source | index)',
        )
        .option(
            '--section <heading>',
            'Heading text (without #s) to place the material under; ignored on a guarded page',
        )
        .option(
            '--source <id>',
            'Raw snapshot id or path the material came from, recorded in frontmatter sources (repeatable)',
            (value: string, previous: string[] = []) => [...previous, value],
        )
        .option(
            '--tag <tag>',
            'Authored tag to normalize and write (repeatable); a nonempty list unions into the page tags',
            (value: string, previous: string[] = []) => [...previous, value],
        )
        .option('--skip-tags', "Write no tags and keep an existing page's tags as they are; cannot combine with --tag")
        .option('--json', 'Print one JSON document')
        .action(synthesizeAction);

    wiki.command('tag')
        .description("Replace a page's tags, or read the vault's tag state (--pending, --vocabulary, --from)")
        .argument(
            '[page]',
            'Content-relative page path (content/-prefixed and absolute paths inside the vault are accepted)',
        )
        .option('--pending', 'List valid pages whose tags are empty; exclusive with a page, --tag, --from and --apply')
        .option(
            '--vocabulary',
            'List the tags in use with their page counts; exclusive with every edit option and --pending',
        )
        .option('--from <file>', 'JSON mapping of {path, tags} entries written as one operation; - reads stdin')
        .option(
            '--tag <tag>',
            "Tag to write (repeatable); replaces the page's tags with the normalized set",
            (value: string, previous: string[] = []) => [...previous, value],
        )
        .option('--apply', 'Write the change through the managed write seam (previews the result by default)')
        .option('--json', 'Print one JSON document')
        .addHelpText(
            'after',
            [
                '',
                'Tags are authored, never inferred from page text (ADR-068). 3-6 tags per page is the',
                'house convention, and a tag is a routing signal: `kk wiki query` scores a tag hit above',
                'body text and the compiled MAP.md lists every page with its tags. Tokens normalize to',
                'slugs (`#Agent Skills`, `agent_skills` → `agent-skills`); Unicode is kept.',
                '',
                'Examples:',
                '  $ kk wiki tag --pending --json',
                '  $ kk wiki tag --vocabulary',
                '  $ kk wiki tag concepts/vector-index.md --tag retrieval --tag hnsw --apply',
                '  $ kk wiki tag --from tags.json --apply',
            ].join('\n'),
        )
        .action(tagAction);

    wiki.command('merge')
        .description('Merge a source page into a target page, leaving a redirect and rewriting inbound links')
        .argument('<source>', 'Page path or slug to absorb')
        .argument('<target>', 'Page path or slug to survive')
        .option('--json', 'Print one JSON document')
        .action(mergeAction);

    wiki.command('compile')
        .description('Regenerate content/index.md and content/MAP.md from the vault structure')
        .option('--dry-run', 'Report the files that would change without writing them')
        .option('--json', 'Print one JSON document')
        .action(compileAction);

    wiki.command('gc')
        .description('Reclaim unreferenced raw snapshots; prints the plan unless --yes is passed')
        .option('--yes', 'Delete the planned files')
        .option('--json', 'Print one JSON document')
        .action(gcAction);

    wiki.command('publish')
        .description('Project content/ into a Quartz-compatible tree at --target')
        .requiredOption('--target <dir>', 'Destination directory (the published tree lands under <dir>/content)')
        .option('--json', 'Print one JSON document')
        .action(publishAction);

    wiki.command('sync')
        .description('Resolve a configured remote into its command; --dry-run transfers nothing')
        .argument('<remote>', 'Remote name declared in kk.config.json wiki.remotes')
        .option('--dry-run', 'Print the resolved command without transferring')
        .option('--json', 'Print one JSON document')
        .action(syncAction);

    wiki.command('query')
        .description('Rank vault pages against a prompt and print their paths')
        .argument('<prompt>', 'Search prompt')
        .option('--limit <n>', 'Maximum hits (default 10)')
        .option('--json', 'Print one JSON document')
        .action(queryAction);

    wiki.command('context')
        .description('Pack the topic page and its graph neighbours into one Markdown block')
        .argument('<topic>', 'Topic title or slug')
        .option('--depth <n>', 'Neighbour depth (default 1)')
        .option('--json', 'Print one JSON document')
        .action(contextAction);

    wiki.command('lint')
        .description('Audit the vault for broken links, orphan pages and frontmatter defects')
        .option('--strict-tags', 'Also fail a page that carries no tags (a fail-closed authoring pipeline)')
        .option('--json', 'Print one JSON document')
        .action(lintAction);

    wiki.command('recover')
        .description('Reconcile an interrupted wiki write operation from its durable recovery manifest')
        .argument('<operationId>', 'Operation identifier under .kk/wiki/operations/<operationId>')
        .option('--json', 'Print one JSON document')
        .action(recoverAction);

    wiki.command('migrate-okf')
        .description('Plan (or apply) the one-time legacy vault migration to the canonical OKF-compatible format')
        .option('--apply', 'Write every planned change through one guarded recovery operation')
        .option('--include-user-edited', 'Also migrate pages marked user_edited: true')
        .option('--vault <dir>', 'Vault root override (default: kk.config.json wiki.root)')
        .option('--json', 'Print one JSON document')
        .action(migrateOkfAction);

    wiki.command('import-okf')
        .description('Validate and stage (or apply) an external OKF bundle with compatibility diagnostics')
        .argument('<bundle>', 'Path to the external OKF directory')
        .option('--apply', 'Apply staged changes through the guarded recovery seam')
        .option('--json', 'Print one JSON document')
        .action(importOkfAction);

    wiki.command('export-okf')
        .description('Non-destructively export the vault into an OKF-compatible Markdown directory')
        .requiredOption('--target <dir>', 'Destination directory (must sit outside vault content/)')
        .option('--json', 'Print one JSON document')
        .action(exportOkfAction);

    wiki.command('capture')
        .description(
            'Durably capture a URL, text, or local file into .kk/wiki/inputs and append received to the journal',
        )
        .argument('<source>', 'URL, text, local file path, or - for stdin (text/url only)')
        .requiredOption('--type <type>', 'Input type: url | text | file')
        .option('--json', 'Print one JSON document')
        .action(captureAction);

    wiki.command('inputs')
        .description('List reduced wiki input history, attempts, and affected page revisions')
        .option('--json', 'Print one JSON document')
        .action(inputsAction);

    wiki.command('input')
        .description('Inspect one wiki input record and its attempt history')
        .argument('<id>', 'Input identifier (in_...)')
        .option('--json', 'Print one JSON document')
        .action(inputShowAction);

    wiki.command('proposal-validate')
        .description('Validate proposal paths, provenance, and preimages without mutating content')
        .argument('<file>', 'Path to proposal JSON file')
        .option('--json', 'Print one JSON document')
        .action(proposalValidateAction);

    wiki.command('proposal-apply')
        .description('Apply an accepted proposal through guarded recovery, or record rejection with --reject')
        .argument('<id>', 'Validated proposal identifier')
        .option('--reject', 'Record rejection without mutating canonical pages')
        .option('--json', 'Print one JSON document')
        .action(proposalApplyAction);

    const comp = wiki.command('computation').description('Plan, admit, revoke, and execute attested wiki computations');

    comp.command('plan')
        .description('Preview canonical computation plan and planSha without executing')
        .argument('<page>', 'Relative path to computation page under contentDir')
        .requiredOption('--params <file>', 'Path to JSON parameters file')
        .option('--json', 'Print one JSON document')
        .action(async (page: string, opts: { params: string; json?: boolean }) => {
            const outcome = await runComputationPlan({ page, params: opts.params, json: opts.json });
            printComputationOutcome(outcome, opts.json ?? false);
            if (!outcome.ok) throw new CommanderError(outcome.code, 'kk.wiki.computation', 'computation plan failed');
        });

    comp.command('admit')
        .description('Explicitly admit a supported computation definition by expected SHA-256')
        .argument('<page>', 'Relative path to computation page under contentDir')
        .requiredOption('--expected-definition <sha>', 'Expected SHA-256 of raw page bytes')
        .option('--json', 'Print one JSON document')
        .action(async (page: string, opts: { expectedDefinition: string; json?: boolean }) => {
            const outcome = await runComputationAdmit({
                page,
                expectedDefinition: opts.expectedDefinition,
                json: opts.json,
            });
            printComputationOutcome(outcome, opts.json ?? false);
            if (!outcome.ok) throw new CommanderError(outcome.code, 'kk.wiki.computation', 'computation admit failed');
        });

    comp.command('revoke')
        .description('Idempotently revoke prior computation admissions for a page')
        .argument('<page>', 'Relative path to computation page under contentDir')
        .option('--json', 'Print one JSON document')
        .action(async (page: string, opts: { json?: boolean }) => {
            const outcome = await runComputationRevoke({ page, json: opts.json });
            printComputationOutcome(outcome, opts.json ?? false);
            if (!outcome.ok) throw new CommanderError(outcome.code, 'kk.wiki.computation', 'computation revoke failed');
        });

    comp.command('run')
        .description('Execute an admitted computation against expected planSha (built CLI only)')
        .argument('<page>', 'Relative path to computation page under contentDir')
        .requiredOption('--params <file>', 'Path to JSON parameters file')
        .requiredOption('--expected-plan <sha>', 'Expected planSha from computation plan')
        .option('--json', 'Print one JSON document')
        .action(async (page: string, opts: { params: string; expectedPlan: string; json?: boolean }) => {
            const outcome = await runComputationExec({
                page,
                params: opts.params,
                expectedPlan: opts.expectedPlan,
                json: opts.json,
            });
            printComputationOutcome(outcome, opts.json ?? false);
            if (!outcome.ok) throw new CommanderError(outcome.code, 'kk.wiki.computation', 'computation run failed');
        });

    comp.command('attest')
        .description('Independently replay a registered computation run and emit a verdict (built CLI only)')
        .argument('<run-id>', 'Registered computation run identifier (run_...)')
        .option('--json', 'Print one JSON document')
        .action(async (runId: string, opts: { json?: boolean }) => {
            const outcome = await runComputationAttest({ runId, json: opts.json });
            printComputationOutcome(outcome, opts.json ?? false);
            if (!outcome.ok) {
                throw new CommanderError(outcome.code, 'kk.wiki.computation', 'computation attest failed');
            }
        });

    comp.command('status')
        .description('Compute current proof, trust, and freshness state for a computation run (read-only)')
        .argument('<run-id>', 'Registered computation run identifier (run_...)')
        .option('--json', 'Print one JSON document')
        .action(async (runId: string, opts: { json?: boolean }) => {
            const outcome = await runComputationStatus({ runId, json: opts.json });
            printComputationOutcome(outcome, opts.json ?? false);
            if (!outcome.ok) {
                throw new CommanderError(outcome.code, 'kk.wiki.computation', 'computation status failed');
            }
        });
}
