/**
 * LinkedIn long-form article body composition (task 0528 R2).
 *
 * WHY this file exists: the article editor is a ProseMirror/TipTap surface, so a whole-Markdown paste
 * silently flattens tables and drops local images (the tiptap trap measured on the feed composer,
 * 2026-11-16). The body is therefore split into ordered segments — markdown, local image, markdown
 * table — and composed one segment at a time, with tables rendered to a PNG off-page because the
 * editor has no table primitive.
 *
 * The segment semantics and the table renderer are a per-plugin copy of `medium-pub/src/article-blocks.ts`
 * (the pattern medium/substack/x/weibo follow); the primitives themselves come from
 * `@gobing-ai/publish-harness/browser`, never from another plugin's `src/`.
 */
import { dirname, isAbsolute, join } from 'node:path';
import type { Content } from '@gobing-ai/kk-core';
import { markdownToHtml, pasteHtml } from '@gobing-ai/publish-harness/browser';
import { createNodeFileSystem, type FileSystem } from '@gobing-ai/ts-runtime';
import type { Page } from 'playwright';

/** One ordered piece of an article body; `markdown` is pasted, `image`/`table` are uploaded. */
export type LinkedinBodySegment =
    | { kind: 'markdown'; markdown: string }
    | { kind: 'image'; alt: string; src: string }
    | { kind: 'table'; markdown: string };

const IMAGE_LINE_RE = /^\s*!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)\s*$/;
const TABLE_SEP_RE = /^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/;
/** A single paste larger than this can be truncated by the editor; split on paragraph boundaries. */
const MAX_PASTE_CHARS = 2_500;

function isTableRow(line: string): boolean {
    const trimmed = line.trim();
    return trimmed.startsWith('|') && trimmed.includes('|', 1);
}

/**
 * Splits Markdown into ordered segments, ignoring fenced code blocks (their pipes are not tables) and
 * chunking large markdown blocks on paragraph boundaries.
 */
