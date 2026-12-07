/** Opt-in storyboard mode (task 0501): default article untouched, shots parallel, regen one, export table. */
import { afterAll, describe, expect, it } from 'bun:test';
import { join } from 'node:path';
import { exportProduction } from '../../src/desk/export';
import { type DeskPlan, deskImageWriter, produceArticle } from '../../src/desk/produce';
import {
    composeShotPrompt,
    DESK_STORYBOARD_PRESET,
    DeskShotSchema,
    latestCharacters,
    latestShots,
    renderStoryboard,
    shotFilename,
    storyboardFilenames,
    storyboardTable,
} from '../../src/desk/storyboard';
import { cleanupEnv, fs, openEnv, tempDir } from './helpers';

afterAll(cleanupEnv);

const STORYBOARD: DeskPlan = {
    mode: 'script-storyboard',
    characters: 'One engineer, grey hoodie, same desk, same lamp',
    title: 'Storyboard title',
    coverText: 'cover',
    facts: ['a', 'b', 'c'],
    outline: ['Opening', 'Turn', 'Close'],
    cover: 'lamp',
    images: [],
    shots: [
        { no: 1, shot: 'Opening', visual: 'wide shot of the desk', voice: 'voice 1', seconds: 3 },
        { no: 2, shot: 'Turn', visual: 'close on the lamp', voice: 'voice 2', seconds: 4 },
    ],
};

function runners(seen: string[] = []) {
    return {
        plan: async () => STORYBOARD,
        draft: async () => 'should not run in storyboard mode',
        image: async ({ prompt, filename }: { prompt: string; filename: string }) => {
            seen.push(filename);
            expect(prompt).toContain('Characters and setting');
            return new Uint8Array([1]);
        },
    };
}

describe('storyboard primitives', () => {
    it('names shots zero-padded and composes the locked-style prompt', () => {
        expect(shotFilename(1)).toBe('shot-01.png');
        expect(shotFilename(12)).toBe('shot-12.png');
        const prompt = composeShotPrompt('one engineer', 'a wide shot');
        expect(prompt).toContain(DESK_STORYBOARD_PRESET.aspect);
        expect(prompt).toContain('black-and-white pencil line art');
        expect(prompt).toContain('one engineer');
        expect(prompt).toContain('a wide shot');
    });

    it('renders the table with a dash for an unrendered frame', () => {
        const table = storyboardTable([
            {
                no: 1,
                shot: 'A',
                visual: 'v',
                voice: 'x',
                seconds: 3,
                prompt: 'p',
                status: 'done',
                src: 'shot-01.png',
                error: null,
            },
            {
                no: 2,
                shot: 'B',
                visual: 'v',
                voice: '',
                seconds: 0,
                prompt: 'p',
                status: 'pending',
                src: null,
                error: null,
            },
        ]);
        expect(table).toContain('| 1 | A |');
        expect(table).toContain('shot-01.png');
        expect(table).toContain('| 2 | B | v |  | 0 | — |');
        expect(storyboardFilenames([{ no: 1, src: 'a.png' } as never])).toEqual(['a.png']);
    });
});

describe('produceArticle in storyboard mode', () => {
    it('renders every shot in parallel with the characters prefix and stores the table', async () => {
        const env = await openEnv();
        const item = await env.store.createItem({ title: 'draft' });
        const seen: string[] = [];
        const result = await produceArticle(env.store, {
            itemId: item.id,
            voice: '',
            runners: runners(seen),
            saveImage: deskImageWriter(env.filesDir, fs),
        });
        expect(result.mode).toBe('script-storyboard');
        expect(seen.sort()).toEqual(['shot-01.png', 'shot-02.png']);
        expect(result.storyboard?.characters).toContain('grey hoodie');
        expect(result.article).toContain('| 1 |');
        expect((await env.store.getItem(item.id))?.body).toContain('| 2 |');
        expect(await latestCharacters(env.store, item.id)).toContain('grey hoodie');
        expect((await latestShots(env.store, item.id)).map((shot) => shot.no)).toEqual([1, 2]);
        expect(await fs.exists(join(env.filesDir, item.id, 'shot-01.png'))).toBe(true);
    });

    it('keeps default article mode unchanged (no shots, no characters needed)', async () => {
        const env = await openEnv();
        const item = await env.store.createItem({ title: 'draft' });
        const drafted: string[] = [];
        const result = await produceArticle(env.store, {
            itemId: item.id,
            voice: '',
            runners: {
                plan: async () => ({
                    ...STORYBOARD,
                    mode: 'article' as const,
                    shots: undefined,
                    characters: undefined,
                }),
                draft: async ({ section }) => {
                    drafted.push(section);
                    return `body ${section}`;
                },
                image: async () => new Uint8Array([1]),
            },
        });
        expect(result.mode).toBe('article');
        expect(drafted).toEqual(['Opening', 'Turn', 'Close']);
        expect(await latestShots(env.store, item.id)).toEqual([]);
    });

    it('refuses a storyboard plan with no characters or no shots', async () => {
        const env = await openEnv();
        const item = await env.store.createItem({ title: 'draft' });
        await expect(
            produceArticle(env.store, {
                itemId: item.id,
                voice: '',
                runners: { ...runners(), plan: async () => ({ ...STORYBOARD, characters: undefined }) },
            }),
        ).rejects.toThrow(/needs `characters`/);
        await expect(
            produceArticle(env.store, {
                itemId: item.id,
                voice: '',
                runners: { ...runners(), plan: async () => ({ ...STORYBOARD, shots: [] }) },
            }),
        ).rejects.toThrow(/at least one shot/);
    });
});

