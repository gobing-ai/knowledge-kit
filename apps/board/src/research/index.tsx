import { type ComponentType, type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ResearchDetail, ResearchStatus, ResearchSummary } from '../contracts';
import { ACTIVE_POLL_MS, requestSequence } from '../shared/refresh';
import { createResearchClient, isSafeWebUrl, isTerminalResearchStatus } from './client';

/** The installed host's contribution ABI (`@gobing-ai/spur/board/index.d.ts`, apiVersion 1). */
interface BoardContribution {
    readonly apiVersion: 1;
    readonly component: ComponentType;
}

const STATUS_OPTIONS: readonly { value: '' | ResearchStatus; label: string }[] = [
    { value: '', label: 'All statuses' },
    { value: 'queued', label: 'Queued' },
    { value: 'running', label: 'Running' },
    { value: 'complete', label: 'Complete' },
    { value: 'failed', label: 'Failed' },
    { value: 'incomplete', label: 'Incomplete' },
    { value: 'unknown', label: 'Unknown' },
];

const STATUS_LABELS: Record<ResearchStatus, string> = {
    queued: 'Queued',
    running: 'Running',
    complete: 'Complete',
    failed: 'Failed',
    incomplete: 'Incomplete',
    unknown: 'Unknown',
};

const MODE_LABELS: Record<ResearchSummary['mode'], string> = {
    live: 'Live',
    fixture: 'Fixture',
    unknown: 'Unknown mode',
};

function formatDate(iso: string, estimated?: boolean): string {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return iso;
    const text = new Date(ms).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
    return estimated ? `${text} (est.)` : text;
}

function readInitialSelection(): string | null {
    try {
        const val = new URLSearchParams(window.location.search).get('request');
        return val !== null && val.trim() !== '' ? val.trim() : null;
    } catch {
        return null;
    }
}

function writeSelectionUrl(id: string | null): void {
    try {
        const url = new URL(window.location.href);
        if (id === null || id === '') url.searchParams.delete('request');
        else url.searchParams.set('request', id);
        window.history.replaceState(null, '', url.toString());
    } catch {
        // ignore URL sync errors in constrained environments
    }
}

function newUuid(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = Math.floor(Math.random() * 16);
        const v = c === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
    });
}

