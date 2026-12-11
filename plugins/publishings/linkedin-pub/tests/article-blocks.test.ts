/**
 * Article body segmentation, path resolution and composition (task 0528 AC2, R2).
 *
 * These cases fail without the segmenter: a whole-Markdown paste flattens tables and drops local
 * images, and an unresolved image path would only surface as a half-composed article on the live
 * editor.
 */
import { describe, expect, test } from 'bun:test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Content } from '@gobing-ai/kk-core';
import type { Page } from 'playwright';
import {
    composeLinkedinBody,
    type LinkedinBodySegment,
    resolveLinkedinImagePath,
    splitLinkedinBodySegments,
} from '../src/article-blocks';

const TABLE = '| Name | Value |\n| --- | --- |\n| alpha | 1 |';

describe('splitLinkedinBodySegments', () => {
    test('plain markdown is one segment with no image or table segments', () => {
        const segments = splitLinkedinBodySegments('Just a paragraph.\n\nAnd another.');
        expect(segments).toEqual([{ kind: 'markdown', markdown: 'Just a paragraph.\n\nAnd another.' }]);
    });

    test('an image line becomes an image segment between the text segments', () => {
        const segments = splitLinkedinBodySegments(`Intro.\n\n![a chart](chart.png)\n\nOutro.`);
        expect(segments.map((segment) => segment.kind)).toEqual(['markdown', 'image', 'markdown']);
        expect(segments[1]).toMatchObject({ kind: 'image', alt: 'a chart', src: 'chart.png' });
    });

    test('a table becomes its own segment, and adjacent tables stay separate', () => {
        const segments = splitLinkedinBodySegments(`${TABLE}\n\n${TABLE}`);
        expect(segments).toHaveLength(2);
        expect(segments.every((segment) => segment.kind === 'table')).toBe(true);
    });

    test('pipes inside a fenced code block are not a table', () => {
        const segments = splitLinkedinBodySegments('```\na | b\n--- | ---\n1 | 2\n```');
        expect(segments).toHaveLength(1);
        expect(segments[0]?.kind).toBe('markdown');
    });

    test('a markdown segment over the paste budget is chunked on paragraph boundaries', () => {
        const paragraph = 'x'.repeat(1_500);
        const segments = splitLinkedinBodySegments([paragraph, paragraph, paragraph].join('\n\n'));
        expect(segments.length).toBeGreaterThan(1);
        for (const segment of segments) {
            expect(segment.kind).toBe('markdown');
            if (segment.kind === 'markdown') expect(segment.markdown.length).toBeLessThanOrEqual(2_500);
        }
    });
});

describe('resolveLinkedinImagePath', () => {
    let dir = '';
    const content = (source?: string): Content => ({
        body: 'x',
        format: 'markdown',
        ...(source === undefined ? {} : { metadata: { source } }),
    });

    test('a remote URL is never treated as a local upload', async () => {
        expect(await resolveLinkedinImagePath('https://cdn.example.com/a.png', content())).toBeNull();
    });

    test('a relative path resolves against the Content source directory', async () => {
        dir = mkdtempSync(join(tmpdir(), 'kk-linkedin-blocks-'));
        const imagePath = join(dir, 'inline.png');
        writeFileSync(imagePath, 'png');
        try {
            expect(await resolveLinkedinImagePath('inline.png', content(join(dir, 'content.json')))).toBe(imagePath);
        } finally {
            void rm(dir, { recursive: true, force: true });
        }
    });

    test('an absolute path must exist, and a missing one resolves to null', async () => {
        dir = mkdtempSync(join(tmpdir(), 'kk-linkedin-blocks-'));
        const imagePath = join(dir, 'present.png');
        writeFileSync(imagePath, 'png');
        try {
            expect(await resolveLinkedinImagePath(imagePath, content())).toBe(imagePath);
            expect(await resolveLinkedinImagePath(join(dir, 'absent.png'), content())).toBeNull();
        } finally {
            void rm(dir, { recursive: true, force: true });
        }
    });

    test('an empty reference resolves to null', async () => {
        expect(await resolveLinkedinImagePath('   ', content())).toBeNull();
    });

    test('a relative path resolves against coverImage parent directory when metadata.source is absent', async () => {
        dir = mkdtempSync(join(tmpdir(), 'kk-linkedin-cover-base-'));
        const illuDir = join(dir, '4-illustrations');
        const coverPath = join(illuDir, 'cover.jpg');
        const chartPath = join(illuDir, 'chart.png');
        const { mkdirSync } = await import('node:fs');
        mkdirSync(illuDir, { recursive: true });
        writeFileSync(coverPath, 'jpg');
        writeFileSync(chartPath, 'png');
        try {
            const c = { title: 't', body: 'b', format: 'markdown', metadata: { coverImage: coverPath } };
            expect(await resolveLinkedinImagePath('./4-illustrations/chart.png', c)).toBe(chartPath);
        } finally {
            void rm(dir, { recursive: true, force: true });
        }
    });
});

