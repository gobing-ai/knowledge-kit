import { randomBytes } from 'node:crypto';
import { chmod, link, mkdir, open, readFile, rename, unlink } from 'node:fs/promises';
import { homedir, hostname, uptime } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { NodeProcessExecutor } from '@gobing-ai/ts-runtime';

/**
 * One per-user host lease for heavy local generation (VoxCPM resident worker, H3 render).
 * The path lives under the OS cache root, independent of cwd and TMPDIR, so alternate worktrees
 * and direct stage invocations contend for the same host. The lease file is owner-only (0600).
 */

/** Environment override for the host lease path, honored only when NODE_ENV=test. */
export const LOCAL_GENERATION_LEASE_PATH_ENV = 'KK_LOCAL_GENERATION_LEASE_PATH';
/** Environment override for how long a waiter blocks on a held lease, in milliseconds. */
export const LOCAL_GENERATION_LEASE_WAIT_ENV = 'KK_LOCAL_GENERATION_LEASE_WAIT_MS';
const LEASE_FILE_NAME = 'local-generation.lease';
const DEFAULT_WAIT_MS = 120_000;
const DEFAULT_POLL_MS = 25;
const DEFAULT_HEARTBEAT_MS = 1_000;

/** Structured failures exposed to callers (0578 classifies contention/timeout). */
export const LOCAL_GENERATION_LEASE_REASONS = {
    contention: 'local-generation-contention',
    timeout: 'local-generation-timeout',
    'unknown-ownership': 'local-generation-unknown-ownership',
    'group-active': 'local-generation-group-active',
} as const;

/** Reason key for a structured local-generation lease failure. */
export type LocalGenerationLeaseReason = keyof typeof LOCAL_GENERATION_LEASE_REASONS;
/** Wire code emitted for a local-generation lease failure reason. */
export type LocalGenerationLeaseCode = (typeof LOCAL_GENERATION_LEASE_REASONS)[LocalGenerationLeaseReason];

/** Context attached to a {@link LocalGenerationLeaseError}. */
export interface LocalGenerationLeaseErrorDetails {
    leasePath: string;
    waitedMs?: number;
    ownerPid?: number;
}

/** Error raised for every structured local-generation lease failure. */
export class LocalGenerationLeaseError extends Error {
    readonly reason: LocalGenerationLeaseReason;
    readonly code: LocalGenerationLeaseCode;
    readonly leasePath: string;
    readonly waitedMs: number;
    readonly ownerPid: number | undefined;

    constructor(reason: LocalGenerationLeaseReason, message: string, details: LocalGenerationLeaseErrorDetails) {
        super(`${LOCAL_GENERATION_LEASE_REASONS[reason]}: ${message}`);
        this.name = 'LocalGenerationLeaseError';
        this.reason = reason;
        this.code = LOCAL_GENERATION_LEASE_REASONS[reason];
        this.leasePath = details.leasePath;
        this.waitedMs = details.waitedMs ?? 0;
        this.ownerPid = details.ownerPid;
    }
}

interface GroupIdentity {
    bootId: string;
    pgid: number;
    start: string;
}

interface LeaseOwnerRecord {
    schemaVersion: 1;
    token: string;
    label: string;
    hostname: string;
    pid: number;
    start: string;
    bootId: string;
    createdAt: string;
    heartbeatAt: string;
    group: GroupIdentity | null;
}

interface ClaimRecord {
    schemaVersion: 1;
    token: string;
    hostname: string;
    pid: number;
    start: string;
    bootId: string;
}

interface HostDeps {
    platform?: NodeJS.Platform;
    readFileText?: (path: string) => Promise<string>;
    run?: (command: string, args: string[]) => Promise<string>;
}

const executor = new NodeProcessExecutor();

async function defaultReadText(path: string): Promise<string> {
    return await readFile(path, 'utf8');
}

async function runCommand(command: string, args: string[]): Promise<string> {
    const result = await executor.run({
        command,
        args,
        envMode: 'replace',
        env: { LC_ALL: 'C' },
        rejectOnError: false,
    });
    return result.exitCode === 0 ? result.stdout.trim() : '';
}

