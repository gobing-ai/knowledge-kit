/**
 * Artwork delivery status (task 0579, ADR-075, design `daily-review-recovery` § "Episode reconciliation").
 *
 * Audio delivery and artwork completeness are independent outcomes. The frozen bundle only carries
 * accepted variants, so expectations are frozen separately in `4-publish/artwork-status.json` from
 * the plan intent before filtering. This module owns that record's schema, atomic writer, bounded
 * retry classification and the projection every surface (CLI report, Board API, Publish Center)
 * reads. File IO goes through the ts-runtime FileSystem seam; the pure text parser is shared by
 * callers that already read the bytes.
 */
import { createHash } from 'node:crypto';
import type {
    ArtworkDeliveryIdentityEvidence,
    ArtworkDeliveryState,
    ArtworkEffectiveState,
    ArtworkNextAction,
    ArtworkReasonEvidence,
    ArtworkRetryState,
    ArtworkStatusEvidence,
} from '@gobing-ai/kk-board/contracts';
import type { FileSystem } from '@gobing-ai/ts-runtime';
import { z } from 'zod';

/** WorkDir-relative path of the durable artwork-status record (never inside the frozen bundle). */
export const ARTWORK_STATUS_REL = '4-publish/artwork-status.json';
/** Bounded reconciliation attempts before an incomplete record is `exhausted`. */
export const MAX_ARTWORK_ATTEMPTS = 3;
/** Delay before the first reconciliation is due for a newly written partial record. */
export const ARTWORK_RETRY_DELAY_MS = 15 * 60_000;

/** One frozen requested artwork asset: accepted or withheld with its reason and bytes hash. */
export const ArtworkAssetSchema = z
    .object({
        group: z.enum(['cover', 'social', 'cards']),
        key: z.string().min(1),
        path: z.string().min(1),
        accepted: z.boolean(),
        sha256: z.string().min(1).optional(),
        reason: z.string().min(1).optional(),
    })
    .strict();

/** Parsed artwork asset. */
export type ArtworkAsset = z.infer<typeof ArtworkAssetSchema>;

/** Enabled artwork intent frozen from the plan before filtering (zero cards is valid). */
export const ArtworkIntentSchema = z
    .object({
        cover: z.boolean(),
        social: z.boolean(),
        cards: z.array(z.string().min(1)),
    })
    .strict();

/** Parsed frozen artwork intent. */
export type ArtworkIntent = z.infer<typeof ArtworkIntentSchema>;

/** Frozen original episode identity bound to the record (validated into the view on read). */
export interface ArtworkDeliveryIdentity {
    runDate: string;
    episodeIdentity: unknown;
}

/** Versioned record written at `4-publish/artwork-status.json`. */
export const ArtworkStatusRecordSchema = z
    .object({
        schemaVersion: z.literal(1),
        runDate: z.string().min(1),
        parentRunId: z.string().min(1),
        bundleDigest: z.string().min(1),
        reviewerRevision: z.string().min(1).nullable(),
        deliveryIdentity: z
            .object({
                runDate: z.string(),
                episodeIdentity: z.unknown(),
            })
            .strict()
            .nullable(),
        intent: ArtworkIntentSchema,
        assets: z.array(ArtworkAssetSchema),
        state: z.enum(['partial', 'verifying', 'complete', 'exhausted']),
        attempt: z.number().int().min(0),
        maxAttempts: z.number().int().min(1),
        nextAction: z.enum(['none', 'reconcile-artwork', 'verify-artwork', 'operator-action']),
        dueAt: z.string().min(1).nullable(),
        createdAt: z.string().min(1),
        updatedAt: z.string().min(1),
    })
    .strict();

/** Parsed artwork status record. */
export type ArtworkStatusRecord = z.infer<typeof ArtworkStatusRecordSchema>;

