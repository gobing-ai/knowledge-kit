import { Badge, Card, CardBody, EmptyState } from '@gobing-ai/spur/board/ui';
import { useState } from 'react';
import { type DeskViewItem, dayKey, monthGrid, scheduleDayOf, scheduleRail, stageOf } from './view';

/**
 * Schedule — the monthly calendar beside the publish rail (G864/0508 R3; interactive in G868 R3).
 *
 * The grid comes from `monthGrid` (whole Monday-first weeks, streak dots on capture days) and the
 * rail from `scheduleRail` (soonest `scheduled_at` first as Up next, everything else as
 * Unscheduled). Pills sit on `scheduled_at`/`published_at` — a published pill is a record, not a
 * plan. Dragging a rail entry onto a day (or clicking a day with an entry selected) writes the slot
 * through the shell's guarded mutation seam; published pills are inert.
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

/** True when the item has a slot or a publication day — the only items a calendar day shows. */
function isScheduled(item: DeskViewItem): boolean {
    const slotted = (value: string | null | undefined): boolean =>
        value !== null && value !== undefined && value !== '';
    return slotted(item.scheduledAt) || slotted(item.publishedAt);
}

/** A published pill records history; it is never dragged onto another day. */
function isPublished(item: DeskViewItem): boolean {
    const published = item.publishedAt;
    return stageOf(item) === 'published' || (published !== null && published !== undefined && published !== '');
}

/** The month cursor: year plus zero-based month, matching `monthGrid`. */
interface MonthCursor {
    year: number;
    month: number;
}

function cursorOf(timestamp: number): MonthCursor {
    const date = new Date(timestamp);
    return { year: date.getFullYear(), month: date.getMonth() };
}

function shift(cursor: MonthCursor, delta: number): MonthCursor {
    const date = new Date(cursor.year, cursor.month + delta, 1);
    return { year: date.getFullYear(), month: date.getMonth() };
}

