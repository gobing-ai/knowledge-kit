import type { ArtworkStatusEvidence } from '../contracts';
import type { DeskChannelRow, DeskPublishPresetRow, DeskRunDetail, DeskRunStep } from './client';

/**
 * Publish-drawer decisions (G867 R4).
 *
 * Split from the `publish-drawer.tsx` component on purpose: module resolution prefers `.tsx`, so a
 * `.ts` sibling would never be the entry a test loads — and the component's kit import is a
 * types-only host module that `bun test` cannot resolve.
 *
 * Kit-free on purpose: the drawer component imports `@gobing-ai/spur/board/ui` (a types-only host
 * module), so anything that lives beside it in a `.tsx` cannot be loaded by `bun test`. Every rule the
 * drawer follows — which modes exist, when a live run is allowed, what the payload is, how a
 * readiness badge reads — lives here as a pure function instead, and the component only renders it.
 */

/** The three publish modes, dummy first: the shipped default is a rehearsal (ADR-022). */
export type PublishMode = 'dummy' | 'draft' | 'live';

/** One operator selection in the drawer. */
export interface PublishSelection {
    itemId: string;
    mode: PublishMode;
    /** Canonical platform ids the operator ticked. */
    channels: readonly string[];
}

/** One recorded publish production, as the drawer lists it. */
export interface PublishReceipt {
    /** Production status as the desk recorded it. */
    status: string;
    runId: string | null;
    /** The run's working directory, when the launch recorded one. */
    workDir: string | null;
}

/** The published platform ids in a seeded order; the live catalog replaces them when it arrives. */
export const DEFAULT_PLATFORM_CHOICES: readonly string[] = ['xhs', 'wechatmp', 'juejin', 'medium', 'x', 'manual'];

/** The modes the drawer offers, dummy first. */
export function modeOptions(): readonly PublishMode[] {
    return ['dummy', 'draft', 'live'];
}

/** True when every selected channel reports `ready`. */
export function readyChannels(channels: readonly DeskChannelRow[]): DeskChannelRow[] {
    return channels.filter((channel) => channel.readiness.status === 'ready');
}

/**
 * Whether the launch button may fire.
 *
 * At least one channel is required. `live` additionally requires every selected channel to be
 * `ready` — a live post cannot be undone, so an unready rail is refused structurally rather than
 * discovered as a failed send. `dummy` and `draft` stay available on a channel that needs a login:
 * neither can post publicly.
 */
export function selectionValid(selection: PublishSelection, channels: readonly DeskChannelRow[]): boolean {
    if (selection.channels.length === 0) return false;
    if (selection.mode !== 'live') return true;
    const byPlatform = new Map(channels.map((channel) => [channel.platform, channel]));
    return selection.channels.every((platform) => byPlatform.get(platform)?.readiness.status === 'ready');
}

/** The exact body `POST /api/desk/publish` receives for a selection. */
export function launchPayload(selection: PublishSelection): {
    id: string;
    channels: string;
    mode: PublishMode;
    live: boolean;
} {
    return {
        id: selection.itemId,
        channels: selection.channels.join(','),
        mode: selection.mode,
        live: selection.mode === 'live',
    };
}

/** One badge label: platform, readiness, then the reason (or the missing-bot fact) when there is one. */
export function channelBadgeLabel(channel: DeskChannelRow): string {
    const parts = [channel.platform, channel.readiness.status];
    if (channel.readiness.reason !== undefined && channel.readiness.reason !== '') {
        parts.push(channel.readiness.reason);
    } else if (channel.bot !== null && !channel.bot.exists) {
        parts.push('no bot profile');
    }
    return parts.join(' · ');
}

/**
 * The platform `<select>` options.
 *
 * The live catalog wins (it is the manifest truth, including `manual`); an empty catalog — still
 * loading, or every probe failed — keeps the seeded fallback so the form is never an empty list. A
 * currently-selected platform that is missing from the catalog is appended, so an open form never
 * silently re-targets a different channel.
 */
