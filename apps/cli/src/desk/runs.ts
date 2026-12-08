import { join } from 'node:path';
import type { DeskStore } from '@gobing-ai/kk-store';
import { NodeProcessExecutor } from '@gobing-ai/ts-runtime';
import { BUILTIN_CONTENT_TYPES } from '../content-types';
import { resolvePackageRoot } from '../package-root';
import { extractJson, type ProcessRunner } from './agent';

/**
 * The HITL resume seam for Media Desk (G866 R5).
 *
 * One method: whatever actually advances a paused Spur workflow run. The route owns the guards
 * (actions on, same origin, `X-KK-Action`), the tracked-run check and the answer schema; this adapter
 * owns the transport, so the Board handler never shells out itself and a test never spawns `spur`.
 */
export interface WorkflowRunner {
    continue(input: {
        runId: string;
        answer?: string;
        answerText?: string;
    }): Promise<{ runId: string; status: string }>;
}

/** Options for {@link createSpurWorkflowRunner}. */
export interface SpurWorkflowRunnerOptions {
    /** `spur` binary; tests inject a fake. */
    bin?: string;
    /** Process seam; defaults to the no-shell `NodeProcessExecutor`. */
    executor?: ProcessRunner;
    timeoutMs?: number;
}

/**
 * The production {@link WorkflowRunner}: `spur workflow continue <runId> --yes --json`.
 *
 * `--yes` skips the CLI's own interactive confirmation — the operator's decision already arrived as
 * the route's validated payload, and `--answer`/`--answer-text` carry it into the paused gate.
 */
export function createSpurWorkflowRunner(options: SpurWorkflowRunnerOptions = {}): WorkflowRunner {
    const executor = options.executor ?? new NodeProcessExecutor();
    const bin = options.bin ?? 'spur';
    return {
        async continue(input) {
            const args = ['workflow', 'continue', input.runId, '--yes', '--no-logo', '--json'];
            if (input.answer !== undefined) args.push('--answer', input.answer);
            if (input.answerText !== undefined) args.push('--answer-text', input.answerText);
            const child = await executor.run({ command: bin, args, timeout: options.timeoutMs ?? 60_000 });
            if (child.exitCode !== 0) {
                throw new Error(
                    `kk.desk.runs.continue_failed: spur workflow continue exited ${child.exitCode}: ${child.stderr
                        .trim()
                        .slice(0, 400)}`,
                );
            }
            const resumed = extractJson(child.stdout) as { runId?: string; status?: string };
            return { runId: resumed.runId ?? input.runId, status: resumed.status ?? 'unknown' };
        },
    };
}

/** The async launch seam (G866 R4): whatever starts a shipped Spur workflow without waiting on it. */
export interface WorkflowLauncher {
    launch(input: { workflow: string; vars: Record<string, string> }): Promise<{ runId: string; status: string }>;
}

/** Options for {@link createSpurWorkflowLauncher}. */
export interface SpurWorkflowLauncherOptions extends SpurWorkflowRunnerOptions {
    /** Package root holding `plugins/kk/workflows/`; resolved from the installed package when omitted. */
    packageRoot?: string;
}

/**
 * The production {@link WorkflowLauncher}: `spur workflow run <workflow>.yaml --async --json`.
 *
 * `--async` returns as soon as the run is enqueued, so the HTTP handler holds the request only for the
 * enqueue, never for a multi-minute render.
 */
export function createSpurWorkflowLauncher(options: SpurWorkflowLauncherOptions = {}): WorkflowLauncher {
    const executor = options.executor ?? new NodeProcessExecutor();
    const bin = options.bin ?? 'spur';
    return {
        async launch(input) {
            const root = options.packageRoot ?? (await resolvePackageRoot());
            const workflowPath = join(root, 'plugins/kk/workflows', `${input.workflow}.yaml`);
            const args = ['workflow', 'run', workflowPath, '--vars', JSON.stringify(input.vars), '--async', '--json'];
            const child = await executor.run({ command: bin, args, timeout: options.timeoutMs ?? 60_000 });
            if (child.exitCode !== 0) {
                throw new Error(
                    `kk.desk.generate.launch_failed: ${input.workflow} launch exited ${child.exitCode}: ${child.stderr
                        .trim()
                        .slice(0, 400)}`,
                );
            }
            const launched = extractJson(child.stdout) as { runId?: string };
            return { runId: launched.runId ?? '', status: 'launched' };
        },
    };
}

/** Options for {@link launchDeskGeneration}. */
export interface DeskGenerationOptions {
    itemId: string;
    /** Works root; each workflow's run directory lives under it. */
    worksDir: string;
    launcher: WorkflowLauncher;
}

/** What an async generation launch returns. */
export interface DeskGenerationResult {
    productionId: string;
    workflow: string;
    runId: string;
    status: string;
}

/**
 * Launch the long-running generation workflow an item's output type is registered to (G866 R4).
 *
 * Only the workflows that render outside the Board process launch here; `kk-desk-generate` formats
 * (article, image, storyboard) already produce in-process through `/api/desk/produce`. The production
 * row is written after a successful launch, so a refused launch leaves no orphan row behind.
 *
 * @throws when the item is unknown, renders in-process, or is a video without an authored brief.
 */
export async function launchDeskGeneration(
    store: DeskStore,
    options: DeskGenerationOptions,
): Promise<DeskGenerationResult> {
    const item = await store.getItem(options.itemId);
    if (item === null) throw new Error(`kk.desk.generate: unknown item '${options.itemId}'`);
    // ponytail: builtin registry only; read the operator's content_types override if one ever remaps a desk format.
    const workflow = BUILTIN_CONTENT_TYPES[item.outputType]?.workflow ?? 'kk-desk-generate';
    const ideaFile = item.sourcePath ?? '';
    // Each workflow takes the idea XOR a topic: the durable desk-idea file when there is one.
    const topic = ideaFile === '' ? item.title : '';
    let vars: Record<string, string>;
    if (workflow === 'kk-music') {
        vars = { topic, idea_file: ideaFile, format: 'song', works: options.worksDir };
    } else if (workflow === 'kk-solo-podcast') {
        const slug = item.slug === '' ? item.id : item.slug;
        vars = { topic, input_file: ideaFile, work_dir: join(options.worksDir, 'kk-solo-podcast', slug) };
    } else if (workflow === 'kk-video-generate') {
        // kk-video-generate renders from an authored brief.yaml, which a desk idea is not.
        throw new Error(
            'kk.desk.generate.brief_required: kk-video-generate needs an authored brief.yaml — produce the storyboard here, then run the workflow with brief_file',
        );
    } else {
        throw new Error(`kk.desk.generate.in_process: '${item.outputType}' renders in-process — use /api/desk/produce`);
    }
    const launched = await options.launcher.launch({ workflow, vars });
    const production = await store.createProduction(item.id, 'generate', item.outputType);
    if (launched.runId !== '') await store.setProductionRunId(production.id, launched.runId);
    return { productionId: production.id, workflow, runId: launched.runId, status: launched.status };
}