/** Boot identity: a reboot changes it; elapsed uptime alone is not durable across processes. */
export async function readBootId(deps: HostDeps = {}): Promise<string> {
    const platform = deps.platform ?? process.platform;
    if (platform === 'linux') {
        try {
            const id = (await (deps.readFileText ?? defaultReadText)('/proc/sys/kernel/random/boot_id')).trim();
            if (id !== '') return id;
        } catch {
            // fall through to the alternative probe
        }
    }
    if (platform === 'darwin') {
        try {
            const out = (await (deps.run ?? runCommand)('/usr/sbin/sysctl', ['-n', 'kern.boottime'])).trim();
            if (out !== '') return out.replace(/\s+/g, ' ');
        } catch {
            // fall through to the fallback identity
        }
    }
    return `${hostname()}:${Math.floor(Date.now() / 1000 - uptime())}`;
}

let cachedBootId: Promise<string> | undefined;

function bootId(): Promise<string> {
    cachedBootId ??= readBootId();
    return cachedBootId;
}

/** Process start identity (boot id + this value makes PID reuse unambiguous). */
export async function readProcessStart(pid: number, deps: HostDeps = {}): Promise<string | null> {
    const platform = deps.platform ?? process.platform;
    if (platform === 'linux') {
        try {
            const statText = await (deps.readFileText ?? defaultReadText)(`/proc/${pid}/stat`);
            const close = statText.lastIndexOf(')');
            if (close === -1) return null;
            const start = statText
                .slice(close + 2)
                .trim()
                .split(/\s+/)[19];
            return start === undefined || start === '' ? null : start;
        } catch {
            return null;
        }
    }
    try {
        const out = (await (deps.run ?? runCommand)('/bin/ps', ['-o', 'lstart=', '-p', String(pid)])).trim();
        return out === '' ? null : out.replace(/\s+/g, ' ');
    } catch {
        return null;
    }
}

/** The single per-user host lease path (cache root; independent of cwd and TMPDIR). */
export function defaultLocalGenerationLeasePath(
    env: Record<string, string | undefined> = process.env,
    platform: NodeJS.Platform = process.platform,
): string {
    const root =
        platform === 'darwin'
            ? join(homedir(), 'Library', 'Caches')
            : env.XDG_CACHE_HOME && env.XDG_CACHE_HOME.trim() !== ''
              ? env.XDG_CACHE_HOME.trim()
              : join(homedir(), '.cache');
    return join(root, 'kk', LEASE_FILE_NAME);
}

/** Inputs that resolve the host lease path. */
export interface LocalGenerationLeasePathOptions {
    env?: Record<string, string | undefined>;
    /** Test override; fixtures must point this at a disposable path. */
    leasePath?: string;
}

/** Resolve the host lease path, honoring test overrides only in test mode. */
export function localGenerationLeasePath(options: LocalGenerationLeasePathOptions = {}): string {
    if (options.leasePath !== undefined && options.leasePath.trim() !== '') return resolve(options.leasePath);
    const env = options.env ?? process.env;
    const override = env[LOCAL_GENERATION_LEASE_PATH_ENV];
    const testMode = process.env.NODE_ENV === 'test' || env.NODE_ENV === 'test';
    if (override !== undefined && override.trim() !== '' && testMode) return resolve(override.trim());
    return defaultLocalGenerationLeasePath(env);
}

/** Acquisition options for the local-generation lease. */
export interface LocalGenerationLeaseOptions extends LocalGenerationLeasePathOptions {
    waitMs?: number;
    label?: string;
    pollMs?: number;
    heartbeatMs?: number;
}

/** Live lease handle returned once ownership is acquired. */
export interface LocalGenerationLeaseGrant {
    readonly path: string;
    readonly token: string;
    /** Record the spawned heavy child's process group before it starts work. */
    attachGroup(pgid: number): Promise<void>;
    /** Release only after the caller proved its process group exited. */
    release(): Promise<void>;
}

/** Observed liveness state of the lease file. */
export type LocalGenerationLeaseState = 'absent' | 'held' | 'dead' | 'unknown';

/** Read-only inspection view of the lease file. */
export interface LocalGenerationLeaseStatus {
    leasePath: string;
    state: LocalGenerationLeaseState;
    ownerPid?: number;
    ownerLabel?: string;
    heartbeatAt?: string;
    groupPgid?: number;
    groupActive?: boolean;
    reason?: LocalGenerationLeaseCode;
}

