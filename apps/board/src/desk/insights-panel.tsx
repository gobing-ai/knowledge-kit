import { Badge, Button, Card, CardBody, EmptyState } from '@gobing-ai/spur/board/ui';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import type { DeskChannelRow, DeskClient } from './client';
import {
    type AccountCard,
    channelCards,
    csvImportBody,
    type DeskViewItem,
    type DeskViewMetric,
    dailyViewBuckets,
    type ManualMetricForm,
    manualMetricPayload,
    metricsInWindow,
    OUTPUT_TYPE_LABELS,
    platformShares,
    TIME_RANGE_PRESETS,
    timeRangeLabel,
    topPieces,
} from './view';
import { VoiceInsights } from './voice-insights';

/**
 * Insights — imported performance beside the connected-account panel (G864/0508 R4).
 *
 * The geometry lives in `view.ts` (`dailyViewBuckets`, `platformShares`, `topPieces`); this file only
 * draws it. The chart and its table are one mode at a time, and the SVG is inline so the module needs
 * no charting dependency.
 */

/** What the Insights panel needs from the shell. */
export interface InsightsPanelProps {
    metrics: readonly DeskViewMetric[];
    items: readonly DeskViewItem[];
    accounts: AccountCard[];
    client: DeskClient;
    disabled: boolean;
    onChanged: () => void | Promise<void>;
    /** Window length of the daily chart, in days. */
    windowDays?: number;
}

/** The chart's drawing box in viewBox units. */
const CHART_WIDTH = 640;
const CHART_HEIGHT = 180;
const CHART_PAD = 8;

/**
 * Build the area path and the day labels for the buckets.
 *
 * A flat series (every day zero) draws on the baseline instead of dividing by a zero maximum.
 *
 * @param buckets - the day totals, oldest first.
 */
