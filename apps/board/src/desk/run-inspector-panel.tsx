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
} from './run-inspector-view';
import { formatDeskHash } from './view';

/**
 * Run Trace & Intermediate Artifact Inspector (G87 R8 / task 0557).
 *
 * The 2-pane debugging console of `docs/design/prototypes/kk-desk/run-inspector.html`: a Run History
 * sidebar (category pills, Failed-only toggle, status badges) beside the selected run's waterfall,
 * artifact tree and 3-tab viewer (Structured JSON/File, Stdout/Stderr Log, Input → Output Diff),
 * diagnostics and safe recovery triggers. Every projection is a pure function in
 * `run-inspector-view.ts` (kit-free, unit-tested); this file only renders state and calls the desk
 * client, which stays the module's sole HTTP seam.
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

type ViewerTab = 'json' | 'logs' | 'diff';

const VIEWER_TABS: readonly { id: ViewerTab; label: string }[] = [
    { id: 'json', label: 'Structured JSON/File' },
    { id: 'logs', label: 'Stdout/Stderr Log' },
    { id: 'diff', label: 'Input → Output Diff' },
];

/** The Run Inspector tab: an empty state until the hash selects a run, then the console. */
export function RunInspectorPanel(props: RunInspectorPanelProps) {
    if (props.runId === undefined) {
        return (
            <section aria-label="Run Inspector" className="kk-desk-delegated">
                <h3>Run Inspector</h3>
                <EmptyState testId="inspector-empty">
                    No run selected. Failed Runs on Hub &amp; Pipeline lead here.
                </EmptyState>
            </section>
        );
    }
    // Keyed by run id: switching runs remounts the console, so no stale detail or artifact can flash.
    return <RunInspectorConsole key={props.runId} client={props.client} runId={props.runId} />;
}

