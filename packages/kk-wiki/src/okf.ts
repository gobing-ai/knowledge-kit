import { dirname, join, posix, relative, resolve } from 'node:path';
import { createNodeFileSystem, type FileSystem, walkDir } from '@gobing-ai/ts-runtime';
import { buildVaultIndex, extractLinks, resolveLink, type VaultIndex, wikilinkPattern } from './graph';
import { formatRelativeMdLink } from './link';
import { classifyDocumentKind, PageTypeSchema, parseFrontmatter } from './page';
import { applyManagedWrites, type PlannedFileWrite, sha256Hex } from './recovery';

/**
 * Explicit, non-destructive OKF v0.2 interoperability adapters (ADR-063, docs/design/kk-wiki-workspace.md §3).
 *
 * Preserves unknown external types, structured sources, claim footnotes, generation/verification
 * metadata, lifecycle fields, reserved documents, and inert computation descriptors without
 * fabricating dates/verifications or executing embedded instructions.
 */

/** Structured source provenance reference shared by OKF adapters and the input journal. */
export interface SourceRef {
    id: string;
    resource: string;
    snapshotId?: string;
    locator?: string;
}

/** Compatibility diagnostics and staged writes produced by `importOkfBundle`. */
export interface OkfCompatibilityReport {
    preserved: string[];
    translated: string[];
    unsupported: string[];
    warnings: string[];
    stagedWrites: PlannedFileWrite[];
    applied: boolean;
    operationId?: string;
}

/** Result of `exportOkfBundle`. */
export interface OkfExportResult {
    exported: string[];
    warnings: string[];
}

function renderPreservedMarkdown(data: Record<string, unknown>, body: string): string {
    const yaml = Bun.YAML.stringify(data, null, 2).trimEnd();
    return `---\n${yaml}\n---\n\n${body.replace(/\s+$/, '')}\n`;
}

/**
 * Rename one structured source key on every ref, leaving the other per-ref keys untouched. Returns
 * the input array unchanged when there is nothing to rename. `resource`↔`uri` is the only OKF/KK
 * spelling difference (ADR-067).
 */
function renameSourceKey(sources: unknown, from: string, to: string): unknown {
    if (!Array.isArray(sources)) return sources;
    let renamed = false;
    const out = sources.map((entry) => {
        if (typeof entry !== 'object' || entry === null) return entry;
        const record = entry as Record<string, unknown>;
        if (record[from] === undefined || record[to] !== undefined) return entry;
        const { [from]: value, ...rest } = record;
        renamed = true;
        return { ...rest, [to]: value };
    });
    return renamed ? out : sources;
}

/** Validate and stage (or apply via guarded recovery) an external OKF bundle into a KK vault. */
export async function importOkfBundle(options: {
    bundleDir: string;
    vaultRoot: string;
    contentDir: string;
    apply?: boolean;
    fileSystem?: FileSystem;
}): Promise<OkfCompatibilityReport> {
    const fs = options.fileSystem ?? createNodeFileSystem();
    const files = (await walkDir(options.bundleDir, fs)).filter((file) => file.endsWith('.md')).sort();
    const relSet = new Set(files.map((file) => relative(options.bundleDir, file).replace(/\\/g, '/')));

    const preserved: string[] = [];
    const translated: string[] = [];
    const unsupported: string[] = [];
    const warnings: string[] = [];
    const stagedWrites: PlannedFileWrite[] = [];

    for (const file of files) {
        const relPath = relative(options.bundleDir, file).replace(/\\/g, '/');
        const text = await fs.readFile(file);
        const kind = classifyDocumentKind(relPath);
        const parsed = parseFrontmatter(text);

        if (kind !== 'page' && parsed.errors.includes('missing-frontmatter')) {
            preserved.push(`${relPath}:reserved:${kind}`);
        } else if (parsed.errors.length > 0) {
            warnings.push(`${relPath}: ${parsed.errors.join('; ')}`);
            unsupported.push(`${relPath}:frontmatter-error`);
            continue;
        } else {
            const rawType = parsed.data.type;
            if (typeof rawType === 'string' && !PageTypeSchema.safeParse(rawType).success) {
                preserved.push(`${relPath}:external-type:${rawType}`);
            }
            if (parsed.data.updated_at === undefined) {
                preserved.push(`${relPath}:no-invented-updated-at`);
            }
            if (parsed.data.sources !== undefined) preserved.push(`${relPath}:sources`);
            if (parsed.data.verified !== undefined) preserved.push(`${relPath}:verified-inert`);
            if (parsed.data.computation !== undefined) {
                preserved.push(`${relPath}:computation-inert`);
                warnings.push(`${relPath}: embedded computation metadata preserved inertly (not executed)`);
            }
        }

        // Check internal links for dangling references (diagnostic only — never destructive rejection)
        for (const link of extractLinks(parsed.body)) {
            const target = link.target.split('#')[0]?.trim() ?? '';
            if (target === '') continue;
            const normalized = target.startsWith('/')
                ? posix.normalize(target.slice(1))
                : posix.normalize(posix.join(posix.dirname(relPath), target));
            const existsInBundle =
                relSet.has(normalized) ||
                relSet.has(`${normalized}.md`) ||
                relSet.has(target) ||
                relSet.has(`${target}.md`);
            if (!existsInBundle) {
                warnings.push(`${relPath}:${link.line}: dangling reference '${link.target}' retained`);
            }
        }

        const data =
            parsed.data.sources === undefined
                ? parsed.data
                : { ...parsed.data, sources: renameSourceKey(parsed.data.sources, 'resource', 'uri') };
        const outContent =
            kind !== 'page' && parsed.errors.includes('missing-frontmatter')
                ? text
                : renderPreservedMarkdown(data, parsed.body);

        const destFull = join(options.contentDir, relPath);
        const preimageSha256 = (await fs.exists(destFull)) ? sha256Hex(await fs.readFile(destFull)) : null;
        stagedWrites.push({ path: relPath, content: outContent, preimageSha256 });
        translated.push(relPath);
    }

    if (options.apply === true && stagedWrites.length > 0) {
        const applied = await applyManagedWrites({
            vaultRoot: options.vaultRoot,
            contentDir: options.contentDir,
            kind: 'import-okf',
            writes: stagedWrites,
            fileSystem: fs,
        });
        if (applied.status === 'conflicted') {
            throw new Error(`import-okf conflicted on ${applied.conflicts.map((c) => c.path).join(', ')}`);
        }
        return {
            preserved,
            translated,
            unsupported,
            warnings,
            stagedWrites,
            applied: true,
            operationId: applied.operationId,
        };
    }

    return { preserved, translated, unsupported, warnings, stagedWrites, applied: false };
}

