import { existsSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import type { Content } from '@gobing-ai/kk-core';
import { markdownToHtml, waitUntil } from '@gobing-ai/publish-harness/browser';
import type { Page } from 'playwright';

export type MediumBodySegment =
    | { kind: 'markdown'; text: string }
    | { kind: 'image'; alt: string; src: string }
    | { kind: 'table'; markdown: string };

const IMAGE_LINE_RE = /^\s*!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)\s*$/;
const TABLE_SEP_RE = /^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/;
const MAX_PASTE_CHARS = 2_500;

function isTableRow(line: string): boolean {
    const trimmed = line.trim();
    return trimmed.startsWith('|') && trimmed.includes('|', 1);
}

/**
 * Split Markdown into ordered segments (`markdown`, `image`, `table`), ignoring fenced code blocks
 * and chunking large markdown blocks on paragraph boundaries so Medium's Dante editor never truncates
 * a single large paste.
 */
export function splitMediumBodySegments(markdown: string): MediumBodySegment[] {
    const lines = markdown.split(/\r?\n/);
    const rawSegments: MediumBodySegment[] = [];
    let mdBuffer: string[] = [];
    let inFence = false;

    const flushMd = (): void => {
        const text = mdBuffer.join('\n').trim();
        mdBuffer = [];
        if (text !== '') rawSegments.push({ kind: 'markdown', text });
    };

    for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i] ?? '';
        if (/^\s*```/.test(line)) {
            inFence = !inFence;
            mdBuffer.push(line);
            continue;
        }
        if (inFence) {
            mdBuffer.push(line);
            continue;
        }

        const imgMatch = IMAGE_LINE_RE.exec(line);
        if (imgMatch !== null) {
            flushMd();
            rawSegments.push({
                kind: 'image',
                alt: (imgMatch[1] ?? '').trim(),
                src: (imgMatch[2] ?? '').trim(),
            });
            continue;
        }

        const nextLine = lines[i + 1] ?? '';
        if (isTableRow(line) && TABLE_SEP_RE.test(nextLine)) {
            const tableLines = [line, nextLine];
            let j = i + 2;
            while (j < lines.length && isTableRow(lines[j] ?? '')) {
                tableLines.push(lines[j] ?? '');
                j += 1;
            }
            flushMd();
            rawSegments.push({
                kind: 'table',
                markdown: tableLines.join('\n'),
            });
            i = j - 1;
            continue;
        }

        mdBuffer.push(line);
    }

    flushMd();

    // Chunk long markdown segments on double-newline paragraph boundaries.
    const chunked: MediumBodySegment[] = [];
    for (const seg of rawSegments) {
        if (seg.kind !== 'markdown' || seg.text.length <= MAX_PASTE_CHARS) {
            chunked.push(seg);
            continue;
        }
        const paragraphs = seg.text.split(/\n{2,}/);
        let current = '';
        for (const para of paragraphs) {
            if (current.length > 0 && current.length + 2 + para.length > MAX_PASTE_CHARS) {
                chunked.push({ kind: 'markdown', text: current });
                current = para;
            } else {
                current = current.length > 0 ? `${current}\n\n${para}` : para;
            }
        }
        if (current.length > 0) chunked.push({ kind: 'markdown', text: current });
    }
    return chunked;
}

export function resolveMediumImagePath(
    rawSrc: string,
    context: { content: Content; coverPath?: string },
): string | null {
    const trimmed = rawSrc.trim();
    if (trimmed === '' || /^https?:\/\//i.test(trimmed)) return null;
    if (isAbsolute(trimmed)) return existsSync(trimmed) ? trimmed : null;

    const bases: string[] = [];
    const metaSource = context.content.metadata?.source;
    if (typeof metaSource === 'string' && metaSource.trim() !== '') {
        bases.push(dirname(metaSource));
    }
    if (context.coverPath !== undefined && context.coverPath.trim() !== '') {
        const coverDir = dirname(context.coverPath);
        bases.push(coverDir, dirname(coverDir));
    }
    bases.push(process.cwd());

    for (const base of bases) {
        const candidate = join(base, trimmed);
        if (existsSync(candidate)) return candidate;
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

function tableMarkdownToStyledHtml(tableMarkdown: string): string {
    const lines = tableMarkdown
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
    const headers = parseTableCells(lines[0] ?? '');
    const bodyRows = lines.slice(2).map(parseTableCells);
    const ths = headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('');
    const trs = bodyRows
        .map((cells) => `<tr>${headers.map((_, idx) => `<td>${escapeHtml(cells[idx] ?? '')}</td>`).join('')}</tr>`)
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

export async function renderMediumTableToPng(page: Page, tableMarkdown: string, outPngPath: string): Promise<void> {
    const ctx = page.context();
    const renderPage = await ctx.newPage();
    try {
        await renderPage.setViewportSize({ width: 1040, height: 800 });
        await renderPage.setContent(tableMarkdownToStyledHtml(tableMarkdown), { waitUntil: 'load' });
        const table = renderPage.locator('table').first();
        await table.screenshot({ path: outPngPath });
    } finally {
        await renderPage.close();
    }
}

export async function pasteHtmlAtCurrentSelection(page: Page, html: string): Promise<void> {
    const text = html
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    await page.evaluate(`(() => {
        const target =
            document.activeElement && document.activeElement.isContentEditable
                ? document.activeElement
                : document.querySelector('[role="textbox"][contenteditable="true"]');
        if (!target) return false;
        const data = new DataTransfer();
        data.setData('text/html', ${JSON.stringify(html)});
        data.setData('text/plain', ${JSON.stringify(text)});
        target.focus();
        target.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
        return true;
    })()`);
}

export async function moveMediumCursorToEnd(page: Page): Promise<void> {
    await page.evaluate(`(() => {
        const box = document.querySelector('[role="textbox"][contenteditable="true"]');
        if (!box) return false;
        box.focus();
        const range = document.createRange();
        range.selectNodeContents(box);
        range.collapse(false);
        const sel = window.getSelection();
        if (sel) {
            sel.removeAllRanges();
            sel.addRange(range);
        }
        const last = box.lastElementChild;
        if (last && typeof last.scrollIntoView === 'function') {
            last.scrollIntoView({ block: 'end' });
        }
        return true;
    })()`);
    const shortcut = process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End';
    await page.keyboard.press(shortcut);
}

export async function uploadMediumImage(page: Page, imagePath: string, timeoutMs: number): Promise<void> {
    const beforeImgs = await page.locator('figure.graf--figure img, .graf--figure img').count();
    await moveMediumCursorToEnd(page);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);

    const imgBtn = page.locator('button[data-action="inline-menu-image"]').first();
    if (!(await imgBtn.isVisible().catch(() => false))) {
        const addBtn = page.locator('button[data-testid="editorAddButton"]').first();
        if (!(await addBtn.isVisible().catch(() => false))) {
            await page.keyboard.press('Enter');
            await page.waitForTimeout(300);
        }
        await addBtn.click({ timeout: timeoutMs });
    }
    const fcPromise = page.waitForEvent('filechooser', { timeout: timeoutMs });
    await imgBtn.click({ timeout: timeoutMs });
    const fc = await fcPromise;
    await fc.setFiles(imagePath);

    const uploaded = await waitUntil(
        async () => {
            const count = await page.locator('figure.graf--figure img, .graf--figure img').count();
            if (count <= beforeImgs) return false;
            const ready = await page.evaluate(`(() => {
                const imgs = Array.from(document.querySelectorAll('figure.graf--figure img, .graf--figure img'));
                const last = imgs[imgs.length - 1];
                return last !== undefined && (last.getAttribute('src') ?? '').includes('cdn-images-');
            })()`);
            return ready === true;
        },
        timeoutMs,
        300,
    );
    if (!uploaded) {
        throw new Error(`medium-pub: image upload '${imagePath}' did not finish within ${timeoutMs}ms`);
    }
    await page.keyboard.press('Enter');
}

export async function waitForMediumSaved(page: Page, timeoutMs: number): Promise<void> {
    await waitUntil(
        async () => {
            const state = await page.evaluate(`(() => {
                const text = document.querySelector('header, nav, .metabar')?.textContent ?? '';
                if (/saving/i.test(text)) return 'saving';
                if (/\\bsaved\\b/i.test(text)) return 'saved';
                return 'unknown';
            })()`);
            return state === 'saved';
        },
        Math.min(15_000, timeoutMs),
        400,
    );
}

export async function composeMediumBody(
    page: Page,
    bodySelector: string,
    content: Content,
    opts: { timeoutMs: number; coverPath?: string; tmpDir: string },
): Promise<void> {
    const segments = splitMediumBodySegments(content.body);
    const hasRichBlocks = segments.some((seg) => seg.kind === 'image' || seg.kind === 'table') || segments.length > 1;
    if (!hasRichBlocks) {
        await page.locator(bodySelector).first().click();
        await pasteHtmlAtCurrentSelection(page, markdownToHtml(content.body));
        return;
    }

    await page.locator(bodySelector).first().click();
    let tableIndex = 0;
    for (let i = 0; i < segments.length; i += 1) {
        const seg = segments[i];
        if (!seg) continue;
        if (seg.kind === 'markdown') {
            await moveMediumCursorToEnd(page);
            await pasteHtmlAtCurrentSelection(page, markdownToHtml(seg.text));
            if (segments[i + 1]?.kind === 'markdown') {
                await page.keyboard.press('Enter');
            }
            await page.waitForTimeout(400);
        } else if (seg.kind === 'image') {
            const imgPath = resolveMediumImagePath(seg.src, { content, coverPath: opts.coverPath });
            if (imgPath === null) {
                throw new Error(`medium-pub: could not resolve local inline image '${seg.src}'`);
            }
            await uploadMediumImage(page, imgPath, opts.timeoutMs);
        } else if (seg.kind === 'table') {
            tableIndex += 1;
            const pngPath = join(opts.tmpDir, `medium-table-${tableIndex}.png`);
            await renderMediumTableToPng(page, seg.markdown, pngPath);
            await uploadMediumImage(page, pngPath, opts.timeoutMs);
        }
    }
}
