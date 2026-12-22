/**
 * Media Desk view model (ADR-069 R1/R3/R4 / task 0497).
 *
 * Pure projections over the `/api/desk/*` payloads: stage grouping, lexical relatedness, idea
 * streaks, cover-compositor geometry and insight series. Nothing here touches React or the DOM, so
 * the Board's rules are unit-tested without a browser and the components stay thin.
 */

import type { DeskChannelRow, DeskProductionRow } from './client';

/** The five Pipeline columns every item sits in. */
export const DESK_STAGES = ['idea', 'drafting', 'review', 'ready', 'published'] as const;

/** One Pipeline column. */
export type DeskStage = (typeof DESK_STAGES)[number];

/** Column labels, bilingual because the workbench serves a zh/en operator. */
export const STAGE_LABELS: Record<DeskStage, string> = {
    idea: 'Idea 想法',
    drafting: 'Drafting 起草',
    review: 'Review 审阅',
    ready: 'Ready 就绪',
    published: 'Published 已发布',
};

/** The item shape the views read (a subset of `items` in the desk state payload). */
export interface DeskViewItem {
    id: string;
    slug: string;
    title: string;
    body: string;
    status: string;
    stage: string | null;
    tagsJson: string;
    coverJson: string | null;
    updatedAt: number;
    /** When the idea was captured; the streak counts captures, not edits (0511 R4). */
    createdAt?: number;
    /** `article` | `image` | `storyboard` | `song` | `podcast` | `video` (0514). */
    outputType?: string;
    /** The `desk-idea/v1` reference list, JSON-encoded (0514). */
    refsJson?: string;
    /** When the item is slotted to publish (`scheduled_at`, ISO); the calendar keys on this. */
    scheduledAt?: string | null;
    /** When it actually published (`published_at`, ISO); a published pill keys on this. */
    publishedAt?: string | null;
}

/** One imported metric row. */
export interface DeskViewMetric {
    itemId: string;
    platform: string;
    day: string;
    views: number;
    likes: number;
    /** `manual`/`csv` rows are additive deltas; anything else is an absolute snapshot. */
    source?: string;
}

/**
 * True for an imported cumulative snapshot. A vendor export repeats absolute counters per post per
 * day, so summing two snapshots double-counts; a `manual`/`csv` row is a delta and sums correctly.
 */
function isCumulative(metric: DeskViewMetric): boolean {
    const source = metric.source ?? 'manual';
    return source !== 'manual' && source !== 'csv';
}

/**
 * Fold metric rows down to the ones whose views may be summed.
 *
 * Cumulative rows collapse to the newest snapshot per `(platform, item)`; additive rows all survive.
 * Every aggregator below folds first — otherwise one imported post's views are counted once per day
 * it appeared in the export.
 *
 * @param metrics - the state payload's metric rows.
 */
export function effectiveMetrics(metrics: readonly DeskViewMetric[]): DeskViewMetric[] {
    const latest = new Map<string, DeskViewMetric>();
    const additive: DeskViewMetric[] = [];
    for (const metric of metrics) {
        if (!isCumulative(metric)) {
            additive.push(metric);
            continue;
        }
        const key = `${metric.platform}\u0000${metric.itemId ?? ''}`;
        const previous = latest.get(key);
        if (previous === undefined || metric.day > previous.day) latest.set(key, metric);
    }
    return [...additive, ...latest.values()];
}

/** The six output types the capture bar offers (mirrors `apps/cli/src/desk/templates.ts`). */
export const DESK_OUTPUT_TYPES = ['article', 'image', 'storyboard', 'song', 'podcast', 'video'] as const;
/** One output type the capture bar offers. */
export type DeskOutputType = (typeof DESK_OUTPUT_TYPES)[number];

/** Short labels for the capture selector and the idea badges. */
export const OUTPUT_TYPE_LABELS: Record<DeskOutputType, string> = {
    article: 'Article',
    image: 'Image',
    storyboard: 'Storyboard',
    song: 'Song',
    podcast: 'Podcast',
    video: 'Video',
};

/** One glyph per format, so a card is scannable before it is read (shared by Hub and Pipeline). */
export const OUTPUT_TYPE_ICONS: Record<DeskOutputType, string> = {
    article: '📄',
    image: '🖼️',
    storyboard: '🎬',
    song: '🎵',
    podcast: '🎙️',
    video: '🎥',
};

/** One `desk-idea/v1` reference (a Collect item, a URL, or another desk item). */
export interface DeskRef {
    kind: 'collect' | 'url' | 'item';
    itemId?: string;
    url?: string;
    title?: string;
}

/**
 * How a capture input is routed: a trimmed `http(s)://` title harvests, anything else creates an idea.
 *
 * Pure so the rule is testable without a browser or a network (0514 R1).
 */
export function captureRoute(title: string): 'url' | 'idea' {
    return /^https?:\/\//i.test(title.trim()) ? 'url' : 'idea';
}

/** Parse an item's `refsJson`; malformed or absent reads as an empty list. */
export function parseRefs(refsJson: string | null | undefined): DeskRef[] {
    if (refsJson === null || refsJson === undefined || refsJson === '') return [];
    try {
        const parsed = JSON.parse(refsJson) as unknown;
        if (!Array.isArray(parsed)) return [];
        return parsed.filter(
            (entry): entry is DeskRef =>
                typeof entry === 'object' &&
                entry !== null &&
                ((entry as DeskRef).kind === 'collect' ||
                    (entry as DeskRef).kind === 'url' ||
                    (entry as DeskRef).kind === 'item'),
        );
    } catch {
        return [];
    }
}

/** True when `refs` already points at this inbox row (by collect id, or by URL when it has one). */
export function hasRef(refs: readonly DeskRef[], ref: DeskRef): boolean {
    return refs.some(
        (existing) =>
            existing.kind === ref.kind &&
            ((ref.itemId !== undefined && existing.itemId === ref.itemId) ||
                (ref.url !== undefined && existing.url === ref.url)),
    );
}

/**
 * Append an inbox row to an idea's refs, deduped.
 *
 * The same Collect item attached twice must not double the reference list, so identity is
 * `(kind,itemId)` — or the URL when the row carries one (0514 R3).
 */
export function appendDeskRef(
    refs: readonly DeskRef[],
    inbox: { id: string; canonicalUrl: string | null; title: string },
): DeskRef[] {
    const ref: DeskRef = {
        kind: 'collect',
        itemId: inbox.id,
        ...(inbox.canonicalUrl === null ? {} : { url: inbox.canonicalUrl }),
        ...(inbox.title === '' ? {} : { title: inbox.title }),
    };
    if (hasRef(refs, ref)) return [...refs];
    return [...refs, ref];
}

/** Archived items leave the active board rather than collapsing into the `idea` column. */
export function isArchived(item: Pick<DeskViewItem, 'status' | 'stage'>): boolean {
    return (item.stage ?? item.status).toLowerCase() === 'archived';
}

/** Published bundles left the ready pool: only `archived` exits `activeItems`, so that is not implied. */
export function isPublished(item: Pick<DeskViewItem, 'status' | 'stage' | 'publishedAt'>): boolean {
    return (
        stageOf(item) === 'published' ||
        (item.publishedAt !== null && item.publishedAt !== undefined && item.publishedAt !== '')
    );
}

