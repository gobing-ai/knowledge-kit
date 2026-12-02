import { describe, expect, it } from 'bun:test';
import {
    FrontmatterError,
    PageFrontmatterSchema,
    parseFrontmatter,
    parsePage,
    renderPage,
    resolveSlug,
    type VaultPage,
} from '../src/page';

const VALID = `---
title: Vector index
type: concept
tags:
  - retrieval
sources:
  - raw/html/a1
updated_at: 2026-11-10
---

# Vector index

HNSW beats flat search above ~10k vectors.
`;

describe('parseFrontmatter', () => {
    it('parses flat keys, arrays and the body after the block', () => {
        const parsed = parseFrontmatter(VALID);
        expect(parsed.errors).toEqual([]);
        expect(parsed.data.title).toBe('Vector index');
        expect(parsed.data.type).toBe('concept');
        expect(parsed.data.tags).toEqual(['retrieval']);
        expect(parsed.data.sources).toEqual(['raw/html/a1']);
        expect(parsed.body).toStartWith('# Vector index');
    });

    it('reports a missing block instead of failing the whole vault', () => {
        const parsed = parseFrontmatter('# no frontmatter\n');
        expect(parsed.errors).toEqual(['missing-frontmatter']);
        expect(parsed.data).toEqual({});
    });

    it('reports an unterminated block', () => {
        expect(parseFrontmatter('---\ntitle: x\n').errors).toEqual(['unterminated-frontmatter']);
    });

    it('parses nested maps and preserves unknown extension fields via Bun.YAML', () => {
        const parsed = parseFrontmatter(
            '---\ntitle: x\ntype: concept\nupdated_at: 2026-11-10\nmeta:\n  child: 1\n  nested:\n    - a\n    - b\n---\nbody\n',
        );
        expect(parsed.errors).toEqual([]);
        expect(parsed.data.meta).toEqual({ child: 1, nested: ['a', 'b'] });
    });

    it('reports malformed YAML syntax with line/diagnostic info', () => {
        const parsed = parseFrontmatter('---\ntitle: [unterminated\n---\nbody\n');
        expect(parsed.errors.length).toBeGreaterThan(0);
    });

    it('reports a non-mapping YAML root (e.g. orphan array)', () => {
        const parsed = parseFrontmatter('---\n  - orphan\n---\nbody\n');
        expect(parsed.errors.length).toBeGreaterThan(0);
    });

    it('unquotes scalars and coerces booleans', () => {
        const parsed = parseFrontmatter('---\ntitle: "a: b"\nuser_edited: true\n---\n');
        expect(parsed.data.title).toBe('a: b');
        expect(parsed.data.user_edited).toBe(true);
    });

    it('treats an empty value and [] as an empty array', () => {
        expect(parseFrontmatter('---\ntags:\n---\n').data.tags).toEqual([]);
        expect(parseFrontmatter('---\ntags: []\n---\n').data.tags).toEqual([]);
    });
});

describe('parsePage', () => {
    it('validates a schema-conforming page', () => {
        const page = parsePage(VALID, 'content/concepts/vector-index.md');
        expect(page.frontmatter.title).toBe('Vector index');
        expect(page.frontmatter.user_edited).toBeUndefined();
        expect(page.path).toBe('content/concepts/vector-index.md');
    });

    it('throws FrontmatterError carrying the path and the issues', () => {
        const bad = '---\ntitle: x\n---\nbody\n';
        expect(() => parsePage(bad, 'content/x.md')).toThrow(FrontmatterError);
        try {
            parsePage(bad, 'content/x.md');
        } catch (error) {
            const typed = error as FrontmatterError;
            expect(typed.path).toBe('content/x.md');
            expect(typed.issues.length).toBeGreaterThan(0);
        }
    });
});

describe('renderPage', () => {
    it('round-trips tags, sources, user_edited and redirect_to', () => {
        const page: VaultPage = {
            path: 'content/concepts/vector-index.md',
            frontmatter: {
                title: 'Vector index',
                type: 'concept',
                tags: ['retrieval', 'ann'],
                sources: ['raw/html/a1'],
                merged_from: ['older-page'],
                updated_at: '2026-11-10',
                user_edited: true,
                redirect_to: 'ann-index',
            },
            body: '# Vector index\n\nBody text.',
        };
        const rendered = renderPage(page);
        const back = parsePage(rendered, page.path);
        expect(back.frontmatter).toEqual(page.frontmatter);
        expect(back.body).toContain('Body text.');
    });

    it('renders empty arrays explicitly so a re-parse is stable', () => {
        const rendered = renderPage({
            path: 'content/index.md',
            frontmatter: {
                title: 'Home',
                type: 'index',
                tags: [],
                sources: [],
                merged_from: [],
                updated_at: '2026-11-10',
            },
            body: 'Home.',
        });
        expect(rendered).toContain('tags: []');
        expect(rendered).toContain('sources: []');
        expect(parsePage(rendered, 'content/index.md').frontmatter.tags).toEqual([]);
    });

    it('quotes values that would otherwise break the flat format', () => {
        const rendered = renderPage({
            path: 'a.md',
            frontmatter: {
                title: 'a: b',
                type: 'concept',
                tags: ['x: y'],
                sources: [],
                merged_from: [],
                updated_at: '2026-11-10',
            },
            body: 'x',
        });
        expect(rendered).toContain('title: "a: b"');
        expect(parsePage(rendered, 'a.md').frontmatter.title).toBe('a: b');
    });

    it('preserves unknown nested extension metadata semantically across parse and render', () => {
        const raw = `---
title: Semantic Cache
type: concept
tags:
  - retrieval
sources:
  - raw/url/s1
updated_at: 2026-11-10
okf_version: "0.2"
provenance:
  generator: wiki-authoring
  confidence: 0.92
  claims:
    - id: c1
      locator: "p.4"
---

# Semantic Cache

Body content stays intact.
`;
        const parsed = parsePage(raw, 'content/concepts/semantic-cache.md');
        expect(parsed.extensions).toEqual({
            okf_version: '0.2',
            provenance: {
                generator: 'wiki-authoring',
                confidence: 0.92,
                claims: [{ id: 'c1', locator: 'p.4' }],
            },
        });
        const rendered = renderPage(parsed);
        const roundTripped = parsePage(rendered, parsed.path);
        expect(roundTripped.frontmatter).toEqual(parsed.frontmatter);
        expect(roundTripped.extensions).toEqual(parsed.extensions);
        expect(roundTripped.body).toContain('Body content stays intact.');
    });

    it('throws FrontmatterError on malformed YAML without allowing silent rewrite', () => {
        const malformed = '---\ntitle: Broken\ntype: concept\nupdated_at: 2026-11-10\nbad: [1, 2\n---\nbody\n';
        expect(() => parsePage(malformed, 'content/broken.md')).toThrow(FrontmatterError);
    });
});

describe('PageFrontmatterSchema', () => {
    it('applies empty defaults for tags and sources', () => {
        const parsed = PageFrontmatterSchema.parse({ title: 'x', type: 'entity', updated_at: '2026-11-10' });
        expect(parsed.tags).toEqual([]);
        expect(parsed.sources).toEqual([]);
        expect(parsed.merged_from).toEqual([]);
    });
});

describe('resolveSlug', () => {
    it('lowercases and collapses non-alphanumerics', () => {
        expect(resolveSlug('Vector Index (HNSW) — 2026!')).toBe('vector-index-hnsw-2026');
        expect(resolveSlug('  --Leading dashes--  ')).toBe('leading-dashes');
    });
});
