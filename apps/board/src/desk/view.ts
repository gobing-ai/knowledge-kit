/**
 * Media Desk view model (ADR-069 R1/R3/R4 / task 0497).
 *
 * Pure projections over the `/api/desk/*` payloads: stage grouping, lexical relatedness, idea
 * streaks, cover-compositor geometry and insight series. Nothing here touches React or the DOM, so
 * the Board's rules are unit-tested without a browser and the components stay thin.
 */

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

/** Tokens for relatedness: latin words (≥3 chars) plus overlapping CJK bigrams. */
export function tokensOf(text: string): Set<string> {
    const tokens = new Set<string>();
    for (const word of text.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []) tokens.add(word);
    const cjk = text.replace(/[^\u4e00-\u9fff]/g, '');
    for (let index = 0; index + 2 <= cjk.length; index += 1) tokens.add(cjk.slice(index, index + 2));
    return tokens;
}

/** Jaccard similarity of two token sets; 0 when either is empty. */
export function similarity(left: Set<string>, right: Set<string>): number {
    if (left.size === 0 || right.size === 0) return 0;
    let shared = 0;
    for (const token of left) if (right.has(token)) shared += 1;
    return shared / (left.size + right.size - shared);
}

/** One relatedness cluster: a lead idea plus the ideas that share its vocabulary. */
export interface IdeaCluster {
    lead: DeskViewItem;
    members: DeskViewItem[];
    /** Highest pairwise similarity inside the cluster (1 for a singleton). */
    score: number;
}

/** Default relatedness threshold — tuned so two paraphrases of one idea join, two topics do not. */
export const RELATEDNESS_THRESHOLD = 0.2;

/**
 * Cluster ideas by lexical relatedness (bilingual): greedy, deterministic, and seed-order stable so
 * the same items always produce the same clusters.
 *
 * @param items - candidate items (already filtered to the Ideas view if desired).
 * @param threshold - minimum Jaccard similarity to join a cluster.
 */
export function clusterIdeas(items: readonly DeskViewItem[], threshold = RELATEDNESS_THRESHOLD): IdeaCluster[] {
    const ordered = [...items].sort(
        (left, right) => right.updatedAt - left.updatedAt || left.id.localeCompare(right.id),
    );
    const tokens = new Map(ordered.map((item) => [item.id, tokensOf(`${item.title} ${item.body}`)]));
    const clusters: IdeaCluster[] = [];
    const taken = new Set<string>();
    for (const lead of ordered) {
        if (taken.has(lead.id)) continue;
        taken.add(lead.id);
        const leadTokens = tokens.get(lead.id) ?? new Set<string>();
        const members: DeskViewItem[] = [];
        let score = 1;
        for (const candidate of ordered) {
            if (taken.has(candidate.id)) continue;
            const ratio = similarity(leadTokens, tokens.get(candidate.id) ?? new Set<string>());
            if (ratio < threshold) continue;
            members.push(candidate);
            taken.add(candidate.id);
            score = Math.max(score, ratio);
        }
        clusters.push({ lead, members, score: Number(score.toFixed(3)) });
    }
    return clusters;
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

/* ── G864 / task 0507: shell navigation and panel projections ───────────────────────────── */

/**
 * The five top-level Desk views, in contract order.
 *
 * Append-only: `ModuleTabs` renders this order verbatim and the hash stores the id, so reordering
 * rewrites every bookmarked `#tab=` link.
 */
export const DESK_TABS = ['ideas', 'content', 'schedule', 'insights', 'styles'] as const;

/** One Desk tab id. */
export type DeskTab = (typeof DESK_TABS)[number];

/**
 * The workflows Media Desk renders in the shared external-jobs panel (G866 R6).
 *
 * The desk's own GPU-bound formats: video renders, song takes, and the desk generation workflow.
 * `kk-news-generate` is deliberately absent — its jobs belong to the Daily AI Voice view.
 */
export const DESK_JOB_WORKFLOWS = ['kk-video-generate', 'kk-music', 'kk-desk-generate'] as const;

/** Tab labels as `ModuleTabs` shows them. */
export const DESK_TAB_LABELS: Record<DeskTab, string> = {
    ideas: 'Ideas',
    content: 'Content',
    schedule: 'Schedule',
    insights: 'Insights',
    styles: 'Styles',
};

/** The Desk location a hash encodes: the active tab plus the item open in Studio, if any. */
export interface DeskLocation {
    tab: DeskTab;
    itemId: string | null;
}

/**
 * Read `#tab=<tab>&item=<id>` back into a location.
 *
 * An unknown or absent tab falls back to `ideas` (never an empty module); an unknown item id is kept
 * because only the state payload can say whether it still exists, and dropping it here would lose the
 * operator's link on a slow first load.
 *
 * @param hash - `location.hash`, with or without the leading `#`.
 */
export function parseDeskHash(hash: string): DeskLocation {
    const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
    const tab = params.get('tab');
    const itemId = params.get('item');
    return {
        tab: tab !== null && (DESK_TABS as readonly string[]).includes(tab) ? (tab as DeskTab) : 'ideas',
        itemId: itemId === null || itemId === '' ? null : itemId,
    };
}

/**
 * Encode a location as the module's hash.
 *
 * @param tab - the active tab.
 * @param itemId - the Studio item; `null`/empty omits the parameter entirely.
 */
export function deskHash(tab: DeskTab, itemId: string | null = null): string {
    const params = new URLSearchParams();
    params.set('tab', tab);
    if (itemId !== null && itemId !== '') params.set('item', itemId);
    return `#${params.toString()}`;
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
        (left, right) => left.updatedAt - right.updatedAt || left.id.localeCompare(right.id),
    )) {
        const key = dayKey(item.updatedAt);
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
    const byOldest = (left: DeskViewItem, right: DeskViewItem): number =>
        left.updatedAt - right.updatedAt || left.id.localeCompare(right.id);
    const byNewest = (left: DeskViewItem, right: DeskViewItem): number =>
        right.updatedAt - left.updatedAt || left.id.localeCompare(right.id);
    return {
        upNext: items.filter((item) => stageOf(item) === 'ready').sort(byOldest),
        unscheduled: items
            .filter((item) => {
                const stage = stageOf(item);
                return stage !== 'ready' && stage !== 'published';
            })
            .sort(byNewest),
    };
}
