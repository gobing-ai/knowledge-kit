import { join, posix } from 'node:path';
import { createNodeFileSystem, type FileSystem } from '@gobing-ai/ts-runtime';
import { scanLines, type VaultIndex } from './graph';
import { parseFrontmatter, parsePage, type VaultPage } from './page';
import { applyManagedWrites, type PlannedFileWrite, sha256Hex } from './recovery';
import { applyWriteToPage } from './write';

/**
 * Unlinked-mention detection and repair (task 0356, docs/design/kk-wiki.md §2 `link`).
 *
 * Candidates are existing page titles only — a general vocabulary matcher floods a growing vault.
 * Fenced blocks and inline code are skipped by the shared line scanner; wikilinks, Markdown links
 * (label and destination), autolinks and bare URLs are masked so a title inside a URL is never
 * rewritten into a link.
 */

/** One prose mention of a page title that carries no link. */
export interface Mention {
    path: string;
    line: number;
    slug: string;
    /** Vault-relative path of the mentioned page, for the relative href. */
    targetPath: string;
    surface: string;
    text: string;
}

/** One page changed (or refused) by a fix pass. */
export interface LinkFixResult {
    changed: string[];
    refused: string[];
    mentions: Mention[];
    operationId?: string;
}

/** Thrown when a page changed between planning and the guarded write; carries the recoverable operation id. */
export class LinkFixConflictError extends Error {
    constructor(
        readonly operationId: string,
        readonly conflicts: string[],
    ) {
        super(
            `link --fix conflicted on ${conflicts.join(', ')} (operation ${operationId}); run \`kk wiki recover ${operationId}\``,
        );
        this.name = 'LinkFixConflictError';
    }
}

/**
 * `[label](href)` for a page-to-page link: `./`-prefixed unless the relative href already starts
 * with `.`. Labels escape `]`; the href — and an optional `#anchor` — is percent-encoded so a space,
 * bracket or `#` in either stays a valid CommonMark destination the hot path can re-parse
 * (ADR-067 §Links).
 */
export function formatRelativeMdLink(fromPath: string, targetPath: string, label: string, anchor?: string): string {
    const href = posix.relative(posix.dirname(fromPath), targetPath);
    const encoded = encodeHref(href.startsWith('.') ? href : `./${href}`);
    const fragment = anchor === undefined || anchor === '' ? '' : `#${encodeHref(anchor)}`;
    return `[${label.replace(/\]/g, '\\]')}](${encoded}${fragment})`;
}

/** Percent-encode the destination characters that would end it early or open a fragment. */
function encodeHref(href: string): string {
    return href.replace(
        /[%()<>[\]\s#?"'`]/g,
        (char) => `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`,
    );
}

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function titlePattern(title: string): RegExp {
    return new RegExp(`(?<![\\w\\[|])${escapeRegExp(title)}(?![\\w\\]])`, 'i');
}

/** Spans a title match must never land in, in masking order (wikilinks before Markdown links). */
const PROTECTED_SPANS = [
    /\[\[[^\]]*\]\]/g, // wikilink
    /!?\[(?:[^\]\\]|\\.)*\]\([^)]*\)/g, // Markdown link or image; label allows `\]` escapes
    /<[a-z][a-z0-9+.-]*:[^>\s]*>/gi, // autolink
    /\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, // bare URL
];

/** Blank every protected span in one already code-masked line, preserving offsets. */
function maskLine(line: string): string {
    let masked = line;
    for (const pattern of PROTECTED_SPANS) masked = masked.replace(pattern, (span) => ' '.repeat(span.length));
    return masked;
}

/** Same-length copy of `text` with code, links and URLs blanked, so match offsets map back 1:1. */
function maskText(text: string): string {
    return scanLines(text)
        .map((scanned) => (scanned.inFence ? ' '.repeat(scanned.text.length) : maskLine(scanned.text)))
        .join('\n');
}

/** Replace the first unprotected match of `pattern` in `text`; unchanged when there is none. */
function replaceFirstUnprotected(text: string, pattern: RegExp, replacement: string): string {
    const hit = pattern.exec(maskText(text));
    if (hit === null) return text;
    return text.slice(0, hit.index) + replacement + text.slice(hit.index + hit[0].length);
}

