import { dirname, join, posix, relative, resolve } from 'node:path';
import { createNodeFileSystem, type FileSystem, walkDir } from '@gobing-ai/ts-runtime';
import { buildVaultIndex, extractLinks, resolveLink } from './graph';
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

        const outContent =
            kind !== 'page' && parsed.errors.includes('missing-frontmatter')
                ? text
                : renderPreservedMarkdown(parsed.data, parsed.body);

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
        const rewritten = text.replace(
            /\[\[([^\]|]+?)(?:\|([^\]]+))?\]\]/g,
            (whole, rawTarget: string, surface?: string) => {
                const resolved = resolveLink(
                    index,
                    { target: rawTarget.trim(), surface: surface ?? null, line: 1 },
                    relPath,
                );
                if (resolved === undefined) {
                    warnings.push(`${relPath}: unresolved wikilink '${rawTarget.trim()}' kept verbatim`);
                    return whole;
                }
                const fromDir = posix.dirname(relPath);
                const href = posix.relative(fromDir === '.' ? '' : fromDir, resolved.path);
                const label = (surface ?? resolved.frontmatter.title).trim();
                return `[${label}](${href.startsWith('.') ? href : `./${href}`})`;
            },
        );
        const dest = join(options.targetDir, relPath);
        await fs.ensureDir(dirname(dest));
        await fs.writeFile(dest, rewritten);
        exported.push(relPath);
    }

    return { exported, warnings };
}
