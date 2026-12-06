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

/** Compare a render against what is on disk; callers write only when it differs. */
export function needsWrite(current: string | null, rendered: string): boolean {
    return current !== rendered;
}
