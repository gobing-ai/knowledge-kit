import { join } from 'node:path';
import type { DeskItemRecord, DeskStore } from '@gobing-ai/kk-store';
import type { FileSystem } from '@gobing-ai/ts-runtime';
import { z } from 'zod';
import { renderStoryboard, storyboardTable } from './storyboard';

/**
 * Plan-first article production for kk-desk (ADR-069 R5 / task 0495 R1).
 *
 * Stage 1 asks the model for ONE structured plan (title, cover text, shared facts, H2 outline,
 * H2-anchored image prompts) and validates it before any prose exists. Stage 2 then drafts the
 * sections and generates the images in parallel against that frozen plan — the outline and the facts
 * are inputs to every section, so a late section cannot invent a different thesis or contradict a
 * fact already stated. Concurrency is capped (3) because the work is I/O-bound on one provider.
 */

/** The structured plan stage 1 must produce; anything else is refused before stage 2 spends money. */
export const DeskPlanSchema = z
    .object({
        /** `article` (default) or the opt-in `script-storyboard` mode (G862 / task 0501). */
        mode: z.enum(['article', 'script-storyboard']).default('article'),
        /** The locked character/setting sheet every storyboard frame shares. */
        characters: z.string().max(4000).optional(),
        /** The storyboard shot list (storyboard mode only). */
        shots: z
            .array(
                z.object({
                    no: z.number().int().positive(),
                    shot: z.string().min(1).max(200),
                    visual: z.string().min(1).max(2000),
                    voice: z.string().max(2000).default(''),
                    seconds: z.number().min(0).max(600).default(0),
                    prompt: z.string().max(2000).optional(),
                }),
            )
            .max(12)
            .optional(),
        title: z.string().min(1).max(200),
        coverText: z.string().max(200),
        facts: z.array(z.string().min(1)).min(3).max(6),
        outline: z.array(z.string().min(1)).min(3).max(5),
        cover: z.string().min(1),
        images: z
            .array(
                z.object({
                    anchor: z.string().min(1),
                    caption: z.string().min(1),
                    prompt: z.string().min(1),
                }),
            )
            .max(5),
    })
    .strict();

/** A validated production plan. */
export type DeskPlan = z.infer<typeof DeskPlanSchema>;

/** What a storyboard production leaves behind (empty for an article production). */
export interface ProduceStoryboard {
    characters: string;
    shots: {
        no: number;
        shot: string;
        visual: string;
        voice: string;
        seconds: number;
        status: string;
        src: string | null;
    }[];
}

/** One generated image: the file name it is saved under plus the bytes the runner produced. */
export interface DeskImage {
    filename: string;
    bytes: Uint8Array;
}

/**
 * One image request. `job` selects the `image-gen` preset branch: the plan's cover renders through
 * `cover`, every inline figure through `illustration` (0511 R2).
 */
export interface DeskImageRequest {
    prompt: string;
    filename: string;
    job?: 'cover' | 'illustration' | 'free';
    /** `image-presets/formats/<name>.yaml`; absent = the job's own preset (0513 R2). */
    format?: string;
    /** `image-presets/styles/<name>.yaml`; absent = the format's default style. */
    style?: string;
}

/** The cover artefact's name inside the item's file dir. */
export const COVER_FILENAME = 'cover-raw.png';

/** The model and image seams — tests inject fakes, so no test ever calls a provider. */
export interface ProduceRunners {
    /** Stage 1: the structured plan for this item, given the composed voice prompt. */
    plan(input: { item: DeskItemRecord; voice: string }): Promise<unknown>;
    /** Stage 2 prose: one H2 section, with the plan's facts and title in context. */
    draft(input: { plan: DeskPlan; section: string; voice: string }): Promise<string>;
    /** Stage 2 art: one image for one prompt. */
    image(input: DeskImageRequest): Promise<Uint8Array>;
}

/** Options for {@link producePlan} and {@link produceDraft}. */
export interface ProduceStageOptions {
    itemId: string;
    voice: string;
    runners: ProduceRunners;
    /** Where generated figures are written (draft stage only). */
    saveImage?: (itemId: string, image: DeskImage) => Promise<void>;
    /** Parallel workers for stage 2. Default 3; capped at 3 by contract. */
    concurrency?: number;
}

/** Options for {@link produceArticle}. */
export interface ProduceOptions {
    /** The item to produce. */
    itemId: string;
    /** The composed two-layer voice prompt (style card + references + active rules). */
    voice: string;
    runners: ProduceRunners;
    /** Where generated figures are written; defaults to the store-adjacent `files/<item>/`. */
    saveImage?: (itemId: string, image: DeskImage) => Promise<void>;
    /** Parallel workers for stage 2. Default 3; capped at 3 by contract. */
    concurrency?: number;
}

