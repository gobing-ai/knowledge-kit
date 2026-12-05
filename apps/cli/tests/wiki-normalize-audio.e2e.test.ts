import { afterEach, describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    realpathSync,
    rmSync,
    statSync,
    writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    buildAudioSegments,
    normalizeAudio,
    probeAudioCapabilities,
    readWavDataBytes,
    resolveVideoGenDir,
} from '../../../plugins/kk/scripts/wiki-normalize-audio';
import type { ProcessRunner } from '../../../plugins/kk/scripts/wiki-normalize-document';
import { runWikiNormalizeProbeStage, runWikiNormalizeStage } from '../../../plugins/kk/scripts/wiki-normalize-stages';
import { runCapture } from '../src/wiki/inputs';

const tempDirs: string[] = [];
const MODEL_DIR = join(
    homedir(),
    '.cache',
    'huggingface',
    'hub',
    'models--Systran--faster-whisper-tiny',
    'snapshots',
    'd90ca5fe260221311c53c58e660288d3deb8d356',
);

/**
 * Capability env for the real worker. Plugin discovery prefers the staged bundle under
 * `apps/cli/plugins`, and `bundle-plugins.ts` prunes `.venv` from it by design, so point uv at a
 * provisioned venv whenever the discovered directory has none — the shipped fallback the real
 * recognition test already used, applied to both worker tests.
 */
function provisionedVenv(): string | undefined {
    const candidates = [
        join(import.meta.dir, '..', '..', '..', 'plugins', 'generations', 'video-gen', '.venv'),
        join(import.meta.dir, '..', '..', '..', '..', 'knowledge-kit', 'plugins', 'generations', 'video-gen', '.venv'),
    ];
    return candidates.find((dir) => existsSync(join(dir, 'bin', 'python')));
}

function capabilityEnv(): Record<string, string | undefined> {
    const venv = process.env.UV_PROJECT_ENVIRONMENT ?? provisionedVenv();
    return venv === undefined ? { ...process.env } : { ...process.env, UV_PROJECT_ENVIRONMENT: venv };
}

function setupWorkspace(): { cwd: string; vault: string } {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-wiki-audio-norm-')));
    tempDirs.push(dir);
    const vault = join(dir, 'vault');
    mkdirSync(join(vault, 'content'), { recursive: true });
    writeFileSync(join(dir, 'kk.config.json'), JSON.stringify({ wiki: { root: vault } }));
    return { cwd: dir, vault };
}

afterEach(() => {
    while (tempDirs.length > 0) {
        const dir = tempDirs.pop();
        if (dir) rmSync(dir, { recursive: true, force: true });
    }
});

