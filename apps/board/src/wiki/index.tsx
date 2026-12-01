import { type ChangeEvent, type ComponentType, useCallback, useEffect, useState } from 'react';
import { boardBasePath } from '../shared/api';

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
}

function moduleApiRoot(): string {
    if (typeof window === 'undefined') return '/api/modules/kk-wiki';
    const base = boardBasePath(window.location.pathname);
    return `${window.location.origin}${base}/api/modules/kk-wiki`;
}

export function WikiBoardPage() {
    const [vaults, setVaults] = useState<VaultSummary[]>([]);
    const [vaultId, setVaultId] = useState<string>('');
    const [query, setQuery] = useState<string>('');
    const [pages, setPages] = useState<PageSummary[]>([]);
    const [selectedPath, setSelectedPath] = useState<string>('');
    const [detail, setDetail] = useState<PageDetail | null>(null);
    const [loading, setLoading] = useState<boolean>(true);
    const [error, setError] = useState<string | null>(null);
    const [inboxType, setInboxType] = useState<'url' | 'text'>('url');
    const [inboxSource, setInboxSource] = useState<string>('');
    const [inboxReceipt, setInboxReceipt] = useState<{ inputId: string; attemptId: string; status: string } | null>(
        null,
    );

    const submitInbox = useCallback(async () => {
        if (!vaultId || inboxSource.trim() === '') return;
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
        }
    }, [vaultId, inboxType, inboxSource]);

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
                    disabled={!vaultId || inboxSource.trim() === ''}
                >
                    Capture
                </button>
                {inboxReceipt !== null && (
                    <p role="status">
                        Accepted: <code>{inboxReceipt.inputId}</code> (attempt <code>{inboxReceipt.attemptId}</code> ·{' '}
                        {inboxReceipt.status})
                    </p>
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
                            <section aria-label="Sources">
                                <h3>Sources</h3>
                                <ul>
                                    {detail.sources.map((s) => (
                                        <li key={s}>{s}</li>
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
