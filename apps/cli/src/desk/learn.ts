import type { DeskItemRecord, DeskStore } from '@gobing-ai/kk-store';
import type { FileSystem } from '@gobing-ai/ts-runtime';
import type { DeskWritingRule } from './config';
import { readDeskConfig, writeDeskRules } from './config';

/**
 * Closed-loop rule learning for kk-desk (ADR-069 R9 / task 0495 R3).
 *
 * Two evidence sources feed rule proposals: the AI-vs-human edit ratio of finished articles (a
 * human who consistently SHORTENS the draft is telling the writer to be shorter) and the imported
 * performance metrics (which platform's shape wins). Proposals are durable but INACTIVE — a rule
 * changes generation only after the operator activates it, so the loop can never silently rewrite
 * the operator's own voice.
 */

/** Edit ratios outside this band produce a proposal; inside it, the draft matched the writer. */
export const EDIT_RATIO_LOWER = 0.85;
/** Above this human/AI length ratio the writer consistently expands, so a lengthening rule is proposed. */
export const EDIT_RATIO_UPPER = 1.15;
/** How many finished articles a proposal needs before it is worth stating. */
export const LEARN_MIN_SAMPLES = 3;

/** One metric row as imported (CSV or manual entry). */
export interface ImportedMetric {
    itemId?: string;
    platform: string;
    day: string;
    views: number;
    likes: number;
    comments: number;
    shares: number;
}

const METRIC_COLUMNS = ['platform', 'day', 'views', 'likes', 'comments', 'shares'] as const;

/**
 * Parse the insights CSV: a header row naming `platform`, `day` and the four counters (any order),
 * an optional `item_id` column, and one row per metric snapshot.
 *
 * A malformed header or a non-numeric counter is an error naming the line — silently importing a
 * half-parsed row would corrupt the learner's evidence.
 *
 * @param csv - the file's text.
 */
export function parseMetricsCsv(csv: string): ImportedMetric[] {
    const lines = csv
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line !== '');
    if (lines.length < 2) throw new Error('kk.desk.metrics.csv: expected a header row and at least one data row');
    const header = (lines[0] as string).split(',').map((cell) => cell.trim().toLowerCase());
    const indexOf = (name: string): number => header.indexOf(name);
    for (const required of METRIC_COLUMNS) {
        if (indexOf(required) < 0) throw new Error(`kk.desk.metrics.csv: header is missing '${required}'`);
    }
    const itemIndex = indexOf('item_id');
    return lines.slice(1).map((line, offset) => {
        const cells = line.split(',').map((cell) => cell.trim());
        const numberAt = (name: string): number => {
            const raw = cells[indexOf(name)] ?? '';
            const value = Number(raw === '' ? 0 : raw);
            if (!Number.isFinite(value) || value < 0) {
                throw new Error(`kk.desk.metrics.csv: line ${offset + 2} has a non-numeric '${name}' ('${raw}')`);
            }
            return Math.trunc(value);
        };
        const platform = cells[indexOf('platform')] ?? '';
        const day = cells[indexOf('day')] ?? '';
        if (platform === '' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) {
            throw new Error(`kk.desk.metrics.csv: line ${offset + 2} needs a platform and a YYYY-MM-DD day`);
        }
        const itemId = itemIndex < 0 ? undefined : cells[itemIndex];
        return {
            ...(itemId === undefined || itemId === '' ? {} : { itemId }),
            platform,
            day,
            views: numberAt('views'),
            likes: numberAt('likes'),
            comments: numberAt('comments'),
            shares: numberAt('shares'),
        };
    });
}

/**
 * Persist parsed metrics through the store's upsert, so a re-import is idempotent per
 * `(platform, item, day)`.
 *
 * @param store - the desk store.
 * @param metrics - parsed rows.
 */
export async function importMetrics(
    store: DeskStore,
    metrics: readonly ImportedMetric[],
): Promise<{ imported: number }> {
    for (const metric of metrics) {
        await store.upsertMetric({
            ...(metric.itemId === undefined ? {} : { itemId: metric.itemId }),
            platform: metric.platform,
            day: metric.day,
            views: metric.views,
            likes: metric.likes,
            comments: metric.comments,
            shares: metric.shares,
            source: 'import',
        });
    }
    return { imported: metrics.length };
}

/** Per-platform insight totals, with the two metric kinds kept apart. */
export interface InsightSummary {
    platform: string;
    /** The newest imported CUMULATIVE snapshot (imported counters are absolute, never summed). */
    cumulative: number;
    /** The sum of ADDITIVE manual/CSV rows (each row is a delta the operator typed in). */
    additive: number;
    rows: number;
}

