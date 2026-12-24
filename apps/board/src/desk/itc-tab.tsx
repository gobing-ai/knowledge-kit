/**
 * G88/0566 — the IT Content interim tab: a content-folder picker over `/api/articles` feeding the
 * shared `<RunConsole>`, plus the "New run from brief" form (`article-new`).
 *
 * Mirrors `daily-tab.tsx`: newest folder by default, refetch while running, and a failed folder
 * keeps the picker usable. A created folder becomes the selection once the launch is accepted.
 */
import { Button, Diagnostic, EmptyState, Loading } from '@gobing-ai/spur/board/ui';
import { useCallback, useEffect, useState } from 'react';
import type { ArticleRunSummary } from '../contracts';
import type { BoardClient } from '../shared/api';
import { ACTIVE_POLL_MS } from '../shared/refresh';
import { RunConsole } from './console-panel';
import { briefFormError, consoleRefreshes, fromArticleDigest, type RunConsoleModel } from './console-view';

/** How long "Create run" waits for the queued `kk article new` to write its folder (40 × 500 ms). */
const CREATE_WAIT_ATTEMPTS = 40;
const CREATE_WAIT_MS = 500;

function errorText(cause: unknown): string {
    return cause instanceof Error ? cause.message : String(cause);
}

/** The server's refusal line for a non-2xx action answer. */
function refusal(status: number, body: unknown): string {
    const message = (body as { message?: unknown; code?: unknown } | null)?.message;
    return `refused (${status})${typeof message === 'string' ? `: ${message}` : ''}`;
}

function NewRunForm(props: { client: BoardClient; disabled: boolean; onCreated: (slug: string) => void }) {
    const { client, onCreated } = props;
    const [slug, setSlug] = useState('');
    const [from, setFrom] = useState('');
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState<{ tone: 'error' | 'ok'; text: string } | null>(null);
    const invalid = slug === '' && from === '' ? null : briefFormError(slug, from);

    const create = async () => {
        setBusy(true);
        setMessage(null);
        try {
            const params = { slug, from };
            // `article-new` is not live and is idempotent on an existing request.json: preview mints the
            // token, the launch spends it — no typed confirmation.
            const preview = await client.action('article-new', { params });
            const token = (preview.body as { token?: unknown } | null)?.token;
            if (preview.status !== 200 || typeof token !== 'string') {
                setMessage({ tone: 'error', text: refusal(preview.status, preview.body) });
                return;
            }
            const launch = await client.action('article-new', { params, token });
            if (launch.status !== 202) {
                setMessage({ tone: 'error', text: refusal(launch.status, launch.body) });
                return;
            }
            setMessage({ tone: 'ok', text: `kk article new --slug ${slug} --from ${from} accepted` });
            // 202 means queued, not written: select the folder once it answers, so the console never
            // flashes "Could not load" for a run still being created. Bounded; past it the diagnostic is true.
            // Polls the list (always 200), not the folder (a 404 per miss is a browser console error).
            for (let attempt = 0; attempt < CREATE_WAIT_ATTEMPTS; attempt += 1) {
                const rows = await client.articles().catch(() => []);
                if (rows.some((row) => row.slug === slug)) break;
                await new Promise((settle) => setTimeout(settle, CREATE_WAIT_MS));
            }
            onCreated(slug);
        } catch (cause) {
            setMessage({ tone: 'error', text: errorText(cause) });
        } finally {
            setBusy(false);
        }
    };

    return (
        <details className="rounded border border-base-300 p-2" data-testid="itc-new-run">
            <summary className="cursor-pointer text-sm">New run from brief</summary>
            <div className="mt-2 flex flex-wrap items-end gap-2">
                <label className="flex flex-col text-xs">
                    slug
                    <input
                        className="input input-sm input-bordered"
                        value={slug}
                        placeholder="bun-workspaces"
                        onChange={(event) => setSlug(event.target.value.trim())}
                    />
                </label>
                <label className="flex flex-col text-xs">
                    brief (project-relative .md)
                    <input
                        className="input input-sm input-bordered"
                        value={from}
                        placeholder="briefs/bun-workspaces.md"
                        onChange={(event) => setFrom(event.target.value.trim())}
                    />
                </label>
                <Button
                    size="sm"
                    variant="primary"
                    disabled={props.disabled || busy || slug === '' || from === '' || invalid !== null}
                    onClick={() => void create()}
                >
                    Create run
                </Button>
            </div>
            {props.disabled ? <p className="mt-1 text-xs opacity-70">Mutations are disabled.</p> : null}
            {invalid === null ? null : <p className="mt-1 text-xs text-warning">{invalid}</p>}
            {message === null ? null : (
                <p className={`mt-1 text-xs ${message.tone === 'error' ? 'text-error' : 'text-success'}`}>
                    {message.text}
                </p>
            )}
        </details>
    );
}

