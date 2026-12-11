import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Content } from '@gobing-ai/kk-core';
import { resolveWeiboImagePath, splitWeiboArticleBody, truncateWeiboTitle } from '../src/article-blocks';

const tempDirs: string[] = [];

afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
    }
});

function makeContent(body: string, metadata?: Record<string, unknown>): Content {
    return {
        title: 'Test Title',
        format: 'markdown',
        body,
        metadata,
    };
}

describe('truncateWeiboTitle', () => {
    test('keeps titles within 32 characters untouched', () => {
        expect(truncateWeiboTitle('  短标题测试  ')).toBe('短标题测试');
        expect(truncateWeiboTitle('a'.repeat(32))).toBe('a'.repeat(32));
    });

    test('truncates titles exceeding 32 characters', () => {
        const longTitle = '避开路由器盲区：如何正确解读 OpenRouter《2026 年 AI 状态报告》';
        const result = truncateWeiboTitle(longTitle);
        expect([...result].length).toBeLessThanOrEqual(32);
        expect(result).toBe('避开路由器盲区：如何正确解读 OpenRouter《2026 年');
    });
});

describe('splitWeiboArticleBody', () => {
    test('keeps markdown tables intact and splits only on local images', () => {
        const md = [
            '# Heading',
            '',
            '| Col A | Col B |',
            '| --- | --- |',
            '| 1 | 2 |',
            '',
            '![chart](./4-illustrations/chart.png "title")',
            '',
            '![remote](https://example.com/pic.png)',
            '',
            'Closing paragraph.',
        ].join('\n');

        const segments = splitWeiboArticleBody(md);
        expect(segments).toEqual([
            {
                kind: 'markdown',
                markdown: ['# Heading', '', '| Col A | Col B |', '| --- | --- |', '| 1 | 2 |'].join('\n'),
            },
            {
                kind: 'image',
                alt: 'chart',
                src: './4-illustrations/chart.png',
            },
            {
                kind: 'markdown',
                markdown: ['![remote](https://example.com/pic.png)', '', 'Closing paragraph.'].join('\n'),
            },
        ]);
    });

    test('returns empty array for blank body', () => {
        expect(splitWeiboArticleBody('   \n\n  ')).toEqual([]);
    });
});

describe('resolveWeiboImagePath', () => {
    test('resolves relative image paths from coverPath parent directory', () => {
        const root = mkdtempSync(join(tmpdir(), 'weibo-img-'));
        tempDirs.push(root);
        const illuDir = join(root, '4-illustrations');
        mkdirSync(illuDir, { recursive: true });
        const cover = join(illuDir, 'cover.jpg');
        const chart = join(illuDir, 'chart.png');
        writeFileSync(cover, 'cover');
        writeFileSync(chart, 'chart');

        const resolved = resolveWeiboImagePath('./4-illustrations/chart.png', {
            content: makeContent('body'),
            coverPath: cover,
        });
        expect(resolved).toBe(chart);
    });

    test('resolves absolute paths and returns null for remote or missing paths', () => {
        const root = mkdtempSync(join(tmpdir(), 'weibo-img-abs-'));
        tempDirs.push(root);
        const file = join(root, 'a.png');
        writeFileSync(file, 'a');

        expect(resolveWeiboImagePath(file, { content: makeContent('body') })).toBe(file);
        expect(resolveWeiboImagePath('https://example.com/a.png', { content: makeContent('body') })).toBeNull();
        expect(resolveWeiboImagePath('./does-not-exist.png', { content: makeContent('body') })).toBeNull();
    });
});
