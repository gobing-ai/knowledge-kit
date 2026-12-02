import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runCapture } from '../src/wiki/inputs';

const tempDirs: string[] = [];

function setupWorkspace(): { cwd: string; vault: string } {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-cli-cap-file-')));
    tempDirs.push(dir);
    const vault = join(dir, 'vault');
    mkdirSync(join(vault, 'content'), { recursive: true });
    writeFileSync(join(dir, 'kk.config.json'), JSON.stringify({ wiki: { root: vault } }));
    return { cwd: dir, vault };
}

afterEach(() => {
    while (tempDirs.length > 0) {
        const dir = tempDirs.pop();
        if (dir) rmSync(dir, { recursive: true, force: true });
    }
});

describe('kk wiki capture --type file (task 0482)', () => {
    test('captures a regular local file and rejects symlinks, directories, and binary stdin', async () => {
        const { cwd } = setupWorkspace();
        const notePath = join(cwd, 'sample.md');
        writeFileSync(notePath, '# Sample\n\nBody.\n');

        const ok = await runCapture({ cwd, source: notePath, type: 'file', json: true });
        expect(ok.ok).toBe(true);
        expect(ok.code).toBe(0);

        const symPath = join(cwd, 'link.md');
        symlinkSync(notePath, symPath);
        const symRes = await runCapture({ cwd, source: symPath, type: 'file', json: true });
        expect(symRes.ok).toBe(false);

        const dirPath = join(cwd, 'subdir');
        mkdirSync(dirPath);
        const dirRes = await runCapture({ cwd, source: dirPath, type: 'file', json: true });
        expect(dirRes.ok).toBe(false);

        const stdinRes = await runCapture({ cwd, source: '-', type: 'file', json: true });
        expect(stdinRes.ok).toBe(false);
        expect(stdinRes.code).toBe(2);
    });

    test('wiki-normalize stage passes through URL/text inputs and reports capability.unavailable for unimplemented file kinds', async () => {
        const { cwd, vault } = setupWorkspace();
        const urlCap = await runCapture({ cwd, source: 'https://example.com/a', type: 'url', json: true });
        expect(urlCap.ok).toBe(true);
        const urlId = (urlCap.payload as { inputId: string }).inputId;

        const stageScript = join(
            import.meta.dir,
            '..',
            '..',
            '..',
            'plugins',
            'kk',
            'scripts',
            'kk-workflow-stages.ts',
        );
        const passProc = Bun.spawnSync(['bun', stageScript, 'wiki-normalize', vault, urlId], {
            stdout: 'pipe',
            stderr: 'pipe',
        });
        expect(passProc.exitCode).toBe(0);

        const wavPath = join(cwd, 'sample.wav');
        writeFileSync(wavPath, Buffer.from('524946462400000057415645666d7420', 'hex'));
        const fileCap = await runCapture({ cwd, source: wavPath, type: 'file', json: true });
        const fileId = (fileCap.payload as { inputId: string }).inputId;

        const failProc = Bun.spawnSync(['bun', stageScript, 'wiki-normalize', vault, fileId], {
            stdout: 'pipe',
            stderr: 'pipe',
        });
        expect(failProc.exitCode).not.toBe(0);
        const errOut = new TextDecoder().decode(failProc.stderr) + new TextDecoder().decode(failProc.stdout);
        expect(errOut).toContain('capability.unavailable');
    });
});
