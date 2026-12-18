import {
    DESK_OUTPUT_TYPES,
    type DeskOutputFilter,
    type DeskOutputType,
    type DeskStage,
    type DeskViewItem,
    dayKey,
    filterByOutputType,
    ideaStreak,
    isPublished,
    OUTPUT_TYPE_LABELS,
    outputTypeOf,
    STAGE_LABELS,
    scheduleDayOf,
    schedulePatch,
    stageOf,
    studioTabForOutputType,
    WEEKDAY_LABELS,
} from './view';

/**
 * Full-width Editorial Schedule view model (0561 R3, ADR-069 amendment 2026-12-17).
 *
 * Kit-free on purpose: `schedule-panel.tsx` imports `@gobing-ai/spur/board/ui` (a types-only host
 * module `bun test` cannot resolve at runtime), so every rule the calendar applies — the 5-week
 * month grid, Week Focus slicing, the format chips, event-card projection, the Up Next /
 * Unscheduled Ready dock, and the slot patch — lives here as a pure function the unit tests assert.
 *
 * The month grid is built from `scheduled_at`/`published_at` only: an unscheduled item belongs in the
 * Unscheduled Ready dock, never on its last-edit day (the v2 calendar's capture-day placement is gone).
 */

/** The smallest grid the month view renders: five whole Monday-first weeks, padded with edge days. */
export const SCHEDULE_MIN_WEEKS = 5;

/** The two calendar zoom modes (prototype: Month (Full) | Week Focus). */
export const SCHEDULE_VIEW_MODES = ['month', 'week'] as const;

/** One calendar zoom mode. */
export type ScheduleViewMode = (typeof SCHEDULE_VIEW_MODES)[number];

/** Chip labels, matching the approved prototype. */
export const SCHEDULE_VIEW_LABELS: Record<ScheduleViewMode, string> = {
    month: 'Month (Full)',
    week: 'Week Focus',
};

/** The format filter chips in render order: `All`, then every output type. */
export const SCHEDULE_FORMAT_FILTERS: readonly { id: DeskOutputFilter; label: string }[] = [
    { id: 'all', label: 'All' },
    ...DESK_OUTPUT_TYPES.map((id) => ({ id: id as DeskOutputFilter, label: OUTPUT_TYPE_LABELS[id] })),
];

/** True when the item has a publish slot or a publication day — the only items the calendar shows. */
export function hasCalendarDay(item: Pick<DeskViewItem, 'scheduledAt' | 'publishedAt'>): boolean {
    return [item.scheduledAt, item.publishedAt].some((value) => value !== null && value !== undefined && value !== '');
}

/**
 * The local `YYYY-MM-DD` an item sits on: its slot first, then its publication day (the same order
 * `scheduleDayOf` reads), or `null` when it is unscheduled.
 */
export function eventDayKey(item: Pick<DeskViewItem, 'scheduledAt' | 'publishedAt' | 'updatedAt'>): string | null {
    if (!hasCalendarDay(item)) return null;
    return dayKey(scheduleDayOf(item));
}

/** `HH:MM` local 24-hour time of the slot/publication instant, or `null` when unscheduled. */
export function eventTimeLabel(item: Pick<DeskViewItem, 'scheduledAt' | 'publishedAt' | 'updatedAt'>): string | null {
    if (!hasCalendarDay(item)) return null;
    const date = new Date(scheduleDayOf(item));
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/** One multi-line calendar card (time, format, status, open target). */
export interface ScheduleEvent {
    item: DeskViewItem;
    id: string;
    /** `(untitled)` when the item has no title. */
    title: string;
    /** The local day key the card sits on (`YYYY-MM-DD`). */
    day: string;
    /** `HH:MM` local 24-hour time of the slot/publication instant. */
    time: string;
    format: DeskOutputType;
    formatLabel: string;
    stage: DeskStage;
    stageLabel: string;
    /** A published card is a record: never dragged, never cleared. */
    published: boolean;
    /** True when the operator may drag the card or clear its slot. */
    draggable: boolean;
    /** The Studio tab that edits this format (`studioTabForOutputType`). */
    tab: 'editorial' | 'av';
}

function eventFor(item: DeskViewItem, day: string, time: string): ScheduleEvent {
    const format = outputTypeOf(item);
    const stage = stageOf(item);
    const published = isPublished(item);
    return {
        item,
        id: item.id,
        title: item.title === '' ? '(untitled)' : item.title,
        day,
        time,
        format,
        formatLabel: OUTPUT_TYPE_LABELS[format],
        stage,
        stageLabel: STAGE_LABELS[stage],
        published,
        draggable: !published,
        tab: studioTabForOutputType(format),
    };
}

/** Project one scheduled/published item into its calendar card, or `null` when it has no day. */
export function scheduleEvent(item: DeskViewItem): ScheduleEvent | null {
    const day = eventDayKey(item);
    const time = eventTimeLabel(item);
    if (day === null || time === null) return null;
    return eventFor(item, day, time);
}

/** One day of the calendar grid. */
export interface ScheduleCell {
    /** `YYYY-MM-DD` in local time. */
    key: string;
    /** Day of month, as displayed. */
    day: number;
    /** False for the leading/trailing edge days that pad the grid. */
    inMonth: boolean;
    isToday: boolean;
    /** An item was captured that day (the same day set `ideaStreak` counts). */
    streak: boolean;
    /** Events on that day, earliest slot first. */
    events: ScheduleEvent[];
}

/** Input for {@link buildScheduleGrid}. */
export interface ScheduleGridInput {
    /** Calendar year of the month view. */
    year: number;
    /** Zero-based month, like `Date#getMonth`. */
    month: number;
    items: readonly DeskViewItem[];
    view?: ScheduleViewMode;
    filter?: DeskOutputFilter;
    /** The day Week Focus centres on (`YYYY-MM-DD`); defaults to today. */
    focusDay?: string;
    now?: number;
}

/** The laid-out calendar: at least five Monday-first weeks, or the focus week in Week Focus. */
export interface ScheduleGrid {
    year: number;
    month: number;
    view: ScheduleViewMode;
    filter: DeskOutputFilter;
    label: string;
    weekdayLabels: readonly string[];
    weeks: ScheduleCell[][];
}

/** `YYYY-MM-DD` → local noon `Date`; `null` when malformed or not a real calendar day. */
function parseDayKey(key: string): Date | null {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
    const [year, month, day] = key.split('-').map(Number) as [number, number, number];
    const date = new Date(year, month - 1, day, 12);
    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}

/** The Monday on or before `date` (the calendar's week start). */
function mondayOf(date: Date): Date {
    const lead = (date.getDay() + 6) % 7;
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() - lead);
}

