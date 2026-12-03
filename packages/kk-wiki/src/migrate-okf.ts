import { posix, relative } from 'node:path';
import { createNodeFileSystem, type FileSystem, walkDir } from '@gobing-ai/ts-runtime';
import { listRawSnapshotPaths, snapshotTokenMap } from './gc';
import { scanLines, wikilinkPattern } from './graph';
import { formatRelativeMdLink } from './link';
import {
    classifyDocumentKind,
    extractExtensions,
    PageFrontmatterSchema,
    type ParsedFrontmatter,
    parseFrontmatter,
    renderPage,
    resolveSlug,
    type WikiSourceRef,
} from './page';
import { applyManagedWrites, type PlannedFileWrite, sha256Hex } from './recovery';

/**
 * Explicit legacy-vault migration (ADR-067, docs/design/kk-wiki-okf-default.md §4).
 *
 * The only place legacy formats are parsed: flat `sources` strings and `[[wikilink]]` bodies are
 * converted once, explicitly, through the I2 recovery seam. Hot paths stay single-format, so nothing
 * here is reachable from `buildVaultIndex`. Dry-run is the default and touches nothing — not even
 * the vault lock.
 */

/** Inputs for {@link migrateVaultToOkf}. */
export interface MigrateOkfOptions {
    vaultRoot: string;
    contentDir: string;
    rawDir: string;
    apply?: boolean;
    includeUserEdited?: boolean;
    fileSystem?: FileSystem;
}

/** One file the migration would rewrite. */
export interface MigratePagePlan {
    path: string;
    sourcesConverted: number;
    linksConverted: number;
}

/** Migration outcome: the plan, what was skipped, what was kept verbatim, and what was written. */
export interface MigrateOkfReport {
    planned: MigratePagePlan[];
    refused: string[];
    warnings: string[];
    applied: boolean;
    changed: string[];
    operationId?: string;
}

/** Thrown when a file changed between plan and apply; carries the recoverable operation id. */
export class MigrateOkfConflictError extends Error {
    constructor(
        readonly operationId: string,
        readonly conflicts: string[],
    ) {
        super(
            `migrate-okf conflicted on ${conflicts.join(', ')} (operation ${operationId}); run \`kk wiki recover ${operationId}\``,
        );
        this.name = 'MigrateOkfConflictError';
    }
}

interface MigrationTarget {
    path: string;
    title: string;
}

/** Path → alias → slug lookup, mirroring `graph.ts` `lookupDirect` without building the vault index. */
interface MigrationResolver {
    byPath: Map<string, MigrationTarget>;
    bySlug: Map<string, MigrationTarget>;
    byAlias: Map<string, MigrationTarget>;
}

interface MigrationFile {
    path: string;
    text: string;
    parsed: ParsedFrontmatter;
}

/** A factory, not a shared literal, so no caller inherits another's `lastIndex`. */
function stripAnchor(target: string): string {
    const hash = target.indexOf('#');
    return (hash === -1 ? target : target.slice(0, hash)).trim();
}

function buildResolver(files: MigrationFile[]): MigrationResolver {
    const byPath = new Map<string, MigrationTarget>();
    const bySlug = new Map<string, MigrationTarget>();
    const byAlias = new Map<string, MigrationTarget>();
    for (const file of files) {
        const rawTitle = file.parsed.data.title;
        const title = typeof rawTitle === 'string' ? rawTitle.trim() : '';
        const target: MigrationTarget = { path: file.path, title };
        byPath.set(file.path, target);
        if (title === '') continue;
        const slug = resolveSlug(title);
        if (!bySlug.has(slug)) bySlug.set(slug, target);
        const aliases = file.parsed.data.aliases;
        if (!Array.isArray(aliases)) continue;
        for (const alias of aliases) {
            if (typeof alias !== 'string' || alias.trim() === '') continue;
            const key = alias.trim().toLowerCase();
            const aliasSlug = resolveSlug(alias);
            if (!byAlias.has(key)) byAlias.set(key, target);
            if (aliasSlug !== '' && !byAlias.has(aliasSlug)) byAlias.set(aliasSlug, target);
        }
    }
    return { byPath, bySlug, byAlias };
}

