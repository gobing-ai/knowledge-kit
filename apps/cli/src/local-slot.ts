/**
 * The machine-wide heavy local model slot (B81 / 0588, design `generation-jobs-over-mcp.md` §3.2).
 *
 * One `local-model` lock row in the `kk.db` of the configured absolute `works_dir` (or the job's own
 * works root when none is configured) admits one heavy local job at a time. Hosted and Colab jobs
 * never take it; the daily launch takes it, cancelling a job that still holds it, and releases when
 * generation ends.
 */
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { openStore } from '@gobing-ai/kk-store';
import { findVoiceEngine, loadVoiceEngines } from '../../../plugins/kk/scripts/voice-engines';
import { type ContentConfigDocument, expandHome } from './commands/content';
import { JobUsageError } from './job';
import { resolveStagesScript } from './stage';

/** The lock name in `kk.db` for the machine-wide heavy local model slot. */
export const LOCAL_SLOT = 'local-model';
/** A holder's claim lifetime; the job supervisor renews it with its heartbeat. */
export const LOCAL_SLOT_TTL_MS = 60_000;
/** The 10-minute quiet window after the daily protected start during which no local job starts. */
export const PROTECTED_QUIET_MS = 600_000;
/** How long a waiting supervisor sleeps between slot polls. */
export const SLOT_POLL_MS = 5_000;

