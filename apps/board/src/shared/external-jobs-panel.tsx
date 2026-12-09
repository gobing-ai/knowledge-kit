import { useEffect, useState } from 'react';
import type { BoardClient, ExternalJobRow } from './api';
import { DAILY_VOICE_JOB_WORKFLOWS, ExternalJobsTable, selectWorkflowRows } from './external-jobs';

/**
 * The fetching half of the shared external-jobs panel (G866 R6).
 *
 * Split from `external-jobs.tsx` because the fetch lives in a `useEffect`: no DOM library is
 * installed, so `bun test` renders through `react-dom/server` and can never run the effect. Keeping
 * it beside the pure helpers would leave the tested module permanently under the per-file coverage
 * floor; every other Board module keeps its effect-bearing entry out of the unit suite the same way.
 */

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
