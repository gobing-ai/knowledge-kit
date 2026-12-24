import { createHash, randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';
import { chmod, lstat, mkdirExclusive, rename, unlink } from './bot-fs';

/** OS temporary cache directory for rendered Mermaid PNGs (never served remotely). */
export const MERMAID_CACHE_DIR_NAME = 'kk-mermaid-v1';

/**
 * Renderer identity and fixed settings. Changing any of these invalidates every cached PNG, so a
 * stale artifact can never satisfy a different renderer configuration.
 */
export const MERMAID_RENDERER_ID =
    'mermaid@13.0.0;theme=default;colorScheme=light;deviceScaleFactor=2;securityLevel=strict;viewport=1200x900';

const MERMAID_ASSET_NAME = 'mermaid.browser.js';
const MERMAID_BROWSER_ENTRY = 'mermaid-browser-entry.ts';
const DEFAULT_RENDER_TIMEOUT_MS = 30_000;
const MAX_PNG_BYTES = 25 * 1024 * 1024;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MERMAID_INIT_SCRIPT: Record<string, unknown> = {
    startOnLoad: false,
    securityLevel: 'strict',
    theme: 'default',
    fontFamily: 'sans-serif',
    suppressErrorRendering: true,
    flowcharts: { htmlLabels: false },
    // Source-controlled directives must not override the fixed theme/security/settings.
    secure: [
        'secure',
        'securityLevel',
        'startOnLoad',
        'theme',
        'themeVariables',
        'fontFamily',
        'suppressErrorRendering',
        'flowcharts',
    ],
};

/** One rendered diagram occurrence in document order (one-based index + absolute PNG path). */
export interface MermaidImageOccurrence {
    index: number;
    path: string;
    alt: string;
}

/** Ordered Markdown and diagram occurrences produced by {@link prepareMermaidImages}. */
export interface PreparedMermaidImages {
    markdown: string;
    images: MermaidImageOccurrence[];
}

/** Injectable render leg; production uses the bundled Mermaid asset in an isolated Chromium page. */
export type MermaidPngRenderer = (
    source: string,
    outPath: string,
    context: { channel: string; index: number; timeoutMs: number },
) => Promise<void>;

/** Options for {@link prepareMermaidImages}: channel label plus optional timeout and test seams. */
export interface PrepareMermaidImagesOptions {
    channel: string;
    timeoutMs?: number;
    /** Override the default OS temporary cache directory (tests). */
    cacheDir?: string;
    /** Override the Chromium renderer (tests). */
    renderPng?: MermaidPngRenderer;
}

interface MermaidFenceBlock {
    index: number;
    source: string;
    start: number;
    end: number;
    closingEol: string;
}

interface SourceLine {
    text: string;
    start: number;
    end: number;
    eol: string;
}

class MermaidImageError extends Error {
    constructor(
        readonly channel: string,
        readonly index: number,
        readonly reason: string,
    ) {
        super(`${channel} mermaid diagram ${index}: ${reason}`);
        this.name = 'MermaidImageError';
    }
}

function splitSourceLines(markdown: string): SourceLine[] {
    const lines: SourceLine[] = [];
    let pos = 0;
    while (pos < markdown.length) {
        const nl = markdown.indexOf('\n', pos);
        if (nl === -1) {
            lines.push({ text: markdown.slice(pos), start: pos, end: markdown.length, eol: '' });
            break;
        }
        const cr = nl > pos && markdown[nl - 1] === '\r';
        lines.push({
            text: markdown.slice(pos, cr ? nl - 1 : nl),
            start: pos,
            end: nl + 1,
            eol: cr ? '\r\n' : '\n',
        });
        pos = nl + 1;
    }
    return lines;
}

/**
 * Scan standalone backtick/tilde fences, interpreting only the `mermaid` info token. Other fenced
 * blocks are skipped whole so Mermaid-looking lines inside them stay untouched; surrounding bytes
 * and the closing line's original newline are preserved.
 */
function scanMermaidFences(markdown: string, channel: string): MermaidFenceBlock[] {
    const lines = splitSourceLines(markdown);
    const blocks: MermaidFenceBlock[] = [];
    let diagramIndex = 0;
    for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        if (line === undefined) continue;
        const open = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line.text);
        if (open === null) continue;
        const delimiter = open[1] ?? '';
        const marker = delimiter[0] ?? '`';
        const info = open[2] ?? '';
        // CommonMark: a backtick fence's info string cannot itself contain a backtick.
        if (marker === '`' && info.includes('`')) continue;
        const isMermaid = (info.trim().split(/\s+/)[0] ?? '') === 'mermaid';
        const closeRe = new RegExp(`^ {0,3}${marker === '~' ? '~' : '`'}{${delimiter.length},}[ \\t]*$`);
        let close = -1;
        for (let j = i + 1; j < lines.length; j += 1) {
            if (closeRe.test(lines[j]?.text ?? '')) {
                close = j;
                break;
            }
        }
        if (!isMermaid) {
            if (close === -1) break;
            i = close;
            continue;
        }
        diagramIndex += 1;
        if (close === -1) {
            throw new MermaidImageError(channel, diagramIndex, 'unterminated mermaid fence');
        }
        const source = lines
            .slice(i + 1, close)
            .map((inner) => inner.text)
            .join('\n');
        if (source.trim() === '') {
            throw new MermaidImageError(channel, diagramIndex, 'empty diagram source');
        }
        const closingLine = lines[close];
        blocks.push({
            index: diagramIndex,
            source,
            start: line.start,
            end: closingLine?.end ?? line.end,
            closingEol: closingLine?.eol ?? '',
        });
        i = close;
    }
    return blocks;
}

