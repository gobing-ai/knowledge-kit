import { join } from 'node:path';
import type { DeskStore } from '@gobing-ai/kk-store';
import type { FileSystem } from '@gobing-ai/ts-runtime';
import { safeArticleDir } from './roots';

/**
 * Non-destructive import of legacy `kk-article-generate` workspaces (ADR-069 / task 0499 R2/R3).
 *
 * The legacy layout is `<works_dir>/kk-article-generate/<slug>/` with `request.json`,
 * `3-draft-draft-article.md`, `4-illustrations/*` and `4-publish/{bundle.json,receipts/*.json}`.
 * Migration copies what it can read into `<works_dir>/kk-desk/` keyed by the legacy slug:
 *
 * - the article text and title become a desk item (so the Studio opens it),
 * - illustrations are copied under the desk `files/<item>/` root,
 * - `bundle.json` + receipts are copied under `articles/<slug>/4-publish/` as evidence.
 *
 * Two invariants: DRY RUN by default (no write of any kind), and the source directory is only ever
 * READ — migration must never edit or delete a legacy workspace, because the legacy module may still
 * be in use and the operator's originals are the only copy.
 */

/** The legacy works directory name under the works root. */
export const LEGACY_ITC_DIR = 'kk-article-generate';
/** The article body file inside a legacy workspace. */
export const LEGACY_BODY_FILE = '3-draft-draft-article.md';

/** One legacy workspace and what migration would do with it. */
export interface MigrationRow {
    slug: string;
    /** `importable` | `already-imported` | `skipped`. */
    status: 'importable' | 'already-imported' | 'skipped';
    /** Why it was skipped (empty for an importable row). */
    reason: string;
    title: string;
    /** Body characters found in the legacy draft (0 when absent). */
    bodyChars: number;
    illustrations: string[];
    hasBundle: boolean;
    receipts: string[];
}

/** What an applied migration wrote. */
export interface MigrationResult {
    rows: MigrationRow[];
    imported: string[];
    skipped: string[];
    /** The desk workspace root (`<works_dir>/kk-desk/articles`). */
    articlesDir: string;
}

/** Options shared by plan and apply. */
export interface MigrationOptions {
    worksDir: string;
    fs: FileSystem;
}

/** Options for {@link applyMigration}. */
export interface ApplyOptions extends MigrationOptions {
    store: DeskStore;
    /** Figure root (`<works_dir>/kk-desk/files`). */
    filesDir: string;
}

