import {
    Badge,
    Button,
    Card,
    CardBody,
    Diagnostic,
    EmptyState,
    Loading,
    ModuleHeader,
    ModuleShell,
    ModuleTabs,
} from '@gobing-ai/spur/board/ui';
import { type ComponentType, useCallback, useEffect, useMemo, useState } from 'react';
import { type BoardClient, boardBasePath, createBoardClient } from '../shared/api';
import { createDeskClient, type DeskClient, type DeskState, type DeskTemplateRow } from './client';
import { CollectorsPanel } from './collectors-panel';
import { DailyTab } from './daily-tab';
import { StudioItemPicker } from './delegated-tabs';
import { HubPanel, type InboxItem } from './hub-panel';
import { InsightsPanel } from './insights-panel';
import { ItcTab } from './itc-tab';
import { PublishCenter } from './publish-center';
import { RunInspectorPanel } from './run-inspector-panel';
import { SchedulePanel } from './schedule-panel';
import { StudioPanel } from './studio-panel';
import { StylesPanel } from './styles-panel';
import {
    type AccountRows,
    accountCards,
    appendDeskRef,
    availableTags,
    buildNeedsAttention,
    captureRoute,
    contentFilters,
    DESK_OPS_SUBTABS,
    DESK_TAB_LABELS,
    DESK_TABS,
    type DeskLocation,
    type DeskOutputType,
    type DeskSortKey,
    type DeskTab,
    type DeskViewItem,
    errorHintFor,
    formatDeskHash,
    groupByStage,
    ideaStreak,
    isArchived,
    OPS_SUBTAB_LABELS,
    type OpsSubTab,
    OUTPUT_TYPE_ICONS,
    OUTPUT_TYPE_LABELS,
    outputTypeOf,
    parseDeskHash,
    parseRefs,
    type QualityOutcome,
    qualityOf,
    runsOfItem,
    STAGE_LABELS,
    schedulePatch,
    stageCounts,
    stageOf,
    studioTabForOutputType,
} from './view';

/**
 * Media Desk — the `kk-desk` Board module (ADR-069 / 0497; v3 six-tab shell 0556).
 *
 * Thin by construction: every rule is a pure function in `./view.ts`, every request goes through
 * `./client.ts`, and each view lives in its own panel file. This file owns the module chrome, the
 * loaded state, the single guarded mutation seam (`run`) and the hash routing across the six tabs.
 */

/** The host's contribution ABI (`@gobing-ai/spur/board/index.d.ts`, apiVersion 1). */
interface BoardContribution {
    readonly apiVersion: 1;
    readonly component: ComponentType;
}

/** `ModuleTabs` id prefix: a tab is `desk-workbench-<id>` and its panel `desk-workbench-panel-<id>`. */
const TABS_ID = 'desk-workbench';

/** The Schedule & Ops sub-nav's `ModuleTabs` id prefix (`desk-ops-<sub>` / `desk-ops-panel-<sub>`). */
const OPS_TABS_ID = 'desk-ops';

/** The one refusal the UI translates into its lock banner (`apps/cli/src/board/desk.ts`). */
const MUTATION_LOCK = 'Mutations are disabled (board.actions.enabled is false).';

/** The tabs that show one item's Studio; `hub` keeps it for v2 `#tab=ideas&item=` deep links. */
const STUDIO_HOST_TABS: readonly DeskTab[] = ['hub', 'editorial', 'av'];

