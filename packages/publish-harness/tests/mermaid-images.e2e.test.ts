import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import {
    isValidMermaidPng,
    mermaidCacheDir,
    mermaidCachePath,
    prepareMermaidImages,
    resolveMermaidBrowserAsset,
} from '../src/mermaid-images';

const FIXTURE = readFileSync(join(import.meta.dir, 'fixtures', 'mermaid-article.md'), 'utf-8');
const temps: string[] = [];

function tempCache(label = 'cache'): string {
    const dir = mkdtempSync(join(tmpdir(), `kk-mermaid-${label}-`));
    temps.push(dir);
    return dir;
}

afterEach(() => {
    while (temps.length > 0) {
        const dir = temps.pop();
        if (dir) rmSync(dir, { recursive: true, force: true });
    }
});

/** Minimal artifact that satisfies the PNG completeness check (signature + IHDR + IEND). */
function minimalPng(): Buffer {
    const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const ihdr = Buffer.concat([Buffer.from([0, 0, 0, 13]), Buffer.from('IHDR'), Buffer.alloc(13)]);
    const iend = Buffer.concat([Buffer.from([0, 0, 0, 0]), Buffer.from('IEND'), Buffer.alloc(4)]);
    return Buffer.concat([signature, ihdr, iend]);
}

function writeMinimalPng(path: string): void {
    writeFileSync(path, minimalPng());
}