/** `Week of Dec 14 – Dec 20, 2026`, naming both years when the week straddles New Year. */
function weekLabel(monday: Date, sunday: Date): string {
    const monthDay = (date: Date): string => `${date.toLocaleString('en-US', { month: 'short' })} ${date.getDate()}`;
    if (monday.getFullYear() !== sunday.getFullYear()) {
        return `Week of ${monthDay(monday)}, ${monday.getFullYear()} – ${monthDay(sunday)}, ${sunday.getFullYear()}`;
    }
    return `Week of ${monthDay(monday)} – ${monthDay(sunday)}, ${sunday.getFullYear()}`;
}

function dayRange(start: Date, count: number): Date[] {
    return Array.from(
        { length: count },
        (_, index) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + index),
    );
}

/**
 * Lay out the month grid or the Week Focus week, placing each scheduled/published item on its day.
 *
 * The month view always renders at least five whole Monday-first weeks (a four-week February is
 * padded with trailing March days; a six-week month keeps all six). Week Focus returns the single
 * Monday–Sunday week holding `focusDay`. The capture streak counts every item, never just the
 * format filter's subset — it is about captures, not formats.
 *
 * @param input - cursor, items, view mode, filter chip and the reference instant.
 */
export function buildScheduleGrid(input: ScheduleGridInput): ScheduleGrid {
    const now = input.now ?? Date.now();
    const view = input.view ?? 'month';
    const filter = input.filter ?? 'all';
    const todayKey = dayKey(now);
    const focus = parseDayKey(input.focusDay ?? todayKey) ?? parseDayKey(todayKey) ?? new Date(now);

    let weeksOfDays: Date[][];
    let label: string;
    if (view === 'week') {
        const monday = mondayOf(focus);
        const days = dayRange(monday, 7);
        weeksOfDays = [days];
        label = weekLabel(monday, days[6] as Date);
    } else {
        const first = new Date(input.year, input.month, 1);
        const lead = (first.getDay() + 6) % 7;
        const daysInMonth = new Date(input.year, input.month + 1, 0).getDate();
        const weekCount = Math.max(SCHEDULE_MIN_WEEKS, Math.ceil((lead + daysInMonth) / 7));
        const start = new Date(input.year, input.month, 1 - lead);
        weeksOfDays = Array.from({ length: weekCount }, (_, index) =>
            dayRange(new Date(start.getFullYear(), start.getMonth(), start.getDate() + index * 7), 7),
        );
        label = `${first.toLocaleString('en-US', { month: 'long' })} ${input.year}`;
    }

    const byDay = new Map<string, ScheduleEvent[]>();
    for (const item of filterByOutputType(input.items, filter)) {
        const day = eventDayKey(item);
        const time = eventTimeLabel(item);
        if (day === null || time === null) continue;
        const event = eventFor(item, day, time);
        const bucket = byDay.get(day);
        if (bucket === undefined) byDay.set(day, [event]);
        else bucket.push(event);
    }
    for (const bucket of byDay.values()) {
        bucket.sort(
            (left, right) => scheduleDayOf(left.item) - scheduleDayOf(right.item) || left.id.localeCompare(right.id),
        );
    }
    const streakDays = new Set(ideaStreak(input.items, now).days);
    const weeks: ScheduleCell[][] = weeksOfDays.map((week) =>
        week.map((date) => {
            const key = dayKey(date.getTime());
            return {
                key,
                day: date.getDate(),
                inMonth: date.getMonth() === input.month && date.getFullYear() === input.year,
                isToday: key === todayKey,
                streak: streakDays.has(key),
                events: byDay.get(key) ?? [],
            };
        }),
    );
    return {
        year: input.year,
        month: input.month,
        view,
        filter,
        label,
        weekdayLabels: WEEKDAY_LABELS,
        weeks,
    };
}

