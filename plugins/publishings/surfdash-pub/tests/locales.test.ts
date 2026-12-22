import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Content, parsePluginManifest } from '@gobing-ai/kk-core';
import { mermaidCachePath } from '@gobing-ai/publish-harness/mermaid-images';
import { PostsurfingFileCliTransport } from '../src/index';

/**
 * Task 0409 R2: the daily digest needs zh/en/ja on disk before the site orchestrator runs, because
 * `discoverLocaleFiles` refuses a `sub-category:ai-daily` post whose locale set is incomplete
 * (`publish-orchestrator.ts` ~586-604). The article Content now carries the translations
 * (`metadata.surfdash.locales`), so `publish` materializes them and refuses early when one is absent
 * — never reaching the site's opaque `missing locale file(s)` failure.
 */

const ROOT = join(process.cwd(), '.tmp-surfdash-fixture-locales');
const SLUG = '20261119-ai-2026-11-19';

/** A surfdash checkout stub: the articles tree plus a postsurfing bin that logs one line per spawn. */
function writeStubRoot(root: string): { bin: string; spawnLog: string; coverUrl: string } {
    rmSync(root, { recursive: true, force: true });
    mkdirSync(root, { recursive: true });
    const bin = join(root, 'postsurfing');
    const spawnLog = join(root, 'postsurfing-args.log');
    writeFileSync(
        bin,
        [
            '#!/usr/bin/env bun',
            "import { appendFileSync } from 'node:fs';",
            `appendFileSync(${JSON.stringify(spawnLog)}, JSON.stringify(process.argv.slice(2)) + '\\n');`,
        ].join('\n'),
        'utf-8',
    );
    Bun.spawnSync(['chmod', '+x', bin]);
    return {
        bin,
        spawnLog,
        coverUrl: 'https://podcast-media.salty.vip/production/images/item-test.png',
    };
}

/** A digest article Content with zh plus the locales the localize step produced. */
function digestContent(coverPath: string, locales: Record<string, { title: string; body: string }>): Content {
    return {
        title: `每日AI乱炖 · 2026-11-19`,
        body: '# 每日AI乱炖\n\n中文正文。\n',
        format: 'markdown',
        metadata: {
            runDate: '20261119',
            tags: ['ai-news', 'sub-category:ai-daily'],
            coverImage: coverPath,
            surfdash: { locales },
        },
    };
}

const EN = { title: 'Daily AI Stew · 2026-11-19', body: '# Daily AI Stew\n\nEnglish body.\n' };
const JA = { title: 'デイリーAIシチュー · 2026-11-19', body: '# デイリーAIシチュー\n\n日本語の本文。\n' };

/** Minimal artifact satisfying the cached-PNG check (signature + IHDR + IEND). */
function seedMermaidCache(source: string, cacheDir: string): string {
    const path = mermaidCachePath(source, cacheDir);
    mkdirSync(cacheDir, { recursive: true });
    writeFileSync(
        path,
        Buffer.concat([
            Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
            Buffer.from([0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]),
            Buffer.alloc(13),
            Buffer.from([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44]),
            Buffer.alloc(4),
        ]),
    );
    return path;
}

function localePath(locale: string): string {
    return join(ROOT, 'content', 'posts', 'articles', locale, SLUG, 'index.md');
}

const savedEnv = { root: process.env.SURFDASH_ROOT, bin: process.env.POSTSURFING_BIN };

afterEach(() => {
    if (savedEnv.root === undefined) delete process.env.SURFDASH_ROOT;
    else process.env.SURFDASH_ROOT = savedEnv.root;
    if (savedEnv.bin === undefined) delete process.env.POSTSURFING_BIN;
    else process.env.POSTSURFING_BIN = savedEnv.bin;
    rmSync(ROOT, { recursive: true, force: true });
});

