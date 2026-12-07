import { basename, isAbsolute, join, relative } from 'node:path';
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
    type VaultIndex,
    VaultLockError,
    type VaultPage,
    VaultPathEscapeError,
} from '@gobing-ai/kk-wiki';
import { createNodeFileSystem, type FileSystem } from '@gobing-ai/ts-runtime';
import { consoleOutput, toJson } from '../output';
import { resolveVaultConfig, WikiConfigError } from './config';

/**
 * `kk wiki tag` (feature I7 / ADR-068, task 0506): the explicit authored-tag setter.
 *
 * Setter, not union writer — `kk wiki synthesize --tag` owns the union. This verb replaces a page's
 * tag list byte-safely: only the frontmatter is re-rendered, and every byte after the original
 * closing fence (line ending, blank lines, trailing spaces, EOF state) is spliced back untouched.
 * Staged by default; `--apply` writes through `applyManagedWrites` so the vault lock and the
 * preimage check are inherited rather than re-invented.
 *
 * Three read/edit shapes ride here because they share the tag normalization rule: `--vocabulary`
 * (the census an author reads before adding tags), `--pending` (pages that carry none) and `--from`
 * (a path→tags mapping written as one operation). None of them infers a tag from page text.
 */

/** One CLI invocation's outcome. */
export interface WikiTagOutcome {
    ok: boolean;
    code: 0 | 1 | 2;
    payload: unknown;
}

/** Options for `kk wiki tag [page] [--pending|--vocabulary|--from <file>] [--tag <t>]… [--apply] [--json]`. */
export interface WikiTagOptions {
    cwd?: string;
    env?: Record<string, string | undefined>;
    /** List valid pages that carry no tags. Exclusive with every edit option. */
    pending?: boolean;
    /** List the tags in use with their page counts. Exclusive with every edit option. */
    vocabulary?: boolean;
    /** Content-relative page path (also accepts `./`, `<contentDir>/` and absolute-inside-vault). */
    target?: string;
    tags?: string[];
    /** JSON mapping of `[{path, tags}]` (or `{pages: [...]}`); `-` reads stdin. */
    from?: string;
    apply?: boolean;
    json?: boolean;
    fileSystem?: FileSystem;
    readStdin?: () => Promise<string>;
}

/** A page's replacement tag set, planned from a preimage but not yet written. */
interface TagPlan {
    path: string;
    tags: string[];
    content: string;
    preimageSha256: string;
}

/** One `--from` mapping entry. */
interface TagMappingEntry {
    path: string;
    tags: string[];
}

/** Reserved documents that never carry tags: the compiled routing table and the journal. */
const RESERVED_DOCUMENT_KINDS = new Set(['map', 'log']);