/** One row of the horizontal Up Next / Unscheduled Ready dock. */
export interface ScheduleQueueEntry {
    item: DeskViewItem;
    id: string;
    /** `(untitled)` when the item has no title. */
    title: string;
    format: DeskOutputType;
    formatLabel: string;
    /** Up Next: the slotted `YYYY-MM-DD`; Unscheduled Ready: `null`. */
    day: string | null;
    /** Up Next: the slotted `HH:MM`; Unscheduled Ready: `null`. */
    time: string | null;
    tab: 'editorial' | 'av';
    draggable: boolean;
}

/** The horizontal two-column dock beneath the calendar. */
export interface ScheduleQueues {
    /** Slotted, not yet published — soonest slot first. */
    upNext: ScheduleQueueEntry[];
    /** Staged `ready` with no slot — the item that waited longest first. */
    unscheduledReady: ScheduleQueueEntry[];
}

function queueEntry(item: DeskViewItem): ScheduleQueueEntry {
    const format = outputTypeOf(item);
    const day = eventDayKey(item);
    const time = eventTimeLabel(item);
    return {
        item,
        id: item.id,
        title: item.title === '' ? '(untitled)' : item.title,
        format,
        formatLabel: OUTPUT_TYPE_LABELS[format],
        day,
        time,
        tab: studioTabForOutputType(format),
        draggable: day === null || !isPublished(item),
    };
}

/**
 * Split the items into the Up Next and Unscheduled Ready dock lists.
 *
 * Published items appear in neither list — they are already out. A `ready` item with a slot leads
 * Up Next (soonest first); a `ready` item without one sits in Unscheduled Ready (oldest waiting
 * first). Items still in idea/drafting/review belong to the Pipeline, not the schedule.
 *
 * @param items - the items to split.
 */
export function buildScheduleQueues(items: readonly DeskViewItem[]): ScheduleQueues {
    const cued = (item: DeskViewItem): boolean =>
        (hasCalendarDay(item) || stageOf(item) === 'ready') && !isPublished(item);
    return {
        upNext: items
            .filter((item) => cued(item) && hasCalendarDay(item))
            .sort((left, right) => scheduleDayOf(left) - scheduleDayOf(right) || left.id.localeCompare(right.id))
            .map(queueEntry),
        unscheduledReady: items
            .filter((item) => cued(item) && !hasCalendarDay(item))
            .sort((left, right) => left.updatedAt - right.updatedAt || left.id.localeCompare(right.id))
            .map(queueEntry),
    };
}

/** The `{ scheduledAt }` patch that slots an item on a calendar day, or clears it with `null`. */
export function slotPatch(dayKeyInput: string | null): { scheduledAt: string | null } {
    return schedulePatch(dayKeyInput);
}

/** The `item.update` ops payload the Schedule panel posts to persist one slot (0561 R3). */
export function scheduleSlotPayload(
    id: string,
    dayKeyInput: string | null,
): { op: 'item.update'; id: string; patch: { scheduledAt: string | null } } {
    return { op: 'item.update', id, patch: slotPatch(dayKeyInput) };
}

/** The month cursor: year plus zero-based month, matching `buildScheduleGrid`. */
export interface ScheduleCursor {
    year: number;
    month: number;
}

/** The month cursor for an instant; defaults to today. */
export function cursorOf(timestamp: number = Date.now()): ScheduleCursor {
    const date = new Date(timestamp);
    return { year: date.getFullYear(), month: date.getMonth() };
}

/** Shift a month cursor by `delta` months, rolling the year across December/January. */
export function shiftCursor(cursor: ScheduleCursor, delta: number): ScheduleCursor {
    return cursorOf(new Date(cursor.year, cursor.month + delta, 1).getTime());
}

/**
 * The day Week Focus centres on: today when it falls in the displayed month, else the month's 1st —
 * so switching to Week Focus while browsing another month lands inside that month.
 */
export function focusDayFor(cursor: ScheduleCursor, now: number = Date.now()): string {
    const today = new Date(now);
    if (today.getFullYear() === cursor.year && today.getMonth() === cursor.month) return dayKey(now);
    return dayKey(new Date(cursor.year, cursor.month, 1, 12).getTime());
}
