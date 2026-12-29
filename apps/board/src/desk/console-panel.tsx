/**
 * G88/0565 — `<RunConsole>`: the interim console shell both Desk content tabs render.
 *
 * Status header, timeline, verification, artifacts (with the base-sha editor) and the routine
 * actions (preview → typed confirm → launch). Every rule is in `console-view.ts`; this file only
 * renders the model and talks to the action plane. Restored from the retired Daily AI Voice console
 * (`5d8328ad4^:apps/board/src/daily-voice/index.tsx`).
 */
import { Badge, Button, Card, CardBody, Diagnostic, EmptyState } from '@gobing-ai/spur/board/ui';
import { useCallback, useEffect, useState } from 'react';
import type { Recipe } from '../contracts';
import type { BoardClient } from '../shared/api';
import { type ConsoleTone, type RunConsoleModel, recipeText, traceHref } from './console-view';
import { artworkStatusRow } from './publish-drawer-view';
import { formatDuration } from './run-inspector-view';

const BADGE: Record<ConsoleTone, 'success' | 'warning' | 'error' | 'info' | 'neutral'> = {
    success: 'success',
    warn: 'warning',
    error: 'error',
    info: 'info',
    neutral: 'neutral',
};

/** The request key the action plane scopes by: the day for news, the slug for articles. */
function keyParams(model: RunConsoleModel): Record<string, string> {
    return model.family === 'daily' ? { day: model.key } : { slug: model.key };
}

/** A refusal body's operator-facing text. */
function refusalText(status: number, body: unknown): string {
    const payload = (body ?? {}) as Record<string, unknown>;
    return `refused (${status}): ${String(payload.message ?? payload.code ?? 'no detail')}`;
}

function ActionLauncher(props: {
    client: BoardClient;
    model: RunConsoleModel;
    recipe: Recipe;
    onLaunched: () => void;
}) {
    const { client, model, recipe } = props;
    const [preview, setPreview] = useState<{ token: string; dryRun: string | null; argv: string[] } | null>(null);
    const [confirm, setConfirm] = useState('');
    const [state, setState] = useState<string | null>(null);

    const post = async (body: Record<string, unknown>): Promise<void> => {
        try {
            const answer = await client.action(recipe.kind, body);
            if (answer.status === 202) {
                setPreview(null);
                setState('launched — watch the action log');
                props.onLaunched();
                return;
            }
            if (answer.status !== 200) {
                setState(refusalText(answer.status, answer.body));
                return;
            }
            const payload = (answer.body ?? {}) as Record<string, unknown>;
            setPreview({
                token: String(payload.token ?? ''),
                dryRun: typeof payload.dryRun === 'string' ? payload.dryRun : null,
                argv: Array.isArray(payload.argv) ? (payload.argv as string[]) : recipe.argv,
            });
            setState(null);
        } catch (cause) {
            setState(cause instanceof Error ? cause.message : String(cause));
        }
    };

    return (
        <li className="flex flex-col gap-1 py-2" data-testid={`console-action-${recipe.kind}`}>
            <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{recipe.label}</span>
                {recipe.live ? (
                    <Badge variant="warning" size="xs">
                        live
                    </Badge>
                ) : null}
                <code className="text-xs opacity-70">{recipeText(recipe.argv)}</code>
                {model.actionsEnabled && preview === null ? (
                    <Button variant="ghost" size="xs" onClick={() => void post({ params: recipe.params })}>
                        preview
                    </Button>
                ) : null}
            </div>
            {preview === null ? null : (
                <div className="flex flex-col gap-1 pl-2">
                    <code data-testid="console-preview-argv">{recipeText(preview.argv)}</code>
                    {preview.dryRun === null ? null : (
                        <pre className="max-h-48 overflow-auto text-xs">{preview.dryRun}</pre>
                    )}
                    <div className="flex items-center gap-2">
                        {recipe.live ? (
                            <label className="text-sm">
                                type <code>{model.key}</code> to send live{' '}
                                <input
                                    className="input input-xs input-bordered"
                                    value={confirm}
                                    onChange={(event) => setConfirm(event.target.value)}
                                />
                            </label>
                        ) : null}
                        <Button
                            variant="primary"
                            size="xs"
                            disabled={recipe.live && confirm !== model.key}
                            onClick={() =>
                                void post({
                                    params: recipe.params,
                                    token: preview.token,
                                    ...(recipe.live ? { typedConfirm: confirm } : {}),
                                })
                            }
                        >
                            run
                        </Button>
                        <Button variant="ghost" size="xs" onClick={() => setPreview(null)}>
                            cancel
                        </Button>
                    </div>
                </div>
            )}
            {state === null ? null : <span className="text-sm opacity-80">{state}</span>}
        </li>
    );
}

