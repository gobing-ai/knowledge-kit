import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildVaultIndex, type MigrateOkfReport, parseFrontmatter } from '@gobing-ai/kk-wiki';
import { createWikiBoardReader } from '../src/board/wiki';
import { runLint } from '../src/wiki/lint';
import { runGc } from '../src/wiki/maintenance';
import { printMigrateOkfOutcome, runMigrateOkf } from '../src/wiki/migrate-okf';
import { runExportOkf } from '../src/wiki/okf';
import { runContext, runQuery } from '../src/wiki/retrieval';

const dirs: string[] = [];
function tempDir(prefix: string): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
    dirs.push(dir);
    return dir;
}
afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

const SNAPSHOT_ID = 'a1b2c3d4e5f60718';
const COMPUTATION_PAGE = `---
title: Revenue Sum
type: Attested Computation
runtime: kk-builtin-v1
status: stable
executor:
  resource: kk:wiki/executor/builtin-v1
attester:
  resource: kk:wiki/attester/replay-v1
sources:
  - id: sales
    uri: kk://wiki/inputs/in_1
parameters:
  - name: region
    type: string
---

# Revenue Sum

\`\`\`json
{
  "operation": "sum",
  "source": "sales",
  "field": "amount",
  "scale": 2,
  "unit": "USD",
  "where": { "field": "region", "parameter": "region" }
}
\`\`\`
`;

interface Workspace {
    vault: string;
    contentDir: string;
    snapshotFile: string;
}

/** Legacy vault: flat sources with raw snapshots, wikilinks (one unresolved, one fenced), a guarded page. */
function legacyWorkspace(): Workspace {
    const vault = tempDir('kk-dogfood-migrate-');
    const contentDir = join(vault, 'content');
    const snapshotFile = join(vault, 'raw/html', `${SNAPSHOT_ID}.md`);
    mkdirSync(join(vault, 'raw/html'), { recursive: true });
    mkdirSync(join(contentDir, 'concepts'), { recursive: true });
    mkdirSync(join(contentDir, 'entities'), { recursive: true });
    mkdirSync(join(contentDir, 'drafts'), { recursive: true });
    mkdirSync(join(contentDir, 'computations'), { recursive: true });

    writeFileSync(
        snapshotFile,
        `---\ntitle: Revenue Report\nsource_type: html\nsource_uri: https://example.com/revenue\ningested_at: 2026-11-01T00:00:00Z\n---\n\nRevenue body.\n`,
    );
    writeFileSync(
        join(contentDir, 'concepts/alpha.md'),
        `---
title: Alpha
type: concept
tags: [core]
sources:
  - ${SNAPSHOT_ID}
  - raw/html/${SNAPSHOT_ID}.md
  - ghost-token
updated_at: 2026-11-02
---

# Alpha

Revenue concept linking [[Beta]] and the missing [[Ghost Page]].

\`\`\`
[[Beta]] stays fenced
\`\`\`
`,
    );
    writeFileSync(
        join(contentDir, 'entities/beta.md'),
        `---
title: Beta
type: entity
sources:
  - id: ${SNAPSHOT_ID}
    uri: raw/html/${SNAPSHOT_ID}.md
    snapshotId: ${SNAPSHOT_ID}
---

# Beta

Entity back to [[Alpha]].
`,
    );
    writeFileSync(
        join(contentDir, 'drafts/guarded.md'),
        `---
title: Guarded Draft
type: concept
sources: []
user_edited: true
---

# Guarded Draft

Human prose linking [[Alpha]].
`,
    );
    writeFileSync(
        join(contentDir, 'index.md'),
        `# Index

- [[Alpha]] — revenue concept
- [[Beta]] — entity
`,
    );
    writeFileSync(join(contentDir, 'computations/revenue.md'), COMPUTATION_PAGE);
    return { vault, contentDir, snapshotFile };
}

