import { describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Content } from '@gobing-ai/kk-core';
import { FakeFileCliTransport } from '@gobing-ai/publish-harness';
import { mermaidCachePath } from '@gobing-ai/publish-harness/mermaid-images';
import type { ModeEntry, ModeRunDeps } from '@gobing-ai/wechatmp-pub/flow';
import type { WechatLocator, WechatPage } from '@gobing-ai/wechatmp-pub/page';
import { composeArticleV2, PLUGIN_TARGET, runModeV2 } from '../src/flow';
import { importMarkdownFile } from '../src/import-md';
import { getPublishTransport, main, processPublishIO, Wechatmp2BrowserTransport } from '../src/index';
import { collectMarkdownImageResources, uploadResourcesOneByOne } from '../src/resources';

function makeLocator(
    overrides: Partial<WechatLocator & { first: () => WechatLocator; nth: () => WechatLocator }> = {},
): WechatLocator {
    return {
        first: () => makeLocator(overrides),
        nth: () => makeLocator(overrides),
        count: async () => 1,
        isVisible: async () => true,
        isEnabled: async () => true,
        click: async () => {},
        fill: async () => {},
        press: async () => {},
        textContent: async () => '',
        inputValue: async () => '',
        getAttribute: async () => null,
        setInputFiles: async () => {},
        ...overrides,
    } as unknown as WechatLocator;
}

function makeFakePage(
    overrides: {
        url?: string;
        evaluateFn?: (expression: string) => unknown;
        locatorFn?: (selector: string) => WechatLocator;
        setInputFilesFn?: (selector: string, files: string | string[]) => Promise<void>;
    } = {},
): WechatPage {
    const url = overrides.url ?? 'https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit_v2&token=12345';
    return {
        url: () => url,
        goto: async () => {},
        click: async () => {},
        fill: async () => {},
        setInputFiles: overrides.setInputFilesFn ?? (async () => {}),
        locator: (selector: string) =>
            overrides.locatorFn
                ? overrides.locatorFn(selector)
                : makeLocator({ isVisible: async () => !selector.includes('dialog') }),
        evaluate: async (expression: string) => (overrides.evaluateFn ? overrides.evaluateFn(expression) : null),
        waitForTimeout: async () => {},
        keyboard: { press: async () => {} },
    } as unknown as WechatPage;
}

function makeDeps(content: Content, pageOverride?: WechatPage): ModeRunDeps {
    const page = pageOverride ?? makeFakePage();
    return {
        entry: page,
        pages: () => [page],
        newPage: async () => page,
        content,
        publishStatus: 'draft',
        profileDir: '/tmp/fake-wechatmp-profile',
        driver: 'script',
        stepTimeoutMs: 500,
        pollMs: 5,
        submitSettleMs: 5,
        draftTimeoutMs: 200,
        submitAttempts: 1,
        draftBaseline: { stamp: null },
    };
}

