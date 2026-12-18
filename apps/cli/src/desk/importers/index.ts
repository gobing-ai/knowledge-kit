import type { DeskStore } from '@gobing-ai/kk-store';
import type { BotInventoryEntry } from '@gobing-ai/publish-harness/browser';
import { NodeProcessExecutor } from '@gobing-ai/ts-runtime';
import { z } from 'zod';
import { readBotInventory } from '../bot-inventory';
import { canonicalPlatformId } from '../channels';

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

/** One captured reader comment on an imported post. */
export const ImportedCommentSchema = z
    .object({
        id: z.string().min(1).optional(),
        author: z.string().max(120).optional(),
        text: z.string().min(1).max(2000),
        createdAt: z.string().max(40).optional(),
        likes: z.number().int().min(0).optional(),
    })
    .strict();

/** A validated captured reader comment. */
export type ImportedComment = z.infer<typeof ImportedCommentSchema>;

/** One imported post as an adapter reports it. */
export const ImportedPostSchema = z
    .object({
        externalId: z.string().min(1),
        // Adapters report their own spelling (`wechat`); the stored dedupe key is the canonical id,
        // and a non-slug is a validation issue (the post is dropped), never a thrown sync.
        platform: z
            .string()
            .min(1)
            .transform((raw, ctx) => {
                try {
                    return canonicalPlatformId(raw);
                } catch (error) {
                    ctx.addIssue({ code: 'custom', message: (error as Error).message });
                    return z.NEVER;
                }
            }),
        title: z.string().default(''),
        body: z.string().default(''),
        url: z.string().optional(),
        publishedAt: z.string().optional(),
        views: z.number().int().min(0).default(0),
        likes: z.number().int().min(0).default(0),
        comments: z.number().int().min(0).default(0),
        shares: z.number().int().min(0).default(0),
        // Captured reader comment entries; the integer `comments` count above stays untouched so
        // existing importers and fixtures keep working.
        commentItems: z.array(ImportedCommentSchema).max(200).optional(),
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
    /**
     * Whether this adapter can run here, without side effects. `platform` narrows the answer to the
     * account being synced, so one platform's readiness never stands in for another's.
     */
    probe(platform?: string): Promise<ImporterProbe>;
    /**
     * Fetch one account's posts. Throws only for a real failure, never for "not configured".
     *
     * `platform` is optional for backwards compatibility (an adapter that serves one platform can
     * ignore it); the desk passes the account's platform so a multi-platform adapter can pick the
     * right source.
     */
    fetchAccount(handle: string, platform?: string): Promise<ImportedPost[]>;
}

/** The JSON both collection sources must answer with: a `posts` array of validated posts. */
export const BotReadbackPayloadSchema = z.object({ posts: z.array(ImportedPostSchema).default([]) }).strict();

/** Options for {@link botReadbackImporter}. */
export interface BotReadbackOptions {
    /** Platforms this adapter serves; defaults to the four bot-backed channels plus `medium`. */
    platforms?: readonly string[];
    /**
     * In-process seam: read what `kk` already captured. A `null` return means "nothing here", which is
     * `unavailable`, not an error. When wired it takes precedence over the bot driver.
     */
    readPosts?: (handle: string) => Promise<unknown[] | null>;
    /** Bot profile name per platform; defaults to the canonical platform id. */
    botProfiles?: Readonly<Record<string, string>>;
    /** Declarative collection plan per platform, run through `kk bot plan <bot> <plan>`. */
    plans?: Readonly<Record<string, string>>;
    /** JSON endpoint per platform (`{handle}` substituted), fetched through `kk bot exec <bot> <url>`. */
    endpoints?: Readonly<Record<string, string>>;
    /**
     * Lazy source loader (the CLI and Board wire `readDeskReadback`): read on every probe/fetch so an
     * edited `readback.json` applies without a restart, and a broken one surfaces as an
     * `unavailable` reason instead of failing the handler at boot. Its maps override the inline ones.
     */
    loadSources?: () => Promise<Pick<BotReadbackOptions, 'botProfiles' | 'plans' | 'endpoints'>>;
    /** `kk` binary; tests inject a fake. */
    bin?: string;
    /** No-shell process seam: argv only, never a shell string. */
    executor?: {
        run(input: {
            command: string;
            args: string[];
            timeout: number;
        }): Promise<{ exitCode: number; stdout: string; stderr: string }>;
    };
    /** Named-browser-bot inventory; defaults to the CLI-backed `readBotInventory()`. */
    listBots?: () => Promise<readonly BotInventoryEntry[]>;
    timeoutMs?: number;
    now?: () => Date;
}

/** The source maps the adapter collects through. */
type ReadbackSources = Pick<BotReadbackOptions, 'botProfiles' | 'plans' | 'endpoints'>;

/** The bot profile one platform reads through. */
function botNameFor(platform: string, sources: ReadbackSources): string {
    return sources.botProfiles?.[platform] ?? platform;
}

/** True when a platform has a plan or an endpoint to collect from. */
function configured(platform: string, sources: ReadbackSources): boolean {
    return sources.plans?.[platform] !== undefined || sources.endpoints?.[platform] !== undefined;
}

/** True when the inventory holds a profile for `name` that has not been recorded as expired. */
function botReady(bots: readonly BotInventoryEntry[], name: string, now: Date): { ready: boolean; reason?: string } {
    const entry = bots.find((candidate) => candidate.name === name);
    if (entry === undefined) {
        return { ready: false, reason: `no cached bot profile '${name}' — run kk bot login <url> --save ${name}` };
    }
    const expiresAt = entry.expiresAt === null ? null : new Date(entry.expiresAt);
    if (expiresAt !== null && !Number.isNaN(expiresAt.getTime()) && expiresAt.getTime() <= now.getTime()) {
        return { ready: false, reason: `bot profile '${name}' has expired — run kk bot login <url> --save ${name}` };
    }
    return { ready: true };
}

/**
 * The first-party adapter: read this workstation's own captured posts.
 *
 * Two collection sources, both configured by the operator and neither inventing a site contract:
 * a declarative `kk bot plan` file per platform, or a JSON endpoint reached through `kk bot exec`.
 * Selectors and endpoints belong to the site, so this adapter refuses to guess them — a platform
 * with neither configured is a named refusal, not a silently empty import.
 *
 * `readPosts` remains the in-process seam (the CLI wires it to the store's own capture/ledger reads)
 * and wins when wired.
 */
export function botReadbackImporter(options: BotReadbackOptions = {}): DeskAccountImporter {
    const platforms = options.platforms ?? ['xhs', 'wechatmp', 'juejin', 'x', 'medium'];
    const executor = options.executor ?? new NodeProcessExecutor();
    const bin = options.bin ?? 'kk';
    const loadBots = options.listBots ?? (() => readBotInventory());
    const now = options.now ?? (() => new Date());
    const sources = async (): Promise<ReadbackSources> =>
        options.loadSources === undefined ? options : { ...options, ...(await options.loadSources()) };

    /** Run one argv array and return stdout, mapping a non-zero exit to one actionable line. */
    const run = async (args: string[]): Promise<string> => {
        const result = await executor.run({ command: bin, args, timeout: options.timeoutMs ?? 120_000 });
        if (result.exitCode !== 0) {
            throw new Error(`${bin} exited ${result.exitCode}: ${result.stderr.trim().slice(0, 300)}`);
        }
        return result.stdout;
    };

    return {
        id: 'bot-readback',
        label: 'First-party bot readback',
        platforms,
        async probe(platform) {
            if (options.readPosts !== undefined) return { available: true };
            let src: ReadbackSources;
            try {
                src = await sources();
            } catch (error) {
                return { available: false, reason: error instanceof Error ? error.message : String(error) };
            }
            const wanted = (platform === undefined ? platforms : [platform]).filter((id) => configured(id, src));
            if (wanted.length === 0) {
                return {
                    available: false,
                    reason:
                        platform === undefined
                            ? 'no first-party readback source is wired in this build'
                            : `no first-party readback source configured for '${platform}' — add a plan or endpoint to <config>/desk/readback.json`,
                };
            }
            let bots: readonly BotInventoryEntry[] = [];
            try {
                bots = await loadBots();
            } catch (error) {
                return {
                    available: false,
                    reason: `cannot read the named-bot inventory (${error instanceof Error ? error.message : String(error)})`,
                };
            }
            const ready = wanted.filter((id) => botReady(bots, botNameFor(id, src), now()).ready);
            if (ready.length > 0) return { available: true };
            const first = botReady(bots, botNameFor(wanted[0] ?? '', src), now());
            return { available: false, reason: first.reason ?? 'no ready bot profile' };
        },
        async fetchAccount(handle, platform) {
            if (options.readPosts !== undefined) {
                const raw = await options.readPosts(handle);
                if (raw === null) return [];
                const posts: ImportedPost[] = [];
                for (const entry of raw) {
                    const parsed = ImportedPostSchema.safeParse(entry);
                    if (parsed.success) posts.push(parsed.data);
                }
                return posts;
            }
            const src = await sources();
            const configuredKeys = Object.keys(src.plans ?? src.endpoints ?? {});
            const target = platform ?? (configuredKeys.length === 1 ? configuredKeys[0] : undefined);
            if (target === undefined || !configured(target, src)) {
                throw new Error(
                    `kk.desk.import.unconfigured: no collection plan or endpoint configured for '${target ?? handle}'`,
                );
            }
            const bot = botNameFor(target, src);
            const plan = src.plans?.[target];
            if (plan !== undefined) {
                const stdout = await run(['bot', 'plan', bot, plan]);
                return postsFromArtifacts(stdout);
            }
            const url = (src.endpoints?.[target] ?? '').replace('{handle}', encodeURIComponent(handle));
            const stdout = await run(['bot', 'exec', bot, url]);
            const parsed = BotReadbackPayloadSchema.safeParse(JSON.parse(stdout));
            if (!parsed.success) {
                throw new Error(`kk.desk.import.invalid: ${parsed.error.issues[0]?.message ?? 'bad output'}`);
            }
            return parsed.data.posts;
        },
    };
}

/**
 * Pull posts out of a `kk bot plan` result.
 *
 * The plan's artifacts are plain text bodies: one of them is expected to carry `{ "posts": [...] }`.
 * Anything else (HTML, unrelated JSON) is ignored, so a plan may collect extra context freely.
 */
function postsFromArtifacts(stdout: string): ImportedPost[] {
    let payload: unknown;
    try {
        payload = JSON.parse(stdout);
    } catch {
        throw new Error('kk.desk.import.invalid: kk bot plan did not print JSON');
    }
    const artifacts = (payload as { artifacts?: unknown }).artifacts;
    if (!Array.isArray(artifacts)) return [];
    const posts: ImportedPost[] = [];
    for (const artifact of artifacts) {
        const body = (artifact as { body?: unknown }).body;
        if (typeof body !== 'string') continue;
        let candidate: unknown;
        try {
            candidate = JSON.parse(body);
        } catch {
            continue;
        }
        const parsed = BotReadbackPayloadSchema.safeParse(candidate);
        if (!parsed.success) continue;
        for (const post of parsed.data.posts) posts.push(post);
    }
    return posts;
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
        platforms: options.platforms ?? ['xhs', 'wechatmp', 'juejin', 'x', 'medium'],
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
    const probe = await options.importer.probe(options.platform);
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
    const posts = await options.importer.fetchAccount(options.handle, options.platform);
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
            commentsJson: JSON.stringify(post.commentItems ?? []),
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
