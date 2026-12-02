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
import { wikiStageRuntime } from './wiki-stage-runtime';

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
    text: normalizeText,
    pdf: normalizePdf,
    image: normalizeImage,
    audio: normalizeAudio,
};

export async function runWikiNormalizeStage(args: readonly string[]): Promise<void> {
    const [vaultRoot, inputId] = args;
    if (!vaultRoot || !inputId) throw new Error('usage: wiki-normalize <vault> <inputId>');
    await wikiStageRuntime.runWikiFileNormalization({
        vaultRoot,
        inputId,
        normalize: (ctx) => MEDIA_BRANCHES[ctx.manifest.mediaKind](ctx),
    });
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
