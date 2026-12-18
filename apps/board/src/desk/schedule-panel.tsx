import { Badge, Button, Card, CardBody, EmptyState } from '@gobing-ai/spur/board/ui';
import { useState } from 'react';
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
import type { DeskOutputFilter, DeskViewItem } from './view';

/**
 * Schedule — the full-width Editorial Schedule calendar and queue dock (0561 R3, ADR-069 amendment
 * 2026-12-17; anchored to `docs/design/prototypes/kk-desk/ops-schedule-insights-brand.html`).
 *
 * The geometry lives in `schedule-view.ts` (`buildScheduleGrid`, `buildScheduleQueues`); this file
 * only draws it. The calendar is a real seven-column `table.kk-desk-month` (Mon–Sun, at least five
 * weeks), with the Up Next / Unscheduled Ready dock in a horizontal two-column `.kk-desk-rail`
 * directly beneath it so the calendar keeps the full desktop width. Pills sit on
 * `scheduled_at`/`published_at` — a published card is a record, not a plan: it never drags and has
 * no clear button. Dragging a dock entry onto a day (or picking it and clicking the day's `set`
 * button) writes the slot through the shell's guarded mutation seam.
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

/** The Schedule tab. */
export function SchedulePanel(props: SchedulePanelProps) {
    const [cursor, setCursor] = useState<ScheduleCursor>(() => cursorOf(Date.now()));
    const [view, setView] = useState<ScheduleViewMode>('month');
    const [filter, setFilter] = useState<DeskOutputFilter>('all');
    /** The item picked up from the dock — for a drag, and for the click-to-schedule fallback. */
    const [picked, setPicked] = useState<string | null>(null);
    const canMutate = props.disabled !== true && props.onSchedule !== undefined;

    const grid = buildScheduleGrid({
        year: cursor.year,
        month: cursor.month,
        items: props.items,
        view,
        filter,
        focusDay: focusDayFor(cursor),
    });
    const queues = buildScheduleQueues(props.items);
    const cellClass = (cell: (typeof grid.weeks)[number][number]): string =>
        [
            'kk-desk-day',
            cell.inMonth ? '' : 'is-outside',
            cell.isToday ? 'is-today' : '',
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

    return (
        <section aria-label="Schedule" className={`kk-desk-schedule${view === 'week' ? ' is-week-focus' : ''}`}>
            <Card variant="bordered" className="kk-desk-schedule-canvas">
                <CardBody>
                    <div className="kk-desk-calendar-head">
                        <div className="kk-desk-calendar-title">
                            <h3>{grid.label}</h3>
                            <fieldset className="kk-desk-toggle kk-desk-view-toggle">
                                <legend>Calendar zoom</legend>
                                {SCHEDULE_VIEW_MODES.map((mode) => (
                                    <Button
                                        key={mode}
                                        variant={view === mode ? 'primary' : 'ghost'}
                                        size="xs"
                                        aria-pressed={view === mode}
                                        onClick={() => setView(mode)}
                                    >
                                        {SCHEDULE_VIEW_LABELS[mode]}
                                    </Button>
                                ))}
                            </fieldset>
                            <fieldset className="kk-desk-toggle kk-desk-schedule-filters">
                                <legend>Format filter</legend>
                                {SCHEDULE_FORMAT_FILTERS.map((chip) => (
                                    <Button
                                        key={chip.id}
                                        variant={filter === chip.id ? 'primary' : 'ghost'}
                                        size="xs"
                                        aria-pressed={filter === chip.id}
                                        onClick={() => setFilter(chip.id)}
                                    >
                                        {chip.label}
                                    </Button>
                                ))}
                            </fieldset>
                        </div>
                        <div className="kk-desk-actions">
                            <Button variant="ghost" size="xs" onClick={() => setCursor(shiftCursor(cursor, -1))}>
                                ← Prev
                            </Button>
                            <Button variant="ghost" size="xs" onClick={() => setCursor(cursorOf(Date.now()))}>
                                Today
                            </Button>
                            <Button variant="ghost" size="xs" onClick={() => setCursor(shiftCursor(cursor, 1))}>
                                Next →
                            </Button>
                        </div>
                    </div>
                    {pickedEntry === null ? null : (
                        <div role="status" className="kk-desk-pick-banner">
                            <span>
                                📌 Scheduling <strong>{pickedEntry.title}</strong> — click a day&apos;s <code>set</code>{' '}
                                button below to assign its publish date.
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
                                    {grid.weekdayLabels.map((label) => (
                                        <th key={label} scope="col">
                                            {label}
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {grid.weeks.map((week) => (
                                    <tr key={week[0]?.key ?? 'week'}>
                                        {week.map((cell) => (
                                            <td
                                                key={cell.key}
                                                className={cellClass(cell)}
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
                                                <span className="kk-desk-day-no">
                                                    <span>{cell.day}</span>
                                                    {cell.streak ? (
                                                        <span
                                                            role="img"
                                                            aria-label="capture day"
                                                            className="kk-desk-streak-dot"
                                                        />
                                                    ) : null}
                                                </span>
                                                {canMutate && picked !== null && cell.inMonth ? (
                                                    // The keyboard/touch path for the same drop: a real
                                                    // button, so the cell keeps its `td` semantics.
                                                    <button
                                                        type="button"
                                                        className="kk-desk-day-slot"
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
                                                                <span className="kk-desk-event-time">{entry.time}</span>
                                                                <Badge variant="primary" size="xs">
                                                                    {entry.formatLabel}
                                                                </Badge>
                                                                <Badge
                                                                    variant={entry.published ? 'secondary' : 'neutral'}
                                                                    size="xs"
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
                                                                        className="kk-desk-event-clear"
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
                                            </td>
                                        ))}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <div className="kk-desk-legend">
                        <span className="kk-desk-legend-dot is-streak" /> Capture streak day
                        <span className="kk-desk-legend-dot is-scheduled" /> Scheduled
                        <span className="kk-desk-legend-dot is-published" /> Published
                        <small>Click any event card to open Studio or Publish Center</small>
                    </div>
                </CardBody>
            </Card>

            <aside className="kk-desk-rail" aria-label="Publish rail">
                <Card variant="bordered">
                    <CardBody>
                        <div className="kk-desk-dock-head">
                            <h3>Up Next Queue ({queues.upNext.length})</h3>
                            <small>Soonest first</small>
                        </div>
                        {queues.upNext.length === 0 ? (
                            <p className="kk-desk-hint">Nothing is slotted yet.</p>
                        ) : (
                            <ul className="kk-desk-rail-list kk-desk-dock-grid">
                                {queues.upNext.map((entry) => (
                                    <li
                                        key={entry.id}
                                        className="kk-desk-dock-item"
                                        data-picked={picked === entry.id ? 'true' : undefined}
                                    >
                                        <div className="kk-desk-dock-meta">
                                            <span>
                                                {entry.day} · {entry.time}
                                            </span>
                                            <Badge variant="neutral" size="xs">
                                                {entry.formatLabel}
                                            </Badge>
                                        </div>
                                        <div className="kk-desk-dock-row">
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
                                            <button
                                                type="button"
                                                className="kk-desk-dock-link"
                                                aria-label={`Open ${entry.title}`}
                                                onClick={() => props.onOpen(entry.id)}
                                            >
                                                Open
                                            </button>
                                        </div>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </CardBody>
                </Card>
                <Card variant="bordered">
                    <CardBody>
                        <div className="kk-desk-dock-head">
                            <h3>Unscheduled Ready ({queues.unscheduledReady.length})</h3>
                            <small>Drag onto a day or Pick → click a day</small>
                        </div>
                        {queues.unscheduledReady.length === 0 ? (
                            <EmptyState testId="no-unscheduled">Everything has a slot.</EmptyState>
                        ) : (
                            <ul className="kk-desk-rail-list kk-desk-dock-grid">
                                {queues.unscheduledReady.map((entry) => (
                                    <li
                                        key={entry.id}
                                        className="kk-desk-dock-item"
                                        data-picked={picked === entry.id ? 'true' : undefined}
                                    >
                                        <div className="kk-desk-dock-meta">
                                            <span>{entry.formatLabel}</span>
                                            <Badge variant={picked === entry.id ? 'primary' : 'neutral'} size="xs">
                                                {picked === entry.id ? 'Picked' : 'Ready'}
                                            </Badge>
                                        </div>
                                        <div className="kk-desk-dock-row">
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
                                            <button
                                                type="button"
                                                className="kk-desk-dock-link"
                                                aria-label={`Open ${entry.title}`}
                                                onClick={() => props.onOpen(entry.id)}
                                            >
                                                Open
                                            </button>
                                        </div>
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
