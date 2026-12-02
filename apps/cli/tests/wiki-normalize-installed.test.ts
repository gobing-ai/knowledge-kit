import { expect, test } from 'bun:test';
import {
    copyFileSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    realpathSync,
    rmSync,
    symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { captureWikiFile, readWikiEvents, reduceWikiInputs } from '@gobing-ai/kk-wiki';

// Failure list: private workspace imports leak into raw scripts; CLI import executes a command;
// packaged CLI drops runtime exports; normalization does not produce source-bound recovered evidence.
test('packaged raw normalizer uses its owning CLI bundle without private workspace packages', async () => {
    const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'kk-wiki-installed-normalizer-')));
    try {
        const packageRoot = join(scratch, 'package');
        const scripts = join(packageRoot, 'plugins/kk/scripts');
        mkdirSync(scripts, { recursive: true });
        mkdirSync(join(packageRoot, 'dist'), { recursive: true });
        copyFileSync(join(import.meta.dir, '../package.json'), join(packageRoot, 'package.json'));
        copyFileSync(join(import.meta.dir, '../dist/index.js'), join(packageRoot, 'dist/index.js'));
        for (const name of [
            'wiki-normalize-stages.ts',
            'wiki-normalize-document.ts',
            'wiki-normalize-audio.ts',
            'wiki-stage-runtime.ts',
        ]) {
            copyFileSync(join(import.meta.dir, '../../../plugins/kk/scripts', name), join(scripts, name));
        }
        for (const name of ['playwright', '@gobing-ai/ts-ai-decision']) {
            const source = dirname(Bun.resolveSync(`${name}/package.json`, resolve(import.meta.dir, '..')));
            const target = join(packageRoot, 'node_modules', name);
            mkdirSync(dirname(target), { recursive: true });
            symlinkSync(source, target, 'dir');
        }
        expect(existsSync(join(packageRoot, 'node_modules/@gobing-ai/kk-wiki'))).toBe(false);
        const vaultRoot = join(scratch, 'vault');
        mkdirSync(join(vaultRoot, 'content'), { recursive: true });
        const cap = await captureWikiFile({
            vaultRoot,
            displayName: 'source.md',
            bytes: (async function* () {
                yield Buffer.from('Installed bilingual evidence 中文');
            })(),
        });
        const child = Bun.spawn(
            [
                process.execPath,
                '-e',
                'const {runWikiNormalizeStage}=await import("./plugins/kk/scripts/wiki-normalize-stages.ts"); await runWikiNormalizeStage(process.argv.slice(1));',
                vaultRoot,
                cap.inputId,
            ],
            {
                cwd: packageRoot,
                env: { ...process.env, NODE_PATH: '', NODE_ENV: 'test' },
                stdout: 'pipe',
                stderr: 'pipe',
            },
        );
        const [exitCode, stdout, stderr] = await Promise.all([
            child.exited,
            new Response(child.stdout).text(),
            new Response(child.stderr).text(),
        ]);
        expect({ exitCode, stdout, stderr }).toEqual({ exitCode: 0, stdout: '', stderr: '' });
        const input = reduceWikiInputs((await readWikiEvents(vaultRoot)).events).get(cap.inputId);
        expect(input?.status).toBe('queued');
        const payload = JSON.parse(
            readFileSync(join(vaultRoot, 'raw/file', `${input?.latestSnapshotId}.json`), 'utf8'),
        );
        expect(payload.originalSha256).toBe(cap.manifest.sha256);
        expect(payload.text).toContain('中文');
    } finally {
        rmSync(scratch, { recursive: true, force: true });
    }
}, 30_000);
