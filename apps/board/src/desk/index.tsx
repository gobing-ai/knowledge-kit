import { type ComponentType, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { boardBasePath } from '../shared/api';
import { createDeskClient, type DeskClient, type DeskState } from './client';
import {
    type AccountRows,
    accountCards,
    COVER_HEIGHT,
    COVER_WIDTH,
    clampShotCount,
    clusterIdeas,
    coverLayout,
    DESK_MODES,
    DESK_STAGES,
    type DeskMode,
    type DeskSortKey,
    type DeskViewItem,
    type DeskViewShot,
    filterItems,
    groupByStage,
    ideaStreak,
    lightboxShot,
    MAX_SHOTS,
    MODE_LABELS,
    metricSeries,
    STAGE_LABELS,
    shotTiles,
    sortItems,
    stageCounts,
    stageOf,
    storyboardVisible,
} from './view';
import { VoiceInsights } from './voice-insights';

/**
 * Media Desk — the `kk-desk` Board module (ADR-069 / task 0497).
 *
 * Thin by construction: every rule (stage grouping, relatedness, streak, cover geometry, series) is
 * a pure function in `./view.ts`, and every request goes through `./client.ts`. This file owns the
 * React state and the five panels — Ideas, Pipeline, Studio, Schedule, Voice & Insights — so a
 * missing or refused action degrades to a visible banner instead of a dead control.
 */

/** The host's contribution ABI (`@gobing-ai/spur/board/index.d.ts`, apiVersion 1). */
interface BoardContribution {
    readonly apiVersion: 1;
    readonly component: ComponentType;
}

const TABS = ['Ideas', 'Pipeline', 'Studio', 'Schedule', 'Voice & Insights'] as const;
type DeskTab = (typeof TABS)[number];

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/** One stage column. */
function StageColumn(props: {
    stage: (typeof DESK_STAGES)[number];
    items: DeskViewItem[];
    onOpen: (id: string) => void;
    onMove: (id: string, stage: string) => void;
    disabled: boolean;
}) {
    return (
        <section className="kk-desk-column" aria-label={STAGE_LABELS[props.stage]}>
            <header>
                <h3>{STAGE_LABELS[props.stage]}</h3>
                <span>{props.items.length}</span>
            </header>
            <ul>
                {props.items.map((item) => (
                    <li key={item.id}>
                        <button type="button" className="kk-desk-card" onClick={() => props.onOpen(item.id)}>
                            <strong>{item.title === '' ? '(untitled)' : item.title}</strong>
                            <small>{new Date(item.updatedAt).toLocaleDateString()}</small>
                        </button>
                        {props.disabled ? null : (
                            <select
                                aria-label={`Move ${item.title}`}
                                value={stageOf(item)}
                                onChange={(event) => props.onMove(item.id, event.target.value)}
                            >
                                {DESK_STAGES.map((stage) => (
                                    <option key={stage} value={stage}>
                                        {STAGE_LABELS[stage]}
                                    </option>
                                ))}
                            </select>
                        )}
                    </li>
                ))}
            </ul>
        </section>
    );
}

/** The 1920×1080 cover compositor: an HTML5 Canvas with a typographic fallback. */
function CoverCompositor(props: { title: string; coverText: string; imageSrc?: string }) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const layout = useMemo(() => coverLayout(props.title, props.coverText), [props.title, props.coverText]);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (canvas === null) return;
        canvas.width = COVER_WIDTH;
        canvas.height = COVER_HEIGHT;
        const context = canvas.getContext('2d');
        if (context === null) return;
        context.fillStyle = '#101418';
        context.fillRect(0, 0, COVER_WIDTH, COVER_HEIGHT);
        if (props.imageSrc !== undefined && props.imageSrc !== '') {
            const image = new Image();
            image.crossOrigin = 'anonymous';
            image.onload = () => {
                context.drawImage(image, 0, 0, COVER_WIDTH, COVER_HEIGHT);
                context.fillStyle = 'rgba(16,20,24,0.55)';
                context.fillRect(0, COVER_HEIGHT / 2 - 220, COVER_WIDTH, 440);
                paintText(context);
            };
            image.src = props.imageSrc;
            return;
        }
        paintText(context);

        function paintText(target: CanvasRenderingContext2D): void {
            target.textAlign = 'center';
            target.fillStyle = '#f7f8fa';
            for (const line of layout.title) {
                target.font = `700 ${line.size}px system-ui, -apple-system, "PingFang SC", sans-serif`;
                target.fillText(line.text, COVER_WIDTH / 2, line.y, COVER_WIDTH - 240);
            }
            if (layout.subtitle !== null) {
                target.fillStyle = '#c3c9d4';
                target.font = `400 ${layout.subtitle.size}px system-ui, -apple-system, "PingFang SC", sans-serif`;
                target.fillText(layout.subtitle.text, COVER_WIDTH / 2, layout.subtitle.y, COVER_WIDTH - 240);
            }
        }
    }, [layout, props.imageSrc]);

    return (
        <figure className="kk-desk-cover">
            <canvas ref={canvasRef} width={COVER_WIDTH} height={COVER_HEIGHT} aria-label="Cover preview" />
            <figcaption>
                {COVER_WIDTH}×{COVER_HEIGHT} — Typographic fallback when no cover image was generated.
            </figcaption>
        </figure>
    );
}

