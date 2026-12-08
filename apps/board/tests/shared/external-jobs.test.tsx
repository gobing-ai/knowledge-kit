/**
 * G866 R6 — the shared colab-gpu external-jobs panel, rendered to static markup.
 *
 * Failure list first:
 * 1. a module's job table includes another workflow's rows (the filter is the whole point);
 * 2. an empty projection renders nothing instead of the explicit empty state, so "no job" and
 *    "we never asked" look identical;
 * 3. an unavailable upstream takes the module down instead of an inline diagnostic;
 * 4. a row's columns drift from the contract (run, node, job, state, elapsed, progress, admission).
 *
 * The panel is asserted the way the module ships it: React rendered through `react-dom/server` (no DOM
 * library is installed), plus the two formatting helpers as pure functions.
 */
import { describe, expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ExternalJobRow } from '../../src/shared/api';
import {
    admissionLabel,
    DAILY_VOICE_JOB_WORKFLOWS,
    ExternalJobsPanel,
    ExternalJobsTable,
    formatElapsed,
    selectWorkflowRows,
} from '../../src/shared/external-jobs';

function row(overrides: Partial<ExternalJobRow> & { workflow: string }): ExternalJobRow {
    return {
        runId: 'run-0123456789',
        key: 'render',
        node: 'render',
        jobId: 'job-1',
        state: 'running',
        elapsedMs: 65_000,
        progress: 0.5,
        ...overrides,
    } as ExternalJobRow;
}

describe('external jobs filtering (G866 R6)', () => {
    it('keeps only the rows of the workflows the module declares', () => {
        const items = [
            row({ workflow: 'kk-video-generate' }),
            row({ workflow: 'kk-cleanup', key: 'other' }),
            row({ workflow: 'kk-music', key: 'song' }),
        ];
        expect(selectWorkflowRows(items, ['kk-video-generate', 'kk-music']).map((entry) => entry.workflow)).toEqual([
            'kk-video-generate',
            'kk-music',
        ]);
        expect(selectWorkflowRows(items, [])).toEqual([]);
        // The Daily AI Voice default set is the two video-render workflows.
        expect(selectWorkflowRows(items, DAILY_VOICE_JOB_WORKFLOWS).map((entry) => entry.workflow)).toEqual([
            'kk-video-generate',
        ]);
    });
});

describe('external jobs formatting', () => {
    it('renders elapsed time in hours, minutes or seconds', () => {
        expect(formatElapsed(4_000)).toBe('4s');
        expect(formatElapsed(65_000)).toBe('1m 05s');
        expect(formatElapsed(3_725_000)).toBe('1h 02m');
        expect(formatElapsed(-5_000)).toBe('0s');
    });

    it('names the admission slot, including a lost lease', () => {
        expect(admissionLabel(row({ workflow: 'w' }))).toBe('none');
        expect(
            admissionLabel(
                row({ workflow: 'w', admission: { resource: 'colab-gpu', state: 'held', held: 1, max: 1 } }),
            ),
        ).toBe('held colab-gpu 1/1');
        expect(
            admissionLabel(
                row({
                    workflow: 'w',
                    admission: { resource: 'colab-gpu', state: 'waiting', lost: true },
                }),
            ),
        ).toBe('waiting colab-gpu · lease lost');
    });
});

describe('ExternalJobsTable (G866 R6)', () => {
    it('renders one row per job with every contract column', () => {
        const html = renderToStaticMarkup(
            <ExternalJobsTable rows={[row({ workflow: 'kk-video-generate', progress: null })]} error={null} />,
        );
        expect(html).toContain('data-testid="external-jobs-table"');
        for (const heading of ['run', 'node', 'job', 'state', 'elapsed', 'progress', 'admission']) {
            expect(html).toContain(`>${heading}</th>`);
        }
        expect(html).toContain('run-0123');
        expect(html).toContain('1m 05s');
        expect(html).toContain('—');
    });

    it('renders the explicit empty state for a settled projection', () => {
        const html = renderToStaticMarkup(<ExternalJobsTable rows={[]} error={null} />);
        expect(html).toContain('data-testid="external-jobs-empty"');
        expect(html).not.toContain('data-testid="external-jobs-table"');
    });

    it('renders a diagnostic instead of a table when the projection is unavailable', () => {
        const html = renderToStaticMarkup(<ExternalJobsTable rows={null} error="boom" />);
        expect(html).toContain('Spur external jobs could not be read');
        expect(html).not.toContain('data-testid="external-jobs-table"');
    });
});

describe('ExternalJobsPanel (G866 R6)', () => {
    it('mounts without a projection yet and names its own workflow set', () => {
        const html = renderToStaticMarkup(
            <ExternalJobsPanel client={{ externalJobs: async () => null } as never} workflows={['kk-desk-generate']} />,
        );
        expect(html).toContain('data-testid="external-jobs"');
    });
});