/** The parsed delivery identity view, or null when the record carried none. */
function deliveryIdentityOf(raw: unknown, runDate: string): ArtworkDeliveryIdentityEvidence | null {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const record = raw as Record<string, unknown>;
    const rawIdentity = record.episodeIdentity;
    if (rawIdentity === null || typeof rawIdentity !== 'object' || Array.isArray(rawIdentity)) {
        return { runDate, episodeIdentity: null };
    }
    const identity = rawIdentity as Record<string, unknown>;
    const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);
    const ids = Array.isArray(identity.supportingSourceIds)
        ? identity.supportingSourceIds.filter((id): id is string => typeof id === 'string')
        : [];
    return {
        runDate,
        episodeIdentity: {
            version: typeof identity.version === 'number' ? identity.version : 0,
            date: typeof identity.date === 'string' ? identity.date : '',
            issue: typeof identity.issue === 'string' ? identity.issue : '',
            headline: text(identity.headline),
            title: text(identity.title),
            coverHeadline: text(identity.coverHeadline),
            supportingSourceIds: ids,
            status: typeof identity.status === 'string' ? identity.status : 'unknown',
        },
    };
}

/** An unknown view for a missing (legacy) or malformed record — never enqueued. */
function unknownArtworkStatus(source: 'missing' | 'invalid'): ArtworkStatusEvidence {
    return {
        schemaVersion: 1,
        source,
        state: 'unknown',
        retryState: 'unknown',
        nextAction: 'none',
        reasons: [],
        reason: null,
        requested: { cover: false, social: false, cards: 0 },
        accepted: 0,
        withheld: 0,
        attempt: 0,
        maxAttempts: MAX_ARTWORK_ATTEMPTS,
        ageMs: null,
        updatedAt: null,
        dueAt: null,
        parentRunId: null,
        bundleDigest: null,
        reviewerRevision: null,
        deliveryIdentity: null,
    };
}

/** The bounded retry state for an effective artwork state. */
function retryStateOf(state: ArtworkEffectiveState): ArtworkRetryState {
    if (state === 'unknown') return 'unknown';
    if (state === 'complete') return 'none';
    if (state === 'exhausted') return 'exhausted';
    return 'retryable';
}

/** The operator-facing next action for an effective artwork state. */
function nextActionOf(state: ArtworkEffectiveState): ArtworkNextAction {
    if (state === 'partial') return 'reconcile-artwork';
    if (state === 'verifying') return 'verify-artwork';
    if (state === 'exhausted') return 'operator-action';
    return 'none';
}

/**
 * Project one parsed record to the bounded view shared by CLI and Board.
 *
 * Withheld assets always keep the record partial until verified; a record whose attempt count
 * reached its bound reads `exhausted`, requiring operator action. `ageMs` is measured from
 * `updatedAt` against `now`.
 */
export function artworkStatusView(record: ArtworkStatusRecord, now: number): ArtworkStatusEvidence {
    const withheldAssets = record.assets.filter((asset) => !asset.accepted);
    const effective: ArtworkDeliveryState =
        record.state === 'exhausted' || (withheldAssets.length > 0 && record.attempt >= record.maxAttempts)
            ? 'exhausted'
            : record.state === 'verifying'
              ? 'verifying'
              : withheldAssets.length === 0
                ? 'complete'
                : 'partial';
    const reasons: ArtworkReasonEvidence[] = withheldAssets.map((asset) => ({
        group: asset.group,
        asset: asset.key,
        reason: asset.reason ?? 'pending',
    }));
    const updated = Date.parse(record.updatedAt);
    const ageMs = Number.isFinite(updated) ? Math.max(0, now - updated) : null;
    const requested = {
        cover: record.intent.cover,
        social: record.intent.social,
        cards: record.intent.cards.length,
    };
    return {
        schemaVersion: 1,
        source: 'record',
        state: effective,
        retryState: retryStateOf(effective),
        nextAction: nextActionOf(effective),
        reasons,
        reason: reasons[0]?.reason ?? null,
        requested,
        accepted: record.assets.length - withheldAssets.length,
        withheld: withheldAssets.length,
        attempt: record.attempt,
        maxAttempts: record.maxAttempts,
        ageMs,
        updatedAt: record.updatedAt,
        dueAt: effective === 'complete' || effective === 'exhausted' ? null : record.dueAt,
        parentRunId: record.parentRunId,
        bundleDigest: record.bundleDigest,
        reviewerRevision: record.reviewerRevision,
        deliveryIdentity: deliveryIdentityOf(record.deliveryIdentity, record.runDate),
    };
}

