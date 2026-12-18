/**
 * 0561 R3 — the full-width Editorial Schedule calendar's pure side.
 *
 * Failure list first:
 * 1. the month grid drops to four rows in a four-week February or truncates a six-week month;
 * 2. an unscheduled item lands on its last-edit day instead of the Unscheduled Ready dock;
 * 3. Week Focus slices the wrong Monday–Sunday week, or mislabels a week crossing a month/year;
 * 4. the format filter hides a capture streak dot;
 * 5. a published card stays draggable or clears into the dock, or an idea/draft item shows in the dock.
 */
import { describe, expect, it } from 'bun:test';
import {
    buildScheduleGrid,
    buildScheduleQueues,
    cursorOf,
    eventDayKey,
    eventTimeLabel,
    focusDayFor,
    hasCalendarDay,
    SCHEDULE_FORMAT_FILTERS,
    SCHEDULE_MIN_WEEKS,
    SCHEDULE_VIEW_LABELS,
    SCHEDULE_VIEW_MODES,
    scheduleEvent,
    scheduleSlotPayload,
    shiftCursor,
    slotPatch,
} from '../../src/desk/schedule-view';
import type { DeskViewItem } from '../../src/desk/view';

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

/** Local-time instant (never a UTC string: the grid is local-time Monday-first). */
function at(year: number, month: number, day: number, hour = 12, minute = 0): number {
    return new Date(year, month, day, hour, minute).getTime();
}

function iso(year: number, month: number, day: number, hour = 12, minute = 0): string {
    return new Date(year, month, day, hour, minute).toISOString();
}

describe('schedule constants', () => {
    it('names the two zoom modes and the seven format chips in contract order', () => {
        expect(SCHEDULE_MIN_WEEKS).toBe(5);
        expect(SCHEDULE_VIEW_MODES.map((id) => SCHEDULE_VIEW_LABELS[id])).toEqual(['Month (Full)', 'Week Focus']);
        expect(SCHEDULE_FORMAT_FILTERS.map((chip) => chip.label)).toEqual([
            'All',
            'Article',
            'Image',
            'Storyboard',
            'Song',
            'Podcast',
            'Video',
        ]);
        expect(SCHEDULE_FORMAT_FILTERS[0]?.id).toBe('all');
    });
});

describe('calendar event projection', () => {
    it('keys an item by its slot first, then its publication day, and null when neither is set', () => {
        expect(hasCalendarDay(item({ id: 'bare' }))).toBe(false);
        expect(hasCalendarDay(item({ id: 'empty', scheduledAt: '' }))).toBe(false);
        const scheduled = item({ id: 's', scheduledAt: iso(2026, 11, 20, 9, 5) });
        const published = item({ id: 'p', publishedAt: iso(2026, 11, 18, 18, 30), status: 'published' });
        const both = item({
            id: 'b',
            scheduledAt: iso(2026, 11, 20, 9, 5),
            publishedAt: iso(2026, 11, 18, 18, 30),
        });
        expect(eventDayKey(scheduled)).toBe('2026-12-20');
        expect(eventDayKey(published)).toBe('2026-12-18');
        // The slot wins when both exist — the same order `scheduleDayOf` reads.
        expect(eventDayKey(both)).toBe('2026-12-20');
        expect(eventDayKey(item({ id: 'none' }))).toBeNull();

        expect(eventTimeLabel(scheduled)).toBe('09:05');
        expect(eventTimeLabel(published)).toBe('18:30');
        expect(eventTimeLabel(item({ id: 'none' }))).toBeNull();
    });

    it('projects a scheduled card with time, format, status and its Studio tab', () => {
        const scheduled = scheduleEvent(
            item({
                id: 'a1',
                title: '',
                outputType: 'podcast',
                status: 'ready',
                scheduledAt: iso(2026, 11, 22, 14, 0),
            }),
        );
        expect(scheduled).not.toBeNull();
        expect(scheduled).toMatchObject({
            id: 'a1',
            title: '(untitled)',
            day: '2026-12-22',
            time: '14:00',
            format: 'podcast',
            formatLabel: 'Podcast',
            stage: 'ready',
            stageLabel: 'Ready 就绪',
            published: false,
            draggable: true,
            tab: 'av',
        });

        const published = scheduleEvent(
            item({
                id: 'p1',
                title: 'Live post',
                outputType: 'article',
                status: 'published',
                publishedAt: iso(2026, 11, 18, 9, 0),
            }),
        );
        expect(published).toMatchObject({
            published: true,
            draggable: false,
            tab: 'editorial',
            stage: 'published',
            formatLabel: 'Article',
            format: 'article',
        });

        // An unscheduled item has no card at all, whatever its last-edit day.
        expect(scheduleEvent(item({ id: 'u1', status: 'ready', updatedAt: at(2026, 11, 5) }))).toBeNull();
    });
});