/** No quality verdict read yet: every card then shows `not judged` rather than a guess. */
const NO_QUALITY: ReadonlyMap<string, QualityOutcome> = new Map();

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
    // `null` until the catalog answers or fails: the capture hint falls back to its built-in text.
    const [templates, setTemplates] = useState<DeskTemplateRow[] | null>(null);
    // Every recorded run across items (the Needs Attention strip) and each item's quality verdict;
    // `null` until the first read settles, so the strip never prints a zero it has not counted.
    // `unreadable` counts the item details the last read had to drop (0556 F3).
    const [recorded, setRecorded] = useState<{
        runs: ReturnType<typeof runsOfItem>;
        quality: Map<string, ReturnType<typeof qualityOf>>;
        unreadable: number;
    } | null>(null);
    // Where the open item was opened from, so Studio's Back returns there (the default is the Hub).
    const [studioOrigin, setStudioOrigin] = useState<DeskLocation>({ tab: 'hub' });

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
        if (typeof globalThis.location === 'undefined') return;
        const current = globalThis.location.hash;
        const next = formatDeskHash(location);
        if (current === next) return;
        // The same state under another spelling (a v2 link, a dropped `type=all`): rewrite the entry
        // in place. Pushing it would trap Back in a loop — the old hash re-parses to this state and
        // pushes forward again (0556 F4).
        if (formatDeskHash(parseDeskHash(current)) === next) {
            globalThis.history?.replaceState(globalThis.history.state, '', next);
            return;
        }
        globalThis.location.hash = next;
    }, [location]);

    useEffect(() => {
        const onHashChange = (): void =>
            setLocation(parseDeskHash(typeof globalThis.location === 'undefined' ? '' : globalThis.location.hash));
        globalThis.addEventListener?.('hashchange', onHashChange);
        return () => globalThis.removeEventListener?.('hashchange', onHashChange);
    }, []);

    useEffect(() => {
        let cancelled = false;
        // The hint is optional chrome: an unreadable catalog leaves the built-in hints in place.
        client.templates().then(
            (catalog) => {
                if (!cancelled) setTemplates(catalog.templates);
            },
            () => undefined,
        );
        return () => {
            cancelled = true;
        };
    }, [client]);

    const items = useMemo<DeskViewItem[]>(() => state?.items ?? [], [state]);
    const activeItems = useMemo(() => items.filter((item) => !isArchived(item)), [items]);

    // Runs and quality verdicts live on the item detail, not on the list state: read every active
    // item once per refresh. An unreadable item leaves its runs unlisted rather than blanking the strip,
    // and the shell names how many were dropped instead of silently counting around them.
    useEffect(() => {
        if (state === null) return;
        let cancelled = false;
        void Promise.all(
            activeItems.map((item) =>
                client.item(item.id).then(
                    (detail) => ({ id: item.id, productions: detail.productions ?? [] }),
                    (): null => null,
                ),
            ),
        ).then((details) => {
            if (cancelled) return;
            const read = details.flatMap((detail) => (detail === null ? [] : [detail]));
            setRecorded({
                runs: read.flatMap((detail) => runsOfItem(detail.id, { productions: detail.productions })),
                quality: new Map(read.map((detail) => [detail.id, qualityOf(detail.productions)])),
                unreadable: details.length - read.length,
            });
        });
        return () => {
            cancelled = true;
        };
    }, [client, state, activeItems]);

    // One filter path for the Pipeline (G868 R1/R2): search + format pills + tag chips + sort.
    const visible = useMemo(
        () =>
            contentFilters(activeItems, {
                search,
                outputType: location.type ?? 'all',
                tags: tagFilter,
                sortKey,
            }),
        [activeItems, search, location.type, tagFilter, sortKey],
    );
    const tags = useMemo(() => availableTags(visible), [visible]);
    const groups = useMemo(() => groupByStage(visible), [visible]);
    const counts = useMemo(() => stageCounts(visible), [visible]);
    const streak = useMemo(() => ideaStreak(items), [items]);
    const attention = useMemo(
        () => (recorded === null ? null : buildNeedsAttention(activeItems, recorded.runs)),
        [activeItems, recorded],
    );
    const selected = useMemo(() => items.find((item) => item.id === location.itemId) ?? null, [items, location.itemId]);

    // The single mutation seam: one lock mapping, one refresh, one notice — every panel calls it and
    // none of them decides what a refusal means.
    const run = useCallback(
        async (
            action: () => Promise<{ ok: boolean; code?: string; message?: string }>,
            okMessage: string,
        ): Promise<boolean> => {
            let result: { ok: boolean; code?: string; message?: string };
            try {
                result = await action();
            } catch (cause) {
                // A transport rejection must surface as the shell error, not an unhandled rejection.
                setError({ code: 'http.transport', message: cause instanceof Error ? cause.message : String(cause) });
                return false;
            }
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

    const openTab = (tab: DeskTab): void => setLocation((prior) => ({ tab, type: prior.type }));
    // Opening an item routes by its format (0556 R1) and remembers where it was opened from.
    const openItem = (id: string): void => {
        const item = items.find((candidate) => candidate.id === id);
        if (item === undefined) return;
        setStudioOrigin({ tab: location.tab, type: location.type, ops: location.ops });
        setLocation({ tab: studioTabForOutputType(outputTypeOf(item)), itemId: id, type: location.type });
    };

    const studio = () =>
        selected === null ? null : (
            // Keyed by item: one item's draft can never leak into the next one.
            <StudioPanel
                key={selected.id}
                item={selected}
                client={client}
                disabled={mutationsDisabled}
                backLabel={DESK_TAB_LABELS[studioOrigin.tab]}
                onBack={() => setLocation({ ...studioOrigin, itemId: undefined })}
                run={run}
                styles={state?.styles ?? []}
                tab={location.tab}
                frameUrl={(frame) =>
                    `${boardBasePath(window.location.pathname)}/api/modules/kk-desk/api/desk/files/${encodeURIComponent(`${selected.id}/${frame}`)}`
                }
            />
        );

    const hubPanel = () => (
        <HubPanel
            items={activeItems}
            attention={attention}
            inbox={inbox}
            templates={templates}
            boardClient={boardClient}
            visible={visible}
            groups={groups}
            counts={counts}
            sortKey={sortKey}
            onSortKey={setSortKey}
            tags={tags}
            activeTags={tagFilter}
            onToggleTag={(tag) =>
                setTagFilter((prior) => (prior.includes(tag) ? prior.filter((x) => x !== tag) : [...prior, tag]))
            }
            outputType={location.type ?? 'all'}
            onOutputType={(filter) =>
                setLocation((prior) => ({ ...prior, type: filter === 'all' ? undefined : filter }))
            }
            onSearch={setSearch}
            search={search}
            quality={recorded?.quality ?? NO_QUALITY}
            onOpen={openItem}
            onMove={moveItem}
            disabled={mutationsDisabled}
            onCreate={capture}
            onPromote={promoteInboxItem}
            onAttachRef={attachReference}
        />
    );

    const opsPanel = (ops: OpsSubTab) => {
        if (ops === 'schedule') {
            return (
                <SchedulePanel
                    items={visible}
                    onOpen={openItem}
                    disabled={mutationsDisabled}
                    onSchedule={scheduleItem}
                />
            );
        }
        if (ops === 'insights') {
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
        if (ops === 'collectors') {
            return <CollectorsPanel client={client} disabled={mutationsDisabled} run={run} />;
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

    const publishPanel = () => (
        <section aria-label="Publish Center" className="kk-desk-delegated">
            <div className="kk-desk-content-head kk-desk-publish-topbar">
                <div className="kk-desk-ops-heading">
                    <h3 className="kk-desk-card-title">Publish Center</h3>
                    <Badge
                        variant={activeItems.length > 0 ? 'primary' : 'neutral'}
                        size="xs"
                        className="badge-soft font-mono"
                    >
                        {activeItems.length}
                    </Badge>
                </div>
                <div className="kk-desk-pub-topbar-end">
                    <label className="kk-desk-pub-picker">
                        <span>Item</span>
                        <select
                            className="select select-sm kk-desk-publish-item-select"
                            aria-label="Publish item"
                            value={location.itemId ?? ''}
                            onChange={(event) =>
                                setLocation((prior) => ({
                                    ...prior,
                                    itemId: event.target.value === '' ? undefined : event.target.value,
                                }))
                            }
                        >
                            <option value="">Choose an item…</option>
                            {activeItems.map((item) => (
                                <option key={item.id} value={item.id}>
                                    {item.title === '' ? '(untitled)' : item.title}
                                </option>
                            ))}
                        </select>
                    </label>
                    {selected === null ? null : (
                        <Button variant="outline" size="xs" asChild>
                            <a
                                href={formatDeskHash({
                                    tab: studioTabForOutputType(outputTypeOf(selected)),
                                    itemId: selected.id,
                                })}
                            >
                                ← Open in Studio
                            </a>
                        </Button>
                    )}
                </div>
            </div>
            {selected === null ? (
                <>
                    <Card variant="bordered" className="card-border bg-base-100 shadow-sm">
                        <CardBody>
                            <EmptyState testId="publish-empty">
                                Choose an item to see its freeze gate, channel matrix, publish DAG, and delivery
                                receipts.
                            </EmptyState>
                        </CardBody>
                    </Card>
                    {activeItems.length === 0 ? null : (
                        <ul className="kk-desk-item-picker" aria-label="Quick pick publish item">
                            {activeItems.map((item) => {
                                const type = outputTypeOf(item);
                                const stage = stageOf(item);
                                return (
                                    <li
                                        key={item.id}
                                        className={`card card-border bg-base-100 shadow-sm kk-desk-picker-card is-${type}`}
                                    >
                                        <button
                                            type="button"
                                            className="kk-desk-picker-btn"
                                            onClick={() => setLocation((prior) => ({ ...prior, itemId: item.id }))}
                                        >
                                            <span className="kk-desk-picker-meta">
                                                <span className="kk-desk-picker-format">
                                                    <span aria-hidden="true">{OUTPUT_TYPE_ICONS[type]}</span>
                                                    <Badge variant="primary" size="xs" className="badge-soft">
                                                        {OUTPUT_TYPE_LABELS[type]}
                                                    </Badge>
                                                </span>
                                                <Badge variant="neutral" size="xs" className="badge-soft">
                                                    {STAGE_LABELS[stage]}
                                                </Badge>
                                            </span>
                                            <strong className="kk-desk-picker-title">
                                                {item.title === '' ? '(untitled)' : item.title}
                                            </strong>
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
                </>
            ) : (
                <PublishCenter
                    key={selected.id}
                    item={selected}
                    client={client}
                    disabled={mutationsDisabled}
                    run={run}
                />
            )}
        </section>
    );

    // Which view the active tab shows. Tabs tasks 0557-0561 own delegate to the existing panels.
    const tabPanel = () => {
        if (STUDIO_HOST_TABS.includes(location.tab) && selected !== null) return studio();
        switch (location.tab) {
            case 'hub':
                return hubPanel();
            case 'editorial':
            case 'av':
                return <StudioItemPicker tab={location.tab} items={activeItems} onOpen={openItem} />;
            case 'publish':
                return publishPanel();
            case 'inspector':
                return <RunInspectorPanel client={client} runId={location.runId} />;
            case 'daily':
                return (
                    <DailyTab
                        client={boardClient}
                        day={location.day}
                        disabled={mutationsDisabled}
                        onSelectDay={(day) => setLocation({ tab: 'daily', day })}
                    />
                );
            case 'itc':
                return (
                    <ItcTab
                        client={boardClient}
                        slug={location.slug}
                        disabled={mutationsDisabled}
                        onSelectSlug={(slug) => setLocation({ tab: 'itc', slug })}
                    />
                );
            case 'ops': {
                const scheduledCount = activeItems.filter((item) =>
                    Boolean(item.scheduledAt || item.publishedAt),
                ).length;
                const activeRuleCount = (state?.rules ?? []).filter((rule) => rule.active).length;
                return (
                    <div className="kk-desk-ops">
                        <div className="kk-desk-ops-bar">
                            <ModuleTabs
                                tabs={DESK_OPS_SUBTABS.map((id) => ({ id, label: OPS_SUBTAB_LABELS[id] }))}
                                value={location.ops ?? 'schedule'}
                                onChange={(id) =>
                                    setLocation((prior) => ({ ...prior, tab: 'ops', ops: id as OpsSubTab }))
                                }
                                label="Schedule & Ops views"
                                idPrefix={OPS_TABS_ID}
                                className="kk-desk-ops-tabs"
                            />
                            <div className="kk-desk-ops-summary">
                                <Badge variant="neutral" size="xs" className="badge-soft font-mono">
                                    {scheduledCount} scheduled
                                </Badge>
                                <Badge variant="neutral" size="xs" className="badge-soft font-mono">
                                    {state?.styles.length ?? 0} styles
                                </Badge>
                                <Badge variant="neutral" size="xs" className="badge-soft font-mono">
                                    {activeRuleCount} active rules
                                </Badge>
                            </div>
                        </div>
                        <div role="tabpanel" id={`${OPS_TABS_ID}-panel-${location.ops ?? 'schedule'}`}>
                            {opsPanel(location.ops ?? 'schedule')}
                        </div>
                    </div>
                );
            }
        }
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
                                {`Capture streak ${streak.streak} · ${streak.days.length} capture day(s) · ${items.length} items`}
                            </Badge>
                        )
                    }
                    filters={
                        <Button
                            variant="ghost"
                            size="xs"
                            className="btn-square kk-desk-reload-btn"
                            aria-label="Reload"
                            title="Reload"
                            data-testid="desk-reload-btn"
                            onClick={() => void refresh()}
                        >
                            <svg
                                aria-hidden="true"
                                width="14"
                                height="14"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                            >
                                <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                                <path d="M21 3v6h-6" />
                            </svg>
                        </Button>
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
                {notice === null ? null : (
                    <div role="status" className="kk-board-state kk-desk-notice">
                        <span>{notice}</span>
                        <Button variant="ghost" size="xs" aria-label="Dismiss notice" onClick={() => setNotice(null)}>
                            Dismiss
                        </Button>
                    </div>
                )}
                {/* Said, not dropped (0556 F3): an unreadable item is missing from the strip and the quality pills. */}
                {recorded?.unreadable ? (
                    <p role="status" className="kk-board-state">
                        {recorded.unreadable === 1 ? '1 item unreadable' : `${recorded.unreadable} items unreadable`} —
                        Needs Attention and the quality pills leave it out; Reload reads it again.
                    </p>
                ) : null}
                {/* The panel element always exists: `ModuleTabs` points `aria-controls` at it, so
                    opening Studio swaps the panel's content instead of orphaning that reference. */}
                <div role="tabpanel" id={`${TABS_ID}-panel-${location.tab}`}>
                    {tabPanel()}
                </div>
            </ModuleShell>
        </div>
    );
}

/** Entry the host mounts: no `createRoot`, no private Board context imports. */
export const webModule: BoardContribution = { apiVersion: 1, component: DeskModule };
