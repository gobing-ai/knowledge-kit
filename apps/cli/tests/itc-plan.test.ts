import { describe, expect, it } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PluginRecord } from '@gobing-ai/kk-core';
import { buildItcPublishPlan, type ItcPlanRequest } from '../src/itc-plan';
import { runItcStage } from '../src/itc-stage';
import { silenceOutputPerTest } from './capture';

// Stage stdout is the workflow protocol and stderr is operator diagnostics; neither is this
// suite's subject, so the seam's default targets are silenced for every test here.
silenceOutputPerTest();

async function withTempDir(fn: (dir: string) => Promise<void> | void): Promise<void> {
    const tempDir = mkdtempSync(join(tmpdir(), 'kk-itc-plan-test-'));
    try {
        await fn(tempDir);
    } finally {
        rmSync(tempDir, { recursive: true, force: true });
    }
}

describe('buildItcPublishPlan (0298 / G21 R5)', () => {
    const fakePublisher: PluginRecord = {
        name: 'fake-custom-pub',
        kind: 'publish',
        entry: './src/index.ts',
        dir: '/tmp/fake-custom-pub',
        manifestPath: '/tmp/fake-custom-pub/plugin.json',
        origin: 'project',
        publishing: {
            defaultProfile: 'article',
            profiles: {
                article: {
                    format: 'custom-article',
                    locale: 'source',
                    limits: {
                        title: { max: 80, unit: 'unicode_code_points' },
                        body: { max: 10000, unit: 'unicode_code_points' },
                    },
                    requires: { cover: true },
                    modes: {
                        draft: { metadata: { status: 'draft', customMode: 'testing' } },
                        live: { metadata: { status: 'published', customMode: 'live' } },
                    },
                },
                imagesOnly: {
                    format: 'gallery',
                    locale: 'zh',
                    requires: { cover: true, orderedImages: true },
                    modes: {
                        draft: { metadata: { operation: 'gallery-draft' } },
                    },
                },
            },
        },
    };

    const qiitaPublisher: PluginRecord = {
        name: 'qiita-pub',
        kind: 'publish',
        entry: './src/index.ts',
        dir: '/tmp/qiita-pub',
        manifestPath: '/tmp/qiita-pub/plugin.json',
        origin: 'builtin',
        publishing: {
            defaultProfile: 'article',
            profiles: {
                article: {
                    format: 'article',
                    locale: 'ja',
                    modes: {
                        draft: { metadata: { private: true, published: false } },
                        live: { metadata: { private: false, published: true } },
                    },
                },
            },
        },
    };

    const wechatPublisher: PluginRecord = {
        name: 'wechatmp-pub',
        kind: 'publish',
        entry: './src/index.ts',
        dir: '/tmp/wechatmp-pub',
        manifestPath: '/tmp/wechatmp-pub/plugin.json',
        origin: 'builtin',
        publishing: {
            defaultProfile: 'article',
            profiles: {
                article: {
                    format: 'wechat-article',
                    locale: 'zh',
                    requires: { cover: true },
                    limits: { title: { max: 64, unit: 'unicode_code_points' } },
                    modes: {
                        draft: { metadata: { operation: '文章', publishStatus: 'draft' } },
                        live: { metadata: { operation: '文章', publishStatus: 'public' } },
                    },
                },
            },
        },
    };

    const xPublisher: PluginRecord = {
        name: 'x-pub',
        kind: 'publish',
        entry: './src/index.ts',
        dir: '/tmp/x-pub',
        manifestPath: '/tmp/x-pub/plugin.json',
        origin: 'builtin',
        publishing: {
            defaultProfile: 'post',
            profiles: {
                post: {
                    format: 'short-post',
                    locale: 'en',
                    limits: { body: { max: 280, unit: 'weighted' } },
                    modes: {
                        live: { metadata: { operation: 'post' } },
                    },
                },
            },
        },
    };

    // 0460 fixtures: two ordinary profiles plus one requiring a cover (for the skip-stability case)
    // and a plugin whose NAME can collide with another plugin's variant file name.
    const multiPublisher: PluginRecord = {
        name: 'multi-pub',
        kind: 'publish',
        entry: './src/index.ts',
        dir: '/tmp/multi-pub',
        manifestPath: '/tmp/multi-pub/plugin.json',
        origin: 'builtin',
        publishing: {
            defaultProfile: 'article',
            profiles: {
                article: {
                    format: 'custom-article',
                    locale: 'source',
                    modes: {
                        draft: { metadata: { published: false } },
                        live: { metadata: { published: true } },
                    },
                },
                short: {
                    format: 'custom-post',
                    locale: 'en',
                    modes: {
                        draft: { metadata: { published: false, short: true } },
                        live: { metadata: { published: true, short: true } },
                    },
                },
                coverOnly: {
                    format: 'cover-only',
                    locale: 'en',
                    requires: { cover: true },
                    modes: { draft: { metadata: { published: false } } },
                },
            },
        },
    };

    const zhGalleryPublisher: PluginRecord = {
        name: 'zh-gallery',
        kind: 'publish',
        entry: './src/index.ts',
        dir: '/tmp/zh-gallery',
        manifestPath: '/tmp/zh-gallery/plugin.json',
        origin: 'builtin',
        publishing: {
            defaultProfile: 'article',
            profiles: {
                article: {
                    format: 'custom-article',
                    locale: 'source',
                    modes: { draft: { metadata: { published: false } } },
                },
            },
        },
    };

    const plugins = [fakePublisher, qiitaPublisher, wechatPublisher, xPublisher, multiPublisher, zhGalleryPublisher];

    it('resolves a manifest-only fake publisher and verifies complete mode bindings', async () => {
        await withTempDir(async (workDir) => {
            mkdirSync(join(workDir, '4-illustrations'), { recursive: true });
            writeFileSync(join(workDir, '4-illustrations/cover.png'), 'cover');

            const req: ItcPlanRequest = {
                schemaVersion: 1,
                workDir,
                sourceLocale: 'en',
                live: false,
                targets: [{ plugin: 'fake-custom-pub' }],
            };

            const plan = await buildItcPublishPlan(req, plugins);
            expect(plan.live).toBe(false);
            expect(plan.variants['en-custom-article']).toBeDefined();
            expect(plan.variants['en-custom-article']?.switches).toEqual({
                status: 'draft',
                customMode: 'testing',
            });
            expect(plan.variants['en-custom-article']?.limits).toEqual({
                title: { max: 80, unit: 'unicode_code_points' },
                body: { max: 10000, unit: 'unicode_code_points' },
            });
            expect(plan.targets?.[0]?.metadata).toEqual({
                status: 'draft',
                customMode: 'testing',
            });
        });
    });

    it('resolves complete Qiita and WeChat MP bindings', async () => {
        await withTempDir(async (workDir) => {
            mkdirSync(join(workDir, '4-illustrations'), { recursive: true });
            writeFileSync(join(workDir, '4-illustrations/cover.png'), 'cover');

            // Draft mode
            const draftPlan = await buildItcPublishPlan(
                {
                    schemaVersion: 1,
                    workDir,
                    sourceLocale: 'en',
                    live: false,
                    targets: [{ plugin: 'qiita-pub' }, { plugin: 'wechatmp-pub' }],
                },
                plugins,
            );
            expect(draftPlan.variants['ja-article']?.switches).toEqual({
                private: true,
                published: false,
            });
            expect(draftPlan.variants['zh-wechat-article']?.switches).toEqual({
                operation: '文章',
                publishStatus: 'draft',
            });

            // Live mode
            const livePlan = await buildItcPublishPlan(
                {
                    schemaVersion: 1,
                    workDir,
                    sourceLocale: 'en',
                    live: true,
                    targets: [{ plugin: 'qiita-pub' }, { plugin: 'wechatmp-pub' }],
                },
                plugins,
            );
            expect(livePlan.variants['ja-article']?.switches).toEqual({
                private: false,
                published: true,
            });
            expect(livePlan.variants['zh-wechat-article']?.switches).toEqual({
                operation: '文章',
                publishStatus: 'public',
            });
        });
    });

    it('skips a target requiring a cover image when the cover is absent, warning instead of throwing', async () => {
        await withTempDir(async (workDir) => {
            const req: ItcPlanRequest = {
                schemaVersion: 1,
                workDir,
                sourceLocale: 'en',
                live: false,
                targets: [{ plugin: 'fake-custom-pub' }],
            };
            const plan = await buildItcPublishPlan(req, plugins);
            expect(plan.warnings).toEqual([
                `skipped fake-custom-pub: needs a cover image at 4-illustrations/cover.* in ${workDir}`,
            ]);
            expect(plan.variants).toEqual({});
            expect(plan.fanout).toEqual([]);
            expect(plan.browser).toEqual([]);
            expect(plan.targets).toEqual([]);
        });
    });

    it('skips only the cover-requiring targets and still plans the rest', async () => {
        await withTempDir(async (workDir) => {
            const req: ItcPlanRequest = {
                schemaVersion: 1,
                workDir,
                sourceLocale: 'en',
                live: false,
                targets: [{ plugin: 'qiita-pub' }, { plugin: 'wechatmp-pub' }],
            };
            const plan = await buildItcPublishPlan(req, plugins);
            expect(plan.warnings).toEqual([
                `skipped wechatmp-pub: needs a cover image at 4-illustrations/cover.* in ${workDir}`,
            ]);
            // qiita-pub still plans; wechatmp-pub is dropped from every output surface.
            expect(plan.variants['ja-article']).toBeDefined();
            expect(plan.variants['zh-wechat-article']).toBeUndefined();
            expect(plan.fanout).toEqual([{ variant: 'ja-article', targets: ['qiita-pub'] }]);
            expect(plan.browser).toEqual([]);
            expect(plan.targets?.map((t) => t.plugin)).toEqual(['qiita-pub']);
        });
    });

    it('rejects targets requiring orderedImages when metadata.images is missing or empty', async () => {
        await withTempDir(async (workDir) => {
            mkdirSync(join(workDir, '4-illustrations'), { recursive: true });
            writeFileSync(join(workDir, '4-illustrations/cover.png'), 'cover');

            const req: ItcPlanRequest = {
                schemaVersion: 1,
                workDir,
                sourceLocale: 'en',
                live: false,
                targets: [{ plugin: 'fake-custom-pub', profile: 'imagesOnly' }],
            };
            await expect(buildItcPublishPlan(req, plugins)).rejects.toThrow(
                'requires ordered metadata.images with real paths',
            );

            // With empty images array -> still throws
            mkdirSync(join(workDir, '4-publish'), { recursive: true });
            writeFileSync(
                join(workDir, '4-publish/content.json'),
                JSON.stringify({ title: 'T', body: 'B', metadata: { images: [] } }),
            );
            await expect(buildItcPublishPlan(req, plugins)).rejects.toThrow(
                'requires ordered metadata.images with real paths',
            );

            writeFileSync(join(workDir, '4-illustrations/card-1.png'), 'image');
            writeFileSync(join(workDir, '4-illustrations/card-2.png'), 'image');
            // With real image paths -> succeeds
            writeFileSync(
                join(workDir, '4-publish/content.json'),
                JSON.stringify({
                    title: 'T',
                    body: 'B',
                    metadata: { images: ['4-illustrations/card-1.png', '4-illustrations/card-2.png'] },
                }),
            );
            const plan = await buildItcPublishPlan(req, plugins);
            expect(plan.variants['zh-gallery']).toBeDefined();
        });
    });

    it('rejects unsupported modes (e.g. draft on live-only x-pub post)', async () => {
        await withTempDir(async (workDir) => {
            const req: ItcPlanRequest = {
                schemaVersion: 1,
                workDir,
                sourceLocale: 'en',
                live: false,
                targets: [{ plugin: 'x-pub', profile: 'post' }],
            };
            await expect(buildItcPublishPlan(req, plugins)).rejects.toThrow('has no draft mode');

            const liveReq: ItcPlanRequest = {
                schemaVersion: 1,
                workDir,
                sourceLocale: 'en',
                live: true,
                targets: [{ plugin: 'fake-custom-pub', profile: 'imagesOnly' }],
            };
            await expect(buildItcPublishPlan(liveReq, plugins)).rejects.toThrow('refuses a live publish');
        });
    });

    it('collapses exact duplicate (plugin, profile) pairs', async () => {
        await withTempDir(async (workDir) => {
            mkdirSync(join(workDir, '4-illustrations'), { recursive: true });
            writeFileSync(join(workDir, '4-illustrations/cover.png'), 'cover');

            const dupReq: ItcPlanRequest = {
                schemaVersion: 1,
                workDir,
                sourceLocale: 'en',
                live: false,
                targets: [
                    { plugin: 'fake-custom-pub', profile: 'article' },
                    { plugin: 'fake-custom-pub', profile: 'article' },
                    { plugin: 'fake-custom-pub' },
                ],
            };
            const plan = await buildItcPublishPlan(dupReq, plugins);
            expect(plan.targets).toHaveLength(1);
            expect(plan.targets?.[0]?.target).toBe('fake-custom-pub');
            expect(plan.fanout[0]?.targets).toEqual(['fake-custom-pub']);
        });
    });

    it('plans several distinct profiles of one plugin and keys the rows apart (0460 R1/R2)', async () => {
        await withTempDir(async (workDir) => {
            mkdirSync(join(workDir, '4-illustrations'), { recursive: true });
            writeFileSync(join(workDir, '4-illustrations/cover.png'), 'cover');

            const req: ItcPlanRequest = {
                schemaVersion: 1,
                workDir,
                sourceLocale: 'en',
                live: false,
                targets: [
                    { plugin: 'multi-pub', profile: 'article' },
                    // Omitted profile resolves to the default and collapses with the explicit one.
                    { plugin: 'multi-pub' },
                    { plugin: 'multi-pub', profile: 'short' },
                ],
            };
            const plan = await buildItcPublishPlan(req, plugins);

            expect(plan.targets?.map((t) => t.target)).toEqual(['multi-pub.article', 'multi-pub.short']);
            expect(plan.targets?.map((t) => t.plugin)).toEqual(['multi-pub', 'multi-pub']);
            expect(plan.targets?.map((t) => t.profile)).toEqual(['article', 'short']);
            expect(plan.targets?.map((t) => t.variant)).toEqual(['en-custom-article', 'en-custom-post']);
            // The dispatch groups keep their plugin selectors: the key belongs to the plan row.
            expect(plan.fanout).toEqual([
                { variant: 'en-custom-article', targets: ['multi-pub'] },
                { variant: 'en-custom-post', targets: ['multi-pub'] },
            ]);
        });
    });

    it('keeps the bare plugin key for a single requested profile (0460 R2)', async () => {
        await withTempDir(async (workDir) => {
            const req: ItcPlanRequest = {
                schemaVersion: 1,
                workDir,
                sourceLocale: 'en',
                live: false,
                targets: [{ plugin: 'multi-pub', profile: 'short' }],
            };
            const plan = await buildItcPublishPlan(req, plugins);
            expect(plan.targets?.map((t) => t.target)).toEqual(['multi-pub']);
            expect(plan.fanout).toEqual([{ variant: 'en-custom-post', targets: ['multi-pub'] }]);
        });
    });

    it('keeps a key stable when a sibling profile is skipped for an unmet cover (0460 R2)', async () => {
        await withTempDir(async (workDir) => {
            const req: ItcPlanRequest = {
                schemaVersion: 1,
                workDir,
                sourceLocale: 'en',
                live: false,
                targets: [
                    { plugin: 'multi-pub', profile: 'article' },
                    { plugin: 'multi-pub', profile: 'coverOnly' },
                ],
            };
            const plan = await buildItcPublishPlan(req, plugins);
            // The cover-requiring sibling is gone, but the key was frozen by the requested set.
            expect(plan.targets?.map((t) => t.target)).toEqual(['multi-pub.article']);
            expect(plan.warnings).toEqual([
                `skipped multi-pub.coverOnly: needs a cover image at 4-illustrations/cover.* in ${workDir}`,
            ]);
        });
    });

    it('rejects a key that would overwrite a planned variant file (0460 R2)', async () => {
        await withTempDir(async (workDir) => {
            mkdirSync(join(workDir, '4-illustrations'), { recursive: true });
            writeFileSync(join(workDir, '4-illustrations/cover.png'), 'cover');
            writeFileSync(join(workDir, '4-illustrations/card-1.png'), 'image');
            mkdirSync(join(workDir, '4-publish'), { recursive: true });
            writeFileSync(
                join(workDir, '4-publish/content.json'),
                JSON.stringify({ title: 'T', body: 'B', metadata: { images: ['4-illustrations/card-1.png'] } }),
            );

            // fake-custom-pub's imagesOnly profile renders the `zh-gallery` variant file
            // (content.zh-gallery.json); a plugin literally named `zh-gallery` would write its
            // payload to the same path.
            const req: ItcPlanRequest = {
                schemaVersion: 1,
                workDir,
                sourceLocale: 'en',
                live: false,
                targets: [{ plugin: 'fake-custom-pub', profile: 'imagesOnly' }, { plugin: 'zh-gallery' }],
            };
            await expect(buildItcPublishPlan(req, plugins)).rejects.toThrow(
                /ambiguous target key 'zh-gallery': content\.zh-gallery\.json is also written by the plan/,
            );
        });
    });

    it('rejects a key that is not one file-name component (0460 R2)', async () => {
        await withTempDir(async (workDir) => {
            const nested: PluginRecord = {
                ...multiPublisher,
                name: 'nested-pub',
                publishing: {
                    defaultProfile: 'article',
                    profiles: {
                        article: { format: 'custom-article', locale: 'source', modes: { draft: { metadata: {} } } },
                        'nested/key': { format: 'custom-post', locale: 'en', modes: { draft: { metadata: {} } } },
                    },
                },
            };
            const req: ItcPlanRequest = {
                schemaVersion: 1,
                workDir,
                sourceLocale: 'en',
                live: false,
                targets: [
                    { plugin: 'nested-pub', profile: 'article' },
                    { plugin: 'nested-pub', profile: 'nested/key' },
                ],
            };
            await expect(buildItcPublishPlan(req, [nested])).rejects.toThrow(
                /ambiguous target key 'nested-pub\.nested\/key': a key must be one file-name component/,
            );
        });
    });

    it('rejects an unknown publish target', async () => {
        await withTempDir(async (workDir) => {
            const req: ItcPlanRequest = {
                schemaVersion: 1,
                workDir,
                sourceLocale: 'en',
                live: false,
                targets: [{ plugin: 'nonexistent-pub' }],
            };
            await expect(buildItcPublishPlan(req, plugins)).rejects.toThrow('unsupported publish target');
        });
    });
});

