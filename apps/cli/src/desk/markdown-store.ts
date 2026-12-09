import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { DeskItemPatch, DeskItemRecord, DeskStore } from '@gobing-ai/kk-store';
import type { FileSystem } from '@gobing-ai/ts-runtime';
import { assertSafeDeskSlug } from './roots';

/**
 * The durable half of Media Desk: ideas are canonical as `desk-idea/v1` frontmatter Markdown under
 * `desk.root`, and the `desk_*` tables in `kk.db` are only their index (ADR-069 amendment, ADR-042).
 *
 * WHY Markdown wins: `kk.db` lives under the disposable works root, so an idea stored only there
 * dies with the works dir. The file is human-editable, diffable and greppable; `desk_items` plus its
 * `source_path`/`source_hash` columns are rebuilt from it by {@link syncDeskStore}.
 */

/** The frontmatter schema tag every idea file carries. */
export const DESK_IDEA_SCHEMA = 'desk-idea/v1';

const FENCE = '---';

/** One reference attached to an idea (a Collect/`.works/kk.db` item, or a URL). */
export interface DeskIdeaRef {
    kind?: string;
    itemId?: string;
    url?: string;
    title?: string;
    [key: string]: unknown;
}

/** The `desk-idea/v1` frontmatter — keys mirror the `desk_items` columns 1:1. */
export interface DeskIdeaFrontmatter {
    schema: typeof DESK_IDEA_SCHEMA;
    id: string;
    slug: string;
    title: string;
    status: string;
    stage: string | null;
    output_type: string;
    template_id: string | null;
    tags: string[];
    refs: DeskIdeaRef[];
    target_channels: string[];
    scheduled_at: string | null;
    published_at: string | null;
    created_at: number;
    updated_at: number;
}

/** One parsed idea file. */
export interface DeskIdeaDocument {
    frontmatter: DeskIdeaFrontmatter;
    body: string;
}

/** The durable file an item maps to. */
export interface DeskIdeaWrite {
    path: string;
    hash: string;
}

/** What one {@link syncDeskStore} pass changed. */
export interface DeskSyncResult {
    scanned: number;
    adopted: number;
    updated: number;
    pruned: number;
}

/** The file name an item's Markdown snippet takes (`<slug>.md`). */
export function deskIdeaFileName(slug: string): string {
    return `${assertSafeDeskSlug(slug)}.md`;
}

