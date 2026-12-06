import { describe, expect, it } from 'bun:test';
import { join, resolve } from 'node:path';
import { resolveDeskRoots } from '../../src/desk/roots';

describe('resolveDeskRoots', () => {
    it('puts the disposable half under <works>/kk-desk and keeps the config path', () => {
        const roots = resolveDeskRoots('/tmp/kk/config.yaml', '/tmp/works');
        expect(roots.worksDir).toBe(resolve('/tmp/works'));
        expect(roots.root).toBe(join(resolve('/tmp/works'), 'kk-desk'));
        expect(roots.dbPath).toBe(join(roots.root, 'desk.db'));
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
});
