import { describe, expect, it } from 'bun:test';
import { BUILTIN_STYLE_PRESETS, styleCatalog } from '../../src/desk/style-presets';

describe('kk-desk built-in style presets', () => {
    it('lets an operator card override a preset by id and stay additive otherwise', () => {
        const catalog = styleCatalog([
            {
                id: 'en-opinion',
                name: 'Opinionated take',
                locale: 'en',
                tone: 'mine',
                directives: ['a'],
                builtin: false,
            },
            { id: 'mine', name: 'Mine', locale: 'en', tone: 't', directives: [], builtin: false },
        ]);
        expect(catalog).toHaveLength(BUILTIN_STYLE_PRESETS.length + 1);
        expect(catalog.find((card) => card.id === 'en-opinion')?.tone).toBe('mine');
        expect(catalog.find((card) => card.id === 'en-opinion')?.builtin).toBe(false);
    });
});
