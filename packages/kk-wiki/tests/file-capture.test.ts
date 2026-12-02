import { afterEach, describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';
import {
    buildVaultIndex,
    captureWikiFile,
    detectMediaKind,
    type FileCaptureManifest,
    type FileNormalization,
    locatorString,
    planGc,
    readWikiEvents,
    reduceWikiInputs,
    validateFileNormalization,
    WIKI_FILE_MAX_BYTES,
    writeFileNormalization,
} from '../src';

const tempDirs: string[] = [];

function makeVault(): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-wiki-file-cap-')));
    tempDirs.push(dir);
    mkdirSync(join(dir, 'content'), { recursive: true });
    return dir;
}

afterEach(() => {
    while (tempDirs.length > 0) {
        const dir = tempDirs.pop();
        if (dir) rmSync(dir, { recursive: true, force: true });
    }
});

async function* chunksOf(buf: Uint8Array, chunkSize = 1024): AsyncIterable<Uint8Array> {
    for (let i = 0; i < buf.length; i += chunkSize) {
        yield buf.subarray(i, Math.min(buf.length, i + chunkSize));
    }
}

const PNG_SIG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const JPEG_SIG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const PDF_SIG = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n');
const WAV_SIG = Buffer.from([
    0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45, 0x66, 0x6d, 0x74, 0x20,
]);
const MP3_SIG = new Uint8Array([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);

describe('detectMediaKind (task 0482)', () => {
    test('detects all supported binary and text formats', () => {
        expect(detectMediaKind(Buffer.from('# Hello\n', 'utf8'), 'note.md')).toEqual({ kind: 'text', format: 'md' });
        expect(detectMediaKind(Buffer.from('plain text\n', 'utf8'), 'note.txt')).toEqual({
            kind: 'text',
            format: 'txt',
        });
        expect(detectMediaKind(PDF_SIG, 'doc.pdf')).toEqual({ kind: 'pdf', format: 'pdf' });
        expect(detectMediaKind(PNG_SIG, 'img.png')).toEqual({ kind: 'image', format: 'png' });
        expect(detectMediaKind(JPEG_SIG, 'photo.jpg')).toEqual({ kind: 'image', format: 'jpeg' });
        expect(detectMediaKind(WAV_SIG, 'clip.wav')).toEqual({ kind: 'audio', format: 'wav' });
        expect(detectMediaKind(MP3_SIG, 'clip.mp3')).toEqual({ kind: 'audio', format: 'mp3' });
    });

    test('rejects mismatched extension vs signature and invalid UTF-8', () => {
        expect(detectMediaKind(PNG_SIG, 'fake.pdf')).toBeUndefined();
        expect(detectMediaKind(PDF_SIG, 'fake.png')).toBeUndefined();
        expect(detectMediaKind(new Uint8Array([0xff, 0xfe, 0x80, 0x81]), 'bad.txt')).toBeUndefined();
    });
});

describe('captureWikiFile custody (task 0482)', () => {
    test('captures UTF-8 whose 64-byte signature prefix ends inside a Chinese character', async () => {
        const vault = makeVault();
        const bytes = Buffer.from(`${'a'.repeat(63)}中文 evidence\n`);
        const capture = await captureWikiFile({ vaultRoot: vault, bytes: chunksOf(bytes, 17), displayName: '中文.md' });
        expect(readFileSync(capture.payloadPath)).toEqual(bytes);
        await expect(
            captureWikiFile({
                vaultRoot: vault,
                bytes: chunksOf(Buffer.concat([Buffer.from('a'.repeat(64)), Buffer.from([0xff])])),
                displayName: 'invalid.txt',
            }),
        ).rejects.toThrow('invalid_utf8');
    });

    test('normalization validation refuses malformed metadata and null locators without throwing', async () => {
        const cap = await captureWikiFile({
            vaultRoot: makeVault(),
            bytes: chunksOf(Buffer.from('hello')),
            displayName: 'note.txt',
        });
        const valid = {
            version: 1,
            inputId: cap.inputId,
            captureId: cap.captureId,
            originalSha256: cap.manifest.sha256,
            mediaKind: 'text',
            normalizer: { name: 'utf8', version: '1', parametersHash: 'p' },
            text: 'hello',
            segments: [{ text: 'hello', locator: { type: 'line', startLine: 1, endLine: 1 } }],
            warnings: [],
        };
        for (const patch of [
            { normalizer: null },
            { segments: [null] },
            { segments: [{ text: 'hello', locator: null }] },
            { warnings: [42] },
        ]) {
            expect(validateFileNormalization({ ...valid, ...patch }, cap.manifest).ok).toBe(false);
        }
    });

    test('persists original.bin and manifest.json before appending received, and deduplicates by sha256', async () => {
        const vault = makeVault();
        const bytes = Buffer.from('# Bilingual Note\n\n中文内容。\n', 'utf8');
        const expectedSha = createHash('sha256').update(bytes).digest('hex');

        const first = await captureWikiFile({
            vaultRoot: vault,
            bytes: chunksOf(bytes, 8),
            displayName: 'note.md',
            declared: { kind: 'text', byteLength: bytes.length, sha256: expectedSha },
        });
        expect(first.status).toBe('received');
        expect(first.duplicateOrigin).toBe(false);

        const capDir = join(vault, '.kk', 'wiki', 'inputs', first.inputId, first.captureId);
        expect(existsSync(join(capDir, 'original.bin'))).toBe(true);
        expect(existsSync(join(capDir, 'manifest.json'))).toBe(true);
        expect(readFileSync(join(capDir, 'original.bin'))).toEqual(bytes);

        const manifest = JSON.parse(readFileSync(join(capDir, 'manifest.json'), 'utf8')) as FileCaptureManifest;
        expect(manifest.sha256).toBe(expectedSha);
        expect(manifest.byteLength).toBe(bytes.length);
        expect(manifest.mediaKind).toBe('text');
        expect(manifest.format).toBe('md');

        // Duplicate bytes share inputId and record a new captureId without overwriting first
        const second = await captureWikiFile({
            vaultRoot: vault,
            bytes: chunksOf(bytes, 8),
            displayName: 'note-copy.md',
        });
        expect(second.inputId).toBe(first.inputId);
        expect(second.captureId).not.toBe(first.captureId);
        expect(second.duplicateOrigin).toBe(true);
        expect(readFileSync(join(capDir, 'original.bin'))).toEqual(bytes);

        const events = await readWikiEvents(vault, createNodeFileSystem());
        const reduced = reduceWikiInputs(events.events);
        const rec = reduced.get(first.inputId);
        expect(rec?.originType).toBe('file');
        expect(rec?.captureIds).toEqual([first.captureId, second.captureId]);
    });

    test('rejects stream exceeding 25 MiB even with lying declared byteLength and leaves no received event', async () => {
        const vault = makeVault();
        const chunk = new Uint8Array(1024 * 1024).fill(0x41); // 1 MiB ASCII 'A'
        async function* oversized(): AsyncIterable<Uint8Array> {
            for (let i = 0; i < 26; i += 1) {
                yield chunk;
            }
        }
        await expect(
            captureWikiFile({
                vaultRoot: vault,
                bytes: oversized(),
                displayName: 'huge.txt',
                declared: { kind: 'text', byteLength: 100 },
            }),
        ).rejects.toThrow();

        const events = await readWikiEvents(vault, createNodeFileSystem());
        expect(events.events.length).toBe(0);
        expect(WIKI_FILE_MAX_BYTES).toBe(25 * 1024 * 1024);
    });

    test('rejects declared sha256 mismatch, invalid UTF-8, and mismatched declared kind', async () => {
        const vault = makeVault();
        await expect(
            captureWikiFile({
                vaultRoot: vault,
                bytes: chunksOf(Buffer.from('hello', 'utf8')),
                displayName: 'hello.txt',
                declared: { sha256: '0'.repeat(64) },
            }),
        ).rejects.toThrow();

        await expect(
            captureWikiFile({
                vaultRoot: vault,
                bytes: chunksOf(new Uint8Array([0xff, 0xfe, 0x80])),
                displayName: 'bad.txt',
            }),
        ).rejects.toThrow();

        await expect(
            captureWikiFile({
                vaultRoot: vault,
                bytes: chunksOf(PNG_SIG),
                displayName: 'img.png',
                declared: { kind: 'pdf' },
            }),
        ).rejects.toThrow();

        const events = await readWikiEvents(vault, createNodeFileSystem());
        expect(events.events.length).toBe(0);
    });

    test('planGc never lists .kk/wiki/inputs/** or raw/file/**', async () => {
        const vault = makeVault();
        const bytes = Buffer.from('# Keep me\n', 'utf8');
        const cap = await captureWikiFile({
            vaultRoot: vault,
            bytes: chunksOf(bytes),
            displayName: 'keep.md',
        });
        const manifest = cap.manifest;
        const norm: FileNormalization = {
            version: 1,
            inputId: cap.inputId,
            captureId: cap.captureId,
            originalSha256: manifest.sha256,
            mediaKind: 'text',
            normalizer: { name: 'utf8', version: '1.0.0', parametersHash: 'p0' },
            text: '# Keep me',
            segments: [{ text: '# Keep me', locator: { type: 'line', startLine: 1, endLine: 1 } }],
            warnings: [],
        };
        await writeFileNormalization(vault, norm);

        const index = await buildVaultIndex(join(vault, 'content'));
        const gc = await planGc(index, {
            rawDir: join(vault, 'raw'),
            vaultRoot: vault,
            fileSystem: createNodeFileSystem(),
        });
        expect(gc.delete.some((p) => p.includes('.kk/wiki/inputs') || p.includes('raw/file'))).toBe(false);
    });
});

describe('FileNormalization validation & evidence (task 0482)', () => {
    const manifest: FileCaptureManifest = {
        version: 1,
        inputId: 'in_0123456789abcdef',
        captureId: 'cap_0123456789ab',
        mediaKind: 'pdf',
        format: 'pdf',
        displayName: 'doc.pdf',
        byteLength: 100,
        sha256: 'a'.repeat(64),
        capturedAt: '2026-12-01T00:00:00.000Z',
    };

    test('validates locator bounds and formats locatorString', () => {
        expect(locatorString({ type: 'page', page: 3 })).toBe('page=3');
        expect(
            locatorString({
                type: 'box',
                page: 3,
                x: 10,
                y: 20,
                width: 100,
                height: 40,
                imageWidth: 2048,
                imageHeight: 1536,
            }),
        ).toBe('box=3:10,20,100,40@2048x1536');
        expect(locatorString({ type: 'time', startSec: 1.25, endSec: 2.8 })).toBe('time=1.250-2.800');
        expect(locatorString({ type: 'line', startLine: 4, endLine: 9 })).toBe('line=4-9');

        const badPage = validateFileNormalization(
            {
                version: 1,
                inputId: manifest.inputId,
                captureId: manifest.captureId,
                originalSha256: manifest.sha256,
                mediaKind: 'pdf',
                normalizer: { name: 'pdftotext', version: '1', parametersHash: 'p' },
                text: 'hello',
                segments: [{ text: 'hello', locator: { type: 'page', page: 5 } }],
                warnings: [],
            },
            manifest,
            { pages: 3 },
        );
        expect(badPage.ok).toBe(false);

        const badTime = validateFileNormalization(
            {
                version: 1,
                inputId: manifest.inputId,
                captureId: manifest.captureId,
                originalSha256: manifest.sha256,
                mediaKind: 'audio',
                normalizer: { name: 'caption', version: '1', parametersHash: 'p' },
                text: 'hello',
                segments: [
                    { text: 'b', locator: { type: 'time', startSec: 5, endSec: 6 } },
                    { text: 'a', locator: { type: 'time', startSec: 2, endSec: 4 } },
                ],
                warnings: [],
            },
            { ...manifest, mediaKind: 'audio', format: 'wav' },
            { durationSec: 10 },
        );
        expect(badTime.ok).toBe(false);

        const badLine = validateFileNormalization(
            {
                version: 1,
                inputId: manifest.inputId,
                captureId: manifest.captureId,
                originalSha256: manifest.sha256,
                mediaKind: 'text',
                normalizer: { name: 'utf8', version: '1', parametersHash: 'p' },
                text: 'hello',
                segments: [{ text: 'hello', locator: { type: 'line', startLine: 5, endLine: 2 } }],
                warnings: [],
            },
            { ...manifest, mediaKind: 'text', format: 'txt' },
        );
        expect(badLine.ok).toBe(false);

        const badBox = validateFileNormalization(
            {
                version: 1,
                inputId: manifest.inputId,
                captureId: manifest.captureId,
                originalSha256: manifest.sha256,
                mediaKind: 'image',
                normalizer: { name: 'ocr', version: '1', parametersHash: 'p' },
                text: 'hello',
                segments: [
                    {
                        text: 'hello',
                        locator: {
                            type: 'box',
                            page: 1,
                            x: 90,
                            y: 10,
                            width: 50,
                            height: 20,
                            imageWidth: 100,
                            imageHeight: 100,
                        },
                    },
                ],
                warnings: [],
            },
            { ...manifest, mediaKind: 'image', format: 'png' },
            { pages: 1 },
        );
        expect(badBox.ok).toBe(false);

        const emptyText = validateFileNormalization(
            {
                version: 1,
                inputId: manifest.inputId,
                captureId: manifest.captureId,
                originalSha256: manifest.sha256,
                mediaKind: 'pdf',
                normalizer: { name: 'pdftotext', version: '1', parametersHash: 'p' },
                text: '   ',
                segments: [{ text: 'a', locator: { type: 'page', page: 1 } }],
                warnings: [],
            },
            manifest,
            { pages: 1 },
        );
        expect(emptyText.ok).toBe(false);
    });

    test('writeFileNormalization is idempotent for identical output and writes immutable md+json', async () => {
        const vault = makeVault();
        const bytes = Buffer.from('Line 1\nLine 2\n', 'utf8');
        const cap = await captureWikiFile({ vaultRoot: vault, bytes: chunksOf(bytes), displayName: 'lines.txt' });
        const norm: FileNormalization = {
            version: 1,
            inputId: cap.inputId,
            captureId: cap.captureId,
            originalSha256: cap.manifest.sha256,
            mediaKind: 'text',
            normalizer: { name: 'utf8', version: '1.0.0', parametersHash: 'p0' },
            text: 'Line 1\nLine 2',
            segments: [{ text: 'Line 1\nLine 2', locator: { type: 'line', startLine: 1, endLine: 2 } }],
            warnings: [],
        };
        const r1 = await writeFileNormalization(vault, norm);
        const r2 = await writeFileNormalization(vault, norm);
        expect(r1).toEqual(r2);
        expect(existsSync(r1.mdPath)).toBe(true);
        expect(existsSync(r1.jsonPath)).toBe(true);
        expect(readFileSync(r1.mdPath, 'utf8')).toContain('line=1-2');
    });
});
