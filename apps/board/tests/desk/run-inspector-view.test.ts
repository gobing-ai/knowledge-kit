/**
 * G87 R8 — the Run Inspector's pure view model (task 0557).
 *
 * The panel is kit-based JSX that `bun test` cannot load, so every rule the Inspector applies lives
 * in `run-inspector-view.ts` and is asserted here: run filtering, waterfall measurement, the
 * input → output line diff, the repro CLI command, and the retry-safety gate.
 *
 * Failure list first:
 * 1. a category pill or Failed-only toggle lets a non-matching run through (or hides a matching one);
 * 2. a waterfall bar is measured against the wrong scale, or a step without a duration gets a zero
 *    width that hides it;
 * 3. a diff loses lines, reports unchanged lines as changed, or explodes on empty input;
 * 4. a copyable repro command omits the work dir, the item id, or ships an unquoted path;
 * 5. a retry button appears for an unsafe run (`effect: unknown` / `confirmed`), or vanishes for a
 *    safe `effect: none` target;
 * 6. a truncated body is parsed as JSON, or a missing artifact is rendered as an empty one.
 */
import { describe, expect, it } from 'bun:test';
import type { DeskArtifactContent, DeskRunDetail, DeskRunStep, DeskRunSummary } from '../../src/desk/client';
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
    retryActions,
    runStatusLabel,
    runTitle,
    tokenizeJson,
} from '../../src/desk/run-inspector-view';

function run(overrides: Partial<DeskRunSummary> & { runId: string }): DeskRunSummary {
    return {
        category: 'publish',
        workflow: 'kk-publish',
        status: 'failed',
        ...overrides,
    };
}

function step(overrides: Partial<DeskRunStep> & { id: string }): DeskRunStep {
    return { status: 'succeeded', artifacts: [], ...overrides };
}

describe('filterRuns', () => {
    const runs: DeskRunSummary[] = [
        run({
            runId: 'run-a',
            category: 'publish',
            status: 'failed',
            itemTitle: 'Vector Search',
            workflow: 'kk-publish',
        }),
        run({
            runId: 'run-b',
            category: 'generation',
            status: 'paused',
            workflow: 'kk-music',
            itemId: 'item-2',
            itemTitle: 'Midnight Build Loop',
            failedStep: 'select',
        }),
        run({
            runId: 'run-c',
            category: 'fetch',
            status: 'succeeded',
            workflow: 'kk-bot-readback',
            workDir: '.works/kk-desk/readback-runs/run-c',
        }),
    ];

    it('keeps every run under the All pill and narrows by category', () => {
        expect(filterRuns(runs, { category: 'all', failedOnly: false })).toHaveLength(3);
        expect(filterRuns(runs, { category: 'publish', failedOnly: false }).map((entry) => entry.runId)).toEqual([
            'run-a',
        ]);
        expect(filterRuns(runs, { category: 'generation', failedOnly: false }).map((entry) => entry.runId)).toEqual([
            'run-b',
        ]);
        expect(filterRuns(runs, { category: 'fetch', failedOnly: false }).map((entry) => entry.runId)).toEqual([
            'run-c',
        ]);
    });

    it('keeps only failed runs when Failed runs only is on', () => {
        expect(filterRuns(runs, { category: 'all', failedOnly: true }).map((entry) => entry.runId)).toEqual(['run-a']);
        expect(filterRuns(runs, { category: 'generation', failedOnly: true })).toEqual([]);
    });

    it('matches the query over run id, workflow, item title, item id, failed step and work dir', () => {
        const query = (text: string) => filterRuns(runs, { category: 'all', failedOnly: false, query: text });
        expect(query('').map((entry) => entry.runId)).toEqual(['run-a', 'run-b', 'run-c']);
        expect(query('   ').map((entry) => entry.runId)).toEqual(['run-a', 'run-b', 'run-c']);
        expect(query('VECTOR').map((entry) => entry.runId)).toEqual(['run-a']);
        expect(query('item-2').map((entry) => entry.runId)).toEqual(['run-b']);
        expect(query('kk-music').map((entry) => entry.runId)).toEqual(['run-b']);
        expect(query('select').map((entry) => entry.runId)).toEqual(['run-b']);
        expect(query('run-c').map((entry) => entry.runId)).toEqual(['run-c']);
        expect(query('no-such-run')).toEqual([]);
    });
});

