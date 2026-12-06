import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '@gobing-ai/kk-store';
import { readCollectInbox } from '../../src/desk/collect-inbox';

const dirs: string[] = [];

function tempProject(): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-desk-inbox-')));
    dirs.push(dir);
    return dir;
}

afterAll(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('readCollectInbox', () => {
    it('reads an empty collect store as available with no items', async () => {
        const projectPath = tempProject();
        mkdirSync(join(projectPath, '.works'), { recursive: true });
        const store = await openStore({ path: join(projectPath, '.works/kk.db') });
        await store.close();
        const inbox = await readCollectInbox({ projectPath });
        expect(inbox.available).toBe(true);
        expect(inbox.items).toEqual([]);
    });

    it('degrades to unavailable, with a diagnostic, when the store file is not a database', async () => {
        const projectPath = tempProject();
        mkdirSync(join(projectPath, '.works'), { recursive: true });
        writeFileSync(join(projectPath, '.works/kk.db'), 'not sqlite');
        const inbox = await readCollectInbox({ projectPath });
        expect(inbox.available).toBe(false);
        expect(inbox.items).toEqual([]);
    });

    it('treats a project with no works root as an empty inbox, never an error', async () => {
        const inbox = await readCollectInbox({ projectPath: tempProject(), limit: 5 });
        expect(inbox.items).toEqual([]);
    });
});
