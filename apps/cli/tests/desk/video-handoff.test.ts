import { afterAll, describe, expect, it } from 'bun:test';
import { join, relative } from 'node:path';
import { VideoBriefSchema, VideoRuntimeSchema } from '../../../../plugins/generations/video-gen/src/brief';
import {
    DeskVideoHandoffError,
    promoteStoryboardToVideo,
    resolveWorksFile,
    VIDEO_BRIEF_PRODUCTION_KIND,
} from '../../src/desk/video-handoff';
import { cleanupEnv, fs, openEnv } from './helpers';

afterAll(cleanupEnv);

/** Write a storyboard item with a logline body and a rendered shot list. */
async function seedStoryboard(env: Awaited<ReturnType<typeof openEnv>>) {
    const item = await env.store.createItem({
        title: '雨夜上海',
        slug: 'rain-night',
        outputType: 'storyboard',
        body: '# 雨夜上海\n\n## Logline\nA courier chases one last envelope through the rain.\n\n## Shots\n',
    });
    const production = await env.store.createProduction(item.id, 'storyboard', 'script-storyboard');
    await env.store.saveStoryboard(production.id, {
        characters: 'Ada: short hair, yellow raincoat',
        shots: [
            {
                no: 1,
                shot: 'Open',
                visual: 'v1',
                voice: '',
                seconds: 3,
                prompt: 'p1',
                status: 'done',
                src: 'shot-01.png',
                error: null,
            },
            {
                no: 2,
                shot: 'Chase',
                visual: 'v2',
                voice: '',
                seconds: 4,
                prompt: 'p2',
                status: 'done',
                src: 'shot-02.png',
                error: null,
            },
        ],
    });
    await env.store.completeProduction(production.id, JSON.stringify({}));
    const itemDir = join(env.filesDir, item.id.replace(/[^A-Za-z0-9_-]/g, '_'));
    await fs.ensureDir(itemDir);
    await fs.writeFile(join(itemDir, 'shot-01.png'), 'png-1');
    await fs.writeFile(join(itemDir, 'shot-02.png'), 'png-2');
    await fs.writeFile(join(itemDir, 'take.mp3'), 'ID3-fake-audio');
    return { item, itemDir, production };
}