describe('wechatmp2-pub transport & pre-browser validation', () => {
    it('refuses non-script driver before opening browser', async () => {
        const transport = new Wechatmp2BrowserTransport({ driver: 'agent' });
        const result = await transport.publish({
            content: { title: 'Test', body: 'Hello', format: 'wechat-article' },
            options: { target: PLUGIN_TARGET },
        });
        expect(result.ok).toBe(false);
        expect(result.target).toBe(PLUGIN_TARGET);
        expect(result.error).toContain("unsupported driver 'agent'");
    });

    it('refuses unknown operation or missing cover before opening browser', async () => {
        const transport = new Wechatmp2BrowserTransport({
            driver: 'script',
            checkSession: async () => {},
        });
        const badOp = await transport.publish({
            content: { title: 'Test', body: 'Hello', format: 'wechat-article' },
            options: { target: PLUGIN_TARGET, operation: 'unknown-op' },
        });
        expect(badOp.ok).toBe(false);
        expect(badOp.target).toBe(PLUGIN_TARGET);

        const missingCover = await transport.publish({
            content: { title: 'Test', body: 'Hello', format: 'wechat-article' },
            options: { target: PLUGIN_TARGET, operation: '文章' },
        });
        expect(missingCover.ok).toBe(false);
        expect(missingCover.target).toBe(PLUGIN_TARGET);
        expect(missingCover.error).toContain('cover');
    });

    it('refuses when checkSession or openPage fails, and fails when console never becomes ready', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'wechatmp2-transport-'));
        try {
            const cover = join(dir, 'cover.jpg');
            writeFileSync(cover, 'jpg');
            const content: Content = {
                title: 'Test',
                body: 'Body',
                format: 'wechat-article',
                metadata: { coverImage: cover },
            };

            const noSession = new Wechatmp2BrowserTransport({
                driver: 'script',
                checkSession: async () => {
                    throw new Error('session expired');
                },
            });
            const r1 = await noSession.publish({ content, options: { target: PLUGIN_TARGET } });
            expect(r1.ok).toBe(false);
            expect(r1.error).toContain('session expired');

            const openFail = new Wechatmp2BrowserTransport({
                driver: 'script',
                checkSession: async () => {},
                openPage: async () => {
                    throw new Error('browser crash');
                },
            });
            const r2 = await openFail.publish({ content, options: { target: PLUGIN_TARGET } });
            expect(r2.ok).toBe(false);
            expect(r2.error).toContain('browser crash');

            const notReadyPage = makeFakePage({ url: 'https://mp.weixin.qq.com/login' });
            let closed = false;
            const notReady = new Wechatmp2BrowserTransport({
                driver: 'script',
                checkSession: async () => {},
                consoleReadyTimeoutMs: 20,
                openPage: async () => ({
                    page: notReadyPage,
                    pages: () => [notReadyPage],
                    newPage: async () => notReadyPage,
                    close: async () => {
                        closed = true;
                    },
                }),
            });
            const r3 = await notReady.publish({ content, options: { target: PLUGIN_TARGET } });
            expect(r3.ok).toBe(false);
            expect(r3.error).toContain('no authenticated');
            expect(closed).toBe(true);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it('supports getPublishTransport, processPublishIO, and main CLI', async () => {
        const prev = process.env.KNOWLEDGE_KIT_PUBLISH_TRANSPORT;
        try {
            process.env.KNOWLEDGE_KIT_PUBLISH_TRANSPORT = 'fake';
            expect(getPublishTransport()).toBeInstanceOf(FakeFileCliTransport);
            delete process.env.KNOWLEDGE_KIT_PUBLISH_TRANSPORT;
            expect(getPublishTransport()).toBeInstanceOf(Wechatmp2BrowserTransport);

            const dir = mkdtempSync(join(tmpdir(), 'wechatmp2-io-'));
            try {
                const inPath = join(dir, 'in.json');
                const outPath = join(dir, 'out.json');
                writeFileSync(
                    inPath,
                    JSON.stringify({
                        title: 'Hello',
                        body: 'World',
                        format: 'wechat-article',
                        options: { operation: '文章' },
                    }),
                );
                await processPublishIO(inPath, outPath, new FakeFileCliTransport());
                const saved = JSON.parse(readFileSync(outPath, 'utf-8')) as { ok: boolean };
                expect(saved.ok).toBe(true);

                expect(await main([])).toBe(1);
                process.env.KNOWLEDGE_KIT_PUBLISH_TRANSPORT = 'fake';
                const outPath2 = join(dir, 'out2.json');
                expect(await main(['--in', inPath, '--out', outPath2])).toBe(0);
                expect(await main(['--in', join(dir, 'missing.json'), '--out', outPath])).toBe(1);
            } finally {
                rmSync(dir, { recursive: true, force: true });
            }
        } finally {
            if (prev === undefined) delete process.env.KNOWLEDGE_KIT_PUBLISH_TRANSPORT;
            else process.env.KNOWLEDGE_KIT_PUBLISH_TRANSPORT = prev;
        }
    });
});

