import { existsSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import type { Content } from '@gobing-ai/kk-core';

export type WeiboArticleSegment = { kind: 'markdown'; markdown: string } | { kind: 'image'; alt: string; src: string };

const IMAGE_LINE_RE = /^\s*!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)\s*$/;
const WEIBO_TITLE_MAX_CHARS = 32;

/**
 * Truncates a Weibo article title to the v5 editor's 32-character cap so readback
 * compares against the exact string the input accepts.
 */
export function truncateWeiboTitle(title: string, maxChars = WEIBO_TITLE_MAX_CHARS): string {
    const trimmed = title.trim();
    const chars = [...trimmed];
    if (chars.length <= maxChars) return trimmed;
    return chars.slice(0, maxChars).join('').trimEnd();
}

/**
 * Splits a Markdown body into pasteable markdown blocks (preserving native tables and
 * remote URLs) and local image tokens that must be uploaded via Weibo's `插入图片` modal.
 */
export function splitWeiboArticleBody(markdown: string): WeiboArticleSegment[] {
    const lines = markdown.split(/\r?\n/);
    const segments: WeiboArticleSegment[] = [];
    let buffer: string[] = [];

    const flush = (): void => {
        const text = buffer.join('\n').trim();
        buffer = [];
        if (text.length > 0) {
            segments.push({ kind: 'markdown', markdown: text });
        }
    };

    for (const line of lines) {
        const match = line.match(IMAGE_LINE_RE);
        if (match && !/^https?:\/\//i.test(match[2] ?? '')) {
            flush();
            segments.push({
                kind: 'image',
                alt: (match[1] ?? '').trim(),
                src: (match[2] ?? '').trim(),
            });
            continue;
        }
        buffer.push(line);
    }
    flush();

    return segments;
}

/** Resolves a local inline image reference against metadata, cover, payload, and cwd bases. */
export function resolveWeiboImagePath(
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
