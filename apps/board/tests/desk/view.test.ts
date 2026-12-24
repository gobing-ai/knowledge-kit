/**
 * Media Desk view model (task 0497 R2/R3) — every rule proven without a DOM.
 *
 * Failure-first list:
 * 1. an unknown status must land in the idea column, never vanish;
 * 2. relatedness must join paraphrases in BOTH scripts and must not join unrelated topics;
 * 3. a streak must survive a day with no capture yet, and must not count a gap;
 * 4. the cover layout must fit a long CJK title inside the 1920×1080 frame;
 * 5. metric series are days-ascending and platform-total-descending.
 */
import { describe, expect, it } from 'bun:test';
import type { DeskProductionRow } from '../../src/desk/client';
import {
    accountCards,
    appendDeskRef,
    availableTags,
    buildNeedsAttention,
    COVER_HEIGHT,
    COVER_WIDTH,
    captureRoute,
    clampShotCount,
    contentFilters,
    coverLayout,
    DESK_OPS_SUBTABS,
    DESK_OUTPUT_TYPES,
    DESK_STAGES,
    DESK_TAB_LABELS,
    DESK_TABS,
    type DeskOutputFilter,
    type DeskViewItem,
    type DeskWorkflowRunSummary,
    dailyViewBuckets,
    dayKey,
    effectiveMetrics,
    errorHintFor,
    filterByOutputType,
    filterByTags,
    filterItems,
    formatDeskHash,
    groupByStage,
    hasRef,
    ideaStreak,
    isArchived,
    lightboxShot,
    MAX_IMPORTED_POSTS_SHOWN,
    MAX_SHOTS,
    MODE_LABELS,
    metricSeries,
    metricsInWindow,
    monthGrid,
    OPS_SUBTAB_LABELS,
    OUTPUT_FILTER_LABELS,
    parseDeskHash as parseHash,
    parseRefs,
    platformShares,
    qualityOf,
    scheduleRail as railOf,
    runsOfItem,
    STAGE_LABELS,
    scheduleDayOf,
    schedulePatch,
    scheduleRail,
    shotTiles,
    sortItems,
    stageCounts,
    stageOf,
    storyboardVisible,
    studioTabForOutputType,
    topPieces,
} from '../../src/desk/view';

function item(overrides: Partial<DeskViewItem> & { id: string }): DeskViewItem {
    return {
        slug: overrides.id,
        title: `title ${overrides.id}`,
        body: '',
        status: 'idea',
        stage: null,
        tagsJson: '[]',
        coverJson: null,
        updatedAt: 1_700_000_000_000,
        ...overrides,
    };
}

describe('stageOf / groupByStage / counts', () => {
    it('maps known stages and sends an unknown status to the idea column', () => {
        expect(stageOf({ status: 'drafting', stage: null })).toBe('drafting');
        expect(stageOf({ status: 'idea', stage: 'published' })).toBe('published');
        expect(stageOf({ status: 'weird', stage: null })).toBe('idea');
        expect(Object.keys(STAGE_LABELS).sort()).toEqual([...DESK_STAGES].sort());
    });

    it('groups newest-first inside each column and counts them', () => {
        const groups = groupByStage([
            item({ id: 'a', status: 'idea', updatedAt: 1 }),
            item({ id: 'b', status: 'idea', updatedAt: 3 }),
            item({ id: 'c', status: 'ready', updatedAt: 2 }),
        ]);
        expect(groups.idea.map((row) => row.id)).toEqual(['b', 'a']);
        expect(groups.ready.map((row) => row.id)).toEqual(['c']);
        expect(stageCounts([item({ id: 'x' })])).toMatchObject({ idea: 1, published: 0 });
    });
});

describe('filterItems / sortItems', () => {
    const items = [
        item({ id: 'a', title: 'Café notes', tagsJson: '["ai"]', updatedAt: 1 }),
        item({ id: 'b', title: 'Other', body: 'mentions CAFÉ', updatedAt: 2 }),
        item({ id: 'c', title: 'Third', updatedAt: 3, status: 'ready' }),
    ];

    it('searches title, body and tags case-insensitively', () => {
        expect(filterItems(items, 'café').map((row) => row.id)).toEqual(['a', 'b']);
        expect(filterItems(items, 'ai').map((row) => row.id)).toEqual(['a']);
        expect(filterItems(items, '   ').length).toBe(3);
    });

    it('sorts by updated, title and stage deterministically', () => {
        expect(sortItems(items, 'updated').map((row) => row.id)).toEqual(['c', 'b', 'a']);
        expect(sortItems(items, 'title').map((row) => row.id)).toEqual(['a', 'b', 'c']);
        expect(sortItems(items, 'stage').map((row) => row.id)).toEqual(['a', 'b', 'c']);
    });
});

describe('ideaStreak', () => {
    const at = (day: string): number => new Date(`${day}T12:00:00`).getTime();

    it('counts consecutive days ending today', () => {
        const now = at('2026-12-06');
        const streak = ideaStreak(
            [item({ id: 'a', updatedAt: at('2026-12-06') }), item({ id: 'b', updatedAt: at('2026-12-05') })],
            now,
        );
        expect(streak.streak).toBe(2);
        expect(streak.days).toEqual(['2026-12-05', '2026-12-06']);
    });

    it('survives a day with no capture yet and stops at a gap', () => {
        const now = at('2026-12-06');
        expect(
            ideaStreak(
                [item({ id: 'a', updatedAt: at('2026-12-05') }), item({ id: 'b', updatedAt: at('2026-12-04') })],
                now,
            ).streak,
        ).toBe(2);
        expect(
            ideaStreak(
                [item({ id: 'a', updatedAt: at('2026-12-01') }), item({ id: 'b', updatedAt: at('2026-12-05') })],
                now,
            ).streak,
        ).toBe(1);
    });

    it('reports zero for no items and formats the day key', () => {
        expect(ideaStreak([], Date.now())).toEqual({ days: [], streak: 0 });
        expect(dayKey(new Date(2026, 0, 9, 8).getTime())).toBe('2026-01-09');
    });
});

describe('coverLayout', () => {
    it('fits a short title and its subtitle inside the 1920×1080 frame', () => {
        const layout = coverLayout('Media Desk', 'One backend seam');
        expect(layout.width).toBe(COVER_WIDTH);
        expect(layout.height).toBe(COVER_HEIGHT);
        expect(layout.title).toHaveLength(1);
        expect(layout.title[0]?.y).toBeGreaterThan(0);
        expect(layout.subtitle?.text).toBe('One backend seam');
    });

    it('shrinks a short CJK title to one line and splits one that cannot shrink further', () => {
        // Fits on one readable line: that is the correct layout.
        expect(coverLayout('向量检索在团队里', '').title).toHaveLength(1);
        // Readability caps a line at 24 characters, so a 28-character title wraps instead of one
        // unreadably long line.
        expect(
            coverLayout('向量检索在小型内容团队里的工程实践与取舍以及它的维护成本', '').title.length,
        ).toBeGreaterThan(1);
        // Longer than the frame at the 48px floor: it must wrap rather than overflow.
        const long = coverLayout('向量检索在小型内容团队里的工程实践与取舍以及它在真实生产环境中的长期维护成本', '');
        expect(long.title.length).toBeGreaterThan(1);
        expect(long.title.length).toBeLessThanOrEqual(3);
        for (const line of long.title) expect(line.size).toBeGreaterThanOrEqual(48);
        expect(long.subtitle).toBeNull();
    });

    it('drops an over-long subtitle to the frame width', () => {
        const layout = coverLayout('T', 'x'.repeat(200));
        expect(layout.subtitle?.text.length).toBe(80);
    });
});