describe('collectMarkdownImageResources', () => {
    it('collects local, file://, and remote images in document order and skips mmbiz.qpic.cn URLs', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'wechatmp2-collect-'));
        try {
            const imgA = join(dir, 'a.png');
            const imgB = join(dir, 'b.jpg');
            const imgC = join(dir, 'c.png');
            writeFileSync(imgA, 'png-bytes');
            writeFileSync(imgB, 'jpg-bytes');
            writeFileSync(imgC, 'png-c');

            const body = [
                '![already](https://mmbiz.qpic.cn/mmbiz_png/abc/0?wx_fmt=png)',
                '![localA](a.png)',
                '![remote](https://example.com/chart.png)',
                '<img src="b.jpg" alt="localB" />',
                `![fileUri](${pathToFileURL(imgC).href})`,
                '![localA-dup](a.png)',
            ].join('\n\n');
            const content: Content = {
                title: 'Collect test',
                format: 'wechat-article',
                metadata: { source: join(dir, 'article.md') },
                body,
            };

            const collected = await collectMarkdownImageResources(content, body);
            expect(collected).toEqual([
                { rawSrc: 'a.png', kind: 'local', localPath: imgA },
                { rawSrc: 'https://example.com/chart.png', kind: 'remote' },
                { rawSrc: 'b.jpg', kind: 'local', localPath: imgB },
                { rawSrc: pathToFileURL(imgC).href, kind: 'local', localPath: imgC },
            ]);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it('throws on unresolvable non-http image paths', async () => {
        const body = '![missing](does-not-exist.png)';
        const content: Content = {
            title: 'Bad img',
            format: 'wechat-article',
            body,
        };
        await expect(collectMarkdownImageResources(content, body)).rejects.toThrow(
            'could not be resolved locally or as http(s) URL',
        );
    });
});