/** Map a free-form item status onto a column; an unknown status is an idea, never dropped. */
export function stageOf(item: Pick<DeskViewItem, 'status' | 'stage'>): DeskStage {
    const candidate = (item.stage ?? item.status).toLowerCase();
    return (DESK_STAGES as readonly string[]).includes(candidate) ? (candidate as DeskStage) : 'idea';
}

/** Group items into the five columns, keeping newest first inside each. */
export function groupByStage(items: readonly DeskViewItem[]): Record<DeskStage, DeskViewItem[]> {
    const groups: Record<DeskStage, DeskViewItem[]> = {
        idea: [],
        drafting: [],
        review: [],
        ready: [],
        published: [],
    };
    for (const item of [...items].sort((left, right) => right.updatedAt - left.updatedAt)) {
        if (isArchived(item)) continue;
        groups[stageOf(item)].push(item);
    }
    return groups;
}

/** Case-insensitive search over title, body and tags. */
export function filterItems(items: readonly DeskViewItem[], search: string): DeskViewItem[] {
    const needle = search.trim().toLowerCase();
    if (needle === '') return [...items];
    return items.filter((item) => `${item.title}\n${item.body}\n${item.tagsJson}`.toLowerCase().includes(needle));
}

/** Table sort keys. */
export type DeskSortKey = 'updated' | 'title' | 'stage';

/** Sort for the Table view; ties fall back to the title so the order is deterministic. */
export function sortItems(items: readonly DeskViewItem[], key: DeskSortKey): DeskViewItem[] {
    const byTitle = (left: DeskViewItem, right: DeskViewItem): number => left.title.localeCompare(right.title);
    const sorted = [...items];
    if (key === 'title') return sorted.sort(byTitle);
    if (key === 'stage') {
        return sorted.sort((left, right) => {
            const delta = DESK_STAGES.indexOf(stageOf(left)) - DESK_STAGES.indexOf(stageOf(right));
            return delta === 0 ? byTitle(left, right) : delta;
        });
    }
    return sorted.sort((left, right) => right.updatedAt - left.updatedAt || byTitle(left, right));
}

/**
 * The shell's output-type filter value (G868 R1): `all` plus the six formats.
 *
 * Kept beside `DESK_OUTPUT_TYPES` rather than derived from a component state so the hash reader, the
 * filter and the header select all agree on the same closed set.
 */
export type DeskOutputFilter = 'all' | DeskOutputType;

/** Filter labels: `All formats` first, then each format's label. */
export const OUTPUT_FILTER_LABELS: Record<DeskOutputFilter, string> = {
    all: 'All formats',
    ...OUTPUT_TYPE_LABELS,
};

/** The item's format, defaulting to `article` — the store's own column default (0514). */
export function outputTypeOf(item: Pick<DeskViewItem, 'outputType'>): DeskOutputType {
    const raw = item.outputType ?? 'article';
    return (DESK_OUTPUT_TYPES as readonly string[]).includes(raw) ? (raw as DeskOutputType) : 'article';
}

/** Keep the items of one format; `all` keeps everything. */
export function filterByOutputType(items: readonly DeskViewItem[], filter: DeskOutputFilter): DeskViewItem[] {
    if (filter === 'all') return [...items];
    return items.filter((item) => outputTypeOf(item) === filter);
}

/** The tags the given items actually carry, deduped and sorted (the Kanban's chips). */
export function availableTags(items: readonly DeskViewItem[]): string[] {
    const tags = new Set<string>();
    for (const item of items) {
        for (const tag of parseTags(item.tagsJson)) tags.add(tag);
    }
    return [...tags].sort((left, right) => left.localeCompare(right));
}

/** Parse `tags_json` defensively: a malformed blob is "no tags", never a thrown panel. */
export function parseTags(tagsJson: string | null | undefined): string[] {
    if (tagsJson === null || tagsJson === undefined || tagsJson.trim() === '') return [];
    try {
        const parsed: unknown = JSON.parse(tagsJson);
        return Array.isArray(parsed)
            ? parsed.filter((tag): tag is string => typeof tag === 'string' && tag !== '')
            : [];
    } catch {
        return [];
    }
}

/** Keep the items carrying EVERY selected tag (an empty selection keeps all). */
export function filterByTags(items: readonly DeskViewItem[], tags: readonly string[]): DeskViewItem[] {
    if (tags.length === 0) return [...items];
    return items.filter((item) => {
        const own = new Set(parseTags(item.tagsJson));
        return tags.every((tag) => own.has(tag));
    });
}

/** What the Content tab's head controls. */
export interface ContentFilterInput {
    search: string;
    outputType: DeskOutputFilter;
    tags: readonly string[];
    sortKey: DeskSortKey;
}

/**
 * The Content tab's one filter path: search, then format, then tags, then sort.
 *
 * Composing them here (instead of in the panel) keeps the table and the Kanban identical — the two
 * modes differ in layout only, which is what the design's "one mode at a time" asks for.
 */
export function contentFilters(items: readonly DeskViewItem[], input: ContentFilterInput): DeskViewItem[] {
    const searched = filterItems(items, input.search);
    const formatted = filterByOutputType(searched, input.outputType);
    return sortItems(filterByTags(formatted, input.tags), input.sortKey);
}

/**
 * The hint under a failure Diagnostic (G868 R1).
 *
 * A single generic sentence made an offline Board, a locked action plane and a refused payload read
 * identically; each has a different remedy, so each gets its own line. An unknown code still names
 * what the server said.
 */
export function errorHintFor(error: { code?: string; message?: string } | string | null | undefined): string | null {
    if (error === null || error === undefined) return null;
    const code = typeof error === 'string' ? '' : (error.code ?? '');
    const message = typeof error === 'string' ? error : (error.message ?? '');
    if (code === 'desk.action.disabled') {
        return 'Mutations are off (`board.actions.enabled` is false). Save your edit locally and ask the Board owner to enable the action plane.';
    }
    if (/fetch failed|load failed|failed to fetch|network|ECONN/i.test(message)) {
        return 'The Board looks offline. Check that the server is running and reload — nothing was saved while it was unreachable.';
    }
    if (code === 'desk.runner.unavailable' || code === 'http.503') {
        return 'This action needs a runner the Board has not configured (model or generator seam). Ask the Board owner to wire it, then retry.';
    }
    if (code === 'desk.body.invalid' || code === 'desk.body.too_large') {
        return 'The Board rejected this payload (schema or size). Shorten the text or remove the unsupported field, then retry.';
    }
    if (code === 'desk.item.unknown' || code === 'http.404') {
        return 'This item no longer exists on the server. Reload the workbench to get the current list.';
    }
    return message === '' ? 'The action failed. Reload to retry.' : `The action failed: ${message}`;
}

/** `YYYY-MM-DD` in local time. */
export function dayKey(timestamp: number): string {
    const date = new Date(timestamp);
    const month = `${date.getMonth() + 1}`.padStart(2, '0');
    const day = `${date.getDate()}`.padStart(2, '0');
    return `${date.getFullYear()}-${month}-${day}`;
}