describe('buildScheduleGrid — month view', () => {
    it('lays December 2026 out Monday-first across five weeks, marking edges and today', () => {
        const grid = buildScheduleGrid({ year: 2026, month: 11, items: [], now: at(2026, 11, 10) });
        expect(grid.view).toBe('month');
        expect(grid.filter).toBe('all');
        expect(grid.label).toBe('December 2026');
        expect(grid.weekdayLabels).toHaveLength(7);
        expect(grid.weeks).toHaveLength(5);
        expect(grid.weeks.every((week) => week.length === 7)).toBe(true);
        // December 2026 starts on a Tuesday and ends on a Thursday: Mon Nov 30 → Sun Jan 3.
        expect(grid.weeks[0]?.[0]).toMatchObject({ key: '2026-11-30', day: 30, inMonth: false });
        expect(grid.weeks[0]?.[1]).toMatchObject({ key: '2026-12-01', day: 1, inMonth: true });
        expect(grid.weeks[4]?.[6]).toMatchObject({ key: '2027-01-03', inMonth: false });
        const cells = grid.weeks.flat();
        expect(cells.filter((cell) => cell.inMonth)).toHaveLength(31);
        expect(cells.filter((cell) => cell.isToday).map((cell) => cell.key)).toEqual(['2026-12-10']);
    });

    it('pads a four-week February to five weeks and keeps a six-week month at six', () => {
        // February 2027 starts on a Monday, 28 days → four natural weeks, padded to five.
        const february = buildScheduleGrid({ year: 2027, month: 1, items: [], now: at(2027, 1, 10) });
        expect(february.weeks).toHaveLength(SCHEDULE_MIN_WEEKS);
        expect(february.weeks[0]?.[0]?.key).toBe('2027-02-01');
        expect(february.weeks[3]?.[6]?.key).toBe('2027-02-28');
        expect(february.weeks[4]?.[0]).toMatchObject({ key: '2027-03-01', inMonth: false });
        expect(february.weeks[4]?.[6]).toMatchObject({ key: '2027-03-07', inMonth: false });
        expect(february.weeks.flat().filter((cell) => cell.inMonth)).toHaveLength(28);

        // August 2026 starts on a Saturday (five leading July days + 31 days → 36 cells = six weeks).
        const august = buildScheduleGrid({ year: 2026, month: 7, items: [], now: at(2026, 7, 10) });
        expect(august.weeks).toHaveLength(6);
        expect(august.weeks[0]?.[0]?.key).toBe('2026-07-27');
        expect(august.weeks[5]?.[6]?.key).toBe('2026-09-06');
        expect(august.weeks.flat().filter((cell) => cell.inMonth)).toHaveLength(31);
    });

    it('places scheduled and published events on their day and leaves unscheduled items off the grid', () => {
        const items = [
            item({
                id: 'slot',
                title: 'Slotted article',
                status: 'ready',
                scheduledAt: iso(2026, 11, 17, 18, 0),
                updatedAt: at(2026, 11, 2),
            }),
            item({
                id: 'live',
                title: 'Published song',
                outputType: 'song',
                status: 'published',
                publishedAt: iso(2026, 11, 17, 9, 0),
            }),
            item({
                id: 'edge',
                scheduledAt: iso(2026, 10, 30, 10, 0),
            }),
            // Ready but unscheduled: belongs in the dock, never on its edit day.
            item({ id: 'ready', status: 'ready', updatedAt: at(2026, 11, 12) }),
        ];
        const grid = buildScheduleGrid({ year: 2026, month: 11, items, now: at(2026, 11, 17) });
        const cells = new Map(grid.weeks.flat().map((cell) => [cell.key, cell]));
        // 09:00 published first, then 18:00 slotted.
        expect(cells.get('2026-12-17')?.events.map((event) => event.id)).toEqual(['live', 'slot']);
        expect(cells.get('2026-12-17')?.events[0]).toMatchObject({ time: '09:00', published: true, draggable: false });
        expect(cells.get('2026-12-17')?.events[1]).toMatchObject({ time: '18:00', published: false, draggable: true });
        // A leading edge day still carries its event.
        expect(cells.get('2026-11-30')?.events.map((event) => event.id)).toEqual(['edge']);
        expect(cells.get('2026-12-12')?.events).toEqual([]);
        const placed = grid.weeks.flat().flatMap((cell) => cell.events.map((event) => event.id));
        expect(placed).not.toContain('ready');
    });

    it('applies the format filter to events while the capture streak counts every item', () => {
        const items = [
            item({
                id: 'article',
                outputType: 'article',
                status: 'ready',
                scheduledAt: iso(2026, 11, 20, 10, 0),
                createdAt: at(2026, 11, 1),
            }),
            item({
                id: 'image',
                outputType: 'image',
                status: 'ready',
                scheduledAt: iso(2026, 11, 21, 11, 0),
                createdAt: at(2026, 11, 2),
            }),
            // An unknown output type defaults to `article` (the store column default).
            item({ id: 'weird', outputType: 'nonsense', createdAt: at(2026, 11, 3) }),
        ];
        const all = buildScheduleGrid({ year: 2026, month: 11, items, now: at(2026, 11, 10) });
        const allCells = new Map(all.weeks.flat().map((cell) => [cell.key, cell]));
        expect(allCells.get('2026-12-20')?.events.map((event) => event.id)).toEqual(['article']);
        expect(allCells.get('2026-12-21')?.events.map((event) => event.id)).toEqual(['image']);

        const images = buildScheduleGrid({ year: 2026, month: 11, items, filter: 'image', now: at(2026, 11, 10) });
        expect(images.filter).toBe('image');
        const imageCells = new Map(images.weeks.flat().map((cell) => [cell.key, cell]));
        expect(imageCells.get('2026-12-20')?.events).toEqual([]);
        expect(imageCells.get('2026-12-21')?.events.map((event) => event.id)).toEqual(['image']);
        // The article capture day keeps its streak dot despite the `image` filter.
        expect(imageCells.get('2026-12-01')?.streak).toBe(true);
        expect(imageCells.get('2026-12-02')?.streak).toBe(true);
        expect(imageCells.get('2026-12-03')?.streak).toBe(true);
        expect(imageCells.get('2026-12-04')?.streak).toBe(false);
    });
});

