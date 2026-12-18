import { Badge, Button, Card, CardBody, EmptyState } from '@gobing-ai/spur/board/ui';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import type { DeskAccountPostRow, DeskClient, DeskReadbackSources, DeskReadbackState } from './client';
import {
    type AudienceFeedbackEntry,
    audienceFeedback,
    type CollectorCard,
    type CollectorDraft,
    type CollectorOverview,
    collectorCards,
    collectorDraft,
    learnRulePayload,
    newIdeaPayload,
    probePayload,
    validateCollectorDraft,
} from './collectors-view';
import { formatDeskHash } from './view';

/**
 * Bot Feedback Collectors — the per-platform `kk bot` readback fleet and the captured audience
 * feedback loop (0561 R2/R3, ADR-069 amendment 2026-12-17).
 *
 * Every rule lives in `collectors-view.ts` (card readiness, comment flattening, draft validation,
 * promotion payloads); this file only draws it. The Configure modal writes `readback.json` through
 * `POST /api/desk/readback` via the shell's guarded `run` seam (403 → the shell's lock banner), and
 * its Test Probe asks the same route with `probeOnly: true` so nothing reaches disk.
 */

/** What the Collectors panel needs from the shell. */
export interface CollectorsPanelProps {
    client: DeskClient;
    /** True when the action plane is locked: every mutating control disables. */
    disabled: boolean;
    /** Execute one guarded mutation through the shell (lock mapping + refresh); `false` when refused. */
    run: (
        action: () => Promise<{ ok: boolean; code?: string; message?: string }>,
        okMessage: string,
    ) => Promise<boolean>;
}

/** The empty form "+ Connect Collector" opens with. */
const NEW_DRAFT: CollectorDraft = { platform: '', botProfile: '', mode: 'plan', source: '', cadence: '' };

/** A `role="dialog"` modal shell, matching the Insights modals (no DOM library). */
function Modal(props: { title: string; onClose: () => void; children: ReactNode }) {
    return (
        <div className="kk-desk-modal-backdrop">
            <div className="kk-desk-modal" role="dialog" aria-modal="true" aria-label={props.title}>
                <header className="kk-desk-modal-head">
                    <h3>{props.title}</h3>
                    <Button variant="ghost" size="xs" aria-label={`Close ${props.title}`} onClick={props.onClose}>
                        Close
                    </Button>
                </header>
                {props.children}
            </div>
        </div>
    );
}

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/** One collector card on the grid. */
function CollectorCardView(props: {
    card: CollectorCard;
    disabled: boolean;
    busy: boolean;
    onSync: () => void;
    onConfigure: () => void;
}) {
    const { card } = props;
    const statusVariant = card.status === 'ready' ? 'success' : card.status === 'expired' ? 'error' : 'neutral';
    const canSync = !props.disabled && !props.busy && card.handles.length > 0;
    return (
        <Card
            variant="bordered"
            className={`kk-desk-collector${card.status === 'expired' ? ' is-expired' : ''}`}
            data-testid={`collector-card-${card.platform}`}
        >
            <CardBody>
                <header className="kk-desk-collector-head">
                    <strong>{card.platform}</strong>
                    <Badge variant={statusVariant} size="xs">
                        {card.status}
                    </Badge>
                </header>
                <div className="kk-desk-collector-meta">
                    <Badge variant="ghost" size="xs">
                        bot: {card.bot}
                    </Badge>
                    <span>
                        {card.mode === 'plan' ? 'kk bot plan' : card.mode === 'endpoint' ? 'kk bot exec' : 'no source'}
                    </span>
                    {card.handles.length > 0 ? <span>· {card.handles.join(', ')}</span> : null}
                    <span data-testid={`collector-cadence-${card.platform}`}>
                        · cadence: {card.cadence ?? 'not set'}
                    </span>
                </div>
                <p className="kk-desk-collector-source" title={card.source ?? ''}>
                    {card.source ?? 'Add a plan or endpoint in readback.json'}
                </p>
                {card.reason === undefined ? null : (
                    <p className="kk-desk-collector-reason" role="note">
                        {card.reason}
                    </p>
                )}
                <footer className="kk-desk-collector-actions">
                    <div className="kk-desk-collector-buttons">
                        <Button variant="ghost" size="xs" disabled={!canSync} onClick={props.onSync}>
                            {card.status === 'expired' ? 'Re-probe' : 'Sync'}
                        </Button>
                        <Button variant="ghost" size="xs" disabled={props.disabled} onClick={props.onConfigure}>
                            Configure
                        </Button>
                    </div>
                    {card.lastRun === null ? null : (
                        <span className="kk-desk-hint" data-testid={`collector-last-run-${card.platform}`}>
                            last run: {card.lastRun.status}
                        </span>
                    )}
                    {card.traceRunId === null ? null : (
                        <a
                            href={formatDeskHash({ tab: 'inspector', runId: card.traceRunId })}
                            className="kk-desk-trace-link"
                        >
                            Trace →
                        </a>
                    )}
                </footer>
            </CardBody>
        </Card>
    );
}

