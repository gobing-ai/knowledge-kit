import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNodeFileSystem, type FileSystem } from '@gobing-ai/ts-runtime';
import { MigrateOkfConflictError, migrateVaultToOkf } from '../src/migrate-okf';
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

interface Fixture {
    vaultRoot: string;
    contentDir: string;
    rawDir: string;
    snapshotId: string;
}

const SNAPSHOT_ID = 'abc123def4567890';

/** A legacy vault: flat sources, wikilinks, a guarded page, a compiled index and an I5 page. */
function legacyVault(): Fixture {
    const vaultRoot = tempDir('kk-migrate-vault-');
    const contentDir = join(vaultRoot, 'content');
    const rawDir = join(vaultRoot, 'raw');
    mkdirSync(join(rawDir, 'html'), { recursive: true });
    mkdirSync(join(contentDir, 'concepts'), { recursive: true });
    mkdirSync(join(contentDir, 'entities'), { recursive: true });
    mkdirSync(join(contentDir, 'drafts'), { recursive: true });
    mkdirSync(join(contentDir, 'computations'), { recursive: true });

    writeFileSync(
        join(rawDir, 'html', `${SNAPSHOT_ID}.md`),
        `---\ntitle: Source Doc\nsource_type: html\nsource_uri: https://example.com/doc\ningested_at: 2026-11-01T00:00:00Z\n---\n\nSource body.\n`,
    );
    writeFileSync(
        join(contentDir, 'concepts/alpha.md'),
        `---
title: Alpha
type: concept
tags: [core]
aliases: [first-note, 42]
sources:
  - ${SNAPSHOT_ID}
  - raw/html/${SNAPSHOT_ID}.md
  - https://example.com/external
  - ghost-token
updated_at: 2026-11-02
x-custom: keep-me
---

# Alpha

Links [Beta](../entities/beta.md) and [[Beta]] and [[Beta|the beta page]] and [[ghost-target]].

\`\`\`
[[Beta]]
\`\`\`

Inline \`[[Beta]]\` stays code. Anchor [[Alpha#Section A]] and empty [[#Section]].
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
---

# Beta

Back to [[first-note]] and [[/concepts/alpha.md]] and [[../concepts/alpha.md]] and the [[index]].
`,
    );
    writeFileSync(
        join(contentDir, 'drafts/notes.md'),
        `---
title: Guarded Notes
type: concept
sources:
  - ${SNAPSHOT_ID}
user_edited: true
---

# Notes

[[Beta]] stays until --include-user-edited.
`,
    );
    writeFileSync(
        join(contentDir, 'concepts/odd.md'),
        `---
title: Odd Legacy
type: concept
tags: legacy
sources:
  - ghost-token
---

# Odd

Body stays.
`,
    );
    // Legal YAML, rejected by the schema (no `type`): a column-0 `sources:` sequence holding a URL
    // token, which PyYAML/yq write by default and `spliceSources` must not read as a new key.
    writeFileSync(
        join(contentDir, 'concepts/untyped.md'),
        `---
title: Untyped
sources:
- https://example.com/doc
- ${SNAPSHOT_ID}
---

Untyped body.
`,
    );
    writeFileSync(
        join(contentDir, 'index.md'),
        `# Compiled Index

- [[Alpha]] — entry point
- [Beta](../entities/beta.md) — already relative
`,
    );
    writeFileSync(join(contentDir, 'MAP.md'), '# Map\n\n- [[Alpha]]\n');
    writeFileSync(
        join(contentDir, 'computations/sum.md'),
        `---
title: Sum Revenue
type: Attested Computation
status: stable
runtime: kk-builtin-v1
sources:
  - id: sales
    uri: kk://wiki/inputs/in_1
---

# Computation

Body.
`,
    );
    return { vaultRoot, contentDir, rawDir, snapshotId: SNAPSHOT_ID };
}

function snapshot(contentDir: string, files: string[]): Record<string, string> {
    const out: Record<string, string> = {};
    for (const file of files) out[file] = readFileSync(join(contentDir, file), 'utf8');
    return out;
}

const ALL_FILES = [
    'concepts/alpha.md',
    'concepts/odd.md',
    'entities/beta.md',
    'drafts/notes.md',
    'index.md',
    'MAP.md',
    'computations/sum.md',
];