/** What a production run leaves behind. */
export interface ProduceResult {
    plan: DeskPlan;
    /** The assembled article as stored on the item (`items.body`). */
    article: string;
    /** The immutable AI baseline (`items.ai_body`), written once per run. */
    aiArticle: string;
    /** `article` (default) or `script-storyboard`. */
    mode: 'article' | 'script-storyboard';
    /** The rendered storyboard, when the plan carried one. */
    storyboard?: ProduceStoryboard;
    images: { anchor: string; caption: string; filename: string }[];
    productionId: string;
}

/** Run `tasks` with at most `limit` in flight, preserving result order. */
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

/** Assemble the final markdown: title, cover text, shared facts, then each section with its figure. */
export function assembleArticle(
    plan: DeskPlan,
    sections: readonly string[],
    images: readonly { anchor: string; caption: string; filename: string }[],
): string {
    const lines: string[] = [`# ${plan.title}`, '', `> ${plan.coverText}`, '', '## 关键事实 / Key facts', ''];
    for (const fact of plan.facts) lines.push(`- ${fact}`);
    plan.outline.forEach((heading, index) => {
        lines.push('', `## ${heading}`, '', (sections[index] ?? '').trim());
        for (const image of images.filter((candidate) => candidate.anchor === heading)) {
            lines.push('', `![${image.caption}](${image.filename})`);
        }
    });
    return `${lines.join('\n').trim()}\n`;
}

/**
 * Stage 1 alone: ask for the plan, validate it, and store it as a completed `plan` production.
 *
 * This is what `--stage plan` runs. Freezing the plan as its own production row is what lets stage 2
 * reuse it later — the operator approves the facts and outline before any prose is paid for.
 *
 * @param store - the desk store.
 * @param options - item, voice prompt and runners.
 * @throws when the item is unknown or the plan fails {@link DeskPlanSchema}.
 */
export async function producePlan(
    store: DeskStore,
    options: ProduceStageOptions,
): Promise<{ plan: DeskPlan; productionId: string }> {
    const item = await store.getItem(options.itemId);
    if (item === null) throw new Error(`kk.desk.produce: unknown item '${options.itemId}'`);
    const plan = validatePlan(await options.runners.plan({ item, voice: options.voice }));
    const production = await store.createProduction(options.itemId, 'plan');
    await store.completeProduction(production.id, JSON.stringify({ plan }));
    return { plan, productionId: production.id };
}

/** The newest completed plan stored for an item, or `undefined` when none was frozen. */
export async function storedPlan(store: DeskStore, itemId: string): Promise<DeskPlan | undefined> {
    const productions = await store.listProductions(itemId);
    for (const production of productions) {
        if (production.kind !== 'plan' || production.status !== 'done' || production.outputJson === null) continue;
        const parsed = DeskPlanSchema.safeParse((JSON.parse(production.outputJson) as { plan?: unknown }).plan);
        if (parsed.success) return parsed.data;
    }
    return undefined;
}

/** Validate a raw plan against the contract, naming the offending field. */
function validatePlan(raw: unknown): DeskPlan {
    const parsed = DeskPlanSchema.safeParse(raw);
    if (parsed.success) return parsed.data;
    const issue = parsed.error.issues[0];
    throw new Error(`kk.desk.plan.invalid: ${issue?.path.join('.') ?? ''} ${issue?.message ?? 'rejected'}`.trim());
}

/**
 * Stage 2 alone: draft every section and generate every figure against a plan — the stored one when
 * `--stage plan` ran first, otherwise a freshly validated one.
 *
 * @param store - the desk store.
 * @param options - item, voice, runners and the figure writer.
 */
export async function produceDraft(store: DeskStore, options: ProduceStageOptions): Promise<ProduceResult> {
    const item = await store.getItem(options.itemId);
    if (item === null) throw new Error(`kk.desk.produce: unknown item '${options.itemId}'`);
    const plan =
        (await storedPlan(store, options.itemId)) ??
        validatePlan(await options.runners.plan({ item, voice: options.voice }));
    return draftAgainstPlan(store, { ...options, plan });
}

/**
 * Produce one article: validate the plan, draft and illustrate in parallel, persist article +
 * immutable AI baseline plus a completed production record.
 *
 * @param store - the desk store.
 * @param options - item, voice prompt, runners and seams.
 * @throws when stage 1 returns a plan that fails {@link DeskPlanSchema}, or the item is unknown.
 */
