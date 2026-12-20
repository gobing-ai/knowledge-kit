import { Badge, type BadgeVariant, Button, EmptyState } from '@gobing-ai/spur/board/ui';
import { useState } from 'react';
import {
    DESK_OUTPUT_TYPES,
    DESK_STAGES,
    type DeskOutputFilter,
    type DeskOutputType,
    type DeskSortKey,
    type DeskStage,
    type DeskViewItem,
    OUTPUT_FILTER_LABELS,
    OUTPUT_TYPE_ICONS,
    OUTPUT_TYPE_LABELS,
    outputTypeOf,
    parseTags,
    type QualityOutcome,
    STAGE_LABELS,
    sortItems,
    stageOf,
} from './view';

/**
 * Multi-Format Pipeline — the Board/Table toggle over the five-stage pipeline (G864/0508 R2, 0556 R3).
 *
 * One mode at a time, never both: the toggle replaces the Kanban with the table instead of stacking
 * them. Built with DaisyUI v5 components (`join`, `card-border`, `badge-soft`, `status`, `table`)
 * matching the `Schedule & Ops` design system. Every filter and the sort live in the shell, so the
 * Board and the Table always show the same rows.
 */

/** The quality pill's colour; a missing verdict stays quiet rather than alarming. */
const QUALITY_VARIANTS: Record<QualityOutcome, 'success' | 'error' | 'warning' | 'ghost'> = {
    pass: 'success',
    exclude: 'error',
    running: 'warning',
    'not judged': 'ghost',
};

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

/** What the Pipeline needs from the shell. */
export interface ContentPanelProps {
    /** The items both modes render: already search-, format-, tag- and sort-filtered. */
    visible: readonly DeskViewItem[];
    groups: Record<DeskStage, DeskViewItem[]>;
    counts: Record<DeskStage, number>;
    sortKey: DeskSortKey;
    onSortKey: (key: DeskSortKey) => void;
    /** Every tag the visible items carry — the chips the operator can toggle. */
    tags: readonly string[];
    activeTags: readonly string[];
    onToggleTag: (tag: string) => void;
    /** The format pills' selection; `all` is the unfiltered pipeline. */
    outputType: DeskOutputFilter;
    onOutputType: (filter: DeskOutputFilter) => void;
    search: string;
    onSearch: (value: string) => void;
    /** Each item's latest quality verdict; an item missing from the map was never judged. */
    quality: ReadonlyMap<string, QualityOutcome>;
    onOpen: (id: string) => void;
    onMove: (id: string, stage: string) => Promise<void>;
    disabled: boolean;
}

