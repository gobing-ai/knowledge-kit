import { useEffect, useState } from 'react';
import type { BoardClient, ExternalJobRow } from './api';

/**
 * Active external (colab-gpu) jobs, shared by every Board module that launches them (G866 R6).
 *
 * The rows are Spur's own `/api/runs/external-jobs` projection: run, job, state, elapsed, progress and
 * the resource-admission slot. Nothing here is a kk job API — the daemon owns the lifecycle, and a
 * second projection would disagree with it the moment a job is cancelled or a lease is lost.
 *
 * A module names the workflows it renders; the filter lives here so two modules cannot drift into two
 * different interpretations of the same projection. Empty and unavailable are both explicit states,
 * and neither breaks the rest of the module.
 */

/** The workflows Daily AI Voice renders: the two call sites that submit `video-gen` renders. */
export const DAILY_VOICE_JOB_WORKFLOWS = ['kk-video-generate', 'kk-news-generate'] as const;

/** Human elapsed time for a running job: `12m 05s`, `1h 02m`. */
export function formatElapsed(elapsedMs: number): string {
    const totalSec = Math.max(0, Math.floor(elapsedMs / 1000));
    const hours = Math.floor(totalSec / 3600);
    const minutes = Math.floor((totalSec % 3600) / 60);
    const seconds = totalSec % 60;
    if (hours > 0) return `${hours}h ${String(minutes).padStart(2, '0')}m`;
    if (minutes > 0) return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
    return `${seconds}s`;
}

/** One line naming the admission slot: `held 1/1 since 12:01`, `waiting`, `released`. */
export function admissionLabel(row: ExternalJobRow): string {
    if (row.admission === undefined) return 'none';
    const slot =
        row.admission.held === undefined || row.admission.max === undefined
            ? row.admission.resource
            : `${row.admission.resource} ${row.admission.held}/${row.admission.max}`;
    const lost = row.admission.lost === true ? ' · lease lost' : '';
    return `${row.admission.state} ${slot}${lost}`;
}

/** Keep the rows a module's workflow set owns, in projection order. */
export function selectWorkflowRows(rows: readonly ExternalJobRow[], workflows: readonly string[]): ExternalJobRow[] {
    return rows.filter((row) => workflows.includes(row.workflow));
}

/** The panel's rendering half: everything but the fetch, so a module can render a projection it already has. */
export function ExternalJobsTable({ rows, error }: { rows: ExternalJobRow[] | null; error: string | null }) {
    return (
        <section className="kk-board-generation-jobs" data-testid="external-jobs">
            <h3>active renders</h3>
            {error === null ? null : (
                // Deliberately kit-free: this file is unit-rendered (react-dom/server) as well as
                // mounted, and `@gobing-ai/spur/board/ui` is a types-only host module. The class names
                // and the title text are the contract the browser proof asserts.
                <div className="diagnostic" role="alert" data-testid="external-jobs-error">
                    <p className="diagnostic-title">Spur external jobs could not be read</p>
                    <p className="diagnostic-detail">{error}</p>
                    <p className="diagnostic-code">board.reader.unavailable</p>
                </div>
            )}
            {error === null && rows !== null && rows.length === 0 ? (
                <p className="kk-board-state" data-testid="external-jobs-empty">
                    no active render — nothing is waiting on a Colab job
                </p>
            ) : null}
            {rows === null || rows.length === 0 ? null : (
                <table className="kk-board-table" data-testid="external-jobs-table">
                    <thead>
                        <tr>
                            <th scope="col">run</th>
                            <th scope="col">node</th>
                            <th scope="col">job</th>
                            <th scope="col">state</th>
                            <th scope="col">elapsed</th>
                            <th scope="col">progress</th>
                            <th scope="col">admission</th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((row) => (
                            <tr key={`${row.runId}:${row.key}`}>
                                <td title={row.workflow}>{row.runId.slice(0, 8)}</td>
                                <td>{row.node}</td>
                                <td title={row.jobId ?? ''}>{row.jobId ?? '—'}</td>
                                <td>{row.state}</td>
                                <td>{formatElapsed(row.elapsedMs)}</td>
                                <td>{row.progress === null ? '—' : `${Math.round(row.progress * 100)}%`}</td>
                                <td>{admissionLabel(row)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}
        </section>
    );
}

/** Options for {@link ExternalJobsPanel}. */
export interface ExternalJobsPanelOptions {
    client: BoardClient;
    /** The workflows this module renders; defaults to Daily AI Voice's set. */
    workflows?: readonly string[];
}

/** Render the in-flight renders of this Board's project for one module. */
export function ExternalJobsPanel({ client, workflows = DAILY_VOICE_JOB_WORKFLOWS }: ExternalJobsPanelOptions) {
    const [rows, setRows] = useState<ExternalJobRow[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    // The workflow set is a prop, but the effect must not re-fetch on a fresh array identity each
    // render; the joined key is the set's identity.
    const workflowsKey = workflows.join(',');

    useEffect(() => {
        let cancelled = false;
        void client
            .externalJobs('active')
            .then((payload) => {
                if (cancelled) return;
                if (payload === null) {
                    setRows(null);
                    setError('the external-jobs projection did not match the shipped contract');
                    return;
                }
                setRows(selectWorkflowRows(payload.items, workflowsKey.split(',')));
                setError(null);
            })
            .catch((cause: unknown) => {
                if (cancelled) return;
                setRows(null);
                setError(cause instanceof Error ? cause.message : String(cause));
            });
        return () => {
            cancelled = true;
        };
    }, [client, workflowsKey]);

    return <ExternalJobsTable rows={rows} error={error} />;
}
