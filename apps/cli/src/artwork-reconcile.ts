/**
 * Explicitly enrolled podcast artwork reconciliation (task 0580, ADR-075, design
 * `daily-review-recovery` § "Episode reconciliation").
 *
 * Consumes ONLY explicitly enrolled records from one queue file (never a historical directory
 * scan), claims each item by item + revision under a store-backed per-item lease, revalidates the
 * 0579 artwork-status record, frozen bundle, review revision, safety evidence and approved asset
 * hashes, invokes podcast-pub's `reconcile-artwork` operation, and persists the bounded retry state
 * (`4-publish/artwork-repair.json`) plus expected hosted assets and readback evidence for 0581.
 */
import { createHash } from 'node:crypto';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { openStore, resolveStorePath } from '@gobing-ai/kk-store';
import { createNodeFileSystem, type FileSystem } from '@gobing-ai/ts-runtime';
import { z } from 'zod';
import {
    ARTWORK_STATUS_REL,
    type ArtworkStatusRecord,
    ArtworkStatusRecordSchema,
    artworkStatusView,
    writeArtworkStatus,
} from './artwork-status';
import { resolveKkConfigPath, runInvoke } from './invoke';
import { PLATFORM_EXCLUSIONS } from './publish-matrix';

/** WorkDir-relative path of the durable repair state handed to verification (0581). */
export const ARTWORK_REPAIR_STATE_REL = '4-publish/artwork-repair.json';
/** Delays for the three bounded automatic retries after an initial failed repair attempt. */
export const ARTWORK_REPAIR_RETRY_DELAYS_MS = [60_000, 300_000, 900_000] as const;
/** Initial attempt plus the three delayed retries, then `exhausted` requiring operator action. */
export const ARTWORK_REPAIR_MAX_ATTEMPTS = ARTWORK_REPAIR_RETRY_DELAYS_MS.length + 1;
/** Default per-item writer lease lifetime; an expired crashed lease can be stolen. */
export const ARTWORK_REPAIR_LEASE_TTL_MS = 300_000;

const Sha256Schema = z.string().regex(/^[0-9a-f]{64}$/i);

/** One approved asset binding in an explicit enrollment (path optional when bound to 0579 record). */
export const ArtworkRepairAssetApprovalSchema = z
    .object({
        path: z.string().min(1).optional(),
        sha256: Sha256Schema,
        alt: z.string().optional(),
    })
    .strict();

/** One approved ordered card binding in an explicit enrollment. */
export const ArtworkRepairCardApprovalSchema = ArtworkRepairAssetApprovalSchema.extend({
    key: z.string().min(1),
    index: z.number().int().min(1).optional(),
    copy: z.string().optional(),
    sourcePoint: z.string().optional(),
}).strict();

/** Approved artwork assets for one bound episode repair. */
export const ArtworkRepairApprovedSchema = z
    .object({
        cover: ArtworkRepairAssetApprovalSchema.nullable().optional(),
        social: ArtworkRepairAssetApprovalSchema.nullable().optional(),
        cards: z.array(ArtworkRepairCardApprovalSchema).optional(),
    })
    .strict();

/** One explicitly enrolled episode repair record (bound to edition, parent, provider identity). */
export const ArtworkRepairEnrollmentSchema = z
    .object({
        edition: z.string().min(1),
        workDir: z.string().min(1),
        parentRunId: z.string().min(1),
        itemId: z.string().min(1),
        guid: z.string().min(1),
        url: z.string().min(1),
        revision: z.string().min(1),
        title: z.string().optional(),
        datePublishedMs: z.number().finite().optional(),
        expectedItemRevision: z.string().min(1).optional(),
        approved: ArtworkRepairApprovedSchema,
    })
    .strict();

/** Parsed enrollment record for one episode repair. */
export type ArtworkRepairEnrollment = z.infer<typeof ArtworkRepairEnrollmentSchema>;

/** Explicit enrollment queue file shape (`{schemaVersion:1, records:[…]}`). */
export const ArtworkRepairQueueSchema = z
    .object({
        schemaVersion: z.literal(1),
        records: z.array(ArtworkRepairEnrollmentSchema),
    })
    .strict();

/** Parsed explicit enrollment queue. */
export type ArtworkRepairQueue = z.infer<typeof ArtworkRepairQueueSchema>;

const UploadsSchema = z.record(
    z.string(),
    z
        .object({
            url: z.string().min(1),
            mimeType: z.string().min(1).optional(),
        })
        .strict(),
);

/** One observed public-artwork mismatch from 0581 verification. */
const ArtworkVerificationDiscrepancySchema = z
    .object({
        code: z.string().min(1),
        detail: z.string(),
    })
    .strict();

/** One observed expected hosted asset from 0581 verification. */
const ArtworkVerificationAssetSchema = z
    .object({
        role: z.enum(['cover', 'social', 'cards']),
        index: z.number().int().min(1).optional(),
        url: z.string().nullable(),
        expectedSha256: z.string().nullable(),
        observedSha256: z.string().nullable(),
        decoded: z.boolean(),
        ok: z.boolean(),
    })
    .strict();

