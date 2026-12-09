#!/usr/bin/env bun
/**
 * Deterministic `4-publish/bundle.json` freeze for the non-article product workflows (G866 R2).
 *
 * Dispatched from `plugins/kk/scripts/kk-workflow-stages.ts` by `kk stage run freeze-bundle`:
 *
 *   freeze-bundle <work_dir> <content_type> <run_id|-> <key>=<relative content path>...
 *
 * One call, one bundle: every named variant must be an existing `Content` JSON payload inside the
 * run directory, and each is hashed exactly as it sits on disk. The bundle writes to
 * `<work_dir>/4-publish/bundle.json` with `path` values resolved against the bundle's own directory
 * (the publish matrix's rule), so a bundle and its variants move together as one artifact.
 *
 * Immutability is the digest, never a lock: editing a variant and re-freezing produces a different
 * sha256, which is exactly what makes the publish matrix refuse the stale handover.
 *
 * Node/Bun builtins only — this file is resolved from the installed package as well as a checkout,
 * so it must not import a workspace package. `BundleSchema` parity is pinned by
 * `apps/cli/tests/multi-format-bundle.test.ts`, which parses every emitted bundle with the real schema.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';

/** One frozen asset: the Content JSON path (bundle-relative) plus its sha256. */
interface FrozenVariant {
    path: string;
    sha256: string;
}

/** Refusal surfaced as one `freeze-bundle: <message>` line and exit 1. */
function fail(message: string): never {
    console.error(`freeze-bundle: ${message}`);
    process.exit(1);
}

/** `YYYYMMDD` in the machine's local zone (the publish matrix's run-date shape). */
function runDate(now: Date): string {
    const month = `${now.getMonth() + 1}`.padStart(2, '0');
    const day = `${now.getDate()}`.padStart(2, '0');
    return `${now.getFullYear()}${month}${day}`;
}

/** Parse one `<key>=<path>` pair into its key and the absolute variant path. */
function parseVariant(pair: string, workDir: string): { key: string; path: string; relative: string } {
    const at = pair.indexOf('=');
    if (at <= 0 || at === pair.length - 1) fail(`variant '${pair}' is not <key>=<path>`);
    const key = pair.slice(0, at);
    const relative = pair.slice(at + 1);
    const path = resolve(workDir, relative);
    if (!existsSync(path)) fail(`variant '${key}' is missing: ${relative}`);
    return { key, path, relative };
}

/**
 * `freeze-bundle <work_dir> <content_type> <run_id> <key>=<path>...`.
 *
 * Refuses a variant that is not a Content payload (no `body` string) so a bundle can never hand the
 * publish matrix something it would reject later, after the workflow has already reported success.
 */
export function freezeBundle(args: string[]): void {
    const [workDirArg = '', contentType = '', runIdArg = '', ...pairs] = args;
    if (workDirArg === '' || contentType === '' || runIdArg === '') {
        fail('usage: freeze-bundle <work_dir> <content_type> <run_id|-> <key>=<path>...');
    }
    // `-` derives the identity from the run directory: a workflow that publishes no engine run id
    // (kk-solo-podcast) still freezes under a stable, human-meaningful name.
    const runId = runIdArg === '-' ? basename(resolve(workDirArg)) : runIdArg;
    if (pairs.length === 0) fail('no variants given: at least one <key>=<path> is required');
    const workDir = resolve(workDirArg);
    const bundleDir = join(workDir, '4-publish');
    const bundlePath = join(bundleDir, 'bundle.json');

    const variants: Record<string, FrozenVariant> = {};
    for (const pair of pairs) {
        const { key, path, relative: declared } = parseVariant(pair, workDir);
        if (variants[key] !== undefined) fail(`variant '${key}' is declared twice`);
        const text = readFileSync(path, 'utf8');
        let parsed: unknown;
        try {
            parsed = JSON.parse(text);
        } catch {
            fail(`variant '${key}' is not JSON: ${declared}`);
        }
        if (typeof (parsed as { body?: unknown } | null)?.body !== 'string') {
            fail(`variant '${key}' is not a Content payload (no body string): ${declared}`);
        }
        variants[key] = {
            path: relative(bundleDir, path).split('\\').join('/'),
            sha256: createHash('sha256').update(text).digest('hex'),
        };
    }

    // Re-freezing the same run keeps the run date it was first frozen under, so the bundle's bytes
    // change only when a variant (or the run identity) does.
    let frozenDate = runDate(new Date());
    if (existsSync(bundlePath)) {
        try {
            const prior = JSON.parse(readFileSync(bundlePath, 'utf8')) as { runDate?: unknown };
            if (typeof prior.runDate === 'string' && prior.runDate !== '') frozenDate = prior.runDate;
        } catch {
            // A corrupt prior bundle is replaced, not trusted.
        }
    }

    const bundle = { schemaVersion: 1, runId, runDate: frozenDate, contentType, variants };
    mkdirSync(dirname(bundlePath), { recursive: true });
    writeFileSync(bundlePath, `${JSON.stringify(bundle, null, 2)}\n`);
    console.log(
        `frozen ${contentType} bundle: ${relative(workDir, bundlePath)} (${Object.keys(variants).length} variant(s))`,
    );
}
