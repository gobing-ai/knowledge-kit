import { describe, expect, it } from 'bun:test';
import {
    audioAssetPaths,
    buildHitlPrompt,
    hasStoryboardSection,
    mapStepStates,
    paramFieldsForFormat,
    parseMusicChecks,
    parseVideoBriefProduction,
    parseVideoVerification,
    pausedStepOf,
    STORYBOARD_CHARACTERS_HEADING,
    STORYBOARD_LOGLINE_HEADING,
    setStoryboardSection,
    storyboardSection,
    verificationSummaryLine,
    workflowStepsForFormat,
} from '../../src/desk/studio-av-view';

describe('workflowStepsForFormat (0559 R2)', () => {
    it('returns the exact state-machine steps per A/V workflow in order', () => {
        expect(workflowStepsForFormat('song').map((step) => step.label)).toEqual([
            'Brief',
            'Directions',
            'Lyrics',
            'Render',
            'QA',
            'Select',
            'Deliver',
        ]);
        expect(workflowStepsForFormat('podcast').map((step) => step.label)).toEqual([
            'Brief',
            'Outline',
            'Script',
            'TTS',
            'Master',
        ]);
        expect(workflowStepsForFormat('video').map((step) => step.label)).toEqual([
            'Brief',
            'Prepare',
            'Render',
            'Verify',
        ]);
    });

    it('returns an empty list for in-process formats and hands out copies', () => {
        expect(workflowStepsForFormat('storyboard')).toEqual([]);
        expect(workflowStepsForFormat('article')).toEqual([]);
        expect(workflowStepsForFormat('unknown')).toEqual([]);
        const first = workflowStepsForFormat('video');
        first[0] = { id: 'mutated', label: 'Mutated' };
        expect(workflowStepsForFormat('video')[0]?.id).toBe('brief');
    });
});

describe('mapStepStates (0559 R2)', () => {
    const song = workflowStepsForFormat('song');
    const podcast = workflowStepsForFormat('podcast');

    it('marks every step pending when no run exists', () => {
        expect(mapStepStates(song, null).every((row) => row.state === 'pending')).toBe(true);
        expect(mapStepStates(song, undefined).every((row) => row.state === 'pending')).toBe(true);
    });

    it('uses the waterfall rows when the timeline reports the steps', () => {
        const states = mapStepStates(song, {
            status: 'running',
            timeline: [
                { id: 'brief', status: 'succeeded' },
                { id: 'directions', status: 'succeeded' },
                { id: 'lyrics', status: 'skipped' },
                { id: 'render', status: 'running' },
                { id: 'qa', status: 'failed' },
                { id: 'deliver', status: 'weird' },
            ],
        }).map((row) => row.state);
        expect(states).toEqual(['done', 'done', 'skipped', 'active', 'failed', 'pending', 'pending']);
    });

    it('marks steps before a paused gate done and the gate paused, matching finer workflow ids', () => {
        const songStates = mapStepStates(song, { status: 'paused', activeStep: 'select' }).map((row) => row.state);
        expect(songStates).toEqual(['done', 'done', 'done', 'done', 'done', 'paused', 'pending']);

        const podcastStates = mapStepStates(podcast, { status: 'paused', activeStep: 'outline-select' }).map(
            (row) => row.state,
        );
        expect(podcastStates).toEqual(['done', 'paused', 'pending', 'pending', 'pending']);

        const scriptStates = mapStepStates(podcast, { status: 'paused', activeStep: 'script-review' }).map(
            (row) => row.state,
        );
        expect(scriptStates).toEqual(['done', 'done', 'paused', 'pending', 'pending']);
    });

    it('finds the active step from a paused timeline row or from a label', () => {
        const viaTimeline = mapStepStates(song, {
            status: 'paused',
            timeline: [{ id: 'Render', status: 'paused' }],
        }).map((row) => row.state);
        expect(viaTimeline).toEqual(['done', 'done', 'done', 'paused', 'pending', 'pending', 'pending']);

        const viaLabel = mapStepStates(podcast, { status: 'failed', activeStep: 'TTS' }).map((row) => row.state);
        expect(viaLabel).toEqual(['done', 'done', 'done', 'failed', 'pending']);

        const runningAt = mapStepStates(song, { status: 'running', activeStep: 'render' }).map((row) => row.state);
        expect(runningAt).toEqual(['done', 'done', 'done', 'active', 'pending', 'pending', 'pending']);
        const succeededAt = mapStepStates(song, { status: 'succeeded', activeStep: 'render' }).map((row) => row.state);
        expect(succeededAt).toEqual(['done', 'done', 'done', 'done', 'pending', 'pending', 'pending']);
    });

    it('handles succeeded, failed and running runs without an active step', () => {
        expect(mapStepStates(song, { status: 'succeeded' }).every((row) => row.state === 'done')).toBe(true);
        expect(mapStepStates(song, { status: 'failed' }).every((row) => row.state === 'failed')).toBe(true);
        expect(mapStepStates(podcast, { status: 'running' }).map((row) => row.state)).toEqual([
            'active',
            'pending',
            'pending',
            'pending',
            'pending',
        ]);
        expect(mapStepStates(podcast, { status: 'paused' }).every((row) => row.state === 'pending')).toBe(true);
        expect(
            mapStepStates(podcast, { status: 'running', activeStep: 'unknown-step' }).map((row) => row.state),
        ).toEqual(['active', 'pending', 'pending', 'pending', 'pending']);
    });
});

