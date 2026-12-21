import { afterAll, describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import {
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    realpathSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { captureWikiInput, validateWikiProposal } from '@gobing-ai/kk-wiki';
import { createWikiBoardReader, extractOutline, renderSafeInertHtml } from '../../src/board/wiki';

const dirs: string[] = [];
function tempVault(): { root: string; contentDir: string } {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'kk-board-wiki-')));
    dirs.push(root);
    const contentDir = join(root, 'content');
    mkdirSync(join(contentDir, 'concepts'), { recursive: true });
    return { root, contentDir };
}
afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe('Board wiki reader API', () => {
    it('escapes raw HTML and blocks executable URL schemes in rendered Markdown', () => {
        const html = renderSafeInertHtml(
            '# Title\n\n```\n<code />\n```\n\n<script>alert(1)</script> [click](javascript:alert(2))',
        );
        expect(html).not.toContain('<script>');
        expect(html).toContain('&lt;script&gt;');
        expect(html).toContain('&lt;code /&gt;');
        expect(html).toContain('#blocked-unsafe-url');
        expect(extractOutline('# H1\n## Sub Heading\n```\n# Ignored\n```')).toEqual([
            { level: 1, text: 'H1', id: 'h1' },
            { level: 2, text: 'Sub Heading', id: 'sub-heading' },
        ]);
    });

    it('serves vaults, search, page details with backlinks/sources/trust, inputs, and blocks path/symlink escape', async () => {
        const { root, contentDir } = tempVault();
        writeFileSync(
            join(contentDir, 'concepts/a.md'),
            '---\ntitle: Alpha\ntype: concept\nsources:\n  - id: s1\n    uri: raw/url/s1\nupdated_at: 2026-11-30\n---\n\n# Alpha\n\nSee [Beta](./beta.md).\n',
        );
        writeFileSync(
            join(contentDir, 'concepts/beta.md'),
            '---\ntitle: Beta\ntype: concept\nsources:\n  - id: s2\n    uri: raw/url/s2\nupdated_at: 2026-11-30\n---\n\n# Beta\n\nTarget.\n',
        );
        const outside = join(root, 'secret.md');
        writeFileSync(outside, 'SECRET');
        symlinkSync(outside, join(contentDir, 'escape.md'));
        await captureWikiInput({ vaultRoot: root, type: 'text', source: 'hello' });

        const reader = createWikiBoardReader({
            vaults: [{ id: 'main', name: 'Main Vault', root, contentDir }],
        });

        const vaultsRes = await reader.handleRequest(new Request('http://localhost/api/wiki/vaults'));
        expect(vaultsRes?.status).toBe(200);
        expect(await vaultsRes?.json()).toEqual({ vaults: [{ id: 'main', name: 'Main Vault' }] });

        const searchRes = await reader.handleRequest(
            new Request('http://localhost/api/wiki/vaults/main/pages?q=Alpha'),
        );
        expect(searchRes?.status).toBe(200);
        const searchBody = (await searchRes?.json()) as { items: { path: string }[] };
        expect(searchBody.items.map((i) => i.path)).toEqual(['concepts/a.md']);

        const pageRes = await reader.handleRequest(
            new Request('http://localhost/api/wiki/vaults/main/page?path=concepts/beta.md'),
        );
        expect(pageRes?.status).toBe(200);
        const detail = (await pageRes?.json()) as {
            backlinks: string[];
            trust: { advisory: string };
            sources: string[];
        };
        expect(detail.backlinks).toEqual(['concepts/a.md']);
        expect(detail.sources).toEqual(['raw/url/s2']);
        expect(detail.trust.advisory).toBe('unverified');

        // Outgoing links resolve against the live index; unresolved targets stay null.
        const alphaRes = await reader.handleRequest(
            new Request('http://localhost/api/wiki/vaults/main/page?path=concepts/a.md'),
        );
        const alphaDetail = (await alphaRes?.json()) as { outgoingLinks: { resolvedPath: string | null }[] };
        expect(alphaDetail.outgoingLinks.map((link) => link.resolvedPath)).toEqual(['concepts/beta.md']);

        const escapeTraversal = await reader.handleRequest(
            new Request('http://localhost/api/wiki/vaults/main/page?path=../secret.md'),
        );
        expect(escapeTraversal?.status).toBe(403);

        const escapeSymlink = await reader.handleRequest(
            new Request('http://localhost/api/wiki/vaults/main/page?path=escape.md'),
        );
        expect(escapeSymlink?.status).toBe(403);

        const missing = await reader.handleRequest(
            new Request('http://localhost/api/wiki/vaults/main/page?path=concepts/missing.md'),
        );
        expect(missing?.status).toBe(404);

        const inputsRes = await reader.handleRequest(new Request('http://localhost/api/wiki/vaults/main/inputs'));
        expect(inputsRes?.status).toBe(200);
        const inputsBody = (await inputsRes?.json()) as { inputs: unknown[] } | undefined;
        expect(inputsBody?.inputs).toHaveLength(1);

        // Cover non-query listing, method 405, unknown vault/route
        const listRes = await reader.handleRequest(new Request('http://localhost/api/wiki/vaults/main/pages?limit=1'));
        expect(listRes?.status).toBe(200);
        expect(
            (await reader.handleRequest(new Request('http://localhost/api/wiki/vaults', { method: 'POST' })))?.status,
        ).toBe(405);
        expect(
            (await reader.handleRequest(new Request('http://localhost/api/wiki/vaults/unknown/pages')))?.status,
        ).toBe(404);
        expect((await reader.handleRequest(new Request('http://localhost/api/wiki/unknown')))?.status).toBe(404);
    });

    it('serves a stored proposal as a read-only reviewable diff and refuses unknown, malformed or traversal ids', async () => {
        const { root, contentDir } = tempVault();
        const reader = createWikiBoardReader({ vaults: [{ id: 'main', name: 'Main', root, contentDir }] });
        const content =
            '---\ntitle: New\ntype: concept\nsources:\n  - raw/url/s1\nupdated_at: 2026-11-30\n---\n\n# New\n';
        const stored = await validateWikiProposal({
            vaultRoot: root,
            contentDir,
            proposal: {
                version: 1,
                proposalId: 'prop-1',
                inputId: 'in_1',
                snapshotId: 'snap_1',
                attemptId: 'att_1',
                createdAt: '2026-11-30T00:00:00Z',
                changes: [{ path: 'concepts/new.md', preimageSha256: null, content, sourceLocators: ['snap_1#L1'] }],
            },
        });
        expect(stored.valid).toBe(true);
        const get = (id: string) =>
            reader.handleRequest(new Request(`http://localhost/api/wiki/vaults/main/proposals/${id}`));

        const res = await get('prop-1');
        expect(res?.status).toBe(200);
        const body = (await res?.json()) as {
            valid: boolean;
            diffs: { path: string; action: string }[];
            changes: unknown[];
        };
        expect(body.valid).toBe(true);
        expect(body.diffs).toEqual([expect.objectContaining({ path: 'concepts/new.md', action: 'create' })]);
        expect(body.changes).toHaveLength(1);

        expect((await get('missing'))?.status).toBe(404);
        expect((await get('..'))?.status).toBe(404);
        expect((await get('%2e%2e%2fsecret'))?.status).toBe(404);
        writeFileSync(join(root, '.kk', 'wiki', 'proposals', 'broken.json'), '{not json');
        expect((await get('broken'))?.status).toBe(422);
        expect(
            (await reader.handleRequest(new Request('http://localhost/api/wiki/vaults/nope/proposals/prop-1')))?.status,
        ).toBe(404);
    });
});

