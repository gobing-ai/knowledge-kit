import { describe, expect, it } from 'bun:test';
import { VIDEO_RENDER_PROVIDERS, type VideoRenderProviderName } from '../src/index';
import { VideoRenderProviderSchema } from '../src/schemas';

describe('video provider names (B9 / 0586)', () => {
    it('defines the five provider names once in schema order and builds the schema from them', () => {
        expect(VIDEO_RENDER_PROVIDERS).toEqual([
            'local-ken-burns',
            'wan21-i2v',
            'comfyui-minimax-h3',
            'musetalk',
            'echomimic-v2',
        ]);
        expect(VideoRenderProviderSchema.options).toEqual([...VIDEO_RENDER_PROVIDERS]);
        const names: readonly VideoRenderProviderName[] = VIDEO_RENDER_PROVIDERS;
        expect(names.length).toBe(5);
        expect(VideoRenderProviderSchema.safeParse('unknown-provider').success).toBe(false);
    });
});