describe('parseMusicChecks (0559 R2)', () => {
    it('extracts LUFS, true peak, duration and judge verdicts from a row array', () => {
        const json = JSON.stringify([
            { id: 'duration.target', measured: 168.5, threshold: '150-200', result: 'pass' },
            { id: 'delivery.integrated_loudness', measured: -14.4, result: 'pass' },
            { id: 'delivery.true_peak', measured: -1.2, result: 'warn', note: 'close' },
            { id: 'judge.01', measured: 'PASS', result: 'pass' },
            { id: '', measured: 1, result: 'pass' },
            { id: 'odd.row', measured: { nested: true }, result: 'other' },
            'not-a-row',
        ]);
        const checks = parseMusicChecks(json);
        expect(checks.lufs).toBe(-14.4);
        expect(checks.peakDbfs).toBe(-1.2);
        expect(checks.durationSec).toBe(168.5);
        expect(checks.verdicts).toEqual([{ take: '01', verdict: 'PASS' }]);
        expect(checks.rows).toEqual([
            { id: 'duration.target', measured: 168.5, result: 'pass' },
            { id: 'delivery.integrated_loudness', measured: -14.4, result: 'pass' },
            { id: 'delivery.true_peak', measured: -1.2, result: 'warn' },
            { id: 'judge.01', measured: 'PASS', result: 'pass' },
            { id: 'odd.row', measured: null, result: 'unknown' },
        ]);
    });

    it('accepts wrapped checks/rows and a takes verdict array', () => {
        const wrapped = parseMusicChecks(
            JSON.stringify({
                checks: [{ id: 'loudness.lufs', measured: '-13.9', result: 'fail' }],
                takes: [{ take: '01', verdict: 'PASS' }, { brief: 2, judge: 'NEEDS_REVISION' }, { take: '03' }, 'nope'],
            }),
        );
        expect(wrapped.lufs).toBe(-13.9);
        expect(wrapped.verdicts).toEqual([
            { take: '01', verdict: 'PASS' },
            { take: '02', verdict: 'NEEDS_REVISION' },
        ]);

        const rowsShape = parseMusicChecks(
            JSON.stringify({ rows: [{ id: 'duration.clip', measured: null, result: 'fail' }] }),
        );
        expect(rowsShape.durationSec).toBeNull();
        expect(rowsShape.rows).toEqual([{ id: 'duration.clip', measured: null, result: 'fail' }]);
    });

    it('tolerates malformed, empty and non-matching input without throwing', () => {
        for (const input of [
            null,
            undefined,
            '',
            '{not json',
            '42',
            JSON.stringify({}),
            JSON.stringify({ checks: 5 }),
        ]) {
            const checks = parseMusicChecks(input);
            expect(checks).toEqual({ lufs: null, peakDbfs: null, durationSec: null, verdicts: [], rows: [] });
        }
        const judgeWithoutTake = parseMusicChecks(JSON.stringify([{ id: 'judge', measured: 'FAIL', result: 'fail' }]));
        expect(judgeWithoutTake.verdicts).toEqual([{ take: 'selected', verdict: 'FAIL' }]);
        const emptyJudge = parseMusicChecks(JSON.stringify([{ id: 'judge.x', measured: 12, result: 'pass' }]));
        expect(emptyJudge.verdicts).toEqual([]);
    });
});