/**
 * Rewrite legacy `[[wikilink]]` prose to the shared Markdown link form, leaving fences, inline code and
 * existing Markdown links byte-identical. An anchor (`[[x#sec]]`) survives on the emitted destination.
 */
function convertWikilinksInBody(text: string, relPath: string, index: VaultIndex, warnings: string[]): string {
    let inFence = false;
    return text
        .split('\n')
        .map((line) => {
            if (/^\s*(```|~~~)/.test(line)) {
                inFence = !inFence;
                return line;
            }
            if (inFence) return line;
            // Inline code is protected by splitting on backtick spans; everything else is prose.
            return line
                .split(/(`[^`]*`)/)
                .map((part) =>
                    part.startsWith('`')
                        ? part
                        : part.replace(wikilinkPattern(), (whole, rawTarget: string, surface?: string) => {
                              const target = rawTarget.trim();
                              const hash = target.indexOf('#');
                              const anchor = hash === -1 ? '' : target.slice(hash + 1).trim();
                              const bare = (hash === -1 ? target : target.slice(0, hash)).trim();
                              const resolved = resolveLink(
                                  index,
                                  { target: bare, surface: surface ?? null, line: 1 },
                                  relPath,
                              );
                              if (resolved === undefined) {
                                  warnings.push(`${relPath}: unresolved wikilink '${target}' kept verbatim`);
                                  return whole;
                              }
                              const label = (surface ?? resolved.frontmatter.title).trim();
                              return formatRelativeMdLink(relPath, resolved.path, label, anchor);
                          }),
                )
                .join('');
        })
        .join('\n');
}

/** Non-destructively export a KK vault to an external OKF-compatible Markdown directory. */
export async function exportOkfBundle(options: {
    contentDir: string;
    targetDir: string;
    fileSystem?: FileSystem;
}): Promise<OkfExportResult> {
    const fs = options.fileSystem ?? createNodeFileSystem();
    const contentAbs = resolve(options.contentDir);
    const targetAbs = resolve(options.targetDir);
    const relTarget = relative(contentAbs, targetAbs);
    if (relTarget === '' || (!relTarget.startsWith('..') && !relTarget.startsWith('/'))) {
        throw new Error(`export-okf target '${options.targetDir}' cannot be inside vault contentDir`);
    }

    const index = await buildVaultIndex(options.contentDir, fs);
    const files = (await walkDir(options.contentDir, fs)).filter((file) => file.endsWith('.md')).sort();
    const exported: string[] = [];
    const warnings: string[] = [];

    for (const file of files) {
        const relPath = relative(options.contentDir, file).replace(/\\/g, '/');
        const text = await fs.readFile(file);
        // Rewrite only body prose: fences, inline code and existing Markdown links stay verbatim, and the
        // emitted link is the shared writer form so the hot path can re-parse it (no second grammar).
        const rewritten = convertWikilinksInBody(text, relPath, index, warnings);
        // OKF spells a source target `resource`; KK stores it canonically as `uri`.
        const canonical = parseFrontmatter(rewritten);
        const okfSources = renameSourceKey(canonical.data.sources, 'uri', 'resource');
        const outText =
            canonical.errors.length > 0 || okfSources === canonical.data.sources
                ? rewritten
                : renderPreservedMarkdown({ ...canonical.data, sources: okfSources }, canonical.body);
        const dest = join(options.targetDir, relPath);
        await fs.ensureDir(dirname(dest));
        await fs.writeFile(dest, outText);
        exported.push(relPath);
    }

    return { exported, warnings };
}
