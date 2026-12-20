import { Badge, type BadgeVariant, Card, CardBody, EmptyState } from '@gobing-ai/spur/board/ui';
import { useState } from 'react';
import {
    DESK_OUTPUT_TYPES,
    DESK_TAB_LABELS,
    type DeskOutputType,
    type DeskStage,
    type DeskViewItem,
    OUTPUT_TYPE_ICONS,
    OUTPUT_TYPE_LABELS,
    outputTypeOf,
    STAGE_LABELS,
    stageOf,
    studioTabForOutputType,
} from './view';

/**
 * Item picker landing screen for `Editorial Studio` and `A/V Production` (0556 Plan step 4,
 * restyled on DaisyUI v5 cards matching Hub & Pipeline and Schedule & Ops).
 *
 * Shown whenever the operator enters a Studio tab without an item selected. Keeps
 * `.kk-desk-item-picker > li` and `[data-testid="studio-picker-empty"]` intact.
 */

/** The Studio tabs that delegate to StudioPanel. */
export type StudioTab = 'editorial' | 'av';

const FORMAT_BADGE_VARIANT: Record<DeskOutputType, BadgeVariant> = {
    article: 'primary',
    image: 'secondary',
    storyboard: 'accent',
    song: 'warning',
    podcast: 'info',
    video: 'success',
};

const STAGE_DOT_CLASS: Record<DeskStage, string> = {
    idea: 'kk-desk-status-info',
    drafting: 'kk-desk-status-primary',
    review: 'kk-desk-status-warning',
    ready: 'kk-desk-status-accent',
    published: 'kk-desk-status-success',
};

function excerptOf(body: string): string {
    const line = body
        .split('\n')
        .map((raw) => raw.trim())
        .find((raw) => raw !== '');
    if (line === undefined) return '';
    return line.length > 110 ? `${line.slice(0, 107)}…` : line;
}

