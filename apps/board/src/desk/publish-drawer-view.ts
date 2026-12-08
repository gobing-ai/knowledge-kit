import type { DeskChannelRow } from './client';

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
export function launchPayload(selection: PublishSelection): { id: string; channels: string; live: boolean } {
    return {
        id: selection.itemId,
        channels: selection.channels.join(','),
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