/** Distinct capture days plus the current run of consecutive days ending today (or yesterday). */
export function ideaStreak(items: readonly DeskViewItem[], now = Date.now()): { days: string[]; streak: number } {
    const days = [...new Set(items.map((item) => dayKey(item.createdAt ?? item.updatedAt)))].sort();
    if (days.length === 0) return { days, streak: 0 };
    const cursor = new Date(now);
    // A streak survives "today has no capture yet": count back from yesterday in that case.
    if (!days.includes(dayKey(cursor.getTime()))) cursor.setDate(cursor.getDate() - 1);
    let streak = 0;
    while (days.includes(dayKey(cursor.getTime()))) {
        streak += 1;
        cursor.setDate(cursor.getDate() - 1);
    }
    return { days, streak };
}

/** The cover compositor's fixed frame (1920×1080, the platform crop the design specifies). */
export const COVER_WIDTH = 1920;
/** Frame height of the cover compositor (the 16:9 platform crop). */
export const COVER_HEIGHT = 1080;

/** One laid-out line of cover text. */
export interface CoverLine {
    text: string;
    /** Baseline Y in the 1920×1080 frame. */
    y: number;
    /** Font size in px. */
    size: number;
}

/** The typographic fallback's layout: title lines sized to fit, then the cover text. */
export interface CoverLayout {
    width: number;
    height: number;
    title: CoverLine[];
    subtitle: CoverLine | null;
}

/** Largest title size whose longest line still fits the frame's safe width. */
function fitTitleSize(title: string, safeWidth: number): number {
    const longest = Math.max(...title.split(/\s+/).map((word) => [...word].length), [...title].length);
    // 0.58em per glyph is a safe average for CJK and Latin alike at these sizes.
    return Math.max(48, Math.min(160, Math.floor(safeWidth / Math.max(1, longest * 0.58))));
}

/** Wrap a title into at most `maxLines` lines of `perLine` characters each. */
function wrapTitle(title: string, perLine: number, maxLines: number): string[] {
    const words = title.trim().split(/\s+/);
    const lines: string[] = [];
    let current = '';
    for (const word of words) {
        const candidate = current === '' ? word : `${current} ${word}`;
        if ([...candidate].length <= perLine || current === '') {
            current = candidate;
            continue;
        }
        lines.push(current);
        current = word;
        if (lines.length === maxLines) break;
    }
    if (lines.length < maxLines && current !== '') lines.push(current);
    // A single unbreakable CJK run still needs splitting.
    return lines
        .flatMap((line) => {
            if ([...line].length <= perLine) return [line];
            const chars = [...line];
            const chunks: string[] = [];
            for (let index = 0; index < chars.length; index += perLine)
                chunks.push(chars.slice(index, index + perLine).join(''));
            return chunks;
        })
        .slice(0, maxLines);
}

/**
 * Lay out the typographic cover in the 1920×1080 frame: centred title lines plus one subtitle line.
 *
 * This is the deterministic fallback a Canvas render draws when no image backend answered, and the
 * geometry the Canvas compositor paints — the same numbers in both paths, so a missing image never
 * changes the composition.
 *
 * @param title - the cover headline.
 * @param coverText - the supporting line.
 */
export function coverLayout(title: string, coverText: string): CoverLayout {
    const safeWidth = COVER_WIDTH - 240;
    const size = fitTitleSize(title, safeWidth);
    // Cap the line at 24 characters even when more would fit geometrically: a 60-character line on a
    // 1920px frame is technically inside the frame and unreadable on a phone crop.
    const perLine = Math.max(4, Math.min(24, Math.floor(safeWidth / (size * 0.58))));
    const lines = wrapTitle(title, perLine, 3);
    const lineHeight = Math.round(size * 1.15);
    const blockHeight = lines.length * lineHeight;
    const startY = Math.round(COVER_HEIGHT / 2 - blockHeight / 2 + size);
    return {
        width: COVER_WIDTH,
        height: COVER_HEIGHT,
        title: lines.map((text, index) => ({ text, y: startY + index * lineHeight, size })),
        subtitle:
            coverText.trim() === ''
                ? null
                : {
                      text: coverText.trim().slice(0, 80),
                      y: startY + lines.length * lineHeight + Math.round(size * 0.5),
                      size: Math.max(28, Math.round(size * 0.38)),
                  },
    };
}

/** One platform's daily series, for the Insights chart. */
export interface MetricSeries {
    platform: string;
    points: { day: string; views: number }[];
    total: number;
}

/** Aggregate imported metrics into per-platform daily series, days ascending. */
export function metricSeries(metrics: readonly DeskViewMetric[]): MetricSeries[] {
    const byPlatform = new Map<string, Map<string, number>>();
    for (const metric of effectiveMetrics(metrics)) {
        const days = byPlatform.get(metric.platform) ?? new Map<string, number>();
        days.set(metric.day, (days.get(metric.day) ?? 0) + metric.views);
        byPlatform.set(metric.platform, days);
    }
    return [...byPlatform.entries()]
        .map(([platform, days]) => {
            const points = [...days.entries()]
                .sort(([left], [right]) => left.localeCompare(right))
                .map(([day, views]) => ({ day, views }));
            return { platform, points, total: points.reduce((sum, point) => sum + point.views, 0) };
        })
        .sort((left, right) => right.total - left.total || left.platform.localeCompare(right.platform));
}

/** Count how many items sit in each stage, for the Pipeline header. */
export function stageCounts(items: readonly DeskViewItem[]): Record<DeskStage, number> {
    const groups = groupByStage(items);
    return {
        idea: groups.idea.length,
        drafting: groups.drafting.length,
        review: groups.review.length,
        ready: groups.ready.length,
        published: groups.published.length,
    };
}

/** `article` | `script-storyboard` — the Studio's mode control (G862 / task 0502). */
export const DESK_MODES = ['article', 'script-storyboard'] as const;
/** One Studio production mode (the `Article` / `Script + Storyboard` control's value). */
export type DeskMode = (typeof DESK_MODES)[number];

/** Studio-facing mode labels. */
export const MODE_LABELS: Record<DeskMode, string> = {
    article: 'Article',
    'script-storyboard': 'Script + Storyboard',
};

/** One storyboard shot as the Studio renders it (a subset of `productions.shots_json`). */
export interface DeskViewShot {
    no: number;
    shot: string;
    visual: string;
    voice: string;
    seconds: number;
    status: string;
    src: string | null;
}

/** The largest shot count the Studio may request (mirrors the plan schema's 12). */
export const MAX_SHOTS = 12;

/** Clamp a shot count into the contract; a non-number is 0 (article mode). */
export function clampShotCount(value: number): number {
    if (!Number.isFinite(value) || value <= 0) return 0;
    return Math.min(MAX_SHOTS, Math.trunc(value));
}

/**
 * Whether the Storyboard bento tile is shown: storyboard mode with at least one shot.
 *
 * This is the rule the task states ("hidden when shots is empty") in one place, so the component
 * cannot drift from the test.
 */
export function storyboardVisible(mode: DeskMode, shots: readonly DeskViewShot[]): boolean {
    return mode === 'script-storyboard' && shots.length > 0;
}

