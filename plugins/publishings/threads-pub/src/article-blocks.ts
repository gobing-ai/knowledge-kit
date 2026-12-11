/**
 * Threads Text Attachment derivation for the `article` operation (task 0528 R5).
 *
 * WHY pure: the 500-code-point hook, the 10,000-character attachment, the 5-URL budget and the
 * paragraph-boundary truncation are the whole contract of the operation, and every one of them is
 * arithmetic over the Content. Keeping them out of the transports means the browser rail and the
 * Graph API rail ship the SAME derivation, and the limits are asserted without a live post.
 *
 * The counted-URL rule follows Meta's docs (unique URLs in the main `text` plus a distinct
 * `text_attachment.link_attachment_url`); URLs inside `plaintext` are not named by that rule, so the
 * budget is applied conservatively to both surfaces — an attachment that overflowed the count would
 * fail the publish after the hook was already live.
 */
import type { Content } from '@gobing-ai/kk-core';

/** Threads' own cap on one Text Attachment (`text_attachment.plaintext`, Meta docs). */
export const MAX_ATTACHMENT_CHARS = 10_000;
/** The main post's cap — the same 500 code points the `post` operation enforces. */
export const MAX_HOOK_CHARS = 500;
/** Unique URLs Meta counts across the main post plus the attachment link. */
export const MAX_THREADS_LINKS = 5;

/** What `article` puts on the wire: the hook post, the attachment, and the derivation's own metrics. */
export interface ThreadsArticlePayload {
    text: string;
    attachment: string;
    linkAttachmentUrl?: string;
    /** Attachment length before truncation; present only when truncation happened. */
    truncatedFrom?: number;
    /** Unique URLs the 5-URL budget removed. */
    droppedLinks: number;
}

