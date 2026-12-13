import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    ensureDeliveryMaster,
    MASTER_ENVELOPE,
    masterEncodeArgs,
    masterLoudnormArgs,
    masterParseLoudnorm,
    masterProblems,
} from '../scripts/audio-master';

/**
 * One pinned delivery master (task: pin the daily audio envelope).
 *
 * Measured 2026-12-12 across the corpus: the episode MP3 was CBR 64 kbps on days with no intro
 * merge (`ensurePublishMp3` / voice-gen) and VBR V2 on days with one (`daily-intro`), so the same
 * show shipped 64.0 / 73.0 / 73.9 / 100.8 / 101.6 kbps, and every file measured -19.4 to -20.0 LUFS
 * with a true peak of -0.76 to +0.02 dBTP — over Apple's -1 dBTP ceiling. These tests pin the
 * envelope (mono, 48 kHz, CBR 96 kbps, -16 LUFS, <= -1.5 dBTP) and the refusal that follows a miss.
 */

const GOOD = { integratedLufs: -16.1, truePeakDbtp: -1.8, bitrateKbps: 96, channels: 1, sampleRate: 48_000 };

/** One `loudnorm=print_format=json` pass's report, as ffmpeg prints it on stderr. */
const loudnormReport = (values: Partial<Record<string, string>> = {}): string => `
[Parsed_loudnorm_0 @ 0x7f8] {
	"input_i" : "${values.i ?? '-16.10'}",
	"input_tp" : "${values.tp ?? '-1.80'}",
	"input_lra" : "${values.lra ?? '5.40'}",
	"input_thresh" : "${values.thresh ?? '-26.20'}",
	"output_i" : "${values.oi ?? '-16.00'}",
	"output_tp" : "${values.otp ?? '-1.50'}",
	"output_lra" : "${values.olra ?? '5.00'}",
	"output_thresh" : "${values.othresh ?? '-26.00'}",
	"normalization_type" : "${values.type ?? 'linear'}",
	"target_offset" : "${values.offset ?? '0.00'}"
}`;

describe('master envelope', () => {
    test('pins mono 48 kHz CBR 96 kbps and the -16 LUFS / -1.5 dBTP delivery targets', () => {
        expect(MASTER_ENVELOPE.bitrateKbps).toBe(96);
        expect(MASTER_ENVELOPE.channels).toBe(1);
        expect(MASTER_ENVELOPE.sampleRate).toBe(48_000);
        expect(MASTER_ENVELOPE.loudnessLufs).toBe(-16);
        expect(MASTER_ENVELOPE.truePeakDbtp).toBe(-1.5);
    });

    test('the measurement pass runs loudnorm and writes no output file', () => {
        const args = masterLoudnormArgs('/tmp/episode.wav');
        expect(args).toContain('loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json');
        expect(args.slice(-3)).toEqual(['-f', 'null', '-']);
    });

    test('the encode pass applies the measured values, CBR 96k, mono 48 kHz', () => {
        const args = masterEncodeArgs('/tmp/episode.wav', '/tmp/master.mp3', {
            integratedLufs: -16.1,
            truePeakDbtp: -1.8,
            loudnessRangeLu: 5.4,
            thresholdLufs: -26.2,
            targetOffsetDb: 0,
        });
        const filter = args[args.indexOf('-af') + 1] ?? '';
        expect(filter).toContain('measured_I=-16.10');
        expect(filter).toContain('measured_TP=-1.80');
        expect(filter).toContain('offset=0.00');
        expect(args[args.indexOf('-b:a') + 1]).toBe('96k');
        expect(args[args.indexOf('-ac') + 1]).toBe('1');
        expect(args[args.indexOf('-ar') + 1]).toBe('48000');
        expect(args).toContain('libmp3lame');
        // CBR: a quality switch here would bring the VBR drift straight back.
        expect(args).not.toContain('-qscale:a');
    });

    test('a compliant master reports no problem on any platform limit', () => {
        expect(masterProblems(GOOD)).toEqual([]);
    });

    test('names a true peak above the -1 dBTP ceiling', () => {
        const problems = masterProblems({ ...GOOD, truePeakDbtp: -0.08 });
        expect(problems).toHaveLength(1);
        expect(problems[0]).toContain('-0.08');
        expect(problems[0]).toContain('-1');
    });

    test('names loudness outside the -16 +/-1 target', () => {
        const problems = masterProblems({ ...GOOD, integratedLufs: -19.95 });
        expect(problems).toHaveLength(1);
        expect(problems[0]).toContain('-19.95');
        expect(problems[0]).toContain('-16');
    });

    test('names a sub-96 bitrate, the pinned floor (not the platform 64)', () => {
        const problems = masterProblems({ ...GOOD, bitrateKbps: 64 });
        expect(problems).toHaveLength(1);
        expect(problems[0]).toContain('96');
    });

    test('names a stereo or off-rate master', () => {
        expect(masterProblems({ ...GOOD, channels: 2 })).toHaveLength(1);
        expect(masterProblems({ ...GOOD, sampleRate: 44_100 })).toHaveLength(1);
    });

    test('reports every miss at once', () => {
        expect(
            masterProblems({
                integratedLufs: -21,
                truePeakDbtp: 0.4,
                bitrateKbps: 64,
                channels: 2,
                sampleRate: 24_000,
            }),
        ).toHaveLength(5);
    });
});

