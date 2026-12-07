import { Card, CardBody, EmptyState } from '@gobing-ai/spur/board/ui';
import { useState } from 'react';
import { type DeskViewItem, monthGrid, scheduleRail, stageOf } from './view';

/**
 * Schedule — the monthly calendar beside the publish rail (G864/0508 R3).
 *
 * The grid comes from `monthGrid` (whole Monday-first weeks, streak dots on capture days) and the
 * rail from `scheduleRail` (oldest `ready` first as Up next, everything unpublishable as
 * Unscheduled). Both open the item in Studio; nothing here mutates.
 */

/** What the Schedule panel needs from the shell. */
export interface SchedulePanelProps {
    items: readonly DeskViewItem[];
    onOpen: (id: string) => void;
}

/** Whether an item carries a calendar slot: staged `ready` or already `published`. */
function isScheduled(item: DeskViewItem): boolean {
    const stage = stageOf(item);
    return stage === 'ready' || stage === 'published';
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
                                        ]
                                            .filter((name) => name !== '')
                                            .join(' ')}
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
                                        {cell.items.map((item) => (
                                            <button
                                                key={item.id}
                                                type="button"
                                                className="kk-desk-pill"
                                                onClick={() => props.onOpen(item.id)}
                                            >
                                                {item.title === '' ? '(untitled)' : item.title}
                                            </button>
                                        ))}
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
                                    <li key={item.id}>
                                        <button type="button" onClick={() => props.onOpen(item.id)}>
                                            {item.title === '' ? '(untitled)' : item.title}
                                        </button>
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
                                    <li key={item.id}>
                                        <button type="button" onClick={() => props.onOpen(item.id)}>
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