/** Structured public-artwork verification observation handed to 0581 consumers and 0582. */
export const ArtworkVerificationObservationSchema = z
    .object({
        observedAt: z.string().min(1),
        status: z.enum(['partial', 'complete']),
        canonicalUrl: z.string().min(1),
        checks: z
            .object({
                identity: z.boolean(),
                cover: z.boolean(),
                social: z.boolean(),
                cards: z.boolean(),
                assets: z.boolean(),
            })
            .strict(),
        discrepancies: z.array(ArtworkVerificationDiscrepancySchema),
        assets: z.array(ArtworkVerificationAssetSchema),
    })
    .strict();

/** Parsed public-artwork verification observation. */
export type ArtworkVerificationObservation = z.infer<typeof ArtworkVerificationObservationSchema>;

/** Maximum verification observations retained in the durable repair history. */
export const ARTWORK_VERIFICATION_HISTORY_MAX = 16;

/** Durable repair state persisted under the edition and handed to 0581. */
export const ArtworkRepairStateSchema = z
    .object({
        schemaVersion: z.literal(1),
        edition: z.string().min(1),
        parentRunId: z.string().min(1),
        itemId: z.string().min(1),
        guid: z.string().min(1),
        url: z.string().min(1),
        revision: z.string().min(1),
        state: z.enum(['in-progress', 'verifying', 'partial', 'complete', 'conflict', 'exhausted']),
        attempt: z.number().int().min(0),
        maxAttempts: z.number().int().min(1),
        dueAt: z.string().min(1).nullable(),
        updatedAt: z.string().min(1),
        uploads: UploadsSchema,
        expectedItemRevision: z.string().min(1).optional(),
        expectedHostedAssets: z.unknown().optional(),
        write: z.unknown().optional(),
        readback: z.unknown().optional(),
        verification: ArtworkVerificationObservationSchema.optional(),
        verificationHistory: z.array(ArtworkVerificationObservationSchema).optional(),
        lastOutcome: z
            .object({
                status: z.string(),
                reason: z.string().optional(),
                at: z.string(),
            })
            .strict()
            .optional(),
    })
    .strict();

/** Parsed durable repair state. */
export type ArtworkRepairState = z.infer<typeof ArtworkRepairStateSchema>;

/** Outcome status of one enrolled repair entry/processor. */
export type ArtworkReconcileOutcomeStatus =
    | 'reconciled'
    | 'unchanged'
    | 'verifying'
    | 'conflict'
    | 'retryable'
    | 'uncertain'
    | 'skipped';

/** One item's reconciliation result (CLI summary and durable outcome). */
export interface ArtworkReconcileItemResult {
    edition: string;
    itemId: string;
    revision: string;
    status: ArtworkReconcileOutcomeStatus;
    reason?: string;
    changed?: boolean;
    recordState?: string;
    attempt?: number;
    dueAt?: string | null;
    expectedHostedAssets?: unknown;
    write?: unknown;
    readback?: unknown;
    verification?: ArtworkVerificationObservation;
    verificationHistory?: ArtworkVerificationObservation[];
}

/** Due-step summary printed by the CLI verb and workflow node. */
export interface ArtworkReconcileQueueResult {
    queuePath: string;
    processed: ArtworkReconcileItemResult[];
}

/** Injectable seams for the due-step runner (tests substitute the clock/store/plugin runner). */
export interface ReconcileArtworkQueueOptions {
    fs?: FileSystem;
    queuePath: string;
    now?: () => number;
    storePath?: string;
    holder?: string;
    leaseTtlMs?: number;
    maxAttempts?: number;
    retryDelaysMs?: readonly number[];
    runInvoke?: (inputPath: string, outputPath: string) => Promise<number>;
}

/** Read and strictly validate one explicit enrollment queue file (a missing file is empty). */
export async function readArtworkRepairQueue(fs: FileSystem, queuePath: string): Promise<ArtworkRepairQueue> {
    if (!(await fs.exists(queuePath))) return { schemaVersion: 1, records: [] };
    let raw: unknown;
    try {
        raw = JSON.parse(await fs.readFile(queuePath));
    } catch (error: unknown) {
        throw new Error(
            `artwork reconcile: queue ${queuePath} is not valid JSON (${error instanceof Error ? error.message : String(error)})`,
        );
    }
    const parsed = ArtworkRepairQueueSchema.safeParse(raw);
    if (!parsed.success) {
        throw new Error(`artwork reconcile: queue ${queuePath} is malformed: ${parsed.error.message}`);
    }
    return parsed.data;
}

/** Write one explicit enrollment queue file atomically (used by operators/tests to enroll). */
export async function writeArtworkRepairQueue(
    fs: FileSystem,
    queuePath: string,
    queue: ArtworkRepairQueue,
): Promise<void> {
    const parsed = ArtworkRepairQueueSchema.parse(queue);
    await fs.ensureDir(dirname(queuePath));
    const temp = `${queuePath}.tmp-${process.pid}-${Date.now()}`;
    await fs.writeFile(temp, `${JSON.stringify(parsed, null, 2)}\n`);
    await fs.rename(temp, queuePath);
}

