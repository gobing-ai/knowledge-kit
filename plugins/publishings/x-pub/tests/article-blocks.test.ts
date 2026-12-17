import { describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Content } from '@gobing-ai/kk-core';
import type { Page } from 'playwright';
import {
    humanRest,
    insertArticleMedia,
    insertArticleTable,
    moveComposerCursorToEnd,
    resolveArticleImagePath,
    splitArticleBodySegments,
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

describe('x-pub article truncation guardrail', () => {
    it('splits long markdown into line-safe paste chunks that preserve text', async () => {
        const mod = await import('../src/article-blocks');
        const body = Array.from({ length: 40 }, (_, i) => `Paragraph ${i} ${'x'.repeat(90)}`).join('\n\n');
        const chunks = mod.splitPasteChunks(body, 400);
        expect(chunks.length).toBeGreaterThan(1);
        expect(chunks.join('\n')).toBe(body);
    });

    it('reports the first paragraph missing from a truncated composer readback', async () => {
        const mod = await import('../src/article-blocks');
        const body =
            'First paragraph stays intact here.\n\nSecond paragraph is the one that got cut.\n\nThird paragraph follows.';
        expect(
            mod.firstMissingComposerText('First paragraph stays intact here. Second paragraph is the one', body),
        ).toBe('Second paragraph is the one that got cut.');
        expect(
            mod.firstMissingComposerText(
                'First paragraph stays intact here. Second paragraph is the one that got cut. Third paragraph follows.',
                body,
            ),
        ).toBeUndefined();
    });
});
