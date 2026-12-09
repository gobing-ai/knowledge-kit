import { afterAll, describe, expect, it } from 'bun:test';
import {
    assembleArticle,
    type DeskPlan,
    DeskPlanSchema,
    deskImageWriter,
    produceArticle,
    produceDraft,
    producePlan,
    storedPlan,
} from '../../src/desk/produce';
import { cleanupEnv, fs, openEnv } from './helpers';

afterAll(cleanupEnv);

const PLAN: DeskPlan = {
    mode: 'article',
    title: 'The desk owns the write lock',
    coverText: 'One backend seam for every authoring step',
    facts: ['SQL lives in the store package', 'WAL keeps readers unblocked', 'Undo is field-level'],
    outline: ['Why one seam', 'How undo works', 'What the operator sees'],
    cover: 'a clean desk with one lamp',
    images: [{ anchor: 'Why one seam', caption: 'One seam', prompt: 'a single cable into a wall' }],
};

function runners(overrides: Partial<Parameters<typeof produceArticle>[1]['runners']> = {}) {
    return {
        plan: async () => PLAN,
        draft: async ({ section }: { section: string }) => `body of ${section}`,
        image: async () => new Uint8Array([1, 2, 3]),
        ...overrides,
    };
}

describe('DeskPlanSchema', () => {
    it('accepts a plan inside the contract and rejects one outside it', () => {
        expect(DeskPlanSchema.safeParse(PLAN).success).toBe(true);
        expect(DeskPlanSchema.safeParse({ ...PLAN, facts: ['only one'] }).success).toBe(false);
        expect(DeskPlanSchema.safeParse({ ...PLAN, outline: [] }).success).toBe(false);
        expect(DeskPlanSchema.safeParse({ ...PLAN, path: '/etc/passwd' }).success).toBe(false);
    });
});

describe('assembleArticle', () => {
    it('puts the facts once, then each section with its anchored figure', () => {
        const article = assembleArticle(
            PLAN,
            ['sec one', 'sec two', 'sec three'],
            [{ anchor: 'Why one seam', caption: 'One seam', filename: 'figure-1.png' }],
        );
        expect(article).toContain('# The desk owns the write lock');
        expect(article).toContain('> One backend seam for every authoring step');
        expect(article).toContain('- SQL lives in the store package');
        expect(article).toContain('## Why one seam\n\nsec one');
        expect(article).toContain('![One seam](figure-1.png)');
        expect(article.indexOf('## How undo works')).toBeGreaterThan(article.indexOf('## Why one seam'));
    });
});