/** The Pipeline: filters, then the Board or the Table. */
export function ContentPanel(props: ContentPanelProps) {
    const [mode, setMode] = useState<'board' | 'table'>('board');
    /** The card being dragged, so a drop knows what to move (HTML5 DnD carries no payload by default). */
    const [dragging, setDragging] = useState<string | null>(null);
    const [dragOverStage, setDragOverStage] = useState<DeskStage | null>(null);
    const qualityOfItem = (item: DeskViewItem): QualityOutcome => props.quality.get(item.id) ?? 'not judged';

    return (
        <section aria-label="Multi-Format Pipeline" className="kk-desk-content">
            <div className="kk-desk-content-head kk-desk-pipeline-head">
                <div className="kk-desk-ops-heading">
                    <h3 className="kk-desk-card-title">Pipeline</h3>
                    <Badge
                        variant={props.visible.length > 0 ? 'primary' : 'neutral'}
                        size="xs"
                        className="badge-soft font-mono"
                    >
                        {props.visible.length}
                    </Badge>
                    <div className="join kk-desk-join-group kk-desk-toggle">
                        <Button
                            variant={mode === 'board' ? 'primary' : 'ghost'}
                            size="xs"
                            className="join-item"
                            aria-pressed={mode === 'board'}
                            onClick={() => setMode('board')}
                        >
                            Board
                        </Button>
                        <Button
                            variant={mode === 'table' ? 'primary' : 'ghost'}
                            size="xs"
                            className="join-item"
                            aria-pressed={mode === 'table'}
                            onClick={() => setMode('table')}
                        >
                            Table
                        </Button>
                    </div>
                </div>
                <label className="kk-desk-sort-label">
                    <span>Sort</span>
                    <select
                        className="select select-xs"
                        aria-label="Sort pipeline"
                        value={props.sortKey}
                        onChange={(event) => props.onSortKey(event.target.value as DeskSortKey)}
                    >
                        <option value="updated">Updated</option>
                        <option value="title">Title</option>
                        <option value="stage">Stage</option>
                    </select>
                </label>
            </div>

            <div className="kk-desk-pipeline-filters">
                <ul className="kk-desk-format-pills" aria-label="Filter by format">
                    {(['all', ...DESK_OUTPUT_TYPES] as const).map((filter) => (
                        <li key={filter}>
                            <Button
                                variant={props.outputType === filter ? 'primary' : 'ghost'}
                                size="xs"
                                className={props.outputType === filter ? '' : 'kk-desk-chip-idle'}
                                aria-pressed={props.outputType === filter}
                                onClick={() => props.onOutputType(filter)}
                            >
                                {OUTPUT_FILTER_LABELS[filter]}
                            </Button>
                        </li>
                    ))}
                </ul>
                <input
                    className="input input-sm"
                    type="search"
                    value={props.search}
                    onChange={(event) => props.onSearch(event.target.value)}
                    placeholder="Search title, body or tag…"
                    aria-label="Search items"
                />
                {props.tags.length === 0 ? null : (
                    <ul className="kk-desk-tag-chips" aria-label="Filter by tag">
                        {props.tags.map((tag) => {
                            const active = props.activeTags.includes(tag);
                            return (
                                <li key={tag}>
                                    <Button
                                        variant={active ? 'primary' : 'ghost'}
                                        size="xs"
                                        className={active ? 'font-mono' : 'kk-desk-chip-idle font-mono'}
                                        aria-pressed={active}
                                        onClick={() => props.onToggleTag(tag)}
                                    >
                                        {tag}
                                    </Button>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </div>

            {mode === 'board' ? (
                <div className="kk-desk-kanban">
                    {DESK_STAGES.map((stage) => {
                        const cards = sortItems(props.groups[stage], props.sortKey);
                        const isOver = dragOverStage === stage && !props.disabled && dragging !== null;
                        return (
                            <section
                                className={`kk-desk-column${isOver ? ' is-drag-over' : ''}`}
                                key={stage}
                                aria-label={STAGE_LABELS[stage]}
                                // Dragging a card and dropping it on a column is the Board's stage move.
                                onDragOver={(event) => {
                                    if (props.disabled || dragging === null) return;
                                    event.preventDefault();
                                    if (dragOverStage !== stage) setDragOverStage(stage);
                                }}
                                onDragLeave={() => {
                                    if (dragOverStage === stage) setDragOverStage(null);
                                }}
                                onDrop={(event) => {
                                    event.preventDefault();
                                    setDragOverStage(null);
                                    if (props.disabled || dragging === null) return;
                                    void props.onMove(dragging, stage);
                                    setDragging(null);
                                }}
                            >
                                <header className="kk-desk-column-head">
                                    <span className="kk-desk-column-title">
                                        <span className={`status ${STAGE_DOT_CLASS[stage]}`} aria-hidden="true" />
                                        <h3>{STAGE_LABELS[stage]}</h3>
                                    </span>
                                    <Badge
                                        variant={props.counts[stage] > 0 ? 'primary' : 'neutral'}
                                        size="xs"
                                        className="badge-soft font-mono"
                                    >
                                        {props.counts[stage]}
                                    </Badge>
                                </header>
                                {cards.length === 0 ? (
                                    <p className="kk-desk-hint kk-desk-column-empty">
                                        Nothing in {STAGE_LABELS[stage]}.
                                    </p>
                                ) : (
                                    <ul className="kk-desk-column-list">
                                        {cards.map((item) => {
                                            const type = outputTypeOf(item);
                                            const quality = qualityOfItem(item);
                                            const tags = parseTags(item.tagsJson);
                                            return (
                                                <li
                                                    key={item.id}
                                                    className={`card card-border bg-base-100 shadow-sm kk-desk-kanban-item is-${type}`}
                                                    draggable={!props.disabled}
                                                    onDragStart={(event) => {
                                                        // Firefox starts no drag without a payload.
                                                        event.dataTransfer.setData('text/plain', item.id);
                                                        setDragging(item.id);
                                                    }}
                                                    onDragEnd={() => {
                                                        setDragging(null);
                                                        setDragOverStage(null);
                                                    }}
                                                >
                                                    <button
                                                        type="button"
                                                        className="kk-desk-card"
                                                        onClick={() => props.onOpen(item.id)}
                                                    >
                                                        <strong className="kk-desk-card-title-row">
                                                            <span className="kk-desk-format-icon" aria-hidden="true">
                                                                {OUTPUT_TYPE_ICONS[type]}
                                                            </span>
                                                            <span>{item.title === '' ? '(untitled)' : item.title}</span>
                                                        </strong>
                                                        <span className="kk-desk-card-badges">
                                                            <Badge
                                                                variant={FORMAT_BADGE_VARIANT[type]}
                                                                size="xs"
                                                                className="badge-soft"
                                                            >
                                                                {OUTPUT_TYPE_LABELS[type]}
                                                            </Badge>
                                                            <Badge
                                                                variant="neutral"
                                                                size="xs"
                                                                className="badge-soft kk-desk-status-workflow"
                                                            >
                                                                {STAGE_LABELS[stageOf(item)]}
                                                            </Badge>
                                                            <Badge
                                                                variant={QUALITY_VARIANTS[quality]}
                                                                size="xs"
                                                                className="badge-soft kk-desk-status-quality"
                                                            >
                                                                Quality: {quality}
                                                            </Badge>
                                                        </span>
                                                        {tags.length === 0 ? null : (
                                                            <small className="kk-desk-card-tags font-mono">
                                                                {tags.map((tag) => `#${tag}`).join(' ')}
                                                            </small>
                                                        )}
                                                        <small className="kk-desk-card-date font-mono">
                                                            {new Date(item.updatedAt).toLocaleDateString()}
                                                        </small>
                                                    </button>
                                                    {props.disabled ? null : (
                                                        <div className="kk-desk-card-footer">
                                                            <select
                                                                className="select select-xs w-full kk-desk-move-select"
                                                                aria-label={`Move ${item.title}`}
                                                                value={stageOf(item)}
                                                                onChange={(event) =>
                                                                    void props.onMove(item.id, event.target.value)
                                                                }
                                                            >
                                                                {DESK_STAGES.map((candidate) => (
                                                                    <option key={candidate} value={candidate}>
                                                                        {STAGE_LABELS[candidate]}
                                                                    </option>
                                                                ))}
                                                            </select>
                                                        </div>
                                                    )}
                                                </li>
                                            );
                                        })}
                                    </ul>
                                )}
                            </section>
                        );
                    })}
                </div>
            ) : props.visible.length === 0 ? (
                <div className="card card-border bg-base-100 shadow-sm">
                    <div className="card-body">
                        <EmptyState testId="no-content">No items match this filter.</EmptyState>
                    </div>
                </div>
            ) : (
                <div className="card card-border bg-base-100 shadow-sm overflow-x-auto kk-desk-table-wrap">
                    <table className="table table-sm kk-desk-table">
                        <caption className="sr-only">Sortable item table</caption>
                        <thead>
                            <tr>
                                <th scope="col">Title</th>
                                <th scope="col">Format</th>
                                <th scope="col">Stage</th>
                                <th scope="col">Quality</th>
                                <th scope="col">Updated</th>
                            </tr>
                        </thead>
                        <tbody>
                            {sortItems(props.visible, props.sortKey).map((item) => {
                                const type = outputTypeOf(item);
                                const quality = qualityOfItem(item);
                                return (
                                    <tr key={item.id}>
                                        <td>
                                            <button
                                                type="button"
                                                className="kk-desk-table-open"
                                                onClick={() => props.onOpen(item.id)}
                                            >
                                                <span className="kk-desk-format-icon" aria-hidden="true">
                                                    {OUTPUT_TYPE_ICONS[type]}
                                                </span>
                                                <span>{item.title === '' ? '(untitled)' : item.title}</span>
                                            </button>
                                        </td>
                                        <td>
                                            <Badge
                                                variant={FORMAT_BADGE_VARIANT[type]}
                                                size="xs"
                                                className="badge-soft"
                                            >
                                                {OUTPUT_TYPE_LABELS[type]}
                                            </Badge>
                                        </td>
                                        <td>
                                            <Badge variant="neutral" size="xs" className="badge-soft">
                                                {STAGE_LABELS[stageOf(item)]}
                                            </Badge>
                                        </td>
                                        <td className="kk-desk-status-quality">
                                            <Badge variant={QUALITY_VARIANTS[quality]} size="xs" className="badge-soft">
                                                Quality: {quality}
                                            </Badge>
                                        </td>
                                        <td className="font-mono">{new Date(item.updatedAt).toLocaleDateString()}</td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}
        </section>
    );
}
