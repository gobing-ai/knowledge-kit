import type {
    DeskBotProfileRow,
    DeskReadbackSources,
    DeskReadbackUpdatePayload,
    DeskRunStatus,
    DeskRunSummary,
} from './client';

/**
 * Bot Feedback Collectors view model (0561 R3, ADR-069 amendment 2026-12-17).
 *
 * Kit-free on purpose: `collectors-panel.tsx` imports `@gobing-ai/spur/board/ui` (a types-only host
 * module `bun test` cannot resolve at runtime), so every rule the Collectors panel applies — how a
 * platform card reads its readiness, what a Bot Fetch run attributes to a platform, how captured
 * `comments_json` flattens into the audience-feedback list, what the New Idea / Learn Rule payloads
 * are, and how the Configure modal validates a `readback.json` edit — lives here as a pure function.
 */

/** How a collector's bot profile stands in the local `kk bot` inventory. */
export type CollectorBotState = 'ready' | 'expired' | 'missing';

/** What the collector card's status pill says. */
export type CollectorStatus = 'ready' | 'expired' | 'unconfigured';

/** How the platform's posts are collected: a `kk bot plan` file, a `kk bot exec` endpoint, or nothing. */
export type CollectorMode = 'plan' | 'endpoint' | 'none';

/** The Bot Fetch run a card's Trace link points at. */
export interface CollectorTrace {
    runId: string;
    status: DeskRunStatus;
    /** The `fetch:<platform>:<handle>` step a failed run names. */
    failedStep?: string;
}

/** One per-platform collector card. */
export interface CollectorCard {
    platform: string;
    /** The bot profile the collector runs through: `botProfiles[platform]`, else the platform id. */
    bot: string;
    botState: CollectorBotState;
    mode: CollectorMode;
    /** The configured plan path or endpoint URL; `null` when nothing is configured. */
    source: string | null;
    status: CollectorStatus;
    /** Why the collector is not ready (`expired` / `unconfigured` only). */
    reason?: string;
    /** Registered account handles on this platform, sorted. */
    handles: string[];
    /**
     * The newest Bot Fetch run that names this platform: either its `run.json` platforms list (a
     * succeeded sync) or the failed step (`fetch:<platform>:<handle>`). `latestRun` covers the newest
     * sync overall.
     */
    lastRun: CollectorTrace | null;
    /** Shortcut for the Trace link: `lastRun?.runId`, or `null`. */
    traceRunId: string | null;
    /** The configured schedule cadence (`readback.json` `cadence[platform]`), or `null`. */
    cadence: string | null;
}

/** Everything the Collectors panel renders from one `GET /api/desk/readback` answer. */
export interface CollectorOverview {
    cards: CollectorCard[];
    /** How many collectors are `ready` (the "Sync All Ready Bots" hint). */
    readyCount: number;
    /** The newest Bot Fetch run overall (the header "Inspect Bot Fetch Traces" link), or `null`. */
    latestRun: CollectorTrace | null;
}

/** Input for {@link collectorCards}. */
export interface CollectorCardsInput {
    sources: DeskReadbackSources;
    bots: readonly DeskBotProfileRow[];
    accounts: readonly { platform: string; handle: string }[];
    recentRuns: readonly DeskRunSummary[];
    /** Extra platforms that should get a card even with no source (the channel catalog's ids). */
    platforms?: readonly string[];
    now?: number;
}

const LOGIN_HINT = (bot: string): string => `run kk bot login <url> --save ${bot}`;

function botStateFor(bot: string, bots: readonly DeskBotProfileRow[], now: number): CollectorBotState {
    const entry = bots.find((candidate) => candidate.name === bot);
    if (entry === undefined) return 'missing';
    if (entry.expiresAt === undefined || entry.expiresAt === null) return 'ready';
    const expiresAt = new Date(entry.expiresAt);
    if (!Number.isNaN(expiresAt.getTime()) && expiresAt.getTime() <= now) return 'expired';
    return 'ready';
}

/** The newest Bot Fetch run that names `platform` in its platforms list or failed step. */
function traceForPlatform(recentRuns: readonly DeskRunSummary[], platform: string): CollectorTrace | null {
    for (const run of recentRuns) {
        const failedStep = run.failedStep;
        const named = failedStep !== undefined && failedStep.startsWith(`fetch:${platform}:`);
        if (!named && !(run.platforms ?? []).includes(platform)) continue;
        return { runId: run.runId, status: run.status, ...(failedStep === undefined ? {} : { failedStep }) };
    }
    return null;
}

