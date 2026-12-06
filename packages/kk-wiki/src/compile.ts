import type { FindingRecord } from './findings';
import type { VaultPageEntry } from './graph';
import { formatRelativeMdLink } from './link';

/**
 * `compile` mechanics (task 0358): regenerate `index.md` and `MAP.md` from the page set.
 *
 * A pure function of the pages — the same pages always render the same bytes, so a second
 * consecutive run changes nothing and git diffs stay meaningful.
 */

/** The two compiled files, rendered but not yet written. */
export interface CompiledVault {
    index: string;
    map: string;
}

function oneLineSummary(body: string): string {
    for (const line of body.split('\n')) {
        const text = line.trim();
        if (text === '' || text.startsWith('#') || text.startsWith('---')) continue;
        // Summaries are plain prose: flatten both link forms so the compiled index stays link-clean.
        return text
            .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
            .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
            .replace(/\[\[([^\]]+)\]\]/g, '$1')
            .slice(0, 120);
    }
    return 'No summary yet.';
}

function groupByType(pages: VaultPageEntry[]): Map<string, VaultPageEntry[]> {
    const groups = new Map<string, VaultPageEntry[]>();
    for (const page of [...pages].sort(
        (a, b) => a.frontmatter.type.localeCompare(b.frontmatter.type) || a.slug.localeCompare(b.slug),
    )) {
        const list = groups.get(page.frontmatter.type) ?? [];
        list.push(page);
        groups.set(page.frontmatter.type, list);
    }
    return groups;
}

/** Render the vault index and map from the page set. */
export function compileIndex(pages: VaultPageEntry[], options: { date: string }): CompiledVault {
    const groups = groupByType(pages);
    const indexLines = ['# Vault index', '', `Compiled ${options.date}. Do not edit by hand; run \`kk wiki compile\`.`];
    for (const [type, entries] of groups) {
        indexLines.push('', `## ${type}`, '');
        for (const page of entries) {
            indexLines.push(
                `- ${formatRelativeMdLink('index.md', page.path, page.frontmatter.title)} — ${oneLineSummary(page.body)}`,
            );
        }
    }
    return { index: `${indexLines.join('\n')}\n`, map: compileMap(pages) };
}

/** Render `MAP.md` alone: the routing table of page type and tags, with no generation date. */
export function compileMap(pages: VaultPageEntry[]): string {
    const mapLines = ['# MAP', '', 'Routing table: page type and tags.'];
    for (const [type, entries] of groupByType(pages)) {
        mapLines.push('', `## ${type}`, '');
        for (const page of entries) {
            const tags = page.frontmatter.tags.length > 0 ? page.frontmatter.tags.join(', ') : '—';
            mapLines.push(`- ${page.path} → ${page.slug} (tags: ${tags})`);
        }
    }
    return `${mapLines.join('\n')}\n`;
}

/** Report a compiled routing table that no longer matches the page set (`lint`'s drift check).
 *
 * An absent file is not drift — a vault without `MAP.md` is complete before its first compile.
 * `index.md` is deliberately excluded: its render embeds a generation date, and an operator-authored
 * `type: index` page is one `compile` skips, so byte drift there says nothing about staleness.
 */
export function lintCompiledMap(pages: VaultPageEntry[], currentMap: string | null): FindingRecord[] {
    if (currentMap === null || !needsWrite(currentMap, compileMap(pages))) return [];
    return [
        {
            code: 'stale-compiled',
            path: 'MAP.md',
            line: 1,
            message: 'compiled routing table is stale; run `kk wiki compile`',
        },
    ];
}

/** Result of refreshing marker blocks inside an operator-authored `type: index` page. */
export interface RenderedIndexMarkers {
    rendered: string;
    /** Number of recognized `<!-- kk:index:<kind> --> ... <!-- kk:index:end -->` blocks refreshed. */
    updatedBlocks: number;
}

const INDEX_MARKER_BLOCK = /(<!--\s*kk:index:([a-z0-9-]+)(?:\s+([^>]*?))?\s*-->)([\s\S]*?)(<!--\s*kk:index:end\s*-->)/g;