/** Resolve the cache directory: OS temporary `kk-mermaid-v1` unless a test overrides it. */
export function mermaidCacheDir(): string {
    return join(tmpdir(), MERMAID_CACHE_DIR_NAME);
}

/** SHA-256 over the exact diagram source and the fixed renderer identity/settings. */
export function mermaidCacheKey(source: string): string {
    return createHash('sha256')
        .update(JSON.stringify({ renderer: MERMAID_RENDERER_ID, source }))
        .digest('hex');
}

/** Absolute path of the cached PNG for one diagram source. */
export function mermaidCachePath(source: string, cacheDir: string = mermaidCacheDir()): string {
    return join(cacheDir, `${mermaidCacheKey(source)}.png`);
}

/** A missing, unreadable, truncated or non-PNG artifact is a cache miss. */
export async function isValidMermaidPng(path: string): Promise<boolean> {
    try {
        const stats = lstat(path);
        if (stats === null || !stats.isFile()) return false;
        const file = Bun.file(path);
        if (file.size < 33 || file.size > MAX_PNG_BYTES) return false;
        const data = Buffer.from(await file.arrayBuffer());
        if (!data.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) return false;
        if (data.subarray(12, 16).toString('ascii') !== 'IHDR') return false;
        return data.subarray(data.length - 8, data.length - 4).toString('ascii') === 'IEND';
    } catch {
        return false;
    }
}

async function ensureCacheDir(cacheDir: string): Promise<void> {
    let created = false;
    try {
        created = mkdirExclusive(cacheDir, 0o700);
    } catch (error) {
        if ((error as { code?: string }).code !== 'ENOENT') throw error;
    }
    if (!created) {
        await createNodeFileSystem().ensureDir(cacheDir);
    }
    try {
        chmod(cacheDir, 0o700);
    } catch {
        // Best-effort on platforms without POSIX modes; the directory stays functional.
    }
}

let mermaidAssetPromise: Promise<string> | undefined;

/**
 * Load the bundled Mermaid browser asset. With `baseDir` (the plugin `dist/` when bundled) the
 * asset must sit beside the runner — never a checkout path or global install. Default source
 * invocation resolves the same-name artifact in this package's gitignored `dist/`, building it
 * once from the pinned `mermaid` dependency when absent.
 */
export async function resolveMermaidBrowserAsset(baseDir: string = import.meta.dir): Promise<string> {
    const sibling = join(baseDir, MERMAID_ASSET_NAME);
    if (await Bun.file(sibling).exists()) return await Bun.file(sibling).text();
    if (baseDir !== import.meta.dir) {
        throw new Error(`mermaid browser asset '${MERMAID_ASSET_NAME}' is missing beside the runner in ${baseDir}`);
    }
    const candidates = [join(import.meta.dir, '..', 'dist', MERMAID_ASSET_NAME)];
    for (const candidate of candidates) {
        if (await Bun.file(candidate).exists()) return await Bun.file(candidate).text();
    }
    const entry = join(import.meta.dir, MERMAID_BROWSER_ENTRY);
    if (!(await Bun.file(entry).exists())) {
        throw new Error(
            `mermaid browser asset '${MERMAID_ASSET_NAME}' is missing beside the runner (restage the product plugins)`,
        );
    }
    const outDir = join(import.meta.dir, '..', 'dist');
    await createNodeFileSystem().ensureDir(outDir);
    const result = await Bun.build({
        entrypoints: [entry],
        outdir: outDir,
        target: 'browser',
        format: 'iife',
        minify: true,
        naming: MERMAID_ASSET_NAME,
    });
    if (!result.success) {
        throw new Error('mermaid browser asset build failed');
    }
    return await Bun.file(join(outDir, MERMAID_ASSET_NAME)).text();
}

async function loadMermaidBrowserAsset(): Promise<string> {
    mermaidAssetPromise ??= resolveMermaidBrowserAsset();
    return await mermaidAssetPromise;
}

