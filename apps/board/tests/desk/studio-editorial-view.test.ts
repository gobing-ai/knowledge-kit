/** Editorial & Visual Studio view models (task 0558): outline, preview blocks, judges, locales, image job, stepper. */
import { describe, expect, it } from 'bun:test';
import {
    buildImageJobRequest,
    computeLifecycleStep,
    detectLocaleVariants,
    type EditorialProductionRow,
    extractMarkdownOutline,
    imageGalleryOf,
    mergeCoverEdits,
    parseDeskCover,
    parseInlineMarkdown,
    parseMarkdownBlocks,
    parseQualityVerdicts,
} from '../../src/desk/studio-editorial-view';

function prod(
    kind: string,
    status = 'done',
    outputJson: string | null = null,
    createdAt?: number,
): EditorialProductionRow {
    return { kind, status, outputJson, ...(createdAt === undefined ? {} : { createdAt }) };
}

describe('extractMarkdownOutline (0558 R2)', () => {
    it('returns nothing for a body without ## / ### headings', () => {
        expect(extractMarkdownOutline('')).toEqual([]);
        expect(extractMarkdownOutline('# Title\n\nJust prose.')).toEqual([]);
        expect(extractMarkdownOutline('#### Deep heading\n\nbody')).toEqual([]);
    });

    it('lists H2 and H3 headings with 1-based line numbers and no figure anchor', () => {
        const body = '# Title\n\nintro\n\n## One\n\nprose\n\n### Sub\n\nmore';
        expect(extractMarkdownOutline(body)).toEqual([
            { level: 2, text: 'One', line: 5, figureAnchor: null },
            { level: 3, text: 'Sub', line: 9, figureAnchor: null },
        ]);
    });

    it('ignores headings inside ``` and ~~~ fenced code blocks', () => {
        const body = '## Real\n\n```md\n### Example\n```\n\n~~~\n## Also example\n~~~\n\n### After';
        expect(extractMarkdownOutline(body)).toEqual([
            { level: 2, text: 'Real', line: 1, figureAnchor: null },
            { level: 3, text: 'After', line: 11, figureAnchor: null },
        ]);
    });

    it('marks a section with an image line as a figure anchored on its heading text', () => {
        const body = '## Benchmarks\n\nprose\n\n![Fig 1](./figures/fig-01.png)\n\n## Empty\n\nno image';
        expect(extractMarkdownOutline(body)).toEqual([
            { level: 2, text: 'Benchmarks', line: 1, figureAnchor: 'Benchmarks' },
            { level: 2, text: 'Empty', line: 7, figureAnchor: null },
        ]);
    });

    it('prefers an explicit kk-figure comment anchor over the heading text, either order', () => {
        const body = [
            '## First',
            '<!-- kk-figure:anchor-one -->',
            '![cap](figure-1.png)',
            '',
            '## Second',
            '![cap](figure-2.png)',
            '<!-- kk-figure:anchor-two -->',
        ].join('\n');
        expect(extractMarkdownOutline(body)).toEqual([
            { level: 2, text: 'First', line: 1, figureAnchor: 'anchor-one' },
            { level: 2, text: 'Second', line: 5, figureAnchor: 'anchor-two' },
        ]);
    });

    it('ignores figure markers that appear before any heading', () => {
        const body = '<!-- kk-figure:stray -->\n![cap](a.png)\n\n## Heading';
        expect(extractMarkdownOutline(body)).toEqual([{ level: 2, text: 'Heading', line: 4, figureAnchor: null }]);
    });
});