/** Read a legacy `request.json` defensively: a partial draft may not have one. */
function titleOf(request: unknown, body: string): string {
    if (typeof request === 'object' && request !== null) {
        const title = (request as { title?: unknown }).title;
        if (typeof title === 'string' && title.trim() !== '') return title.trim();
    }
    // Fall back to the draft's first heading, then its first line — never the slug alone.
    for (const line of body.split('\n')) {
        const trimmed = line.trim();
        if (trimmed === '') continue;
        return trimmed.replace(/^#{1,6}\s*/, '').slice(0, 200);
    }
    return '';
}

/** List the files in `dir` whose name matches `pattern`, sorted; an absent dir is empty. */
async function listMatching(fs: FileSystem, dir: string, pattern: RegExp): Promise<string[]> {
    if (!(await fs.exists(dir))) return [];
    const entries = await fs.readDir(dir);
    return entries.filter((name) => pattern.test(name)).sort();
}

/**
 * Plan the migration without writing anything.
 *
 * @param options - works root and filesystem seam.
 */
export async function planMigration(options: MigrationOptions): Promise<MigrationRow[]> {
    const { fs } = options;
    const legacyRoot = join(options.worksDir, LEGACY_ITC_DIR);
    if (!(await fs.exists(legacyRoot))) return [];
    const slugs = (await fs.readDir(legacyRoot)).sort();
    const rows: MigrationRow[] = [];
    for (const slug of slugs) {
        const workspace = join(legacyRoot, slug);
        const stat = await fs.stat(workspace);
        if (stat === null || !stat.isDirectory()) continue;
        const bodyPath = join(workspace, LEGACY_BODY_FILE);
        const body = (await fs.exists(bodyPath)) ? await fs.readFile(bodyPath) : '';
        const requestPath = join(workspace, 'request.json');
        let request: unknown = null;
        if (await fs.exists(requestPath)) {
            try {
                request = JSON.parse(await fs.readFile(requestPath));
            } catch {
                request = null;
            }
        }
        const illustrations = await listMatching(
            fs,
            join(workspace, '4-illustrations'),
            /\.(png|jpe?g|webp|gif|svg)$/i,
        );
        const receipts = await listMatching(fs, join(workspace, '4-publish', 'receipts'), /\.json$/i);
        const hasBundle = await fs.exists(join(workspace, '4-publish', 'bundle.json'));
        const importable = body.trim() !== '';
        rows.push({
            slug,
            status: importable ? 'importable' : 'skipped',
            reason: importable ? '' : `no ${LEGACY_BODY_FILE} — nothing to import (the source is left untouched)`,
            title: titleOf(request, body),
            bodyChars: [...body].length,
            illustrations,
            hasBundle,
            receipts,
        });
    }
    return rows;
}

/**
 * Apply the migration: import every importable slug once, skipping any the desk store already holds.
 *
 * Idempotency is by slug (`items.slug` is UNIQUE): a second `--apply` reports `already-imported` and
 * writes nothing. The legacy workspace is read, never written.
 *
 * @param options - works root, filesystem seam, desk store and the figure root.
 */
export async function applyMigration(options: ApplyOptions): Promise<MigrationResult> {
    const { fs, store } = options;
    const plans = await planMigration(options);
    const articlesDir = join(options.worksDir, 'kk-desk', 'articles');
    const imported: string[] = [];
    const skipped: string[] = [];
    const rows: MigrationRow[] = [];

    for (const plan of plans) {
        const existing = await store.getItemBySlug(plan.slug);
        if (existing !== null) {
            rows.push({ ...plan, status: 'already-imported' });
            skipped.push(plan.slug);
            continue;
        }
        if (plan.status !== 'importable') {
            rows.push(plan);
            skipped.push(plan.slug);
            continue;
        }

        const workspace = join(options.worksDir, LEGACY_ITC_DIR, plan.slug);
        const body = await fs.readFile(join(workspace, LEGACY_BODY_FILE));
        const inferredStatus = plan.receipts.length > 0 ? 'published' : plan.hasBundle ? 'ready' : 'drafting';
        const item = await store.createItem({ slug: plan.slug, title: plan.title, body, status: inferredStatus });

        // Illustrations are byte-copied: the FileSystem seam is text-only and a decode round trip
        // would corrupt them. The desk figure root is per item, exactly as production writes it.
        const figureDir = join(options.filesDir, item.id);
        const images: { anchor: string; caption: string; filename: string }[] = [];
        if (plan.illustrations.length > 0) await fs.ensureDir(figureDir);
        for (const name of plan.illustrations) {
            const source = join(workspace, '4-illustrations', name);
            const bytes = new Uint8Array(await Bun.file(source).arrayBuffer());
            await Bun.file(join(figureDir, name)).write(bytes);
            images.push({ anchor: '', caption: name, filename: name });
        }
        if (images.length > 0) {
            await store.updateItem(
                item.id,
                { coverJson: JSON.stringify({ cover: '', images }) },
                { recordUndo: false },
            );
        }

        // The legacy publish evidence is copied verbatim: the freeze bundle and its receipts are what
        // a later audit reads, and re-deriving them would be a different (and lossy) artifact.
        const copies = [
            ...(plan.hasBundle ? [join('4-publish', 'bundle.json')] : []),
            ...plan.receipts.map((name) => join('4-publish', 'receipts', name)),
        ];
        for (const relative of copies) {
            const target = join(safeArticleDir(articlesDir, plan.slug), relative);
            await fs.ensureDir(join(target, '..'));
            await fs.copy(join(workspace, relative), target);
        }

        rows.push({ ...plan, status: 'importable' });
        imported.push(plan.slug);
    }

    return { rows, imported, skipped, articlesDir };
}