/**
 * Parse `4-publish/artwork-status.json` text into the bounded view.
 *
 * Absent text (a legacy edition without the record) answers `unknown` with `source: missing`;
 * malformed or schema-invalid bytes answer `unknown` with `source: invalid`. Neither enqueues.
 */
export function parseArtworkStatusText(
    text: string | undefined,
    now: number = Date.now(),
): { view: ArtworkStatusEvidence; invalid: boolean } {
    if (text === undefined || text.trim() === '') return { view: unknownArtworkStatus('missing'), invalid: false };
    let raw: unknown;
    try {
        raw = JSON.parse(text) as unknown;
    } catch {
        return { view: unknownArtworkStatus('invalid'), invalid: true };
    }
    const parsed = ArtworkStatusRecordSchema.safeParse(raw);
    if (!parsed.success) return { view: unknownArtworkStatus('invalid'), invalid: true };
    return { view: artworkStatusView(parsed.data, now), invalid: false };
}

/**
 * Read one edition's artwork status through the FileSystem seam.
 *
 * A missing file stays `unknown`; an unreadable file stays `unknown` with `source: invalid`.
 */
export async function readArtworkStatus(
    fs: FileSystem,
    workDir: string,
    now: number = Date.now(),
): Promise<ArtworkStatusEvidence> {
    const path = `${workDir}/${ARTWORK_STATUS_REL}`;
    if (!(await fs.exists(path))) return parseArtworkStatusText(undefined, now).view;
    try {
        return parseArtworkStatusText(await fs.readFile(path), now).view;
    } catch {
        return unknownArtworkStatus('invalid');
    }
}

/** Inputs for building the bound record written when the bundle freezes. */
export interface ArtworkStatusSnapshot {
    runDate: string;
    reviewerRevision: string | null;
    deliveryIdentity: ArtworkDeliveryIdentity | null;
    intent: ArtworkIntent;
    assets: ArtworkAsset[];
}

/** Schema of the variants-stage artwork snapshot the freeze binds to the bundle digest. */
export const ArtworkSnapshotSchema = z
    .object({
        runDate: z.string().min(1),
        reviewerRevision: z.string().min(1).nullable(),
        deliveryIdentity: z
            .object({
                runDate: z.string(),
                episodeIdentity: z.unknown(),
            })
            .strict()
            .nullable(),
        intent: ArtworkIntentSchema,
        assets: z.array(ArtworkAssetSchema),
    })
    .strict();

/** Inputs for {@link buildArtworkStatusRecord}. */
export interface BuildArtworkStatusInput {
    snapshot: ArtworkStatusSnapshot;
    parentRunId: string;
    bundleDigest: string;
    now?: number;
    attempt?: number;
    maxAttempts?: number;
}

/**
 * Build the versioned artwork-status record bound to the frozen bundle identity.
 *
 * A new partial record starts at attempt 0 with a durable due time; when every requested asset was
 * accepted it is `complete` with no retry due. The builder is pure so the freeze and retry paths
 * share one state computation.
 */