describe('parseMarkdownBlocks (0558 R1)', () => {
    it('returns no blocks for a blank body', () => {
        expect(parseMarkdownBlocks('')).toEqual([]);
        expect(parseMarkdownBlocks('\n\n   \n')).toEqual([]);
    });

    it('parses headings and joins a paragraph across lines', () => {
        expect(parseMarkdownBlocks('# Title\n\nline one\nline two\n## Next')).toEqual([
            { kind: 'heading', level: 1, text: 'Title', line: 1 },
            { kind: 'paragraph', text: 'line one line two', line: 3 },
            { kind: 'heading', level: 2, text: 'Next', line: 5 },
        ]);
    });

    it('parses unordered, ordered and nested lists', () => {
        expect(parseMarkdownBlocks('- a\n  - nested\n- b\n\n1. first\n2. second')).toEqual([
            { kind: 'list', ordered: false, items: ['a', 'nested', 'b'], line: 1 },
            { kind: 'list', ordered: true, items: ['first', 'second'], line: 5 },
        ]);
    });

    it('folds an indented continuation into the previous list item and splits on orderedness change', () => {
        expect(parseMarkdownBlocks('- one\n  continued here\n1. switch\n2. two')).toEqual([
            { kind: 'list', ordered: false, items: ['one continued here'], line: 1 },
            { kind: 'list', ordered: true, items: ['switch', 'two'], line: 3 },
        ]);
        // An unindented non-marker line closes the list without needing a blank line.
        expect(parseMarkdownBlocks('- one\nplain paragraph')).toEqual([
            { kind: 'list', ordered: false, items: ['one'], line: 1 },
            { kind: 'paragraph', text: 'plain paragraph', line: 2 },
        ]);
    });

    it('parses blockquotes and keeps a bare > line as a blank line', () => {
        expect(parseMarkdownBlocks('> quote one\n> quote two\n>\n> quote three\n\nafter')).toEqual([
            { kind: 'blockquote', text: 'quote one\nquote two\n\nquote three', line: 1 },
            { kind: 'paragraph', text: 'after', line: 6 },
        ]);
    });

    it('parses fenced code with its language and runs an unclosed fence to the end', () => {
        expect(parseMarkdownBlocks('```ts\nconst a = 1;\n```\n\nafter')).toEqual([
            { kind: 'code', lang: 'ts', text: 'const a = 1;', line: 1 },
            { kind: 'paragraph', text: 'after', line: 5 },
        ]);
        expect(parseMarkdownBlocks('text\n\n```\n## not a heading\nline two')).toEqual([
            { kind: 'paragraph', text: 'text', line: 1 },
            { kind: 'code', lang: '', text: '## not a heading\nline two', line: 3 },
        ]);
        expect(parseMarkdownBlocks('~~~\ncode\n~~~')).toEqual([{ kind: 'code', lang: '', text: 'code', line: 1 }]);
    });

    it('parses a figure anchor comment and an image line as figure blocks', () => {
        expect(parseMarkdownBlocks('<!-- kk-figure:anchor-one -->\n![alt text](figure-1.png)')).toEqual([
            { kind: 'figure', anchor: 'anchor-one', alt: null, src: null, line: 1 },
            { kind: 'figure', anchor: null, alt: 'alt text', src: 'figure-1.png', line: 2 },
        ]);
    });

    it('parses horizontal rules between paragraphs', () => {
        expect(parseMarkdownBlocks('above\n---\nmiddle\n***\n___\nbelow')).toEqual([
            { kind: 'paragraph', text: 'above', line: 1 },
            { kind: 'hr', line: 2 },
            { kind: 'paragraph', text: 'middle', line: 3 },
            { kind: 'hr', line: 4 },
            { kind: 'hr', line: 5 },
            { kind: 'paragraph', text: 'below', line: 6 },
        ]);
    });

    it('keeps HTML-looking text as plain paragraph text', () => {
        expect(parseMarkdownBlocks('<script>alert(1)</script>\n<img src=x onerror=alert(2)>')).toEqual([
            { kind: 'paragraph', text: '<script>alert(1)</script> <img src=x onerror=alert(2)>', line: 1 },
        ]);
    });
});