describe('surfdash-pub locale set (0409 R2)', () => {
    test('AC3 — writes zh/en/ja with remote cover and spawns postsurfing once with the zh path', async () => {
        const { bin, spawnLog, coverUrl } = writeStubRoot(ROOT);
        process.env.SURFDASH_ROOT = ROOT;
        process.env.POSTSURFING_BIN = bin;

        const result = await new PostsurfingFileCliTransport().publish({
            content: digestContent(coverUrl, { en: EN, ja: JA }),
        });

        for (const locale of ['zh', 'en', 'ja']) {
            expect(existsSync(localePath(locale))).toBe(true);
            const md = readFileSync(localePath(locale), 'utf-8');
            expect(md).toContain(coverUrl);
            expect(existsSync(join(ROOT, 'content', 'posts', 'articles', locale, SLUG, 'assets', 'cover.png'))).toBe(
                false,
            );
        }
        const en = readFileSync(localePath('en'), 'utf-8');
        expect(en).toContain('Daily AI Stew');
        expect(en).toContain('English body.');
        expect(readFileSync(localePath('ja'), 'utf-8')).toContain('日本語の本文。');

        const spawns = readFileSync(spawnLog, 'utf-8').trim().split('\n');
        expect(spawns).toHaveLength(1);
        expect(JSON.parse(spawns[0] as string)).toEqual(['publish', localePath('zh')]);
        // The refusal did not fire: the run reached the site's own refine contract.
        expect(result.ok).toBe(false);
        expect(result.error).toContain('refine step did not run');
    });

    test('AC4 — a missing locale is refused before any spawn, effect none', async () => {
        const { bin, spawnLog, coverUrl } = writeStubRoot(ROOT);
        process.env.SURFDASH_ROOT = ROOT;
        process.env.POSTSURFING_BIN = bin;

        const result = await new PostsurfingFileCliTransport().publish({
            content: digestContent(coverUrl, { en: EN }),
        });

        expect(result.ok).toBe(false);
        expect(result.error).toContain('ja');
        expect(result.error).toContain('missing');
        expect((result.metadata?.itcDelivery as { effect?: string } | undefined)?.effect).toBe('none');
        expect(existsSync(spawnLog)).toBe(false);
    });

    test('an empty locale body counts as missing (an untranslated locale is not a locale)', async () => {
        const { bin, spawnLog, coverUrl } = writeStubRoot(ROOT);
        process.env.SURFDASH_ROOT = ROOT;
        process.env.POSTSURFING_BIN = bin;

        const result = await new PostsurfingFileCliTransport().publish({
            content: digestContent(coverUrl, { en: EN, ja: { title: JA.title, body: '   ' } }),
        });

        expect(result.ok).toBe(false);
        expect(result.error).toContain('ja');
        expect(existsSync(spawnLog)).toBe(false);
    });

    test('a refined non-primary locale is kept, not re-minted', async () => {
        const { bin, coverUrl } = writeStubRoot(ROOT);
        process.env.SURFDASH_ROOT = ROOT;
        process.env.POSTSURFING_BIN = bin;
        mkdirSync(join(ROOT, 'content', 'posts', 'articles', 'en', SLUG), { recursive: true });
        const refined = '---\ntitle: "site-owned"\nrefined: true\n---\n\nsite-owned body\n';
        writeFileSync(localePath('en'), refined, 'utf-8');

        await new PostsurfingFileCliTransport().publish({
            content: digestContent(coverUrl, { en: EN, ja: JA }),
        });

        expect(readFileSync(localePath('en'), 'utf-8')).toBe(refined);
        expect(readFileSync(localePath('ja'), 'utf-8')).toContain('日本語の本文。');
    });

    test('a non-digest post keeps writing zh only (the site requires locales for digests alone)', async () => {
        const { bin, spawnLog, coverUrl } = writeStubRoot(ROOT);
        process.env.SURFDASH_ROOT = ROOT;
        process.env.POSTSURFING_BIN = bin;

        const result = await new PostsurfingFileCliTransport().publish({
            content: {
                title: 'AI 2026-11-19',
                body: '# An IT article\n\nBody.\n',
                format: 'markdown',
                metadata: { runDate: '20261119', coverImage: coverUrl },
            },
        });

        expect(existsSync(localePath('zh'))).toBe(true);
        expect(existsSync(localePath('en'))).toBe(false);
        expect(readFileSync(spawnLog, 'utf-8').trim().split('\n')).toHaveLength(1);
        expect(result.error).toContain('refine step did not run');
    });
});

