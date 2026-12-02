import { createHash, randomUUID } from 'node:crypto';
import { constants as fsConstants } from 'node:fs';
import { lstat, mkdir, open, readFile, rename, rm, unlink } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { createNodeFileSystem, type FileSystem } from '@gobing-ai/ts-runtime';
import { appendWikiEvent, type CaptureInputResult, readWikiEvents, reduceWikiInputs } from './journal';
import { applyManagedWrites, vaultMetaDir } from './recovery';

/** Media class detected from a captured file's magic bytes; selects the normalizer. */
export type WikiMediaKind = 'text' | 'pdf' | 'image' | 'audio';
/** Concrete container format accepted for file capture. */
export type WikiMediaFormat = 'txt' | 'md' | 'pdf' | 'png' | 'jpeg' | 'wav' | 'mp3';

/** Upper bound on any captured file, enforced while streaming. */
export const WIKI_FILE_MAX_BYTES = 25 * 1024 * 1024;
/** Tighter bound for text/Markdown captures, which are normalized in memory. */
export const WIKI_TEXT_MAX_BYTES = 2 * 1024 * 1024;

/** Immutable `manifest.json` stored beside a capture's `original.bin`. */
export interface FileCaptureManifest {
    version: 1;
    inputId: string;
    captureId: string;
    mediaKind: WikiMediaKind;
    format: WikiMediaFormat;
    displayName: string;
    byteLength: number;
    sha256: string;
    capturedAt: string;
}

/** Position of a normalized segment inside the original: line range, page, image box or time span. */
export type SourceLocator =
    | { type: 'line'; startLine: number; endLine: number }
    | { type: 'page'; page: number }
    | {
          type: 'box';
          page: number;
          x: number;
          y: number;
          width: number;
          height: number;
          imageWidth: number;
          imageHeight: number;
      }
    | { type: 'time'; startSec: number; endSec: number };

/** One normalized text span tied back to the original by its locator. */
export interface FileNormalizationSegment {
    text: string;
    locator: SourceLocator;
    confidence?: number;
}

/** Normalizer output for one capture, bound to the original's sha256 and normalizer identity. */
export interface FileNormalization {
    version: 1;
    inputId: string;
    captureId: string;
    originalSha256: string;
    mediaKind: WikiMediaKind;
    normalizer: { name: string; version: string; parametersHash: string };
    text: string;
    segments: FileNormalizationSegment[];
    warnings: string[];
}

function isPng(head: Uint8Array): boolean {
    return (
        head.length >= 8 &&
        head[0] === 0x89 &&
        head[1] === 0x50 &&
        head[2] === 0x4e &&
        head[3] === 0x47 &&
        head[4] === 0x0d &&
        head[5] === 0x0a &&
        head[6] === 0x1a &&
        head[7] === 0x0a
    );
}

function isJpeg(head: Uint8Array): boolean {
    return head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
}

function isPdf(head: Uint8Array): boolean {
    return (
        head.length >= 5 &&
        head[0] === 0x25 &&
        head[1] === 0x50 &&
        head[2] === 0x44 &&
        head[3] === 0x46 &&
        head[4] === 0x2d
    );
}

function isWav(head: Uint8Array): boolean {
    return (
        head.length >= 12 &&
        head[0] === 0x52 &&
        head[1] === 0x49 &&
        head[2] === 0x46 &&
        head[3] === 0x46 &&
        head[8] === 0x57 &&
        head[9] === 0x41 &&
        head[10] === 0x56 &&
        head[11] === 0x45
    );
}

function isMp3(head: Uint8Array): boolean {
    if (head.length >= 3 && head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) return true;
    return head.length >= 2 && head[0] === 0xff && ((head[1] ?? 0) & 0xe0) === 0xe0;
}

function isStrictUtf8(bytes: Uint8Array, stream = false): boolean {
    try {
        new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream });
        return true;
    } catch {
        return false;
    }
}

/**
 * Independently detect media kind and format from magic bytes + file extension.
 * Returns `undefined` when signature, extension, or UTF-8 validity do not match.
 */
