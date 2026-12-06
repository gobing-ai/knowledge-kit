import { basename, isAbsolute, relative } from 'node:path';
import type { VaultIndex } from './graph';
import { linkTitlesInText } from './link';
import { renderPage, resolveSlug, unionSourceRefs, type WikiSourceRef } from './page';
import { normalizeTags, unionTags } from './tag';
import { applyWrite, type GuardDecision } from './write';

/**
 * `synthesize` mechanics (task 0357): create a page for a new topic, or extend an existing one.
 *
 * The body text is supplied by the caller (the `kk:wiki-authoring` skill); this module only places
 * it, derives the frontmatter and enforces the guard. Deterministic for identical input.
 */

/** Outcome of one synthesize write. */
export interface SynthesizeResult {
    path: string;
    slug: string;
    guard: GuardDecision;
    created: boolean;
    /** Heading text the material landed under (without `#`s); empty for a created page. */
    section: string;
    text: string;
    /** Tags as persisted: normalized authored tags, or the page's existing values when omitted. */
    tags: string[];
}

/** Thrown when the target names a page path but no page exists there; no page is created. */
export class SynthesizeTargetError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'SynthesizeTargetError';
    }
}

/** One synthesize request: the target, the authored text, the page class and the date stamp. */
export interface SynthesizeInput {
    /**
     * Topic title (used for the slug), or a path to an existing page: content-dir-relative,
     * content/-prefixed, or absolute inside the vault. A path-shaped target that matches no
     * page raises `SynthesizeTargetError` instead of creating a stray page.
     */
    target: string;
    material: string;
    /** Page class for a page this call creates; defaults to `concept` (open string per ADR-067). */
    type?: string;
    /** Target heading text (without `#`s); ignored on a guarded page. */
    section?: string;
    /**
     * Structured source references the material was built from; unioned into frontmatter `sources`
     * by `snapshotId ?? uri` (existing order kept). Resolution against `raw/` is the caller's job.
     */
    sources?: WikiSourceRef[];
    /**
     * Authored tags. A nonempty list normalizes and unions into the page's tags; omitted or empty
     * leaves existing values (including noncanonical legacy spellings) untouched.
     */
    tags?: string[];
    date: string;
}

function folderFor(type: string): string {
    if (type === 'entity') return 'entities';
    if (type === 'source') return 'sources';
    if (type === 'hub' || type === 'moc') return 'hubs';
    return 'concepts';
}

/** True when a target looks like a page path rather than a topic title. */
function isPathShaped(target: string): boolean {
    return target.includes('/') || target.toLowerCase().endsWith('.md');
}

/**
 * Normalise a path-shaped target to a content-dir-relative page path, or undefined when it cannot
 * name a page in this vault (absolute outside the content dir). Accepts `./`-prefixed,
 * `<contentDir>`-absolute and `<basename of contentDir>/`-prefixed (vault-root-relative) spellings.
 */
function resolveTargetPath(index: VaultIndex, target: string): string | undefined {
    const candidate = target.replace(/^\.\//, '');
    if (isAbsolute(candidate)) {
        const rel = relative(index.contentDir, candidate);
        if (rel.startsWith('..')) return undefined;
        return rel;
    }
    // A vault-root-relative spelling starts with the content dir's own name (e.g. `content/`).
    const rootPrefix = `${basename(index.contentDir)}/`;
    return candidate.startsWith(rootPrefix) ? candidate.slice(rootPrefix.length) : candidate;
}

/** Create or extend one page from authored text. */
export function synthesizePage(index: VaultIndex, input: SynthesizeInput): SynthesizeResult {
    const existing = isPathShaped(input.target)
        ? index.pages.find((page) => page.path === resolveTargetPath(index, input.target))
        : index.bySlug.get(resolveSlug(input.target));
    // Validate authored tags before any write decision, so an unusable token never reaches the page.
    const authoredTags = input.tags === undefined || input.tags.length === 0 ? [] : normalizeTags(input.tags);
    if (existing === undefined) {
        if (isPathShaped(input.target)) throw new SynthesizeTargetError(`no page at '${input.target}'`);
        const type = input.type ?? 'concept';
        const slug = resolveSlug(input.target);
        const path = `${folderFor(type)}/${slug}.md`;
        const linkedText = linkTitlesInText(index, input.material, path).trim();
        const text = renderPage({
            path,
            frontmatter: {
                title: input.target,
                type,
                tags: authoredTags,
                sources: unionSourceRefs([], input.sources),
                merged_from: [],
                updated_at: input.date,
            },
            body: `${linkedText}\n`,
        });
        return { path, slug, guard: 'clean', created: true, section: '', text, tags: authoredTags };
    }
    const linkedText = linkTitlesInText(index, input.material, existing.path).trim();
    const written = applyWrite(existing, linkedText, {
        mode: 'append',
        date: input.date,
        section: input.section,
    });
    // Union only on an explicit tagged call; an untagged call preserves the page's tags verbatim.
    const persistedTags =
        authoredTags.length > 0 ? unionTags(existing.frontmatter.tags, authoredTags) : existing.frontmatter.tags;
    return {
        path: existing.path,
        slug: existing.slug,
        guard: written.guard,
        created: false,
        section: written.section,
        text: renderPage({
            ...existing,
            frontmatter: {
                ...existing.frontmatter,
                tags: persistedTags,
                sources: unionSourceRefs(existing.frontmatter.sources, input.sources),
                updated_at: input.date,
            },
            body: written.body,
        }),
        tags: persistedTags,
    };
}