interface ArtifactDocumentView {
    path: string;
    text: string | null;
    sha256: string | null;
    backup: string | null;
    editable: boolean;
    recipe: Recipe | null;
    revertRecipe: Recipe | null;
}

function ArtifactEditor(props: {
    client: BoardClient;
    model: RunConsoleModel;
    artifact: string;
    editable: boolean;
    onChanged: () => void;
}) {
    const { client, model, artifact } = props;
    const [document, setDocument] = useState<ArtifactDocumentView | null>(null);
    const [draft, setDraft] = useState('');
    const [diff, setDiff] = useState<{ token: string; text: string } | null>(null);
    const [banner, setBanner] = useState<{ text: string; conflict: boolean } | null>(null);
    const [busy, setBusy] = useState(false);
    const editKind = model.family === 'daily' ? 'edit-artifact' : 'article-edit';
    const revertKind = model.family === 'daily' ? 'revert-artifact' : 'article-revert';

    const load = useCallback(async () => {
        setBusy(true);
        try {
            const next =
                model.family === 'daily'
                    ? await client.dayArtifact(model.key, artifact)
                    : await client.articleArtifact(model.key, artifact);
            setDocument(next);
            setDraft(next.text ?? '');
            setDiff(null);
            setBanner(null);
        } catch (cause) {
            setBanner({ text: cause instanceof Error ? cause.message : String(cause), conflict: false });
        } finally {
            setBusy(false);
        }
    }, [artifact, client, model.family, model.key]);

    useEffect(() => {
        void load();
    }, [load]);

    if (document === null) {
        return banner === null ? (
            <p className="text-sm opacity-70">Loading {artifact}…</p>
        ) : (
            <Diagnostic tone="warning" title={`Could not load ${artifact}`} detail={banner.text} />
        );
    }

    const params = {
        ...keyParams(model),
        artifact,
        ...(document.sha256 === null ? {} : { baseSha: document.sha256 }),
    };
    const send = async (kind: string, body: Record<string, unknown>): Promise<Record<string, unknown> | null> => {
        const answer = await client.action(kind, body);
        if (answer.status === 200 || answer.status === 202) return (answer.body ?? {}) as Record<string, unknown>;
        setBanner({ text: refusalText(answer.status, answer.body), conflict: answer.status === 409 });
        return null;
    };
    const run = (task: () => Promise<void>) => async () => {
        setBusy(true);
        try {
            await task();
        } finally {
            setBusy(false);
        }
    };
    const ask = run(async () => {
        const payload = await send(editKind, { params, body: draft });
        if (payload !== null) setDiff({ token: String(payload.token ?? ''), text: String(payload.dryRun ?? '') });
    });
    const save = run(async () => {
        if (diff === null) return;
        if ((await send(editKind, { params, body: draft, token: diff.token })) === null) return;
        props.onChanged();
        await load();
    });
    const revert = run(async () => {
        const revertParams = { ...keyParams(model), artifact };
        const preview = await send(revertKind, { params: revertParams });
        if (preview === null) return;
        if ((await send(revertKind, { params: revertParams, token: String(preview.token ?? '') })) === null) return;
        props.onChanged();
        await load();
    });

    return (
        <div className="flex flex-col gap-2" data-testid={`console-editor-${artifact}`}>
            <p className="text-xs opacity-70">
                {document.path} · {document.sha256 === null ? 'no bytes yet' : `sha ${document.sha256.slice(0, 12)}…`}
                {document.backup === null ? '' : ` · backup ${document.backup}`}
            </p>
            {props.editable && document.editable && model.actionsEnabled ? (
                <>
                    <textarea
                        aria-label={`${artifact} draft`}
                        className="textarea textarea-bordered font-mono text-xs"
                        value={draft}
                        spellCheck={false}
                        rows={14}
                        onChange={(event) => setDraft(event.target.value)}
                    />
                    <div className="flex gap-2">
                        <Button variant="ghost" size="xs" disabled={busy} onClick={() => void ask()}>
                            preview diff
                        </Button>
                        {diff === null ? null : (
                            <Button variant="primary" size="xs" disabled={busy} onClick={() => void save()}>
                                save
                            </Button>
                        )}
                        {document.revertRecipe === null ? null : (
                            <Button variant="ghost" size="xs" disabled={busy} onClick={() => void revert()}>
                                revert to backup
                            </Button>
                        )}
                    </div>
                </>
            ) : (
                <pre className="max-h-96 overflow-auto text-xs whitespace-pre-wrap">{document.text ?? '(empty)'}</pre>
            )}
            {banner === null ? null : (
                <div className="text-sm text-error">
                    {banner.text}{' '}
                    {banner.conflict ? (
                        <Button variant="ghost" size="xs" disabled={busy} onClick={() => void load()}>
                            reload current bytes
                        </Button>
                    ) : null}
                </div>
            )}
            {diff === null ? null : <pre className="max-h-64 overflow-auto text-xs">{diff.text}</pre>}
        </div>
    );
}

