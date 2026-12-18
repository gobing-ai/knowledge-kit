import { afterAll, describe, expect, it } from 'bun:test';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';
import { deskPaths } from '../../src/board/desk';
import {
    readDeskConfig,
    readDeskReadback,
    resolveDeskReadback,
    upsertDeskRule,
    writeDeskReadback,
    writeDeskStyles,
} from '../../src/desk/config';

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
        expect(deskPaths(worksDir).db).toBe(join(worksDir, 'kk.db'));
        expect(deskPaths(worksDir).legacyDb.endsWith('kk-desk/desk.db')).toBe(true);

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

    it('reads the readback sources beside the config, canonical-keyed and with plan paths anchored there', async () => {
        const configPath = join(tempDir(), 'config.yaml');
        expect(await readDeskReadback(fs, configPath)).toEqual({});

        const deskDir = join(configPath.replace(/config\.yaml$/, 'desk'));
        await fs.ensureDir(deskDir);
        await fs.writeFile(
            join(deskDir, 'readback.json'),
            JSON.stringify({
                botProfiles: { wechat: 'wechatmp-main' },
                plans: { xhs: 'plans/xhs.json', juejin: '/abs/juejin.json' },
                endpoints: { x: 'https://x.test/{handle}' },
            }),
        );
        expect(await readDeskReadback(fs, configPath)).toEqual({
            botProfiles: { wechatmp: 'wechatmp-main' },
            plans: { xhs: join(deskDir, 'plans/xhs.json'), juejin: '/abs/juejin.json' },
            endpoints: { x: 'https://x.test/{handle}' },
        });

        await fs.writeFile(join(deskDir, 'readback.json'), '{"plans":{"xhs":7}}');
        await expect(readDeskReadback(fs, configPath)).rejects.toThrow(/kk\.desk\.config\.invalid: readback\.json/);
        await fs.writeFile(join(deskDir, 'readback.json'), '{"endpoints":{"x":"ftp://x.test"}}');
        await expect(readDeskReadback(fs, configPath)).rejects.toThrow(/kk\.desk\.config\.invalid/);
    });

    it('writes readback.json with canonical keys and relative plan paths, and resolves the same projection', async () => {
        const configPath = join(tempDir(), 'config.yaml');
        const deskDir = join(configPath.replace(/config\.yaml$/, 'desk'));

        const resolved = await writeDeskReadback(fs, configPath, {
            botProfiles: { wechat: 'wechatmp-main' },
            plans: { 'xhs-pub': 'plans/xhs.json', juejin: '/abs/juejin.json' },
            endpoints: { x: 'https://x.test/{handle}' },
        });
        // The file keeps relative plans relative (the plans travel with readback.json) and canonical keys.
        const onDisk = JSON.parse(await fs.readFile(join(deskDir, 'readback.json'))) as Record<string, unknown>;
        expect(onDisk).toEqual({
            botProfiles: { wechatmp: 'wechatmp-main' },
            plans: { xhs: 'plans/xhs.json', juejin: '/abs/juejin.json' },
            endpoints: { x: 'https://x.test/{handle}' },
        });
        const anchored = {
            botProfiles: { wechatmp: 'wechatmp-main' },
            plans: { xhs: join(deskDir, 'plans/xhs.json'), juejin: '/abs/juejin.json' },
            endpoints: { x: 'https://x.test/{handle}' },
        };
        expect(resolved).toEqual(anchored);
        expect(await readDeskReadback(fs, configPath)).toEqual(anchored);
        expect(
            resolveDeskReadback(configPath, {
                plans: { wechat: 'plans/w.json' },
            }),
        ).toEqual({ plans: { wechatmp: join(deskDir, 'plans/w.json') } });
    });

    it('stores an anchored plan path under the desk dir back relative and round-trips cadence', async () => {
        const configPath = join(tempDir(), 'config.yaml');
        const deskDir = join(configPath.replace(/config\.yaml$/, 'desk'));
        const anchored = join(deskDir, 'plans/xhs.json');
        // The Configure modal seeds from the anchored GET projection: a save must not persist the
        // machine-specific absolute path.
        await writeDeskReadback(fs, configPath, { plans: { xhs: anchored }, cadence: { xhs: 'daily 09:00' } });
        const onDisk = JSON.parse(await fs.readFile(join(deskDir, 'readback.json'))) as Record<string, unknown>;
        expect(onDisk).toEqual({ plans: { xhs: 'plans/xhs.json' }, cadence: { xhs: 'daily 09:00' } });
        expect(await readDeskReadback(fs, configPath)).toEqual({
            plans: { xhs: anchored },
            cadence: { xhs: 'daily 09:00' },
        });
        await expect(writeDeskReadback(fs, configPath, { cadence: { xhs: 'x'.repeat(61) } })).rejects.toThrow(
            /at most 60 characters/,
        );
    });

    it('refuses an unsafe plan path, endpoint or bot profile before anything reaches disk', async () => {
        const configPath = join(tempDir(), 'config.yaml');
        const deskDir = join(configPath.replace(/config\.yaml$/, 'desk'));
        const cases: [Record<string, Record<string, string>>, RegExp][] = [
            [{ plans: { xhs: '../escape.json' } }, /must not traverse parent directories/],
            [{ plans: { xhs: '   ' } }, /plan path must not be empty/],
            [{ endpoints: { x: 'http://127.0.0.1:8080/feed' } }, /must not target a loopback host/],
            [{ endpoints: { x: 'http://localhost/feed' } }, /must not target a loopback host/],
            [{ endpoints: { x: 'ftp://x.test/feed' } }, /must be an http\(s\) URL/],
            [{ endpoints: { x: 'not a url' } }, /not a valid URL/],
            [{ botProfiles: { xhs: '../bot' } }, /not a single path segment/],
            [{ plans: { 'Not An Id': 'plans/x.json' } }, /not a canonical platform id/],
        ];
        for (const [sources, pattern] of cases) {
            await expect(writeDeskReadback(fs, configPath, sources)).rejects.toThrow(
                /kk\.desk\.config\.invalid: readback\.json/,
            );
            expect(() => resolveDeskReadback(configPath, sources)).toThrow(pattern);
        }
        expect(await fs.exists(join(deskDir, 'readback.json'))).toBe(false);
    });
});
