import { Badge, type BadgeVariant, Button, Card, CardBody, EmptyState } from '@gobing-ai/spur/board/ui';
import { useEffect, useRef, useState } from 'react';
import {
    buildScheduleGrid,
    buildScheduleQueues,
    cursorOf,
    focusDayFor,
    SCHEDULE_FORMAT_FILTERS,
    SCHEDULE_VIEW_LABELS,
    SCHEDULE_VIEW_MODES,
    type ScheduleCursor,
    type ScheduleViewMode,
    shiftCursor,
} from './schedule-view';
import type { DeskOutputFilter, DeskOutputType, DeskViewItem } from './view';

/**
 * Schedule — the full-width Editorial Schedule calendar and queue dock (0561 R3, ADR-069 amendment
 * 2026-12-17; anchored to `docs/design/prototypes/kk-desk/ops-schedule-insights-brand.html`).
 *
 * The geometry lives in `schedule-view.ts` (`buildScheduleGrid`, `buildScheduleQueues`); this file
 * only draws it using DaisyUI v5 components (`dropdown`, `join`, `alert`, `status`, `badge-soft`,
 * `list`, `tooltip`). The calendar is a real seven-column `table.kk-desk-month` (Mon–Sun, at least
 * five weeks), with the Up Next / Unscheduled Ready dock in a horizontal two-column `.kk-desk-rail`
 * directly beneath it so the calendar keeps the full desktop width. Each day cell wraps its content
 * in `.kk-desk-day-cell` so row height is honored reliably by browsers.
 */

/** What the Schedule panel needs from the shell. */
export interface SchedulePanelProps {
    items: readonly DeskViewItem[];
    onOpen: (id: string) => void;
    /** True when the action plane is locked: drag/click scheduling disables. */
    disabled?: boolean;
    /** Persist one item's slot (`null` clears it) through the guarded mutation seam. */
    onSchedule?: (id: string, dayKey: string | null) => Promise<void>;
}

const FORMAT_BADGE_VARIANT: Record<DeskOutputType, BadgeVariant> = {
    article: 'primary',
    image: 'secondary',
    storyboard: 'accent',
    song: 'warning',
    podcast: 'info',
    video: 'success',
};

function parseYearMonth(key: string): ScheduleCursor | null {
    const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(key);
    if (match === null) return null;
    const year = Number(match[1]);
    const month = Number(match[2]) - 1;
    if (!Number.isInteger(year) || !Number.isInteger(month) || month < 0 || month > 11) return null;
    return { year, month };
}

function CalendarIcon() {
    return (
        <svg
            aria-hidden="true"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="kk-desk-icon"
        >
            <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
            <line x1="16" y1="2" x2="16" y2="6" />
            <line x1="8" y1="2" x2="8" y2="6" />
            <line x1="3" y1="10" x2="21" y2="10" />
        </svg>
    );
}

function ChevronDownIcon() {
    return (
        <svg
            aria-hidden="true"
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="kk-desk-icon"
        >
            <polyline points="6 9 12 15 18 9" />
        </svg>
    );
}