export function platformChoices(catalog: readonly string[], selected?: string): string[] {
    const base = catalog.length === 0 ? [...DEFAULT_PLATFORM_CHOICES] : [...catalog];
    if (selected !== undefined && selected !== '' && !base.includes(selected)) base.push(selected);
    return base;
}

/** The publish receipts of one item, newest first (the store already orders productions newest first). */
export function publishReceipts(
    productions: readonly {
        kind: string;
        status: string;
        workflowRunId?: string | null;
        outputJson: string | null;
    }[],
): PublishReceipt[] {
    const receipts: PublishReceipt[] = [];
    for (const production of productions) {
        if (production.kind !== 'publish') continue;
        let recorded: { runId?: unknown; workDir?: unknown } = {};
        if (production.outputJson !== null) {
            try {
                recorded = JSON.parse(production.outputJson) as { runId?: unknown; workDir?: unknown };
            } catch {
                // A malformed output blob still names the production; the run id falls back to the row.
            }
        }
        const fallbackRunId = production.workflowRunId ?? null;
        const runId = typeof recorded.runId === 'string' && recorded.runId !== '' ? recorded.runId : fallbackRunId;
        receipts.push({
            status: production.status,
            runId: runId === null || runId === '' ? null : runId,
            workDir: typeof recorded.workDir === 'string' && recorded.workDir !== '' ? recorded.workDir : null,
        });
    }
    return receipts;
}

// ---- Publish Center view model (G87 R1, task 0560) ----

/** The five shipped desk publish presets a format defaults to. */
export type DeskPresetName = 'desk-article' | 'desk-image' | 'desk-music' | 'desk-podcast' | 'desk-video';

/** Per-format default preset; `article` is the fallback for an unknown or absent output type. */
const DEFAULT_PRESET_BY_FORMAT: Readonly<Record<string, DeskPresetName>> = {
    article: 'desk-article',
    storyboard: 'desk-article',
    image: 'desk-image',
    song: 'desk-music',
    podcast: 'desk-podcast',
    video: 'desk-video',
};

/** Default preset for an item's `outputType` (mirrors the CLI's `PUBLISH_TARGET_BY_OUTPUT_TYPE`). */
export function defaultPresetForFormat(outputType?: string | null): DeskPresetName {
    if (outputType === undefined || outputType === null) return 'desk-article';
    return DEFAULT_PRESET_BY_FORMAT[outputType] ?? 'desk-article';
}

/** One channel row annotated with its preset target's matrix fields. */
export interface PresetChannelRow extends DeskChannelRow {
    tier: number;
    presetMode: 'off' | 'dummy' | 'draft' | 'live';
    required: boolean;
    transport: 'fanout' | 'browser';
}

/**
 * Keep only the channels the chosen preset targets, annotated with its tier/mode/required/transport.
 *
 * A target with `mode: 'off'` is opted out and hidden like an unmatched channel; no preset means no
 * compatible channel (the operator has not picked one yet).
 */
export function filterChannelsByPreset(
    channels: readonly DeskChannelRow[],
    preset: Pick<DeskPublishPresetRow, 'targets'> | null | undefined,
): PresetChannelRow[] {
    if (preset === null || preset === undefined) return [];
    const rows: PresetChannelRow[] = [];
    for (const channel of channels) {
        const target = preset.targets.find(
            (candidate) => candidate.plugin === channel.plugin || candidate.id === channel.platform,
        );
        if (target === undefined || target.mode === 'off') continue;
        rows.push({
            ...channel,
            tier: target.tier,
            presetMode: target.mode,
            required: target.required,
            transport: target.transport,
        });
    }
    return rows;
}

/** Split preset channels into Tier 0 canonical and Tier 1-2 syndication groups. */
export function groupChannelsByTier<T extends { tier: number }>(channels: readonly T[]): { tier0: T[]; tier12: T[] } {
    const tier0: T[] = [];
    const tier12: T[] = [];
    for (const channel of channels) {
        if (channel.tier === 0) tier0.push(channel);
        else tier12.push(channel);
    }
    return { tier0, tier12 };
}

