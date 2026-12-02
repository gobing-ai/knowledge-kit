import { afterEach, describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    normalizeImage,
    normalizePdf,
    type ProcessRunner,
    parseTesseractTsv,
    probeDocumentCapabilities,
    probeImageDimensions,
} from '../../../plugins/kk/scripts/wiki-normalize-document';
import { runWikiNormalizeStage } from '../../../plugins/kk/scripts/wiki-normalize-stages';
import { runCapture } from '../src/wiki/inputs';

const tempDirs: string[] = [];

function setupWorkspace(): { cwd: string; vault: string } {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-wiki-doc-norm-')));
    tempDirs.push(dir);
    const vault = join(dir, 'vault');
    mkdirSync(join(vault, 'content'), { recursive: true });
    writeFileSync(join(dir, 'kk.config.json'), JSON.stringify({ wiki: { root: vault } }));
    return { cwd: dir, vault };
}

function makeMinimalPng(width: number, height: number): Buffer {
    const sig = Buffer.from('89504e470d0a1a0a', 'hex');
    const ihdrLen = Buffer.alloc(4);
    ihdrLen.writeUInt32BE(13, 0);
    const ihdrType = Buffer.from('IHDR', 'ascii');
    const ihdrData = Buffer.alloc(13);
    ihdrData.writeUInt32BE(width, 0);
    ihdrData.writeUInt32BE(height, 4);
    ihdrData[8] = 8;
    ihdrData[9] = 2;
    const crc = Buffer.alloc(4);
    return Buffer.concat([sig, ihdrLen, ihdrType, ihdrData, crc]);
}

function makeMinimalJpeg(width: number, height: number): Buffer {
    const soi = Buffer.from([0xff, 0xd8]);
    const sof0 = Buffer.from([
        0xff,
        0xc0,
        0x00,
        0x0b,
        0x08,
        (height >> 8) & 0xff,
        height & 0xff,
        (width >> 8) & 0xff,
        width & 0xff,
        0x01,
        0x01,
        0x11,
        0x00,
    ]);
    const eoi = Buffer.from([0xff, 0xd9]);
    return Buffer.concat([soi, sof0, eoi]);
}

afterEach(() => {
    while (tempDirs.length > 0) {
        const dir = tempDirs.pop();
        if (dir) rmSync(dir, { recursive: true, force: true });
    }
});

