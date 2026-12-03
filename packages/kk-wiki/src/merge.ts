import type { VaultIndex } from './graph';
import { renderPage, resolveSlug, unionSourceRefs } from './page';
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
        if (page.slug === source.slug || page.slug === target.slug) continue;
        let matched = 0;
        const linked = page.body.replace(
            /\[\[([^\]|]+)(\|[^\]]+)?\]\]/g,
            (whole, rawTarget: string, surface?: string) => {
                const slug = resolveSlug(rawTarget);
                if (slug !== source.slug) return whole;
                matched += 1;
                return surface === undefined ? `[[${target.slug}]]` : `[[${target.slug}${surface}]]`;
            },
        );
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
        body: `Merged into [[${target.slug}|${target.frontmatter.title}]].\n`,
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
