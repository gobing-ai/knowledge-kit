import { describe, expect, it } from 'bun:test';
import {
    extractSourceTokens,
    FrontmatterError,
    isSnapshotClaim,
    PageFrontmatterSchema,
    parseFrontmatter,
    parsePage,
    renderPage,
    resolveSlug,
    type VaultPage,
    type WikiSourceRef,
} from '../src/page';

const VALID = `---
title: Vector index
type: concept
tags:
  - retrieval
sources:
  - id: raw/html/a1
    uri: raw/html/a1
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
        expect(parsed.data.sources).toEqual([{ id: 'raw/html/a1', uri: 'raw/html/a1' }]);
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
    it('round-trips tags, structured sources, user_edited and redirect_to', () => {
        const page: VaultPage = {
            path: 'content/concepts/vector-index.md',
            frontmatter: {
                title: 'Vector index',
                type: 'concept',
                tags: ['retrieval', 'ann'],
                sources: [
                    { id: 'a1', uri: 'raw/html/a1', snapshotId: 'a1', locator: 'sec-2' },
                    { id: 'spec', uri: 'https://example.com/spec' },
                ],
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
  - id: s1
    uri: raw/url/s1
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

    it('accepts an open type, no updated_at, an unknown nested extension and emits no invented date', () => {
        const raw = `---
title: Trust Policy
type: governance-rule
sources:
  - id: s1
    uri: https://example.com/spec
computation:
  engine: deterministic-check
---

Body.
`;
        const page = parsePage(raw, 'concepts/policy.md');
        expect(page.frontmatter.type).toBe('governance-rule');
        expect(page.frontmatter.updated_at).toBeUndefined();
        expect(page.extensions).toEqual({ computation: { engine: 'deterministic-check' } });
        const rendered = renderPage(page);
        expect(rendered).not.toContain('updated_at:');
        const back = parsePage(rendered, page.path);
        expect(back.frontmatter).toEqual(page.frontmatter);
        expect(back.extensions).toEqual(page.extensions);
    });

    it('round-trips an open type that needs YAML quoting', () => {
        // The open `type` (ADR-067) reaches renderPage from any OKF producer: a colon, a leading
        // indicator and a numeric-looking value must all come back as the same string.
        for (const type of ['Rule: Governance', '2024', '- dash', 'true', 'Path: C:\\new\\x', 'Say: "\\"']) {
            const page: VaultPage = {
                path: 'a.md',
                frontmatter: { title: 'A', type, tags: [], sources: [], merged_from: [] },
                body: 'x',
            };
            const parsed = parsePage(renderPage(page), 'a.md');
            expect(parsed.frontmatter.type).toBe(type);
        }
    });

    it('renders structured sources with no trailing whitespace on any line', () => {
        // Bun 1.3.x emits `sources: ` (trailing space) from YAML.stringify; a cron `kk` can run
        // under that Bun, so the renderer must not depend on the runtime's whitespace.
        const id = 'raw/html/snap1.md'.split('/').pop()?.replace(/\.md$/, '') ?? '';
        const page: VaultPage = {
            path: 'a.md',
            frontmatter: {
                title: 'A',
                type: 'concept',
                tags: [],
                sources: [{ id, uri: 'raw/html/snap1.md', snapshotId: id }],
                merged_from: [],
            },
            body: 'x',
        };
        expect(renderPage(page)).not.toMatch(/[ \t]$/m);
    });

    it('renders merged_from once now that it is a canonical key', () => {
        const page = parsePage('---\ntitle: A\ntype: concept\nmerged_from:\n  - old-a\n---\n\nbody\n', 'a.md');
        expect(page.extensions).toBeUndefined();
        const rendered = renderPage(page);
        expect(rendered.split('merged_from:')).toHaveLength(2);
        expect(parsePage(rendered, 'a.md').frontmatter.merged_from).toEqual(['old-a']);
    });

    it('omits updated_at when unset but renders it when present', () => {
        const base: VaultPage = {
            path: 'a.md',
            frontmatter: { title: 'A', type: 'concept', tags: [], sources: [], merged_from: [] },
            body: 'x',
        };
        expect(renderPage(base)).not.toContain('updated_at:');
        expect(renderPage({ ...base, frontmatter: { ...base.frontmatter, updated_at: '2026-11-10' } })).toContain(
            'updated_at: 2026-11-10',
        );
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

describe('WikiSourceRef helpers', () => {
    const ref = (input: Partial<WikiSourceRef>): WikiSourceRef => ({ id: 'id-1', uri: 'raw/html/s1.md', ...input });

    it('extracts snapshotId, uri and id tokens trimmed and deduped in that order', () => {
        expect(extractSourceTokens(ref({ snapshotId: ' s1 ', uri: 'raw/html/s1.md', id: 's1' }))).toEqual([
            's1',
            'raw/html/s1.md',
        ]);
    });

    it('treats a ref with a snapshotId or a scheme-less uri as a snapshot claim', () => {
        expect(isSnapshotClaim(ref({ snapshotId: 's1', uri: 'https://example.com/spec' }))).toBe(true);
        expect(isSnapshotClaim(ref({ uri: 'raw/html/s1.md' }))).toBe(true);
        expect(isSnapshotClaim(ref({ uri: 'https://example.com/spec' }))).toBe(false);
        expect(isSnapshotClaim(ref({ uri: 'kk://wiki/inputs/in_1' }))).toBe(false);
    });
});

describe('resolveSlug', () => {
    it('lowercases and collapses non-alphanumerics', () => {
        expect(resolveSlug('Vector Index (HNSW) — 2026!')).toBe('vector-index-hnsw-2026');
        expect(resolveSlug('  --Leading dashes--  ')).toBe('leading-dashes');
    });
});