function traceOf(run: DeskRunSummary | undefined): CollectorTrace | null {
    if (run === undefined) return null;
    return {
        runId: run.runId,
        status: run.status,
        ...(run.failedStep === undefined ? {} : { failedStep: run.failedStep }),
    };
}

/**
 * Project the readback state into one card per platform: readiness, configured source, connected
 * handles and the Trace run. Platforms are the union of `input.platforms`, configured sources and
 * registered accounts, sorted alphabetically so the grid order never shifts between polls.
 *
 * @param input - sources, bot inventory, accounts, recent runs and optional extra platforms.
 */
export function collectorCards(input: CollectorCardsInput): CollectorOverview {
    const now = input.now ?? Date.now();
    const platformSet = new Set<string>([
        ...(input.platforms ?? []),
        ...Object.keys(input.sources.botProfiles ?? {}),
        ...Object.keys(input.sources.plans ?? {}),
        ...Object.keys(input.sources.endpoints ?? {}),
        ...input.accounts.map((account) => account.platform),
    ]);
    const cards = [...platformSet].sort().map((platform): CollectorCard => {
        const plan = input.sources.plans?.[platform];
        const endpoint = input.sources.endpoints?.[platform];
        const mode: CollectorMode = plan !== undefined ? 'plan' : endpoint !== undefined ? 'endpoint' : 'none';
        const source = plan ?? endpoint ?? null;
        const bot = input.sources.botProfiles?.[platform] ?? platform;
        const botState = botStateFor(bot, input.bots, now);
        const handles = input.accounts
            .filter((account) => account.platform === platform)
            .map((account) => account.handle)
            .sort();
        const lastRun = traceForPlatform(input.recentRuns, platform);
        const reason =
            mode === 'none'
                ? `no first-party readback source configured for '${platform}' — add a plan or endpoint to readback.json`
                : botState === 'missing'
                  ? `no cached bot profile '${bot}' — ${LOGIN_HINT(bot)}`
                  : botState === 'expired'
                    ? `bot profile '${bot}' has expired — ${LOGIN_HINT(bot)}`
                    : undefined;
        return {
            platform,
            bot,
            botState,
            mode,
            source,
            status: mode === 'none' ? 'unconfigured' : botState === 'ready' ? 'ready' : 'expired',
            ...(reason === undefined ? {} : { reason }),
            handles,
            lastRun,
            traceRunId: lastRun === null ? null : lastRun.runId,
            cadence: input.sources.cadence?.[platform] ?? null,
        };
    });
    return {
        cards,
        readyCount: cards.filter((card) => card.status === 'ready').length,
        latestRun: traceOf(input.recentRuns[0]),
    };
}

/** One synced post row the Captured Audience Feedback list reads (`GET /api/desk/accounts` posts). */
export interface FeedbackPostRow {
    id?: string;
    platform: string;
    externalId: string;
    title: string;
    url?: string | null;
    commentsJson?: string | null;
}

/** One captured reader comment flattened across synced posts. */
export interface AudienceFeedbackEntry {
    /** Stable list key: the comment id when present, else the post + author + text fingerprint. */
    key: string;
    platform: string;
    postExternalId: string;
    postTitle: string;
    postUrl: string | null;
    author: string | null;
    text: string;
    likes: number;
    createdAt: string | null;
}

interface RawComment {
    id?: string;
    author?: string;
    text: string;
    createdAt?: string;
    likes?: number;
}

