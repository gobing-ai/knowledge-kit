import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MigrateOkfReport } from '@gobing-ai/kk-wiki';
import { createNodeFileSystem, type FileSystem } from '@gobing-ai/ts-runtime';
import { printMigrateOkfOutcome, runMigrateOkf } from '../../src/wiki/migrate-okf';

const dirs: string[] = [];
function tempDir(prefix: string): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
    dirs.push(dir);
    return dir;
}
afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

const SNAPSHOT_ID = 'feedfacecafebeef';

/** A legacy vault laid out the way `kk.config.json` defaults resolve it. */
function legacyVault(): string {
    const vault = tempDir('kk-cli-migrate-');
    mkdirSync(join(vault, 'raw/html'), { recursive: true });
    mkdirSync(join(vault, 'content/concepts'), { recursive: true });
    writeFileSync(
        join(vault, 'raw/html', `${SNAPSHOT_ID}.md`),
        `---\ntitle: Doc\nsource_type: html\nsource_uri: https://example.com/doc\ningested_at: 2026-11-01T00:00:00Z\n---\n\nBody.\n`,
    );
    writeFileSync(
        join(vault, 'content/concepts/alpha.md'),
        `---
title: Alpha
type: concept
sources:
  - ${SNAPSHOT_ID}
  - ghost-token
---

# Alpha

See [[Beta]].
`,
    );
    writeFileSync(
        join(vault, 'content/concepts/beta.md'),
        `---
title: Beta
type: concept
sources: []
user_edited: true
---

# Beta

Guarded, points at [[Alpha]].
`,
    );
    return vault;
}

describe('kk wiki migrate-okf (CLI, task 0491)', () => {
    it('plans by default, applies on request and reports the guarded page', async () => {
        const vault = legacyVault();

        const dry = await runMigrateOkf({ cwd: vault, env: {}, json: true });
        expect(dry).toMatchObject({ ok: true, code: 0 });
        const planned = dry.payload as MigrateOkfReport;
        expect(planned.applied).toBe(false);
        expect(planned.planned.map((plan) => plan.path)).toEqual(['concepts/alpha.md']);
        expect(planned.refused).toEqual(['concepts/beta.md']);
        expect(planned.warnings).toEqual(["concepts/alpha.md: unresolved source 'ghost-token' kept"]);
        expect(await Bun.file(join(vault, '.kk')).exists()).toBe(false);

        const applied = await runMigrateOkf({ cwd: vault, env: {}, apply: true, json: true });
        expect(applied.code).toBe(0);
        const report = applied.payload as MigrateOkfReport;
        expect(report.applied).toBe(true);
        expect(report.changed).toEqual(['concepts/alpha.md']);
        expect(report.operationId).toBeString();
        expect(readFileSync(join(vault, 'content/concepts/alpha.md'), 'utf8')).toContain(
            `- id: ${SNAPSHOT_ID}\n    uri: raw/html/${SNAPSHOT_ID}.md`,
        );

        printMigrateOkfOutcome(dry, false);
        printMigrateOkfOutcome(applied, false);
        printMigrateOkfOutcome(applied, true);
    });

    it('migrates the guarded page with includeUserEdited and honours the vault override', async () => {
        const vault = legacyVault();

        const outcome = await runMigrateOkf({
            cwd: tempDir('kk-cli-migrate-cwd-'),
            env: {},
            vault,
            apply: true,
            includeUserEdited: true,
        });

        expect(outcome.code).toBe(0);
        const report = outcome.payload as MigrateOkfReport;
        expect(report.refused).toEqual([]);
        expect(report.changed.sort()).toEqual(['concepts/alpha.md', 'concepts/beta.md']);
    });

    it('exits 1 on a vault-config error', async () => {
        const empty = tempDir('kk-cli-migrate-empty-');

        const outcome = await runMigrateOkf({ cwd: empty, env: {} });

        expect(outcome).toMatchObject({ ok: false, code: 1 });
        expect((outcome.payload as { error: string }).error).toContain('wiki content directory not found');
        printMigrateOkfOutcome(outcome, false);
    });

    it('exits 1 on a conflict, naming the paths, the operationId and the recover command', async () => {
        const vault = legacyVault();
        const base = createNodeFileSystem();
        let drifted = false;
        const drifting: FileSystem = {
            ...base,
            readFile: (path: string) => {
                const text = base.readFile(path) as string;
                if (!drifted && path.endsWith('concepts/alpha.md')) {
                    drifted = true;
                    writeFileSync(path, `${text}\nconcurrent edit\n`);
                }
                return text;
            },
        };

        const outcome = await runMigrateOkf({ cwd: vault, env: {}, apply: true, fileSystem: drifting });

        expect(outcome).toMatchObject({ ok: false, code: 1 });
        const payload = outcome.payload as { error: string; operationId?: string; conflicts?: string[] };
        expect(payload.conflicts).toEqual(['concepts/alpha.md']);
        expect(payload.operationId).toBeString();
        expect(payload.error).toContain('kk wiki recover');
        expect(payload.error).toContain('concepts/alpha.md');
        printMigrateOkfOutcome(outcome, false);
        printMigrateOkfOutcome(outcome, true);
    });
});