/** Find prose mentions of indexed page titles, skipping lines that already link that page. */
export function findMentions(index: VaultIndex): Mention[] {
    const mentions: Mention[] = [];
    const titles = index.pages
        .map((page) => ({ page, title: page.frontmatter.title.trim() }))
        .filter((entry) => entry.title.length >= 3);
    for (const page of index.pages) {
        const linked = new Set(page.links.map((link) => link.target.toLowerCase()));
        for (const scanned of scanLines(page.body)) {
            if (scanned.inFence) continue;
            const masked = maskLine(scanned.text);
            for (const { page: target, title } of titles) {
                if (target.slug === page.slug || linked.has(target.slug) || linked.has(title.toLowerCase())) continue;
                const hit = titlePattern(title).exec(masked);
                if (hit === null) continue;
                mentions.push({
                    path: page.path,
                    line: scanned.line + page.bodyStartLine - 1,
                    slug: target.slug,
                    targetPath: target.path,
                    surface: title,
                    text: title,
                });
                break;
            }
        }
    }
    return mentions;
}

/**
 * Rewrite one body: replace the first unlinked occurrence of each mention's title.
 *
 * `lineOffset` converts the file-relative mention line back to a body index.
 */
function rewriteBody(body: string, pageMentions: Mention[], lineOffset: number): string {
    const lines = body.split('\n');
    for (const mention of pageMentions) {
        const index = mention.line - lineOffset;
        const line = lines[index];
        if (line === undefined) continue;
        lines[index] = replaceFirstUnprotected(
            line,
            titlePattern(mention.text),
            formatRelativeMdLink(mention.path, mention.targetPath, mention.surface),
        );
    }
    return lines.join('\n');
}

/**
 * Plan (or apply) the reported mentions on their pages.
 *
 * A `user_edited` page is never written here: `link --fix` rewrites the whole body, and routing
 * that through the guard's append would duplicate the entire page under `## AI Updates`. Guarded
 * pages are reported in `refused` (also in dry-run) and keep their original bytes.
 *
 * Writes go through `applyManagedWrites` under the vault lock, like every other mutating verb
 * (docs/design/kk-wiki-workspace.md §5); `dryRun` plans without locking or writing.
 */
export async function fixLinks(
    index: VaultIndex,
    options: { date: string; vaultRoot: string; dryRun?: boolean; contentDir?: string; fileSystem?: FileSystem },
): Promise<LinkFixResult> {
    const fs = options.fileSystem ?? createNodeFileSystem();
    const contentDir = options.contentDir ?? index.contentDir;
    const mentions = findMentions(index);
    const grouped = new Map<string, Mention[]>();
    for (const mention of mentions) {
        const list = grouped.get(mention.path) ?? [];
        list.push(mention);
        grouped.set(mention.path, list);
    }
    const refused: string[] = [];
    const writes: PlannedFileWrite[] = [];
    for (const [path, pageMentions] of grouped) {
        const raw = await fs.readFile(join(contentDir, path));
        const page: VaultPage = parsePage(raw, path);
        if (page.frontmatter.user_edited === true) {
            refused.push(path);
            continue;
        }
        const rewritten = rewriteBody(page.body, pageMentions, parseFrontmatter(raw).bodyStartLine);
        const { text } = applyWriteToPage(page, rewritten, { mode: 'full', date: options.date });
        writes.push({ path, content: text, preimageSha256: sha256Hex(raw) });
    }
    const planned = writes.map((write) => write.path);
    if (options.dryRun === true || writes.length === 0) return { changed: planned, refused, mentions };
    const result = await applyManagedWrites({
        vaultRoot: options.vaultRoot,
        contentDir,
        kind: 'link-fix',
        writes,
        fileSystem: fs,
    });
    if (result.status === 'conflicted') {
        throw new LinkFixConflictError(
            result.operationId,
            result.conflicts.map((conflict) => conflict.path),
        );
    }
    return { changed: result.applied, refused, mentions, operationId: result.operationId };
}

/**
 * Link the first occurrence of each existing page title inside arbitrary text.
 *
 * Used by the write verbs (`summarize`, `synthesize`) so agent-authored prose enters the vault
 * already wired into the graph, without a second mention pass.
 */
export function linkTitlesInText(index: VaultIndex, text: string, fromPath: string): string {
    let linked = text;
    const titles = index.pages
        .map((page) => ({ path: page.path, title: page.frontmatter.title.trim() }))
        .filter((entry) => entry.title.length >= 3)
        .sort((a, b) => b.title.length - a.title.length);
    for (const { path, title } of titles) {
        linked = replaceFirstUnprotected(linked, titlePattern(title), formatRelativeMdLink(fromPath, path, title));
    }
    return linked;
}
