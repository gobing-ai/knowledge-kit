import { createHash, randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
    type AudioNormalizationResult,
    type AudioSourceLocator,
    normalizeAudio,
    probeAudioCapabilities,
} from './wiki-normalize-audio';
import {
    type DocumentNormalizationResult,
    type DocumentSourceLocator,
    normalizeImage,
    normalizePdf,
    normalizeText,
    probeDocumentCapabilities,
} from './wiki-normalize-document';

export interface WikiNormalizeManifest {
    version: 1;
    inputId: string;
    captureId: string;
    mediaKind: 'text' | 'pdf' | 'image' | 'audio';
    format: string;
    displayName: string;
    byteLength: number;
    sha256: string;
    capturedAt: string;
}

export type NormalizeFailureReason =
    | 'capability.unavailable'
    | 'media.invalid'
    | 'budget.exceeded'
    | 'deadline'
    | 'recognition.empty';

export class NormalizeStageError extends Error {
    readonly reason: NormalizeFailureReason;
    constructor(reason: NormalizeFailureReason, detail: string) {
        super(`${reason}: ${detail}`);
        this.reason = reason;
    }
}

export type AnyNormalizationResult = DocumentNormalizationResult | AudioNormalizationResult;
export type AnySourceLocator = DocumentSourceLocator | AudioSourceLocator;

export type MediaBranchHandler = (ctx: {
    vaultRoot: string;
    manifest: WikiNormalizeManifest;
    originalPath: string;
}) => Promise<AnyNormalizationResult | undefined> | AnyNormalizationResult | undefined;

const MEDIA_BRANCHES: Record<WikiNormalizeManifest['mediaKind'], MediaBranchHandler> = {
    text: (ctx) => normalizeText(ctx),
    pdf: (ctx) => normalizePdf(ctx),
    image: (ctx) => normalizeImage(ctx),
    audio: (ctx) => normalizeAudio(ctx),
};

function formatLocator(loc: AnySourceLocator): string {
    if (loc.type === 'line') return `line=${loc.startLine}-${loc.endLine}`;
    if (loc.type === 'page') return `page=${loc.page}`;
    if (loc.type === 'time') return `time=${loc.startSec.toFixed(3)}-${loc.endSec.toFixed(3)}`;
    return `box=${loc.page}:${loc.x},${loc.y},${loc.width},${loc.height}@${loc.imageWidth}x${loc.imageHeight}`;
}

function writeNormalizationEvidence(vaultRoot: string, result: AnyNormalizationResult): string {
    const payload = {
        version: result.version,
        inputId: result.inputId,
        captureId: result.captureId,
        originalSha256: result.originalSha256,
        mediaKind: result.mediaKind,
        normalizer: result.normalizer,
        text: result.text,
        segments: result.segments,
        warnings: result.warnings,
    };
    const jsonBytes = `${JSON.stringify(payload, null, 2)}\n`;
    const hashInput = `${result.originalSha256}${result.normalizer.name}${result.normalizer.version}${result.normalizer.parametersHash}${jsonBytes}`;
    const normalizationId = `nrm_${createHash('sha256').update(hashInput).digest('hex').slice(0, 16)}`;

    const rawFileDir = join(vaultRoot, 'raw', 'file');
    const mdPath = join(rawFileDir, `${normalizationId}.md`);
    const jsonPath = join(rawFileDir, `${normalizationId}.json`);
    if (existsSync(mdPath) && existsSync(jsonPath)) {
        return normalizationId;
    }

    mkdirSync(rawFileDir, { recursive: true });
    const segmentLines = result.segments.map((s) => `<!-- ${formatLocator(s.locator)} -->\n${s.text}`).join('\n\n');
    const mdContent = [
        '---',
        `source: inputs/${result.inputId}/${result.captureId}`,
        `original_sha256: ${result.originalSha256}`,
        `normalization_id: ${normalizationId}`,
        `media_kind: ${result.mediaKind}`,
        '---',
        '',
        segmentLines,
        '',
    ].join('\n');

    if (!existsSync(mdPath)) writeFileSync(mdPath, mdContent, 'utf8');
    if (!existsSync(jsonPath)) writeFileSync(jsonPath, jsonBytes, 'utf8');
    return normalizationId;
}

function appendEvent(vaultRoot: string, event: Record<string, unknown>): void {
    const jPath = join(vaultRoot, '.kk', 'wiki', 'events.jsonl');
    const line = `${JSON.stringify({ version: 1, eventId: randomUUID(), at: new Date().toISOString(), ...event })}\n`;
    appendFileSync(jPath, line, 'utf8');
}