/** Read the durable repair state for one edition; missing or malformed state answers null. */
export async function readArtworkRepairState(fs: FileSystem, workDir: string): Promise<ArtworkRepairState | null> {
    const path = join(workDir, ARTWORK_REPAIR_STATE_REL);
    if (!(await fs.exists(path))) return null;
    try {
        const parsed = ArtworkRepairStateSchema.safeParse(JSON.parse(await fs.readFile(path)));
        return parsed.success ? parsed.data : null;
    } catch {
        return null;
    }
}

async function writeArtworkRepairState(fs: FileSystem, workDir: string, state: ArtworkRepairState): Promise<void> {
    const parsed = ArtworkRepairStateSchema.parse(state);
    const path = join(workDir, ARTWORK_REPAIR_STATE_REL);
    await fs.ensureDir(dirname(path));
    const temp = `${path}.tmp-${process.pid}-${Date.now()}`;
    await fs.writeFile(temp, `${JSON.stringify(parsed, null, 2)}\n`);
    await fs.rename(temp, path);
}

function sha256Hex(text: string): string {
    return createHash('sha256').update(text).digest('hex');
}

function nonEmpty(value: unknown): string | undefined {
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : undefined;
}

async function readJsonObject(fs: FileSystem, path: string): Promise<Record<string, unknown> | null> {
    if (!(await fs.exists(path))) return null;
    try {
        return asRecord(JSON.parse(await fs.readFile(path))) ?? null;
    } catch {
        return null;
    }
}

function paddedIndex(raw: unknown, fallback: number): string {
    const text = typeof raw === 'string' ? raw.trim() : typeof raw === 'number' ? String(raw) : '';
    if (/^\d+$/.test(text)) return text.padStart(2, '0');
    return String(fallback).padStart(2, '0');
}

interface PreparedApprovedAssets {
    approvedKeys: Set<string>;
    pluginAssets: Record<string, unknown>;
}

async function validateApprovedAssets(
    fs: FileSystem,
    workDir: string,
    record: ArtworkStatusRecord,
    enrollment: ArtworkRepairEnrollment,
): Promise<PreparedApprovedAssets | { error: string }> {
    const recordAssets = new Map(record.assets.map((asset) => [`${asset.group}/${asset.key}`, asset] as const));
    const approvedKeys = new Set<string>();
    const pluginAssets: Record<string, unknown> = {};

    const checkAsset = async (
        group: 'cover' | 'social' | 'cards',
        key: string,
        approval: { path?: string; sha256: string },
        label: string,
    ): Promise<{ path: string; sha256: string } | { error: string }> => {
        const recordAsset = recordAssets.get(`${group}/${key}`);
        if (recordAsset === undefined) return { error: `${label} is not a requested asset in the 0579 record` };
        const recordHash = nonEmpty(recordAsset.sha256);
        if (recordHash !== undefined && recordHash !== approval.sha256.toLowerCase()) {
            return { error: `${label} approved hash differs from the frozen 0579 snapshot` };
        }
        const relativePath = approval.path ?? recordAsset.path;
        const absPath = isAbsolute(relativePath) ? relativePath : resolve(workDir, relativePath);
        if (!(await fs.exists(absPath))) return { error: `${label} approved file is missing at ${absPath}` };
        return { path: absPath, sha256: approval.sha256.toLowerCase() };
    };

    const cover = enrollment.approved.cover;
    if (cover !== undefined && cover !== null) {
        if (!record.intent.cover) return { error: 'approved cover was not requested by the frozen intent' };
        const checked = await checkAsset('cover', 'cover', cover, 'cover');
        if ('error' in checked) return checked;
        approvedKeys.add('cover/cover');
        pluginAssets.cover = { path: checked.path, sha256: checked.sha256 };
    }
    const social = enrollment.approved.social;
    if (social !== undefined && social !== null) {
        if (!record.intent.social) return { error: 'approved social image was not requested by the frozen intent' };
        const checked = await checkAsset('social', 'social', social, 'social');
        if ('error' in checked) return checked;
        approvedKeys.add('social/social');
        pluginAssets.social = {
            path: checked.path,
            sha256: checked.sha256,
            ...(social.alt === undefined ? {} : { alt: social.alt }),
        };
    }
    const approvedCards = enrollment.approved.cards ?? [];
    if (approvedCards.length > 0) {
        const manifest = await readJsonObject(fs, join(workDir, '25-xhs', 'cards.json'));
        const manifestCards = Array.isArray(manifest?.cards)
            ? manifest.cards.filter((entry): entry is Record<string, unknown> => asRecord(entry) !== undefined)
            : [];
        const byKey = new Map(approvedCards.map((card) => [card.key, card] as const));
        if (byKey.size !== approvedCards.length) return { error: 'approved cards contain duplicate card keys' };
        for (const key of approvedCards.map((card) => card.key)) {
            if (!record.intent.cards.includes(key)) {
                return { error: `approved card ${key} was not requested by the frozen intent` };
            }
        }
        const ordered = record.intent.cards.filter((key) => byKey.has(key));
        if (ordered.length !== approvedCards.length) {
            return { error: 'approved cards do not match the frozen ordered card intent' };
        }
        const pluginCards: Record<string, unknown>[] = [];
        for (const [position, key] of ordered.entries()) {
            const approval = byKey.get(key) as (typeof approvedCards)[number];
            const checked = await checkAsset('cards', key, approval, `card ${key}`);
            if ('error' in checked) return checked;
            const keyDigits = /^card-(\d+)$/.exec(key);
            const index = approval.index ?? (keyDigits === null ? position + 1 : Number(keyDigits[1]));
            const manifestEntry =
                manifestCards.find(
                    (entry, entryPosition) => paddedIndex(entry.index, entryPosition + 1) === paddedIndex(index, index),
                ) ?? manifestCards[position];
            const copy = approval.copy ?? nonEmpty(manifestEntry?.copy);
            const sourcePoint = approval.sourcePoint ?? nonEmpty(manifestEntry?.sourcePoint);
            const alt = approval.alt ?? nonEmpty(manifestEntry?.alt);
            approvedKeys.add(`cards/${key}`);
            pluginCards.push({
                index,
                key,
                path: checked.path,
                sha256: checked.sha256,
                ...(copy === undefined ? {} : { copy }),
                ...(sourcePoint === undefined ? {} : { sourcePoint }),
                ...(alt === undefined ? {} : { alt }),
            });
        }
        pluginAssets.cards = pluginCards;
    }
    if (approvedKeys.size === 0) return { error: 'enrollment carries no approved artwork assets' };
    return { approvedKeys, pluginAssets };
}

