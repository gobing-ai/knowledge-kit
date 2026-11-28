import { describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveAbsoluteWorksDir, resolveWorksDir } from '../src/works-dir';

/**
 * The managed works root (D91 0456): `KK_WORKS_DIR` > config `works_dir` > `<cwd>/.works`, and the
 * absolute form the plugin invocation boundary hands every child.
 */
describe('resolveWorksDir / resolveAbsoluteWorksDir', () => {
    const withEnv = async (
        fn: (dir: string) => Promise<void>,
        env: { works?: string | undefined; config?: string | undefined } = {},
    ): Promise<void> => {
        const dir = mkdtempSync(join(tmpdir(), 'kk-works-dir-'));
        const previous = { works: process.env.KK_WORKS_DIR, config: process.env.KK_CONFIG };
        const previousCwd = process.cwd();
        try {
            if (env.works === undefined) delete process.env.KK_WORKS_DIR;
            else process.env.KK_WORKS_DIR = env.works;
            if (env.config === undefined) delete process.env.KK_CONFIG;
            else process.env.KK_CONFIG = env.config;
            await fn(dir);
        } finally {
            process.chdir(previousCwd);
            if (previous.works === undefined) delete process.env.KK_WORKS_DIR;
            else process.env.KK_WORKS_DIR = previous.works;
            if (previous.config === undefined) delete process.env.KK_CONFIG;
            else process.env.KK_CONFIG = previous.config;
            rmSync(dir, { recursive: true, force: true });
        }
    };

    it('prefers KK_WORKS_DIR, then config works_dir, then the cwd-relative default', async () => {
        await withEnv(
            async () => {
                // An explicit env value is returned verbatim; canonicalization happens at the boundary.
                expect(resolveWorksDir()).toBe('pinned');
            },
            { works: 'pinned' },
        );

        await withEnv(
            async (dir) => {
                writeFileSync(join(dir, 'kk.yaml'), 'works_dir: from-config\n');
                process.env.KK_CONFIG = join(dir, 'kk.yaml');
                expect(resolveWorksDir()).toBe('from-config');
            },
            { config: '' },
        );

        await withEnv(async (dir) => {
            process.chdir(dir);
            // Pin an absent config: this machine's operator config names a real works_dir, and the
            // compiled default only wins when no layer above it answers.
            process.env.KK_CONFIG = join(dir, 'absent.yaml');
            expect(resolveWorksDir()).toBe(join(process.cwd(), '.works'));
        });
    });

    it('falls through to the default on an unreadable config', async () => {
        await withEnv(async (dir) => {
            process.chdir(dir);
            writeFileSync(join(dir, 'broken.yaml'), 'works_dir: {unclosed\n');
            process.env.KK_CONFIG = join(dir, 'broken.yaml');
            expect(resolveWorksDir()).toBe(join(process.cwd(), '.works'));
        });
    });

    it('returns an absolute root resolved at the invoking cwd', async () => {
        await withEnv(async (dir) => {
            process.chdir(dir);
            process.env.KK_CONFIG = join(dir, 'absent.yaml');
            const cwd = process.cwd();
            expect(resolveAbsoluteWorksDir()).toBe(join(cwd, '.works'));
            process.env.KK_WORKS_DIR = join(cwd, 'nested', 'works');
            expect(resolveAbsoluteWorksDir()).toBe(join(cwd, 'nested', 'works'));
            // A relative value is canonicalized against the invocation root, never left relative.
            process.env.KK_WORKS_DIR = 'relative';
            expect(resolveAbsoluteWorksDir()).toBe(join(process.cwd(), 'relative'));
        });
    });
});