/** The whole module. */
function DeskModule() {
    const [state, setState] = useState<DeskState | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [tab, setTab] = useState<DeskTab>('Ideas');
    const [search, setSearch] = useState('');
    const [sortKey, setSortKey] = useState<DeskSortKey>('updated');
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [draftTitle, setDraftTitle] = useState('');
    const [draftBody, setDraftBody] = useState('');
    const [quote, setQuote] = useState('');
    const [revising, setRevising] = useState(false);
    const [mode, setMode] = useState<DeskMode>('article');
    const [shotCount, setShotCount] = useState(0);
    const [shots, setShots] = useState<DeskViewShot[]>([]);
    const [lightbox, setLightbox] = useState<number | null>(null);
    const [shotPrompt, setShotPrompt] = useState('');
    const [accountRows, setAccountRows] = useState<AccountRows>({ accounts: [], posts: [] });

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

    const refresh = useCallback(async () => {
        try {
            setState(await client.state());
            setError(null);
        } catch (cause) {
            setError(messageOf(cause));
        }
        try {
            setAccountRows(await client.accounts());
        } catch {
            /* the account panel is optional chrome; a failure must not blank the workbench */
        }
    }, [client]);

    useEffect(() => {
        void refresh();
    }, [refresh]);

    const items = useMemo<DeskViewItem[]>(() => state?.items ?? [], [state]);
    const visible = useMemo(() => filterItems(items, search), [items, search]);
    const groups = useMemo(() => groupByStage(visible), [visible]);
    const counts = useMemo(() => stageCounts(items), [items]);
    const streak = useMemo(() => ideaStreak(items), [items]);
    const clusters = useMemo(() => clusterIdeas(groups.idea), [groups.idea]);
    const series = useMemo(() => metricSeries(state?.metrics ?? []), [state]);
    const selected = useMemo(() => items.find((item) => item.id === selectedId) ?? null, [items, selectedId]);

    // Keyed on the selection's own fields: a background refresh that rewrites the same item must not
    // clobber an edit in progress, and switching items must always reload the draft.
    useEffect(() => {
        setDraftTitle(selected?.title ?? '');
        setDraftBody(selected?.body ?? '');
    }, [selected?.title, selected?.body]);

    const run = useCallback(
        async (action: () => Promise<{ ok: boolean; code?: string; message?: string }>, okMessage: string) => {
            const result = await action();
            if (result.ok) {
                setNotice(okMessage);
                setError(null);
                await refresh();
                return;
            }
            if (result.code === 'desk.action.disabled') {
                setError('Mutations are disabled (board.actions.enabled is false).');
                return;
            }
            setError(result.message ?? 'the action was refused');
        },
        [refresh],
    );

    const createItem = async (title: string, body: string): Promise<void> => {
        if (title.trim() === '' && body.trim() === '') return;
        await run(() => client.op({ op: 'item.create', title, body }), 'idea captured');
    };

    const moveItem = async (id: string, stage: string): Promise<void> => {
        await run(() => client.op({ op: 'item.update', id, patch: { status: stage, stage } }), `moved to ${stage}`);
    };

    const saveDraft = async (): Promise<void> => {
        if (selected === null) return;
        await run(
            () => client.op({ op: 'item.update', id: selected.id, patch: { title: draftTitle, body: draftBody } }),
            'saved',
        );
    };

    const reviseSelection = async (): Promise<void> => {
        if (selected === null || quote.trim() === '') return;
        setRevising(true);
        await run(
            () =>
                client.post('revise', {
                    id: selected.id,
                    message: `Revise this passage: ${quote}`,
                    quote,
                }),
            'revision applied',
        );
        setRevising(false);
        setQuote('');
    };

    const loadShots = useCallback(
        async (id: string): Promise<void> => {
            try {
                const detail = await client.item(id);
                const storyboard = (detail.productions ?? []).find(
                    (row) => row.kind === 'storyboard' && row.shotsJson !== null,
                );
                if (storyboard?.shotsJson == null) {
                    setShots([]);
                    return;
                }
                setShots(JSON.parse(storyboard.shotsJson) as DeskViewShot[]);
                setMode('script-storyboard');
            } catch {
                setShots([]);
            }
        },
        [client],
    );

    useEffect(() => {
        setLightbox(null);
        setShotPrompt('');
        setMode('article');
        if (selectedId === null) {
            setShots([]);
            return;
        }
        void loadShots(selectedId);
    }, [selectedId, loadShots]);

    const produceItem = async (): Promise<void> => {
        if (selected === null) return;
        await run(
            () =>
                client.post('produce', {
                    id: selected.id,
                    mode,
                    ...(mode === 'script-storyboard' ? { shots: shotCount } : {}),
                }),
            mode === 'script-storyboard' ? 'storyboard produced' : 'article produced',
        );
        await loadShots(selected.id);
    };

    const reviseShot = async (shot: DeskViewShot): Promise<void> => {
        if (selected === null || shotPrompt.trim() === '') return;
        await run(
            () =>
                client.post('revise', {
                    id: selected.id,
                    message: `Revise shot ${shot.no}: ${shotPrompt}`,
                    quote: shot.visual,
                }),
            `shot ${shot.no} revised`,
        );
        setShotPrompt('');
        if (selected !== null) await loadShots(selected.id);
    };

    const regenerateShot = async (shot: DeskViewShot): Promise<void> => {
        if (selected === null) return;
        await run(
            () => client.post('produce/regen', { id: selected.id, target: 'shot', index: shot.no }),
            `shot ${shot.no} regenerated`,
        );
        await loadShots(selected.id);
    };

    const act = async (path: string, okMessage: string): Promise<void> => {
        if (selected === null) return;
        await run(() => client.post(path, { id: selected.id }), okMessage);
    };

    const mutationsDisabled =
        state?.actionsEnabled === false || error === 'Mutations are disabled (board.actions.enabled is false).';

    return (
        <div className="kk-board kk-board-desk">
            {/* The module owns its heading: the host supplies no chrome, so every contribution
                renders its own h1 (the installed-Board suite asserts it by display name). */}
            <h1>Media Desk</h1>
            <nav aria-label="Media Desk views">
                {TABS.map((name) => (
                    <button
                        key={name}
                        type="button"
                        aria-pressed={tab === name}
                        className={tab === name ? 'kk-desk-tab is-active' : 'kk-desk-tab'}
                        onClick={() => setTab(name)}
                    >
                        {name}
                    </button>
                ))}
            </nav>
            {error === null ? null : (
                <p role="alert" className="kk-desk-error">
                    {error}
                </p>
            )}
            {notice === null ? null : (
                <p role="status" className="kk-desk-notice">
                    {notice}
                </p>
            )}

            {tab === 'Ideas' ? (
                <section>
                    <form
                        onSubmit={(event) => {
                            event.preventDefault();
                            const form = new FormData(event.currentTarget);
                            void createItem(String(form.get('title') ?? ''), String(form.get('body') ?? ''));
                            event.currentTarget.reset();
                        }}
                    >
                        <input name="title" placeholder="Idea, URL or quote…" aria-label="New idea" />
                        <input name="body" placeholder="Notes (optional)" aria-label="Idea notes" />
                        <button type="submit" disabled={mutationsDisabled}>
                            Capture
                        </button>
                    </form>
                    <p className="kk-desk-streak">
                        {streak.streak} day streak · {streak.days.length} capture day(s)
                    </p>
                    <h3>Related ideas</h3>
                    <ul className="kk-desk-clusters">
                        {clusters.map((cluster) => (
                            <li key={cluster.lead.id}>
                                <button type="button" onClick={() => setSelectedId(cluster.lead.id)}>
                                    {cluster.lead.title}
                                </button>
                                <small>
                                    {cluster.members.length} related · similarity {cluster.score}
                                </small>
                                <ul>
                                    {cluster.members.map((member) => (
                                        <li key={member.id}>
                                            <button type="button" onClick={() => setSelectedId(member.id)}>
                                                {member.title}
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            </li>
                        ))}
                    </ul>
                </section>
            ) : null}

            {tab === 'Pipeline' ? (
                <section>
                    <p>{DESK_STAGES.map((stage) => `${STAGE_LABELS[stage]}: ${counts[stage]}`).join(' · ')}</p>
                    <input
                        type="search"
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        placeholder="Search items…"
                        aria-label="Search items"
                    />
                    <label>
                        Sort
                        <select value={sortKey} onChange={(event) => setSortKey(event.target.value as DeskSortKey)}>
                            <option value="updated">Updated</option>
                            <option value="title">Title</option>
                            <option value="stage">Stage</option>
                        </select>
                    </label>
                    <div className="kk-desk-kanban">
                        {DESK_STAGES.map((stage) => (
                            <StageColumn
                                key={stage}
                                stage={stage}
                                items={groups[stage]}
                                onOpen={setSelectedId}
                                onMove={(id, next) => void moveItem(id, next)}
                                disabled={mutationsDisabled}
                            />
                        ))}
                    </div>
                    <table className="kk-desk-table">
                        <caption>Sortable item table</caption>
                        <thead>
                            <tr>
                                <th scope="col">Title</th>
                                <th scope="col">Stage</th>
                                <th scope="col">Updated</th>
                            </tr>
                        </thead>
                        <tbody>
                            {sortItems(visible, sortKey).map((item) => (
                                <tr key={item.id}>
                                    <td>
                                        <button type="button" onClick={() => setSelectedId(item.id)}>
                                            {item.title}
                                        </button>
                                    </td>
                                    <td>{STAGE_LABELS[stageOf(item)]}</td>
                                    <td>{new Date(item.updatedAt).toLocaleDateString()}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </section>
            ) : null}

            {tab === 'Studio' ? (
                <section className="kk-desk-studio">
                    {selected === null ? (
                        <p>Pick an item from Ideas or Pipeline.</p>
                    ) : (
                        <>
                            <div className="kk-desk-editor">
                                <input
                                    value={draftTitle}
                                    onChange={(event) => setDraftTitle(event.target.value)}
                                    aria-label="Title"
                                />
                                <textarea
                                    value={draftBody}
                                    onChange={(event) => setDraftBody(event.target.value)}
                                    rows={18}
                                    aria-label="Article body"
                                />
                                <div className="kk-desk-actions">
                                    <button type="button" disabled={mutationsDisabled} onClick={() => void saveDraft()}>
                                        Save
                                    </button>
                                    <button
                                        type="button"
                                        disabled={mutationsDisabled}
                                        onClick={() => void act('undo', 'reverted the last edit')}
                                    >
                                        Undo
                                    </button>
                                    <button
                                        type="button"
                                        disabled={mutationsDisabled}
                                        onClick={() => void act('quality', 'quality gates ran')}
                                    >
                                        Quality gates
                                    </button>
                                    <button
                                        type="button"
                                        disabled={mutationsDisabled}
                                        onClick={() => void act('freeze', 'article frozen')}
                                    >
                                        Freeze
                                    </button>
                                    <button
                                        type="button"
                                        disabled={mutationsDisabled}
                                        onClick={() => void act('publish', 'draft publish launched')}
                                    >
                                        Publish (draft)
                                    </button>
                                    <button
                                        type="button"
                                        disabled={mutationsDisabled}
                                        onClick={() => void act('export', 'exported locally')}
                                    >
                                        Export
                                    </button>
                                </div>
                                <label>
                                    Selected passage
                                    <textarea
                                        value={quote}
                                        onChange={(event) => setQuote(event.target.value)}
                                        rows={2}
                                        aria-label="Selected passage"
                                    />
                                </label>
                                <button
                                    type="button"
                                    disabled={mutationsDisabled || revising}
                                    onClick={() => void reviseSelection()}
                                >
                                    {revising ? 'Revising…' : 'Revise selection'}
                                </button>
                            </div>
                            <fieldset className="kk-desk-mode">
                                <legend>Production</legend>
                                <label>
                                    Mode
                                    <select value={mode} onChange={(event) => setMode(event.target.value as DeskMode)}>
                                        {DESK_MODES.map((candidate) => (
                                            <option key={candidate} value={candidate}>
                                                {MODE_LABELS[candidate]}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                                {mode === 'script-storyboard' ? (
                                    <label>
                                        Shots
                                        <input
                                            type="number"
                                            min={0}
                                            max={MAX_SHOTS}
                                            value={shotCount}
                                            onChange={(event) =>
                                                setShotCount(clampShotCount(Number(event.target.value)))
                                            }
                                            aria-label="Shot count"
                                        />
                                    </label>
                                ) : null}
                                <button type="button" disabled={mutationsDisabled} onClick={() => void produceItem()}>
                                    Produce
                                </button>
                            </fieldset>
                            {storyboardVisible(mode, shots) ? (
                                <section className="kk-desk-storyboard" aria-label="Storyboard">
                                    <h3>Storyboard ({shots.length} shots)</h3>
                                    <ul className="kk-desk-bento">
                                        {shotTiles(shots).map((tile) => (
                                            <li key={tile.no} className={`kk-desk-shot is-${tile.status}`}>
                                                <button type="button" onClick={() => setLightbox(tile.no)}>
                                                    <span className="kk-desk-shot-no">{tile.label}</span>
                                                    <strong>{tile.shot}</strong>
                                                    <p>{tile.visual}</p>
                                                    {tile.voice === '' ? null : (
                                                        <p className="kk-desk-shot-voice">{tile.voice}</p>
                                                    )}
                                                    {tile.frame === null ? null : (
                                                        <img
                                                            src={`${boardBasePath(window.location.pathname)}/api/modules/kk-desk/api/desk/files/${encodeURIComponent(`${selected.id}/${tile.frame}`)}`}
                                                            alt={`Shot ${tile.no}`}
                                                        />
                                                    )}
                                                    <small>{tile.status}</small>
                                                </button>
                                            </li>
                                        ))}
                                    </ul>
                                </section>
                            ) : null}
                            {lightboxShot(shots, lightbox) === null ? null : (
                                <div role="dialog" aria-label={`Shot ${lightbox}`} className="kk-desk-lightbox">
                                    <h3>
                                        Shot {lightbox} · {lightboxShot(shots, lightbox)?.seconds}s
                                    </h3>
                                    <p>{lightboxShot(shots, lightbox)?.visual}</p>
                                    <p>{lightboxShot(shots, lightbox)?.voice}</p>
                                    <label>
                                        Revise this shot
                                        <textarea
                                            value={shotPrompt}
                                            rows={2}
                                            onChange={(event) => setShotPrompt(event.target.value)}
                                            aria-label="Shot revision"
                                        />
                                    </label>
                                    <div className="kk-desk-actions">
                                        <button
                                            type="button"
                                            disabled={mutationsDisabled}
                                            onClick={() => {
                                                const shot = lightboxShot(shots, lightbox);
                                                if (shot !== null) void reviseShot(shot);
                                            }}
                                        >
                                            Revise shot
                                        </button>
                                        <button
                                            type="button"
                                            disabled={mutationsDisabled}
                                            onClick={() => {
                                                const shot = lightboxShot(shots, lightbox);
                                                if (shot !== null) void regenerateShot(shot);
                                            }}
                                        >
                                            Regenerate
                                        </button>
                                        <button type="button" onClick={() => setLightbox(null)}>
                                            Close
                                        </button>
                                    </div>
                                </div>
                            )}
                            <CoverCompositor title={draftTitle} coverText={selected.title} />
                        </>
                    )}
                </section>
            ) : null}

            {tab === 'Schedule' ? (
                <section>
                    <p>
                        {items.filter((item) => stageOf(item) === 'ready' || stageOf(item) === 'published').length}{' '}
                        item(s) on the calendar rail.
                    </p>
                    <ul className="kk-desk-calendar">
                        {sortItems(visible, 'updated').map((item) => (
                            <li key={item.id}>
                                <time dateTime={new Date(item.updatedAt).toISOString().slice(0, 10)}>
                                    {new Date(item.updatedAt).toLocaleDateString()}
                                </time>
                                <button type="button" onClick={() => setSelectedId(item.id)}>
                                    {item.title}
                                </button>
                                <small>{STAGE_LABELS[stageOf(item)]}</small>
                            </li>
                        ))}
                    </ul>
                </section>
            ) : null}

            {tab === 'Voice & Insights' ? (
                <section>
                    <h3>Style cards</h3>
                    <ul>
                        {(state?.styles ?? []).map((card) => (
                            <li key={card.id}>
                                <strong>{card.name}</strong> <small>{card.locale}</small>
                                <p>{card.tone}</p>
                                <ul>
                                    {card.directives.map((line) => (
                                        <li key={line}>{line}</li>
                                    ))}
                                </ul>
                            </li>
                        ))}
                    </ul>
                    <h3>Writing rules</h3>
                    <ul>
                        {(state?.rules ?? []).map((rule) => (
                            <li key={rule.id}>
                                <label>
                                    <input type="checkbox" checked={rule.active} readOnly /> {rule.text}
                                </label>
                            </li>
                        ))}
                    </ul>
                    <VoiceInsights
                        client={client}
                        accounts={accountCards(accountRows).map((card) => card)}
                        disabled={mutationsDisabled}
                        onChanged={() => void refresh()}
                    />
                    <h3>Insights</h3>
                    {series.length === 0 ? (
                        <p>No metrics imported yet.</p>
                    ) : (
                        <ul>
                            {series.map((entry) => (
                                <li key={entry.platform}>
                                    <strong>{entry.platform}</strong> {entry.total} views over {entry.points.length}{' '}
                                    day(s)
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
            ) : null}
        </div>
    );
}

/** Entry the host mounts: no `createRoot`, no private Board context imports. */
export const webModule: BoardContribution = { apiVersion: 1, component: DeskModule };
