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

interface SourceLine {
    content: string;
    start: number;
}

function sourceLineStarts(markdown: string): SourceLine[] {
    const lines: SourceLine[] = [];
    let start = 0;
    while (start < markdown.length) {
        const newline = markdown.indexOf('\n', start);
        if (newline === -1) {
            lines.push({ content: markdown.slice(start).replace(/\r$/, ''), start });
            break;
        }
        let end = newline;
        if (end > start && markdown[end - 1] === '\r') end -= 1;
        lines.push({ content: markdown.slice(start, end), start });
        start = newline + 1;
    }
    return lines;
}

const FENCE_OPEN_RE = /^\s*(`{3,}|~{3,})/;
const FENCE_CLOSE_RE = /^\s*(`{3,}|~{3,})\s*$/;
const LIST_ITEM_RE = /^\s*(?:[-*+]|\d+[.)])\s+/;
const QUOTE_LINE_RE = /^\s*>/;
const REFERENCE_DEF_RE = /^ {0,3}\[[^\]]+\]:/;

/**
 * Split at top-level blank-line boundaries while keeping fences, lists and blockquotes whole.
 * Returns `[markdown]` when a cross-block definition (link reference, footnote) would change
 * rendering across a boundary. Concatenating the pieces reproduces the source byte for byte.
 */
function topLevelMarkdownBlocks(markdown: string): string[] {
    const lines = sourceLineStarts(markdown);
    let fence: { char: string; len: number } | null = null;
    for (const line of lines) {
        const text = line.content;
        if (fence !== null) {
            const close = FENCE_CLOSE_RE.exec(text);
            const marker = close?.[1] ?? '';
            if (marker !== '' && marker[0] === fence.char && marker.length >= fence.len) fence = null;
            continue;
        }
        const open = FENCE_OPEN_RE.exec(text);
        if (open !== null) {
            const marker = open[1] ?? '`';
            fence = { char: marker[0] ?? '`', len: marker.length };
            continue;
        }
        if (REFERENCE_DEF_RE.test(text)) return [markdown];
    }

    const blocks: string[] = [];
    let currentStart = 0;
    let hasContent = false;
    let container: 'list' | 'quote' | null = null;
    fence = null;
    for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index];
        if (line === undefined) continue;
        const text = line.content;
        if (fence !== null) {
            const close = FENCE_CLOSE_RE.exec(text);
            const marker = close?.[1] ?? '';
            if (marker !== '' && marker[0] === fence.char && marker.length >= fence.len) fence = null;
            hasContent = true;
            continue;
        }
        const open = FENCE_OPEN_RE.exec(text);
        if (open !== null) {
            const marker = open[1] ?? '`';
            fence = { char: marker[0] ?? '`', len: marker.length };
            hasContent = true;
            continue;
        }
        if (text.trim() === '') {
            let next = index + 1;
            while (next < lines.length && (lines[next]?.content.trim() ?? '') === '') next += 1;
            const nextLine = lines[next];
            if (nextLine === undefined || !hasContent) continue;
            const nextText = nextLine.content;
            const nextIsList = LIST_ITEM_RE.test(nextText);
            const nextIsQuote = QUOTE_LINE_RE.test(nextText);
            const nextIsIndented = /^(?:\s{2,}|\t)/.test(nextText);
            const continues =
                (container === 'list' && (nextIsList || nextIsIndented)) ||
                (container === 'quote' && (nextIsQuote || nextIsIndented));
            if (continues) continue;
            blocks.push(markdown.slice(currentStart, nextLine.start));
            currentStart = nextLine.start;
            hasContent = false;
            container = null;
            index = next - 1;
            continue;
        }
        if (LIST_ITEM_RE.test(text)) container = 'list';
        else if (QUOTE_LINE_RE.test(text)) container = 'quote';
        hasContent = true;
    }
    blocks.push(markdown.slice(currentStart));
    return blocks;
}

/**
 * Split Markdown into paste chunks at complete top-level blocks (2,000 UTF-16 code units soft
 * target). Joining the chunks reproduces the input exactly; an oversized indivisible block stays
 * together and is still covered by the cumulative composer readback guard.
 */