/** One bento tile's derived facts. */
export interface ShotTile {
    no: number;
    /** `01 · 1.5s` style label. */
    label: string;
    shot: string;
    /** Truncated visual summary for the card face. */
    visual: string;
    voice: string;
    seconds: number;
    /** `done` | `pending` | `failed` — the image's state. */
    status: string;
    frame: string | null;
}

/** Build the bento tiles: numbered, 16:9, each carrying the shot's size, summary and status. */
export function shotTiles(shots: readonly DeskViewShot[]): ShotTile[] {
    return [...shots]
        .sort((left, right) => left.no - right.no)
        .map((shot) => ({
            no: shot.no,
            label: `${`${shot.no}`.padStart(2, '0')} · ${shot.seconds}s`,
            shot: shot.shot,
            visual: [...shot.visual].slice(0, 120).join(''),
            voice: [...shot.voice].slice(0, 80).join(''),
            seconds: shot.seconds,
            status: shot.status,
            frame: shot.src,
        }));
}

/** Which shot a lightbox has open, or `null` when closed (the lightbox is one shot at a time). */
export function lightboxShot(shots: readonly DeskViewShot[], open: number | null): DeskViewShot | null {
    if (open === null) return null;
    return shots.find((shot) => shot.no === open) ?? null;
}

/** One connected account as the Insights panel lists it. */
export interface AccountCard {
    id: string;
    platform: string;
    handle: string;
    importer: string;
    /** Imported post count for this account. */
    posts: number;
    /** The account's top post titles, views-descending. */
    topTitles: string[];
}

/** How many top titles a card shows. */
export const MAX_IMPORTED_POSTS_SHOWN = 3;

/** Raw account + post rows as `/api/desk/accounts` returns them. */
export interface AccountRows {
    accounts: { id: string; platform: string; handle: string; importer: string }[];
    posts: { accountId: string; title: string; views: number }[];
}

/**
 * Build the Insights cards: one per account, its posts counted, its top titles views-descending.
 *
 * A card with no posts still renders — "connected, nothing imported yet" is information the operator
 * needs, and hiding it would look like the connection failed.
 *
 * @param rows - the accounts payload.
 */
export function accountCards(rows: AccountRows): AccountCard[] {
    return rows.accounts.map((account) => {
        const posts = rows.posts.filter((post) => post.accountId === account.id);
        const ranked = [...posts].sort((left, right) => right.views - left.views);
        return {
            id: account.id,
            platform: account.platform,
            handle: account.handle,
            importer: account.importer,
            posts: posts.length,
            topTitles: ranked.map((post) => post.title).filter((title) => title !== ''),
        };
    });
}

/* ── G864 / task 0507 + G87 / task 0556: shell navigation and panel projections ───────────────── */

/**
 * The top-level Desk tabs, in contract order (0556 R1).
 *
 * Append-only: `ModuleTabs` renders this order verbatim and the hash stores the id, so reordering
 * rewrites every bookmarked `#tab=` link.
 */
export const DESK_TABS = ['hub', 'editorial', 'av', 'publish', 'ops', 'inspector', 'daily', 'itc'] as const;

/** One Desk tab id. */
export type DeskTab = (typeof DESK_TABS)[number];

/** The Schedule & Ops sub-tabs, in nav order. */
export const DESK_OPS_SUBTABS = ['schedule', 'insights', 'collectors', 'brand'] as const;

/** One Schedule & Ops sub-tab id. */
export type OpsSubTab = (typeof DESK_OPS_SUBTABS)[number];

/**
 * The workflows Media Desk renders in the shared external-jobs panel (G866 R6).
 *
 * The desk's own GPU-bound formats plus the two content families the interim consoles drive (G88/0565 R5).
 */
export const DESK_JOB_WORKFLOWS = [
    'kk-video-generate',
    'kk-music',
    'kk-desk-generate',
    'kk-news-generate',
    'kk-article-generate',
] as const;

/** Tab labels as `ModuleTabs` shows them. */
export const DESK_TAB_LABELS: Record<DeskTab, string> = {
    hub: 'Hub & Pipeline',
    editorial: 'Editorial Studio',
    av: 'A/V Production',
    publish: 'Publish Center',
    ops: 'Schedule & Ops',
    inspector: 'Run Inspector',
    daily: 'Daily AI News · interim',
    itc: 'IT Content · interim',
};

/** Sub-tab labels for the Schedule & Ops nav. */
export const OPS_SUBTAB_LABELS: Record<OpsSubTab, string> = {
    schedule: 'Schedule',
    insights: 'Insights',
    collectors: 'Collectors',
    brand: 'Brand & Styles',
};

/**
 * The v2 tab ids and where each moved (0556 Q&A): Ideas and Content merged into the Hub; Schedule,
 * Insights and Styles became Schedule & Ops sub-tabs. A bookmark keeps working instead of landing on
 * an empty module.
 */
const LEGACY_DESK_TABS: Record<string, { tab: DeskTab; ops?: OpsSubTab }> = {
    ideas: { tab: 'hub' },
    content: { tab: 'hub' },
    schedule: { tab: 'ops', ops: 'schedule' },
    insights: { tab: 'ops', ops: 'insights' },
    styles: { tab: 'ops', ops: 'brand' },
};

/** The Desk location a hash encodes; every field but the tab is absent when unset. */
export interface DeskLocation {
    tab: DeskTab;
    /** The item open in Studio or Publish Center. */
    itemId?: string;
    /** The format a link names; the filter default `all` is never written. */
    type?: DeskOutputType;
    /** The run the Run Inspector shows. */
    runId?: string;
    /** The Schedule & Ops sub-tab; only kept while `tab` is `ops`. */
    ops?: OpsSubTab;
    /** The `YYYYMMDD` day the Daily AI News console shows; only kept while `tab` is `daily`. */
    day?: string;
    /** The IT Content run slug; only kept while `tab` is `itc`. */
    slug?: string;
}