function podcastSafetyRejection(safety: Record<string, unknown>): string | undefined {
    // The daily safety gate admits pass|escalate|exclude (exclude with no excluded platform is a
    // clean pass), so a reconciliation must accept the same outcomes the publish path accepted.
    if (safety.status !== 'pass' && safety.status !== 'escalate' && safety.status !== 'exclude') {
        return `safety evidence is ${String(safety.status ?? 'unknown')}, not pass`;
    }
    const excluded = safety.excludedPlatforms;
    if (excluded !== undefined || safety.status === 'exclude') {
        if (!Array.isArray(excluded) || excluded.some((id) => typeof id !== 'string')) {
            return 'invalid safety exclusions';
        }
        for (const id of excluded) {
            if (
                id === 'podcast-pub' ||
                (Object.hasOwn(PLATFORM_EXCLUSIONS, id) && PLATFORM_EXCLUSIONS[id]?.includes('podcast-pub'))
            ) {
                return 'safety evidence excludes podcast-pub';
            }
        }
    }
    return undefined;
}

async function verifySafetyEvidence(fs: FileSystem, workDir: string): Promise<string | undefined> {
    const safety = await readJsonObject(fs, join(workDir, '4-safety-variants', 'safety.json'));
    if (safety === null) return 'safety evidence is missing';
    const rejection = podcastSafetyRejection(safety);
    if (rejection !== undefined) return rejection;
    const variants = asRecord(safety.variants);
    if (variants === undefined) return 'safety evidence does not carry variant digests';
    if (!Object.hasOwn(variants, 'episode')) return 'safety evidence does not bind the episode variant';
    for (const [key, digest] of Object.entries(variants)) {
        const expected = nonEmpty(digest);
        if (expected === undefined) return `safety variant ${key} has no digest`;
        const candidates = [
            join(workDir, '30-variants', `${key.replaceAll(':', '_')}.content.json`),
            join(workDir, '30-variants', `${key}.content.json`),
        ];
        let file: string | undefined;
        for (const candidate of candidates) {
            if (await fs.exists(candidate)) {
                file = candidate;
                break;
            }
        }
        if (file === undefined) {
            if (key === 'episode' || key === 'article') return `safety variant ${key} file is missing`;
            continue;
        }
        if (sha256Hex(await fs.readFile(file)) !== expected) {
            return `safety variant ${key} bytes changed after review`;
        }
    }
    return undefined;
}

async function verifyReviewRevision(
    fs: FileSystem,
    workDir: string,
    record: ArtworkStatusRecord,
    revision: string,
): Promise<string | undefined> {
    const policyState = await readJsonObject(fs, join(workDir, '.review-policy.json'));
    const stateRevision = nonEmpty(policyState?.revision);
    if (stateRevision !== undefined && stateRevision !== revision) {
        return `visual review policy state revision ${stateRevision} does not match enrolled revision ${revision}`;
    }
    const receipt = await readJsonObject(fs, join(workDir, 'schedule-receipt.json'));
    const pinned = nonEmpty(asRecord(receipt?.reviewPolicy)?.revision) ?? stateRevision;
    const approval = await readJsonObject(fs, join(workDir, 'review-policy-approval.json'));
    const approvedRevision = nonEmpty(approval?.revision);
    if (pinned !== undefined && pinned !== revision && approvedRevision !== revision) {
        return `visual review policy changed from pinned revision ${pinned} to ${revision}; explicit reapproval required`;
    }
    if (
        record.reviewerRevision !== null &&
        record.reviewerRevision !== revision &&
        pinned !== revision &&
        approvedRevision !== revision
    ) {
        return `0579 record revision ${record.reviewerRevision} disagrees with enrolled revision ${revision}; explicit reapproval required`;
    }
    return undefined;
}