function areaPath(buckets: readonly { day: string; views: number }[]): { line: string; area: string; max: number } {
    if (buckets.length === 0) return { line: '', area: '', max: 0 };
    const max = Math.max(...buckets.map((bucket) => bucket.views));
    const step = buckets.length === 1 ? 0 : (CHART_WIDTH - CHART_PAD * 2) / (buckets.length - 1);
    const points = buckets.map((bucket, index) => {
        const x = CHART_PAD + index * step;
        const ratio = max === 0 ? 0 : bucket.views / max;
        const y = CHART_HEIGHT - CHART_PAD - ratio * (CHART_HEIGHT - CHART_PAD * 2);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    return {
        line: `M ${points.join(' L ')}`,
        area: `M ${CHART_PAD},${CHART_HEIGHT - CHART_PAD} L ${points.join(' L ')} L ${(CHART_PAD + (buckets.length - 1) * step).toFixed(1)},${CHART_HEIGHT - CHART_PAD} Z`,
        max,
    };
}

/** The empty manual-metrics form. */
const EMPTY_METRIC_FORM: ManualMetricForm = { platform: '', day: '', views: '', likes: '', comments: '', shares: '' };

/** A `role="dialog"` modal shell (no DOM library: the panel owns focus order, the host owns styles). */
function Modal(props: { title: string; onClose: () => void; children: ReactNode }) {
    return (
        <div className="kk-desk-modal-backdrop">
            <div className="kk-desk-modal" role="dialog" aria-modal="true" aria-label={props.title}>
                <header className="kk-desk-modal-head">
                    <h3>{props.title}</h3>
                    <Button variant="ghost" size="xs" aria-label={`Close ${props.title}`} onClick={props.onClose}>
                        Close
                    </Button>
                </header>
                {props.children}
            </div>
        </div>
    );
}

/** The Insights tab. */
export function InsightsPanel(props: InsightsPanelProps) {
    const [chartMode, setChartMode] = useState<'chart' | 'table'>('chart');
    // G868 R4: the preset drives the chart, the KPI cards and the table together — one window.
    const [windowDays, setWindowDays] = useState<number>(props.windowDays ?? 7);
    const [openModal, setOpenModal] = useState<'csv' | 'manual' | null>(null);
    const [csv, setCsv] = useState('');
    const [form, setForm] = useState<ManualMetricForm>(EMPTY_METRIC_FORM);
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [channels, setChannels] = useState<DeskChannelRow[] | null>(null);
    const [channelsError, setChannelsError] = useState<string | null>(null);
    const [suggested, setSuggested] = useState<{ id: string; text: string }[]>([]);

    // Channels & Bots (G867's route), read once per mount; a failure is a card-level diagnostic.
    useEffect(() => {
        let cancelled = false;
        void props.client
            .channels()
            .then((catalog) => {
                if (!cancelled) {
                    setChannels(catalog.channels);
                    setChannelsError(null);
                }
            })
            .catch((cause: unknown) => {
                if (cancelled) return;
                setChannels(null);
                setChannelsError(cause instanceof Error ? cause.message : String(cause));
            });
        return () => {
            cancelled = true;
        };
    }, [props.client]);

    const runMutation = useCallback(
        async (
            action: () => Promise<{ ok: boolean; code?: string; message?: string }>,
            ok: string,
        ): Promise<boolean> => {
            setBusy(true);
            try {
                const result = await action();
                if (result.ok) {
                    setNotice(ok);
                    setError(null);
                    await props.onChanged();
                    return true;
                }
                setError(result.message ?? 'the action was refused');
                return false;
            } catch (cause) {
                setError(cause instanceof Error ? cause.message : String(cause));
                return false;
            } finally {
                setBusy(false);
            }
        },
        [props.onChanged],
    );

    const submitCsv = async (): Promise<void> => {
        const body = csvImportBody(csv);
        if (!body.ok) {
            setError(body.error);
            return;
        }
        if (await runMutation(() => props.client.post('insights/import', body.payload), 'metrics imported')) {
            setCsv('');
            setOpenModal(null);
        }
    };

    const submitManual = async (): Promise<void> => {
        const op = manualMetricPayload(form);
        if (!op.ok) {
            setError(op.error);
            return;
        }
        if (await runMutation(() => props.client.op(op.payload), 'metric row saved')) {
            setForm(EMPTY_METRIC_FORM);
            setOpenModal(null);
        }
    };

    const learnRules = async (): Promise<void> => {
        setBusy(true);
        try {
            const result = await props.client.post<{ proposed: { id: string; text: string }[] }>('insights/learn', {});
            if (!result.ok) {
                setError(result.message);
                return;
            }
            const proposed = result.body.proposed ?? [];
            setSuggested(proposed);
            setNotice(
                proposed.length === 0
                    ? 'no new rule suggestion — the current edits do not justify one'
                    : `${proposed.length} rule suggestion(s) proposed (stored inactive)`,
            );
            setError(null);
            await props.onChanged();
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : String(cause));
        } finally {
            setBusy(false);
        }
    };

    const buckets = useMemo(() => dailyViewBuckets(props.metrics, windowDays), [props.metrics, windowDays]);
    const windowed = useMemo(() => metricsInWindow(props.metrics, windowDays), [props.metrics, windowDays]);
    const shares = useMemo(() => platformShares(windowed), [windowed]);
    const pieces = useMemo(() => topPieces(windowed, props.items, 5), [windowed, props.items]);
    const totals = buckets.reduce(
        (sum, bucket) => ({ views: sum.views + bucket.views, likes: sum.likes + bucket.likes }),
        { views: 0, likes: 0 },
    );
    const geometry = areaPath(buckets);

    return (
        <section aria-label="Insights" className="kk-desk-insights">
            <div className="kk-desk-content-head kk-desk-insights-head">
                <fieldset className="kk-desk-toggle kk-desk-range">
                    <legend>Time range</legend>
                    {TIME_RANGE_PRESETS.map((days) => (
                        <Button
                            key={days}
                            variant={windowDays === days ? 'primary' : 'ghost'}
                            size="xs"
                            aria-pressed={windowDays === days}
                            onClick={() => setWindowDays(days)}
                        >
                            {timeRangeLabel(days)}
                        </Button>
                    ))}
                </fieldset>
                <div className="kk-desk-actions">
                    <Button
                        variant="ghost"
                        size="xs"
                        disabled={props.disabled || busy}
                        onClick={() => setOpenModal('csv')}
                    >
                        Import CSV
                    </Button>
                    <Button
                        variant="ghost"
                        size="xs"
                        disabled={props.disabled || busy}
                        onClick={() => setOpenModal('manual')}
                    >
                        Add manual metrics
                    </Button>
                    <Button
                        variant="ghost"
                        size="xs"
                        disabled={props.disabled || busy}
                        onClick={() => void learnRules()}
                    >
                        Learn rules
                    </Button>
                </div>
            </div>
            {error === null ? null : (
                <p role="alert" className="kk-board-state kk-desk-error">
                    {error}
                </p>
            )}
            {notice === null ? null : (
                <p role="status" className="kk-board-state">
                    {notice}
                </p>
            )}
            <div className="kk-desk-hero">
                <Card variant="bordered">
                    <CardBody>
                        <span className="kk-desk-kpi-label">Views ({timeRangeLabel(windowDays)})</span>
                        <strong className="kk-desk-kpi-value">{totals.views}</strong>
                    </CardBody>
                </Card>
                <Card variant="bordered">
                    <CardBody>
                        <span className="kk-desk-kpi-label">Likes ({timeRangeLabel(windowDays)})</span>
                        <strong className="kk-desk-kpi-value">{totals.likes}</strong>
                    </CardBody>
                </Card>
                <Card variant="bordered">
                    <CardBody>
                        <span className="kk-desk-kpi-label">Platforms</span>
                        <strong className="kk-desk-kpi-value">{shares.length}</strong>
                    </CardBody>
                </Card>
            </div>

            <div className="kk-desk-content-head">
                <h3>Daily views</h3>
                <div className="kk-desk-toggle">
                    <Button
                        variant={chartMode === 'chart' ? 'primary' : 'ghost'}
                        size="xs"
                        aria-pressed={chartMode === 'chart'}
                        onClick={() => setChartMode('chart')}
                    >
                        Chart
                    </Button>
                    <Button
                        variant={chartMode === 'table' ? 'primary' : 'ghost'}
                        size="xs"
                        aria-pressed={chartMode === 'table'}
                        onClick={() => setChartMode('table')}
                    >
                        Table
                    </Button>
                </div>
            </div>
            {props.metrics.length === 0 ? (
                <EmptyState testId="no-metrics">No metrics imported yet. Refresh a connected account.</EmptyState>
            ) : chartMode === 'chart' ? (
                <figure className="kk-desk-chart">
                    <svg viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`} role="img" aria-label="Daily views">
                        <path d={geometry.line} className="kk-desk-chart-area" />
                        <path d={geometry.area} className="kk-desk-chart-fill" />
                    </svg>
                    <figcaption>
                        {buckets[0]?.day} → {buckets[buckets.length - 1]?.day} · peak {geometry.max} views/day
                    </figcaption>
                </figure>
            ) : (
                <table className="table table-sm kk-desk-table">
                    <caption>Daily views</caption>
                    <thead>
                        <tr>
                            <th scope="col">Day</th>
                            <th scope="col">Views</th>
                            <th scope="col">Likes</th>
                        </tr>
                    </thead>
                    <tbody>
                        {buckets.map((bucket) => (
                            <tr key={bucket.day}>
                                <td>{bucket.day}</td>
                                <td>{bucket.views}</td>
                                <td>{bucket.likes}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}

            <h3>By platform</h3>
            {shares.length === 0 ? (
                <p className="kk-desk-hint">No platform totals yet.</p>
            ) : (
                <ul className="kk-desk-bars">
                    {shares.map((share) => (
                        <li key={share.platform}>
                            <span className="kk-desk-bar-label">{share.platform}</span>
                            <span className="kk-desk-bar-track">
                                <span
                                    className="kk-desk-bar-fill"
                                    style={{ width: `${Math.round(share.share * 100)}%` }}
                                />
                            </span>
                            <span className="kk-desk-bar-value">
                                {share.views} · {Math.round(share.share * 100)}%
                            </span>
                        </li>
                    ))}
                </ul>
            )}

            <h3>Top pieces</h3>
            {pieces.length === 0 ? (
                <p className="kk-desk-hint">No piece has imported views yet.</p>
            ) : (
                <ol className="kk-desk-top">
                    {pieces.map((piece) => (
                        <li key={piece.item.id}>
                            <Badge variant="ghost" size="xs">
                                {piece.views} views
                            </Badge>
                            <span>{piece.item.title === '' ? '(untitled)' : piece.item.title}</span>
                        </li>
                    ))}
                </ol>
            )}

            <h3>Channels &amp; bots</h3>
            {channelsError === null ? null : (
                <p className="kk-desk-hint">Channel readiness is unavailable ({channelsError}).</p>
            )}
            {channels === null ? (
                channelsError === null ? (
                    <p className="kk-desk-hint">Reading channel readiness…</p>
                ) : null
            ) : channels.length === 0 ? (
                <p className="kk-desk-hint">No publish channel is installed in this project.</p>
            ) : (
                <ul className="kk-desk-channel-cards" aria-label="Channel readiness">
                    {channelCards(channels).map((card) => (
                        <li key={card.platform}>
                            <Card variant="bordered">
                                <CardBody>
                                    <strong>{card.platform}</strong>
                                    <Badge
                                        variant={
                                            card.status === 'ready'
                                                ? 'success'
                                                : card.status === 'needs-login'
                                                  ? 'warning'
                                                  : card.status === 'unavailable'
                                                    ? 'error'
                                                    : 'neutral'
                                        }
                                        size="xs"
                                    >
                                        {card.status}
                                    </Badge>
                                    <small>
                                        {card.plugin} · bot {card.bot}
                                    </small>
                                </CardBody>
                            </Card>
                        </li>
                    ))}
                </ul>
            )}

            {suggested.length === 0 ? null : (
                <>
                    <h3>Suggested rules</h3>
                    <ul className="kk-desk-suggestions">
                        {suggested.map((rule) => (
                            <li key={rule.id}>
                                <code>{rule.id}</code> {rule.text}
                            </li>
                        ))}
                    </ul>
                </>
            )}

            {openModal === 'csv' ? (
                <Modal title="Import CSV" onClose={() => setOpenModal(null)}>
                    <label>
                        CSV export
                        <textarea
                            className="textarea textarea-sm"
                            rows={8}
                            value={csv}
                            onChange={(event) => setCsv(event.target.value)}
                            placeholder="platform,day,views,likes,comments,shares"
                        />
                    </label>
                    <div className="kk-desk-actions">
                        <Button variant="primary" size="sm" disabled={busy} onClick={() => void submitCsv()}>
                            Import
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => setOpenModal(null)}>
                            Cancel
                        </Button>
                    </div>
                </Modal>
            ) : null}
            {openModal === 'manual' ? (
                <Modal title="Add manual metrics" onClose={() => setOpenModal(null)}>
                    <label>
                        Platform
                        <select
                            className="select select-xs"
                            value={form.platform}
                            onChange={(event) => setForm({ ...form, platform: event.target.value })}
                        >
                            <option value="">Select…</option>
                            {Object.keys(OUTPUT_TYPE_LABELS).length === 0
                                ? null
                                : ['xhs', 'wechatmp', 'juejin', 'medium', 'x', 'manual'].map((platform) => (
                                      <option key={platform} value={platform}>
                                          {platform}
                                      </option>
                                  ))}
                        </select>
                    </label>
                    <label>
                        Day
                        <input
                            className="input input-sm"
                            type="date"
                            value={form.day}
                            onChange={(event) => setForm({ ...form, day: event.target.value })}
                        />
                    </label>
                    {(['views', 'likes', 'comments', 'shares'] as const).map((field) => (
                        <label key={field}>
                            {field}
                            <input
                                className="input input-sm"
                                inputMode="numeric"
                                value={form[field]}
                                onChange={(event) => setForm({ ...form, [field]: event.target.value })}
                            />
                        </label>
                    ))}
                    <div className="kk-desk-actions">
                        <Button variant="primary" size="sm" disabled={busy} onClick={() => void submitManual()}>
                            Save row
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => setOpenModal(null)}>
                            Cancel
                        </Button>
                    </div>
                </Modal>
            ) : null}

            <VoiceInsights
                client={props.client}
                accounts={props.accounts}
                disabled={props.disabled}
                onChanged={props.onChanged}
            />
        </section>
    );
}