describe('parseVideoVerification (0559 R2)', () => {
    const valid = {
        schemaVersion: 'video-verification/v1',
        video: { codec: 'h264', width: 1080, height: 1920, fps: 30, audioCodec: 'aac', durationSec: 12.3 },
        contentDurationSec: 12.3,
        toleranceSec: 0.25,
        status: 'PASS',
    };

    it('parses a passing receipt into codec, geometry, fps, duration and pass flags', () => {
        const verification = parseVideoVerification(JSON.stringify(valid));
        expect(verification).toMatchObject({
            available: true,
            codec: 'h264',
            audioCodec: 'aac',
            width: 1080,
            height: 1920,
            fps: 30,
            durationSec: 12.3,
            contentDurationSec: 12.3,
            toleranceSec: 0.25,
            status: 'PASS',
            passed: true,
        });
        expect(verification.checks).toEqual({
            videoH264: true,
            audioAac: true,
            geometry: true,
            fps: true,
            duration: true,
        });
        expect(verificationSummaryLine(verification)).toBe('H.264 · 1080×1920 · @30fps · AAC · 12.30s — PASS');
    });

    it('flags a failing codec, geometry, fps, audio codec or duration drift', () => {
        const failing = parseVideoVerification(
            JSON.stringify({
                video: { codec: 'vp9', width: 640, height: 480, fps: 24, audioCodec: 'mp3', durationSec: 10 },
                contentDurationSec: 12,
                status: 'PASS',
            }),
        );
        expect(failing.checks).toEqual({
            videoH264: false,
            audioAac: false,
            geometry: false,
            fps: false,
            duration: false,
        });
        expect(failing.toleranceSec).toBe(0.25);
        expect(failing.passed).toBe(false);
        expect(verificationSummaryLine(failing)).toBe('vp9 · 640×480 · @24fps · mp3 · 10.00s — FAIL');

        const failStatus = parseVideoVerification(JSON.stringify({ ...valid, status: 'FAIL' }));
        expect(failStatus.checks.duration).toBe(true);
        expect(failStatus.passed).toBe(false);
    });

    it('tolerates missing optional fields and malformed input', () => {
        expect(parseVideoVerification(null)).toMatchObject({ available: false, passed: false });
        expect(parseVideoVerification('')).toMatchObject({ available: false });
        expect(parseVideoVerification('{bad')).toMatchObject({ available: false });
        expect(parseVideoVerification(JSON.stringify([1, 2]))).toMatchObject({ available: false });
        expect(parseVideoVerification(JSON.stringify({ status: 'PASS' }))).toMatchObject({ available: false });
        expect(verificationSummaryLine(parseVideoVerification(null))).toBe('No verification.json yet');

        const partial = parseVideoVerification(
            JSON.stringify({
                video: { codec: 'h264', fps: 29.97, durationSec: 5 },
                status: 'PASS',
            }),
        );
        expect(partial.checks.duration).toBe(true);
        expect(partial.checks.geometry).toBe(false);
        expect(partial.checks.fps).toBe(true);
        expect(partial.passed).toBe(false);
        expect(verificationSummaryLine(partial)).toBe('H.264 · @29.97fps · 5.00s — FAIL');
    });
});

describe('paramFieldsForFormat (0559 R2)', () => {
    it('lists the pre-launch fields per format and none for in-process formats', () => {
        expect(paramFieldsForFormat('song').map((field) => field.id)).toEqual([
            'format',
            'theme',
            'directions',
            'deliveryProfile',
            'dryRun',
        ]);
        expect(paramFieldsForFormat('podcast').map((field) => field.id)).toEqual([
            'voiceProfile',
            'language',
            'targetDurationMin',
        ]);
        expect(paramFieldsForFormat('video').map((field) => field.id)).toEqual(['briefFile', 'runtimeFile']);
        expect(paramFieldsForFormat('storyboard')).toEqual([]);
        expect(paramFieldsForFormat('article')).toEqual([]);
        const first = paramFieldsForFormat('song');
        first[0] = { id: 'theme', label: 'x', kind: 'text' };
        expect(paramFieldsForFormat('song')[0]?.id).toBe('format');
    });
});