/** The launch gate's verdict: `ok`, or the operator-facing reason it is refused. */
export interface PublishLaunchGate {
    ok: boolean;
    reason?: string;
}

/**
 * Whether the Publish Center launch button may fire.
 *
 * Any publish needs a frozen bundle and at least one selected channel; `live` additionally needs
 * every selected channel `ready` — a public post cannot be undone, so an unready rail is refused
 * structurally rather than discovered as a failed send.
 */
export function canLaunchPublish(
    mode: PublishMode,
    selectedChannels: readonly Pick<DeskChannelRow, 'platform' | 'readiness'>[],
    bundleExists: boolean,
): PublishLaunchGate {
    if (!bundleExists) return { ok: false, reason: 'Freeze the bundle before publishing.' };
    if (selectedChannels.length === 0) return { ok: false, reason: 'Select at least one channel.' };
    if (mode !== 'live') return { ok: true };
    const unready = selectedChannels
        .filter((channel) => channel.readiness.status !== 'ready')
        .map((channel) => channel.platform);
    if (unready.length > 0) {
        return { ok: false, reason: `Live mode needs every selected channel ready: ${unready.join(', ')}` };
    }
    return { ok: true };
}

/** True only for a public `http:`/`https:` URL — never localhost, loopback, `file:` or `javascript:`. */
export function isSafePublicUrl(raw: string): boolean {
    try {
        const parsed = new URL(raw);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
        return parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1' && parsed.hostname !== '[::1]';
    } catch {
        return false;
    }
}

/** The nine nodes of `kk-publish.yaml`, in execution order. */
export const PUBLISH_DAG_NODE_IDS = [
    'plan',
    'check',
    'send-confirm',
    'send',
    'send-retry',
    'diagnose',
    'repair',
    'settle',
    'report',
] as const;

/** One node id of the publish DAG strip. */
export type PublishDagNodeId = (typeof PUBLISH_DAG_NODE_IDS)[number];

/** Visual state of one DAG node. */
export type PublishDagNodeState = 'pending' | 'running' | 'paused' | 'succeeded' | 'failed' | 'skipped';

/** One node of the `kk-publish` DAG progress strip. */
export interface PublishDagNode {
    id: PublishDagNodeId;
    /** 1-based position in the strip. */
    index: number;
    state: PublishDagNodeState;
}

/**
 * Project the 9-node `kk-publish` DAG strip from the Run Inspector detail (or all-pending without one).
 *
 * A timeline row matches its node by exact id or the `publish-<node>` step alias; the `send` node
 * also folds the per-target `publish:<key>` receipt rows when the engine recorded no `send` step.
 */
export function buildPublishDagNodes(runDetail?: Pick<DeskRunDetail, 'timeline'> | null): PublishDagNode[] {
    const timeline = runDetail?.timeline ?? [];
    return PUBLISH_DAG_NODE_IDS.map((id, position) => ({
        id,
        index: position + 1,
        state: publishDagNodeState(id, timeline),
    }));
}

function publishDagNodeState(id: PublishDagNodeId, timeline: readonly DeskRunStep[]): PublishDagNodeState {
    const step = timeline.find((candidate) => candidate.id === id || candidate.id === `publish-${id}`);
    if (step !== undefined) return step.status;
    if (id !== 'send') return 'pending';
    const receiptSteps = timeline.filter((candidate) => candidate.id.startsWith('publish:'));
    if (receiptSteps.some((candidate) => candidate.status === 'failed')) return 'failed';
    if (receiptSteps.some((candidate) => candidate.status === 'running')) return 'running';
    if (receiptSteps.length > 0 && receiptSteps.every((candidate) => candidate.status === 'succeeded')) {
        return 'succeeded';
    }
    return 'pending';
}