export function ItcTab(props: {
    client: BoardClient;
    slug?: string;
    /** The Desk-wide lock: withholds launch buttons and the form even when the run's plane is on. */
    disabled: boolean;
    onSelectSlug: (slug: string) => void;
}) {
    const { client, onSelectSlug } = props;
    const [runs, setRuns] = useState<ArticleRunSummary[] | null>(null);
    const [listError, setListError] = useState<string | null>(null);
    const [model, setModel] = useState<RunConsoleModel | null>(null);
    const [runError, setRunError] = useState<string | null>(null);

    const loadRuns = useCallback(() => {
        client
            .articles()
            .then((rows) => {
                setRuns(rows);
                setListError(null);
            })
            .catch((cause: unknown) => setListError(errorText(cause)));
    }, [client]);
    useEffect(loadRuns, [loadRuns]);

    // The reader lists newest first.
    const selected = props.slug ?? runs?.[0]?.slug ?? null;

    const load = useCallback(async () => {
        if (selected === null) return;
        try {
            setModel(fromArticleDigest(await client.article(selected)));
            setRunError(null);
        } catch (cause) {
            setModel(null);
            setRunError(errorText(cause));
        }
    }, [client, selected]);

    useEffect(() => {
        setModel(null);
        void load();
    }, [load]);

    const refreshing = consoleRefreshes(model);
    useEffect(() => {
        if (!refreshing) return;
        const timer = setInterval(() => void load(), ACTIVE_POLL_MS);
        return () => clearInterval(timer);
    }, [load, refreshing]);

    return (
        <div className="flex flex-col gap-3" data-testid="desk-itc-tab">
            <div className="flex flex-wrap items-center gap-2">
                <label className="text-sm" htmlFor="desk-itc-slug">
                    Content folder
                </label>
                <select
                    id="desk-itc-slug"
                    className="select select-sm select-bordered"
                    value={selected ?? ''}
                    disabled={runs === null || runs.length === 0}
                    onChange={(event) => onSelectSlug(event.target.value)}
                >
                    {selected !== null && !runs?.some((row) => row.slug === selected) ? (
                        <option value={selected}>{selected}</option>
                    ) : null}
                    {(runs ?? []).map((row) => (
                        <option key={row.slug} value={row.slug}>
                            {row.slug} · {row.state}
                            {row.title === null ? '' : ` · ${row.title}`}
                        </option>
                    ))}
                </select>
            </div>
            <NewRunForm
                client={client}
                disabled={props.disabled}
                onCreated={(slug) => {
                    loadRuns();
                    onSelectSlug(slug);
                }}
            />
            {listError === null ? null : (
                <Diagnostic tone="warning" title="Could not list content folders" detail={listError} />
            )}
            {runs !== null && runs.length === 0 && props.slug === undefined ? (
                <EmptyState>No IT Content runs yet — start one from a brief above.</EmptyState>
            ) : null}
            {runError === null ? null : (
                <Diagnostic
                    tone="warning"
                    title={`Could not load ${selected ?? 'the run'}`}
                    detail={runError}
                    hint="Pick another folder; the list above stays usable."
                />
            )}
            {model === null ? (
                selected !== null && runError === null ? (
                    <Loading />
                ) : null
            ) : (
                <RunConsole
                    client={client}
                    model={props.disabled ? { ...model, actionsEnabled: false } : model}
                    onChanged={() => void load()}
                />
            )}
        </div>
    );
}
