import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { exportOkfBundle, importOkfBundle } from '../src/okf';
import { parseFrontmatter } from '../src/page';

const dirs: string[] = [];
function tempDir(prefix: string): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
    dirs.push(dir);
    return dir;
}
afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe('OKF interoperability adapters', () => {
    it('round-trips external OKF bundles preserving unknown types, structured sources, footnotes, and inert computation without inventing dates or verification', async () => {
        const bundleDir = tempDir('kk-okf-bundle-');
        const vaultRoot = tempDir('kk-okf-vault-');
        const contentDir = join(vaultRoot, 'content');
        const exportDir = tempDir('kk-okf-export-');
        mkdirSync(join(bundleDir, 'concepts'), { recursive: true });
        mkdirSync(contentDir, { recursive: true });

        writeFileSync(
            join(bundleDir, 'concepts/policy.md'),
            `---
title: Trust Policy
type: governance-rule
sources:
  - id: s1
    resource: https://example.com/spec
    locator: sec-4
lifecycle: active
computation:
  engine: deterministic-check
  script: "exit 99"
---

# Trust Policy

Claim backed by footnote[^s1] and [dangling](./missing.md).

[^s1]: https://example.com/spec#sec-4
`,
        );
        writeFileSync(join(bundleDir, 'index.md'), '# OKF Index\n');

        // Stage first (no mutation)
        const staged = await importOkfBundle({ bundleDir, vaultRoot, contentDir, apply: false });
        expect(staged.applied).toBe(false);
        expect(staged.preserved).toContain('concepts/policy.md:external-type:governance-rule');
        expect(staged.preserved).toContain('concepts/policy.md:no-invented-updated-at');
        expect(staged.preserved).toContain('concepts/policy.md:computation-inert');
        expect(staged.warnings.some((w) => w.includes('dangling reference'))).toBe(true);

        // Apply via guarded recovery seam
        const imported = await importOkfBundle({ bundleDir, vaultRoot, contentDir, apply: true });
        expect(imported.applied).toBe(true);
        expect(imported.operationId).toBeDefined();

        const written = readFileSync(join(contentDir, 'concepts/policy.md'), 'utf8');
        const parsed = parseFrontmatter(written);
        expect(parsed.data.type).toBe('governance-rule');
        expect(parsed.data.updated_at).toBeUndefined();
        expect(parsed.data.verified).toBeUndefined();
        expect(parsed.data.computation).toEqual({ engine: 'deterministic-check', script: 'exit 99' });
        // OKF spells a source target `resource`; the vault stores it canonically as `uri`.
        expect(parsed.data.sources).toEqual([{ id: 's1', uri: 'https://example.com/spec', locator: 'sec-4' }]);

        // Export non-destructively to OKF directory
        const exported = await exportOkfBundle({ contentDir, targetDir: exportDir });
        expect(exported.exported).toContain('concepts/policy.md');
        expect(exported.exported).toContain('index.md');
        const exportedText = readFileSync(join(exportDir, 'concepts/policy.md'), 'utf8');
        expect(exportedText).toContain('[^s1]');
        expect(exportedText).toContain('governance-rule');
        // ...and renames it back to `resource` on the way out.
        expect(parseFrontmatter(exportedText).data.sources).toEqual([
            { id: 's1', resource: 'https://example.com/spec', locator: 'sec-4' },
        ]);
    });

    it('rewrites KK wikilinks to standard Markdown links on export and refuses targets inside contentDir', async () => {
        const vaultRoot = tempDir('kk-okf-kk-');
        const contentDir = join(vaultRoot, 'content');
        const exportDir = tempDir('kk-okf-kk-out-');
        mkdirSync(join(contentDir, 'concepts'), { recursive: true });
        writeFileSync(
            join(contentDir, 'concepts/a.md'),
            '---\ntitle: Alpha\ntype: concept\nupdated_at: 2026-11-10\n---\n\nSee [[beta|Beta Page]] and [[missing]].\n',
        );
        writeFileSync(
            join(contentDir, 'concepts/beta.md'),
            '---\ntitle: Beta\ntype: concept\nupdated_at: 2026-11-10\n---\n\nTarget.\n',
        );

        const result = await exportOkfBundle({ contentDir, targetDir: exportDir });
        const exportedA = readFileSync(join(exportDir, 'concepts/a.md'), 'utf8');
        expect(exportedA).toContain('[Beta Page](./beta.md)');
        expect(result.warnings.some((w) => w.includes('missing'))).toBe(true);

        await expect(exportOkfBundle({ contentDir, targetDir: join(contentDir, 'sub') })).rejects.toThrow(
            /inside vault contentDir/,
        );
    });

    it('leaves fenced and inline-code wikilinks alone and emits the writer link form for the rest', async () => {
        const vaultRoot = tempDir('kk-okf-grammar-');
        const contentDir = join(vaultRoot, 'content');
        const exportDir = tempDir('kk-okf-grammar-out-');
        mkdirSync(join(contentDir, 'concepts'), { recursive: true });
        writeFileSync(
            join(contentDir, 'concepts/a.md'),
            [
                '---',
                'title: Alpha',
                'type: concept',
                '---',
                '',
                '```',
                '[[beta]]',
                '```',
                '',
                'Inline `[[beta]]` stays. See [[beta#Target Section]] and [[karakeep-beta]] and [[my-page]].',
                '',
            ].join('\n'),
        );
        writeFileSync(
            join(contentDir, 'concepts/beta.md'),
            '---\ntitle: Beta\ntype: concept\n---\n\n# Target\n\nTarget.\n',
        );
        writeFileSync(
            join(contentDir, 'concepts/karakeep-beta.md'),
            '---\ntitle: Karakeep [beta]\ntype: concept\n---\n\nOther.\n',
        );
        writeFileSync(join(contentDir, 'concepts/my page.md'), '---\ntitle: My Page\ntype: concept\n---\n\nSpaced.\n');

        await exportOkfBundle({ contentDir, targetDir: exportDir });
        const exported = readFileSync(join(exportDir, 'concepts/a.md'), 'utf8');
        expect(exported).toContain('```\n[[beta]]\n```');
        expect(exported).toContain('`[[beta]]`');
        // Anchor preserved, label escaped, destination relative — the hot path can re-parse all three.
        // Anchor preserved AND encoded: `#Target Section` is a destination the hot path can re-parse.
        expect(exported).toContain('[Beta](./beta.md#Target%20Section)');
        expect(exported).toContain('[Karakeep [beta\\]](./karakeep-beta.md)');
        expect(exported).toContain('[My Page](./my%20page.md)');
    });
});
