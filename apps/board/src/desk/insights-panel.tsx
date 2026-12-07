import { Badge, Button, Card, CardBody, EmptyState } from '@gobing-ai/spur/board/ui';
import { useMemo, useState } from 'react';
import type { DeskClient } from './client';
import {
    type AccountCard,
    type DeskViewItem,
    type DeskViewMetric,
    dailyViewBuckets,
    platformShares,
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

/** The Insights tab. */
export function InsightsPanel(props: InsightsPanelProps) {
    const [chartMode, setChartMode] = useState<'chart' | 'table'>('chart');
    const buckets = useMemo(
        () => dailyViewBuckets(props.metrics, props.windowDays ?? 7),
        [props.metrics, props.windowDays],
    );
    const shares = useMemo(() => platformShares(props.metrics), [props.metrics]);
    const pieces = useMemo(() => topPieces(props.metrics, props.items, 5), [props.metrics, props.items]);
    const totals = buckets.reduce(
        (sum, bucket) => ({ views: sum.views + bucket.views, likes: sum.likes + bucket.likes }),
        { views: 0, likes: 0 },
    );
    const geometry = areaPath(buckets);

    return (
        <section aria-label="Insights" className="kk-desk-insights">
            <div className="kk-desk-hero">
                <Card variant="bordered">
                    <CardBody>
                        <span className="kk-desk-kpi-label">Views ({buckets.length}d)</span>
                        <strong className="kk-desk-kpi-value">{totals.views}</strong>
                    </CardBody>
                </Card>
                <Card variant="bordered">
                    <CardBody>
                        <span className="kk-desk-kpi-label">Likes ({buckets.length}d)</span>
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

            <VoiceInsights
                client={props.client}
                accounts={props.accounts}
                disabled={props.disabled}
                onChanged={props.onChanged}
            />
        </section>
    );
}
