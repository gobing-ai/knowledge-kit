import type { FindingRecord } from './findings';
import { resolveLink, type VaultIndex } from './graph';
import { extractSourceTokens, isSnapshotClaim } from './page';

/**
 * Vault health check (task 0356, docs/design/kk-wiki.md §3).
 *
 * Pure: everything it needs comes from the index. Findings are data; the CLI renders them.
 */

/** Files exempt from the orphan rule: the vault entry points carry no inbound link by design. */
const ORPHAN_EXEMPT_FILES = new Set(['index.md', 'MAP.md']);

/** Report broken links, orphan pages, frontmatter defects and dead sources over an index.
 *
 * Pure: everything it needs comes from the index plus the optional raw snapshot tokens. Pass
 * `rawSnapshots` (from {@link snapshotTokens} over {@link listRawSnapshotPaths}) to enable the
 * `dead-source` check; without it the check is skipped so legacy callers keep working.
 */
export function lintPages(index: VaultIndex, rawSnapshots?: ReadonlySet<string>): FindingRecord[] {
    const findings: FindingRecord[] = [...index.findings];
    for (const page of index.pages) {
        for (const link of page.links) {
            if (resolveLink(index, link, page.path) !== undefined) continue;
            findings.push({
                code: 'broken-link',
                path: page.path,
                line: link.line,
                message: `[${link.surface ?? link.target}](${link.target}) resolves to no page`,
            });
        }
        const basename = page.path.split('/').pop() ?? page.path;
        if (page.inbound === 0 && !ORPHAN_EXEMPT_FILES.has(basename)) {
            findings.push({
                code: 'orphan',
                path: page.path,
                line: 1,
                message: 'no page links here',
            });
        }
        for (const ref of page.frontmatter.sources) {
            if (rawSnapshots === undefined || !isSnapshotClaim(ref)) continue;
            const tokens = extractSourceTokens(ref);
            if (tokens.some((token) => rawSnapshots.has(token))) continue;
            const entry = ref.id;
            const legacy = index.bySlug.has(entry);
            findings.push({
                code: 'dead-source',
                path: page.path,
                line: 1,
                message: legacy
                    ? `'sources' entry '${entry}' is a merged page slug, not a raw snapshot — move it to merged_from`
                    : `'sources' entry '${entry}' matches no raw snapshot`,
            });
        }
    }
    return findings.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line || a.code.localeCompare(b.code));
}

/** Exit code contract: findings are a failure, an empty vault is not. */
export function lintExitCode(findings: FindingRecord[]): 0 | 1 {
    return findings.length === 0 ? 0 : 1;
}
