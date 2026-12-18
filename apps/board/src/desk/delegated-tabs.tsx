import { EmptyState } from '@gobing-ai/spur/board/ui';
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
 * Editorial Studio and A/V Production keep the existing StudioPanel body behind an item picker, and
 * Collectors is an honest placeholder that names its own task. Each is replaced whole when its task
 * lands; nothing here is meant to grow. Publish Center (0560) moved into its own console
 * (`publish-center.tsx`) mounted by the shell's publish tab.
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