function parseMarkerLimit(rawParams: string | undefined, fallback: number): number {
    if (rawParams === undefined) return fallback;
    const match = /\blimit=(\d+)\b/.exec(rawParams);
    if (match === null) return fallback;
    const parsed = Number(match[1]);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseMarkerExcludes(rawParams: string | undefined): Set<string> {
    if (rawParams === undefined) return new Set();
    const match = /\bexclude=([^\s]+)\b/.exec(rawParams);
    if (match === null) return new Set();
    return new Set(
        (match[1] ?? '')
            .split(',')
            .map((part) => part.trim())
            .filter((part) => part !== ''),
    );
}

function formatIndexItem(page: VaultPageEntry, extra?: string): string {
    const link = formatRelativeMdLink('index.md', page.path, page.frontmatter.title);
    const meta = extra !== undefined && extra !== '' ? ` (${extra})` : '';
    return `- ${link}${meta} — ${oneLineSummary(page.body)}`;
}

function peerInboundCount(page: VaultPageEntry, backlinks?: ReadonlyMap<string, string[]>): number {
    if (backlinks !== undefined) {
        const sources = backlinks.get(page.path) ?? [];
        return sources.filter((source) => source !== 'index.md' && source !== 'MAP.md').length;
    }
    return page.inbound;
}

function renderMarkerBody(
    kind: string,
    rawParams: string | undefined,
    pages: VaultPageEntry[],
    backlinks?: ReadonlyMap<string, string[]>,
): string | null {
    const excludedTypes = parseMarkerExcludes(rawParams);
    const contentPages = pages.filter(
        (page) =>
            page.frontmatter.type !== 'index' && page.path !== 'index.md' && !excludedTypes.has(page.frontmatter.type),
    );
    if (kind === 'hubs') {
        const hubs = contentPages
            .filter((page) => page.frontmatter.type === 'hub' || page.frontmatter.type === 'moc')
            .sort((a, b) => a.slug.localeCompare(b.slug));
        return hubs.length === 0 ? '_No hubs yet._' : hubs.map((page) => formatIndexItem(page)).join('\n');
    }
    if (kind === 'recent') {
        const limit = parseMarkerLimit(rawParams, 10);
        const recent = [...contentPages]
            .sort((a, b) => {
                const dateA = a.frontmatter.updated_at ?? '';
                const dateB = b.frontmatter.updated_at ?? '';
                return dateB.localeCompare(dateA) || a.slug.localeCompare(b.slug);
            })
            .slice(0, limit);
        return recent.length === 0
            ? '_No pages yet._'
            : recent.map((page) => formatIndexItem(page, page.frontmatter.updated_at)).join('\n');
    }
    if (kind === 'top-linked') {
        const limit = parseMarkerLimit(rawParams, 10);
        const top = contentPages
            .map((page) => ({ page, inbound: peerInboundCount(page, backlinks) }))
            .filter((entry) => entry.inbound > 0)
            .sort((a, b) => b.inbound - a.inbound || a.page.slug.localeCompare(b.page.slug))
            .slice(0, limit);
        return top.length === 0
            ? '_No linked pages yet._'
            : top
                  .map(({ page, inbound }) => formatIndexItem(page, `${inbound} ${inbound === 1 ? 'link' : 'links'}`))
                  .join('\n');
    }
    if (kind === 'by-type') {
        const groups = groupByType(contentPages);
        if (groups.size === 0) return '_No pages yet._';
        const lines: string[] = [];
        for (const [type, entries] of groups) {
            if (lines.length > 0) lines.push('');
            lines.push(`### ${type}`, '');
            for (const page of entries) lines.push(formatIndexItem(page));
        }
        return lines.join('\n');
    }
    if (kind === 'stats') {
        const counts = new Map<string, number>();
        const tags = new Set<string>();
        for (const page of contentPages) {
            counts.set(page.frontmatter.type, (counts.get(page.frontmatter.type) ?? 0) + 1);
            for (const tag of page.frontmatter.tags) tags.add(tag);
        }
        const breakdown = [...counts.entries()]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([type, count]) => `${count} ${type}`)
            .join(', ');
        const pageWord = contentPages.length === 1 ? 'page' : 'pages';
        const tagWord = tags.size === 1 ? 'tag' : 'tags';
        return breakdown === ''
            ? `**0 pages** · **0 tags**`
            : `**${contentPages.length} ${pageWord}** (${breakdown}) · **${tags.size} ${tagWord}**`;
    }
    return null;
}

/**
 * Refresh `<!-- kk:index:<kind> --> ... <!-- kk:index:end -->` blocks inside an operator-authored
 * `type: index` page while preserving frontmatter and all surrounding prose verbatim.
 *
 * Unknown marker kinds are left untouched. When `updatedBlocks === 0`, the caller should treat the
 * page as fully hand-written and skip it. Passing `backlinks` excludes `index.md` / `MAP.md`
 * self-references from `top-linked` so `compile` stays idempotent on the first run.
 */
export function renderIndexMarkers(
    currentIndex: string,
    pages: VaultPageEntry[],
    options?: { backlinks?: ReadonlyMap<string, string[]> },
): RenderedIndexMarkers {
    let updatedBlocks = 0;
    const rendered = currentIndex.replace(
        INDEX_MARKER_BLOCK,
        (fullMatch, openTag: string, kind: string, rawParams: string | undefined, _inner: string, closeTag: string) => {
            const body = renderMarkerBody(kind, rawParams, pages, options?.backlinks);
            if (body === null) return fullMatch;
            updatedBlocks += 1;
            const trailingBreak = body.startsWith('- ') || body.startsWith('#') ? '\n\n' : '\n';
            return `${openTag}\n\n${body}${trailingBreak}${closeTag}`;
        },
    );
    return { rendered, updatedBlocks };
}

/** Compare a render against what is on disk; callers write only when it differs. */
export function needsWrite(current: string | null, rendered: string): boolean {
    return current !== rendered;
}
