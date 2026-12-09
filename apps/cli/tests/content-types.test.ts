import { describe, expect, it } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parsePluginManifest } from '@gobing-ai/kk-core';
import {
    BUILTIN_CONTENT_TYPES,
    ContentTypeSchema,
    ContentTypeSkillMissingError,
    ContentTypeUnknownError,
    resolveContentType,
    resolveRun,
} from '../src/content-types';

const root = process.cwd();

describe('content type resolution (0363)', () => {
    it('merges config and flag precedence and computes the writer skill fingerprint', async () => {
        const resolved = await resolveContentType(
            'itc',
            {
                content_types: { itc: { publish_preset: 'technical-article', channels: { 'xhs-pub': 'off' } } },
            },
            { packageRoot: root },
        );
        expect(resolved.publish_preset).toBe('technical-article');
        expect(resolved.channels).toEqual({ 'xhs-pub': 'off' });
        expect(resolved.skillDir).toEndWith('/plugins/kk/skills/itc-generating');
        expect(resolved.skillSha256).toMatch(/^[0-9a-f]{64}$/);
        const flagged = await resolveContentType('itc', {}, { packageRoot: root, preset: 'chinese-article' });
        expect(flagged.publish_preset).toBe('chinese-article');
        await expect(resolveContentType('missing', {}, { packageRoot: root })).rejects.toBeInstanceOf(
            ContentTypeUnknownError,
        );
    });

    it('resolves canonical news and article workspaces', () => {
        expect(resolveRun({ type: 'news', worksDir: '/tmp/works', runDate: '20260101' })).toEqual({
            workDir: '/tmp/works/kk-news-generate/20260101',
            run: '20260101',
            workflow: 'kk-news-generate',
        });
        expect(resolveRun({ type: 'itc', worksDir: '/tmp/works', slug: 'demo' })).toEqual({
            workDir: '/tmp/works/kk-article-generate/demo',
            run: 'demo',
            workflow: 'kk-article-generate',
        });
        expect(
            resolveRun({ type: 'itc', worksDir: '/tmp/works', slug: 'demo', dated: true, runDate: '20260101' }).run,
        ).toBe('20260101-demo');
    });

    it('rejects missing skill files', async () => {
        await expect(
            resolveContentType(
                'itc',
                { content_types: { itc: { writer_skill: 'kk:no-such-skill' } } },
                { packageRoot: root },
            ),
        ).rejects.toBeInstanceOf(ContentTypeSkillMissingError);
        expect(BUILTIN_CONTENT_TYPES.news?.channels).toEqual({});
    });

    it('refuses malformed channel overrides instead of discarding them', async () => {
        await expect(resolveContentType('news', { content_types: { news: { channels: 'off' } } })).rejects.toThrow();
    });

    it('resolves the six Media Desk content types to their workflow, writer skill and preset', async () => {
        const expected: Record<string, { workflow: string; writer_skill: string; publish_preset: string }> = {
            article: { workflow: 'kk-desk-generate', writer_skill: 'kk:desk-authoring', publish_preset: 'itc-main' },
            image: { workflow: 'kk-desk-generate', writer_skill: 'kk:image-authoring', publish_preset: 'itc-main' },
            storyboard: {
                workflow: 'kk-desk-generate',
                writer_skill: 'kk:desk-authoring',
                publish_preset: 'desk-video',
            },
            song: { workflow: 'kk-music', writer_skill: 'kk:music-authoring', publish_preset: 'desk-music' },
            podcast: {
                workflow: 'kk-solo-podcast',
                writer_skill: 'kk:audio-authoring',
                publish_preset: 'desk-podcast',
            },
            video: { workflow: 'kk-video-generate', writer_skill: 'kk:desk-authoring', publish_preset: 'desk-video' },
        };
        for (const [type, want] of Object.entries(expected)) {
            const resolved = await resolveContentType(type, {}, { packageRoot: root });
            expect({ type, ...want }, type).toMatchObject({
                type,
                workflow: want.workflow,
                writer_skill: want.writer_skill,
                publish_preset: want.publish_preset,
            });
            expect(existsSync(join(resolved.skillDir, 'SKILL.md')), type).toBe(true);
            expect(resolved.skillSha256, type).toMatch(/^[0-9a-f]{64}$/);
        }
        // News and itc stay byte-identical to the pre-G866 registry.
        expect(BUILTIN_CONTENT_TYPES.news).toEqual({
            workflow: 'kk-news-generate',
            writer_skill: 'kk:news-editorial',
            publish_preset: 'daily-ai-voice',
            channels: {},
        });
        expect(BUILTIN_CONTENT_TYPES.itc).toEqual({
            workflow: 'kk-article-generate',
            writer_skill: 'kk:itc-generating',
            publish_preset: 'itc-main',
            channels: {},
        });
    });

    it('declares a valid publishing profile on every publish plugin manifest', () => {
        const dir = join(root, 'plugins/publishings');
        const manifests = readdirSync(dir, { withFileTypes: true })
            .filter((entry) => entry.isDirectory())
            .map((entry) => ({ name: entry.name, path: join(dir, entry.name, 'plugin.json') }))
            .filter((entry) => existsSync(entry.path));
        expect(manifests.length).toBe(23);
        for (const manifest of manifests) {
            const parsed = parsePluginManifest(JSON.parse(readFileSync(manifest.path, 'utf8')));
            expect(parsed.publishing, manifest.name).toBeDefined();
            const publishing = parsed.publishing as NonNullable<typeof parsed.publishing>;
            expect(Object.keys(publishing.profiles).length, manifest.name).toBeGreaterThan(0);
            expect(publishing.profiles[publishing.defaultProfile], manifest.name).toBeDefined();
        }
    });

    it('keeps the four-field schema strict and validates channel modes', () => {
        expect(() =>
            ContentTypeSchema.parse({
                workflow: 'kk-news-generate',
                writer_skill: 'kk:news-editorial',
                publish_preset: 'daily-ai-voice',
                channels: { 'xhs-pub': 'off' },
                works_namespace: 'legacy',
            }),
        ).toThrow();
        expect(() =>
            ContentTypeSchema.parse({
                workflow: 'kk-news-generate',
                writer_skill: 'kk:news-editorial',
                publish_preset: 'daily-ai-voice',
                channels: { 'xhs-pub': 'maybe' },
            }),
        ).toThrow();
    });
});
