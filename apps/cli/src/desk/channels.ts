import type { PluginRecord } from '@gobing-ai/kk-core';
import type { BotInventoryEntry } from '@gobing-ai/publish-harness/browser';
import type { FileSystem } from '@gobing-ai/ts-runtime';
import { probePlugin, resolvePresetFromRoots } from '../publish-core';
import { targetId } from '../publish-matrix';

/**
 * The manifest-driven channel catalog (G867 R1/R2).
 *
 * WHY this exists: the desk used to carry a hardcoded six-name platform enum that did not even match
 * the canonical plugin names (`wechat` vs `wechatmp-pub`). The manifests are the inventory — adding a
 * `plugins/publishings/<name>-pub` plugin must add a channel here with no code change — so every
 * platform identifier the desk validates or stores comes from this module.
 *
 * Readiness is assembled, never invented: the plugin's own `check` probe says whether the transport
 * works, and the named-browser-bot inventory (`listBots()`) says whether a bound profile exists. A
 * bot-bound channel with no profile is `needs-login` even when the probe passes, because the probe
 * cannot see a missing profile.
 */

/** How many plugin readiness probes run at once (each spawns a child, some drive a browser). */
const PROBE_CONCURRENCY = 4;

/** Canonical platform ids are plugin-name slugs: lowercase, digits, single hyphens. */
const PLATFORM_ID = /^[a-z][a-z0-9-]*$/;

/** Offline entries (CSV imports, hand-kept accounts) have no plugin behind them. */
export const MANUAL_PLATFORM = 'manual';

/**
 * Legacy aliases, kept readable forever: desk.db rows and operator habits predate the canonical
 * manifest names, and `wechat` is the one that ever shipped.
 */
const LEGACY_PLATFORM_ALIASES: Readonly<Record<string, string>> = { wechat: 'wechatmp' };

/** Canonical platform id for a plugin name or a raw platform string. Throws on a non-slug. */
export function canonicalPlatformId(raw: string): string {
    const lowered = raw.trim().toLowerCase();
    const stripped = lowered.endsWith('-pub') ? lowered.slice(0, -'-pub'.length) : lowered;
    const canonical = LEGACY_PLATFORM_ALIASES[stripped] ?? stripped;
    if (!PLATFORM_ID.test(canonical)) {
        throw new Error(`not a canonical platform id: '${raw}' (expected a lowercase plugin-name slug)`);
    }
    return canonical;
}

/** True when a raw value normalizes to a canonical platform id. */
export function isCanonicalPlatformId(raw: string): boolean {
    try {
        canonicalPlatformId(raw);
        return true;
    } catch {
        return false;
    }
}

/** Every canonical platform the manifests declare, plus `manual`, sorted and deduped. */
export function discoverPlatformIds(plugins: readonly PluginRecord[]): string[] {
    const ids = new Set<string>([MANUAL_PLATFORM]);
    for (const plugin of plugins) {
        if (plugin.kind !== 'publish') continue;
        ids.add(canonicalPlatformId(plugin.name));
    }
    return [...ids].sort();
}

/** One channel's readiness verdict. */
export interface ChannelReadiness {
    status: 'ready' | 'needs-login' | 'unavailable' | 'unknown';
    reason?: string;
}

/** The named browser bot bound to a channel, when the manifest declares one. */
export interface ChannelBot {
    /** The profile name the manifest binds (`browserSession.profileName`). */
    name: string;
    exists: boolean;
    /** `null` when the inventory carries no session facts — never a claim of a live login. */
    loggedIn: boolean | null;
    /** RFC 3339 instant of the inventory read. */
    checkedAt: string;
}

/** One row of `GET /api/desk/channels`. */
export interface ChannelReadinessRow {
    platform: string;
    plugin: string;
    defaultProfile: string;
    profiles: string[];
    bot: ChannelBot | null;
    readiness: ChannelReadiness;
}

/** What one plugin readiness probe answers. */
export interface PluginCheckResult {
    ok: boolean;
    detail?: string;
}