export function splitLinkedinBodySegments(markdown: string): LinkedinBodySegment[] {
    const lines = markdown.split(/\r?\n/);
    const raw: LinkedinBodySegment[] = [];
    let buffer: string[] = [];
    let inFence = false;

    const flush = (): void => {
        const text = buffer.join('\n').trim();
        buffer = [];
        if (text !== '') raw.push({ kind: 'markdown', markdown: text });
    };

    for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i] ?? '';
        if (/^\s*```/.test(line)) {
            inFence = !inFence;
            buffer.push(line);
            continue;
        }
        if (inFence) {
            buffer.push(line);
            continue;
        }

        const image = IMAGE_LINE_RE.exec(line);
        if (image !== null) {
            flush();
            raw.push({ kind: 'image', alt: (image[1] ?? '').trim(), src: (image[2] ?? '').trim() });
            continue;
        }

        const next = lines[i + 1] ?? '';
        if (isTableRow(line) && TABLE_SEP_RE.test(next)) {
            const tableLines = [line, next];
            let j = i + 2;
            while (j < lines.length && isTableRow(lines[j] ?? '')) {
                tableLines.push(lines[j] ?? '');
                j += 1;
            }
            flush();
            raw.push({ kind: 'table', markdown: tableLines.join('\n') });
            i = j - 1;
            continue;
        }

        buffer.push(line);
    }
    flush();

    const chunked: LinkedinBodySegment[] = [];
    for (const segment of raw) {
        if (segment.kind !== 'markdown' || segment.markdown.length <= MAX_PASTE_CHARS) {
            chunked.push(segment);
            continue;
        }
        let current = '';
        for (const paragraph of segment.markdown.split(/\n{2,}/)) {
            if (current.length > 0 && current.length + 2 + paragraph.length > MAX_PASTE_CHARS) {
                chunked.push({ kind: 'markdown', markdown: current });
                current = paragraph;
            } else {
                current = current.length > 0 ? `${current}\n\n${paragraph}` : paragraph;
            }
        }
        if (current.length > 0) chunked.push({ kind: 'markdown', markdown: current });
    }
    return chunked;
}

/**
 * Resolves an inline image reference to a local path: remote URLs are not uploaded (the editor keeps
 * them as remote images), an absolute path must exist, and a relative path resolves against the
 * Content's own source directory first, then the process cwd.
 * @param src - The `![alt](src)` target from the Markdown.
 * @param content - The Content carrying `metadata.source`.
 * @param fs - FileSystem seam (the `no-direct-fs-io` rule; defaults to the node backend).
 * @returns The absolute local path, or null when nothing exists.
 */
export async function resolveLinkedinImagePath(
    src: string,
    content: Content,
    fs: FileSystem = createNodeFileSystem(),
): Promise<string | null> {
    const trimmed = src.trim();
    if (trimmed === '' || /^https?:\/\//i.test(trimmed)) return null;
    if (isAbsolute(trimmed)) return (await fs.exists(trimmed)) ? trimmed : null;

    const bases: string[] = [];
    const source = content.metadata?.source;
    if (typeof source === 'string' && source.trim() !== '') bases.push(dirname(source));
    const coverImage = content.metadata?.coverImage;
    if (typeof coverImage === 'string' && coverImage.trim() !== '') {
        const coverDir = dirname(coverImage);
        bases.push(coverDir, dirname(coverDir));
    }
    bases.push(process.cwd());

    for (const base of bases) {
        const candidate = join(base, trimmed);
        if (await fs.exists(candidate)) return candidate;
    }
    return null;
}

function parseTableCells(row: string): string[] {
    return row
        .trim()
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((cell) => cell.trim());
}

function escapeHtml(text: string): string {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function tableHtml(tableMarkdown: string): string {
    const lines = tableMarkdown
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
    const headers = parseTableCells(lines[0] ?? '');
    const rows = lines.slice(2).map(parseTableCells);
    const ths = headers.map((header) => `<th>${escapeHtml(header)}</th>`).join('');
    const trs = rows
        .map((cells) => `<tr>${headers.map((_, index) => `<td>${escapeHtml(cells[index] ?? '')}</td>`).join('')}</tr>`)
        .join('');
    return `<!doctype html>
<html><head><meta charset="utf-8"><style>
body { margin: 0; padding: 16px; background: #ffffff; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif; }
table { border-collapse: collapse; width: 100%; max-width: 960px; font-size: 14px; line-height: 1.5; color: #1f2328; border: 1px solid #d0d7de; }
th { background: #f6f8fa; font-weight: 600; text-align: left; padding: 10px 14px; border: 1px solid #d0d7de; }
td { padding: 9px 14px; border: 1px solid #d0d7de; vertical-align: top; }
tr:nth-child(even) td { background: #f9fafb; }
</style></head><body><table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></body></html>`;
}

/**
 * Renders one Markdown table to a PNG in a throwaway page of the same browser context, so the image
 * rides the article's own upload path instead of a table the editor cannot represent.
 */
export async function renderLinkedinTableToPng(page: Page, tableMarkdown: string, outPngPath: string): Promise<void> {
    const renderPage = await page.context().newPage();
    try {
        await renderPage.setViewportSize({ width: 1040, height: 800 });
        await renderPage.setContent(tableHtml(tableMarkdown), { waitUntil: 'load' });
        await renderPage.locator('table').first().screenshot({ path: outPngPath });
    } finally {
        await renderPage.close();
    }
}

/** Places the caret at the end of the article editor, so each segment lands after the previous one. */
export async function moveLinkedinCaretToEnd(page: Page, editorSelector: string): Promise<void> {
    await page.evaluate(`(() => {
        const box = document.querySelector(${JSON.stringify(editorSelector)});
        if (!box) return false;
        box.focus();
        const range = document.createRange();
        range.selectNodeContents(box);
        range.collapse(false);
        const selection = window.getSelection();
        if (selection) {
            selection.removeAllRanges();
            selection.addRange(range);
        }
        const last = box.lastElementChild;
        if (last && typeof last.scrollIntoView === 'function') last.scrollIntoView({ block: 'end' });
        return true;
    })()`);
}

/** What `composeLinkedinBody` needs from the caller: the editor, a scratch dir, and the upload leg. */
export interface LinkedinComposeOptions {
    /** Article editor selector (the tiptap/ProseMirror contenteditable). */
    editorSelector: string;
    timeoutMs: number;
    content: Content;
    /** Scratch directory for rendered table PNGs (inside the works tree, never the repo). */
    tmpDir: string;
    /** Uploads one local image through the editor's media picker; owned by the transport. */
    uploadMedia: (page: Page, imagePath: string) => Promise<void>;
}

/**
 * Composes the body in place: markdown segments are pasted as HTML at the caret, images and rendered
 * tables are uploaded through the editor's media picker.
 * @returns How many images and tables were placed, for the Result metadata.
 */
export async function composeLinkedinBody(
    page: Page,
    segments: readonly LinkedinBodySegment[],
    opts: LinkedinComposeOptions,
): Promise<{ images: number; tables: number }> {
    let images = 0;
    let tables = 0;
    let placed = 0;
    for (let i = 0; i < segments.length; i += 1) {
        const segment = segments[i];
        if (segment === undefined) continue;
        if (placed > 0) await moveLinkedinCaretToEnd(page, opts.editorSelector);
        // The media modal replaces the caret's whole block with the upload (live 2026-12-10), so media
        // after text first opens an empty paragraph; media leaves one behind itself.
        if (segment.kind !== 'markdown' && segments[i - 1]?.kind === 'markdown') await page.keyboard.press('Enter');
        if (segment.kind === 'markdown') {
            await pasteHtml(page, opts.editorSelector, markdownToHtml(segment.markdown), {
                timeoutMs: opts.timeoutMs,
            });
            placed += 1;
            if (segments[i + 1]?.kind === 'markdown') await page.keyboard.press('Enter');
            continue;
        }
        if (segment.kind === 'image') {
            const imagePath = await resolveLinkedinImagePath(segment.src, opts.content);
            if (imagePath === null) {
                throw new Error(`linkedin-pub: could not resolve local inline image '${segment.src}'`);
            }
            await opts.uploadMedia(page, imagePath);
            images += 1;
            placed += 1;
            continue;
        }
        tables += 1;
        const pngPath = join(opts.tmpDir, `linkedin-table-${tables}.png`);
        await renderLinkedinTableToPng(page, segment.markdown, pngPath);
        await opts.uploadMedia(page, pngPath);
        placed += 1;
    }
    return { images, tables };
}
