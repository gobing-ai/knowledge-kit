import { describe, expect, it } from 'bun:test';
import type { Page } from 'playwright';
import { firstMissingComposerText, pasteArticleMarkdown } from '../src/article-blocks';

interface FakeComposer {
    page: Page;
    /** Composer text a reader would see right now. */
    text: () => string;
    /** Focus/click actions on the composer, in order. */
    actions: string[];
}

/**
 * Draft.js inserts a pasted fragment asynchronously: a paste lands `lagMs` after it was dispatched;
 * `dropAt` (0-based index among non-empty pastes) never lands at all; `landAs` rewrites what lands.
 */
function fakeComposer(opts: { lagMs: number; dropAt?: number; landAs?: (plain: string) => string }): FakeComposer {
    const inFlight: { landAt: number; plain: string }[] = [];
    const landed = (): string =>
        inFlight
            .filter((paste) => paste.landAt <= Date.now())
            .map((paste) => paste.plain)
            .join('');
    let clipboard = '';
    let nonEmpty = 0;
    const actions: string[] = [];
    const page = {
        keyboard: {
            press: async (key: string) => {
                if (key.endsWith('+V') && clipboard !== '') {
                    // Blank-line boundaries yield empty chunks; an empty paste inserts nothing.
                    const plain = clipboard;
                    clipboard = '';
                    if (plain !== '' && nonEmpty++ !== opts.dropAt) {
                        inFlight.push({ landAt: Date.now() + opts.lagMs, plain: (opts.landAs ?? ((p) => p))(plain) });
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
                const start = script.indexOf("'text/plain': ") + "'text/plain': ".length;
                clipboard = JSON.parse(script.slice(start, script.indexOf(' })', start)));
                return true;
            }
            if (script.includes('composerChars')) return '{}';
            if (script.includes('innerText')) return landed();
            return '{}';
        },
    } as unknown as Page;
    return { page, text: landed, actions };
}

// One 2100-char paragraph per chunk (> splitPasteChunks' 2000-char budget).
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
        expect(firstMissingComposerText(underscored, underscored)).toBeUndefined();
    });

    it('fails loud naming the chunk when a paste never lands', async () => {
        const composer = fakeComposer({ lagMs: 0, dropAt: 1 });
        await expect(pasteArticleMarkdown(composer.page, '[data-testid="composer"]', markdown, 300)).rejects.toThrow(
            /paste chunk .* did not land/,
        );
    });

    it('fails loud showing where the composer text diverges from the chunk', async () => {
        const composer = fakeComposer({ lagMs: 0, landAs: (plain) => plain.replace('s_y', 'sZ') });
        await expect(pasteArticleMarkdown(composer.page, '[data-testid="composer"]', underscored, 300)).rejects.toThrow(
            /expected 'y，可以带一个潜变量.*after '预测器从sx出发预测s', composer has 'Z，可以带一个潜变量/,
        );
    });
});