const IMAGE_LINE_RE = /^\s*!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)\s*$/;
const TABLE_SEP_RE = /^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/;
const HEADING_RE = /^\s{0,3}#{1,6}\s+/;
const QUOTE_RE = /^\s{0,3}>\s?/;
// `)` is excluded: the parenthesised form this module emits for a link must be matched as the same
// URL by both the link budget and the parenthesised case below, or the budget drops a live link.
const URL_RE = /https?:\/\/[^\s<>"'`）】)]+/g;
const PAREN_URL_RE = /\(\s*(https?:\/\/[^\s()]+)\s*\)/g;
const SENTENCE_RE = /[^.!?。！？]+[.!?。！？]*\s*/g;

function codePointLength(value: string): number {
    return [...value].length;
}

function clampCodePoints(value: string, limit: number): string {
    return [...value].slice(0, limit).join('');
}

function isTableRow(line: string): boolean {
    const trimmed = line.trim();
    return trimmed.startsWith('|') && trimmed.includes('|', 1);
}

function parseTableCells(row: string): string[] {
    return row
        .trim()
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((cell) => cell.trim());
}

/** Inline Markdown → readable plaintext; an inline image keeps its alt text, a link keeps its URL. */
function inlineToPlaintext(line: string): string {
    return line
        .replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, '$1')
        .replace(/\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)/g, '$1 ($2)')
        .replace(/`{1,3}([^`]*)`{1,3}/g, '$1')
        .replace(/(\*\*|__)(.*?)\1/g, '$2')
        .replace(/~~(.*?)~~/g, '$1')
        .replace(/(\*|_)(?=\S)(.*?)(?<=\S)\1/g, '$2');
}

/**
 * Markdown → plaintext paragraphs: image-only lines drop, tables become one bullet per row, headings
 * and quotes lose their markers, and code fences lose their fences while keeping their code.
 */
function toPlaintext(markdown: string): string {
    const lines = markdown.split(/\r?\n/);
    const out: string[] = [];
    let inFence = false;

    for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i] ?? '';
        if (/^\s*```/.test(line)) {
            inFence = !inFence;
            continue;
        }
        if (inFence) {
            out.push(line);
            continue;
        }
        if (IMAGE_LINE_RE.test(line)) continue;

        const next = lines[i + 1] ?? '';
        if (isTableRow(line) && TABLE_SEP_RE.test(next)) {
            const header = parseTableCells(line);
            const rows: string[][] = [];
            let j = i + 2;
            while (j < lines.length && isTableRow(lines[j] ?? '')) {
                rows.push(parseTableCells(lines[j] ?? ''));
                j += 1;
            }
            for (const row of rows) {
                const parts = header
                    .map((name, idx) => {
                        const cell = (row[idx] ?? '').trim();
                        if (cell === '') return '';
                        return name === '' ? cell : `${name}: ${cell}`;
                    })
                    .filter((part) => part !== '');
                if (parts.length > 0) out.push(`- ${parts.join('; ')}`);
            }
            i = j - 1;
            continue;
        }

        out.push(inlineToPlaintext(line.replace(HEADING_RE, '').replace(QUOTE_RE, '')));
    }

    return out
        .join('\n')
        .replace(/[ \t]+/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

/**
 * Applies Meta's 5-URL budget: the canonical URL is reserved first, then attachment URLs in order of
 * appearance. An over-budget `label (url)` keeps its label, an over-budget bare URL is removed.
 */
function applyLinkBudget(text: string, canonicalUrl: string | undefined): { text: string; droppedLinks: number } {
    const unique: string[] = [];
    const remember = (raw: string): void => {
        const url = raw.trim();
        if (url === '' || unique.includes(url)) return;
        unique.push(url);
    };
    if (canonicalUrl !== undefined) remember(canonicalUrl);
    for (const match of text.matchAll(URL_RE)) remember(match[0]);

    const allowed = new Set(unique.slice(0, MAX_THREADS_LINKS));
    const droppedLinks = unique.filter((url) => !allowed.has(url)).length;
    if (droppedLinks === 0) return { text, droppedLinks };

    const withoutParenLinks = text.replace(PAREN_URL_RE, (whole, url: string) =>
        allowed.has(url.trim()) ? whole : '',
    );
    const withoutBareLinks = withoutParenLinks.replace(URL_RE, (url) => (allowed.has(url) ? url : ''));
    return {
        text: withoutBareLinks
            .replace(/[ \t]+/g, ' ')
            .replace(/[ \t]+([.,;:!?])/g, '$1')
            .replace(/\n{3,}/g, '\n\n')
            .trim(),
        droppedLinks,
    };
}

/** Truncates by whole sentences while they fit; an oversized first sentence is hard-cut. */
function fitBySentence(text: string, limit: number): string {
    if (codePointLength(text) <= limit) return text;
    const sentences = text.match(SENTENCE_RE) ?? [text];
    let out = '';
    for (const sentence of sentences) {
        if (codePointLength(`${out}${sentence}`) > limit) break;
        out += sentence;
    }
    return (out.trim() === '' ? clampCodePoints(text, limit) : out).trim();
}

/**
 * Derives the `article` payload from a Content: a ≤500-code-point hook post and a ≤10,000-character
 * Text Attachment, with the canonical URL carried as `link_attachment_url` instead of inside the hook.
 * @param content - The article Content.
 * @returns The payload, or the refusal when nothing addressable would reach the attachment.
 */
export function buildThreadsArticlePayload(content: Content): ThreadsArticlePayload | { error: string } {
    const body = (content.body ?? '').trim();
    const title = (content.title ?? '').trim();
    const plaintext = toPlaintext(body);
    if (plaintext === '') {
        return { error: 'threads article requires non-empty Content.body: the Text Attachment would be empty' };
    }

    const rawCanonical = content.metadata?.canonicalUrl;
    const canonicalUrl =
        typeof rawCanonical === 'string' && /^https?:\/\//i.test(rawCanonical.trim()) ? rawCanonical.trim() : undefined;

    const budgeted = applyLinkBudget(plaintext, canonicalUrl);

    // A leading `# Heading` is a title, not a hook sentence: prefer the first paragraph that ends a
    // sentence, and fall back to the first paragraph when none does.
    const paragraphs = budgeted.text
        .split(/\n{2,}/)
        .map((part) => part.trim())
        .filter((part) => part !== '');
    const firstParagraph = (paragraphs.find((part) => /[.!?。！？]/.test(part)) ?? paragraphs[0] ?? '')
        .replace(URL_RE, '')
        .replace(/[ \t]+/g, ' ')
        .trim();
    const titleBlock = title === '' ? '' : `${title}\n\n`;
    const room = MAX_HOOK_CHARS - codePointLength(titleBlock);
    const hookBody = room > 0 ? fitBySentence(firstParagraph, room) : '';
    let text = `${titleBlock}${hookBody}`.trim();
    if (text === '') text = fitBySentence(title, MAX_HOOK_CHARS);
    if (codePointLength(text) > MAX_HOOK_CHARS) text = clampCodePoints(text, MAX_HOOK_CHARS).trimEnd();

    let attachment = budgeted.text;
    let truncatedFrom: number | undefined;
    const total = codePointLength(attachment);
    if (total > MAX_ATTACHMENT_CHARS) {
        const footer = canonicalUrl === undefined ? '' : `\n\nRead full article: ${canonicalUrl}`;
        const budget = MAX_ATTACHMENT_CHARS - codePointLength(footer);
        const slice = clampCodePoints(attachment, budget);
        const lastBreak = slice.lastIndexOf('\n\n');
        const head = (lastBreak > 0 ? slice.slice(0, lastBreak) : slice).trimEnd();
        attachment = `${head}${footer}`;
        truncatedFrom = total;
    }

    return {
        text,
        attachment,
        ...(canonicalUrl === undefined ? {} : { linkAttachmentUrl: canonicalUrl }),
        ...(truncatedFrom === undefined ? {} : { truncatedFrom }),
        droppedLinks: budgeted.droppedLinks,
    };
}