describe('kk wiki migrate-okf dogfood E2E (task 0491)', () => {
    it('migrates a legacy vault losslessly and keeps every reader working', async () => {
        const { vault, contentDir, snapshotFile } = legacyWorkspace();
        const guardedBytes = readFileSync(join(contentDir, 'drafts/guarded.md'), 'utf8');

        // Pre-migration expectations: the guarded, structured and computation pages already index.
        const preIndex = await buildVaultIndex(contentDir);
        expect(preIndex.pages.map((page) => page.path).sort()).toEqual([
            'computations/revenue.md',
            'drafts/guarded.md',
            'entities/beta.md',
        ]);
        const preQuery = await runQuery({ cwd: vault, env: {}, value: 'Beta', json: true });
        const preHits = (preQuery.payload as { hits: { path: string }[] }).hits.map((hit) => hit.path);
        expect(preHits).toContain('entities/beta.md');

        // 1. Dry-run: plans, refuses, warns, writes nothing.
        const dry = await runMigrateOkf({ cwd: vault, env: {}, json: true });
        expect(dry.code).toBe(0);
        const plan = dry.payload as MigrateOkfReport;
        expect(plan.applied).toBe(false);
        expect(plan.changed).toEqual([]);
        expect(plan.planned.map((entry) => entry.path)).toEqual(['concepts/alpha.md', 'entities/beta.md', 'index.md']);
        expect(plan.refused).toEqual(['drafts/guarded.md']);
        expect(plan.warnings).toEqual([
            "concepts/alpha.md: unresolved source 'ghost-token' kept",
            "concepts/alpha.md:3: unresolved wikilink 'Ghost Page' kept",
        ]);
        expect(await Bun.file(join(vault, '.kk')).exists()).toBe(false);
        printMigrateOkfOutcome(dry, false);

        // 2. Apply: one recovery operation, guarded page byte-identical, fence untouched.
        const applied = await runMigrateOkf({ cwd: vault, env: {}, apply: true, json: true });
        expect(applied.code).toBe(0);
        const report = applied.payload as MigrateOkfReport;
        expect(report.applied).toBe(true);
        expect(report.changed.sort()).toEqual(['concepts/alpha.md', 'entities/beta.md', 'index.md']);
        expect(report.operationId).toBeString();
        expect(readFileSync(join(contentDir, 'drafts/guarded.md'), 'utf8')).toBe(guardedBytes);
        printMigrateOkfOutcome(applied, false);

        // 3. Idempotent: a third run plans nothing.
        const third = await runMigrateOkf({ cwd: vault, env: {}, apply: true, json: true });
        expect((third.payload as MigrateOkfReport).planned).toEqual([]);

        // 4. Content survives: title, source tokens (incl. the unresolved one) and body links.
        const alphaText = readFileSync(join(contentDir, 'concepts/alpha.md'), 'utf8');
        const alpha = parseFrontmatter(alphaText);
        expect(alpha.data.title).toBe('Alpha');
        expect(alpha.data.updated_at).toBe('2026-11-02');
        expect(alpha.data.sources).toEqual([
            { id: SNAPSHOT_ID, uri: `raw/html/${SNAPSHOT_ID}.md`, snapshotId: SNAPSHOT_ID },
            { id: SNAPSHOT_ID, uri: `raw/html/${SNAPSHOT_ID}.md`, snapshotId: SNAPSHOT_ID },
            { id: 'ghost-token', uri: 'ghost-token' },
        ]);
        expect(alphaText).toContain('[Beta](../entities/beta.md)');
        expect(alphaText).toContain('[[Ghost Page]]');
        expect(alphaText).toContain('```\n[[Beta]] stays fenced\n```');

        // 5. Hot path: no format defect survives; only the deliberate unresolved items report.
        const lint = await runLint({ cwd: vault, env: {}, json: true });
        const findings = (lint.payload as { findings: { code: string; path: string; line: number }[] }).findings;
        expect(
            findings
                .filter((finding) =>
                    ['broken-link', 'invalid-frontmatter', 'missing-frontmatter'].includes(finding.code),
                )
                .map((finding) => `${finding.path}:${finding.code}`),
        ).toEqual([]);
        // Two deliberate leftovers: the kept unresolved wikilink, and the refused guarded page.
        expect(findings.filter((finding) => finding.code === 'legacy-format').map((f) => f.path)).toEqual([
            'concepts/alpha.md',
            'drafts/guarded.md',
        ]);
        expect(findings.filter((finding) => finding.code === 'dead-source').map((f) => f.path)).toEqual([
            'concepts/alpha.md',
        ]);

        // 6. Backlink set and index membership match the post-migration graph.
        const index = await buildVaultIndex(contentDir);
        expect(index.pages.map((page) => page.path).sort()).toEqual([
            'computations/revenue.md',
            'concepts/alpha.md',
            'drafts/guarded.md',
            'entities/beta.md',
        ]);
        expect(index.backlinks?.get('concepts/alpha.md')).toEqual(['entities/beta.md', 'index.md']);
        expect(index.backlinks?.get('entities/beta.md')).toEqual(['concepts/alpha.md', 'index.md']);

        // 7. Readers: query and context return the same pages, now with the migrated neighbour.
        const query = await runQuery({ cwd: vault, env: {}, value: 'revenue concept', json: true });
        expect((query.payload as { hits: { path: string }[] }).hits.map((hit) => hit.path)).toContain(
            'concepts/alpha.md',
        );
        const context = await runContext({ cwd: vault, env: {}, value: 'beta', json: true });
        const packed = context.payload as { pages: string[]; markdown: string };
        expect(packed.pages).toContain('entities/beta.md');
        expect(packed.pages).toContain('concepts/alpha.md');

        // 8. gc (dry) still sees the snapshot as referenced.
        const gc = await runGc({ cwd: vault, env: {}, json: true });
        expect(gc.code).toBe(0);
        const gcPlan = (gc.payload as { plan: { delete: string[]; keep: string[] } }).plan;
        expect(gcPlan.keep.map((entry) => entry.replace(vault, ''))).toContain(`/raw/html/${SNAPSHOT_ID}.md`);
        expect(gcPlan.delete).toEqual([]);
        expect(await Bun.file(snapshotFile).exists()).toBe(true);

        // 9. export-okf succeeds over the migrated vault.
        const outDir = tempDir('kk-dogfood-migrate-export-');
        const exported = await runExportOkf({ cwd: vault, env: {}, target: outDir, json: true });
        expect(exported.code).toBe(0);
        expect((exported.payload as { exported: string[] }).exported).toContain('concepts/alpha.md');

        // 10. The Board lists and opens the computation page from the migrated index.
        const reader = createWikiBoardReader({
            vaults: [{ id: 'main', name: 'Main Vault', root: vault, contentDir }],
        });
        const pagesRes = await reader.handleRequest(new Request('http://localhost/api/wiki/vaults/main/pages'));
        expect(pagesRes?.status).toBe(200);
        const pages = (await pagesRes?.json()) as { items: { path: string }[] };
        expect(pages.items.map((item) => item.path)).toContain('computations/revenue.md');

        const pageRes = await reader.handleRequest(
            new Request('http://localhost/api/wiki/vaults/main/page?path=computations/revenue.md'),
        );
        expect(pageRes?.status).toBe(200);
        const detail = (await pageRes?.json()) as { type: string; computation?: { status: string } };
        expect(detail.type).toBe('Attested Computation');
        expect(detail.computation?.status).toBe('stable');
    });
});
