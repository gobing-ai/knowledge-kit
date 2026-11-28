import { join, resolve } from 'node:path';
import type { PluginRecord } from '@gobing-ai/kk-core';
import { parseProfile } from '@gobing-ai/kk-store';
import { createNodeFileSystem, type FileSystem } from '@gobing-ai/ts-runtime';
import { z } from 'zod';

// 0361 R2: the preset contract and its resolver live in the neutral publish core now.
import { resolveDefaultPackageRoot, resolvePresetFromRoots, SLUG_REGEX } from './publish-core';

export type { PublishPreset, PublishPresetTarget, PublishWindow } from './publish-core';
export {
    loadPublishPreset,
    PublishPresetSchema,
    PublishPresetTargetSchema,
    PublishWindowSchema,
} from './publish-core';

/** Origin of the resolved publication targets (task 0300). */
export const ItcTargetsOriginSchema = z.enum([
    'explicit-targets',
    'explicit-preset',
    'workflow-config',
    'topic-profile',
    'none',
]);

/** Where the resolved publication targets came from. */
export type ItcTargetsOrigin = z.infer<typeof ItcTargetsOriginSchema>;

/** Schema for a target selector inside an ITC plan request. */
export const ItcPlanTargetRequestSchema = z
    .object({
        plugin: z.string().min(1),
        profile: z.string().min(1).optional(),
    })
    .strict();

/** Parsed target selector (plugin plus optional profile). */
export type ItcPlanTargetRequest = z.infer<typeof ItcPlanTargetRequestSchema>;

/** Target sources in precedence order: explicit targets, explicit preset, workflow config, topic profile. */
export interface ItcTargetSelection {
    explicitTargets?: string | readonly ItcPlanTargetRequest[];
    explicitPreset?: string;
    workflowConfigPreset?: string;
    topicProfile?: string;
    topicProfilePath?: string;
    projectRoot?: string;
    packageRoot?: string;
}

/** Resolved targets with their origin and, for presets, the preset name and digest. */
export interface ResolvedItcTargets {
    targets: ItcPlanTargetRequest[];
    origin: ItcTargetsOrigin;
    presetName?: string;
    presetDigest?: string;
}

/** Schema for substantive ITC publish plan request. */
export const ItcPlanRequestSchema = z.object({
    schemaVersion: z.literal(1).optional(),
    workDir: z.string().min(1),
    sourceLocale: z.string().min(1),
    live: z.boolean(),
    targets: z.array(ItcPlanTargetRequestSchema),
    origin: ItcTargetsOriginSchema.optional(),
    presetName: z.string().optional(),
    presetDigest: z.string().optional(),
    sourceContentDigest: z.string().optional(),
    configDigest: z.string().optional(),
});

/** Parsed ITC publish plan request. */
export type ItcPlanRequest = z.infer<typeof ItcPlanRequestSchema>;

/** One content variant the plan renders: file, adaptation flag, limits and switches. */
export interface ItcPlanVariantEntry {
    file: string;
    adapt: boolean;
    limits?: Record<string, unknown>;
    switches: Record<string, unknown>;
}

/** Per-target plan row: plugin, profile, variant, transport, mode and payload binding. */
export interface ItcPlanTargetDetail {
    target: string;
    plugin: string;
    profile: string;
    variant: string;
    transport: 'fanout' | 'browser';
    mode?: 'draft' | 'live';
    payloadPath?: string;
    payloadDigest?: string;
    metadata: Record<string, unknown>;
}

/** Full ITC publish plan: variants, fanout and browser routes, and per-target details. */
export interface ItcPublishPlan {
    schemaVersion?: 1;
    origin?: ItcTargetsOrigin;
    presetName?: string;
    presetDigest?: string;
    live: boolean;
    sourceLocale: string;
    variants: Record<string, ItcPlanVariantEntry>;
    fanout: Array<{ variant: string; targets: string[] }>;
    browser: Array<{ target: string; variant: string }>;
    targets?: ItcPlanTargetDetail[];
    /** Non-fatal planning notes: targets skipped for an unmet requirement (e.g. missing cover). */
    warnings?: string[];
}

/** Parse comma-separated target tokens: `medium-pub,qiita-pub:article` */
function parseTargetTokens(raw: string): ItcPlanTargetRequest[] {
    const tokens = raw
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
    if (tokens.length === 0) {
        throw new Error('explicit targets input is empty');
    }
    return tokens.map((token) => {
        const colonIdx = token.indexOf(':');
        if (colonIdx !== -1) {
            return {
                plugin: token.slice(0, colonIdx),
                profile: token.slice(colonIdx + 1),
            };
        }
        return { plugin: token };
    });
}