describe('Board wiki graph route (0480 R1/R3)', () => {
    /** sha256 of every file under the vault root — the read-only proof. */
    function vaultDigest(root: string): string {
        const hash = createHash('sha256');
        const walk = (dir: string): void => {
            for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
                a.name.localeCompare(b.name),
            )) {
                const full = join(dir, entry.name);
                if (entry.isDirectory()) walk(full);
                else hash.update(`${full}\u0000`).update(readFileSync(full));
            }
        };
        walk(root);
        return hash.digest('hex');
    }

    it('serves a bounded neighborhood, refuses bad depth/paths, and modifies no vault byte', async () => {
        const { root, contentDir } = tempVault();
        writeFileSync(
            join(contentDir, 'concepts/a.md'),
            '---\ntitle: 甲\ntype: concept\nupdated_at: 2026-11-30\n---\n\n[Beta](./beta.md) [Missing](./missing-target.md)\n',
        );
        writeFileSync(
            join(contentDir, 'concepts/beta.md'),
            '---\ntitle: Beta\ntype: concept\nupdated_at: 2026-11-30\n---\n\n[A](./a.md)\n',
        );
        writeFileSync(join(root, 'secret.md'), 'SECRET');
        symlinkSync(join(root, 'secret.md'), join(contentDir, 'escape.md'));
        const reader = createWikiBoardReader({ vaults: [{ id: 'main', name: 'Main Vault', root, contentDir }] });
        const before = vaultDigest(root);

        const graphRes = await reader.handleRequest(
            new Request('http://localhost/api/wiki/vaults/main/graph?path=concepts/a.md&depth=1'),
        );
        expect(graphRes?.status).toBe(200);
        const body = (await graphRes?.json()) as {
            vaultId: string;
            root: string;
            depth: number;
            nodes: { path: string; title: string; distance: number }[];
            edges: { from: string; to: string }[];
            truncated: { nodes: boolean; edges: boolean };
            diagnostics: { from: string; target: string; line: number; code: string }[];
        };
        expect(body.vaultId).toBe('main');
        expect(body.root).toBe('concepts/a.md');
        expect(body.depth).toBe(1);
        expect(body.nodes).toEqual([
            { path: 'concepts/a.md', title: '甲', distance: 0 },
            { path: 'concepts/beta.md', title: 'Beta', distance: 1 },
        ]);
        expect(body.edges).toEqual([
            { from: 'concepts/a.md', to: 'concepts/beta.md' },
            { from: 'concepts/beta.md', to: 'concepts/a.md' },
        ]);
        // The unresolved link on a selected page is reported, not dropped.
        expect(body.diagnostics).toEqual([
            { from: 'concepts/a.md', target: './missing-target.md', line: expect.any(Number), code: 'unresolved' },
        ]);
        expect(body.truncated).toEqual({ nodes: false, edges: false });

        // Depth defaults to 1 and accepts the documented range only.
        const defaultDepth = await reader.handleRequest(
            new Request('http://localhost/api/wiki/vaults/main/graph?path=concepts/a.md'),
        );
        if (defaultDepth === null) throw new Error('graph route answered nothing');
        expect(((await defaultDepth.json()) as { depth: number }).depth).toBe(1);
        for (const bad of ['3', 'x', '-1', '1.5']) {
            const refused = await reader.handleRequest(
                new Request(`http://localhost/api/wiki/vaults/main/graph?path=concepts/a.md&depth=${bad}`),
            );
            if (refused === null) throw new Error('graph route answered nothing');
            expect(refused.status).toBe(400);
            expect(((await refused.json()) as { code: string }).code).toBe('wiki.graph.depth');
        }

        // The page route's containment and vocabulary apply unchanged.
        expect(
            (await reader.handleRequest(new Request('http://localhost/api/wiki/vaults/main/graph?path=../secret.md')))
                ?.status,
        ).toBe(403);
        expect(
            (await reader.handleRequest(new Request('http://localhost/api/wiki/vaults/main/graph?path=escape.md')))
                ?.status,
        ).toBe(403);
        expect(
            (
                await reader.handleRequest(
                    new Request('http://localhost/api/wiki/vaults/main/graph?path=concepts/missing.md'),
                )
            )?.status,
        ).toBe(404);
        expect(
            (await reader.handleRequest(new Request('http://localhost/api/wiki/vaults/nope/graph?path=concepts/a.md')))
                ?.status,
        ).toBe(404);
        expect(
            (
                await reader.handleRequest(
                    new Request('http://localhost/api/wiki/vaults/main/graph?path=concepts/a.md', { method: 'POST' }),
                )
            )?.status,
        ).toBe(405);

        // Read-only: every file under the vault root is byte-identical afterwards.
        expect(vaultDigest(root)).toBe(before);
    });
});
