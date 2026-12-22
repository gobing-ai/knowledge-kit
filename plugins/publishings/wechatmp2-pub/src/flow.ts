// transcript: 2026-12-09 live-verified against mp.weixin.qq.com draft appmsgid=100001887 (wechatmp2-pub 文档导入 + one-by-one resource upload)
import type { Result } from '@gobing-ai/kk-core';
import { prepareMermaidImages } from '@gobing-ai/publish-harness/mermaid-images';
import {
    AUTHOR_INPUT,
    applyLayout,
    attachImages,
    audioBlockOf,
    authorOf,
    bodyOf,
    type ComposeReport,
    clearScratchEditor,
    closeOpenDialogs,
    coverSourceOf,
    DIGEST_INPUT,
    enrichArticleDraft,
    enterMode,
    failNoEffect,
    fillOptional,
    libraryCoverFallback,
    type ModeEntry,
    type ModeRunDeps,
    openDialogInventory,
    publishContent,
    runMode as runWechatmpMode,
    saveDraft,
    setCover,
    typeTitle,
} from '@gobing-ai/wechatmp-pub/flow';
import type { ModeInput } from '@gobing-ai/wechatmp-pub/modes';
import { type ImportMarkdownOptions, importMarkdownFile } from './import-md';
import { type PreparedMarkdownResources, uploadResourcesOneByOne } from './resources';

export const PLUGIN_TARGET = 'wechatmp2-pub';

export interface ComposeV2Deps {
    enterMode?: (deps: ModeRunDeps, operation: ModeInput['operation']) => Promise<ModeEntry>;
    uploadResources?: (
        page: ModeEntry['editor'],
        content: ModeRunDeps['content'],
        markdown: string,
        deps: ModeRunDeps,
    ) => Promise<PreparedMarkdownResources>;
    importMarkdown?: (page: ModeEntry['editor'], markdown: string, options: ImportMarkdownOptions) => Promise<void>;
    attachCoverImage?: typeof attachImages;
    setCover?: typeof setCover;
    enrichArticle?: typeof enrichArticleDraft;
    applyLayout?: typeof applyLayout;
    saveDraft?: (input: ModeInput, deps: ModeRunDeps, entry: ModeEntry, composed: ComposeReport) => Promise<Result>;
    publishContent?: (
        input: ModeInput,
        deps: ModeRunDeps,
        entry: ModeEntry,
        composed: ComposeReport,
    ) => Promise<Result>;
}

/**
 * `文档导入` already lays the imported Markdown out (headings, tables, code blocks); running the
 * legacy `一键排版` afterwards replaces that body with the layout engine's flat paragraphs — measured
 * 2026-12-14: h2 8→0, table 1→0, pre 1→0 on the same editor build. So the v2 path keeps the import's
 * own layout and runs `一键排版` only when the operator explicitly asks for it.
 */
function shouldApplyLayout(content: ModeRunDeps['content']): boolean {
    const meta = content.metadata?.wechatmp;
    if (meta === null || typeof meta !== 'object' || Array.isArray(meta)) return false;
    return (meta as Record<string, unknown>).applyLayout === true;
}

/**
 * Compose 文章 (createType 0) using native Markdown import (`文档导入`):
 * 1. Fill 摘要 & 作者 BEFORE `文档导入` (avoids 摘要 re-render wiping the body).
 * 2. Upload external/local images one by one to WeChat CDN and rewrite Markdown URLs.
 * 3. Clear any scratch-uploaded images and import the rewritten `.md` via `#js_import_file`.
 * 4. Fill the real title AFTER `文档导入` (since `文档导入` overwrites `textarea#title` with the filename).
 * 5. Set cover and run `enrichArticleDraft` (原创/赞赏/付费/合集/原文链接/创作来源/音频); `一键排版`
 *    runs only with an explicit `metadata.wechatmp.applyLayout` (it flattens the imported body).
 */