function readInputOrigin(
    vaultRoot: string,
    inputId: string,
): { originType: string; latestCaptureId?: string } | undefined {
    const jPath = join(vaultRoot, '.kk', 'wiki', 'events.jsonl');
    if (!existsSync(jPath)) return undefined;
    const lines = readFileSync(jPath, 'utf8').split('\n');
    let originType: string | undefined;
    let latestCaptureId: string | undefined;
    for (const raw of lines) {
        const line = raw.trim();
        if (line === '') continue;
        const ev = JSON.parse(line) as {
            inputId?: string;
            data?: { originType?: string; captureId?: string };
        };
        if (ev.inputId !== inputId) continue;
        if (typeof ev.data?.originType === 'string' && originType === undefined) {
            originType = ev.data.originType;
        }
        if (typeof ev.data?.captureId === 'string') {
            latestCaptureId = ev.data.captureId;
        }
    }
    if (originType === undefined) return undefined;
    return { originType, latestCaptureId };
}

export async function runWikiNormalizeStage(args: readonly string[]): Promise<void> {
    const [vaultRoot, inputId] = args;
    if (!vaultRoot || !inputId) {
        throw new Error('usage: wiki-normalize <vault> <inputId>');
    }
    const info = readInputOrigin(vaultRoot, inputId);
    if (info === undefined) {
        throw new Error(`wiki input '${inputId}' not found in ${vaultRoot}`);
    }
    if (info.originType !== 'file') {
        // URL and text captures pass through without normalization.
        return;
    }
    if (!info.latestCaptureId) {
        throw new NormalizeStageError('media.invalid', `no captureId recorded for '${inputId}'`);
    }

    const capDir = join(vaultRoot, '.kk', 'wiki', 'inputs', inputId, info.latestCaptureId);
    const manifestPath = join(capDir, 'manifest.json');
    const originalPath = join(capDir, 'original.bin');
    if (!existsSync(manifestPath) || !existsSync(originalPath)) {
        throw new NormalizeStageError('media.invalid', `missing manifest or original.bin for ${info.latestCaptureId}`);
    }
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as WikiNormalizeManifest;
    const attemptId = `att_${randomUUID().slice(0, 12)}`;

    appendEvent(vaultRoot, {
        inputId,
        attemptId,
        kind: 'normalizing',
        data: { captureId: manifest.captureId, mediaKind: manifest.mediaKind },
    });

    try {
        const handler = MEDIA_BRANCHES[manifest.mediaKind];
        const result = await handler({ vaultRoot, manifest, originalPath });
        if (result !== undefined) {
            if (result.originalSha256 !== manifest.sha256) {
                throw new NormalizeStageError('media.invalid', 'originalSha256 mismatch');
            }
            const normalizationId = writeNormalizationEvidence(vaultRoot, result);
            appendEvent(vaultRoot, {
                inputId,
                attemptId,
                snapshotId: normalizationId,
                kind: 'queued',
                data: { captureId: manifest.captureId, mediaKind: manifest.mediaKind, normalizationId },
            });
        }
    } catch (error) {
        const message =
            error instanceof NormalizeStageError
                ? error.message
                : `media.invalid: ${error instanceof Error ? error.message : String(error)}`;
        appendEvent(vaultRoot, {
            inputId,
            attemptId,
            kind: 'failed',
            data: { captureId: manifest.captureId, error: message },
        });
        throw error;
    }
}

export async function runWikiNormalizeProbeStage(): Promise<void> {
    let docAvailable = true;
    let docReason: string | undefined;
    try {
        await probeDocumentCapabilities();
    } catch (err) {
        docAvailable = false;
        docReason = err instanceof Error ? err.message : String(err);
    }

    let audioAvailable = true;
    let audioReason: string | undefined;
    try {
        probeAudioCapabilities();
    } catch (err) {
        audioAvailable = false;
        audioReason = err instanceof Error ? err.message : String(err);
    }

    const result = {
        text: { available: true },
        pdf: docAvailable ? { available: true } : { available: false, reason: docReason },
        image: docAvailable ? { available: true } : { available: false, reason: docReason },
        audio: audioAvailable ? { available: true } : { available: false, reason: audioReason },
    };
    process.stdout.write(`${JSON.stringify(result)}\n`);
}