describe('parseQualityVerdicts (0558 R3)', () => {
    it('answers three UNKNOWN cards when no quality production exists', () => {
        const cards = parseQualityVerdicts([]);
        expect(cards.map((card) => [card.judge, card.skill, card.verdict, card.passed])).toEqual([
            ['taste-unslop', 'kk:taste-unslop', 'UNKNOWN', false],
            ['content-judge', 'kk:content-judge', 'UNKNOWN', false],
            ['content-safety', 'kk:content-safety', 'UNKNOWN', false],
        ]);
        expect(cards.every((card) => card.findings.length === 0 && card.runAt === undefined)).toBe(true);
    });

    it('projects all three judges from the latest quality production', () => {
        const older = prod(
            'quality',
            'done',
            JSON.stringify({ verdicts: [{ skill: 'taste-unslop', verdict: 'FAIL', findings: ['stale'] }] }),
            100,
        );
        const latest = prod(
            'quality',
            'done',
            JSON.stringify({
                status: 'pass',
                verdicts: [
                    { skill: 'taste-unslop', verdict: 'PASS', findings: [] },
                    { skill: 'kk:content-judge', verdict: 'NEEDS_REVISION', findings: ['cut hedging', 42] },
                    { skill: 'content-safety', verdict: 'PASS', findings: ['no flags'] },
                ],
            }),
            200,
        );
        const cards = parseQualityVerdicts([prod('draft', 'done', '{}', 300), latest, older]);
        expect(cards).toEqual([
            {
                judge: 'taste-unslop',
                skill: 'kk:taste-unslop',
                verdict: 'PASS',
                passed: true,
                findings: [],
                runAt: 200,
            },
            {
                judge: 'content-judge',
                skill: 'kk:content-judge',
                verdict: 'NEEDS_REVISION',
                passed: false,
                findings: ['cut hedging'],
                runAt: 200,
            },
            {
                judge: 'content-safety',
                skill: 'kk:content-safety',
                verdict: 'PASS',
                passed: true,
                findings: ['no flags'],
                runAt: 200,
            },
        ]);
    });

    it('reads a missing judge, an unknown skill or a bogus verdict as UNKNOWN and never passes it', () => {
        const row = prod(
            'quality',
            'done',
            JSON.stringify({
                verdicts: [
                    { skill: 'content-judge', verdict: 'MAYBE', findings: [] },
                    { skill: 'other-judge', verdict: 'PASS', findings: ['ignored'] },
                    null,
                    'text',
                    { skill: 'content-safety', verdict: 'FAIL', findings: 'not-an-array' },
                ],
            }),
        );
        const cards = parseQualityVerdicts([row]);
        expect(cards.map((card) => [card.judge, card.verdict, card.passed, card.findings])).toEqual([
            ['taste-unslop', 'UNKNOWN', false, []],
            ['content-judge', 'UNKNOWN', false, []],
            ['content-safety', 'FAIL', false, []],
        ]);
    });

    it('tolerates null, malformed and verdict-less outputJson without throwing', () => {
        for (const output of [null, '{not json', 'null', '[]', '{"verdicts":{}}', '{"verdicts":[]}']) {
            const cards = parseQualityVerdicts([prod('quality', 'done', output, 7)]);
            expect(cards.map((card) => card.verdict)).toEqual(['UNKNOWN', 'UNKNOWN', 'UNKNOWN']);
            expect(cards[0]?.runAt).toBe(7);
        }
    });
});

