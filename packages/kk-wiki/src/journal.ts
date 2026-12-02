import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { createNodeFileSystem, type FileSystem } from '@gobing-ai/ts-runtime';
import { acquireVaultLock, sha256Hex, vaultMetaDir } from './recovery';

/**
 * Vault-local durable input and attempt journal (ADR-063, docs/design/kk-wiki-workspace.md §§2, 4).
 *
 * Persists immutable capture payloads under `.kk/wiki/inputs/<inputId>/<captureId>` before
 * recording `received` in `.kk/wiki/events.jsonl`. Full source bodies and credentials never enter
 * journal events or `content/log.md`.
 */

/** Reduced lifecycle states of one wiki input. */
export type InputStatus =
    | 'received'
    | 'normalizing'
    | 'queued'
    | 'proposing'
    | 'awaiting-review'
    | 'applying'
    | 'completed'
    | 'failed'
    | 'rejected'
    | 'conflicted';

/** One canonical page revision affected by an input or operation. */
export interface PageRevisionRef {
    path: string;
    sha256: string;
}

/** One append-only event in `.kk/wiki/events.jsonl`. */
export interface WikiEvent {
    version: 1;
    eventId: string;
    at: string;
    inputId: string;
    snapshotId?: string;
    attemptId?: string;
    operationId?: string;
    kind: string;
    data: Record<string, unknown>;
}

/** One processing attempt reduced from journal events. */
export interface InputAttemptRecord {
    attemptId: string;
    status: InputStatus;
    snapshotId?: string;
    operationId?: string;
    proposalId?: string;
    error?: string;
    startedAt: string;
    updatedAt: string;
}

/** Reduced durable history for one `inputId`. */
export interface InputRecord {
    inputId: string;
    originType: 'url' | 'text' | 'file';
    originSummary: string;
    status: InputStatus;
    captureIds: string[];
    snapshotIds: string[];
    latestSnapshotId?: string;
    attempts: InputAttemptRecord[];
    affectedPages: PageRevisionRef[];
    appliedProposalKeys: string[];
    staleReviewFlagged: boolean;
    updatedAt: string;
}

/** Result of `captureWikiInput` — `snapshotId` is intentionally absent until normalization. */
export interface CaptureInputResult {
    inputId: string;
    captureId: string;
    attemptId: string;
    status: 'received';
    payloadPath: string;
    duplicateOrigin: boolean;
}

/** Result of reading `.kk/wiki/events.jsonl`. */
export interface ReadJournalResult {
    events: WikiEvent[];
    warnings: string[];
}

/** Canonicalize origin and derive a stable `inputId` (preserving meaningful URL query params). */
export function deriveInputId(
    type: 'url' | 'text' | 'file',
    source: string,
): { inputId: string; originSummary: string } {
    if (type === 'url') {
        const parsed = new URL(source.trim());
        parsed.hash = '';
        // URL constructor lowercases scheme and host while preserving path and query parameters.
        const canonical = parsed.toString();
        return { inputId: `in_${sha256Hex(`url:${canonical}`).slice(0, 16)}`, originSummary: canonical };
    }
    if (type === 'file') {
        const digest = sha256Hex(`file:${source.trim()}`).slice(0, 16);
        return { inputId: `in_${digest}`, originSummary: `file:${source.trim().slice(0, 12)}` };
    }
    const normalized = source.replace(/\r\n/g, '\n');
    const digest = sha256Hex(`text:${normalized}`).slice(0, 16);
    return { inputId: `in_${digest}`, originSummary: `text:${digest} (${normalized.length} chars)` };
}

/** Path to the vault-local JSONL event journal. */
export function journalPath(vaultRoot: string): string {
    return join(vaultMetaDir(vaultRoot), 'events.jsonl');
}

