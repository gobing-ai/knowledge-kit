import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type { DeskStore } from '@gobing-ai/kk-store';
import type { FileSystem } from '@gobing-ai/ts-runtime';
import { latestShots, storyboardTable } from './storyboard';

/**
 * SHA-256 tamper-checked local Markdown export (ADR-069 R6 / task 0495 R3).
 *
 * Export writes `article.md` plus the figure files into an operator directory and records each
 * file's SHA-256 on the item. A later export recomputes the on-disk hashes: a file whose bytes moved
 * since the last export is BACKED UP (`*.backup-<ts>`) before being overwritten, so an edit the
 * operator made by hand in their own editor is never destroyed silently.
 */

/** One file's export identity. */
export interface ExportedFile {
    /** Path relative to the export directory. */
    path: string;
    sha256: string;
}

/** The result of one export. */
export interface ExportResult {
    /** Absolute export directory. */
    outDir: string;
    files: ExportedFile[];
    /** Files whose on-disk bytes differed from the last export and were backed up first. */
    backedUp: string[];
}

/** Options for {@link exportProduction}. */
export interface ExportOptions {
    itemId: string;
    /** The operator's export directory; created when absent. */
    outDir: string;
    /** Directory holding the item's generated figures (`<works_dir>/kk-desk/files/<itemId>`). */
    figuresDir: string;
    fs: FileSystem;
    /** Clock seam for the backup suffix; tests pin it. */
    now?: () => number;
}

/** Hex SHA-256 of a string or a byte buffer. */
export function sha256(input: string | Uint8Array): string {
    return createHash('sha256').update(input).digest('hex');
}

/** Read the `{ path: sha256 }` record written by the previous export; malformed reads as empty. */
export function exportHashesOf(raw: string | null): Record<string, string> {
    if (raw === null) return {};
    try {
        const parsed = JSON.parse(raw) as unknown;
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
        const out: Record<string, string> = {};
        for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
            if (typeof value === 'string') out[key] = value;
        }
        return out;
    } catch {
        return {};
    }
}

const SAFE_FILENAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** True only when `name` is a single safe path segment with no traversal. */
function isSafeFilename(name: unknown): name is string {
    return typeof name === 'string' && SAFE_FILENAME.test(name) && !name.includes('..');
}

/** The figure file names recorded in `items.cover_json` (empty when the item has none). */
export function figureNamesOf(coverJson: string | null): string[] {
    if (coverJson === null) return [];
    try {
        const parsed = JSON.parse(coverJson) as { images?: unknown };
        if (!Array.isArray(parsed.images)) return [];
        return parsed.images.map((image) => (image as { filename?: unknown }).filename).filter(isSafeFilename);
    } catch {
        return [];
    }
}

/** `${stem}.backup-${stamp}${ext}` for a file name. */
function backupName(relative: string, stamp: number): string {
    const dot = relative.lastIndexOf('.');
    return dot < 0 ? `${relative}.backup-${stamp}` : `${relative.slice(0, dot)}.backup-${stamp}${relative.slice(dot)}`;
}

/**
 * Export one produced article, backing up any file whose bytes changed since the last export.
 *
 * A file is "tampered" when it exists on disk with bytes that are neither what this export is about
 * to write nor what the previous export recorded — i.e. somebody else edited it. Only then is the
 * operator's copy renamed aside; re-exporting the same bytes is idempotent.
 *
 * @param store - the desk store.
 * @param options - item, directories and seams.
 * @throws when the item is unknown or has no article yet.
 */
export async function exportProduction(store: DeskStore, options: ExportOptions): Promise<ExportResult> {
    const item = await store.getItem(options.itemId);
    if (item === null) throw new Error(`kk.desk.export: unknown item '${options.itemId}'`);
    if (item.body.trim() === '') throw new Error('kk.desk.export: the item has no article to export yet');

    const { fs } = options;
    const stamp = (options.now ?? Date.now)();
    const previous = exportHashesOf(item.savedHashesJson);
    await fs.ensureDir(options.outDir);

    const files: ExportedFile[] = [];
    const backedUp: string[] = [];
    /** Preserve a diverged on-disk copy before it is overwritten. */
    const backupIfDiverged = async (
        relative: string,
        nextDigest: string,
        onDiskDigest: string | null,
    ): Promise<void> => {
        if (onDiskDigest === null || onDiskDigest === nextDigest) return;
        if (previous[relative] !== undefined && previous[relative] === onDiskDigest) return;
        const backup = backupName(relative, stamp);
        await fs.rename(join(options.outDir, relative), join(options.outDir, backup));
        backedUp.push(backup);
    };

    const articlePath = join(options.outDir, 'article.md');
    const articleDigest = sha256(item.body);
    const existingArticle = (await fs.exists(articlePath)) ? await fs.readFile(articlePath) : null;
    await backupIfDiverged('article.md', articleDigest, existingArticle === null ? null : sha256(existingArticle));
    await fs.writeFile(articlePath, item.body);
    files.push({ path: 'article.md', sha256: articleDigest });

    for (const filename of figureNamesOf(item.coverJson)) {
        const source = join(options.figuresDir, filename);
        if (!(await fs.exists(source))) continue;
        // Figures are byte-copied through Bun's file handle — the FileSystem seam is text-only, so a
        // decode/encode round trip would corrupt them.
        const bytes = new Uint8Array(await Bun.file(source).arrayBuffer());
        const digest = sha256(bytes);
        const target = join(options.outDir, filename);
        const onDisk = (await fs.exists(target)) ? new Uint8Array(await Bun.file(target).arrayBuffer()) : null;
        await backupIfDiverged(filename, digest, onDisk === null ? null : sha256(onDisk));
        await Bun.file(target).write(bytes);
        files.push({ path: filename, sha256: digest });
    }

    // A storyboard production also ships its table and its frames (task 0501 R3): the table is the
    // only place a shot's voice-over and duration are legible next to the frame it belongs to.
    const shots = await latestShots(store, options.itemId);
    if (shots.length > 0) {
        const table = `${storyboardTable(shots)}\n`;
        const tableDigest = sha256(table);
        const tablePath = join(options.outDir, 'storyboard.md');
        const existingTable = (await fs.exists(tablePath)) ? await fs.readFile(tablePath) : null;
        await backupIfDiverged('storyboard.md', tableDigest, existingTable === null ? null : sha256(existingTable));
        await fs.writeFile(tablePath, table);
        files.push({ path: 'storyboard.md', sha256: tableDigest });
        for (const shot of shots) {
            if (!isSafeFilename(shot.src)) continue;
            const source = join(options.figuresDir, shot.src);
            if (!(await fs.exists(source))) continue;
            const bytes = new Uint8Array(await Bun.file(source).arrayBuffer());
            const digest = sha256(bytes);
            const target = join(options.outDir, shot.src);
            const onDisk = (await fs.exists(target)) ? new Uint8Array(await Bun.file(target).arrayBuffer()) : null;
            await backupIfDiverged(shot.src, digest, onDisk === null ? null : sha256(onDisk));
            await Bun.file(target).write(bytes);
            files.push({ path: shot.src, sha256: digest });
        }
    }

    const recorded: Record<string, string> = {};
    for (const file of files) recorded[file.path] = file.sha256;
    await store.updateItem(options.itemId, { savedHashesJson: JSON.stringify(recorded) }, { recordUndo: false });

    return { outDir: options.outDir, files, backedUp };
}