export function detectMediaKind(
    head: Uint8Array,
    name: string,
): { kind: WikiMediaKind; format: WikiMediaFormat } | undefined {
    const ext = extname(name).toLowerCase();
    if (ext === '.pdf') return isPdf(head) ? { kind: 'pdf', format: 'pdf' } : undefined;
    if (ext === '.png') return isPng(head) ? { kind: 'image', format: 'png' } : undefined;
    if (ext === '.jpg' || ext === '.jpeg') return isJpeg(head) ? { kind: 'image', format: 'jpeg' } : undefined;
    if (ext === '.wav') return isWav(head) ? { kind: 'audio', format: 'wav' } : undefined;
    if (ext === '.mp3') return isMp3(head) ? { kind: 'audio', format: 'mp3' } : undefined;
    if (ext === '.md' || ext === '.markdown') {
        // The signature prefix can end inside a code point; capture validates the complete text separately.
        return isStrictUtf8(head, true) ? { kind: 'text', format: 'md' } : undefined;
    }
    if (ext === '.txt') {
        return isStrictUtf8(head, true) ? { kind: 'text', format: 'txt' } : undefined;
    }
    return undefined;
}

function sanitizeDisplayName(raw: string): string {
    if (raw.includes('/') || raw.includes('\\') || raw.includes('\0')) {
        throw new Error('wiki.capture.invalid_name: displayName cannot contain path separators or NUL');
    }
    for (let i = 0; i < raw.length; i += 1) {
        const code = raw.charCodeAt(i);
        if (code < 0x20 || code === 0x7f) {
            throw new Error('wiki.capture.invalid_name: displayName cannot contain control characters');
        }
    }
    const trimmed = raw.trim();
    if (trimmed === '' || Buffer.byteLength(trimmed, 'utf8') > 255) {
        throw new Error('wiki.capture.invalid_name: displayName must be 1..255 UTF-8 bytes');
    }
    return trimmed;
}

async function fsyncDir(dirPath: string): Promise<void> {
    try {
        const handle = await open(dirPath, 'r');
        try {
            await handle.sync();
        } finally {
            await handle.close();
        }
    } catch {
        // Directory fsync is best-effort on platforms/filesystems that forbid O_RDONLY dir sync.
    }
}

/**
 * Durably persist an immutable `original.bin` + `manifest.json` (both fsynced) before appending `received`.
 */