/**
 * Normalize target list: collapse exact duplicate `(plugin, profile)` pairs. Distinct profiles for
 * one plugin are legal (0460 R1) — the plan keys them apart; equal *resolved* pairs (an omitted
 * profile versus the plugin's explicit default) collapse later, where the manifest is known.
 */
function normalizeTargetList(targets: readonly ItcPlanTargetRequest[]): ItcPlanTargetRequest[] {
    if (targets.length === 0) {
        throw new Error('explicit targets input is empty');
    }
    const seen = new Set<string>();
    const unique: ItcPlanTargetRequest[] = [];
    for (const t of targets) {
        const pair = `${t.plugin}\u0000${t.profile ?? ''}`;
        if (seen.has(pair)) continue;
        seen.add(pair);
        unique.push({ plugin: t.plugin, ...(t.profile ? { profile: t.profile } : {}) });
    }
    return unique;
}

/** The `4-publish/` artifacts one target key owns, in the order the writers produce them. */
function keyedArtifacts(key: string): string[] {
    return [
        `content.${key}.json`,
        `receipts/${key}.json`,
        `fanout-result.${key}.json`,
        `fanout-result.${key}.retry.json`,
    ];
}

/**
 * Refuse a plan whose keys cannot name distinct artifacts (0460 R2). A key is one file-name
 * component, and its payload, receipt and aggregate names must not collide with another key's or
 * with a planned variant file — an ambiguity would make one profile overwrite or read another's
 * artifact. Case-folded because macOS filesystems are.
 */
function assertDistinctTargetArtifacts(keys: readonly string[], variants: Record<string, ItcPlanVariantEntry>): void {
    const owners = new Map<string, string>([['content.json', 'the plan']]);
    for (const entry of Object.values(variants)) owners.set(entry.file.toLowerCase(), 'the plan');
    for (const key of keys) {
        // One file-name component only: a separator or a null byte would let a key address another
        // row's (or another directory's) artifact.
        if (key === '.' || key === '..' || key.includes('/') || key.includes('\\') || key.includes('\u0000')) {
            throw new Error(`ambiguous target key '${key}': a key must be one file-name component`);
        }
        for (const artifact of keyedArtifacts(key)) {
            const id = artifact.toLowerCase();
            const prior = owners.get(id);
            if (prior !== undefined) {
                throw new Error(`ambiguous target key '${key}': ${artifact} is also written by ${prior}`);
            }
            owners.set(id, `target '${key}'`);
        }
    }
}

/**
 * Resolve target selection by strict frozen precedence (task 0300):
 * explicit --targets > explicit --publish-preset > resolved workflows.kk-itc.publish_preset > topicProfile.publishPreset > none.
 */
