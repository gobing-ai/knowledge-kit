/** The closed set of vault defect classes (docs/design/kk-wiki.md §3, ADR-063, task 0356). */
export type FindingCode =
    | 'broken-link'
    | 'orphan'
    | 'missing-frontmatter'
    | 'invalid-frontmatter'
    | 'duplicate-slug'
    | 'legacy-format'
    | 'redirect-cycle'
    | 'dead-source'
    | 'stale-compiled'
    | 'untagged';

/** One defect with the page that carries it. */
export interface FindingRecord {
    code: FindingCode;
    path: string;
    /** 1-based line, or 1 when the defect is page-wide. */
    line: number;
    message: string;
}
