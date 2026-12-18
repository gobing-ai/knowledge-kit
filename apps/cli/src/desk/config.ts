import { basename, dirname, isAbsolute, join, relative } from 'node:path';
import type { FileSystem } from '@gobing-ai/ts-runtime';
import { z } from 'zod';
import { canonicalPlatformId } from './channels';
import { type DeskStyleCard, styleCatalog } from './style-presets';

/**
 * The kk-desk DURABLE config half (ADR-042 / ADR-069 R1).
 *
 * `~/.config/kk/desk/{styles.json,rules.json,readback.json}` holds what survives a works-dir wipe: the
 * operator's voice/style cards, the writing rules currently active, and where account metrics are read
 * back from. Workbench state (items, chat, metrics,
 * undo) lives in the `desk_*` tables of `<works_dir>/kk.db` and is disposable — the two halves never mix.
 */

/** One active writing rule — a directive the authoring prompt must obey. */
export interface DeskWritingRule {
    id: string;
    text: string;
    /** Inactive rules stay on disk for easy re-enabling; the prompt only carries active ones. */
    active: boolean;
}

/** The durable config as the CLI consumes it. */
export interface DeskConfig {
    /** The merged catalog: shipped presets plus the operator's own cards. */
    styles: DeskStyleCard[];
    /** Every stored writing rule, active or not. */
    rules: DeskWritingRule[];
}

const StyleCardSchema = z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    locale: z.enum(['zh-CN', 'en']),
    tone: z.string(),
    directives: z.array(z.string()),
});

const StylesFileSchema = z.object({ styles: z.array(StyleCardSchema) });
const RulesFileSchema = z.object({
    rules: z.array(z.object({ id: z.string().min(1), text: z.string(), active: z.boolean() })),
});

/**
 * The desk config root for a kk config file: `<config dir>/desk`.
 *
 * Derived from the resolved config path rather than hard-coding `~/.config/kk`, so a `KK_CONFIG`
 * override keeps the durable half beside the config it belongs to.
 *
 * @param configPath - the resolved kk config file (`resolveKkConfigPath()`).
 */
export function deskConfigDir(configPath: string): string {
    return join(dirname(configPath), 'desk');
}

/** The two durable files, absolute. */
export interface DeskConfigPaths {
    root: string;
    styles: string;
    rules: string;
    readback: string;
}

/**
 * Resolve the durable file paths for a kk config file.
 *
 * @param configPath - the resolved kk config file.
 */
export function deskConfigPaths(configPath: string): DeskConfigPaths {
    const root = deskConfigDir(configPath);
    return {
        root,
        styles: join(root, 'styles.json'),
        rules: join(root, 'rules.json'),
        readback: join(root, 'readback.json'),
    };
}

async function readJson(fs: FileSystem, path: string): Promise<unknown | null> {
    if (!(await fs.exists(path))) return null;
    const raw = await fs.readFile(path);
    try {
        return JSON.parse(raw) as unknown;
    } catch {
        throw new Error(`kk.desk.config.invalid: ${basename(path)} is not valid JSON`);
    }
}

/** Parse a durable config file, failing loud with the file named (a silent default would drop a voice). */
function parsedOrThrow<T>(schema: z.ZodType<T>, value: unknown, path: string): T {
    const result = schema.safeParse(value);
    if (!result.success) {
        throw new Error(
            `kk.desk.config.invalid: ${basename(path)} ${result.error.issues[0]?.message ?? 'failed validation'}`,
        );
    }
    return result.data;
}

/**
 * Read the operator's durable desk config and merge it with the shipped presets.
 *
 * A missing file is empty config, never an error — the workbench must open on a fresh machine. A
 * present but malformed file fails loudly: silently defaulting would drop the operator's voice.
 *
 * @param fs - filesystem seam.
 * @param configPath - the resolved kk config file.
 */
export async function readDeskConfig(fs: FileSystem, configPath: string): Promise<DeskConfig> {
    const paths = deskConfigPaths(configPath);
    const stylesRaw = await readJson(fs, paths.styles);
    const rulesRaw = await readJson(fs, paths.rules);
    const parsedStyles = stylesRaw === null ? { styles: [] } : parsedOrThrow(StylesFileSchema, stylesRaw, paths.styles);
    const parsedRules = rulesRaw === null ? { rules: [] } : parsedOrThrow(RulesFileSchema, rulesRaw, paths.rules);
    const userCards: DeskStyleCard[] = parsedStyles.styles.map((card) => ({ ...card, builtin: false }));
    return { styles: styleCatalog(userCards), rules: parsedRules.rules };
}

const PlatformMapSchema = <T extends z.ZodTypeAny>(value: T) => z.record(z.string().min(1), value);

