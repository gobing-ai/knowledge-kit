/**
 * G88/0565 — the interim run console's pure view model (`console-view.ts`) and its Desk routing.
 *
 * The panels are kit JSX that `bun test` cannot load, so every rule lives in the view module and is
 * asserted here. Failure list first:
 * 1. a `day`/`slug` from the hash is trusted verbatim (a non-`YYYYMMDD` day or a `../` slug reaches a
 *    request), or a tab-scoped param leaks onto another tab and the hash stops round-tripping;
 * 2. the date picker defaults to anything but the newest day, or an empty list invents one;
 * 3. the header re-derives progress client-side instead of rendering the recorded summary, or an
 *    unrecorded figure renders as `0` instead of the explicit unknown;
 * 4. a running run stops refreshing (or a terminal one keeps polling);
 * 5. a mutations-off digest still exposes launch buttons;
 * 6. a run without a recorded run id renders a trace link to nowhere;
 * 7. the external-jobs workflow list drops the two content families.
 */
import { describe, expect, it } from 'bun:test';
import type { DailyDigest, DaySummary } from '../../src/contracts';
import {
    consoleRefreshes,
    fromDailyDigest,
    latestDay,
    recentDayRange,
    recipeText,
    summaryFacts,
    traceHref,
} from '../../src/desk/console-view';
import { DESK_JOB_WORKFLOWS, DESK_TAB_LABELS, DESK_TABS, formatDeskHash, parseDeskHash } from '../../src/desk/view';

function digest(overrides: Partial<DailyDigest> = {}): DailyDigest {
    return {
        schemaVersion: 1,
        day: '20261220',
        status: 'ok',
        generation: {
            runId: 'kk-news-generate-20261220-1',
            launchStatus: 'done',
            exitCode: 0,
            startedAt: null,
            finishedAt: null,
            outcome: 'episode',
            attempts: [],
            bundle: null,
            durations: [
                {
                    step: 'extract',
                    startedAt: '2026-12-20T12:00:00Z',
                    endedAt: '2026-12-20T12:00:30Z',
                    durationMs: 30_000,
                },
            ],
            unknownReason: null,
        },
        windows: [
            {
                window: 'after-generate',
                runId: null,
                launchStatus: 'done',
                unknownReason: null,
                recordedStatus: 'full',
                provenance: { dateMatch: true, bundleMatch: true, parentMatch: true, digestMatch: true },
                targets: [],
            },
        ],
        safety: { verdict: 'pass', judge: 'PASS', unknownReason: null },
        attention: [],
        actions: { enabled: true, lines: [] },
        sources: {},
        diagnostics: [],
        summary: {
            progress: { stages: 4, completed: 3, current: 'voice', state: 'running', elapsedMs: 125_000 },
        },
        recipes: [
            {
                kind: 'publish-window',
                label: 'publish after-generate',
                params: { day: '20261220', window: 'after-generate' },
                argv: ['kk', 'news', 'publish', '--run-date', '20261220', '--window', 'after-generate'],
                live: true,
            },
        ],
        ...overrides,
    };
}

describe('Desk routing for the interim tabs (R1)', () => {
    it('adds daily and itc as labelled interim tabs and round-trips day/slug through the hash', () => {
        expect(DESK_TABS).toContain('daily');
        expect(DESK_TABS).toContain('itc');
        expect(DESK_TAB_LABELS.daily).toContain('interim');
        expect(DESK_TAB_LABELS.itc).toContain('interim');
        expect(parseDeskHash(formatDeskHash({ tab: 'daily', day: '20261220' }))).toEqual({
            tab: 'daily',
            day: '20261220',
        });
        expect(parseDeskHash(formatDeskHash({ tab: 'itc', slug: 'a2ui-intro' }))).toEqual({
            tab: 'itc',
            slug: 'a2ui-intro',
        });
    });

    it('drops a malformed day or slug and keeps each param on its own tab', () => {
        expect(parseDeskHash('#tab=daily&day=2026-12-20')).toEqual({ tab: 'daily' });
        expect(parseDeskHash('#tab=itc&slug=..%2Fetc')).toEqual({ tab: 'itc' });
        expect(parseDeskHash('#tab=hub&day=20261220&slug=a2ui-intro')).toEqual({ tab: 'hub' });
    });

    it('lists the two content workflows among the Desk external jobs (R5)', () => {
        expect(DESK_JOB_WORKFLOWS).toContain('kk-news-generate');
        expect(DESK_JOB_WORKFLOWS).toContain('kk-article-generate');
    });
});

