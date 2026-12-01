import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { printOkfOutcome, runExportOkf, runImportOkf } from '../../src/wiki/okf';

const dirs: string[] = [];
function tempDir(prefix: string): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
    dirs.push(dir);
    return dir;
}
afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe('kk wiki import-okf / export-okf (CLI)', () => {
    it('stages, applies, and exports an OKF bundle through CLI handlers', async () => {
        const vault = tempDir('kk-cli-okf-vault-');
        const bundle = tempDir('kk-cli-okf-bundle-');
        const outDir = tempDir('kk-cli-okf-out-');
        mkdirSync(join(vault, 'content'), { recursive: true });
        writeFileSync(join(bundle, 'note.md'), '---\ntitle: Note\ntype: custom-note\n---\n\nBody.\n');

        const staged = await runImportOkf({ cwd: vault, env: {}, bundle, apply: false, json: true });
        expect(staged.code).toBe(0);
        const applied = await runImportOkf({ cwd: vault, env: {}, bundle, apply: true, json: true });
        expect(applied.code).toBe(0);
        const exported = await runExportOkf({ cwd: vault, env: {}, target: outDir, json: true });
        expect(exported.code).toBe(0);

        const badExport = await runExportOkf({ cwd: vault, env: {}, target: join(vault, 'content/sub') });
        expect(badExport.code).toBe(1);

        printOkfOutcome(staged, true);
        printOkfOutcome(staged, false);
        printOkfOutcome(applied, false);
        printOkfOutcome(exported, false);
        printOkfOutcome(badExport, false);
    });
});