function resolveTarget(resolver: MigrationResolver, rawTarget: string, fromPath: string): MigrationTarget | undefined {
    const cleaned = stripAnchor(rawTarget).replace(/\\/g, '/');
    if (cleaned === '') return undefined;

    const candidates: string[] = [];
    if (cleaned.startsWith('/')) {
        candidates.push(posix.normalize(cleaned.slice(1)));
    } else if (cleaned.startsWith('./') || cleaned.startsWith('../') || cleaned.includes('/')) {
        const base = posix.dirname(fromPath);
        candidates.push(posix.normalize(base === '.' ? cleaned : posix.join(base, cleaned)));
        candidates.push(posix.normalize(cleaned));
    } else {
        candidates.push(posix.normalize(cleaned));
    }
    for (const candidate of candidates) {
        const hit = resolver.byPath.get(candidate) ?? resolver.byPath.get(`${candidate}.md`);
        if (hit !== undefined) return hit;
    }
    return (
        resolver.byAlias.get(cleaned.toLowerCase()) ??
        resolver.byAlias.get(resolveSlug(cleaned)) ??
        resolver.bySlug.get(resolveSlug(cleaned))
    );
}

/**
 * Rewrite `[[target]]` / `[[target|surface]]` outside fences and inline code.
 *
 * `scanLines` blanks inline-code spans with spaces, so a match index maps 1:1 onto the original
 * line and every other byte of the file stays untouched.
 */
function rewriteWikilinks(
    path: string,
    body: string,
    resolver: MigrationResolver,
    warnings: string[],
): { body: string; linksConverted: number } {
    const lines = body.split('\n');
    let linksConverted = 0;
    for (const scanned of scanLines(body)) {
        if (scanned.inFence) continue;
        const original = lines[scanned.line - 1];
        if (original === undefined) continue;
        let rewritten = '';
        let cursor = 0;
        for (const match of scanned.text.matchAll(wikilinkPattern())) {
            const rawTarget = (match[1] ?? '').trim();
            const surface = (match[2] ?? '').trim();
            const target = resolveTarget(resolver, rawTarget, path);
            if (target === undefined) {
                warnings.push(`${path}:${scanned.line}: unresolved wikilink '${rawTarget}' kept`);
                continue;
            }
            const label = surface !== '' ? surface : target.title !== '' ? target.title : target.path;
            const hash = rawTarget.indexOf('#');
            const anchor = hash === -1 ? '' : rawTarget.slice(hash + 1).trim();
            const replacement = formatRelativeMdLink(path, target.path, label, anchor);
            const start = match.index ?? 0;
            rewritten += original.slice(cursor, start) + replacement;
            cursor = start + match[0].length;
            linksConverted += 1;
        }
        if (cursor > 0) lines[scanned.line - 1] = rewritten + original.slice(cursor);
    }
    return { body: lines.join('\n'), linksConverted };
}

/** Convert flat `sources` strings against `raw/`; object entries pass through, unresolved tokens are kept. */
function convertSources(
    path: string,
    value: unknown,
    tokenMap: Map<string, string>,
    vaultRoot: string,
    warnings: string[],
): { sources: WikiSourceRef[]; converted: number } | undefined {
    if (!Array.isArray(value) || !value.some((entry) => typeof entry === 'string')) return undefined;
    let converted = 0;
    const sources = value.map((entry: unknown): WikiSourceRef => {
        if (typeof entry !== 'string') return entry as WikiSourceRef;
        converted += 1;
        const token = entry.trim();
        const snapshotPath = tokenMap.get(token);
        if (snapshotPath === undefined) {
            warnings.push(`${path}: unresolved source '${token}' kept`);
            return { id: token, uri: token };
        }
        const snapshotId = (snapshotPath.split('/').pop() ?? snapshotPath).replace(/\.md$/, '');
        return { id: snapshotId, uri: relative(vaultRoot, snapshotPath).replace(/\\/g, '/'), snapshotId };
    });
    return { sources, converted };
}

/** Replace only the `sources` block, leaving every other frontmatter byte intact. */
function spliceSources(text: string, sources: unknown[]): string {
    const lines = text.split('\n');
    const close = lines.findIndex((line, index) => index > 0 && line.trim() === '---');
    const start =
        close < 0 ? -1 : lines.findIndex((line, index) => index > 0 && index < close && /^sources:/.test(line));
    if (start < 0) return text;
    let end = start + 1;
    while (end < close && continuesSourcesBlock(lines[end] ?? '')) end += 1;
    const block = Bun.YAML.stringify({ sources }, null, 2)
        .replace(/[ \t]+$/gm, '')
        .trimEnd()
        .split('\n');
    return [...lines.slice(0, start), ...block, ...lines.slice(end)].join('\n');
}