describe('buildScheduleGrid — Week Focus', () => {
    it('slices the Monday–Sunday week for a month-internal focus day and labels it', () => {
        const grid = buildScheduleGrid({
            year: 2026,
            month: 11,
            view: 'week',
            focusDay: '2026-12-17',
            items: [item({ id: 'a', scheduledAt: iso(2026, 11, 17, 18, 0) })],
            now: at(2026, 11, 17),
        });
        expect(grid.view).toBe('week');
        expect(grid.weeks).toHaveLength(1);
        expect(grid.weeks[0]?.map((cell) => cell.key)).toEqual([
            '2026-12-14',
            '2026-12-15',
            '2026-12-16',
            '2026-12-17',
            '2026-12-18',
            '2026-12-19',
            '2026-12-20',
        ]);
        expect(grid.label).toBe('Week of Dec 14 – Dec 20, 2026');
        const cells = new Map((grid.weeks[0] ?? []).map((cell) => [cell.key, cell]));
        expect(cells.get('2026-12-17')?.events.map((event) => event.id)).toEqual(['a']);
        expect(cells.get('2026-12-17')?.isToday).toBe(true);
        expect(cells.get('2026-12-17')?.inMonth).toBe(true);
    });

    it('marks a week that crosses a month boundary and labels a week crossing New Year with both years', () => {
        const crossMonth = buildScheduleGrid({
            year: 2026,
            month: 11,
            view: 'week',
            focusDay: '2026-12-02',
            items: [],
            now: at(2026, 11, 2),
        });
        expect(crossMonth.weeks[0]?.map((cell) => cell.key)).toEqual([
            '2026-11-30',
            '2026-12-01',
            '2026-12-02',
            '2026-12-03',
            '2026-12-04',
            '2026-12-05',
            '2026-12-06',
        ]);
        expect(crossMonth.weeks[0]?.[0]).toMatchObject({ key: '2026-11-30', inMonth: false });
        expect(crossMonth.weeks[0]?.[1]?.inMonth).toBe(true);
        expect(crossMonth.label).toBe('Week of Nov 30 – Dec 6, 2026');

        const crossYear = buildScheduleGrid({
            year: 2026,
            month: 11,
            view: 'week',
            focusDay: '2026-12-31',
            items: [],
            now: at(2026, 11, 31),
        });
        expect(crossYear.weeks[0]?.[0]?.key).toBe('2026-12-28');
        expect(crossYear.weeks[0]?.[6]?.key).toBe('2027-01-03');
        expect(crossYear.label).toBe('Week of Dec 28, 2026 – Jan 3, 2027');
    });

    it('falls back to today when focusDay is absent or malformed', () => {
        for (const focusDay of [undefined, 'nope', '2026-02-31']) {
            const grid = buildScheduleGrid({
                year: 2026,
                month: 11,
                view: 'week',
                ...(focusDay === undefined ? {} : { focusDay }),
                items: [],
                now: at(2026, 11, 17),
            });
            expect(grid.weeks[0]?.[0]?.key).toBe('2026-12-14');
            expect(grid.weeks[0]?.[6]?.key).toBe('2026-12-20');
        }
    });
});

