import { join } from 'node:path';
import {
    applyGc,
    applyManagedWrites,
    buildVaultIndex,
    compileIndex,
    mergePages,
    needsWrite,
    type PlannedFileWrite,
    parseFrontmatter,
    planGc,
    recoverOperation,
    renderIndexMarkers,
    sha256Hex,
} from '@gobing-ai/kk-wiki';
import { createNodeFileSystem, type FileSystem } from '@gobing-ai/ts-runtime';
import { consoleOutput, toJson } from '../output';
import { resolveVaultConfig, WikiConfigError } from './config';

/**
 * `kk wiki merge`, `kk wiki compile` and `kk wiki gc` (task 0358).
 *
 * Each verb is deterministic and confined: merge writes the surviving page, the redirect stub and
 * the inbound-link rewrites; compile writes only the two compiled files; gc deletes nothing without
 * `--yes` and skips every configured mirror directory.
 */

/** One CLI invocation's outcome. */
export interface WikiMaintenanceOutcome {
    ok: boolean;
    code: 0 | 1 | 2;
    payload: unknown;
}

/** Shared inputs for the maintenance verbs. */
export interface WikiMaintenanceOptions {
    cwd?: string;
    env?: Record<string, string | undefined>;
    json?: boolean;
    date?: string;
    /** merge: source and target page paths. */
    from?: string;
    to?: string;
    /** gc: delete instead of printing the plan. */
    yes?: boolean;
    /** compile: report the files that would change without writing them. */
    dryRun?: boolean;
    /** recover: durable operation id to reconcile. */
    operationId?: string;
}

async function preimageHash(fs: FileSystem, contentDir: string, relPath: string): Promise<string | null> {
    const full = join(contentDir, relPath);
    return (await fs.exists(full)) ? sha256Hex(await fs.readFile(full)) : null;
}

async function withConfig<T>(
    options: WikiMaintenanceOptions,
    run: (context: { vaultRoot: string; contentDir: string; rawDir: string; mirrors: string[] }) => Promise<T>,
): Promise<T | { error: string }> {
    try {
        const config = await resolveVaultConfig({ cwd: options.cwd, env: options.env });
        return await run({
            vaultRoot: config.root,
            contentDir: config.content,
            rawDir: config.raw,
            mirrors: config.mirrors,
        });
    } catch (error) {
        if (error instanceof WikiConfigError) return { error: error.message };
        throw error;
    }
}

/** `kk wiki merge <source> <target> [--json]`. */
export async function runMerge(options: WikiMaintenanceOptions): Promise<WikiMaintenanceOutcome> {
    const result = await withConfig(options, async ({ vaultRoot, contentDir }) => {
        const index = await buildVaultIndex(contentDir);
        const merge = mergePages(index, options.from ?? '', options.to ?? '', {
            date: options.date ?? new Date().toISOString().slice(0, 10),
        });
        if (merge.guard === 'refused') return { refused: true as const, path: merge.written };
        const fs = createNodeFileSystem();
        const writes: PlannedFileWrite[] = [
            {
                path: merge.written,
                content: merge.targetText,
                preimageSha256: await preimageHash(fs, contentDir, merge.written),
            },
        ];
        const sourcePage = index.pages.find((page) => page.slug === merge.sourceSlug);
        if (sourcePage !== undefined && sourcePage.path !== merge.written) {
            writes.push({
                path: sourcePage.path,
                content: merge.sourceText,
                preimageSha256: await preimageHash(fs, contentDir, sourcePage.path),
            });
        }
        for (const page of merge.rewrittenPages) {
            writes.push({
                path: page.path,
                content: page.text,
                preimageSha256: await preimageHash(fs, contentDir, page.path),
            });
        }
        const applied = await applyManagedWrites({ vaultRoot, contentDir, kind: 'merge', writes });
        if (applied.status === 'conflicted') {
            return { error: `merge conflicted on ${applied.conflicts.map((c) => c.path).join(', ')}` };
        }
        return {
            refused: false as const,
            operationId: applied.operationId,
            path: merge.written,
            redirects: merge.redirects,
            rewritten: merge.rewritten,
            rewrittenPages: merge.rewrittenPages,
            ...(merge.guardedInbound !== undefined ? { guardedInbound: merge.guardedInbound } : {}),
            sourceText: merge.sourceText,
            sourceSlug: merge.sourceSlug,
        };
    });
    if ('error' in result) return { ok: false, code: 1, payload: result };
    if (result.refused === true) {
        return { ok: false, code: 1, payload: { ok: false, error: 'source page is user_edited; merge refused' } };
    }
    return { ok: true, code: 0, payload: { ok: true, ...result } };
}