describe('uploadResourcesOneByOne', () => {
    it('uploads local, inline-figure, and remote images one by one and rewrites Markdown URLs', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'wechatmp2-upload-'));
        try {
            const imgA = join(dir, 'a.png');
            const imgB = join(dir, 'b.png');
            const fig1 = join(dir, 'fig1.png');
            writeFileSync(imgA, 'png-a');
            writeFileSync(imgB, 'png-b');
            writeFileSync(fig1, 'fig-1');
            const fig1Sha = createHash('sha256').update('fig-1').digest('hex');

            const body = [
                '# Heading',
                '![Figure One](kk-inline:figure-1)',
                '![first](a.png)',
                '![remote](https://example.com/remote.png)',
                '<img src="b.png" />',
            ].join('\n\n');
            const content: Content = {
                title: 'Upload test',
                format: 'wechat-article',
                body,
                metadata: {
                    source: join(dir, 'article.md'),
                    wechatmp: {
                        inlineFigures: [
                            {
                                id: 'figure-1',
                                path: fig1,
                                sha256: fig1Sha,
                                altText: 'Figure One',
                                caption: 'Figure One',
                            },
                        ],
                    },
                },
            };

            const page = makeFakePage();
            const deps = makeDeps(content);
            const attachedOrder: string[] = [];
            const remoteOrder: string[] = [];
            const uploadedLocalUrls = [
                'https://mmbiz.qpic.cn/mmbiz_png/fig1/0?wx_fmt=png',
                'https://mmbiz.qpic.cn/mmbiz_png/localA/0?wx_fmt=png',
                'https://mmbiz.qpic.cn/mmbiz_png/localB/0?wx_fmt=png',
            ];

            const result = await uploadResourcesOneByOne(page, content, body, deps, {
                attachOne: async (_page, path) => {
                    attachedOrder.push(path);
                },
                waitForSrcs: async (_page, count) => uploadedLocalUrls.slice(0, count),
                transferRemote: async (_page, token, url) => {
                    expect(token).toBe('12345');
                    remoteOrder.push(url);
                    return 'https://mmbiz.qpic.cn/mmbiz_png/remote1/0?wx_fmt=png';
                },
            });

            expect(attachedOrder).toEqual([fig1, imgA, imgB]);
            expect(remoteOrder).toEqual(['https://example.com/remote.png']);
            expect(result.uploadedCount).toBe(4);
            expect(result.scratchImagesAttached).toBe(true);
            expect(result.markdown).toContain('![Figure One](https://mmbiz.qpic.cn/mmbiz_png/fig1/0?wx_fmt=png)');
            expect(result.markdown).toContain('![first](https://mmbiz.qpic.cn/mmbiz_png/localA/0?wx_fmt=png)');
            expect(result.markdown).toContain('![remote](https://mmbiz.qpic.cn/mmbiz_png/remote1/0?wx_fmt=png)');
            expect(result.markdown).toContain('<img src="https://mmbiz.qpic.cn/mmbiz_png/localB/0?wx_fmt=png" />');
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it('runs the shipped upload ops for local and remote images without an override', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'wechatmp2-default-ops-'));
        try {
            const img = join(dir, 'only.png');
            writeFileSync(img, 'png');
            const body = ['# Heading', '![only](only.png)', '![remote](https://example.com/remote.png)'].join('\n\n');
            const content: Content = {
                title: 'Default ops',
                format: 'wechat-article',
                body,
                metadata: { source: join(dir, 'article.md') },
            };
            const uploaded: string[] = [];
            const page = makeFakePage({
                setInputFilesFn: async (_selector, files) => {
                    uploaded.push(...(Array.isArray(files) ? files : [files]));
                },
                evaluateFn: (expr) => {
                    // No console modal is up, so the dialog sweep settles on its first probe.
                    if (expr.includes('.weui-desktop-dialog')) return false;
                    // The shipped transfer op dispatches uploadimg2cdn through the console page.
                    if (expr.includes('uploadimg2cdn')) {
                        return JSON.stringify({
                            kind: 'ok',
                            text: JSON.stringify({
                                errcode: 0,
                                file_id: 'remote-1',
                                url: 'https://mmbiz.qpic.cn/mmbiz_png/remote/0?wx_fmt=png',
                            }),
                        });
                    }
                    // The shipped ops read the body's uploaded image count and its CDN srcs.
                    if (expr.includes('__KK_WECHAT_BODY_IMAGE_COUNT__')) return uploaded.length;
                    if (expr.includes("querySelectorAll('img')")) {
                        return uploaded.map((_, index) => `https://mmbiz.qpic.cn/mmbiz_png/${index}/0?wx_fmt=png`);
                    }
                    return null;
                },
            });

            const result = await uploadResourcesOneByOne(page, content, body, makeDeps(content, page));

            expect(uploaded).toEqual([img]);
            expect(result.uploadedCount).toBe(2);
            expect(result.markdown).toContain('![only](https://mmbiz.qpic.cn/mmbiz_png/0/0?wx_fmt=png)');
            expect(result.markdown).toContain('![remote](https://mmbiz.qpic.cn/mmbiz_png/remote/0?wx_fmt=png)');
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it('fails loudly when remote transfer lacks token or returns non-CDN URL', async () => {
        const body = '![remote](https://example.com/x.png)';
        const content: Content = {
            title: 'Remote fail',
            format: 'wechat-article',
            body,
        };
        const noTokenPage = makeFakePage({ url: 'https://mp.weixin.qq.com/cgi-bin/home' });
        await expect(
            uploadResourcesOneByOne(noTokenPage, content, body, makeDeps(content, noTokenPage), {
                attachOne: async () => {},
                waitForSrcs: async () => [],
                transferRemote: async () => 'https://mmbiz.qpic.cn/x/0',
            }),
        ).rejects.toThrow('without a console token');

        const page = makeFakePage();
        await expect(
            uploadResourcesOneByOne(page, content, body, makeDeps(content, page), {
                attachOne: async () => {},
                waitForSrcs: async () => [],
                transferRemote: async () => 'https://evil.example.com/x.png',
            }),
        ).rejects.toThrow('did not return a WeChat CDN URL');
    });
});

