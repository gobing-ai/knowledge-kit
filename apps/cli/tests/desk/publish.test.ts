import { afterAll, describe, expect, it } from 'bun:test';
import { join } from 'node:path';
import type { ProcessRunner } from '../../src/desk/agent';
import { freezeDeskArticle } from '../../src/desk/freeze';
import { createWorkflowPublishLauncher, type PublishLauncher, publishDeskArticle } from '../../src/desk/publish';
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

describe('publishDeskArticle modes (0560 R1c)', () => {
    it('forwards distinct dummy, draft and live vars', async () => {
        const { env, item, articlesDir } = await frozenItem();
        const { launcher, calls } = launcherSpy();

        const draft = await publishDeskArticle(env.store, {
            itemId: item.id,
            articlesDir,
            fs,
            launcher,
            mode: 'draft',
            channels: 'xhs',
        });
        expect(draft).toMatchObject({ mode: 'draft', dummy: false });
        expect(calls[0]).toMatchObject({ dummy: '', liveChannels: '', liveConfirm: false });

        const live = await publishDeskArticle(env.store, {
            itemId: item.id,
            articlesDir,
            fs,
            launcher,
            mode: 'live',
            channels: 'xhs,medium',
        });
        expect(live).toMatchObject({ mode: 'live', dummy: false });
        expect(calls[1]).toMatchObject({
            dummy: '',
            channels: 'xhs,medium',
            liveChannels: 'xhs,medium',
            liveConfirm: true,
        });

        const rehearsal = await publishDeskArticle(env.store, {
            itemId: item.id,
            articlesDir,
            fs,
            launcher,
            mode: 'dummy',
            channels: 'xhs',
        });
        expect(rehearsal).toMatchObject({ mode: 'dummy', dummy: true });
        expect(calls[2]).toMatchObject({ dummy: '--dummy', liveChannels: '', liveConfirm: false });
    });

    it('maps the legacy live boolean to live and lets an explicit mode win', async () => {
        const { env, item, articlesDir } = await frozenItem();
        const { launcher, calls } = launcherSpy();
        const legacy = await publishDeskArticle(env.store, {
            itemId: item.id,
            articlesDir,
            fs,
            launcher,
            live: true,
            channels: 'xhs',
        });
        expect(legacy.mode).toBe('live');
        expect(calls[0]).toMatchObject({ dummy: '', liveChannels: 'xhs', liveConfirm: true });

        const overridden = await publishDeskArticle(env.store, {
            itemId: item.id,
            articlesDir,
            fs,
            launcher,
            live: true,
            mode: 'draft',
        });
        expect(overridden).toMatchObject({ mode: 'draft', dummy: false });
        expect(calls[1]).toMatchObject({ dummy: '', liveChannels: '', liveConfirm: false });
    });

    it('maps every output type to its shipped desk preset and noun', async () => {
        const cases: [string, string, string][] = [
            ['article', 'article', 'desk-article'],
            ['image', 'image', 'desk-image'],
            ['song', 'music', 'desk-music'],
            ['podcast', 'podcast', 'desk-podcast'],
            ['video', 'video', 'desk-video'],
            ['storyboard', 'article', 'desk-article'],
        ];
        for (const [outputType, noun, preset] of cases) {
            const env = await openEnv();
            const articlesDir = join(env.worksDir, 'kk-desk', 'articles');
            const item = await env.store.createItem({
                title: outputType,
                body: '# t',
                slug: `fmt-${outputType}`,
                outputType,
            });
            const workDir = join(articlesDir, item.slug);
            await fs.ensureDir(join(workDir, '4-publish'));
            await fs.writeFile(
                join(workDir, '4-publish', 'bundle.json'),
                JSON.stringify({
                    schemaVersion: 1,
                    runId: item.id,
                    runDate: '20261207',
                    contentType: outputType,
                    variants: {},
                }),
            );
            const { launcher, calls } = launcherSpy();
            await publishDeskArticle(env.store, { itemId: item.id, articlesDir, fs, launcher });
            expect(calls[0]).toMatchObject({ noun, preset });
        }
    });
});

describe('createWorkflowPublishLauncher (0560 R1c)', () => {
    it('passes live_channels and live_confirm vars into kk-publish', async () => {
        const captured: string[][] = [];
        const executor: ProcessRunner = {
            run: async (input) => {
                captured.push(input.args);
                return { exitCode: 0, stdout: '{"runId":"run-7","status":"queued"}', stderr: '' };
            },
        };
        const launcher = createWorkflowPublishLauncher({ executor });
        const launched = await launcher.launch({
            workDir: '/tmp/article',
            noun: 'article',
            preset: 'desk-article',
            channels: 'xhs',
            dummy: '',
            liveChannels: 'xhs',
            liveConfirm: true,
        });
        expect(launched).toEqual({ runId: 'run-7', status: 'launched' });
        const varsIndex = captured[0]?.indexOf('--vars') ?? -1;
        const vars = JSON.parse(captured[0]?.[varsIndex + 1] ?? '{}');
        expect(vars).toMatchObject({
            work_dir: '/tmp/article',
            noun: 'article',
            preset: 'desk-article',
            channels: 'xhs',
            live_channels: 'xhs',
            live_confirm: 'true',
            dummy: '',
        });

        await launcher.launch({ workDir: '/tmp/article', noun: 'image', preset: 'desk-image', dummy: '--dummy' });
        const draftVars = JSON.parse(captured[1]?.[varsIndex + 1] ?? '{}');
        expect(draftVars).toMatchObject({ live_channels: '', live_confirm: 'false', dummy: '--dummy' });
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