/** Offset just past the closing frontmatter fence's dashes (the suffix starts here, terminators kept). */
function closingFenceEnd(text: string): number {
    let offset = 0;
    let index = 0;
    for (const line of text.split(/(?<=\n)/)) {
        if (line === '---\n' || line === '---\r\n' || line === '---') {
            if (index > 0) return offset + 3;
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
    // The shared renderer omits explicit false; tagging must retain that metadata value without duplicating it.
    const header = rendered.slice(0, closingFenceEnd(rendered) - 3);
    const injectUserEdited = page.frontmatter.user_edited === false && !header.includes('\nuser_edited:');
    return (
        bom +
        header +
        (injectUserEdited ? 'user_edited: false\n' : '') +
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

/** Plan one page's replacement tag set, or name why it cannot carry tags. */
async function planPageTags(
    fs: FileSystem,
    contentDir: string,
    index: VaultIndex,
    path: string,
    tags: string[],
): Promise<TagPlan | { error: string }> {
    if (RESERVED_DOCUMENT_KINDS.has(classifyDocumentKind(path))) {
        return { error: `'${path}' is a reserved vault document, not a page` };
    }
    const fullPath = resolveSafeVaultPath(contentDir, path, fs);
    if (!(await fs.exists(fullPath))) return { error: `no page at '${path}'` };
    const raw = await fs.readFile(fullPath);
    let page: VaultPage;
    try {
        page = parsePage(raw, path);
    } catch (error) {
        if (error instanceof FrontmatterError) {
            // `index.md` is usually the compiled entry point, which carries no frontmatter at all.
            return {
                error:
                    classifyDocumentKind(path) === 'index'
                        ? `'${path}' is a compiled entry point; only a hand-written 'type: index' page carries tags`
                        : `'${path}' has invalid frontmatter: ${error.issues.join('; ')}`,
            };
        }
        throw error;
    }
    // A reserved-kind path with valid frontmatter is an operator-authored page (it is indexed as one).
    if (!index.pages.some((entry) => entry.path === path)) return { error: `no indexed page at '${path}'` };
    return { path, tags, content: rewriteFrontmatter(raw, page, tags), preimageSha256: sha256Hex(raw) };
}

/** Parse one `--from` mapping: a bare array or `{ pages: [...] }`, each entry `{ path, tags }`. */
function parseMapping(text: string): TagMappingEntry[] | { error: string } {
    let parsed: unknown;
    try {
        parsed = JSON.parse(text);
    } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        return { error: `tag mapping is not valid JSON: ${detail}` };
    }
    const raw = Array.isArray(parsed) ? parsed : (parsed as { pages?: unknown } | null)?.pages;
    if (!Array.isArray(raw)) return { error: 'tag mapping must be {path, tags} entries, or {pages: [...]}' };
    if (raw.length === 0) return { error: 'tag mapping lists no pages' };
    const entries: TagMappingEntry[] = [];
    for (const [index, entry] of raw.entries()) {
        const record = entry as { path?: unknown; tags?: unknown } | null;
        if (record === null || typeof record !== 'object') {
            return { error: `tag mapping entry ${index} is not an object` };
        }
        const path = typeof record.path === 'string' ? record.path.trim() : '';
        if (path === '') return { error: `tag mapping entry ${index} has no path` };
        if (!Array.isArray(record.tags) || record.tags.some((tag) => typeof tag !== 'string')) {
            return { error: `tag mapping entry ${index} ('${path}') needs a tags array of strings` };
        }
        try {
            const tags = normalizeTags(record.tags as string[]);
            if (tags.length === 0) {
                return { error: `tag mapping entry ${index} ('${path}') lists no tags` };
            }
            entries.push({ path, tags });
        } catch (error) {
            if (error instanceof TagTokenError) {
                return { error: `tag mapping entry ${index} ('${path}'): ${error.message}` };
            }
            throw error;
        }
    }
    return entries;
}

/** Read the `--from` mapping: stdin for `-`, otherwise a path resolved against the invocation cwd. */
async function readMapping(options: WikiTagOptions, fs: FileSystem): Promise<string> {
    const from = options.from ?? '';
    if (from === '-') {
        if (options.readStdin !== undefined) return options.readStdin();
        const chunks: Uint8Array[] = [];
        for await (const chunk of Bun.stdin.stream()) chunks.push(chunk);
        return Buffer.concat(chunks).toString('utf8');
    }
    const path = isAbsolute(from) ? from : join(options.cwd ?? process.cwd(), from);
    return fs.readFile(path);
}

/** `kk wiki tag`: an explicit authored-tag setter over the vault's managed write seam. */
export async function runTag(options: WikiTagOptions): Promise<WikiTagOutcome> {
    const vocabulary = options.vocabulary === true;
    const pending = options.pending === true;
    const batch = options.from !== undefined;
    const usage = (error: string): WikiTagOutcome => ({ ok: false, code: 2, payload: { error } });
    // Mode exclusivity and the frozen usage rules fail before any config, vault, file or stdin access.
    if (vocabulary) {
        if (pending || batch || options.target !== undefined || (options.tags ?? []).length > 0 || options.apply) {
            return usage('--vocabulary cannot be combined with a page, --tag, --from, --apply or --pending');
        }
    } else if (pending) {
        if (batch || options.target !== undefined || (options.tags ?? []).length > 0 || options.apply) {
            return usage('--pending cannot be combined with a page, --tag, --from or --apply');
        }
    } else if (batch) {
        if (options.target !== undefined || (options.tags ?? []).length > 0) {
            return usage('--from cannot be combined with a page or --tag');
        }
    } else {
        if (options.target === undefined) {
            return usage('kk wiki tag needs a page, or --pending, --vocabulary, --from');
        }
        if ((options.tags ?? []).length === 0) return usage('kk wiki tag needs at least one --tag');
    }

    const fs = options.fileSystem ?? createNodeFileSystem();
    let tags: string[] = [];
    let mapping: TagMappingEntry[] = [];
    if (!vocabulary && !pending) {
        try {
            if (batch) {
                const parsed = parseMapping(await readMapping(options, fs));
                if ('error' in parsed) return usage(parsed.error);
                mapping = parsed;
            } else {
                tags = normalizeTags(options.tags ?? []);
            }
        } catch (error) {
            if (error instanceof TagTokenError) return usage(error.message);
            if (batch) return { ok: false, code: 1, payload: { error: `read tag mapping: ${String(error)}` } };
            throw error;
        }
    }

    let config: Awaited<ReturnType<typeof resolveVaultConfig>>;
    try {
        config = await resolveVaultConfig({ cwd: options.cwd, env: options.env });
    } catch (error) {
        if (error instanceof WikiConfigError) return { ok: false, code: 1, payload: { error: error.message } };
        throw error;
    }

    try {
        if (vocabulary) {
            const index = await buildVaultIndex(config.content, fs);
            const counts = new Map<string, number>();
            for (const entry of index.pages) {
                for (const tag of entry.frontmatter.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
            }
            const census = [...counts]
                .map(([tag, pages]) => ({ tag, pages }))
                .sort((a, b) => b.pages - a.pages || a.tag.localeCompare(b.tag));
            return { ok: true, code: 0, payload: { ok: true, vocabulary: census, pages: index.pages.length } };
        }
        if (pending) {
            const index = await buildVaultIndex(config.content, fs);
            const pages = index.pages
                // Operator-authored reserved documents (`index.md` with `type: index`) are pages too;
                // the compiled routing table and the journal never are.
                .filter(
                    (entry) => (entry.kind === 'page' || entry.kind === 'index') && entry.frontmatter.tags.length === 0,
                )
                .map((entry) => ({ path: entry.path, title: entry.frontmatter.title }))
                .sort((a, b) => a.path.localeCompare(b.path));
            return { ok: true, code: 0, payload: { ok: true, pages } };
        }

        const index = await buildVaultIndex(config.content, fs);
        const planned: TagPlan[] = [];
        const requested: { path: string; tags: string[] }[] = batch ? mapping : [{ path: options.target ?? '', tags }];
        const resolved = new Set<string>();
        for (const entry of requested) {
            const path = toContentRelative(config.content, entry.path);
            if (path === undefined) {
                return usage(`'${entry.path}' resolves outside the vault content dir`);
            }
            // Two spellings of one page would plan two writes over the same preimage.
            if (resolved.has(path)) return usage(`tag mapping names '${path}' twice`);
            resolved.add(path);
            const plan = await planPageTags(fs, config.content, index, path, entry.tags);
            if ('error' in plan) return { ok: false, code: 2, payload: { error: plan.error } };
            planned.push(plan);
        }

        if (!batch) {
            const [first] = planned;
            if (first === undefined) return usage('kk wiki tag needs a page');
            const single = { path: first.path, tags: first.tags };
            if (options.apply !== true) {
                return { ok: true, code: 0, payload: { ok: true, ...single, applied: false } };
            }
            const applied = await applyManagedWrites({
                vaultRoot: config.root,
                contentDir: config.content,
                kind: 'wiki-tag',
                writes: [{ path: first.path, content: first.content, preimageSha256: first.preimageSha256 }],
                fileSystem: fs,
            });
            if (applied.status === 'conflicted') {
                return {
                    ok: false,
                    code: 1,
                    payload: {
                        error: `tag conflicted on ${first.path}`,
                        operationId: applied.operationId,
                        conflicts: applied.conflicts,
                    },
                };
            }
            return {
                ok: true,
                code: 0,
                payload: { ok: true, ...single, applied: true, operationId: applied.operationId },
            };
        }

        const written = planned.map((plan) => ({ path: plan.path, tags: plan.tags }));
        if (options.apply !== true) return { ok: true, code: 0, payload: { ok: true, pages: written, applied: false } };
        // One operation for the whole mapping: one lock, one journal, and per-file preimage checks.
        const applied = await applyManagedWrites({
            vaultRoot: config.root,
            contentDir: config.content,
            kind: 'wiki-tag',
            writes: planned.map((plan) => ({
                path: plan.path,
                content: plan.content,
                preimageSha256: plan.preimageSha256,
            })),
            fileSystem: fs,
        });
        if (applied.status === 'conflicted') {
            return {
                ok: false,
                code: 1,
                payload: {
                    error: `tag conflicted on ${applied.conflicts.map((conflict) => conflict.path).join(', ')}`,
                    operationId: applied.operationId,
                    conflicts: applied.conflicts,
                },
            };
        }
        return {
            ok: true,
            code: 0,
            payload: { ok: true, pages: written, applied: true, operationId: applied.operationId },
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

/** The surface a tag outcome is rendered for. */
export type TagMode = 'page' | 'pending' | 'vocabulary' | 'batch';

/** Render one tag outcome (JSON document or the human lines for its mode). */
export function printTagOutcome(outcome: WikiTagOutcome, json: boolean, mode: TagMode): void {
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
        pages?: { path: string; title?: string; tags?: string[] }[];
        vocabulary?: { tag: string; pages: number }[];
    };
    if (payload.error !== undefined) {
        consoleOutput.error(`kk.wiki.tag: ${payload.error}`);
        return;
    }
    if (mode === 'vocabulary') {
        const census = payload.vocabulary ?? [];
        if (census.length === 0) {
            consoleOutput.write('no tags in the vault');
            return;
        }
        consoleOutput.write(
            [
                `${census.length} tag(s):`,
                ...census.map((entry) => `  ${entry.tag} (${entry.pages} page${entry.pages === 1 ? '' : 's'})`),
            ].join('\n'),
        );
        return;
    }
    if (mode === 'pending') {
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
    if (mode === 'batch') {
        const pages = payload.pages ?? [];
        consoleOutput.write(
            [
                payload.applied === true
                    ? `tagged ${pages.length} page(s) (operation ${payload.operationId})`
                    : `staged ${pages.length} page(s); re-run with --apply to write`,
                ...pages.map((page) => `  ${page.path} (${(page.tags ?? []).join(', ')})`),
            ].join('\n'),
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