describe('buildHitlPrompt (0559 R2)', () => {
    it('maps kk-music select to Take 01/02 submitted as answerText', () => {
        const prompt = buildHitlPrompt('song', ' Select ');
        expect(prompt.kind).toBe('take-select');
        expect(prompt.choices).toEqual([
            { value: '01', label: 'Take 01' },
            { value: '02', label: 'Take 02' },
        ]);
        expect(prompt.submitAs).toBe('answerText');
        expect(prompt.allowFeedback).toBe(false);
    });

    it('maps the podcast outline gate to a/b/c and the script gate to Approve/Revise with feedback', () => {
        for (const step of ['outline-gate', 'outline-select']) {
            const outline = buildHitlPrompt('podcast', step);
            expect(outline.kind).toBe('outline-select');
            expect(outline.choices.map((choice) => choice.value)).toEqual(['a', 'b', 'c']);
            expect(outline.submitAs).toBe('answerText');
        }
        for (const step of ['script-gate', 'script-review']) {
            const script = buildHitlPrompt('podcast', step);
            expect(script.kind).toBe('script-review');
            expect(script.choices.map((choice) => choice.value)).toEqual(['yes', 'no']);
            expect(script.submitAs).toBe('answer');
            expect(script.allowFeedback).toBe(true);
        }
        const revise = buildHitlPrompt('podcast', 'script-revise');
        expect(revise.kind).toBe('script-feedback');
        expect(revise.choices).toEqual([]);
        expect(revise.submitAs).toBe('answerText');
        expect(revise.allowFeedback).toBe(true);
    });

    it('keeps a plain yes/no confirm gate for any other paused step', () => {
        const confirm = buildHitlPrompt('video', 'prepare');
        expect(confirm.kind).toBe('confirm');
        expect(confirm.choices).toEqual([]);
        expect(confirm.submitAs).toBe('answer');
        expect(confirm.allowFeedback).toBe(false);
        expect(confirm.description).toContain("step 'prepare'");

        const blank = buildHitlPrompt('article', '');
        expect(blank.kind).toBe('confirm');
        expect(blank.description).toContain('the workflow');

        // A song paused on a non-select step stays a confirm gate.
        expect(buildHitlPrompt('song', 'lyrics').kind).toBe('confirm');
    });
});