export async function composeArticleV2(
    input: { operation: '文章'; images: string[]; digest?: string },
    deps: ModeRunDeps,
    entry: ModeEntry,
    overrides: ComposeV2Deps = {},
): Promise<ComposeReport> {
    const page = entry.editor;
    const warnings: string[] = [];

    // Mermaid diagrams become PNG image references before resource upload and 文档导入 (task 0552).
    const preparedMermaid = await prepareMermaidImages(bodyOf(deps.content), { channel: 'wechatmp2-pub' });
    const articleDeps: ModeRunDeps =
        preparedMermaid.markdown === bodyOf(deps.content)
            ? deps
            : { ...deps, content: { ...deps.content, body: preparedMermaid.markdown } };

    for (const warning of [
        await fillOptional(page, DIGEST_INPUT, input.digest ?? '', '摘要', articleDeps),
        await fillOptional(page, AUTHOR_INPUT, authorOf(articleDeps.content), '作者', articleDeps),
    ]) {
        if (warning !== null) warnings.push(warning);
    }

    const uploadFn = overrides.uploadResources ?? uploadResourcesOneByOne;
    const importFn = overrides.importMarkdown ?? importMarkdownFile;

    const prepared = await uploadFn(page, articleDeps.content, bodyOf(articleDeps.content), articleDeps);
    warnings.push(...prepared.warnings);

    if (prepared.scratchImagesAttached) {
        await clearScratchEditor(page);
    }

    await importFn(page, prepared.markdown, {
        stepTimeoutMs: deps.stepTimeoutMs,
        pollMs: deps.pollMs,
    });

    // `文档导入` sets `textarea#title` to the `.md` filename stem and leaves the ProseMirror title
    // empty; always assert the real title after the import completes.
    const titlePath = await typeTitle(page, articleDeps);

    // If the article body has no images yet and `coverSource` is `'body'`, attach the cover image
    // so `从正文选择` has a usable image.
    const coverSource = coverSourceOf(articleDeps.content);
    const firstImage = input.images[0];
    if (coverSource === 'body' && prepared.uploadedCount === 0 && firstImage !== undefined) {
        const attachCoverFn = overrides.attachCoverImage ?? attachImages;
        await attachCoverFn(page, [firstImage], articleDeps);
    }

    await closeOpenDialogs(page);

    const setCoverFn = overrides.setCover ?? setCover;
    const enrichFn = overrides.enrichArticle ?? enrichArticleDraft;
    const applyLayoutFn = overrides.applyLayout ?? applyLayout;

    const audioRuns = audioBlockOf(articleDeps.content) !== null;
    if (!(coverSource === 'library' && audioRuns)) {
        const cover = await setCoverFn(page, coverSource, articleDeps, {
            requested: input.images[0] ?? libraryCoverFallback(articleDeps.content),
        });
        if (cover !== null) warnings.push(cover);
    }

    const { enrichWarnings, capabilityWarnings, coverWarnings } = await enrichFn(
        page,
        articleDeps.content,
        articleDeps.stepTimeoutMs,
    );
    warnings.push(...coverWarnings);

    if (shouldApplyLayout(articleDeps.content)) {
        const layout = await applyLayoutFn(page, articleDeps);
        if (layout !== null) warnings.push(layout);
    }

    return { warnings, titlePath, enrichWarnings, capabilityWarnings };
}

/**
 * Run one validated operation end to end for `wechatmp2-pub`:
 * - `文章` uses `composeArticleV2` (one-by-one external resource upload + native `文档导入`)
 *   plus `wechatmp-pub`'s `saveDraft` / `publishContent` rails.
 * - Other operations (`贴图`, `视频`, `播客`) delegate to `wechatmp-pub`'s `runMode`.
 */
export async function runModeV2(input: ModeInput, deps: ModeRunDeps, overrides: ComposeV2Deps = {}): Promise<Result> {
    if (input.operation !== '文章') {
        const fallback = await runWechatmpMode(input, deps);
        return { ...fallback, target: PLUGIN_TARGET };
    }

    let entry: ModeEntry;
    let composed: ComposeReport;
    try {
        const enterFn = overrides.enterMode ?? enterMode;
        entry = await enterFn(deps, input.operation);
        composed = await composeArticleV2(input, deps, entry, overrides);
    } catch (error) {
        const failed = failNoEffect(error instanceof Error ? error.message : String(error));
        return { ...failed, target: PLUGIN_TARGET };
    }

    const diagnostics = [...composed.warnings, ...composed.enrichWarnings];
    try {
        const publishFn = overrides.publishContent ?? publishContent;
        const saveFn = overrides.saveDraft ?? saveDraft;
        const rawResult =
            deps.publishStatus === 'public'
                ? await publishFn(input, deps, entry, composed)
                : await saveFn(input, deps, entry, composed);
        const result: Result = { ...rawResult, target: PLUGIN_TARGET };
        if (!result.ok && diagnostics.length > 0) {
            return { ...result, error: `${result.error} — compose diagnostics: ${diagnostics.join(' | ')}` };
        }
        const capabilitySet = new Set(composed.capabilityWarnings ?? []);
        const blockingEnrichWarnings = composed.enrichWarnings.filter((warning) => !capabilitySet.has(warning));
        const partialAllowed = process.env.WECHATMP_ALLOW_PARTIAL_ENRICH === '1';
        const fatalEnrichWarnings = partialAllowed ? blockingEnrichWarnings : composed.enrichWarnings;
        if (result.ok && fatalEnrichWarnings.length > 0) {
            const capabilityOnly = blockingEnrichWarnings.length === 0;
            return {
                ...result,
                ok: false,
                error: `draft saved but enrichment did not apply — ${fatalEnrichWarnings.join(' | ')}${
                    capabilityOnly ? ' (set WECHATMP_ALLOW_PARTIAL_ENRICH=1 to accept a partial draft)' : ''
                }`,
            };
        }
        return result;
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const blocked = await openDialogInventory(entry.editor);
        const carried = [
            ...(diagnostics.length > 0 ? [`compose diagnostics: ${diagnostics.join(' | ')}`] : []),
            ...(blocked !== '' ? [`open dialogs at submit: ${blocked}`] : []),
        ];
        if (carried.length === 0) throw error;
        throw new Error(`${message} — ${carried.join(' — ')}`);
    }
}
