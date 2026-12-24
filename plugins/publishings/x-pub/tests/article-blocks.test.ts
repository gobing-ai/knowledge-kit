import { describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Content } from '@gobing-ai/kk-core';
import { markdownToHtml } from '@gobing-ai/publish-harness/browser';
import type { Page } from 'playwright';
import {
    assertComposerComplete,
    createArticlePasteLog,
    firstComposerBlockMismatch,
    humanRest,
    insertArticleMedia,
    insertArticleTable,
    moveComposerCursorToEnd,
    resolveArticleImagePath,
    splitArticleBodySegments,
    splitPasteChunks,
} from '../src/article-blocks';

function makeFakePage(
    opts: { onUpload?: () => void; onUpdate?: (filled: string) => void; hasMask?: boolean } = {},
): Page {
    let dialogOpen = false;
    let imgCount = 0;
    let filledText = '';
    let maskCount = opts.hasMask ? 1 : 0;

    return {
        setInputFiles: async () => {
            imgCount += 1;
            dialogOpen = false;
            opts.onUpload?.();
        },
        waitForTimeout: async () => {},
        keyboard: {
            press: async (key: string) => {
                if (key === 'Escape') maskCount = 0;
            },
        },
        locator: (selector: string) => {
            const loc = {
                first: () => loc,
                nth: () => loc,
                count: async () => {
                    if (selector === '[data-testid="mask"]') return maskCount;
                    if (selector === '[role="dialog"]') return dialogOpen ? 1 : 0;
                    if (selector === '[data-testid="composer"] img') return imgCount;
                    if (selector.includes('fileInput')) return 1;
                    return 1;
                },
                hover: async () => {},
                focus: async () => {},
                click: async () => {
                    if (selector === '[data-testid="mask"]') {
                        maskCount = 0;
                        return;
                    }
                    if (selector.includes('menuitem')) {
                        dialogOpen = true;
                        return;
                    }
                    if (selector.includes('Insert a')) {
                        dialogOpen = false;
                        return;
                    }
                    if (selector.includes('Edit block')) {
                        dialogOpen = true;
                        return;
                    }
                    if (selector.includes('Update')) {
                        dialogOpen = false;
                        opts.onUpdate?.(filledText);
                    }
                },
                fill: async (value: string) => {
                    filledText = value;
                },
            };
            return loc;
        },
    } as unknown as Page;
}

describe('splitArticleBodySegments', () => {
    it('splits markdown, local/remote images, and GFM tables in order while ignoring fenced code blocks', () => {
        const md = [
            '# Title',
            '',
            '```md',
            '| not | a table |',
            '| --- | --- |',
            '![not-an-image](fake.png)',
            '```',
            '',
            '| Col A | Col B |',
            '| --- | --- |',
            '| 1 | 2 |',
            '',
            '![Chart](./4-illustrations/chart.png)',
            '',
            'Closing paragraph.',
        ].join('\n');

        const segs = splitArticleBodySegments(md);
        expect(segs).toEqual([
            {
                kind: 'markdown',
                text: '# Title\n\n```md\n| not | a table |\n| --- | --- |\n![not-an-image](fake.png)\n```',
            },
            {
                kind: 'table',
                markdown: '| Col A | Col B |\n| --- | --- |\n| 1 | 2 |',
                rows: 2,
                cols: 2,
            },
            {
                kind: 'image',
                alt: 'Chart',
                src: './4-illustrations/chart.png',
            },
            {
                kind: 'markdown',
                text: 'Closing paragraph.',
            },
        ]);
    });
});