/** Options for {@link collectChannelReadiness}. */
export interface CollectChannelOptions {
    plugins: readonly PluginRecord[];
    /** Named-browser-bot inventory (`listBots()`); a thrown read degrades to "no bot". */
    listBots: () => Promise<readonly BotInventoryEntry[]>;
    /** Plugin readiness probe seam; defaults to the shipped `check` entry. */
    pluginCheck?: (plugin: PluginRecord) => Promise<PluginCheckResult>;
    /** Probe cache; omit to probe every call. */
    cache?: ChannelProbeCache;
    now?: () => Date;
}

/** A TTL cache over the plugin readiness probe, with a per-plugin escape hatch for refresh. */
export interface ChannelProbeCache {
    probe(pluginName: string, run: () => Promise<PluginCheckResult>): Promise<PluginCheckResult>;
    /** Drop one plugin's cached result, or the whole cache when no name is given. */
    invalidate(pluginName?: string): Promise<void>;
}

/** Options for {@link createChannelProbeCache}. */
export interface ChannelProbeCacheOptions {
    /** How long a probe result stays usable. Studio reads this cache; a refresh bypasses it. */
    ttlMs: number;
    now?: () => number;
}

/** Build the TTL probe cache. A rejected probe is never cached. */
export function createChannelProbeCache(options: ChannelProbeCacheOptions): ChannelProbeCache {
    const now = options.now ?? (() => Date.now());
    const entries = new Map<string, { at: number; result: PluginCheckResult }>();
    return {
        async probe(pluginName, run) {
            const cached = entries.get(pluginName);
            if (cached !== undefined && now() - cached.at < options.ttlMs) return cached.result;
            const result = await run();
            entries.set(pluginName, { at: now(), result });
            return result;
        },
        async invalidate(pluginName) {
            if (pluginName === undefined) entries.clear();
            else entries.delete(pluginName);
        },
    };
}

/** The bot profile a publish manifest binds, if any. */
function botProfileName(plugin: PluginRecord): string | null {
    const session = (plugin as { browserSession?: { profileName?: unknown } }).browserSession;
    const name = session?.profileName;
    return typeof name === 'string' && name !== '' ? name : null;
}

/** Resolve one channel's bot row from the inventory. */
function botRow(name: string, bots: readonly BotInventoryEntry[], checkedAt: string, now: Date): ChannelBot {
    const entry = bots.find((candidate) => candidate.name === name);
    if (entry === undefined) return { name, exists: false, loggedIn: null, checkedAt };
    // Session facts only exist once a login wrote them; an absent `expiresAt` is "no known expiry",
    // never "expired". A present-but-past instant is the one honest "logged out" signal.
    const expiresAt = entry.expiresAt === null ? null : new Date(entry.expiresAt);
    const expired = expiresAt !== null && !Number.isNaN(expiresAt.getTime()) && expiresAt.getTime() <= now.getTime();
    const loggedIn = entry.metadata === null ? (expired ? false : null) : !expired;
    return { name, exists: true, loggedIn, checkedAt };
}

/** Assemble one readiness row. A missing or expired bot outranks a passing probe. */
function readinessOf(bot: ChannelBot | null, probe: PluginCheckResult): ChannelReadiness {
    if (bot !== null && !bot.exists) {
        return {
            status: 'needs-login',
            reason: `no cached bot profile '${bot.name}' — run kk bot login <url> --save ${bot.name}`,
        };
    }
    if (bot !== null && bot.loggedIn === false) {
        return {
            status: 'needs-login',
            reason: `bot profile '${bot.name}' has expired — run kk bot login <url> --save ${bot.name}`,
        };
    }
    if (!probe.ok) return { status: 'unavailable', ...(probe.detail ? { reason: probe.detail } : {}) };
    return { status: 'ready' };
}

/**
 * Build the channel catalog: one row per discovered publish plugin, with bot binding, profiles and
 * a cached readiness probe.
 *
 * @throws never for an unreachable inventory or a crashed probe — both degrade to a status, because
 *   a readiness read must not take the Studio tab down.
 */
