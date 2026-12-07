import { join } from 'node:path';
import type { DeskItemRecord, DeskShotRecord, DeskStore } from '@gobing-ai/kk-store';
import type { FileSystem } from '@gobing-ai/ts-runtime';

/**
 * Optional video storyboard mode for kk-desk (ADR-069 / task 0501).
 *
 * A storyboard production is the SAME plan-first pipeline with two additions: a locked `characters`
 * sheet (so every frame shares one cast and one drawing style) and an ordered `shots[]` list, each
 * rendered as its own 16:9 black-and-white line-art frame. `mode: 'article'` is untouched — a missing
 * mode, an existing production row and every CLI call without `--mode` all stay article-shaped.
 *
 * The preset is desk-owned: it is composed into each shot prompt rather than written into the user's
 * `~/.config/kk/image-presets/`, so a new workstation gets the same look without a config step.
 */

/** Frame aspect and the look every shot shares. */
export const DESK_STORYBOARD_PRESET = {
    id: 'desk-storyboard',
    aspect: '16:9',
    style: 'black-and-white pencil line art, clean single-weight outlines, no colour, no text, no lettering',
    frame: '1920x1080',
} as const;

/** The plan's `mode` values. */
export type DeskProductionMode = 'article' | 'script-storyboard';

/** One planned shot, before rendering. */
export const DeskShotSchema = {
    parse(value: unknown): {
        no: number;
        shot: string;
        visual: string;
        voice: string;
        seconds: number;
        prompt: string;
    } {
        const raw = (value ?? {}) as Record<string, unknown>;
        const number = Number(raw.no ?? raw.index ?? 0);
        const visual = typeof raw.visual === 'string' ? raw.visual : '';
        if (!Number.isFinite(number) || number <= 0 || visual.trim() === '') {
            throw new Error('kk.desk.shots.invalid: every shot needs a positive `no` and a `visual`');
        }
        return {
            no: Math.trunc(number),
            shot: typeof raw.shot === 'string' ? raw.shot : `Shot ${number}`,
            visual,
            voice: typeof raw.voice === 'string' ? raw.voice : '',
            seconds: Number.isFinite(Number(raw.seconds)) ? Number(raw.seconds) : 0,
            prompt: typeof raw.prompt === 'string' ? raw.prompt : visual,
        };
    },
};

/** `shot-01.png` — zero-padded so the file list sorts in shot order. */
export function shotFilename(no: number): string {
    return `shot-${`${no}`.padStart(2, '0')}.png`;
}

/**
 * Compose one shot's render prompt: the locked style, then the characters sheet, then the shot.
 *
 * The characters sheet goes into EVERY prompt — that prefix is the whole reason the frames look like
 * one film instead of twelve unrelated drawings.
 *
 * @param characters - the locked character/setting sheet.
 * @param shot - the shot's own visual description.
 */
export function composeShotPrompt(characters: string, shot: string): string {
    return [
        `${DESK_STORYBOARD_PRESET.aspect} storyboard frame, ${DESK_STORYBOARD_PRESET.style}.`,
        `Characters and setting (keep identical in every frame): ${characters}`,
        `This frame: ${shot}`,
    ].join('\n');
}

/** The render seam a storyboard run uses (the same image runner the article path injects). */
export interface StoryboardImageRunner {
    image(input: { prompt: string; filename: string }): Promise<Uint8Array>;
}

/** Options for {@link renderStoryboard}. */
export interface StoryboardOptions {
    itemId: string;
    characters: string;
    shots: readonly { no: number; shot: string; visual: string; voice: string; seconds: number; prompt: string }[];
    runner: StoryboardImageRunner;
    saveImage?: (itemId: string, image: { filename: string; bytes: Uint8Array }) => Promise<void>;
    /** Which shots to (re)render; omitted means all. Used by single-shot regeneration. */
    only?: readonly number[];
    /** Parallel workers; 3 keeps one provider from being hammered. */
    concurrency?: number;
}

/** The outcome of a storyboard render pass. */
export interface StoryboardResult {
    shots: DeskShotRecord[];
    /** The shots actually rendered in this pass. */
    rendered: number[];
    productionId: string;
}

/** Run `tasks` with at most `limit` in flight, preserving order. */
async function pool<T, R>(tasks: readonly T[], limit: number, run: (task: T) => Promise<R>): Promise<R[]> {
    const results: R[] = new Array(tasks.length);
    let next = 0;
    const workers = Array.from({ length: Math.min(limit, tasks.length) }, async () => {
        while (true) {
            const index = next;
            next += 1;
            if (index >= tasks.length) return;
            results[index] = await run(tasks[index] as T);
        }
    });
    await Promise.all(workers);
    return results;
}

