import type { DeskStore } from '@gobing-ai/kk-store';
import { NodeProcessExecutor } from '@gobing-ai/ts-runtime';
import { z } from 'zod';

/**
 * Pluggable social-account importer for kk-desk (ADR-069 / task 0503).
 *
 * One contract, two shipped adapters:
 *
 * - `bot-readback` — first party. It reads what THIS workstation already captured, so it needs no
 *   credentials and no network; when there is nothing to read it reports `available: false` with a
 *   reason instead of failing the sync.
 * - `external-cli` — opt-in. It shells a vendor CLI through `ProcessExecutor` (argv only, never a
 *   shell string), validates the JSON it gets back with Zod, and reports `unavailable` when the
 *   binary or its credentials are missing — the reason a paid-credential adapter can degrade without
 *   taking the workbench with it.
 *
 * Dedupe is `(platform, external_id)` in the store, so a re-import updates counters and never
 * duplicates a post.
 */

/** One imported post as an adapter reports it. */
export const ImportedPostSchema = z
    .object({
        externalId: z.string().min(1),
        platform: z.string().min(1),
        title: z.string().default(''),
        body: z.string().default(''),
        url: z.string().optional(),
        publishedAt: z.string().optional(),
        views: z.number().int().min(0).default(0),
        likes: z.number().int().min(0).default(0),
        comments: z.number().int().min(0).default(0),
        shares: z.number().int().min(0).default(0),
    })
    .strict();

/** A validated imported post. */
export type ImportedPost = z.infer<typeof ImportedPostSchema>;

/** An adapter's readiness answer. */
export interface ImporterProbe {
    available: boolean;
    /** Why it cannot run — always set when `available` is false. */
    reason?: string;
}

/** The one contract an account importer implements. */
export interface DeskAccountImporter {
    id: string;
    label: string;
    platforms: readonly string[];
    /** Whether this adapter can run here, without side effects. */
    probe(): Promise<ImporterProbe>;
    /** Fetch one account's posts. Throws only for a real failure, never for "not configured". */
    fetchAccount(handle: string): Promise<ImportedPost[]>;
}

/**
 * The first-party adapter: read what `kk` already captured.
 *
 * `readPosts` is the seam (the CLI wires it to the store's own capture/ledger reads); a return of
 * `null` means "this workstation has nothing for that handle", which is `unavailable`, not an error.
 */
export function botReadbackImporter(
    options: { platforms?: readonly string[]; readPosts?: (handle: string) => Promise<unknown[] | null> } = {},
): DeskAccountImporter {
    return {
        id: 'bot-readback',
        label: 'First-party bot readback',
        platforms: options.platforms ?? ['xhs', 'wechat', 'x', 'medium'],
        async probe() {
            if (options.readPosts === undefined) {
                return { available: false, reason: 'no first-party readback source is wired in this build' };
            }
            return { available: true };
        },
        async fetchAccount(handle) {
            if (options.readPosts === undefined) return [];
            const raw = await options.readPosts(handle);
            if (raw === null) return [];
            const posts: ImportedPost[] = [];
            for (const entry of raw) {
                const parsed = ImportedPostSchema.safeParse(entry);
                if (parsed.success) posts.push(parsed.data);
            }
            return posts;
        },
    };
}

/** The stdout contract an external CLI must satisfy. */
export const ExternalCliOutputSchema = z
    .object({
        platform: z.string().min(1),
        handle: z.string().min(1),
        posts: z.array(ImportedPostSchema).default([]),
    })
    .strict();

/**
 * The opt-in external-CLI adapter (no shell): `argv` only, Zod-validated stdout.
 *
 * @param options - binary, argv template, executor seam and timeout.
 */