describe('detectLocaleVariants (0558 R1)', () => {
    it('answers Source alone when nothing is frozen', () => {
        expect(detectLocaleVariants([])).toEqual([{ id: 'source', label: 'Source', source: true, frozen: false }]);
        expect(detectLocaleVariants([prod('freeze', 'queued', '{"variants":{"source-article":"abc"}}')])).toEqual([
            { id: 'source', label: 'Source', source: true, frozen: false },
        ]);
    });

    it('adds a tab per frozen locale from the completed freeze bundle and marks Source frozen', () => {
        // `freeze.ts` writes the source variant as `article`; the older `source-article` spelling still reads.
        const freeze = prod(
            'freeze',
            'done',
            JSON.stringify({
                variants: { article: 'sha-source', 'zh-article': 'sha-zh', 'ja-article': 'sha-ja' },
            }),
        );
        expect(detectLocaleVariants([prod('draft', 'done', '{}'), freeze])).toEqual([
            { id: 'source', label: 'Source', source: true, frozen: true, sha256: 'sha-source' },
            { id: 'zh', label: 'ZH', source: false, frozen: true, sha256: 'sha-zh' },
            { id: 'ja', label: 'JA', source: false, frozen: true, sha256: 'sha-ja' },
        ]);
        const legacy = prod('freeze', 'done', JSON.stringify({ variants: { 'source-article': 'sha-legacy' } }));
        expect(detectLocaleVariants([legacy])).toEqual([
            { id: 'source', label: 'Source', source: true, frozen: true, sha256: 'sha-legacy' },
        ]);
    });

    it('adds frozen locales from a file listing without a sha, and lets a bundle digest win', () => {
        const freeze = prod('freeze', 'done', JSON.stringify({ variants: { 'zh-article': 'sha-zh' } }));
        const tabs = detectLocaleVariants(
            [freeze],
            [
                'variants/zh-article.json',
                '4-publish/variants/en-article.json',
                'ja-article',
                'variants/notes.md',
                'variants/xx-article.json',
            ],
        );
        expect(tabs).toEqual([
            { id: 'source', label: 'Source', source: true, frozen: false },
            { id: 'zh', label: 'ZH', source: false, frozen: true, sha256: 'sha-zh' },
            { id: 'ja', label: 'JA', source: false, frozen: true },
            { id: 'en', label: 'EN', source: false, frozen: true },
        ]);
    });

    it('tolerates a malformed or non-object freeze payload and a non-string digest', () => {
        expect(detectLocaleVariants([prod('freeze', 'done', '{oops')])).toEqual([
            { id: 'source', label: 'Source', source: true, frozen: false },
        ]);
        expect(detectLocaleVariants([prod('freeze', 'done', '{"variants":"nope"}')])).toEqual([
            { id: 'source', label: 'Source', source: true, frozen: false },
        ]);
        expect(detectLocaleVariants([prod('freeze', 'done', 'null')])).toEqual([
            { id: 'source', label: 'Source', source: true, frozen: false },
        ]);
        expect(
            detectLocaleVariants([
                prod('freeze', 'done', JSON.stringify({ variants: { 'zh-article': 5, article: 's' } })),
            ]),
        ).toEqual([
            { id: 'source', label: 'Source', source: true, frozen: true, sha256: 's' },
            { id: 'zh', label: 'ZH', source: false, frozen: true },
        ]);
    });
});

describe('parseDeskCover (0558 R3)', () => {
    it('reads the cover prompt, overlay, filename and anchored images', () => {
        const cover = parseDeskCover(
            JSON.stringify({
                cover: 'a clean desk with one lamp',
                coverText: 'One seam, three stages',
                coverFilename: 'cover-raw.png',
                images: [
                    { anchor: 'HNSW', caption: 'Flat vs HNSW', filename: 'figure-1.png', prompt: 'a single cable' },
                    { anchor: 'Bench', filename: 'figure-2.png' },
                    { anchor: 7, filename: 'bad.png' },
                    null,
                ],
            }),
        );
        expect(cover).toEqual({
            prompt: 'a clean desk with one lamp',
            coverText: 'One seam, three stages',
            filename: 'cover-raw.png',
            images: [
                { anchor: 'HNSW', caption: 'Flat vs HNSW', filename: 'figure-1.png', prompt: 'a single cable' },
                { anchor: 'Bench', caption: '', filename: 'figure-2.png' },
            ],
        });
    });

    it('reads absent, malformed, non-object and empty-filename covers as empty', () => {
        const empty = { prompt: '', coverText: '', filename: null, images: [] };
        expect(parseDeskCover(null)).toEqual(empty);
        expect(parseDeskCover('')).toEqual(empty);
        expect(parseDeskCover('{oops')).toEqual(empty);
        expect(parseDeskCover('null')).toEqual(empty);
        expect(parseDeskCover('[]')).toEqual(empty);
        expect(parseDeskCover(JSON.stringify({ cover: 3, coverText: null, coverFilename: '', images: 'no' }))).toEqual(
            empty,
        );
    });
});

