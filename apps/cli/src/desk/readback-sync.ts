import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { DeskStore } from '@gobing-ai/kk-store';
import { createNodeFileSystem, type FileSystem } from '@gobing-ai/ts-runtime';
import { canonicalPlatformId } from './channels';
import { type DeskAccountImporter, type ImporterProbe, type SyncResult, syncAccount } from './importers';

/**
 * The batch platform-feedback readback runner (0561 R2, ADR-069).
 *
 * One Bot Fetch run syncs either a single `(platform, handle)` or every connected account through the
 * existing {@link syncAccount} importer seam (argv-only, no shell). Each run writes a self-contained
 * directory under `<worksDir>/kk-desk/readback-runs/<runId>/` so the Run Inspector (0557) discovers
 * it as a `fetch` run without any extra registry:
 *
 * - `run.json` — run summary (`category: 'fetch'`, `workflow: 'desk-readback'`, status, accounts);
 * - `step-timing.json` — one JSON object per line (`step`, `startedAt`, `endedAt`, `exitCode`);
 * - `<platform>-<handle>.raw.json` — the bounded per-account fetch summary/error.
 */

/** The `workflow` value every Bot Fetch run records (the Run Inspector maps the directory to `fetch`). */
export const READBACK_WORKFLOW = 'desk-readback';

/** Longest failure reason a raw artifact or run summary keeps, so every artifact stays inspector-bounded. */
export const MAX_READBACK_REASON_CHARS = 600;

/** A refusal the CLI and Board map straight to a 400 (`kk.desk.readback.target`, ...). */
export class ReadbackSyncError extends Error {
    readonly code: string;

    constructor(code: string, message: string) {
        super(message);
        this.name = 'ReadbackSyncError';
        this.code = code;
    }
}

/** One connected account synced inside a Bot Fetch run. */
export interface ReadbackAccountResult {
    platform: string;
    handle: string;
    importer: string;
    available: boolean;
    inserted: number;
    updated: number;
    posts: number;
    reason?: string;
    /** True when the fetch threw (a real failure, not just an unconfigured probe miss). */
    error?: true;
    /** The waterfall step id (`fetch:<platform>:<handle>`). */
    step: string;
    /** `runDir`-relative raw artifact filename. */
    artifact: string;
    startedAt: string;
    endedAt: string;
    durationMs: number;
}

/** What one batch readback run did. */
export interface ReadbackSyncResult {
    runId: string;
    status: 'succeeded' | 'failed';
    results: ReadbackAccountResult[];
    /** Absolute `<worksDir>/kk-desk/readback-runs/<runId>`. */
    artifactDir: string;
}

/** Options for {@link syncDeskReadback}. */
export interface ReadbackSyncOptions {
    store: DeskStore;
    /** The resolved works root; the run directory lands under `<worksDir>/kk-desk/readback-runs/`. */
    worksDir: string;
    /** The account importer (`botReadbackImporter` over `readback.json` in the CLI and Board). */
    importer: DeskAccountImporter;
    fs?: FileSystem;
    /** Sync every account in `desk_accounts`; exclusive with `platform`/`handle`. */
    all?: boolean;
    platform?: string;
    handle?: string;
    /** Clock seam; tests pin it. */
    now?: () => Date;
    /** Short id seam for the run id; tests pin it. */
    shortId?: () => string;
}

/** One resolved sync target. */
interface ReadbackTarget {
    platform: string;
    handle: string;
}

/** `YYYYMMDDTHHMMSSZ` — filename-safe and sortable. */
function stamp(at: Date): string {
    return at
        .toISOString()
        .replace(/[-:]/g, '')
        .replace(/\.\d{3}Z$/, 'Z');
}

/** A handle safe to place in an artifact filename: one segment, no traversal, bounded. */
function safeHandle(handle: string): string {
    const cleaned = handle.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '');
    return cleaned === '' ? 'account' : cleaned.slice(0, 80);
}

/** Bound a failure reason so a runaway stderr cannot bloat the artifact. */
function boundedReason(reason: string | undefined): string | undefined {
    if (reason === undefined) return undefined;
    return reason.length > MAX_READBACK_REASON_CHARS ? `${reason.slice(0, MAX_READBACK_REASON_CHARS)}…` : reason;
}

async function writeJsonFile(fs: FileSystem, path: string, value: unknown): Promise<void> {
    await fs.writeFile(path, `${JSON.stringify(value, null, 2)}\n`);
}

