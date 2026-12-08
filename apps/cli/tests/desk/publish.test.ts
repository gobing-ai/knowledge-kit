import { afterAll, describe, expect, it } from 'bun:test';
import { join } from 'node:path';
import { freezeDeskArticle } from '../../src/desk/freeze';
import { type PublishLauncher, publishDeskArticle } from '../../src/desk/publish';
import { cleanupEnv, fs, openEnv } from './helpers';

afterAll(cleanupEnv);

async function frozenItem() {
    const env = await openEnv();
    const articlesDir = join(env.worksDir, 'kk-desk', 'articles');
    const item = await env.store.createItem({ title: 't', body: '# t\n\nbody\n', slug: 'pub' });
    await freezeDeskArticle(env.store, { itemId: item.id, articlesDir, fs });
    return { env, item, articlesDir };
}

function launcherSpy() {
    const calls: Parameters<PublishLauncher['launch']>[0][] = [];
    const launcher: PublishLauncher = {
        launch: async (input) => {
            calls.push(input);
            return { runId: 'run-1', status: 'launched' };
        },
    };
    return { launcher, calls };
}

describe('publishDeskArticle', () => {
    it('launches the shared workflow as a dummy window by default', async () => {
        const { env, item, articlesDir } = await frozenItem();
        const { launcher, calls } = launcherSpy();
        const result = await publishDeskArticle(env.store, { itemId: item.id, articlesDir, fs, launcher });
        expect(result.dummy).toBe(true);
        expect(result.runId).toBe('run-1');
        // The desk presets ship with the package (0512 R3): article by default, image for an
        // `outputType: 'image'` item.
        expect(calls[0]).toMatchObject({ noun: 'article', preset: 'desk-article', dummy: '--dummy' });
        expect(calls[0]?.workDir).toBe(join(articlesDir, 'pub'));
    });

    it('drops the dummy flag for a live window and passes preset/channels through', async () => {
        const { env, item, articlesDir } = await frozenItem();
        const { launcher, calls } = launcherSpy();
        await publishDeskArticle(env.store, {
            itemId: item.id,
            articlesDir,
            fs,
            launcher,
            live: true,
            preset: 'daily',
            channels: 'xhs,medium',
        });
        expect(calls[0]).toMatchObject({ dummy: '', preset: 'daily', channels: 'xhs,medium' });
    });

    it('refuses an unknown item and an article that was never frozen', async () => {
        const env = await openEnv();
        const articlesDir = join(env.worksDir, 'kk-desk', 'articles');
        const { launcher } = launcherSpy();
        await expect(publishDeskArticle(env.store, { itemId: 'absent', articlesDir, fs, launcher })).rejects.toThrow(
            /unknown item/,
        );
        const item = await env.store.createItem({ title: 't', body: 'body', slug: 'unfrozen' });
        await expect(publishDeskArticle(env.store, { itemId: item.id, articlesDir, fs, launcher })).rejects.toThrow(
            /no frozen bundle/,
        );
    });
});

describe('publishDeskArticle preset resolution (0512 R3)', () => {
    it('routes an image item through the desk-image preset and the image noun', async () => {
        const env = await openEnv();
        const item = await env.store.createItem({
            title: 'Image item',
            body: '# Image item',
            slug: 'img',
            outputType: 'image',
        });
        const articlesDir = join(env.worksDir, 'kk-desk', 'articles');
        const workDir = join(articlesDir, 'img');
        await fs.ensureDir(join(workDir, '4-publish'));
        await fs.writeFile(
            join(workDir, '4-publish', 'bundle.json'),
            JSON.stringify({
                schemaVersion: 1,
                runId: item.id,
                runDate: '20261207',
                contentType: 'article',
                variants: {},
            }),
        );
        const { launcher, calls } = launcherSpy();
        await publishDeskArticle(env.store, { itemId: item.id, articlesDir, fs, launcher });
        expect(calls[0]).toMatchObject({ noun: 'image', preset: 'desk-image' });
    });
});
