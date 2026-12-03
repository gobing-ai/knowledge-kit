import { posix, relative } from 'node:path';
import { createNodeFileSystem, type FileSystem, walkDir } from '@gobing-ai/ts-runtime';
import type { FindingCode, FindingRecord } from './findings';
import {
    classifyDocumentKind,
    type DocumentKind,
    extractExtensions,
    type PageFrontmatter,
    PageFrontmatterSchema,
    parseFrontmatter,
    resolveSlug,
} from './page';

/**
 * Vault index: every page parsed once, relative Markdown links resolved, outgoing edges and
 * backlinks built from one canonical resolver, with bounded redirect traversal (ADR-048 / ADR-063).
 */

const MAX_REDIRECT_HOPS = 8;
const EXTERNAL_SCHEME = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

/** One internal Markdown link occurrence (`[label](path)`) inside a page body. */
export interface LinkRef {
    /** Link target as written (a path, alias, slug, or page title, optionally with `#anchor`). */
    target: string;
    /** Display surface after `|` or Markdown `[label]`, when present. */
    surface: string | null;
    /** 1-based line number in the page body (or file-relative once indexed). */
    line: number;
}

/** One indexed page. */
export interface VaultPageEntry {
    path: string;
    slug: string;
    kind?: DocumentKind;
    frontmatter: PageFrontmatter;
    extensions?: Record<string, unknown>;
    body: string;
    /** 1-based line where the body starts in the file (frontmatter offset for file-relative lines). */
    bodyStartLine: number;
    links: LinkRef[];
    inbound: number;
}

/** One reserved navigation or log document (`index.md`, `MAP.md`, `log.md`). */
export interface ReservedDocument {
    path: string;
    kind: Exclude<DocumentKind, 'page'>;
    body: string;
    bodyStartLine: number;
    links: LinkRef[];
}

/** A parsed vault: pages keyed by path/slug/alias, backlinks, reserved docs, and findings. */
export interface VaultIndex {
    contentDir: string;
    pages: VaultPageEntry[];
    reserved: ReservedDocument[];
    bySlug: Map<string, VaultPageEntry>;
    byPath?: Map<string, VaultPageEntry>;
    byAlias?: Map<string, VaultPageEntry>;
    /** Target page path → sorted unique source page paths referencing it. */
    backlinks?: Map<string, string[]>;
    findings: FindingRecord[];
}

/** Toggle-aware line scanner that ignores fenced blocks and inline code spans. */
interface ScannedLine {
    line: number;
    /** Line content with inline code spans masked out. */
    text: string;
    inFence: boolean;
}

/** Split a body into scannable lines, skipping fenced code blocks and masking inline code spans. */
export function scanLines(body: string): ScannedLine[] {
    const result: ScannedLine[] = [];
    let inFence = false;
    body.split('\n').forEach((raw, index) => {
        const isFence = /^\s*(```|~~~)/.test(raw);
        if (isFence) inFence = !inFence;
        const masked = raw.replace(/`[^`]*`/g, (span) => ' '.repeat(span.length));
        result.push({ line: index + 1, text: masked, inFence: isFence ? true : inFence });
    });
    return result;
}

/** Decode a percent-encoded destination back to a vault path; a malformed escape is left verbatim. */
export function decodeHref(href: string): string {
    try {
        return decodeURIComponent(href);
    } catch {
        return href;
    }
}

/**
 * The one Markdown-link grammar every reader shares: the label allows `\.` escapes (a writer-escaped
 * `\]` inside a label) and the destination carries no space or paren. A factory, not a shared
 * literal, so no caller inherits another's `lastIndex`.
 */
export function markdownLinkPattern(): RegExp {
    return /(?<!!)\[((?:[^\]\\]|\\.)+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
}

/** Extract every internal Markdown link from a body, skipping code and external URLs. */
export function extractLinks(body: string): LinkRef[] {
    const links: LinkRef[] = [];
    for (const scanned of scanLines(body)) {
        if (scanned.inFence) continue;
        // Standard Markdown links `[label](href)` — exclude images `![...]` and external/anchor-only hrefs.
        for (const match of scanned.text.matchAll(markdownLinkPattern())) {
            const rawHref = (match[2] ?? '').trim();
            if (rawHref === '' || rawHref.startsWith('#') || EXTERNAL_SCHEME.test(rawHref)) continue;
            links.push({
                target: decodeHref(rawHref),
                surface: (match[1] ?? '').trim() || null,
                line: scanned.line,
            });
        }
    }
    return links;
}

/**
 * The one legacy wikilink grammar: `[[target]]` or `[[target|surface]]`. A factory, not a shared
 * literal, so no caller inherits another's `lastIndex`.
 */
export function wikilinkPattern(): RegExp {
    return /\[\[([^\]|]+?)(?:\|([^\]]+))?\]\]/g;
}