function sha256(raw: string): string {
    return createHash('sha256').update(raw).digest('hex');
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function invalid(reason: string): never {
    throw new Error(`kk.desk.idea.invalid: ${reason}`);
}

function optionalString(value: unknown): string | null {
    return typeof value === 'string' && value !== '' ? value : null;
}

function stringList(value: unknown): string[] {
    if (value === null || value === undefined) return [];
    if (!Array.isArray(value)) invalid('expected a list');
    // Strict: a hand-edited `tags: [1]` must fail loudly, not silently drop the entry and then
    // rewrite the file without it.
    if (value.some((entry) => typeof entry !== 'string')) invalid('list entries must be strings');
    return value as string[];
}

function refList(value: unknown): DeskIdeaRef[] {
    if (value === null || value === undefined) return [];
    if (!Array.isArray(value)) invalid('refs must be a list');
    if (value.some((entry) => !isRecord(entry))) invalid('refs entries must be mappings');
    return value as DeskIdeaRef[];
}

function nonNegativeInt(value: unknown, fallback: number): number {
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/**
 * Parse one `desk-idea/v1` file.
 *
 * Loud on a malformed file: a silently defaulted idea would overwrite the operator's text on the
 * next write-through, which is the one failure this SSOT cannot recover from.
 */
export function parseDeskIdeaMarkdown(raw: string): DeskIdeaDocument {
    const text = raw.replace(/^\uFEFF/, '');
    const lines = text.split('\n');
    if (lines[0]?.trim() !== FENCE) invalid('missing desk-idea frontmatter');
    const close = lines.findIndex((line, index) => index > 0 && line.trim() === FENCE);
    if (close < 0) invalid('unterminated desk-idea frontmatter');

    let parsed: unknown;
    try {
        parsed = Bun.YAML.parse(lines.slice(1, close).join('\n'));
    } catch (error) {
        invalid(`malformed frontmatter YAML (${error instanceof Error ? error.message : String(error)})`);
    }
    if (!isRecord(parsed)) invalid('frontmatter must be a YAML mapping');
    const data = parsed;
    if (data.schema !== DESK_IDEA_SCHEMA) invalid(`schema must be '${DESK_IDEA_SCHEMA}'`);
    if (typeof data.id !== 'string' || data.id === '') invalid('id is required');
    if (typeof data.slug !== 'string' || data.slug === '') invalid('slug is required');
    assertSafeDeskSlug(data.slug);

    const body = lines
        .slice(close + 1)
        .join('\n')
        .replace(/^\n/, '');
    return {
        frontmatter: {
            schema: DESK_IDEA_SCHEMA,
            id: data.id,
            slug: data.slug,
            title: typeof data.title === 'string' ? data.title : '',
            status: typeof data.status === 'string' && data.status !== '' ? data.status : 'idea',
            stage: optionalString(data.stage),
            output_type: typeof data.output_type === 'string' && data.output_type !== '' ? data.output_type : 'article',
            template_id: optionalString(data.template_id),
            tags: stringList(data.tags),
            refs: refList(data.refs),
            target_channels: stringList(data.target_channels),
            scheduled_at: optionalString(data.scheduled_at),
            published_at: optionalString(data.published_at),
            created_at: nonNegativeInt(data.created_at, 0),
            updated_at: nonNegativeInt(data.updated_at, 0),
        },
        body,
    };
}

/** Serialize one idea file (frontmatter via Bun's YAML writer, body verbatim). */
export function serializeDeskIdeaMarkdown(doc: DeskIdeaDocument): string {
    const yaml = Bun.YAML.stringify(doc.frontmatter);
    const block = yaml.endsWith('\n') ? yaml : `${yaml}\n`;
    return `${FENCE}\n${block}${FENCE}\n\n${doc.body}`;
}

/** Project a stored row onto the durable document. */
export function deskItemToIdea(item: DeskItemRecord): DeskIdeaDocument {
    return {
        frontmatter: {
            schema: DESK_IDEA_SCHEMA,
            id: item.id,
            slug: item.slug,
            title: item.title,
            status: item.status,
            stage: item.stage,
            output_type: item.outputType,
            template_id: item.templateId,
            tags: JSON.parse(item.tagsJson) as string[],
            refs: JSON.parse(item.refsJson) as DeskIdeaRef[],
            target_channels: JSON.parse(item.targetChannelsJson) as string[],
            scheduled_at: item.scheduledAt,
            published_at: item.publishedAt,
            created_at: item.createdAt,
            updated_at: item.updatedAt,
        },
        body: item.body,
    };
}

function ideaColumns(doc: DeskIdeaDocument): Omit<DeskItemPatch, 'sourcePath' | 'sourceHash'> {
    const front = doc.frontmatter;
    return {
        slug: front.slug,
        title: front.title,
        body: doc.body,
        status: front.status,
        stage: front.stage,
        tagsJson: JSON.stringify(front.tags),
        outputType: front.output_type,
        templateId: front.template_id,
        refsJson: JSON.stringify(front.refs),
        targetChannelsJson: JSON.stringify(front.target_channels),
        scheduledAt: front.scheduled_at,
        publishedAt: front.published_at,
    };
}

/**
 * Write one item to its durable file atomically (temp + rename, so a crash never leaves a half
 * file where the SSOT used to be) and return the file's identity.
 */
export async function writeDeskIdeaFile(
    fs: FileSystem,
    ideasRoot: string,
    item: DeskItemRecord,
): Promise<DeskIdeaWrite> {
    await fs.ensureDir(ideasRoot);
    const path = join(ideasRoot, deskIdeaFileName(item.slug));
    const raw = serializeDeskIdeaMarkdown(deskItemToIdea(item));
    const tmp = `${path}.tmp-${randomUUID()}`;
    await fs.writeFile(tmp, raw);
    await fs.rename(tmp, path);
    return { path, hash: sha256(raw) };
}

/** Remove an item's durable file, if it has one. */
export async function deleteDeskIdeaFile(fs: FileSystem, ideasRoot: string, item: DeskItemRecord): Promise<void> {
    const path = item.sourcePath ?? join(ideasRoot, deskIdeaFileName(item.slug));
    if (await fs.exists(path)) await fs.deleteFile(path);
}

/** Inputs for {@link withDeskIdeaPersistence}. */
export interface DeskPersistenceOptions {
    ideasRoot: string;
    fs: FileSystem;
}

/**
 * Decorate a store so every item mutation is mirrored to the durable Markdown.
 *
 * One decorator instead of a write-through call at each of the six mutation sites (capture, ops,
 * produce, revise, export, migrate): a forgotten site is a silently non-durable idea, and the sites
 * already receive the store object. The row's `source_path`/`source_hash` are rebound after each
 * write so `syncDeskStore` can tell a fresh file from an externally edited one.
 */
export function withDeskIdeaPersistence(store: DeskStore, options: DeskPersistenceOptions): DeskStore {
    const { ideasRoot, fs } = options;

    async function mirror(item: DeskItemRecord): Promise<DeskItemRecord> {
        const written = await writeDeskIdeaFile(fs, ideasRoot, item);
        if (item.sourcePath !== null && item.sourcePath !== written.path && (await fs.exists(item.sourcePath))) {
            await fs.deleteFile(item.sourcePath);
        }
        if (item.sourcePath === written.path && item.sourceHash === written.hash) return item;
        return (
            (await store.updateItem(
                item.id,
                { sourcePath: written.path, sourceHash: written.hash },
                { recordUndo: false },
            )) ?? item
        );
    }

    return {
        ...store,
        async createItem(input) {
            return mirror(await store.createItem(input));
        },
        async updateItem(id, patch, updateOptions) {
            const item = await store.updateItem(id, patch, updateOptions);
            return item === null ? null : mirror(item);
        },
        async deleteItem(id) {
            const item = await store.getItem(id);
            const deleted = await store.deleteItem(id);
            if (deleted && item !== null) await deleteDeskIdeaFile(fs, ideasRoot, item);
            return deleted;
        },
        async revert(itemId, seq) {
            const result = await store.revert(itemId, seq);
            if (result.reverted) {
                const item = await store.getItem(itemId);
                if (item !== null) await mirror(item);
            }
            return result;
        },
    };
}

/** Every row, whatever the store's default page size is. */
const ALL_ITEMS = 100_000;

/**
 * Reconcile the durable Markdown with the SQLite index, in both directions.
 *
 * Markdown is canonical (the refine Q&A settled this): a file whose `source_hash` no longer matches
 * its row was edited outside Media Desk, so the row is re-read from the file; a row whose file has
 * vanished is pruned. Run against empty `desk_*` tables this restores every idea losslessly.
 */
export async function syncDeskStore(store: DeskStore, ideasRoot: string, fs: FileSystem): Promise<DeskSyncResult> {
    const result: DeskSyncResult = { scanned: 0, adopted: 0, updated: 0, pruned: 0 };
    if (!(await fs.exists(ideasRoot))) return result;

    const seen = new Set<string>();
    for (const name of await fs.readDir(ideasRoot)) {
        if (!name.endsWith('.md')) continue;
        const path = join(ideasRoot, name);
        const raw = await fs.readFile(path);
        const doc = parseDeskIdeaMarkdown(raw);
        const hash = sha256(raw);
        const columns = ideaColumns(doc);
        result.scanned += 1;
        seen.add(path);

        const existing = (await store.getItem(doc.frontmatter.id)) ?? (await store.getItemBySlug(doc.frontmatter.slug));
        if (existing === null) {
            await store.createItem({
                ...columns,
                id: doc.frontmatter.id,
                createdAt: doc.frontmatter.created_at,
                sourcePath: path,
                sourceHash: hash,
            });
            result.adopted += 1;
            continue;
        }
        if (existing.sourceHash === hash && existing.sourcePath === path) continue;
        await store.updateItem(existing.id, { ...columns, sourcePath: path, sourceHash: hash }, { recordUndo: false });
        result.updated += 1;
    }

    for (const row of await store.listItems(ALL_ITEMS)) {
        if (row.sourcePath === null || seen.has(row.sourcePath)) continue;
        await store.deleteItem(row.id);
        result.pruned += 1;
    }
    return result;
}