describe('produceArticle', () => {
    it('freezes the plan, drafts every section, and stores article plus immutable AI baseline', async () => {
        const env = await openEnv();
        const item = await env.store.createItem({ title: 'draft' });
        const seen: string[] = [];
        const result = await produceArticle(env.store, {
            itemId: item.id,
            voice: 'style: terse',
            runners: runners({
                draft: async ({ section }) => {
                    seen.push(section);
                    return `body of ${section}`;
                },
            }),
        });

        expect(seen.sort()).toEqual([...PLAN.outline].sort());
        expect(result.article).toContain('## What the operator sees');
        const stored = await env.store.getItem(item.id);
        expect(stored?.title).toBe(PLAN.title);
        expect(stored?.body).toBe(result.article);
        expect(stored?.aiBody).toBe(result.aiArticle);
        expect(JSON.parse(stored?.coverJson ?? '{}')).toMatchObject({ cover: PLAN.cover });

        const productions = await env.store.listProductions(item.id);
        expect(productions[0]?.status).toBe('done');
        expect(result.productionId).toBe(productions[0]?.id ?? '');
    });

    it('refuses an invalid plan before spending stage 2', async () => {
        const env = await openEnv();
        const item = await env.store.createItem({ title: 'draft' });
        let drafted = 0;
        await expect(
            produceArticle(env.store, {
                itemId: item.id,
                voice: '',
                runners: runners({
                    plan: async () => ({ title: 'only a title' }),
                    draft: async () => {
                        drafted += 1;
                        return 'x';
                    },
                }),
            }),
        ).rejects.toThrow(/kk\.desk\.plan\.invalid/);
        expect(drafted).toBe(0);
    });

    it('refuses an unknown item and honours the concurrency cap', async () => {
        const env = await openEnv();
        await expect(produceArticle(env.store, { itemId: 'absent', voice: '', runners: runners() })).rejects.toThrow(
            /unknown item/,
        );

        const item = await env.store.createItem({ title: 'draft' });
        let inFlight = 0;
        let peak = 0;
        await produceArticle(env.store, {
            itemId: item.id,
            voice: '',
            concurrency: 9,
            runners: runners({
                draft: async ({ section }) => {
                    inFlight += 1;
                    peak = Math.max(peak, inFlight);
                    await new Promise((resolve) => setTimeout(resolve, 1));
                    inFlight -= 1;
                    return `body of ${section}`;
                },
            }),
        });
        expect(peak).toBeLessThanOrEqual(3);
    });

    it('writes figures through the injected writer', async () => {
        const env = await openEnv();
        const item = await env.store.createItem({ title: 'draft' });
        const written: string[] = [];
        await produceArticle(env.store, {
            itemId: item.id,
            voice: '',
            runners: runners(),
            saveImage: async (_itemId, image) => {
                written.push(image.filename);
            },
        });
        // The plan's cover renders too, through the `cover` job, before the writer returns (0511 R2).
        expect(written).toEqual(['figure-1.png', 'cover-raw.png']);
    });

    it('the default writer puts the bytes under files/<item>/', async () => {
        const env = await openEnv();
        const item = await env.store.createItem({ title: 'draft' });
        await produceArticle(env.store, {
            itemId: item.id,
            voice: '',
            runners: runners(),
            saveImage: deskImageWriter(env.filesDir, fs),
        });
        expect(await fs.exists(`${env.filesDir}/${item.id}/figure-1.png`)).toBe(true);
        expect(await fs.exists(`${env.filesDir}/${item.id}/cover-raw.png`)).toBe(true);
    });
});

describe('two-stage production (plan, then draft)', () => {
    it('stage 1 stores the plan and drafts nothing', async () => {
        const env = await openEnv();
        const item = await env.store.createItem({ title: 'draft' });
        let drafted = 0;
        const planned = await producePlan(env.store, {
            itemId: item.id,
            voice: '',
            runners: runners({
                draft: async () => {
                    drafted += 1;
                    return 'x';
                },
            }),
        });
        expect(planned.plan.title).toBe(PLAN.title);
        expect(drafted).toBe(0);
        expect((await env.store.getItem(item.id))?.body).toBe('');
        expect((await storedPlan(env.store, item.id))?.title).toBe(PLAN.title);
        const production = (await env.store.listProductions(item.id)).find((row) => row.kind === 'plan');
        expect(production?.status).toBe('done');
    });

    it('stage 2 drafts against the stored plan instead of asking for a new one', async () => {
        const env = await openEnv();
        const item = await env.store.createItem({ title: 'draft' });
        await producePlan(env.store, { itemId: item.id, voice: '', runners: runners() });
        let plans = 0;
        const drafted = await produceDraft(env.store, {
            itemId: item.id,
            voice: '',
            runners: runners({
                plan: async () => {
                    plans += 1;
                    return PLAN;
                },
            }),
        });
        expect(plans).toBe(0);
        expect(drafted.article).toContain('## Why one seam');
    });

    it('stage 2 falls back to a fresh plan when none was frozen', async () => {
        const env = await openEnv();
        const item = await env.store.createItem({ title: 'draft' });
        const drafted = await produceDraft(env.store, { itemId: item.id, voice: '', runners: runners() });
        expect(drafted.article).toContain('## How undo works');
        expect(await storedPlan(env.store, item.id)).toBeUndefined();
    });
});
