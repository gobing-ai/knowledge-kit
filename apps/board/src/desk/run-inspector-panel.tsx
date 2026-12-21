import { Badge, Button, Card, CardBody, Diagnostic, EmptyState, Loading } from '@gobing-ai/spur/board/ui';
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import type { DeskArtifactContent, DeskClient, DeskRunDetail, DeskRunStatus, DeskRunSummary } from './client';
import {
    artifactDisplay,
    buildReproCliCommand,
    buildStepWaterfall,
    canResumeRun,
    canRetryRun,
    computeLineDiff,
    filterRuns,
    formatDuration,
    previousArtifactPath,
    RUN_CATEGORY_FILTERS,
    RUN_CATEGORY_LABELS,
    type RunCategoryFilter,
    retryActions,
    runStatusLabel,
    runTitle,
    tokenizeJson,
} from './run-inspector-view';
import { formatDeskHash } from './view';

/**
 * Run Trace & Intermediate Artifact Inspector (G87 R8 / task 0557; restyled onto DaisyUI v5 cards).
 *
 * Persistent 2-column debugging console: the Workflow Runs sidebar (search, category pills,
 * Failed-only toggle, status-accented run cards) stays browsable even before a run is selected via
 * the URL hash, beside the selected run's status hero card, execution waterfall, artifact tree and
 * 3-tab viewer (Structured JSON/File, Stdout/Stderr Log, colorized Input → Output Diff),
 * diagnostics, and safe recovery triggers.
 */

/** What the Inspector needs from the shell: the desk client and the hash-selected run. */
export interface RunInspectorPanelProps {
    client: DeskClient;
    /** The run named by `#tab=inspector&run=<runId>`, or `undefined` before a run is chosen. */
    runId: string | undefined;
}

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

function statusVariant(status: DeskRunStatus): 'error' | 'warning' | 'primary' | 'success' {
    if (status === 'failed') return 'error';
    if (status === 'paused') return 'warning';
    if (status === 'running') return 'primary';
    return 'success';
}

function statusDotClass(status: DeskRunStatus): string {
    if (status === 'failed') return 'kk-desk-status-error';
    if (status === 'paused') return 'kk-desk-status-warning';
    if (status === 'running') return 'kk-desk-status-primary';
    return 'kk-desk-status-success';
}

type ViewerTab = 'json' | 'logs' | 'diff';

const VIEWER_TABS: readonly { id: ViewerTab; label: string }[] = [
    { id: 'json', label: 'Structured JSON/File' },
    { id: 'logs', label: 'Stdout/Stderr Log' },
    { id: 'diff', label: 'Input → Output Diff' },
];

