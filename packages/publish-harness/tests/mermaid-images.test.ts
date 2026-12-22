import { describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    isValidMermaidPng,
    mermaidCacheDir,
    mermaidCacheKey,
    mermaidCachePath,
    prepareMermaidImages,
} from '../src/mermaid-images';

const temps: string[] = [];

function tempDir(label: string): string {
    const dir = mkdtempSync(join(tmpdir(), `kk-mermaid-unit-${label}-`));
    temps.push(dir);
    return dir;
}

function minimalPng(): Buffer {
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        Buffer.from([0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]),
        Buffer.alloc(13),
        Buffer.from([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44]),
        Buffer.alloc(4),
    ]);
}

describe('mermaid-images helpers', () => {
    test('cache identity is deterministic over exact source and renderer settings', () => {
        expect(mermaidCacheKey('graph TD;\n A-->B')).toBe(mermaidCacheKey('graph TD;\n A-->B'));
        expect(mermaidCacheKey('graph TD;\n A-->B')).not.toBe(mermaidCacheKey('graph TD;\n A-->C'));
        const dir = tempDir('key');
        expect(mermaidCachePath('graph TD;\n A-->B', dir)).toBe(
            join(dir, `${mermaidCacheKey('graph TD;\n A-->B')}.png`),
        );
        expect(mermaidCachePath('graph TD;\n A-->B')).toContain(join('kk-mermaid-v1', ''));
        expect(mermaidCacheDir()).toBe(join(tmpdir(), 'kk-mermaid-v1'));
    });

    test('PNG validation treats synthetic, missing, truncated and non-PNG files correctly', async () => {
        const dir = tempDir('png');
        const good = join(dir, 'good.png');
        writeFileSync(good, minimalPng());
        expect(await isValidMermaidPng(good)).toBe(true);
        expect(await isValidMermaidPng(join(dir, 'absent.png'))).toBe(false);
        const truncated = join(dir, 'truncated.png');
        writeFileSync(truncated, minimalPng().subarray(0, 20));
        expect(await isValidMermaidPng(truncated)).toBe(false);
        const garbage = join(dir, 'garbage.png');
        writeFileSync(garbage, 'not a png');
        expect(await isValidMermaidPng(garbage)).toBe(false);
    });

    test('plain markdown and non-mermaid fences never invoke the renderer', async () => {
        const dir = tempDir('fast');
        let renders = 0;
        const renderPng = async (): Promise<void> => {
            renders += 1;
        };
        const markdown = '# Title\n\n```ts\nconst x = 1;\n```\n\n~~~json\n{"mermaid": true}\n~~~\n';
        const result = await prepareMermaidImages(markdown, { channel: 'unit-pub', cacheDir: dir, renderPng });
        expect(result).toEqual({ markdown, images: [] });
        expect(renders).toBe(0);
    });

    test('tilde fences replace like backtick fences and keep the closing newline', async () => {
        const dir = tempDir('tilde');
        const source = 'graph TD;\n A-->B';
        const markdown = `Intro\n\n~~~mermaid\n${source}\n~~~\nAfter\n`;
        const result = await prepareMermaidImages(markdown, {
            channel: 'unit-pub',
            cacheDir: dir,
            renderPng: async (_source, outPath) => {
                writeFileSync(outPath, minimalPng());
            },
        });
        expect(result.images).toHaveLength(1);
        expect(result.markdown).toBe(`Intro\n\n![mermaid diagram 1](${mermaidCachePath(source, dir)})\nAfter\n`);
    });

    test('missing artifact is rendered and published atomically, without a temp file left behind', async () => {
        const dir = tempDir('atomic');
        const source = 'graph TD;\n A-->B';
        const expected = mermaidCachePath(source, dir);
        const result = await prepareMermaidImages(`\`\`\`mermaid\n${source}\n\`\`\`\n`, {
            channel: 'unit-pub',
            cacheDir: dir,
            renderPng: async (_source, outPath) => {
                writeFileSync(outPath, minimalPng());
            },
        });
        expect(result.images[0]?.path).toBe(expected);
        expect(existsSync(expected)).toBe(true);
        expect(existsSync(join(dir, `.${mermaidCacheKey(source)}-${process.pid}-x.tmp`))).toBe(false);
    });

    test('empty and unterminated fences reject with the channel and one-based index', async () => {
        const dir = tempDir('scan');
        await expect(prepareMermaidImages('```mermaid\n```\n', { channel: 'unit-pub', cacheDir: dir })).rejects.toThrow(
            'unit-pub mermaid diagram 1: empty diagram source',
        );
        await expect(
            prepareMermaidImages('```mermaid\ngraph TD\n A-->B\n', { channel: 'unit-pub', cacheDir: dir }),
        ).rejects.toThrow('unit-pub mermaid diagram 1: unterminated mermaid fence');
    });

    test('a renderer rejection after the timeout is absorbed, never an unhandled rejection', async () => {
        const dir = tempDir('late');
        let lateReject: ((error: Error) => void) | undefined;
        const renderPng = async (): Promise<void> => {
            await new Promise<void>((_resolve, reject) => {
                lateReject = reject;
            });
        };
        const pending = prepareMermaidImages('```mermaid\ngraph TD\n A-->B\n```\n', {
            channel: 'unit-pub',
            cacheDir: dir,
            timeoutMs: 20,
            renderPng,
        });
        await expect(pending).rejects.toThrow('unit-pub mermaid diagram 1: render timed out after 20ms');
        lateReject?.(new Error('late render failure'));
        await new Promise((resolve) => setTimeout(resolve, 10));
    });
});

process.on('exit', () => {
    while (temps.length > 0) {
        const dir = temps.pop();
        if (dir) rmSync(dir, { recursive: true, force: true });
    }
});