function Section(props: { title: string; testId: string; children: React.ReactNode }) {
    return (
        <Card variant="bordered" className="card-border bg-base-100 shadow-sm" data-testid={props.testId}>
            <CardBody>
                <h3 className="font-semibold">{props.title}</h3>
                {props.children}
            </CardBody>
        </Card>
    );
}

/** The console body for one selected run. */
export function RunConsole(props: { client: BoardClient; model: RunConsoleModel; onChanged: () => void }) {
    const { client, model } = props;
    const [artifact, setArtifact] = useState<string | null>(null);
    const trace = traceHref(model.runId);
    const artwork = model.artwork === undefined ? null : artworkStatusRow(model.artwork);

    return (
        <div className="flex flex-col gap-3" data-testid="run-console">
            <Section title={model.title} testId="console-header">
                <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={BADGE[model.status.tone]}>{model.status.word}</Badge>
                    {model.facts.map((fact) => (
                        <span key={fact.label} className="text-sm">
                            <span className="opacity-60">{fact.label}</span> {fact.value}
                        </span>
                    ))}
                    {model.running ? <span className="text-xs opacity-60">· refreshing</span> : null}
                    {trace === null ? null : (
                        <a className="link text-sm" href={trace}>
                            View trace
                        </a>
                    )}
                </div>
                {model.diagnostics.map((entry) => (
                    <Diagnostic key={entry.code} tone="warning" title={entry.message} code={entry.code} />
                ))}
                {model.attention.map((item) => (
                    <p key={`${item.severity}:${item.message}`} className="text-sm">
                        <Badge variant={item.severity === 'error' ? 'error' : 'warning'} size="xs">
                            {item.severity}
                        </Badge>{' '}
                        {item.message}
                    </p>
                ))}
            </Section>

            <Section title="Timeline" testId="console-timeline">
                {model.timeline.length === 0 ? (
                    <p className="text-sm opacity-70">No completed step recorded yet.</p>
                ) : (
                    <ol className="text-sm">
                        {model.timeline.map((row) => (
                            <li key={`${row.step}:${row.startedAt ?? ''}`}>
                                <code>{row.step}</code> {formatDuration(row.durationMs ?? undefined)}
                                <span className="opacity-60"> · {row.startedAt ?? 'start unknown'}</span>
                            </li>
                        ))}
                    </ol>
                )}
            </Section>

            <Section title="Verification" testId="console-verification">
                {artwork === null || model.artwork === undefined ? null : (
                    <div className="flex flex-col gap-1" data-testid="console-artwork" data-state={artwork.state}>
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                            <span className="opacity-60">artwork</span>
                            <Badge
                                variant={BADGE[artwork.tone === 'warning' ? 'warn' : artwork.tone]}
                                size="xs"
                                data-testid="console-artwork-state"
                            >
                                {artwork.stateLabel}
                            </Badge>
                            <span data-testid="console-artwork-action">next: {artwork.nextActionLabel}</span>
                            <span data-testid="console-artwork-age">age: {artwork.ageLabel}</span>
                            <span data-testid="console-artwork-retry">{artwork.retryLabel}</span>
                        </div>
                        {artwork.reasons.length === 0 ? null : (
                            <ul className="text-xs" data-testid="console-artwork-reasons">
                                {artwork.reasons.map((reason) => (
                                    <li key={reason}>{reason}</li>
                                ))}
                            </ul>
                        )}
                        <span className="text-xs opacity-70" data-testid="console-artwork-detail">
                            {artwork.acceptedLabel} · due {artwork.dueLabel} · identity{' '}
                            {model.artwork.deliveryIdentity?.episodeIdentity?.title ?? 'unknown'}
                        </span>
                    </div>
                )}
                <div className="flex flex-wrap gap-3 text-sm">
                    {model.gates.map((gate) => (
                        <span key={gate.label}>
                            <span className="opacity-60">{gate.label}</span>{' '}
                            <Badge variant={BADGE[gate.tone]} size="xs">
                                {gate.value}
                            </Badge>
                        </span>
                    ))}
                </div>
                <table className="table table-xs">
                    <thead>
                        <tr>
                            <th>window</th>
                            <th>launch</th>
                            <th>recorded</th>
                            <th>targets</th>
                        </tr>
                    </thead>
                    <tbody>
                        {model.windows.map((row) => (
                            <tr key={row.window}>
                                <td>{row.window}</td>
                                <td>
                                    <Badge variant={BADGE[row.tone]} size="xs">
                                        {row.launch}
                                    </Badge>
                                    {row.unknownReason === null ? null : (
                                        <span className="opacity-60"> {row.unknownReason}</span>
                                    )}
                                </td>
                                <td>{row.recorded}</td>
                                <td>
                                    {row.targets.map((target) => (
                                        <span key={target.id} className="mr-2">
                                            {target.url === null ? (
                                                target.id
                                            ) : (
                                                <a className="link" href={target.url} rel="noreferrer" target="_blank">
                                                    {target.id}
                                                </a>
                                            )}{' '}
                                            <span className="opacity-60">{target.status ?? 'unknown'}</span>
                                        </span>
                                    ))}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </Section>

            <Section title="Artifacts" testId="console-artifacts">
                <div className="flex flex-wrap gap-2">
                    {model.artifacts.map((entry) => (
                        <Button
                            key={entry.id}
                            variant={artifact === entry.id ? 'primary' : 'ghost'}
                            size="xs"
                            onClick={() => setArtifact(artifact === entry.id ? null : entry.id)}
                        >
                            {entry.label}
                        </Button>
                    ))}
                </div>
                {artifact === null ? null : (
                    <ArtifactEditor
                        key={`${model.key}:${artifact}`}
                        client={client}
                        model={model}
                        artifact={artifact}
                        editable={model.artifacts.find((entry) => entry.id === artifact)?.editable === true}
                        onChanged={props.onChanged}
                    />
                )}
            </Section>

            <Section title="Routine actions" testId="console-actions">
                {model.actionsEnabled ? null : (
                    <p className="text-sm opacity-70">Mutations are disabled — the commands below are copy-only.</p>
                )}
                {model.recipes.length === 0 ? (
                    <EmptyState>No routine actions for this run.</EmptyState>
                ) : (
                    <ul className="divide-y divide-base-200">
                        {model.recipes.map((recipe) => (
                            <ActionLauncher
                                key={recipe.argv.join(' ')}
                                client={client}
                                model={model}
                                recipe={recipe}
                                onLaunched={props.onChanged}
                            />
                        ))}
                    </ul>
                )}
                {model.actionLog.length === 0 ? null : (
                    <details className="text-xs">
                        <summary>Action log ({model.actionLog.length})</summary>
                        <pre className="max-h-48 overflow-auto">
                            {model.actionLog.map((line) => JSON.stringify(line)).join('\n')}
                        </pre>
                    </details>
                )}
            </Section>
        </div>
    );
}
