import { basename, isAbsolute, relative } from 'node:path';
import {
    applyManagedWrites,
    buildVaultIndex,
    classifyDocumentKind,
    FrontmatterError,
    normalizeTags,
    parsePage,
    renderPage,
    resolveSafeVaultPath,
    sha256Hex,
    TagTokenError,
    VaultLockError,
    type VaultPage,
    VaultPathEscapeError,
} from '@gobing-ai/kk-wiki';
import { createNodeFileSystem, type FileSystem } from '@gobing-ai/ts-runtime';
import { consoleOutput, toJson } from '../output';
import { resolveVaultConfig, WikiConfigError } from './config';

/**
 * `kk wiki tag` (feature I7 / ADR-068, task 0493): the explicit authored-tag setter.
 *
 * Setter, not union writer — `kk wiki synthesize --tag` owns the union. This verb replaces a page's
 * tag list byte-safely: only the frontmatter is re-rendered, and every byte after the original
 * closing fence (line ending, blank lines, trailing spaces, EOF state) is spliced back untouched.
 * Staged by default; `--apply` writes through `applyManagedWrites` so the vault lock and the
 * preimage check are inherited rather than re-invented.
 */

/** One CLI invocation's outcome. */
export interface WikiTagOutcome {
    ok: boolean;
    code: 0 | 1 | 2;
    payload: unknown;
}

/** Options for `kk wiki tag [page] [--pending] [--tag <t>]… [--apply] [--json]`. */
export interface WikiTagOptions {
    cwd?: string;
    env?: Record<string, string | undefined>;
    /** List valid pages that carry no tags. Exclusive with every edit option. */
    pending?: boolean;
    /** Content-relative page path (also accepts `./`, `<contentDir>/` and absolute-inside-vault). */
    target?: string;
    tags?: string[];
    apply?: boolean;
    json?: boolean;
    fileSystem?: FileSystem;
}

/** Offset just past the closing frontmatter fence's dashes (the suffix starts here, terminators kept). */
function closingFenceEnd(text: string): number {
    let offset = 0;
    let index = 0;
    for (const line of text.split(/(?<=\n)/)) {
        if (line.trim() === '---') {
            if (index > 0) return offset + line.indexOf('---') + 3;
        }
        offset += line.length;
        index += 1;
    }
    throw new Error('unterminated frontmatter');
}

/** Re-render only the frontmatter block, then re-attach the original raw suffix byte for byte. */
function rewriteFrontmatter(raw: string, page: VaultPage, tags: string[]): string {
    const bom = raw.startsWith('\uFEFF') ? '\uFEFF' : '';
    const original = raw.slice(bom.length);
    const rendered = renderPage({ ...page, frontmatter: { ...page.frontmatter, tags } });
    // The shared renderer omits explicit false; tagging must retain that metadata value.
    const header = rendered.slice(0, closingFenceEnd(rendered) - 3);
    return (
        bom +
        header +
        (page.frontmatter.user_edited === false ? 'user_edited: false\n' : '') +
        '---' +
        original.slice(closingFenceEnd(original))
    );
}

