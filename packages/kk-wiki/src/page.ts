import { z } from 'zod';

/**
 * Vault page contract (ADR-048, ADR-063, docs/design/kk-wiki-workspace.md §3).
 *
 * Frontmatter is parsed with Bun's built-in YAML parser so legacy flat metadata and unknown
 * nested extension fields survive parse → render round-trips semantically without adding a
 * third-party YAML dependency.
 */

export const PageTypeSchema = z.enum(['concept', 'entity', 'source', 'index']);
/** The four legacy page classes a vault folder may hold. */
export type PageType = z.infer<typeof PageTypeSchema>;

/** High-level vault document kind, separating reserved navigation/log files from normal pages. */
export type DocumentKind = 'page' | 'index' | 'map' | 'log' | 'reference';

/** Canonical frontmatter keys owned by `PageFrontmatterSchema`. */
const CANONICAL_FRONTMATTER_KEYS = new Set([
    'title',
    'type',
    'tags',
    'sources',
    'updated_at',
    'user_edited',
    'redirect_to',
]);

/** Classify a vault-relative Markdown path into its document kind. */
export function classifyDocumentKind(vaultRelativePath: string): DocumentKind {
    const normalized = vaultRelativePath.replace(/\\/g, '/').replace(/^\/+/, '');
    if (normalized === 'index.md') return 'index';
    if (normalized === 'MAP.md') return 'map';
    if (normalized === 'log.md') return 'log';
    return 'page';
}

/** Schema every vault page frontmatter block must satisfy. */
export const PageFrontmatterSchema = z.object({
    title: z.string().min(1),
    type: PageTypeSchema,
    tags: z.array(z.string()).default([]),
    sources: z.array(z.string()).default([]),
    /** Slugs of pages merged into this one. */
    merged_from: z.array(z.string()).default([]),
    updated_at: z.string().min(1),
    user_edited: z.boolean().optional(),
    redirect_to: z.string().min(1).optional(),
});
/** Validated page frontmatter. */
export type PageFrontmatter = z.infer<typeof PageFrontmatterSchema>;

/** One learned-page file: its vault-relative-ish path, validated frontmatter, retained extensions and body. */
export interface VaultPage {
    path: string;
    frontmatter: PageFrontmatter;
    /** Unknown / nested YAML frontmatter fields preserved semantically across rewrites. */
    extensions?: Record<string, unknown>;
    body: string;
}

/** Tolerant parse result: `errors` is empty when the frontmatter block is valid YAML mapping. */
export interface ParsedFrontmatter {
    data: Record<string, unknown>;
    body: string;
    errors: string[];
    /** 1-based line of the body's first line in the original file (1 when there is no frontmatter). */
    bodyStartLine: number;
}

/** A page whose frontmatter does not satisfy the schema. Carries the path for the caller. */
export class FrontmatterError extends Error {
    constructor(
        readonly path: string,
        readonly issues: string[],
    ) {
        super(`invalid frontmatter in ${path}: ${issues.join('; ')}`);
        this.name = 'FrontmatterError';
    }
}

const FENCE = '---';

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Extract unknown / extension frontmatter fields not owned by `PageFrontmatterSchema`. */
export function extractExtensions(data: Record<string, unknown>): Record<string, unknown> | undefined {
    const extensions: Record<string, unknown> = {};
    let hasAny = false;
    for (const [key, value] of Object.entries(data)) {
        if (CANONICAL_FRONTMATTER_KEYS.has(key)) continue;
        extensions[key] = value;
        hasAny = true;
    }
    return hasAny ? extensions : undefined;
}

/**
 * Parse the leading `---` YAML block via `Bun.YAML.parse`, returning the body after it.
 *
 * Tolerant by design: a missing block or malformed YAML yields `errors` entries and a
 * best-effort `data` map, so `lint` can report the defect with the page path instead of the
 * whole vault failing to load.
 */