/** The Schedule tab. */
export function SchedulePanel(props: SchedulePanelProps) {
    const [cursor, setCursor] = useState<MonthCursor>(() => cursorOf(Date.now()));
    /** The item picked up from the rail — for a drag, and for the click-to-schedule fallback. */
    const [picked, setPicked] = useState<string | null>(null);
    const canMutate = props.disabled !== true && props.onSchedule !== undefined;

    const slot = async (id: string, key: string | null): Promise<void> => {
        if (!canMutate) return;
        await props.onSchedule?.(id, key);
        setPicked(null);
    };
    // The grid is built from every item so the streak dots count every capture day, then the pills
    // are narrowed to the publishable items — the rest are the rail's job.
    const month = monthGrid(cursor.year, cursor.month, props.items);
    const weeks = month.weeks.map((week) => week.map((cell) => ({ ...cell, items: cell.items.filter(isScheduled) })));
    const rail = scheduleRail(props.items);

    return (
        <section aria-label="Schedule" className="kk-desk-schedule">
            <div className="kk-desk-calendar-wrap">
                <header className="kk-desk-calendar-head">
                    <button type="button" className="btn btn-ghost btn-xs" onClick={() => setCursor(shift(cursor, -1))}>
                        ← Prev
                    </button>
                    <h3>{month.label}</h3>
                    <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={() => setCursor(cursorOf(Date.now()))}
                    >
                        Today
                    </button>
                    <button type="button" className="btn btn-ghost btn-xs" onClick={() => setCursor(shift(cursor, 1))}>
                        Next →
                    </button>
                </header>
                {/* A calendar IS a table: seven columns, one row per week. Keeping it a real
                    `table` gives screen readers the row/column headers for free. */}
                <table className="kk-desk-month">
                    <thead>
                        <tr>
                            {month.weekdayLabels.map((label) => (
                                <th key={label} scope="col">
                                    {label}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {weeks.map((week) => (
                            <tr key={week[0]?.key ?? 'week'}>
                                {week.map((cell) => (
                                    <td
                                        key={cell.key}
                                        className={[
                                            'kk-desk-day',
                                            cell.inMonth ? '' : 'is-outside',
                                            cell.isToday ? 'is-today' : '',
                                            picked === null ? '' : 'is-drop-target',
                                        ]
                                            .filter((name) => name !== '')
                                            .join(' ')}
                                        data-day={cell.key}
                                        onDragOver={(event) => {
                                            if (!canMutate || picked === null) return;
                                            event.preventDefault();
                                        }}
                                        onDrop={(event) => {
                                            event.preventDefault();
                                            if (!canMutate || picked === null) return;
                                            void slot(picked, cell.key);
                                        }}
                                    >
                                        <span className="kk-desk-day-no">
                                            {cell.day}
                                            {cell.streak ? (
                                                <span
                                                    role="img"
                                                    aria-label="capture day"
                                                    className="kk-desk-streak-dot"
                                                />
                                            ) : null}
                                        </span>
                                        {canMutate && picked !== null ? (
                                            // The keyboard/touch path for the same drop: a real button,
                                            // so the cell keeps its `td` semantics (G868 R3 a11y).
                                            <button
                                                type="button"
                                                className="kk-desk-day-slot"
                                                aria-label={`Schedule the picked item on ${cell.key}`}
                                                onClick={() => void slot(picked, cell.key)}
                                            >
                                                set
                                            </button>
                                        ) : null}
                                        {cell.items.map((item) => {
                                            const published = isPublished(item);
                                            return (
                                                <span
                                                    key={item.id}
                                                    className="kk-desk-pill"
                                                    data-scheduled={dayKey(scheduleDayOf(item))}
                                                >
                                                    {/* The drag handle is the pill's own button: a
                                                        static span carrying drag handlers is exactly
                                                        what `noStaticElementInteractions` refuses. */}
                                                    <button
                                                        type="button"
                                                        draggable={canMutate}
                                                        onDragStart={(event) => {
                                                            // Firefox starts no drag without a payload.
                                                            event.dataTransfer.setData('text/plain', item.id);
                                                            if (canMutate) setPicked(item.id);
                                                        }}
                                                        onDragEnd={() => setPicked(null)}
                                                        onClick={(event) => {
                                                            event.stopPropagation();
                                                            props.onOpen(item.id);
                                                        }}
                                                    >
                                                        {item.title === '' ? '(untitled)' : item.title}
                                                    </button>
                                                    <Badge variant={published ? 'secondary' : 'primary'} size="xs">
                                                        {published ? 'published' : dayKey(scheduleDayOf(item))}
                                                    </Badge>
                                                    {published || !canMutate ? null : (
                                                        <button
                                                            type="button"
                                                            className="kk-desk-pill-clear"
                                                            aria-label={`Clear the slot for ${item.title}`}
                                                            onClick={(event) => {
                                                                event.stopPropagation();
                                                                void slot(item.id, null);
                                                            }}
                                                        >
                                                            ×
                                                        </button>
                                                    )}
                                                </span>
                                            );
                                        })}
                                    </td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            <aside className="kk-desk-rail" aria-label="Publish rail">
                <Card variant="bordered">
                    <CardBody>
                        <h3>Up next</h3>
                        {rail.upNext.length === 0 ? (
                            <p className="kk-desk-hint">Nothing is staged ready.</p>
                        ) : (
                            <ul className="kk-desk-rail-list">
                                {rail.upNext.map((item) => (
                                    <li
                                        key={item.id}
                                        draggable={canMutate}
                                        onDragStart={(event) => {
                                            // Firefox starts no drag without a payload.
                                            event.dataTransfer.setData('text/plain', item.id);
                                            if (canMutate) setPicked(item.id);
                                        }}
                                        onDragEnd={() => setPicked(null)}
                                        data-picked={picked === item.id ? 'true' : undefined}
                                    >
                                        <button
                                            type="button"
                                            aria-pressed={picked === item.id}
                                            onClick={() => (picked === item.id ? setPicked(null) : setPicked(item.id))}
                                        >
                                            {item.title === '' ? '(untitled)' : item.title}
                                        </button>
                                        <small>{dayKey(scheduleDayOf(item))}</small>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </CardBody>
                </Card>
                <Card variant="bordered">
                    <CardBody>
                        <h3>Unscheduled</h3>
                        {rail.unscheduled.length === 0 ? (
                            <EmptyState testId="no-unscheduled">Everything has a slot.</EmptyState>
                        ) : (
                            <ul className="kk-desk-rail-list">
                                {rail.unscheduled.map((item) => (
                                    <li
                                        key={item.id}
                                        draggable={canMutate}
                                        onDragStart={(event) => {
                                            // Firefox starts no drag without a payload.
                                            event.dataTransfer.setData('text/plain', item.id);
                                            if (canMutate) setPicked(item.id);
                                        }}
                                        onDragEnd={() => setPicked(null)}
                                        data-picked={picked === item.id ? 'true' : undefined}
                                    >
                                        <button
                                            type="button"
                                            aria-pressed={picked === item.id}
                                            onClick={() => (picked === item.id ? setPicked(null) : setPicked(item.id))}
                                        >
                                            {item.title === '' ? '(untitled)' : item.title}
                                        </button>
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