export async function resolveItcTargets(
    input: ItcTargetSelection,
    fs: FileSystem = createNodeFileSystem(),
): Promise<ResolvedItcTargets> {
    const projectRoot = input.projectRoot ? resolve(input.projectRoot) : process.cwd();
    const packageRoot = input.packageRoot ? resolve(input.packageRoot) : await resolveDefaultPackageRoot(fs);

    // 1. Explicit --targets
    if (input.explicitTargets !== undefined) {
        if (typeof input.explicitTargets === 'string') {
            if (input.explicitTargets.trim() === '') {
                throw new Error('explicit targets input is empty');
            }
            const parsed = parseTargetTokens(input.explicitTargets);
            return {
                targets: normalizeTargetList(parsed),
                origin: 'explicit-targets',
            };
        }
        if (Array.isArray(input.explicitTargets)) {
            if (input.explicitTargets.length === 0) {
                throw new Error('explicit targets input is empty');
            }
            return {
                targets: normalizeTargetList(input.explicitTargets),
                origin: 'explicit-targets',
            };
        }
    }

    // 2. Explicit --publish-preset
    if (input.explicitPreset !== undefined) {
        if (input.explicitPreset.trim() === '') {
            throw new Error('explicit publish preset input is empty');
        }
        const { preset, digest } = await resolvePresetFromRoots(
            fs,
            input.explicitPreset.trim(),
            projectRoot,
            packageRoot,
        );
        return {
            targets: normalizeTargetList(preset.targets),
            origin: 'explicit-preset',
            presetName: preset.name,
            presetDigest: digest,
        };
    }

    // 3. Resolved workflows.kk-itc.publish_preset
    if (input.workflowConfigPreset !== undefined) {
        if (input.workflowConfigPreset.trim() === '') {
            throw new Error('workflow config publish preset input is empty');
        }
        const { preset, digest } = await resolvePresetFromRoots(
            fs,
            input.workflowConfigPreset.trim(),
            projectRoot,
            packageRoot,
        );
        return {
            targets: normalizeTargetList(preset.targets),
            origin: 'workflow-config',
            presetName: preset.name,
            presetDigest: digest,
        };
    }

    // 4. Topic profile's publishPreset
    if (input.topicProfile !== undefined) {
        const topicSlug = input.topicProfile.trim();
        if (!SLUG_REGEX.test(topicSlug)) {
            throw new Error('topicProfile must be a lowercase hyphenated slug');
        }
        const profilePath =
            input.topicProfilePath !== undefined && (await fs.exists(input.topicProfilePath))
                ? input.topicProfilePath
                : resolve(packageRoot, 'plugins/kk/decisions/extract', `${topicSlug}.yaml`);
        if (await fs.exists(profilePath)) {
            const profile = parseProfile(await fs.readFile(profilePath));
            if (profile.publishPreset) {
                const { preset, digest } = await resolvePresetFromRoots(
                    fs,
                    profile.publishPreset,
                    projectRoot,
                    packageRoot,
                );
                return {
                    targets: normalizeTargetList(preset.targets),
                    origin: 'topic-profile',
                    presetName: preset.name,
                    presetDigest: digest,
                };
            }
        }
    }

    // 5. No targets
    return {
        targets: [],
        origin: 'none',
    };
}

/** Check whether a cover image exists under 4-illustrations/cover.* */
async function hasCoverImage(fs: FileSystem, workDir: string): Promise<boolean> {
    const dir = join(workDir, '4-illustrations');
    if (!(await fs.exists(dir))) return false;
    try {
        const files = await fs.readDir(dir);
        return files.some((f) => f.startsWith('cover.'));
    } catch {
        return false;
    }
}

/** Check whether 4-publish/content.json exists and has valid ordered metadata.images */
async function hasOrderedImages(fs: FileSystem, workDir: string): Promise<boolean> {
    const path = join(workDir, '4-publish', 'content.json');
    if (!(await fs.exists(path))) return false;
    try {
        const data = JSON.parse(await fs.readFile(path)) as { metadata?: Record<string, unknown> };
        const images = data.metadata?.images;
        return (
            Array.isArray(images) &&
            images.length > 0 &&
            (
                await Promise.all(
                    images.map(
                        async (img) =>
                            typeof img === 'string' &&
                            img.trim().length > 0 &&
                            (await fs.exists(resolve(workDir, img))),
                    ),
                )
            ).every(Boolean)
        );
    } catch {
        return false;
    }
}

/**
 * Substantive native ITC publication planner.
 * Resolves targets against discovered plugin capabilities without central channel tables.
 */
