import { existsSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import type { Content } from '@gobing-ai/kk-core';
import { uploadFile, waitUntil } from '@gobing-ai/publish-harness/browser';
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
    await page.locator(bodySelector).first().click();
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
