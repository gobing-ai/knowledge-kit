import { describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Content } from '@gobing-ai/kk-core';
import type { Page } from 'playwright';
import {
    composeMediumBody,
    pasteHtmlAtCurrentSelection,
    renderMediumTableToPng,
    resolveMediumImagePath,
    splitMediumBodySegments,
    uploadMediumImage,
    waitForMediumSaved,
} from '../src/article-blocks';

function makeFakeMediumPage(): Page {
    let imgCount = 0;
    const fakeRenderPage = {
        setViewportSize: async () => {},
        setContent: async () => {},
        locator: () => ({
            first: () => ({
                screenshot: async ({ path }: { path: string }) => {
                    writeFileSync(path, 'png');
                },
            }),
        }),
        close: async () => {},
    };

    const page = {
        context: () => ({
            newPage: async () => fakeRenderPage,
        }),
        keyboard: { press: async () => {} },
        waitForTimeout: async () => {},
        waitForEvent: async () => ({
            setFiles: async () => {
                imgCount += 1;
            },
        }),
        evaluate: async (expr: string) => {
            if (expr.includes('saving')) return 'saved';
            if (expr.includes('cdn-images-')) return true;
            return true;
        },
        locator: (selector: string) => {
            const loc = {
                first: () => loc,
                isVisible: async () => false,
                count: async () => {
                    if (selector.includes('graf--figure')) return imgCount;
                    return 1;
                },
                click: async () => {},
            };
            return loc;
        },
    };
    return page as unknown as Page;
}

describe('splitMediumBodySegments', () => {
    it('splits markdown, images, and tables in order and chunks long markdown sections', () => {
        const longPara = 'Word '.repeat(600).trim();
        const md = [
            '# Title',
            '',
            '```md',
            '| not | a table |',
            '| --- | --- |',
            '```',
            '',
            longPara,
            '',
            'Second paragraph.',
            '',
            '| Col A | Col B |',
            '| --- | --- |',
            '| 1 | 2 |',
            '',
            '![Chart](./4-illustrations/chart.png)',
            '',
            'Ending.',
        ].join('\n');

        const segs = splitMediumBodySegments(md);
        expect(segs.map((s) => s.kind)).toEqual(['markdown', 'markdown', 'markdown', 'table', 'image', 'markdown']);
        expect(segs[3]).toEqual({ kind: 'table', markdown: '| Col A | Col B |\n| --- | --- |\n| 1 | 2 |' });
        expect(segs[4]).toEqual({ kind: 'image', alt: 'Chart', src: './4-illustrations/chart.png' });
    });
});

describe('resolveMediumImagePath', () => {
    it('resolves relative image paths from coverPath parent workDir', () => {
        const dir = mkdtempSync(join(tmpdir(), 'medium-img-'));
        try {
            const illus = join(dir, '4-illustrations');
            mkdirSync(illus, { recursive: true });
            const cover = join(illus, 'cover.jpg');
            const chart = join(illus, 'chart.png');
            writeFileSync(cover, 'jpg');
            writeFileSync(chart, 'png');
            const content: Content = { title: 'T', body: 'B', format: 'article' };
            expect(resolveMediumImagePath('./4-illustrations/chart.png', { content, coverPath: cover })).toBe(chart);
            expect(resolveMediumImagePath('https://example.com/a.png', { content, coverPath: cover })).toBeNull();
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
});

describe('composeMediumBody helpers', () => {
    it('pastes markdown chunks, renders table PNGs, and uploads images', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'medium-compose-'));
        try {
            const illus = join(dir, '4-illustrations');
            mkdirSync(illus, { recursive: true });
            const cover = join(illus, 'cover.jpg');
            const chart = join(illus, 'chart.png');
            writeFileSync(cover, 'jpg');
            writeFileSync(chart, 'png');

            const page = makeFakeMediumPage();
            await pasteHtmlAtCurrentSelection(page, '<p>Hello</p>');
            await renderMediumTableToPng(page, '| A | B |\n| - | - |\n| 1 | 2 |', join(dir, 't.png'));
            await uploadMediumImage(page, chart, 1000);
            await waitForMediumSaved(page, 1000);

            const content: Content = {
                title: 'T',
                format: 'article',
                body: [
                    'Intro.',
                    '',
                    '| A | B |',
                    '| --- | --- |',
                    '| 1 | 2 |',
                    '',
                    '![C](./4-illustrations/chart.png)',
                ].join('\n'),
            };
            await composeMediumBody(page, 'p[data-testid="editorParagraphText"]', content, {
                timeoutMs: 1000,
                coverPath: cover,
                tmpDir: dir,
            });
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
});
