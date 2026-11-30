import { renderPage, type VaultPage } from './page';

/**
 * The single page-write path (task 0356 minimal form, extended by 0357).
 *
 * Every verb that changes a page body goes through `applyWrite`, so the `user_edited` guard cannot
 * be bypassed by calling a lower-level writer.
 */

/** Guard decision reported to the caller and to the CLI JSON payload. */
export type GuardDecision = 'clean' | 'appended' | 'refused';

/** Write mode: `full` may replace the body, `append` always adds a section. */
export type WriteMode = 'full' | 'append';

/** Result of one guarded write. */
export interface WriteResult {
    body: string;
    guard: GuardDecision;
    /** Heading text the material landed under (without leading `#`s); empty for full replacement. */
    section: string;
}

/** Heading a guarded page receives for agent-supplied material. */
export function guardHeading(date: string): string {
    return `## ${guardSection(date)}`;
}

/** Heading text (without `#`s) a guarded page receives for agent-supplied material. */
function guardSection(date: string): string {
    return `AI Updates (${date})`;
}

/**
 * Insert material at the end of the section whose heading text (##..######) equals `section`; when
 * no such heading exists, add `## <section>` below the existing content.
 */
function appendToSection(body: string, material: string, section: string): string {
    const trimmed = material.replace(/\s+$/, '');
    const lines = body.replace(/\s+$/, '').split('\n');
    const sectionIndex = lines.findIndex((line) => {
        const match = /^(#{2,6})\s+(.+)$/.exec(line.trim());
        return match !== null && match[2]?.trim() === section;
    });
    if (sectionIndex === -1) {
        const head = [...lines];
        while (head.length > 0 && (head[head.length - 1] ?? '').trim() === '') head.pop();
        return `${head.join('\n')}\n\n## ${section}\n\n${trimmed}\n`;
    }
    // Insert before the next heading of the same or higher level (fewer or equal `#`s).
    const level = (lines[sectionIndex]?.trim().match(/^#{2,6}/) ?? ['##'])[0]?.length ?? 2;
    const nextRe = new RegExp(`^#{2,${level}}\\s+`);
    const nextHeading = lines.findIndex((line, index) => index > sectionIndex && nextRe.test(line));
    const insertAt = nextHeading === -1 ? lines.length : nextHeading;
    const head = lines.slice(0, insertAt);
    while (head.length > 0 && (head[head.length - 1] ?? '').trim() === '') head.pop();
    return `${[...head, '', trimmed].join('\n')}\n${lines.slice(insertAt).join('\n')}`.replace(/\n{3,}/g, '\n\n');
}

/**
 * Append material under the dated guard section: reuse today's section when it exists, otherwise
 * add one below the existing content.
 */
function appendGuarded(body: string, material: string, date: string): string {
    const heading = guardHeading(date);
    const trimmed = material.replace(/\s+$/, '');
    const lines = body.replace(/\s+$/, '').split('\n');
    const headingIndex = lines.findIndex((line) => line.trim() === heading);
    if (headingIndex === -1) return `${lines.join('\n')}\n\n${heading}\n\n${trimmed}\n`;
    const nextHeading = lines.findIndex((line, index) => index > headingIndex && /^##\s+/.test(line));
    const insertAt = nextHeading === -1 ? lines.length : nextHeading;
    const head = lines.slice(0, insertAt);
    while (head.length > 0 && (head[head.length - 1] ?? '').trim() === '') head.pop();
    return `${[...head, '', trimmed].join('\n')}\n${lines.slice(insertAt).join('\n')}`.replace(/\n{3,}/g, '\n\n');
}

/** Options for one guarded write; `section` targets a topical heading and is ignored on guard. */
export interface WriteOptions {
    mode: WriteMode;
    date: string;
    /** Heading text (without `#`s) to insert under; ignored for guarded pages and `full` mode. */
    section?: string;
}

/**
 * Apply material to a page under the guard.
 *
 * A page with `user_edited: true` never has its body replaced: the caller's material lands under
 * the dated section (any `section` target is ignored) and the decision is reported as `appended`.
 * With `section` set on an unguarded append, the material lands at the end of that section — or
 * under a new `## <section>` heading when the page has none.
 */
export function applyWrite(page: VaultPage, material: string, options: WriteOptions): WriteResult {
    const guarded = page.frontmatter.user_edited === true;
    if (guarded)
        return {
            body: appendGuarded(page.body, material, options.date),
            guard: 'appended',
            section: guardSection(options.date),
        };
    if (options.mode === 'append') {
        if (options.section !== undefined && options.section !== '') {
            return {
                body: appendToSection(page.body, material, options.section),
                guard: 'clean',
                section: options.section,
            };
        }
        return {
            body: appendGuarded(page.body, material, options.date),
            guard: 'clean',
            section: guardSection(options.date),
        };
    }
    return { body: `${material.replace(/\s+$/, '')}\n`, guard: 'clean', section: '' };
}

/** Render a page after a guarded write, keeping frontmatter (and bumping `updated_at`). */
export function applyWriteToPage(
    page: VaultPage,
    material: string,
    options: WriteOptions,
): { text: string; guard: GuardDecision } {
    const result = applyWrite(page, material, options);
    const text = renderPage({
        ...page,
        frontmatter: { ...page.frontmatter, updated_at: options.date },
        body: result.body,
    });
    return { text, guard: result.guard };
}