export async function produceArticle(store: DeskStore, options: ProduceOptions): Promise<ProduceResult> {
    const item = await store.getItem(options.itemId);
    if (item === null) throw new Error(`kk.desk.produce: unknown item '${options.itemId}'`);
    const plan = validatePlan(await options.runners.plan({ item, voice: options.voice }));
    return draftAgainstPlan(store, { ...options, plan });
}

/** Stage 2 over an already-validated plan (shared by {@link produceArticle} and {@link produceDraft}). */
async function draftAgainstPlan(
    store: DeskStore,
    options: ProduceStageOptions & { plan: DeskPlan },
): Promise<ProduceResult> {
    const item = await store.getItem(options.itemId);
    if (item === null) throw new Error(`kk.desk.produce: unknown item '${options.itemId}'`);
    const plan = options.plan;

    if (plan.mode === 'script-storyboard') {
        return renderStoryboardPlan(store, { ...options, plan });
    }

    const production = await store.createProduction(options.itemId, 'draft');
    const limit = Math.min(options.concurrency ?? 3, 3);
    const saveImage = options.saveImage;

    const imageSpecs = plan.images.map((image, index) => ({
        ...image,
        filename: `figure-${index + 1}.png`,
        job: 'illustration' as const,
    }));
    const coverRequest =
        plan.cover.trim() === ''
            ? Promise.resolve(null)
            : options.runners.image({ prompt: plan.cover, filename: COVER_FILENAME, job: 'cover' });
    const [sections, generated, coverBytes] = await Promise.all([
        pool(plan.outline, limit, (section) => options.runners.draft({ plan, section, voice: options.voice })),
        pool(imageSpecs, limit, async (image) => ({
            ...image,
            bytes: await options.runners.image({ prompt: image.prompt, filename: image.filename, job: image.job }),
        })),
        coverRequest,
    ]);
    if (saveImage !== undefined) {
        for (const image of generated) {
            await saveImage(options.itemId, { filename: image.filename, bytes: image.bytes });
        }
        if (coverBytes !== null) await saveImage(options.itemId, { filename: COVER_FILENAME, bytes: coverBytes });
    }
    const images = generated.map(({ anchor, caption, filename, prompt }) => ({ anchor, caption, filename, prompt }));

    const article = assembleArticle(plan, sections, images);
    // The cover prompt, the display overlay and the rendered file are three fields, never one: a
    // revision that changes the overlay must not silently rewrite the art direction (0511 R2).
    const coverJson = JSON.stringify({
        cover: plan.cover,
        coverText: plan.coverText,
        coverFilename: coverBytes === null ? null : COVER_FILENAME,
        images,
    });
    await store.updateItem(
        options.itemId,
        { title: plan.title, body: article, coverJson, savedHashesJson: null },
        { recordUndo: false },
    );
    // The AI baseline is written once per run and never rewritten by a human edit: it is the
    // denominator the edit-ratio learner (learn.ts) measures against.
    await store.updateItem(options.itemId, { aiBody: article }, { recordUndo: false });
    await store.completeProduction(
        production.id,
        JSON.stringify({ plan, images: images.map((image) => image.filename) }),
    );

    return { plan, article, aiArticle: article, images, productionId: production.id, mode: 'article' };
}

/**
 * The storyboard branch of stage 2: render the plan's shots in parallel against the locked
 * characters sheet, then store the article as the shot table (the Studio renders it) plus the
 * immutable baseline.
 *
 * @param store - the desk store.
 * @param options - the validated plan and the render seams.
 */
async function renderStoryboardPlan(
    store: DeskStore,
    options: ProduceStageOptions & { plan: DeskPlan },
): Promise<ProduceResult> {
    const plan = options.plan;
    const characters = plan.characters ?? '';
    if (characters.trim() === '') throw new Error('kk.desk.plan.invalid: a storyboard plan needs `characters`');
    const shots = (plan.shots ?? []).map((shot) => ({
        no: shot.no,
        shot: shot.shot,
        visual: shot.visual,
        voice: shot.voice,
        seconds: shot.seconds,
        prompt: shot.prompt ?? shot.visual,
    }));
    if (shots.length === 0) throw new Error('kk.desk.plan.invalid: a storyboard plan needs at least one shot');

    const rendered = await renderStoryboard(store, {
        itemId: options.itemId,
        characters,
        shots,
        runner: { image: (input) => options.runners.image(input) },
        ...(options.saveImage === undefined ? {} : { saveImage: options.saveImage }),
        ...(options.concurrency === undefined ? {} : { concurrency: options.concurrency }),
    });

    const article = [`# ${plan.title}`, '', `> ${plan.coverText}`, '', storyboardTable(rendered.shots)].join('\n');
    await store.updateItem(
        options.itemId,
        { title: plan.title, body: article, savedHashesJson: null },
        { recordUndo: false },
    );
    await store.updateItem(options.itemId, { aiBody: article }, { recordUndo: false });
    return {
        plan,
        article,
        aiArticle: article,
        images: rendered.shots
            .filter((shot) => shot.src !== null)
            .map((shot) => ({ anchor: shot.shot, caption: shot.shot, filename: shot.src as string })),
        productionId: rendered.productionId,
        mode: 'script-storyboard',
        storyboard: {
            characters,
            shots: rendered.shots.map((shot) => ({
                no: shot.no,
                shot: shot.shot,
                visual: shot.visual,
                voice: shot.voice,
                seconds: shot.seconds,
                status: shot.status,
                src: shot.src,
            })),
        },
    };
}