async function verifyFrozenBundle(
    fs: FileSystem,
    workDir: string,
    record: ArtworkStatusRecord,
): Promise<string | undefined> {
    const candidates = [join(workDir, 'bundle.json'), join(workDir, '4-publish', 'bundle.json')];
    let bundlePath: string | undefined;
    for (const candidate of candidates) {
        if (await fs.exists(candidate)) {
            bundlePath = candidate;
            break;
        }
    }
    if (bundlePath === undefined) return 'frozen bundle is missing';
    const text = await fs.readFile(bundlePath);
    const actual = sha256Hex(text);
    if (actual !== record.bundleDigest) {
        return `frozen bundle changed after freeze (record ${record.bundleDigest}, on disk ${actual})`;
    }
    let bundle: Record<string, unknown> | undefined;
    try {
        bundle = asRecord(JSON.parse(text));
    } catch {
        return 'invalid frozen bundle';
    }
    if (!bundle) return 'invalid frozen bundle';
    if (bundle.safety === undefined) return undefined;
    const safety = asRecord(bundle.safety);
    return safety ? podcastSafetyRejection(safety) : 'invalid frozen bundle safety';
}

function scheduleRetry(
    attemptBefore: number,
    attemptUsed: number,
    maxAttempts: number,
    now: number,
    delays: readonly number[],
): { state: 'partial' | 'exhausted'; nextAction: 'reconcile-artwork' | 'operator-action'; dueAt: string | null } {
    if (attemptUsed >= maxAttempts) {
        return { state: 'exhausted', nextAction: 'operator-action', dueAt: null };
    }
    const delay = delays[Math.min(attemptBefore, delays.length - 1)] ?? delays[delays.length - 1] ?? 0;
    return {
        state: 'partial',
        nextAction: 'reconcile-artwork',
        dueAt: new Date(now + delay).toISOString(),
    };
}

interface ProcessContext {
    fs: FileSystem;
    now: number;
    enrollment: ArtworkRepairEnrollment & { workDir: string };
    holder: string;
    maxAttempts: number;
    leaseTtlMs: number;
    delays: readonly number[];
    runInvoke: (inputPath: string, outputPath: string) => Promise<number>;
    state: ArtworkRepairState | null;
    record: ArtworkStatusRecord;
    workDir: string;
    approvedKeys: Set<string>;
    pluginAssets: Record<string, unknown>;
}