describe('migrateVaultToOkf (task 0491)', () => {
    it('dry-run plans conversions, refuses user_edited pages and writes nothing', async () => {
        const { vaultRoot, contentDir, rawDir } = legacyVault();
        const before = snapshot(contentDir, ALL_FILES);

        const report = await migrateVaultToOkf({ vaultRoot, contentDir, rawDir });

        expect(report.applied).toBe(false);
        expect(report.changed).toEqual([]);
        expect(report.planned.map((plan) => plan.path)).toEqual([
            'MAP.md',
            'concepts/alpha.md',
            'concepts/odd.md',
            'concepts/untyped.md',
            'entities/beta.md',
            'index.md',
        ]);
        expect(report.planned.find((plan) => plan.path === 'concepts/alpha.md')).toEqual({
            path: 'concepts/alpha.md',
            sourcesConverted: 4,
            linksConverted: 3,
        });
        expect(report.refused).toEqual(['drafts/notes.md']);
        expect(report.warnings).toEqual([
            "concepts/alpha.md: unresolved source 'https://example.com/external' kept",
            "concepts/alpha.md: unresolved source 'ghost-token' kept",
            "concepts/alpha.md:3: unresolved wikilink 'ghost-target' kept",
            "concepts/alpha.md:9: unresolved wikilink '#Section' kept",
            "concepts/odd.md: unresolved source 'ghost-token' kept",
            "concepts/untyped.md: unresolved source 'https://example.com/doc' kept",
        ]);
        // No lock, no manifest, no byte changed.
        expect(await Bun.file(join(vaultRoot, '.kk')).exists()).toBe(false);
        expect(snapshot(contentDir, ALL_FILES)).toEqual(before);
    });

    it('apply writes through one recovery operation, keeps guarded bytes and is idempotent', async () => {
        const { vaultRoot, contentDir, rawDir, snapshotId } = legacyVault();

        const report = await migrateVaultToOkf({ vaultRoot, contentDir, rawDir, apply: true });

        expect(report.applied).toBe(true);
        expect(report.changed.sort()).toEqual([
            'MAP.md',
            'concepts/alpha.md',
            'concepts/odd.md',
            'concepts/untyped.md',
            'entities/beta.md',
            'index.md',
        ]);
        expect(report.operationId).toBeString();

        const manifest = JSON.parse(
            readFileSync(join(vaultRoot, '.kk/wiki/operations', report.operationId ?? '', 'manifest.json'), 'utf8'),
        ) as { kind: string; status: string; targets: { path: string }[] };
        expect(manifest.kind).toBe('migrate-okf');
        expect(manifest.status).toBe('completed');
        expect(manifest.targets.map((target) => target.path).sort()).toEqual(report.changed);

        const alpha = readFileSync(join(contentDir, 'concepts/alpha.md'), 'utf8');
        const parsed = parseFrontmatter(alpha);
        expect(parsed.data.sources).toEqual([
            { id: snapshotId, uri: `raw/html/${snapshotId}.md`, snapshotId },
            { id: snapshotId, uri: `raw/html/${snapshotId}.md`, snapshotId },
            { id: 'https://example.com/external', uri: 'https://example.com/external' },
            { id: 'ghost-token', uri: 'ghost-token' },
        ]);
        // `updated_at` untouched, unknown extension keys preserved, fences and inline code intact.
        expect(parsed.data.updated_at).toBe('2026-11-02');
        expect(parsed.data['x-custom']).toBe('keep-me');
        expect(alpha).toContain('[Beta](../entities/beta.md) and [Beta](../entities/beta.md)');
        expect(alpha).toContain('[[Beta]]\n```');
        expect(alpha).toContain('Inline `[[Beta]]` stays code.');
        expect(alpha).toContain('[Alpha](./alpha.md#Section%20A)');
        expect(alpha).toContain('[[ghost-target]]');

        const beta = readFileSync(join(contentDir, 'entities/beta.md'), 'utf8');
        expect(beta).toContain(
            'Back to [Alpha](../concepts/alpha.md) and [Alpha](../concepts/alpha.md) and [Alpha](../concepts/alpha.md)',
        );
        expect(beta).toContain('[index.md](../index.md)');

        // Invalid-schema page: only the `sources` block is spliced; every other byte survives.
        const odd = readFileSync(join(contentDir, 'concepts/odd.md'), 'utf8');
        expect(odd).toContain('tags: legacy');
        expect(odd).toContain('sources:\n  - id: ghost-token\n    uri: ghost-token');
        expect(odd).toContain('# Odd\n\nBody stays.');

        // A column-0 `sources:` sequence holding a URL token splices cleanly: the page still parses and
        // provenance arrives as structured refs instead of corrupt YAML.
        const untyped = readFileSync(join(contentDir, 'concepts/untyped.md'), 'utf8');
        const untypedParsed = parseFrontmatter(untyped);
        expect(untypedParsed.errors).toEqual([]);
        expect(untypedParsed.data.sources).toEqual([
            { id: 'https://example.com/doc', uri: 'https://example.com/doc' },
            { id: snapshotId, uri: `raw/html/${snapshotId}.md`, snapshotId },
        ]);
        expect(untyped).toContain('Untyped body.');

        // Guarded page untouched; reserved docs rewritten in place.
        expect(readFileSync(join(contentDir, 'drafts/notes.md'), 'utf8')).toContain('[[Beta]] stays');
        expect(readFileSync(join(contentDir, 'index.md'), 'utf8')).toBe(
            '# Compiled Index\n\n- [Alpha](./concepts/alpha.md) — entry point\n- [Beta](../entities/beta.md) — already relative\n',
        );
        expect(readFileSync(join(contentDir, 'MAP.md'), 'utf8')).toBe('# Map\n\n- [Alpha](./concepts/alpha.md)\n');

        // Idempotent: a second run plans nothing and opens no second operation.
        const again = await migrateVaultToOkf({ vaultRoot, contentDir, rawDir, apply: true });
        expect(again.planned).toEqual([]);
        expect(again.changed).toEqual([]);
        expect(again.applied).toBe(false);
    });

    it('includeUserEdited migrates the guarded page', async () => {
        const { vaultRoot, contentDir, rawDir } = legacyVault();

        const report = await migrateVaultToOkf({
            vaultRoot,
            contentDir,
            rawDir,
            apply: true,
            includeUserEdited: true,
        });

        expect(report.refused).toEqual([]);
        expect(report.changed).toContain('drafts/notes.md');
        const notes = readFileSync(join(contentDir, 'drafts/notes.md'), 'utf8');
        expect(notes).toContain('[Beta](../entities/beta.md) stays until --include-user-edited.');
        expect(notes).toContain('user_edited: true');
    });

    it('a preimage changed after planning fails with the operation id and recover hint', async () => {
        const { vaultRoot, contentDir, rawDir } = legacyVault();
        const base = createNodeFileSystem();
        let drifted = false;
        const drifting: FileSystem = {
            ...base,
            readFile: (path: string) => {
                const text = base.readFile(path) as string;
                if (!drifted && path.endsWith('concepts/odd.md')) {
                    drifted = true;
                    writeFileSync(path, `${text}\nforeign edit\n`);
                }
                return text;
            },
        };

        const error = await migrateVaultToOkf({
            vaultRoot,
            contentDir,
            rawDir,
            apply: true,
            fileSystem: drifting,
        }).then(
            () => undefined,
            (thrown: unknown) => thrown,
        );

        expect(error).toBeInstanceOf(MigrateOkfConflictError);
        const conflict = error as MigrateOkfConflictError;
        expect(conflict.conflicts).toEqual(['concepts/odd.md']);
        expect(conflict.operationId).toBeString();
        expect(conflict.message).toContain('kk wiki recover');
        // The conflicting write never landed.
        expect(readFileSync(join(contentDir, 'concepts/odd.md'), 'utf8')).toContain('foreign edit');
    });

    it('migrates a vault that holds no legacy syntax as a no-op', async () => {
        const { vaultRoot, contentDir, rawDir } = legacyVault();
        await migrateVaultToOkf({ vaultRoot, contentDir, rawDir, apply: true });

        const report = await migrateVaultToOkf({ vaultRoot, contentDir, rawDir });

        expect(report).toEqual({
            planned: [],
            refused: ['drafts/notes.md'],
            warnings: [
                "concepts/alpha.md:3: unresolved wikilink 'ghost-target' kept",
                "concepts/alpha.md:9: unresolved wikilink '#Section' kept",
            ],
            applied: false,
            changed: [],
        });
    });
});