describe('wiki-normalize-audio (task 0484)', () => {
    test('rejects missing KK_WIKI_ASR_MODEL_DIR before spawning worker and leaves hf cache untouched', async () => {
        const { cwd } = setupWorkspace();
        const wavPath = join(import.meta.dir, 'fixtures', 'wiki-media', 'audio', 'en-sample.wav');
        const emptyModelDir = join(cwd, 'empty-model');
        mkdirSync(emptyModelDir);

        const hfCache = join(homedir(), '.cache', 'huggingface');
        const beforeMtime = existsSync(hfCache) ? statSync(hfCache).mtimeMs : 0;

        let spawns = 0;
        const spyRunner: ProcessRunner = async () => {
            spawns += 1;
            return { exitCode: 0, stdout: '', stderr: '', timedOut: false };
        };

        const manifest = {
            version: 1 as const,
            inputId: 'in_0000000000000010',
            captureId: 'cap_000000000010',
            mediaKind: 'audio' as const,
            format: 'wav',
            displayName: 'en-sample.wav',
            byteLength: statSync(wavPath).size,
            sha256: createHash('sha256').update(readFileSync(wavPath)).digest('hex'),
            capturedAt: new Date().toISOString(),
        };

        expect(() => probeAudioCapabilities({ ...process.env, KK_WIKI_ASR_MODEL_DIR: '' })).toThrow(
            /capability\.unavailable/,
        );
        await expect(
            normalizeAudio(
                { manifest, originalPath: wavPath },
                { env: { ...process.env, KK_WIKI_ASR_MODEL_DIR: emptyModelDir }, runner: spyRunner },
            ),
        ).rejects.toThrow(/capability\.unavailable/);

        expect(spawns).toBe(0);
        if (existsSync(hfCache)) {
            expect(statSync(hfCache).mtimeMs).toBe(beforeMtime);
        }
    });

    test('validates WAV data chunk, >300s budget, and non-monotonic words', () => {
        const { cwd } = setupWorkspace();
        const badWav = join(cwd, 'bad.wav');
        writeFileSync(badWav, 'not a wav');
        expect(() => readWavDataBytes(badWav)).toThrow(/media\.invalid/);

        expect(() =>
            buildAudioSegments(
                [
                    { word: 'two', startSec: 1.0, endSec: 1.2 },
                    { word: 'one', startSec: 0.5, endSec: 0.8 },
                ],
                5.0,
            ),
        ).toThrow(/recognition\.invalid/);

        expect(() => buildAudioSegments([], 5.0)).toThrow(/recognition\.empty/);

        // Splits segments across >= 0.8s pauses.
        const multi = buildAudioSegments(
            [
                { word: 'first', startSec: 0.0, endSec: 0.3 },
                { word: 'second', startSec: 1.5, endSec: 1.9 },
            ],
            3.0,
        );
        expect(multi.segments.length).toBe(2);
        expect(multi.text).toBe('first\n\nsecond');

        // Skips non-data RIFF chunks and rejects missing data chunk.
        const makeWavWithJunk = (includeData: boolean, dataBytes = 32): Buffer => {
            const parts: Buffer[] = [Buffer.from('RIFF', 'ascii'), Buffer.alloc(4), Buffer.from('WAVE', 'ascii')];
            const junk = Buffer.alloc(8 + 4);
            junk.write('JUNK', 0, 'ascii');
            junk.writeUInt32LE(4, 4);
            parts.push(junk);
            if (includeData) {
                const data = Buffer.alloc(8 + dataBytes);
                data.write('data', 0, 'ascii');
                data.writeUInt32LE(dataBytes, 4);
                parts.push(data);
            } else {
                const pad = Buffer.alloc(24);
                pad.write('LIST', 0, 'ascii');
                pad.writeUInt32LE(16, 4);
                parts.push(pad);
            }
            const out = Buffer.concat(parts);
            out.writeUInt32LE(out.length - 8, 4);
            return out;
        };
        const junkWav = join(cwd, 'junk.wav');
        writeFileSync(junkWav, makeWavWithJunk(true, 64));
        expect(readWavDataBytes(junkWav)).toBe(64);
        const noDataWav = join(cwd, 'nodata.wav');
        writeFileSync(noDataWav, makeWavWithJunk(false));
        expect(() => readWavDataBytes(noDataWav)).toThrow(/missing WAV data chunk/);

        // resolveVideoGenDir honors KK_PLUGIN_PATH.
        expect(resolveVideoGenDir({ KK_PLUGIN_PATH: cwd })).toBeDefined();
    });

    test('covers normalizeAudio error paths and runWikiNormalizeProbeStage', async () => {
        const { cwd } = setupWorkspace();
        const modelDir = join(cwd, 'model');
        mkdirSync(modelDir, { recursive: true });
        writeFileSync(join(modelDir, 'model.bin'), 'stub-model');
        const wavPath = join(import.meta.dir, 'fixtures', 'wiki-media', 'audio', 'en-sample.wav');
        const env = { ...capabilityEnv(), KK_WIKI_ASR_MODEL_DIR: modelDir };
        const baseManifest = {
            version: 1 as const,
            inputId: 'in_0000000000000011',
            captureId: 'cap_000000000011',
            mediaKind: 'audio' as const,
            format: 'wav',
            displayName: 'en-sample.wav',
            byteLength: statSync(wavPath).size,
            sha256: createHash('sha256').update(readFileSync(wavPath)).digest('hex'),
            capturedAt: new Date().toISOString(),
        };

        const runWith = async (runner: ProcessRunner) =>
            normalizeAudio({ manifest: baseManifest, originalPath: wavPath }, { env, runner });

        await expect(
            runWith(async () => ({ exitCode: 1, stdout: '', stderr: 'bad probe', timedOut: false })),
        ).rejects.toThrow(/ffprobe failed/);

        await expect(
            runWith(async () => ({ exitCode: 0, stdout: 'not-json', stderr: '', timedOut: false })),
        ).rejects.toThrow(/not valid JSON/);

        await expect(
            runWith(async () => ({
                exitCode: 0,
                stdout: JSON.stringify({ format: { format_name: 'ogg' }, streams: [{ codec_type: 'audio' }] }),
                stderr: '',
                timedOut: false,
            })),
        ).rejects.toThrow(/unsupported audio format/);

        await expect(
            runWith(async () => ({
                exitCode: 0,
                stdout: JSON.stringify({ format: { format_name: 'wav' }, streams: [] }),
                stderr: '',
                timedOut: false,
            })),
        ).rejects.toThrow(/expected 1 audio stream/);

        const validProbe = JSON.stringify({ format: { format_name: 'wav' }, streams: [{ codec_type: 'audio' }] });
        const makeWav = (dataSize: number): Buffer => {
            const header = Buffer.alloc(44);
            header.write('RIFF', 0, 'ascii');
            header.writeUInt32LE(36 + dataSize, 4);
            header.write('WAVEfmt ', 8, 'ascii');
            header.writeUInt32LE(16, 16);
            header.writeUInt16LE(1, 20);
            header.writeUInt16LE(1, 22);
            header.writeUInt32LE(16000, 24);
            header.writeUInt32LE(32000, 28);
            header.writeUInt16LE(2, 32);
            header.writeUInt16LE(16, 34);
            header.write('data', 36, 'ascii');
            header.writeUInt32LE(dataSize, 40);
            return Buffer.concat([header, Buffer.alloc(dataSize)]);
        };

        let call = 0;
        await expect(
            runWith(async () => {
                call += 1;
                if (call === 1) return { exitCode: 0, stdout: validProbe, stderr: '', timedOut: false };
                return { exitCode: 1, stdout: '', stderr: 'decode boom', timedOut: false };
            }),
        ).rejects.toThrow(/ffmpeg decode failed/);

        call = 0;
        await expect(
            runWith(async (_cmd, args) => {
                call += 1;
                if (call === 1) return { exitCode: 0, stdout: validProbe, stderr: '', timedOut: false };
                const pcmPath = args[args.length - 1];
                if (pcmPath) writeFileSync(pcmPath, makeWav(0));
                return { exitCode: 0, stdout: '', stderr: '', timedOut: false };
            }),
        ).rejects.toThrow(/zero samples/);

        call = 0;
        await expect(
            runWith(async (_cmd, args) => {
                call += 1;
                if (call === 1) return { exitCode: 0, stdout: validProbe, stderr: '', timedOut: false };
                const pcmPath = args[args.length - 1];
                if (pcmPath) writeFileSync(pcmPath, makeWav(301 * 32000));
                return { exitCode: 0, stdout: '', stderr: '', timedOut: false };
            }),
        ).rejects.toThrow(/budget\.exceeded/);

        call = 0;
        await expect(
            runWith(async (_cmd, args) => {
                call += 1;
                if (call === 1) return { exitCode: 0, stdout: validProbe, stderr: '', timedOut: false };
                if (call === 2) {
                    const pcmPath = args[args.length - 1];
                    if (pcmPath) writeFileSync(pcmPath, makeWav(32000));
                    return { exitCode: 0, stdout: '', stderr: '', timedOut: false };
                }
                return { exitCode: 1, stdout: '', stderr: 'worker crash', timedOut: false };
            }),
        ).rejects.toThrow(/caption worker failed/);

        call = 0;
        await expect(
            runWith(async (_cmd, args) => {
                call += 1;
                if (call === 1) return { exitCode: 0, stdout: validProbe, stderr: '', timedOut: false };
                if (call === 2) {
                    const pcmPath = args[args.length - 1];
                    if (pcmPath) writeFileSync(pcmPath, makeWav(32000));
                    return { exitCode: 0, stdout: '', stderr: '', timedOut: false };
                }
                const outIdx = args.indexOf('--out');
                const wordsPath = outIdx >= 0 ? args[outIdx + 1] : undefined;
                if (wordsPath) writeFileSync(wordsPath, '{broken');
                return { exitCode: 0, stdout: '', stderr: '', timedOut: false };
            }),
        ).rejects.toThrow(/malformed worker words\.json/);

        // runWikiNormalizeProbeStage emits capability JSON on stdout.
        const prevModel = process.env.KK_WIKI_ASR_MODEL_DIR;
        process.env.KK_WIKI_ASR_MODEL_DIR = '';
        const origWrite = process.stdout.write.bind(process.stdout);
        let probeChunks = '';
        process.stdout.write = ((chunk: string | Uint8Array) => {
            probeChunks += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
            return true;
        }) as typeof process.stdout.write;
        try {
            await runWikiNormalizeProbeStage();
            const probeOut = JSON.parse(probeChunks) as {
                text: { available: boolean };
                audio: { available: boolean; reason?: string };
            };
            expect(probeOut.text.available).toBe(true);
            expect(probeOut.audio.available).toBe(false);
        } finally {
            process.stdout.write = origWrite;
            if (prevModel === undefined) delete process.env.KK_WIKI_ASR_MODEL_DIR;
            else process.env.KK_WIKI_ASR_MODEL_DIR = prevModel;
        }
    });

    test('runs real offline caption worker on EN/ZH speech WAV and fails on silence', async () => {
        if (!existsSync(join(MODEL_DIR, 'model.bin'))) {
            throw new Error(
                `provisioned model missing at ${MODEL_DIR} (real recognition assertions must fail, not skip)`,
            );
        }

        const prevModel = process.env.KK_WIKI_ASR_MODEL_DIR;
        const prevUvEnv = process.env.UV_PROJECT_ENVIRONMENT;
        process.env.KK_WIKI_ASR_MODEL_DIR = MODEL_DIR;
        const venv = provisionedVenv();
        if (venv !== undefined) process.env.UV_PROJECT_ENVIRONMENT = venv;
        try {
            const { cwd, vault } = setupWorkspace();
            const wavPath = join(import.meta.dir, 'fixtures', 'wiki-media', 'audio', 'en-sample.wav');
            const cap = await runCapture({ cwd, source: wavPath, type: 'file', json: true });
            expect(cap.ok).toBe(true);
            const { inputId, captureId } = cap.payload as { inputId: string; captureId: string };

            await runWikiNormalizeStage([vault, inputId]);

            const events = readFileSync(join(vault, '.kk', 'wiki', 'events.jsonl'), 'utf8')
                .trim()
                .split('\n')
                .map((l) => JSON.parse(l) as { kind: string; snapshotId?: string });
            expect(events.map((e) => e.kind)).toEqual(['received', 'normalizing', 'queued']);
            const snapshotId = events[2]?.snapshotId;
            expect(snapshotId).toMatch(/^nrm_[0-9a-f]{16}$/);

            const jsonDoc = JSON.parse(readFileSync(join(vault, 'raw', 'file', `${snapshotId}.json`), 'utf8')) as {
                originalSha256: string;
                text: string;
                warnings: string[];
                normalizer: { name: string; version: string; parametersHash: string };
                segments: { text: string; locator: { type: string; startSec: number; endSec: number } }[];
            };
            expect(jsonDoc.warnings).toContain('language:en');
            expect(jsonDoc.text.toLowerCase()).toContain('audio');
            expect(jsonDoc.segments[0]?.locator.type).toBe('time');

            const artifactDir =
                process.env.KK_UPDATE_WIKI_EVIDENCE === '1'
                    ? join(import.meta.dir, 'artifacts', 'wiki-normalize-audio')
                    : join(cwd, 'evidence');
            mkdirSync(artifactDir, { recursive: true });
            writeFileSync(
                join(artifactDir, 'audio-normalization.json'),
                `${JSON.stringify(
                    {
                        fixture: 'en-sample.wav',
                        inputId,
                        captureId,
                        normalizationId: snapshotId,
                        normalizer: jsonDoc.normalizer,
                        warnings: jsonDoc.warnings,
                        segments: jsonDoc.segments,
                    },
                    null,
                    2,
                )}\n`,
            );

            const zhPath = join(import.meta.dir, 'fixtures/wiki-media/audio/zh-sample.wav');
            const expected = JSON.parse(
                readFileSync(join(import.meta.dir, 'fixtures/wiki-media/audio/zh-sample.expected.json'), 'utf8'),
            ) as {
                keywords: string[];
                minDurationSec: number;
                maxDurationSec: number;
            };
            const zhCap = await runCapture({ cwd, source: zhPath, type: 'file', json: true });
            expect(zhCap.ok).toBe(true);
            const zhInput = (zhCap.payload as { inputId: string }).inputId;
            await runWikiNormalizeStage([vault, zhInput]);
            const zhEvents = readFileSync(join(vault, '.kk/wiki/events.jsonl'), 'utf8')
                .trim()
                .split('\n')
                .map((line) => JSON.parse(line) as { inputId: string; kind: string; snapshotId?: string });
            const zhSnapshot = zhEvents.findLast(
                (event) => event.inputId === zhInput && event.kind === 'queued',
            )?.snapshotId;
            const zhResult = JSON.parse(readFileSync(join(vault, 'raw/file', `${zhSnapshot}.json`), 'utf8')) as {
                text: string;
                warnings: string[];
                segments: { locator: { startSec: number; endSec: number } }[];
            };
            expect(zhResult.warnings).toContain('language:zh');
            for (const keyword of expected.keywords) expect(zhResult.text.replace(/\s/g, '')).toContain(keyword);
            const duration = readWavDataBytes(zhPath) / 32000;
            expect(duration).toBeGreaterThan(expected.minDurationSec);
            expect(duration).toBeLessThan(expected.maxDurationSec);
            for (const { locator } of zhResult.segments) {
                expect(locator.startSec).toBeGreaterThanOrEqual(0);
                expect(locator.endSec).toBeLessThanOrEqual(duration);
            }

            expect(zhResult.segments[0]?.locator.startSec).toBeLessThanOrEqual(1);
            expect(zhResult.segments.at(-1)?.locator.endSec).toBeGreaterThanOrEqual(4);
            writeFileSync(
                join(artifactDir, 'bilingual-audio.json'),
                `${JSON.stringify(
                    {
                        en: {
                            originalSha256: jsonDoc.originalSha256,
                            normalizer: jsonDoc.normalizer,
                            segments: jsonDoc.segments,
                        },
                        zh: {
                            originalSha256: createHash('sha256').update(readFileSync(zhPath)).digest('hex'),
                            expectedKeywords: expected.keywords,
                            durationSec: duration,
                            ...zhResult,
                        },
                        workerOffline: true,
                        modelIdentity: MODEL_DIR.split('/').at(-1),
                    },
                    null,
                    2,
                )}\n`,
            );

            // Silence fixture must fail with recognition.empty and keep original.bin intact.
            const silencePath = join(import.meta.dir, 'fixtures', 'wiki-media', 'audio', 'silence.wav');
            const silCap = await runCapture({ cwd, source: silencePath, type: 'file', json: true });
            expect(silCap.ok).toBe(true);
            const { inputId: silId, captureId: silCapId } = silCap.payload as { inputId: string; captureId: string };
            await expect(runWikiNormalizeStage([vault, silId])).rejects.toThrow(/recognition\.empty/);
            expect(existsSync(join(vault, '.kk', 'wiki', 'inputs', silId, silCapId, 'original.bin'))).toBe(true);
        } finally {
            if (prevModel === undefined) delete process.env.KK_WIKI_ASR_MODEL_DIR;
            else process.env.KK_WIKI_ASR_MODEL_DIR = prevModel;
            if (prevUvEnv === undefined) delete process.env.UV_PROJECT_ENVIRONMENT;
            else process.env.UV_PROJECT_ENVIRONMENT = prevUvEnv;
        }
        // Three real Whisper inferences (EN, ZH, silence) exceed bun's 5s default under
        // parallel suite load; the sibling document E2E uses the same budget.
    }, 30_000);
});
