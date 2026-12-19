import { afterEach, expect, test } from 'bun:test';
import {
    closeSync,
    mkdirSync,
    mkdtempSync,
    openSync,
    readFileSync,
    realpathSync,
    rmSync,
    writeFileSync,
    writeSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { captureWikiFile, readWikiEvents, reduceWikiInputs } from '@gobing-ai/kk-wiki';
import { normalizeAudio } from '../../../../plugins/kk/scripts/wiki-normalize-audio';
import { normalizeText, runProcessDefault } from '../../../../plugins/kk/scripts/wiki-normalize-document';
import { runWikiNormalizeStage } from '../../../../plugins/kk/scripts/wiki-normalize-stages';
import { videoGenTestEnv } from '../../../../scripts/tests/video-gen-env';
import { runCapture } from '../../src/wiki/inputs';

const REPO_ROOT = join(import.meta.dir, '..', '..', '..', '..');

// Failure list: changed originals accepted, bypassed recovery/validation, concurrent normalizers,
// missing release on failure, and unbounded converter stdout.
const roots: string[] = [];
function vault() {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'kk-normalization-boundary-')));
    roots.push(root);
    mkdirSync(join(root, 'content'));
    return root;
}
async function capture(root: string, text: string) {
    return captureWikiFile({
        vaultRoot: root,
        displayName: 'note.txt',
        bytes: (async function* () {
            yield Buffer.from(text);
        })(),
    });
}
afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

test('local capture refuses a source modified while reading and never acknowledges custody', async () => {
    const root = vault();
    writeFileSync(join(root, 'kk.config.json'), JSON.stringify({ wiki: { root } }));
    const source = join(root, 'changing.pdf');
    const bytes = Buffer.alloc(24 * 1024 * 1024);
    bytes.write('%PDF-1.4');
    writeFileSync(source, bytes);
    const handle = openSync(source, 'r+');
    let generation = 0;
    const timer = setInterval(() => {
        writeSync(handle, Buffer.from(String(generation++).padStart(16, '0')), 0, 16, bytes.length - 16);
    }, 1);
    try {
        const result = await runCapture({ cwd: root, source, type: 'file', json: true });
        expect(result.ok).toBe(false);
        expect(JSON.stringify(result.payload)).toContain('wiki.capture.mutated');
        expect((await readWikiEvents(root)).events).toEqual([]);
    } finally {
        clearInterval(timer);
        closeSync(handle);
    }
});

test('normalization refuses a changed original and records failed without queued evidence', async () => {
    const root = vault();
    const cap = await capture(root, 'immutable original');
    writeFileSync(cap.payloadPath, 'changed evidence');
    await expect(runWikiNormalizeStage([root, cap.inputId])).rejects.toThrow('media.invalid');
    const record = reduceWikiInputs((await readWikiEvents(root)).events).get(cap.inputId);
    expect(record?.status).toBe('failed');
    expect(record?.snapshotIds).toEqual([]);
    expect(readFileSync(cap.payloadPath, 'utf8')).toBe('changed evidence');
});

test('one normalization slot per vault releases after failure and permits a safe retry', async () => {
    const runtime = await import('../../src/wiki/normalization');
    expect(typeof runtime.runWikiFileNormalization).toBe('function');
    const root = vault();
    const first = await capture(root, 'first source');
    const second = await capture(root, 'second source');
    let release!: () => void;
    let entered!: () => void;
    const held = new Promise<void>((resolve) => {
        release = resolve;
    });
    const ready = new Promise<void>((resolve) => {
        entered = resolve;
    });
    const pending = runtime.runWikiFileNormalization({
        vaultRoot: root,
        inputId: first.inputId,
        normalize: async (ctx) => {
            entered();
            await held;
            return normalizeText(ctx);
        },
    });
    await ready;
    try {
        await expect(
            runtime.runWikiFileNormalization({ vaultRoot: root, inputId: second.inputId, normalize: normalizeText }),
        ).rejects.toThrow('already running');
    } finally {
        release();
        await pending;
    }
    await expect(
        runtime.runWikiFileNormalization({
            vaultRoot: root,
            inputId: second.inputId,
            normalize: async () => {
                throw new Error('recognition.empty: fixture failure');
            },
        }),
    ).rejects.toThrow('recognition.empty');
    await runtime.runWikiFileNormalization({ vaultRoot: root, inputId: second.inputId, normalize: normalizeText });
    const records = reduceWikiInputs((await readWikiEvents(root)).events);
    expect(records.get(first.inputId)?.status).toBe('queued');
    expect(records.get(second.inputId)?.status).toBe('queued');
    const snapshot = records.get(second.inputId)?.latestSnapshotId;
    const result = JSON.parse(readFileSync(join(root, 'raw', 'file', `${snapshot}.json`), 'utf8'));
    expect(result.originalSha256).toBe(second.manifest.sha256);
});

test('converter output is byte bounded and timeout is returned explicitly', async () => {
    let rejected = false;
    try {
        const result = await runProcessDefault(
            process.execPath,
            ['-e', 'process.stdout.write("x".repeat(16*1024*1024+1))'],
            5000,
        );
        rejected = result.exitCode !== 0;
    } catch (error) {
        rejected = error instanceof Error && error.message.includes('budget.exceeded');
    }
    expect(rejected).toBe(true);
    const timeout = await runProcessDefault(process.execPath, ['-e', 'setInterval(()=>{}, 1000)'], 20);
    expect(timeout.timedOut).toBe(true);
});

test('audio phases share one job deadline and do not start another phase after expiry', async () => {
    const root = vault();
    const cap = await capture(root, 'placeholder');
    let calls = 0;
    await expect(
        normalizeAudio(
            { manifest: { ...cap.manifest, mediaKind: 'audio', format: 'wav' }, originalPath: cap.payloadPath },
            {
                env: {
                    ...videoGenTestEnv(REPO_ROOT),
                    KK_WIKI_ASR_MODEL_DIR: join(
                        homedir(),
                        '.cache/huggingface/hub/models--Systran--faster-whisper-tiny/snapshots/d90ca5fe260221311c53c58e660288d3deb8d356',
                    ),
                },
                deadlineMs: 10,
                runner: async () => {
                    calls += 1;
                    await Bun.sleep(25);
                    return {
                        exitCode: 0,
                        stdout: JSON.stringify({ format: { format_name: 'wav' }, streams: [{ codec_type: 'audio' }] }),
                        stderr: '',
                        timedOut: false,
                    };
                },
            },
        ),
    ).rejects.toThrow('deadline');
    expect(calls).toBe(1);
});