describe('runItcStage (0298 / G21 R5)', () => {
    it('returns undefined for non-ITC stages so legacy stage runner takes over', async () => {
        expect(await runItcStage([])).toBeUndefined();
        expect(await runItcStage(['daily-script', '/tmp/work'])).toBeUndefined();
        expect(await runItcStage(['itc-materialize', '/tmp/work', 'false'])).toBeUndefined();
    });

    it('executes itc-publish-plan via --request JSON file', async () => {
        await withTempDir(async (workDir) => {
            mkdirSync(join(workDir, '4-illustrations'), { recursive: true });
            writeFileSync(join(workDir, '4-illustrations/cover.png'), 'cover');

            const reqFile = join(workDir, 'request.json');
            writeFileSync(
                reqFile,
                JSON.stringify({
                    schemaVersion: 1,
                    workDir,
                    sourceLocale: 'en',
                    live: false,
                    targets: [{ plugin: 'qiita-pub' }],
                }),
            );

            const code = await runItcStage(['itc-publish-plan', '--request', reqFile]);
            expect(code).toBe(0);

            const planPath = join(workDir, '4-publish/publish-plan.json');
            expect(existsSync(planPath)).toBe(true);
            const plan = JSON.parse(readFileSync(planPath, 'utf-8'));
            expect(plan.schemaVersion).toBe(1);
            expect(plan.variants['ja-article']?.switches).toEqual({
                private: true,
                published: false,
            });
            expect(plan.targets).toBeDefined();
        });
    });

    it('executes itc-publish-plan via positional arguments', async () => {
        await withTempDir(async (workDir) => {
            mkdirSync(join(workDir, '4-illustrations'), { recursive: true });
            writeFileSync(join(workDir, '4-illustrations/cover.png'), 'cover');

            const code = await runItcStage(['itc-publish-plan', workDir, 'qiita-pub', 'en', 'false']);
            expect(code).toBe(0);

            const planPath = join(workDir, '4-publish/publish-plan.json');
            const plan = JSON.parse(readFileSync(planPath, 'utf-8'));
            expect(plan.variants['ja-article']?.switches).toEqual({
                private: true,
                published: false,
            });
        });
    });

    it('itc-publish-plan skips a cover-requiring target, warns, and still writes the plan', async () => {
        await withTempDir(async (workDir) => {
            const code = await runItcStage(['itc-publish-plan', workDir, 'wechatmp-pub', 'zh', 'false']);
            expect(code).toBe(0);

            const planPath = join(workDir, '4-publish/publish-plan.json');
            expect(existsSync(planPath)).toBe(true);
            const plan = JSON.parse(readFileSync(planPath, 'utf-8'));
            expect(plan.warnings).toEqual([
                `skipped wechatmp-pub: needs a cover image at 4-illustrations/cover.* in ${workDir}`,
            ]);
            expect(plan.variants).toEqual({});
            expect(plan.fanout).toEqual([]);
            expect(plan.browser).toEqual([]);
        });
    });

    it('returns 1 on usage error or invalid request', async () => {
        expect(await runItcStage(['itc-publish-plan'])).toBe(1);
        expect(await runItcStage(['itc-publish-plan', '--request', '/nonexistent/request.json'])).toBe(1);
    });
});
