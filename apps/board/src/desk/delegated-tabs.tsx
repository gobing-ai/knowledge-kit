import { EmptyState } from '@gobing-ai/spur/board/ui';
import { useEffect, useState } from 'react';
import type { DeskClient, DeskProductionRow } from './client';
import { PublishDrawer } from './publish-drawer';
import type { MutationResult } from './studio-panel';
import {
    DESK_OUTPUT_TYPES,
    DESK_TAB_LABELS,
    type DeskViewItem,
    OUTPUT_TYPE_ICONS,
    OUTPUT_TYPE_LABELS,
    outputTypeOf,
    STAGE_LABELS,
    stageOf,
    studioTabForOutputType,
} from './view';

/**
 * Interim panels for the tabs tasks 0557-0561 own (0556 Plan step 4).
 *
 * Editorial Studio and A/V Production keep the existing StudioPanel body behind an item picker,
 * Publish Center puts the existing publish drawer behind an item selector, and Run Inspector and
 * Collectors are honest placeholders that name their own task. Each is replaced whole when its task
 * lands; nothing here is meant to grow.
 */

/** The Studio tabs that delegate to the existing StudioPanel until 0557/0558. */
export type StudioTab = 'editorial' | 'av';

/** The prompt shown when a Studio tab is open with no item selected. */
export function StudioItemPicker(props: {
    tab: StudioTab;
    items: readonly DeskViewItem[];
    onOpen: (id: string) => void;
}) {
    const formats = DESK_OUTPUT_TYPES.filter((type) => studioTabForOutputType(type) === props.tab);
    const candidates = props.items.filter((item) => studioTabForOutputType(outputTypeOf(item)) === props.tab);
    return (
        <section aria-label={DESK_TAB_LABELS[props.tab]} className="kk-desk-delegated">
            <h3>{DESK_TAB_LABELS[props.tab]}</h3>
            {candidates.length === 0 ? (
                <EmptyState testId="studio-picker-empty">
                    No {formats.map((type) => OUTPUT_TYPE_LABELS[type]).join(' or ')} items yet. Capture one on Hub
                    &amp; Pipeline.
                </EmptyState>
            ) : (
                <>
                    <p className="kk-desk-hint">Choose the item to work on.</p>
                    <ul className="kk-desk-item-picker">
                        {candidates.map((item) => (
                            <li key={item.id}>
                                <button type="button" onClick={() => props.onOpen(item.id)}>
                                    <span aria-hidden="true">{OUTPUT_TYPE_ICONS[outputTypeOf(item)]}</span>
                                    <strong>{item.title === '' ? '(untitled)' : item.title}</strong>
                                    <small>{STAGE_LABELS[stageOf(item)]}</small>
                                </button>
                            </li>
                        ))}
                    </ul>
                </>
            )}
        </section>
    );
}

/** Publish Center's props: the drawer's, plus the item selector the shell routes through the hash. */
export interface PublishTabProps {
    client: DeskClient;
    /** Every active item the selector lists. */
    items: readonly DeskViewItem[];
    /** The selected item, or `undefined` before a choice. */
    itemId: string | undefined;
    onPick: (id: string | undefined) => void;
    /** True when the action plane is locked (every mutating control disables). */
    disabled: boolean;
    /** Execute one guarded mutation through the shell (lock mapping + refresh). */
    run: (action: () => Promise<MutationResult>, okMessage: string) => Promise<boolean>;
}

/** Publish Center: an item selector over the existing publish drawer (0560 replaces it). */
export function PublishTab(props: PublishTabProps) {
    const [productions, setProductions] = useState<readonly DeskProductionRow[]>([]);
    useEffect(() => {
        if (props.itemId === undefined) {
            setProductions([]);
            return;
        }
        let cancelled = false;
        // An unreadable item leaves the drawer without receipts; the drawer's own calls still report.
        props.client
            .item(props.itemId)
            .then(
                (detail) => detail.productions ?? [],
                (): DeskProductionRow[] => [],
            )
            .then((rows) => {
                if (!cancelled) setProductions(rows);
            });
        return () => {
            cancelled = true;
        };
    }, [props.client, props.itemId]);

    return (
        <section aria-label="Publish Center" className="kk-desk-delegated">
            <h3>Publish Center</h3>
            <p className="kk-desk-hint">
                Channel targets and receipts arrive with a later task; this is the existing publish drawer.
            </p>
            <label>
                Item
                <select
                    className="select select-sm"
                    aria-label="Publish item"
                    value={props.itemId ?? ''}
                    onChange={(event) => props.onPick(event.target.value === '' ? undefined : event.target.value)}
                >
                    <option value="">Choose an item…</option>
                    {props.items.map((item) => (
                        <option key={item.id} value={item.id}>
                            {item.title === '' ? '(untitled)' : item.title}
                        </option>
                    ))}
                </select>
            </label>
            {props.itemId === undefined ? (
                <EmptyState testId="publish-empty">
                    Choose an item to see its channel readiness and publish receipts.
                </EmptyState>
            ) : (
                <PublishDrawer
                    client={props.client}
                    itemId={props.itemId}
                    disabled={props.disabled}
                    run={props.run}
                    productions={productions}
                />
            )}
        </section>
    );
}

/** Run Inspector placeholder: names the run the hash selected until 0557 builds the timeline. */
export function RunInspectorTab(props: { client: DeskClient; runId: string | undefined }) {
    return (
        <section aria-label="Run Inspector" className="kk-desk-delegated">
            <h3>Run Inspector</h3>
            {props.runId === undefined ? (
                <EmptyState testId="inspector-empty">
                    No run selected. Failed Runs on Hub &amp; Pipeline lead here.
                </EmptyState>
            ) : (
                <>
                    <p>
                        Run <code>{props.runId}</code> is selected.{' '}
                        <a href={props.client.runUrl(props.runId)}>Open it on the Board</a>.
                    </p>
                    <p className="kk-desk-hint">The run timeline, retries and gate answers arrive with a later task.</p>
                </>
            )}
        </section>
    );
}

/** Collectors placeholder: the collector fleet view (kk bot batch feedback collectors) is task 0561's. */
export function CollectorsNotice() {
    return (
        <section aria-label="Collectors" className="kk-desk-delegated">
            <h3>Collectors</h3>
            <p className="kk-desk-hint">
                The collector fleet view arrives with a later task; runs stay on the Collect module until then.
            </p>
        </section>
    );
}
