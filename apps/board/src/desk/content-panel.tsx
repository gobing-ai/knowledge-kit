import { Badge, Button, EmptyState } from '@gobing-ai/spur/board/ui';
import { useState } from 'react';
import {
    DESK_STAGES,
    type DeskSortKey,
    type DeskStage,
    type DeskViewItem,
    STAGE_LABELS,
    sortItems,
    stageOf,
} from './view';

/**
 * Content — the Board/Table toggle over the five-stage pipeline (G864/0508 R2).
 *
 * One mode at a time, never both: the toggle replaces the Kanban with the table instead of stacking
 * them, which is what the design's "rather than rendering both simultaneously" asks for.
 */

/** What the Content panel needs from the shell. */
export interface ContentPanelProps {
    /** The filtered items both modes render. */
    visible: readonly DeskViewItem[];
    groups: Record<DeskStage, DeskViewItem[]>;
    counts: Record<DeskStage, number>;
    sortKey: DeskSortKey;
    onSortKey: (key: DeskSortKey) => void;
    onOpen: (id: string) => void;
    onMove: (id: string, stage: string) => Promise<void>;
    disabled: boolean;
}

/** The Content tab. */
export function ContentPanel(props: ContentPanelProps) {
    const [mode, setMode] = useState<'board' | 'table'>('board');

    return (
        <section aria-label="Content">
            <div className="kk-desk-content-head">
                <div className="kk-desk-toggle">
                    <Button
                        variant={mode === 'board' ? 'primary' : 'ghost'}
                        size="xs"
                        aria-pressed={mode === 'board'}
                        onClick={() => setMode('board')}
                    >
                        Board
                    </Button>
                    <Button
                        variant={mode === 'table' ? 'primary' : 'ghost'}
                        size="xs"
                        aria-pressed={mode === 'table'}
                        onClick={() => setMode('table')}
                    >
                        Table
                    </Button>
                </div>
                <label>
                    Sort
                    <select
                        className="select select-xs"
                        value={props.sortKey}
                        onChange={(event) => props.onSortKey(event.target.value as DeskSortKey)}
                    >
                        <option value="updated">Updated</option>
                        <option value="title">Title</option>
                        <option value="stage">Stage</option>
                    </select>
                </label>
            </div>

            {mode === 'board' ? (
                <div className="kk-desk-kanban">
                    {DESK_STAGES.map((stage) => (
                        <section className="kk-desk-column" key={stage} aria-label={STAGE_LABELS[stage]}>
                            <header>
                                <h3>{STAGE_LABELS[stage]}</h3>
                                <Badge variant="neutral" size="xs">
                                    {props.counts[stage]}
                                </Badge>
                            </header>
                            {props.groups[stage].length === 0 ? (
                                <p className="kk-desk-hint">Nothing in {STAGE_LABELS[stage]}.</p>
                            ) : (
                                <ul>
                                    {props.groups[stage].map((item) => (
                                        <li key={item.id}>
                                            <button
                                                type="button"
                                                className="kk-desk-card"
                                                onClick={() => props.onOpen(item.id)}
                                            >
                                                <strong>{item.title === '' ? '(untitled)' : item.title}</strong>
                                                <small>{new Date(item.updatedAt).toLocaleDateString()}</small>
                                            </button>
                                            {props.disabled ? null : (
                                                <select
                                                    className="select select-xs"
                                                    aria-label={`Move ${item.title}`}
                                                    value={stageOf(item)}
                                                    onChange={(event) => void props.onMove(item.id, event.target.value)}
                                                >
                                                    {DESK_STAGES.map((candidate) => (
                                                        <option key={candidate} value={candidate}>
                                                            {STAGE_LABELS[candidate]}
                                                        </option>
                                                    ))}
                                                </select>
                                            )}
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </section>
                    ))}
                </div>
            ) : props.visible.length === 0 ? (
                <EmptyState testId="no-content">No items match this filter.</EmptyState>
            ) : (
                <table className="table table-sm kk-desk-table">
                    <caption>Sortable item table</caption>
                    <thead>
                        <tr>
                            <th scope="col">Title</th>
                            <th scope="col">Stage</th>
                            <th scope="col">Updated</th>
                        </tr>
                    </thead>
                    <tbody>
                        {sortItems(props.visible, props.sortKey).map((item) => (
                            <tr key={item.id}>
                                <td>
                                    <button type="button" onClick={() => props.onOpen(item.id)}>
                                        {item.title === '' ? '(untitled)' : item.title}
                                    </button>
                                </td>
                                <td>{STAGE_LABELS[stageOf(item)]}</td>
                                <td>{new Date(item.updatedAt).toLocaleDateString()}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}
        </section>
    );
}
