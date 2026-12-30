/**
 * Interrupted news-launch reconciliation (task 0578, L6 R7, design `daily-review-recovery`
 * § "Host and launch recovery").
 *
 * Recovery classifies an edition attempt BEFORE any reclamation: it re-reads the launch receipt,
 * the edition lock, the 0577 host lease, the Spur attempt status, the 0574 review-policy pin, the
 * frozen bundle, retained completed-work hashes and the publication settlement. Live or ambiguous
 * ownership stops recovery; proven dead attempts keep their reservations and completed hashes.
 *
 * The guarded publication handoff persists a claim before any send and resolves an ambiguous
 * delivery by readback — never by resending uncertain work.
 */
import { createHash } from 'node:crypto';
import { dirname, join, relative } from 'node:path';
import {
    inspectLocalGenerationLease,
    type LocalGenerationLeaseStatus,
    pinnedReviewPolicyConflict,
    readPinnedReviewPolicyRevision,
    reviewPolicyReapproved,
} from '@gobing-ai/kk-core';
import { openStore, resolveStorePath } from '@gobing-ai/kk-store';
import { type FileSystem, type ProcessExecutor, walkDir } from '@gobing-ai/ts-runtime';
import { resolveKkConfigPath } from './invoke';
import { resolveBundlePath } from './publish-matrix';

/** Structured recovery outcome for one news launch/edition attempt. */
export type NewsRecoveryState = 'none' | 'terminal' | 'live' | 'uncertain' | 'resumable' | 'settled' | 'abandoned';

/** How a dead resumable attempt re-enters work: Spur continue, frozen handoff, or linked rerun. */
export type NewsRecoveryStrategy = 'continue' | 'handoff' | 'rerun';

/** A readback verdict over an ambiguous publication delivery. */
export type NewsRecoveryReadback = 'delivered' | 'not-sent' | 'unknown';

/** Ownership evidence re-read under the edition lock (0577 lease + Spur + store lock). */
export interface NewsRecoveryOwnership {
    lock: 'absent' | 'live' | 'expired' | 'foreign';
    lease: LocalGenerationLeaseStatus['state'];
    leaseGroupActive?: boolean;
    spur: string;
    holder?: string;
}

/** Review-policy pin evidence rechecked on recovery (0574). */
export interface NewsRecoveryPolicy {
    pinnedRevision?: string;
    currentRevision?: string;
    approved: boolean;
    conflict?: string;
}

/** Retained completed-work and reservation hashes (never secrets). */
export interface NewsRecoveryHashes {
    selections: string[];
    reservationDigest: string;
    bundleDigest?: string;
    artifacts: string[];
}

/** One window's settlement evidence (`4-publish/settlement.<window>.json`). */
export interface NewsRecoverySettlement {
    window: string;
    path: string;
    marked: boolean;
    unresolved: number;
    parentRunId?: string;
}

/** Durable publication handoff claim (`4-publish/handoff.<window>.json`). */
export interface PublishHandoffClaim {
    schemaVersion: 1;
    window: string;
    parentRunId: string;
    bundleDigest: string;
    state: 'claimed' | 'delivered' | 'settled';
    claimedAt: string;
    attemptRunId?: string;
    readback?: NewsRecoveryReadback;
    finishedAt?: string;
    reason?: string;
}

/** Structured recovery classification returned for one attempt. */
export interface NewsRecoveryClassification {
    workDir: string;
    workflow: string;
    run: string;
    runId: string;
    state: NewsRecoveryState;
    reason: string;
    parentRunId?: string;
    resume?: { strategy: NewsRecoveryStrategy; runId: string };
    ownership: NewsRecoveryOwnership;
    policy: NewsRecoveryPolicy;
    hashes: NewsRecoveryHashes;
    bundle?: { path: string; digest: string; parentRunId?: string };
    settlement: NewsRecoverySettlement[];
    handoff?: PublishHandoffClaim;
    readback?: NewsRecoveryReadback;
}

/** Injectable seams for recovery classification (production defaults wire 0577/0574/Spur). */
export interface NewsRecoverySeams {
    lease?: () => Promise<LocalGenerationLeaseStatus>;
    spurStatus?: (runId: string) => Promise<{ status: string } | null>;
    readback?: (input: { workDir: string; window?: string; parentRunId?: string }) => Promise<NewsRecoveryReadback>;
    policyRevision?: string;
}