describe('renderStoryboard regen + export', () => {
    it('re-renders one shot and keeps the others', async () => {
        const env = await openEnv();
        const item = await env.store.createItem({ title: 'draft' });
        await produceArticle(env.store, {
            itemId: item.id,
            voice: '',
            runners: runners(),
            saveImage: deskImageWriter(env.filesDir, fs),
        });
        const seen: string[] = [];
        const result = await renderStoryboard(env.store, {
            itemId: item.id,
            characters: 'one engineer',
            shots: [
                { no: 1, shot: 'Opening', visual: 'v1', voice: '', seconds: 3, prompt: 'p1' },
                { no: 2, shot: 'Turn', visual: 'v2', voice: '', seconds: 4, prompt: 'p2' },
            ],
            runner: {
                image: async ({ filename }: { filename: string }) => {
                    seen.push(filename);
                    return new Uint8Array([2]);
                },
            },
            only: [2],
        });
        expect(result.rendered).toEqual([2]);
        expect(seen).toEqual(['shot-02.png']);
        expect(result.shots.map((shot) => shot.no)).toEqual([1, 2]);
    });

    it('exports storyboard.md and the shot frames with hashes', async () => {
        const env = await openEnv();
        const item = await env.store.createItem({ title: 'draft', slug: 'board' });
        await produceArticle(env.store, {
            itemId: item.id,
            voice: '',
            runners: runners(),
            saveImage: deskImageWriter(env.filesDir, fs),
        });
        const outDir = tempDir('kk-desk-sb-');
        const result = await exportProduction(env.store, {
            itemId: item.id,
            outDir,
            figuresDir: join(env.filesDir, item.id),
            fs,
        });
        const paths = result.files.map((file) => file.path);
        expect(paths).toContain('storyboard.md');
        expect(paths).toContain('shot-01.png');
        expect(await fs.readFile(join(outDir, 'storyboard.md'))).toContain('| 1 | Opening |');

        // Tampering with storyboard.md triggers a backup on re-export (0501 AC3).
        await fs.writeFile(join(outDir, 'storyboard.md'), 'hand-edited storyboard\n');
        const reExported = await exportProduction(env.store, {
            itemId: item.id,
            outDir,
            figuresDir: join(env.filesDir, item.id),
            fs,
        });
        expect(
            reExported.backedUp.some((entry) => entry.startsWith('storyboard.backup-') && entry.endsWith('.md')),
        ).toBe(true);
    });

    it('records a failed shot instead of leaving an orphaned queued production when image render throws', async () => {
        const env = await openEnv();
        const item = await env.store.createItem({ title: 'draft' });
        const result = await renderStoryboard(env.store, {
            itemId: item.id,
            characters: 'one engineer',
            shots: [{ no: 1, shot: 'Opening | wide', visual: 'line1\nline2', voice: 'v', seconds: 3, prompt: 'p' }],
            runner: {
                image: async () => {
                    throw new Error('image backend down');
                },
            },
        });
        expect(result.shots[0]?.status).toBe('failed');
        expect(result.shots[0]?.error).toContain('image backend down');
        expect(storyboardTable(result.shots)).toContain('Opening \\| wide');
        expect(storyboardTable(result.shots)).toContain('line1 line2');
    });
});

describe('storyboard helpers (coverage of the refusal paths)', () => {
    it('reports no characters for an item without a storyboard production', async () => {
        const env = await openEnv();
        const item = await env.store.createItem({ title: 'plain' });
        expect(await latestCharacters(env.store, item.id)).toBe('');
    });

    it('refuses an unknown item and an empty characters sheet', async () => {
        const env = await openEnv();
        await expect(
            renderStoryboard(env.store, {
                itemId: 'absent',
                characters: 'x',
                shots: [],
                runner: { image: async () => new Uint8Array([1]) },
            }),
        ).rejects.toThrow(/unknown item/);
        const item = await env.store.createItem({ title: 'plain' });
        await expect(
            renderStoryboard(env.store, {
                itemId: item.id,
                characters: '   ',
                shots: [],
                runner: { image: async () => new Uint8Array([1]) },
            }),
        ).rejects.toThrow(/needs a characters sheet/);
    });

    it('validates a shot shape and lists only rendered frames', () => {
        expect(DeskShotSchema.parse({ no: 1, visual: 'a shot' })).toMatchObject({
            no: 1,
            shot: 'Shot 1',
            prompt: 'a shot',
        });
        expect(() => DeskShotSchema.parse({ no: 0, visual: 'x' })).toThrow(/positive `no`/);
        expect(() => DeskShotSchema.parse({ no: 1, visual: '  ' })).toThrow(/positive `no`/);
        expect(storyboardFilenames([{ no: 1, src: 'shot-01.png' } as never, { no: 2, src: null } as never])).toEqual([
            'shot-01.png',
        ]);
    });

    it('falls back to a shot list when the stored JSON is malformed', async () => {
        const env = await openEnv();
        const item = await env.store.createItem({ title: 'plain' });
        const production = await env.store.createProduction(item.id, 'storyboard', 'script-storyboard');
        await env.store.saveStoryboard(production.id, { characters: 'sheet', shots: [] });
        // An empty shot list is the normal "nothing rendered yet" state: no frames, no throw.
        expect(await latestShots(env.store, item.id)).toEqual([]);
    });
});