describe('metricSeries', () => {
    it('aggregates per platform, days ascending and totals descending', () => {
        const series = metricSeries([
            { itemId: '', platform: 'xhs', day: '2026-12-06', views: 10, likes: 0 },
            { itemId: '', platform: 'xhs', day: '2026-12-05', views: 5, likes: 0 },
            { itemId: '', platform: 'medium', day: '2026-12-06', views: 30, likes: 0 },
        ]);
        expect(series.map((entry) => entry.platform)).toEqual(['medium', 'xhs']);
        expect(series[1]?.points).toEqual([
            { day: '2026-12-05', views: 5 },
            { day: '2026-12-06', views: 10 },
        ]);
        expect(series[1]?.total).toBe(15);
        expect(metricSeries([])).toEqual([]);
    });
});

describe('storyboard view model (0502)', () => {
    const shots = [
        { no: 2, shot: 'Turn', visual: 'b'.repeat(200), voice: 'v2', seconds: 4, status: 'done', src: 'shot-02.png' },
        { no: 1, shot: 'Opening', visual: 'wide shot', voice: 'v1', seconds: 3, status: 'pending', src: null },
    ];

    it('labels the two modes and clamps the shot count', () => {
        expect(MODE_LABELS.article).toBe('Article');
        expect(MODE_LABELS['script-storyboard']).toBe('Script + Storyboard');
        expect(clampShotCount(0)).toBe(0);
        expect(clampShotCount(-2)).toBe(0);
        expect(clampShotCount(Number.NaN)).toBe(0);
        expect(clampShotCount(99)).toBe(MAX_SHOTS);
        expect(clampShotCount(3.7)).toBe(3);
    });

    it('hides the bento tile outside storyboard mode or with no shots', () => {
        expect(storyboardVisible('article', shots)).toBe(false);
        expect(storyboardVisible('script-storyboard', [])).toBe(false);
        expect(storyboardVisible('script-storyboard', shots)).toBe(true);
    });

    it('orders tiles by shot number, truncates the summary and keeps the status', () => {
        const tiles = shotTiles(shots);
        expect(tiles.map((tile) => tile.no)).toEqual([1, 2]);
        expect(tiles[1]?.label).toBe('02 · 4s');
        expect([...(tiles[1]?.visual ?? '')].length).toBe(120);
        expect(tiles[0]?.status).toBe('pending');
        expect(tiles[1]?.frame).toBe('shot-02.png');
    });

    it('opens the lightbox on exactly one shot', () => {
        expect(lightboxShot(shots, null)).toBeNull();
        expect(lightboxShot(shots, 2)?.shot).toBe('Turn');
        expect(lightboxShot(shots, 9)).toBeNull();
    });
});

describe('account cards (0504)', () => {
    it('counts posts per account and ranks the top titles by views', () => {
        const cards = accountCards({
            accounts: [
                { id: 'a1', platform: 'xhs', handle: 'robin', importer: 'bot-readback' },
                { id: 'a2', platform: 'medium', handle: 'other', importer: 'external-cli' },
            ],
            posts: [
                { accountId: 'a1', title: 'low', views: 5 },
                { accountId: 'a1', title: 'high', views: 500 },
                { accountId: 'a1', title: '', views: 400 },
            ],
        });
        expect(cards[0]).toMatchObject({ id: 'a1', posts: 3, topTitles: ['high', 'low'] });
        expect(cards[1]).toMatchObject({ id: 'a2', posts: 0, topTitles: [] });
        expect(MAX_IMPORTED_POSTS_SHOWN).toBe(3);
    });

    it('is empty for no accounts', () => {
        expect(accountCards({ accounts: [], posts: [] })).toEqual([]);
    });
});

