/**
 * Stage the marketplace/plugin content into the CLI package tree for the npm
 * tarball. The published `@gobing-ai/knowledge-kit` package (from `apps/cli/`)
 * must ship `plugins/` and `.claude-plugin/` at the package root so an end user
 * can run `superskill install kk --marketplace <package-root>` without cloning
 * this monorepo.
 *
 * npm cannot pack these via bare `files` entries because both trees live at the
 * monorepo root while the package is `apps/cli/` (silent empty pack). So staging
 * is a build-time copy with a prune filter for non-distribution content. The
 * copied destinations are gitignored build artifacts — never hand-edit
 * `apps/cli/{plugins,.claude-plugin}`.
 */

import { existsSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { treeDiffs } from './check-tool-freshness';

const REPO_ROOT = new URL('../', import.meta.url).pathname;
const PLUGIN_SOURCE = join(REPO_ROOT, 'plugins');
const PLUGIN_TARGET = join(REPO_ROOT, 'apps/cli/plugins');
const MARKETPLACE_SOURCE = join(REPO_ROOT, '.claude-plugin');
const MARKETPLACE_TARGET = join(REPO_ROOT, 'apps/cli/.claude-plugin');
/** Source entry for the bundled browser Mermaid renderer (pinned `mermaid` dependency). */
const MERMAID_BROWSER_ENTRY = join(REPO_ROOT, 'packages/publish-harness/src/mermaid-browser-entry.ts');
const MERMAID_ASSET_NAME = 'mermaid.browser.js';
/** Product publish plugins whose article path uses `@gobing-ai/publish-harness/mermaid-images`. */
const MERMAID_ASSET_PLUGINS = new Set([
    'wechatmp-pub',
    'wechatmp2-pub',
    'linkedin-pub',
    'medium-pub',
    'substack-pub',
    'x-pub',
    'weibo-pub',
    'infoq-pub',
    'juejin-pub',
    'surfdash-pub',
]);
let mermaidAssetPromise: Promise<string> | undefined;

/** Build the browser Mermaid asset once per staging run (IIFE exposing `globalThis.mermaid`). */
function buildMermaidBrowserAsset(): Promise<string> {
    if (mermaidAssetPromise !== undefined) return mermaidAssetPromise;
    mermaidAssetPromise = (async () => {
        const result = await Bun.build({
            entrypoints: [MERMAID_BROWSER_ENTRY],
            target: 'browser',
            format: 'iife',
            minify: true,
        });
        const output = result.outputs[0];
        if (!result.success || output === undefined) {
            const details = result.logs.map((log) => log.message).join('; ');
            throw new Error(`bundling ${MERMAID_ASSET_NAME} failed: ${details || 'unknown build error'}`);
        }
        return await output.text();
    })();
    return mermaidAssetPromise;
}

/**
 * Prune anything that is not distribution content. `cp`'s filter runs per
 * entry: returning false prunes the entry (and, for a directory, its subtree).
 *
 * Excluded from the staged copy only:
 *  - `tests/` directories and any `*.test.ts` file anywhere in the tree (the
 *    kind-collection plugins keep their tests in `tests/` dirs; they must not
 *    ship in the tarball);
 *  - `evals/` (monorepo-only);
 *  - `node_modules/` (workspace symlinks into the checkout — 0110 I1 / 0111);
 *  - `.git/` (must not leak VCS metadata into the tarball);
 *  - `.venv/` (a plugin's local Python env — machine-specific, never distribution content);
 *  - OS junk (`.DS_Store`).
 */
export const EXCLUDE = /(^|\/)(\.DS_Store|\.spur|\.venv|tests|evals|node_modules|\.git)($|\/)|\.test\.ts$/;

/** Kind collections that hold product plugin directories (ADR-009). */
const KIND_COLLECTIONS = ['ingestions', 'generations', 'publishings'] as const;

/**
 * Declared paths Bun can bundle; anything else (shell, python) ships as a copied asset.
 * Every TypeScript/JavaScript module extension the runtime can load is listed -- `.mts`/`.cts`
 * included -- and the match is case-insensitive, so a `./src/check.mts` or `./src/check.MJS`
 * declaration is bundled instead of silently shipping a raw source that dies on
 * `Cannot find module` for `@gobing-ai/*` outside the checkout (0249 R1, review P3-2).
 */
export const BUNDLEABLE = /\.(mts|cts|tsx|ts|mjs|cjs|jsx|js)$/i;

/**
 * Render a Bun.build failure into an actionable one-line reason.
 *
 * Bun >=1.3 throws an `AggregateError` on build failure (verified empirically in 0111) whose own
 * `message` is only the bare "Bundle failed"; the cause — an unresolvable `@gobing-ai/*` (a checkout
 * that was never `bun install`ed), a syntax error, a missing file — lives in `errors[]`. Reporting
 * only `message` is what made a stale `node_modules` look like a broken plugin.
 */
export function describeBuildFailure(error: unknown): string {
    const parts: string[] =
        error instanceof AggregateError
            ? error.errors.map((inner) => {
                  const text = inner instanceof Error ? inner.message : String(inner);
                  const position = (inner as { position?: { file?: string; line?: number } }).position;
                  if (position?.file === undefined) return text;
                  return `${text} (${position.file}${position.line === undefined ? '' : `:${position.line}`})`;
              })
            : [];
    if (parts.length === 0) {
        return error instanceof Error ? error.message : String(error);
    }
    // Deduplicate: one unresolvable package reports the same reason per importing module.
    return [...new Set(parts)].join('; ');
}

/**
 * Bundle one declared manifest path — entry or check — from the source plugin into
 * `<plugin>/dist`, and return the path the staged manifest must declare. Raw
 * shipped sources import `@gobing-ai/*` workspace packages that the published
 * tarball strips (publish-manifest), so an installed plugin cannot resolve them
 * outside the repository; the bundle inlines that closure at build time (0110 I1
 * entry, 0249 R1 check). Non-JS declared paths are copied assets and are never fed
 * to Bun.build. A missing source or a failed build fails staging with plugin and
 * path context — shipping a probe that cannot run is the defect 0249 closes.
 */
async function bundleDeclared(
    pluginDir: string,
    sourceDir: string,
    pluginName: string,
    kind: 'entry' | 'check' | 'cli',
    declared: string,
): Promise<string> {
    // A declared probe gets its own artifact, distinct from the entry's index.js; a stage CLI keeps its name.
    const cliName = `${basename(declared).replace(/\.ts$/, '')}.js`;
    const output =
        kind === 'check'
            ? { naming: 'profile-check.js', staged: './dist/profile-check.js' }
            : kind === 'cli'
              ? { naming: cliName, staged: `./dist/${cliName}` }
              : { staged: './dist/index.js' };
    // Resolve from the source plugin so Bun.build can follow workspace packages.
    // The staged copy has no node_modules (0111) — bundling the staged src would
    // fail with "Bundle failed" / missing @gobing-ai/*.
    const source = join(sourceDir, declared.replace(/^\.\//, ''));
    if (!existsSync(source)) {
        throw new Error(`bundling ${pluginName} failed: source ${kind} missing: ${source}`);
    }
    if (!BUNDLEABLE.test(declared)) {
        // Source existence is not enough: the staged copy is what ships, and a declared path
        // under an EXCLUDE-pruned directory (tests/, evals/, .venv/, ...) is never copied --
        // the manifest would point at a dangling probe that only fails at install time
        // (`probe entry missing`), the exact defect class 0249 closes (review P3-1).
        const staged = join(pluginDir, declared.replace(/^\.\//, ''));
        if (!existsSync(staged)) {
            throw new Error(
                `bundling ${pluginName} failed: ${kind} ${declared} was not staged at ${staged} -- the declared path did not survive the copied tree`,
            );
        }
        return declared;
    }
    // Bun >=1.3 throws AggregateError on build failure instead of resolving with
    // success:false (verified empirically in 0111) — catch and format uniformly.
    try {
        await Bun.build({
            entrypoints: [source],
            outdir: join(pluginDir, 'dist'),
            target: 'bun',
            // Optional peer of `@gobing-ai/ts-browser-automation` (0177 XHS launcher) and the
            // publish-harness barrel. Bun would otherwise try to inline playwright-core
            // (chromium-bidi / electron) and fail.
            //
            // Remotion/React are runtime externals for the same class of reason: `@remotion/bundler`
            // pulls `@remotion/studio`, whose effect/whisper/web-renderer imports are optional peers
            // Bun cannot resolve at build time. The CLI package declares them as dependencies, so an
            // installed `video-gen` (D9/0448) resolves them from the package's own tree.
            external: [
                'playwright',
                'patchright',
                'remotion',
                '@remotion/bundler',
                '@remotion/renderer',
                'react',
                'react-dom',
            ],
            ...(output.naming === undefined ? {} : { naming: output.naming }),
        });
    } catch (error) {
        throw new Error(`bundling ${pluginName} failed: ${kind} ${declared}: ${describeBuildFailure(error)}`);
    }
    return output.staged;
}

/** Bundle a staged plugin's declared entry and check; rewrite only the staged manifest. */
async function bundleStagedEntry(pluginDir: string, sourceDir: string): Promise<void> {
    const manifestPath = join(pluginDir, 'plugin.json');
    if (!existsSync(manifestPath)) {
        return;
    }
    const manifest = JSON.parse(await readFile(manifestPath, 'utf-8')) as {
        entry?: string;
        check?: string;
        name?: string;
    };
    if (manifest.entry === undefined) {
        throw new Error(`staged manifest has no entry: ${manifestPath}`);
    }
    const pluginName = manifest.name ?? pluginDir;
    manifest.entry = await bundleDeclared(pluginDir, sourceDir, pluginName, 'entry', manifest.entry);
    // A plugin that declares no check keeps its manifest contract untouched.
    if (manifest.check !== undefined) {
        manifest.check = await bundleDeclared(pluginDir, sourceDir, pluginName, 'check', manifest.check);
    }
    // Stage-facing CLIs (`src/*-cli.ts`) are spawned by `kk stage` scripts, not declared in the manifest,
    // and import workspace packages just like the entry — ship them bundled too (0534: video-prepare
    // spawned the raw `video-gen/src/brief-cli.ts`, which an installed kk cannot load).
    const srcDir = join(sourceDir, 'src');
    const clis = existsSync(srcDir) ? readdirSync(srcDir).filter((file) => file.endsWith('-cli.ts')) : [];
    for (const file of clis.sort()) {
        await bundleDeclared(pluginDir, sourceDir, pluginName, 'cli', `./src/${file}`);
    }
    // Only the staged copy is rewritten; source manifests keep their source paths.
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 4)}\n`);
    // The bundled browser Mermaid asset travels beside the staged entry so the installed plugin
    // resolves it without checkout paths or network (task 0552).
    if (MERMAID_ASSET_PLUGINS.has(pluginName)) {
        await mkdir(join(pluginDir, 'dist'), { recursive: true });
        await writeFile(join(pluginDir, 'dist', MERMAID_ASSET_NAME), await buildMermaidBrowserAsset());
    }
}

/** Bundle every staged product plugin entry and declared check (0110 I1, 0249 R1). */
export async function bundleStagedEntries(pluginTarget: string, pluginSource: string = PLUGIN_SOURCE): Promise<number> {
    let count = 0;
    for (const collection of KIND_COLLECTIONS) {
        const collectionDir = join(pluginTarget, collection);
        if (!existsSync(collectionDir)) {
            continue;
        }
        for (const name of (await readdir(collectionDir)).sort()) {
            const pluginDir = join(collectionDir, name);
            if (!existsSync(join(pluginDir, 'plugin.json'))) {
                continue;
            }
            await mkdir(pluginDir, { recursive: true });
            await bundleStagedEntry(pluginDir, join(pluginSource, collection, name));
            count += 1;
        }
    }
    return count;
}

/**
 * Copy the repo-root `plugins/` and `.claude-plugin/` trees into `apps/cli/`,
 * pruning non-distribution content, then bundle every staged product entry so
 * the installed package can execute plugins without repository node_modules
 * (0110 I1).
 *
 * @param pluginTarget  - destination for `plugins/` (default `apps/cli/plugins`)
 * @param marketplaceTarget - destination for `.claude-plugin/` (default `apps/cli/.claude-plugin`)
 * @param pluginSource - source `plugins/` root (default repo-root `plugins/`; tests
 * inject a fixture tree so the staging flow runs in-process without `Bun.build`
 * touching the plugins' workspace symlinks)
 * @param marketplaceSource - source `.claude-plugin/` root (default repo root)
 */
export async function bundlePlugins(
    pluginTarget: string = PLUGIN_TARGET,
    marketplaceTarget: string = MARKETPLACE_TARGET,
    pluginSource: string = PLUGIN_SOURCE,
    marketplaceSource: string = MARKETPLACE_SOURCE,
): Promise<{ pluginTarget: string; marketplaceTarget: string }> {
    // Build beside the live targets and swap them in at the end: tests, `kk` and the launch
    // preflight read apps/cli/plugins while a prepack restages it, and an rm-then-copy left that
    // tree missing for the seconds the copy + bundle takes. A failed restage keeps the old tree.
    const pluginStage = `${pluginTarget}.staging-${process.pid}`;
    const marketplaceStage = `${marketplaceTarget}.staging-${process.pid}`;
    try {
        await rm(pluginStage, { recursive: true, force: true });
        await rm(marketplaceStage, { recursive: true, force: true });
        await cp(pluginSource, pluginStage, {
            recursive: true,
            filter: (src) => !EXCLUDE.test(src.slice(pluginSource.length)),
        });
        await cp(marketplaceSource, marketplaceStage, { recursive: true });
        // The npm tarball ships plugins/ while the checkout owns the shared show
        // emblem in assets/. Both installed compositors resolve this staged copy.
        if (existsSync(join(pluginStage, 'kk'))) {
            await cp(
                join(REPO_ROOT, 'assets/general/xhxs-transparent.svg'),
                join(pluginStage, 'kk/assets/xhxs-transparent.svg'),
            );
        }

        const bundled = await bundleStagedEntries(pluginStage, pluginSource);
        if (bundled === 0) {
            throw new Error(`no product plugins found under ${pluginTarget} — staging is broken`);
        }
        swapIn(pluginStage, pluginTarget);
        swapIn(marketplaceStage, marketplaceTarget);
    } finally {
        await rm(pluginStage, { recursive: true, force: true });
        await rm(marketplaceStage, { recursive: true, force: true });
    }

    return { pluginTarget, marketplaceTarget };
}

/**
 * Replace `target` with `stage` through two back-to-back renames (no await between them), so a
 * reader sees either the old tree or the new one. ponytail: not atomic across the two renames —
 * a reader can still miss `target` for that instant; renameat2(RENAME_EXCHANGE) is Linux-only.
 */
function swapIn(stage: string, target: string): void {
    const old = `${target}.old-${process.pid}`;
    rmSync(old, { recursive: true, force: true });
    if (existsSync(target)) renameSync(target, old);
    renameSync(stage, target);
    rmSync(old, { recursive: true, force: true });
}

/** Subtrees the launch preflight compares between checkout and staged `apps/cli/plugins` (0430 R2). */
const STALE_CHECK_TREES = ['kk/workflows', 'kk/scripts'] as const;

/** Single files outside those trees whose edit alone must restage — the MCP manifest (0428). */
const STALE_CHECK_FILES = ['kk/mcp-tools.yaml'] as const;

function fileDiffers(a: string, b: string): boolean {
    if (existsSync(a) !== existsSync(b)) return true;
    return existsSync(a) && !readFileSync(a).equals(readFileSync(b));
}

/**
 * True when `pluginTarget` (default `apps/cli/plugins`) is absent, its `kk/{workflows,scripts}`
 * trees or `kk/mcp-tools.yaml` diverge in bytes from `pluginSource`, or a product manifest was added, removed or updated.
 */
export function isStagedPluginsStale(
    pluginTarget: string = PLUGIN_TARGET,
    pluginSource: string = PLUGIN_SOURCE,
): boolean {
    if (!existsSync(pluginTarget)) return true;
    for (const subtree of STALE_CHECK_TREES) {
        if (treeDiffs(join(pluginSource, subtree), join(pluginTarget, subtree)).length > 0) return true;
    }
    for (const file of STALE_CHECK_FILES) {
        if (fileDiffers(join(pluginSource, file), join(pluginTarget, file))) return true;
    }
    for (const collection of KIND_COLLECTIONS) {
        const srcCol = join(pluginSource, collection);
        const dstCol = join(pluginTarget, collection);
        const names = new Set([
            ...(existsSync(srcCol) ? readdirSync(srcCol) : []),
            ...(existsSync(dstCol) ? readdirSync(dstCol) : []),
        ]);
        for (const name of names) {
            const srcManifest = join(srcCol, name, 'plugin.json');
            const dstManifest = join(dstCol, name, 'plugin.json');
            const sourceExists = existsSync(srcManifest);
            if (sourceExists !== existsSync(dstManifest)) return true;
            if (sourceExists && statSync(srcManifest).mtimeMs > statSync(dstManifest).mtimeMs) return true;
        }
    }
    return false;
}

if (import.meta.main) {
    // `bun scripts/bundle-plugins.ts [--if-stale] [<plugin-target> <marketplace-target>]`:
    // with no args it restages `apps/cli/` (prepack). `--if-stale` skips rebuilding when
    // `apps/cli/plugins/` is already in sync with `plugins/kk/{scripts,workflows}`, `mcp-tools.yaml` and product
    // manifests (0430 R2). Overrides let tests stage a scratch tree in a subprocess — bun test
    // cannot run Bun.build in-process for the plugins' workspace symlinks (0111).
    const args = process.argv.slice(2);
    const ifStale = args.includes('--if-stale');
    const positional = args.filter((arg) => arg !== '--if-stale');
    const [pluginTarget, marketplaceTarget] = positional;
    try {
        if (ifStale && !isStagedPluginsStale(pluginTarget)) {
            process.exit(0);
        }
        await bundlePlugins(pluginTarget, marketplaceTarget);
    } catch (error) {
        console.error(`error: ${error instanceof Error ? error.message : String(error)}`);
        process.exit(1);
    }
}
