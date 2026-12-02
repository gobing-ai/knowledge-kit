import { type ChangeEvent, type ComponentType, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { WikiComputationPreviewResponse, WikiComputationRunSummary } from '../contracts';
import { createBoardClient } from '../shared/api';
import { ACTIVE_POLL_MS } from '../shared/refresh';
import { parseComputationParams, type WikiComputationMetadata, WikiComputationView } from './computation-panel';
import { WikiGraphPanel } from './graph';
import { inferUploadKind, moduleApiRoot, uploadWikiFile, type WikiUploadKind } from './upload';

/**
 * Native Spur Board Wiki Reader module (`kk-wiki`, feature I2 / task 0477).
 *
 * Uses gateway-aware `/api/modules/kk-wiki/api/wiki/...` routes, renders server-sanitized inert
 * HTML, displays outline, outgoing/backlinks, source locators, advisory trust/freshness, and
 * input history with accessible loading/empty/missing/error states.
 */

interface BoardContribution {
    readonly apiVersion: 1;
    readonly component: ComponentType;
}

interface VaultSummary {
    id: string;
    name: string;
}

interface PageSummary {
    path: string;
    slug: string;
    title: string;
    type?: string;
    updatedAt?: string;
}

interface PageDetail {
    path: string;
    title: string;
    type: string;
    tags: string[];
    sources: string[];
    safeHtml: string;
    outline: { level: number; text: string; id: string }[];
    outgoingLinks: { target: string; surface: string | null; resolvedPath: string | null }[];
    backlinks: string[];
    trust: { verified: boolean; advisory: string; updatedAt: string; staleSource: boolean };
    revisionSha256: string;
    computation?: WikiComputationMetadata;
}

interface InputAttempt {
    attemptId: string;
    status: string;
    proposalId?: string;
    error?: string;
}

interface InputRecord {
    inputId: string;
    originType: 'url' | 'text' | 'file';
    originSummary: string;
    status: string;
    captureIds?: string[];
    attempts: InputAttempt[];
    affectedPages: { path: string; sha256: string }[];
    staleReviewFlagged: boolean;
}

type CapabilitiesMap = Record<WikiUploadKind, { available: boolean; reason?: string }>;

interface ProposalView {
    proposalId: string;
    inputId: string;
    valid: boolean;
    errors: string[];
    diffs: {
        path: string;
        action: string;
        preimageSha256: string | null;
        plannedSha256: string;
        sourceLocators: string[];
    }[];
    changes: { path: string; content: string }[];
}

export { moduleApiRoot } from './upload';

function WikiComputationContainer(props: {
    vaultId: string;
    pagePath: string;
    computation: WikiComputationMetadata;
    onMutated: () => void;
}) {
    const [runs, setRuns] = useState<WikiComputationRunSummary[]>([]);
    const [loadingRuns, setLoadingRuns] = useState<boolean>(false);
    const [runsError, setRunsError] = useState<string | null>(null);
    const [paramsJson, setParamsJson] = useState<string>('{}');
    const [preview, setPreview] = useState<WikiComputationPreviewResponse | null>(null);
    const [actionMessage, setActionMessage] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const [busy, setBusy] = useState<boolean>(false);

    // Memoized: `loadRuns` depends on `api`, so a per-render client re-fires the runs effect on every
    // render and floods the reader with GET .../computations/runs (seen in the 0488 Chromium E2E).
    const api = useMemo(
        () =>
            createBoardClient({
                boardOrigin: typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1',
                moduleId: 'kk-wiki',
                pathname: typeof window !== 'undefined' ? window.location.pathname : '/',
            }),
        [],
    );

    const loadRuns = useCallback(async () => {
        if (!props.vaultId || !props.pagePath) return;
        setLoadingRuns(true);
        setRunsError(null);
        try {
            const res = await api.wikiComputationRuns(props.vaultId, props.pagePath);
            setRuns(res.runs);
        } catch (err) {
            setRunsError(err instanceof Error ? err.message : String(err));
        } finally {
            setLoadingRuns(false);
        }
    }, [api, props.vaultId, props.pagePath]);

    useEffect(() => {
        setPreview(null);
        setActionMessage(null);
        setActionError(null);
        void loadRuns();
    }, [loadRuns]);

    const onPreview = async (action: 'admit' | 'revoke' | 'run-and-check') => {
        setBusy(true);
        setActionError(null);
        setActionMessage(null);
        try {
            const params = action === 'run-and-check' ? parseComputationParams(paramsJson) : undefined;
            const res = await api.wikiComputationPreview(props.vaultId, {
                action,
                pagePath: props.pagePath,
                ...(params !== undefined ? { params } : {}),
            });
            if (res.status !== 200 || !('token' in res.body)) {
                const errBody = res.body as { message?: string };
                throw new Error(errBody.message ?? `Preview refused (${res.status})`);
            }
            setPreview(res.body);
            setActionMessage(`Preview ready for ${action}.`);
        } catch (err) {
            setPreview(null);
            setActionError(err instanceof Error ? err.message : String(err));
        } finally {
            setBusy(false);
        }
    };

    const onConfirm = async () => {
        if (preview === null) return;
        setBusy(true);
        setActionError(null);
        try {
            const res = await api.wikiComputationConfirm(props.vaultId, preview.token);
            if (res.status !== 200) {
                const errBody = res.body as { message?: string };
                throw new Error(errBody.message ?? `Action failed (${res.status})`);
            }
            setPreview(null);
            setActionMessage(`Completed ${preview.action}.`);
            await loadRuns();
            props.onMutated();
        } catch (err) {
            setActionError(err instanceof Error ? err.message : String(err));
        } finally {
            setBusy(false);
        }
    };

    return (
        <WikiComputationView
            computation={props.computation}
            runs={runs}
            loadingRuns={loadingRuns}
            runsError={runsError}
            paramsJson={paramsJson}
            preview={preview}
            actionMessage={actionMessage}
            actionError={actionError}
            busy={busy}
            onParamsChange={(e) => setParamsJson(e.target.value)}
            onPreviewAdmit={() => void onPreview('admit')}
            onPreviewRevoke={() => void onPreview('revoke')}
            onPreviewRun={() => void onPreview('run-and-check')}
            onConfirm={() => void onConfirm()}
            onCancel={() => setPreview(null)}
        />
    );
}

export function WikiBoardPage() {
    const [vaults, setVaults] = useState<VaultSummary[]>([]);
    const [vaultId, setVaultId] = useState<string>('');
    const [query, setQuery] = useState<string>('');
    const [pages, setPages] = useState<PageSummary[]>([]);
    const [selectedPath, setSelectedPath] = useState<string>('');
    // 0480 R2: the graph's root follows the open page, and `Recenter` re-roots it without changing
    // what the article below shows.
    const [graphRoot, setGraphRoot] = useState<string | null>(null);
    const [detail, setDetail] = useState<PageDetail | null>(null);
    const [loading, setLoading] = useState<boolean>(true);
    const [error, setError] = useState<string | null>(null);
    const [inboxType, setInboxType] = useState<'url' | 'text'>('url');
    const [inboxSource, setInboxSource] = useState<string>('');
    const [inboxReceipt, setInboxReceipt] = useState<{ inputId: string; attemptId: string; status: string } | null>(
        null,
    );

    const [inputs, setInputs] = useState<InputRecord[]>([]);
    const [proposal, setProposal] = useState<ProposalView | null>(null);
    // One in-flight write at a time: the disabled controls are the UI half of no-duplicate-submission.
    const [busy, setBusy] = useState<boolean>(false);
    const [actionStatus, setActionStatus] = useState<string | null>(null);
    const [capabilities, setCapabilities] = useState<CapabilitiesMap | null>(null);
    const [selectedFile, setSelectedFile] = useState<File | null>(null);
    const [uploadProgress, setUploadProgress] = useState<{ loaded: number; total: number } | null>(null);
    const uploadAbortRef = useRef<AbortController | null>(null);

    const vaultApi = useCallback(
        (suffix: string) => `${moduleApiRoot()}/api/wiki/vaults/${encodeURIComponent(vaultId)}${suffix}`,
        [vaultId],
    );

    const loadCapabilities = useCallback(async () => {
        if (!vaultId) return;
        try {
            const res = await fetch(vaultApi('/inbox/capabilities'), { headers: { accept: 'application/json' } });
            if (res.ok) {
                const data = (await res.json()) as { kinds?: CapabilitiesMap };
                setCapabilities(data.kinds ?? null);
            }
        } catch {
            // Leave capabilities null if probe fails.
        }
    }, [vaultId, vaultApi]);

    const loadInputs = useCallback(async () => {
        if (!vaultId) return;
        try {
            const res = await fetch(vaultApi('/inputs'), { headers: { accept: 'application/json' } });
            if (!res.ok) throw new Error(`Failed to load inputs (${res.status})`);
            setInputs(((await res.json()) as { inputs?: InputRecord[] }).inputs ?? []);
        } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
    }, [vaultId, vaultApi]);

    useEffect(() => {
        void loadInputs();
        void loadCapabilities();
    }, [loadInputs, loadCapabilities]);

    useEffect(() => {
        if (
            !inputs.some((input) =>
                ['received', 'normalizing', 'queued', 'proposing', 'applying'].includes(input.status),
            )
        )
            return;
        const timer = setTimeout(() => void loadInputs(), ACTIVE_POLL_MS);
        return () => clearTimeout(timer);
    }, [inputs, loadInputs]);

    const submitFileUpload = async () => {
        if (!vaultId || !selectedFile) return;
        const controller = new AbortController();
        uploadAbortRef.current = controller;
        setBusy(true);
        setError(null);
        setActionStatus(`Uploading ${selectedFile.name}…`);
        setUploadProgress({ loaded: 0, total: selectedFile.size });
        try {
            const receipt = await uploadWikiFile(vaultId, selectedFile, {
                signal: controller.signal,
                onProgress: (loaded, total) => setUploadProgress({ loaded, total }),
            });
            setInboxReceipt({ inputId: receipt.inputId, attemptId: receipt.attemptId, status: receipt.status });
            setActionStatus(`Uploaded ${selectedFile.name}`);
            setSelectedFile(null);
            await loadInputs();
        } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
            setActionStatus(null);
        } finally {
            uploadAbortRef.current = null;
            setUploadProgress(null);
            setBusy(false);
        }
    };

    const cancelFileUpload = () => {
        uploadAbortRef.current?.abort();
    };

    const postAction = useCallback(
        async (suffix: string, body: unknown): Promise<Record<string, unknown> | null> => {
            setBusy(true);
            setError(null);
            try {
                const res = await fetch(vaultApi(suffix), {
                    method: 'POST',
                    headers: { 'content-type': 'application/json', accept: 'application/json' },
                    body: JSON.stringify(body),
                });
                const data = (await res.json()) as Record<string, unknown>;
                if (!res.ok)
                    throw new Error(typeof data.message === 'string' ? data.message : `Action failed (${res.status})`);
                return data;
            } catch (err) {
                setError(err instanceof Error ? err.message : String(err));
                return null;
            } finally {
                setBusy(false);
                void loadInputs();
            }
        },
        [vaultApi, loadInputs],
    );

    const retryInput = useCallback(
        async (inputId: string) => {
            const data = await postAction(`/inputs/${encodeURIComponent(inputId)}/retry`, {});
            if (data !== null) setActionStatus(`Retry queued: ${String(data.attemptId)} for ${inputId}`);
        },
        [postAction],
    );

    const openProposal = useCallback(
        async (proposalId: string) => {
            setError(null);
            try {
                const res = await fetch(vaultApi(`/proposals/${encodeURIComponent(proposalId)}`), {
                    headers: { accept: 'application/json' },
                });
                const data = (await res.json()) as ProposalView & { message?: string };
                if (!res.ok) throw new Error(data.message ?? `Failed to load proposal (${res.status})`);
                setProposal(data);
            } catch (err) {
                setProposal(null);
                setError(err instanceof Error ? err.message : String(err));
            }
        },
        [vaultApi],
    );

    const reviewProposal = useCallback(
        async (decision: 'accept' | 'reject') => {
            if (proposal === null) return;
            const data = await postAction(`/proposals/${encodeURIComponent(proposal.proposalId)}/review`, { decision });
            if (data !== null) {
                setActionStatus(`Proposal ${proposal.proposalId}: ${String(data.status)}`);
                setProposal(null);
            }
        },
        [proposal, postAction],
    );

    const submitInbox = useCallback(async () => {
        if (!vaultId || inboxSource.trim() === '') return;
        setBusy(true);
        setError(null);
        try {
            const res = await fetch(`${moduleApiRoot()}/api/wiki/vaults/${encodeURIComponent(vaultId)}/inbox/capture`, {
                method: 'POST',
                headers: { 'content-type': 'application/json', accept: 'application/json' },
                body: JSON.stringify({ type: inboxType, source: inboxSource }),
            });
            const data = (await res.json()) as {
                inputId?: string;
                attemptId?: string;
                status?: string;
                message?: string;
            };
            if (!res.ok) throw new Error(data.message ?? `Capture failed (${res.status})`);
            if (data.inputId !== undefined && data.attemptId !== undefined && data.status !== undefined) {
                setInboxReceipt({ inputId: data.inputId, attemptId: data.attemptId, status: data.status });
                setInboxSource('');
            }
        } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        } finally {
            setBusy(false);
            void loadInputs();
        }
    }, [vaultId, inboxType, inboxSource, loadInputs]);

    useEffect(() => {
        let active = true;
        fetch(`${moduleApiRoot()}/api/wiki/vaults`, { headers: { accept: 'application/json' } })
            .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
            .then((data: { vaults?: VaultSummary[] }) => {
                if (!active) return;
                const list = data.vaults ?? [];
                setVaults(list);
                if (list[0] !== undefined) setVaultId(list[0].id);
                setLoading(false);
            })
            .catch((err: unknown) => {
                if (!active) return;
                setError(err instanceof Error ? err.message : String(err));
                setLoading(false);
            });
        return () => {
            active = false;
        };
    }, []);

    const loadPages = useCallback(async (vid: string, q: string) => {
        if (!vid) return;
        setLoading(true);
        setError(null);
        try {
            const url = `${moduleApiRoot()}/api/wiki/vaults/${encodeURIComponent(vid)}/pages?q=${encodeURIComponent(q)}`;
            const res = await fetch(url, { headers: { accept: 'application/json' } });
            if (!res.ok) throw new Error(`Failed to load pages (${res.status})`);
            const data = (await res.json()) as { items?: PageSummary[] };
            setPages(data.items ?? []);
        } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void loadPages(vaultId, query);
    }, [vaultId, query, loadPages]);

    const openPage = useCallback(
        async (path: string) => {
            if (!vaultId || !path) return;
            setSelectedPath(path);
            setGraphRoot(path);
            setError(null);
            try {
                const url = `${moduleApiRoot()}/api/wiki/vaults/${encodeURIComponent(vaultId)}/page?path=${encodeURIComponent(path)}`;
                const res = await fetch(url, { headers: { accept: 'application/json' } });
                if (res.status === 404) {
                    setDetail(null);
                    setError(`Page not found: ${path}`);
                    return;
                }
                if (!res.ok) throw new Error(`Failed to load page (${res.status})`);
                setDetail((await res.json()) as PageDetail);
            } catch (err) {
                setDetail(null);
                setError(err instanceof Error ? err.message : String(err));
            }
        },
        [vaultId],
    );

    const onQueryChange = (event: ChangeEvent<HTMLInputElement>) => setQuery(event.target.value);

    return (
        <section className="kk-board-wiki" aria-label="Wiki Workspace Reader">
            <header className="kk-board-header">
                <h1>Wiki Reader</h1>
                <label htmlFor="kk-wiki-vault">Vault</label>
                <select
                    id="kk-wiki-vault"
                    value={vaultId}
                    onChange={(e) => setVaultId(e.target.value)}
                    disabled={vaults.length === 0}
                >
                    {vaults.map((v) => (
                        <option key={v.id} value={v.id}>
                            {v.name}
                        </option>
                    ))}
                </select>
                <input
                    type="search"
                    aria-label="Search wiki pages"
                    placeholder="Search pages..."
                    value={query}
                    onChange={onQueryChange}
                />
            </header>

            {error !== null && (
                <div role="alert" className="kk-board-error">
                    {error}
                </div>
            )}
            <section className="kk-board-wiki-inbox" aria-label="Wiki Digestion Inbox">
                <h2>Inbox</h2>
                <select
                    aria-label="Inbox input type"
                    value={inboxType}
                    onChange={(e) => setInboxType(e.target.value === 'text' ? 'text' : 'url')}
                >
                    <option value="url">URL</option>
                    <option value="text">Text</option>
                </select>
                <input
                    type="text"
                    aria-label="URL or text to capture"
                    placeholder={inboxType === 'url' ? 'https://...' : 'Paste text...'}
                    value={inboxSource}
                    onChange={(e) => setInboxSource(e.target.value)}
                />
                <button
                    type="button"
                    onClick={() => void submitInbox()}
                    disabled={busy || !vaultId || inboxSource.trim() === ''}
                >
                    Capture
                </button>
                <div className="kk-board-wiki-file-upload">
                    <label htmlFor="kk-wiki-file-input">File</label>
                    <input
                        id="kk-wiki-file-input"
                        type="file"
                        accept=".txt,.md,.pdf,.png,.jpg,.jpeg,.wav,.mp3"
                        disabled={busy || !vaultId}
                        onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                    />
                    <button
                        type="button"
                        disabled={
                            busy ||
                            !vaultId ||
                            selectedFile === null ||
                            (() => {
                                const k = inferUploadKind(selectedFile.name);
                                return k === undefined || capabilities?.[k]?.available !== true;
                            })()
                        }
                        onClick={() => void submitFileUpload()}
                    >
                        Upload File
                    </button>
                    {uploadProgress !== null && (
                        <>
                            <progress
                                aria-label="File upload progress"
                                value={uploadProgress.loaded}
                                max={uploadProgress.total || 1}
                            />
                            <button type="button" onClick={cancelFileUpload}>
                                Cancel
                            </button>
                        </>
                    )}
                    {capabilities !== null && (
                        <p aria-live="polite">
                            Capabilities:{' '}
                            {(['text', 'pdf', 'image', 'audio'] as const)
                                .map((k) =>
                                    capabilities[k].available
                                        ? `${k}: ready`
                                        : `${k}: unavailable (${capabilities[k].reason ?? 'missing'})`,
                                )
                                .join(' · ')}
                        </p>
                    )}
                    {capabilities === null && <p role="status">Checking file capabilities…</p>}
                </div>
                {inboxReceipt !== null && (
                    <p role="status">
                        Accepted: <code>{inboxReceipt.inputId}</code> (attempt <code>{inboxReceipt.attemptId}</code> ·{' '}
                        {inboxReceipt.status})
                    </p>
                )}
                {actionStatus !== null && <p role="status">{actionStatus}</p>}
                <h3>Inputs</h3>
                {inputs.length === 0 ? (
                    <p>No captured inputs yet.</p>
                ) : (
                    <ul aria-label="Captured inputs">
                        {inputs.map((input) => {
                            const latest = input.attempts[input.attempts.length - 1];
                            const proposalId = [...input.attempts].reverse().find((a) => a.proposalId)?.proposalId;
                            const lastError = [...input.attempts].reverse().find((a) => a.error !== undefined)?.error;
                            return (
                                <li key={input.inputId} data-input-id={input.inputId}>
                                    <code>{input.inputId}</code> · {input.originType} · {input.originSummary} ·{' '}
                                    <strong>{input.status}</strong>
                                    {latest !== undefined && (
                                        <>
                                            {' '}
                                            (attempt <code>{latest.attemptId}</code>)
                                        </>
                                    )}
                                    {input.staleReviewFlagged && <> · stale review</>}
                                    {lastError !== undefined && <p role="alert">Error: {lastError}</p>}
                                    <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => void retryInput(input.inputId)}
                                    >
                                        Retry
                                    </button>
                                    {proposalId !== undefined && (
                                        <button
                                            type="button"
                                            disabled={busy}
                                            onClick={() => void openProposal(proposalId)}
                                        >
                                            Review proposal
                                        </button>
                                    )}
                                    {input.originType === 'file' && input.captureIds && input.captureIds.length > 0 && (
                                        <a
                                            href={`${vaultApi(`/inputs/${encodeURIComponent(input.inputId)}/captures/${encodeURIComponent(input.captureIds[input.captureIds.length - 1] ?? '')}/original`)}`}
                                            download
                                        >
                                            Download original
                                        </a>
                                    )}
                                    {input.affectedPages.map((page) => (
                                        <button key={page.path} type="button" onClick={() => void openPage(page.path)}>
                                            Open {page.path}
                                        </button>
                                    ))}
                                </li>
                            );
                        })}
                    </ul>
                )}
                {proposal !== null && (
                    <section aria-label="Proposal review">
                        <h3>
                            Proposal {proposal.proposalId} <span>unverified</span>
                        </h3>
                        {proposal.errors.map((e) => (
                            <p key={e} role="alert">
                                {e}
                            </p>
                        ))}
                        <table>
                            <thead>
                                <tr>
                                    <th scope="col">Path</th>
                                    <th scope="col">Action</th>
                                    <th scope="col">Preimage → planned</th>
                                    <th scope="col">Sources</th>
                                </tr>
                            </thead>
                            <tbody>
                                {proposal.diffs.map((d) => (
                                    <tr key={d.path}>
                                        <td>{d.path}</td>
                                        <td>{d.action}</td>
                                        <td>
                                            <code>{(d.preimageSha256 ?? 'none').slice(0, 12)}</code> →{' '}
                                            <code>{d.plannedSha256.slice(0, 12)}</code>
                                        </td>
                                        <td>{d.sourceLocators.join(', ')}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                        {proposal.changes.map((c) => (
                            <figure key={c.path}>
                                <figcaption>Planned content for {c.path}</figcaption>
                                <pre className="kk-wiki-body">{c.content}</pre>
                            </figure>
                        ))}
                        <button
                            type="button"
                            disabled={busy || !proposal.valid}
                            onClick={() => void reviewProposal('accept')}
                        >
                            Accept
                        </button>
                        <button type="button" disabled={busy} onClick={() => void reviewProposal('reject')}>
                            Reject
                        </button>
                    </section>
                )}
            </section>
            {loading && <div aria-busy="true">Loading wiki pages…</div>}

            <div className="kk-board-wiki-layout">
                <nav aria-label="Wiki pages">
                    {pages.length === 0 && !loading ? (
                        <p>No pages match your query.</p>
                    ) : (
                        <ul>
                            {pages.map((p) => (
                                <li key={p.path}>
                                    <button
                                        type="button"
                                        aria-current={selectedPath === p.path ? 'page' : undefined}
                                        onClick={() => void openPage(p.path)}
                                    >
                                        {p.title}
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </nav>

                <article aria-label="Wiki page content">
                    {detail === null ? (
                        <p>Select a page to inspect content, backlinks, and source provenance.</p>
                    ) : (
                        <>
                            <h2>{detail.title}</h2>
                            <p>
                                Trust: <strong>{detail.trust.advisory}</strong> · Updated: {detail.trust.updatedAt}
                            </p>
                            {detail.outline.length > 0 && (
                                <aside aria-label="Page outline">
                                    <h3>Outline</h3>
                                    <ul>
                                        {detail.outline.map((h) => (
                                            <li key={`${h.level}-${h.id}`}>{h.text}</li>
                                        ))}
                                    </ul>
                                </aside>
                            )}
                            <pre className="kk-wiki-body">{detail.safeHtml.replace(/<[^>]+>/g, '')}</pre>
                            {detail.computation !== undefined && (
                                <WikiComputationContainer
                                    vaultId={vaultId}
                                    pagePath={detail.path}
                                    computation={detail.computation}
                                    onMutated={() => void openPage(detail.path)}
                                />
                            )}
                            {/* Computation pages sit outside the validated page index, so they have no graph neighborhood. */}
                            {detail.computation === undefined && (
                                <WikiGraphPanel
                                    source={{ vaultId, moduleApiRoot: moduleApiRoot() }}
                                    rootPath={graphRoot}
                                    onOpen={(path) => void openPage(path)}
                                    onRecenter={(path) => setGraphRoot(path)}
                                />
                            )}
                            <section aria-label="Sources">
                                <h3>Sources</h3>
                                <ul>
                                    {detail.sources.map((s) => (
                                        <li key={s}>{s}</li>
                                    ))}
                                </ul>
                            </section>
                            <section aria-label="Outgoing links">
                                <h3>Links</h3>
                                <ul>
                                    {detail.outgoingLinks.map((link) => (
                                        <li key={`${link.target}-${link.surface ?? ''}`}>
                                            {link.resolvedPath === null ? (
                                                <span>{link.surface ?? link.target} (unresolved)</span>
                                            ) : (
                                                <button
                                                    type="button"
                                                    onClick={() => void openPage(link.resolvedPath ?? '')}
                                                >
                                                    {link.surface ?? link.target}
                                                </button>
                                            )}
                                        </li>
                                    ))}
                                </ul>
                            </section>
                            <section aria-label="Backlinks">
                                <h3>Backlinks</h3>
                                <ul>
                                    {detail.backlinks.map((b) => (
                                        <li key={b}>
                                            <button type="button" onClick={() => void openPage(b)}>
                                                {b}
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            </section>
                        </>
                    )}
                </article>
            </div>
        </section>
    );
}

export const webModule: BoardContribution = {
    apiVersion: 1,
    component: WikiBoardPage,
};