export async function collectChannelReadiness(options: CollectChannelOptions): Promise<ChannelReadinessRow[]> {
    const now = (options.now ?? (() => new Date()))();
    const checkedAt = now.toISOString();
    let bots: readonly BotInventoryEntry[] = [];
    try {
        bots = await options.listBots();
    } catch {
        // A missing/unreadable bot root is "no cached profile", not a failed route.
    }
    const runProbe = options.pluginCheck ?? ((plugin: PluginRecord) => probePlugin(plugin));
    const targets = options.plugins.filter((plugin) => plugin.kind === 'publish');
    const rows = new Array<ChannelReadinessRow>(targets.length);

    /** Probe one plugin, mapping a crash to `unknown` — a failed probe is data, not a failed route. */
    const rowFor = async (plugin: PluginRecord, index: number): Promise<void> => {
        const profileName = botProfileName(plugin);
        const bot = profileName === null ? null : botRow(profileName, bots, checkedAt, now);
        const base = {
            platform: canonicalPlatformId(plugin.name),
            plugin: plugin.name,
            defaultProfile: plugin.publishing?.defaultProfile ?? '',
            profiles: Object.keys(plugin.publishing?.profiles ?? {}).sort(),
            bot,
        };
        try {
            const run = () => runProbe(plugin);
            const probe = options.cache === undefined ? await run() : await options.cache.probe(plugin.name, run);
            rows[index] = { ...base, readiness: readinessOf(bot, probe) };
        } catch (error) {
            const detail = error instanceof Error ? error.message : String(error);
            rows[index] = { ...base, readiness: { status: 'unknown', reason: detail } };
        }
    };

    // A probe spawns a child process, and each may drive a browser: run a bounded few at a time so a
    // cold Studio read is one probe wave, not 23 sequential waits (G867 R2 "never blocks").
    let next = 0;
    const worker = async (): Promise<void> => {
        while (next < targets.length) {
            const index = next;
            next += 1;
            const plugin = targets[index];
            if (plugin !== undefined) await rowFor(plugin, index);
        }
    };
    await Promise.all(Array.from({ length: Math.min(PROBE_CONCURRENCY, targets.length) }, worker));
    return rows.sort((left, right) => left.platform.localeCompare(right.platform));
}

/** The shipped publish presets `GET /api/desk/channels` exposes for the Publish Center matrix. */
export const PUBLISH_PRESET_SLUGS = [
    'itc-main',
    'desk-article',
    'desk-image',
    'desk-music',
    'desk-podcast',
    'desk-video',
] as const;

/** One preset target, resolved to the display fields the channel matrix filters on. */
export interface PublishPresetTargetRow {
    id: string;
    plugin: string;
    profile: string | null;
    variant: string | null;
    tier: number;
    mode: 'off' | 'dummy' | 'draft' | 'live';
    required: boolean;
    transport: 'fanout' | 'browser';
}

/** One row of the `presets` list on `GET /api/desk/channels`. */
export interface PublishPresetRow {
    name: string;
    digest: string;
    targets: PublishPresetTargetRow[];
}

/**
 * Load the shipped publish presets through the one preset resolver (`resolvePresetFromRoots`).
 *
 * WHY: the board must never carry a second channel-to-format table — the preset JSON files are the
 * inventory, so a target added to `plugins/kk/publish-presets/*.json` shows up here with no code
 * change. A missing or unreadable preset is skipped rather than failing the channel catalog.
 */
export async function collectPublishPresets(
    fs: FileSystem,
    projectRoot: string,
    packageRoot: string,
): Promise<PublishPresetRow[]> {
    const rows: PublishPresetRow[] = [];
    for (const slug of PUBLISH_PRESET_SLUGS) {
        try {
            const { preset, digest } = await resolvePresetFromRoots(fs, slug, projectRoot, packageRoot);
            rows.push({
                name: preset.name,
                digest,
                targets: preset.targets.map((target) => ({
                    id: targetId(target),
                    plugin: target.plugin,
                    profile: target.profile ?? null,
                    variant: target.variant ?? null,
                    tier: target.tier ?? 3,
                    mode: target.mode ?? 'draft',
                    required: target.required ?? false,
                    transport: target.transport ?? 'fanout',
                })),
            });
        } catch {
            // Optional preset: absent or malformed JSON must not empty the whole catalog.
        }
    }
    return rows;
}
