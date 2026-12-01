import { homedir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { createNodeFileSystem, type FileSystem } from '@gobing-ai/ts-runtime';
import { BotError, readBotMetadata, resolveBotProfileDir } from './bot';
import { lstat, realpath } from './bot-fs';

/**
 * Per-domain learned site context (0469, feature A26).
 *
 * An agent driving an unfamiliar console needs whatever the operator already learned about it —
 * which button signs in, where the composer lives — without re-deriving it every run. This module
 * reads that as **declarative data**: one manifest per domain plus Markdown notes, both inside a
 * root the operator owns. Nothing here executes site code (that is the rejected alternative from
 * the task Design), launches a browser, or reads `.works/`: the whole point is that `kk bot context`
 * answers instantly and offline.
 *
 * Layout, under each root:
 *
 * ```
 * <root>/<domain>/site.json      { schemaVersion, domain, match?, notes?, recipes? }
 * <root>/<domain>/notes/<name>.md
 * ```
 *
 * Containment is strict on purpose: a manifest may only name a two-segment `notes/<name>.md` inside
 * its own directory, the resolved path must stay under the root, and a symlinked note or manifest is
 * refused — a learned-notes file is not a way to read any other file on the machine.
 */

/** `site.json` schema version written and accepted by this implementation. */
export const SITE_CONTEXT_SCHEMA_VERSION = 1;
/** Per-note ceiling; a note is a hint sheet, not a document store. */
export const MAX_NOTE_BYTES = 64 * 1024;
/** Root directory name under both `<home>/.config/kk/` and `<cwd>/.kk/` (ADR-042). */
export const SITE_CONTEXT_DIRNAME = 'site-context';
/** One manifest per domain directory. */
export const SITE_CONTEXT_MANIFEST_FILE = 'site.json';
/** Notes live in this sub-directory; every declared note path starts with it. */
export const SITE_CONTEXT_NOTES_DIR = 'notes';

/** A hostname: at least two labels, no scheme, port, path or credential. */
const HOST_LABEL = '[a-z0-9](?:[a-z0-9-]*[a-z0-9])?';
const HOST_PATTERN = new RegExp(`^${HOST_LABEL}(?:\\.${HOST_LABEL})+$`, 'i');
/** A bare host the operator may pass where a bot name would otherwise be expected. */
const LOCAL_HOSTS = new Set(['localhost']);

/** The two roots, most-specific first. */
export interface SiteContextRoots {
    /** Project-local overlay (`<cwd>/.kk/site-context`); it wins over the user root. */
    project: string;
    /** User root (`<home>/.config/kk/site-context`). */
    user: string;
}

/**
 * Default roots (ADR-042): the project-local overlay under `<cwd>/.kk/`, the user root under
 * `<home>/.config/kk/`. `.works/` is never a source — it is disposable run output.
 */
export function defaultSiteContextRoots(options: { home?: string; cwd?: string } = {}): SiteContextRoots {
    const home = options.home ?? homedir();
    const cwd = options.cwd ?? process.cwd();
    return {
        project: join(cwd, '.kk', SITE_CONTEXT_DIRNAME),
        user: join(home, '.config', 'kk', SITE_CONTEXT_DIRNAME),
    };
}

/** One domain's learned context. */
export interface SiteContextManifest {
    schemaVersion: typeof SITE_CONTEXT_SCHEMA_VERSION;
    /** Directory name and matched host, e.g. `creator.xiaohongshu.com`. */
    domain: string;
    /**
     * `exact` (default) matches only `domain`; `subdomains` also matches any deeper host
     * (`*.domain`), which is how one sheet covers `www.` and `m.` of the same site.
     */
    match?: 'exact' | 'subdomains';
    /** Two-segment `notes/<name>.md` paths, relative to the manifest's directory. */
    notes?: string[];
    /** Declarative recipe metadata (selector hints, URLs). Strings only: never executable. */
    recipes?: Record<string, string>;
}

/** What one load found. */
export interface LoadedSiteContext {
    /** Normalized host that was asked for. */
    host: string;
    /** Root the winning manifest came from. */
    source: 'project' | 'user';
    /** Directory holding the manifest (absolute). */
    dir: string;
    manifest: SiteContextManifest;
    /** Notes in declaration order. */
    notes: Array<{ path: string; bytes: number; text: string }>;
}

/** Options for {@link loadSiteContext}. */
export interface SiteContextOptions {
    /** Roots to search; default {@link defaultSiteContextRoots}. */
    roots?: SiteContextRoots;
    /** Injected FileSystem for reads/listing. */
    fileSystem?: FileSystem;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** `true` for a hostname this module will match or look up. */
export function isSiteContextHost(value: string): boolean {
    return HOST_PATTERN.test(value) || LOCAL_HOSTS.has(value.toLowerCase());
}

/**
 * Normalize a host: lowercase, trailing dot dropped, port and path refused. A URL is not a host —
 * callers that hold one resolve its `hostname` first, because a URL can carry a grant in its query.
 */
export function normalizeSiteHost(value: string): string {
    const trimmed = value.trim().toLowerCase().replace(/\.$/, '');
    if (!isSiteContextHost(trimmed)) {
        throw new BotError('usage', 'host must be a bare hostname such as creator.example.com');
    }
    return trimmed;
}

/** `true` when `host` is covered by `domain` under the manifest's `match` rule. */
export function hostMatches(host: string, domain: string, match: 'exact' | 'subdomains' = 'exact'): boolean {
    if (host === domain) return true;
    return match === 'subdomains' && host.endsWith(`.${domain}`);
}

/**
 * Validate one parsed manifest and rebuild it, so an unlisted key never reaches a caller. Corrupt or
 * unsupported context is a `persistence` failure naming the file — a silently ignored sheet would
 * leave an agent acting on stale knowledge.
 */
export function validateSiteContext(raw: unknown, source = 'site context'): SiteContextManifest {
    if (!isRecord(raw)) throw new BotError('persistence', `${source}: expected a JSON object`);
    if (raw.schemaVersion !== SITE_CONTEXT_SCHEMA_VERSION) {
        throw new BotError('persistence', `${source}: unsupported schemaVersion ${JSON.stringify(raw.schemaVersion)}`);
    }
    if (typeof raw.domain !== 'string' || !isSiteContextHost(raw.domain)) {
        throw new BotError('persistence', `${source}: domain must be a bare hostname`);
    }
    let match: 'exact' | 'subdomains' | undefined;
    if (raw.match !== undefined) {
        if (raw.match !== 'exact' && raw.match !== 'subdomains') {
            throw new BotError('persistence', `${source}: match must be "exact" or "subdomains"`);
        }
        match = raw.match;
    }
    let notes: string[] | undefined;
    if (raw.notes !== undefined) {
        if (!Array.isArray(raw.notes)) throw new BotError('persistence', `${source}: notes must be an array`);
        const seen = new Set<string>();
        notes = raw.notes.map((entry, index) => {
            const notePath = validateNotePath(entry, `${source}: notes[${index}]`);
            if (seen.has(notePath)) throw new BotError('persistence', `${source}: notes[${index}] is a duplicate`);
            seen.add(notePath);
            return notePath;
        });
    }
    let recipes: Record<string, string> | undefined;
    if (raw.recipes !== undefined) {
        if (!isRecord(raw.recipes)) throw new BotError('persistence', `${source}: recipes must be an object`);
        recipes = {};
        for (const [key, value] of Object.entries(raw.recipes)) {
            if (typeof value !== 'string') {
                throw new BotError('persistence', `${source}: recipes.${key} must be a string`);
            }
            recipes[key] = value;
        }
    }
    return {
        schemaVersion: SITE_CONTEXT_SCHEMA_VERSION,
        domain: raw.domain,
        ...(match === undefined ? {} : { match }),
        ...(notes === undefined ? {} : { notes }),
        ...(recipes === undefined ? {} : { recipes }),
    };
}

function validateNotePath(value: unknown, source: string): string {
    if (typeof value !== 'string') throw new BotError('persistence', `${source} must be a string`);
    const segments = value.split('/');
    const name = segments[1];
    if (
        segments.length !== 2 ||
        segments[0] !== SITE_CONTEXT_NOTES_DIR ||
        name === undefined ||
        name === '' ||
        name === '.' ||
        name === '..' ||
        !name.endsWith('.md') ||
        name.includes('\\') ||
        name.includes('\0')
    ) {
        throw new BotError(
            'persistence',
            `${source} must be notes/<name>.md — exactly two segments, inside this domain's note directory`,
        );
    }
    return value;
}

/**
 * `true` when `candidate` resolves to a path under `root`. Both arguments are canonicalized first, so
 * a symlinked parent directory cannot make an escaping path look contained; the segment count is not
 * limited here because a note legitimately lives one directory deep.
 */
function isContained(root: string, candidate: string): boolean {
    const rel = relative(root, candidate);
    return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

/**
 * Read one domain's notes, refusing anything that is not a regular, non-symlinked file inside the
 * domain directory. A note over {@link MAX_NOTE_BYTES} fails the load: half a sheet is worse than a
 * named refusal, because an agent cannot tell what it is missing.
 */
async function readNotes(
    fileSystem: FileSystem,
    dir: string,
    notePaths: readonly string[],
): Promise<Array<{ path: string; bytes: number; text: string }>> {
    const notes: Array<{ path: string; bytes: number; text: string }> = [];
    for (const notePath of notePaths) {
        const directory = join(dir, SITE_CONTEXT_NOTES_DIR);
        const directoryStat = lstat(directory);
        if (directoryStat === null || !directoryStat.isDirectory() || directoryStat.isSymbolicLink()) {
            throw new BotError('persistence', `${directory}: notes must be a real directory, not a symlink`);
        }
        const absolute = join(dir, ...notePath.split('/'));
        const stat = lstat(absolute);
        if (stat === null || !stat.isFile() || stat.isSymbolicLink()) {
            throw new BotError('persistence', `${absolute}: note must be a regular file, not a symlink`);
        }
        if (!isContained(realpath(dir), realpath(absolute))) {
            throw new BotError('persistence', `${absolute}: note escapes its domain directory`);
        }
        const text = await fileSystem.readFile(absolute);
        const bytes = Buffer.byteLength(text, 'utf8');
        // shortcut: the whole file is read before the cap is applied; a 64 KiB note is the only
        // shape this supports, so a streaming reader buys nothing until larger notes are allowed.
        if (bytes > MAX_NOTE_BYTES) {
            throw new BotError('persistence', `${absolute}: note exceeds ${MAX_NOTE_BYTES} bytes`);
        }
        notes.push({ path: notePath, bytes, text });
    }
    return notes;
}

/** One candidate domain directory under a root. */
interface DomainCandidate {
    domain: string;
    dir: string;
    manifest: SiteContextManifest;
}

async function scanRoot(fileSystem: FileSystem, root: string, source: string): Promise<DomainCandidate[]> {
    const stat = lstat(root);
    if (stat === null) return [];
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
        throw new BotError('persistence', `${root}: a site-context root must be a real directory, not a symlink`);
    }
    let names: string[];
    try {
        names = await fileSystem.readDir(root);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
        throw new BotError('persistence', `${root}: cannot list the site-context root`);
    }
    const candidates: DomainCandidate[] = [];
    for (const name of names.sort()) {
        if (!isSiteContextHost(name)) continue;
        const dir = join(root, name);
        const dirStat = lstat(dir);
        if (dirStat === null || dirStat.isSymbolicLink() || !dirStat.isDirectory()) continue;
        const manifestPath = join(dir, SITE_CONTEXT_MANIFEST_FILE);
        const manifestStat = lstat(manifestPath);
        if (manifestStat === null) continue;
        if (!manifestStat.isFile() || manifestStat.isSymbolicLink()) {
            throw new BotError('persistence', `${manifestPath}: manifest must be a regular file, not a symlink`);
        }
        let raw: unknown;
        try {
            raw = JSON.parse(await fileSystem.readFile(manifestPath));
        } catch {
            throw new BotError('persistence', `${manifestPath}: not valid JSON (${source})`);
        }
        const manifest = validateSiteContext(raw, manifestPath);
        // The directory name is the identity: a manifest may not claim another site's sheet.
        if (manifest.domain !== name) {
            throw new BotError(
                'persistence',
                `${manifestPath}: domain '${manifest.domain}' does not match its directory '${name}'`,
            );
        }
        candidates.push({ domain: name, dir, manifest });
    }
    return candidates;
}

/**
 * Load the learned context for `host`, or `null` when no manifest covers it (an absent root is an
 * empty success, not an error).
 *
 * Precedence is deterministic: the project-local overlay before the user root; within one root an
 * exact domain before a `*.domain` sheet (more specific wins), then the longer domain, then
 * lexicographic. A manifest that exists but is invalid fails the load rather than being skipped —
 * a domain directory is a statement that this site has notes.
 */
export async function loadSiteContext(
    host: string,
    options: SiteContextOptions = {},
): Promise<LoadedSiteContext | null> {
    const wanted = normalizeSiteHost(host);
    const roots = options.roots ?? defaultSiteContextRoots();
    const fileSystem = options.fileSystem ?? createNodeFileSystem();
    const sources: Array<{ source: 'project' | 'user'; root: string }> = [
        { source: 'project', root: resolve(roots.project) },
        { source: 'user', root: resolve(roots.user) },
    ];
    const matches: Array<DomainCandidate & { source: 'project' | 'user'; rank: number }> = [];
    for (const [rank, entry] of sources.entries()) {
        for (const candidate of await scanRoot(fileSystem, entry.root, entry.source)) {
            const match = candidate.manifest.match ?? 'exact';
            if (!hostMatches(wanted, candidate.domain, match)) continue;
            matches.push({ ...candidate, source: entry.source, rank: rank * 2 + (match === 'subdomains' ? 1 : 0) });
        }
    }
    if (matches.length === 0) return null;
    matches.sort((left, right) => {
        if (left.rank !== right.rank) return left.rank - right.rank;
        if (left.domain.length !== right.domain.length) return right.domain.length - left.domain.length;
        return left.domain.localeCompare(right.domain);
    });
    const winner = matches[0] as DomainCandidate & { source: 'project' | 'user' };
    const notes = await readNotes(fileSystem, winner.dir, winner.manifest.notes ?? []);
    return { host: wanted, source: winner.source, dir: winner.dir, manifest: winner.manifest, notes };
}

/** Options for {@link resolveSiteContextTarget}. */
export interface SiteContextTargetOptions {
    /** Bot profile root; default `~/.config/kk/browser-profiles`. */
    root?: string;
    /** Injected FileSystem for the metadata read. */
    fileSystem?: FileSystem;
}

/** What `<bot-or-url>` resolved to. */
export interface SiteContextTarget {
    /** Normalized host to look up. */
    host: string;
    /** Bot name, when the target was a saved bot. */
    bot?: string;
    /** Saved origin+pathname the bot carries, when it carried one. */
    url?: string;
}

/**
 * Resolve `kk bot context`'s single argument to a host (0469 R3.1), without touching a browser: an
 * absolute http(s) URL contributes only its `hostname` (a query can carry a grant, and is never
 * echoed), a bare hostname is used as given, and anything else is a saved bot name whose
 * `bot.json` `defaultUrl` supplies the host.
 */
export async function resolveSiteContextTarget(
    target: string,
    options: SiteContextTargetOptions = {},
): Promise<SiteContextTarget> {
    const value = target.trim();
    if (value === '') throw new BotError('usage', 'expected a bot name, an http(s) URL or a hostname');
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
        let url: URL;
        try {
            url = new URL(value);
        } catch {
            throw new BotError('usage', 'invalid URL: expected an absolute http(s) URL');
        }
        if (url.protocol !== 'http:' && url.protocol !== 'https:') {
            throw new BotError('usage', 'URL must be http(s)');
        }
        return { host: normalizeSiteHost(url.hostname), url: `${url.origin}${url.pathname}` };
    }
    if (isSiteContextHost(value)) return { host: normalizeSiteHost(value) };

    const fileSystem = options.fileSystem ?? createNodeFileSystem();
    const profileDir = resolveBotProfileDir(value, { root: options.root });
    const metadataPath = join(profileDir, 'bot.json');
    const metadata = await readBotMetadata(fileSystem, metadataPath);
    if (metadata === null) {
        throw new BotError(
            lstat(profileDir) === null ? 'not-found' : 'persistence',
            `bot '${value}' has no saved default page — run \`kk bot login <url> --save ${value}\`, or pass a hostname`,
        );
    }
    let url: URL;
    try {
        url = new URL(metadata.defaultUrl);
    } catch {
        throw new BotError('persistence', `bot '${value}' has an unreadable saved default page`);
    }
    return { host: normalizeSiteHost(url.hostname), bot: value, url: metadata.defaultUrl };
}

export { BotError } from './bot';