describe('importMarkdownFile', () => {
    it('clicks #js_import_file, uploads a temp .md file, waits for body, and cleans up temp file', async () => {
        let clickedImport = false;
        let uploadedMdPath = '';
        let uploadedContent = '';

        const page = makeFakePage({
            locatorFn: (selector) =>
                makeLocator({
                    click: async () => {
                        if (selector.includes('js_import_file') || selector.includes('import_file')) {
                            clickedImport = true;
                        }
                    },
                }),
            setInputFilesFn: async (_selector, files) => {
                const filePath = Array.isArray(files) ? (files[0] ?? '') : files;
                uploadedMdPath = filePath;
                uploadedContent = readFileSync(filePath, 'utf-8');
            },
            evaluateFn: (expr) => {
                if (expr.includes('文档导入')) return false;
                if (expr.includes('innerText') || expr.includes('textContent')) return 42;
                return null;
            },
        });

        await importMarkdownFile(page, '# Hello\n\n| A | B |\n| - | - |\n| 1 | 2 |', {
            stepTimeoutMs: 1000,
            pollMs: 5,
            fileStem: 'unit-test-md',
        });

        expect(clickedImport).toBe(true);
        expect(uploadedMdPath).toContain('unit-test-md.md');
        expect(uploadedContent).toContain('| A | B |');
        expect(existsSync(uploadedMdPath)).toBe(false);
    });

    it('throws when 文档导入 never populates the editor body', async () => {
        const page = makeFakePage({
            evaluateFn: (expr) => {
                if (expr.includes('文档导入')) return true;
                return 0;
            },
        });
        await expect(
            importMarkdownFile(page, '# Empty', { stepTimeoutMs: 30, pollMs: 5, fileStem: 'timeout-md' }),
        ).rejects.toThrow('did not populate the editor body');
    });

    it('recovers when evaluate throws on the first poll before succeeding', async () => {
        let polls = 0;
        const page = makeFakePage({
            evaluateFn: (expr) => {
                polls += 1;
                if (polls <= 2) throw new Error('transient nav');
                if (expr.includes('文档导入')) return false;
                if (expr.includes('innerText') || expr.includes('textContent')) return 20;
                return null;
            },
        });
        await expect(
            importMarkdownFile(page, '# Recover', { stepTimeoutMs: 500, pollMs: 5, fileStem: 'recover-md' }),
        ).resolves.toBeUndefined();
    });
});