export function splitPasteChunks(markdown: string, maxChars = 2000): string[] {
    if (maxChars <= 0 || markdown.length <= maxChars) return markdown === '' ? [] : [markdown];
    const blocks = topLevelMarkdownBlocks(markdown);
    if (blocks.length <= 1) return [markdown];
    const chunks: string[] = [];
    let current = '';
    for (const block of blocks) {
        if (current === '') {
            current = block;
            continue;
        }
        if (current.length + block.length > maxChars) {
            chunks.push(current);
            current = block;
        } else {
            current += block;
        }
    }
    if (current !== '') chunks.push(current);
    return chunks;
}

export interface ArticlePasteRecord {
    /** Position label naming the segment/chunk that produced this paste. */
    position: string;
    /** Rendered clipboard HTML sent for this paste. */
    html: string;
}

export interface ArticlePasteLog {
    pastes: ArticlePasteRecord[];
}

export function createArticlePasteLog(): ArticlePasteLog {
    return { pastes: [] };
}

export interface ComposerBlockMismatch {
    /** 1-based expected block index where the mismatch starts (expected count + 1 for extra text). */
    block: number;
    /** Bounded excerpt of the expected block at the mismatch. */
    expected: string;
    /** Bounded excerpt of the composer text at the mismatch. */
    actual: string;
    /** Character offset in the normalized expected text. */
    offset: number;
}