/** Body-relative line numbers still carrying legacy `[[wikilink]]` syntax outside code (ADR-067). */
export function findLegacyWikilinks(body: string): number[] {
    // Require the closing `]]`: a Markdown label that itself starts with `[` renders as `[[Draft\] Foo](./x.md)`
    // and contains `[[` without ever closing a wikilink (ADR-067 §Links), so the substring alone misfires.
    return scanLines(body)
        .filter((scanned) => !scanned.inFence && wikilinkPattern().test(scanned.text))
        .map((scanned) => scanned.line);
}

/** One `legacy-format` finding per body line still carrying `[[…]]`, mapped to file-relative lines. */
function legacyWikilinkFindings(path: string, body: string, bodyStartLine: number, findings: FindingRecord[]): void {
    for (const line of findLegacyWikilinks(body)) {
        findings.push({
            code: 'legacy-format',
            path,
            line: line + bodyStartLine - 1,
            message: "legacy '[[wikilink]]' syntax; run `kk wiki migrate-okf`",
        });
    }
}

function pageSlug(title: string): string {
    return resolveSlug(title);
}

async function listMarkdown(dir: string, fs: FileSystem): Promise<string[]> {
    const files = await walkDir(dir, fs);
    return files.filter((file) => file.endsWith('.md')).sort();
}

function duplicateSlugFindings(pages: VaultPageEntry[]): FindingRecord[] {
    const seen = new Map<string, string[]>();
    for (const page of pages) {
        const paths = seen.get(page.slug) ?? [];
        paths.push(page.path);
        seen.set(page.slug, paths);
    }
    const findings: FindingRecord[] = [];
    for (const [slug, paths] of seen) {
        if (paths.length < 2) continue;
        for (const path of paths) {
            findings.push({
                code: 'duplicate-slug',
                path,
                line: 1,
                message: `slug '${slug}' is shared by ${paths.length} pages`,
            });
        }
    }
    return findings;
}

function stripAnchor(target: string): string {
    const hash = target.indexOf('#');
    return (hash === -1 ? target : target.slice(0, hash)).trim();
}

function lookupDirect(index: VaultIndex, rawTarget: string, fromPath?: string): VaultPageEntry | undefined {
    const cleaned = stripAnchor(rawTarget).replace(/\\/g, '/');
    if (cleaned === '') return undefined;

    // 1. Canonical vault-relative path (bundle-root `/...` or relative `./`/`../` or `.md` path)
    const byPath = index.byPath;
    if (byPath !== undefined) {
        const candidates: string[] = [];
        if (cleaned.startsWith('/')) {
            candidates.push(posix.normalize(cleaned.slice(1)));
        } else if (
            fromPath !== undefined &&
            (cleaned.startsWith('./') || cleaned.startsWith('../') || cleaned.includes('/'))
        ) {
            const base = posix.dirname(fromPath.replace(/\\/g, '/'));
            candidates.push(posix.normalize(base === '.' ? cleaned : posix.join(base, cleaned)));
            candidates.push(posix.normalize(cleaned));
        } else {
            candidates.push(posix.normalize(cleaned));
        }
        for (const candidate of candidates) {
            const direct = byPath.get(candidate) ?? byPath.get(`${candidate}.md`);
            if (direct !== undefined) return direct;
        }
    }

    // 2. Declared aliases[]
    const aliasHit = index.byAlias?.get(cleaned.toLowerCase()) ?? index.byAlias?.get(resolveSlug(cleaned));
    if (aliasHit !== undefined) return aliasHit;

    // 3. Legacy title/slug match
    return index.bySlug.get(resolveSlug(cleaned));
}

function followRedirects(
    index: VaultIndex,
    start: VaultPageEntry,
): { entry: VaultPageEntry | undefined; cycle: boolean } {
    const visited = new Set<string>([start.path]);
    let current = start;
    for (let hops = 0; hops < MAX_REDIRECT_HOPS; hops += 1) {
        const redirectTo = current.frontmatter.redirect_to;
        if (redirectTo === undefined) return { entry: current, cycle: false };
        const next = lookupDirect(index, redirectTo, current.path);
        if (next === undefined) return { entry: current, cycle: false };
        if (visited.has(next.path)) return { entry: undefined, cycle: true };
        visited.add(next.path);
        current = next;
    }
    return { entry: undefined, cycle: true };
}

/** Resolve one link target (path → alias → slug, then bounded redirect traversal). */
export function resolveLink(index: VaultIndex, link: LinkRef, fromPath?: string): VaultPageEntry | undefined {
    const hit = lookupDirect(index, link.target, fromPath);
    if (hit === undefined) return undefined;
    const resolved = followRedirects(index, hit);
    return resolved.entry;
}