describe('mergeCoverEdits (0558 R3)', () => {
    it('merges headline/prompt edits into the stored coverJson and keeps its other fields', () => {
        const stored = JSON.stringify({
            cover: 'old prompt',
            coverText: 'Old overlay',
            coverFilename: 'cover-raw.png',
            format: 'article',
            style: 'ink',
            images: [{ anchor: 'h2-1', caption: 'fig', filename: 'fig-1.png' }],
        });
        expect(mergeCoverEdits(stored, { coverText: 'New overlay', coverPrompt: 'new prompt' })).toEqual({
            cover: 'new prompt',
            coverText: 'New overlay',
            coverFilename: 'cover-raw.png',
            format: 'article',
            style: 'ink',
            images: [{ anchor: 'h2-1', caption: 'fig', filename: 'fig-1.png' }],
        });
    });

    it('reads a missing or malformed coverJson as an empty object', () => {
        expect(mergeCoverEdits(null, { coverText: 'T', coverPrompt: 'P' })).toEqual({ cover: 'P', coverText: 'T' });
        expect(mergeCoverEdits('{oops', { coverText: 'T', coverPrompt: 'P' })).toEqual({ cover: 'P', coverText: 'T' });
        expect(mergeCoverEdits('[1,2]', { coverText: '', coverPrompt: '' })).toEqual({ cover: '', coverText: '' });
    });
});

describe('buildImageJobRequest (0558 R4)', () => {
    it('builds each of the four branches and omits unset fields', () => {
        for (const kind of ['cover', 'illustration', 'cards', 'free'] as const) {
            expect(buildImageJobRequest({ kind })).toEqual({ mode: 'image', imageJob: { kind } });
            expect(buildImageJobRequest({ kind, prompt: '   ', format: '', style: '  ' })).toEqual({
                mode: 'image',
                imageJob: { kind },
            });
        }
    });

    it('trims the prompt and preset picks and carries the count', () => {
        expect(
            buildImageJobRequest({
                kind: 'cards',
                prompt: '  five-slide XHS checklist ',
                format: ' xhs-card ',
                style: ' ink ',
                count: 3,
            }),
        ).toEqual({
            mode: 'image',
            imageJob: { kind: 'cards', prompt: 'five-slide XHS checklist', format: 'xhs-card', style: 'ink', count: 3 },
        });
    });

    it('clamps count to 1..4, rounds fractions and drops a non-finite count', () => {
        expect(buildImageJobRequest({ kind: 'free', count: 0 }).imageJob.count).toBe(1);
        expect(buildImageJobRequest({ kind: 'free', count: -3 }).imageJob.count).toBe(1);
        expect(buildImageJobRequest({ kind: 'free', count: 99 }).imageJob.count).toBe(4);
        expect(buildImageJobRequest({ kind: 'free', count: 2.6 }).imageJob.count).toBe(3);
        expect('count' in buildImageJobRequest({ kind: 'free', count: Number.NaN }).imageJob).toBe(false);
    });
});

describe('imageGalleryOf (0558 R4)', () => {
    it('reads image production images with their recorded job and dedupes by filename', () => {
        const image = prod(
            'image',
            'done',
            JSON.stringify({
                job: { kind: 'cards', prompt: 'xhs checklist', format: 'xhs-card', style: 'ink', count: 2 },
                images: ['card-1.png', 'card-2.png'],
            }),
        );
        const article = prod('article', 'done', JSON.stringify({ plan: {}, images: ['card-1.png', 'fig-1.webp'] }));
        expect(imageGalleryOf([image, article])).toEqual([
            {
                filename: 'card-1.png',
                job: { kind: 'cards', prompt: 'xhs checklist', format: 'xhs-card', style: 'ink', count: 2 },
            },
            {
                filename: 'card-2.png',
                job: { kind: 'cards', prompt: 'xhs checklist', format: 'xhs-card', style: 'ink', count: 2 },
            },
            { filename: 'fig-1.webp' },
        ]);
    });

    it('skips non-image files and rows without a readable images array', () => {
        expect(
            imageGalleryOf([
                prod('image', 'done', JSON.stringify({ job: { kind: 'cover' }, images: ['notes.md', 'a.png'] })),
                prod('draft', 'done', JSON.stringify({ body: 'x' })),
                prod('image', 'done', '{oops'),
                prod('image', 'done', 'null'),
                prod('image', 'done', null),
            ]),
        ).toEqual([{ filename: 'a.png', job: { kind: 'cover' } }]);
    });
});