describe('month grid / buckets / shares / rail (0507 R3)', () => {
    const at = (year: number, month: number, day: number, hour = 12): number =>
        new Date(year, month, day, hour).getTime();

    it('lays a month out Monday-first with the out-of-month edges marked', () => {
        // December 2026 starts on a Tuesday and ends on a Thursday.
        const grid = monthGrid(2026, 11, [], at(2026, 11, 10));
        expect(grid.label).toBe('December 2026');
        expect(grid.weekdayLabels).toHaveLength(7);
        expect(grid.weeks.every((week) => week.length === 7)).toBe(true);
        expect(grid.weeks[0]?.[0]).toMatchObject({ key: '2026-11-30', inMonth: false });
        expect(grid.weeks[0]?.[1]).toMatchObject({ key: '2026-12-01', day: 1, inMonth: true });
        const cells = grid.weeks.flat();
        expect(cells.filter((cell) => cell.inMonth)).toHaveLength(31);
        expect(cells.filter((cell) => cell.isToday).map((cell) => cell.key)).toEqual(['2026-12-10']);
    });

    it('places items on their day and flags a capture day as a streak day', () => {
        const nov30 = item({ id: 'a', updatedAt: at(2026, 10, 30) });
        const dec1 = item({ id: 'b', status: 'ready', updatedAt: at(2026, 11, 1) });
        const dec2 = item({ id: 'c', updatedAt: at(2026, 11, 2) });
        const grid = monthGrid(2026, 11, [nov30, dec1, dec2], at(2026, 11, 2));
        const cells = new Map(grid.weeks.flat().map((cell) => [cell.key, cell]));
        expect(cells.get('2026-11-30')?.items.map((row) => row.id)).toEqual(['a']);
        expect(cells.get('2026-12-01')?.items.map((row) => row.id)).toEqual(['b']);
        expect(cells.get('2026-12-01')?.streak).toBe(true);
        expect(cells.get('2026-12-02')?.streak).toBe(true);
        // A day with no capture is not a streak day, even inside the month.
        expect(cells.get('2026-12-03')?.streak).toBe(false);
        expect(cells.get('2026-12-03')?.items).toEqual([]);
    });

    it('pads February 2026 into whole Monday-first weeks without a spare week', () => {
        // Feb 2026 starts on a Sunday, so Monday-first needs six leading January days and one
        // trailing March day: 6 + 28 + 1 = 35 cells, exactly five weeks.
        const grid = monthGrid(2026, 1, [], at(2026, 1, 15));
        expect(grid.weeks).toHaveLength(5);
        expect(grid.weeks[0]?.[0]?.key).toBe('2026-01-26');
        expect(grid.weeks[4]?.[5]?.key).toBe('2026-02-28');
        expect(grid.weeks[4]?.[6]).toMatchObject({ key: '2026-03-01', inMonth: false });
    });

    it('buckets views and likes per day, zero-filling the window and ending today', () => {
        const buckets = dailyViewBuckets(
            [
                { itemId: 'a', platform: 'xhs', day: '2026-12-09', views: 10, likes: 1 },
                { itemId: 'b', platform: 'medium', day: '2026-12-09', views: 5, likes: 2 },
                { itemId: 'a', platform: 'xhs', day: '2026-12-10', views: 7, likes: 0 },
                { itemId: 'a', platform: 'xhs', day: '2026-11-01', views: 99, likes: 9 },
            ],
            3,
            at(2026, 11, 10),
        );
        expect(buckets).toEqual([
            { day: '2026-12-08', views: 0, likes: 0 },
            { day: '2026-12-09', views: 15, likes: 3 },
            { day: '2026-12-10', views: 7, likes: 0 },
        ]);
    });

    it('ranks platform shares by views with fractions of the total', () => {
        expect(platformShares([])).toEqual([]);
        const shares = platformShares([
            { itemId: 'a', platform: 'xhs', day: '2026-12-09', views: 75, likes: 0 },
            { itemId: 'b', platform: 'medium', day: '2026-12-09', views: 25, likes: 0 },
        ]);
        expect(shares).toEqual([
            { platform: 'xhs', views: 75, share: 0.75 },
            { platform: 'medium', views: 25, share: 0.25 },
        ]);
        expect(platformShares([{ itemId: 'a', platform: 'xhs', day: '2026-12-09', views: 0, likes: 0 }])).toEqual([
            { platform: 'xhs', views: 0, share: 0 },
        ]);
    });

    it('ranks top pieces by total views, dropping metrics for a missing item', () => {
        const items = [item({ id: 'a', title: 'Alpha' }), item({ id: 'b', title: 'Beta' })];
        const ranked = topPieces(
            [
                { itemId: 'a', platform: 'xhs', day: '2026-12-09', views: 10, likes: 1 },
                { itemId: 'b', platform: 'xhs', day: '2026-12-09', views: 30, likes: 2 },
                { itemId: 'a', platform: 'medium', day: '2026-12-10', views: 25, likes: 0 },
                { itemId: 'gone', platform: 'xhs', day: '2026-12-10', views: 999, likes: 0 },
            ],
            items,
            1,
        );
        expect(ranked).toHaveLength(1);
        expect(ranked[0]?.item.id).toBe('a');
        expect(ranked[0]?.views).toBe(35);
        expect(topPieces([], items)).toEqual([]);
    });

    it('splits the rail by publish slot: slotted soonest-first, everything else newest-first', () => {
        // G868 R3: the rail follows `scheduled_at`, not the stage — a `ready` item with no slot is
        // still unscheduled, and a slotted one leads the queue.
        const rail = scheduleRail([
            item({ id: 'ready-old', status: 'ready', scheduledAt: new Date('2026-12-05T09:00:00Z').toISOString() }),
            item({ id: 'ready-new', status: 'ready', scheduledAt: new Date('2026-12-21T09:00:00Z').toISOString() }),
            item({ id: 'ready-unscheduled', status: 'ready', updatedAt: 700 }),
            item({ id: 'idea-new', status: 'idea', updatedAt: 800 }),
            item({ id: 'draft', status: 'drafting', updatedAt: 100 }),
            item({ id: 'review', status: 'review', updatedAt: 500 }),
            item({ id: 'live', status: 'published', updatedAt: 950 }),
        ]);
        expect(rail.upNext.map((row) => row.id)).toEqual(['ready-old', 'ready-new']);
        expect(rail.unscheduled.map((row) => row.id)).toEqual(['idea-new', 'ready-unscheduled', 'review', 'draft']);
    });
});

function run(overrides: Partial<DeskWorkflowRunSummary> & { itemId: string }): DeskWorkflowRunSummary {
    return { kind: 'article', status: 'done', ...overrides };
}

describe('desk hash routing, v3 tabs (0556 R1, G88/0565 R1)', () => {
    it('names the tabs and the four ops sub-tabs in contract order', () => {
        expect(DESK_TABS.map((id) => DESK_TAB_LABELS[id])).toEqual([
            'Hub & Pipeline',
            'Editorial Studio',
            'A/V Production',
            'Publish Center',
            'Schedule & Ops',
            'Run Inspector',
            'Daily AI News · interim',
            'IT Content · interim',
        ]);
        expect(DESK_OPS_SUBTABS.map((id) => OPS_SUBTAB_LABELS[id])).toEqual([
            'Schedule',
            'Insights',
            'Collectors',
            'Brand & Styles',
        ]);
    });

    it('defaults to the hub for an empty or unknown tab while keeping the item', () => {
        expect(parseHash('')).toEqual({ tab: 'hub' });
        expect(parseHash('#tab=nope&item=x7')).toEqual({ tab: 'hub', itemId: 'x7' });
        expect(parseHash('#tab=publish')).toEqual({ tab: 'publish' });
    });

    it('maps each v2 tab onto its v3 home instead of dropping the deep link', () => {
        // Q&A: ideas|content → hub; schedule|insights|styles → the matching Schedule & Ops sub-tab.
        expect(parseHash('#tab=ideas')).toEqual({ tab: 'hub' });
        expect(parseHash('#tab=content&item=i1&type=image')).toEqual({ tab: 'hub', itemId: 'i1', type: 'image' });
        expect(parseHash('#tab=schedule')).toEqual({ tab: 'ops', ops: 'schedule' });
        expect(parseHash('#tab=insights')).toEqual({ tab: 'ops', ops: 'insights' });
        expect(parseHash('#tab=styles')).toEqual({ tab: 'ops', ops: 'brand' });
        // An explicit sub-tab still wins over the legacy default.
        expect(parseHash('#tab=styles&ops=collectors')).toEqual({ tab: 'ops', ops: 'collectors' });
    });

    it('strips unknown, empty and off-tab params instead of echoing them into the location', () => {
        expect(parseHash('#tab=ops&item=&type=&run=&ops=')).toEqual({ tab: 'ops' });
        expect(parseHash('#tab=ops&ops=nope')).toEqual({ tab: 'ops' });
        // `all` is the filter default and is not one of the six formats, so it never lands in `type`.
        expect(parseHash('#tab=hub&type=all&run=x')).toEqual({ tab: 'hub', runId: 'x' });
        expect(parseHash('#tab=hub&ops=schedule')).toEqual({ tab: 'hub' });
    });

    it('round-trips every field in a fixed order and omits the absent ones', () => {
        const full = { tab: 'ops', itemId: 'i9', type: 'song', runId: 'run_1', ops: 'brand' } as const;
        expect(formatDeskHash(full)).toBe('#tab=ops&item=i9&type=song&run=run_1&ops=brand');
        expect(parseHash(formatDeskHash(full))).toEqual(full);
        expect(formatDeskHash({ tab: 'inspector', runId: 'run_2' })).toBe('#tab=inspector&run=run_2');
        expect(formatDeskHash({ tab: 'av', itemId: '' })).toBe('#tab=av');
        // A re-encoded legacy link stays put: the second read sees the v3 shape, not the v2 one.
        const visited = parseHash('#tab=styles&item=i3');
        expect(parseHash(formatDeskHash(visited))).toEqual({ tab: 'ops', itemId: 'i3', ops: 'brand' });
    });

    it('sends article and image to Editorial Studio and every timed format to A/V Production', () => {
        expect(DESK_OUTPUT_TYPES.map(studioTabForOutputType)).toEqual([
            'editorial',
            'editorial',
            'av',
            'av',
            'av',
            'av',
        ]);
    });
});