async function persistOutcome(
    ctx: ProcessContext,
    outcome: ArtworkReconcileOutcomeStatus,
    details: {
        parsedResultOk: boolean;
        metadata: Record<string, unknown>;
        error?: string;
        accepted: boolean;
        conflict: boolean;
    },
): Promise<ArtworkReconcileItemResult> {
    const { fs, now, record, enrollment, workDir, state } = ctx;
    const stamp = new Date(now).toISOString();
    const attemptBefore = record.attempt;
    const attemptUsed = attemptBefore + 1;
    const maxAttempts = Math.max(record.maxAttempts, ctx.maxAttempts);
    const metadata = details.metadata;
    const uploadsRaw = asRecord(metadata.uploads);
    const uploads: ArtworkRepairState['uploads'] = { ...(state?.uploads ?? {}) };
    if (uploadsRaw !== undefined) {
        for (const [hash, entry] of Object.entries(uploadsRaw)) {
            const record = asRecord(entry);
            const url = nonEmpty(record?.url);
            if (url === undefined) continue;
            const mimeType = nonEmpty(record?.mimeType);
            uploads[hash] = { url, ...(mimeType === undefined ? {} : { mimeType }) };
        }
    }
    const readback = metadata.readback;
    const readbackRecord = asRecord(readback);
    const observedRevision = nonEmpty(readbackRecord?.itemSha256);
    const expectedItemRevision = observedRevision ?? state?.expectedItemRevision;
    const expectedHostedAssets = metadata.expectedHostedAssets ?? state?.expectedHostedAssets;
    const write = metadata.write ?? state?.write;
    const parsedVerification =
        metadata.verification === undefined
            ? undefined
            : ArtworkVerificationObservationSchema.safeParse(metadata.verification);
    const verification = parsedVerification?.success ? parsedVerification.data : undefined;
    const priorHistory = state?.verificationHistory ?? [];
    const verificationHistory =
        verification === undefined
            ? priorHistory
            : [...priorHistory, verification].slice(-ARTWORK_VERIFICATION_HISTORY_MAX);

    let updatedAssets = record.assets;
    let nextState: ArtworkRepairState['state'];
    let nextAction: ArtworkStatusRecord['nextAction'];
    let dueAt: string | null;
    if (details.accepted && !details.conflict) {
        updatedAssets = record.assets.map((asset) => {
            if (!ctx.approvedKeys.has(`${asset.group}/${asset.key}`)) return asset;
            const { reason: _reason, ...rest } = asset;
            return { ...rest, accepted: true };
        });
        const allAccepted = updatedAssets.every((asset) => asset.accepted);
        if (allAccepted) {
            if (verification?.status === 'complete') {
                nextState = 'complete';
                nextAction = 'none';
                dueAt = null;
            } else if (verification?.status === 'partial') {
                const scheduled = scheduleRetry(attemptBefore, attemptUsed, maxAttempts, now, ctx.delays);
                if (scheduled.state === 'exhausted') {
                    nextState = 'exhausted';
                    nextAction = 'operator-action';
                    dueAt = null;
                } else {
                    nextState = 'verifying';
                    nextAction = 'verify-artwork';
                    dueAt = scheduled.dueAt;
                }
            } else {
                const scheduled = scheduleRetry(attemptBefore, attemptUsed, maxAttempts, now, ctx.delays);
                if (scheduled.state === 'exhausted') {
                    nextState = 'exhausted';
                    nextAction = 'operator-action';
                    dueAt = null;
                } else {
                    nextState = 'verifying';
                    nextAction = 'verify-artwork';
                    dueAt = scheduled.dueAt;
                }
            }
        } else {
            const scheduled = scheduleRetry(attemptBefore, attemptUsed, maxAttempts, now, ctx.delays);
            nextState = scheduled.state === 'exhausted' ? 'exhausted' : 'partial';
            nextAction = scheduled.state === 'exhausted' ? 'operator-action' : 'reconcile-artwork';
            dueAt = scheduled.dueAt;
        }
    } else if (details.conflict) {
        nextState = 'exhausted';
        nextAction = 'operator-action';
        dueAt = null;
    } else {
        const scheduled = scheduleRetry(attemptBefore, attemptUsed, maxAttempts, now, ctx.delays);
        nextState = scheduled.state;
        nextAction = scheduled.nextAction;
        dueAt = scheduled.dueAt;
    }
    const updatedRecord: ArtworkStatusRecord = {
        ...record,
        assets: updatedAssets,
        state: nextState,
        attempt: attemptUsed,
        maxAttempts,
        nextAction,
        dueAt,
        reviewerRevision: enrollment.revision,
        updatedAt: stamp,
    };
    await writeArtworkStatus(fs, workDir, updatedRecord);
    const verificationReason =
        verification?.status === 'partial'
            ? verification.discrepancies.map((entry) => `${entry.code}: ${entry.detail}`).join('; ')
            : undefined;
    const reason = details.error ?? nonEmpty(metadata.reason) ?? nonEmpty(verificationReason);
    const repairState: ArtworkRepairState = {
        schemaVersion: 1,
        edition: enrollment.edition,
        parentRunId: enrollment.parentRunId,
        itemId: enrollment.itemId,
        guid: enrollment.guid,
        url: enrollment.url,
        revision: enrollment.revision,
        state:
            nextState === 'verifying'
                ? 'verifying'
                : nextState === 'complete'
                  ? 'complete'
                  : nextState === 'exhausted'
                    ? details.conflict
                        ? 'conflict'
                        : 'exhausted'
                    : 'partial',
        attempt: attemptUsed,
        maxAttempts,
        dueAt,
        updatedAt: stamp,
        uploads,
        ...(expectedItemRevision === undefined ? {} : { expectedItemRevision }),
        ...(expectedHostedAssets === undefined ? {} : { expectedHostedAssets }),
        ...(write === undefined ? {} : { write }),
        ...(readback === undefined ? {} : { readback }),
        ...(verification === undefined ? {} : { verification }),
        ...(verificationHistory.length > 0 ? { verificationHistory } : {}),
        lastOutcome: { status: outcome, ...(reason === undefined ? {} : { reason }), at: stamp },
    };
    await writeArtworkRepairState(fs, workDir, repairState);
    return {
        edition: enrollment.edition,
        itemId: enrollment.itemId,
        revision: enrollment.revision,
        status: outcome,
        ...(reason === undefined ? {} : { reason }),
        ...(typeof metadata.changed === 'boolean' ? { changed: metadata.changed } : {}),
        recordState: updatedRecord.state,
        attempt: attemptUsed,
        dueAt,
        ...(expectedHostedAssets === undefined ? {} : { expectedHostedAssets }),
        ...(write === undefined ? {} : { write }),
        ...(readback === undefined ? {} : { readback }),
        ...(verification === undefined ? {} : { verification }),
        ...(verificationHistory.length > 0 ? { verificationHistory } : {}),
    };
}

async function failConflict(
    ctx: ProcessContext,
    reason: string,
    mutateRecord: boolean,
): Promise<ArtworkReconcileItemResult> {
    if (!mutateRecord) {
        return {
            edition: ctx.enrollment.edition,
            itemId: ctx.enrollment.itemId,
            revision: ctx.enrollment.revision,
            status: 'conflict',
            reason,
            recordState: ctx.record.state,
        };
    }
    return persistOutcome(ctx, 'conflict', {
        parsedResultOk: false,
        metadata: {},
        error: reason,
        accepted: false,
        conflict: true,
    });
}

function skippedResult(
    enrollment: ArtworkRepairEnrollment,
    reason: string,
    status: ArtworkReconcileOutcomeStatus = 'skipped',
): ArtworkReconcileItemResult {
    return {
        edition: enrollment.edition,
        itemId: enrollment.itemId,
        revision: enrollment.revision,
        status,
        reason,
    };
}