function normalizeComposerBlock(value: string): string {
    return value
        .replace(/\u00a0/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function boundedExcerpt(value: string, at: number, width = 60): string {
    const start = Math.max(0, Math.min(at - 20, Math.max(0, value.length - width)));
    return value.slice(start, start + width);
}

function renderExcerpt(value: string): string {
    return value === '' ? '(no text)' : `'${value}'`;
}

/**
 * First mismatch between the ordered cumulative visible blocks expected from rendered HTML and
 * the composer readback. Flattened whitespace normalization tolerates Draft.js block splitting,
 * while order, repeated block counts, short CJK and punctuation must match exactly.
 */
export function firstComposerBlockMismatch(
    expectedBlocks: readonly string[],
    actualBlocks: readonly string[],
): ComposerBlockMismatch | undefined {
    const expected = expectedBlocks.map(normalizeComposerBlock).filter((block) => block !== '');
    const actual = actualBlocks.map(normalizeComposerBlock).filter((block) => block !== '');
    if (expected.length === actual.length && expected.every((block, index) => block === actual[index])) {
        return undefined;
    }
    const expectedText = expected.join(' ');
    const actualText = actual.join(' ');
    if (expectedText === actualText) return undefined;
    // Draft.js auto-links bare domains in Chinese prose (skills.sh, surge.sh) and splits those
    // entities into separate blocks with boundary spaces; a whitespace-free comparison tolerates
    // that rendering while still catching dropped, altered, reordered or repeated text.
    const compact = (value: string): string => value.replace(/\s+/g, '');
    if (compact(expectedText) === compact(actualText)) return undefined;

    const limit = Math.min(expectedText.length, actualText.length);
    let offset = 0;
    while (offset < limit && expectedText[offset] === actualText[offset]) offset += 1;
    if (offset >= expectedText.length) {
        return {
            block: expected.length + 1,
            expected: '',
            actual: boundedExcerpt(actualText, offset),
            offset,
        };
    }

    const blockStarts: number[] = [];
    let cursor = 0;
    for (const block of expected) {
        blockStarts.push(cursor);
        cursor += block.length + 1;
    }
    let index = expected.length - 1;
    for (let i = 0; i < expected.length; i += 1) {
        const start = blockStarts[i] ?? 0;
        const end = start + (expected[i] ?? '').length;
        if (offset < end) {
            index = i;
            break;
        }
        if (offset === end && i < expected.length - 1) {
            index = i + 1;
            break;
        }
    }
    const block = expected[index] ?? '';
    const relative = Math.max(0, offset - (blockStarts[index] ?? 0));
    return {
        block: index + 1,
        expected: boundedExcerpt(block, relative),
        actual: boundedExcerpt(actualText, offset),
        offset,
    };
}

interface ComposerSnapshot {
    missingEditor: boolean;
    expectedGroups: string[][];
    actualBlocks: string[];
}

/**
 * Extracts visible blocks from the expected rendered HTML (in a detached document, so entities
 * decode and short/code text is kept) and from the resolved Draft.js editor, excluding native
 * image/table subtrees and empty spacer blocks.
 */
function composerBlocksScript(selector: string, expectedHtmls: readonly string[]): string {
    return `(() => {
        const SKIP = new Set(['IMG', 'TABLE', 'SVG', 'VIDEO', 'PICTURE', 'IFRAME', 'NOSCRIPT', 'STYLE', 'SCRIPT']);
        const BLOCK = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'UL', 'OL', 'BLOCKQUOTE', 'PRE', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'FIGURE', 'FIGCAPTION', 'HR']);
        const normalize = (value) => String(value ?? '').replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim();
        const extractBlocks = (rootNode) => {
            const blocks = [];
            let buffer = '';
            const flush = () => {
                const text = normalize(buffer);
                buffer = '';
                if (text !== '') blocks.push(text);
            };
            const walk = (node) => {
                if (node.nodeType === 3) {
                    buffer += node.nodeValue ?? '';
                    return;
                }
                if (node.nodeType !== 1) return;
                const tag = node.tagName;
                if (SKIP.has(tag)) return;
                if (tag === 'BR') {
                    buffer += ' ';
                    return;
                }
                if (BLOCK.has(tag)) {
                    flush();
                    for (const child of node.childNodes) walk(child);
                    flush();
                    return;
                }
                for (const child of node.childNodes) walk(child);
            };
            walk(rootNode);
            flush();
            return blocks;
        };
        const expectedGroups = ${JSON.stringify([...expectedHtmls])}.map((html) => {
            const doc = document.implementation.createHTMLDocument('');
            const holder = doc.createElement('div');
            holder.innerHTML = html;
            return extractBlocks(holder);
        });
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return JSON.stringify({ missingEditor: true, expectedGroups, actualBlocks: [] });
        const draftBlocks = Array.from(el.querySelectorAll('[data-block="true"]'));
        const actualBlocks = [];
        if (draftBlocks.length > 0) {
            for (const block of draftBlocks) {
                for (const text of extractBlocks(block)) actualBlocks.push(text);
            }
        } else {
            for (const text of extractBlocks(el)) actualBlocks.push(text);
        }
        return JSON.stringify({ missingEditor: false, expectedGroups, actualBlocks });
    })()`;
}

function parseComposerSnapshot(raw: unknown): ComposerSnapshot {
    let parsed: unknown;
    try {
        parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch {
        throw new Error('x-pub: composer readback returned malformed data');
    }
    if (typeof parsed !== 'object' || parsed === null) {
        throw new Error('x-pub: composer readback returned no snapshot');
    }
    const value = parsed as { missingEditor?: unknown; expectedGroups?: unknown; actualBlocks?: unknown };
    if (typeof value.missingEditor !== 'boolean' && !Array.isArray(value.expectedGroups)) {
        throw new Error('x-pub: composer readback returned no snapshot');
    }
    const expectedGroups = Array.isArray(value.expectedGroups)
        ? value.expectedGroups.map((group) => (Array.isArray(group) ? group.map((block) => String(block)) : []))
        : [];
    const actualBlocks = Array.isArray(value.actualBlocks) ? value.actualBlocks.map((block) => String(block)) : [];
    return { missingEditor: value.missingEditor === true, expectedGroups, actualBlocks };
}

async function readComposerSnapshot(
    page: Page,
    selector: string,
    expectedHtmls: readonly string[],
): Promise<ComposerSnapshot> {
    const raw = await page.evaluate(composerBlocksScript(selector, expectedHtmls));
    return parseComposerSnapshot(raw);
}

function expectedBlocksFromSnapshot(
    log: ArticlePasteLog,
    snapshot: ComposerSnapshot,
): { blocks: string[]; positions: string[] } {
    const blocks: string[] = [];
    const positions: string[] = [];
    log.pastes.forEach((paste, index) => {
        const group = snapshot.expectedGroups[index] ?? [];
        for (const block of group) {
            const normalized = normalizeComposerBlock(block);
            if (normalized === '') continue;
            blocks.push(normalized);
            positions.push(paste.position);
        }
    });
    return { blocks, positions };
}

function mismatchPosition(positions: readonly string[], block: number): string {
    return positions[block - 1] ?? positions[positions.length - 1] ?? 'body';
}

function describeMismatch(mismatch: ComposerBlockMismatch): string {
    return `block ${mismatch.block} expected ${renderExcerpt(mismatch.expected)}, composer has ${renderExcerpt(mismatch.actual)}`;
}

const READBACK_POLL_MS = 100;

interface ReadbackFailure {
    detail: string;
    missingEditor: boolean;
}

async function waitForComposerBlocks(
    page: Page,
    selector: string,
    log: ArticlePasteLog,
    timeoutMs: number,
): Promise<{ ok: true } | ({ ok: false } & ReadbackFailure)> {
    const expectedHtmls = log.pastes.map((paste) => paste.html);
    let failure: ReadbackFailure = { detail: 'composer readback never matched', missingEditor: false };
    const matched = await waitUntil(
        async () => {
            const snapshot = await readComposerSnapshot(page, selector, expectedHtmls);
            if (snapshot.missingEditor) {
                failure = { missingEditor: true, detail: `editor '${selector}' is not attached` };
                return false;
            }
            const { blocks, positions } = expectedBlocksFromSnapshot(log, snapshot);
            const mismatch = firstComposerBlockMismatch(blocks, snapshot.actualBlocks);
            if (mismatch === undefined) return true;
            failure = {
                missingEditor: false,
                detail: `first mismatch at ${describeMismatch(mismatch)} (${mismatchPosition(positions, mismatch.block)})`,
            };
            return false;
        },
        timeoutMs,
        READBACK_POLL_MS,
    );
    return matched ? { ok: true } : { ok: false, ...failure };
}

async function readComposerFacts(page: Page, selector: string): Promise<string> {
    try {
        return String(await page.evaluate(composerFactsScript(selector)));
    } catch {
        return '{}';
    }
}

/**
 * Paste Markdown in block-preserving chunks, verifying the ordered cumulative composer readback
 * after every append: a dropped, altered or reordered append fails at its first mismatch instead
 * of waiting for the final check.
 */
export async function pasteArticleMarkdown(
    page: Page,
    selector: string,
    markdown: string,
    timeoutMs: number,
    opts: { log?: ArticlePasteLog; position?: string } = {},
): Promise<void> {
    const log = opts.log ?? createArticlePasteLog();
    const chunks = splitPasteChunks(markdown);
    // Once before the loop only: a paste leaves the caret at the end of its own text, and a second
    // cursor move (Meta+ArrowDown) was observed landing mid-content instead (JEPA article, 2026-12-16).
    if (chunks.length > 0) await moveComposerCursorToEnd(page, selector);
    for (let index = 0; index < chunks.length; index += 1) {
        const chunk = chunks[index];
        if (chunk === undefined) continue;
        const position =
            opts.position === undefined
                ? `chunk ${index + 1}/${chunks.length}`
                : `${opts.position} chunk ${index + 1}/${chunks.length}`;
        const html = markdownToHtml(chunk);
        log.pastes.push({ position, html });
        await pasteFromClipboard(page, selector, html, chunk);
        const readback = await waitForComposerBlocks(page, selector, log, timeoutMs);
        if (!readback.ok) {
            const facts = await readComposerFacts(page, selector);
            throw new Error(
                `x-pub: paste ${position} did not land in the composer within ${timeoutMs}ms — ${readback.detail} — ${facts}`,
            );
        }
    }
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

/**
 * Final guardrail: read the cumulative body back before accepting an autosaved draft signal or
 * clicking Publish. An absent editor fails even when the expected prose is empty.
 */
export async function assertComposerComplete(
    page: Page,
    selector: string,
    log: ArticlePasteLog,
    timeoutMs: number,
): Promise<void> {
    const readback = await waitForComposerBlocks(page, selector, log, timeoutMs);
    if (readback.ok) return;
    const facts = await readComposerFacts(page, selector);
    throw new Error(`x-pub: article body truncated in the composer — ${readback.detail} — ${facts}`);
}
