import { basename, dirname, isAbsolute, join } from 'node:path';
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
    })
    .strict();

/** Where the first-party importer collects each platform's posts from (G867 R3). */
export interface DeskReadbackSources {
    botProfiles?: Record<string, string>;
    plans?: Record<string, string>;
    endpoints?: Record<string, string>;
}

/** Re-key a platform map by canonical id (`wechat` → `wechatmp`, `xhs-pub` → `xhs`). */
function canonicalKeys(map: Record<string, string>, value: (raw: string) => string = (raw) => raw) {
    return Object.fromEntries(Object.entries(map).map(([key, raw]) => [canonicalPlatformId(key), value(raw)]));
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
        sources = {
            ...(parsed.botProfiles === undefined ? {} : { botProfiles: canonicalKeys(parsed.botProfiles) }),
            ...(parsed.plans === undefined
                ? {}
                : { plans: canonicalKeys(parsed.plans, (plan) => (isAbsolute(plan) ? plan : join(paths.root, plan))) }),
            ...(parsed.endpoints === undefined ? {} : { endpoints: canonicalKeys(parsed.endpoints) }),
        };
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