/** The local-time start of the protected daily-run window. */
export interface ProtectedStart {
    hour: number;
    minute: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** One voice engine's heavy-local flag; missing in the registry reads as true (new engines are safe). */
export function voiceEngineNeedsSlot(engine: string): boolean {
    const file = join(dirname(resolveStagesScript()), 'voice-engines.json');
    let registry: ReturnType<typeof loadVoiceEngines>;
    try {
        registry = loadVoiceEngines(file);
    } catch {
        return true;
    }
    const entry = findVoiceEngine(registry, engine);
    return entry === undefined ? true : entry.local;
}

/**
 * Whether a job of `kind` needs the local-model slot:
 * voice every engine except `gemini`; image when its resolved provider or explicit fallback list
 * names `h3-local` (a `fallback: true` never reaches `h3-local`; without a provider, the
 * `IMAGE_GEN_PROVIDER` env decides); video-gen and other kinds never do.
 */
export function needsLocalSlot(
    kind: string,
    target: string | null,
    imageGen: unknown,
    env: Record<string, string | undefined> = process.env,
): boolean {
    if (kind === 'video-gen') return false;
    if (kind === 'voice') return voiceEngineNeedsSlot(target ?? '');
    if (kind === 'image') {
        const gen = isRecord(imageGen) ? imageGen : {};
        const provider =
            typeof gen.provider === 'string' && gen.provider !== '' ? gen.provider : (env.IMAGE_GEN_PROVIDER ?? '');
        if (provider === 'h3-local') return true;
        const fallback = gen.fallback;
        return Array.isArray(fallback) && fallback.includes('h3-local');
    }
    return false;
}

/** Parse `jobs.protected_start` (`HH:MM` local time, default 04:30); a bad value is exit 2. */
export function protectedStart(config: ContentConfigDocument): ProtectedStart {
    const jobs = isRecord(config.jobs) ? config.jobs : {};
    const raw = jobs.protected_start;
    if (raw === undefined || raw === null) return { hour: 4, minute: 30 };
    if (typeof raw !== 'string') {
        throw new JobUsageError('jobs.protected_start must be an HH:MM local time (got a non-string)');
    }
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(raw.trim());
    if (match === null) {
        throw new JobUsageError(`jobs.protected_start must be an HH:MM local time, got '${raw}'`);
    }
    return { hour: Number(match[1]), minute: Number(match[2]) };
}

/**
 * True when a job may start now: not inside the 10-minute quiet window after the protected start,
 * and its full deadline ends at or before the next protected start (local Date fields, so DST
 * moves with the wall clock).
 */
export function mayStart(now: number, deadlineMs: number, start: ProtectedStart): boolean {
    const date = new Date(now);
    const startToday = new Date(
        date.getFullYear(),
        date.getMonth(),
        date.getDate(),
        start.hour,
        start.minute,
        0,
        0,
    ).getTime();
    if (now >= startToday && now < startToday + PROTECTED_QUIET_MS) return false;
    const nextStart =
        now < startToday
            ? startToday
            : new Date(
                  date.getFullYear(),
                  date.getMonth(),
                  date.getDate() + 1,
                  start.hour,
                  start.minute,
                  0,
                  0,
              ).getTime();
    return now + deadlineMs <= nextStart;
}

/** The works root whose `kk.db` holds the slot: configured absolute `works_dir`, else the fallback. */
export function localSlotDir(config: ContentConfigDocument, fallbackWorksDir: string): string {
    const raw = typeof config.works_dir === 'string' ? expandHome(config.works_dir.trim()) : '';
    return raw !== '' && isAbsolute(raw) ? resolve(raw) : resolve(fallbackWorksDir);
}

/** The `kk.db` path of the local-model slot. */
export function localSlotStorePath(config: ContentConfigDocument, fallbackWorksDir: string): string {
    return join(localSlotDir(config, fallbackWorksDir), 'kk.db');
}

/** Job kinds that can hold the local slot (used to cancel a holder for the daily run). */
export function localSlotJobKind(jobId: string): 'voice' | 'image' | undefined {
    if (jobId.startsWith('voice-')) return 'voice';
    if (jobId.startsWith('image-')) return 'image';
    return undefined;
}

/** Renew the daily run's slot claim once (the 15-second timer and the unit test share it). */
export async function renewDailySlot(
    store: Awaited<ReturnType<typeof openStore>>,
    owner: string,
    clock: () => number,
): Promise<boolean> {
    return store.locks.acquire(LOCAL_SLOT, owner, LOCAL_SLOT_TTL_MS, clock());
}

/** A held daily-run slot: renews every 15 s while the workflow runs, releases when it ends. */
export interface DailySlotHandle {
    owner: string;
    release(): Promise<void>;
}

/**
 * Take the local-model slot for the daily generation launch (0588 R4): if a job still holds it,
 * cancel that job (bounded wait inside cancelJob), release its claim and retry — at most 3 tries.
 * Any failure logs one warning and returns null: the daily run starts anyway.
 */
export async function takeDailySlot(args: {
    config: ContentConfigDocument;
    worksDir: string;
    owner: string;
    warn: (message: string) => void;
    now?: () => number;
}): Promise<DailySlotHandle | null> {
    const clock = args.now ?? Date.now;
    const storePath = localSlotStorePath(args.config, args.worksDir);
    let store: Awaited<ReturnType<typeof openStore>>;
    try {
        store = await openStore({ path: storePath });
    } catch (error) {
        args.warn(
            `local-model slot unavailable (${error instanceof Error ? error.message : String(error)}); continuing without it`,
        );
        return null;
    }
    try {
        for (let attempt = 0; attempt < 3; attempt++) {
            if (await store.locks.acquire(LOCAL_SLOT, args.owner, LOCAL_SLOT_TTL_MS, clock())) {
                const timer = setInterval(renewDailySlot.bind(null, store, args.owner, clock), 15_000);
                let released = false;
                return {
                    owner: args.owner,
                    release: async () => {
                        if (released) return;
                        released = true;
                        clearInterval(timer);
                        try {
                            await store.locks.release(LOCAL_SLOT, args.owner);
                        } finally {
                            await store.close();
                        }
                    },
                };
            }
            const current = await store.locks.current(LOCAL_SLOT);
            if (current === undefined || current.ownerRun.startsWith('daily:')) continue;
            const kind = localSlotJobKind(current.ownerRun);
            if (kind === undefined) continue;
            try {
                const { cancelJob } = await import('./job');
                await cancelJob({
                    kind,
                    jobId: current.ownerRun,
                    worksDir: localSlotDir(args.config, args.worksDir),
                });
            } catch (error) {
                args.warn(
                    `local-model slot holder ${current.ownerRun} could not be cancelled: ${error instanceof Error ? error.message : String(error)}`,
                );
            }
            try {
                await store.locks.release(LOCAL_SLOT, current.ownerRun);
            } catch {
                // Release failure keeps the next acquire attempt as the arbiter.
            }
        }
    } catch (error) {
        args.warn(
            `local-model slot could not be taken (${error instanceof Error ? error.message : String(error)}); continuing without it`,
        );
    }
    try {
        await store.close();
    } catch {
        // Closing a failed store is best effort.
    }
    args.warn('local-model slot could not be taken; continuing without it');
    return null;
}