describe('formatDuration', () => {
    it('formats milliseconds, seconds and minutes and marks an unknown duration', () => {
        expect(formatDuration(undefined)).toBe('—');
        expect(formatDuration(-1)).toBe('—');
        expect(formatDuration(Number.NaN)).toBe('—');
        expect(formatDuration(0)).toBe('0ms');
        expect(formatDuration(840)).toBe('840ms');
        expect(formatDuration(1500)).toBe('1.5s');
        expect(formatDuration(13_500)).toBe('13.5s');
        expect(formatDuration(120_000)).toBe('2m 0s');
        expect(formatDuration(131_000)).toBe('2m 11s');
    });
});

describe('buildStepWaterfall', () => {
    it('scales each bar against the slowest recorded step and labels unknown durations by state', () => {
        const waterfall = buildStepWaterfall({
            run: run({ runId: 'r1', durationMs: 5000 }),
            timeline: [
                step({ id: 'plan', durationMs: 1000 }),
                step({ id: 'send', status: 'failed', durationMs: 4000, error: 'timeout' }),
                step({ id: 'select', status: 'paused' }),
                step({ id: 'render', status: 'running' }),
                step({ id: 'freeze', status: 'skipped' }),
                step({ id: 'zero', durationMs: 0 }),
            ],
        });
        expect(waterfall.rows.map((row) => row.id)).toEqual(['plan', 'send', 'select', 'render', 'freeze', 'zero']);
        expect(waterfall.rows[0]).toMatchObject({ widthPercent: 25, durationLabel: '1.0s', icon: '✓' });
        expect(waterfall.rows[1]).toMatchObject({
            widthPercent: 100,
            durationLabel: '4.0s',
            icon: '✕',
            status: 'failed',
            error: 'timeout',
        });
        expect(waterfall.rows[2]).toMatchObject({ widthPercent: 0, durationLabel: 'waiting', icon: '●' });
        expect(waterfall.rows[3]).toMatchObject({ widthPercent: 0, durationLabel: 'running', icon: '◌' });
        expect(waterfall.rows[4]).toMatchObject({ widthPercent: 0, durationLabel: '—', icon: '—' });
        expect(waterfall.rows[5]).toMatchObject({ widthPercent: 0, durationLabel: '0ms' });
        expect(waterfall.rows[1]?.error).toBe('timeout');
        expect(waterfall.rows[0]?.error).toBeUndefined();
        expect(waterfall.totalDurationMs).toBe(5000);
        expect(waterfall.totalLabel).toBe('5.0s');
        expect(waterfall.summaryLabel).toBe('Total: 5.0s · 6 nodes');
    });

    it('floors a tiny step at 6 percent and sums the run duration when the run recorded none', () => {
        const waterfall = buildStepWaterfall({
            run: run({ runId: 'r2' }),
            timeline: [step({ id: 'slow', durationMs: 10_000 }), step({ id: 'tiny', durationMs: 100 })],
        });
        expect(waterfall.rows[1]?.widthPercent).toBe(6);
        expect(waterfall.totalDurationMs).toBe(10_100);
        expect(waterfall.totalLabel).toBe('10.1s');
    });

    it('reports no duration for an empty timeline and the singular node label for one node', () => {
        expect(buildStepWaterfall({ run: run({ runId: 'r3' }), timeline: [] })).toEqual({
            rows: [],
            totalDurationMs: undefined,
            totalLabel: '—',
            summaryLabel: 'Total: — · 0 nodes',
        });
        const single = buildStepWaterfall({ run: run({ runId: 'r4' }), timeline: [step({ id: 'only' })] });
        expect(single.summaryLabel).toBe('Total: — · 1 node');
        expect(single.totalDurationMs).toBeUndefined();
    });
});

