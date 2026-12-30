import { describe, expect, it } from 'bun:test';
import { IMAGE_PROVIDER_NAMES, PINNED_IMAGE_MODELS } from '../src/index';

describe('image provider names (B9 / 0585)', () => {
    it('exports the 14 unique image provider names in the registry order', () => {
        expect(IMAGE_PROVIDER_NAMES).toEqual([
            'agnes',
            'azure',
            'codex-cli',
            'dashscope',
            'google',
            'h3-local',
            'huggingface',
            'jimeng',
            'minimax',
            'openai',
            'openrouter',
            'replicate',
            'seedream',
            'zai',
        ]);
        expect(new Set(IMAGE_PROVIDER_NAMES).size).toBe(IMAGE_PROVIDER_NAMES.length);
    });

    it('pins h3-local to model h3 and pins only known providers', () => {
        expect(PINNED_IMAGE_MODELS['h3-local']).toBe('h3');
        for (const name of Object.keys(PINNED_IMAGE_MODELS)) {
            expect(IMAGE_PROVIDER_NAMES).toContain(name as never);
        }
    });
});