/** Parse one post's `comments_json`, tolerating malformed JSON and out-of-shape entries. */
function parseCommentItems(commentsJson: string | null | undefined): RawComment[] {
    if (commentsJson === null || commentsJson === undefined || commentsJson.trim() === '') return [];
    let parsed: unknown;
    try {
        parsed = JSON.parse(commentsJson);
    } catch {
        return [];
    }
    if (!Array.isArray(parsed)) return [];
    const rows: RawComment[] = [];
    for (const raw of parsed) {
        if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) continue;
        const row = raw as Record<string, unknown>;
        if (typeof row.text !== 'string' || row.text.trim() === '') continue;
        rows.push({
            ...(typeof row.id === 'string' && row.id !== '' ? { id: row.id } : {}),
            ...(typeof row.author === 'string' && row.author !== '' ? { author: row.author } : {}),
            text: row.text.trim(),
            ...(typeof row.createdAt === 'string' && row.createdAt !== '' ? { createdAt: row.createdAt } : {}),
            ...(typeof row.likes === 'number' && Number.isFinite(row.likes) && row.likes >= 0
                ? { likes: Math.floor(row.likes) }
                : {}),
        });
    }
    return rows;
}

/**
 * Flatten captured reader comments across synced posts, deduped by comment id (or by post, author
 * and text when the adapter reported no id) and ranked by likes, then newest first.
 *
 * @param posts - synced post rows; a malformed `commentsJson` contributes nothing, never throws.
 */
export function audienceFeedback(posts: readonly FeedbackPostRow[]): AudienceFeedbackEntry[] {
    const seen = new Set<string>();
    const entries: AudienceFeedbackEntry[] = [];
    for (const post of posts) {
        for (const comment of parseCommentItems(post.commentsJson)) {
            const key =
                comment.id ??
                `${post.platform}:${post.externalId}:${(comment.author ?? '').toLowerCase()}:${comment.text}`;
            if (seen.has(key)) continue;
            seen.add(key);
            entries.push({
                key,
                platform: post.platform,
                postExternalId: post.externalId,
                postTitle: post.title === '' ? '(untitled)' : post.title,
                postUrl: post.url ?? null,
                author: comment.author ?? null,
                text: comment.text,
                likes: comment.likes ?? 0,
                createdAt: comment.createdAt ?? null,
            });
        }
    }
    return entries.sort(
        (left, right) =>
            right.likes - left.likes ||
            (right.createdAt ?? '').localeCompare(left.createdAt ?? '') ||
            left.key.localeCompare(right.key),
    );
}

/** Longest title a `New Idea` draft carries; the rest of the comment stays in the body quote. */
export const FEEDBACK_TITLE_MAX = 80;

/** Longest excerpt folded into a drafted writing rule. */
export const FEEDBACK_RULE_MAX = 240;

/** `POST /api/desk/ops` payload promoting a reader comment into a new idea (0561 R3). */
export type NewIdeaPayload = {
    op: 'item.create';
    title: string;
    body: string;
};

/** `POST /api/desk/ops` payload drafting an inactive writing rule from reader feedback (0561 R3). */
export type LearnRulePayload = {
    op: 'rule.upsert';
    text: string;
    active: false;
};

/** Collapse whitespace and cap at `max` characters (with an ellipsis when cut). */
function excerpt(text: string, max: number): string {
    const flat = text.replace(/\s+/g, ' ').trim();
    return flat.length <= max ? flat : `${flat.slice(0, max - 1).trimEnd()}…`;
}

/** The `item.create` ops payload for one feedback entry: comment as title/quote + source reference. */
export function newIdeaPayload(entry: AudienceFeedbackEntry): NewIdeaPayload {
    const lines = [`> ${entry.text.replace(/\n/g, '\n> ')}`, ''];
    const origin: string[] = [];
    if (entry.author !== null) origin.push(`— ${entry.author}`);
    origin.push(`on ${entry.postTitle} (${entry.platform})`);
    lines.push(origin.join(' '));
    if (entry.postUrl !== null && entry.postUrl !== '') lines.push('', entry.postUrl);
    return { op: 'item.create', title: excerpt(entry.text, FEEDBACK_TITLE_MAX), body: lines.join('\n') };
}

/** The `rule.upsert` ops payload for one feedback entry — always stored inactive until the operator enables it. */
export function learnRulePayload(entry: AudienceFeedbackEntry): LearnRulePayload {
    return {
        op: 'rule.upsert',
        text: `Address this reader question in future posts: "${excerpt(entry.text, FEEDBACK_RULE_MAX)}"`,
        active: false,
    };
}