async function processEnrollment(
    context: {
        fs: FileSystem;
        now: number;
        holder: string;
        maxAttempts: number;
        leaseTtlMs: number;
        delays: readonly number[];
        runInvoke: (inputPath: string, outputPath: string) => Promise<number>;
        store: Awaited<ReturnType<typeof openStore>>;
    },
    rawEnrollment: ArtworkRepairEnrollment,
    queueDir: string,
): Promise<ArtworkReconcileItemResult> {
    const { fs, now, store } = context;
    const workDir = isAbsolute(rawEnrollment.workDir)
        ? rawEnrollment.workDir
        : resolve(queueDir, rawEnrollment.workDir);
    const enrollment = { ...rawEnrollment, workDir };
    const statusPath = join(workDir, ARTWORK_STATUS_REL);
    if (!(await fs.exists(statusPath))) return skippedResult(enrollment, 'no-status-record');
    let rawRecord: unknown;
    try {
        rawRecord = JSON.parse(await fs.readFile(statusPath));
    } catch {
        return skippedResult(enrollment, 'status-invalid');
    }
    const parsedRecord = ArtworkStatusRecordSchema.safeParse(rawRecord);
    if (!parsedRecord.success) return skippedResult(enrollment, 'status-invalid');
    const record = parsedRecord.data;
    if (record.runDate !== enrollment.edition) {
        return {
            edition: enrollment.edition,
            itemId: enrollment.itemId,
            revision: enrollment.revision,
            status: 'conflict',
            reason: `enrolled edition ${enrollment.edition} does not match status record ${record.runDate}`,
            recordState: record.state,
        };
    }
    if (record.parentRunId !== enrollment.parentRunId) {
        return {
            edition: enrollment.edition,
            itemId: enrollment.itemId,
            revision: enrollment.revision,
            status: 'conflict',
            reason: `enrolled parent ${enrollment.parentRunId} does not match status record ${record.parentRunId}`,
            recordState: record.state,
        };
    }
    const view = artworkStatusView(record, now);
    if (view.state === 'complete') return skippedResult(enrollment, 'already-complete');
    if (view.state === 'exhausted') return skippedResult(enrollment, 'exhausted-operator-action');
    if (view.state === 'unknown') return skippedResult(enrollment, 'unknown-status');
    if (view.state !== 'partial' && view.state !== 'verifying') return skippedResult(enrollment, 'not-eligible');
    const dueMs = record.dueAt === null ? Number.NaN : Date.parse(record.dueAt);
    if (!Number.isFinite(dueMs) || now < dueMs) {
        return skippedResult(enrollment, view.state === 'verifying' ? 'verifying' : 'not-due');
    }

    const state = await readArtworkRepairState(fs, workDir);
    const baseCtx = {
        fs,
        now,
        enrollment,
        holder: context.holder,
        maxAttempts: context.maxAttempts,
        leaseTtlMs: context.leaseTtlMs,
        delays: context.delays,
        runInvoke: context.runInvoke,
        state,
        record,
        workDir,
        approvedKeys: new Set<string>(),
        pluginAssets: {} as Record<string, unknown>,
    };
    const bundleError = await verifyFrozenBundle(fs, workDir, record);
    if (bundleError !== undefined) return failConflict(baseCtx, bundleError, true);
    const revisionError = await verifyReviewRevision(fs, workDir, record, enrollment.revision);
    if (revisionError !== undefined) return failConflict(baseCtx, revisionError, true);
    const safetyError = await verifySafetyEvidence(fs, workDir);
    if (safetyError !== undefined) return failConflict(baseCtx, safetyError, true);
    const approved = await validateApprovedAssets(fs, workDir, record, enrollment);
    if ('error' in approved) return failConflict(baseCtx, approved.error, true);

    const lockName = `artwork-repair:${enrollment.itemId}`;
    const holderPayload = JSON.stringify({
        kind: 'artwork-repair',
        itemId: enrollment.itemId,
        revision: enrollment.revision,
        holder: context.holder,
    });
    const leaseTtlMs = context.leaseTtlMs;
    const acquired = await store.locks.acquire(lockName, holderPayload, leaseTtlMs, now);
    if (!acquired) {
        const current = await store.locks.current(lockName);
        let existing: Record<string, unknown> | undefined;
        try {
            existing = asRecord(JSON.parse(current?.ownerRun ?? ''));
        } catch {
            existing = undefined;
        }
        if (
            existing?.kind === 'artwork-repair' &&
            existing.itemId === enrollment.itemId &&
            existing.revision === enrollment.revision
        ) {
            return skippedResult(enrollment, 'already-claimed');
        }
        return {
            edition: enrollment.edition,
            itemId: enrollment.itemId,
            revision: enrollment.revision,
            status: 'conflict',
            reason: 'another writer holds the per-item lease (revision differs or holder unknown); operator review required',
            recordState: record.state,
        };
    }

    try {
        const ctx: ProcessContext = {
            ...baseCtx,
            approvedKeys: approved.approvedKeys,
            pluginAssets: approved.pluginAssets,
        };
        const publishDir = join(workDir, '4-publish');
        const payloadPath = join(publishDir, 'artwork-repair.payload.json');
        const resultPath = join(publishDir, 'artwork-repair.result.json');
        await fs.ensureDir(publishDir);
        const identity = asRecord(record.deliveryIdentity?.episodeIdentity);
        const title = enrollment.title ?? nonEmpty(identity?.title);
        const uploaded = state?.uploads ?? {};
        const expectedItemRevision = state?.expectedItemRevision ?? enrollment.expectedItemRevision;
        const payload = {
            title: 'reconcile-artwork',
            format: 'markdown',
            body: '',
            options: {
                operation: 'reconcile-artwork',
                itemId: enrollment.itemId,
                guid: enrollment.guid,
                url: enrollment.url,
                edition: enrollment.edition,
                parentRunId: enrollment.parentRunId,
                revision: enrollment.revision,
                claim: { itemId: enrollment.itemId, revision: enrollment.revision, holder: context.holder },
                uploaded,
                verifyPublicArtwork: true,
                ...(title === undefined ? {} : { title }),
                ...(enrollment.datePublishedMs === undefined ? {} : { datePublishedMs: enrollment.datePublishedMs }),
                ...(expectedItemRevision === undefined ? {} : { expectedItemRevision }),
                ...approved.pluginAssets,
            },
        };
        await fs.writeFile(payloadPath, `${JSON.stringify(payload, null, 2)}\n`);
        const exitCode = await context.runInvoke(payloadPath, resultPath);
        let resultObject: Record<string, unknown> | undefined;
        if (await fs.exists(resultPath)) {
            try {
                resultObject = asRecord(JSON.parse(await fs.readFile(resultPath)));
            } catch {
                resultObject = undefined;
            }
        }
        if (resultObject === undefined) {
            return persistOutcome(ctx, 'uncertain', {
                parsedResultOk: false,
                metadata: {},
                error: `podcast-pub reconcile-artwork produced no result (exit ${exitCode}); outcome uncertain before readback`,
                accepted: false,
                conflict: false,
            });
        }
        const resultOk = resultObject.ok === true;
        const metadata = asRecord(resultObject.metadata) ?? {};
        const reportedStatus = nonEmpty(metadata.status);
        if (resultOk) {
            const outcome: ArtworkReconcileOutcomeStatus =
                reportedStatus === 'unchanged' || reportedStatus === 'verifying' || reportedStatus === 'reconciled'
                    ? reportedStatus
                    : 'reconciled';
            return persistOutcome(ctx, outcome, {
                parsedResultOk: true,
                metadata,
                accepted: true,
                conflict: false,
            });
        }
        if (reportedStatus === 'conflict') {
            return persistOutcome(ctx, 'conflict', {
                parsedResultOk: false,
                metadata,
                ...(nonEmpty(resultObject.error) === undefined ? {} : { error: nonEmpty(resultObject.error) }),
                accepted: false,
                conflict: true,
            });
        }
        const outcome: ArtworkReconcileOutcomeStatus = reportedStatus === 'uncertain' ? 'uncertain' : 'retryable';
        return persistOutcome(ctx, outcome, {
            parsedResultOk: false,
            metadata,
            ...(nonEmpty(resultObject.error) === undefined ? {} : { error: nonEmpty(resultObject.error) }),
            accepted: false,
            conflict: false,
        });
    } finally {
        await store.locks.release(lockName, holderPayload);
    }
}

