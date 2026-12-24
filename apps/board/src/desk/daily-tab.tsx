/**
 * G88/0565 R3 — the Daily AI News interim tab: a date picker over `/api/days` feeding `<RunConsole>`.
 *
 * Defaults to the newest recorded day, refetches the selected day while its run is non-terminal
 * (`ACTIVE_POLL_MS`), and keeps the picker usable when one day fails to load (R6).
 */
import { Diagnostic, EmptyState, Loading } from '@gobing-ai/spur/board/ui';
import { useCallback, useEffect, useState } from 'react';
import type { DaySummary } from '../contracts';
import type { BoardClient } from '../shared/api';
import { ACTIVE_POLL_MS } from '../shared/refresh';
import { RunConsole } from './console-panel';
import { consoleRefreshes, fromDailyDigest, latestDay, type RunConsoleModel, recentDayRange } from './console-view';

export function DailyTab(props: {
    client: BoardClient;
    day?: string;
    /** The Desk-wide lock (R6): withholds launch buttons even when the day's own plane is on. */
    disabled: boolean;
    onSelectDay: (day: string) => void;
}) {
    const { client, onSelectDay } = props;
    const [days, setDays] = useState<DaySummary[] | null>(null);
    const [listError, setListError] = useState<string | null>(null);
    const [model, setModel] = useState<RunConsoleModel | null>(null);
    const [dayError, setDayError] = useState<string | null>(null);

    useEffect(() => {
        const { from, until } = recentDayRange(new Date());
        client
            .days(from, until)
            .then((rows) => {
                setDays([...rows].sort((left, right) => right.day.localeCompare(left.day)));
                setListError(null);
            })
            .catch((cause: unknown) => setListError(cause instanceof Error ? cause.message : String(cause)));
    }, [client]);

    const selected = props.day ?? (days === null ? null : latestDay(days));

    const load = useCallback(async () => {
        if (selected === null) return;
        try {
            setModel(fromDailyDigest(await client.day(selected)));
            setDayError(null);
        } catch (cause) {
            setModel(null);
            setDayError(cause instanceof Error ? cause.message : String(cause));
        }
    }, [client, selected]);

    useEffect(() => {
        setModel(null);
        void load();
    }, [load]);

    const refreshing = consoleRefreshes(model);
    useEffect(() => {
        if (!refreshing) return;
        const timer = setInterval(() => void load(), ACTIVE_POLL_MS);
        return () => clearInterval(timer);
    }, [load, refreshing]);

    return (
        <div className="flex flex-col gap-3" data-testid="desk-daily-tab">
            <div className="flex flex-wrap items-center gap-2">
                <label className="text-sm" htmlFor="desk-daily-day">
                    Day
                </label>
                <select
                    id="desk-daily-day"
                    className="select select-sm select-bordered"
                    value={selected ?? ''}
                    disabled={days === null || days.length === 0}
                    onChange={(event) => onSelectDay(event.target.value)}
                >
                    {selected !== null && !days?.some((row) => row.day === selected) ? (
                        <option value={selected}>{selected}</option>
                    ) : null}
                    {(days ?? []).map((row) => (
                        <option key={row.day} value={row.day}>
                            {row.day} · {row.status}
                        </option>
                    ))}
                </select>
            </div>
            {listError === null ? null : (
                <Diagnostic tone="warning" title="Could not list recent days" detail={listError} />
            )}
            {days !== null && days.length === 0 && props.day === undefined ? (
                <EmptyState>No daily runs in the last 31 days.</EmptyState>
            ) : null}
            {dayError === null ? null : (
                <Diagnostic
                    tone="warning"
                    title={`Could not load ${selected ?? 'the day'}`}
                    detail={dayError}
                    hint="Pick another day; the list above stays usable."
                />
            )}
            {model === null ? (
                selected !== null && dayError === null ? (
                    <Loading />
                ) : null
            ) : (
                <RunConsole
                    client={client}
                    model={props.disabled ? { ...model, actionsEnabled: false } : model}
                    onChanged={() => void load()}
                />
            )}
        </div>
    );
}