// ---- Artwork delivery status (task 0579, ADR-075) ----

/** The rendered row for an artwork-status record: state, reasons, next action, age and retry state. */
export interface ArtworkStatusRow {
    state: ArtworkStatusEvidence['state'];
    stateLabel: string;
    tone: 'success' | 'warning' | 'error' | 'neutral';
    nextAction: ArtworkStatusEvidence['nextAction'];
    nextActionLabel: string;
    ageMs: number | null;
    ageLabel: string;
    retryState: ArtworkStatusEvidence['retryState'];
    retryLabel: string;
    dueLabel: string;
    reasons: string[];
    acceptedLabel: string;
}

/** Human age from milliseconds (`42s ago`, `3m ago`, `2h ago`, `4d ago`), or `unknown`. */
export function formatArtworkAge(ageMs: number | null): string {
    if (ageMs === null || !Number.isFinite(ageMs) || ageMs < 0) return 'unknown';
    if (ageMs < 60_000) return `${Math.floor(ageMs / 1000)}s ago`;
    if (ageMs < 3_600_000) return `${Math.floor(ageMs / 60_000)}m ago`;
    if (ageMs < 86_400_000) return `${Math.floor(ageMs / 3_600_000)}h ago`;
    return `${Math.floor(ageMs / 86_400_000)}d ago`;
}

/** The operator-facing state label (with its source note for a missing legacy or invalid record). */
export function artworkStateLabel(view: Pick<ArtworkStatusEvidence, 'state' | 'source'>): string {
    if (view.source === 'missing') return 'unknown (missing legacy record)';
    if (view.source === 'invalid') return 'unknown (invalid record)';
    return view.state;
}

/** Badge tone for an effective artwork state: complete green, partial/verifying warn, exhausted error. */
export function artworkStateTone(view: Pick<ArtworkStatusEvidence, 'state'>): ArtworkStatusRow['tone'] {
    if (view.state === 'complete') return 'success';
    if (view.state === 'partial' || view.state === 'verifying') return 'warning';
    if (view.state === 'exhausted') return 'error';
    return 'neutral';
}

/** Human next-action label for an artwork status. */
export function artworkNextActionLabel(action: ArtworkStatusEvidence['nextAction']): string {
    if (action === 'reconcile-artwork') return 'reconcile artwork';
    if (action === 'verify-artwork') return 'verify artwork';
    if (action === 'operator-action') return 'operator action';
    return 'none';
}

/** Bounded retry label: retryable attempts against the bound, exhausted, or no retry needed. */
export function artworkRetryLabel(view: Pick<ArtworkStatusEvidence, 'retryState' | 'attempt' | 'maxAttempts'>): string {
    const attempts = `attempt ${view.attempt}/${view.maxAttempts}`;
    if (view.retryState === 'retryable') return `retryable · ${attempts}`;
    if (view.retryState === 'exhausted') return `exhausted · ${attempts}`;
    if (view.retryState === 'none') return 'no retry needed';
    return 'retry unknown';
}

/** Project the server's artwork evidence into the fields Publish Center and the day console render. */
export function artworkStatusRow(view: ArtworkStatusEvidence): ArtworkStatusRow {
    const requestedCards = view.requested.cards;
    return {
        state: view.state,
        stateLabel: artworkStateLabel(view),
        tone: artworkStateTone(view),
        nextAction: view.nextAction,
        nextActionLabel: artworkNextActionLabel(view.nextAction),
        ageMs: view.ageMs,
        ageLabel: formatArtworkAge(view.ageMs),
        retryState: view.retryState,
        retryLabel: artworkRetryLabel(view),
        dueLabel: view.dueAt ?? 'none',
        reasons: view.reasons.map((reason) => `${reason.group}/${reason.asset}: ${reason.reason}`),
        acceptedLabel: `${view.accepted} accepted · ${view.withheld} withheld · ${requestedCards} card(s) requested`,
    };
}
