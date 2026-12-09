import { Badge, Button, Diagnostic, Loading, ModuleHeader, ModuleShell, ModuleTabs } from '@gobing-ai/spur/board/ui';
import { type ComponentType, useCallback, useEffect, useMemo, useState } from 'react';
import { type BoardClient, boardBasePath, createBoardClient } from '../shared/api';
import { ExternalJobsPanel } from '../shared/external-jobs-panel';
import { createDeskClient, type DeskClient, type DeskState } from './client';
import { ContentPanel } from './content-panel';
import { IdeasPanel, type InboxItem } from './ideas-panel';
import { InsightsPanel } from './insights-panel';
import { SchedulePanel } from './schedule-panel';
import { StudioPanel } from './studio-panel';
import { StylesPanel } from './styles-panel';
import {
    type AccountRows,
    accountCards,
    appendDeskRef,
    availableTags,
    captureRoute,
    clusterIdeas,
    contentFilters,
    DESK_JOB_WORKFLOWS,
    DESK_TAB_LABELS,
    DESK_TABS,
    type DeskLocation,
    type DeskOutputFilter,
    type DeskOutputType,
    type DeskSortKey,
    type DeskTab,
    type DeskViewItem,
    errorHintFor,
    groupByStage,
    deskHash as hashForLocation,
    ideaStreak,
    OUTPUT_FILTER_LABELS,
    parseDeskHash,
    parseRefs,
    schedulePatch,
    stageCounts,
} from './view';

/**
 * Media Desk — the `kk-desk` Board module (ADR-069 / 0497; shell 0507; panels 0508; Studio 0509).
 *
 * Thin by construction: every rule is a pure function in `./view.ts`, every request goes through
 * `./client.ts`, and each view lives in its own panel file. This file owns the module chrome, the
 * loaded state, the single guarded mutation seam (`run`) and the tab/Studio routing.
 */

/** The host's contribution ABI (`@gobing-ai/spur/board/index.d.ts`, apiVersion 1). */
interface BoardContribution {
    readonly apiVersion: 1;
    readonly component: ComponentType;
}

/** `ModuleTabs` id prefix: a tab is `desk-workbench-<id>` and its panel `desk-workbench-panel-<id>`. */
const TABS_ID = 'desk-workbench';