/** The prompt shown when a Studio tab is open with no item selected. */
export function StudioItemPicker(props: {
    tab: StudioTab;
    items: readonly DeskViewItem[];
    onOpen: (id: string) => void;
}) {
    const [query, setQuery] = useState('');
    const [formatFilter, setFormatFilter] = useState<'all' | DeskOutputType>('all');
    const formats = DESK_OUTPUT_TYPES.filter((type) => studioTabForOutputType(type) === props.tab);
    const candidates = props.items.filter((item) => studioTabForOutputType(outputTypeOf(item)) === props.tab);
    const activeFormat = formatFilter === 'all' || formats.includes(formatFilter) ? formatFilter : 'all';
    const formatScoped =
        activeFormat === 'all' ? candidates : candidates.filter((item) => outputTypeOf(item) === activeFormat);
    const needle = query.trim().toLowerCase();
    const visible =
        needle === ''
            ? formatScoped
            : formatScoped.filter(
                  (item) => item.title.toLowerCase().includes(needle) || item.body.toLowerCase().includes(needle),
              );

    return (
        <section aria-label={DESK_TAB_LABELS[props.tab]} className="kk-desk-delegated">
            <div className="kk-desk-content-head">
                <div className="kk-desk-ops-heading">
                    <h3 className="kk-desk-card-title">{DESK_TAB_LABELS[props.tab]}</h3>
                    <Badge
                        variant={candidates.length > 0 ? 'primary' : 'neutral'}
                        size="xs"
                        className="badge-soft font-mono"
                    >
                        {candidates.length}
                    </Badge>
                    {candidates.length > 0 && formats.length > 1 ? (
                        <fieldset className="kk-desk-fieldset kk-desk-picker-formats">
                            <legend className="sr-only">Filter by format</legend>
                            <button
                                type="button"
                                className={`btn btn-xs ${activeFormat === 'all' ? 'btn-primary' : 'btn-ghost'}`}
                                aria-pressed={activeFormat === 'all'}
                                onClick={() => setFormatFilter('all')}
                            >
                                All ({candidates.length})
                            </button>
                            {formats.map((type) => {
                                const count = candidates.filter((item) => outputTypeOf(item) === type).length;
                                return (
                                    <button
                                        key={type}
                                        type="button"
                                        className={`btn btn-xs ${activeFormat === type ? 'btn-primary' : 'btn-ghost'}`}
                                        aria-pressed={activeFormat === type}
                                        onClick={() => setFormatFilter(type)}
                                    >
                                        {OUTPUT_TYPE_LABELS[type]} ({count})
                                    </button>
                                );
                            })}
                        </fieldset>
                    ) : (
                        <div className="kk-desk-picker-formats">
                            {formats.map((type) => (
                                <Badge key={type} variant={FORMAT_BADGE_VARIANT[type]} size="xs" className="badge-soft">
                                    {OUTPUT_TYPE_LABELS[type]}
                                </Badge>
                            ))}
                        </div>
                    )}
                </div>
                {candidates.length === 0 ? null : (
                    <input
                        className="input input-sm kk-desk-picker-search"
                        type="search"
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder="Filter items…"
                        aria-label={`Filter ${DESK_TAB_LABELS[props.tab]} items`}
                    />
                )}
            </div>

            {candidates.length === 0 ? (
                <Card variant="bordered" className="card-border bg-base-100 shadow-sm">
                    <CardBody>
                        <EmptyState testId="studio-picker-empty">
                            <div className="kk-desk-picker-empty">
                                <span>
                                    No {formats.map((type) => OUTPUT_TYPE_LABELS[type]).join(' or ')} items yet. Capture
                                    one on Hub &amp; Pipeline.
                                </span>
                                <a className="btn btn-primary btn-xs mt-2 kk-desk-picker-cta" href="#tab=hub">
                                    Capture on Hub &amp; Pipeline →
                                </a>
                            </div>
                        </EmptyState>
                    </CardBody>
                </Card>
            ) : visible.length === 0 ? (
                <Card variant="bordered" className="card-border bg-base-100 shadow-sm">
                    <CardBody>
                        <EmptyState testId="studio-picker-filtered-empty">
                            {needle === ''
                                ? `No ${activeFormat === 'all' ? '' : `${OUTPUT_TYPE_LABELS[activeFormat]} `}items yet.`
                                : `No items match “${query.trim()}”.`}
                        </EmptyState>
                    </CardBody>
                </Card>
            ) : (
                <ul className="kk-desk-item-picker">
                    {visible.map((item) => {
                        const type = outputTypeOf(item);
                        const stage = stageOf(item);
                        const excerpt = excerptOf(item.body);
                        return (
                            <li
                                key={item.id}
                                className={`card card-border bg-base-100 shadow-sm kk-desk-picker-card is-${type}`}
                            >
                                <button
                                    type="button"
                                    className="kk-desk-picker-btn"
                                    onClick={() => props.onOpen(item.id)}
                                >
                                    <span className="kk-desk-picker-meta">
                                        <span className="kk-desk-picker-format">
                                            <span aria-hidden="true">{OUTPUT_TYPE_ICONS[type]}</span>
                                            <Badge
                                                variant={FORMAT_BADGE_VARIANT[type]}
                                                size="xs"
                                                className="badge-soft"
                                            >
                                                {OUTPUT_TYPE_LABELS[type]}
                                            </Badge>
                                        </span>
                                        <span className="kk-desk-picker-stage">
                                            <span className={`status ${STAGE_DOT_CLASS[stage]}`} aria-hidden="true" />
                                            <Badge variant="neutral" size="xs" className="badge-soft">
                                                {STAGE_LABELS[stage]}
                                            </Badge>
                                        </span>
                                    </span>
                                    <strong className="kk-desk-picker-title">
                                        {item.title === '' ? '(untitled)' : item.title}
                                    </strong>
                                    {excerpt === '' ? null : <span className="kk-desk-picker-excerpt">{excerpt}</span>}
                                    <span className="kk-desk-picker-foot font-mono">
                                        <span>{new Date(item.updatedAt).toLocaleDateString()}</span>
                                        <span className="kk-desk-picker-open">Open →</span>
                                    </span>
                                </button>
                            </li>
                        );
                    })}
                </ul>
            )}
        </section>
    );
}
