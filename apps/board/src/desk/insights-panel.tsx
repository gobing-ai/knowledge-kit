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
 * draws it using DaisyUI v5 components (`join`, `card-border`, `progress`, `list`, `alert`, `status`,
 * `badge-soft`, `modal`). The chart and its table are one mode at a time, and the SVG is inline so
 * the module needs no charting dependency.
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

/** A DaisyUI v5 `modal modal-open` shell with a `role="dialog"` box. */
function Modal(props: { title: string; onClose: () => void; footer?: ReactNode; children: ReactNode }) {
    return (
        <div className="modal modal-open kk-desk-modal-root">
            <div className="modal-box kk-desk-modal-box" role="dialog" aria-modal="true" aria-label={props.title}>
                <header className="kk-desk-modal-head">
                    <h3>{props.title}</h3>
                    <Button
                        variant="ghost"
                        size="xs"
                        className="kk-desk-btn-circle"
                        aria-label={`Close ${props.title}`}
                        onClick={props.onClose}
                    >
                        ✕
                    </Button>
                </header>
                <div className="kk-desk-modal-body">{props.children}</div>
                {props.footer === undefined ? null : <div className="modal-action">{props.footer}</div>}
            </div>
            <button
                type="button"
                className="modal-backdrop kk-desk-modal-backdrop-btn"
                aria-label={`Dismiss ${props.title}`}
                onClick={props.onClose}
            />
        </div>
    );
}