describe('computeLineDiff', () => {
    it('keeps identical lines and marks added and removed ones', () => {
        const diff = computeLineDiff('a\nb\nc', 'a\nB\nc\nd');
        expect(diff).toEqual([
            { kind: 'same', text: 'a' },
            { kind: 'removed', text: 'b' },
            { kind: 'added', text: 'B' },
            { kind: 'same', text: 'c' },
            { kind: 'added', text: 'd' },
        ]);
    });

    it('treats an empty side as all additions or all removals', () => {
        expect(computeLineDiff('', 'one\ntwo')).toEqual([
            { kind: 'added', text: 'one' },
            { kind: 'added', text: 'two' },
        ]);
        expect(computeLineDiff('one\ntwo', '')).toEqual([
            { kind: 'removed', text: 'one' },
            { kind: 'removed', text: 'two' },
        ]);
        expect(computeLineDiff('', '')).toEqual([]);
    });

    it('normalizes CRLF and drops one trailing newline', () => {
        expect(computeLineDiff('a\r\nb\r\n', 'a\nb')).toEqual([
            { kind: 'same', text: 'a' },
            { kind: 'same', text: 'b' },
        ]);
    });

    it('emits only same lines when both sides are identical', () => {
        const lines = Array.from({ length: 10 }, (_, index) => `line ${index}`);
        const diff = computeLineDiff(lines.join('\n'), lines.join('\n'));
        expect(diff).toHaveLength(10);
        expect(diff.every((line) => line.kind === 'same')).toBe(true);
    });

    it('bounds both sides to 400 lines so a large file cannot blow up the table', () => {
        const many = Array.from({ length: 450 }, (_, index) => `l${index}`).join('\n');
        const addedTail = Array.from({ length: 450 }, (_, index) => `m${index}`).join('\n');
        const diff = computeLineDiff(many, addedTail);
        expect(diff.filter((line) => line.kind === 'removed')).toHaveLength(400);
        expect(diff.filter((line) => line.kind === 'added')).toHaveLength(400);
    });
});

describe('previousArtifactPath', () => {
    const artifacts = [
        { path: 'step-timing.json', kind: 'json' as const, availability: 'available' as const },
        { path: '4-publish/bundle.json', kind: 'json' as const, availability: 'available' as const, stepId: 'publish' },
        {
            path: '4-publish/plan.json',
            kind: 'json' as const,
            availability: 'missing' as const,
            stepId: 'publish',
        },
        {
            path: '4-publish/publish-plan.json',
            kind: 'json' as const,
            availability: 'available' as const,
            stepId: 'publish',
        },
    ];

    it('returns the previous available artifact in the same step, skipping missing ones', () => {
        expect(previousArtifactPath(artifacts, '4-publish/publish-plan.json')).toBe('4-publish/bundle.json');
        // The only earlier artifact has no stepId, so it is not the same step as a publish artifact.
        expect(previousArtifactPath(artifacts, '4-publish/bundle.json')).toBeUndefined();
    });

    it('returns undefined for the first artifact or an unknown path', () => {
        expect(previousArtifactPath(artifacts, 'step-timing.json')).toBeUndefined();
        expect(previousArtifactPath(artifacts, 'nope.json')).toBeUndefined();
        expect(previousArtifactPath([], 'a.json')).toBeUndefined();
    });
});

describe('artifactDisplay', () => {
    const base: DeskArtifactContent = {
        path: '4-publish/bundle.json',
        availability: 'available',
        sizeBytes: 12,
        truncated: false,
    };

    it('shows a loading state before the body arrives', () => {
        expect(artifactDisplay(null)).toEqual({ mode: 'loading', text: '' });
    });

    it('renders missing as an explicit banner with no body', () => {
        const display = artifactDisplay({ ...base, availability: 'missing', sizeBytes: 0 });
        expect(display.mode).toBe('missing');
        expect(display.text).toBe('');
        expect(display.banner).toContain('missing');
    });

    it('shows a truncated body as raw text with a banner and never as parsed JSON', () => {
        const display = artifactDisplay({
            ...base,
            content: '{"data":"xxxx',
            truncated: true,
            sizeBytes: 300_000,
            parsedJson: { shouldNever: true },
        });
        expect(display.mode).toBe('truncated');
        expect(display.text).toBe('{"data":"xxxx');
        expect(display.banner).toContain('293 KB');
        expect(display.banner).toContain('256 KB');
        expect(display.banner).toContain('JSON not parsed');
    });

    it('pretty-prints parsed JSON and leaves plain text raw', () => {
        const json = artifactDisplay({ ...base, content: '{"id":"b"}', parsedJson: { id: 'b' } });
        expect(json.mode).toBe('json');
        expect(json.text).toBe('{\n  "id": "b"\n}');
        expect(json.banner).toBeUndefined();
        const text = artifactDisplay({ ...base, path: 'run.log', content: 'line one\nline two' });
        expect(text.mode).toBe('text');
        expect(text.text).toBe('line one\nline two');
    });

    it('treats an available body with no content as empty text', () => {
        expect(artifactDisplay(base)).toEqual({ mode: 'text', text: '' });
    });
});