/** Resolve the run's targets: one canonical `(platform, handle)` or every connected account. */
async function targetsFor(options: ReadbackSyncOptions): Promise<ReadbackTarget[]> {
    if (options.all === true) {
        if (options.platform !== undefined || options.handle !== undefined) {
            throw new ReadbackSyncError(
                'kk.desk.readback.target',
                'kk.desk.readback.target: pass --all alone, or a single --platform and --handle',
            );
        }
        return (await options.store.listAccounts()).map((account) => ({
            platform: account.platform,
            handle: account.handle,
        }));
    }
    if (options.platform === undefined || options.handle === undefined) {
        throw new ReadbackSyncError(
            'kk.desk.readback.target',
            'kk.desk.readback.target: pass --all, or both --platform and --handle',
        );
    }
    const handle = options.handle.trim();
    if (handle === '') {
        throw new ReadbackSyncError('kk.desk.readback.target', 'kk.desk.readback.target: handle is required');
    }
    let platform: string;
    try {
        platform = canonicalPlatformId(options.platform);
    } catch {
        throw new ReadbackSyncError(
            'kk.desk.platform.invalid',
            `kk.desk.platform.invalid: '${options.platform}' is not a canonical publish-plugin id`,
        );
    }
    return [{ platform, handle }];
}

/**
 * Sync one account or every connected account into a new Bot Fetch run directory.
 *
 * A probe-unavailable or throwing account is recorded on its own artifact and fails the run, while the
 * remaining accounts still sync — the operator sees exactly which collector failed and why.
 *
 * @param options - store, works root, importer seam and optional single target.
 * @returns the run id, status, per-account results and absolute artifact directory.
 */
export async function syncDeskReadback(options: ReadbackSyncOptions): Promise<ReadbackSyncResult> {
    const fs = options.fs ?? createNodeFileSystem();
    const clock = options.now ?? (() => new Date());
    const targets = await targetsFor(options);
    const startedAt = clock();
    const runId = `readback-${stamp(startedAt)}-${(options.shortId ?? (() => randomUUID().slice(0, 8)))()}`;
    const artifactDir = join(options.worksDir, 'kk-desk', 'readback-runs', runId);
    await fs.ensureDir(artifactDir);

    const results: ReadbackAccountResult[] = [];
    const timing: string[] = [];
    for (const target of targets) {
        const step = `fetch:${target.platform}:${target.handle}`;
        const stepStart = clock();
        let threw: true | undefined;
        let sync: SyncResult;
        try {
            sync = await syncAccount(options.store, {
                importer: options.importer,
                platform: target.platform,
                handle: target.handle,
            });
        } catch (error) {
            threw = true;
            sync = {
                importer: options.importer.id,
                platform: target.platform,
                handle: target.handle,
                available: false,
                reason: error instanceof Error ? error.message : String(error),
                inserted: 0,
                updated: 0,
                posts: 0,
            };
        }
        const stepEnd = clock();
        const failed = !sync.available;
        const reason = boundedReason(sync.reason);
        const artifact = `${target.platform}-${safeHandle(target.handle)}.raw.json`;
        const entry: ReadbackAccountResult = {
            platform: target.platform,
            handle: target.handle,
            importer: sync.importer,
            available: sync.available,
            inserted: sync.inserted,
            updated: sync.updated,
            posts: sync.posts,
            ...(reason === undefined ? {} : { reason }),
            ...(threw === undefined ? {} : { error: threw }),
            step,
            artifact,
            startedAt: stepStart.toISOString(),
            endedAt: stepEnd.toISOString(),
            durationMs: Math.max(0, stepEnd.getTime() - stepStart.getTime()),
        };
        await writeJsonFile(fs, join(artifactDir, artifact), { runId, ...entry });
        timing.push(
            JSON.stringify({
                step,
                startedAt: entry.startedAt,
                endedAt: entry.endedAt,
                exitCode: failed ? 1 : 0,
            }),
        );
        results.push(entry);
    }

    const finishedAt = clock();
    const failedEntries = results.filter((entry) => !entry.available);
    const status: ReadbackSyncResult['status'] = failedEntries.length > 0 ? 'failed' : 'succeeded';
    await fs.writeFile(join(artifactDir, 'step-timing.json'), timing.length === 0 ? '' : `${timing.join('\n')}\n`);
    const firstFailure = failedEntries[0];
    await writeJsonFile(fs, join(artifactDir, 'run.json'), {
        runId,
        category: 'fetch',
        workflow: READBACK_WORKFLOW,
        status,
        startedAt: startedAt.toISOString(),
        finishedAt: finishedAt.toISOString(),
        durationMs: Math.max(0, finishedAt.getTime() - startedAt.getTime()),
        accounts: results,
        // Why: the Run Inspector summary carries no account list, so a succeeded sync is attributed to
        // its platforms through these ids (the Collectors card's last-sync status reads them).
        platforms: [...new Set(results.map((entry) => entry.platform))],
        ...(firstFailure === undefined
            ? {}
            : {
                  failedStep: firstFailure.step,
                  ...(firstFailure.reason === undefined ? {} : { error: firstFailure.reason }),
              }),
    });
    return { runId, status, results, artifactDir };
}

/**
 * Probe candidate readback sources for one platform (or every configured platform) without touching
 * disk or the store — the `probeOnly` Test Probe path reuses the importer's own probe.
 *
 * @param options - the importer built over the candidate sources and an optional platform.
 */
export async function probeDeskReadback(options: {
    importer: DeskAccountImporter;
    platform?: string;
}): Promise<ImporterProbe> {
    return options.importer.probe(options.platform);
}
