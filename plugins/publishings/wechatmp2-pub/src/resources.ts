import { existsSync, statSync } from 'node:fs';
import { dirname, extname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Content } from '@gobing-ai/kk-core';
import { isAllowedCdnUrl } from '@gobing-ai/wechatmp-pub/cgi';
import { transferPublicImage } from '@gobing-ai/wechatmp-pub/cgi-media';
import {
    assertInlineFigureMarkers,
    attachImages,
    inlineFiguresOf,
    localMarkdownImagesOf,
    type ModeRunDeps,
    waitForInlineFigureSrcs,
} from '@gobing-ai/wechatmp-pub/flow';
import { readConsoleToken } from '@gobing-ai/wechatmp-pub/modes';
import type { WechatPage } from '@gobing-ai/wechatmp-pub/page';

const MD_IMAGE_RE = /!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
const HTML_IMG_SRC_RE = /<img\b[^>]*?\bsrc=["']([^"']+)["'][^>]*>/gi;

export interface CollectedImageResource {
    rawSrc: string;
    kind: 'local' | 'remote';
    localPath?: string;
}

export interface PreparedMarkdownResources {
    markdown: string;
    uploadedCount: number;
    scratchImagesAttached: boolean;
    warnings: string[];
}

export interface ResourceUploadOps {
    attachOne: (page: WechatPage, path: string, deps: ModeRunDeps) => Promise<void>;
    waitForSrcs: (page: WechatPage, count: number, deps: ModeRunDeps) => Promise<string[]>;
    transferRemote: (page: WechatPage, token: string, url: string) => Promise<string>;
}

const DEFAULT_UPLOAD_OPS: ResourceUploadOps = {
    attachOne: async (page, path, deps) => {
        await attachImages(page, [path], deps);
    },
    waitForSrcs: (page, count, deps) => waitForInlineFigureSrcs(page, count, deps),
    transferRemote: async (page, token, url) => {
        const uploaded = await transferPublicImage(page, { token, ticket: '', userName: '' }, url);
        return uploaded.url;
    },
};

function resolveFileUri(rawSrc: string): string | null {
    if (!rawSrc.startsWith('file://')) return null;
    try {
        return fileURLToPath(rawSrc);
    } catch {
        return null;
    }
}

function resolveCandidateLocalPath(content: Content, rawSrc: string): string | null {
    const fromUri = resolveFileUri(rawSrc);
    if (fromUri !== null && existsSync(fromUri)) return fromUri;
    if (isAbsolute(rawSrc) && existsSync(rawSrc)) return rawSrc;
    const source = typeof content.metadata?.source === 'string' ? content.metadata.source : undefined;
    if (source !== undefined && source.trim() !== '') {
        let baseDir = source;
        if (existsSync(source)) {
            baseDir = statSync(source).isDirectory() ? source : dirname(source);
        } else if (!source.endsWith('/') && extname(source) !== '') {
            baseDir = dirname(source);
        }
        const candidate = join(baseDir, rawSrc);
        if (existsSync(candidate)) return candidate;
    }
    const cwdCandidate = join(process.cwd(), rawSrc);
    if (existsSync(cwdCandidate)) return cwdCandidate;
    return null;
}

/**
 * Collect all external/local image references in Markdown (`![alt](src)` and `<img src="...">`)
 * that are not already hosted on `https://mmbiz.qpic.cn`.
 */
export async function collectMarkdownImageResources(
    content: Content,
    markdown: string,
): Promise<CollectedImageResource[]> {
    const localResolved = await localMarkdownImagesOf(content, markdown);
    const localMap = new Map(localResolved.map((entry) => [entry.rawSrc, entry.path]));
    const seen = new Set<string>();
    const out: CollectedImageResource[] = [];

    const record = (rawSrc: string): void => {
        const trimmed = rawSrc.trim();
        if (trimmed === '' || seen.has(trimmed) || isAllowedCdnUrl(trimmed)) return;
        seen.add(trimmed);
        const mappedLocal = localMap.get(trimmed) ?? resolveCandidateLocalPath(content, trimmed);
        if (mappedLocal !== null) {
            out.push({ rawSrc: trimmed, kind: 'local', localPath: mappedLocal });
            return;
        }
        if (/^https?:\/\//i.test(trimmed)) {
            out.push({ rawSrc: trimmed, kind: 'remote' });
            return;
        }
        throw new Error(`wechatmp2-pub: image resource '${trimmed}' could not be resolved locally or as http(s) URL`);
    };

    const matches: Array<{ index: number; src: string }> = [];
    for (const match of markdown.matchAll(MD_IMAGE_RE)) {
        const src = match[1];
        if (src !== undefined) matches.push({ index: match.index ?? 0, src });
    }
    for (const match of markdown.matchAll(HTML_IMG_SRC_RE)) {
        const src = match[1];
        if (src !== undefined) matches.push({ index: match.index ?? 0, src });
    }
    matches.sort((a, b) => a.index - b.index);
    for (const entry of matches) record(entry.src);
    return out;
}

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function replaceImageReferences(markdown: string, replacements: ReadonlyMap<string, string>): string {
    let rewritten = markdown;
    for (const [rawSrc, cdnUrl] of replacements) {
        const escaped = escapeRegExp(rawSrc);
        rewritten = rewritten.replace(
            new RegExp(`(!\\[[^\\]]*\\]\\()${escaped}(\\s+"[^"]*")?(\\))`, 'g'),
            `$1${cdnUrl}$2$3`,
        );
        rewritten = rewritten.replace(
            new RegExp(`(<img\\b[^>]*?\\bsrc=["'])${escaped}(["'][^>]*>)`, 'gi'),
            `$1${cdnUrl}$2`,
        );
    }
    return rewritten;
}