describe('loudnorm report parsing', () => {
    test('reads the measured values the second pass needs', () => {
        const parsed = masterParseLoudnorm(loudnormReport());
        expect(parsed.integratedLufs).toBe(-16.1);
        expect(parsed.truePeakDbtp).toBe(-1.8);
        expect(parsed.loudnessRangeLu).toBe(5.4);
        expect(parsed.thresholdLufs).toBe(-26.2);
        expect(parsed.targetOffsetDb).toBe(0);
    });

    test('refuses a report without the measured block instead of guessing', () => {
        expect(() => masterParseLoudnorm('no json here')).toThrow(/loudnorm/);
    });
});

describe('measureMaster / ensureDeliveryMaster', () => {
    const folder = mkdtempSync(join(tmpdir(), 'kk-master-'));
    const episode = join(folder, 'episode.mp3');
    afterAll(() => rmSync(folder, { recursive: true, force: true }));
    test('a failed normalization pass leaves the original episode intact', () => {
        writeFileSync(episode, 'original');
        let calls = 0;
        const result = ensureDeliveryMaster(episode, {
            run: (args) => {
                if (args[0] === 'ffprobe') return { exitCode: 0, stdout: probeJson, stderr: '' };
                if (++calls === 1) return { exitCode: 0, stdout: '', stderr: loudnormReport({ i: '-21' }) };
                return { exitCode: 1, stdout: '', stderr: 'decode failed' };
            },
        });
        expect(result.ok === false && result.error).toContain('decode failed');
        expect(readFileSync(episode, 'utf8')).toBe('original');
    });
    const probeJson = JSON.stringify({ streams: [{ channels: 1, sample_rate: '48000', bit_rate: '96000' }] });

    /** One injected runner: ffprobe answers with facts, loudnorm answers with a report. */
    const runner =
        (facts: { i: string; tp: string }, calls: string[][] = []) =>
        (argv: readonly string[]) => {
            calls.push([...argv]);
            if (argv[0] === 'ffprobe') return { exitCode: 0, stdout: probeJson, stderr: '' };
            return { exitCode: 0, stdout: '', stderr: loudnormReport(facts) };
        };

    test('a compliant file is reported as measured and left alone', () => {
        const calls: string[][] = [];
        const outcome = ensureDeliveryMaster(episode, { run: runner({ i: '-16.10', tp: '-1.80' }, calls) });
        expect(outcome.ok).toBe(true);
        expect(outcome.ok && outcome.rewritten).toBe(false);
        // ffprobe once, loudnorm once, and no encode pass (which would have been an ffmpeg -i).
        expect(calls.filter((one) => one.includes('-y')).length).toBe(0);
    });

    test('the 2026-12-12 shape (-19.95 LUFS / -0.08 dBTP) is rewritten through the pinned master', () => {
        // First measurement is the shipped file, the second is the re-encoded master.
        const reports = [
            { i: '-19.95', tp: '-0.08' },
            { i: '-16.30', tp: '-1.60' },
        ];
        let pass = 0;
        const run = (argv: readonly string[]) => {
            if (argv[0] === 'ffprobe') return { exitCode: 0, stdout: probeJson, stderr: '' };
            if (argv.includes('-y')) {
                // A real encode writes the artifact; the fake does too, so the existence check passes.
                writeFileSync(argv[argv.length - 1] as string, 'mp3');
                return { exitCode: 0, stdout: '', stderr: '' };
            }
            const report = reports[Math.min(pass, reports.length - 1)] as { i: string; tp: string };
            pass += 1;
            return { exitCode: 0, stdout: '', stderr: loudnormReport(report) };
        };
        const outcome = ensureDeliveryMaster(episode, { run });
        expect(outcome.ok).toBe(true);
        expect(outcome.ok && outcome.rewritten).toBe(true);
        expect(outcome.ok && outcome.facts.integratedLufs).toBeCloseTo(-16.3, 1);
    });

    test('refuses when the re-encoded master still breaks the envelope', () => {
        const report = { i: '-21.00', tp: '0.50' };
        const run = (argv: readonly string[]) => {
            if (argv[0] === 'ffprobe') return { exitCode: 0, stdout: probeJson, stderr: '' };
            if (argv.includes('-y')) {
                writeFileSync(argv[argv.length - 1] as string, 'mp3');
                return { exitCode: 0, stdout: '', stderr: '' };
            }
            return { exitCode: 0, stdout: '', stderr: loudnormReport(report) };
        };
        const outcome = ensureDeliveryMaster(episode, { run });
        expect(outcome.ok).toBe(false);
        expect(outcome.ok === false && outcome.error).toContain('still breaks');
    });
});
