import { join } from 'node:path';
import type { DeskStore } from '@gobing-ai/kk-store';
import { type FileSystem, NodeProcessExecutor } from '@gobing-ai/ts-runtime';
import { resolvePackageRoot } from '../package-root';
import { resolveBundlePath } from '../publish-matrix';
import type { ProcessRunner } from './agent';
import { extractJson } from './agent';
import { safeArticleDir } from './roots';

/**
 * Hand a frozen desk article to the shared publish engine (ADR-069 R10 / task 0496 R2).
 *
 * kk-desk owns no transport. It launches `kk-publish.yaml` over the bundle it froze — the same
 * nine-node workflow every other noun uses (ADR-053) — which is why a new channel never touches this
 * module. Draft is the default: a live send needs `live: true`, and the workflow's own live gate
 * (ADR-022) still runs.
 */

/** Publish window shape: rehearsal, draft, or a live send. */
export type DeskPublishMode = 'dummy' | 'draft' | 'live';

/** The launcher seam: whatever actually starts `kk-publish.yaml`. */
export interface PublishLauncher {
    launch(input: {
        workDir: string;
        noun: string;
        preset: string;
        channels?: string;
        /** The `--dummy` flag word, or empty for a draft/live window (the engine rejects `:+` conditionals). */
        dummy: string;
        /** `live_channels` var: the channels promoted to live, or empty outside live mode. */
        liveChannels?: string;
        /** `live_confirm` var: true only in live mode, keeping ADR-022's send-confirm pause armed. */
        liveConfirm?: boolean;
    }): Promise<{ runId: string; status: string }>;
}

/** Options for {@link publishDeskArticle}. */
export interface PublishOptions {
    itemId: string;
    /** Article directory root (`<works_dir>/kk-desk/articles`). */
    articlesDir: string;
    fs: FileSystem;
    launcher: PublishLauncher;
    /** Publish preset name; the output type's desk preset unless overridden. */
    preset?: string;
    /** Comma-separated channel override, passed through to the matrix. */
    channels?: string;
    /** Explicit window shape. Omitted, `live: true` means live and anything else means `dummy`. */
    mode?: DeskPublishMode;
    /** Legacy live switch, kept for callers that predate `mode`. */
    live?: boolean;
}

/** What the publish hop returns. */
export interface PublishResult {
    workDir: string;
    bundlePath: string;
    runId: string;
    status: string;
    /** The window shape the launch actually used. */
    mode: DeskPublishMode;
    /** True when the launch was a rehearsal (`--dummy`). */
    dummy: boolean;
}

/** Default publish target for an unknown output type: the plain article preset. */
const DEFAULT_PUBLISH_TARGET = { noun: 'article', preset: 'desk-article' };

/** Per-output-type default preset and the `kk-publish` noun whose step verbs consume it. */
const PUBLISH_TARGET_BY_OUTPUT_TYPE: Readonly<Record<string, { noun: string; preset: string }>> = {
    article: DEFAULT_PUBLISH_TARGET,
    image: { noun: 'image', preset: 'desk-image' },
    song: { noun: 'music', preset: 'desk-music' },
    podcast: { noun: 'podcast', preset: 'desk-podcast' },
    video: { noun: 'video', preset: 'desk-video' },
    storyboard: DEFAULT_PUBLISH_TARGET,
};

/**
 * Launch the shared publish workflow over a frozen bundle.
 *
 * @param store - the desk store.
 * @param options - item, article directory, launcher and the window shape.
 * @throws when the item is unknown or has not been frozen yet — publishing an unfrozen article
 *   would hand the matrix a bundle whose digests never existed.
 */
export async function publishDeskArticle(store: DeskStore, options: PublishOptions): Promise<PublishResult> {
    const item = await store.getItem(options.itemId);
    if (item === null) throw new Error(`kk.desk.publish: unknown item '${options.itemId}'`);

    const workDir = safeArticleDir(options.articlesDir, item.slug === '' ? item.id : item.slug);
    const bundlePath = await resolveBundlePath(options.fs, workDir);
    if (!(await options.fs.exists(bundlePath))) {
        throw new Error(`kk.desk.publish: no frozen bundle at ${bundlePath} — run freeze first`);
    }

    const mode: DeskPublishMode = options.mode ?? (options.live === true ? 'live' : 'dummy');
    const target = PUBLISH_TARGET_BY_OUTPUT_TYPE[item.outputType] ?? DEFAULT_PUBLISH_TARGET;
    const dummy = mode === 'dummy' ? '--dummy' : '';
    const launched = await options.launcher.launch({
        workDir,
        noun: target.noun,
        preset: options.preset ?? target.preset,
        ...(options.channels === undefined ? {} : { channels: options.channels }),
        dummy,
        liveChannels: mode === 'live' ? (options.channels ?? '') : '',
        liveConfirm: mode === 'live',
    });
    const production = await store.createProduction(options.itemId, 'publish');
    // The run link is the async handoff's durable half (G866 R4): a Board can resolve the production
    // from the run id the launch returned, and the item detail surfaces it without a Spur round trip.
    if (launched.runId !== '') await store.setProductionRunId(production.id, launched.runId);
    await store.completeProduction(production.id, JSON.stringify({ ...launched, workDir, mode, dummy }));
    return { workDir, bundlePath, runId: launched.runId, status: launched.status, mode, dummy: dummy !== '' };
}

/** Options for {@link createWorkflowPublishLauncher}. */
export interface WorkflowPublishLauncherOptions {
    /** `spur` binary; tests inject the repo entry or a fake. */
    bin?: string;
    executor?: ProcessRunner;
    timeoutMs?: number;
    /** Package root carrying `plugins/kk/workflows/kk-publish.yaml`; defaults to the resolved package. */
    packageRoot?: string;
}

/**
 * The one production {@link PublishLauncher}: `spur workflow run kk-publish.yaml --async --json`.
 *
 * Shared by the CLI (`kk desk publish`) and the Board handler so the two surfaces launch the same
 * workflow with the same variables — duplicating it is how the Board drifts from the CLI (0511 R1).
 */
export function createWorkflowPublishLauncher(options: WorkflowPublishLauncherOptions = {}): PublishLauncher {
    const executor = options.executor ?? new NodeProcessExecutor();
    const bin = options.bin ?? 'spur';
    return {
        async launch(input) {
            const root = options.packageRoot ?? (await resolvePackageRoot());
            const workflowPath = join(root, 'plugins/kk/workflows/kk-publish.yaml');
            // `dummy` is a FLAG WORD, not a boolean (the engine rejects `:+` conditionals).
            const vars = JSON.stringify({
                work_dir: input.workDir,
                noun: input.noun,
                preset: input.preset,
                channels: input.channels ?? '',
                live_channels: input.liveChannels ?? '',
                live_confirm: input.liveConfirm === true ? 'true' : 'false',
                dummy: input.dummy,
            });
            const child = await executor.run({
                command: bin,
                args: ['workflow', 'run', workflowPath, '--vars', vars, '--async', '--json'],
                timeout: options.timeoutMs ?? 60_000,
            });
            if (child.exitCode !== 0) {
                throw new Error(
                    `kk.desk.publish.failed: kk-publish launch exited ${child.exitCode}: ${child.stderr.trim().slice(0, 400)}`,
                );
            }
            const launched = extractJson(child.stdout) as { runId?: string };
            return { runId: launched.runId ?? '', status: 'launched' };
        },
    };
}