/** The one refusal the UI translates into its lock banner (`apps/cli/src/board/desk.ts`). */
const MUTATION_LOCK = 'Mutations are disabled (board.actions.enabled is false).';

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/** The whole module. */
function DeskModule() {
    const [state, setState] = useState<DeskState | null>(null);
    // The refusal code rides with the message so the hint can tell a lock from a rejected payload.
    const [error, setError] = useState<{ code?: string; message: string } | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [location, setLocation] = useState<DeskLocation>(() =>
        parseDeskHash(typeof globalThis.location === 'undefined' ? '' : globalThis.location.hash),
    );
    const [search, setSearch] = useState('');
    const [sortKey, setSortKey] = useState<DeskSortKey>('updated');
    const [tagFilter, setTagFilter] = useState<string[]>([]);
    const [accountRows, setAccountRows] = useState<AccountRows>({ accounts: [], posts: [] });
    const [inbox, setInbox] = useState<{
        available: boolean;
        diagnostic?: string;
        items: InboxItem[];
    } | null>(null);

    const client: DeskClient = useMemo(
        () =>
            createDeskClient({
                boardOrigin: typeof window === 'undefined' ? 'http://127.0.0.1:4310' : window.location.origin,
                pathname: typeof window === 'undefined' ? '' : window.location.pathname,
                moduleId: 'kk-desk',
                fetchImpl: typeof window === 'undefined' ? undefined : window.fetch.bind(window),
            }),
        [],
    );

    // The shared external-jobs panel reads the Board-level `/api/runs/external-jobs` route, which is
    // not a desk route — it needs the Board client, not the desk client (G866 R6).
    const boardClient: BoardClient = useMemo(
        () =>
            createBoardClient({
                boardOrigin: typeof window === 'undefined' ? 'http://127.0.0.1:4310' : window.location.origin,
                pathname: typeof window === 'undefined' ? '' : window.location.pathname,
                moduleId: 'kk-desk',
                fetchImpl: typeof window === 'undefined' ? undefined : window.fetch.bind(window),
            }),
        [],
    );

    const refresh = useCallback(async () => {
        try {
            setState(await client.state());
            setError(null);
        } catch (cause) {
            setError({ message: messageOf(cause) });
        }
        try {
            setAccountRows(await client.accounts());
        } catch {
            /* the account panel is optional chrome; a failure must not blank the workbench */
        }
        try {
            setInbox(await client.collectInbox());
        } catch {
            /* an unreadable Collect store renders as "unavailable", never as an empty inbox */
            setInbox({ available: false, items: [] });
        }
    }, [client]);

    useEffect(() => {
        void refresh();
    }, [refresh]);

    // The hash is the module's state: tabs and the Studio selection survive a reload, and the
    // browser's own Back button leaves Studio without any extra routing.
    useEffect(() => {
        const next = hashForLocation(location.tab, location.itemId, location.outputType);
        if (typeof globalThis.location !== 'undefined' && globalThis.location.hash !== next) {
            globalThis.location.hash = next;
        }
    }, [location.tab, location.itemId, location.outputType]);

    useEffect(() => {
        const onHashChange = (): void =>
            setLocation(parseDeskHash(typeof globalThis.location === 'undefined' ? '' : globalThis.location.hash));
        globalThis.addEventListener?.('hashchange', onHashChange);
        return () => globalThis.removeEventListener?.('hashchange', onHashChange);
    }, []);

    const items = useMemo<DeskViewItem[]>(() => state?.items ?? [], [state]);
    // One filter path for every tab (G868 R1/R2): search + format filter + tag chips + sort.
    const visible = useMemo(
        () =>
            contentFilters(items, {
                search,
                outputType: location.outputType,
                tags: tagFilter,
                sortKey,
            }),
        [items, search, location.outputType, tagFilter, sortKey],
    );
    const tags = useMemo(() => availableTags(visible), [visible]);
    const groups = useMemo(() => groupByStage(visible), [visible]);
    const counts = useMemo(() => stageCounts(visible), [visible]);
    const streak = useMemo(() => ideaStreak(items), [items]);
    const clusters = useMemo(() => clusterIdeas(groups.idea), [groups.idea]);
    const selected = useMemo(() => items.find((item) => item.id === location.itemId) ?? null, [items, location.itemId]);

    // The single mutation seam: one lock mapping, one refresh, one notice — every panel calls it and
    // none of them decides what a refusal means.
    const run = useCallback(
        async (
            action: () => Promise<{ ok: boolean; code?: string; message?: string }>,
            okMessage: string,
        ): Promise<boolean> => {
            const result = await action();
            if (result.ok) {
                setNotice(okMessage);
                setError(null);
                await refresh();
                return true;
            }
            if (result.code === 'desk.action.disabled') {
                setError({ code: result.code, message: MUTATION_LOCK });
                return false;
            }
            setError({ code: result.code, message: result.message ?? 'the action was refused' });
            return false;
        },
        [refresh],
    );

    // Capture is type-aware: a URL in the title box harvests through the server (SSRF guards live
    // there), anything else creates an item from the chosen output type's template (0514 R1).
    const capture = async (input: { title: string; body: string; outputType: DeskOutputType }): Promise<boolean> => {
        const trimmed = input.title.trim();
        if (trimmed === '' && input.body.trim() === '') return false;
        const isUrl = captureRoute(trimmed) === 'url';
        const result = await run(
            () =>
                isUrl
                    ? client.post('capture-url', { url: trimmed, outputType: input.outputType })
                    : client.op({
                          op: 'item.create',
                          title: input.title,
                          body: input.body,
                          outputType: input.outputType,
                      }),
            isUrl ? 'reference harvested into an idea' : 'idea captured',
        );
        return result;
    };

    const promoteInboxItem = async (item: InboxItem, outputType: DeskOutputType): Promise<void> => {
        await run(
            () =>
                client.op({
                    op: 'item.create',
                    title: item.title,
                    body: item.canonicalUrl ?? item.source,
                    outputType,
                    refs: [
                        {
                            kind: 'collect',
                            itemId: item.id,
                            ...(item.canonicalUrl === null ? {} : { url: item.canonicalUrl }),
                        },
                    ],
                }),
            'idea promoted from Collect',
        );
    };

    const attachReference = async (ideaId: string, item: InboxItem): Promise<void> => {
        const idea = items.find((candidate) => candidate.id === ideaId);
        if (idea === undefined) return;
        const refs = appendDeskRef(parseRefs(idea.refsJson), item);
        await run(() => client.op({ op: 'item.update', id: ideaId, patch: { refs } }), 'reference attached');
    };

    const moveItem = async (id: string, stage: string): Promise<void> => {
        await run(() => client.op({ op: 'item.update', id, patch: { status: stage, stage } }), `moved to ${stage}`);
    };

    // Scheduling writes the slot through the same guarded seam as every other mutation (G868 R3).
    const scheduleItem = async (id: string, dayKey: string | null): Promise<void> => {
        const patch = schedulePatch(dayKey);
        await run(
            () => client.op({ op: 'item.update', id, patch }),
            dayKey === null ? 'slot cleared' : `scheduled for ${dayKey}`,
        );
    };

    const extractStyle = async (url: string): Promise<void> => {
        await run(() => client.post('style/extract', { url }), 'style card extracted');
    };

    const mutationsDisabled = state?.actionsEnabled === false || error?.code === 'desk.action.disabled';

    const openTab = (tab: DeskTab): void =>
        setLocation((prior) => ({ tab, itemId: null, outputType: prior.outputType }));
    const openItem = (id: string): void => setLocation((prior) => ({ ...prior, itemId: id }));

    const tabPanel = () => {
        if (location.tab === 'ideas') {
            return (
                <IdeasPanel
                    items={items}
                    ideas={groups.idea}
                    clusters={clusters}
                    streak={streak}
                    inbox={inbox}
                    disabled={mutationsDisabled}
                    onCreate={capture}
                    onOpen={openItem}
                    onPromote={promoteInboxItem}
                    onAttachRef={attachReference}
                />
            );
        }
        if (location.tab === 'content') {
            return (
                <ContentPanel
                    visible={visible}
                    groups={groups}
                    counts={counts}
                    sortKey={sortKey}
                    onSortKey={setSortKey}
                    tags={tags}
                    activeTags={tagFilter}
                    onToggleTag={(tag) =>
                        setTagFilter((prior) =>
                            prior.includes(tag) ? prior.filter((x) => x !== tag) : [...prior, tag],
                        )
                    }
                    onOpen={openItem}
                    onMove={moveItem}
                    disabled={mutationsDisabled}
                />
            );
        }
        if (location.tab === 'schedule') {
            return (
                <SchedulePanel
                    items={visible}
                    onOpen={openItem}
                    disabled={mutationsDisabled}
                    onSchedule={scheduleItem}
                />
            );
        }
        if (location.tab === 'insights') {
            return (
                <InsightsPanel
                    metrics={state?.metrics ?? []}
                    items={items}
                    accounts={accountCards(accountRows)}
                    client={client}
                    disabled={mutationsDisabled}
                    onChanged={() => void refresh()}
                />
            );
        }
        return (
            <StylesPanel
                styles={state?.styles ?? []}
                rules={state?.rules ?? []}
                disabled={mutationsDisabled}
                onExtract={extractStyle}
                client={client}
                run={run}
            />
        );
    };

    return (
        // `kk-board-desk` is the module's host identity class (the Board's module list and the
        // installed-board E2E key on it), exactly like `kk-board-collect` / `kk-board-itc`.
        <div className="kk-board kk-board-desk">
            <ModuleShell>
                <ModuleHeader
                    icon={<span aria-hidden="true">🗒️</span>}
                    title="Media Desk"
                    subtitle="Capture ideas, run the pipeline, draft in Studio, schedule, and review insights."
                    status={
                        state === null ? null : (
                            <Badge variant="neutral" size="sm">
                                {`${items.length} items · ${streak.streak}-day streak`}
                            </Badge>
                        )
                    }
                    filters={
                        <div className="kk-desk-filters">
                            <input
                                className="input input-sm"
                                type="search"
                                value={search}
                                onChange={(event) => setSearch(event.target.value)}
                                placeholder="Search items…"
                                aria-label="Search items"
                            />
                            <label className="kk-desk-filter">
                                <span>Format</span>
                                <select
                                    className="select select-xs"
                                    value={location.outputType}
                                    onChange={(event) =>
                                        setLocation((prior) => ({
                                            ...prior,
                                            outputType: event.target.value as DeskOutputFilter,
                                        }))
                                    }
                                    aria-label="Filter by format"
                                >
                                    {(Object.keys(OUTPUT_FILTER_LABELS) as DeskOutputFilter[]).map((value) => (
                                        <option key={value} value={value}>
                                            {OUTPUT_FILTER_LABELS[value]}
                                        </option>
                                    ))}
                                </select>
                            </label>
                            <Button variant="ghost" size="xs" onClick={() => void refresh()}>
                                Reload
                            </Button>
                        </div>
                    }
                    tabs={
                        <ModuleTabs
                            tabs={DESK_TABS.map((id) => ({ id, label: DESK_TAB_LABELS[id] }))}
                            value={location.tab}
                            onChange={(id) => openTab(id as DeskTab)}
                            label="Media Desk views"
                            idPrefix={TABS_ID}
                        />
                    }
                />
                {error === null ? null : (
                    <Diagnostic
                        title="The workbench reported a failure"
                        detail={error.message}
                        hint={errorHintFor(error) ?? undefined}
                    />
                )}
                {mutationsDisabled ? (
                    <Diagnostic
                        tone="warning"
                        title="Mutations are disabled"
                        code="board.actions.enabled is false"
                        detail="Every write control in Media Desk is locked; reads, search and filters still work."
                        hint="Enable the action plane in the Board settings to edit, produce or publish from here."
                    />
                ) : null}
                {state === null && error === null ? <Loading size="sm" /> : null}
                <ExternalJobsPanel client={boardClient} workflows={DESK_JOB_WORKFLOWS} />
                {notice === null ? null : (
                    <div role="status" className="kk-board-state kk-desk-notice">
                        <span>{notice}</span>
                        <Button variant="ghost" size="xs" aria-label="Dismiss notice" onClick={() => setNotice(null)}>
                            Dismiss
                        </Button>
                    </div>
                )}
                {/* The panel element always exists: `ModuleTabs` points `aria-controls` at it, so
                    opening Studio swaps the panel's content instead of orphaning that reference. */}
                <div role="tabpanel" id={`${TABS_ID}-panel-${location.tab}`}>
                    {selected === null ? (
                        tabPanel()
                    ) : (
                        // Keyed by item: one item's draft can never leak into the next one.
                        <StudioPanel
                            key={selected.id}
                            item={selected}
                            client={client}
                            disabled={mutationsDisabled}
                            backLabel={DESK_TAB_LABELS[location.tab]}
                            onBack={() => setLocation((prior) => ({ ...prior, itemId: null }))}
                            run={run}
                            frameUrl={(frame) =>
                                `${boardBasePath(window.location.pathname)}/api/modules/kk-desk/api/desk/files/${encodeURIComponent(`${selected.id}/${frame}`)}`
                            }
                        />
                    )}
                </div>
            </ModuleShell>
        </div>
    );
}

/** Entry the host mounts: no `createRoot`, no private Board context imports. */
export const webModule: BoardContribution = { apiVersion: 1, component: DeskModule };