export async function buildItcPublishPlan(
    request: ItcPlanRequest,
    plugins: readonly PluginRecord[],
    fs: FileSystem = createNodeFileSystem(),
): Promise<ItcPublishPlan> {
    const pluginsByName = new Map<string, PluginRecord>(plugins.map((p) => [p.name, p]));
    const hasCover = await hasCoverImage(fs, request.workDir);

    // Resolve every requested pair against the discovered manifest first: an omitted profile is the
    // plugin's default, so `{plugin}` and `{plugin, defaultProfile}` are one target and collapse.
    type PublishingManifest = NonNullable<PluginRecord['publishing']>;
    const uniqueTargets: Array<{
        plugin: PluginRecord;
        name: string;
        profile: string;
        /** The manifest profile the pair resolved to; validated here, so the loop needs no re-check. */
        binding: PublishingManifest['profiles'][string];
    }> = [];
    const seenPairs = new Set<string>();

    for (const t of request.targets) {
        const plugin = pluginsByName.get(t.plugin);
        if (plugin?.kind !== 'publish' || !plugin.publishing) {
            throw new Error(`unsupported publish target: ${t.plugin} (unknown or not an article target)`);
        }
        const profileName = t.profile ?? plugin.publishing.defaultProfile;
        const binding = plugin.publishing.profiles[profileName];
        if (binding === undefined) {
            throw new Error(`target ${t.plugin} has no profile "${profileName}"`);
        }
        const pair = `${t.plugin}\u0000${profileName}`;
        if (seenPairs.has(pair)) continue;
        seenPairs.add(pair);
        uniqueTargets.push({ plugin, name: t.plugin, profile: profileName, binding });
    }

    // A key is frozen by the REQUESTED profile set, before cover filtering: a sibling skipped for an
    // unmet requirement must not rename the row that survives (0460 R2).
    const profilesPerPlugin = new Map<string, number>();
    for (const target of uniqueTargets) {
        profilesPerPlugin.set(target.name, (profilesPerPlugin.get(target.name) ?? 0) + 1);
    }
    const keyOf = (target: { name: string; profile: string }): string =>
        (profilesPerPlugin.get(target.name) ?? 0) > 1 ? `${target.name}.${target.profile}` : target.name;

    const variants: Record<string, ItcPlanVariantEntry> = {};
    const fanoutMap = new Map<string, string[]>();
    const browser: Array<{ target: string; variant: string }> = [];
    const targetDetails: ItcPlanTargetDetail[] = [];
    const warnings: string[] = [];

    for (const targetReq of uniqueTargets) {
        const profileName = targetReq.profile;
        const profile = targetReq.binding;
        const targetKey = keyOf(targetReq);

        const modeKey = request.live ? 'live' : 'draft';
        const modeBinding = profile.modes[modeKey];
        if (!modeBinding) {
            if (request.live) {
                throw new Error(`target ${targetReq.name} refuses a live publish`);
            }
            throw new Error(`target ${targetReq.name} has no draft mode; it needs publish_live=true`);
        }

        if (profile.requires?.cover && !hasCover) {
            // One unmet requirement skips only this target; the rest of the plan still materializes.
            warnings.push(`skipped ${targetKey}: needs a cover image at 4-illustrations/cover.* in ${request.workDir}`);
            continue;
        }

        if (profile.requires?.orderedImages && !(await hasOrderedImages(fs, request.workDir))) {
            throw new Error(
                `target ${targetReq.name} requires ordered metadata.images with real paths; a hero cover alone does not satisfy that requirement`,
            );
        }

        const locale = profile.locale === 'source' ? request.sourceLocale : profile.locale;
        const format = profile.format;
        const variant = `${locale}-${format}`;
        const sharesSourceArticle = variant === `${request.sourceLocale}-article`;
        const file = sharesSourceArticle ? 'content.json' : `content.${variant}.json`;
        const adapt = !sharesSourceArticle;

        const switches = { ...modeBinding.metadata };

        if (!variants[variant]) {
            variants[variant] = {
                file,
                adapt,
                limits: profile.limits ?? (sharesSourceArticle ? undefined : {}),
                switches: {},
            };
        }
        Object.assign(variants[variant].switches, switches);

        // A plugin that declares a browser session drives a real browser profile: dispatch it serially.
        // The dispatch groups keep their plugin selectors: the key belongs to the plan row, not to the
        // executable a group hands the payload to (0460 R2).
        const isBrowser = targetReq.plugin.browserSession !== undefined;

        if (isBrowser) {
            browser.push({ target: targetReq.name, variant });
        } else {
            const group = fanoutMap.get(variant);
            if (group) {
                if (!group.includes(targetReq.name)) group.push(targetReq.name);
            } else {
                fanoutMap.set(variant, [targetReq.name]);
            }
        }

        targetDetails.push({
            target: targetKey,
            plugin: targetReq.name,
            profile: profileName,
            variant,
            transport: isBrowser ? 'browser' : 'fanout',
            mode: modeKey,
            metadata: switches,
        });
    }

    const fanout = [...fanoutMap.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([variant, targets]) => ({ variant, targets }));

    // Keys exist before this point, so an ambiguous namespace is refused before the plan is usable.
    assertDistinctTargetArtifacts(
        targetDetails.map((target) => target.target),
        variants,
    );

    return {
        ...(request.schemaVersion !== undefined ? { schemaVersion: 1, targets: targetDetails } : {}),
        ...(request.origin !== undefined ? { origin: request.origin } : {}),
        ...(request.presetName !== undefined ? { presetName: request.presetName } : {}),
        ...(request.presetDigest !== undefined ? { presetDigest: request.presetDigest } : {}),
        ...(warnings.length > 0 ? { warnings } : {}),
        live: request.live,
        sourceLocale: request.sourceLocale,
        variants,
        fanout,
        browser,
    };
}