/** The reader's own day and slug shapes: anything else never reaches a request (G88/0565 R1). */
const DAY_KEY = /^\d{8}$/;
/** The article run slug the reader accepts; the IT Content form validates against it too (G88/0566). */
export const RUN_SLUG = /^(?=.{1,96}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** `value` when it is one of `allowed`, else `undefined`. */
function oneOf<T extends string>(value: string | null, allowed: readonly T[]): T | undefined {
    return value !== null && (allowed as readonly string[]).includes(value) ? (value as T) : undefined;
}

/**
 * Read `#tab=<tab>&item=<id>&type=<format>&run=<runId>&ops=<subtab>` back into a location.
 *
 * An unknown or absent tab falls back to `hub` (never an empty module); an unknown item id is kept
 * because only the state payload can say whether it still exists, and dropping it here would lose the
 * operator's link on a slow first load. Unknown, empty and off-tab parameters are dropped so a
 * re-encoded hash is canonical.
 *
 * @param hash - `location.hash`, with or without the leading `#`.
 */
export function parseDeskHash(hash: string): DeskLocation {
    const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
    const legacy = LEGACY_DESK_TABS[params.get('tab') ?? ''];
    const tab = oneOf(params.get('tab'), DESK_TABS) ?? legacy?.tab ?? 'hub';
    const itemId = params.get('item') || undefined;
    const type = oneOf(params.get('type'), DESK_OUTPUT_TYPES);
    const runId = params.get('run') || undefined;
    const ops = tab === 'ops' ? (oneOf(params.get('ops'), DESK_OPS_SUBTABS) ?? legacy?.ops) : undefined;
    const rawDay = params.get('day');
    const day = tab === 'daily' && rawDay !== null && DAY_KEY.test(rawDay) ? rawDay : undefined;
    const rawSlug = params.get('slug');
    const slug = tab === 'itc' && rawSlug !== null && RUN_SLUG.test(rawSlug) ? rawSlug : undefined;
    return {
        tab,
        ...(itemId === undefined ? {} : { itemId }),
        ...(type === undefined ? {} : { type }),
        ...(runId === undefined ? {} : { runId }),
        ...(ops === undefined ? {} : { ops }),
        ...(day === undefined ? {} : { day }),
        ...(slug === undefined ? {} : { slug }),
    };
}

/**
 * Encode a location as the module's hash, parameters in contract order and absent when unset, so
 * `parseDeskHash(formatDeskHash(loc))` returns the same location.
 *
 * @param loc - the location to link to.
 */
export function formatDeskHash(loc: DeskLocation): string {
    const params = new URLSearchParams();
    params.set('tab', loc.tab);
    if (loc.itemId) params.set('item', loc.itemId);
    if (loc.type) params.set('type', loc.type);
    if (loc.runId) params.set('run', loc.runId);
    if (loc.ops) params.set('ops', loc.ops);
    if (loc.day) params.set('day', loc.day);
    if (loc.slug) params.set('slug', loc.slug);
    return `#${params.toString()}`;
}

/** The Studio tab that edits a format (0556 R1): text and stills in Editorial, timed media in A/V. */
export function studioTabForOutputType(outputType: DeskOutputType): 'editorial' | 'av' {
    return outputType === 'article' || outputType === 'image' ? 'editorial' : 'av';
}

/**
 * One recorded production or workflow run the Needs Attention strip reads (0556 R2), flattened
 * across items: the `productions` rows and `workflowRuns` of `DeskClient#item`, carrying the item id
 * because the gate and bundle deep links need it.
 */
export interface DeskWorkflowRunSummary {
    itemId: string;
    /** Production kind as the desk records it (`article`, `freeze`, `publish`, …). */
    kind: string;
    /** Status as the desk recorded it: `queued` or `done` today; `failed`/`paused`/`waiting` need a producer. */
    status: string;
    /** The Spur run the production launched; a synchronous production (a freeze) records none. */
    runId?: string | null;
}

/** One thing that needs attention: the name the card prints and where it links. */
export interface NeedsAttentionEntry {
    label: string;
    href: string;
}

/** One Needs Attention card. */
export interface NeedsAttentionCard {
    count: number;
    /**
     * Whether anything upstream records the card's condition. `false` means a zero is "not reported
     * yet", not "all clear": the card prints an em dash and says so (0556 F1).
     */
    reported: boolean;
    /** Where the card's action goes: the first entry, or the tab itself when nothing is listed. */
    href: string;
    entries: NeedsAttentionEntry[];
}

/** The strip's three computed cards; the GPU render card is the shared external-jobs panel's. */
export interface NeedsAttentionSummary {
    failedRuns: NeedsAttentionCard;
    pausedGates: NeedsAttentionCard;
    frozenReady: NeedsAttentionCard;
}

/** One card from its entries; an empty card still links to its tab. */
function needsAttentionCard(entries: NeedsAttentionEntry[], fallback: string, reported = true): NeedsAttentionCard {
    // Two runs of one item can lead to the same link (a failed sync production records no run id);
    // the strip lists that once instead of doubling the count.
    const distinct = [...new Map(entries.map((entry) => [`${entry.label}\n${entry.href}`, entry])).values()];
    return { count: distinct.length, href: distinct[0]?.href ?? fallback, entries: distinct, reported };
}

/**
 * Project the state payload and the recorded runs into the Needs Attention strip (0556 R2).
 *
 * A failed run links to the Run Inspector by run id (a run that recorded none still reaches the
 * tab). A paused gate and a frozen bundle both need their item, so they link by item — and a gate on
 * an item the payload no longer carries is dropped rather than linked into an empty Studio, the same
 * rule `topPieces` applies to metrics.
 *
 * @param items - the state payload's items.
 * @param runs - every recorded run/production, flattened across items; omitted means none.
 */
export function buildNeedsAttention(
    items: readonly DeskViewItem[],
    runs: readonly DeskWorkflowRunSummary[] = [],
): NeedsAttentionSummary {
    const byId = new Map(items.map((item) => [item.id, item]));
    const labelOf = (run: DeskWorkflowRunSummary): string => byId.get(run.itemId)?.title || run.runId || run.itemId;
    const failedRuns = runs
        .filter((run) => run.status === 'failed')
        .map((run) => ({
            label: labelOf(run),
            href: formatDeskHash(run.runId ? { tab: 'inspector', runId: run.runId } : { tab: 'inspector' }),
        }));
    const pausedGates = runs.flatMap((run) =>
        run.status !== 'paused' && run.status !== 'waiting'
            ? []
            : byId.has(run.itemId)
              ? [{ label: labelOf(run), href: formatDeskHash({ tab: 'av', itemId: run.itemId }) }]
              : [],
    );
    // A freeze records a `freeze` production completed (`done`) with the bundle in its output; a
    // published bundle is done, not waiting on an operator, however recent its freeze run is.
    const frozen = new Set(
        runs.filter((run) => run.kind === 'freeze' && run.status === 'done').map((run) => run.itemId),
    );
    const frozenReady = items
        .filter((item) => !isPublished(item) && (stageOf(item) === 'ready' || frozen.has(item.id)))
        .map((item) => ({ label: item.title, href: formatDeskHash({ tab: 'publish', itemId: item.id }) }));
    // shortcut: no producer writes `failed` / `paused` / `waiting` on a production row (only `queued`
    // and `done` exist), so those two cards are `reported: false`; flip them once a run-status producer lands.
    return {
        failedRuns: needsAttentionCard(failedRuns, '#tab=inspector', false),
        pausedGates: needsAttentionCard(pausedGates, '#tab=av', false),
        frozenReady: needsAttentionCard(frozenReady, '#tab=publish'),
    };
}

/** The quality gate's latest recorded verdict for an item (0556 R3): what the card's quality pill shows. */
export type QualityOutcome = 'pass' | 'exclude' | 'running' | 'not judged';

/**
 * Flatten one item's detail into the run rows Needs Attention reads (0556 R2).
 *
 * Only the `productions` rows are read: the server derives `workflowRuns` from those same rows, so
 * reading both would list one run twice. A `null` run id is dropped so a synchronous production (a
 * freeze) never carries an empty `run=` parameter.
 *
 * @param itemId - the item the detail belongs to.
 * @param detail - the body of `GET /api/desk/items/:id`.
 */
export function runsOfItem(
    itemId: string,
    detail: { productions?: readonly DeskProductionRow[]; workflowRuns?: readonly unknown[] },
): DeskWorkflowRunSummary[] {
    return (detail.productions ?? []).map((row) => ({
        itemId,
        kind: row.kind,
        status: row.status,
        ...(row.workflowRunId ? { runId: row.workflowRunId } : {}),
    }));
}

/**
 * The item's quality verdict from its newest `quality` production (0556 R3).
 *
 * The judge records one production per run, newest first (`listProductions`), and writes the verdict
 * into its output. An unfinished run reads as `running` and anything unreadable as `not judged`, so
 * the pill never invents a verdict.
 *
 * @param productions - the item's productions in the order the detail returns them.
 */
export function qualityOf(productions: readonly DeskProductionRow[]): QualityOutcome {
    const latest = productions.find((row) => row.kind === 'quality');
    if (latest === undefined) return 'not judged';
    if (latest.status !== 'done') return 'running';
    try {
        const status = (JSON.parse(latest.outputJson ?? 'null') as { status?: string } | null)?.status;
        return status === 'pass' || status === 'exclude' ? status : 'not judged';
    } catch {
        return 'not judged';
    }
}

/** The instant an item belongs to on the calendar (G868 R3): slot, then publication, then edit. */
export function scheduleDayOf(item: Pick<DeskViewItem, 'scheduledAt' | 'publishedAt' | 'updatedAt'>): number {
    for (const value of [item.scheduledAt, item.publishedAt]) {
        if (value === null || value === undefined || value === '') continue;
        const instant = new Date(value).getTime();
        if (!Number.isNaN(instant)) return instant;
    }
    return item.updatedAt;
}

/**
 * The patch that slots an item on a calendar day (G868 R3), or clears the slot with `null`.
 *
 * The calendar speaks `YYYY-MM-DD`; the column stores an instant, so the day is pinned to local noon —
 * the same convention `dayKey` reads back, and far enough from both midnights that a timezone offset
 * cannot slide the pill into a neighbouring day.
 */
export function schedulePatch(dayKeyInput: string | null): { scheduledAt: string | null } {
    if (dayKeyInput === null) return { scheduledAt: null };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dayKeyInput)) {
        throw new Error(`schedule date must be YYYY-MM-DD, got '${dayKeyInput}'`);
    }
    const [year, month, day] = dayKeyInput.split('-').map(Number) as [number, number, number];
    const date = new Date(year, month - 1, day, 12);
    if (Number.isNaN(date.getTime()) || date.getDate() !== day || date.getMonth() !== month - 1) {
        throw new Error(`schedule date is not a real calendar day: '${dayKeyInput}'`);
    }
    return { scheduledAt: date.toISOString() };
}