/** The Schedule tab. */
export function SchedulePanel(props: SchedulePanelProps) {
    const [cursor, setCursor] = useState<ScheduleCursor>(() => cursorOf(Date.now()));
    const [view, setView] = useState<ScheduleViewMode>('month');
    const [filter, setFilter] = useState<DeskOutputFilter>('all');
    /** The item picked up from the dock — for a drag, and for the click-to-schedule fallback. */
    const [picked, setPicked] = useState<string | null>(null);
    /** DaisyUI mini-calendar date-jump dropdown state. */
    const [pickerOpen, setPickerOpen] = useState(false);
    const [pickerCursor, setPickerCursor] = useState<ScheduleCursor>(() => cursorOf(Date.now()));
    const [focusDay, setFocusDay] = useState<string | null>(null);
    const pickerRef = useRef<HTMLDivElement | null>(null);
    const canMutate = props.disabled !== true && props.onSchedule !== undefined;

    useEffect(() => {
        if (!pickerOpen) return;
        const onKeyDown = (event: KeyboardEvent): void => {
            if (event.key === 'Escape') setPickerOpen(false);
        };
        const onPointerDown = (event: PointerEvent): void => {
            if (pickerRef.current !== null && !pickerRef.current.contains(event.target as Node)) {
                setPickerOpen(false);
            }
        };
        document.addEventListener('keydown', onKeyDown);
        document.addEventListener('pointerdown', onPointerDown);
        return () => {
            document.removeEventListener('keydown', onKeyDown);
            document.removeEventListener('pointerdown', onPointerDown);
        };
    }, [pickerOpen]);

    const activeFocusDay = focusDay ?? focusDayFor(cursor);
    const todayCursor = cursorOf(Date.now());
    const isCurrentMonth = cursor.year === todayCursor.year && cursor.month === todayCursor.month;
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const grid = buildScheduleGrid({
        year: cursor.year,
        month: cursor.month,
        items: props.items,
        view,
        filter,
        focusDay: activeFocusDay,
    });
    const miniGrid = buildScheduleGrid({
        year: pickerCursor.year,
        month: pickerCursor.month,
        items: props.items,
        view: 'month',
        filter: 'all',
    });
    const queues = buildScheduleQueues(props.items);
    const cellClass = (cell: (typeof grid.weeks)[number][number], dayIndex: number): string =>
        [
            'kk-desk-day',
            cell.inMonth ? '' : 'is-outside',
            cell.isToday ? 'is-today' : '',
            dayIndex >= 5 ? 'is-weekend' : '',
            focusDay === cell.key ? 'is-selected' : '',
            canMutate && picked !== null && cell.inMonth ? 'is-drop-target' : '',
        ]
            .filter((name) => name !== '')
            .join(' ');
    const queueItems = [...queues.upNext, ...queues.unscheduledReady];
    const pickedEntry = queueItems.find((entry) => entry.id === picked) ?? null;

    const schedule = async (id: string, key: string | null): Promise<void> => {
        if (!canMutate) return;
        await props.onSchedule?.(id, key);
        setPicked(null);
    };
    const pick = (id: string): void => setPicked((prior) => (prior === id ? null : id));

    const moveCursor = (next: ScheduleCursor): void => {
        setCursor(next);
        setPickerCursor(next);
        setFocusDay(null);
    };

    const togglePicker = (): void => {
        setPickerOpen((open) => {
            const next = !open;
            if (next) setPickerCursor(cursor);
            return next;
        });
    };

    const jumpToDay = (dayKeyValue: string): void => {
        const target = parseYearMonth(dayKeyValue);
        if (target !== null) {
            setCursor(target);
            setPickerCursor(target);
        }
        setFocusDay(dayKeyValue);
        setPickerOpen(false);
    };

    return (
        <section aria-label="Schedule" className={`kk-desk-schedule${view === 'week' ? ' is-week-focus' : ''}`}>
            <div className="kk-desk-content-head">
                <div className="kk-desk-ops-heading">
                    <h3>Editorial Schedule</h3>
                    <Badge
                        variant={queues.upNext.length > 0 ? 'primary' : 'neutral'}
                        size="xs"
                        className="badge-soft font-mono"
                    >
                        {queues.upNext.length} scheduled
                    </Badge>
                    <Badge
                        variant={queues.unscheduledReady.length > 0 ? 'info' : 'neutral'}
                        size="xs"
                        className="badge-soft font-mono"
                    >
                        {queues.unscheduledReady.length} ready
                    </Badge>
                    <Badge variant="ghost" size="xs" className="font-mono">
                        {timeZone}
                    </Badge>
                </div>
                <span className="kk-desk-hint font-mono">Drag or pick an Unscheduled item below → drop onto a day</span>
            </div>
            <Card variant="bordered" className="card-border bg-base-100 shadow-sm kk-desk-schedule-canvas">
                <CardBody>
                    <div className="kk-desk-calendar-head">
                        <div className="kk-desk-calendar-title">
                            <div ref={pickerRef} className={`dropdown${pickerOpen ? ' dropdown-open' : ''}`}>
                                <button
                                    type="button"
                                    className="btn btn-sm btn-ghost kk-desk-month-trigger"
                                    aria-haspopup="dialog"
                                    aria-expanded={pickerOpen}
                                    onClick={togglePicker}
                                >
                                    <CalendarIcon />
                                    <h3 className="kk-desk-month-heading">{grid.label}</h3>
                                    <ChevronDownIcon />
                                </button>
                                {pickerOpen ? (
                                    <div
                                        role="dialog"
                                        aria-label="Jump to date"
                                        className="dropdown-content card card-border bg-base-100 shadow-md kk-desk-mini-cal"
                                    >
                                        <div className="kk-desk-mini-cal-head">
                                            <button
                                                type="button"
                                                className="btn btn-ghost btn-xs kk-desk-btn-circle"
                                                aria-label="Previous month"
                                                onClick={() => setPickerCursor(shiftCursor(pickerCursor, -1))}
                                            >
                                                ‹
                                            </button>
                                            <span className="kk-desk-mini-cal-title">{miniGrid.label}</span>
                                            <button
                                                type="button"
                                                className="btn btn-ghost btn-xs kk-desk-btn-circle"
                                                aria-label="Next month"
                                                onClick={() => setPickerCursor(shiftCursor(pickerCursor, 1))}
                                            >
                                                ›
                                            </button>
                                        </div>
                                        <fieldset className="kk-desk-fieldset kk-desk-mini-cal-grid">
                                            <legend className="sr-only">Mini calendar days</legend>
                                            {miniGrid.weekdayLabels.map((label) => (
                                                <span key={label} className="kk-desk-mini-cal-dow">
                                                    {label.slice(0, 2)}
                                                </span>
                                            ))}
                                            {miniGrid.weeks.flat().map((cell) => {
                                                const isSelected = focusDay === cell.key;
                                                const hasDot = cell.events.length > 0 || cell.streak;
                                                const btnClass = [
                                                    'btn',
                                                    'btn-xs',
                                                    'kk-desk-btn-circle',
                                                    'kk-desk-mini-day',
                                                    cell.isToday
                                                        ? 'btn-primary'
                                                        : isSelected
                                                          ? 'btn-outline btn-primary'
                                                          : 'btn-ghost',
                                                    cell.inMonth ? '' : 'is-outside',
                                                ]
                                                    .filter((name) => name !== '')
                                                    .join(' ');
                                                return (
                                                    <button
                                                        key={cell.key}
                                                        type="button"
                                                        className={btnClass}
                                                        aria-label={`Jump to ${cell.key}`}
                                                        aria-pressed={isSelected}
                                                        onClick={() => jumpToDay(cell.key)}
                                                    >
                                                        <span>{cell.day}</span>
                                                        {hasDot ? (
                                                            <span
                                                                className={`status kk-desk-mini-dot ${
                                                                    cell.events.length > 0
                                                                        ? 'kk-desk-status-info'
                                                                        : 'kk-desk-status-primary'
                                                                }`}
                                                                aria-hidden="true"
                                                            />
                                                        ) : null}
                                                    </button>
                                                );
                                            })}
                                        </fieldset>
                                        <div className="kk-desk-mini-cal-foot">
                                            <Button
                                                variant="ghost"
                                                size="xs"
                                                onClick={() => {
                                                    moveCursor(cursorOf(Date.now()));
                                                    setPickerOpen(false);
                                                }}
                                            >
                                                Jump to today
                                            </Button>
                                        </div>
                                    </div>
                                ) : null}
                            </div>

                            <fieldset className="kk-desk-fieldset join kk-desk-join-group kk-desk-view-toggle">
                                <legend className="sr-only">Calendar zoom</legend>
                                {SCHEDULE_VIEW_MODES.map((mode) => (
                                    <Button
                                        key={mode}
                                        variant={view === mode ? 'primary' : 'ghost'}
                                        size="xs"
                                        className="join-item"
                                        aria-pressed={view === mode}
                                        onClick={() => setView(mode)}
                                    >
                                        {SCHEDULE_VIEW_LABELS[mode]}
                                    </Button>
                                ))}
                            </fieldset>

                            <fieldset className="kk-desk-fieldset kk-desk-schedule-filters">
                                <legend className="sr-only">Format filter</legend>
                                {SCHEDULE_FORMAT_FILTERS.map((chip) => (
                                    <Button
                                        key={chip.id}
                                        variant={filter === chip.id ? 'primary' : 'ghost'}
                                        size="xs"
                                        className={filter === chip.id ? '' : 'kk-desk-chip-idle'}
                                        aria-pressed={filter === chip.id}
                                        onClick={() => setFilter(chip.id)}
                                    >
                                        {chip.label}
                                    </Button>
                                ))}
                            </fieldset>
                        </div>

                        <div className="join kk-desk-join-group kk-desk-nav-group">
                            <Button
                                variant="ghost"
                                size="xs"
                                className="join-item"
                                onClick={() => moveCursor(shiftCursor(cursor, -1))}
                            >
                                ← Prev
                            </Button>
                            <Button
                                variant="ghost"
                                size="xs"
                                className={`join-item${isCurrentMonth ? '' : ' kk-desk-today-return'}`}
                                onClick={() => moveCursor(cursorOf(Date.now()))}
                            >
                                Today
                            </Button>
                            <Button
                                variant="ghost"
                                size="xs"
                                className="join-item"
                                onClick={() => moveCursor(shiftCursor(cursor, 1))}
                            >
                                Next →
                            </Button>
                        </div>
                    </div>

                    {pickedEntry === null ? null : (
                        <div role="status" className="alert alert-soft kk-desk-alert-primary kk-desk-pick-banner">
                            <span>
                                Scheduling <strong>{pickedEntry.title}</strong> — click a day&apos;s <code>set</code>{' '}
                                button or drop onto a day cell to assign its publish date.
                            </span>
                            <Button variant="ghost" size="xs" onClick={() => setPicked(null)}>
                                Cancel
                            </Button>
                        </div>
                    )}

                    <div className="kk-desk-calendar-wrap">
                        {/* A calendar IS a table: seven columns, one row per week. Keeping it a real
                            `table` gives screen readers the row/column headers for free. */}
                        <table className="kk-desk-month">
                            <thead>
                                <tr>
                                    {grid.weekdayLabels.map((label, dayIndex) => (
                                        <th
                                            key={label}
                                            scope="col"
                                            className={dayIndex >= 5 ? 'is-weekend' : undefined}
                                        >
                                            {label}
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {grid.weeks.map((week) => (
                                    <tr key={week[0]?.key ?? 'week'}>
                                        {week.map((cell, dayIndex) => (
                                            <td
                                                key={cell.key}
                                                className={cellClass(cell, dayIndex)}
                                                data-day={cell.key}
                                                onDragOver={(event) => {
                                                    if (!canMutate || picked === null || !cell.inMonth) return;
                                                    event.preventDefault();
                                                }}
                                                onDrop={(event) => {
                                                    event.preventDefault();
                                                    if (!canMutate || picked === null || !cell.inMonth) return;
                                                    void schedule(picked, cell.key);
                                                }}
                                            >
                                                <div className="kk-desk-day-cell">
                                                    <div className="kk-desk-day-no">
                                                        <span
                                                            className={
                                                                cell.isToday
                                                                    ? 'badge badge-primary badge-sm kk-desk-today-badge'
                                                                    : 'kk-desk-day-num'
                                                            }
                                                        >
                                                            {cell.day}
                                                        </span>
                                                        {cell.streak ? (
                                                            <span
                                                                role="img"
                                                                aria-label="capture day"
                                                                className="tooltip tooltip-left kk-desk-streak-tip"
                                                                data-tip="Capture streak day"
                                                            >
                                                                <span className="status kk-desk-status-primary" />
                                                            </span>
                                                        ) : null}
                                                    </div>
                                                    {canMutate && picked !== null && cell.inMonth ? (
                                                        // The keyboard/touch path for the same drop: a real
                                                        // button, so the cell keeps its `td` semantics.
                                                        <button
                                                            type="button"
                                                            className="btn btn-xs btn-outline btn-primary kk-desk-day-slot"
                                                            aria-label={`Schedule the picked item on ${cell.key}`}
                                                            onClick={() => void schedule(picked, cell.key)}
                                                        >
                                                            set
                                                        </button>
                                                    ) : null}
                                                    <div className="kk-desk-events">
                                                        {cell.events.map((entry) => (
                                                            <article
                                                                key={entry.id}
                                                                className={`kk-desk-event is-${entry.format}${entry.published ? ' is-published' : ''}`}
                                                                data-event-day={entry.day}
                                                            >
                                                                <div className="kk-desk-event-meta">
                                                                    <span className="kk-desk-event-time font-mono">
                                                                        {entry.time}
                                                                    </span>
                                                                    <Badge
                                                                        variant={FORMAT_BADGE_VARIANT[entry.format]}
                                                                        size="xs"
                                                                        className="badge-soft"
                                                                    >
                                                                        {entry.formatLabel}
                                                                    </Badge>
                                                                    <Badge
                                                                        variant={entry.published ? 'success' : 'ghost'}
                                                                        size="xs"
                                                                        className={entry.published ? 'badge-soft' : ''}
                                                                    >
                                                                        {entry.stageLabel}
                                                                    </Badge>
                                                                </div>
                                                                <div className="kk-desk-event-body">
                                                                    <button
                                                                        type="button"
                                                                        className="kk-desk-event-open"
                                                                        draggable={canMutate && entry.draggable}
                                                                        onDragStart={(event) => {
                                                                            // Firefox starts no drag without a payload.
                                                                            event.dataTransfer.setData(
                                                                                'text/plain',
                                                                                entry.id,
                                                                            );
                                                                            if (canMutate) setPicked(entry.id);
                                                                        }}
                                                                        onDragEnd={() => setPicked(null)}
                                                                        onClick={(clickEvent) => {
                                                                            clickEvent.stopPropagation();
                                                                            props.onOpen(entry.id);
                                                                        }}
                                                                    >
                                                                        {entry.title}
                                                                    </button>
                                                                    {entry.published || !canMutate ? null : (
                                                                        <button
                                                                            type="button"
                                                                            className="btn btn-ghost btn-xs kk-desk-event-clear"
                                                                            aria-label={`Clear the slot for ${entry.title}`}
                                                                            onClick={(clickEvent) => {
                                                                                clickEvent.stopPropagation();
                                                                                void schedule(entry.id, null);
                                                                            }}
                                                                        >
                                                                            ×
                                                                        </button>
                                                                    )}
                                                                </div>
                                                            </article>
                                                        ))}
                                                    </div>
                                                </div>
                                            </td>
                                        ))}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    <div className="kk-desk-legend">
                        <div className="kk-desk-legend-items">
                            <span className="kk-desk-legend-item">
                                <span className="status kk-desk-status-primary" aria-hidden="true" />
                                Capture streak day
                            </span>
                            <span className="kk-desk-legend-item">
                                <span className="status kk-desk-status-info" aria-hidden="true" />
                                Scheduled
                            </span>
                            <span className="kk-desk-legend-item">
                                <span className="status kk-desk-status-success" aria-hidden="true" />
                                Published
                            </span>
                        </div>
                        <small className="font-mono">Click any event card to open Studio or Publish Center</small>
                    </div>
                </CardBody>
            </Card>

            <aside className="kk-desk-rail" aria-label="Publish rail">
                <Card variant="bordered" className="card-border bg-base-100 shadow-sm kk-desk-dock-card">
                    <CardBody>
                        <div className="kk-desk-dock-head">
                            <div className="kk-desk-dock-title">
                                <h3>Up Next Queue</h3>
                                <Badge
                                    variant={queues.upNext.length > 0 ? 'primary' : 'neutral'}
                                    size="sm"
                                    className="badge-soft"
                                >
                                    {queues.upNext.length}
                                </Badge>
                            </div>
                            <small className="font-mono">Soonest first</small>
                        </div>
                        {queues.upNext.length === 0 ? (
                            <EmptyState testId="no-up-next">Nothing is slotted yet.</EmptyState>
                        ) : (
                            <ul className="list kk-desk-rail-list kk-desk-dock-list">
                                {queues.upNext.map((entry) => (
                                    <li
                                        key={entry.id}
                                        className="list-row kk-desk-dock-item"
                                        data-picked={picked === entry.id ? 'true' : undefined}
                                    >
                                        <div className="list-col-grow kk-desk-dock-content">
                                            <div className="kk-desk-dock-meta">
                                                <span className="font-mono">
                                                    {entry.day} · {entry.time}
                                                </span>
                                                <Badge
                                                    variant={FORMAT_BADGE_VARIANT[entry.format]}
                                                    size="xs"
                                                    className="badge-soft"
                                                >
                                                    {entry.formatLabel}
                                                </Badge>
                                            </div>
                                            <button
                                                type="button"
                                                className="kk-desk-dock-open"
                                                draggable={canMutate}
                                                onDragStart={(event) => {
                                                    event.dataTransfer.setData('text/plain', entry.id);
                                                    if (canMutate) setPicked(entry.id);
                                                }}
                                                onDragEnd={() => setPicked(null)}
                                                aria-pressed={picked === entry.id}
                                                onClick={() => pick(entry.id)}
                                            >
                                                {entry.title}
                                            </button>
                                        </div>
                                        <Button
                                            variant="ghost"
                                            size="xs"
                                            aria-label={`Open ${entry.title}`}
                                            onClick={() => props.onOpen(entry.id)}
                                        >
                                            Open
                                        </Button>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </CardBody>
                </Card>

                <Card variant="bordered" className="card-border bg-base-100 shadow-sm kk-desk-dock-card">
                    <CardBody>
                        <div className="kk-desk-dock-head">
                            <div className="kk-desk-dock-title">
                                <h3>Unscheduled Ready</h3>
                                <Badge
                                    variant={queues.unscheduledReady.length > 0 ? 'primary' : 'neutral'}
                                    size="sm"
                                    className="badge-soft"
                                >
                                    {queues.unscheduledReady.length}
                                </Badge>
                            </div>
                            <small className="font-mono">Drag onto a day or Pick → click a day</small>
                        </div>
                        {queues.unscheduledReady.length === 0 ? (
                            <EmptyState testId="no-unscheduled">Everything has a slot.</EmptyState>
                        ) : (
                            <ul className="list kk-desk-rail-list kk-desk-dock-list">
                                {queues.unscheduledReady.map((entry) => (
                                    <li
                                        key={entry.id}
                                        className="list-row kk-desk-dock-item"
                                        data-picked={picked === entry.id ? 'true' : undefined}
                                    >
                                        <div className="list-col-grow kk-desk-dock-content">
                                            <div className="kk-desk-dock-meta">
                                                <Badge
                                                    variant={FORMAT_BADGE_VARIANT[entry.format]}
                                                    size="xs"
                                                    className="badge-soft"
                                                >
                                                    {entry.formatLabel}
                                                </Badge>
                                                <Badge
                                                    variant={picked === entry.id ? 'primary' : 'neutral'}
                                                    size="xs"
                                                    className="badge-soft"
                                                >
                                                    {picked === entry.id ? 'Picked' : 'Ready'}
                                                </Badge>
                                            </div>
                                            <button
                                                type="button"
                                                className="kk-desk-dock-open"
                                                draggable={canMutate}
                                                onDragStart={(event) => {
                                                    event.dataTransfer.setData('text/plain', entry.id);
                                                    if (canMutate) setPicked(entry.id);
                                                }}
                                                onDragEnd={() => setPicked(null)}
                                                aria-pressed={picked === entry.id}
                                                onClick={() => pick(entry.id)}
                                            >
                                                {entry.title}
                                            </button>
                                        </div>
                                        <Button
                                            variant="ghost"
                                            size="xs"
                                            aria-label={`Open ${entry.title}`}
                                            onClick={() => props.onOpen(entry.id)}
                                        >
                                            Open
                                        </Button>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </CardBody>
                </Card>
            </aside>
        </section>
    );
}
