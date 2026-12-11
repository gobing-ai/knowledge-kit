/**
 * `buildThreadsArticlePayload` limits (task 0528 AC3, R5).
 *
 * Every case here fails WITHOUT the derivation: the limits are what the Graph API enforces after the
 * hook is already live, so an over-long attachment or a sixth URL is a paid, partial publish.
 */
import { describe, expect, test } from 'bun:test';
import type { Content } from '@gobing-ai/kk-core';
import {
    buildThreadsArticlePayload,
    MAX_ATTACHMENT_CHARS,
    MAX_HOOK_CHARS,
    MAX_THREADS_LINKS,
} from '../src/article-blocks';

function article(body: string, extra: Partial<Content> = {}): Content {
    return { body, format: 'markdown', ...extra };
}

describe('buildThreadsArticlePayload — hook', () => {
    test('the hook is the title plus the first sentence paragraph, without the canonical URL', () => {
        const payload = buildThreadsArticlePayload(
            article('# Heading\n\nFirst sentence. Second sentence.\n\nLater paragraph.', {
                title: 'A title',
                metadata: { canonicalUrl: 'https://example.com/a' },
            }),
        );
        if ('error' in payload) throw new Error(payload.error);
        expect(payload.text).toBe('A title\n\nFirst sentence. Second sentence.');
        expect(payload.linkAttachmentUrl).toBe('https://example.com/a');
    });

    test('the hook never exceeds 500 code points, even when the first sentence alone does', () => {
        const title = 'T'.repeat(100);
        const longSentence = `${'word '.repeat(400)}end.`;
        const payload = buildThreadsArticlePayload(article(longSentence, { title }));
        if ('error' in payload) throw new Error(payload.error);
        expect([...payload.text].length).toBeLessThanOrEqual(MAX_HOOK_CHARS);
        expect(payload.text.startsWith(title)).toBe(true);
    });

    test('whole sentences are preferred over a hard cut', () => {
        const sentences = Array.from({ length: 40 }, (_, i) => `Sentence number ${i} is here.`).join(' ');
        const payload = buildThreadsArticlePayload(article(sentences));
        if ('error' in payload) throw new Error(payload.error);
        expect([...payload.text].length).toBeLessThanOrEqual(MAX_HOOK_CHARS);
        expect(payload.text.endsWith('.')).toBe(true);
    });

    test('an empty body refuses instead of shipping an empty attachment', () => {
        expect(buildThreadsArticlePayload(article('   ', { title: 'Title only' }))).toEqual({
            error: 'threads article requires non-empty Content.body: the Text Attachment would be empty',
        });
        expect(buildThreadsArticlePayload(article(''))).toHaveProperty('error');
    });
});

describe('buildThreadsArticlePayload — attachment', () => {
    test('images drop, tables become bullet lines, headings and emphasis lose their markers', () => {
        const body = [
            '# Heading',
            '',
            'A **bold** claim with `code` and a [link](https://example.com/x).',
            '',
            '![cover](https://cdn.example.com/c.png)',
            '',
            '| Name | Value |',
            '| --- | --- |',
            '| alpha | 1 |',
            '| beta | 2 |',
        ].join('\n');
        const payload = buildThreadsArticlePayload(article(body));
        if ('error' in payload) throw new Error(payload.error);
        expect(payload.attachment).toContain('Heading');
        expect(payload.attachment).toContain('A bold claim with code and a link (https://example.com/x).');
        expect(payload.attachment).not.toContain('cdn.example.com/c.png');
        expect(payload.attachment).toContain('- Name: alpha; Value: 1');
        expect(payload.attachment).toContain('- Name: beta; Value: 2');
    });

    test('code fences keep the code and lose the fences', () => {
        const payload = buildThreadsArticlePayload(article('Intro\n\n```\nconst a = 1;\n```\n\nOutro'));
        if ('error' in payload) throw new Error(payload.error);
        expect(payload.attachment).toContain('const a = 1;');
        expect(payload.attachment).not.toContain('```');
    });

    test(`over ${MAX_THREADS_LINKS} unique URLs keeps the canonical plus the first in order and drops the rest`, () => {
        const body = [
            'One [a](https://a.example/1) two [b](https://b.example/2) three [c](https://c.example/3)',
            'four [d](https://d.example/4) five [e](https://e.example/5) six [f](https://f.example/6)',
            'bare https://g.example/7 end.',
        ].join('\n\n');
        const payload = buildThreadsArticlePayload(
            article(body, { metadata: { canonicalUrl: 'https://canonical.example/post' } }),
        );
        if ('error' in payload) throw new Error(payload.error);
        // canonical + a..d fit the 5-URL budget; e, f and the bare g are over it.
        expect(payload.droppedLinks).toBe(3);
        expect(payload.linkAttachmentUrl).toBe('https://canonical.example/post');
        expect(payload.attachment).toContain('a (https://a.example/1)');
        expect(payload.attachment).toContain('d (https://d.example/4)');
        expect(payload.attachment).toContain('five e');
        expect(payload.attachment).not.toContain('https://e.example/5');
        expect(payload.attachment).not.toContain('https://g.example/7');
    });

    test('a 10,000+ character attachment truncates at a paragraph boundary and appends the canonical link', () => {
        const paragraph = 'x'.repeat(600);
        const body = Array.from({ length: 30 }, () => paragraph).join('\n\n');
        const payload = buildThreadsArticlePayload(
            article(body, { metadata: { canonicalUrl: 'https://example.com/long' } }),
        );
        if ('error' in payload) throw new Error(payload.error);
        expect([...payload.attachment].length).toBeLessThanOrEqual(MAX_ATTACHMENT_CHARS);
        expect(payload.attachment.endsWith('Read full article: https://example.com/long')).toBe(true);
        // The cut landed on a paragraph boundary, not mid-paragraph.
        const head = payload.attachment.slice(0, payload.attachment.indexOf('\n\nRead full article:'));
        expect(head.split('\n\n').every((part) => part === paragraph)).toBe(true);
        expect(payload.truncatedFrom).toBeGreaterThan(MAX_ATTACHMENT_CHARS);
    });

    test('an attachment inside the limit is untouched and carries no truncation marker', () => {
        const payload = buildThreadsArticlePayload(article('Short body.'));
        if ('error' in payload) throw new Error(payload.error);
        expect(payload).toEqual({ text: 'Short body.', attachment: 'Short body.', droppedLinks: 0 });
    });
});