/** Append one durable event to `.kk/wiki/events.jsonl` under the vault lock. */
export async function appendWikiEvent(options: {
    vaultRoot: string;
    event: Omit<WikiEvent, 'version' | 'eventId' | 'at'> & { eventId?: string; at?: string };
    owner?: string;
    fileSystem?: FileSystem;
}): Promise<WikiEvent> {
    const fs = options.fileSystem ?? createNodeFileSystem();
    const record: WikiEvent = {
        version: 1,
        eventId: options.event.eventId ?? randomUUID(),
        at: options.event.at ?? new Date().toISOString(),
        inputId: options.event.inputId,
        ...(options.event.snapshotId !== undefined ? { snapshotId: options.event.snapshotId } : {}),
        ...(options.event.attemptId !== undefined ? { attemptId: options.event.attemptId } : {}),
        ...(options.event.operationId !== undefined ? { operationId: options.event.operationId } : {}),
        kind: options.event.kind,
        data: options.event.data,
    };
    const lock = await acquireVaultLock(options.vaultRoot, options.owner ?? 'kk:journal', record.eventId, fs);
    try {
        await fs.ensureDir(vaultMetaDir(options.vaultRoot));
        await fs.appendFile(journalPath(options.vaultRoot), `${JSON.stringify(record)}\n`);
        return record;
    } finally {
        await lock.release();
    }
}

/** Read `.kk/wiki/events.jsonl`, tolerating only an incomplete trailing line; mid-file corruption throws. */
export async function readWikiEvents(
    vaultRoot: string,
    fileSystem: FileSystem = createNodeFileSystem(),
): Promise<ReadJournalResult> {
    const path = journalPath(vaultRoot);
    if (!(await fileSystem.exists(path))) return { events: [], warnings: [] };
    const raw = await fileSystem.readFile(path);
    const lines = raw.split('\n');
    const events: WikiEvent[] = [];
    const warnings: string[] = [];

    for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i] ?? '';
        if (line.trim() === '') continue;
        const isLastNonEmpty = lines.slice(i + 1).every((rest) => rest.trim() === '');
        try {
            const parsed = JSON.parse(line) as WikiEvent;
            if (parsed.version !== 1 || typeof parsed.inputId !== 'string' || typeof parsed.kind !== 'string') {
                throw new Error('invalid WikiEvent shape');
            }
            events.push(parsed);
        } catch (error) {
            if (isLastNonEmpty && !raw.endsWith('\n')) {
                warnings.push(`ignored incomplete trailing journal record at line ${i + 1}`);
                continue;
            }
            const msg = error instanceof Error ? error.message : String(error);
            throw new Error(`corrupt journal record at ${path}:${i + 1}: ${msg}`);
        }
    }
    return { events, warnings };
}

/** Durably persist a URL or text input payload before recording `received` in the journal. */
export async function captureWikiInput(options: {
    vaultRoot: string;
    type: 'url' | 'text';
    source: string;
    fileSystem?: FileSystem;
}): Promise<CaptureInputResult> {
    const fs = options.fileSystem ?? createNodeFileSystem();
    const { inputId, originSummary } = deriveInputId(options.type, options.source);
    const captureId = `cap_${randomUUID().slice(0, 12)}`;
    const attemptId = `att_${randomUUID().slice(0, 12)}`;
    const existing = reduceWikiInputs((await readWikiEvents(options.vaultRoot, fs)).events);
    const duplicateOrigin = existing.has(inputId);

    const payloadDir = join(vaultMetaDir(options.vaultRoot), 'inputs', inputId);
    const payloadPath = join(payloadDir, captureId);
    await fs.ensureDir(payloadDir);
    const payloadEnvelope = JSON.stringify({
        version: 1,
        inputId,
        captureId,
        type: options.type,
        capturedAt: new Date().toISOString(),
        source: options.source,
    });
    await fs.writeFile(payloadPath, `${payloadEnvelope}\n`);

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
                originType: options.type,
                originSummary,
                payloadDigest: sha256Hex(options.source),
            },
        },
    });

    return { inputId, captureId, attemptId, status: 'received', payloadPath, duplicateOrigin };
}

const VALID_STATUSES = new Set<InputStatus>([
    'received',
    'normalizing',
    'queued',
    'proposing',
    'awaiting-review',
    'applying',
    'completed',
    'failed',
    'rejected',
    'conflicted',
]);