function OnlineResearchModule() {
    const client = useMemo(
        () =>
            createResearchClient({
                boardOrigin: typeof window === 'undefined' ? 'http://localhost' : window.location.origin,
                pathname: typeof window === 'undefined' ? '' : window.location.pathname,
            }),
        [],
    );

    const [items, setItems] = useState<ResearchSummary[]>([]);
    const [nextCursor, setNextCursor] = useState<string | null>(null);
    const [actionsEnabled, setActionsEnabled] = useState<boolean>(true);
    const [query, setQuery] = useState<string>('');
    const [statusFilter, setStatusFilter] = useState<'' | ResearchStatus>('');
    const [selectedId, setSelectedId] = useState<string | null>(() => readInitialSelection());
    const [detail, setDetail] = useState<ResearchDetail | null>(null);
    const [detailTab, setDetailTab] = useState<'report' | 'sources'>('report');
    const [loadingList, setLoadingList] = useState<boolean>(true);
    const [loadingMore, setLoadingMore] = useState<boolean>(false);
    const [loadingDetail, setLoadingDetail] = useState<boolean>(false);
    const [listError, setListError] = useState<string | null>(null);
    const [detailError, setDetailError] = useState<string | null>(null);
    const [announcement, setAnnouncement] = useState<string>('');
    const [mobileShowDetail, setMobileShowDetail] = useState<boolean>(() => readInitialSelection() !== null);

    // Composer state: retain requestId across transport retries for the same submit intent.
    const [composerOpen, setComposerOpen] = useState<boolean>(false);
    const [draftQuestion, setDraftQuestion] = useState<string>('');
    const [draftKey, setDraftKey] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState<boolean>(false);
    const [submitError, setSubmitError] = useState<string | null>(null);
    const [submitUnknownWarning, setSubmitUnknownWarning] = useState<boolean>(false);

    const listSeq = useRef(requestSequence());
    const detailSeq = useRef(requestSequence());
    const listScrollRef = useRef<HTMLDivElement | null>(null);
    const savedScrollTop = useRef<number>(0);

    const loadList = useCallback(
        async (opts: { q: string; status: '' | ResearchStatus; cursor?: string | null; append?: boolean }) => {
            const ticket = listSeq.current.begin();
            if (opts.append) setLoadingMore(true);
            else setLoadingList(true);
            setListError(null);
            try {
                const page = await client.listRequests({
                    q: opts.q,
                    status: opts.status,
                    cursor: opts.cursor ?? null,
                });
                if (!listSeq.current.isCurrent(ticket)) return;
                setActionsEnabled(page.actionsEnabled);
                setNextCursor(page.nextCursor);
                setItems((prev) => (opts.append ? [...prev, ...page.items] : page.items));
            } catch (err) {
                if (!listSeq.current.isCurrent(ticket)) return;
                setListError(err instanceof Error ? err.message : 'Unable to load research history.');
            } finally {
                if (listSeq.current.isCurrent(ticket)) {
                    setLoadingList(false);
                    setLoadingMore(false);
                }
            }
        },
        [client],
    );

    const loadDetail = useCallback(
        async (id: string, opts: { silent?: boolean } = {}) => {
            const ticket = detailSeq.current.begin();
            if (!opts.silent) setLoadingDetail(true);
            setDetailError(null);
            try {
                const loaded = await client.getRequest(id);
                if (!detailSeq.current.isCurrent(ticket)) return;
                setDetail(loaded);
                setItems((prev) =>
                    prev.map((row) =>
                        row.id === loaded.id ? { ...row, status: loaded.status, mode: loaded.mode } : row,
                    ),
                );
            } catch (err) {
                if (!detailSeq.current.isCurrent(ticket)) return;
                setDetailError(err instanceof Error ? err.message : 'Unable to load research details.');
                setDetail(null);
            } finally {
                if (detailSeq.current.isCurrent(ticket)) {
                    setLoadingDetail(false);
                }
            }
        },
        [client],
    );

    useEffect(() => {
        void loadList({ q: query, status: statusFilter });
    }, [loadList, query, statusFilter]);

    useEffect(() => {
        if (selectedId === null) {
            setDetail(null);
            return;
        }
        writeSelectionUrl(selectedId);
        void loadDetail(selectedId);
    }, [loadDetail, selectedId]);

    // Poll active selected attempts; stop on terminal status or unmount.
    useEffect(() => {
        if (selectedId === null || detail === null || detail.id !== selectedId) return;
        if (isTerminalResearchStatus(detail.status) || detail.status === 'unknown') return;
        const timer = window.setInterval(() => {
            void loadDetail(selectedId, { silent: true });
        }, ACTIVE_POLL_MS);
        return () => window.clearInterval(timer);
    }, [detail, loadDetail, selectedId]);

    const openComposer = useCallback((prefill = '') => {
        setDraftQuestion(prefill);
        setDraftKey(newUuid());
        setSubmitError(null);
        setSubmitUnknownWarning(false);
        setComposerOpen(true);
    }, []);

    const closeComposer = useCallback(() => {
        setComposerOpen(false);
        setSubmitError(null);
        setSubmitUnknownWarning(false);
    }, []);

    const selectItem = useCallback((id: string) => {
        if (listScrollRef.current !== null) {
            savedScrollTop.current = listScrollRef.current.scrollTop;
        }
        setSelectedId(id);
        setDetailTab('report');
        setMobileShowDetail(true);
    }, []);

    const handleBackToList = useCallback(() => {
        setMobileShowDetail(false);
        window.requestAnimationFrame(() => {
            if (listScrollRef.current !== null) {
                listScrollRef.current.scrollTop = savedScrollTop.current;
            }
        });
    }, []);

    const handleSubmit = useCallback(
        async (event: FormEvent) => {
            event.preventDefault();
            if (submitting) return;
            const trimmed = draftQuestion.trim();
            if (trimmed === '') {
                setSubmitError('Enter a research question before submitting.');
                return;
            }
            const requestId = draftKey ?? newUuid();
            if (draftKey === null) setDraftKey(requestId);
            setSubmitting(true);
            setSubmitError(null);
            setSubmitUnknownWarning(false);
            try {
                const res = await client.submitRequest({ requestId, question: trimmed });
                if (!res.ok || res.summary === undefined) {
                    setSubmitError(res.message ?? 'Submission was rejected.');
                    setAnnouncement(`Submission rejected: ${res.message ?? 'error'}.`);
                    return;
                }
                const summary = res.summary;
                if (summary.status === 'unknown') {
                    setSubmitUnknownWarning(true);
                    setAnnouncement(
                        'Research launch outcome is unknown. Check status before retrying to avoid duplicate cost.',
                    );
                } else {
                    setAnnouncement(`Research request ${STATUS_LABELS[summary.status].toLowerCase()}.`);
                }
                setComposerOpen(false);
                setDraftQuestion('');
                setDraftKey(null);
                setItems((prev) => {
                    const without = prev.filter((item) => item.id !== summary.id);
                    return [summary, ...without];
                });
                selectItem(summary.id);
                await loadList({ q: query, status: statusFilter });
            } catch (err) {
                setSubmitUnknownWarning(true);
                setSubmitError(
                    err instanceof Error
                        ? `${err.message} Retry keeps the same request key.`
                        : 'Network error while submitting. Retry keeps the same request key.',
                );
                setAnnouncement('Network error while submitting research request.');
            } finally {
                setSubmitting(false);
            }
        },
        [client, draftKey, draftQuestion, loadList, query, selectItem, statusFilter, submitting],
    );

    return (
        <div className="kk-board kk-board-research">
            <header className="kk-board-header">
                <div className="kk-board-header-left">
                    <div className="kk-board-header-title-row">
                        <h1>Online Research</h1>
                    </div>
                    <p>Request STORM research and reopen dated reports with projected source evidence.</p>
                </div>
                <div className="kk-board-header-right">
                    <button
                        type="button"
                        className="kk-btn-action"
                        disabled={!actionsEnabled}
                        title={actionsEnabled ? 'Start a new research request' : 'Board actions are disabled.'}
                        onClick={() => openComposer('')}
                    >
                        New research
                    </button>
                </div>
            </header>

            <div className="sr-only" role="status" aria-live="polite">
                {announcement}
            </div>

            {!actionsEnabled ? (
                <div className="kk-research-notice" role="note">
                    Actions are disabled in this project configuration. History and reports remain readable.
                </div>
            ) : null}

            {composerOpen ? (
                <form className="kk-research-composer" onSubmit={handleSubmit}>
                    <label htmlFor="kk-research-question">Research question</label>
                    <input
                        id="kk-research-question"
                        className="kk-research-input"
                        type="text"
                        value={draftQuestion}
                        maxLength={500}
                        placeholder="Which storage engines support resumable imports?"
                        onChange={(e) => setDraftQuestion(e.target.value)}
                    />
                    <p className="kk-research-disclosure">
                        Your question is sent to configured search and model providers and may incur cost.
                    </p>
                    {submitError !== null ? (
                        <div className="kk-research-error" role="alert">
                            {submitError}
                        </div>
                    ) : null}
                    {submitUnknownWarning ? (
                        <div className="kk-research-notice" role="alert">
                            Launch outcome is unknown. Refresh the attempt before submitting again to avoid duplicate
                            cost.
                        </div>
                    ) : null}
                    <div className="kk-research-composer-actions">
                        <button type="submit" className="kk-btn-action" disabled={submitting}>
                            {submitting ? 'Submitting…' : 'Submit'}
                        </button>
                        <button
                            type="button"
                            className="kk-btn-secondary"
                            disabled={submitting}
                            onClick={closeComposer}
                        >
                            Cancel
                        </button>
                    </div>
                </form>
            ) : null}

            <div className="kk-research-toolbar">
                <input
                    className="kk-research-search"
                    type="search"
                    aria-label="Search questions"
                    placeholder="Search questions…"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                />
                <select
                    aria-label="Filter by status"
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as '' | ResearchStatus)}
                >
                    {STATUS_OPTIONS.map((opt) => (
                        <option key={opt.value || 'all'} value={opt.value}>
                            {opt.label}
                        </option>
                    ))}
                </select>
            </div>

            <div className={`kk-research-layout ${mobileShowDetail ? 'kk-research-show-detail' : ''}`}>
                <div className="kk-research-history" ref={listScrollRef}>
                    {loadingList ? <p className="kk-research-muted">Loading history…</p> : null}
                    {listError !== null ? (
                        <div className="kk-research-error" role="alert">
                            {listError}
                        </div>
                    ) : null}
                    {!loadingList && items.length === 0 ? (
                        <div className="kk-research-empty">
                            <p>No research requests match this view.</p>
                            {actionsEnabled ? (
                                <button type="button" className="kk-btn-action" onClick={() => openComposer('')}>
                                    New research
                                </button>
                            ) : null}
                        </div>
                    ) : (
                        <ul className="kk-research-list">
                            {items.map((item) => {
                                const active = item.id === selectedId;
                                return (
                                    <li key={item.id}>
                                        <button
                                            type="button"
                                            className={`kk-research-row ${active ? 'is-selected' : ''}`}
                                            aria-current={active ? 'true' : undefined}
                                            onClick={() => selectItem(item.id)}
                                        >
                                            <span className="kk-research-row-question">{item.question}</span>
                                            <span className="kk-research-row-meta">
                                                <span>{formatDate(item.createdAt, item.createdAtEstimated)}</span>
                                                <span className={`kk-research-badge status-${item.status}`}>
                                                    {STATUS_LABELS[item.status]}
                                                </span>
                                                <span className={`kk-research-badge mode-${item.mode}`}>
                                                    {MODE_LABELS[item.mode]}
                                                </span>
                                            </span>
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                    {nextCursor !== null ? (
                        <button
                            type="button"
                            className="kk-btn-secondary kk-research-load-more"
                            disabled={loadingMore}
                            onClick={() =>
                                void loadList({ q: query, status: statusFilter, cursor: nextCursor, append: true })
                            }
                        >
                            {loadingMore ? 'Loading…' : 'Load more'}
                        </button>
                    ) : null}
                </div>

                <section className="kk-research-detail" aria-label="Research detail">
                    <button type="button" className="kk-btn-secondary kk-research-back" onClick={handleBackToList}>
                        Back
                    </button>
                    {selectedId === null ? (
                        <p className="kk-research-muted">Select a research attempt to view its report and sources.</p>
                    ) : loadingDetail && detail === null ? (
                        <p className="kk-research-muted">Loading report…</p>
                    ) : detailError !== null ? (
                        <div className="kk-research-error" role="alert">
                            {detailError}
                        </div>
                    ) : detail !== null ? (
                        <>
                            <div className="kk-research-detail-header">
                                <h2>{detail.question}</h2>
                                <div className="kk-research-detail-meta">
                                    <span>{formatDate(detail.createdAt, detail.createdAtEstimated)}</span>
                                    <span className={`kk-research-badge status-${detail.status}`}>
                                        {STATUS_LABELS[detail.status]}
                                    </span>
                                    <span className={`kk-research-badge mode-${detail.mode}`}>
                                        {MODE_LABELS[detail.mode]}
                                    </span>
                                    {detail.stage !== null ? <span>Stage: {detail.stage}</span> : null}
                                </div>
                                <div className="kk-research-detail-actions">
                                    <button
                                        type="button"
                                        className="kk-btn-secondary"
                                        onClick={() => void loadDetail(detail.id)}
                                    >
                                        Refresh
                                    </button>
                                    {actionsEnabled && detail.status === 'failed' ? (
                                        <button
                                            type="button"
                                            className="kk-btn-action"
                                            onClick={() => openComposer(detail.question)}
                                        >
                                            Retry
                                        </button>
                                    ) : actionsEnabled ? (
                                        <button
                                            type="button"
                                            className="kk-btn-secondary"
                                            onClick={() => openComposer(detail.question)}
                                        >
                                            Run again
                                        </button>
                                    ) : null}
                                </div>
                            </div>

                            {detail.error !== null ? (
                                <div className="kk-research-error" role="alert">
                                    {detail.error}
                                </div>
                            ) : null}

                            {detail.warnings.length > 0 ? (
                                <ul className="kk-research-warnings">
                                    {detail.warnings.map((warning) => (
                                        <li key={warning}>{warning}</li>
                                    ))}
                                </ul>
                            ) : null}

                            <div className="kk-board-tabs" role="tablist" aria-label="Research view">
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={detailTab === 'report'}
                                    className={detailTab === 'report' ? 'is-active' : ''}
                                    onClick={() => setDetailTab('report')}
                                >
                                    Report
                                </button>
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={detailTab === 'sources'}
                                    className={detailTab === 'sources' ? 'is-active' : ''}
                                    onClick={() => setDetailTab('sources')}
                                >
                                    Sources ({detail.webSourceCount})
                                </button>
                            </div>

                            {detailTab === 'report' ? (
                                detail.report !== null ? (
                                    <pre className="kk-research-report">{detail.report}</pre>
                                ) : (
                                    <p className="kk-research-muted">
                                        Report unavailable ({detail.reportAvailability}).
                                    </p>
                                )
                            ) : (
                                <ol className="kk-research-sources">
                                    {detail.sources.length === 0 ? (
                                        <li className="kk-research-muted">No projected sources available.</li>
                                    ) : (
                                        detail.sources.map((source) => (
                                            <li key={source.id} className="kk-research-source">
                                                <div className="kk-research-source-title">
                                                    {isSafeWebUrl(source.url) ? (
                                                        <a
                                                            href={source.url as string}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                        >
                                                            {source.title ?? source.host ?? source.url}
                                                        </a>
                                                    ) : (
                                                        <span>{source.title ?? source.id}</span>
                                                    )}
                                                    {source.host !== null ? (
                                                        <span className="kk-research-muted"> ({source.host})</span>
                                                    ) : null}
                                                    {source.isLocal ? (
                                                        <span className="kk-research-badge mode-unknown">
                                                            Local input
                                                        </span>
                                                    ) : null}
                                                </div>
                                                <p className="kk-research-source-excerpt">{source.excerpt}</p>
                                            </li>
                                        ))
                                    )}
                                </ol>
                            )}
                        </>
                    ) : null}
                </section>
            </div>
        </div>
    );
}

/** Native Spur Board contribution entry for `kk-research`. */
export const webModule: BoardContribution = {
    apiVersion: 1,
    component: OnlineResearchModule,
};
