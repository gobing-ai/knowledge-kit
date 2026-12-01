import { resolveLink, type VaultIndex, type VaultPageEntry } from './graph';
import { resolveSlug } from './page';

/**
 * `context` mechanics (task 0359, bounded multi-hop expansion task 0479 / ADR-063): pack a topic
 * page plus bounded graph neighbours into one Markdown block with deduplication and byte/page caps.
 */

/** The packed block, included paths, byte size, and deduplicated source citations. */
export interface PackedContext {
    markdown: string;
    pages: string[];
    sources?: string[];
    bytes?: number;
}

function neighborsOf(index: VaultIndex, current: VaultPageEntry): VaultPageEntry[] {
    const out: VaultPageEntry[] = [];
    const seen = new Set<string>([current.path]);

    for (const link of current.links) {
        const target = resolveLink(index, link, current.path);
        if (target !== undefined && !seen.has(target.path)) {
            seen.add(target.path);
            out.push(target);
        }
    }
    for (const backPath of index.backlinks?.get(current.path) ?? []) {
        const source = index.byPath?.get(backPath) ?? index.pages.find((p) => p.path === backPath);
        if (source !== undefined && !seen.has(source.path)) {
            seen.add(source.path);
            out.push(source);
        }
    }
    // Fallback for callers constructing a minimal VaultIndex without `backlinks`
    if (index.backlinks === undefined) {
        for (const page of index.pages) {
            if (seen.has(page.path)) continue;
            if (page.links.some((link) => resolveSlug(link.target) === current.slug)) {
                seen.add(page.path);
                out.push(page);
            }
        }
    }
    return out;
}

/** Pack the topic page and its bounded graph neighbours (depth 1 by default). */
export function packContext(
    index: VaultIndex,
    topic: string,
    options: { depth?: number; maxPages?: number; maxBytes?: number } = {},
): PackedContext {
    const slug = resolveSlug(topic);
    const topicPage = index.bySlug.get(slug) ?? index.pages.find((page) => page.path === topic);
    if (topicPage === undefined) return { markdown: '', pages: [] };

    const maxDepth = Math.max(0, options.depth ?? 1);
    const maxPages = Math.max(1, options.maxPages ?? Number.MAX_SAFE_INTEGER);
    const maxBytes = options.maxBytes ?? Number.MAX_SAFE_INTEGER;

    const visited = new Set<string>([topicPage.path]);
    const queue: { page: VaultPageEntry; depth: number }[] = [{ page: topicPage, depth: 0 }];
    const included: VaultPageEntry[] = [];

    while (queue.length > 0 && included.length < maxPages) {
        const current = queue.shift();
        if (current === undefined) break;
        included.push(current.page);
        if (current.depth >= maxDepth) continue;
        for (const next of neighborsOf(index, current.page)) {
            if (visited.has(next.path)) continue;
            visited.add(next.path);
            queue.push({ page: next, depth: current.depth + 1 });
        }
    }

    const blocks: string[] = [];
    const keptPages: VaultPageEntry[] = [];
    let totalBytes = 0;
    for (const page of included) {
        const block = `## ${page.path}\n\n${page.body.trim()}\n`;
        const blockBytes = Buffer.byteLength(block, 'utf8') + (blocks.length > 0 ? 1 : 0);
        if (blocks.length > 0 && totalBytes + blockBytes > maxBytes) break;
        blocks.push(block);
        keptPages.push(page);
        totalBytes += blockBytes;
    }

    const markdown = `${blocks.join('\n').trimEnd()}\n`;
    const sources = [...new Set(keptPages.flatMap((p) => p.frontmatter.sources))].sort();
    return {
        markdown,
        pages: keptPages.map((p) => p.path),
        ...(sources.length > 0 ? { sources } : {}),
        bytes: Buffer.byteLength(markdown, 'utf8'),
    };
}