describe('storyboard sections, video-brief output and paused step (0559 R3)', () => {
    it('reads and replaces storyboard body sections without touching the rest', () => {
        const body =
            '# Rain\n\n## Logline\nA courier runs.\n\n## Characters & Setting\nAda, raincoat.\n\n## Shots\n| # | Shot |\n';
        expect(storyboardSection(body, STORYBOARD_LOGLINE_HEADING)).toBe('A courier runs.');
        expect(storyboardSection(body, STORYBOARD_CHARACTERS_HEADING)).toBe('Ada, raincoat.');
        expect(storyboardSection(body, 'Missing')).toBe('');
        expect(storyboardSection('## Logline\nOnly section', STORYBOARD_LOGLINE_HEADING)).toBe('Only section');

        const edited = setStoryboardSection(body, STORYBOARD_LOGLINE_HEADING, 'A new logline.');
        expect(storyboardSection(edited, STORYBOARD_LOGLINE_HEADING)).toBe('A new logline.');
        expect(storyboardSection(edited, STORYBOARD_CHARACTERS_HEADING)).toBe('Ada, raincoat.');
        expect(edited).toContain('## Shots');

        const cleared = setStoryboardSection(body, STORYBOARD_LOGLINE_HEADING, '');
        expect(storyboardSection(cleared, STORYBOARD_LOGLINE_HEADING)).toBe('');

        const appended = setStoryboardSection('# Title\n\n## Shots\n', STORYBOARD_LOGLINE_HEADING, 'Added.');
        expect(storyboardSection(appended, STORYBOARD_LOGLINE_HEADING)).toBe('Added.');
        expect(setStoryboardSection('', STORYBOARD_LOGLINE_HEADING, 'Fresh')).toBe('## Logline\nFresh');
    });

    it('round-trips trailing spaces and newlines typed into a storyboard section', () => {
        const body =
            '# Rain\n\n## Logline\nA courier runs.\n\n## Characters & Setting\nAda, raincoat.\n\n## Shots\n| # | Shot |\n';
        const spaced = setStoryboardSection(body, STORYBOARD_CHARACTERS_HEADING, 'Ada, raincoat. ');
        expect(storyboardSection(spaced, STORYBOARD_CHARACTERS_HEADING)).toBe('Ada, raincoat. ');
        const newline = setStoryboardSection(body, STORYBOARD_LOGLINE_HEADING, 'Line one.\n');
        expect(storyboardSection(newline, STORYBOARD_LOGLINE_HEADING)).toBe('Line one.\n');
        const multiline = setStoryboardSection(body, STORYBOARD_LOGLINE_HEADING, 'One.\n\nTwo. ');
        expect(storyboardSection(multiline, STORYBOARD_LOGLINE_HEADING)).toBe('One.\n\nTwo. ');
        expect(multiline).toContain('## Shots');
    });

    it('keeps leading whitespace and a lone space, and replaces a double-spaced heading in place', () => {
        const body = '# Rain\n\n## Logline\nOld\n\n## Shots\n';
        const lead = setStoryboardSection(body, STORYBOARD_LOGLINE_HEADING, '\n lead');
        expect(storyboardSection(lead, STORYBOARD_LOGLINE_HEADING)).toBe('\n lead');
        const space = setStoryboardSection(body, STORYBOARD_LOGLINE_HEADING, ' ');
        expect(storyboardSection(space, STORYBOARD_LOGLINE_HEADING)).toBe(' ');

        const doubleSpaced = '# Rain\n\n##  Logline\nOld text.\n\n## Shots\n';
        expect(storyboardSection(doubleSpaced, STORYBOARD_LOGLINE_HEADING)).toBe('Old text.');
        const replaced = setStoryboardSection(doubleSpaced, STORYBOARD_LOGLINE_HEADING, 'New text.');
        expect(replaced.match(/^##[ \t]+Logline/gim)?.length).toBe(1);
        expect(storyboardSection(replaced, STORYBOARD_LOGLINE_HEADING)).toBe('New text.');
    });

    it('detects an existing section even when it is empty, so the draft stays editable', () => {
        expect(hasStoryboardSection('## Logline\nHi\n', STORYBOARD_LOGLINE_HEADING)).toBe(true);
        expect(hasStoryboardSection('## Logline\n', STORYBOARD_LOGLINE_HEADING)).toBe(true);
        expect(hasStoryboardSection('# Title\n', STORYBOARD_LOGLINE_HEADING)).toBe(false);
        expect(hasStoryboardSection('## logline\nLowercase heading', STORYBOARD_LOGLINE_HEADING)).toBe(true);
        // Clearing the section keeps its heading, so the value does not fall back to the locked sheet.
        const cleared = setStoryboardSection('## Characters & Setting\nAda\n', STORYBOARD_CHARACTERS_HEADING, '');
        expect(hasStoryboardSection(cleared, STORYBOARD_CHARACTERS_HEADING)).toBe(true);
        expect(storyboardSection(cleared, STORYBOARD_CHARACTERS_HEADING)).toBe('');
    });

    it('parses a recorded video-brief production and tolerates anything else', () => {
        expect(
            parseVideoBriefProduction(
                JSON.stringify({
                    briefFile: '/w/brief.yaml',
                    runtimeFile: '/w/runtime.yaml',
                    format: 'avatar',
                    style: 'daily-ai',
                    shotCount: 6,
                }),
            ),
        ).toEqual({
            briefFile: '/w/brief.yaml',
            runtimeFile: '/w/runtime.yaml',
            format: 'avatar',
            style: 'daily-ai',
            shotCount: 6,
        });
        expect(parseVideoBriefProduction(JSON.stringify({ briefFile: '/w/brief.yaml' }))).toEqual({
            briefFile: '/w/brief.yaml',
            runtimeFile: null,
            format: 'editorial',
            style: 'neutral',
            shotCount: 0,
        });
        for (const bad of [null, undefined, '', '{bad', '[]', JSON.stringify({ briefFile: '' }), '42']) {
            expect(parseVideoBriefProduction(bad)).toBeNull();
        }
    });

    it('derives the paused step from timeline rows or the failed step', () => {
        expect(
            pausedStepOf([
                { id: 'brief', status: 'succeeded' },
                { id: 'select', status: 'paused' },
            ]),
        ).toBe('select');
        expect(pausedStepOf([{ id: 'render', status: 'failed' }])).toBe('render');
        expect(pausedStepOf([{ id: 'brief', status: 'succeeded' }], 'verify')).toBe('verify');
        expect(pausedStepOf([], undefined)).toBe('');
        expect(pausedStepOf(undefined)).toBe('');
    });
});

describe('audioAssetPaths', () => {
    it('builds desk-relative paths from the rendered audio productions, in order and deduped', () => {
        const rows: { outputJson: string | null }[] = [
            { outputJson: JSON.stringify({ metadata: { audioPath: '/w/kk-music/take-02.mp3' } }) },
            { outputJson: JSON.stringify({ file: 'take-01.wav' }) },
            { outputJson: JSON.stringify({ metadata: { audioPath: 'take-02.mp3' } }) },
            { outputJson: JSON.stringify({ metadata: { videoPath: 'clip.mp4' } }) },
            { outputJson: JSON.stringify({ metadata: { videoPath: 'shot-01.png' } }) },
            { outputJson: null },
            { outputJson: '{oops' },
        ];
        expect(audioAssetPaths(rows, 'itm_1 with space')).toEqual([
            'files/itm_1_with_space/take-02.mp3',
            'files/itm_1_with_space/take-01.wav',
        ]);
    });

    it('answers an empty list when no production carries an audio file', () => {
        expect(audioAssetPaths([], 'item-1')).toEqual([]);
        expect(audioAssetPaths([{ outputJson: JSON.stringify({ file: 'notes.md' }) }], 'item-1')).toEqual([]);
    });
});
