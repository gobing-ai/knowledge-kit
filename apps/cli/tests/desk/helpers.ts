import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type DeskStore, openDeskStore } from '@gobing-ai/kk-store';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';

/** One temp project's desk environment: works root, kk config path, figure dir and an open store. */
export interface DeskEnv {
    projectPath: string;
    worksDir: string;
    configPath: string;
    filesDir: string;
    store: DeskStore;
}

const dirs: string[] = [];
const stores: DeskStore[] = [];

/** Real-pathed temp dir (macOS `/var` vs `/private/var`). */
export function tempDir(prefix = 'kk-desk-t-'): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
    dirs.push(dir);
    return dir;
}

/** Open a desk store inside a fresh temp project. */
export async function openEnv(): Promise<DeskEnv> {
    const projectPath = tempDir();
    const worksDir = join(projectPath, '.works');
    // `openDeskStore` opens the file it is given; the desk root is the caller's to create (the Board
    // handler does the same before its first open).
    mkdirSync(join(worksDir, 'kk-desk'), { recursive: true });
    const store = await openDeskStore({ path: join(worksDir, 'kk-desk', 'desk.db') });
    stores.push(store);
    return {
        projectPath,
        worksDir,
        configPath: join(projectPath, 'config.yaml'),
        filesDir: join(worksDir, 'kk-desk', 'files'),
        store,
    };
}

/** Close every store and remove every temp dir this test file opened. */
export async function cleanupEnv(): Promise<void> {
    for (const store of stores.splice(0)) await store.close();
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
}

/** The fs seam the desk modules take. */
export const fs = createNodeFileSystem();