/**
 * A frontmatter block's `sources:` entry continues while the next line is indented, blank, a
 * comment, or a column-0 sequence item — YAML allows a sequence at its key's own indentation, and
 * a URL token (`- https://…`) is such an item, not a new key.
 */
function continuesSourcesBlock(line: string): boolean {
    if (line.trim() === '' || line.trim().startsWith('#')) return true;
    if (/^\s/.test(line)) return true;
    return /^-(\s|$)/.test(line);
}

/** Render a sources-changed page: canonical `renderPage` once it validates, else splice only `sources`. */
function renderMigrated(file: MigrationFile, sources: unknown[], body: string): string {
    const data = { ...file.parsed.data, sources };
    const validated = PageFrontmatterSchema.safeParse(data);
    if (file.parsed.errors.length > 0 || !validated.success) {
        const spliced = spliceSources(file.text, sources);
        return spliced.slice(0, spliced.length - file.parsed.body.length) + body;
    }
    const extensions = extractExtensions(data);
    return renderPage(
        extensions === undefined
            ? { path: file.path, frontmatter: validated.data, body }
            : { path: file.path, frontmatter: validated.data, extensions, body },
    );
}

/**
 * Plan (and optionally apply) the one-time legacy → canonical conversion of a vault.
 *
 * Every planned write goes through one `applyManagedWrites({ kind: 'migrate-okf' })` call with
 * per-file preimage hashes, so an interrupted run reconciles via `kk wiki recover <operationId>`.
 */
export async function migrateVaultToOkf(options: MigrateOkfOptions): Promise<MigrateOkfReport> {
    const fs = options.fileSystem ?? createNodeFileSystem();
    const files: MigrationFile[] = [];
    for (const file of (await walkDir(options.contentDir, fs)).filter((entry) => entry.endsWith('.md')).sort()) {
        const path = relative(options.contentDir, file).replace(/\\/g, '/');
        const text = await fs.readFile(file);
        files.push({ path, text, parsed: parseFrontmatter(text) });
    }
    const resolver = buildResolver(files);
    const tokenMap = snapshotTokenMap(await listRawSnapshotPaths(options.rawDir, fs), options.vaultRoot);

    const planned: MigratePagePlan[] = [];
    const refused: string[] = [];
    const warnings: string[] = [];
    const writes: PlannedFileWrite[] = [];

    for (const file of files) {
        const isPage = classifyDocumentKind(file.path) === 'page';
        if (isPage && file.parsed.data.user_edited === true && options.includeUserEdited !== true) {
            refused.push(file.path);
            continue;
        }
        const sources = isPage
            ? convertSources(file.path, file.parsed.data.sources, tokenMap, options.vaultRoot, warnings)
            : undefined;
        const links = rewriteWikilinks(file.path, file.parsed.body, resolver, warnings);
        const sourcesConverted = sources?.converted ?? 0;
        if (sourcesConverted === 0 && links.linksConverted === 0) continue;
        // Reserved docs and pages without flat sources only swap their body bytes.
        const content =
            sources === undefined
                ? file.text.slice(0, file.text.length - file.parsed.body.length) + links.body
                : renderMigrated(file, sources.sources, links.body);
        if (content === file.text) continue;
        planned.push({ path: file.path, sourcesConverted, linksConverted: links.linksConverted });
        writes.push({ path: file.path, content, preimageSha256: sha256Hex(file.text) });
    }

    if (options.apply !== true || writes.length === 0) {
        return { planned, refused, warnings, applied: false, changed: [] };
    }
    const result = await applyManagedWrites({
        vaultRoot: options.vaultRoot,
        contentDir: options.contentDir,
        kind: 'migrate-okf',
        writes,
        fileSystem: fs,
    });
    if (result.status === 'conflicted') {
        throw new MigrateOkfConflictError(
            result.operationId,
            result.conflicts.map((conflict) => conflict.path),
        );
    }
    return {
        planned,
        refused,
        warnings,
        applied: true,
        changed: result.applied,
        operationId: result.operationId,
    };
}