describe('computeLifecycleStep (0558 R1)', () => {
    const idea = { stage: 'idea', status: 'idea' };

    it('is Idea (0) with no stages and no completed productions', () => {
        expect(computeLifecycleStep(idea, [])).toBe(0);
        expect(computeLifecycleStep(idea, [prod('plan', 'queued')])).toBe(0);
        expect(computeLifecycleStep({ stage: null, status: 'idea' }, [])).toBe(0);
    });

    it('is Plan (1) once a plan production completed', () => {
        expect(computeLifecycleStep(idea, [prod('plan', 'done'), prod('draft', 'queued')])).toBe(1);
    });

    it('is Draft (2) for a stage past idea or a completed draft/image/storyboard production', () => {
        expect(computeLifecycleStep({ stage: 'drafting', status: 'drafting' }, [])).toBe(2);
        expect(computeLifecycleStep({ stage: 'review', status: 'review' }, [])).toBe(2);
        expect(computeLifecycleStep({ stage: 'ready', status: 'ready' }, [])).toBe(2);
        expect(computeLifecycleStep(idea, [prod('draft', 'done')])).toBe(2);
        expect(computeLifecycleStep(idea, [prod('image', 'done')])).toBe(2);
        expect(computeLifecycleStep(idea, [prod('storyboard', 'done')])).toBe(2);
    });

    it('is Quality (3), Freeze (4) and Publish (5) as the later productions complete', () => {
        expect(computeLifecycleStep(idea, [prod('quality', 'done'), prod('draft', 'done')])).toBe(3);
        expect(computeLifecycleStep(idea, [prod('freeze', 'done'), prod('quality', 'done')])).toBe(4);
        expect(computeLifecycleStep(idea, [prod('publish', 'done'), prod('freeze', 'done')])).toBe(5);
    });

    it('treats a published status, stage or date as Publish (5)', () => {
        expect(computeLifecycleStep({ stage: 'idea', status: 'published' }, [])).toBe(5);
        expect(computeLifecycleStep({ stage: 'published', status: 'ready' }, [])).toBe(5);
        expect(computeLifecycleStep({ stage: 'idea', status: 'ready', publishedAt: '2026-12-17T00:00:00Z' }, [])).toBe(
            5,
        );
        expect(computeLifecycleStep({ stage: 'idea', status: 'ready', publishedAt: '' }, [])).toBe(0);
    });
});

describe('parseInlineMarkdown', () => {
    it('returns empty for an empty string and plain text when no markers exist', () => {
        expect(parseInlineMarkdown('')).toEqual([]);
        expect(parseInlineMarkdown('Plain prose only.')).toEqual([{ kind: 'text', text: 'Plain prose only.' }]);
    });

    it('tokenizes inline code, markdown links, bare URLs, bold, strikethrough and italics', () => {
        const line =
            'Use `kk bot`, **bold**, *em*, ~~old~~, [docs](https://example.com/a) and https://example.org/b now.';
        expect(parseInlineMarkdown(line)).toEqual([
            { kind: 'text', text: 'Use ' },
            { kind: 'code', text: 'kk bot' },
            { kind: 'text', text: ', ' },
            { kind: 'strong', text: 'bold' },
            { kind: 'text', text: ', ' },
            { kind: 'em', text: 'em' },
            { kind: 'text', text: ', ' },
            { kind: 'del', text: 'old' },
            { kind: 'text', text: ', ' },
            { kind: 'link', label: 'docs', href: 'https://example.com/a' },
            { kind: 'text', text: ' and ' },
            { kind: 'link', label: 'https://example.org/b', href: 'https://example.org/b' },
            { kind: 'text', text: ' now.' },
        ]);
    });

    it('leaves unsafe javascript: links and raw HTML as plain text', () => {
        const line = '[bad](javascript:alert(1)) <script>x</script>';
        expect(parseInlineMarkdown(line)).toEqual([{ kind: 'text', text: line }]);
    });
});