/** Monday-first weekday headings, matching the calendar's column order. */
export const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

/** One day cell of the Schedule month grid. */
export interface MonthCell {
    /** `YYYY-MM-DD` in local time — the key items are placed by. */
    key: string;
    /** Day of month, as displayed. */
    day: number;
    /** False for the leading/trailing days that pad the grid to whole weeks. */
    inMonth: boolean;
    isToday: boolean;
    /** An item was captured that day (the same day set `ideaStreak` counts). */
    streak: boolean;
    /** Items captured that day, oldest first. */
    items: DeskViewItem[];
}

/** A whole month laid out for the 7-column calendar. */
export interface MonthGrid {
    year: number;
    /** Zero-based, like `Date#getMonth`. */
    month: number;
    /** `December 2026` — the month navigator's label. */
    label: string;
    weekdayLabels: readonly string[];
    /** Whole weeks, seven cells each, Monday first. */
    weeks: MonthCell[][];
}

/**
 * Lay out one month as Monday-first weeks, placing each item on its capture day.
 *
 * Padding days belong to the neighbouring months and are flagged `inMonth: false` so the panel can
 * mute them without recomputing the calendar. An empty month still renders its full weeks — the grid
 * is the calendar's shape, not its content.
 *
 * @param year - calendar year.
 * @param month - zero-based month, like `Date#getMonth`.
 * @param items - the items to place (the panel decides which stages are scheduled).
 * @param now - reference instant for `isToday` and the streak days; injectable for tests.
 */
export function monthGrid(year: number, month: number, items: readonly DeskViewItem[], now = Date.now()): MonthGrid {
    const first = new Date(year, month, 1);
    // JS weeks start Sunday (0); the calendar starts Monday, so Sunday shifts to index 6.
    const lead = (first.getDay() + 6) % 7;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cellCount = Math.ceil((lead + daysInMonth) / 7) * 7;
    const start = new Date(year, month, 1 - lead);
    const streakDays = new Set(ideaStreak(items, now).days);
    const todayKey = dayKey(now);
    const byDay = new Map<string, DeskViewItem[]>();
    for (const item of [...items].sort(
        (left, right) => scheduleDayOf(left) - scheduleDayOf(right) || left.id.localeCompare(right.id),
    )) {
        // A slotted item lives on its slot, a published one on its publication day; only an unslotted
        // item falls back to its last edit (G868 R3).
        const key = dayKey(scheduleDayOf(item));
        const bucket = byDay.get(key);
        if (bucket === undefined) byDay.set(key, [item]);
        else bucket.push(item);
    }
    const weeks: MonthCell[][] = [];
    for (let index = 0; index < cellCount; index += 1) {
        const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
        const key = dayKey(date.getTime());
        if (index % 7 === 0) weeks.push([]);
        weeks[weeks.length - 1]?.push({
            key,
            day: date.getDate(),
            inMonth: date.getMonth() === month && date.getFullYear() === year,
            isToday: key === todayKey,
            streak: streakDays.has(key),
            items: byDay.get(key) ?? [],
        });
    }
    return {
        year,
        month,
        label: `${first.toLocaleString('en-US', { month: 'long' })} ${year}`,
        weekdayLabels: WEEKDAY_LABELS,
        weeks,
    };
}

/** One day of the Insights chart: the platform-independent totals for that day. */
export interface DailyViewBucket {
    day: string;
    views: number;
    likes: number;
}

/**
 * Aggregate imported metrics into one total per day, zero-filling the window.
 *
 * A chart that silently omits a quiet day draws a straight line through a gap and overstates the
 * trend, so every day in the window is present even when nothing was imported. Metrics outside the
 * window are dropped — the chart's x-axis is the window, not the data's extent.
 *
 * @param metrics - imported metric rows.
 * @param days - window length, ending today.
 * @param now - reference instant; injectable for tests.
 */
export function dailyViewBuckets(metrics: readonly DeskViewMetric[], days = 7, now = Date.now()): DailyViewBucket[] {
    const span = Math.max(1, Math.trunc(days));
    const totals = new Map<string, { views: number; likes: number }>();
    for (const metric of effectiveMetrics(metrics)) {
        const cell = totals.get(metric.day) ?? { views: 0, likes: 0 };
        cell.views += metric.views;
        cell.likes += metric.likes;
        totals.set(metric.day, cell);
    }
    const cursor = new Date(now);
    const buckets: DailyViewBucket[] = [];
    for (let offset = span - 1; offset >= 0; offset -= 1) {
        const date = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() - offset);
        const key = dayKey(date.getTime());
        const cell = totals.get(key) ?? { views: 0, likes: 0 };
        buckets.push({ day: key, views: cell.views, likes: cell.likes });
    }
    return buckets;
}