describe('mermaid-images shared preparation (0552)', () => {
    test('real Chromium renders the multilingual fixture, keeps surrounding bytes exact and emits valid PNGs', async () => {
        const cacheDir = tempCache('fixture');
        const prepared = await prepareMermaidImages(FIXTURE, { channel: 'fixture-pub', cacheDir, timeoutMs: 60_000 });

        expect(prepared.images).toHaveLength(3);
        expect(prepared.images.map((image) => image.index)).toEqual([1, 2, 3]);
        expect(new Set(prepared.images.map((image) => image.path)).size).toBe(3);
        for (const image of prepared.images) {
            expect(image.path.startsWith(cacheDir)).toBe(true);
            expect(existsSync(image.path)).toBe(true);
            expect(await isValidMermaidPng(image.path)).toBe(true);
            expect(statSync(image.path).size).toBeGreaterThan(1_000);
            expect(prepared.markdown).toContain(`![mermaid diagram ${image.index}](${image.path})`);
        }
        expect(prepared.markdown).not.toContain('A[输入 Input]');
        expect(prepared.markdown).not.toContain('sequenceDiagram');
        expect(prepared.markdown).not.toContain('stateDiagram-v2');
        // Surrounding text, captions, table, ordinary image and the non-mermaid fence stay byte-exact.
        for (const kept of [
            'Intro paragraph before any diagram: 图表示例 — 図の例 — diagram sample.',
            'Diagram one caption: 流程图 — フロー図 — flow overview.',
            'Diagram two caption: 时序图 — シーケンス図 — sequence overview.',
            'Diagram three caption: 状态图 — 状態図 — state overview.',
            '| Column A | Column B |\n| --- | --- |\n| 中文 | English |\n| 日本語 | Done |',
            'Ordinary image: ![existing chart](assets/ordinary.png)',
            '```mermaid\nflowchart TD\n  Inside --> Fence\n```',
            'Closing paragraph after all blocks.\n',
        ]) {
            expect(prepared.markdown).toContain(kept);
        }
        // Diagram order: each replacement sits before its caption.
        const one = prepared.markdown.indexOf('mermaid diagram 1');
        const capOne = prepared.markdown.indexOf('Diagram one caption');
        const two = prepared.markdown.indexOf('mermaid diagram 2');
        const capTwo = prepared.markdown.indexOf('Diagram two caption');
        const three = prepared.markdown.indexOf('mermaid diagram 3');
        expect(one).toBeGreaterThan(-1);
        expect(one).toBeLessThan(capOne);
        expect(capOne).toBeLessThan(two);
        expect(two).toBeLessThan(capTwo);
        expect(capTwo).toBeLessThan(three);
    }, 120_000);

    test('identical source reuses the cached PNG within one article and across retries', async () => {
        const cacheDir = tempCache('reuse');
        const source = 'graph LR\n  A[开始] --> B[结束]';
        const markdown = `\`\`\`mermaid\n${source}\n\`\`\`\n\nFirst caption 甲\n\n\`\`\`mermaid\n${source}\n\`\`\`\n\nSecond caption 乙\n`;
        const first = await prepareMermaidImages(markdown, { channel: 'fixture-pub', cacheDir, timeoutMs: 60_000 });
        expect(first.images).toHaveLength(2);
        expect(first.images[0]?.path).toBe(first.images[1]?.path);
        expect(first.markdown).toContain('First caption 甲');
        expect(first.markdown).toContain('Second caption 乙');
        expect(first.markdown.match(/```mermaid/g) ?? []).toHaveLength(0);
        const path = first.images[0]?.path ?? '';
        const before = statSync(path).mtimeMs;

        // Retry with the same local cache: same PNG, no re-render rewrites it.
        await new Promise((resolve) => setTimeout(resolve, 20));
        const second = await prepareMermaidImages(markdown, {
            channel: 'fixture-pub',
            cacheDir,
            timeoutMs: 60_000,
        });
        expect(second.images.map((image) => image.path)).toEqual([path, path]);
        expect(second.markdown).toBe(first.markdown);
        expect(statSync(path).mtimeMs).toBe(before);
        // Order preserved: first occurrence precedes its caption, second precedes the other caption.
        expect(second.markdown.indexOf('mermaid diagram 1')).toBeLessThan(second.markdown.indexOf('First caption'));
        expect(second.markdown.indexOf('mermaid diagram 2')).toBeLessThan(second.markdown.indexOf('Second caption'));
    }, 120_000);

    test('renderer runs once for duplicate source occurrences and never on a cache-hit retry', async () => {
        const cacheDir = tempCache('count');
        let renders = 0;
        const renderPng = async (_source: string, outPath: string): Promise<void> => {
            renders += 1;
            writeMinimalPng(outPath);
        };
        const markdown =
            'Intro\n\n```mermaid\ngraph TD\n A-->B\n```\n\nCaption one\n\n```mermaid\ngraph TD\n A-->B\n```\n\nCaption two\n';
        const first = await prepareMermaidImages(markdown, { channel: 'fixture-pub', cacheDir, renderPng });
        expect(renders).toBe(1);
        expect(first.images).toHaveLength(2);
        expect(first.images[0]?.path).toBe(first.images[1]?.path);
        expect(first.markdown.startsWith('Intro\n\n![mermaid diagram 1](')).toBe(true);
        expect(first.markdown).toContain('\n\nCaption one\n\n![mermaid diagram 2](');
        expect(first.markdown.endsWith('\n\nCaption two\n')).toBe(true);

        const second = await prepareMermaidImages(markdown, { channel: 'fixture-pub', cacheDir, renderPng });
        expect(renders).toBe(1);
        expect(second.markdown).toBe(first.markdown);
    });

    test('missing, empty, unterminated and invalid blocks fail with channel and one-based index', async () => {
        const cacheDir = tempCache('errors');
        let renders = 0;
        const renderPng = async (_source: string, outPath: string): Promise<void> => {
            renders += 1;
            writeMinimalPng(outPath);
        };
        const empty = '```mermaid\n\ngraph TD\n A-->B\n```\n\n```mermaid\n   \n```\n';
        await expect(prepareMermaidImages(empty, { channel: 'fixture-pub', cacheDir, renderPng })).rejects.toThrow(
            /fixture-pub mermaid diagram 2: empty diagram source/,
        );
        expect(renders).toBe(0);

        const unterminated = '```mermaid\ngraph TD\n A-->B\n```\n\n~~~mermaid\ngraph LR\n X-->Y\n';
        await expect(
            prepareMermaidImages(unterminated, { channel: 'fixture-pub', cacheDir, renderPng }),
        ).rejects.toThrow(/fixture-pub mermaid diagram 2: unterminated mermaid fence/);
        expect(renders).toBe(0);

        // Invalid Mermaid syntax is rejected by the real Chromium renderer (index 2, source never echoed).
        const validSource = 'graph TD\n  A-->B';
        writeMinimalPng(mermaidCachePath(validSource, cacheDir));
        const invalid =
            '```mermaid\ngraph TD\n  A-->B\n```\n\n```mermaid\nSECRET_SOURCE_SHOULD_NOT_LEAK not a diagram !!!\n```\n';
        let invalidMessage = '';
        try {
            await prepareMermaidImages(invalid, { channel: 'fixture-pub', cacheDir, timeoutMs: 30_000 });
        } catch (error) {
            invalidMessage = error instanceof Error ? error.message : String(error);
        }
        expect(invalidMessage).toContain('fixture-pub mermaid diagram 2');
        expect(invalidMessage).not.toContain('SECRET_SOURCE_SHOULD_NOT_LEAK');
    }, 60_000);

    test('ordinary fences, mermaid-looking inner text and plain bodies take the no-render fast path', async () => {
        const cacheDir = tempCache('fast');
        let renders = 0;
        const renderPng = async (): Promise<void> => {
            renders += 1;
        };
        const plain = '# Title\n\nJust text with `mermaid` inline.\n';
        const plainResult = await prepareMermaidImages(plain, { channel: 'fixture-pub', cacheDir, renderPng });
        expect(plainResult).toEqual({ markdown: plain, images: [] });

        const nested = '````markdown\n```mermaid\ngraph TD\n  A-->B\n```\n````\n~~~mermaid\n```\nnot-a-close\n~~~\n';
        // The tilde block with mermaid info IS a mermaid block whose source is "```\nnot-a-close".
        // (Only the four-backtick wrapper's inner lines are ignored.)
        expect(renders).toBe(0);
        const nestedPrepared = await prepareMermaidImages(nested, {
            channel: 'fixture-pub',
            cacheDir,
            renderPng: async (_source, outPath) => {
                renders += 1;
                writeMinimalPng(outPath);
            },
        });
        expect(nestedPrepared.images).toHaveLength(1);
        expect(renders).toBe(1);
        expect(nestedPrepared.markdown).toContain('```mermaid\ngraph TD\n  A-->B\n```');
    });

    test('renderer timeout fails loud with the channel and index', async () => {
        const cacheDir = tempCache('timeout');
        const markdown = '```mermaid\ngraph TD\n A-->B\n```\n';
        const never = async (): Promise<void> => await new Promise<void>(() => {});
        await expect(
            prepareMermaidImages(markdown, { channel: 'fixture-pub', cacheDir, timeoutMs: 50, renderPng: never }),
        ).rejects.toThrow(/fixture-pub mermaid diagram 1: render timed out after 50ms/);
    });

    test('corrupt or truncated cache artifacts are treated as misses and recovered atomically', async () => {
        const cacheDir = tempCache('recovery');
        const source = 'graph TD\n  Recover-->Me';
        const target = mermaidCachePath(source, cacheDir);
        writeFileSync(target, minimalPng().subarray(0, 20));
        expect(await isValidMermaidPng(target)).toBe(false);
        let renders = 0;
        const prepared = await prepareMermaidImages(`\`\`\`mermaid\n${source}\n\`\`\`\n`, {
            channel: 'fixture-pub',
            cacheDir,
            renderPng: async (_src, outPath) => {
                renders += 1;
                writeMinimalPng(outPath);
            },
        });
        expect(renders).toBe(1);
        expect(prepared.images[0]?.path).toBe(target);
        expect(await isValidMermaidPng(target)).toBe(true);

        writeFileSync(target, 'not a png at all');
        const recovered = await prepareMermaidImages(`\`\`\`mermaid\n${source}\n\`\`\`\n`, {
            channel: 'fixture-pub',
            cacheDir,
            renderPng: async (_src, outPath) => {
                renders += 1;
                writeMinimalPng(outPath);
            },
        });
        expect(renders).toBe(2);
        expect(await isValidMermaidPng(recovered.images[0]?.path ?? '')).toBe(true);
    });

    test('closing fence newline style is preserved and default cache lives under OS tmp kk-mermaid-v1', async () => {
        const cacheDir = tempCache('newline');
        const crlf = 'Intro line\r\n```mermaid\r\ngraph TD;\r\nA-->B\r\n```\r\nAfter line\r\n';
        const prepared = await prepareMermaidImages(crlf, {
            channel: 'fixture-pub',
            cacheDir,
            renderPng: async (_source, outPath) => {
                writeMinimalPng(outPath);
            },
        });
        expect(prepared.markdown).toContain('Intro line\r\n');
        expect(prepared.markdown).toContain(')\r\nAfter line\r\n');
        expect(prepared.markdown.endsWith('After line\r\n')).toBe(true);
        expect(mermaidCacheDir()).toBe(join(tmpdir(), 'kk-mermaid-v1'));
    });

    test('bundled asset resolves beside a staged plugin outside the checkout and renders offline', async () => {
        // Ensure the source build artifact exists, then copy only the asset into an isolated dir.
        const repoAsset = await resolveMermaidBrowserAsset();
        const stagedDist = tempCache('staged-dist');
        await Bun.write(join(stagedDist, 'mermaid.browser.js'), repoAsset);
        const stagedAsset = await resolveMermaidBrowserAsset(stagedDist);
        expect(stagedAsset.length).toBeGreaterThan(100_000);
        expect(stagedAsset).toBe(repoAsset);
        // The isolated dir has no node_modules and no checkout path; a missing sibling refuses.
        await expect(resolveMermaidBrowserAsset(join(stagedDist, 'missing'))).rejects.toThrow(
            /mermaid browser asset 'mermaid\.browser\.js' is missing beside the runner/,
        );
        const browser = await chromium.launch({ headless: true });
        try {
            const context = await browser.newContext({ offline: true });
            await context.route('**/*', (route) => route.abort());
            const page = await context.newPage();
            await page.setContent('<!doctype html><html><body><div id="host"></div></body></html>');
            await page.addScriptTag({ content: stagedAsset });
            const rendered = await page.evaluate(`(async () => {
                    const mermaid = globalThis.mermaid;
                    if (!mermaid) return 'missing';
                    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'default' });
                    const source = 'graph TD;\\n A[离线] --> B[Offline]';
                    await mermaid.parse(source);
                    const result = await mermaid.render('staged-check', source);
                    return result.svg.includes('<svg') ? 'ok' : 'bad-svg';
                })()`);
            expect(rendered).toBe('ok');
            const network = await page.evaluate(
                `fetch('https://example.com/never').then(() => 'reached', () => 'blocked')`,
            );
            expect(network).toBe('blocked');
        } finally {
            await browser.close();
        }
    }, 120_000);
});
