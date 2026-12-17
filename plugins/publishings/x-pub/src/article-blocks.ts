import { existsSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import type { Content } from '@gobing-ai/kk-core';
import { markdownToHtml, uploadFile, waitUntil } from '@gobing-ai/publish-harness/browser';
import type { Page } from 'playwright';

export type ArticleBodySegment =
    | { kind: 'markdown'; text: string }
    | { kind: 'image'; alt: string; src: string }
    | { kind: 'table'; markdown: string; rows: number; cols: number };

const IMAGE_LINE_RE = /^\s*!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)\s*$/;
const TABLE_SEP_RE = /^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/;

function isTableRow(line: string): boolean {
    const trimmed = line.trim();
    return trimmed.startsWith('|') && trimmed.includes('|', 1);
}

function countTableCols(headerLine: string): number {
    const cells = headerLine.trim().replace(/^\|/, '').replace(/\|$/, '').split('|');
    return Math.max(1, cells.length);
}

/**
 * Split Markdown into ordered Draft.js segments (`markdown`, `image`, `table`), ignoring
 * fenced code blocks so code examples containing pipes or `![...]` are never split.
 */
export function splitArticleBodySegments(markdown: string): ArticleBodySegment[] {
    const lines = markdown.split(/\r?\n/);
    const segments: ArticleBodySegment[] = [];
    let mdBuffer: string[] = [];
    let inFence = false;

    const flushMd = (): void => {
        const text = mdBuffer.join('\n').trim();
        mdBuffer = [];
        if (text !== '') segments.push({ kind: 'markdown', text });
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
            segments.push({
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
            const cols = countTableCols(line);
            const rows = Math.max(2, tableLines.length - 1);
            segments.push({
                kind: 'table',
                markdown: tableLines.join('\n'),
                rows,
                cols,
            });
            i = j - 1;
            continue;
        }

        mdBuffer.push(line);
    }

    flushMd();
    return segments;
}

/**
 * Resolve a local image reference from an article body against candidate base directories
 * (`metadata.source`, `coverPath` and its parent workDir, `payloadPath`, `process.cwd()`).
 */
export function resolveArticleImagePath(
    rawSrc: string,
    context: { content: Content; coverPath?: string; payloadPath?: string },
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
    if (context.payloadPath !== undefined && context.payloadPath.trim() !== '') {
        const payloadDir = dirname(context.payloadPath);
        bases.push(payloadDir, dirname(payloadDir), dirname(dirname(payloadDir)));
    }
    bases.push(process.cwd());

    for (const base of bases) {
        const candidate = join(base, trimmed);
        if (existsSync(candidate)) return candidate;
    }
    return null;
}

export async function moveComposerCursorToEnd(page: Page, bodySelector: string): Promise<void> {
    // Focus without a mouse click: once the draft is long, the click lands mid-content, and on a
    // link it opens X's link popover, which swallows the next paste (JEPA article, 2026-12-16).
    await page.locator(bodySelector).first().focus();
    const shortcut = process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End';
    await page.keyboard.press(shortcut);
}

async function dismissMaskIfOpen(page: Page): Promise<void> {
    if ((await page.locator('[data-testid="mask"]').count()) > 0) {
        await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
    }
    if ((await page.locator('[data-testid="mask"]').count()) > 0) {
        await page
            .locator('[data-testid="mask"]')
            .first()
            .click({ position: { x: 5, y: 5 }, force: true })
            .catch(() => {});
        await page.waitForTimeout(300);
    }
}

/**
 * Pause for a random human-like interval (default 5–20s) between X editor actions to avoid
 * triggering bot detection. Skipped when `restRangeMs` is `[0, 0]` (e.g. unit tests).
 */
export async function humanRest(page: Page, restRangeMs: readonly [number, number] = [5_000, 20_000]): Promise<void> {
    const [minMs, maxMs] = restRangeMs;
    if (maxMs <= 0 || typeof page.waitForTimeout !== 'function') return;
    const delayMs = minMs + Math.floor(Math.random() * Math.max(1, maxMs - minMs + 1));
    await page.waitForTimeout(delayMs);
}

export async function insertArticleMedia(page: Page, imagePath: string, opts: { timeoutMs: number }): Promise<void> {
    await dismissMaskIfOpen(page);
    const beforeImgs = await page.locator('[data-testid="composer"] img').count();
    await page.locator('button[aria-label="Add Media"]').first().click({ timeout: opts.timeoutMs });
    await page.locator('[role="menuitem"]:has-text("Media")').first().click({ timeout: opts.timeoutMs });

    const fileInputSelector = '[role="dialog"] [data-testid="fileInput"]';
    await uploadFile(page, fileInputSelector, imagePath, { timeoutMs: opts.timeoutMs });

    const inserted = await waitUntil(
        async () => {
            const dlgCount = await page.locator('[role="dialog"]').count();
            const imgCount = await page.locator('[data-testid="composer"] img').count();
            return dlgCount === 0 && imgCount > beforeImgs;
        },
        opts.timeoutMs,
        250,
    );
    if (!inserted) {
        throw new Error(`x-pub: Insert -> Media did not attach image '${imagePath}' within ${opts.timeoutMs}ms`);
    }
}

export async function insertArticleTable(
    page: Page,
    tableMarkdown: string,
    rows: number,
    cols: number,
    tableIndex: number,
    opts: { timeoutMs: number },
): Promise<void> {
    await dismissMaskIfOpen(page);
    await page.locator('button[aria-label="Add Media"]').first().click({ timeout: opts.timeoutMs });
    await page.locator('[role="menuitem"]:has-text("Table")').first().click({ timeout: opts.timeoutMs });

    const clampedRows = Math.max(1, Math.min(rows, 10));
    const clampedCols = Math.max(1, Math.min(cols, 10));
    const gridBtn = page.locator(`button[aria-label="Insert a ${clampedRows} by ${clampedCols} table"]`).first();
    await gridBtn.hover({ timeout: opts.timeoutMs });
    await gridBtn.click({ timeout: opts.timeoutMs });

    const editBtn = page.locator('button[aria-label="Edit block"]').nth(tableIndex);
    await editBtn.click({ timeout: opts.timeoutMs });

    const textarea = page.locator('[role="dialog"] textarea').first();
    await textarea.fill(tableMarkdown, { timeout: opts.timeoutMs });
    await page.locator('[role="dialog"] button:has-text("Update")').first().click({ timeout: opts.timeoutMs });

    const closed = await waitUntil(
        async () => (await page.locator('[role="dialog"]').count()) === 0,
        opts.timeoutMs,
        200,
    );
    if (!closed) {
        throw new Error(`x-pub: Insert -> Table edit modal did not close within ${opts.timeoutMs}ms`);
    }
}

/** Split Markdown into paste-sized chunks at line boundaries; concatenation preserves the input. */
export function splitPasteChunks(markdown: string, maxChars = 2000): string[] {
    if (maxChars <= 0 || markdown.length <= maxChars) return markdown === '' ? [] : [markdown];
    const lines = markdown.split('\n');
    const chunks: string[] = [];
    let current: string[] = [];
    let size = 0;
    const flush = (): void => {
        if (current.length > 0) {
            chunks.push(current.join('\n'));
            current = [];
            size = 0;
        }
    };
    for (const line of lines) {
        const extra = (current.length === 0 ? 0 : 1) + line.length;
        if (current.length > 0 && size + extra > maxChars) flush();
        current.push(line);
        size += extra;
    }
    flush();
    return chunks;
}

function normalizeComposerText(value: string): string {
    return value.replace(/[\s\u00a0]+/g, ' ').trim();
}

/**
 * Markup- and whitespace-free form for cross-editor comparison (Draft.js rewrites newlines and
 * nbsp). Markup characters go on both sides: Markdown leaves intraword underscores (`s_x`) literal,
 * so they reach the composer, and the JEPA article (2026-12-16) failed for hours on that paragraph.
 */
function comparisonKey(value: string): string {
    return normalizeComposerText(value)
        .replace(/[*_`~]/g, '')
        .replace(/ /g, '');
}

/** Plain-text paragraphs of a Markdown body (markup stripped, fences/images/table syntax skipped). */
export function markdownPlainParagraphs(markdown: string): string[] {
    const out: string[] = [];
    let inFence = false;
    let buffer: string[] = [];
    const flush = (): void => {
        const text = buffer.join(' ').trim();
        buffer = [];
        if (text.length > 0) out.push(text);
    };
    for (const raw of markdown.split(/\r?\n/)) {
        const line = raw.trim();
        if (line.startsWith('```')) {
            flush();
            inFence = !inFence;
            continue;
        }
        if (inFence) continue;
        if (line === '' || line.startsWith('|') || IMAGE_LINE_RE.test(raw)) {
            flush();
            continue;
        }
        const plain = line
            .replace(/^#{1,6}\s+/, '')
            .replace(/^>\s?/, '')
            .replace(/^[-*+]\s+/, '')
            .replace(/^\d+\.\s+/, '')
            .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
            .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
            .replace(/[*_`~]/g, '')
            .trim();
        if (plain !== '') buffer.push(plain);
    }
    flush();
    return out.filter((paragraph) => paragraph.length >= 8);
}

/** First expected paragraph absent from the composer text — the truncation point, if any. */
export function firstMissingComposerText(composerText: string, markdown: string): string | undefined {
    const actual = comparisonKey(composerText);
    return markdownPlainParagraphs(markdown).find((paragraph) => !actual.includes(comparisonKey(paragraph)));
}

/** Paste Markdown in line-safe chunks, keeping the Draft.js caret at the end after each paste. */
export async function pasteArticleMarkdown(
    page: Page,
    selector: string,
    markdown: string,
    timeoutMs: number,
): Promise<void> {
    const chunks = splitPasteChunks(markdown);
    // Once before the loop only: a paste leaves the caret at the end of its own text, and a second
    // cursor move (Meta+ArrowDown) was observed landing mid-content instead (JEPA article, 2026-12-16).
    await moveComposerCursorToEnd(page, selector);
    for (const chunk of chunks) {
        await pasteFromClipboard(page, selector, markdownToHtml(chunk), chunk);
        const checkable = markdownPlainParagraphs(chunk).length > 0;
        let missing: string | undefined;
        let settled = false;
        let text = '';
        await waitUntil(async () => {
            text = String(await page.evaluate(composerTextScript(selector)));
            missing = firstMissingComposerText(text, chunk);
            // Paragraphs under 8 chars are not checkable; such a chunk can only be awaited as non-empty text.
            settled = missing === undefined && (checkable || text.trim() !== '');
            return settled;
        }, timeoutMs);
        if (!settled) {
            missing ??= chunk.slice(0, 60);
            const facts = String(await page.evaluate(composerFactsScript(selector)));
            throw new Error(
                `x-pub: paste chunk ending '${chunk.slice(-40)}' did not land in the composer within ${timeoutMs}ms — ${divergence(missing, text)} — ${facts}`,
            );
        }
    }
}

/**
 * Where an expected paragraph stops matching the composer text. A paragraph's first characters
 * usually match (earlier text), so naming them hides the real difference.
 */
function divergence(expected: string, actual: string): string {
    const key = comparisonKey(expected);
    actual = comparisonKey(actual);
    for (let matched = key.length; matched >= 8; matched--) {
        const at = actual.indexOf(key.slice(0, matched));
        if (at !== -1) {
            return `expected '${key.slice(matched, matched + 40)}' after '${key.slice(Math.max(0, matched - 20), matched)}', composer has '${actual.slice(at + matched, at + matched + 40)}'`;
        }
    }
    return `'${key.slice(0, 60)}' absent`;
}

/**
 * X's composer did not land a synthetic `ClipboardEvent` paste right after a previous one (JEPA
 * article, 2026-12-16); a real clipboard paste landed for every chunk.
 */
async function pasteFromClipboard(page: Page, selector: string, html: string, plain: string): Promise<void> {
    await page.evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) throw new Error('x-pub: composer ' + ${JSON.stringify(selector)} + ' is not attached');
        el.focus();
        return navigator.clipboard.write([new ClipboardItem({ 'text/html': ${JSON.stringify(html)}, 'text/plain': ${JSON.stringify(plain)} })]);
    })()`);
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+V' : 'Control+V');
}

/** Selection/focus facts for a failed paste — the composer state the error alone cannot show. */
function composerFactsScript(selector: string): string {
    return `(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        const active = document.activeElement;
        const sel = window.getSelection();
        return JSON.stringify({
            composerChars: el ? (el.innerText || el.textContent || '').length : -1,
            blocks: el ? el.childElementCount : -1,
            active: active ? active.tagName + '.' + String(active.className).slice(0, 60) : null,
            anchor: sel && sel.anchorNode ? (sel.anchorNode.parentElement ?? sel.anchorNode).tagName + ':' + sel.anchorOffset : null,
        });
    })()`;
}

function composerTextScript(selector: string): string {
    return `(() => { const el = document.querySelector(${JSON.stringify(selector)}); return el ? (el.innerText || el.textContent || '') : ''; })()`;
}

/** Guardrail: read the composer back and throw naming the first truncated paragraph. */
export async function assertComposerComplete(page: Page, selector: string, markdown: string): Promise<void> {
    const actual = String(await page.evaluate(composerTextScript(selector)));
    const missing = firstMissingComposerText(actual, markdown);
    if (missing !== undefined) {
        throw new Error(`x-pub: article body truncated in the composer — ${divergence(missing, actual)}`);
    }
}
