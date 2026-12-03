import { decodeHref, markdownLinkPattern, resolveLink, scanLines, type VaultIndex, type VaultPageEntry } from './graph';
import { formatRelativeMdLink } from './link';
import { renderPage, unionSourceRefs } from './page';
import { applyWriteToPage } from './write';

/**
 * `merge` mechanics (task 0358): collapse two overlapping pages into one and keep every inbound
 * link working.
 *
 * The absorbed page is never deleted — it becomes a redirect stub, so old Obsidian links and
 * external URLs still resolve.
 */

/** Outcome of one merge. */
export interface MergeResult {
    written: string;
    sourceSlug: string;
    redirects: number;
    guard: 'clean' | 'appended' | 'refused';
    targetText: string;
    sourceText: string;
    rewritten: string[];
    /** Rendered bytes for every page whose inbound link was rewritten (the CLI writes them). */
    rewrittenPages: { path: string; text: string }[];
    /** Guarded (`user_edited: true`) inbound pages left untouched so the redirect stub preserves links. */
    guardedInbound?: string[];
}

/** Point every link in `body` that resolves to the merge source at the target instead.
 *
 * Only the exact `[label](href)` substring on the matched line is replaced, so unrelated bytes (and
 * links the resolver sends elsewhere) stay untouched.
 */
function rewriteInboundLinks(
    index: VaultIndex,
    page: VaultPageEntry,
    sourcePath: string,
    targetPath: string,
): { body: string; matched: number } {
    const lines = page.body.split('\n');
    let matched = 0;
    for (const scanned of scanLines(page.body)) {
        if (scanned.inFence) continue; // scanned.text is code-masked but offset-preserving
        const edits: { start: number; end: number; text: string }[] = [];
        for (const match of scanned.text.matchAll(markdownLinkPattern())) {
            // The pattern keeps `\.` escapes; a re-emit must start from the plain label or it re-escapes.
            const label = (match[1] ?? '').replace(/\\(.)/g, '$1').trim();
            const resolved = resolveLink(
                index,
                { target: decodeHref((match[2] ?? '').trim()), surface: label, line: scanned.line },
                page.path,
            );
            if (resolved?.path !== sourcePath) continue;
            matched += 1;
            edits.push({
                start: match.index ?? 0,
                end: (match.index ?? 0) + match[0].length,
                text: formatRelativeMdLink(page.path, targetPath, label),
            });
        }
        if (edits.length === 0) continue;
        let line = lines[scanned.line - 1] ?? '';
        for (const edit of edits.reverse()) line = line.slice(0, edit.start) + edit.text + line.slice(edit.end);
        lines[scanned.line - 1] = line;
    }
    return { body: lines.join('\n'), matched };
}

/** Union two page bodies and frontmatter provenance, then rewrite every inbound link.
 *
 * `sources[]` is reserved for raw snapshot ids/paths, so the merged page's slug is recorded in
 * `merged_from` instead — a page slug in `sources[]` matches no snapshot, so `gc` and `lint` could not tell it from a dead reference.
 */
export function mergePages(index: VaultIndex, from: string, to: string, options: { date: string }): MergeResult {
    const source = index.pages.find((page) => page.path === from || page.slug === from);
    const target = index.pages.find((page) => page.path === to || page.slug === to);
    if (source === undefined) throw new Error(`merge: no source page '${from}'`);
    if (target === undefined) throw new Error(`merge: no target page '${to}'`);
    if (source.frontmatter.user_edited === true) {
        return {
            written: target.path,
            sourceSlug: source.slug,
            redirects: 0,
            guard: 'refused',
            targetText: renderPage(target),
            sourceText: renderPage(source),
            rewritten: [],
            rewrittenPages: [],
        };
    }

    const mergedSources = unionSourceRefs(target.frontmatter.sources, source.frontmatter.sources);
    const mergedFrom = [...new Set([...target.frontmatter.merged_from, source.slug])];
    const unitedBody = `${target.body.replace(/\s+$/, '')}\n\n${source.body.replace(/^\s+/, '')}`;
    const written = applyWriteToPage(
        { ...target, frontmatter: { ...target.frontmatter, sources: mergedSources, merged_from: mergedFrom } },
        unitedBody,
        { mode: 'full', date: options.date },
    );

    // Rewrite inbound links on the other pages (the target itself gains the union body already).
    // Guarded inbound pages (`user_edited: true`) keep their original bytes untouched; the redirect
    // stub left on the source page preserves link resolution.
    let redirects = 0;
    const rewritten: string[] = [];
    const rewrittenPages: { path: string; text: string }[] = [];
    const guardedInbound: string[] = [];
    for (const page of index.pages) {
        if (page.path === source.path || page.path === target.path) continue;
        const { body: linked, matched } = rewriteInboundLinks(index, page, source.path, target.path);
        if (matched === 0) continue;
        if (page.frontmatter.user_edited === true) {
            guardedInbound.push(page.path);
            continue;
        }
        redirects += matched;
        page.body = linked;
        rewritten.push(page.path);
        rewrittenPages.push({
            path: page.path,
            text: renderPage({
                ...page,
                frontmatter: { ...page.frontmatter, updated_at: options.date },
                body: linked,
            }),
        });
    }

    const sourceText = renderPage({
        ...source,
        frontmatter: {
            ...source.frontmatter,
            updated_at: options.date,
            redirect_to: target.slug,
        },
        body: `Merged into ${formatRelativeMdLink(source.path, target.path, target.frontmatter.title)}.\n`,
    });
    return {
        written: target.path,
        sourceSlug: source.slug,
        redirects,
        guard: written.guard,
        targetText: written.text,
        sourceText,
        rewritten,
        rewrittenPages,
        ...(guardedInbound.length > 0 ? { guardedInbound } : {}),
    };
}
