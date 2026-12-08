/**
 * Daily AI Voice's active-render table (ADR-066, task 0464 R7).
 *
 * The component itself lives in `../shared/external-jobs.tsx` since G866 R6, because Media Desk
 * renders the same projection over its own workflow set. This module keeps the historical import
 * path and the view's own workflow list, so nothing that imported it had to move.
 */
import { DAILY_VOICE_JOB_WORKFLOWS } from '../shared/external-jobs';

export { admissionLabel, ExternalJobsTable, formatElapsed, selectWorkflowRows } from '../shared/external-jobs';

export { ExternalJobsPanel, type ExternalJobsPanelOptions } from '../shared/external-jobs-panel';

/**
 * The workflows this view renders: the two call sites that submit `video-gen` renders. An alias, not
 * a second literal — a copy is how the two lists would silently drift.
 */
export const EXTERNAL_JOB_WORKFLOWS = DAILY_VOICE_JOB_WORKFLOWS;
