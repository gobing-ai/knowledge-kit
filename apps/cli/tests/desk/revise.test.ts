import { afterAll, describe, expect, it } from 'bun:test';
import { applyPatch, applyRevision } from '../../src/desk/revise';
import { cleanupEnv, openEnv } from './helpers';

afterAll(cleanupEnv);

const BODY = '# Title\n\n## A\n\nThe draft sentence lives here.\n\n## B\n\nAnother sentence.\n';

async function itemWithBody() {
    const env = await openEnv();
    const item = await env.store.createItem({ title: 't', body: BODY });
    await env.store.updateItem(
        item.id,
        {
            coverJson: JSON.stringify({
                cover: 'a lamp',
                images: [{ anchor: 'A', caption: 'cap', filename: 'figure-1.png', prompt: 'old prompt' }],
            }),
        },
        { recordUndo: false },
    );
    return { env, item };
}

describe('applyPatch', () => {
    it('replaces an exact unique substring', () => {
        expect(applyPatch('a b c', { find: 'b', replace: 'B' })).toEqual({ ok: true, body: 'a B c' });
    });

    it('refuses text that is absent or ambiguous', () => {
        expect(applyPatch('a b c', { find: 'z', replace: 'Z' }).ok).toBe(false);
        const ambiguous = applyPatch('x x', { find: 'x', replace: 'y' });
        expect(ambiguous.ok).toBe(false);
        expect(ambiguous.ok === false ? ambiguous.reason : '').toContain('ambiguous');
    });
});

describe('applyRevision', () => {
    it('applies ordered patches, records one undo entry, and logs the turn', async () => {
        const { env, item } = await itemWithBody();
        const result = await applyRevision(env.store, {
            itemId: item.id,
            message: 'tighten it',
            quote: 'The draft sentence lives here.',
            runners: {
                revise: async () => ({
                    patches: [
                        { find: 'The draft sentence lives here.', replace: 'It lives here.' },
                        { find: 'Another sentence.', replace: 'One more.' },
                    ],
                }),
            },
        });
        expect(result.applied).toBe(true);
        expect(result.patches).toHaveLength(2);
        expect(result.body).toContain('It lives here.');
        expect(result.body).toContain('One more.');
        expect(result.regen).toEqual([]);

        const undo = await env.store.listUndo(item.id);
        expect(undo.filter((entry) => entry.field === 'body')).toHaveLength(1);
        const chat = await env.store.listChat(item.id);
        expect(chat.at(-1)?.body).toContain('applied 2 edit(s)');

        // One undo restores the pre-revision text, even though two patches ran.
        expect((await env.store.revert(item.id, undo[0]?.seq)).reverted).toBe(true);
        expect((await env.store.getItem(item.id))?.body).toBe(BODY);
    });

    it('refuses the whole turn when one patch is ambiguous, leaving the item untouched', async () => {
        const { env, item } = await itemWithBody();
        const result = await applyRevision(env.store, {
            itemId: item.id,
            message: 'change everything',
            runners: {
                revise: async () => ({
                    patches: [
                        { find: 'Another sentence.', replace: 'ok' },
                        { find: '## ', replace: '### ' },
                    ],
                }),
            },
        });
        expect(result.applied).toBe(false);
        expect(result.body).toBe(BODY);
        expect((await env.store.getItem(item.id))?.body).toBe(BODY);
        expect((await env.store.listChat(item.id)).at(-1)?.body).toContain('revision refused');
    });

    it('regenerates only the images whose prompts changed', async () => {
        const { env, item } = await itemWithBody();
        const regenerated: string[] = [];
        const result = await applyRevision(env.store, {
            itemId: item.id,
            message: 'make it dusk',
            runners: {
                revise: async () => ({
                    patches: [{ find: 'Another sentence.', replace: 'Dusk falls.' }],
                    imagePrompts: { A: 'the same lamp at dusk' },
                }),
                image: async ({ filename }) => {
                    regenerated.push(filename);
                    return new Uint8Array([9]);
                },
            },
            saveImage: async (_id, image) => {
                regenerated.push(`saved:${image.filename}`);
            },
        });
        expect(result.regen).toEqual(['A']);
        expect(regenerated).toEqual(['figure-1.png', 'saved:figure-1.png']);
        const cover = JSON.parse((await env.store.getItem(item.id))?.coverJson ?? '{}');
        expect(cover.cover).toBe('a lamp');
    });

    it('updates plan-level fields when the proposal carries them', async () => {
        const { env, item } = await itemWithBody();
        await applyRevision(env.store, {
            itemId: item.id,
            message: 'rename',
            runners: { revise: async () => ({ patches: [], title: 'New title', coverText: 'New cover' }) },
        });
        const stored = await env.store.getItem(item.id);
        expect(stored?.title).toBe('New title');
        // The overlay changes; the art direction and the rendered file stay untouched (0511 R2).
        const coverJson = JSON.parse(stored?.coverJson ?? '{}');
        expect(coverJson.coverText).toBe('New cover');
        expect(coverJson.cover).toBe('a lamp');
        expect(coverJson.coverFilename).toBeNull();
    });

    it('re-renders only the storyboard shots whose prompt changed', async () => {
        const { env, item } = await itemWithBody();
        const calls: number[][] = [];
        const result = await applyRevision(env.store, {
            itemId: item.id,
            message: 'make shot 2 dusk',
            runners: {
                revise: async () => ({
                    patches: [{ find: 'Another sentence.', replace: 'Dusk falls.' }],
                    shotPrompts: [{ no: 2, prompt: 'the desk at dusk' }],
                }),
            },
            renderShots: async ({ changes }) => {
                calls.push(changes.map((change) => change.no));
                return [2];
            },
        });
        expect(result.renderedShots).toEqual([2]);
        expect(calls).toEqual([[2]]);
    });

    it('records a shot-prompt change without rendering when no renderer is wired', async () => {
        const { env, item } = await itemWithBody();
        const result = await applyRevision(env.store, {
            itemId: item.id,
            message: 'retitle',
            runners: {
                revise: async () => ({ patches: [], shotPrompts: [{ no: 1, prompt: 'new prompt' }] }),
            },
        });
        expect(result.renderedShots).toEqual([]);
        expect(result.applied).toBe(false);
    });

    it('refuses an unknown item', async () => {
        const env = await openEnv();
        await expect(
            applyRevision(env.store, {
                itemId: 'absent',
                message: 'x',
                runners: { revise: async () => ({ patches: [] }) },
            }),
        ).rejects.toThrow(/unknown item/);
    });
});