/** Map channel readiness status to its DaisyUI status-dot utility class. */
function channelDotClass(status: string): string {
    if (status === 'ready') return 'kk-desk-status-success';
    if (status === 'needs-login') return 'kk-desk-status-warning';
    if (status === 'unavailable') return 'kk-desk-status-error';
    return 'kk-desk-status-muted';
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
    const likeRate = totals.views > 0 ? `${((totals.likes / totals.views) * 100).toFixed(1)}% rate` : 'No views yet';
    const readyChannels = channels === null ? null : channels.filter((ch) => ch.readiness.status === 'ready').length;

    return (
        <section aria-label="Insights" className="kk-desk-insights">
            <div className="kk-desk-content-head kk-desk-insights-head">
                <div className="kk-desk-ops-heading">
                    <h3>Performance Insights</h3>
                    <fieldset className="kk-desk-fieldset join kk-desk-join-group kk-desk-range">
                        <legend className="sr-only">Time range</legend>
                        {TIME_RANGE_PRESETS.map((days) => (
                            <Button
                                key={days}
                                variant={windowDays === days ? 'primary' : 'ghost'}
                                size="xs"
                                className="join-item"
                                aria-pressed={windowDays === days}
                                onClick={() => setWindowDays(days)}
                            >
                                {timeRangeLabel(days)}
                            </Button>
                        ))}
                    </fieldset>
                </div>
                <div className="kk-desk-actions">
                    <Button
                        variant="outline"
                        size="xs"
                        disabled={props.disabled || busy}
                        onClick={() => setOpenModal('csv')}
                    >
                        Import CSV
                    </Button>
                    <Button
                        variant="outline"
                        size="xs"
                        disabled={props.disabled || busy}
                        onClick={() => setOpenModal('manual')}
                    >
                        Add manual metrics
                    </Button>
                    <Button
                        variant="primary"
                        size="xs"
                        disabled={props.disabled || busy}
                        loading={busy}
                        onClick={() => void learnRules()}
                    >
                        Learn rules
                    </Button>
                </div>
            </div>

            {error === null ? null : (
                <div role="alert" className="alert alert-soft kk-desk-alert-error">
                    <span>{error}</span>
                </div>
            )}
            {notice === null ? null : (
                <div role="status" className="alert alert-soft kk-desk-alert-info">
                    <span>{notice}</span>
                </div>
            )}

            <div className="kk-desk-hero">
                <Card variant="bordered" className="card-border bg-base-100 shadow-sm kk-desk-stat-card">
                    <CardBody>
                        <div className="kk-desk-stat-head">
                            <span className="kk-desk-kpi-label">Views ({timeRangeLabel(windowDays)})</span>
                            <Badge variant="primary" size="xs" className="badge-soft">
                                {timeRangeLabel(windowDays)}
                            </Badge>
                        </div>
                        <strong className="kk-desk-kpi-value font-mono">{totals.views.toLocaleString()}</strong>
                        <span className="kk-desk-stat-sub font-mono">
                            {geometry.max > 0 ? `Peak ${geometry.max.toLocaleString()}/day` : 'No traffic recorded'}
                        </span>
                    </CardBody>
                </Card>
                <Card variant="bordered" className="card-border bg-base-100 shadow-sm kk-desk-stat-card">
                    <CardBody>
                        <div className="kk-desk-stat-head">
                            <span className="kk-desk-kpi-label">Likes ({timeRangeLabel(windowDays)})</span>
                            <Badge variant="secondary" size="xs" className="badge-soft">
                                Engagement
                            </Badge>
                        </div>
                        <strong className="kk-desk-kpi-value font-mono">{totals.likes.toLocaleString()}</strong>
                        <span className="kk-desk-stat-sub font-mono">{likeRate}</span>
                    </CardBody>
                </Card>
                <Card variant="bordered" className="card-border bg-base-100 shadow-sm kk-desk-stat-card">
                    <CardBody>
                        <div className="kk-desk-stat-head">
                            <span className="kk-desk-kpi-label">Platforms</span>
                            {readyChannels !== null && channels !== null ? (
                                <Badge variant="success" size="xs" className="badge-soft">
                                    {readyChannels}/{channels.length} ready
                                </Badge>
                            ) : (
                                <Badge variant="neutral" size="xs" className="badge-soft">
                                    Active
                                </Badge>
                            )}
                        </div>
                        <strong className="kk-desk-kpi-value font-mono">{shares.length}</strong>
                        <span className="kk-desk-stat-sub font-mono">
                            {shares.length === 0 ? 'Waiting for metrics' : 'With imported views'}
                        </span>
                    </CardBody>
                </Card>
            </div>

            <div className="kk-desk-insights-grid">
                <Card variant="bordered" className="card-border bg-base-100 shadow-sm kk-desk-insights-main">
                    <CardBody>
                        <div className="kk-desk-content-head">
                            <div>
                                <h3 className="kk-desk-card-title">Daily views</h3>
                                <p className="kk-desk-hint font-mono">
                                    {buckets.length > 0
                                        ? `${buckets[0]?.day} → ${buckets[buckets.length - 1]?.day} · peak ${geometry.max.toLocaleString()} views/day`
                                        : 'Import CSV or sync a connected account'}
                                </p>
                            </div>
                            <div className="join kk-desk-join-group">
                                <Button
                                    variant={chartMode === 'chart' ? 'primary' : 'ghost'}
                                    size="xs"
                                    className="join-item"
                                    aria-pressed={chartMode === 'chart'}
                                    onClick={() => setChartMode('chart')}
                                >
                                    Chart
                                </Button>
                                <Button
                                    variant={chartMode === 'table' ? 'primary' : 'ghost'}
                                    size="xs"
                                    className="join-item"
                                    aria-pressed={chartMode === 'table'}
                                    onClick={() => setChartMode('table')}
                                >
                                    Table
                                </Button>
                            </div>
                        </div>

                        {props.metrics.length === 0 ? (
                            <EmptyState testId="no-metrics">
                                No metrics imported yet. Refresh a connected account.
                            </EmptyState>
                        ) : chartMode === 'chart' ? (
                            <figure className="kk-desk-chart">
                                <svg viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`} role="img" aria-label="Daily views">
                                    <defs>
                                        <linearGradient id="kk-desk-views-grad" x1="0" y1="0" x2="0" y2="1">
                                            <stop offset="0%" stopColor="var(--color-primary)" stopOpacity="0.34" />
                                            <stop offset="100%" stopColor="var(--color-primary)" stopOpacity="0.02" />
                                        </linearGradient>
                                    </defs>
                                    <path d={geometry.area} className="kk-desk-chart-fill" />
                                    <path d={geometry.line} className="kk-desk-chart-area" />
                                </svg>
                                <figcaption className="font-mono">
                                    <span>{buckets[0]?.day}</span>
                                    <span>{buckets[buckets.length - 1]?.day}</span>
                                </figcaption>
                            </figure>
                        ) : (
                            <div className="overflow-x-auto kk-desk-table-wrap">
                                <table className="table table-sm kk-desk-table">
                                    <caption className="sr-only">Daily views</caption>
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
                                                <td className="font-mono">{bucket.day}</td>
                                                <td className="font-mono">{bucket.views.toLocaleString()}</td>
                                                <td className="font-mono">{bucket.likes.toLocaleString()}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </CardBody>
                </Card>

                <Card variant="bordered" className="card-border bg-base-100 shadow-sm kk-desk-insights-side">
                    <CardBody>
                        <div className="kk-desk-side-block">
                            <h3 className="kk-desk-card-title">By platform</h3>
                            {shares.length === 0 ? (
                                <p className="kk-desk-hint">No platform totals yet.</p>
                            ) : (
                                <ul className="kk-desk-bars">
                                    {shares.map((share, idx) => {
                                        const pct = Math.round(share.share * 100);
                                        return (
                                            <li key={share.platform} className="kk-desk-progress-row">
                                                <div className="kk-desk-progress-head">
                                                    <span className="kk-desk-bar-label">{share.platform}</span>
                                                    <span className="kk-desk-bar-value font-mono">
                                                        {share.views.toLocaleString()} · {pct}%
                                                    </span>
                                                </div>
                                                <progress
                                                    className={`progress kk-desk-progress kk-desk-progress-${idx % 5}`}
                                                    value={pct}
                                                    max={100}
                                                    aria-label={`${share.platform} share ${pct}%`}
                                                />
                                            </li>
                                        );
                                    })}
                                </ul>
                            )}
                        </div>

                        <div className="kk-desk-side-divider" />

                        <div className="kk-desk-side-block">
                            <h3 className="kk-desk-card-title">Top pieces</h3>
                            {pieces.length === 0 ? (
                                <p className="kk-desk-hint">No piece has imported views yet.</p>
                            ) : (
                                <ol className="list kk-desk-top-list">
                                    {pieces.map((piece, idx) => (
                                        <li key={piece.item.id} className="list-row kk-desk-top-row">
                                            <span className="kk-desk-rank font-mono">
                                                {String(idx + 1).padStart(2, '0')}
                                            </span>
                                            <span className="list-col-grow kk-desk-top-title">
                                                {piece.item.title === '' ? '(untitled)' : piece.item.title}
                                            </span>
                                            <Badge variant="primary" size="xs" className="badge-soft font-mono">
                                                {piece.views.toLocaleString()} views
                                            </Badge>
                                        </li>
                                    ))}
                                </ol>
                            )}
                        </div>
                    </CardBody>
                </Card>
            </div>

            <Card variant="bordered" className="card-border bg-base-100 shadow-sm">
                <CardBody>
                    <div className="kk-desk-section-head">
                        <h3 className="kk-desk-card-title">Channels &amp; bots</h3>
                        {channels !== null ? (
                            <Badge variant="neutral" size="xs" className="badge-soft font-mono">
                                {channels.length} channel(s)
                            </Badge>
                        ) : null}
                    </div>
                    {channelsError === null ? null : (
                        <div role="alert" className="alert alert-soft kk-desk-alert-warning">
                            <span>Channel readiness is unavailable ({channelsError}).</span>
                        </div>
                    )}
                    {channels === null ? (
                        channelsError === null ? (
                            <p className="kk-desk-hint">Reading channel readiness…</p>
                        ) : null
                    ) : channels.length === 0 ? (
                        <EmptyState testId="no-channels">No publish channel is installed in this project.</EmptyState>
                    ) : (
                        <ul className="kk-desk-channel-cards" aria-label="Channel readiness">
                            {channelCards(channels).map((card) => (
                                <li key={card.platform}>
                                    <div className="card card-border bg-base-200 kk-desk-channel-tile">
                                        <div className="card-body kk-desk-channel-tile-body">
                                            <div className="kk-desk-channel-tile-head">
                                                <span className="kk-desk-channel-name">
                                                    <span
                                                        className={`status ${channelDotClass(card.status)}`}
                                                        aria-hidden="true"
                                                    />
                                                    <strong>{card.platform}</strong>
                                                </span>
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
                                                    className="badge-soft"
                                                >
                                                    {card.status}
                                                </Badge>
                                            </div>
                                            <small className="kk-desk-hint font-mono">
                                                {card.plugin} · bot {card.bot}
                                            </small>
                                        </div>
                                    </div>
                                </li>
                            ))}
                        </ul>
                    )}
                </CardBody>
            </Card>

            {suggested.length === 0 ? null : (
                <Card variant="bordered" className="card-border bg-base-100 shadow-sm kk-desk-suggested-card">
                    <CardBody>
                        <div className="kk-desk-section-head">
                            <h3 className="kk-desk-card-title">Suggested rules</h3>
                            <Badge variant="warning" size="xs" className="badge-soft">
                                {suggested.length} proposed
                            </Badge>
                        </div>
                        <ul className="list kk-desk-suggestions">
                            {suggested.map((rule) => (
                                <li key={rule.id} className="list-row kk-desk-suggestion-row">
                                    <Badge variant="ghost" size="xs" className="font-mono">
                                        {rule.id}
                                    </Badge>
                                    <span className="list-col-grow">{rule.text}</span>
                                </li>
                            ))}
                        </ul>
                    </CardBody>
                </Card>
            )}

            {openModal === 'csv' ? (
                <Modal
                    title="Import CSV"
                    onClose={() => setOpenModal(null)}
                    footer={
                        <>
                            <Button variant="primary" size="sm" disabled={busy} onClick={() => void submitCsv()}>
                                Import
                            </Button>
                            <Button variant="ghost" size="sm" onClick={() => setOpenModal(null)}>
                                Cancel
                            </Button>
                        </>
                    }
                >
                    <label className="kk-desk-field">
                        <span>CSV export</span>
                        <textarea
                            className="textarea textarea-sm w-full font-mono"
                            rows={8}
                            value={csv}
                            onChange={(event) => setCsv(event.target.value)}
                            placeholder="platform,day,views,likes,comments,shares"
                        />
                    </label>
                </Modal>
            ) : null}

            {openModal === 'manual' ? (
                <Modal
                    title="Add manual metrics"
                    onClose={() => setOpenModal(null)}
                    footer={
                        <>
                            <Button variant="primary" size="sm" disabled={busy} onClick={() => void submitManual()}>
                                Save row
                            </Button>
                            <Button variant="ghost" size="sm" onClick={() => setOpenModal(null)}>
                                Cancel
                            </Button>
                        </>
                    }
                >
                    <div className="kk-desk-form-grid">
                        <label className="kk-desk-field">
                            <span>Platform</span>
                            <select
                                className="select select-sm w-full"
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
                        <label className="kk-desk-field">
                            <span>Day</span>
                            <input
                                className="input input-sm w-full"
                                type="date"
                                value={form.day}
                                onChange={(event) => setForm({ ...form, day: event.target.value })}
                            />
                        </label>
                        {(['views', 'likes', 'comments', 'shares'] as const).map((field) => (
                            <label key={field} className="kk-desk-field">
                                <span>{field}</span>
                                <input
                                    className="input input-sm w-full font-mono"
                                    inputMode="numeric"
                                    value={form[field]}
                                    onChange={(event) => setForm({ ...form, [field]: event.target.value })}
                                />
                            </label>
                        ))}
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