describe('Needs Attention strip (0556 R2)', () => {
    const items = [
        item({ id: 'a', title: 'Video take', status: 'idea' }),
        item({ id: 'b', title: 'Ready article', status: 'ready' }),
        item({ id: 'c', title: 'Frozen special' }),
        item({ id: 'd', title: 'Failed publish', status: 'idea' }),
        item({ id: 'e', title: 'Broken freeze', status: 'idea' }),
    ];

    it('counts failed runs, paused gates and frozen bundles, each with its deep link', () => {
        const summary = buildNeedsAttention(items, [
            run({ itemId: 'a', kind: 'video', status: 'failed', runId: 'run_a' }),
            run({ itemId: 'd', kind: 'publish', status: 'failed', runId: null }),
            run({ itemId: 'a', kind: 'song', status: 'paused', runId: 'run_gate' }),
            run({ itemId: 'b', kind: 'podcast', status: 'waiting' }),
            run({ itemId: 'c', kind: 'freeze', status: 'done' }),
            run({ itemId: 'a', kind: 'article', status: 'done' }),
            // A failed freeze is no bundle (it counts as a failed run instead), and a gate on an item the
            // payload no longer has would be a dead link.
            run({ itemId: 'e', kind: 'freeze', status: 'failed', runId: 'run_e' }),
            run({ itemId: 'gone', kind: 'video', status: 'paused' }),
        ]);
        // A failed run without a run id still reaches the inspector tab.
        expect(summary.failedRuns).toEqual({
            count: 3,
            reported: false,
            href: '#tab=inspector&run=run_a',
            entries: [
                { label: 'Video take', href: '#tab=inspector&run=run_a' },
                { label: 'Failed publish', href: '#tab=inspector' },
                { label: 'Broken freeze', href: '#tab=inspector&run=run_e' },
            ],
        });
        expect(summary.pausedGates).toEqual({
            count: 2,
            reported: false,
            href: '#tab=av&item=a',
            entries: [
                { label: 'Video take', href: '#tab=av&item=a' },
                { label: 'Ready article', href: '#tab=av&item=b' },
            ],
        });
        // `c` is in the queue through its bundle alone: a freeze is what makes it publishable.
        expect(summary.frozenReady).toEqual({
            count: 2,
            reported: true,
            href: '#tab=publish&item=b',
            entries: [
                { label: 'Ready article', href: '#tab=publish&item=b' },
                { label: 'Frozen special', href: '#tab=publish&item=c' },
            ],
        });
    });

    it('no longer counts a published bundle as frozen and ready, whether by status or by publish stamp', () => {
        const published = item({ id: 'p', title: 'Published special', status: 'published' });
        const stamped = item({
            id: 'q',
            title: 'Stamped special',
            status: 'ready',
            publishedAt: '2026-12-17T08:00:00.000Z',
        });
        const summary = buildNeedsAttention(
            [...items, published, stamped],
            [
                run({ itemId: 'p', kind: 'freeze', status: 'done' }),
                run({ itemId: 'q', kind: 'freeze', status: 'done' }),
                run({ itemId: 'c', kind: 'freeze', status: 'done' }),
            ],
        );
        expect(summary.frozenReady.entries.map((entry) => entry.label)).toEqual(['Ready article', 'Frozen special']);
    });

    it('labels a failed run by its run id when the item is not in the payload', () => {
        const summary = buildNeedsAttention(items, [run({ itemId: 'gone', status: 'failed', runId: 'run_gone' })]);
        expect(summary.failedRuns.entries).toEqual([{ label: 'run_gone', href: '#tab=inspector&run=run_gone' }]);
    });

    it('falls back to the tab itself when there are no runs', () => {
        const summary = buildNeedsAttention(items);
        expect(summary.failedRuns).toEqual({ count: 0, reported: false, href: '#tab=inspector', entries: [] });
        expect(summary.pausedGates).toEqual({ count: 0, reported: false, href: '#tab=av', entries: [] });
        // Without runs only an item already staged `ready` is known to be publishable; a bundle alone
        // cannot be seen.
        expect(summary.frozenReady).toEqual({
            count: 1,
            reported: true,
            href: '#tab=publish&item=b',
            entries: [{ label: 'Ready article', href: '#tab=publish&item=b' }],
        });
    });

    it('marks the two cards nothing records as not reported, so their zero never reads as all clear', () => {
        // Only `queued` and `done` are ever written on a production row (0556 F1): the flag is the
        // card's, not the data's, and a count that does arrive is still reported.
        const empty = buildNeedsAttention(items);
        expect([empty.failedRuns.reported, empty.pausedGates.reported, empty.frozenReady.reported]).toEqual([
            false,
            false,
            true,
        ]);
        const counted = buildNeedsAttention(items, [run({ itemId: 'a', status: 'failed', runId: 'run_a' })]);
        expect(counted.failedRuns.count).toBe(1);
    });

    it('reports an empty strip for empty inputs', () => {
        expect(buildNeedsAttention([], [])).toEqual({
            failedRuns: { count: 0, reported: false, href: '#tab=inspector', entries: [] },
            pausedGates: { count: 0, reported: false, href: '#tab=av', entries: [] },
            frozenReady: { count: 0, reported: true, href: '#tab=publish', entries: [] },
        });
    });

    it('flattens an item detail into run rows once, without reading the duplicated run projection', () => {
        // The server derives `workflowRuns` from the same production rows, so reading both would
        // count one failure twice.
        expect(
            runsOfItem('a', {
                productions: undefined,
                workflowRuns: [{ runId: 'run_x', kind: 'plan', status: 'failed' }],
            }),
        ).toEqual([]);
        expect(
            runsOfItem('a', {
                productions: [
                    { kind: 'plan', status: 'failed', shotsJson: null, outputJson: null, workflowRunId: 'run_x' },
                    { kind: 'freeze', status: 'done', shotsJson: null, outputJson: '{}', workflowRunId: null },
                ],
                workflowRuns: [{ runId: 'run_x', kind: 'plan', status: 'failed' }],
            }),
        ).toEqual([
            { itemId: 'a', kind: 'plan', status: 'failed', runId: 'run_x' },
            { itemId: 'a', kind: 'freeze', status: 'done' },
        ]);
    });

    it('reads the quality verdict off the newest quality production only', () => {
        const quality = (outcome: string): DeskProductionRow => ({
            kind: 'quality',
            status: 'done',
            shotsJson: null,
            outputJson: JSON.stringify({ status: outcome, verdicts: [] }),
        });
        expect(qualityOf([])).toBe('not judged');
        expect(qualityOf([{ kind: 'article', status: 'done', shotsJson: null, outputJson: '{}' }])).toBe('not judged');
        // Newest first: a re-run still in flight outranks the verdict it is about to replace.
        expect(qualityOf([{ ...quality('pass'), status: 'pending' }, quality('exclude')])).toBe('running');
        expect(qualityOf([quality('exclude'), quality('pass')])).toBe('exclude');
        expect(qualityOf([{ ...quality('pass'), outputJson: '{not json' }])).toBe('not judged');
    });

    it('counts two failures that lead to the same place as one thing to review', () => {
        // A failed freeze and a failed sync production of one item both link to the bare tab: listing
        // the same link twice would double the count.
        expect(
            buildNeedsAttention(
                [item({ id: 'a', title: 'Draft' })],
                [
                    run({ itemId: 'a', kind: 'freeze', status: 'failed' }),
                    run({ itemId: 'a', kind: 'plan', status: 'failed' }),
                ],
            ).failedRuns,
        ).toEqual({
            count: 1,
            reported: false,
            href: '#tab=inspector',
            entries: [{ label: 'Draft', href: '#tab=inspector' }],
        });
    });
});