/** Build the vault index from `contentDir`, tolerating unparsable pages as findings. */
export async function buildVaultIndex(
    contentDir: string,
    fileSystem: FileSystem = createNodeFileSystem(),
): Promise<VaultIndex> {
    const pages: VaultPageEntry[] = [];
    const reserved: ReservedDocument[] = [];
    const findings: FindingRecord[] = [];
    for (const file of await listMarkdown(contentDir, fileSystem)) {
        const path = relative(contentDir, file).replace(/\\/g, '/');
        const kind = classifyDocumentKind(path);
        const text = await fileSystem.readFile(file);
        const parsed = parseFrontmatter(text);

        if (kind !== 'page' && parsed.errors.includes('missing-frontmatter')) {
            legacyWikilinkFindings(path, parsed.body, parsed.bodyStartLine, findings);
            reserved.push({
                path,
                kind,
                body: parsed.body,
                bodyStartLine: parsed.bodyStartLine,
                links: extractLinks(parsed.body).map((link) => ({
                    ...link,
                    line: link.line + parsed.bodyStartLine - 1,
                })),
            });
            continue;
        }

        // A page still carrying flat `sources` strings is single-format-incompatible: excluded with a
        // migration hint instead of being normalized on read (ADR-067).
        if (Array.isArray(parsed.data.sources) && parsed.data.sources.some((source) => typeof source === 'string')) {
            findings.push({
                code: 'legacy-format',
                path,
                line: 1,
                message: "legacy flat 'sources' entries; run `kk wiki migrate-okf`",
            });
            continue;
        }

        const validated = PageFrontmatterSchema.safeParse(parsed.data);
        if (parsed.errors.length > 0 || !validated.success) {
            const code: FindingCode = parsed.errors.includes('missing-frontmatter')
                ? 'missing-frontmatter'
                : 'invalid-frontmatter';
            const schemaMessage = validated.success
                ? ''
                : validated.error.issues
                      .map((issue) => `${issue.path.join('.') || 'frontmatter'}: ${issue.message}`)
                      .join('; ');
            findings.push({
                code,
                path,
                line: 1,
                message: parsed.errors[0] ?? schemaMessage,
            });
            continue;
        }
        // Legacy wikilinks stay indexed (unlike flat `sources`) but are reported for migration.
        legacyWikilinkFindings(path, parsed.body, parsed.bodyStartLine, findings);
        const extensions = extractExtensions(parsed.data);
        const page: VaultPageEntry = {
            path,
            slug: pageSlug(validated.data.title),
            kind,
            frontmatter: validated.data,
            ...(extensions !== undefined ? { extensions } : {}),
            body: parsed.body,
            bodyStartLine: parsed.bodyStartLine,
            links: extractLinks(parsed.body).map((link) => ({
                ...link,
                line: link.line + parsed.bodyStartLine - 1,
            })),
            inbound: 0,
        };
        pages.push(page);
    }

    const bySlug = new Map<string, VaultPageEntry>();
    const byPath = new Map<string, VaultPageEntry>();
    const byAlias = new Map<string, VaultPageEntry>();
    const backlinks = new Map<string, string[]>();

    for (const page of pages) {
        bySlug.set(page.slug, page);
        byPath.set(page.path, page);
        const aliases = page.extensions?.aliases;
        if (Array.isArray(aliases)) {
            for (const alias of aliases) {
                if (typeof alias !== 'string' || alias.trim() === '') continue;
                byAlias.set(alias.trim().toLowerCase(), page);
                const aliasSlug = resolveSlug(alias);
                if (aliasSlug !== '') byAlias.set(aliasSlug, page);
            }
        }
    }

    const index: VaultIndex = { contentDir, pages, reserved, bySlug, byPath, byAlias, backlinks, findings };

    // Detect redirect cycles
    for (const page of pages) {
        if (page.frontmatter.redirect_to === undefined) continue;
        const { cycle } = followRedirects(index, page);
        if (cycle) {
            findings.push({
                code: 'redirect-cycle',
                path: page.path,
                line: 1,
                message: `redirect_to '${page.frontmatter.redirect_to}' forms a cycle or exceeds max hops`,
            });
        }
    }

    // Build outgoing edges, inbound counts, and backlinks from the single resolver
    for (const page of pages) {
        for (const link of page.links) {
            const target = resolveLink(index, link, page.path);
            if (target !== undefined && target !== page) {
                target.inbound += 1;
                const list = backlinks.get(target.path) ?? [];
                if (!list.includes(page.path)) list.push(page.path);
                backlinks.set(target.path, list);
            }
        }
    }
    for (const doc of reserved) {
        for (const link of doc.links) {
            const target = resolveLink(index, link, doc.path);
            if (target !== undefined) {
                target.inbound += 1;
                const list = backlinks.get(target.path) ?? [];
                if (!list.includes(doc.path)) list.push(doc.path);
                backlinks.set(target.path, list);
            }
        }
    }
    for (const list of backlinks.values()) list.sort();

    findings.push(...duplicateSlugFindings(pages));
    return index;
}