/** Inputs for {@link classifyNewsRecovery}. */
export interface ClassifyNewsRecoveryOptions {
    fs: FileSystem;
    workDir: string;
    workflow: string;
    receiptPath?: string;
    storePath?: string;
    now?: () => number;
    run?: string;
    window?: string;
    spawn?: ProcessExecutor;
    spurBin?: string;
    seams?: NewsRecoverySeams;
}

/** Inputs for {@link reconcilePublishHandoff}. */
export interface ReconcilePublishHandoffOptions {
    fs: FileSystem;
    workDir: string;
    window: string;
    parentRunId: string;
    bundleDigest: string;
    /** An explicit bounded retry may resend a not-sent row on the same parent after bundle growth (settle writes `runs`). */
    allowDigestDrift?: boolean;
    now?: () => number;
    readback?: (input: { workDir: string; window?: string; parentRunId?: string }) => Promise<NewsRecoveryReadback>;
}

/** Decision of the guarded publication handoff gate. */
export interface PublishHandoffDecision {
    action: 'launch' | 'settled' | 'blocked';
    claim: PublishHandoffClaim | null;
    reason: string;
}

/** Inputs for {@link completePublishHandoff}. */
export interface CompletePublishHandoffOptions {
    fs: FileSystem;
    workDir: string;
    claim: PublishHandoffClaim;
    runId: string;
    status: string;
    now?: () => number;
}

/** A receipt read back from `4-publish/receipts/*.json`. */
interface PublishReceiptEvidence {
    status?: string;
    effect?: string;
    parentRunId?: string;
    mode?: string;
}

/** Parse a JSON object; malformed or non-object values answer null (never trust malformed evidence). */
async function readJsonObject(fs: FileSystem, path: string): Promise<Record<string, unknown> | null> {
    if (!(await fs.exists(path))) return null;
    try {
        const parsed: unknown = JSON.parse(await fs.readFile(path));
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
        return parsed as Record<string, unknown>;
    } catch {
        return null;
    }
}