export async function captureWikiFile(options: {
    vaultRoot: string;
    bytes: AsyncIterable<Uint8Array>;
    displayName: string;
    declared?: { kind?: WikiMediaKind; byteLength?: number; sha256?: string };
    fileSystem?: FileSystem;
}): Promise<CaptureInputResult & { manifest: FileCaptureManifest }> {
    const displayName = sanitizeDisplayName(options.displayName);
    const fs = options.fileSystem ?? createNodeFileSystem();
    const captureId = `cap_${randomUUID().slice(0, 12)}`;
    const attemptId = `att_${randomUUID().slice(0, 12)}`;
    const inputsRoot = join(vaultMetaDir(options.vaultRoot), 'inputs');
    await mkdir(inputsRoot, { recursive: true });

    const stagingDir = join(inputsRoot, `.staging-${captureId}`);
    await mkdir(stagingDir, { recursive: true });
    const stagingBinPath = join(stagingDir, 'original.bin');
    const stagingManifestPath = join(stagingDir, 'manifest.json');

    let byteLength = 0;
    const hash = createHash('sha256');
    const headChunks: Uint8Array[] = [];
    let headLen = 0;
    const textChunks: Uint8Array[] = [];

    try {
        const binHandle = await open(stagingBinPath, 'wx');
        try {
            for await (const chunk of options.bytes) {
                if (chunk.byteLength === 0) continue;
                byteLength += chunk.byteLength;
                if (byteLength > WIKI_FILE_MAX_BYTES) {
                    throw new Error(`wiki.capture.oversize: file exceeds ${WIKI_FILE_MAX_BYTES} bytes`);
                }
                hash.update(chunk);
                if (headLen < 64) {
                    const take = chunk.subarray(0, Math.min(chunk.byteLength, 64 - headLen));
                    headChunks.push(Buffer.from(take));
                    headLen += take.byteLength;
                }
                const ext = extname(displayName).toLowerCase();
                if (ext === '.txt' || ext === '.md' || ext === '.markdown') {
                    textChunks.push(Buffer.from(chunk));
                }
                await binHandle.write(chunk);
            }
            await binHandle.sync();
        } finally {
            await binHandle.close();
        }

        if (byteLength === 0) {
            throw new Error('wiki.capture.empty: cannot capture an empty file');
        }
        if (options.declared?.byteLength !== undefined && options.declared.byteLength !== byteLength) {
            throw new Error(
                `wiki.capture.size_mismatch: declared ${options.declared.byteLength} bytes, read ${byteLength} bytes`,
            );
        }

        const sha256 = hash.digest('hex');
        if (options.declared?.sha256 !== undefined && options.declared.sha256.toLowerCase() !== sha256) {
            throw new Error('wiki.capture.hash_mismatch: declared sha256 does not match read bytes');
        }

        const head = Buffer.concat(headChunks);
        const detected = detectMediaKind(head, displayName);
        if (detected === undefined) {
            throw new Error(`wiki.capture.unsupported: signature or format invalid for '${displayName}'`);
        }
        if (detected.kind === 'text' && !isStrictUtf8(Buffer.concat(textChunks))) {
            throw new Error('wiki.capture.invalid_utf8: text file is not valid UTF-8');
        }
        if (options.declared?.kind !== undefined && options.declared.kind !== detected.kind) {
            throw new Error(
                `wiki.capture.kind_mismatch: declared '${options.declared.kind}' but detected '${detected.kind}'`,
            );
        }

        const inputId = `in_${createHash('sha256').update(`file:${sha256}`).digest('hex').slice(0, 16)}`;
        const manifest: FileCaptureManifest = {
            version: 1,
            inputId,
            captureId,
            mediaKind: detected.kind,
            format: detected.format,
            displayName,
            byteLength,
            sha256,
            capturedAt: new Date().toISOString(),
        };

        const manHandle = await open(stagingManifestPath, 'wx');
        try {
            await manHandle.write(`${JSON.stringify(manifest, null, 2)}\n`);
            await manHandle.sync();
        } finally {
            await manHandle.close();
        }
        await fsyncDir(stagingDir);

        const existing = reduceWikiInputs((await readWikiEvents(options.vaultRoot, fs)).events);
        const duplicateOrigin = existing.has(inputId);

        const inputDir = join(inputsRoot, inputId);
        await mkdir(inputDir, { recursive: true });
        const finalCapDir = join(inputDir, captureId);
        await rename(stagingDir, finalCapDir);
        await fsyncDir(inputDir);

        const payloadPath = join(finalCapDir, 'original.bin');
        await appendWikiEvent({
            vaultRoot: options.vaultRoot,
            owner: 'kk:capture',
            fileSystem: fs,
            event: {
                inputId,
                attemptId,
                kind: 'received',
                data: {
                    captureId,
                    originType: 'file',
                    originSummary: `file:${sha256.slice(0, 12)} ${displayName} (${byteLength} B)`,
                    payloadDigest: sha256,
                    mediaKind: detected.kind,
                },
            },
        });

        return { inputId, captureId, attemptId, status: 'received', payloadPath, duplicateOrigin, manifest };
    } catch (error) {
        await rm(stagingDir, { recursive: true, force: true });
        throw error;
    }
}

/**
 * Capture a local regular file without following symlinks: lstat refuses links/non-files, the
 * O_NOFOLLOW open closes the lstat→open swap race, and a post-read stat rejects a file mutated
 * mid-read so the stored bytes match the declared size.
 */