/**
 * Upload every external/local image resource one by one to WeChat CDN (`mmbiz.qpic.cn`) and
 * rewrite the Markdown so WeChat's `文档导入` embeds the uploaded CDN images natively.
 */
export async function uploadResourcesOneByOne(
    page: WechatPage,
    content: Content,
    markdown: string,
    deps: ModeRunDeps,
    opsOverride: Partial<ResourceUploadOps> = {},
): Promise<PreparedMarkdownResources> {
    const ops: ResourceUploadOps = { ...DEFAULT_UPLOAD_OPS, ...opsOverride };
    let workingMarkdown = markdown;
    const warnings: string[] = [];
    const replacements = new Map<string, string>();
    let scratchCount = 0;

    // 1. Inline figure anchors (`<!-- kk:figure id=... -->`), if any, uploaded one by one.
    const figures = await inlineFiguresOf(content);
    if (figures.length > 0) {
        assertInlineFigureMarkers(workingMarkdown, figures);
        for (const figure of figures) {
            await ops.attachOne(page, figure.path, deps);
            scratchCount += 1;
            const srcs = await ops.waitForSrcs(page, scratchCount, deps);
            const cdnUrl = srcs[scratchCount - 1];
            if (!cdnUrl || !isAllowedCdnUrl(cdnUrl)) {
                throw new Error(`wechatmp2-pub: inline figure '${figure.id}' upload did not return a WeChat CDN URL`);
            }
            const alt = figure.altText || figure.caption || figure.id;
            const anchorRe = new RegExp(`!\\[[^\\]]*\\]\\(kk-inline:${escapeRegExp(figure.id)}\\)`, 'g');
            workingMarkdown = workingMarkdown.replace(anchorRe, `![${alt}](${cdnUrl})`);
        }
    }

    // 2. Markdown / HTML inline images, uploaded one by one.
    const resources = await collectMarkdownImageResources(content, workingMarkdown);
    const token = readConsoleToken(page.url()) ?? '';
    for (const resource of resources) {
        if (resource.kind === 'local') {
            if (!resource.localPath) {
                throw new Error(`wechatmp2-pub: missing resolved local path for '${resource.rawSrc}'`);
            }
            await ops.attachOne(page, resource.localPath, deps);
            scratchCount += 1;
            const srcs = await ops.waitForSrcs(page, scratchCount, deps);
            const cdnUrl = srcs[scratchCount - 1];
            if (!cdnUrl || !isAllowedCdnUrl(cdnUrl)) {
                throw new Error(
                    `wechatmp2-pub: local image '${resource.rawSrc}' upload did not return a WeChat CDN URL`,
                );
            }
            replacements.set(resource.rawSrc, cdnUrl);
        } else {
            if (token === '') {
                throw new Error(
                    `wechatmp2-pub: cannot transfer remote image '${resource.rawSrc}' without a console token`,
                );
            }
            const cdnUrl = await ops.transferRemote(page, token, resource.rawSrc);
            if (!isAllowedCdnUrl(cdnUrl)) {
                throw new Error(
                    `wechatmp2-pub: remote image '${resource.rawSrc}' transfer did not return a WeChat CDN URL`,
                );
            }
            replacements.set(resource.rawSrc, cdnUrl);
        }
    }

    workingMarkdown = replaceImageReferences(workingMarkdown, replacements);
    return {
        markdown: workingMarkdown,
        uploadedCount: figures.length + resources.length,
        scratchImagesAttached: scratchCount > 0,
        warnings,
    };
}