const ReadbackFileSchema = z
    .object({
        botProfiles: PlatformMapSchema(z.string().min(1)).optional(),
        plans: PlatformMapSchema(z.string().min(1)).optional(),
        endpoints: PlatformMapSchema(
            z
                .string()
                .url()
                .regex(/^https?:\/\//, 'must be an http(s) URL'),
        ).optional(),
        cadence: PlatformMapSchema(z.string().min(1).max(60)).optional(),
    })
    .strict();

/** Where the first-party importer collects each platform's posts from (G867 R3). */
export interface DeskReadbackSources {
    botProfiles?: Record<string, string>;
    plans?: Record<string, string>;
    endpoints?: Record<string, string>;
    /** Per-platform schedule cadence the operator expects (e.g. `daily 09:00`); display only. */
    cadence?: Record<string, string>;
}

/** Re-key a platform map by canonical id (`wechat` → `wechatmp`, `xhs-pub` → `xhs`). */
function canonicalKeys(map: Record<string, string>, value: (raw: string) => string = (raw) => raw) {
    return Object.fromEntries(Object.entries(map).map(([key, raw]) => [canonicalPlatformId(key), value(raw)]));
}

/** A bot profile is one plain path segment (`kk bot plan <bot>` takes it as argv). */
const READBACK_BOT_NAME = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;

/** Loopback hosts a saved endpoint must never target (`kk bot exec` would collect this machine). */
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '0.0.0.0']);

/** Refuse a bot profile name that could step outside the inventory. */
function safeBotProfileName(name: string): string {
    if (!READBACK_BOT_NAME.test(name) || name.includes('..')) {
        throw new Error(`bot profile '${name}' is not a single path segment`);
    }
    return name;
}

/** Refuse a plan path that walks up from the desk config dir. */
function safePlanPath(plan: string): string {
    if (plan.trim() === '') throw new Error('plan path must not be empty');
    if (plan.split(/[\\/]/).includes('..')) {
        throw new Error(`plan path '${plan}' must not traverse parent directories`);
    }
    return plan;
}

/** `http(s)` endpoint that is not loopback — the only kind a saved readback source may point at. */
function safeEndpointUrl(url: string): string {
    let parsed: URL;
    try {
        parsed = new URL(url);
    } catch {
        throw new Error(`endpoint '${url}' is not a valid URL`);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error(`endpoint '${url}' must be an http(s) URL`);
    }
    if (LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
        throw new Error(`endpoint '${url}' must not target a loopback host`);
    }
    return url;
}

/** Canonicalize every platform key, optionally transforming each value. */
function canonicalReadbackMaps(
    sources: DeskReadbackSources,
    value: {
        botProfiles?: (raw: string) => string;
        plans?: (raw: string) => string;
        endpoints?: (raw: string) => string;
        cadence?: (raw: string) => string;
    } = {},
): DeskReadbackSources {
    return {
        ...(sources.botProfiles === undefined
            ? {}
            : { botProfiles: canonicalKeys(sources.botProfiles, value.botProfiles) }),
        ...(sources.plans === undefined ? {} : { plans: canonicalKeys(sources.plans, value.plans) }),
        ...(sources.endpoints === undefined ? {} : { endpoints: canonicalKeys(sources.endpoints, value.endpoints) }),
        ...(sources.cadence === undefined ? {} : { cadence: canonicalKeys(sources.cadence, value.cadence) }),
    };
}

/** A cadence label is display text (e.g. `daily 09:00`), trimmed and bounded. */
function safeCadence(cadence: string): string {
    const trimmed = cadence.trim();
    if (trimmed === '') throw new Error('cadence must not be empty');
    if (trimmed.length > 60) throw new Error(`cadence '${trimmed}' must be at most 60 characters`);
    return trimmed;
}

/** Anchor relative plan paths at the desk config dir, so the plans travel with `readback.json`. */
function anchorReadbackPlans(configPath: string, sources: DeskReadbackSources): DeskReadbackSources {
    if (sources.plans === undefined) return sources;
    const root = deskConfigDir(configPath);
    return {
        ...sources,
        plans: Object.fromEntries(
            Object.entries(sources.plans).map(([platform, plan]) => [
                platform,
                isAbsolute(plan) ? plan : join(root, plan),
            ]),
        ),
    };
}

/**
 * Relativize plan paths under the desk config dir before writing, so a Configure save seeded from the
 * anchored GET projection never turns sibling relative plans into machine-specific absolute paths.
 */
function unanchorReadbackPlans(configPath: string, sources: DeskReadbackSources): DeskReadbackSources {
    if (sources.plans === undefined) return sources;
    const root = deskConfigDir(configPath);
    return {
        ...sources,
        plans: Object.fromEntries(
            Object.entries(sources.plans).map(([platform, plan]) => {
                if (!isAbsolute(plan)) return [platform, plan];
                const rel = relative(root, plan);
                return [platform, rel === '' || rel.startsWith('..') || isAbsolute(rel) ? plan : rel];
            }),
        ),
    };
}

/** Validate + canonicalize operator-supplied sources; throws `kk.desk.config.invalid` naming the value. */
function validatedReadbackPayload(sources: DeskReadbackSources): DeskReadbackSources {
    try {
        return canonicalReadbackMaps(sources, {
            botProfiles: safeBotProfileName,
            plans: safePlanPath,
            endpoints: safeEndpointUrl,
            cadence: safeCadence,
        });
    } catch (error) {
        throw new Error(
            `kk.desk.config.invalid: readback.json ${error instanceof Error ? error.message : String(error)}`,
        );
    }
}