/**
 * Task 0461: the plugin declares one fixed-locale profile per supported locale, and an explicitly
 * supplied `metadata.locale` selects the single file a non-digest prepares.
 */
describe('per-locale profiles and metadata.locale precedence (0461)', () => {
    const manifestPath = join(import.meta.dir, '..', 'plugin.json');

    function article(coverUrl: string, metadata: Record<string, unknown> = {}): Content {
        return {
            title: 'An IT article',
            body: '# An IT article\n\nBody.\n',
            format: 'markdown',
            metadata: { runDate: '20261119', coverImage: coverUrl, ...metadata },
        };
    }

    /** The slug a non-digest article mints at this runDate. */
    const ARTICLE_SLUG = '20261119-an-it-article';

    /** Run the plugin's `prepare` operation (writes only, no spawn) and return its Result. */
    async function prepare(content: Content): Promise<Awaited<ReturnType<PostsurfingFileCliTransport['publish']>>> {
        const { bin } = writeStubRoot(ROOT);
        process.env.SURFDASH_ROOT = ROOT;
        process.env.POSTSURFING_BIN = bin;
        return await new PostsurfingFileCliTransport().publish({ content, options: { operation: 'prepare' } });
    }

    test('declares article-zh/article-ja/article-en with fixed locales in both mode bindings', () => {
        const manifest = parsePluginManifest(JSON.parse(readFileSync(manifestPath, 'utf-8')) as unknown);
        const publishing = manifest.publishing;
        expect(publishing?.defaultProfile).toBe('article');
        for (const locale of ['zh', 'ja', 'en'] as const) {
            const profile = publishing?.profiles[`article-${locale}`];
            expect(profile?.format).toBe('article');
            expect(profile?.locale).toBe(locale);
            expect(profile?.modes.draft?.metadata).toMatchObject({ published: false, locale });
            expect(profile?.modes.live?.metadata).toMatchObject({ published: true, locale });
        }
        // The source-locale default profile keeps its existing bindings.
        expect(publishing?.profiles.article?.locale).toBe('source');
        expect(publishing?.profiles.article?.modes.live?.metadata).toMatchObject({ published: true });
    });

    test('an explicit ja locale wins over a zh SURFDASH_LOCALE and mints one file with its canonical URL', async () => {
        process.env.SURFDASH_LOCALE = 'zh';
        try {
            const { coverUrl } = writeStubRoot(ROOT);
            const result = await prepare(article(coverUrl, { locale: 'ja' }));
            expect(result.ok).toBe(true);
            expect(String(result.metadata?.postPath)).toContain(join('articles', 'ja', ARTICLE_SLUG));
            expect(existsSync(join(ROOT, 'content', 'posts', 'articles', 'ja', ARTICLE_SLUG, 'index.md'))).toBe(true);
            expect(existsSync(localePath('zh'))).toBe(false);
            expect(String(result.metadata?.articleUrl)).toMatch(new RegExp(`/ja/posts/${ARTICLE_SLUG}$`));
        } finally {
            delete process.env.SURFDASH_LOCALE;
        }
    });

    test('English is a root URL, not a prefixed one', async () => {
        const { coverUrl } = writeStubRoot(ROOT);
        const result = await prepare(article(coverUrl, { locale: 'en' }));
        expect(result.ok).toBe(true);
        const url = String(result.metadata?.articleUrl);
        expect(url).not.toContain('/en/');
        expect(url).toMatch(new RegExp(`/posts/${ARTICLE_SLUG}$`));
    });

    test('an absent locale falls back to SURFDASH_LOCALE, then to zh', async () => {
        process.env.SURFDASH_LOCALE = 'ja';
        try {
            const { coverUrl } = writeStubRoot(ROOT);
            const result = await prepare(article(coverUrl));
            expect(String(result.metadata?.postPath)).toContain(join('articles', 'ja', ARTICLE_SLUG));
        } finally {
            delete process.env.SURFDASH_LOCALE;
        }

        const { coverUrl } = writeStubRoot(ROOT);
        const result = await prepare(article(coverUrl));
        expect(String(result.metadata?.postPath)).toContain(join('articles', 'zh', ARTICLE_SLUG));
    });

    test('an invalid supplied locale is refused before any write, naming metadata.locale', async () => {
        for (const supplied of ['', 'fr', 3, null]) {
            writeStubRoot(ROOT);
            process.env.SURFDASH_ROOT = ROOT;
            process.env.POSTSURFING_BIN = join(ROOT, 'postsurfing');
            const result = await new PostsurfingFileCliTransport().publish({
                content: article('https://podcast-media.salty.vip/production/images/item-test.png', {
                    locale: supplied,
                }),
                options: { operation: 'prepare' },
            });
            expect(result.ok).toBe(false);
            expect(result.error).toContain('metadata.locale');
            expect((result.metadata?.itcDelivery as { effect?: string } | undefined)?.effect).toBe('none');
            expect(existsSync(join(ROOT, 'content'))).toBe(false);
        }
    });

    test('an explicit locale leaves a sibling locale map untouched', async () => {
        const { coverUrl } = writeStubRoot(ROOT);
        const result = await prepare({
            ...article(coverUrl, { locale: 'ja' }),
            metadata: {
                runDate: '20261119',
                coverImage: coverUrl,
                locale: 'ja',
                surfdash: { locales: { en: EN, ja: JA } },
            },
        });
        expect(result.ok).toBe(true);
        expect(String(result.metadata?.postPath)).toContain(join('articles', 'ja', ARTICLE_SLUG));
        expect(existsSync(join(ROOT, 'content', 'posts', 'articles', 'zh', ARTICLE_SLUG))).toBe(false);
        expect(existsSync(join(ROOT, 'content', 'posts', 'articles', 'en', ARTICLE_SLUG))).toBe(false);
    });

    test('metadata.slug keeps translated articles on one shared slug across locales', async () => {
        const { coverUrl } = writeStubRoot(ROOT);
        const result = await prepare({
            ...article(coverUrl, { locale: 'zh' }),
            title: '中文标题测试',
            metadata: { runDate: '20261119', coverImage: coverUrl, locale: 'zh', slug: 'shared-article-slug' },
        });
        expect(result.ok).toBe(true);
        expect(String(result.metadata?.postPath)).toContain(join('articles', 'zh', '20261119-shared-article-slug'));
    });
});