describe('buildReproCliCommand', () => {
    it('launches kk-publish with retry over the recorded work dir', () => {
        expect(
            buildReproCliCommand(
                run({ runId: 'r1', category: 'publish', workDir: '.works/kk-desk/articles/vector-search' }),
            ),
        ).toBe(
            `spur workflow run plugins/kk/workflows/kk-publish.yaml --vars '{"work_dir":".works/kk-desk/articles/vector-search","retry":"true"}'`,
        );
        expect(buildReproCliCommand(run({ runId: 'r2', category: 'publish' }))).toBe(
            `spur workflow run plugins/kk/workflows/kk-publish.yaml --vars '{"retry":"true"}'`,
        );
    });

    it('points a bot fetch at the batch sync runner', () => {
        expect(buildReproCliCommand(run({ runId: 'f1', category: 'fetch', workflow: 'kk-bot-readback' }))).toBe(
            'kk desk insights sync --all',
        );
    });

    it('resumes a paused generation run and re-invokes a settled one with its work dir and item', () => {
        expect(buildReproCliCommand(run({ runId: 'g1', category: 'generation', status: 'paused' }))).toBe(
            "spur workflow continue 'g1' --yes --no-logo",
        );
        expect(
            buildReproCliCommand(
                run({
                    runId: 'g2',
                    category: 'generation',
                    status: 'failed',
                    workflow: 'kk-music',
                    workDir: '.works/kk-music/midnight',
                    itemId: 'item-9',
                }),
            ),
        ).toBe(
            `spur workflow run plugins/kk/workflows/kk-music.yaml --vars '{"work_dir":".works/kk-music/midnight","item_id":"item-9"}'`,
        );
        expect(
            buildReproCliCommand(run({ runId: 'g3', category: 'generation', status: 'failed', workflow: 'kk-music' })),
        ).toBe(`spur workflow run plugins/kk/workflows/kk-music.yaml --vars '{}'`);
    });

    it('shell-quotes an apostrophe in a recorded path', () => {
        const command = buildReproCliCommand(run({ runId: 'a1', workDir: "/tmp/robin's article" }));
        expect(command).toBe(
            `spur workflow run plugins/kk/workflows/kk-publish.yaml --vars '{"work_dir":"/tmp/robin'\\''s article","retry":"true"}'`,
        );
    });
});

describe('canRetryRun and retryActions', () => {
    const unsafe: Pick<DeskRunDetail, 'retry'> = {
        retry: { safe: false, code: 'desk.retry.unsafe', reason: 'effect unknown' },
    };
    const fetchSafe: Pick<DeskRunDetail, 'retry'> = {
        retry: { safe: true, category: 'fetch', workDir: '/w', targets: [] },
    };
    const publishSafe: Pick<DeskRunDetail, 'retry'> = {
        retry: {
            safe: true,
            category: 'publish',
            workDir: '/w',
            targets: [
                {
                    target: 'xhs',
                    receiptPath: '4-publish/receipts/xhs.json',
                    plugin: 'xhs-pub',
                    profile: 'note',
                    mode: 'live',
                },
                {
                    target: 'juejin',
                    receiptPath: '4-publish/receipts/juejin.json',
                    plugin: 'juejin-pub',
                    profile: 'main',
                    mode: 'draft',
                },
            ],
        },
    };

    it('allows a retry only when the server verdict is safe', () => {
        expect(canRetryRun(publishSafe)).toBe(true);
        expect(canRetryRun(fetchSafe)).toBe(true);
        expect(canRetryRun(unsafe)).toBe(false);
        expect(canRetryRun(null)).toBe(false);
        expect(canRetryRun(undefined)).toBe(false);
    });

    it('offers one button per safe publish target and one fetch re-run', () => {
        expect(retryActions(unsafe)).toEqual([]);
        expect(retryActions(fetchSafe)).toEqual([{ target: undefined, label: 'Retry bot fetch' }]);
        expect(retryActions(publishSafe)).toEqual([
            { target: 'xhs', label: 'Retry xhs (effect: none)' },
            { target: 'juejin', label: 'Retry juejin (effect: none)' },
        ]);
    });
});