describe('composeArticleV2 and runModeV2', () => {
    it('fills 摘要/作者 before 文档导入 and fills title after 文档导入', async () => {
        const events: string[] = [];
        const dir = mkdtempSync(join(tmpdir(), 'wechatmp2-compose-'));
        try {
            const cover = join(dir, 'cover.jpg');
            writeFileSync(cover, 'jpg-bytes');

            const content: Content = {
                title: 'Real Article Title',
                body: '# Body Heading\n\nParagraph',
                format: 'wechat-article',
                metadata: {
                    coverImage: cover,
                    wechatmp: {
                        author: 'Robin',
                        digest: 'Summary',
                        skipLayout: true,
                    },
                },
            };

            const page = makeFakePage({
                locatorFn: (selector) =>
                    makeLocator({
                        fill: async (value) => {
                            if (selector.includes('js_description')) events.push(`digest:${value}`);
                            else if (selector.includes('author')) events.push(`author:${value}`);
                            else if (selector.includes('标题')) events.push(`title:${value}`);
                        },
                        textContent: async () => 'Real Article Title',
                        inputValue: async () => 'Real Article Title',
                    }),
                evaluateFn: (expr) => {
                    if (expr.includes('textarea#title')) {
                        return JSON.stringify({ observed: true, value: 'Real Article Title' });
                    }
                    if (expr.includes('selectAll')) {
                        events.push('clearScratch');
                        return true;
                    }
                    if (expr.includes('cover_wrap')) return false;
                    return null;
                },
            });
            const deps = makeDeps(content);
            const entry: ModeEntry = { editor: page, path: 'route', createType: 0 };

            const report = await composeArticleV2(
                { operation: '文章', images: [cover], digest: 'Summary' },
                deps,
                entry,
                {
                    uploadResources: async () => {
                        events.push('uploadResources');
                        return {
                            markdown: '# Body Heading\n\n![c](https://mmbiz.qpic.cn/mmbiz_jpg/c/0?wx_fmt=jpeg)',
                            uploadedCount: 1,
                            scratchImagesAttached: true,
                            warnings: [],
                        };
                    },
                    importMarkdown: async (_p, md) => {
                        events.push(`importMarkdown:${md.includes('https://mmbiz.qpic.cn/')}`);
                    },
                },
            );

            expect(report.titlePath).toBe('mirror-agreed');
            const idxDigest = events.indexOf('digest:Summary');
            const idxAuthor = events.indexOf('author:Robin');
            const idxUpload = events.indexOf('uploadResources');
            const idxClear = events.indexOf('clearScratch');
            const idxImport = events.indexOf('importMarkdown:true');
            const idxTitle = events.indexOf('title:Real Article Title');

            expect(idxDigest).toBeGreaterThanOrEqual(0);
            expect(idxAuthor).toBeGreaterThan(idxDigest);
            expect(idxUpload).toBeGreaterThan(idxAuthor);
            expect(idxClear).toBeGreaterThan(idxUpload);
            expect(idxImport).toBeGreaterThan(idxClear);
            expect(idxTitle).toBeGreaterThan(idxImport);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it('returns itcDelivery effect=none when enterMode fails in runModeV2', async () => {
        const page = makeFakePage({ url: 'https://mp.weixin.qq.com/cgi-bin/home' });
        const deps = makeDeps({ title: 'Fail entry', body: 'Hello', format: 'wechat-article' }, page);
        const result = await runModeV2({ operation: '文章', images: [] }, deps);
        expect(result.ok).toBe(false);
        expect(result.target).toBe(PLUGIN_TARGET);
        expect((result.metadata as Record<string, unknown> | undefined)?.itcDelivery).toEqual({
            schemaVersion: 1,
            effect: 'none',
        });
    });

    it('attaches cover when body has 0 uploaded images and skips 一键排版 unless applyLayout is requested', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'wechatmp2-cover-attach-'));
        try {
            const cover = join(dir, 'cover.jpg');
            writeFileSync(cover, 'jpg-bytes');
            const content: Content = {
                title: 'No Body Images',
                body: '# Heading only',
                format: 'wechat-article',
                metadata: { coverImage: cover },
            };
            let attachedFiles = 0;
            const page = makeFakePage({
                locatorFn: (selector) =>
                    makeLocator({
                        isVisible: async () => !selector.includes('dialog'),
                        textContent: async () => 'No Body Images',
                        inputValue: async () => 'No Body Images',
                    }),
                evaluateFn: (expr) => {
                    if (expr.includes('textarea#title')) {
                        return JSON.stringify({ observed: true, value: 'No Body Images' });
                    }
                    if (expr.includes('weui-desktop-dialog')) return false;
                    if (expr.includes('cover_wrap')) return false;
                    return null;
                },
            });
            const report = await composeArticleV2(
                { operation: '文章', images: [cover] },
                makeDeps(content, page),
                { editor: page, path: 'route', createType: 0 },
                {
                    uploadResources: async () => ({
                        markdown: '# Heading only',
                        uploadedCount: 0,
                        scratchImagesAttached: false,
                        warnings: [],
                    }),
                    importMarkdown: async () => {},
                    attachCoverImage: async () => {
                        attachedFiles += 1;
                    },
                    setCover: async () => null,
                    applyLayout: async () => 'layout warning',
                },
            );
            expect(attachedFiles).toBe(1);
            // 一键排版 replaces the 文档导入 body with flat paragraphs (2026-12-14), so the default
            // is to keep the import's own layout.
            expect(report.warnings).not.toContain('layout warning');
            const opted = await composeArticleV2(
                { operation: '文章', images: [cover] },
                makeDeps({ ...content, metadata: { ...content.metadata, wechatmp: { applyLayout: true } } }, page),
                { editor: page, path: 'route', createType: 0 },
                {
                    uploadResources: async () => ({
                        markdown: '# Heading only',
                        uploadedCount: 0,
                        scratchImagesAttached: false,
                        warnings: [],
                    }),
                    importMarkdown: async () => {},
                    attachCoverImage: async () => {},
                    setCover: async () => null,
                    applyLayout: async () => 'layout warning',
                },
            );
            expect(opted.warnings).toContain('layout warning');
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it('delegates non-文章 operations in runModeV2 and preserves PLUGIN_TARGET', async () => {
        const page = makeFakePage({ url: 'https://mp.weixin.qq.com/cgi-bin/home' });
        const deps = makeDeps({ title: 'Sticker', body: 'Hello', format: 'wechat-article' }, page);
        const result = await runModeV2({ operation: '贴图', images: [] }, deps);
        expect(result.ok).toBe(false);
        expect(result.target).toBe(PLUGIN_TARGET);
    });

    it('saves draft via runModeV2 and enforces enrichWarnings gate unless WECHATMP_ALLOW_PARTIAL_ENRICH=1', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'wechatmp2-runmode-'));
        const prevAllow = process.env.WECHATMP_ALLOW_PARTIAL_ENRICH;
        try {
            const cover = join(dir, 'cover.jpg');
            writeFileSync(cover, 'jpg-bytes');
            const content: Content = {
                title: 'RunModeV2 Draft',
                body: '# Heading\n\nBody',
                format: 'wechat-article',
                metadata: {
                    coverImage: cover,
                    wechatmp: {
                        skipLayout: true,
                        reward: true,
                    },
                },
            };
            const editorPage = makeFakePage({
                url: 'https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit_v2&action=edit&createType=0&token=12345',
                locatorFn: (selector) =>
                    makeLocator({
                        textContent: async () => 'RunModeV2 Draft',
                        inputValue: async () => 'RunModeV2 Draft',
                        count: async () => (selector.includes('reward') || selector.includes('赞赏') ? 0 : 1),
                        isVisible: async () => !selector.includes('dialog'),
                    }),
                evaluateFn: (expr) => {
                    if (expr.includes('textarea#title')) {
                        return JSON.stringify({ observed: true, value: 'RunModeV2 Draft' });
                    }
                    if (expr.includes('weui-desktop-dialog')) return false;
                    if (expr.includes('cover_wrap')) return false;
                    return null;
                },
            });
            const deps = makeDeps(content, editorPage);
            const overrides = {
                enterMode: async () => ({ editor: editorPage, path: 'route' as const, createType: 0 }),
                uploadResources: async () => ({
                    markdown: '# Heading\n\nBody',
                    uploadedCount: 0,
                    scratchImagesAttached: false,
                    warnings: [],
                }),
                importMarkdown: async () => {},
                attachCoverImage: async () => {},
                setCover: async () => null,
                enrichArticle: async () => ({
                    enrichWarnings: ['赞赏: disabled'],
                    capabilityWarnings: ['赞赏: disabled'],
                    coverWarnings: [],
                }),
                saveDraft: async () => ({ ok: true, target: 'wechatmp' }),
            };

            const gated = await runModeV2({ operation: '文章', images: [cover] }, deps, overrides);
            expect(gated.ok).toBe(false);
            expect(gated.target).toBe(PLUGIN_TARGET);
            expect(gated.error).toContain('draft saved but enrichment did not apply');

            process.env.WECHATMP_ALLOW_PARTIAL_ENRICH = '1';
            const allowedPartial = await runModeV2({ operation: '文章', images: [cover] }, deps, overrides);
            expect(allowedPartial.ok).toBe(true);
            expect(allowedPartial.target).toBe(PLUGIN_TARGET);
            delete process.env.WECHATMP_ALLOW_PARTIAL_ENRICH;

            const failedWithDiag = await runModeV2({ operation: '文章', images: [cover] }, deps, {
                ...overrides,
                saveDraft: async () => ({ ok: false, target: 'wechatmp', error: 'save failed' }),
            });
            expect(failedWithDiag.ok).toBe(false);
            expect(failedWithDiag.error).toContain('compose diagnostics');

            const publicOk = await runModeV2(
                { operation: '文章', images: [cover] },
                { ...deps, publishStatus: 'public' },
                {
                    ...overrides,
                    publishContent: async () => ({ ok: true, target: 'wechatmp', url: 'https://mp.weixin.qq.com/s/1' }),
                },
            );
            expect(publicOk.target).toBe(PLUGIN_TARGET);
        } finally {
            if (prevAllow === undefined) delete process.env.WECHATMP_ALLOW_PARTIAL_ENRICH;
            else process.env.WECHATMP_ALLOW_PARTIAL_ENRICH = prevAllow;
            rmSync(dir, { recursive: true, force: true });
        }
    });
});