/**
 * The folded metric rows inside the last `days` local days — the same rows `dailyViewBuckets` charts,
 * so the platform KPI and the top pieces follow the time-range preset with the chart (G868 R4).
 */
export function metricsInWindow(metrics: readonly DeskViewMetric[], days = 7, now = Date.now()): DeskViewMetric[] {
    const cursor = new Date(now);
    const first = dayKey(
        new Date(
            cursor.getFullYear(),
            cursor.getMonth(),
            cursor.getDate() - (Math.max(1, Math.trunc(days)) - 1),
        ).getTime(),
    );
    const last = dayKey(now);
    return effectiveMetrics(metrics).filter((metric) => metric.day >= first && metric.day <= last);
}

/** One platform's slice of the total views, for the breakdown bars. */
export interface PlatformShare {
    platform: string;
    views: number;
    /** Fraction of all views, 3 decimals; `0` when nothing was imported. */
    share: number;
}

/**
 * Rank platforms by views and express each as a fraction of the total.
 *
 * @param metrics - imported metric rows.
 */
export function platformShares(metrics: readonly DeskViewMetric[]): PlatformShare[] {
    const totals = new Map<string, number>();
    for (const metric of effectiveMetrics(metrics)) {
        totals.set(metric.platform, (totals.get(metric.platform) ?? 0) + metric.views);
    }
    const total = [...totals.values()].reduce((sum, views) => sum + views, 0);
    return [...totals.entries()]
        .map(([platform, views]) => ({
            platform,
            views,
            share: total === 0 ? 0 : Number((views / total).toFixed(3)),
        }))
        .sort((left, right) => right.views - left.views || left.platform.localeCompare(right.platform));
}

/** One ranked item in the Top pieces list. */
export interface TopPiece {
    item: DeskViewItem;
    views: number;
    likes: number;
}

/**
 * Rank items by total views across platforms.
 *
 * Metrics for an item that is no longer in the state payload are dropped: there is no title to show,
 * and a nameless row is noise rather than information.
 *
 * @param metrics - imported metric rows.
 * @param items - the items rows resolve against.
 * @param limit - how many pieces to keep (at least one).
 */
export function topPieces(metrics: readonly DeskViewMetric[], items: readonly DeskViewItem[], limit = 5): TopPiece[] {
    const totals = new Map<string, { views: number; likes: number }>();
    for (const metric of effectiveMetrics(metrics)) {
        const cell = totals.get(metric.itemId) ?? { views: 0, likes: 0 };
        cell.views += metric.views;
        cell.likes += metric.likes;
        totals.set(metric.itemId, cell);
    }
    const byId = new Map(items.map((item) => [item.id, item]));
    return [...totals.entries()]
        .flatMap(([itemId, row]) => {
            const item = byId.get(itemId);
            return item === undefined ? [] : [{ item, views: row.views, likes: row.likes }];
        })
        .sort((left, right) => right.views - left.views || left.item.id.localeCompare(right.item.id))
        .slice(0, Math.max(1, Math.trunc(limit)));
}

/** The Studio bodies, one per format family (G868 R6). */
export const STUDIO_FORMATS = ['article', 'image', 'storyboard', 'media'] as const;

/** One Studio body id. */
export type StudioFormat = (typeof STUDIO_FORMATS)[number];

/** Which body renders this item: article editor, image gallery, shot grid, or a media player. */
export function studioFormatOf(item: DeskViewItem): StudioFormat {
    switch (outputTypeOf(item)) {
        case 'image':
            return 'image';
        case 'storyboard':
            return 'storyboard';
        case 'song':
        case 'podcast':
        case 'video':
            return 'media';
        default:
            return 'article';
    }
}

/** Which HTML5 player renders a media item: `song`/`podcast` are audio, `video` is video. */
export function mediaKindOf(item: DeskViewItem): 'audio' | 'video' {
    return outputTypeOf(item) === 'video' ? 'video' : 'audio';
}

/** The rendered media file name a production recorded, or `null` when it recorded none. */
export function mediaFileOf(outputJson: string | null | undefined): string | null {
    if (outputJson === null || outputJson === undefined || outputJson === '') return null;
    let parsed: unknown;
    try {
        parsed = JSON.parse(outputJson);
    } catch {
        return null;
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const record = parsed as { metadata?: unknown; file?: unknown; audioPath?: unknown; videoPath?: unknown };
    const metadata =
        record.metadata !== null && typeof record.metadata === 'object'
            ? (record.metadata as { audioPath?: unknown; videoPath?: unknown })
            : {};
    for (const candidate of [metadata.videoPath, metadata.audioPath, record.videoPath, record.audioPath, record.file]) {
        if (typeof candidate !== 'string' || candidate === '') continue;
        // The Board serves files from the item's own dir, so only the basename is addressable.
        return candidate.split('/').pop() ?? null;
    }
    return null;
}

/** One inline run of preview text. */
export interface MarkdownSpan {
    kind: 'text' | 'strong' | 'em' | 'code' | 'link';
    text: string;
    /** Present on `link` spans only, and only for an http(s) target. */
    href?: string;
}

/** One block of the Studio's Markdown preview. */
export interface MarkdownBlock {
    kind: 'heading' | 'paragraph' | 'list-item' | 'quote' | 'code';
    /** Heading level (1-6) for `heading` blocks. */
    level?: number;
    spans: MarkdownSpan[];
    /** Raw fenced-code text for `code` blocks (rendered as text, never parsed). */
    text?: string;
}

/**
 * Parse the article body into preview blocks (G868 R6).
 *
 * The preview renders React elements, not an HTML string: a body containing `<img onerror=…>` or
 * `<script>` is shown as text because nothing here ever produces markup, so the Studio needs no
 * `dangerouslySetInnerHTML` and no sanitizer. Links keep only http(s) targets; anything else
 * (`javascript:`, `data:`) degrades to plain text.
 */
export function markdownBlocks(markdown: string): MarkdownBlock[] {
    const lines = markdown.replace(/\r\n/g, '\n').split('\n');
    const blocks: MarkdownBlock[] = [];
    let fence: string[] | null = null;

    const spans = (text: string): MarkdownSpan[] => {
        const out: MarkdownSpan[] = [];
        const pattern = /\[([^\]]+)\]\(([^)\s]+)\)|`([^`]+)`|\*\*([^*]+)\*\*|\*([^*]+)\*/g;
        let last = 0;
        for (const match of text.matchAll(pattern)) {
            const index = match.index ?? 0;
            if (index > last) out.push({ kind: 'text', text: text.slice(last, index) });
            if (match[1] !== undefined && match[2] !== undefined) {
                const href = /^https?:\/\//i.test(match[2]) ? match[2] : undefined;
                out.push(
                    href === undefined ? { kind: 'text', text: match[1] } : { kind: 'link', text: match[1], href },
                );
            } else if (match[3] !== undefined) out.push({ kind: 'code', text: match[3] });
            else if (match[4] !== undefined) out.push({ kind: 'strong', text: match[4] });
            else if (match[5] !== undefined) out.push({ kind: 'em', text: match[5] });
            last = index + match[0].length;
        }
        if (last < text.length) out.push({ kind: 'text', text: text.slice(last) });
        return out.filter((span) => span.text !== '');
    };

    for (const line of lines) {
        if (line.trimStart().startsWith('```')) {
            if (fence === null) {
                fence = [];
            } else {
                blocks.push({ kind: 'code', spans: [], text: fence.join('\n') });
                fence = null;
            }
            continue;
        }
        if (fence !== null) {
            fence.push(line);
            continue;
        }
        const heading = /^(#{1,6})\s+(.*)$/.exec(line);
        if (heading !== null) {
            blocks.push({ kind: 'heading', level: heading[1]?.length ?? 1, spans: spans(heading[2] ?? '') });
            continue;
        }
        const item = /^\s*[-*]\s+(.*)$/.exec(line);
        if (item !== null) {
            blocks.push({ kind: 'list-item', spans: spans(item[1] ?? '') });
            continue;
        }
        const quoted = /^\s*>\s?(.*)$/.exec(line);
        if (quoted !== null) {
            blocks.push({ kind: 'quote', spans: spans(quoted[1] ?? '') });
            continue;
        }
        if (line.trim() !== '') blocks.push({ kind: 'paragraph', spans: spans(line) });
    }
    if (fence !== null && fence.length > 0) blocks.push({ kind: 'code', spans: [], text: fence.join('\n') });
    return blocks;
}

