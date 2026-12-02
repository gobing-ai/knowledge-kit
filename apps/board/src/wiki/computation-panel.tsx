import type { ChangeEvent } from 'react';
import type { WikiComputationPreviewResponse, WikiComputationRunSummary, WikiComputationStatus } from '../contracts';

/**
 * Pure presentational view and string-only formatting helpers for Attested Computation pages
 * (feature I5 / task 0488 / ADR-065).
 *
 * Displays definition review, execution admission, and per-run proof/eligibility separately.
 * Formats exact decimal results strictly as strings (never Number/parseFloat) and withholds
 * authoritative numbers when proof is failing, stale, unattested, or ineligible.
 */

export interface WikiComputationMetadata {
    definitionSha: string;
    runtime: string;
    status: string;
    staleAfter?: string;
    supported: boolean;
    unsupportedReason?: string;
    parameters: { name: string; type: string; required: boolean }[];
    admission: {
        active: boolean;
        status: string;
        admissionId?: string;
        approvalEpoch?: number;
    };
    definitionReview: {
        status: string;
        recordedMetadataPresent: boolean;
        verified: boolean;
    };
}

/** Return exact decimal string only when the run is currently eligible and passing. */
export function formatExactComputedValue(status: WikiComputationStatus): string | null {
    if (!status.eligible || status.historicalProof !== 'pass' || status.computedValue === undefined) {
        return null;
    }
    return `${status.computedValue.value} ${status.computedValue.unit}`;
}

/** Parse parameter JSON strictly as a plain object without numeric coercion. */
export function parseComputationParams(raw: string): Record<string, unknown> {
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        throw new Error('Parameters must be a JSON object.');
    }
    return parsed as Record<string, unknown>;
}

/** WikiComputationViewProps (ADR-065 wiki attested computation). */
export interface WikiComputationViewProps {
    computation: WikiComputationMetadata;
    runs: readonly WikiComputationRunSummary[];
    loadingRuns: boolean;
    runsError: string | null;
    paramsJson: string;
    preview: WikiComputationPreviewResponse | null;
    actionMessage: string | null;
    actionError: string | null;
    busy: boolean;
    onParamsChange?: (event: ChangeEvent<HTMLInputElement>) => void;
    onPreviewAdmit?: () => void;
    onPreviewRevoke?: () => void;
    onPreviewRun?: () => void;
    onConfirm?: () => void;
    onCancel?: () => void;
}

/** WikiComputationView (ADR-065 wiki attested computation). */
export function WikiComputationView({
    computation,
    runs,
    loadingRuns,
    runsError,
    paramsJson,
    preview,
    actionMessage,
    actionError,
    busy,
    onParamsChange,
    onPreviewAdmit,
    onPreviewRevoke,
    onPreviewRun,
    onConfirm,
    onCancel,
}: WikiComputationViewProps) {
    return (
        <section aria-label="Attested Computation" data-testid="wiki-computation-panel">
            <h3>Attested Computation</h3>

            <dl aria-label="Computation trust separation">
                <dt>Definition Review (advisory)</dt>
                <dd data-testid="comp-definition-review">
                    status: <strong>{computation.definitionReview.status}</strong> ·{' '}
                    {computation.definitionReview.recordedMetadataPresent
                        ? 'recorded metadata only (not execution proof)'
                        : 'unverified'}
                </dd>

                <dt>Execution Admission</dt>
                <dd data-testid="comp-admission-state">
                    <strong>{computation.admission.active ? 'admitted' : computation.admission.status}</strong>
                    {computation.admission.approvalEpoch !== undefined && (
                        <> · epoch {computation.admission.approvalEpoch}</>
                    )}
                </dd>

                <dt>Runtime</dt>
                <dd>
                    <code>{computation.runtime}</code> · definition{' '}
                    <code>{computation.definitionSha.slice(0, 12)}</code>
                </dd>
            </dl>

            {!computation.supported && (
                <p role="alert" data-testid="comp-unsupported">
                    Unsupported computation definition (inert): {computation.unsupportedReason ?? 'unsupported runtime'}
                </p>
            )}

            <section aria-label="Computation actions">
                <label htmlFor="kk-comp-params">Parameters (JSON)</label>
                <input
                    id="kk-comp-params"
                    type="text"
                    value={paramsJson}
                    onChange={onParamsChange}
                    readOnly={onParamsChange === undefined}
                    disabled={busy}
                />
                <button type="button" disabled={busy || !computation.supported} onClick={onPreviewAdmit}>
                    Preview Admit
                </button>
                <button type="button" disabled={busy} onClick={onPreviewRevoke}>
                    Preview Revoke
                </button>
                <button
                    type="button"
                    disabled={busy || !computation.supported || !computation.admission.active}
                    onClick={onPreviewRun}
                >
                    Preview Run &amp; Check
                </button>
            </section>

            {preview !== null && (
                <section aria-label="Action confirmation" data-testid="comp-preview-box">
                    <p>
                        Confirm <strong>{preview.action}</strong> on <code>{preview.pagePath}</code> (definition{' '}
                        <code>{preview.definitionSha.slice(0, 12)}</code>
                        {preview.planSha ? (
                            <>
                                , plan <code>{preview.planSha.slice(0, 12)}</code>
                            </>
                        ) : null}
                        )
                    </p>
                    <button type="button" disabled={busy} onClick={onConfirm}>
                        Confirm {preview.action}
                    </button>
                    <button type="button" disabled={busy} onClick={onCancel}>
                        Cancel
                    </button>
                </section>
            )}

            {actionMessage !== null && <p role="status">{actionMessage}</p>}
            {actionError !== null && <p role="alert">{actionError}</p>}

            <h4>Computation Runs</h4>
            {loadingRuns && <p aria-busy="true">Loading computation runs…</p>}
            {runsError !== null && <p role="alert">{runsError}</p>}
            {!loadingRuns && runs.length === 0 ? (
                <p data-testid="comp-runs-empty">No computation runs recorded yet.</p>
            ) : (
                <ul aria-label="Computation run history" data-testid="comp-runs-list">
                    {runs.map((run) => {
                        const formatted = formatExactComputedValue(run.status);
                        return (
                            <li key={run.runId} data-run-id={run.runId}>
                                <code>{run.runId}</code> · Proof: <strong>{run.status.historicalProof}</strong> ·
                                Eligibility: <strong>{run.status.eligible ? 'eligible' : 'ineligible'}</strong> ·
                                Freshness: <strong>{run.status.freshness}</strong>
                                {formatted !== null ? (
                                    <p data-testid={`comp-value-${run.runId}`}>
                                        Computed value: <strong>{formatted}</strong>
                                    </p>
                                ) : (
                                    <p data-testid={`comp-diag-${run.runId}`}>
                                        Value withheld — diagnostics:{' '}
                                        {run.status.reasons.length > 0 ? run.status.reasons.join(', ') : 'not attested'}
                                    </p>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}
        </section>
    );
}