function RunInspectorConsole(props: { client: DeskClient; runId: string }) {
    const [runs, setRuns] = useState<DeskRunSummary[] | null>(null);
    const [runsError, setRunsError] = useState<string | null>(null);
    const [detail, setDetail] = useState<DeskRunDetail | null>(null);
    const [detailError, setDetailError] = useState<string | null>(null);
    const [category, setCategory] = useState<RunCategoryFilter>('all');
    const [failedOnly, setFailedOnly] = useState(false);
    const [selectedNode, setSelectedNode] = useState<string | undefined>(undefined);
    const [selectedArtifact, setSelectedArtifact] = useState<string | undefined>(undefined);
    const [viewerTab, setViewerTab] = useState<ViewerTab>('json');
    const [content, setContent] = useState<DeskArtifactContent | null>(null);
    const [contentError, setContentError] = useState<string | null>(null);
    const [beforeContent, setBeforeContent] = useState<DeskArtifactContent | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [reloadKey, setReloadKey] = useState(0);

    const visibleRuns = useMemo(() => filterRuns(runs ?? [], { category, failedOnly }), [runs, category, failedOnly]);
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
    const diffText = useMemo(() => {
        if (viewerTab !== 'diff' || content === null) return '';
        return computeLineDiff(beforeContent?.content ?? '', content.content ?? '')
            .map((line) => `${line.kind === 'added' ? '+' : line.kind === 'removed' ? '-' : ' '} ${line.text}`)
            .join('\n');
    }, [viewerTab, beforeContent, content]);

    useEffect(() => {
        // The retry action bumps reloadKey to re-read runs, detail and the selected artifact.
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

    useEffect(() => {
        void reloadKey;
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
    }, [props.client, props.runId, reloadKey]);

    useEffect(() => {
        void reloadKey;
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
    }, [props.client, props.runId, activeArtifact, reloadKey]);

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

    const selectRun = useCallback((runId: string): void => {
        if (typeof globalThis.location !== 'undefined') {
            globalThis.location.hash = formatDeskHash({ tab: 'inspector', runId });
        }
    }, []);

    const selectNode = (nodeId: string): void => {
        setSelectedNode(nodeId);
        const first = detail?.artifacts.find((artifact) => artifact.stepId === nodeId);
        if (first !== undefined) setSelectedArtifact(first.path);
    };

    const copyRepro = async (command: string): Promise<void> => {
        try {
            await globalThis.navigator?.clipboard?.writeText(command);
            setNotice(`Copied repro CLI: ${command}`);
        } catch {
            setNotice(`Copy unavailable — run: ${command}`);
        }
    };

    const retry = async (target: string | undefined): Promise<void> => {
        const key = target ?? 'fetch';
        setBusy(key);
        try {
            const result = await props.client.retryRun(props.runId, target);
            if (result.ok) {
                const dispatched = result.body.attempts.map((attempt) => attempt.runId).join(', ');
                setNotice(`Retried ${key} — dispatched run ${dispatched}`);
                setReloadKey((prior) => prior + 1);
            } else {
                setNotice(`Retry refused (${result.code}): ${result.message}`);
            }
        } catch (cause) {
            setNotice(`Retry failed: ${messageOf(cause)}`);
        } finally {
            setBusy(null);
        }
    };

    const resume = async (): Promise<void> => {
        setBusy('resume');
        try {
            const result = await props.client.continueRun(props.runId, { answer: 'yes' });
            if (result.ok) {
                setNotice(`Resumed ${result.body.runId} — run status ${result.body.status}`);
                setReloadKey((prior) => prior + 1);
            } else {
                setNotice(`Resume refused (${result.code}): ${result.message}`);
            }
        } catch (cause) {
            setNotice(`Resume failed: ${messageOf(cause)}`);
        } finally {
            setBusy(null);
        }
    };

    return (
        <section aria-label="Run Inspector" className="kk-desk-delegated">
            <h3>Run Inspector</h3>
            {notice === null ? null : (
                <div role="status" className="kk-desk-inspector-notice" data-testid="inspector-notice">
                    {notice}
                </div>
            )}
            <div className="kk-desk-inspector">
                <aside className="kk-desk-inspector-sidebar" aria-label="Workflow Runs">
                    <Card variant="bordered">
                        <CardBody>
                            <div className="kk-desk-inspector-row">
                                <h4>Workflow Runs</h4>
                                <span className="kk-desk-hint">{visibleRuns.length} shown</span>
                            </div>
                            <fieldset className="kk-desk-inspector-pills">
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
                                    className="checkbox checkbox-xs checkbox-error"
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
                                            className={`kk-desk-run-card${run.runId === props.runId ? ' is-active' : ''}`}
                                            data-testid="inspector-run"
                                            data-run-id={run.runId}
                                            aria-current={run.runId === props.runId ? 'true' : undefined}
                                            onClick={() => selectRun(run.runId)}
                                        >
                                            <span className="kk-desk-run-title">{runTitle(run)}</span>
                                            <Badge variant={statusVariant(run.status)} size="xs">
                                                {runStatusLabel(run)}
                                            </Badge>
                                            <span className="kk-desk-run-meta">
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
                    {detailError === null ? null : (
                        <Diagnostic
                            tone="error"
                            title="The run could not be inspected"
                            detail={detailError}
                            hint="The run may have been pruned, or its work directory sits outside the allowlisted roots."
                            testId="inspector-error"
                        />
                    )}
                    {detail === null && detailError === null ? <Loading size="sm" /> : null}
                    {detail === null ? null : (
                        <>
                            <Card variant="bordered">
                                <CardBody>
                                    <div className="kk-desk-inspector-head">
                                        <div className="kk-desk-inspector-title">
                                            <h2>{runTitle(detail.run)}</h2>
                                            <div className="kk-desk-inspector-badges">
                                                <Badge variant={statusVariant(detail.run.status)} size="xs">
                                                    {runStatusLabel(detail.run)}
                                                </Badge>
                                                <Badge variant="ghost" size="xs">
                                                    {RUN_CATEGORY_LABELS[detail.run.category]}
                                                </Badge>
                                                <code>{detail.run.runId}</code>
                                            </div>
                                            {detail.workDir === undefined ? null : (
                                                <p className="kk-desk-hint">
                                                    work_dir: <code>{detail.workDir}</code>
                                                </p>
                                            )}
                                        </div>
                                        <div className="kk-desk-inspector-actions">
                                            <Button
                                                size="xs"
                                                variant="ghost"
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

                            <Card variant="bordered">
                                <CardBody>
                                    <div className="kk-desk-inspector-row">
                                        <h4>Node Execution Waterfall</h4>
                                        <span className="kk-desk-hint">{waterfall?.summaryLabel ?? ''}</span>
                                    </div>
                                    {waterfall === null || waterfall.rows.length === 0 ? (
                                        <p className="kk-desk-hint">No step timing recorded for this run.</p>
                                    ) : (
                                        <fieldset className="kk-desk-waterfall" data-testid="inspector-waterfall">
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

                            <Card variant="bordered">
                                <CardBody>
                                    <div className="kk-desk-artifact-browser">
                                        <div className="kk-desk-artifact-tree">
                                            <div className="kk-desk-inspector-row">
                                                <h4>Intermediate Artifacts</h4>
                                                <span className="kk-desk-hint">{detail.artifacts.length} files</span>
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
                                                                        artifact.availability === 'available'
                                                                            ? 'success'
                                                                            : 'ghost'
                                                                    }
                                                                    size="xs"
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
                                                    className="kk-desk-viewer-tabs"
                                                >
                                                    {VIEWER_TABS.map((tab) => (
                                                        <Button
                                                            key={tab.id}
                                                            role="tab"
                                                            size="xs"
                                                            variant={viewerTab === tab.id ? 'primary' : 'ghost'}
                                                            aria-selected={viewerTab === tab.id}
                                                            data-testid={`inspector-tab-${tab.id}`}
                                                            onClick={() => setViewerTab(tab.id)}
                                                        >
                                                            {tab.label}
                                                        </Button>
                                                    ))}
                                                </div>
                                                <code className="kk-desk-viewer-path">
                                                    {activeArtifact ?? '(no artifact)'}
                                                </code>
                                            </div>

                                            {contentError === null ? null : (
                                                <p
                                                    className="kk-desk-viewer-banner"
                                                    role="status"
                                                    data-testid="inspector-content-error"
                                                >
                                                    Could not read the artifact: {contentError}
                                                </p>
                                            )}

                                            {viewerTab === 'json' ? (
                                                <div
                                                    className="kk-desk-viewer-pane"
                                                    role="tabpanel"
                                                    data-testid="inspector-viewer-json"
                                                >
                                                    {display.banner === undefined ? null : (
                                                        <p
                                                            className="kk-desk-viewer-banner"
                                                            role="status"
                                                            data-testid={
                                                                display.mode === 'truncated'
                                                                    ? 'inspector-truncated-banner'
                                                                    : 'inspector-missing-banner'
                                                            }
                                                        >
                                                            {display.banner}
                                                        </p>
                                                    )}
                                                    {display.mode === 'loading' ? <Loading size="xs" /> : null}
                                                    {display.mode === 'loading' || display.mode === 'missing' ? null : (
                                                        <pre className="kk-desk-viewer-pre">{display.text}</pre>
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
                                                        <p
                                                            className="kk-desk-viewer-banner"
                                                            role="status"
                                                            data-testid="inspector-missing-banner"
                                                        >
                                                            No log body — the artifact is missing on disk.
                                                        </p>
                                                    ) : (
                                                        <>
                                                            {content.truncated ? (
                                                                <p
                                                                    className="kk-desk-viewer-banner"
                                                                    role="status"
                                                                    data-testid="inspector-truncated-banner"
                                                                >
                                                                    Truncated: showing the first 256 KB of the log.
                                                                </p>
                                                            ) : null}
                                                            <pre className="kk-desk-viewer-pre">
                                                                {content.content ?? ''}
                                                            </pre>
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
                                                    <p className="kk-desk-hint">
                                                        Input: {beforePath ?? '(none)'} → Output:{' '}
                                                        {activeArtifact ?? '(no artifact)'}
                                                    </p>
                                                    <pre className="kk-desk-viewer-pre" data-testid="inspector-diff">
                                                        {diffText}
                                                    </pre>
                                                </div>
                                            ) : null}
                                        </div>
                                    </div>
                                </CardBody>
                            </Card>

                            {detail.diagnostics.length === 0 ? null : (
                                <Card variant="bordered">
                                    <CardBody>
                                        <h4>Diagnostics</h4>
                                        <ul
                                            className="kk-desk-inspector-diag-list"
                                            aria-label="Diagnostics"
                                            data-testid="inspector-diag-list"
                                        >
                                            {detail.diagnostics.map((diagnostic) => (
                                                <li
                                                    key={`${diagnostic.code}-${diagnostic.stepId ?? ''}-${diagnostic.message}`}
                                                    className={`kk-desk-diag is-${diagnostic.severity}`}
                                                    data-code={diagnostic.code}
                                                >
                                                    <code>{diagnostic.code}</code>
                                                    <span>{diagnostic.message}</span>
                                                </li>
                                            ))}
                                        </ul>
                                    </CardBody>
                                </Card>
                            )}
                        </>
                    )}
                </div>
            </div>
        </section>
    );
}