describe('resolveArticleImagePath', () => {
    it('resolves relative image paths from coverPath parent workDir and returns null for http(s)', () => {
        const dir = mkdtempSync(join(tmpdir(), 'x-pub-img-'));
        try {
            const illusDir = join(dir, '4-illustrations');
            mkdirSync(illusDir, { recursive: true });
            const cover = join(illusDir, 'cover.jpg');
            const chart = join(illusDir, 'chart.png');
            writeFileSync(cover, 'jpg');
            writeFileSync(chart, 'png');

            const content: Content = {
                title: 'Test',
                body: 'Body',
                format: 'article',
            };
            expect(resolveArticleImagePath('./4-illustrations/chart.png', { content, coverPath: cover })).toBe(chart);
            expect(resolveArticleImagePath('https://example.com/x.png', { content, coverPath: cover })).toBeNull();
            expect(resolveArticleImagePath('./missing.png', { content, coverPath: cover })).toBeNull();
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
});

describe('X Article Insert Media & Table helpers', () => {
    it('uploads an image via Insert -> Media and updates a table via Insert -> Table -> Edit block', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'x-pub-blocks-'));
        try {
            const img = join(dir, 'chart.png');
            writeFileSync(img, 'png');
            let uploaded = false;
            let updatedTable = '';
            const page = makeFakePage({
                hasMask: true,
                onUpload: () => {
                    uploaded = true;
                },
                onUpdate: (filled) => {
                    updatedTable = filled;
                },
            });

            await moveComposerCursorToEnd(page, '[data-testid="composer"]');
            await insertArticleMedia(page, img, { timeoutMs: 1000 });
            expect(uploaded).toBe(true);

            const mdTable = '| A | B |\n| --- | --- |\n| 1 | 2 |';
            await insertArticleTable(page, mdTable, 2, 2, 0, { timeoutMs: 1000 });
            expect(updatedTable).toBe(mdTable);

            await humanRest(page, [1, 2]);
            await humanRest(page, [0, 0]);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
});

function renderBlocks(html: string): string[] {
    const blocks: string[] = [];
    const blockRe = /<(pre|blockquote|h[1-6]|p|li)[^>]*>([\s\S]*?)<\/\1>/gi;
    let match: RegExpExecArray | null = blockRe.exec(html);
    while (match !== null) {
        const text = (match[2] ?? '')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&#39;/g, "'")
            .replace(/&amp;/g, '&')
            .replace(/&nbsp;/g, ' ')
            .replace(/<br\s*\/?>/gi, ' ')
            .replace(/<[^>]*>/g, '')
            .replace(/\u00a0/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        if (text !== '') blocks.push(text);
        match = blockRe.exec(html);
    }
    return blocks;
}

describe('x-pub article truncation guardrail', () => {
    it('splits long markdown at top-level blocks and reassembles the exact source', () => {
        const body = Array.from({ length: 20 }, (_, i) => `Paragraph ${i} ${'x'.repeat(90)}`).join('\n\n');
        const chunks = splitPasteChunks(body, 400);
        expect(chunks.length).toBeGreaterThan(1);
        expect(chunks.join('')).toBe(body);
        for (const chunk of chunks) {
            expect(chunk.endsWith('\n\n') || chunk === chunks[chunks.length - 1]).toBe(true);
        }
    });

    it('preserves CRLF, fenced code, lists, blockquotes, trailing newlines and an oversized block', () => {
        const fence = '```ts\r\nconst x = 1;\r\n\r\nconst y = 2;\r\n```';
        const list = '- one\r\n- two\r\n  - nested\r\n\r\n- three';
        const quote = '> first\r\n>\r\n> second';
        const longBlock = `Oversized ${'长'.repeat(1200)}`;
        const body = `${['PARA_ONE', fence, list, quote, longBlock, 'PARA_TWO'].join('\r\n\r\n')}\r\n`;
        const chunks = splitPasteChunks(body, 500);
        expect(chunks.join('')).toBe(body);
        expect(chunks.some((chunk) => chunk.includes(fence))).toBe(true);
        expect(chunks.some((chunk) => chunk.includes(list))).toBe(true);
        expect(chunks.some((chunk) => chunk.includes(quote))).toBe(true);
        const oversized = chunks.find((chunk) => chunk.includes('Oversized'));
        expect(oversized).toBeDefined();
        expect(oversized?.length).toBeGreaterThan(500);
        expect(oversized).toContain('长'.repeat(1200));
        expect(chunks[chunks.length - 1]?.endsWith('\r\n')).toBe(true);
    });

    it('keeps a segment with reference definitions intact so a cross-block reference cannot detach', () => {
        const body = `[ref]: https://example.com\n\n${'x'.repeat(300)}\n\nSee [ref].`;
        expect(splitPasteChunks(body, 100)).toEqual([body]);
    });

    it('renders individual chunks to the same visible block sequence as the whole body', () => {
        const body = [
            'First paragraph.',
            '',
            '```ts',
            'const x = 1;',
            '```',
            '',
            '- item one',
            '- item two',
            '',
            '> quoted line',
            '',
            'Last paragraph.',
        ].join('\n');
        const chunks = splitPasteChunks(body, 40);
        expect(chunks.length).toBeGreaterThan(1);
        expect(chunks.join('')).toBe(body);
        expect(chunks.flatMap((chunk) => renderBlocks(markdownToHtml(chunk)))).toEqual(
            renderBlocks(markdownToHtml(body)),
        );
    });

    it('reports the first mismatching block for repeated, short CJK, reordered and truncated text', () => {
        expect(firstComposerBlockMismatch(['First  block', '', '短'], ['First block', '短'])).toBeUndefined();

        const omitted = firstComposerBlockMismatch(['Duplicate line.', 'Duplicate line.'], ['Duplicate line.']);
        expect(omitted?.block).toBe(2);
        expect(omitted?.expected).toContain('Duplicate line.');

        const shortCjk = firstComposerBlockMismatch(['前文', '短', '后文'], ['前文', '后文']);
        expect(shortCjk?.block).toBe(2);
        expect(shortCjk?.expected).toBe('短');

        const reversed = firstComposerBlockMismatch(
            ['First paragraph.', 'Second paragraph.'],
            ['Second paragraph.', 'First paragraph.'],
        );
        expect(reversed?.block).toBe(1);

        const truncated = firstComposerBlockMismatch(['Alpha beta', 'Gamma delta'], ['Alpha beta', 'Gamma']);
        expect(truncated?.block).toBe(2);
        expect(truncated?.expected).toContain('Gamma delta');

        const extra = firstComposerBlockMismatch(['Alpha'], ['Alpha', 'Extra']);
        expect(extra?.block).toBe(2);
        expect(extra?.actual).toContain('Extra');

        // Draft.js auto-links bare domains in Chinese prose (2026-12-23 LeaderboardCoup run) and
        // splits the URL out of the surrounding paragraph with boundary spaces; that rendering
        // must not fail the composer readback guard.
        expect(
            firstComposerBlockMismatch(
                ['攻击命名为 LeaderboardCoup。它针对的是：skills.sh 目录（JFrog）。'],
                ['攻击命名为 LeaderboardCoup。它针对的是：', 'skills.sh', '目录（JFrog）。'],
            ),
        ).toBeUndefined();
    });

    it('fails when the editor is absent even with empty expected prose', async () => {
        const page = {
            evaluate: async () => JSON.stringify({ missingEditor: true, expectedGroups: [[]], actualBlocks: [] }),
        } as unknown as Page;
        await expect(
            assertComposerComplete(page, '[data-testid="composer"]', createArticlePasteLog(), 20),
        ).rejects.toThrow(/editor '\[data-testid="composer"\]' is not attached/);
    });
});