export async function captureWikiLocalFile(options: {
    vaultRoot: string;
    filePath: string;
    displayPath: string;
    fileSystem?: FileSystem;
}): Promise<Awaited<ReturnType<typeof captureWikiFile>>> {
    const { filePath, displayPath } = options;
    const pre = await lstat(filePath);
    if (pre.isSymbolicLink() || !pre.isFile()) {
        throw new Error(`wiki.capture.invalid_file: '${displayPath}' must be a regular non-symlink file`);
    }
    const handle = await open(filePath, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
    try {
        async function* readChunks(): AsyncIterable<Uint8Array> {
            const buf = Buffer.allocUnsafe(64 * 1024);
            while (true) {
                const { bytesRead } = await handle.read(buf, 0, buf.length, null);
                if (bytesRead === 0) break;
                yield buf.subarray(0, bytesRead);
            }
            const post = await handle.stat();
            if (post.size !== pre.size || Math.trunc(post.mtimeMs) !== Math.trunc(pre.mtimeMs)) {
                throw new Error(`wiki.capture.mutated: '${displayPath}' changed during read`);
            }
        }
        return await captureWikiFile({
            vaultRoot: options.vaultRoot,
            bytes: readChunks(),
            displayName: basename(filePath),
            declared: { byteLength: pre.size },
            fileSystem: options.fileSystem ?? createNodeFileSystem(),
        });
    } finally {
        await handle.close();
    }
}

/** Render a locator as the compact `type=…` string used in source citations. */
export function locatorString(l: SourceLocator): string {
    switch (l.type) {
        case 'line':
            return `line=${l.startLine}-${l.endLine}`;
        case 'page':
            return `page=${l.page}`;
        case 'box':
            return `box=${l.page}:${l.x},${l.y},${l.width},${l.height}@${l.imageWidth}x${l.imageHeight}`;
        case 'time':
            return `time=${l.startSec.toFixed(3)}-${l.endSec.toFixed(3)}`;
    }
}

function isFiniteInt(v: unknown): v is number {
    return typeof v === 'number' && Number.isFinite(v) && Number.isInteger(v);
}

function isFiniteNum(v: unknown): v is number {
    return typeof v === 'number' && Number.isFinite(v);
}

/**
 * Validate a `FileNormalization` payload against its `FileCaptureManifest` and media bounds.
 */
export function validateFileNormalization(
    raw: unknown,
    manifest: FileCaptureManifest,
    bounds?: { pages?: number; durationSec?: number },
): { ok: true; value: FileNormalization } | { ok: false; error: string } {
    if (typeof raw !== 'object' || raw === null) return { ok: false, error: 'normalization must be an object' };
    const n = raw as Partial<FileNormalization>;
    if (n.version !== 1) return { ok: false, error: 'unsupported normalization version' };
    if (n.inputId !== manifest.inputId || n.captureId !== manifest.captureId) {
        return { ok: false, error: 'inputId/captureId mismatch with manifest' };
    }
    if (n.originalSha256 !== manifest.sha256) {
        return { ok: false, error: 'originalSha256 does not match manifest.sha256' };
    }
    if (n.mediaKind !== manifest.mediaKind) {
        return { ok: false, error: 'mediaKind mismatch with manifest' };
    }
    if (typeof n.text !== 'string' || n.text.trim() === '') {
        return { ok: false, error: 'normalized text must be non-empty' };
    }
    if (Buffer.byteLength(n.text, 'utf8') > WIKI_TEXT_MAX_BYTES) {
        return { ok: false, error: `normalized text exceeds ${WIKI_TEXT_MAX_BYTES} bytes` };
    }
    if (!Array.isArray(n.segments) || n.segments.length === 0) {
        return { ok: false, error: 'segments must be a non-empty array' };
    }
    if (
        !n.normalizer ||
        !['name', 'version', 'parametersHash'].every(
            (key) =>
                typeof n.normalizer?.[key as keyof FileNormalization['normalizer']] === 'string' &&
                n.normalizer[key as keyof FileNormalization['normalizer']].trim() !== '',
        )
    )
        return { ok: false, error: 'normalizer identity must contain non-empty strings' };
    if (!Array.isArray(n.warnings) || !n.warnings.every((warning) => typeof warning === 'string')) {
        return { ok: false, error: 'warnings must be strings' };
    }

    let lastTimeStart = -1;
    for (const seg of n.segments) {
        if (typeof seg?.text !== 'string' || typeof seg.locator !== 'object' || seg.locator === null) {
            return { ok: false, error: 'segment missing text or locator' };
        }
        const loc = seg.locator;
        if (loc.type === 'line') {
            if (
                !isFiniteInt(loc.startLine) ||
                !isFiniteInt(loc.endLine) ||
                loc.startLine < 1 ||
                loc.endLine < loc.startLine
            ) {
                return { ok: false, error: 'invalid line locator bounds' };
            }
        } else if (loc.type === 'page') {
            if (!isFiniteInt(loc.page) || loc.page < 1 || (bounds?.pages !== undefined && loc.page > bounds.pages)) {
                return { ok: false, error: 'invalid page locator bounds' };
            }
        } else if (loc.type === 'box') {
            if (
                !isFiniteInt(loc.page) ||
                loc.page < 1 ||
                (bounds?.pages !== undefined && loc.page > bounds.pages) ||
                !isFiniteNum(loc.x) ||
                !isFiniteNum(loc.y) ||
                !isFiniteNum(loc.width) ||
                !isFiniteNum(loc.height) ||
                !isFiniteNum(loc.imageWidth) ||
                !isFiniteNum(loc.imageHeight) ||
                loc.imageWidth <= 0 ||
                loc.imageHeight <= 0 ||
                loc.x < 0 ||
                loc.y < 0 ||
                loc.width <= 0 ||
                loc.height <= 0 ||
                loc.x + loc.width > loc.imageWidth ||
                loc.y + loc.height > loc.imageHeight
            ) {
                return { ok: false, error: 'invalid box locator bounds' };
            }
        } else if (loc.type === 'time') {
            if (
                !isFiniteNum(loc.startSec) ||
                !isFiniteNum(loc.endSec) ||
                loc.startSec < 0 ||
                loc.endSec < loc.startSec ||
                (bounds?.durationSec !== undefined && loc.endSec > bounds.durationSec) ||
                loc.startSec < lastTimeStart
            ) {
                return { ok: false, error: 'invalid time locator bounds' };
            }
            lastTimeStart = loc.startSec;
        } else {
            return { ok: false, error: 'unknown locator type' };
        }
    }

    return { ok: true, value: n as FileNormalization };
}

/**
 * Write immutable normalization evidence (`raw/file/<normalizationId>.{md,json}`) via guarded recovery.
 */
export async function writeFileNormalization(
    vaultRoot: string,
    n: FileNormalization,
    fs: FileSystem = createNodeFileSystem(),
): Promise<{ normalizationId: string; mdPath: string; jsonPath: string }> {
    const jsonBytes = `${JSON.stringify(n, null, 2)}\n`;
    const hashInput = `${n.originalSha256}${n.normalizer.name}${n.normalizer.version}${n.normalizer.parametersHash}${jsonBytes}`;
    const normalizationId = `nrm_${createHash('sha256').update(hashInput).digest('hex').slice(0, 16)}`;

    const mdRel = join('raw', 'file', `${normalizationId}.md`);
    const jsonRel = join('raw', 'file', `${normalizationId}.json`);
    const mdPath = join(vaultRoot, mdRel);
    const jsonPath = join(vaultRoot, jsonRel);

    if ((await fs.exists(mdPath)) && (await fs.exists(jsonPath))) {
        return { normalizationId, mdPath, jsonPath };
    }

    const segmentLines = n.segments.map((s) => `<!-- ${locatorString(s.locator)} -->\n${s.text}`).join('\n\n');
    const mdContent = [
        '---',
        `source: inputs/${n.inputId}/${n.captureId}`,
        `original_sha256: ${n.originalSha256}`,
        `normalization_id: ${normalizationId}`,
        `media_kind: ${n.mediaKind}`,
        '---',
        '',
        segmentLines,
        '',
    ].join('\n');

    await applyManagedWrites({
        vaultRoot,
        contentDir: vaultRoot,
        kind: 'wiki-normalize',
        owner: 'kk:wiki-normalize',
        operationId: `norm_${normalizationId}`,
        fileSystem: fs,
        writes: [
            { path: mdRel, preimageSha256: null, content: mdContent },
            { path: jsonRel, preimageSha256: null, content: jsonBytes },
        ],
    });

    return { normalizationId, mdPath, jsonPath };
}

/** Coordinate file evidence custody and guarded writes while the caller owns recognition. */
export async function runWikiFileNormalization(options: {
    vaultRoot: string;
    inputId: string;
    normalize: (context: {
        vaultRoot: string;
        manifest: FileCaptureManifest;
        originalPath: string;
    }) =>
        | (FileNormalization & { bounds?: { pages?: number; durationSec?: number } })
        | Promise<(FileNormalization & { bounds?: { pages?: number; durationSec?: number } }) | undefined>
        | undefined;
}): Promise<void> {
    const { vaultRoot, inputId } = options;
    const record = reduceWikiInputs((await readWikiEvents(vaultRoot)).events).get(inputId);
    if (!record) throw new Error(`wiki input '${inputId}' not found in ${vaultRoot}`);
    if (record.originType !== 'file') return;
    const captureId = record.captureIds.at(-1);
    if (!/^in_[a-zA-Z0-9_-]+$/.test(inputId) || !captureId || !/^cap_[a-zA-Z0-9_-]+$/.test(captureId)) {
        throw new Error('media.invalid: invalid capture identity');
    }
    const attemptId = `att_${randomUUID().slice(0, 12)}`;
    const event = async (kind: string, data: Record<string, unknown>, snapshotId?: string) =>
        appendWikiEvent({
            vaultRoot,
            owner: 'kk:wiki-normalize',
            event: { inputId, attemptId, kind, data, ...(snapshotId ? { snapshotId } : {}) },
        });
    const slotPath = join(vaultRoot, '.kk', 'wiki', 'normalization.lock');
    let slot: Awaited<ReturnType<typeof open>> | undefined;
    try {
        try {
            slot = await open(slotPath, 'wx');
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'EEXIST')
                throw new Error('capability.unavailable: normalization already running');
            throw error;
        }
        // shortcut: a crashed owner leaves a slot; inspect its PID before removing it to resume normalization.
        await slot.writeFile(JSON.stringify({ pid: process.pid, inputId }));
        await event('normalizing', { captureId });
        const capDir = join(vaultRoot, '.kk', 'wiki', 'inputs', inputId, captureId);
        const manifest = JSON.parse(await readFile(join(capDir, 'manifest.json'), 'utf8')) as FileCaptureManifest;
        const originalPath = join(capDir, 'original.bin');
        const stat = await lstat(originalPath);
        if (
            !stat.isFile() ||
            stat.isSymbolicLink() ||
            stat.size > WIKI_FILE_MAX_BYTES ||
            manifest.version !== 1 ||
            manifest.inputId !== inputId ||
            manifest.captureId !== captureId ||
            manifest.byteLength !== stat.size ||
            !['text', 'pdf', 'image', 'audio'].includes(manifest.mediaKind) ||
            createHash('sha256')
                .update(await readFile(originalPath))
                .digest('hex') !== manifest.sha256
        ) {
            throw new Error('media.invalid: original bytes do not match capture manifest');
        }
        const result = await options.normalize({ vaultRoot, manifest, originalPath });
        if (!result) throw new Error('recognition.empty: normalizer returned no evidence');
        const { bounds, ...payload } = result;
        const checked = validateFileNormalization(payload, manifest, bounds);
        if (!checked.ok) throw new Error(`media.invalid: ${checked.error}`);
        const { normalizationId } = await writeFileNormalization(vaultRoot, checked.value);
        await event('queued', { captureId, mediaKind: manifest.mediaKind, normalizationId }, normalizationId);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const detail = /^(capability\.unavailable|media\.invalid|budget\.exceeded|deadline|recognition\.empty):/.test(
            message,
        )
            ? message
            : `media.invalid: ${message}`;
        await event('failed', { captureId, error: detail });
        throw new Error(detail, { cause: error });
    } finally {
        if (slot) {
            await slot.close();
            await unlink(slotPath);
        }
    }
}