describe('archived items and cumulative metrics (0511 R4)', () => {
    const base = {
        slug: 'x',
        body: '',
        stage: null,
        tagsJson: '[]',
        coverJson: null,
        updatedAt: 1000,
    };
    const items: DeskViewItem[] = [
        { ...base, id: 'a', title: 'active idea', status: 'idea', createdAt: 1000 },
        { ...base, id: 'b', title: 'archived', status: 'archived', createdAt: 2000 },
        { ...base, id: 'c', title: 'archived stage', status: 'idea', stage: 'archived', createdAt: 3000 },
    ];

    it('keeps archived items off the active board instead of collapsing them into idea', () => {
        expect(isArchived(items[1] as DeskViewItem)).toBe(true);
        expect(isArchived(items[2] as DeskViewItem)).toBe(true);
        const groups = groupByStage(items);
        expect(groups.idea.map((item) => item.id)).toEqual(['a']);
        expect(Object.values(groups).flat()).toHaveLength(1);
    });

    it('counts captures from createdAt, not from the last edit', () => {
        const now = new Date('2026-12-08T12:00:00').getTime();
        const edited: DeskViewItem[] = [
            {
                ...base,
                id: 'old',
                title: 'old',
                status: 'idea',
                createdAt: new Date('2026-12-07T09:00:00').getTime(),
                updatedAt: now,
            },
        ];
        expect(ideaStreak(edited, now).days).toEqual(['2026-12-07']);
    });

    it('sums additive rows but takes only the newest snapshot of a cumulative row', () => {
        const metrics = [
            { itemId: 'a', platform: 'xhs', day: '2026-12-01', views: 10, likes: 1, source: 'import' },
            { itemId: 'a', platform: 'xhs', day: '2026-12-02', views: 25, likes: 2, source: 'import' },
            { itemId: 'b', platform: 'xhs', day: '2026-12-02', views: 5, likes: 0, source: 'import' },
            { itemId: 'a', platform: 'xhs', day: '2026-12-02', views: 3, likes: 0, source: 'manual' },
        ];
        expect(effectiveMetrics(metrics)).toHaveLength(3);

        const series = metricSeries(metrics);
        expect(series[0]?.points).toEqual([{ day: '2026-12-02', views: 33 }]);
        expect(series[0]?.total).toBe(33);
        expect(platformShares(metrics)[0]?.views).toBe(33);
        expect(dailyViewBuckets(metrics, 2, new Date('2026-12-02T12:00:00').getTime()).at(-1)?.views).toBe(33);
    });
});

describe('capture routing and references (0514 R1/R3)', () => {
    it('routes a trimmed http(s) URL to the harvester and everything else to item.create', () => {
        expect(captureRoute('  https://example.com/a  ')).toBe('url');
        expect(captureRoute('HTTP://EXAMPLE.COM')).toBe('url');
        expect(captureRoute('ftp://example.com')).toBe('idea');
        expect(captureRoute('An idea about URLs')).toBe('idea');
    });

    it('parses refs tolerantly and appends an inbox row exactly once', () => {
        expect(parseRefs(null)).toEqual([]);
        expect(parseRefs('not json')).toEqual([]);
        expect(parseRefs('[{"kind":"bogus"},{"kind":"url","url":"https://a"}]')).toEqual([
            { kind: 'url', url: 'https://a' },
        ]);
        const inbox = { id: 'c1', canonicalUrl: 'https://example.com/a', title: 'A' };
        const once = appendDeskRef([], inbox);
        expect(once).toEqual([{ kind: 'collect', itemId: 'c1', url: 'https://example.com/a', title: 'A' }]);
        expect(hasRef(once, { kind: 'collect', itemId: 'c1' })).toBe(true);
        expect(appendDeskRef(once, inbox)).toHaveLength(1);
        // A URL-only row with no canonicalUrl still dedupes by collect id.
        const bare = appendDeskRef(once, { id: 'c2', canonicalUrl: null, title: 'B' });
        expect(bare).toHaveLength(2);
        expect(appendDeskRef(bare, { id: 'c2', canonicalUrl: null, title: 'B' })).toHaveLength(2);
    });
});

/**
 * G868 R1/R2/R3 — the 2.0 shell filter state, the Kanban's filters/badges, and the calendar's
 * scheduled_at / published_at keying. Failure list first:
 * 1. the output-type filter is not part of the hash, so a reload or a Back press loses it;
 * 2. `errorHintFor` returns a generic string for every failure, so an offline board, a locked action
 *    plane and a validation refusal read identically;
 * 3. the Kanban ignores the sort key inside a column, or offers tags no item carries;
 * 4. a scheduled item renders on its last-edit day instead of its `scheduled_at` day;
 * 5. the rail calls every `ready` item "up next" even when none has a slot, or hides a published one.
 */

const atTime = (year: number, month: number, day: number, hour = 12): number =>
    new Date(year, month, day, hour).getTime();

function tagged(id: string, overrides: Partial<DeskViewItem> = {}): DeskViewItem {
    return item({ id, ...overrides });
}