/** One collector edit in the Configure modal. */
export interface CollectorDraft {
    platform: string;
    /** The bound `kk bot` profile; empty keeps the importer's platform-id default. */
    botProfile: string;
    mode: CollectorMode;
    /** The plan path (`mode: 'plan'`) or endpoint URL (`mode: 'endpoint'`); ignored for `none`. */
    source: string;
    /** The operator's expected schedule cadence for this platform (display only); empty clears it. */
    cadence?: string;
}

/** What validating one draft answers: the full replacement `readback.json` payload, or field errors. */
export type CollectorDraftResult = { ok: true; payload: DeskReadbackUpdatePayload } | { ok: false; errors: string[] };

/** Seed the Configure modal from the saved readback sources for one platform. */
export function collectorDraft(platform: string, sources: DeskReadbackSources): CollectorDraft {
    const plan = sources.plans?.[platform];
    const endpoint = sources.endpoints?.[platform];
    return {
        platform,
        botProfile: sources.botProfiles?.[platform] ?? '',
        mode: plan !== undefined ? 'plan' : endpoint !== undefined ? 'endpoint' : 'none',
        source: plan ?? endpoint ?? '',
        cadence: sources.cadence?.[platform] ?? '',
    };
}

const PLATFORM_SLUG = /^[a-z][a-z0-9-]*$/;
const BOT_PROFILE_NAME = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '0.0.0.0']);

/** Validate one draft against the same rules `writeDeskReadback` enforces server-side. */
export function validateCollectorDraft(draft: CollectorDraft, current: DeskReadbackSources): CollectorDraftResult {
    const errors: string[] = [];
    const platform = draft.platform.trim().toLowerCase();
    if (!PLATFORM_SLUG.test(platform)) {
        errors.push(`platform '${draft.platform}' is not a canonical publish-plugin id`);
    }
    const botProfile = draft.botProfile.trim();
    if (botProfile !== '' && (!BOT_PROFILE_NAME.test(botProfile) || botProfile.includes('..'))) {
        errors.push(`bot profile '${botProfile}' must be one plain path segment`);
    }
    const source = draft.source.trim();
    if (draft.mode === 'plan') {
        if (source === '') errors.push('a plan path is required');
        else if (source.split(/[\\/]/).includes('..')) {
            errors.push(`plan path '${source}' must not traverse parent directories`);
        }
    } else if (draft.mode === 'endpoint') {
        if (source === '') {
            errors.push('an endpoint URL is required');
        } else {
            let url: URL | null = null;
            try {
                url = new URL(source);
            } catch {
                url = null;
            }
            if (url === null) errors.push(`endpoint '${source}' is not a valid URL`);
            else if (url.protocol !== 'http:' && url.protocol !== 'https:') {
                errors.push(`endpoint '${source}' must be an http(s) URL`);
            } else if (LOOPBACK_HOSTS.has(url.hostname.toLowerCase())) {
                errors.push(`endpoint '${source}' must not target a loopback host`);
            }
        }
    }
    const cadence = (draft.cadence ?? '').trim();
    if (cadence.length > 60) errors.push(`cadence '${cadence}' must be at most 60 characters`);
    if (errors.length > 0) return { ok: false, errors };

    const botProfiles = { ...(current.botProfiles ?? {}) };
    const plans = { ...(current.plans ?? {}) };
    const endpoints = { ...(current.endpoints ?? {}) };
    const cadences = { ...(current.cadence ?? {}) };
    if (botProfile === '') delete botProfiles[platform];
    else botProfiles[platform] = botProfile;
    delete plans[platform];
    delete endpoints[platform];
    if (draft.mode === 'plan') plans[platform] = source;
    if (draft.mode === 'endpoint') endpoints[platform] = source;
    if (cadence === '') delete cadences[platform];
    else cadences[platform] = cadence;
    return {
        ok: true,
        payload: {
            ...(Object.keys(botProfiles).length === 0 ? {} : { botProfiles }),
            ...(Object.keys(plans).length === 0 ? {} : { plans }),
            ...(Object.keys(endpoints).length === 0 ? {} : { endpoints }),
            ...(Object.keys(cadences).length === 0 ? {} : { cadence: cadences }),
        },
    };
}

/** The `probeOnly` body for the Test Probe action over a validated draft payload. */
export function probePayload(payload: DeskReadbackUpdatePayload, platform: string): DeskReadbackUpdatePayload {
    return { ...payload, probeOnly: true, platform };
}