export function buildArtworkStatusRecord(input: BuildArtworkStatusInput): ArtworkStatusRecord {
    const now = input.now ?? Date.now();
    const stamp = new Date(now).toISOString();
    const attempt = input.attempt ?? 0;
    const maxAttempts = input.maxAttempts ?? MAX_ARTWORK_ATTEMPTS;
    const complete = input.snapshot.assets.every((asset) => asset.accepted);
    const state: ArtworkDeliveryState = complete ? 'complete' : attempt >= maxAttempts ? 'exhausted' : 'partial';
    const dueAt = state === 'partial' ? new Date(now + ARTWORK_RETRY_DELAY_MS).toISOString() : null;
    return {
        schemaVersion: 1,
        runDate: input.snapshot.runDate,
        parentRunId: input.parentRunId,
        bundleDigest: input.bundleDigest,
        reviewerRevision: input.snapshot.reviewerRevision,
        deliveryIdentity: input.snapshot.deliveryIdentity,
        intent: input.snapshot.intent,
        assets: input.snapshot.assets,
        state,
        attempt,
        maxAttempts,
        nextAction: nextActionOf(state),
        dueAt,
        createdAt: stamp,
        updatedAt: stamp,
    };
}

/**
 * Write one artwork-status record atomically (same-directory temp file + rename) under the edition.
 *
 * The write never touches the frozen bundle; an interrupted write leaves the previous record
 * intact instead of a half-written JSON file.
 */
export async function writeArtworkStatus(fs: FileSystem, workDir: string, record: ArtworkStatusRecord): Promise<void> {
    const path = `${workDir}/${ARTWORK_STATUS_REL}`;
    await fs.ensureDir(`${workDir}/4-publish`);
    const temp = `${path}.tmp-${process.pid}-${Date.now()}`;
    await fs.writeFile(temp, `${JSON.stringify(record, null, 2)}\n`);
    await fs.rename(temp, path);
}

/**
 * Only carry a matching artwork binding across a metadata-only bundle rewrite.
 * Unrelated or corrupt evidence stays untouched for repair preflight to report.
 */
export async function rebindArtworkStatus(
    fs: FileSystem,
    workDir: string,
    before: string,
    after: string,
): Promise<void> {
    const path = `${workDir}/${ARTWORK_STATUS_REL}`;
    if (!(await fs.exists(path))) return;
    const text = await fs.readFile(path);
    let raw: unknown;
    try {
        raw = JSON.parse(text);
    } catch {
        return;
    }
    const record = ArtworkStatusRecordSchema.safeParse(raw);
    if (!record.success || record.data.bundleDigest !== createHash('sha256').update(before).digest('hex')) return;
    await writeArtworkStatus(fs, workDir, {
        ...record.data,
        bundleDigest: createHash('sha256').update(after).digest('hex'),
    });
}

/** Render the artwork status as markdown lines for `kk news report` / `kk news digest`. */
export function artworkStatusMarkdown(view: ArtworkStatusEvidence): string[] {
    const lines = [
        '## Artwork',
        '',
        `- state: ${view.state}${view.source === 'missing' ? ' (missing legacy record)' : view.source === 'invalid' ? ' (invalid record)' : ''}`,
        `- next action: ${view.nextAction}`,
        `- retry: ${view.retryState} (attempt ${view.attempt}/${view.maxAttempts})`,
        `- age: ${view.ageMs === null ? 'unknown' : `${Math.round(view.ageMs / 1000)}s`} · updated ${view.updatedAt ?? 'unknown'}`,
        `- due: ${view.dueAt ?? 'none'}`,
    ];
    if (view.parentRunId !== null) lines.push(`- parent: ${view.parentRunId}`);
    if (view.reviewerRevision !== null) lines.push(`- reviewer revision: ${view.reviewerRevision}`);
    if (view.reasons.length === 0) {
        lines.push(`- withheld: none${view.withheld === 0 ? '' : ` (${view.withheld})`}`);
    } else {
        for (const reason of view.reasons) lines.push(`- withheld ${reason.group}/${reason.asset}: ${reason.reason}`);
    }
    return lines;
}