/** Default figure writer: `<filesDir>/<itemId>/<filename>` through Bun's binary file handle. */
export function deskImageWriter(filesDir: string, fs: FileSystem): (itemId: string, image: DeskImage) => Promise<void> {
    return async (itemId, image) => {
        const dir = join(filesDir, itemId.replace(/[^A-Za-z0-9_-]/g, '_'));
        await fs.ensureDir(dir);
        await Bun.file(join(dir, image.filename)).write(image.bytes);
    };
}

/** The `image` production job (mirrors `DeskImageJobSchema`). */
export interface DeskImageJob {
    kind: 'cover' | 'illustration' | 'cards' | 'free';
    prompt?: string;
    format?: string;
    style?: string;
    count?: number;
}

/** Options for {@link produceImageItem}. */
export interface ProduceImageOptions {
    itemId: string;
    runners: ProduceRunners;
    /** The job from the request or the item template; defaults to a `cover` of the item title. */
    imageJob?: DeskImageJob;
    saveImage?: (itemId: string, image: DeskImage) => Promise<void>;
}

/**
 * Produce an `outputType: 'image'` item: render its asset(s) through the image seam and record them.
 *
 * The image branch is a different production shape, not a different transport: it renders N images,
 * stores them beside the article figures, writes them into `coverJson` (`coverFilename` + `images[]`)
 * and records one completed `image` production row so the Studio can show what ran (0513 R2).
 */
export async function produceImageItem(store: DeskStore, options: ProduceImageOptions): Promise<ProduceResult> {
    const item = await store.getItem(options.itemId);
    if (item === null) throw new Error(`kk.desk.produce: unknown item '${options.itemId}'`);
    const job: DeskImageJob = options.imageJob ?? { kind: 'cover' };
    const prompt =
        job.prompt?.trim() ||
        item.title.trim() ||
        item.body
            .split('\n')
            .find((line) => line.trim() !== '' && !line.trim().startsWith('#'))
            ?.trim() ||
        '';
    if (prompt === '') throw new Error('kk.desk.produce: an image item needs a title or a prompt');

    const count = job.kind === 'cards' ? Math.min(Math.max(job.count ?? 1, 1), 4) : 1;
    const production = await store.createProduction(options.itemId, 'image', 'image');
    const images: { anchor: string; caption: string; filename: string; prompt: string }[] = [];
    for (let index = 0; index < count; index += 1) {
        const filename =
            job.kind === 'cover'
                ? COVER_FILENAME
                : job.kind === 'cards'
                  ? `card-${index + 1}.png`
                  : `figure-${index + 1}.png`;
        const bytes = await options.runners.image({
            prompt,
            filename,
            // `cards` is N illustration renders; image-gen has no `cards` branch of its own.
            job: job.kind === 'cards' ? 'illustration' : job.kind,
            ...(job.format === undefined ? {} : { format: job.format }),
            ...(job.style === undefined ? {} : { style: job.style }),
        });
        await options.saveImage?.(options.itemId, { filename, bytes });
        images.push({ anchor: `image-${index + 1}`, caption: item.title, filename, prompt });
    }

    const coverFilename = job.kind === 'cover' ? COVER_FILENAME : (images[0]?.filename ?? null);
    const coverJson = JSON.stringify({
        cover: prompt,
        coverText: item.title,
        coverFilename,
        images,
        ...(job.format === undefined ? {} : { format: job.format }),
        ...(job.style === undefined ? {} : { style: job.style }),
    });
    await store.updateItem(options.itemId, { coverJson }, { recordUndo: false });
    await store.completeProduction(
        production.id,
        JSON.stringify({ job, images: images.map((image) => image.filename) }),
    );

    return {
        plan: {
            mode: 'article',
            title: item.title,
            coverText: item.title,
            facts: [],
            outline: [],
            cover: prompt,
            images: [],
        },
        article: item.body,
        aiArticle: item.body,
        images,
        productionId: production.id,
        mode: 'article',
    };
}