export function externalCliImporter(options: {
    id?: string;
    label?: string;
    bin: string;
    /** The arguments; `{handle}` is substituted. */
    args: readonly string[];
    platforms?: readonly string[];
    executor?: NodeProcessExecutor;
    timeoutMs?: number;
}): DeskAccountImporter {
    const executor = options.executor ?? new NodeProcessExecutor();
    return {
        id: options.id ?? `external-cli:${options.bin}`,
        label: options.label ?? `External CLI (${options.bin})`,
        platforms: options.platforms ?? ['xhs', 'wechat', 'x', 'medium'],
        async probe() {
            try {
                const result = await executor.run({ command: options.bin, args: ['--version'], timeout: 10_000 });
                if (result.exitCode !== 0) {
                    return { available: false, reason: `${options.bin} exited ${result.exitCode} on --version` };
                }
                return { available: true };
            } catch (error) {
                return {
                    available: false,
                    reason: `${options.bin} is not runnable here (${error instanceof Error ? error.message : String(error)})`,
                };
            }
        },
        async fetchAccount(handle) {
            const result = await executor.run({
                command: options.bin,
                args: options.args.map((arg) => arg.replace('{handle}', handle)),
                timeout: options.timeoutMs ?? 120_000,
            });
            if (result.exitCode !== 0) {
                throw new Error(`${options.bin} exited ${result.exitCode}: ${result.stderr.trim().slice(0, 300)}`);
            }
            const parsed = ExternalCliOutputSchema.safeParse(JSON.parse(result.stdout));
            if (!parsed.success) {
                throw new Error(`kk.desk.import.invalid: ${parsed.error.issues[0]?.message ?? 'bad output'}`);
            }
            return parsed.data.posts;
        },
    };
}

/** What one sync did. */
export interface SyncResult {
    importer: string;
    platform: string;
    handle: string;
    available: boolean;
    reason?: string;
    inserted: number;
    updated: number;
    posts: number;
}

/** Options for {@link syncAccount}. */
export interface SyncOptions {
    importer: DeskAccountImporter;
    platform: string;
    handle: string;
}

/**
 * Probe, fetch, validate and upsert one account's posts.
 *
 * An unavailable adapter is a REPORTED result, not an exception: the operator sees which account
 * could not sync and why, and every other account still syncs.
 *
 * @param store - the desk store.
 * @param options - the adapter and the account.
 */
export async function syncAccount(store: DeskStore, options: SyncOptions): Promise<SyncResult> {
    const probe = await options.importer.probe();
    if (!probe.available) {
        return {
            importer: options.importer.id,
            platform: options.platform,
            handle: options.handle,
            available: false,
            ...(probe.reason === undefined ? {} : { reason: probe.reason }),
            inserted: 0,
            updated: 0,
            posts: 0,
        };
    }
    if (!options.importer.platforms.includes(options.platform)) {
        return {
            importer: options.importer.id,
            platform: options.platform,
            handle: options.handle,
            available: false,
            reason: `${options.importer.id} does not support platform '${options.platform}'`,
            inserted: 0,
            updated: 0,
            posts: 0,
        };
    }
    const posts = await options.importer.fetchAccount(options.handle);
    const account = await store.upsertAccount({
        platform: options.platform,
        handle: options.handle,
        importer: options.importer.id,
    });
    const written = await store.upsertAccountPosts(
        account.id,
        posts.map((post) => ({
            platform: post.platform,
            externalId: post.externalId,
            title: post.title,
            body: post.body,
            url: post.url ?? null,
            publishedAt: post.publishedAt ?? null,
            views: post.views,
            likes: post.likes,
            comments: post.comments,
            shares: post.shares,
        })),
    );
    return {
        importer: options.importer.id,
        platform: options.platform,
        handle: options.handle,
        available: true,
        inserted: written.inserted,
        updated: written.updated,
        posts: posts.length,
    };
}

const STYLE_MATERIAL_MAX_CHARS = 6_000;

/** Weighted engagement score used to rank imported posts for voice extraction. */
function engagementScore(post: { views: number; likes: number; comments?: number; shares?: number }): number {
    return post.views + post.likes * 5 + (post.comments ?? 0) * 10 + (post.shares ?? 0) * 15;
}

/**
 * Build the style material from an account's best posts, engagement-sorted and capped at 6,000 chars.
 *
 * @param store - the desk store.
 * @param accountId - the account to read.
 * @param limit - how many posts to include.
 */
export async function postsToStyleMaterial(
    store: DeskStore,
    accountId: string,
    limit = 5,
): Promise<{ samples: string[]; titles: string[] }> {
    const posts = await store.listAccountPosts(accountId);
    const ranked = posts
        .filter((post) => post.body.trim() !== '')
        .sort((left, right) => engagementScore(right) - engagementScore(left) || right.createdAt - left.createdAt)
        .slice(0, Math.max(1, limit));
    const samples: string[] = [];
    const titles: string[] = [];
    let used = 0;
    for (const post of ranked) {
        const text = [post.title, post.body].filter((part) => part !== '').join('\n\n');
        const remaining = STYLE_MATERIAL_MAX_CHARS - used;
        if (remaining <= 0) break;
        samples.push(text.slice(0, remaining));
        titles.push(post.title);
        used += Math.min(text.length, remaining);
    }
    return { samples, titles };
}