export function parseFrontmatter(raw: string): ParsedFrontmatter {
    const errors: string[] = [];
    const text = raw.replace(/^\uFEFF/, '');
    const lines = text.split('\n');
    if (lines[0]?.trim() !== FENCE) {
        return { data: {}, body: text, errors: ['missing-frontmatter'], bodyStartLine: 1 };
    }
    const close = lines.findIndex((line, index) => index > 0 && line.trim() === FENCE);
    if (close < 0) {
        return { data: {}, body: text, errors: ['unterminated-frontmatter'], bodyStartLine: 1 };
    }
    const yamlBlock = lines.slice(1, close).join('\n');
    const rest = lines.slice(close + 1);
    const leadingBlank = rest[0] === '' ? 1 : 0;
    const body = rest.join('\n').replace(/^\n/, '');
    const bodyStartLine = close + 2 + leadingBlank;

    const data: Record<string, unknown> = {};
    if (yamlBlock.trim() !== '') {
        try {
            const parsed = Bun.YAML.parse(yamlBlock);
            if (!isPlainObject(parsed)) {
                errors.push(
                    `frontmatter must be a YAML mapping (got ${Array.isArray(parsed) ? 'array' : typeof parsed})`,
                );
            } else {
                for (const [key, value] of Object.entries(parsed)) {
                    // Legacy flat format wrote `tags:\n` or `sources:\n` for empty arrays;
                    // YAML parses that as `null`.
                    if ((key === 'tags' || key === 'sources') && value === null) {
                        data[key] = [];
                    } else {
                        data[key] = value;
                    }
                }
            }
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            errors.push(`malformed frontmatter YAML: ${message}`);
        }
    }

    return { data, body, errors, bodyStartLine };
}

/** Parse + validate one page file. Throws `FrontmatterError` on any YAML or schema error. */
export function parsePage(text: string, path: string): VaultPage {
    const parsed = parseFrontmatter(text);
    const result = PageFrontmatterSchema.safeParse(parsed.data);
    if (parsed.errors.length > 0 || !result.success) {
        const schemaIssues = result.success
            ? []
            : result.error.issues.map((issue) => `${issue.path.join('.') || 'frontmatter'}: ${issue.message}`);
        throw new FrontmatterError(path, parsed.errors.concat(schemaIssues));
    }
    const extensions = extractExtensions(parsed.data);
    return extensions !== undefined
        ? { path, frontmatter: result.data, extensions, body: parsed.body }
        : { path, frontmatter: result.data, body: parsed.body };
}

function renderValue(value: string | boolean): string {
    if (typeof value === 'boolean') return value ? 'true' : 'false';
    if (value === '' || /[:#\n]/.test(value) || value.trim() !== value) return `"${value.replace(/"/g, '\\"')}"`;
    return value;
}

/** Render a page back to disk form: canonical key order, then preserved extension fields. */
export function renderPage(page: VaultPage): string {
    const fm = page.frontmatter;
    const lines = [FENCE, `title: ${renderValue(fm.title)}`, `type: ${fm.type}`];
    if (fm.tags.length === 0) {
        lines.push('tags: []');
    } else {
        lines.push('tags:', ...fm.tags.map((tag) => `  - ${renderValue(tag)}`));
    }
    if (fm.sources.length === 0) {
        lines.push('sources: []');
    } else {
        lines.push('sources:', ...fm.sources.map((source) => `  - ${renderValue(source)}`));
    }
    if (fm.merged_from.length > 0) {
        lines.push('merged_from:', ...fm.merged_from.map((slug) => `  - ${renderValue(slug)}`));
    }
    lines.push(`updated_at: ${renderValue(fm.updated_at)}`);
    if (fm.user_edited === true) lines.push('user_edited: true');
    if (fm.redirect_to !== undefined) lines.push(`redirect_to: ${renderValue(fm.redirect_to)}`);
    if (page.extensions !== undefined && Object.keys(page.extensions).length > 0) {
        const extYaml = Bun.YAML.stringify(page.extensions, null, 2).trimEnd();
        if (extYaml !== '') lines.push(extYaml);
    }
    lines.push(FENCE, '');
    return `${lines.join('\n')}\n${page.body.replace(/\s+$/, '')}\n`;
}

/** Slug rule (ADR-048 / ADR-063): NFKC lowercase, preserving Unicode letters/digits and collapsing separators to `-`. */
export function resolveSlug(title: string): string {
    return title
        .normalize('NFKC')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, '-')
        .replace(/^-+|-+$/g, '');
}