describe('output-type filter and hash persistence (G868 R1)', () => {
    it('offers all six formats plus all, and keeps the filtered pipeline at five stages (0556 R3)', () => {
        expect(Object.keys(OUTPUT_FILTER_LABELS)).toEqual(['all', ...DESK_OUTPUT_TYPES]);
        expect(DESK_OUTPUT_TYPES.map((type) => OUTPUT_FILTER_LABELS[type])).toEqual([
            'Article',
            'Image',
            'Storyboard',
            'Song',
            'Podcast',
            'Video',
        ]);
        const audio = { tagsJson: '["audio"]' };
        const rows = [
            tagged('a', { ...audio, title: 'Night take', status: 'idea', outputType: 'song', updatedAt: 3 }),
            tagged('b', { ...audio, title: 'Alpha cut', status: 'drafting', outputType: 'video', updatedAt: 2 }),
            tagged('c', {
                title: 'Calm loop',
                status: 'review',
                outputType: 'song',
                updatedAt: 1,
                tagsJson: '["audio","lofi"]',
            }),
        ];
        // Table mode: one call applies the tag filter, then sorts by the chosen key.
        const table = contentFilters(rows, { search: '', outputType: 'all', tags: ['audio'], sortKey: 'title' });
        expect(table.map((row) => row.id)).toEqual(['b', 'c', 'a']);
        // Board mode: the same filtered rows land in all five columns, newest first inside each.
        const groups = groupByStage(table);
        expect(Object.keys(groups)).toEqual([...DESK_STAGES]);
        expect(groups.idea.map((row) => row.id)).toEqual(['a']);
        expect(groups.drafting.map((row) => row.id)).toEqual(['b']);
        expect(groups.review.map((row) => row.id)).toEqual(['c']);
        // The format pill narrows both modes to the one format.
        const songs = contentFilters(rows, { search: '', outputType: 'song', tags: [], sortKey: 'updated' });
        expect(songs.map((row) => row.id)).toEqual(['a', 'c']);
    });

    it('filters items by output type, treating "all" as no filter', () => {
        const rows = [
            tagged('a', { outputType: 'article' }),
            tagged('b', { outputType: 'image' }),
            tagged('c'),
            tagged('d', { outputType: 'song' }),
        ];
        const all: DeskOutputFilter = 'all';
        expect(filterByOutputType(rows, all).map((row) => row.id)).toEqual(['a', 'b', 'c', 'd']);
        expect(filterByOutputType(rows, 'image').map((row) => row.id)).toEqual(['b']);
        // An item with no recorded type is article (the store default), so it matches that filter.
        expect(filterByOutputType(rows, 'article').map((row) => row.id)).toEqual(['a', 'c']);
    });
});

describe('contextual error hints (G868 R1)', () => {
    it('names the offline, locked and validation cases instead of one generic sentence', () => {
        expect(errorHintFor({ code: 'desk.action.disabled' })).toContain('board.actions.enabled');
        expect(errorHintFor('fetch failed: load failed')).toContain('offline');
        expect(errorHintFor({ code: 'desk.body.invalid' })).toContain('rejected');
        expect(errorHintFor({ code: 'desk.item.unknown' })?.toLowerCase()).toContain('reload');
        expect(errorHintFor({ code: 'desk.runner.unavailable' })).toContain('runner');
        expect(errorHintFor(null)).toBeNull();
        // An unknown code still gets a usable sentence rather than an empty string.
        expect(errorHintFor({ code: 'desk.something.new', message: 'boom' })).toContain('boom');
    });

    it('receives the refusal code from the workbench, so a lock or a rejected payload gets its own hint', async () => {
        // The shell is kit JSX that `bun test` cannot load; assert its wiring. Passing only the
        // message drops `code`, and every refusal collapses into the generic "The action failed" line.
        const { readFileSync } = await import('node:fs');
        const { join } = await import('node:path');
        const shell = readFileSync(join(import.meta.dir, '../../src/desk/index.tsx'), 'utf8');
        expect(shell).toContain('setError({ code: result.code, message: result.message');
        expect(shell).toContain('hint={errorHintFor(error)');
        expect(shell).not.toContain('errorHintFor({ message: error })');
        // The calendar and its rails honour search + format filter like the Kanban does.
        expect(shell).toMatch(/<SchedulePanel\s+items=\{visible\}/);
    });
});