/**
 * Resolve candidate readback sources the way {@link readDeskReadback} projects `readback.json`:
 * canonical keys, anchored relative plans — refusing unsafe values first (write / Test Probe path).
 *
 * @param configPath - the resolved kk config file.
 * @param sources - operator-supplied sources (never read from disk here).
 */
export function resolveDeskReadback(configPath: string, sources: DeskReadbackSources): DeskReadbackSources {
    return anchorReadbackPlans(configPath, validatedReadbackPayload(sources));
}

/**
 * Save `<config dir>/desk/readback.json` from operator-supplied sources.
 *
 * Every value is validated before anything reaches disk: platform keys are canonicalized, plan paths
 * may not traverse (`..`), and endpoints must be non-loopback `http(s)` URLs. A plan path under the
 * desk config dir is stored relative to it (portable across machines; the read side anchors it) even
 * when the caller submitted the anchored absolute path it read from `GET /api/desk/readback`; other
 * values are stored verbatim, and the resolved projection is returned.
 *
 * @param fs - filesystem seam.
 * @param configPath - the resolved kk config file.
 * @param sources - the candidate sources the operator submitted.
 */
export async function writeDeskReadback(
    fs: FileSystem,
    configPath: string,
    sources: DeskReadbackSources,
): Promise<DeskReadbackSources> {
    const paths = deskConfigPaths(configPath);
    const payload = unanchorReadbackPlans(configPath, validatedReadbackPayload(sources));
    const parsed = parsedOrThrow(ReadbackFileSchema, payload, paths.readback);
    await fs.ensureDir(paths.root);
    await writeJson(fs, paths.readback, parsed);
    return anchorReadbackPlans(configPath, parsed);
}

/**
 * Read `<config dir>/desk/readback.json`: the operator-owned collection sources for the first-party
 * account importer.
 *
 * WHY a file and not code: selectors and JSON endpoints are site contracts that change without notice,
 * so the importer refuses to embed them; this is where the operator points it at a `kk bot plan` file
 * or a `kk bot exec` endpoint per platform. A relative plan path is anchored at the desk config dir, so
 * the plans travel with the file. A missing file is "nothing wired" (`{}`); a malformed one fails loud.
 *
 * @param fs - filesystem seam.
 * @param configPath - the resolved kk config file.
 */
export async function readDeskReadback(fs: FileSystem, configPath: string): Promise<DeskReadbackSources> {
    const paths = deskConfigPaths(configPath);
    const raw = await readJson(fs, paths.readback);
    if (raw === null) return {};
    const parsed = parsedOrThrow(ReadbackFileSchema, raw, paths.readback);
    let sources: DeskReadbackSources;
    try {
        sources = anchorReadbackPlans(configPath, canonicalReadbackMaps(parsed));
    } catch (error) {
        throw new Error(
            `kk.desk.config.invalid: readback.json ${error instanceof Error ? error.message : String(error)}`,
        );
    }
    return sources;
}

async function writeJson(fs: FileSystem, path: string, value: unknown): Promise<void> {
    await fs.writeFile(path, `${JSON.stringify(value, null, 2)}\n`);
}

/**
 * Save the operator's own style cards (shipped presets are never written).
 *
 * @param fs - filesystem seam.
 * @param configPath - the resolved kk config file.
 * @param userCards - the cards to persist; built-in ids are allowed (an override).
 */
export async function writeDeskStyles(
    fs: FileSystem,
    configPath: string,
    userCards: readonly DeskStyleCard[],
): Promise<void> {
    const paths = deskConfigPaths(configPath);
    await fs.ensureDir(paths.root);
    await writeJson(fs, paths.styles, {
        styles: userCards.map(({ id, name, locale, tone, directives }) => ({ id, name, locale, tone, directives })),
    });
}

/**
 * Save the writing rules verbatim (active and inactive both persist).
 *
 * @param fs - filesystem seam.
 * @param configPath - the resolved kk config file.
 * @param rules - the full rule list.
 */
export async function writeDeskRules(
    fs: FileSystem,
    configPath: string,
    rules: readonly DeskWritingRule[],
): Promise<void> {
    const paths = deskConfigPaths(configPath);
    await fs.ensureDir(paths.root);
    await writeJson(fs, paths.rules, {
        rules: rules.map(({ id, text, active }) => ({ id, text, active })),
    });
}

/**
 * Add or replace one rule and persist the list. Re-adding an existing id replaces its text and
 * keeps its id, so a prompt reference never dangles.
 *
 * @param fs - filesystem seam.
 * @param configPath - the resolved kk config file.
 * @param rule - the rule to upsert.
 */
export async function upsertDeskRule(
    fs: FileSystem,
    configPath: string,
    rule: DeskWritingRule,
): Promise<DeskWritingRule[]> {
    const current = await readDeskConfig(fs, configPath);
    const next = current.rules.filter((existing) => existing.id !== rule.id);
    next.push(rule);
    await writeDeskRules(fs, configPath, next);
    return next;
}