/** The Collectors tab. */
export function CollectorsPanel(props: CollectorsPanelProps) {
    const [readback, setReadback] = useState<DeskReadbackState | null>(null);
    const [overview, setOverview] = useState<CollectorOverview | null>(null);
    const [sources, setSources] = useState<DeskReadbackSources>({});
    const [posts, setPosts] = useState<readonly DeskAccountPostRow[]>([]);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [configError, setConfigError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    /** Draft in the Configure modal; `null` when the modal is closed. */
    const [modal, setModal] = useState<{ draft: CollectorDraft } | null>(null);
    const [draftErrors, setDraftErrors] = useState<string[]>([]);
    const [probe, setProbe] = useState<{ available: boolean; reason?: string } | null>(null);

    const load = useCallback(async () => {
        try {
            const state = await props.client.readback();
            const accounts = await props.client.accounts();
            setReadback(state);
            setSources(state.sources);
            setConfigError(state.configError ?? null);
            setPosts(accounts.posts);
            setOverview(
                collectorCards({
                    sources: state.sources,
                    bots: state.bots,
                    accounts: state.accounts,
                    recentRuns: state.recentRuns,
                }),
            );
            setLoadError(null);
        } catch (cause) {
            setLoadError(messageOf(cause));
        }
    }, [props.client]);

    useEffect(() => {
        void load();
    }, [load]);

    const feedback = useMemo(() => audienceFeedback(posts), [posts]);

    const syncAll = async (): Promise<void> => {
        if (props.disabled || busy) return;
        setBusy(true);
        setError(null);
        try {
            if (await props.run(() => props.client.syncInsights({ all: true }), 'synced every ready collector')) {
                setNotice('Bot Fetch run recorded—open Run Inspector for the trace.');
                await load();
            }
        } catch (cause) {
            setError(messageOf(cause));
        } finally {
            setBusy(false);
        }
    };

    const syncOne = async (card: CollectorCard): Promise<void> => {
        const handle = card.handles[0];
        if (handle === undefined || props.disabled || busy) return;
        setBusy(true);
        setError(null);
        try {
            if (
                await props.run(
                    () => props.client.syncInsights({ platform: card.platform, handle }),
                    `synced ${card.platform}/${handle}`,
                )
            ) {
                await load();
            }
        } catch (cause) {
            setError(messageOf(cause));
        } finally {
            setBusy(false);
        }
    };

    const openConfigure = (platform: string): void => {
        setModal({ draft: platform === '' ? NEW_DRAFT : collectorDraft(platform, sources) });
        setDraftErrors([]);
        setProbe(null);
    };

    const editDraft = (patch: Partial<CollectorDraft>): void => {
        setModal((prior) => (prior === null ? null : { draft: { ...prior.draft, ...patch } }));
        setProbe(null);
    };

    const testProbe = async (): Promise<void> => {
        if (modal === null || props.disabled || busy) return;
        const validation = validateCollectorDraft(modal.draft, sources);
        if (!validation.ok) {
            setDraftErrors(validation.errors);
            setProbe(null);
            return;
        }
        setDraftErrors([]);
        setBusy(true);
        try {
            const result = await props.client.updateReadback(
                probePayload(validation.payload, modal.draft.platform.trim().toLowerCase()),
            );
            if (result.ok) setProbe(result.body.probe);
            else setDraftErrors([result.message]);
        } catch (cause) {
            setDraftErrors([messageOf(cause)]);
        } finally {
            setBusy(false);
        }
    };

    const saveCollector = async (): Promise<void> => {
        if (modal === null || props.disabled || busy) return;
        const validation = validateCollectorDraft(modal.draft, sources);
        if (!validation.ok) {
            setDraftErrors(validation.errors);
            return;
        }
        setDraftErrors([]);
        setBusy(true);
        setError(null);
        try {
            const platform = modal.draft.platform.trim().toLowerCase();
            if (await props.run(() => props.client.updateReadback(validation.payload), `collector ${platform} saved`)) {
                setModal(null);
                setProbe(null);
                await load();
            }
        } catch (cause) {
            setError(messageOf(cause));
        } finally {
            setBusy(false);
        }
    };

    const promoteIdea = async (entry: AudienceFeedbackEntry): Promise<void> => {
        if (props.disabled || busy) return;
        setBusy(true);
        setError(null);
        try {
            await props.run(() => props.client.op(newIdeaPayload(entry)), 'captured new idea from reader feedback');
        } catch (cause) {
            setError(messageOf(cause));
        } finally {
            setBusy(false);
        }
    };

    const promoteRule = async (entry: AudienceFeedbackEntry): Promise<void> => {
        if (props.disabled || busy) return;
        setBusy(true);
        setError(null);
        try {
            await props.run(() => props.client.op(learnRulePayload(entry)), 'draft writing rule added (inactive)');
        } catch (cause) {
            setError(messageOf(cause));
        } finally {
            setBusy(false);
        }
    };

    const latestRunId = readback?.recentRuns[0]?.runId ?? null;

    return (
        <section aria-label="Collectors" className="kk-desk-collectors">
            <div className="kk-desk-content-head">
                <div>
                    <h3>
                        Platform Feedback Collectors (<code>kk bot</code> readback)
                    </h3>
                    <p className="kk-desk-hint">
                        Fetch views, likes, comments and reader questions via <code>readback.json</code> and{' '}
                        <code>kk bot plan</code> / <code>kk bot exec</code>.
                    </p>
                    {readback?.recentRuns[0] === undefined ? null : (
                        <p className="kk-desk-hint" data-testid="collectors-latest-run">
                            Latest Bot Fetch run: <strong>{readback.recentRuns[0].status}</strong>
                        </p>
                    )}
                </div>
                <div className="kk-desk-actions">
                    <Button
                        variant="ghost"
                        size="xs"
                        disabled={props.disabled || busy}
                        onClick={() => openConfigure('')}
                    >
                        + Connect Collector
                    </Button>
                    <Button
                        variant="primary"
                        size="xs"
                        disabled={props.disabled || busy || (overview?.readyCount ?? 0) === 0}
                        loading={busy}
                        onClick={() => void syncAll()}
                    >
                        ↻ Sync All Ready Bots
                    </Button>
                </div>
            </div>

            {loadError === null ? null : (
                <p role="alert" className="kk-board-state kk-desk-error">
                    {loadError}
                </p>
            )}
            {configError === null ? null : (
                <p role="alert" className="kk-board-state kk-desk-error">
                    {configError}
                </p>
            )}
            {error === null ? null : (
                <p role="alert" className="kk-board-state kk-desk-error">
                    {error}
                </p>
            )}
            {notice === null ? null : (
                <p role="status" className="kk-board-state">
                    {notice}
                </p>
            )}

            {overview === null ? (
                loadError === null ? (
                    <p className="kk-desk-hint">Reading collectors…</p>
                ) : null
            ) : overview.cards.length === 0 ? (
                <EmptyState testId="collectors-empty">
                    No collectors yet. Connect one from a plan or endpoint in readback.json.
                </EmptyState>
            ) : (
                <div className="kk-desk-collector-grid">
                    {overview.cards.map((card) => (
                        <CollectorCardView
                            key={card.platform}
                            card={card}
                            disabled={props.disabled}
                            busy={busy}
                            onSync={() => void syncOne(card)}
                            onConfigure={() => openConfigure(card.platform)}
                        />
                    ))}
                </div>
            )}

            <Card variant="bordered" className="kk-desk-feedback">
                <CardBody>
                    <div className="kk-desk-feedback-head">
                        <div>
                            <h3>Captured Audience Feedback &amp; Reader Questions</h3>
                            <p className="kk-desk-hint">
                                High-signal comments pulled by <code>kk bot plan</code> — promote directly into your
                                next idea or writing rule.
                            </p>
                        </div>
                        {latestRunId === null ? null : (
                            <a
                                href={formatDeskHash({ tab: 'inspector', runId: latestRunId })}
                                className="kk-desk-trace-link"
                            >
                                Inspect Bot Fetch Traces →
                            </a>
                        )}
                    </div>
                    {feedback.length === 0 ? (
                        <EmptyState testId="feedback-empty">
                            No captured reader comments yet. Sync a collector with comment readback to see feedback
                            here.
                        </EmptyState>
                    ) : (
                        <div className="kk-desk-feedback-grid">
                            {feedback.map((entry) => (
                                <article
                                    key={entry.key}
                                    className="kk-desk-feedback-card"
                                    data-testid={`feedback-${entry.platform}-${entry.postExternalId}`}
                                >
                                    <header className="kk-desk-feedback-meta">
                                        <Badge variant="neutral" size="xs">
                                            {entry.platform}
                                        </Badge>
                                        <small>On: {entry.postTitle}</small>
                                    </header>
                                    <p className="kk-desk-feedback-text">“{entry.text}”</p>
                                    <footer className="kk-desk-feedback-actions">
                                        <span className="kk-desk-feedback-author">
                                            {entry.likes > 0 ? `👍 ${entry.likes} · ` : ''}
                                            {entry.author === null ? 'reader' : `@${entry.author}`}
                                        </span>
                                        <div className="kk-desk-collector-buttons">
                                            <Button
                                                variant="primary"
                                                size="xs"
                                                disabled={props.disabled || busy}
                                                onClick={() => void promoteIdea(entry)}
                                            >
                                                → New Idea
                                            </Button>
                                            <Button
                                                variant="ghost"
                                                size="xs"
                                                disabled={props.disabled || busy}
                                                onClick={() => void promoteRule(entry)}
                                            >
                                                → Learn Rule
                                            </Button>
                                        </div>
                                    </footer>
                                </article>
                            ))}
                        </div>
                    )}
                </CardBody>
            </Card>

            {modal === null ? null : (
                <Modal
                    title={
                        modal.draft.platform === ''
                            ? 'Connect / Configure Platform Feedback Collector'
                            : `Configure ${modal.draft.platform} collector`
                    }
                    onClose={() => setModal(null)}
                >
                    <div className="kk-desk-collector-form">
                        <label>
                            <span>Platform (canonical)</span>
                            <input
                                className="input input-sm"
                                aria-label="Collector platform"
                                value={modal.draft.platform}
                                onChange={(event) => editDraft({ platform: event.target.value })}
                                placeholder="xhs, wechatmp, juejin, x …"
                            />
                        </label>
                        <label>
                            <span>Bound kk bot profile</span>
                            <input
                                className="input input-sm"
                                aria-label="Collector bot profile"
                                value={modal.draft.botProfile}
                                onChange={(event) => editDraft({ botProfile: event.target.value })}
                                placeholder="defaults to the platform id"
                            />
                        </label>
                        <label>
                            <span>Readback source</span>
                            <select
                                className="select select-sm"
                                aria-label="Collector source mode"
                                value={modal.draft.mode}
                                onChange={(event) => editDraft({ mode: event.target.value as CollectorDraft['mode'] })}
                            >
                                <option value="plan">kk bot plan (file path)</option>
                                <option value="endpoint">kk bot exec (JSON endpoint URL)</option>
                                <option value="none">No source (remove)</option>
                            </select>
                        </label>
                        {modal.draft.mode === 'none' ? null : (
                            <label>
                                <span>
                                    {modal.draft.mode === 'plan'
                                        ? 'Readback plan path (relative paths anchor at desk/)'
                                        : 'Readback endpoint URL'}
                                </span>
                                <input
                                    className="input input-sm"
                                    aria-label="Collector source"
                                    value={modal.draft.source}
                                    onChange={(event) => editDraft({ source: event.target.value })}
                                    placeholder={
                                        modal.draft.mode === 'plan'
                                            ? 'plans/xhs-metrics.yaml'
                                            : 'https://api.example.com/feed/{handle}'
                                    }
                                />
                            </label>
                        )}
                        <label>
                            <span>Schedule cadence (display only, e.g. daily 09:00)</span>
                            <input
                                className="input input-sm"
                                aria-label="Collector schedule cadence"
                                value={modal.draft.cadence}
                                onChange={(event) => editDraft({ cadence: event.target.value })}
                                placeholder="daily 09:00"
                            />
                        </label>
                    </div>
                    {draftErrors.length > 0 ? (
                        <ul role="alert" className="kk-desk-collector-errors">
                            {draftErrors.map((line) => (
                                <li key={line}>{line}</li>
                            ))}
                        </ul>
                    ) : null}
                    {probe === null ? null : (
                        <p role="status" className="kk-desk-collector-probe">
                            {probe.available
                                ? 'Probe PASS — bot profile active and source validated.'
                                : `Probe FAIL — ${probe.reason ?? 'no reason reported'}`}
                        </p>
                    )}
                    <footer className="kk-desk-modal-actions">
                        <Button
                            variant="ghost"
                            size="xs"
                            disabled={props.disabled || busy}
                            onClick={() => void testProbe()}
                        >
                            Test Probe
                        </Button>
                        <Button
                            variant="primary"
                            size="xs"
                            disabled={props.disabled || busy}
                            onClick={() => void saveCollector()}
                        >
                            Save Collector
                        </Button>
                        <Button variant="ghost" size="xs" onClick={() => setModal(null)}>
                            Cancel
                        </Button>
                    </footer>
                </Modal>
            )}
        </section>
    );
}
