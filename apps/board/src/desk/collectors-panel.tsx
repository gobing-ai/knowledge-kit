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
 * promotion payloads); this file only draws it using DaisyUI v5 components (`card-border`, `badge-soft`,
 * `status`, `alert`, `modal`). The Configure modal writes `readback.json` through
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

/** A DaisyUI v5 `modal modal-open` shell, matching the Insights modals. */
function Modal(props: { title: string; onClose: () => void; footer?: ReactNode; children: ReactNode }) {
    return (
        <div className="modal modal-open kk-desk-modal-root">
            <div className="modal-box kk-desk-modal-box" role="dialog" aria-modal="true" aria-label={props.title}>
                <header className="kk-desk-modal-head">
                    <h3>{props.title}</h3>
                    <Button
                        variant="ghost"
                        size="xs"
                        className="kk-desk-btn-circle"
                        aria-label={`Close ${props.title}`}
                        onClick={props.onClose}
                    >
                        ✕
                    </Button>
                </header>
                <div className="kk-desk-modal-body">{props.children}</div>
                {props.footer === undefined ? null : <div className="modal-action">{props.footer}</div>}
            </div>
            <button
                type="button"
                className="modal-backdrop kk-desk-modal-backdrop-btn"
                aria-label={`Dismiss ${props.title}`}
                onClick={props.onClose}
            />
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
    const dotClass =
        card.status === 'ready'
            ? 'kk-desk-status-success'
            : card.status === 'expired'
              ? 'kk-desk-status-error'
              : 'kk-desk-status-muted';
    const canSync = !props.disabled && !props.busy && card.handles.length > 0;
    return (
        <Card
            variant="bordered"
            className={`card-border bg-base-100 shadow-sm kk-desk-collector${card.status === 'expired' ? ' is-expired' : ''}`}
            data-testid={`collector-card-${card.platform}`}
        >
            <CardBody>
                <header className="kk-desk-collector-head">
                    <span className="kk-desk-channel-name">
                        <span className={`status ${dotClass}`} aria-hidden="true" />
                        <strong className="font-mono">{card.platform}</strong>
                    </span>
                    <Badge variant={statusVariant} size="xs" className="badge-soft font-mono">
                        {card.status}
                    </Badge>
                </header>
                <div className="kk-desk-collector-meta">
                    <Badge variant="ghost" size="xs" className="font-mono">
                        bot: {card.bot}
                    </Badge>
                    <span className="font-mono">
                        {card.mode === 'plan' ? 'kk bot plan' : card.mode === 'endpoint' ? 'kk bot exec' : 'no source'}
                    </span>
                    {card.handles.length > 0 ? <span>· {card.handles.join(', ')}</span> : null}
                    <span data-testid={`collector-cadence-${card.platform}`}>
                        · cadence: {card.cadence ?? 'not set'}
                    </span>
                </div>
                <p className="kk-desk-collector-source font-mono" title={card.source ?? ''}>
                    {card.source ?? 'Add a plan or endpoint in readback.json'}
                </p>
                {card.reason === undefined ? null : (
                    <div role="note" className="alert alert-soft kk-desk-alert-error kk-desk-collector-alert">
                        <span>{card.reason}</span>
                    </div>
                )}
                <footer className="kk-desk-collector-actions">
                    <div className="kk-desk-collector-buttons">
                        <Button variant="outline" size="xs" disabled={!canSync} onClick={props.onSync}>
                            {card.status === 'expired' ? 'Re-probe' : 'Sync'}
                        </Button>
                        <Button variant="ghost" size="xs" disabled={props.disabled} onClick={props.onConfigure}>
                            Configure
                        </Button>
                    </div>
                    <div className="kk-desk-collector-tail">
                        {card.lastRun === null ? null : (
                            <span
                                className="kk-desk-hint font-mono"
                                data-testid={`collector-last-run-${card.platform}`}
                            >
                                last: {card.lastRun.status}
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
                    </div>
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
                <div className="kk-desk-ops-title-block">
                    <div className="kk-desk-ops-heading">
                        <h3>
                            Platform Feedback Collectors (<code>kk bot</code> readback)
                        </h3>
                        {overview === null ? null : (
                            <Badge
                                variant={overview.readyCount > 0 ? 'success' : 'neutral'}
                                size="xs"
                                className="badge-soft font-mono"
                            >
                                {overview.readyCount} / {overview.cards.length} ready
                            </Badge>
                        )}
                    </div>
                    <p className="kk-desk-hint">
                        Fetch views, likes, comments and reader questions via <code>readback.json</code> and{' '}
                        <code>kk bot plan</code> / <code>kk bot exec</code>.
                    </p>
                    {readback?.recentRuns[0] === undefined ? null : (
                        <p className="kk-desk-hint font-mono" data-testid="collectors-latest-run">
                            Latest Bot Fetch run: <strong>{readback.recentRuns[0].status}</strong>
                        </p>
                    )}
                </div>
                <div className="kk-desk-actions">
                    <Button
                        variant="outline"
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
                <div role="alert" className="alert alert-soft kk-desk-alert-error">
                    <span>{loadError}</span>
                </div>
            )}
            {configError === null ? null : (
                <div role="alert" className="alert alert-soft kk-desk-alert-warning">
                    <span>{configError}</span>
                </div>
            )}
            {error === null ? null : (
                <div role="alert" className="alert alert-soft kk-desk-alert-error">
                    <span>{error}</span>
                </div>
            )}
            {notice === null ? null : (
                <div role="status" className="alert alert-soft kk-desk-alert-info">
                    <span>{notice}</span>
                </div>
            )}

            {overview === null ? (
                loadError === null ? (
                    <p className="kk-desk-hint">Reading collectors…</p>
                ) : null
            ) : overview.cards.length === 0 ? (
                <Card variant="bordered" className="card-border bg-base-100 shadow-sm">
                    <CardBody>
                        <EmptyState testId="collectors-empty">
                            No collectors yet. Connect one from a plan or endpoint in readback.json.
                        </EmptyState>
                    </CardBody>
                </Card>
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

            <Card variant="bordered" className="card-border bg-base-100 shadow-sm kk-desk-feedback">
                <CardBody>
                    <div className="kk-desk-feedback-head">
                        <div>
                            <div className="kk-desk-ops-heading">
                                <h3>Captured Audience Feedback &amp; Reader Questions</h3>
                                <Badge
                                    variant={feedback.length > 0 ? 'primary' : 'neutral'}
                                    size="xs"
                                    className="badge-soft font-mono"
                                >
                                    {feedback.length}
                                </Badge>
                            </div>
                            <p className="kk-desk-hint">
                                High-signal comments pulled by <code>kk bot plan</code> — promote directly into your
                                next idea or writing rule.
                            </p>
                        </div>
                        {latestRunId === null ? null : (
                            <a
                                href={formatDeskHash({ tab: 'inspector', runId: latestRunId })}
                                className="btn btn-ghost btn-xs kk-desk-trace-link"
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
                                    className="card card-border bg-base-200 kk-desk-feedback-card"
                                    data-testid={`feedback-${entry.platform}-${entry.postExternalId}`}
                                >
                                    <div className="card-body kk-desk-feedback-body">
                                        <header className="kk-desk-feedback-meta">
                                            <Badge variant="primary" size="xs" className="badge-soft font-mono">
                                                {entry.platform}
                                            </Badge>
                                            <small>On: {entry.postTitle}</small>
                                        </header>
                                        <p className="kk-desk-feedback-text">“{entry.text}”</p>
                                        <footer className="kk-desk-feedback-actions">
                                            <span className="kk-desk-feedback-author font-mono">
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
                                    </div>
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
                    footer={
                        <>
                            <Button
                                variant="outline"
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
                        </>
                    }
                >
                    <div className="kk-desk-collector-form">
                        <label className="kk-desk-field">
                            <span>Platform (canonical)</span>
                            <input
                                className="input input-sm w-full"
                                aria-label="Collector platform"
                                value={modal.draft.platform}
                                onChange={(event) => editDraft({ platform: event.target.value })}
                                placeholder="xhs, wechatmp, juejin, x …"
                            />
                        </label>
                        <label className="kk-desk-field">
                            <span>Bound kk bot profile</span>
                            <input
                                className="input input-sm w-full font-mono"
                                aria-label="Collector bot profile"
                                value={modal.draft.botProfile}
                                onChange={(event) => editDraft({ botProfile: event.target.value })}
                                placeholder="defaults to the platform id"
                            />
                        </label>
                        <label className="kk-desk-field kk-desk-field-span">
                            <span>Readback source</span>
                            <select
                                className="select select-sm w-full"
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
                            <label className="kk-desk-field kk-desk-field-span">
                                <span>
                                    {modal.draft.mode === 'plan'
                                        ? 'Readback plan path (relative paths anchor at desk/)'
                                        : 'Readback endpoint URL'}
                                </span>
                                <input
                                    className="input input-sm w-full font-mono"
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
                        <label className="kk-desk-field kk-desk-field-span">
                            <span>Schedule cadence (display only, e.g. daily 09:00)</span>
                            <input
                                className="input input-sm w-full"
                                aria-label="Collector schedule cadence"
                                value={modal.draft.cadence}
                                onChange={(event) => editDraft({ cadence: event.target.value })}
                                placeholder="daily 09:00"
                            />
                        </label>
                    </div>
                    {draftErrors.length > 0 ? (
                        <div role="alert" className="alert alert-soft kk-desk-alert-error">
                            <ul className="kk-desk-collector-errors">
                                {draftErrors.map((line) => (
                                    <li key={line}>{line}</li>
                                ))}
                            </ul>
                        </div>
                    ) : null}
                    {probe === null ? null : (
                        <div
                            role="status"
                            className={`alert alert-soft ${probe.available ? 'kk-desk-alert-success' : 'kk-desk-alert-error'}`}
                        >
                            <span>
                                {probe.available
                                    ? 'Probe PASS — bot profile active and source validated.'
                                    : `Probe FAIL — ${probe.reason ?? 'no reason reported'}`}
                            </span>
                        </div>
                    )}
                </Modal>
            )}
        </section>
    );
}