describe('canResumeRun', () => {
    it('allows Resume from Step only for a paused generation run', () => {
        const pausedGeneration = {
            run: run({ runId: 'g1', category: 'generation', workflow: 'kk-article-generate', status: 'paused' }),
        };
        const failedGeneration = {
            run: run({ runId: 'g2', category: 'generation', workflow: 'kk-article-generate', status: 'failed' }),
        };
        const pausedPublish = { run: run({ runId: 'p1', category: 'publish', status: 'paused' }) };
        const pausedFetch = {
            run: run({ runId: 'f1', category: 'fetch', workflow: 'kk-desk-insights', status: 'paused' }),
        };
        expect(canResumeRun(pausedGeneration)).toBe(true);
        expect(canResumeRun(failedGeneration)).toBe(false);
        expect(canResumeRun(pausedPublish)).toBe(false);
        expect(canResumeRun(pausedFetch)).toBe(false);
        expect(canResumeRun(null)).toBe(false);
        expect(canResumeRun(undefined)).toBe(false);
    });
});

describe('runTitle and runStatusLabel', () => {
    it('joins the workflow and item title, falling back to the workflow alone', () => {
        expect(runTitle(run({ runId: 'r1', workflow: 'kk-publish', itemTitle: 'Vector Search' }))).toBe(
            'kk-publish · Vector Search',
        );
        expect(runTitle(run({ runId: 'r2', workflow: 'kk-publish' }))).toBe('kk-publish');
        expect(runTitle(run({ runId: 'r3', workflow: 'kk-publish', itemTitle: '' }))).toBe('kk-publish');
    });

    it('names the failing step on a failed run', () => {
        expect(runStatusLabel(run({ runId: 'r1', status: 'succeeded' }))).toBe('SUCCEEDED');
        expect(runStatusLabel(run({ runId: 'r2', status: 'failed', failedStep: 'publish:xhs' }))).toBe(
            'FAILED @ publish:xhs',
        );
    });
});

describe('tokenizeJson', () => {
    it('returns no tokens for empty input', () => {
        expect(tokenizeJson('')).toEqual([]);
    });

    it('classifies keys, spaced colons, strings with escapes/colons, numbers, booleans, null, punctuation and plain gaps', () => {
        const sample = [
            '{',
            '  "url": "https://example.com:8080",',
            '  "spaced" : "say \\"hi\\" \\\\ ok",',
            '  "count": 42,',
            '  "temp": -1.5e-3,',
            '  "ok": true,',
            '  "bad": false,',
            '  "empty": null,',
            '  "list": [1, 2]',
            '}  ',
        ].join('\n');

        const tokens = tokenizeJson(sample);
        expect(tokens.map((token) => token.text).join('')).toBe(sample);

        for (let i = 1; i < tokens.length; i += 1) {
            const prev = tokens[i - 1];
            const curr = tokens[i];
            if (prev === undefined || curr === undefined) throw new Error('expected contiguous tokens');
            expect(curr.start).toBeGreaterThan(prev.start);
            expect(curr.start).toBe(prev.start + prev.text.length);
        }

        const ofKind = (kind: string) => tokens.filter((token) => token.kind === kind).map((token) => token.text);
        expect(ofKind('key')).toEqual(['"url"', '"spaced"', '"count"', '"temp"', '"ok"', '"bad"', '"empty"', '"list"']);
        expect(ofKind('string')).toEqual(['"https://example.com:8080"', '"say \\"hi\\" \\\\ ok"']);
        expect(ofKind('number')).toEqual(['42', '-1.5e-3', '1', '2']);
        expect(ofKind('boolean')).toEqual(['true', 'false']);
        expect(ofKind('null')).toEqual(['null']);
        expect(ofKind('punct')).toContain('{');
        expect(ofKind('punct')).toContain('}');
        expect(ofKind('punct')).toContain('[');
        expect(ofKind('punct')).toContain(']');
        expect(ofKind('punct')).toContain(':');
        expect(ofKind('punct')).toContain(',');
        expect(ofKind('plain').some((text) => text === ' ')).toBe(true);
        expect(ofKind('plain').at(-1)).toBe('  ');
    });
});