function positiveNumber(raw: string | undefined): number | undefined {
    if (raw === undefined || raw.trim() === '') return undefined;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function isNonEmptyString(value: unknown): value is string {
    return typeof value === 'string' && value !== '';
}

function isPositivePid(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value > 1;
}

function parseGroup(value: unknown): GroupIdentity | null | undefined {
    if (value === null) return null;
    if (typeof value !== 'object' || value === undefined) return undefined;
    const candidate = value as Partial<GroupIdentity>;
    if (!isNonEmptyString(candidate.bootId) || !isPositivePid(candidate.pgid) || !isNonEmptyString(candidate.start)) {
        return undefined;
    }
    return { bootId: candidate.bootId, pgid: candidate.pgid, start: candidate.start };
}

function parseOwnerRecord(raw: string): LeaseOwnerRecord | null {
    try {
        const value = JSON.parse(raw) as Partial<LeaseOwnerRecord>;
        if (
            value.schemaVersion !== 1 ||
            !isNonEmptyString(value.token) ||
            !isNonEmptyString(value.label) ||
            !isNonEmptyString(value.hostname) ||
            !isPositivePid(value.pid) ||
            !isNonEmptyString(value.start) ||
            !isNonEmptyString(value.bootId) ||
            !isNonEmptyString(value.createdAt) ||
            !isNonEmptyString(value.heartbeatAt)
        ) {
            return null;
        }
        const group = parseGroup(value.group);
        if (group === undefined) return null;
        return value as LeaseOwnerRecord;
    } catch {
        return null;
    }
}

function parseClaimRecord(raw: string): ClaimRecord | null {
    try {
        const value = JSON.parse(raw) as Partial<ClaimRecord>;
        if (
            value.schemaVersion !== 1 ||
            !isNonEmptyString(value.token) ||
            !isNonEmptyString(value.hostname) ||
            !isPositivePid(value.pid) ||
            !isNonEmptyString(value.start) ||
            !isNonEmptyString(value.bootId)
        ) {
            return null;
        }
        return value as ClaimRecord;
    } catch {
        return null;
    }
}

async function readOwnerFile(path: string): Promise<LeaseOwnerRecord | 'missing' | 'invalid'> {
    let raw: string;
    try {
        raw = await readFile(path, 'utf8');
    } catch (error) {
        return (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'invalid';
    }
    return parseOwnerRecord(raw) ?? 'invalid';
}

async function readClaimFile(path: string): Promise<ClaimRecord | 'missing' | 'invalid'> {
    let raw: string;
    try {
        raw = await readFile(path, 'utf8');
    } catch (error) {
        return (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'invalid';
    }
    return parseClaimRecord(raw) ?? 'invalid';
}

function tempPath(path: string, token: string): string {
    return join(dirname(path), `.${process.pid}-${token}.tmp`);
}

async function writeTemp(path: string, content: string): Promise<string> {
    const temp = tempPath(path, randomBytes(8).toString('hex'));
    const handle = await open(temp, 'wx', 0o600);
    try {
        await handle.writeFile(content, 'utf8');
    } finally {
        await handle.close();
    }
    return temp;
}

/** Publish a complete record atomically without replacing an existing path. */
async function publishExclusive(path: string, content: string): Promise<boolean> {
    const temp = await writeTemp(path, content);
    try {
        await link(temp, path);
        return true;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false;
        throw error;
    } finally {
        await unlink(temp).catch(() => undefined);
    }
}

async function writeAtomic(path: string, content: string): Promise<void> {
    const temp = await writeTemp(path, content);
    try {
        await rename(temp, path);
    } catch (error) {
        await unlink(temp).catch(() => undefined);
        throw error;
    }
}

// Heartbeat age is diagnostic: a frozen live owner still matches boot + start identity and is
// never stolen; a waiter expires its own bounded wait instead of taking a live lease.
async function ownerLive(owner: LeaseOwnerRecord | ClaimRecord, currentBoot: string): Promise<boolean> {
    if (owner.bootId !== currentBoot) return false;
    const start = await readProcessStart(owner.pid);
    return start !== null && start === owner.start;
}

/** True only when the recorded process group is proven to have exited. */
async function groupProvenGone(group: GroupIdentity): Promise<boolean> {
    if (group.bootId !== (await bootId())) return true;
    try {
        process.kill(-group.pgid, 0);
    } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code === 'ESRCH' || code === 'ENOENT') return true;
        if (code !== 'EPERM') throw error;
    }
    // A live PID/PGID whose start identity differs is a reused group id, not the recorded group:
    // the kernel does not recycle a pid while its group still has members.
    const start = await readProcessStart(group.pgid);
    return start !== null && start !== group.start;
}

interface Identity {
    bootId: string;
    start: string;
}

let selfIdentityPromise: Promise<Identity> | undefined;

function selfIdentity(): Promise<Identity> {
    selfIdentityPromise ??= (async () => {
        const boot = await bootId();
        const start = await readProcessStart(process.pid);
        if (start === null) {
            throw new Error('local-generation lease cannot identity this process for owner tracking');
        }
        return { bootId: boot, start };
    })();
    return selfIdentityPromise;
}

async function ensureLeaseDirectory(leasePath: string): Promise<void> {
    const dir = dirname(leasePath);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await chmod(dir, 0o700);
}

function newOwnerRecord(
    identity: Identity,
    label: string,
    token: string,
    previousGroup: GroupIdentity | null = null,
): LeaseOwnerRecord {
    const now = new Date().toISOString();
    return {
        schemaVersion: 1,
        token,
        label,
        hostname: hostname(),
        pid: process.pid,
        start: identity.start,
        bootId: identity.bootId,
        createdAt: now,
        heartbeatAt: now,
        group: previousGroup,
    };
}

function newClaimRecord(identity: Identity, token: string): ClaimRecord {
    return {
        schemaVersion: 1,
        token,
        hostname: hostname(),
        pid: process.pid,
        start: identity.start,
        bootId: identity.bootId,
    };
}

type WaitOutcome =
    | { kind: 'acquired'; owner: LeaseOwnerRecord }
    | { kind: 'retry'; ownerPid: number | undefined }
    | { kind: 'contention'; ownerPid: number | undefined }
    | { kind: 'unknown'; detail: string };

async function tryReclaim(leasePath: string, identity: Identity, replacement: LeaseOwnerRecord): Promise<WaitOutcome> {
    const claimPath = `${leasePath}.claim`;
    const claim = newClaimRecord(identity, randomBytes(16).toString('hex'));
    if (!(await publishExclusive(claimPath, JSON.stringify(claim)))) {
        const existing = await readClaimFile(claimPath);
        if (existing === 'missing') return { kind: 'unknown', detail: 'a concurrent owner claim vanished' };
        if (existing === 'invalid') return { kind: 'unknown', detail: 'a concurrent owner claim record is unreadable' };
        if (await ownerLive(existing, identity.bootId)) {
            return { kind: 'contention', ownerPid: existing.pid };
        }
        // Only unlink the exact dead claim we read; a peer may have replaced it with a fresh claim.
        const currentClaim = await readClaimFile(claimPath);
        if (currentClaim !== 'missing' && currentClaim !== 'invalid' && currentClaim.token === existing.token) {
            await unlink(claimPath).catch(() => undefined);
        }
        return { kind: 'retry', ownerPid: undefined };
    }
    try {
        const current = await readOwnerFile(leasePath);
        if (current === 'missing') {
            return { kind: 'retry', ownerPid: undefined };
        }
        if (current === 'invalid') return { kind: 'unknown', detail: 'the existing lease record is unreadable' };
        if (await ownerLive(current, identity.bootId)) return { kind: 'contention', ownerPid: current.pid };
        if (current.group === null) {
            return { kind: 'unknown', detail: `previous owner pid ${current.pid} recorded no process group identity` };
        }
        if (!(await groupProvenGone(current.group))) {
            return { kind: 'retry', ownerPid: current.pid };
        }
        await writeAtomic(leasePath, JSON.stringify(replacement));
        return { kind: 'acquired', owner: replacement };
    } finally {
        await unlink(claimPath).catch(() => undefined);
    }
}

/** Acquire the per-user host lease, waiting up to the configured deadline on contention. */
export async function acquireLocalGenerationLease(
    options: LocalGenerationLeaseOptions = {},
): Promise<LocalGenerationLeaseGrant> {
    const env = options.env ?? process.env;
    const leasePath = localGenerationLeasePath(options);
    const waitMs = options.waitMs ?? positiveNumber(env[LOCAL_GENERATION_LEASE_WAIT_ENV]) ?? DEFAULT_WAIT_MS;
    const pollMs = options.pollMs ?? DEFAULT_POLL_MS;
    const heartbeatMs = options.heartbeatMs ?? DEFAULT_HEARTBEAT_MS;
    const label = options.label ?? 'local-generation';
    await ensureLeaseDirectory(leasePath);
    const identity = await selfIdentity();
    const token = randomBytes(16).toString('hex');
    const owner = newOwnerRecord(identity, label, token);
    const deadline = Date.now() + waitMs;
    let lastContentionPid: number | undefined;

    for (;;) {
        if (await publishExclusive(leasePath, JSON.stringify(owner))) {
            return createGrant(leasePath, owner, identity, heartbeatMs);
        }
        const state = await readOwnerFile(leasePath);
        if (state === 'missing') {
            if (Date.now() >= deadline) {
                throw new LocalGenerationLeaseError('timeout', `lease ${leasePath} did not become observable`, {
                    leasePath,
                    waitedMs: waitMs,
                });
            }
            await Bun.sleep(Math.min(pollMs, Math.max(1, deadline - Date.now())));
            continue;
        }
        if (state === 'invalid') {
            throw new LocalGenerationLeaseError('unknown-ownership', `lease ${leasePath} record is unreadable`, {
                leasePath,
                waitedMs: waitMs,
            });
        }
        if (await ownerLive(state, identity.bootId)) {
            lastContentionPid = state.pid;
            if (Date.now() >= deadline) {
                throw new LocalGenerationLeaseError(
                    'contention',
                    `lease ${leasePath} is held by live pid ${state.pid} (${state.label}) after waiting ${waitMs}ms; timed out`,
                    { leasePath, waitedMs: waitMs, ownerPid: state.pid },
                );
            }
            await Bun.sleep(Math.min(pollMs, Math.max(1, deadline - Date.now())));
            continue;
        }
        if (state.group === null) {
            throw new LocalGenerationLeaseError(
                'unknown-ownership',
                `lease ${leasePath} previous owner pid ${state.pid} recorded no process group identity; refusing admission`,
                { leasePath, waitedMs: waitMs, ownerPid: state.pid },
            );
        }
        if (!(await groupProvenGone(state.group))) {
            lastContentionPid = state.pid;
            if (Date.now() >= deadline) {
                throw new LocalGenerationLeaseError(
                    'timeout',
                    `lease ${leasePath} previous owner pid ${state.pid} is gone but process group ${state.group.pgid} is still alive after waiting ${waitMs}ms`,
                    { leasePath, waitedMs: waitMs, ownerPid: state.pid },
                );
            }
            await Bun.sleep(Math.min(pollMs, Math.max(1, deadline - Date.now())));
            continue;
        }
        const replacement = newOwnerRecord(identity, label, token, null);
        const outcome = await tryReclaim(leasePath, identity, replacement);
        if (outcome.kind === 'acquired') return createGrant(leasePath, outcome.owner, identity, heartbeatMs);
        if (outcome.kind === 'unknown') {
            throw new LocalGenerationLeaseError('unknown-ownership', outcome.detail, {
                leasePath,
                waitedMs: waitMs,
                ownerPid: state.pid,
            });
        }
        if (outcome.ownerPid !== undefined) lastContentionPid = outcome.ownerPid;
        if (Date.now() >= deadline) {
            throw new LocalGenerationLeaseError(
                'contention',
                `lease ${leasePath} remained contested after waiting ${waitMs}ms; timed out`,
                { leasePath, waitedMs: waitMs, ownerPid: lastContentionPid },
            );
        }
        await Bun.sleep(Math.min(pollMs, Math.max(1, deadline - Date.now())));
    }
}

function createGrant(
    leasePath: string,
    initialOwner: LeaseOwnerRecord,
    identity: Identity,
    heartbeatMs: number,
): LocalGenerationLeaseGrant {
    let current = initialOwner;
    let tail: Promise<void> = Promise.resolve();
    const queue = (task: () => Promise<void>): Promise<void> => {
        const run = tail.then(task);
        tail = run.catch(() => undefined);
        return run;
    };
    const timer = setInterval(() => {
        void queue(async () => {
            const now = await readOwnerFile(leasePath);
            if (now === 'missing' || now === 'invalid' || now.token !== current.token) return;
            current = { ...current, heartbeatAt: new Date().toISOString() };
            await writeAtomic(leasePath, JSON.stringify(current));
        }).catch(() => undefined);
    }, heartbeatMs);
    timer.unref();
    let releasePromise: Promise<void> | undefined;

    return {
        path: leasePath,
        token: initialOwner.token,
        attachGroup(pgid: number): Promise<void> {
            if (!isPositivePid(pgid)) return Promise.reject(new Error(`invalid pgid ${pgid}`));
            return queue(async () => {
                const start = await readProcessStart(pgid);
                if (start === null) {
                    throw new Error(`cannot observe process group leader ${pgid} for lease ${leasePath}`);
                }
                current = {
                    ...current,
                    group: { bootId: identity.bootId, pgid, start },
                };
                await writeAtomic(leasePath, JSON.stringify(current));
            });
        },
        release(): Promise<void> {
            releasePromise ??= queue(async () => {
                const now = await readOwnerFile(leasePath);
                if (now === 'missing' || now === 'invalid' || now.token !== current.token) {
                    clearInterval(timer);
                    throw new LocalGenerationLeaseError(
                        'unknown-ownership',
                        `lease ${leasePath} is no longer owned by this invocation; refusing to release`,
                        { leasePath, ownerPid: current.pid },
                    );
                }
                if (current.group !== null && !(await groupProvenGone(current.group))) {
                    throw new LocalGenerationLeaseError(
                        'group-active',
                        `lease ${leasePath} owned process group ${current.group.pgid} is still alive; refusing to release`,
                        { leasePath, ownerPid: current.pid },
                    );
                }
                clearInterval(timer);
                await unlink(leasePath);
            }).then(
                () => undefined,
                (error: unknown) => {
                    releasePromise = undefined;
                    throw error;
                },
            );
            return releasePromise;
        },
    };
}

/** Acquire the lease, run work with the grant, and always release it afterwards. */
export async function withLocalGenerationLease<T>(
    options: LocalGenerationLeaseOptions,
    work: (grant: LocalGenerationLeaseGrant) => Promise<T>,
): Promise<T> {
    const grant = await acquireLocalGenerationLease(options);
    let result: T | undefined;
    let failure: unknown;
    let failed = false;
    try {
        result = await work(grant);
    } catch (error) {
        failed = true;
        failure = error;
    }
    try {
        await grant.release();
    } catch (error) {
        if (!failed) throw error;
    }
    if (failed) throw failure;
    return result as T;
}

/** Read-only liveness view for recovery paths (0578 rechecks 0577 worker liveness). */
export async function inspectLocalGenerationLease(
    options: LocalGenerationLeasePathOptions = {},
): Promise<LocalGenerationLeaseStatus> {
    const leasePath = localGenerationLeasePath(options);
    const record = await readOwnerFile(leasePath);
    if (record === 'missing') return { leasePath, state: 'absent' };
    if (record === 'invalid') {
        return { leasePath, state: 'unknown', reason: LOCAL_GENERATION_LEASE_REASONS['unknown-ownership'] };
    }
    const base = {
        leasePath,
        ownerPid: record.pid,
        ownerLabel: record.label,
        heartbeatAt: record.heartbeatAt,
        ...(record.group === null ? {} : { groupPgid: record.group.pgid }),
    };
    if (await ownerLive(record, await bootId())) return { ...base, state: 'held' };
    if (record.group === null) {
        return { ...base, state: 'unknown', reason: LOCAL_GENERATION_LEASE_REASONS['unknown-ownership'] };
    }
    const groupActive = !(await groupProvenGone(record.group));
    return {
        ...base,
        state: 'dead',
        groupActive,
        ...(groupActive ? { reason: LOCAL_GENERATION_LEASE_REASONS.timeout } : {}),
    };
}