/**
 * Render (or re-render) storyboard shots in parallel and persist the shot list.
 *
 * A single-shot regeneration renders one frame and keeps every other shot's existing row, so the
 * storyboard never loses frames because one prompt was revised.
 *
 * @param store - the desk store.
 * @param options - item, characters sheet, shots and the render seam.
 * @throws when the item is unknown.
 */
export async function renderStoryboard(store: DeskStore, options: StoryboardOptions): Promise<StoryboardResult> {
    const item: DeskItemRecord | null = await store.getItem(options.itemId);
    if (item === null) throw new Error(`kk.desk.storyboard: unknown item '${options.itemId}'`);
    if (options.characters.trim() === '') throw new Error('kk.desk.storyboard: a storyboard needs a characters sheet');

    const production = await store.createProduction(options.itemId, 'storyboard', 'script-storyboard');
    const existing = await store.listProductions(options.itemId);
    const previous =
        existing
            .filter((row) => row.kind === 'storyboard' && row.status === 'done' && row.shotsJson !== null)
            .map((row) => JSON.parse(row.shotsJson as string) as DeskShotRecord[])[0] ?? [];
    const only = options.only === undefined ? undefined : new Set(options.only);
    const targets = options.shots.filter((shot) => only === undefined || only.has(shot.no));

    const rendered = await pool(targets, Math.min(options.concurrency ?? 3, 3), async (shot) => {
        const filename = shotFilename(shot.no);
        try {
            const bytes = await options.runner.image({
                prompt: composeShotPrompt(options.characters, shot.prompt === '' ? shot.visual : shot.prompt),
                filename,
            });
            await options.saveImage?.(options.itemId, { filename, bytes });
            return { ...shot, status: 'done', src: filename, error: null } as DeskShotRecord;
        } catch (error) {
            return {
                ...shot,
                status: 'failed',
                src: null,
                error: error instanceof Error ? error.message : String(error),
            } as DeskShotRecord;
        }
    });

    // Merge: a selective pass keeps the shots it did not touch, in plan order.
    const byNumber = new Map<number, DeskShotRecord>();
    for (const row of previous) byNumber.set(row.no, row);
    for (const row of rendered) byNumber.set(row.no, row);
    const shots: DeskShotRecord[] = [...byNumber.values()].sort((left, right) => left.no - right.no);
    await store.saveStoryboard(production.id, { characters: options.characters, shots });
    await store.completeProduction(
        production.id,
        JSON.stringify({ mode: 'script-storyboard', shots: shots.length, rendered: rendered.map((row) => row.no) }),
    );
    return { shots, rendered: rendered.map((row) => row.no), productionId: production.id };
}

/** Escape Markdown table cell separators and line breaks. */
function escapeCell(value: string): string {
    return value.replaceAll('|', '\\|').replace(/\r?\n/g, ' ');
}

/** The `storyboard.md` table an export writes (shot, voice, seconds, rendered frame). */
export function storyboardTable(shots: readonly DeskShotRecord[]): string {
    const lines = [
        '| # | Shot | Visual | Voice | Seconds | Frame |',
        '|---|------|--------|-------|---------|-------|',
        ...shots.map(
            (shot) =>
                `| ${shot.no} | ${escapeCell(shot.shot)} | ${escapeCell(shot.visual)} | ${escapeCell(shot.voice)} | ${shot.seconds} | ${shot.src ?? '—'} |`,
        ),
    ];
    return lines.join('\n');
}

/** The figure file names a storyboard export must ship. */
export function storyboardFilenames(shots: readonly DeskShotRecord[]): string[] {
    return shots.map((shot) => shot.src).filter((src): src is string => typeof src === 'string' && src !== '');
}

/** Resolve the shots a re-render or export should read from the item's latest storyboard production. */
export async function latestShots(store: DeskStore, itemId: string): Promise<DeskShotRecord[]> {
    const productions = await store.listProductions(itemId);
    for (const row of productions) {
        if (row.kind !== 'storyboard' || row.shotsJson === null) continue;
        try {
            return JSON.parse(row.shotsJson) as DeskShotRecord[];
        } catch {}
    }
    return [];
}

/** The characters sheet of the item's latest storyboard production ('' when none). */
export async function latestCharacters(store: DeskStore, itemId: string): Promise<string> {
    const productions = await store.listProductions(itemId);
    for (const row of productions) {
        if (row.kind === 'storyboard' && row.characters !== null && row.characters.trim() !== '') return row.characters;
    }
    return '';
}

/** Where a storyboard's frames live (the desk item file dir), for the export to read. */
export function storyboardFigureDir(filesDir: string, itemId: string): string {
    return join(filesDir, itemId.replace(/[^A-Za-z0-9_-]/g, '_'));
}

/** A no-op filesystem guard so an unused import never hides a real one (see export.ts). */
export type StoryboardFs = FileSystem;
