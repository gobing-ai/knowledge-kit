import { dirname, isAbsolute, join, relative } from 'node:path';
import {
    applyManagedWrites,
    buildVaultIndex,
    listRawSnapshotPaths,
    normalizeTags,
    type SynthesizeResult,
    SynthesizeTargetError,
    sha256Hex,
    snapshotTokenMap,
    summarizePage,
    synthesizePage,
    TagTokenError,
    type VaultIndex,
    type WikiSourceRef,
} from '@gobing-ai/kk-wiki';
import { createNodeFileSystem, type FileSystem } from '@gobing-ai/ts-runtime';
import { consoleOutput, toJson } from '../output';
import { resolveVaultConfig, WikiConfigError } from './config';

/**
 * `kk wiki summarize` and `kk wiki synthesize` (task 0357).
 *
 * Both verbs take agent-authored text on stdin (`--from -`) or from a file and perform only
 * deterministic placement: section rendering, reference linking, frontmatter upkeep and the
 * `user_edited` guard. No provider call happens here.
 */

/** One CLI invocation's outcome. */
export interface WikiWriteOutcome {
    ok: boolean;
    code: 0 | 1 | 2;
    payload: unknown;
}

/** Shared inputs for the two write verbs. */
export interface WikiWriteOptions {
    cwd?: string;
    env?: Record<string, string | undefined>;
    /** Target page path or topic title. */
    target: string;
    /** Text source: `-` for stdin, or a file path. */
    from: string;
    type?: string;
    /** Heading text (without `#`s) to place the material under (`synthesize` only). */
    section?: string;
    /** `--source` tokens (raw snapshot ids/paths) resolved to structured refs (`synthesize` only). */
    sources?: string[];
    /** `--tag` tokens: authored tags to normalize and write (`synthesize` only). */
    tags?: string[];
    /** `--skip-tags`: write no tags and keep an existing page's values (`synthesize` only). */
    skipTags?: boolean;
    json?: boolean;
    date?: string;
    readStdin?: () => Promise<string>;
}

async function readMaterial(options: WikiWriteOptions): Promise<string> {
    if (options.from === '-') {
        if (options.readStdin !== undefined) return options.readStdin();
        const chunks: Uint8Array[] = [];
        for await (const chunk of Bun.stdin.stream()) chunks.push(chunk);
        return Buffer.concat(chunks).toString('utf8');
    }
    // A relative text source resolves against the invocation cwd, matching `ingest`.
    const path = isAbsolute(options.from) ? options.from : join(options.cwd ?? process.cwd(), options.from);
    return createNodeFileSystem().readFile(path);
}

async function resolveContext(
    options: WikiWriteOptions,
): Promise<{ index: VaultIndex; vaultRoot: string; contentDir: string; rawDir: string } | { error: string }> {
    try {
        const config = await resolveVaultConfig({ cwd: options.cwd, env: options.env });
        const index = await buildVaultIndex(config.content);
        return { index, vaultRoot: config.root, contentDir: config.content, rawDir: config.raw };
    } catch (error) {
        if (error instanceof WikiConfigError) return { error: error.message };
        throw error;
    }
}

async function preimageHash(fs: FileSystem, contentDir: string, relPath: string): Promise<string | null> {
    const full = join(contentDir, relPath);
    return (await fs.exists(full)) ? sha256Hex(await fs.readFile(full)) : null;
}

/** `kk wiki summarize <file|dir> --from <stdin|path> [--json]`. */
export async function runSummarize(options: WikiWriteOptions): Promise<WikiWriteOutcome> {
    const context = await resolveContext(options);
    if ('error' in context) return { ok: false, code: 1, payload: { error: context.error } };
    const target = context.index.pages.find((page) => page.path === options.target);
    if (target === undefined) {
        return { ok: false, code: 1, payload: { error: `no page at '${options.target}'` } };
    }
    const material = await readMaterial(options);
    const date = options.date ?? new Date().toISOString().slice(0, 10);
    const result = summarizePage(context.index, target, material, { date });
    const fs = createNodeFileSystem();
    const applied = await applyManagedWrites({
        vaultRoot: context.vaultRoot,
        contentDir: context.contentDir,
        kind: 'summarize',
        writes: [
            {
                path: result.path,
                content: result.text,
                preimageSha256: await preimageHash(fs, context.contentDir, result.path),
            },
        ],
    });
    if (applied.status === 'conflicted') {
        return { ok: false, code: 1, payload: { error: `summarize conflicted on ${result.path}` } };
    }
    return {
        ok: true,
        code: 0,
        payload: {
            ok: true,
            operationId: applied.operationId,
            path: result.path,
            guard: result.guard,
            links: result.links,
        },
    };
}