describe('drag sources (G868 R2/R3)', () => {
    it('give every drag a dataTransfer payload, without which Firefox never starts the drag', async () => {
        const { readFileSync } = await import('node:fs');
        const { join } = await import('node:path');
        for (const file of ['content-panel.tsx', 'schedule-panel.tsx']) {
            const source = readFileSync(join(import.meta.dir, '../../src/desk', file), 'utf8');
            const starts = source.match(/onDragStart=/g)?.length ?? 0;
            expect(starts).toBeGreaterThan(0);
            expect(source.match(/event\.dataTransfer\.setData\(/g)?.length ?? 0).toBe(starts);
        }
    });
});

describe('Kanban filters and badges (G868 R2)', () => {
    it('lists the tags items actually carry, deduped and sorted', () => {
        const rows = [
            tagged('a', { tagsJson: '["launch","ai"]' }),
            tagged('b', { tagsJson: '["ai","ops"]' }),
            tagged('c', { tagsJson: 'not json' }),
            tagged('d'),
        ];
        expect(availableTags(rows)).toEqual(['ai', 'launch', 'ops']);
    });

    it('composes search, format and tag filters in one call, then sorts', () => {
        const rows = [
            tagged('a', { title: 'Alpha launch', body: 'ai', tagsJson: '["launch"]', outputType: 'article' }),
            tagged('b', { title: 'Beta note', tagsJson: '["launch","ai"]', outputType: 'image', updatedAt: 2 }),
            tagged('c', { title: 'Gamma', tagsJson: '["ai"]', outputType: 'image', updatedAt: 9 }),
        ];
        const byFormat = contentFilters(rows, { search: '', outputType: 'image', tags: [], sortKey: 'updated' });
        expect(byFormat.map((row) => row.id)).toEqual(['c', 'b']);
        const byTag = contentFilters(rows, { search: '', outputType: 'all', tags: ['launch'], sortKey: 'title' });
        expect(byTag.map((row) => row.id)).toEqual(['a', 'b']);
        const both = contentFilters(rows, { search: 'beta', outputType: 'all', tags: ['ai'], sortKey: 'title' });
        expect(both.map((row) => row.id)).toEqual(['b']);
        // Two tags are an AND: an item must carry every selected tag.
        expect(
            contentFilters(rows, { search: '', outputType: 'all', tags: ['launch', 'ai'], sortKey: 'title' }).map(
                (row) => row.id,
            ),
        ).toEqual(['b']);
    });

    it('filters by tag list without any search text', () => {
        const rows = [tagged('a', { tagsJson: '["x"]' }), tagged('b', { tagsJson: '["y"]' })];
        expect(filterByTags(rows, []).map((row) => row.id)).toEqual(['a', 'b']);
        expect(filterByTags(rows, ['y']).map((row) => row.id)).toEqual(['b']);
    });
});

describe('schedule keyed on scheduled_at / published_at (G868 R3)', () => {
    it('prefers scheduledAt, then publishedAt, then updatedAt', () => {
        const scheduled = tagged('s', {
            scheduledAt: new Date('2026-12-20T09:00:00Z').toISOString(),
            updatedAt: atTime(2026, 11, 2),
        });
        const published = tagged('p', {
            publishedAt: new Date('2026-12-18T09:00:00Z').toISOString(),
            updatedAt: atTime(2026, 11, 3),
        });
        const plain = tagged('u', { updatedAt: atTime(2026, 11, 4) });
        expect(new Date(scheduleDayOf(scheduled)).getUTCDate()).toBe(20);
        expect(new Date(scheduleDayOf(published)).getUTCDate()).toBe(18);
        expect(scheduleDayOf(plain)).toBe(atTime(2026, 11, 4));
    });

    it('renders a scheduled pill on its scheduled day, not its edit day', () => {
        const grid = monthGrid(
            2026,
            11,
            [
                tagged('moved', {
                    scheduledAt: new Date(2026, 11, 22, 9).toISOString(),
                    updatedAt: atTime(2026, 11, 2),
                }),
            ],
            atTime(2026, 11, 10),
        );
        const cells = new Map(grid.weeks.flat().map((cell) => [cell.key, cell]));
        expect(cells.get('2026-12-22')?.items.map((row) => row.id)).toEqual(['moved']);
        expect(cells.get('2026-12-02')?.items).toEqual([]);
    });

    it('keeps the rail to slotted items and never lists a published one', () => {
        const rail = railOf([
            tagged('soon', {
                status: 'ready',
                scheduledAt: new Date('2026-12-12T09:00:00Z').toISOString(),
                updatedAt: 300,
            }),
            tagged('later', {
                status: 'ready',
                scheduledAt: new Date('2026-12-24T09:00:00Z').toISOString(),
                updatedAt: 900,
            }),
            tagged('ready-no-slot', { status: 'ready', updatedAt: 950 }),
            tagged('idea', { status: 'idea', updatedAt: 800 }),
            tagged('live', {
                status: 'published',
                scheduledAt: new Date('2026-12-01T09:00:00Z').toISOString(),
                publishedAt: new Date('2026-12-01T10:00:00Z').toISOString(),
                updatedAt: 990,
            }),
        ]);
        expect(rail.upNext.map((row) => row.id)).toEqual(['soon', 'later']);
        expect(rail.unscheduled.map((row) => row.id)).toEqual(['ready-no-slot', 'idea']);
    });

    it('builds a schedule patch that sets and clears the slot', () => {
        expect(schedulePatch('2026-12-20')).toEqual({ scheduledAt: new Date(2026, 11, 20, 12).toISOString() });
        expect(schedulePatch(null)).toEqual({ scheduledAt: null });
        // A malformed key is refused rather than written as an invalid instant.
        expect(() => schedulePatch('20-12-2026')).toThrow(/YYYY-MM-DD/);
    });
});

import type { DeskChannelRow } from '../../src/desk/client';
/**
 * G868 R4 — the Insights controls' pure side. Failure list first:
 * 1. a preset writes a window the chart does not use, or the KPI labels keep saying `7d`;
 * 2. a manual-metric form posts something the ops schema rejects (bad day, negative counter, empty
 *    platform) instead of naming the bad field;
 * 3. the CSV body is forwarded unbounded, so the server's 200 KB cap is discovered as a refusal;
 * 4. the Channels & Bots cards claim a channel is ready when its row says otherwise.
 */
import {
    channelCards,
    csvImportBody,
    MANUAL_METRIC_LIMIT,
    manualMetricPayload,
    TIME_RANGE_PRESETS,
    timeRangeLabel,
} from '../../src/desk/view';

describe('insights time-range presets (G868 R4)', () => {
    it('offers 7/30/90 and labels the window the chart actually renders', () => {
        expect(TIME_RANGE_PRESETS).toEqual([7, 30, 90]);
        expect(TIME_RANGE_PRESETS.map(timeRangeLabel)).toEqual(['7d', '30d', '90d']);
        // The label tracks whatever window the panel passes, including a non-preset value.
        expect(timeRangeLabel(14)).toBe('14d');
        const buckets = dailyViewBuckets([{ itemId: 'a', platform: 'xhs', day: '2026-12-01', views: 5, likes: 1 }], 30);
        expect(buckets).toHaveLength(30);
        expect(buckets[buckets.length - 1]?.day).toBe(new Date().toISOString().slice(0, 10));
    });
    it('scopes the platform KPI and top pieces to the same window as the chart', async () => {
        const now = new Date('2026-12-08T12:00:00').getTime();
        const metrics = [
            { itemId: 'old', platform: 'juejin', day: '2026-11-01', views: 900, likes: 9, source: 'manual' },
            { itemId: 'new', platform: 'xhs', day: '2026-12-05', views: 40, likes: 2, source: 'manual' },
            // A cumulative row folds to its newest snapshot BEFORE windowing, exactly as the chart does.
            { itemId: 'c', platform: 'x', day: '2026-11-20', views: 10, likes: 0, source: 'import' },
            { itemId: 'c', platform: 'x', day: '2026-12-07', views: 30, likes: 0, source: 'import' },
        ];
        const week = metricsInWindow(metrics, 7, now);
        expect(platformShares(week).map((share) => share.platform)).toEqual(['xhs', 'x']);
        expect(week.reduce((sum, metric) => sum + metric.views, 0)).toBe(
            dailyViewBuckets(metrics, 7, now).reduce((sum, bucket) => sum + bucket.views, 0),
        );
        expect(platformShares(metricsInWindow(metrics, 90, now)).map((share) => share.platform)).toContain('juejin');
        const { readFileSync } = await import('node:fs');
        const { join } = await import('node:path');
        const panel = readFileSync(join(import.meta.dir, '../../src/desk/insights-panel.tsx'), 'utf8');
        expect(panel).toContain('platformShares(windowed)');
        expect(panel).toContain('topPieces(windowed,');
    });
});

describe('manual metrics and CSV import bodies (G868 R4)', () => {
    it('builds a metric.upsert op from a valid form', () => {
        expect(
            manualMetricPayload({
                platform: 'xhs',
                day: '2026-12-05',
                views: '120',
                likes: '4',
                comments: '',
                shares: '1',
            }),
        ).toEqual({
            ok: true,
            payload: {
                op: 'metric.upsert',
                platform: 'xhs',
                day: '2026-12-05',
                views: 120,
                likes: 4,
                comments: 0,
                shares: 1,
            },
        });
    });

    it('names the offending field instead of posting a value the server would reject', () => {
        expect(
            manualMetricPayload({ platform: '', day: '2026-12-05', views: '1', likes: '0', comments: '', shares: '' }),
        ).toEqual({ ok: false, error: 'platform is required' });
        expect(
            manualMetricPayload({
                platform: 'xhs',
                day: '05-12-2026',
                views: '1',
                likes: '0',
                comments: '',
                shares: '',
            }),
        ).toEqual({ ok: false, error: 'day must be YYYY-MM-DD' });
        expect(
            manualMetricPayload({
                platform: 'xhs',
                day: '2026-12-05',
                views: '-2',
                likes: '0',
                comments: '',
                shares: '',
            }),
        ).toEqual({ ok: false, error: 'views must be a non-negative integer' });
        expect(
            manualMetricPayload({
                platform: 'xhs',
                day: '2026-12-05',
                views: '9999999999',
                likes: '0',
                comments: '',
                shares: '',
            }),
        ).toEqual({ ok: false, error: `views must be 0…${MANUAL_METRIC_LIMIT}` });
    });

    it('refuses an empty or oversized CSV body before the request leaves the browser', () => {
        expect(csvImportBody('   ')).toEqual({ ok: false, error: 'paste a CSV export first' });
        // Surrounding whitespace is dropped (a pasted export usually ends in a newline); the rows
        // themselves travel verbatim.
        expect(csvImportBody('  platform,day\nxhs,2026-12-05\n')).toEqual({
            ok: true,
            payload: { csv: 'platform,day\nxhs,2026-12-05' },
        });
        const huge = 'x'.repeat(200_001);
        expect(csvImportBody(huge)).toEqual({ ok: false, error: 'CSV is larger than the 200000 character limit' });
    });
});

describe('channels and bots cards (G868 R4)', () => {
    it('maps readiness rows to card labels without upgrading an unready channel', () => {
        const rows: DeskChannelRow[] = [
            {
                platform: 'xhs',
                plugin: 'xhs-pub',
                defaultProfile: 'note',
                profiles: ['note'],
                bot: { name: 'xhs', exists: true, loggedIn: true, checkedAt: '2026-12-07T00:00:00Z' },
                readiness: { status: 'ready' },
            },
            {
                platform: 'wechatmp',
                plugin: 'wechatmp-pub',
                defaultProfile: 'article',
                profiles: ['article'],
                bot: { name: 'wechatmp', exists: false, loggedIn: null, checkedAt: '2026-12-07T00:00:00Z' },
                readiness: { status: 'needs-login', reason: 'no cached bot profile' },
            },
        ];
        expect(channelCards(rows)).toEqual([
            { platform: 'xhs', plugin: 'xhs-pub', status: 'ready', bot: 'xhs', label: 'xhs · ready' },
            {
                platform: 'wechatmp',
                plugin: 'wechatmp-pub',
                status: 'needs-login',
                bot: 'wechatmp',
                label: 'wechatmp · needs-login · no cached bot profile',
            },
        ]);
        expect(channelCards([])).toEqual([]);
        // A channel with no bound bot reports `—` rather than an empty cell.
        expect(
            channelCards([
                {
                    platform: 'medium',
                    plugin: 'medium-pub',
                    defaultProfile: 'article',
                    profiles: ['article'],
                    bot: null,
                    readiness: { status: 'unavailable', reason: 'token expired' },
                },
            ])[0],
        ).toMatchObject({ bot: '—', label: 'medium · unavailable · token expired' });
    });
});

/**
 * G868 R6 — the format-adaptive Studio's routing and its two pure media helpers. Failure list:
 * 1. a `song`/`podcast`/`video` item opens the article editor (no player, no run status);
 * 2. a storyboard keeps the 6-tile cap, hiding shots 7+;
 * 3. the player points at a file the production never recorded;
 * 4. the Markdown preview renders raw HTML from the article body (XSS) instead of escaping it.
 */
import {
    markdownBlocks,
    mediaFileOf,
    mediaKindOf,
    STUDIO_FORMATS,
    studioFormatOf,
    shotTiles as tilesOf,
} from '../../src/desk/view';

describe('studio format routing (G868 R6)', () => {
    it('routes each output_type to its body and keeps the labels closed', () => {
        expect(STUDIO_FORMATS).toEqual(['article', 'image', 'storyboard', 'media']);
        expect(studioFormatOf(tagged('a', { outputType: 'article' }))).toBe('article');
        expect(studioFormatOf(tagged('b', { outputType: 'image' }))).toBe('image');
        expect(studioFormatOf(tagged('c', { outputType: 'storyboard' }))).toBe('storyboard');
        for (const type of ['song', 'podcast', 'video'] as const) {
            expect(studioFormatOf(tagged(type, { outputType: type }))).toBe('media');
        }
        // An item with no recorded type is an article, the store's default.
        expect(studioFormatOf(tagged('d'))).toBe('article');
    });

    it('picks the audio or video player from the format', () => {
        expect(mediaKindOf(tagged('s', { outputType: 'song' }))).toBe('audio');
        expect(mediaKindOf(tagged('p', { outputType: 'podcast' }))).toBe('audio');
        expect(mediaKindOf(tagged('v', { outputType: 'video' }))).toBe('video');
    });

    it('reads the rendered file from the production output, or null', () => {
        expect(mediaFileOf(JSON.stringify({ metadata: { audioPath: '/w/run/3-takes/song.mp3' } }))).toBe('song.mp3');
        expect(mediaFileOf(JSON.stringify({ metadata: { videoPath: '/w/run-1/video.mp4' } }))).toBe('video.mp4');
        expect(mediaFileOf(JSON.stringify({ file: 'episode.m4a' }))).toBe('episode.m4a');
        expect(mediaFileOf(null)).toBeNull();
        expect(mediaFileOf('not json')).toBeNull();
        expect(mediaFileOf(JSON.stringify({ metadata: {} }))).toBeNull();
    });

    it('renders every recorded shot, not just the first six', () => {
        const shots = Array.from({ length: 9 }, (_, index) => ({
            no: index + 1,
            shot: `shot ${index + 1}`,
            visual: 'v',
            voice: '',
            seconds: 3,
            prompt: 'p',
            status: 'done' as const,
            src: `shot-${index + 1}.png`,
        }));
        expect(tilesOf(shots)).toHaveLength(9);
        expect(tilesOf(shots).map((tile) => tile.no)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    });
});

describe('markdown preview (G868 R6)', () => {
    it('parses headings, emphasis, code, links and list items into blocks and spans', () => {
        const blocks = markdownBlocks('# Title\n\nA **bold** and *italic* line with `code`.\n\n- one\n- two');
        expect(blocks[0]).toMatchObject({ kind: 'heading', level: 1 });
        expect(blocks[0]?.spans).toEqual([{ kind: 'text', text: 'Title' }]);
        const paragraph = blocks.find((block) => block.kind === 'paragraph');
        expect(paragraph?.spans.map((span) => span.kind)).toEqual([
            'text',
            'strong',
            'text',
            'em',
            'text',
            'code',
            'text',
        ]);
        expect(blocks.filter((block) => block.kind === 'list-item')).toHaveLength(2);
    });

    it('keeps raw HTML as text (the preview builds elements, never markup)', () => {
        const blocks = markdownBlocks('<img src=x onerror="alert(1)"> and <script>alert(2)</script>');
        // Nothing is parsed as HTML: the whole line is one text span, so React escapes it on render.
        expect(blocks).toHaveLength(1);
        expect(blocks[0]?.spans).toEqual([
            { kind: 'text', text: '<img src=x onerror="alert(1)"> and <script>alert(2)</script>' },
        ]);
    });

    it('drops a non-http link target and keeps an http(s) one', () => {
        const blocks = markdownBlocks('[x](javascript:alert(1)) and [y](https://example.com/a?b=1)');
        const spans = blocks.flatMap((block) => block.spans);
        expect(spans.some((span) => span.href?.startsWith('javascript:'))).toBe(false);
        expect(spans).toContainEqual({ kind: 'link', text: 'y', href: 'https://example.com/a?b=1' });
        // The refused target survives only as its label.
        expect(spans).toContainEqual({ kind: 'text', text: 'x' });
    });
});