describe('latestDay (R3)', () => {
    const row = (day: string): DaySummary => ({ day, status: 'ok', runId: null, windows: [], durations: [] });

    it('picks the newest day regardless of list order and never invents one', () => {
        expect(latestDay([row('20261219'), row('20261221'), row('20261220')])).toBe('20261221');
        expect(latestDay([])).toBeNull();
    });

    it('asks the reader for the last 31 local days, within its MAX_DAY_RANGE', () => {
        expect(recentDayRange(new Date(2026, 0, 15))).toEqual({ from: '20251216', until: '20260115' });
    });
});

describe('fromDailyDigest (R2)', () => {
    it('renders the recorded summary as the header and keeps the digest panes', () => {
        const model = fromDailyDigest(digest());
        expect(model.family).toBe('daily');
        expect(model.key).toBe('20261220');
        expect(model.facts).toEqual(
            expect.arrayContaining([
                { label: 'stage', value: 'voice', tone: 'info' },
                { label: 'progress', value: '3/4', tone: 'info' },
                { label: 'elapsed', value: '2m 5s', tone: 'neutral' },
            ]),
        );
        expect(model.timeline.map((row) => row.step)).toEqual(['extract']);
        expect(model.windows.map((row) => row.window)).toEqual(['after-generate']);
        expect(model.gates).toEqual(
            expect.arrayContaining([{ label: 'safety', value: 'pass (judge PASS)', tone: 'success' }]),
        );
        expect(model.artifacts.map((artifact) => artifact.id)).toEqual(['article', 'script']);
        expect(model.recipes.map((recipe) => recipe.kind)).toEqual(['publish-window']);
        expect(model.runId).toBe('kk-news-generate-20261220-1');
    });

    it('carries the artwork delivery status into the console model', () => {
        const artwork: NonNullable<DailyDigest['artwork']> = {
            schemaVersion: 1,
            source: 'record',
            state: 'partial',
            retryState: 'retryable',
            nextAction: 'reconcile-artwork',
            reasons: [{ group: 'cards', asset: 'card-01', reason: 'pending' }],
            reason: 'pending',
            requested: { cover: true, social: true, cards: 6 },
            accepted: 0,
            withheld: 8,
            attempt: 0,
            maxAttempts: 3,
            ageMs: 1000,
            updatedAt: '2026-12-20T12:00:00Z',
            dueAt: '2026-12-20T12:15:00Z',
            parentRunId: 'parent-1',
            bundleDigest: 'd'.repeat(64),
            reviewerRevision: 'rev-1',
            deliveryIdentity: null,
        };
        expect(fromDailyDigest(digest({ artwork })).artwork).toEqual(artwork);
        expect(fromDailyDigest(digest()).artwork).toBeUndefined();
    });

    it('renders an unrecorded summary as unknown, never as zero', () => {
        expect(summaryFacts(undefined)).toEqual([{ label: 'progress', value: 'unknown', tone: 'warn' }]);
        expect(summaryFacts({ progress: { stages: 0, current: null, state: 'not-started', elapsedMs: null } })).toEqual(
            expect.arrayContaining([{ label: 'elapsed', value: 'unknown', tone: 'neutral' }]),
        );
    });

    it('folds attention recipes after the routine ones without duplicating an argv', () => {
        const routine = digest().recipes?.[0];
        const model = fromDailyDigest(
            digest({
                attention: [
                    {
                        severity: 'error',
                        kind: 'target-failed',
                        subject: 'after-generate',
                        message: 'a target failed',
                        evidence: null,
                        recipes: routine === undefined ? [] : [routine],
                    },
                ],
            }),
        );
        expect(model.recipes).toHaveLength(1);
    });

    it('withholds launch buttons when the action plane is off (R6)', () => {
        const model = fromDailyDigest(digest({ actions: { enabled: false, lines: [] } }));
        expect(model.actionsEnabled).toBe(false);
        expect(model.recipes).toHaveLength(1);
    });
});

describe('consoleRefreshes (R5)', () => {
    it('keeps a running run refreshing and stops at a terminal state', () => {
        expect(consoleRefreshes(fromDailyDigest(digest()))).toBe(true);
        expect(
            consoleRefreshes(
                fromDailyDigest(digest({ summary: { progress: { stages: 4, completed: 4, state: 'settled' } } })),
            ),
        ).toBe(false);
        expect(consoleRefreshes(fromDailyDigest(digest({ status: 'running', summary: undefined })))).toBe(true);
        expect(consoleRefreshes(null)).toBe(false);
    });
});

describe('traceHref and recipeText', () => {
    it('links a recorded run id into the Run Inspector and nothing otherwise', () => {
        expect(traceHref('kk-news-generate-20261220-1')).toBe('#tab=inspector&run=kk-news-generate-20261220-1');
        expect(traceHref(null)).toBeNull();
    });

    it('quotes only the arguments that need it', () => {
        expect(recipeText(['kk', 'news', 'publish', '--from-file', 'a b.md'])).toBe(
            "kk news publish --from-file 'a b.md'",
        );
    });
});
