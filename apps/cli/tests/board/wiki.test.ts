import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { captureWikiInput } from '@gobing-ai/kk-wiki';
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
            '---\ntitle: Alpha\ntype: concept\nsources:\n  - raw/url/s1\nupdated_at: 2026-11-30\n---\n\n# Alpha\n\nSee [[beta]].\n',
        );
        writeFileSync(
            join(contentDir, 'concepts/beta.md'),
            '---\ntitle: Beta\ntype: concept\nsources:\n  - raw/url/s2\nupdated_at: 2026-11-30\n---\n\n# Beta\n\nTarget.\n',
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
});