describe('buildScheduleQueues — the horizontal dock', () => {
    it('lists slotted unpublished items soonest-first and ready unslotted items oldest-waiting-first', () => {
        const queues = buildScheduleQueues([
            item({ id: 'later', status: 'ready', scheduledAt: iso(2026, 11, 24, 9, 0), updatedAt: 300 }),
            item({ id: 'soon', outputType: 'video', title: '', scheduledAt: iso(2026, 11, 20, 18, 0), updatedAt: 900 }),
            item({ id: 'waited', status: 'ready', updatedAt: 100 }),
            item({ id: 'fresh-ready', status: 'ready', updatedAt: 800 }),
            item({ id: 'idea', status: 'idea', updatedAt: 50 }),
            item({ id: 'draft', status: 'drafting', updatedAt: 60 }),
            item({ id: 'review', status: 'review', updatedAt: 70 }),
            item({
                id: 'live-slotted',
                status: 'published',
                scheduledAt: iso(2026, 11, 18, 10, 0),
                publishedAt: iso(2026, 11, 18, 10, 0),
            }),
            item({ id: 'live', status: 'published', updatedAt: 999 }),
        ]);
        expect(queues.upNext.map((entry) => entry.id)).toEqual(['soon', 'later']);
        expect(queues.upNext[0]).toMatchObject({
            title: '(untitled)',
            day: '2026-12-20',
            time: '18:00',
            format: 'video',
            formatLabel: 'Video',
            tab: 'av',
            draggable: true,
        });
        expect(queues.unscheduledReady.map((entry) => entry.id)).toEqual(['waited', 'fresh-ready']);
        expect(queues.unscheduledReady[0]).toMatchObject({
            day: null,
            time: null,
            format: 'article',
            tab: 'editorial',
            draggable: true,
        });
    });

    it('returns two empty lists when nothing is scheduled or ready', () => {
        expect(buildScheduleQueues([])).toEqual({ upNext: [], unscheduledReady: [] });
        expect(
            buildScheduleQueues([item({ id: 'a', status: 'idea' }), item({ id: 'b', status: 'published' })]),
        ).toEqual({ upNext: [], unscheduledReady: [] });
    });
});

describe('slot patches and the month cursor', () => {
    it('builds set and clear slot patches, refusing a malformed day key', () => {
        expect(slotPatch('2026-12-20')).toEqual({ scheduledAt: iso(2026, 11, 20) });
        expect(slotPatch(null)).toEqual({ scheduledAt: null });
        expect(() => slotPatch('20-12-2026')).toThrow(/YYYY-MM-DD/);

        expect(scheduleSlotPayload('i1', '2026-12-20')).toEqual({
            op: 'item.update',
            id: 'i1',
            patch: { scheduledAt: iso(2026, 11, 20) },
        });
        expect(scheduleSlotPayload('i1', null)).toEqual({
            op: 'item.update',
            id: 'i1',
            patch: { scheduledAt: null },
        });
    });

    it('reads and shifts the month cursor across a year boundary', () => {
        expect(cursorOf(at(2026, 11, 17))).toEqual({ year: 2026, month: 11 });
        const now = cursorOf();
        expect(now.year).toBeGreaterThan(2000);
        expect(cursorOf(at(2026, 11, 17))).toEqual({ year: 2026, month: 11 });

        const december = { year: 2026, month: 11 };
        expect(shiftCursor(december, 1)).toEqual({ year: 2027, month: 0 });
        expect(shiftCursor(december, -12)).toEqual({ year: 2025, month: 11 });
        expect(shiftCursor({ year: 2026, month: 0 }, -1)).toEqual({ year: 2025, month: 11 });
    });

    it('centres Week Focus on today inside the displayed month, else on its 1st', () => {
        expect(focusDayFor({ year: 2026, month: 11 }, at(2026, 11, 17))).toBe('2026-12-17');
        expect(focusDayFor({ year: 2026, month: 10 }, at(2026, 11, 17))).toBe('2026-11-01');
        expect(focusDayFor({ year: 2027, month: 0 }, at(2026, 11, 17))).toBe('2027-01-01');
        // The default clock still answers a real day key.
        expect(focusDayFor({ year: new Date().getFullYear(), month: new Date().getMonth() })).toMatch(
            /^\d{4}-\d{2}-\d{2}$/,
        );
    });
});
