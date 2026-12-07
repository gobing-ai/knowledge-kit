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
}

/** One imported metric row. */
export interface DeskViewMetric {
    itemId: string;
    platform: string;
    day: string;
    views: number;
    likes: number;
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
    const days = [...new Set(items.map((item) => dayKey(item.updatedAt)))].sort();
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
    for (const metric of metrics) {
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