/** `kk wiki synthesize <topic|path> --from <stdin|path> [--type <pageType>] [--section <heading>] [--tag <tag>] [--skip-tags] [--json]`. */
export async function runSynthesize(options: WikiWriteOptions): Promise<WikiWriteOutcome> {
    // Every token is an authored claim: an empty one normalizes to nothing and is rejected by name.
    const authoredTags = options.tags ?? [];
    // Contradictory flags fail before config, vault, source or stdin reads and before any write.
    if (options.skipTags === true && authoredTags.length > 0) {
        return { ok: false, code: 2, payload: { error: '--skip-tags cannot be combined with --tag' } };
    }
    let tags: string[] = [];
    if (options.skipTags !== true && authoredTags.length > 0) {
        try {
            tags = normalizeTags(authoredTags);
        } catch (error) {
            if (error instanceof TagTokenError) return { ok: false, code: 2, payload: { error: error.message } };
            throw error;
        }
    }
    const context = await resolveContext(options);
    if ('error' in context) return { ok: false, code: 1, payload: { error: context.error } };
    const sourceTokens = (options.sources ?? []).map((source) => source.trim()).filter((source) => source !== '');
    const sources: WikiSourceRef[] = [];
    if (sourceTokens.length > 0) {
        // Same token set lint's dead-source check uses, so a recorded source can never lint dead.
        const fs = createNodeFileSystem();
        const vaultRoot = dirname(context.rawDir);
        const known = snapshotTokenMap(await listRawSnapshotPaths(context.rawDir, fs), vaultRoot);
        const unresolved: string[] = [];
        for (const token of sourceTokens) {
            const path = known.get(token);
            if (path === undefined) {
                unresolved.push(token);
                continue;
            }
            const id = path.split('/').pop()?.replace(/\.md$/, '') ?? path;
            if (sources.some((ref) => ref.snapshotId === id)) continue;
            sources.push({ id, uri: relative(vaultRoot, path).replace(/\\/g, '/'), snapshotId: id });
        }
        if (unresolved.length > 0) {
            const list = unresolved.map((source) => `'${source}'`).join(', ');
            return { ok: false, code: 2, payload: { error: `--source matches no raw snapshot: ${list}` } };
        }
    }
    const material = await readMaterial(options);
    const date = options.date ?? new Date().toISOString().slice(0, 10);
    const type = options.type?.trim() || undefined;
    let result: SynthesizeResult;
    try {
        result = synthesizePage(context.index, {
            target: options.target,
            material,
            type,
            section: options.section,
            sources,
            tags,
            date,
        });
    } catch (error) {
        if (error instanceof SynthesizeTargetError || error instanceof TagTokenError) {
            return { ok: false, code: 2, payload: { error: error.message } };
        }
        throw error;
    }
    const fs = createNodeFileSystem();
    const applied = await applyManagedWrites({
        vaultRoot: context.vaultRoot,
        contentDir: context.contentDir,
        kind: 'synthesize',
        writes: [
            {
                path: result.path,
                content: result.text,
                preimageSha256: await preimageHash(fs, context.contentDir, result.path),
            },
        ],
    });
    if (applied.status === 'conflicted') {
        return { ok: false, code: 1, payload: { error: `synthesize conflicted on ${result.path}` } };
    }
    return {
        ok: true,
        code: 0,
        payload: {
            ok: true,
            operationId: applied.operationId,
            path: result.path,
            slug: result.slug,
            guard: result.guard,
            created: result.created,
            section: result.section,
            tags: result.tags,
            tagsSkipped: options.skipTags === true,
        },
    };
}

/** Render one write outcome (JSON document or a one-line summary). */
export function printWriteOutcome(outcome: WikiWriteOutcome, json: boolean): void {
    if (json) {
        consoleOutput.write(toJson(outcome.payload));
        return;
    }
    const payload = outcome.payload as { error?: string; path?: string; guard?: string; created?: boolean };
    if (payload.error !== undefined) {
        consoleOutput.error(`kk.wiki.write: ${payload.error}`);
        return;
    }
    consoleOutput.write(
        `${payload.created === true ? 'created' : 'updated'} ${payload.path} (guard: ${payload.guard})`,
    );
}
