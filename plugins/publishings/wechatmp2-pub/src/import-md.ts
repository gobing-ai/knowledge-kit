import { randomUUID } from 'node:crypto';
import { unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { uploadFile, waitUntil } from '@gobing-ai/publish-harness/browser';
import { BODY_BLOCK, bodyLength } from '@gobing-ai/wechatmp-pub/flow';
import { clickSelector, findAttachedSelector, findSelector, type WechatPage } from '@gobing-ai/wechatmp-pub/page';
import type { Page } from 'playwright';

const IMPORT_FILE_BUTTON = [
    '#js_import_file a',
    '#js_import_file',
    'li.media_extra_item.import_file a',
    'li.media_extra_item.import_file',
];

const MARKDOWN_FILE_INPUT = ['input[type="file"][accept*="text/markdown"]', 'input[type="file"][accept*="markdown"]'];

const DIALOG_VISIBLE_SCRIPT = `(() => {
    const dialogs = [...document.querySelectorAll('.weui-desktop-dialog__wrp, .weui-desktop-dialog')];
    return dialogs.some((el) => {
        const text = (el.textContent || '').trim();
        if (!text.includes('文档导入')) return false;
        const style = window.getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
    });
})()`;

export interface ImportMarkdownOptions {
    stepTimeoutMs: number;
    pollMs?: number;
    fileStem?: string;
}

/**
 * Import a Markdown string into the active WeChat MP article editor via the native `文档导入`
 * toolbar action (`#js_import_file`). Note: WeChat's importer sets `textarea#title` to the
 * uploaded filename stem and replaces the ProseMirror body, so callers must set the real title
 * AFTER calling this helper.
 */
export async function importMarkdownFile(
    page: WechatPage,
    markdown: string,
    options: ImportMarkdownOptions,
): Promise<void> {
    const stem = options.fileStem ?? `kk-wechatmp2-${randomUUID()}`;
    const tmpMdPath = join(tmpdir(), `${stem}.md`);
    writeFileSync(tmpMdPath, markdown, 'utf-8');
    try {
        const trigger = await findSelector(page, IMPORT_FILE_BUTTON, '文档导入 button', options.stepTimeoutMs);
        await clickSelector(page, trigger, options.stepTimeoutMs);

        const fileInput = await findAttachedSelector(
            page,
            MARKDOWN_FILE_INPUT,
            '文档导入 markdown file input',
            options.stepTimeoutMs,
        );
        await uploadFile(page as unknown as Page, fileInput, tmpMdPath, { timeoutMs: options.stepTimeoutMs });

        const bodySelector = BODY_BLOCK[0] ?? 'div.ProseMirror';
        const deadlineOk = await waitUntil(
            async () => {
                try {
                    const dialogOpen = await page.evaluate(DIALOG_VISIBLE_SCRIPT);
                    if (dialogOpen === true) return false;
                    const len = await bodyLength(page, bodySelector);
                    return len > 0;
                } catch {
                    return false;
                }
            },
            options.stepTimeoutMs,
            options.pollMs ?? 250,
        );
        if (!deadlineOk) {
            throw new Error(
                `wechatmp2-pub: 文档导入 did not populate the editor body within ${options.stepTimeoutMs}ms`,
            );
        }
    } finally {
        try {
            unlinkSync(tmpMdPath);
        } catch {
            // ignore cleanup errors
        }
    }
}
