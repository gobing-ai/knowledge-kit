import { describe, expect, test } from 'bun:test';
import {
    type AudioEnvelopeFacts,
    audioEnvelopeProblems,
    parseEnvelopeProbe,
    probeAudioEnvelope,
} from '../src/audio-envelope';

/**
 * The 音频 form's own intake contract (console hint, read 2026-12-12):
 * 上传WAV、MP3格式的音频，时长不低于10s，码率不低于64kbps，文件大小不超过1GB.
 * The publish must refuse a file that breaks it BEFORE the browser opens, because the form's own
 * refusal arrives only after a full headed run (measured 90-160 s per attempt).
 */

const GOOD: AudioEnvelopeFacts = {
    container: 'mp3',
    durationSeconds: 841.94,
    bitrateKbps: 101.6,
    bytes: 10_697_420,
};

const ffprobeJson = (overrides: { container?: string; duration?: string; bitrate?: string } = {}): string =>
    JSON.stringify({
        streams: [{ codec_type: 'audio', codec_name: 'mp3' }],
        format: {
            format_name: overrides.container ?? 'mp3',
            duration: overrides.duration ?? '841.941792',
            bit_rate: overrides.bitrate ?? '101645',
            size: '10697420',
        },
    });

describe('音频 intake envelope', () => {
    test('reads the container, duration, bitrate and size ffprobe reported', () => {
        const facts = parseEnvelopeProbe(ffprobeJson());
        expect(facts.container).toBe('mp3');
        expect(facts.durationSeconds).toBeCloseTo(841.94, 1);
        expect(facts.bitrateKbps).toBeCloseTo(101.6, 1);
        expect(facts.bytes).toBe(10_697_420);
    });

    test('accepts a 48 kHz mono MP3 inside every limit (the shipped daily episode)', () => {
        expect(audioEnvelopeProblems(GOOD)).toEqual([]);
    });

    test('accepts WAV, which the form lists alongside MP3', () => {
        expect(audioEnvelopeProblems({ ...GOOD, container: 'wav' })).toEqual([]);
    });

    test('names a sub-64 kbps file with both numbers', () => {
        const problems = audioEnvelopeProblems({ ...GOOD, bitrateKbps: 32 });
        expect(problems).toHaveLength(1);
        expect(problems[0]).toContain('32.0 kbps');
        expect(problems[0]).toContain('64');
    });

    test('names a file shorter than ten seconds', () => {
        const problems = audioEnvelopeProblems({ ...GOOD, durationSeconds: 4.5 });
        expect(problems).toHaveLength(1);
        expect(problems[0]).toContain('4.5 s');
        expect(problems[0]).toContain('10 s');
    });

    test('names a container the form does not take', () => {
        const problems = audioEnvelopeProblems({ ...GOOD, container: 'ogg' });
        expect(problems).toHaveLength(1);
        expect(problems[0]).toContain('ogg');
        expect(problems[0]).toContain('WAV');
    });

    test('names a file over the 1 GB ceiling', () => {
        const problems = audioEnvelopeProblems({ ...GOOD, bytes: 1024 ** 3 + 1 });
        expect(problems).toHaveLength(1);
        expect(problems[0]).toContain('1 GB');
    });

    test('reports every broken limit at once, not the first', () => {
        const problems = audioEnvelopeProblems({
            container: 'm4a',
            durationSeconds: 2,
            bitrateKbps: 48,
            bytes: 2 * 1024 ** 3,
        });
        expect(problems).toHaveLength(4);
    });
});

describe('probeAudioEnvelope', () => {
    test('refuses a non-compliant file with the reason, before any browser', async () => {
        const outcome = await probeAudioEnvelope('/tmp/episode.mp3', {
            statBytes: async () => 10_697_420,
            runProbe: async () => ({ exitCode: 0, stdout: ffprobeJson({ bitrate: '32000' }), stderr: '' }),
        });
        expect(outcome.ok).toBe(false);
        expect(outcome.ok === false && outcome.error).toContain('64');
    });

    test('passes a compliant file and returns its facts', async () => {
        const outcome = await probeAudioEnvelope('/tmp/episode.mp3', {
            statBytes: async () => 10_697_420,
            runProbe: async () => ({ exitCode: 0, stdout: ffprobeJson(), stderr: '' }),
        });
        expect(outcome.ok).toBe(true);
        expect(outcome.ok && outcome.facts.bitrateKbps).toBeCloseTo(101.6, 1);
    });

    test('refuses an oversized file from the size alone, without running ffprobe', async () => {
        let probed = false;
        const outcome = await probeAudioEnvelope('/tmp/huge.mp3', {
            statBytes: async () => 2 * 1024 ** 3,
            runProbe: async () => {
                probed = true;
                return { exitCode: 0, stdout: ffprobeJson(), stderr: '' };
            },
        });
        expect(outcome.ok).toBe(false);
        expect(probed).toBe(false);
    });

    test('degrades to a warning when ffprobe cannot be spawned, never a silent pass', async () => {
        const outcome = await probeAudioEnvelope('/tmp/episode.mp3', {
            statBytes: async () => 10_697_420,
            runProbe: async () => {
                throw new Error('spawn ffprobe ENOENT');
            },
        });
        expect(outcome.ok).toBe(true);
        expect(outcome.ok && outcome.warning).toContain('ffprobe');
    });

    test('refuses when ffprobe exits non-zero: an unmeasured file is not a compliant file', async () => {
        const outcome = await probeAudioEnvelope('/tmp/episode.mp3', {
            statBytes: async () => 10_697_420,
            runProbe: async () => ({ exitCode: 1, stdout: '', stderr: 'Invalid data found when processing input' }),
        });
        expect(outcome.ok).toBe(false);
        expect(outcome.ok === false && outcome.error).toContain('ffprobe');
    });
});

describe('probeAudioEnvelope — a file it cannot stat', () => {
    test('skips the envelope with a warning instead of turning a missing file into two failures', async () => {
        let probed = false;
        const outcome = await probeAudioEnvelope('/tmp/missing.mp3', {
            statBytes: async () => {
                throw new Error('ENOENT');
            },
            runProbe: async () => {
                probed = true;
                return { exitCode: 0, stdout: ffprobeJson(), stderr: '' };
            },
        });
        expect(outcome.ok).toBe(true);
        expect(outcome.ok && outcome.warning).toContain('NOT verified');
        expect(probed).toBe(false);
    });
});