/**
 * Run the deduplicated due reconciliation step over one explicit enrollment queue.
 *
 * Only queue records whose 0579 status is due (`state: partial`, `dueAt <= now`) are attempted;
 * duplicates for the same item + revision are processed once, and each item is claimed under a
 * store-backed per-item lease. A conflict stops that item for operator review; retryable/uncertain
 * outcomes schedule bounded retries at 1, 5 then 15 minutes before `exhausted`.
 */
export async function reconcileArtworkQueue(
    options: ReconcileArtworkQueueOptions,
): Promise<ArtworkReconcileQueueResult> {
    const fs = options.fs ?? createNodeFileSystem();
    const now = options.now ?? (() => Date.now());
    const holder = options.holder ?? `artwork-reconcile-${process.pid}-${now()}`;
    const maxAttempts = options.maxAttempts ?? ARTWORK_REPAIR_MAX_ATTEMPTS;
    const leaseTtlMs = options.leaseTtlMs ?? ARTWORK_REPAIR_LEASE_TTL_MS;
    const delays = options.retryDelaysMs ?? ARTWORK_REPAIR_RETRY_DELAYS_MS;
    const runInvokeFn =
        options.runInvoke ??
        ((inputPath: string, outputPath: string) =>
            runInvoke({ plugin: 'podcast-pub', inPath: inputPath, outPath: outputPath }));
    const queue = await readArtworkRepairQueue(fs, options.queuePath);
    if (queue.records.length === 0) return { queuePath: options.queuePath, processed: [] };
    const queueDir = dirname(options.queuePath);
    const storePath = options.storePath ?? (await resolveStorePath(resolveKkConfigPath()));
    const store = await openStore({ path: storePath });
    const processed: ArtworkReconcileItemResult[] = [];
    const seen = new Set<string>();
    try {
        for (const enrollment of queue.records) {
            const key = `${enrollment.itemId}\u0000${enrollment.revision}`;
            if (seen.has(key)) {
                processed.push(skippedResult(enrollment, 'duplicate-enrollment'));
                continue;
            }
            seen.add(key);
            processed.push(
                await processEnrollment(
                    { fs, now: now(), holder, maxAttempts, leaseTtlMs, delays, runInvoke: runInvokeFn, store },
                    enrollment,
                    queueDir,
                ),
            );
        }
    } finally {
        await store.close();
    }
    return { queuePath: options.queuePath, processed };
}