/** `kk wiki compile [--json]`. */
export async function runCompile(options: WikiMaintenanceOptions): Promise<WikiMaintenanceOutcome> {
    const result = await withConfig(options, async ({ vaultRoot, contentDir }) => {
        const index = await buildVaultIndex(contentDir);
        const compiled = compileIndex(index.pages, { date: options.date ?? new Date().toISOString().slice(0, 10) });
        const fs = createNodeFileSystem();
        const written: string[] = [];
        const skipped: string[] = [];
        const writes: PlannedFileWrite[] = [];
        for (const [name, rendered] of [
            ['index.md', compiled.index],
            ['MAP.md', compiled.map],
        ] as const) {
            const path = join(contentDir, name);
            const current = (await fs.exists(path)) ? await fs.readFile(path) : null;
            // A `type: index` page is operator-authored: if it contains `<!-- kk:index:* -->` marker
            // blocks, refresh only those blocks deterministically; otherwise leave it untouched.
            if (name === 'index.md' && current !== null && parseFrontmatter(current).data.type === 'index') {
                const marked = renderIndexMarkers(current, index.pages, { backlinks: index.backlinks });
                if (marked.updatedBlocks === 0) {
                    skipped.push(name);
                    continue;
                }
                if (!needsWrite(current, marked.rendered)) continue;
                writes.push({
                    path: name,
                    content: marked.rendered,
                    preimageSha256: sha256Hex(current),
                });
                written.push(name);
                continue;
            }
            if (!needsWrite(current, rendered)) continue;
            writes.push({
                path: name,
                content: rendered,
                preimageSha256: current === null ? null : sha256Hex(current),
            });
            written.push(name);
        }
        if (writes.length > 0 && options.dryRun !== true) {
            const applied = await applyManagedWrites({ vaultRoot, contentDir, kind: 'compile', writes });
            if (applied.status === 'conflicted') {
                return { error: `compile conflicted on ${applied.conflicts.map((c) => c.path).join(', ')}` };
            }
            return { written, skipped, operationId: applied.operationId };
        }
        // A dry run stops here: the plan is the same writes a real run would make, with no lock.
        return { written, skipped, ...(options.dryRun === true ? { applied: false as const } : {}) };
    });
    if ('error' in result) return { ok: false, code: 1, payload: result };
    return { ok: true, code: 0, payload: { ok: true, ...result } };
}

/** `kk wiki recover <operationId> [--json]`. */
export async function runRecover(options: WikiMaintenanceOptions): Promise<WikiMaintenanceOutcome> {
    const operationId = (options.operationId ?? '').trim();
    if (operationId === '') return { ok: false, code: 2, payload: { error: 'recover requires an operationId' } };
    const result = await withConfig(options, async ({ vaultRoot }) => {
        try {
            return await recoverOperation({ vaultRoot, operationId });
        } catch (error) {
            return { error: error instanceof Error ? error.message : String(error) };
        }
    });
    if ('error' in result) return { ok: false, code: 1, payload: result };
    if (result.status === 'conflicted') {
        return {
            ok: false,
            code: 1,
            payload: {
                ok: false,
                ...result,
                error: `recovery conflicted on ${result.conflicts.map((c) => c.path).join(', ')}`,
            },
        };
    }
    return { ok: true, code: 0, payload: { ok: true, ...result } };
}

/** `kk wiki gc [--yes] [--json]`.
 *
 * Deleting mode refuses while any page's `sources[]` entry resolves to no raw snapshot: the plan
 * is still returned, but nothing is deleted and the outcome is a failure naming page and entry.
 */
export async function runGc(options: WikiMaintenanceOptions): Promise<WikiMaintenanceOutcome> {
    const result = await withConfig(options, async ({ vaultRoot, contentDir, rawDir, mirrors }) => {
        const fs = createNodeFileSystem();
        const index = await buildVaultIndex(contentDir);
        const plan = await planGc(index, { rawDir, mirrors, vaultRoot, fileSystem: fs });
        if (options.yes !== true) return { plan, deleted: [] as string[] };
        if (plan.blockedReason !== undefined) return { error: plan.blockedReason, plan, deleted: [] as string[] };
        const [first] = plan.unresolved;
        if (first !== undefined) {
            return { plan, deleted: [], refused: { page: first.page, entry: first.entry } as const };
        }
        const { deleted } = await applyGc(plan, fs);
        return { plan, deleted };
    });
    if ('error' in result) return { ok: false, code: 1, payload: result };
    if ('refused' in result && result.refused !== undefined) {
        const refused = result.refused;
        return {
            ok: false,
            code: 1,
            payload: {
                ok: false,
                error: `gc refused: ${refused.page} sources entry '${refused.entry}' matches no raw snapshot`,
                plan: result.plan,
                deleted: [],
            },
        };
    }
    return { ok: true, code: 0, payload: { ok: true, ...result } };
}

/** Render one maintenance outcome (JSON document or a line per result). */
export function printMaintenanceOutcome(outcome: WikiMaintenanceOutcome, json: boolean): void {
    if (json) {
        consoleOutput.write(toJson(outcome.payload));
        return;
    }
    const payload = outcome.payload as {
        error?: string;
        path?: string;
        redirects?: number;
        rewritten?: string[];
        written?: string[];
        skipped?: string[];
        applied?: boolean;
        plan?: { delete: string[]; keep: string[]; skippedMirrors: string[] };
        deleted?: string[];
    };
    if (payload.error !== undefined) {
        consoleOutput.error(`kk.wiki: ${payload.error}`);
        if (payload.plan === undefined) return;
    }
    if (payload.plan !== undefined) {
        for (const path of payload.plan.delete) consoleOutput.write(`delete: ${path}`);
        for (const path of payload.plan.skippedMirrors) consoleOutput.write(`skip (mirror): ${path}`);
        if ((payload.deleted ?? []).length === 0 && payload.error === undefined) {
            consoleOutput.write('dry run — pass --yes to delete');
        }
        return;
    }
    if (payload.rewritten !== undefined) {
        consoleOutput.write(`merged into ${payload.path} (${payload.redirects} links rewritten)`);
        return;
    }
    for (const name of payload.skipped ?? []) consoleOutput.write(`skipped: ${name} (hand-written type: index page)`);
    const dryRun = payload.applied === false;
    for (const name of payload.written ?? []) {
        consoleOutput.write(`${dryRun ? 'would compile' : 'compiled'}: ${name}`);
    }
    if ((payload.written ?? []).length === 0) consoleOutput.write('already up to date');
    else if (dryRun) consoleOutput.write('dry run — re-run without --dry-run to write');
}