describe('wechatmp2-pub mermaid diagram preparation (0552)', () => {
    it('replaces a mermaid fence with the cached PNG before resource upload and import', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'wechatmp2-mermaid-'));
        const source = 'graph TD\n  W2[图文] --> Import[导入]';
        const pngPath = mermaidCachePath(source);
        mkdirSync(join(pngPath, '..'), { recursive: true });
        writeFileSync(
            pngPath,
            Buffer.concat([
                Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
                Buffer.from([0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]),
                Buffer.alloc(13),
                Buffer.from([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44]),
                Buffer.alloc(4),
            ]),
        );
        try {
            const cover = join(dir, 'cover.jpg');
            writeFileSync(cover, 'jpg-bytes');
            const body = `# 标题\n\n\`\`\`mermaid\n${source}\n\`\`\`\n\n图注 说明\n`;
            const content: Content = {
                title: 'Mermaid 图文',
                body,
                format: 'wechat-article',
                metadata: { coverImage: cover },
            };
            const page = makeFakePage({
                locatorFn: () =>
                    makeLocator({ textContent: async () => 'Mermaid 图文', inputValue: async () => 'Mermaid 图文' }),
                evaluateFn: (expr) => {
                    if (expr.includes('textarea#title')) {
                        return JSON.stringify({ observed: true, value: 'Mermaid 图文' });
                    }
                    if (expr.includes('weui-desktop-dialog')) return false;
                    return null;
                },
            });
            let uploadedMarkdown = '';
            let importedMarkdown = '';
            const report = await composeArticleV2(
                { operation: '文章', images: [cover] },
                makeDeps(content, page),
                { editor: page, path: 'route', createType: 0 },
                {
                    uploadResources: async (_p, _content, markdown) => {
                        uploadedMarkdown = markdown;
                        return {
                            markdown: markdown
                                .split(`(${pngPath})`)
                                .join('(https://mmbiz.qpic.cn/mmbiz_png/mermaid/0?wx_fmt=png)'),
                            uploadedCount: 1,
                            scratchImagesAttached: false,
                            warnings: [],
                        };
                    },
                    importMarkdown: async (_p, markdown) => {
                        importedMarkdown = markdown;
                    },
                    attachCoverImage: async () => {},
                    setCover: async () => null,
                    enrichArticle: async () => ({ enrichWarnings: [], capabilityWarnings: [], coverWarnings: [] }),
                    applyLayout: async () => null,
                },
            );
            expect(report.titlePath).toBe('mirror-agreed');
            expect(uploadedMarkdown).toContain(`![mermaid diagram 1](${pngPath})`);
            expect(uploadedMarkdown).not.toContain('```mermaid');
            expect(uploadedMarkdown).toContain('图注 说明');
            expect(importedMarkdown).toContain('https://mmbiz.qpic.cn/mmbiz_png/mermaid/0?wx_fmt=png');
            expect(importedMarkdown).not.toContain('```mermaid');
            // Input Content is untouched (R2).
            expect(content.body).toBe(body);
        } finally {
            rmSync(pngPath, { force: true });
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it('invalid Mermaid in the second block fails runModeV2 before import with channel and index', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'wechatmp2-mermaid-err-'));
        try {
            const cover = join(dir, 'cover.jpg');
            writeFileSync(cover, 'jpg-bytes');
            const content: Content = {
                title: 'Bad Mermaid',
                body: '```mermaid\ngraph TD\n  A-->B\n```\n\n```mermaid\ngraph LR\n  C-->D\n',
                format: 'wechat-article',
                metadata: { coverImage: cover },
            };
            const page = makeFakePage();
            let imported = false;
            const result = await runModeV2({ operation: '文章', images: [cover] }, makeDeps(content, page), {
                enterMode: async () => ({ editor: page, path: 'route', createType: 0 }),
                importMarkdown: async () => {
                    imported = true;
                },
            });
            expect(result.ok).toBe(false);
            expect(result.target).toBe(PLUGIN_TARGET);
            expect(result.error).toContain('wechatmp2-pub mermaid diagram 2: unterminated mermaid fence');
            expect((result.metadata as Record<string, unknown> | undefined)?.itcDelivery).toEqual({
                schemaVersion: 1,
                effect: 'none',
            });
            expect(imported).toBe(false);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
});