describe('mermaid diagram hosting for Surfdash posts (0552)', () => {
    const SOURCE = 'graph TD\n  Zh[中文] --> Host[Hosted]';
    const SOURCE_JA = 'graph LR\n  Ja[日本語] --> Site[Surfdash]';

    test('prepare hosts one shared diagram PNG and rewrites every minted locale with the https URL', async () => {
        const { bin, coverUrl } = writeStubRoot(ROOT);
        process.env.SURFDASH_ROOT = ROOT;
        process.env.POSTSURFING_BIN = bin;
        const cacheDir = join(ROOT, 'mermaid-cache');
        const pngPath = seedMermaidCache(SOURCE, cacheDir);
        seedMermaidCache(SOURCE_JA, cacheDir);
        const uploaded: string[] = [];
        const uploader = async (filePath: string): Promise<string> => {
            uploaded.push(filePath);
            return `https://podcast-media.salty.vip/production/images/mermaid-${uploaded.length}.png`;
        };
        const translation = (body: string) => ({ title: 'It', body });
        const zhBody = `# 中文\n\n\`\`\`mermaid\n${SOURCE}\n\`\`\`\n\n图一说明\n\n\`\`\`mermaid\n${SOURCE_JA}\n\`\`\`\n\n图二说明\n`;
        const enBody = `# English\n\n\`\`\`mermaid\n${SOURCE}\n\`\`\`\n\nCaption EN\n`;
        const jaBody = `# 日本語\n\n\`\`\`mermaid\n${SOURCE}\n\`\`\`\n\nキャプション\n`;
        const content: Content = {
            title: 'Mermaid article',
            body: zhBody,
            format: 'markdown',
            metadata: {
                runDate: '20261119',
                coverImage: coverUrl,
                slug: 'mermaid-article',
                surfdash: { locales: { en: translation(enBody), ja: translation(jaBody) } },
            },
        };
        const transport = new PostsurfingFileCliTransport({ uploadImage: uploader, mermaidCacheDir: cacheDir });
        const result = await transport.publish({ content, options: { operation: 'prepare' } });

        expect(result.ok).toBe(true);
        // Two distinct sources -> two uploads; the shared diagram is hosted once across locales.
        expect(uploaded).toEqual([mermaidCachePath(SOURCE, cacheDir), mermaidCachePath(SOURCE_JA, cacheDir)]);
        const articlePath = (locale: string) =>
            join(ROOT, 'content', 'posts', 'articles', locale, '20261119-mermaid-article', 'index.md');
        for (const locale of ['zh', 'en', 'ja']) {
            const md = readFileSync(articlePath(locale), 'utf-8');
            expect(md).not.toContain('```mermaid');
            expect(md).not.toContain(cacheDir);
            expect(md).toContain('https://podcast-media.salty.vip/production/images/mermaid-');
        }
        const zh = readFileSync(articlePath('zh'), 'utf-8');
        expect(zh).toContain('图一说明');
        expect(zh).toContain('图二说明');
        expect(readFileSync(articlePath('en'), 'utf-8')).toContain('Caption EN');
        expect(readFileSync(articlePath('ja'), 'utf-8')).toContain('キャプション');
        // The input Content is untouched (R2).
        expect(content.body).toBe(zhBody);
        expect(pngPath).toContain(cacheDir);
    });

    test('diagram preparation failure returns effect none before any write or spawn', async () => {
        const { bin, spawnLog, coverUrl } = writeStubRoot(ROOT);
        process.env.SURFDASH_ROOT = ROOT;
        process.env.POSTSURFING_BIN = bin;
        const cacheDir = join(ROOT, 'mermaid-cache-err');
        const brokenBody = 'Intro\n\n```mermaid\ngraph TD\n  A-->B\n```\n\n```mermaid\ngraph LR\n  C-->D\n';
        const content = digestContent(coverUrl, {
            en: { title: 'EN', body: brokenBody },
            ja: { title: 'JA', body: JA.body },
        });
        const result = await new PostsurfingFileCliTransport({
            uploadImage: async () => 'https://podcast-media.salty.vip/production/images/none.png',
            mermaidCacheDir: cacheDir,
        }).publish({ content, options: { operation: 'prepare' } });

        expect(result.ok).toBe(false);
        expect(result.error).toContain('surfdash-pub mermaid diagram 2: unterminated mermaid fence');
        expect((result.metadata?.itcDelivery as { effect?: string } | undefined)?.effect).toBe('none');
        expect(existsSync(spawnLog)).toBe(false);
        expect(existsSync(join(ROOT, 'content'))).toBe(false);
    });

    test('hosting failure prevents success before any file write or spawn', async () => {
        const { bin, spawnLog, coverUrl } = writeStubRoot(ROOT);
        process.env.SURFDASH_ROOT = ROOT;
        process.env.POSTSURFING_BIN = bin;
        const cacheDir = join(ROOT, 'mermaid-cache-hostfail');
        seedMermaidCache(SOURCE, cacheDir);
        const content: Content = {
            title: 'Mermaid host failure',
            body: `# 中文\n\n\`\`\`mermaid\n${SOURCE}\n\`\`\`\n`,
            format: 'markdown',
            metadata: { runDate: '20261119', coverImage: coverUrl },
        };
        const result = await new PostsurfingFileCliTransport({
            uploadImage: async () => {
                throw new Error('microfeed 503');
            },
            mermaidCacheDir: cacheDir,
        }).publish({ content });

        expect(result.ok).toBe(false);
        expect(result.error).toContain('surfdash-pub mermaid diagram 1: image hosting failed');
        expect(result.error).toContain('microfeed 503');
        expect((result.metadata?.itcDelivery as { effect?: string } | undefined)?.effect).toBe('none');
        expect(existsSync(spawnLog)).toBe(false);
        expect(existsSync(join(ROOT, 'content'))).toBe(false);
    });

    test('a refined sibling post is kept byte-exact and its diagrams are not prepared or hosted', async () => {
        const { bin, coverUrl } = writeStubRoot(ROOT);
        process.env.SURFDASH_ROOT = ROOT;
        process.env.POSTSURFING_BIN = bin;
        const cacheDir = join(ROOT, 'mermaid-cache-refined');
        seedMermaidCache(SOURCE, cacheDir);
        const refinedPath = join(ROOT, 'content', 'posts', 'articles', 'en', '20261119-mermaid-refined', 'index.md');
        mkdirSync(join(ROOT, 'content', 'posts', 'articles', 'en', '20261119-mermaid-refined'), { recursive: true });
        const refined = '---\ntitle: "site-owned"\nrefined: true\n---\n\n```mermaid\nNOT A VALID DIAGRAM !!!\n```\n';
        writeFileSync(refinedPath, refined, 'utf-8');
        const uploaded: string[] = [];
        const content: Content = {
            title: 'Mermaid refined',
            body: `# 中文\n\n\`\`\`mermaid\n${SOURCE}\n\`\`\`\n\n中文说明\n`,
            format: 'markdown',
            metadata: {
                runDate: '20261119',
                coverImage: coverUrl,
                slug: 'mermaid-refined',
                surfdash: {
                    locales: {
                        en: { title: 'EN', body: '```mermaid\nNOT A VALID DIAGRAM !!!\n```\n' },
                        ja: { title: 'JA', body: JA.body },
                    },
                },
            },
        };
        const result = await new PostsurfingFileCliTransport({
            uploadImage: async (filePath: string) => {
                uploaded.push(filePath);
                return 'https://podcast-media.salty.vip/production/images/refined-zh.png';
            },
            mermaidCacheDir: cacheDir,
        }).publish({ content, options: { operation: 'prepare' } });

        expect(result.ok).toBe(true);
        // Only the fresh zh post's diagram was hosted; the refined en file (with invalid mermaid) was skipped.
        expect(uploaded).toEqual([mermaidCachePath(SOURCE, cacheDir)]);
        expect(readFileSync(refinedPath, 'utf-8')).toBe(refined);
        expect(
            readFileSync(
                join(ROOT, 'content', 'posts', 'articles', 'zh', '20261119-mermaid-refined', 'index.md'),
                'utf-8',
            ),
        ).toContain('https://podcast-media.salty.vip/production/images/refined-zh.png');
    });
});

describe('digest primary locale stays environment-owned (0461 R3)', () => {
    test('a digest keeps the env/default primary and mints the bundled set even with metadata.locale', async () => {
        const { bin, spawnLog, coverUrl } = writeStubRoot(ROOT);
        process.env.SURFDASH_ROOT = ROOT;
        process.env.POSTSURFING_BIN = bin;

        const content = digestContent(coverUrl, { en: EN, ja: JA });
        const result = await new PostsurfingFileCliTransport().publish({
            content: { ...content, metadata: { ...content.metadata, locale: 'ja' } },
        });

        // 0409's contract: zh is the entry point, with en/ja materialized beside it.
        for (const locale of ['zh', 'en', 'ja']) expect(existsSync(localePath(locale))).toBe(true);
        const spawns = readFileSync(spawnLog, 'utf-8').trim().split('\n');
        expect(JSON.parse(spawns[0] as string)).toEqual(['publish', localePath('zh')]);
        expect(result.error).toContain('refine step did not run');
    });
});