/** The Run Inspector tab: persistent browsable Workflow Runs sidebar beside the run console or empty state. */
export function RunInspectorPanel(props: RunInspectorPanelProps) {
    const [runs, setRuns] = useState<DeskRunSummary[] | null>(null);
    const [runsError, setRunsError] = useState<string | null>(null);
    const [category, setCategory] = useState<RunCategoryFilter>('all');
    const [failedOnly, setFailedOnly] = useState(false);
    const [query, setQuery] = useState('');
    const [notice, setNotice] = useState<string | null>(null);
    const [reloadKey, setReloadKey] = useState(0);

    const visibleRuns = useMemo(
        () => filterRuns(runs ?? [], { category, failedOnly, query }),
        [runs, category, failedOnly, query],
    );

    useEffect(() => {
        // Retry/resume actions bump reloadKey to re-read the runs list alongside the selected detail.
        void reloadKey;
        let cancelled = false;
        props.client.runs().then(
            (result) => {
                if (cancelled) return;
                setRuns(result.runs);
                setRunsError(null);
            },
            (cause: unknown) => {
                if (!cancelled) setRunsError(messageOf(cause));
            },
        );
        return () => {
            cancelled = true;
        };
    }, [props.client, reloadKey]);

    const selectRun = useCallback((runId: string): void => {
        if (typeof globalThis.location !== 'undefined') {
            globalThis.location.hash = formatDeskHash({ tab: 'inspector', runId });
        }
    }, []);

    return (
        <section aria-label="Run Inspector" className="kk-desk-delegated">
            <div className="kk-desk-content-head kk-desk-inspector-topbar">
                <div className="kk-desk-ops-heading">
                    <h3 className="kk-desk-card-title">Run Inspector</h3>
                    <Badge
                        variant={runs !== null && runs.length > 0 ? 'primary' : 'neutral'}
                        size="xs"
                        className="badge-soft font-mono"
                    >
                        {runs === null ? '…' : runs.length}
                    </Badge>
                </div>
                <input
                    type="search"
                    className="input input-sm kk-desk-inspector-search"
                    placeholder="Filter runs…"
                    aria-label="Filter workflow runs"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                />
            </div>

            {notice === null ? null : (
                <div
                    role="status"
                    className="alert alert-soft kk-desk-alert-info kk-desk-inspector-notice"
                    data-testid="inspector-notice"
                >
                    <span>{notice}</span>
                    <Button variant="ghost" size="xs" aria-label="Dismiss notice" onClick={() => setNotice(null)}>
                        ×
                    </Button>
                </div>
            )}

            <div className="kk-desk-inspector">
                <aside className="kk-desk-inspector-sidebar" aria-label="Workflow Runs">
                    <Card variant="bordered" className="card-border bg-base-100 shadow-sm kk-desk-inspector-card">
                        <CardBody>
                            <div className="kk-desk-inspector-row">
                                <h4>Workflow Runs</h4>
                                <Badge variant="neutral" size="xs" className="badge-soft font-mono">
                                    {visibleRuns.length} shown
                                </Badge>
                            </div>
                            <fieldset className="kk-desk-fieldset kk-desk-inspector-pills">
                                <legend className="sr-only">Run category</legend>
                                {RUN_CATEGORY_FILTERS.map((option) => (
                                    <Button
                                        key={option.id}
                                        size="xs"
                                        variant={category === option.id ? 'primary' : 'ghost'}
                                        aria-pressed={category === option.id}
                                        data-testid={`inspector-category-${option.id}`}
                                        onClick={() => setCategory(option.id)}
                                    >
                                        {option.label}
                                    </Button>
                                ))}
                            </fieldset>
                            <label className="kk-desk-inspector-check">
                                <span>Failed runs only</span>
                                <input
                                    type="checkbox"
                                    className="toggle toggle-xs toggle-error"
                                    aria-label="Failed runs only"
                                    data-testid="inspector-failed-only"
                                    checked={failedOnly}
                                    onChange={(event) => setFailedOnly(event.target.checked)}
                                />
                            </label>
                            {runsError === null ? null : (
                                <Diagnostic
                                    tone="error"
                                    title="The runs list could not be read"
                                    detail={runsError}
                                    testId="inspector-runs-error"
                                />
                            )}
                            {runs === null && runsError === null ? <Loading size="xs" /> : null}
                            {runs !== null && visibleRuns.length === 0 ? (
                                <EmptyState testId="inspector-runs-empty">No runs match these filters.</EmptyState>
                            ) : null}
                            <ul className="kk-desk-run-list" data-testid="inspector-run-list">
                                {visibleRuns.map((run) => (
                                    <li key={run.runId}>
                                        <button
                                            type="button"
                                            className={`kk-desk-run-card is-${run.status}${run.runId === props.runId ? ' is-active' : ''}`}
                                            data-testid="inspector-run"
                                            data-run-id={run.runId}
                                            aria-current={run.runId === props.runId ? 'true' : undefined}
                                            onClick={() => selectRun(run.runId)}
                                        >
                                            <span className="kk-desk-run-card-head">
                                                <span className="kk-desk-run-title">{runTitle(run)}</span>
                                                <span className="kk-desk-run-status">
                                                    <span
                                                        className={`status ${statusDotClass(run.status)}`}
                                                        aria-hidden="true"
                                                    />
                                                    <Badge
                                                        variant={statusVariant(run.status)}
                                                        size="xs"
                                                        className="badge-soft font-mono kk-desk-badge-nowrap"
                                                    >
                                                        {runStatusLabel(run)}
                                                    </Badge>
                                                </span>
                                            </span>
                                            <span className="kk-desk-run-meta font-mono">
                                                {run.runId} · {RUN_CATEGORY_LABELS[run.category]} ·{' '}
                                                {formatDuration(run.durationMs)}
                                            </span>
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </CardBody>
                    </Card>
                </aside>

                <div className="kk-desk-inspector-main">
                    {props.runId === undefined ? (
                        <Card variant="bordered" className="card-border bg-base-100 shadow-sm kk-desk-inspector-card">
                            <CardBody>
                                <EmptyState testId="inspector-empty">
                                    Select a workflow run on the left to inspect its waterfall, intermediate artifacts,
                                    and diagnostics.
                                </EmptyState>
                            </CardBody>
                        </Card>
                    ) : (
                        <RunInspectorDetail
                            key={props.runId}
                            client={props.client}
                            runId={props.runId}
                            reloadKey={reloadKey}
                            onReload={() => setReloadKey((prior) => prior + 1)}
                            onNotice={setNotice}
                        />
                    )}
                </div>
            </div>
        </section>
    );
}

function RunInspectorDetail(props: {
    client: DeskClient;
    runId: string;
    reloadKey: number;
    onReload: () => void;
    onNotice: (message: string) => void;
}) {
    const [detail, setDetail] = useState<DeskRunDetail | null>(null);
    const [detailError, setDetailError] = useState<string | null>(null);
    const [selectedNode, setSelectedNode] = useState<string | undefined>(undefined);
    const [selectedArtifact, setSelectedArtifact] = useState<string | undefined>(undefined);
    const [viewerTab, setViewerTab] = useState<ViewerTab>('json');
    const [content, setContent] = useState<DeskArtifactContent | null>(null);
    const [contentError, setContentError] = useState<string | null>(null);
    const [beforeContent, setBeforeContent] = useState<DeskArtifactContent | null>(null);
    const [busy, setBusy] = useState<string | null>(null);

    const activeNode =
        selectedNode ??
        detail?.run.failedStep ??
        detail?.timeline.find((step) => step.status === 'failed')?.id ??
        detail?.timeline[0]?.id;
    const activeArtifact =
        selectedArtifact ??
        detail?.artifacts.find((artifact) => artifact.stepId === activeNode)?.path ??
        detail?.artifacts.find((artifact) => artifact.availability === 'available')?.path ??
        detail?.artifacts[0]?.path;
    const beforePath =
        detail === null || activeArtifact === undefined
            ? undefined
            : previousArtifactPath(detail.artifacts, activeArtifact);
    const waterfall = useMemo(() => (detail === null ? null : buildStepWaterfall(detail)), [detail]);
    const display = useMemo(() => artifactDisplay(content), [content]);
    const jsonTokens = useMemo(() => (display.mode === 'json' ? tokenizeJson(display.text) : []), [display]);
    const diffLines = useMemo(() => {
        if (viewerTab !== 'diff' || content === null) return [];
        const counts = new Map<string, number>();
        return computeLineDiff(beforeContent?.content ?? '', content.content ?? '').map((line) => {
            const sig = `${line.kind}:${line.text}`;
            const seen = (counts.get(sig) ?? 0) + 1;
            counts.set(sig, seen);
            return { ...line, key: `${sig}#${seen}` };
        });
    }, [viewerTab, beforeContent, content]);

    useEffect(() => {
        void props.reloadKey;
        let cancelled = false;
        props.client.runArtifacts(props.runId).then(
            (result) => {
                if (cancelled) return;
                setDetail(result);
                setDetailError(null);
            },
            (cause: unknown) => {
                if (!cancelled) setDetailError(messageOf(cause));
            },
        );
        return () => {
            cancelled = true;
        };
    }, [props.client, props.runId, props.reloadKey]);

    useEffect(() => {
        void props.reloadKey;
        if (activeArtifact === undefined) {
            setContent(null);
            return;
        }
        let cancelled = false;
        setContent(null);
        setContentError(null);
        props.client.runArtifactFile(props.runId, activeArtifact).then(
            (result) => {
                if (!cancelled) setContent(result);
            },
            (cause: unknown) => {
                if (!cancelled) setContentError(messageOf(cause));
            },
        );
        return () => {
            cancelled = true;
        };
    }, [props.client, props.runId, activeArtifact, props.reloadKey]);

    useEffect(() => {
        if (viewerTab !== 'diff' || beforePath === undefined) {
            setBeforeContent(null);
            return;
        }
        let cancelled = false;
        props.client.runArtifactFile(props.runId, beforePath).then(
            (result) => {
                if (!cancelled) setBeforeContent(result);
            },
            () => {
                if (!cancelled) setBeforeContent(null);
            },
        );
        return () => {
            cancelled = true;
        };
    }, [props.client, props.runId, beforePath, viewerTab]);

    const selectNode = (nodeId: string): void => {
        setSelectedNode(nodeId);
        const first = detail?.artifacts.find((artifact) => artifact.stepId === nodeId);
        if (first !== undefined) setSelectedArtifact(first.path);
    };

    const copyRepro = async (command: string): Promise<void> => {
        try {
            await globalThis.navigator?.clipboard?.writeText(command);
            props.onNotice(`Copied repro CLI: ${command}`);
        } catch {
            props.onNotice(`Copy unavailable — run: ${command}`);
        }
    };

    const retry = async (target: string | undefined): Promise<void> => {
        const key = target ?? 'fetch';
        setBusy(key);
        try {
            const result = await props.client.retryRun(props.runId, target);
            if (result.ok) {
                const dispatched = result.body.attempts.map((attempt) => attempt.runId).join(', ');
                props.onNotice(`Retried ${key} — dispatched run ${dispatched}`);
                props.onReload();
            } else {
                props.onNotice(`Retry refused (${result.code}): ${result.message}`);
            }
        } catch (cause) {
            props.onNotice(`Retry failed: ${messageOf(cause)}`);
        } finally {
            setBusy(null);
        }
    };

    const resume = async (): Promise<void> => {
        setBusy('resume');
        try {
            const result = await props.client.continueRun(props.runId, { answer: 'yes' });
            if (result.ok) {
                props.onNotice(`Resumed ${result.body.runId} — run status ${result.body.status}`);
                props.onReload();
            } else {
                props.onNotice(`Resume refused (${result.code}): ${result.message}`);
            }
        } catch (cause) {
            props.onNotice(`Resume failed: ${messageOf(cause)}`);
        } finally {
            setBusy(null);
        }
    };

    if (detailError !== null) {
        return (
            <Diagnostic
                tone="error"
                title="The run could not be inspected"
                detail={detailError}
                hint="The run may have been pruned, or its work directory sits outside the allowlisted roots."
                testId="inspector-error"
            />
        );
    }

    if (detail === null) {
        return (
            <Card variant="bordered" className="card-border bg-base-100 shadow-sm kk-desk-inspector-card">
                <CardBody>
                    <Loading size="sm" />
                </CardBody>
            </Card>
        );
    }

    return (
        <>
            <Card
                variant="bordered"
                className={`card-border bg-base-100 shadow-sm kk-desk-inspector-card kk-desk-inspector-hero is-${detail.run.status}`}
            >
                <CardBody>
                    <div className="kk-desk-inspector-head">
                        <div className="kk-desk-inspector-title">
                            <h2>{runTitle(detail.run)}</h2>
                            <div className="kk-desk-inspector-badges">
                                <span className="kk-desk-run-status">
                                    <span
                                        className={`status ${statusDotClass(detail.run.status)}`}
                                        aria-hidden="true"
                                    />
                                    <Badge
                                        variant={statusVariant(detail.run.status)}
                                        size="xs"
                                        className="badge-soft font-mono"
                                    >
                                        {runStatusLabel(detail.run)}
                                    </Badge>
                                </span>
                                <Badge variant="neutral" size="xs" className="badge-soft font-mono">
                                    {RUN_CATEGORY_LABELS[detail.run.category]}
                                </Badge>
                                <code className="kk-desk-inspector-pill font-mono">{detail.run.runId}</code>
                            </div>
                            {detail.workDir === undefined ? null : (
                                <p className="kk-desk-hint">
                                    work_dir: <code className="kk-desk-inspector-pill font-mono">{detail.workDir}</code>
                                </p>
                            )}
                        </div>
                        <div className="kk-desk-inspector-actions">
                            <Button
                                size="xs"
                                variant="outline"
                                data-testid="inspector-repro-cli"
                                onClick={() => void copyRepro(buildReproCliCommand(detail.run))}
                            >
                                Copy Repro CLI
                            </Button>
                            {canResumeRun(detail) ? (
                                <Button
                                    size="xs"
                                    variant="primary"
                                    data-testid="inspector-resume"
                                    aria-label="Resume from Step"
                                    disabled={busy !== null}
                                    loading={busy === 'resume'}
                                    onClick={() => void resume()}
                                >
                                    Resume from Step
                                </Button>
                            ) : null}
                            {canRetryRun(detail)
                                ? retryActions(detail).map((action) => (
                                      <Button
                                          key={action.target ?? 'fetch'}
                                          size="xs"
                                          variant={action.target === undefined ? 'warning' : 'primary'}
                                          data-testid="inspector-retry"
                                          data-target={action.target ?? 'fetch'}
                                          aria-label={action.label}
                                          disabled={busy !== null}
                                          loading={busy === (action.target ?? 'fetch')}
                                          onClick={() => void retry(action.target)}
                                      >
                                          {action.label}
                                      </Button>
                                  ))
                                : null}
                        </div>
                    </div>
                </CardBody>
            </Card>

            <Card variant="bordered" className="card-border bg-base-100 shadow-sm kk-desk-inspector-card">
                <CardBody>
                    <div className="kk-desk-inspector-row">
                        <h4>Node Execution Waterfall</h4>
                        {waterfall?.summaryLabel ? (
                            <Badge variant="neutral" size="xs" className="badge-soft font-mono">
                                {waterfall.summaryLabel}
                            </Badge>
                        ) : null}
                    </div>
                    {waterfall === null || waterfall.rows.length === 0 ? (
                        <p className="kk-desk-hint">No step timing recorded for this run.</p>
                    ) : (
                        <fieldset className="kk-desk-fieldset kk-desk-waterfall" data-testid="inspector-waterfall">
                            <legend className="sr-only">Node execution waterfall</legend>
                            {waterfall.rows.map((row, index) => (
                                <Fragment key={row.id}>
                                    {index > 0 ? (
                                        <span aria-hidden="true" className="kk-desk-waterfall-arrow">
                                            →
                                        </span>
                                    ) : null}
                                    <button
                                        type="button"
                                        className={`kk-desk-waterfall-node is-${row.status}${row.id === activeNode ? ' is-selected' : ''}`}
                                        data-testid="inspector-node"
                                        data-node-id={row.id}
                                        aria-pressed={row.id === activeNode}
                                        title={row.error ?? row.id}
                                        onClick={() => selectNode(row.id)}
                                    >
                                        <span className="kk-desk-waterfall-label">
                                            <span>{row.id}</span>
                                            <span>
                                                {row.icon} {row.durationLabel}
                                            </span>
                                        </span>
                                        <span className="kk-desk-waterfall-track" aria-hidden="true">
                                            <span
                                                className={`kk-desk-waterfall-fill is-${row.status}`}
                                                style={{ width: `${row.widthPercent}%` }}
                                            />
                                        </span>
                                    </button>
                                </Fragment>
                            ))}
                        </fieldset>
                    )}
                </CardBody>
            </Card>

            <Card variant="bordered" className="card-border bg-base-100 shadow-sm kk-desk-inspector-card">
                <CardBody>
                    <div className="kk-desk-artifact-browser">
                        <div className="kk-desk-artifact-tree">
                            <div className="kk-desk-inspector-row">
                                <h4>Intermediate Artifacts</h4>
                                <Badge variant="neutral" size="xs" className="badge-soft font-mono">
                                    {detail.artifacts.length} files
                                </Badge>
                            </div>
                            {detail.artifacts.length === 0 ? (
                                <p className="kk-desk-hint">No artifacts listed for this run.</p>
                            ) : (
                                <ul className="kk-desk-artifact-list" data-testid="inspector-artifacts">
                                    {detail.artifacts.map((artifact) => (
                                        <li key={artifact.path}>
                                            <button
                                                type="button"
                                                className={`kk-desk-artifact-row${artifact.path === activeArtifact ? ' is-active' : ''}${artifact.availability === 'missing' ? ' is-missing' : ''}`}
                                                data-testid="inspector-artifact"
                                                data-path={artifact.path}
                                                aria-pressed={artifact.path === activeArtifact}
                                                title={artifact.path}
                                                onClick={() => setSelectedArtifact(artifact.path)}
                                            >
                                                <span className="kk-desk-artifact-name">
                                                    {artifact.path.split('/').pop() ?? artifact.path}
                                                </span>
                                                <Badge
                                                    variant={
                                                        artifact.availability === 'available' ? 'success' : 'neutral'
                                                    }
                                                    size="xs"
                                                    className="badge-soft font-mono"
                                                >
                                                    {artifact.availability}
                                                </Badge>
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>

                        <div className="kk-desk-viewer">
                            <div className="kk-desk-viewer-head">
                                <div
                                    role="tablist"
                                    aria-label="Artifact viewer"
                                    className="join kk-desk-join-group kk-desk-viewer-tabs"
                                >
                                    {VIEWER_TABS.map((tab) => (
                                        <Button
                                            key={tab.id}
                                            role="tab"
                                            size="xs"
                                            className="join-item"
                                            variant={viewerTab === tab.id ? 'primary' : 'ghost'}
                                            aria-selected={viewerTab === tab.id}
                                            data-testid={`inspector-tab-${tab.id}`}
                                            onClick={() => setViewerTab(tab.id)}
                                        >
                                            {tab.label}
                                        </Button>
                                    ))}
                                </div>
                                <code className="kk-desk-viewer-path font-mono">
                                    {activeArtifact ?? '(no artifact)'}
                                </code>
                            </div>

                            {contentError === null ? null : (
                                <div
                                    className="alert alert-soft kk-desk-alert-warning kk-desk-viewer-banner"
                                    role="status"
                                    data-testid="inspector-content-error"
                                >
                                    <span>Could not read the artifact: {contentError}</span>
                                </div>
                            )}

                            {viewerTab === 'json' ? (
                                <div
                                    className="kk-desk-viewer-pane"
                                    role="tabpanel"
                                    data-testid="inspector-viewer-json"
                                >
                                    {display.banner === undefined ? null : (
                                        <div
                                            className="alert alert-soft kk-desk-alert-warning kk-desk-viewer-banner"
                                            role="status"
                                            data-testid={
                                                display.mode === 'truncated'
                                                    ? 'inspector-truncated-banner'
                                                    : 'inspector-missing-banner'
                                            }
                                        >
                                            <span>{display.banner}</span>
                                        </div>
                                    )}
                                    {display.mode === 'loading' ? <Loading size="xs" /> : null}
                                    {display.mode === 'json' ? (
                                        <pre
                                            className="kk-desk-viewer-pre kk-desk-json-pre font-mono"
                                            data-testid="inspector-json-highlighted"
                                        >
                                            {jsonTokens.map((token) =>
                                                token.kind === 'plain' ? (
                                                    <Fragment key={token.start}>{token.text}</Fragment>
                                                ) : (
                                                    <span key={token.start} className={`kk-desk-json-${token.kind}`}>
                                                        {token.text}
                                                    </span>
                                                ),
                                            )}
                                        </pre>
                                    ) : display.mode === 'loading' || display.mode === 'missing' ? null : (
                                        <pre className="kk-desk-viewer-pre font-mono">{display.text}</pre>
                                    )}
                                </div>
                            ) : null}

                            {viewerTab === 'logs' ? (
                                <div
                                    className="kk-desk-viewer-pane"
                                    role="tabpanel"
                                    data-testid="inspector-viewer-logs"
                                >
                                    {content === null ? (
                                        <Loading size="xs" />
                                    ) : content.availability === 'missing' ? (
                                        <div
                                            className="alert alert-soft kk-desk-alert-warning kk-desk-viewer-banner"
                                            role="status"
                                            data-testid="inspector-missing-banner"
                                        >
                                            <span>No log body — the artifact is missing on disk.</span>
                                        </div>
                                    ) : (
                                        <>
                                            {content.truncated ? (
                                                <div
                                                    className="alert alert-soft kk-desk-alert-warning kk-desk-viewer-banner"
                                                    role="status"
                                                    data-testid="inspector-truncated-banner"
                                                >
                                                    <span>Truncated: showing the first 256 KB of the log.</span>
                                                </div>
                                            ) : null}
                                            <pre className="kk-desk-viewer-pre font-mono">{content.content ?? ''}</pre>
                                        </>
                                    )}
                                </div>
                            ) : null}

                            {viewerTab === 'diff' ? (
                                <div
                                    className="kk-desk-viewer-pane"
                                    role="tabpanel"
                                    data-testid="inspector-viewer-diff"
                                >
                                    <p className="kk-desk-hint font-mono">
                                        Input: {beforePath ?? '(none)'} → Output: {activeArtifact ?? '(no artifact)'}
                                    </p>
                                    <pre
                                        className="kk-desk-viewer-pre kk-desk-diff-pre font-mono"
                                        data-testid="inspector-diff"
                                    >
                                        {diffLines.map((line) => (
                                            <span key={line.key} className={`kk-desk-diff-line is-${line.kind}`}>
                                                {line.kind === 'added' ? '+' : line.kind === 'removed' ? '-' : ' '}{' '}
                                                {line.text}
                                                {'\n'}
                                            </span>
                                        ))}
                                    </pre>
                                </div>
                            ) : null}
                        </div>
                    </div>
                </CardBody>
            </Card>

            {detail.diagnostics.length === 0 ? null : (
                <Card variant="bordered" className="card-border bg-base-100 shadow-sm kk-desk-inspector-card">
                    <CardBody>
                        <div className="kk-desk-inspector-row">
                            <h4>Diagnostics</h4>
                            <Badge variant="error" size="xs" className="badge-soft font-mono">
                                {detail.diagnostics.length}
                            </Badge>
                        </div>
                        <ul
                            className="kk-desk-inspector-diag-list"
                            aria-label="Diagnostics"
                            data-testid="inspector-diag-list"
                        >
                            {detail.diagnostics.map((diagnostic) => (
                                <li
                                    key={`${diagnostic.code}-${diagnostic.stepId ?? ''}-${diagnostic.message}`}
                                    className={`alert alert-soft kk-desk-diag is-${diagnostic.severity} ${
                                        diagnostic.severity === 'error'
                                            ? 'kk-desk-alert-error'
                                            : diagnostic.severity === 'warning'
                                              ? 'kk-desk-alert-warning'
                                              : 'kk-desk-alert-info'
                                    }`}
                                    data-code={diagnostic.code}
                                >
                                    <code className="kk-desk-inspector-pill font-mono">{diagnostic.code}</code>
                                    <span>{diagnostic.message}</span>
                                </li>
                            ))}
                        </ul>
                    </CardBody>
                </Card>
            )}
        </>
    );
}