/** The Insights chart's preset windows, in days (G868 R4). */
export const TIME_RANGE_PRESETS = [7, 30, 90] as const;

/** One preset window. */
export type TimeRangePreset = (typeof TIME_RANGE_PRESETS)[number];

/** The label the KPI cards and the chart caption print: `7d`, `30d`, `90d`. */
export function timeRangeLabel(days: number): string {
    return `${days}d`;
}

/** The largest single counter a hand-typed metric row may carry. */
export const MANUAL_METRIC_LIMIT = 1_000_000_000;

/** One manual-metric form, exactly as the inputs hold it (strings). */
export interface ManualMetricForm {
    platform: string;
    day: string;
    views: string;
    likes: string;
    comments: string;
    shares: string;
}

/** The op the form becomes, or the one field that is wrong. */
export type ManualMetricResult =
    | {
          ok: true;
          payload: {
              op: 'metric.upsert';
              platform: string;
              day: string;
              views: number;
              likes: number;
              comments: number;
              shares: number;
          };
      }
    | { ok: false; error: string };

/** Parse one counter cell: blank is zero, anything else must be a non-negative integer in range. */
function counterOf(raw: string, field: string): { ok: true; value: number } | { ok: false; error: string } {
    const text = raw.trim();
    if (text === '') return { ok: true, value: 0 };
    if (!/^\d+$/.test(text)) return { ok: false, error: `${field} must be a non-negative integer` };
    const value = Number(text);
    if (value > MANUAL_METRIC_LIMIT) return { ok: false, error: `${field} must be 0…${MANUAL_METRIC_LIMIT}` };
    return { ok: true, value };
}

/**
 * Build the manual-metrics op (G868 R4).
 *
 * The desk writes a hand-typed row through the ops plane (`metric.upsert`), not the CSV route: the
 * route's body is a single `csv` string, and inventing a second schema there would let the two paths
 * drift. Validation happens here so the operator sees WHICH field is wrong instead of a 400.
 */
export function manualMetricPayload(form: ManualMetricForm): ManualMetricResult {
    const platform = form.platform.trim();
    if (platform === '') return { ok: false, error: 'platform is required' };
    const day = form.day.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return { ok: false, error: 'day must be YYYY-MM-DD' };
    const views = counterOf(form.views, 'views');
    if (!views.ok) return views;
    const likes = counterOf(form.likes, 'likes');
    if (!likes.ok) return likes;
    const comments = counterOf(form.comments, 'comments');
    if (!comments.ok) return comments;
    const shares = counterOf(form.shares, 'shares');
    if (!shares.ok) return shares;
    return {
        ok: true,
        payload: {
            op: 'metric.upsert',
            platform,
            day,
            views: views.value,
            likes: likes.value,
            comments: comments.value,
            shares: shares.value,
        },
    };
}

/** `POST /api/desk/insights/import` — the server caps the body at 200 000 characters. */
export const CSV_IMPORT_LIMIT = 200_000;

/** The CSV body, or the reason the browser should not send it. */
export function csvImportBody(text: string): { ok: true; payload: { csv: string } } | { ok: false; error: string } {
    const csv = text.trim();
    if (csv === '') return { ok: false, error: 'paste a CSV export first' };
    if (csv.length > CSV_IMPORT_LIMIT)
        return { ok: false, error: `CSV is larger than the ${CSV_IMPORT_LIMIT} character limit` };
    return { ok: true, payload: { csv } };
}

/** One Channels & Bots card (G868 R4). */
export interface ChannelCard {
    platform: string;
    plugin: string;
    status: string;
    /** The bound bot's profile name, or `—` when the manifest binds none. */
    bot: string;
    label: string;
}

/** Project the channels route into the Insights cards, keeping the reported status verbatim. */
export function channelCards(rows: readonly DeskChannelRow[]): ChannelCard[] {
    return rows.map((row) => ({
        platform: row.platform,
        plugin: row.plugin,
        status: row.readiness.status,
        bot: row.bot === null ? '—' : row.bot.name,
        label: `${row.platform} · ${row.readiness.status}${row.readiness.reason === undefined || row.readiness.reason === '' ? '' : ` · ${row.readiness.reason}`}`,
    }));
}

/** The Schedule tab's side rail: what publishes next, and what still needs a slot. */
export interface ScheduleRail {
    /** Items staged `ready`, oldest first — the publish queue in order. */
    upNext: DeskViewItem[];
    /** Everything not yet schedulable (idea, drafting, review), newest first. */
    unscheduled: DeskViewItem[];
}

/**
 * Split the items into the rail's Up next and Unscheduled lists.
 *
 * `ready` is the publish queue, so it is ordered oldest-first: the item that waited longest publishes
 * next. Published items appear in neither list — they are already out.
 *
 * @param items - the items to split.
 */
export function scheduleRail(items: readonly DeskViewItem[]): ScheduleRail {
    const byNewest = (left: DeskViewItem, right: DeskViewItem): number =>
        right.updatedAt - left.updatedAt || left.id.localeCompare(right.id);
    const slotted = (item: DeskViewItem): boolean =>
        item.scheduledAt !== null && item.scheduledAt !== undefined && item.scheduledAt !== '';
    const bySlot = (left: DeskViewItem, right: DeskViewItem): number =>
        scheduleDayOf(left) - scheduleDayOf(right) || left.id.localeCompare(right.id);
    return {
        // Up next is the publish queue by SLOT, not by stage: an item without a slot cannot be next,
        // and a ready item with no slot belongs in Unscheduled (G868 R3).
        upNext: items.filter((item) => !isPublished(item) && slotted(item)).sort(bySlot),
        unscheduled: items.filter((item) => !isPublished(item) && !slotted(item)).sort(byNewest),
    };
}
