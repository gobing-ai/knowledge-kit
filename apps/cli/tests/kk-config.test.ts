import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readConfig } from '../src/kk-config';

const roots: string[] = [];

afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function configFile(content?: string): string {
    const root = mkdtempSync(join(tmpdir(), 'kk-config-'));
    roots.push(root);
    const path = join(root, 'config.yaml');
    if (content !== undefined) writeFileSync(path, content);
    return path;
}

describe('readConfig', () => {
    it('uses defaults only when the file does not exist', async () => {
        expect(await readConfig(configFile())).toEqual({});
    });

    it('keeps the raw keys the operator set', async () => {
        const path = configFile('works_dir: /tmp/works\nimage_routes:\n  cover:\n    provider: minimax\n');
        expect((await readConfig(path)) as unknown).toEqual({
            works_dir: '/tmp/works',
            image_routes: { cover: { provider: 'minimax' } },
        });
    });

    it.each([
        ['an empty file', ''],
        ['a list', '- works_dir\n'],
        ['a scalar', 'works_dir\n'],
        ['broken YAML', 'works_dir: [unclosed\n'],
    ])('refuses %s and names the path instead of falling back to defaults', async (_label, content) => {
        const path = configFile(content);
        await expect(readConfig(path)).rejects.toThrow(`cannot read config ${path}: `);
    });
});