interface ComposeSink {
    uploads: string[];
    tables: string[];
    presses: number;
    /** Keys and uploads in the order the composer issued them. */
    order?: string[];
}

/** A page double over the primitives `composeLinkedinBody` drives (paste, caret, table render). */
function composePage(sink: ComposeSink): Page {
    const editor = {
        count: async () => 1,
        isVisible: async () => true,
        click: async () => {},
        evaluate: async () => 'ok',
    };
    const renderPage = {
        setViewportSize: async () => {},
        setContent: async (html: string) => {
            sink.tables.push(html);
        },
        locator: () => ({
            first: () => ({
                screenshot: async ({ path }: { path: string }) => {
                    writeFileSync(path, 'png');
                },
            }),
        }),
        close: async () => {},
    };
    return {
        locator: () => ({ first: () => editor, count: async () => 1 }),
        evaluate: async () => 'ok',
        keyboard: {
            press: async (key: string) => {
                sink.presses += 1;
                sink.order?.push(`press:${key}`);
            },
        },
        context: () => ({ newPage: async () => renderPage }),
    } as unknown as Page;
}

describe('composeLinkedinBody', () => {
    let dir = '';
    const upload = (sink: ComposeSink) => async (_page: Page, imagePath: string) => {
        sink.uploads.push(imagePath);
        sink.order?.push('upload');
    };

    test('markdown is pasted in order and images/tables are uploaded at their position', async () => {
        dir = mkdtempSync(join(tmpdir(), 'kk-linkedin-compose-'));
        const imagePath = join(dir, 'inline.png');
        writeFileSync(imagePath, 'png');
        const sink: ComposeSink = { uploads: [], tables: [], presses: 0 };
        const segments: LinkedinBodySegment[] = [
            { kind: 'markdown', markdown: 'Intro.' },
            { kind: 'image', alt: 'chart', src: 'inline.png' },
            { kind: 'markdown', markdown: 'Middle.' },
            { kind: 'table', markdown: TABLE },
        ];
        try {
            const counts = await composeLinkedinBody(composePage(sink), segments, {
                editorSelector: 'div.ProseMirror',
                timeoutMs: 100,
                content: { body: 'Intro.', format: 'markdown', metadata: { source: join(dir, 'content.json') } },
                tmpDir: dir,
                uploadMedia: upload(sink),
            });
            expect(counts).toEqual({ images: 1, tables: 1 });
            // The local image lands first, then the rendered table PNG.
            expect(sink.uploads[0]).toBe(imagePath);
            expect(sink.uploads[1]).toBe(join(dir, 'linkedin-table-1.png'));
            expect(sink.tables[0]).toContain('<td>alpha</td>');
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    });

    test('media after text opens a fresh paragraph first, since the editor replaces the caret block', async () => {
        // Live 2026-12-10: the media modal's Next swapped the caret's whole paragraph for the upload,
        // erasing the text just pasted; on an empty paragraph it inserts without loss.
        dir = mkdtempSync(join(tmpdir(), 'kk-linkedin-compose-'));
        const sink: ComposeSink = { uploads: [], tables: [], presses: 0, order: [] };
        try {
            await composeLinkedinBody(
                composePage(sink),
                [
                    { kind: 'table', markdown: TABLE },
                    { kind: 'markdown', markdown: 'Between.' },
                    { kind: 'table', markdown: TABLE },
                    { kind: 'table', markdown: TABLE },
                ],
                {
                    editorSelector: 'div.ProseMirror',
                    timeoutMs: 100,
                    content: { body: 'x', format: 'markdown' },
                    tmpDir: dir,
                    uploadMedia: upload(sink),
                },
            );
            // Leading media and media after media sit on an empty paragraph already: no extra Enter.
            expect(sink.order).toEqual(['upload', 'press:Enter', 'upload', 'upload']);
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    });

    test('an unresolvable inline image fails the composition by name', async () => {
        dir = mkdtempSync(join(tmpdir(), 'kk-linkedin-compose-'));
        const sink: ComposeSink = { uploads: [], tables: [], presses: 0 };
        try {
            await expect(
                composeLinkedinBody(composePage(sink), [{ kind: 'image', alt: '', src: 'missing.png' }], {
                    editorSelector: 'div.ProseMirror',
                    timeoutMs: 100,
                    content: { body: 'x', format: 'markdown' },
                    tmpDir: dir,
                    uploadMedia: upload(sink),
                }),
            ).rejects.toThrow("could not resolve local inline image 'missing.png'");
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    });
});
