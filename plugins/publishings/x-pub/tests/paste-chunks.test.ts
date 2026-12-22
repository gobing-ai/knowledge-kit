import { describe, expect, it } from 'bun:test';
import type { Page } from 'playwright';
import { firstComposerBlockMismatch, pasteArticleMarkdown } from '../src/article-blocks';

interface FakeComposer {
    page: Page;
    /** Composer text a reader would see right now. */
    text: () => string;
    /** Focus/click actions on the composer, in order. */
    actions: string[];
}

function decodeEntities(value: string): string {
    return value
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&amp;/g, '&')
        .replace(/&nbsp;/g, ' ');
}

function visibleBlocks(html: string): string[] {
    const blocks: string[] = [];
    const blockRe = /<(pre|blockquote|h[1-6]|p|li)[^>]*>([\s\S]*?)<\/\1>/gi;
    let match: RegExpExecArray | null = blockRe.exec(html);
    while (match !== null) {
        const text = decodeEntities(match[2] ?? '')
            .replace(/<br\s*\/?>/gi, ' ')
            .replace(/<[^>]*>/g, '')
            .replace(/\u00a0/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        if (text !== '') blocks.push(text);
        match = blockRe.exec(html);
    }
    if (blocks.length === 0) {
        const text = decodeEntities(html)
            .replace(/<[^>]*>/g, ' ')
            .replace(/\u00a0/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        if (text !== '') blocks.push(text);
    }
    return blocks;
}

/**
 * Draft.js inserts a pasted fragment asynchronously: a paste lands `lagMs` after it was dispatched;
 * `dropAt` (0-based index among non-empty pastes) never lands at all; `landAs` rewrites what lands.
 */
function fakeComposer(opts: { lagMs: number; dropAt?: number; landAs?: (block: string) => string }): FakeComposer {
    const inFlight: { landAt: number; blocks: string[] }[] = [];
    const pastedHtmls: string[] = [];
    const landedBlocks = (): string[] =>
        inFlight.filter((paste) => paste.landAt <= Date.now()).flatMap((paste) => paste.blocks);
    let clipboardHtml = '';
    let clipboardPlain = '';
    let nonEmpty = 0;
    const actions: string[] = [];
    const page = {
        keyboard: {
            press: async (key: string) => {
                if (key.endsWith('+V') && clipboardHtml !== '') {
                    const html = clipboardHtml;
                    const plain = clipboardPlain;
                    clipboardHtml = '';
                    clipboardPlain = '';
                    pastedHtmls.push(html);
                    if (plain !== '' && nonEmpty++ !== opts.dropAt) {
                        const blocks = visibleBlocks(html).map((block) =>
                            opts.landAs === undefined ? block : opts.landAs(block),
                        );
                        inFlight.push({ landAt: Date.now() + opts.lagMs, blocks });
                    }
                }
            },
        },
        locator: () => {
            const loc = {
                first: () => loc,
                focus: async () => {
                    actions.push('focus');
                },
                click: async () => {
                    actions.push('click');
                },
            };
            return loc;
        },
        evaluate: async (script: string) => {
            if (script.includes('navigator.clipboard.write')) {
                const htmlMatch = /'text\/html': ("(?:\\.|[^"\\])*")/.exec(script);
                const plainMatch = /'text\/plain': ("(?:\\.|[^"\\])*")/.exec(script);
                clipboardHtml = htmlMatch?.[1] === undefined ? '' : (JSON.parse(htmlMatch[1]) as string);
                clipboardPlain = plainMatch?.[1] === undefined ? '' : (JSON.parse(plainMatch[1]) as string);
                return true;
            }
            if (script.includes('expectedGroups')) {
                const now = Date.now();
                return JSON.stringify({
                    missingEditor: false,
                    expectedGroups: pastedHtmls.map(visibleBlocks),
                    actualBlocks: inFlight.filter((paste) => paste.landAt <= now).flatMap((paste) => paste.blocks),
                });
            }
            if (script.includes('composerChars')) return '{}';
            return '{}';
        },
    } as unknown as Page;
    return { page, text: () => landedBlocks().join(' '), actions };
}

// One 3000-char paragraph per chunk (> splitPasteChunks' 2000-char budget).
const paragraphs = ['alpha', 'beta', 'gamma'].map((word) => word.repeat(600));
const markdown = paragraphs.join('\n\n');

// JEPA article (2026-12-16): intraword underscores are not Markdown emphasis, so they reach the
// composer literally — the first such paragraph was reported "missing" although it had landed.
const underscored = '预测器从 s_x 出发预测 s_y，可以带一个潜变量 z，用来吸收 x 里存在、但无法从 x 推出的因素：';

describe('pasteArticleMarkdown', () => {
    it('waits for each pasted chunk to land before dispatching the next one', async () => {
        const composer = fakeComposer({ lagMs: 40 });
        await pasteArticleMarkdown(composer.page, '[data-testid="composer"]', markdown, 2_000);
        const seen = composer.text();
        for (const paragraph of paragraphs) expect(seen).toContain(paragraph);
        // A click lands mid-content and can open a link popover that swallows the next paste.
        expect(composer.actions).not.toContain('click');
        expect(composer.actions.length).toBeGreaterThan(0);
    });

    it('accepts a chunk whose Markdown markup characters survive literally in the composer', async () => {
        const composer = fakeComposer({ lagMs: 0 });
        await pasteArticleMarkdown(composer.page, '[data-testid="composer"]', underscored, 2_000);
        expect(composer.text()).toBe(underscored);
        expect(firstComposerBlockMismatch([underscored], [underscored])).toBeUndefined();
    });

    it('fails loud naming the chunk when a paste never lands', async () => {
        const composer = fakeComposer({ lagMs: 0, dropAt: 1 });
        await expect(pasteArticleMarkdown(composer.page, '[data-testid="composer"]', markdown, 300)).rejects.toThrow(
            /paste chunk 2\/3 did not land/,
        );
    });

    it('fails loud showing the first mismatching block when the composer text diverges', async () => {
        const composer = fakeComposer({ lagMs: 0, landAs: (block) => block.replace('s_y', 'sZ') });
        await expect(pasteArticleMarkdown(composer.page, '[data-testid="composer"]', underscored, 300)).rejects.toThrow(
            /first mismatch at block 1 expected '.*s_y.*', composer has '.*sZ.*'/,
        );
    });
});