describe('wiki-normalize-document (task 0483)', () => {
    test('real native/mixed PDFs preserve every page; blank/corrupt PDFs retain originals and fail explicitly', async () => {
        const { cwd, vault } = setupWorkspace();
        for (const name of ['native-sample.pdf', 'mixed-sample.pdf', 'blank-sample.pdf', 'corrupt-sample.pdf']) {
            const source = join(import.meta.dir, 'fixtures/wiki-media', name);
            const captured = await runCapture({ cwd, source, type: 'file', json: true });
            expect(captured.ok).toBe(true);
            const { inputId, captureId } = captured.payload as { inputId: string; captureId: string };
            const original = join(vault, '.kk/wiki/inputs', inputId, captureId, 'original.bin');
            if (name.startsWith('blank') || name.startsWith('corrupt')) {
                await expect(runWikiNormalizeStage([vault, inputId])).rejects.toThrow(
                    name.startsWith('blank') ? 'recognition.empty' : 'media.invalid',
                );
            } else {
                await runWikiNormalizeStage([vault, inputId]);
                const events = readFileSync(join(vault, '.kk/wiki/events.jsonl'), 'utf8')
                    .trim()
                    .split('\n')
                    .map((line) => JSON.parse(line) as { inputId: string; kind: string; snapshotId?: string });
                const snapshot = events.findLast(
                    (event) => event.inputId === inputId && event.kind === 'queued',
                )?.snapshotId;
                const normalized = JSON.parse(readFileSync(join(vault, 'raw/file', `${snapshot}.json`), 'utf8')) as {
                    text: string;
                    segments: { locator: { type: string; page: number } }[];
                };
                expect(normalized.text).toContain('Native PDF source evidence');
                expect(normalized.segments[0]?.locator).toEqual({ type: 'page', page: 1 });
                if (name.startsWith('mixed')) {
                    expect(normalized.text.replace(/\s/g, '')).toContain('测试');
                    expect(
                        normalized.segments.some(
                            (segment) => segment.locator.type === 'box' && segment.locator.page === 2,
                        ),
                    ).toBe(true);
                }
            }
            expect(readFileSync(original)).toEqual(readFileSync(source));
        }
    }, 30_000);
    test('normalizes bilingual EN/ZH markdown with line locators and emits queued snapshot', async () => {
        const { cwd, vault } = setupWorkspace();
        const fixturePath = join(import.meta.dir, 'fixtures', 'wiki-media', 'bilingual.md');
        const expectedPath = join(import.meta.dir, 'fixtures', 'wiki-media', 'bilingual.md.expected.json');
        const expected = JSON.parse(readFileSync(expectedPath, 'utf8')) as {
            keywords: string[];
            segments: { startLine: number; endLine: number }[];
        };

        const cap = await runCapture({ cwd, source: fixturePath, type: 'file', json: true });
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
            segments: { text: string; locator: { type: string; startLine: number; endLine: number } }[];
        };
        const manifest = JSON.parse(
            readFileSync(join(vault, '.kk', 'wiki', 'inputs', inputId, captureId, 'manifest.json'), 'utf8'),
        ) as { sha256: string };
        expect(jsonDoc.originalSha256).toBe(manifest.sha256);
        for (const kw of expected.keywords) {
            expect(jsonDoc.text).toContain(kw);
        }
        expect(jsonDoc.segments.map((s) => ({ startLine: s.locator.startLine, endLine: s.locator.endLine }))).toEqual(
            expected.segments,
        );

        const artifactDir =
            process.env.KK_UPDATE_WIKI_EVIDENCE === '1'
                ? join(import.meta.dir, 'artifacts', 'wiki-normalize-document')
                : join(cwd, 'evidence');
        mkdirSync(artifactDir, { recursive: true });
        writeFileSync(
            join(artifactDir, 'normalization-replay.json'),
            `${JSON.stringify(
                {
                    fixture: 'bilingual.md',
                    originalSha256: manifest.sha256,
                    normalizationId: snapshotId,
                    segments: jsonDoc.segments,
                },
                null,
                2,
            )}\n`,
        );
    });

    test('probes PNG/JPEG dimensions and rejects >20 MP or corrupt headers', () => {
        const { cwd } = setupWorkspace();
        const pngOk = join(cwd, 'ok.png');
        writeFileSync(pngOk, makeMinimalPng(800, 600));
        expect(probeImageDimensions(pngOk, 'png')).toEqual({ width: 800, height: 600 });

        const jpgOk = join(cwd, 'ok.jpg');
        writeFileSync(jpgOk, makeMinimalJpeg(1024, 768));
        expect(probeImageDimensions(jpgOk, 'jpeg')).toEqual({ width: 1024, height: 768 });

        const pngHuge = join(cwd, 'huge.png');
        writeFileSync(pngHuge, makeMinimalPng(5000, 5000));
        expect(() => probeImageDimensions(pngHuge, 'png')).toThrow(/budget\.exceeded/);

        const badJpg = join(cwd, 'bad.jpg');
        writeFileSync(badJpg, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
        expect(() => probeImageDimensions(badJpg, 'jpeg')).toThrow(/media\.invalid/);
    });

    test('reports capability.unavailable when tesseract or required langs are missing', async () => {
        await expect(probeDocumentCapabilities(undefined, '/nonexistent-bin-dir')).rejects.toThrow(
            /capability\.unavailable/,
        );

        const fakeBin = mkdtempSync(join(tmpdir(), 'kk-fake-bin-'));
        tempDirs.push(fakeBin);
        for (const tool of ['pdfinfo', 'pdftotext', 'pdftoppm', 'tesseract']) {
            const p = join(fakeBin, tool);
            writeFileSync(p, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
        }
        const runnerMissingLang: ProcessRunner = async (_cmd, args) => {
            if (args[0] === '--list-langs') {
                return { exitCode: 0, stdout: 'List of available languages (1):\neng\n', stderr: '', timedOut: false };
            }
            return { exitCode: 0, stdout: '', stderr: '', timedOut: false };
        };
        await expect(probeDocumentCapabilities(runnerMissingLang, fakeBin)).rejects.toThrow(
            /capability\.unavailable: tesseract lang chi_sim/,
        );
    });

    test('parses tesseract TSV into box locators and rejects encrypted/over-budget PDFs', async () => {
        const tsv = [
            'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext',
            '5\t1\t1\t1\t1\t1\t10\t20\t40\t15\t95\tHello',
            '5\t1\t1\t1\t1\t2\t55\t20\t45\t15\t90\t世界',
            '5\t1\t1\t1\t1\t3\t0\t0\t10\t10\t-1\t',
        ].join('\n');
        const segs = parseTesseractTsv(tsv, 1, 200, 100);
        expect(segs).toHaveLength(1);
        expect(segs[0]?.text).toBe('Hello 世界');
        expect(segs[0]?.locator).toEqual({
            type: 'box',
            page: 1,
            x: 10,
            y: 20,
            width: 90,
            height: 15,
            imageWidth: 200,
            imageHeight: 100,
        });

        const { cwd } = setupWorkspace();
        const pdfPath = join(cwd, 'dummy.pdf');
        writeFileSync(pdfPath, '%PDF-1.4\n');
        const sha = createHash('sha256').update('%PDF-1.4\n').digest('hex');
        const manifest = {
            version: 1 as const,
            inputId: 'in_0000000000000000',
            captureId: 'cap_000000000000',
            mediaKind: 'pdf' as const,
            format: 'pdf',
            displayName: 'dummy.pdf',
            byteLength: 9,
            sha256: sha,
            capturedAt: new Date().toISOString(),
        };

        const fakeBin = mkdtempSync(join(tmpdir(), 'kk-fake-pdf-bin-'));
        tempDirs.push(fakeBin);
        for (const tool of ['pdfinfo', 'pdftotext', 'pdftoppm', 'tesseract']) {
            writeFileSync(join(fakeBin, tool), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
        }

        const encryptedRunner: ProcessRunner = async (cmd, args) => {
            if (args[0] === '--list-langs') {
                return { exitCode: 0, stdout: 'eng\nchi_sim\n', stderr: '', timedOut: false };
            }
            if (cmd.endsWith('pdfinfo')) {
                return { exitCode: 0, stdout: 'Pages: 2\nEncrypted: yes\n', stderr: '', timedOut: false };
            }
            return { exitCode: 0, stdout: '1.0', stderr: '', timedOut: false };
        };
        await expect(
            normalizePdf({ manifest, originalPath: pdfPath }, { runner: encryptedRunner, pathEnv: fakeBin }),
        ).rejects.toThrow(/media\.invalid: encrypted/);

        const overPagesRunner: ProcessRunner = async (cmd, args) => {
            if (args[0] === '--list-langs') {
                return { exitCode: 0, stdout: 'eng\nchi_sim\n', stderr: '', timedOut: false };
            }
            if (cmd.endsWith('pdfinfo')) {
                return { exitCode: 0, stdout: 'Pages: 26\nEncrypted: no\n', stderr: '', timedOut: false };
            }
            return { exitCode: 0, stdout: '1.0', stderr: '', timedOut: false };
        };
        await expect(
            normalizePdf({ manifest, originalPath: pdfPath }, { runner: overPagesRunner, pathEnv: fakeBin }),
        ).rejects.toThrow(/budget\.exceeded/);
    });

    test('real OCR acceptance on bilingual PNG, JPEG, and scanned PDF with tesseract eng+chi_sim', async () => {
        const pngPath = join(import.meta.dir, 'fixtures', 'wiki-media', 'ocr-bilingual.png');
        const pngBytes = readFileSync(pngPath);
        const pngManifest = {
            version: 1 as const,
            inputId: 'in_0000000000000001',
            captureId: 'cap_000000000001',
            mediaKind: 'image' as const,
            format: 'png',
            displayName: 'ocr-bilingual.png',
            byteLength: pngBytes.length,
            sha256: createHash('sha256').update(pngBytes).digest('hex'),
            capturedAt: new Date().toISOString(),
        };
        const pngRes = await normalizeImage({ manifest: pngManifest, originalPath: pngPath });
        expect(pngRes.segments.length).toBeGreaterThan(0);
        expect(pngRes.text).toContain('Knowledge');
        expect(pngRes.text).toContain('OCR');
        expect(pngRes.text.replace(/\s/g, '')).toContain('测试');
        expect(pngRes.segments[0]?.locator.type).toBe('box');

        const jpgPath = join(import.meta.dir, 'fixtures', 'wiki-media', 'ocr-bilingual.jpg');
        const jpgBytes = readFileSync(jpgPath);
        const jpgManifest = {
            ...pngManifest,
            captureId: 'cap_000000000002',
            format: 'jpeg',
            displayName: 'ocr-bilingual.jpg',
            byteLength: jpgBytes.length,
            sha256: createHash('sha256').update(jpgBytes).digest('hex'),
        };
        const jpgRes = await normalizeImage({ manifest: jpgManifest, originalPath: jpgPath });
        expect(jpgRes.segments.length).toBeGreaterThan(0);
        expect(jpgRes.text).toContain('Knowledge');
        expect(jpgRes.text.replace(/\s/g, '')).toContain('测试');

        const pdfPath = join(import.meta.dir, 'fixtures', 'wiki-media', 'scanned-sample.pdf');
        const pdfBytes = readFileSync(pdfPath);
        const pdfManifest = {
            version: 1 as const,
            inputId: 'in_0000000000000003',
            captureId: 'cap_000000000003',
            mediaKind: 'pdf' as const,
            format: 'pdf',
            displayName: 'scanned-sample.pdf',
            byteLength: pdfBytes.length,
            sha256: createHash('sha256').update(pdfBytes).digest('hex'),
            capturedAt: new Date().toISOString(),
        };
        const pdfRes = await normalizePdf({ manifest: pdfManifest, originalPath: pdfPath });
        expect(pdfRes.warnings).toContain('ocr-only-empty-pages');
        expect(pdfRes.segments.length).toBeGreaterThan(0);
        expect(pdfRes.text).toContain('Knowledge');
        expect(pdfRes.text.replace(/\s/g, '')).toContain('测试');
        expect(pdfRes.segments[0]?.locator.type).toBe('box');
        const expected = JSON.parse(
            readFileSync(join(import.meta.dir, 'fixtures/wiki-media/ocr.expected.json'), 'utf8'),
        ) as {
            keywords: string[];
            imagePage: number;
            scannedPdfPage: number;
            normalizedBoxBand: { left: number; top: number; right: number; bottom: number };
        };
        for (const result of [pngRes, jpgRes, pdfRes]) {
            for (const keyword of expected.keywords)
                expect(result.text.replace(/\s/g, '')).toContain(keyword.replace(/\s/g, ''));
            for (const segment of result.segments) {
                if (segment.locator.type !== 'box') throw new Error('OCR must retain a box locator');
                expect(segment.locator.page).toBe(
                    result.mediaKind === 'pdf' ? expected.scannedPdfPage : expected.imagePage,
                );
                if (result.mediaKind === 'image') {
                    const box = segment.locator;
                    const band = expected.normalizedBoxBand;
                    expect(box.x / box.imageWidth).toBeGreaterThanOrEqual(band.left);
                    expect(box.y / box.imageHeight).toBeGreaterThanOrEqual(band.top);
                    expect((box.x + box.width) / box.imageWidth).toBeLessThanOrEqual(band.right);
                    expect((box.y + box.height) / box.imageHeight).toBeLessThanOrEqual(band.bottom);
                }
            }
        }
        const { cwd } = setupWorkspace();
        const artifactDir =
            process.env.KK_UPDATE_WIKI_EVIDENCE === '1'
                ? join(import.meta.dir, 'artifacts/wiki-normalize-document')
                : join(cwd, 'evidence');
        mkdirSync(artifactDir, { recursive: true });
        writeFileSync(
            join(artifactDir, 'document-media.json'),
            `${JSON.stringify(
                {
                    fixtures: [pngRes, jpgRes, pdfRes].map((result) => ({
                        originalSha256: result.originalSha256,
                        mediaKind: result.mediaKind,
                        normalizer: result.normalizer,
                        matchedKeywords: expected.keywords,
                        segments: result.segments,
                    })),
                },
                null,
                2,
            )}\n`,
        );
    });
});