/**
 * Separate cumulative imported metrics from additive manual rows (task 0503 R1).
 *
 * A vendor export reports an absolute view count per post per day, so summing two snapshots
 * double-counts; a hand-typed row is a delta, so summing is exactly right. Mixing the two made the
 * Insights chart meaningless, so the two kinds are totalled independently and the chart reads
 * `cumulative + additive`.
 *
 * @param metrics - the store's metric rows (`source` distinguishes them).
 */
export function computeInsights(
    metrics: readonly { platform: string; itemId?: string; day: string; views: number; source?: string }[],
): InsightSummary[] {
    const byPlatform = new Map<
        string,
        { platform: string; additive: number; rows: number; latestByItem: Map<string, { day: string; views: number }> }
    >();
    for (const metric of metrics) {
        const entry = byPlatform.get(metric.platform) ?? {
            platform: metric.platform,
            additive: 0,
            rows: 0,
            latestByItem: new Map(),
        };
        entry.rows += 1;
        if (metric.source === 'import') {
            const itemKey = metric.itemId ?? '';
            const prev = entry.latestByItem.get(itemKey);
            if (prev === undefined || metric.day >= prev.day) {
                entry.latestByItem.set(itemKey, { day: metric.day, views: metric.views });
            }
        } else {
            entry.additive += metric.views;
        }
        byPlatform.set(metric.platform, entry);
    }
    return [...byPlatform.values()]
        .map(({ platform, additive, rows, latestByItem }) => {
            let cumulative = 0;
            for (const snap of latestByItem.values()) cumulative += snap.views;
            return { platform, cumulative, additive, rows };
        })
        .sort((left, right) => right.cumulative + right.additive - (left.cumulative + left.additive));
}

/** Length ratio of human text to the AI baseline, in code points. */
export function editRatio(aiBody: string, humanBody: string): number {
    const ai = [...aiBody].length;
    if (ai === 0) return 1;
    return [...humanBody].length / ai;
}

/**
 * Propose writing rules from edit ratios and imported metrics. Pure: the caller decides whether to
 * persist, and every proposal starts inactive.
 *
 * @param items - finished items with both the AI baseline and the current (human) body.
 * @param metrics - imported metric rows, used for the platform-shape proposal.
 */
export function proposeRules(
    items: readonly Pick<DeskItemRecord, 'id' | 'aiBody' | 'body'>[],
    metrics: readonly ImportedMetric[] = [],
): DeskWritingRule[] {
    const proposals: DeskWritingRule[] = [];
    const ratios = items
        .filter((item) => (item.aiBody ?? '') !== '' && item.body !== '')
        .map((item) => editRatio(item.aiBody ?? '', item.body));
    if (ratios.length >= LEARN_MIN_SAMPLES) {
        const mean = ratios.reduce((sum, ratio) => sum + ratio, 0) / ratios.length;
        if (mean < EDIT_RATIO_LOWER) {
            proposals.push({
                id: 'learn-shorten',
                text: `Write about ${Math.round((1 - mean) * 100)}% shorter: your edits remove that much of every draft.`,
                active: false,
            });
        } else if (mean > EDIT_RATIO_UPPER) {
            proposals.push({
                id: 'learn-expand',
                text: `Write about ${Math.round((mean - 1) * 100)}% longer: your edits add that much to every draft.`,
                active: false,
            });
        }
    }
    const best = computeInsights(metrics)[0];
    if (best !== undefined && best.cumulative + best.additive > 0) {
        proposals.push({
            id: `learn-platform-${best.platform}`,
            text: `Open with the hook shape that performed on ${best.platform} (its imported views lead every platform).`,
            active: false,
        });
    }
    return proposals;
}

/**
 * Learn proposals from the store's finished items and imported metrics, then persist them as
 * INACTIVE rules (an id that already exists keeps its active flag).
 *
 * @param store - the desk store.
 * @param fs - filesystem seam.
 * @param configPath - the resolved kk config file.
 */
export async function learnRules(
    store: DeskStore,
    fs: FileSystem,
    configPath: string,
): Promise<{ proposed: DeskWritingRule[]; stored: DeskWritingRule[] }> {
    const items = await store.listItems(500);
    const metrics = (await store.listMetrics()).map((row) => ({
        ...(row.itemId === '' ? {} : { itemId: row.itemId }),
        platform: row.platform,
        day: row.day,
        views: row.views,
        likes: row.likes,
        comments: row.comments,
        shares: row.shares,
        // Without `source` every imported cumulative snapshot reads as an additive hand-typed row,
        // so one platform's totals are summed instead of taking its latest snapshot (0511 R3).
        source: row.source,
    }));
    const proposed = proposeRules(items, metrics);
    const current = await readDeskConfig(fs, configPath);
    const stored = [...current.rules];
    for (const proposal of proposed) {
        const existing = stored.findIndex((rule) => rule.id === proposal.id);
        if (existing < 0) stored.push(proposal);
    }
    if (proposed.length > 0) await writeDeskRules(fs, configPath, stored);
    return { proposed, stored };
}