/** Normalise a target (path or content-relative spelling) to a content-relative path, or undefined. */
function toContentRelative(contentDir: string, target: string): string | undefined {
    const cleaned = target.trim().replace(/^\.\//, '');
    const rel = isAbsolute(cleaned) ? relative(contentDir, cleaned) : cleaned;
    const stripped =
        !isAbsolute(cleaned) && rel.startsWith(`${basename(contentDir)}/`)
            ? rel.slice(basename(contentDir).length + 1)
            : rel;
    const segments = stripped.split(/[\\/]+/);
    // Reject escapes anywhere in the path (`a/../../outside.md`), not just a leading `..`.
    if (stripped === '' || segments.some((segment) => segment === '..')) return undefined;
    return stripped.replace(/\\/g, '/');
}

/** `kk wiki tag`: an explicit authored-tag setter over the vault's managed write seam. */
export async function runTag(options: WikiTagOptions): Promise<WikiTagOutcome> {
    const editRequested = options.target !== undefined || (options.tags ?? []).length > 0 || options.apply === true;
    // Mode exclusivity and the frozen usage rules fail before any config, vault or file access.
    if (options.pending === true) {
        if (editRequested) {
            return {
                ok: false,
                code: 2,
                payload: { error: '--pending cannot be combined with a page, --tag or --apply' },
            };
        }
    } else {
        if (options.target === undefined) {
            return { ok: false, code: 2, payload: { error: 'kk wiki tag needs a page, or --pending' } };
        }
        if ((options.tags ?? []).length === 0) {
            return { ok: false, code: 2, payload: { error: 'kk wiki tag needs at least one --tag' } };
        }
    }
    let tags: string[] = [];
    if (options.pending !== true) {
        try {
            tags = normalizeTags(options.tags ?? []);
        } catch (error) {
            if (error instanceof TagTokenError) return { ok: false, code: 2, payload: { error: error.message } };
            throw error;
        }
    }

    const fs = options.fileSystem ?? createNodeFileSystem();
    let config: Awaited<ReturnType<typeof resolveVaultConfig>>;
    try {
        config = await resolveVaultConfig({ cwd: options.cwd, env: options.env });
    } catch (error) {
        if (error instanceof WikiConfigError) return { ok: false, code: 1, payload: { error: error.message } };
        throw error;
    }

    try {
        if (options.pending === true) {
            const index = await buildVaultIndex(config.content, fs);
            const pages = index.pages
                .filter((entry) => entry.kind === 'page' && entry.frontmatter.tags.length === 0)
                .map((entry) => ({ path: entry.path, title: entry.frontmatter.title }))
                .sort((a, b) => a.path.localeCompare(b.path));
            return { ok: true, code: 0, payload: { ok: true, pages } };
        }

        const target = options.target ?? '';
        const path = toContentRelative(config.content, target);
        if (path === undefined) {
            return {
                ok: false,
                code: 2,
                payload: { error: `'${target}' resolves outside the vault content dir` },
            };
        }
        if (classifyDocumentKind(path) !== 'page') {
            return { ok: false, code: 2, payload: { error: `'${path}' is a reserved vault document, not a page` } };
        }
        const fullPath = resolveSafeVaultPath(config.content, path, fs);
        const index = await buildVaultIndex(config.content, fs);
        if (!(await fs.exists(fullPath))) {
            return { ok: false, code: 2, payload: { error: `no page at '${path}'` } };
        }
        const raw = await fs.readFile(fullPath);
        let page: VaultPage;
        try {
            page = parsePage(raw, path);
        } catch (error) {
            if (error instanceof FrontmatterError) {
                return {
                    ok: false,
                    code: 2,
                    payload: { error: `'${path}' has invalid frontmatter: ${error.issues.join('; ')}` },
                };
            }
            throw error;
        }
        if (!index.pages.some((entry) => entry.path === path)) {
            return { ok: false, code: 2, payload: { error: `no indexed page at '${path}'` } };
        }

        const content = rewriteFrontmatter(raw, page, tags);
        if (options.apply !== true) {
            return { ok: true, code: 0, payload: { ok: true, path, tags, applied: false } };
        }
        const applied = await applyManagedWrites({
            vaultRoot: config.root,
            contentDir: config.content,
            kind: 'wiki-tag',
            writes: [{ path, content, preimageSha256: sha256Hex(raw) }],
            fileSystem: fs,
        });
        if (applied.status === 'conflicted') {
            return {
                ok: false,
                code: 1,
                payload: {
                    error: `tag conflicted on ${path}`,
                    operationId: applied.operationId,
                    conflicts: applied.conflicts,
                },
            };
        }
        return {
            ok: true,
            code: 0,
            payload: { ok: true, path, tags, applied: true, operationId: applied.operationId },
        };
    } catch (error) {
        if (error instanceof VaultPathEscapeError) {
            return { ok: false, code: 2, payload: { error: error.message } };
        }
        if (error instanceof VaultLockError || error instanceof WikiConfigError) {
            return { ok: false, code: 1, payload: { error: error.message } };
        }
        return { ok: false, code: 1, payload: { error: error instanceof Error ? error.message : String(error) } };
    }
}

/** Render one tag outcome (JSON document or the human one-liner). */
export function printTagOutcome(outcome: WikiTagOutcome, json: boolean, pending: boolean): void {
    if (json) {
        consoleOutput.write(toJson(outcome.payload));
        return;
    }
    const payload = outcome.payload as {
        error?: string;
        path?: string;
        tags?: string[];
        applied?: boolean;
        operationId?: string;
        pages?: { path: string; title: string }[];
    };
    if (payload.error !== undefined) {
        consoleOutput.error(`kk.wiki.tag: ${payload.error}`);
        return;
    }
    if (pending) {
        const pages = payload.pages ?? [];
        consoleOutput.write(
            pages.length === 0
                ? 'no untagged pages'
                : [`${pages.length} untagged page(s):`, ...pages.map((page) => `  ${page.path} — ${page.title}`)].join(
                      '\n',
                  ),
        );
        return;
    }
    const tags = (payload.tags ?? []).join(', ');
    consoleOutput.write(
        payload.applied === true
            ? `tagged ${payload.path} (${tags}; operation ${payload.operationId})`
            : `staged ${payload.path} (${tags}); re-run with --apply to write`,
    );
}
