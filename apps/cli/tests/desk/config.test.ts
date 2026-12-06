import { afterAll, describe, expect, it } from 'bun:test';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';
import { deskPaths } from '../../src/board/desk';
import { readDeskConfig, upsertDeskRule, writeDeskStyles } from '../../src/desk/config';

const fs = createNodeFileSystem();
const dirs: string[] = [];

function tempDir(): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-desk-config-')));
    dirs.push(dir);
    return dir;
}

afterAll(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('kk-desk durable config split (R1)', () => {
    it('keeps voice cards and rules under the config dir, never in the works root', async () => {
        const projectPath = tempDir();
        const configPath = join(projectPath, 'config.yaml');
        const worksDir = join(projectPath, '.works');
        expect(deskPaths(worksDir).db.endsWith('kk-desk/desk.db')).toBe(true);

        await writeDeskStyles(fs, configPath, [
            { id: 'my-voice', name: 'My voice', locale: 'zh-CN', tone: 'plain', directives: ['short'], builtin: false },
        ]);
        await upsertDeskRule(fs, configPath, { id: 'rule-1', text: 'Avoid em dashes', active: true });

        const config = await readDeskConfig(fs, configPath);
        expect(config.styles.some((card) => card.id === 'my-voice')).toBe(true);
        expect(config.rules).toEqual([{ id: 'rule-1', text: 'Avoid em dashes', active: true }]);
        expect(await fs.exists(join(worksDir, 'kk-desk', 'styles.json'))).toBe(false);
        expect(await fs.exists(join(configPath.replace(/config\.yaml$/, 'desk'), 'styles.json'))).toBe(true);
    });

    it('fails loudly on a malformed durable file instead of silently dropping the voice', async () => {
        const configPath = join(tempDir(), 'config.yaml');
        await fs.ensureDir(join(configPath.replace(/config\.yaml$/, 'desk')));
        await fs.writeFile(join(configPath.replace(/config\.yaml$/, 'desk'), 'rules.json'), '{ not json');
        await expect(readDeskConfig(fs, configPath)).rejects.toThrow(/kk\.desk\.config\.invalid/);

        await fs.writeFile(join(configPath.replace(/config\.yaml$/, 'desk'), 'rules.json'), '{"rules":[{"id":"x"}]}');
        await expect(readDeskConfig(fs, configPath)).rejects.toThrow(/kk\.desk\.config\.invalid/);
    });
});
