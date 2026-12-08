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
import {
    accountCards,
    appendDeskRef,
    COVER_HEIGHT,
    COVER_WIDTH,
    captureRoute,
    clampShotCount,
    clusterIdeas,
    coverLayout,
    DESK_STAGES,
    DESK_TAB_LABELS,
    DESK_TABS,
    type DeskViewItem,
    dailyViewBuckets,
    dayKey,
    deskHash,
    effectiveMetrics,
    filterItems,
    groupByStage,
    hasRef,
    ideaStreak,
    isArchived,
    lightboxShot,
    MAX_IMPORTED_POSTS_SHOWN,
    MAX_SHOTS,
    MODE_LABELS,
    metricSeries,
    monthGrid,
    parseDeskHash,
    parseRefs,
    platformShares,
    STAGE_LABELS,
    scheduleRail,
    shotTiles,
    similarity,
    sortItems,
    stageCounts,
    stageOf,
    storyboardVisible,
    tokensOf,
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

describe('relatedness clustering', () => {
    it('tokenizes latin words and CJK bigrams', () => {
        const tokens = tokensOf('向量检索 vector search 检索');
        expect(tokens.has('vector')).toBe(true);
        expect(tokens.has('search')).toBe(true);
        expect(tokens.has('检索')).toBe(true);
        expect(tokens.has('ab')).toBe(false);
    });

    it('scores empty sets as 0 and identical sets as 1', () => {
        expect(similarity(new Set(), new Set(['a']))).toBe(0);
        expect(similarity(new Set(['a', 'b']), new Set(['a', 'b']))).toBe(1);
        expect(similarity(new Set(['a', 'b']), new Set(['b', 'c']))).toBeCloseTo(1 / 3, 5);
    });

    it('joins paraphrases in English and Chinese and keeps unrelated topics apart', () => {
        const clusters = clusterIdeas([
            item({ id: 'en1', title: 'vector search for small teams', updatedAt: 5 }),
            item({ id: 'en2', title: 'vector search in production', updatedAt: 4 }),
            item({ id: 'zh1', title: '向量检索的工程实践', updatedAt: 3 }),
            item({ id: 'zh2', title: '向量检索在团队里', updatedAt: 2 }),
            item({ id: 'other', title: 'podcast cover art direction', updatedAt: 1 }),
        ]);
        const ids = clusters.map((cluster) => [cluster.lead.id, ...cluster.members.map((member) => member.id)]);
        expect(ids).toContainEqual(['en1', 'en2']);
        expect(ids).toContainEqual(['zh1', 'zh2']);
        expect(ids).toContainEqual(['other']);
        expect(clusters.find((cluster) => cluster.lead.id === 'en1')?.score).toBeGreaterThan(0.2);
    });

    it('is deterministic and handles an empty set', () => {
        expect(clusterIdeas([])).toEqual([]);
        const one = [item({ id: 'solo', title: 'solo idea' })];
        expect(clusterIdeas(one)[0]?.score).toBe(1);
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

    it('splits the rail into oldest-ready up next and newest unscheduled', () => {
        const rail = scheduleRail([
            item({ id: 'ready-old', status: 'ready', updatedAt: 300 }),
            item({ id: 'ready-new', status: 'ready', updatedAt: 900 }),
            item({ id: 'idea-new', status: 'idea', updatedAt: 800 }),
            item({ id: 'draft', status: 'drafting', updatedAt: 100 }),
            item({ id: 'review', status: 'review', updatedAt: 500 }),
            item({ id: 'live', status: 'published', updatedAt: 950 }),
        ]);
        expect(rail.upNext.map((row) => row.id)).toEqual(['ready-old', 'ready-new']);
        expect(rail.unscheduled.map((row) => row.id)).toEqual(['idea-new', 'review', 'draft']);
    });
});

describe('desk hash navigation (0507 R1)', () => {
    it('defaults to ideas and refuses an unknown tab while keeping the item', () => {
        expect(parseDeskHash('')).toEqual({ tab: 'ideas', itemId: null });
        expect(parseDeskHash('#tab=styles')).toEqual({ tab: 'styles', itemId: null });
        expect(parseDeskHash('#tab=nope&item=x7')).toEqual({ tab: 'ideas', itemId: 'x7' });
        expect(Object.keys(DESK_TAB_LABELS)).toEqual([...DESK_TABS]);
    });

    it('round-trips the tab and the selected item', () => {
        expect(deskHash('schedule')).toBe('#tab=schedule');
        expect(parseDeskHash(deskHash('content', 'i9'))).toEqual({ tab: 'content', itemId: 'i9' });
        expect(deskHash('insights', '')).toBe('#tab=insights');
        expect(deskHash('insights', null)).toBe('#tab=insights');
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