/** Deterministically fold journal events into per-input durable records. */
export function reduceWikiInputs(events: WikiEvent[]): Map<string, InputRecord> {
    const map = new Map<string, InputRecord>();

    for (const event of events) {
        if (event.kind.startsWith('computation.')) continue;
        let record = map.get(event.inputId);
        if (record === undefined) {
            record = {
                inputId: event.inputId,
                originType:
                    event.data.originType === 'url' ? 'url' : event.data.originType === 'file' ? 'file' : 'text',
                originSummary: typeof event.data.originSummary === 'string' ? event.data.originSummary : event.inputId,
                status: 'received',
                captureIds: [],
                snapshotIds: [],
                attempts: [],
                affectedPages: [],
                appliedProposalKeys: [],
                staleReviewFlagged: false,
                updatedAt: event.at,
            };
            map.set(event.inputId, record);
        }

        record.updatedAt = event.at;
        if (typeof event.data.captureId === 'string' && !record.captureIds.includes(event.data.captureId)) {
            record.captureIds.push(event.data.captureId);
        }
        if (event.snapshotId !== undefined) {
            const isNewSnapshot = !record.snapshotIds.includes(event.snapshotId);
            if (isNewSnapshot) {
                if (record.snapshotIds.length > 0 && record.affectedPages.length > 0) {
                    record.staleReviewFlagged = true;
                }
                record.snapshotIds.push(event.snapshotId);
            }
            record.latestSnapshotId = event.snapshotId;
        }

        if (VALID_STATUSES.has(event.kind as InputStatus)) {
            record.status = event.kind as InputStatus;
        }

        if (event.attemptId !== undefined) {
            let attempt = record.attempts.find((a) => a.attemptId === event.attemptId);
            if (attempt === undefined) {
                attempt = {
                    attemptId: event.attemptId,
                    status: record.status,
                    startedAt: event.at,
                    updatedAt: event.at,
                };
                record.attempts.push(attempt);
            }
            attempt.status = record.status;
            attempt.updatedAt = event.at;
            if (event.snapshotId !== undefined) attempt.snapshotId = event.snapshotId;
            if (event.operationId !== undefined) attempt.operationId = event.operationId;
            if (typeof event.data.proposalId === 'string') attempt.proposalId = event.data.proposalId;
            if (typeof event.data.error === 'string') attempt.error = event.data.error;
        }

        if (Array.isArray(event.data.affectedPages)) {
            for (const raw of event.data.affectedPages) {
                if (typeof raw === 'object' && raw !== null) {
                    const item = raw as Record<string, unknown>;
                    if (typeof item.path === 'string' && typeof item.sha256 === 'string') {
                        const existingIdx = record.affectedPages.findIndex((p) => p.path === item.path);
                        const ref: PageRevisionRef = { path: item.path, sha256: item.sha256 };
                        if (existingIdx >= 0) record.affectedPages[existingIdx] = ref;
                        else record.affectedPages.push(ref);
                    }
                }
            }
        }

        if (typeof event.data.proposalKey === 'string' && event.kind === 'completed') {
            if (!record.appliedProposalKeys.includes(event.data.proposalKey)) {
                record.appliedProposalKeys.push(event.data.proposalKey);
            }
        }
    }

    return map;
}

/** Rebuild a human-readable `content/log.md` projection from reduced input records. */
export function renderLogProjection(records: InputRecord[]): string {
    const lines = [
        '# Wiki Input Log',
        '',
        'Rebuilt from `.kk/wiki/events.jsonl`. Excludes transient prompts and private source bodies.',
        '',
    ];
    const sorted = [...records].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    for (const rec of sorted) {
        const snap = rec.latestSnapshotId ?? 'pending';
        const stale = rec.staleReviewFlagged ? ' [stale-source-review]' : '';
        lines.push(
            `- \`${rec.inputId}\` (${rec.originType}) — **${rec.status}**${stale} · snapshot: \`${snap}\` · attempts: ${rec.attempts.length} · pages: ${rec.affectedPages.length} (${rec.updatedAt})`,
        );
    }
    return `${lines.join('\n')}\n`;
}
