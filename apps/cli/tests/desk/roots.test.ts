import { describe, expect, it } from 'bun:test';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DEFAULT_DESK_IDEAS_ROOT, resolveDeskIdeasRoot, resolveDeskRoots } from '../../src/desk/roots';

function tempProject(): string {
    return realpathSync(mkdtempSync(join(tmpdir(), 'kk-desk-roots-')));
}

describe('resolveDeskRoots', () => {
    it('puts the disposable half under <works>/kk-desk and keeps the config path', () => {
        const roots = resolveDeskRoots('/tmp/kk/config.yaml', '/tmp/works');
        expect(roots.worksDir).toBe(resolve('/tmp/works'));
        expect(roots.root).toBe(join(resolve('/tmp/works'), 'kk-desk'));
        // G869: the store is the shared `<works>/kk.db`; the pre-merge file stays addressable.
        expect(roots.dbPath).toBe(join(roots.worksDir, 'kk.db'));
        expect(roots.legacyDbPath).toBe(join(roots.root, 'desk.db'));
        expect(roots.filesDir).toBe(join(roots.root, 'files'));
        expect(roots.articlesDir).toBe(join(roots.root, 'articles'));
        expect(roots.configPath).toBe('/tmp/kk/config.yaml');
    });

    it('falls back to the resolved works dir and config path when no override is given', () => {
        const roots = resolveDeskRoots();
        expect(roots.root.endsWith('kk-desk')).toBe(true);
        expect(roots.worksDir.length).toBeGreaterThan(0);
        expect(roots.configPath.length).toBeGreaterThan(0);
    });

    it('carries the durable ideas root and honours an explicit --desk-root', () => {
        const project = tempProject();
        try {
            const roots = resolveDeskRoots(
                join(project, 'config.yaml'),
                join(project, '.works'),
                join(project, 'vault'),
            );
            expect(roots.ideasRoot).toBe(join(project, 'vault'));
        } finally {
            rmSync(project, { recursive: true, force: true });
        }
    });
});

describe('resolveDeskIdeasRoot', () => {
    it('prefers --desk-root > KK_DESK_ROOT > config desk.root > the compiled default', () => {
        const project = tempProject();
        try {
            const configPath = join(project, 'config.yaml');
            writeFileSync(
                configPath,
                `works_dir: ${join(project, '.works')}\ndesk:\n  root: ${join(project, 'from-config')}\n`,
            );
            const worksDir = join(project, '.works');

            expect(resolveDeskIdeasRoot({ deskRoot: join(project, 'flag'), configPath, worksDir, env: {} })).toBe(
                join(project, 'flag'),
            );
            expect(resolveDeskIdeasRoot({ configPath, worksDir, env: { KK_DESK_ROOT: join(project, 'env') } })).toBe(
                join(project, 'env'),
            );
            expect(resolveDeskIdeasRoot({ configPath, worksDir, env: {} })).toBe(join(project, 'from-config'));
            expect(resolveDeskIdeasRoot({ configPath: join(project, 'absent.yaml'), worksDir, env: {} })).toBe(
                DEFAULT_DESK_IDEAS_ROOT,
            );
        } finally {
            rmSync(project, { recursive: true, force: true });
        }
    });

    it('refuses a root inside the disposable works dir unless a test opts in', () => {
        const project = tempProject();
        try {
            const worksDir = join(project, '.works');
            expect(() => resolveDeskIdeasRoot({ deskRoot: join(worksDir, 'ideas'), worksDir, env: {} })).toThrow(
                'lives inside the disposable works dir',
            );
            expect(
                resolveDeskIdeasRoot({
                    deskRoot: join(worksDir, 'ideas'),
                    worksDir,
                    env: {},
                    allowIdeasInWorksDir: true,
                }),
            ).toBe(join(worksDir, 'ideas'));
        } finally {
            rmSync(project, { recursive: true, force: true });
        }
    });
});
