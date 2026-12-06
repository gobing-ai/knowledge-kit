import { describe, expect, it } from 'bun:test';
import { revertField } from '../../src/index';

describe('revertField (3-way merge rule)', () => {
    it('restores the earlier value when the field still holds what the edit wrote', () => {
        expect(revertField('before', 'after', 'after')).toEqual({
            reverted: true,
            value: 'before',
            reason: 'restored',
        });
    });

    it('keeps a newer write when the field diverged from the edit', () => {
        expect(revertField('before', 'after', 'async-result')).toEqual({
            reverted: false,
            value: 'async-result',
            reason: 'diverged',
        });
    });

    it('compares objects structurally, so a re-serialized value still counts as unchanged', () => {
        expect(revertField(null, { src: 'a.png' }, { src: 'a.png' }).reverted).toBe(true);
        expect(revertField(null, { src: 'a.png' }, { src: 'b.png' }).reverted).toBe(false);
        expect(revertField('x', [1, 2], [1, 2]).reverted).toBe(true);
        expect(revertField('x', [1, 2], [1, 3]).reverted).toBe(false);
        expect(revertField('x', { a: 1 }, { a: 1, b: 2 }).reverted).toBe(false);
    });
});
