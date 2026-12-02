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
} from '../../../plugins/kk/scripts/wiki-normalize-audio';
import type { ProcessRunner } from '../../../plugins/kk/scripts/wiki-normalize-document';
import { runWikiNormalizeStage } from '../../../plugins/kk/scripts/wiki-normalize-stages';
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
    });

    test('runs real offline caption worker on EN speech WAV and fails on silence', async () => {
        if (!existsSync(join(MODEL_DIR, 'model.bin'))) {
            throw new Error(
                `provisioned model missing at ${MODEL_DIR} (real recognition assertions must fail, not skip)`,
            );
        }

        const prevModel = process.env.KK_WIKI_ASR_MODEL_DIR;
        const prevUvEnv = process.env.UV_PROJECT_ENVIRONMENT;
        process.env.KK_WIKI_ASR_MODEL_DIR = MODEL_DIR;
        const mainVenv = join(
            import.meta.dir,
            '..',
            '..',
            '..',
            '..',
            'knowledge-kit',
            'plugins',
            'generations',
            'video-gen',
            '.venv',
        );
        if (
            !existsSync(join(import.meta.dir, '..', '..', '..', 'plugins', 'generations', 'video-gen', '.venv')) &&
            existsSync(mainVenv)
        ) {
            process.env.UV_PROJECT_ENVIRONMENT = mainVenv;
        }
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

            const artifactDir = join(import.meta.dir, 'artifacts', 'wiki-normalize-audio');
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
    });
});