/** Ephemeral, credential-free Chromium context; offline with every network request aborted. */
const renderMermaidWithChromium: MermaidPngRenderer = async (source, outPath, context) => {
    const asset = await loadMermaidBrowserAsset();
    // Lazy: the staged plugin bundles keep playwright external, and a top-level import would
    // make a usage-refusal probe outside the checkout fail before argument validation.
    const { chromium } = await import('playwright');
    const browser = await chromium.launch({ headless: true });
    try {
        const browserContext = await browser.newContext({
            offline: true,
            javaScriptEnabled: true,
            viewport: { width: 1200, height: 900 },
            deviceScaleFactor: 2,
            colorScheme: 'light',
        });
        await browserContext.route('**/*', (route) => route.abort());
        const page = await browserContext.newPage();
        await page.setContent(
            '<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;background:#ffffff}#kk-mermaid{display:inline-block;padding:16px;background:#ffffff}</style></head><body><div id="kk-mermaid"></div></body></html>',
            { waitUntil: 'load' },
        );
        await page.addScriptTag({ content: asset });
        const renderId = `kk-mermaid-${context.index}-${randomUUID().slice(0, 8)}`;
        const expression = `(async () => {
            const mermaid = globalThis.mermaid;
            if (!mermaid) return 'missing-mermaid';
            mermaid.initialize(${JSON.stringify(MERMAID_INIT_SCRIPT)});
            const source = ${JSON.stringify(source)};
            await mermaid.parse(source);
            const result = await mermaid.render(${JSON.stringify(renderId)}, source);
            const host = document.getElementById('kk-mermaid');
            if (!host) return 'missing-host';
            host.innerHTML = result.svg;
            return 'ok';
        })()`;
        let outcome: unknown;
        try {
            outcome = await page.evaluate(expression);
        } catch (error) {
            const name = error instanceof Error && error.name !== '' ? error.name : 'Error';
            throw new Error(`invalid or unrenderable diagram (${name})`);
        }
        if (outcome !== 'ok') {
            throw new Error(`renderer did not produce a diagram (${String(outcome)})`);
        }
        const svg = page.locator('#kk-mermaid svg').first();
        await svg.waitFor({ state: 'visible', timeout: context.timeoutMs });
        await page.evaluate(
            'new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))',
        );
        await page.locator('#kk-mermaid').screenshot({ path: outPath, type: 'png' });
    } finally {
        await browser.close().catch(() => {});
    }
};

async function withRenderTimeout<T>(run: Promise<T>, timeoutMs: number, onTimeout: () => Error): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(onTimeout()), timeoutMs);
    });
    try {
        return await Promise.race([run, timeout]);
    } finally {
        if (timer !== undefined) clearTimeout(timer);
    }
}

function safeRenderReason(error: unknown): string {
    if (error instanceof MermaidImageError) return error.reason;
    if (error instanceof Error && error.message.startsWith('invalid or unrenderable diagram')) {
        return error.message;
    }
    if (error instanceof Error && error.message.startsWith('renderer did not produce a diagram')) {
        return error.message;
    }
    return 'renderer failed to produce a valid PNG';
}

/**
 * Replace every fenced Mermaid diagram with a standalone Markdown image reference to a cached PNG.
 * Ordinary markdown takes a no-render fast path and is returned byte-exact. Failures name the
 * channel and one-based diagram index; diagram source is never included in an error message.
 */
export async function prepareMermaidImages(
    markdown: string,
    options: PrepareMermaidImagesOptions,
): Promise<PreparedMermaidImages> {
    const blocks = scanMermaidFences(markdown, options.channel);
    if (blocks.length === 0) return { markdown, images: [] };
    const timeoutMs = options.timeoutMs ?? DEFAULT_RENDER_TIMEOUT_MS;
    const cacheDir = options.cacheDir ?? mermaidCacheDir();
    const renderPng = options.renderPng ?? renderMermaidWithChromium;
    const images: MermaidImageOccurrence[] = [];
    const parts: string[] = [];
    let cursor = 0;
    for (const block of blocks) {
        const pngPath = mermaidCachePath(block.source, cacheDir);
        if (!(await isValidMermaidPng(pngPath))) {
            await ensureCacheDir(cacheDir);
            const tempPath = join(cacheDir, `.${mermaidCacheKey(block.source)}-${process.pid}-${randomUUID()}.tmp`);
            try {
                const run = renderPng(block.source, tempPath, {
                    channel: options.channel,
                    index: block.index,
                    timeoutMs,
                });
                // A renderer that settles after the timeout must not become an unhandled rejection.
                run.catch(() => {});
                await withRenderTimeout(
                    run,
                    timeoutMs,
                    () => new MermaidImageError(options.channel, block.index, `render timed out after ${timeoutMs}ms`),
                );
                if (!(await isValidMermaidPng(tempPath))) {
                    throw new MermaidImageError(options.channel, block.index, 'renderer did not produce a valid PNG');
                }
                rename(tempPath, pngPath);
            } catch (error) {
                unlink(tempPath);
                throw new MermaidImageError(options.channel, block.index, safeRenderReason(error));
            }
        }
        const alt = `mermaid diagram ${block.index}`;
        images.push({ index: block.index, path: pngPath, alt });
        parts.push(markdown.slice(cursor, block.start), `![${alt}](${pngPath})${block.closingEol}`);
        cursor = block.end;
    }
    parts.push(markdown.slice(cursor));
    return { markdown: parts.join(''), images };
}