describe('promoteStoryboardToVideo (0559 R1)', () => {
    it('writes a strict VideoBriefSchema brief.yaml with brief-relative audio and images, and records a video-brief production', async () => {
        const env = await openEnv();
        const { item, itemDir } = await seedStoryboard(env);
        const result = await promoteStoryboardToVideo({
            store: env.store,
            itemId: item.id,
            worksDir: env.worksDir,
            audioPath: `files/${item.id.replace(/[^A-Za-z0-9_-]/g, '_')}/take.mp3`,
            fs,
        });

        expect(result.runtimeFile).toBeNull();
        expect(result.targetItemId).toBe(item.id);
        expect(result.briefFile).toBe(join(env.worksDir, 'kk-video-generate', 'rain-night', 'brief.yaml'));
        const briefDir = join(env.worksDir, 'kk-video-generate', 'rain-night');
        const brief = VideoBriefSchema.parse(Bun.YAML.parse(await fs.readFile(result.briefFile)));
        expect(brief).toEqual({
            title: '雨夜上海',
            audio: relative(briefDir, join(itemDir, 'take.mp3')),
            images: [
                relative(briefDir, join(itemDir, 'shot-01.png')),
                relative(briefDir, join(itemDir, 'shot-02.png')),
            ],
            format: 'editorial',
            style: 'neutral',
            description: 'A courier chases one last envelope through the rain.',
        });
        // No runtime keys leak into the brief, and no runtime.yaml exists by default (local editorial).
        expect(Object.keys(brief)).not.toContain('provider');
        expect(await fs.exists(join(briefDir, 'runtime.yaml'))).toBe(false);

        const productions = await env.store.listProductions(item.id);
        const recorded = productions.find((row) => row.kind === VIDEO_BRIEF_PRODUCTION_KIND);
        expect(recorded?.status).toBe('done');
        expect(JSON.parse(recorded?.outputJson ?? '{}')).toEqual({
            briefFile: result.briefFile,
            runtimeFile: null,
            format: 'editorial',
            style: 'neutral',
            shotCount: 2,
        });
    });

    it('writes runtime.yaml only when provider or allowEditorialFallback is given, matching VideoRuntimeSchema', async () => {
        const env = await openEnv();
        const { item, itemDir } = await seedStoryboard(env);
        const audioPath = join(itemDir, 'take.mp3');

        const fallbackOnly = await promoteStoryboardToVideo({
            store: env.store,
            itemId: item.id,
            worksDir: env.worksDir,
            audioPath,
            allowEditorialFallback: true,
            fs,
        });
        expect(fallbackOnly.runtimeFile).toBe(join(env.worksDir, 'kk-video-generate', 'rain-night', 'runtime.yaml'));
        expect(VideoRuntimeSchema.parse(Bun.YAML.parse(await fs.readFile(fallbackOnly.runtimeFile as string)))).toEqual(
            {
                allowEditorialFallback: true,
            },
        );

        const gpu = await promoteStoryboardToVideo({
            store: env.store,
            itemId: item.id,
            worksDir: env.worksDir,
            audioPath,
            format: 'avatar',
            style: 'daily-ai',
            provider: 'musetalk',
            fs,
        });
        const runtime = VideoRuntimeSchema.parse(Bun.YAML.parse(await fs.readFile(gpu.runtimeFile as string)));
        expect(runtime).toEqual({ provider: 'musetalk' });
        const brief = VideoBriefSchema.parse(Bun.YAML.parse(await fs.readFile(gpu.briefFile)));
        expect(brief.format).toBe('avatar');
        expect(brief.style).toBe('daily-ai');
        expect(Object.keys(brief)).not.toContain('provider');
    });

    it('refuses missing audio with 400 desk.video.audio_required and traversal with 403', async () => {
        const env = await openEnv();
        const { item, itemDir } = await seedStoryboard(env);
        const outside = join(env.projectPath, 'outside.mp3');
        await fs.writeFile(outside, 'ID3-outside');

        const missing = promoteStoryboardToVideo({
            store: env.store,
            itemId: item.id,
            worksDir: env.worksDir,
            audioPath: join(itemDir, 'nope.mp3'),
            fs,
        });
        await expect(missing).rejects.toMatchObject({ code: 'desk.video.audio_required', status: 400 });
        await expect(missing).rejects.toBeInstanceOf(DeskVideoHandoffError);

        const traversal = promoteStoryboardToVideo({
            store: env.store,
            itemId: item.id,
            worksDir: env.worksDir,
            audioPath: '../outside.mp3',
            fs,
        });
        await expect(traversal).rejects.toMatchObject({ code: 'desk.video.audio_refused', status: 403 });

        const absoluteOutside = promoteStoryboardToVideo({
            store: env.store,
            itemId: item.id,
            worksDir: env.worksDir,
            audioPath: outside,
            fs,
        });
        await expect(absoluteOutside).rejects.toMatchObject({ code: 'desk.video.audio_refused', status: 403 });
    });

    it('refuses unknown items (404) and non-storyboard/video items (400), and can create a target video item', async () => {
        const env = await openEnv();
        const { item, itemDir } = await seedStoryboard(env);
        const audioPath = join(itemDir, 'take.mp3');

        await expect(
            promoteStoryboardToVideo({ store: env.store, itemId: 'missing', worksDir: env.worksDir, audioPath, fs }),
        ).rejects.toMatchObject({ code: 'desk.item.unknown', status: 404 });

        const article = await env.store.createItem({ title: 'a', outputType: 'article' });
        await expect(
            promoteStoryboardToVideo({ store: env.store, itemId: article.id, worksDir: env.worksDir, audioPath, fs }),
        ).rejects.toMatchObject({ code: 'desk.video.item_invalid', status: 400 });

        const created = await promoteStoryboardToVideo({
            store: env.store,
            itemId: item.id,
            worksDir: env.worksDir,
            audioPath,
            createVideoItem: true,
            fs,
        });
        expect(created.targetItemId).not.toBe(item.id);
        const video = await env.store.getItem(created.targetItemId);
        expect(video?.outputType).toBe('video');
        expect(video?.title).toBe('雨夜上海');
        const recorded = (await env.store.listProductions(video?.id ?? '')).find(
            (row) => row.kind === VIDEO_BRIEF_PRODUCTION_KIND,
        );
        expect(recorded).toBeDefined();
    });

    it('omits images when no shot frame exists and produces an empty-title fallback', async () => {
        const env = await openEnv();
        const item = await env.store.createItem({
            title: '',
            slug: 'untitled',
            outputType: 'video',
            body: 'no logline',
        });
        const itemDir = join(env.filesDir, item.id.replace(/[^A-Za-z0-9_-]/g, '_'));
        await fs.ensureDir(itemDir);
        await fs.writeFile(join(itemDir, 'voice.mp3'), 'ID3');
        const result = await promoteStoryboardToVideo({
            store: env.store,
            itemId: item.id,
            worksDir: env.worksDir,
            audioPath: join(itemDir, 'voice.mp3'),
            fs,
        });
        const brief = VideoBriefSchema.parse(Bun.YAML.parse(await fs.readFile(result.briefFile)));
        expect(brief.title).toBe('Untitled video');
        expect(brief.images).toBeUndefined();
        expect(brief.description).toBeUndefined();
    });
});

describe('resolveWorksFile (0559 R1)', () => {
    it('resolves works-root, desk-relative and absolute paths and refuses escape, directories and missing files', async () => {
        const env = await openEnv();
        const nested = join(env.worksDir, 'kk-desk', 'files', 'item', 'a.mp3');
        await fs.ensureDir(join(env.worksDir, 'kk-desk', 'files', 'item'));
        await fs.writeFile(nested, 'ID3');
        await fs.writeFile(join(env.worksDir, 'root.mp3'), 'ID3');
        const outside = join(env.projectPath, 'outside.mp3');
        await fs.writeFile(outside, 'ID3');

        expect(await resolveWorksFile(env.worksDir, 'root.mp3', fs)).toEqual({
            ok: true,
            path: join(env.worksDir, 'root.mp3'),
        });
        expect(await resolveWorksFile(env.worksDir, 'files/item/a.mp3', fs)).toEqual({ ok: true, path: nested });
        expect(await resolveWorksFile(env.worksDir, nested, fs)).toEqual({ ok: true, path: nested });
        expect(await resolveWorksFile(env.worksDir, outside, fs)).toEqual({ ok: false, reason: 'escape' });
        expect(await resolveWorksFile(env.worksDir, '../../outside.mp3', fs)).toEqual({ ok: false, reason: 'escape' });
        expect(await resolveWorksFile(env.worksDir, 'missing.mp3', fs)).toEqual({ ok: false, reason: 'missing' });
        expect(await resolveWorksFile(env.worksDir, 'kk-desk/files/item', fs)).toEqual({
            ok: false,
            reason: 'missing',
        });
    });
});
