import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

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

export type MediaBranchHandler = (ctx: {
    vaultRoot: string;
    manifest: WikiNormalizeManifest;
    originalPath: string;
}) => Promise<void> | void;

const MEDIA_BRANCHES: Record<WikiNormalizeManifest['mediaKind'], MediaBranchHandler> = {
    text: () => {
        throw new NormalizeStageError('capability.unavailable', 'text normalization not implemented');
    },
    pdf: () => {
        throw new NormalizeStageError('capability.unavailable', 'pdf normalization not implemented');
    },
    image: () => {
        throw new NormalizeStageError('capability.unavailable', 'image normalization not implemented');
    },
    audio: () => {
        throw new NormalizeStageError('capability.unavailable', 'audio normalization not implemented');
    },
};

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
        await handler({ vaultRoot, manifest, originalPath });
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