function nonEmpty(value: unknown): string | undefined {
    return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

function digest(value: string): string {
    return createHash('sha256').update(value).digest('hex');
}

/** The path of the durable publication handoff claim for one window. */
export function publishHandoffPath(workDir: string, window: string): string {
    return join(workDir, '4-publish', `handoff.${window}.json`);
}

/** Read a handoff claim; malformed records answer null. */
export async function readPublishHandoffClaim(fs: FileSystem, path: string): Promise<PublishHandoffClaim | null> {
    const raw = await readJsonObject(fs, path);
    if (raw === null || raw.schemaVersion !== 1) return null;
    const window = nonEmpty(raw.window);
    const parentRunId = nonEmpty(raw.parentRunId);
    const bundleDigest = nonEmpty(raw.bundleDigest);
    const claimedAt = nonEmpty(raw.claimedAt);
    const state = raw.state;
    if (
        window === undefined ||
        parentRunId === undefined ||
        bundleDigest === undefined ||
        claimedAt === undefined ||
        (state !== 'claimed' && state !== 'delivered' && state !== 'settled')
    ) {
        return null;
    }
    const attemptRunId = nonEmpty(raw.attemptRunId);
    const finishedAt = nonEmpty(raw.finishedAt);
    const reason = nonEmpty(raw.reason);
    return {
        schemaVersion: 1,
        window,
        parentRunId,
        bundleDigest,
        state,
        claimedAt,
        ...(attemptRunId === undefined ? {} : { attemptRunId }),
        ...(raw.readback === 'delivered' || raw.readback === 'not-sent' || raw.readback === 'unknown'
            ? { readback: raw.readback }
            : {}),
        ...(finishedAt === undefined ? {} : { finishedAt }),
        ...(reason === undefined ? {} : { reason }),
    };
}

/** Persist a handoff claim atomically (temp file + rename) before any send. */
export async function writePublishHandoffClaim(
    fs: FileSystem,
    path: string,
    claim: PublishHandoffClaim,
): Promise<void> {
    await fs.ensureDir(dirname(path));
    const temp = `${path}.tmp-${process.pid}-${Date.now()}`;
    await fs.writeFile(temp, `${JSON.stringify(claim, null, 2)}\n`);
    await fs.rename(temp, path);
}

/** Read the structured settlement evidence for a news run (0578 → 0579). */
export async function readPublishSettlement(fs: FileSystem, workDir: string): Promise<NewsRecoverySettlement[]> {
    const dir = join(workDir, '4-publish');
    if (!(await fs.exists(dir))) return [];
    let entries: string[];
    try {
        entries = await fs.readDir(dir);
    } catch {
        return [];
    }
    const settlements: NewsRecoverySettlement[] = [];
    for (const name of entries.filter((entry) => entry.startsWith('settlement.') && entry.endsWith('.json')).sort()) {
        const path = join(dir, name);
        const parsed = await readJsonObject(fs, path);
        if (parsed === null) continue;
        const window = nonEmpty(parsed.window) ?? name.slice('settlement.'.length, -'.json'.length);
        const parentRunId = nonEmpty(parsed.parentRunId);
        settlements.push({
            window,
            path,
            marked: parsed.marked === true,
            unresolved: Array.isArray(parsed.unresolved) ? parsed.unresolved.length : 0,
            ...(parentRunId === undefined ? {} : { parentRunId }),
        });
    }
    return settlements;
}

async function readPublishReceipts(
    fs: FileSystem,
    workDir: string,
    parentRunId: string | undefined,
): Promise<PublishReceiptEvidence[]> {
    const dir = join(workDir, '4-publish', 'receipts');
    if (!(await fs.exists(dir))) return [];
    let entries: string[];
    try {
        entries = await fs.readDir(dir);
    } catch {
        return [];
    }
    const receipts: PublishReceiptEvidence[] = [];
    for (const name of entries.filter((entry) => entry.endsWith('.json')).sort()) {
        const parsed = await readJsonObject(fs, join(dir, name));
        if (parsed === null || parsed.dummy === true) continue;
        const receiptParent = nonEmpty(parsed.parentRunId);
        if (parentRunId !== undefined && receiptParent !== undefined && receiptParent !== parentRunId) continue;
        const status = nonEmpty(parsed.status);
        const effect = nonEmpty(parsed.effect);
        const mode = nonEmpty(parsed.mode);
        receipts.push({
            ...(status === undefined ? {} : { status }),
            ...(effect === undefined ? {} : { effect }),
            ...(receiptParent === undefined ? {} : { parentRunId: receiptParent }),
            ...(mode === undefined ? {} : { mode }),
        });
    }
    return receipts;
}

/** Local delivery evidence from settlement/receipts/claim; ambiguous absent evidence answers unknown. */
async function localPublishReadback(
    fs: FileSystem,
    workDir: string,
    window: string | undefined,
    parentRunId: string | undefined,
): Promise<NewsRecoveryReadback> {
    const settlements = await readPublishSettlement(fs, workDir);
    const settled = settlements.some(
        (entry) => entry.marked && (window === undefined || window === '' || entry.window === window),
    );
    if (settled) return 'delivered';
    const claim =
        window === undefined || window === ''
            ? null
            : await readPublishHandoffClaim(fs, publishHandoffPath(workDir, window));
    if (claim?.state === 'settled' || claim?.state === 'delivered') return 'delivered';
    const receipts = await readPublishReceipts(fs, workDir, parentRunId);
    if (receipts.some((receipt) => receipt.status === 'succeeded' || receipt.effect === 'confirmed'))
        return 'delivered';
    if (receipts.some((receipt) => receipt.status === 'uncertain' || receipt.effect === 'unknown')) return 'unknown';
    if (receipts.length > 0 && receipts.every((receipt) => receipt.status === 'failed' && receipt.effect === 'none')) {
        return 'not-sent';
    }
    if (claim === null) return 'not-sent';
    // A claim without any receipt is only proven not-sent when the publish attempt never launched
    // (no receipt or a preflight `refused` one); a `running` attempt could have dispatched mid-send.
    if (window === undefined || window === '') return 'unknown';
    const launched = await readJsonObject(fs, join(workDir, '4-publish', `schedule-receipt.${window}.json`));
    const launchStatus = nonEmpty(launched?.status);
    return launchStatus === undefined || launchStatus === 'refused' ? 'not-sent' : 'unknown';
}

async function retainedArtifacts(fs: FileSystem, workDir: string): Promise<{ hashes: string[]; refusal?: string }> {
    if (!(await fs.exists(workDir))) return { hashes: [] };
    let files: string[];
    try {
        files = await walkDir(workDir, fs);
    } catch {
        return { hashes: [] };
    }
    const hashes: string[] = [];
    let refusal: string | undefined;
    for (const file of files) {
        const rel = relative(workDir, file).split('\\').join('/');
        const base = rel.split('/').at(-1) ?? rel;
        if (
            base.startsWith('schedule-receipt') ||
            base.startsWith('handoff.') ||
            base.startsWith('.kk-board-owner') ||
            base.endsWith('.log')
        ) {
            continue;
        }
        const text = await fs.readFile(file);
        if (base.endsWith('duration-refusal.json') || base.endsWith('floor-refusal.json')) {
            refusal ??= `existing gate refusal retained: ${rel}`;
        }
        if (base.endsWith('safety-verdict.status') && text.trim().startsWith('refuse')) {
            refusal ??= `existing safety refusal retained: ${rel}`;
        }
        if (base.endsWith('.json') || base.endsWith('.status') || base === 'run-report.summary.txt') {
            hashes.push(`${rel}:${digest(text)}`);
        }
    }
    return { hashes: hashes.sort(), ...(refusal === undefined ? {} : { refusal }) };
}

async function defaultSpurStatus(
    spawn: ProcessExecutor,
    spurBin: string,
    runId: string,
): Promise<{ status: string } | null> {
    const result = await spawn.run({
        command: spurBin,
        args: ['--no-logo', 'workflow', 'trace', runId, '--json'],
        timeout: 15_000,
    });
    if (result.exitCode !== 0) {
        const message = result.stderr.trim() || result.stdout.trim();
        if (result.outcome === 'exit' && result.exitCode === 1 && message === `Run not found: ${runId}`) return null;
        throw new Error('Spur trace unavailable');
    }
    const parsed = JSON.parse(result.stdout) as { run?: { status?: unknown } };
    const status = nonEmpty(parsed.run?.status);
    if (status === undefined || !['running', 'paused', 'interrupted', 'done', 'failed'].includes(status)) {
        throw new Error('Unrecognized Spur trace status');
    }
    return { status };
}

function emptyClassification(
    workDir: string,
    workflow: string,
    run: string,
    runId: string,
    state: NewsRecoveryState,
    reason: string,
): NewsRecoveryClassification {
    return {
        workDir,
        workflow,
        run,
        runId,
        state,
        reason,
        ownership: { lock: 'absent', lease: 'absent', spur: 'absent' },
        policy: { approved: false },
        hashes: { selections: [], reservationDigest: digest('[]'), artifacts: [] },
        settlement: [],
    };
}

/**
 * Classify one news launch/edition attempt from its durable evidence. Re-reads the receipt, lock,
 * 0577 host lease, Spur attempt, 0574 policy pin, bundle, retained hashes and settlement.
 */
export async function classifyNewsRecovery(options: ClassifyNewsRecoveryOptions): Promise<NewsRecoveryClassification> {
    const { fs, workDir, workflow } = options;
    const receiptPath = options.receiptPath ?? join(workDir, 'schedule-receipt.json');
    const receipt = await readJsonObject(fs, receiptPath);
    const run = options.run ?? nonEmpty(receipt?.run) ?? '';
    const runId = nonEmpty(receipt?.runId) ?? '';
    const status = nonEmpty(receipt?.status) ?? '';
    if (receipt === null || nonEmpty(receipt.workflow) !== workflow || runId === '' || run === '' || status === '') {
        return emptyClassification(workDir, workflow, run, runId, 'none', 'no matching launch receipt');
    }

    const bundlePath = await resolveBundlePath(fs, workDir);
    const bundleRaw = (await fs.exists(bundlePath)) ? await fs.readFile(bundlePath) : null;
    let bundle: NewsRecoveryClassification['bundle'];
    let corruptBundle: string | undefined;
    if (bundleRaw !== null) {
        try {
            const parsed = JSON.parse(bundleRaw) as unknown;
            const record =
                typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
                    ? (parsed as Record<string, unknown>)
                    : {};
            const bundleParent = nonEmpty(record.parentRunId) ?? nonEmpty(record.runId);
            bundle = {
                path: bundlePath,
                digest: digest(bundleRaw),
                ...(bundleParent === undefined ? {} : { parentRunId: bundleParent }),
            };
        } catch {
            corruptBundle = 'bundle file is not valid JSON; refusing to classify as resumable';
        }
    }
    const parentRunId = nonEmpty(receipt.parentRunId) ?? bundle?.parentRunId ?? runId;

    const artifacts = await retainedArtifacts(fs, workDir);
    const settlement = await readPublishSettlement(fs, workDir);
    const window = options.window === '' ? undefined : options.window;
    const handoffPath = window === undefined ? undefined : publishHandoffPath(workDir, window);
    const handoff =
        handoffPath === undefined ? undefined : ((await readPublishHandoffClaim(fs, handoffPath)) ?? undefined);
    const receipts = await readPublishReceipts(fs, workDir, parentRunId);

    const storePath = options.storePath ?? (await resolveStorePath(resolveKkConfigPath()));
    let lock: NewsRecoveryOwnership['lock'] = 'absent';
    let holder: string | undefined;
    let selections: string[] = [];
    let storeError: string | undefined;
    try {
        const store = await openStore({ path: storePath });
        try {
            const claim = await store.locks.current(`${workflow}-${run}`);
            if (claim !== undefined) {
                const unexpired = claim.acquiredAt + claim.ttlMs > (options.now ?? (() => Date.now()))();
                holder = claim.ownerRun;
                lock = claim.ownerRun === runId ? (unexpired ? 'live' : 'expired') : unexpired ? 'foreign' : 'expired';
            }
            selections = (await store.selections.listByRun(runId))
                .filter((row) => row.status === 'selected')
                .map((row) => row.itemId)
                .sort();
        } finally {
            await store.close();
        }
    } catch (error) {
        storeError = error instanceof Error ? error.message : String(error);
    }

    let lease: LocalGenerationLeaseStatus;
    try {
        lease = await (options.seams?.lease ?? (() => inspectLocalGenerationLease()))();
    } catch {
        lease = { leasePath: '', state: 'unknown' };
    }

    const spurFn =
        options.seams?.spurStatus ??
        (options.spawn === undefined
            ? undefined
            : (id: string) => defaultSpurStatus(options.spawn as ProcessExecutor, options.spurBin ?? 'spur', id));
    // A new launcher receipt can still own the original Spur attempt after a continuation.
    const recovery = receipt.recovery;
    const prior =
        typeof recovery === 'object' && recovery !== null && 'resume' in recovery ? recovery.resume : undefined;
    const continuedId =
        typeof prior === 'object' &&
        prior !== null &&
        'strategy' in prior &&
        prior.strategy === 'continue' &&
        'runId' in prior
            ? nonEmpty(prior.runId)
            : undefined;
    const attemptId = continuedId ?? runId;
    let spurStatus = 'absent';
    let spurUncertain = false;
    if (spurFn !== undefined) {
        try {
            const answer = await spurFn(attemptId);
            spurStatus = answer === null ? 'absent' : answer.status;
        } catch {
            spurStatus = 'unknown';
            spurUncertain = true;
        }
    }

    const currentRevision = options.seams?.policyRevision;
    let policy: NewsRecoveryPolicy = { approved: false };
    if (currentRevision !== undefined && currentRevision !== '') {
        const pinnedRevision = readPinnedReviewPolicyRevision(workDir);
        const approved =
            pinnedRevision === undefined ||
            pinnedRevision === currentRevision ||
            reviewPolicyReapproved(workDir, currentRevision);
        const conflict = pinnedReviewPolicyConflict(workDir, { revision: currentRevision });
        policy = {
            approved,
            ...(pinnedRevision === undefined ? {} : { pinnedRevision }),
            currentRevision,
            ...(conflict === undefined ? {} : { conflict }),
        };
    }

    const ownership: NewsRecoveryOwnership = {
        lock,
        lease: lease.state,
        ...(lease.groupActive === undefined ? {} : { leaseGroupActive: lease.groupActive }),
        spur: spurStatus,
        ...(holder === undefined ? {} : { holder }),
    };
    const hashes: NewsRecoveryHashes = {
        selections,
        reservationDigest: digest(JSON.stringify(selections)),
        artifacts: artifacts.hashes,
        ...(bundle === undefined ? {} : { bundleDigest: bundle.digest }),
    };
    const direct = (state: NewsRecoveryState, reason: string, extra: Partial<NewsRecoveryClassification> = {}) => ({
        workDir,
        workflow,
        run,
        runId,
        state,
        reason,
        parentRunId,
        ownership,
        policy,
        hashes,
        settlement,
        ...(bundle === undefined ? {} : { bundle }),
        ...(handoff === undefined ? {} : { handoff }),
        ...extra,
    });

    if (status !== 'running' && status !== 'incomplete') {
        return direct('terminal', `receipt already ${status}`);
    }
    if (lock === 'live' || lease.state === 'held' || spurStatus === 'running') {
        const owner =
            lock === 'live' ? 'edition lock' : lease.state === 'held' ? 'local-generation lease' : 'Spur attempt';
        return direct('live', `live owner holds the ${owner}`);
    }
    if (storeError !== undefined) return direct('uncertain', `store unavailable: ${storeError}`);
    if (lease.state === 'unknown' || (lease.state === 'dead' && lease.groupActive === true)) {
        return direct('uncertain', `ambiguous local-generation lease ownership (${lease.reason ?? lease.state})`);
    }
    if (spurUncertain) return direct('uncertain', 'Spur attempt status is uncertain');
    if (corruptBundle !== undefined) return direct('uncertain', corruptBundle);
    if (policy.conflict !== undefined) {
        return direct(
            'uncertain',
            `visual review policy changed from pinned revision ${policy.pinnedRevision ?? 'unknown'} to ${policy.currentRevision ?? 'unknown'}; explicit reapproval required`,
        );
    }
    const settled = settlement.some((entry) => entry.marked && (window === undefined || entry.window === window));
    if (settled) return direct('settled', `settlement recorded${window === undefined ? '' : ` for ${window}`}`);
    if (artifacts.refusal !== undefined) return direct('abandoned', artifacts.refusal);

    let readback: NewsRecoveryReadback | undefined;
    const deliveryConfirmed = receipts.some(
        (receipt) => receipt.status === 'succeeded' || receipt.effect === 'confirmed',
    );
    const publishAttempt = workflow === 'kk-publish';
    if (
        !deliveryConfirmed &&
        (handoff !== undefined || (publishAttempt && (receipts.length > 0 || bundle !== undefined)))
    ) {
        const readbackFn =
            options.seams?.readback ??
            ((input: { workDir: string; window?: string; parentRunId?: string }) =>
                localPublishReadback(fs, input.workDir, input.window, input.parentRunId));
        try {
            readback = await readbackFn({
                workDir,
                ...(window === undefined ? {} : { window }),
                parentRunId,
            });
        } catch {
            readback = 'unknown';
        }
        if (readback === 'unknown') {
            return direct('uncertain', 'ambiguous publication delivery: readback required before any repeat', {
                readback,
            });
        }
    }

    if (bundle !== undefined && !publishAttempt) {
        return direct('resumable', 'frozen bundle retained for the guarded publication handoff', {
            ...(readback === undefined ? {} : { readback }),
            resume: { strategy: 'handoff', runId },
        });
    }
    if (spurStatus === 'paused' || spurStatus === 'interrupted') {
        return direct('resumable', `Spur attempt ${spurStatus}; resume validated steps`, {
            ...(readback === undefined ? {} : { readback }),
            resume: { strategy: 'continue', runId: attemptId },
        });
    }
    if (bundle !== undefined) {
        return direct('resumable', 'frozen bundle retained for the guarded publication handoff', {
            ...(readback === undefined ? {} : { readback }),
            resume: { strategy: 'handoff', runId },
        });
    }
    if (artifacts.hashes.length > 0) {
        return direct('resumable', 'completed work retained; link a new attempt', {
            ...(readback === undefined ? {} : { readback }),
            resume: { strategy: 'rerun', runId },
        });
    }
    return direct('abandoned', `abandoned launch: no live lock, lease or attempt for ${workflow}-${run}`);
}

/**
 * Guard the publication handoff: persist a claim before any send, reconcile a prior ambiguous
 * delivery by readback (never resend), and report a settled window without relaunching.
 */
export async function reconcilePublishHandoff(
    options: ReconcilePublishHandoffOptions,
): Promise<PublishHandoffDecision> {
    const { fs, workDir, window, parentRunId, bundleDigest } = options;
    const now = options.now ?? (() => Date.now());
    const path = publishHandoffPath(workDir, window);
    const existing = await readPublishHandoffClaim(fs, path);
    const settlements = await readPublishSettlement(fs, workDir);
    const settled = settlements.some((entry) => entry.window === window && entry.marked);
    const stamp = new Date(now()).toISOString();
    const write = (claim: PublishHandoffClaim): Promise<void> => writePublishHandoffClaim(fs, path, claim);

    if (settled) {
        const claim: PublishHandoffClaim = {
            ...(existing ?? {
                schemaVersion: 1 as const,
                window,
                parentRunId,
                bundleDigest,
                claimedAt: stamp,
            }),
            state: 'settled',
            finishedAt: stamp,
            reason: `window ${window} already settled`,
        };
        await write(claim);
        return { action: 'settled', claim, reason: `publication handoff for ${window} is already settled` };
    }
    if (existing === null) {
        const claim: PublishHandoffClaim = {
            schemaVersion: 1,
            window,
            parentRunId,
            bundleDigest,
            state: 'claimed',
            claimedAt: stamp,
        };
        await write(claim);
        return { action: 'launch', claim, reason: `publication handoff claim persisted for ${window} before send` };
    }
    if (
        existing.parentRunId !== parentRunId ||
        (existing.bundleDigest !== bundleDigest && options.allowDigestDrift !== true)
    ) {
        return {
            action: 'blocked',
            claim: existing,
            reason: `publication handoff claim for ${window} belongs to another bundle (${existing.parentRunId}/${existing.bundleDigest.slice(0, 12)}); refusing to resend`,
        };
    }
    const readbackFn =
        options.readback ??
        ((input: { workDir: string; window?: string; parentRunId?: string }) =>
            localPublishReadback(fs, input.workDir, input.window, input.parentRunId));
    const readback = await readbackFn({ workDir, window, parentRunId });
    if (readback === 'unknown') {
        await write({
            ...existing,
            readback,
            reason: `ambiguous delivery for ${window}; readback required before repeat`,
        });
        return {
            action: 'blocked',
            claim: existing,
            reason: `ambiguous publication delivery for ${window}: readback required before any repeat`,
        };
    }
    const delivered = readback === 'delivered';
    const claim: PublishHandoffClaim = {
        ...existing,
        state: delivered ? 'delivered' : 'claimed',
        readback,
        ...(delivered ? { finishedAt: stamp } : {}),
        reason: delivered
            ? `window ${window} delivery reconciled by readback; settle without resending`
            : `window ${window} delivery proven not sent; guarded handoff may send once`,
    };
    await write(claim);
    return { action: 'launch', claim, reason: claim.reason ?? `publication handoff ready for ${window}` };
}

/** Record the outcome of one guarded publish attempt on its handoff claim. */
export async function completePublishHandoff(options: CompletePublishHandoffOptions): Promise<PublishHandoffClaim> {
    const stamp = new Date((options.now ?? (() => Date.now()))()).toISOString();
    const settlements = await readPublishSettlement(options.fs, options.workDir);
    const settled = settlements.some((entry) => entry.window === options.claim.window && entry.marked);
    const updated: PublishHandoffClaim = {
        ...options.claim,
        attemptRunId: options.runId,
        ...(settled ? { state: 'settled' as const, finishedAt: stamp } : {}),
        ...(options.claim.state === 'delivered' && !settled ? { finishedAt: stamp } : {}),
        reason: settled
            ? `window ${options.claim.window} settled after guarded handoff`
            : (options.claim.reason ?? `guarded handoff attempt exited ${options.status}`),
    };
    await writePublishHandoffClaim(options.fs, publishHandoffPath(options.workDir, options.claim.window), updated);
    return updated;
}
