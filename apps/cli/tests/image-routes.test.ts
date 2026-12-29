/**
 * B9 / 0575 — `image_routes` parsing and resolution (failure paths first):
 *
 * 1. an absent block is `{}` and every use keeps its route (desk: undefined);
 * 2. a non-object block or route, an unknown route/provider/field, a wrong fallback type and an
 *    unsafe model each fail naming the offending key;
 * 3. a pinned provider's model is forced and its fallback cleared, whatever the config wrote;
 * 4. an existing raw news-block setting overrides the route by key presence (empty string included).
 */
import { describe, expect, it } from 'bun:test';
import {
    IMAGE_ROUTE_MODEL_PATTERN,
    IMAGE_ROUTE_USES,
    ImageRoutesConfigError,
    parseImageRoutes,
    pinnedImageModel,
    resolveImageRoute,
} from '../src/image-routes';

function caught(fn: () => unknown): ImageRoutesConfigError {
    try {
        fn();
    } catch (error) {
        if (error instanceof ImageRoutesConfigError) return error;
        throw error;
    }
    throw new Error('expected an ImageRoutesConfigError');
}

describe('image-routes', () => {
    it('parses an absent block as empty and keeps the four uses', () => {
        expect(IMAGE_ROUTE_USES).toEqual(['cover', 'card', 'figure', 'desk']);
        expect(parseImageRoutes({})).toEqual({});
        expect(resolveImageRoute('desk', {})).toBeUndefined();
        expect(resolveImageRoute('figure', {})).toEqual({ provider: 'minimax', model: 'image-01', fallback: '' });
    });

    it('fails naming the key for every malformed shape', () => {
        expect(caught(() => parseImageRoutes({ image_routes: [] })).key).toBe('image_routes');
        expect(caught(() => parseImageRoutes({ image_routes: { banner: {} } })).key).toBe('image_routes.banner');
        expect(caught(() => parseImageRoutes({ image_routes: { cover: null } })).key).toBe('image_routes.cover');
        expect(caught(() => parseImageRoutes({ image_routes: { cover: {} } })).message).toContain(
            'image_routes.cover.provider',
        );
        expect(caught(() => parseImageRoutes({ image_routes: { desk: { provider: 'h3-local', extra: 1 } } })).key).toBe(
            'image_routes.desk.extra',
        );
        expect(
            caught(() => parseImageRoutes({ image_routes: { card: { provider: 'minimax', fallback: 'true' } } })).key,
        ).toBe('image_routes.card.fallback');
        expect(
            caught(() => parseImageRoutes({ image_routes: { card: { provider: 'minimax', model: '-bad' } } })).key,
        ).toBe('image_routes.card.model');
        expect(IMAGE_ROUTE_MODEL_PATTERN.test('gpt-image-2')).toBe(true);
    });

    it('pins a pinned provider and clears its fallback', () => {
        expect(pinnedImageModel('h3-local')).toBe('h3');
        expect(pinnedImageModel('minimax')).toBeUndefined();
        const routes = parseImageRoutes({
            image_routes: { figure: { provider: 'h3-local', model: 'other', fallback: ['google'] } },
        });
        expect(routes.figure).toEqual({ provider: 'h3-local', model: 'h3', fallback: '' });
    });

    it('lets a present raw news-block key override the route field', () => {
        const config = {
            workflows: { 'kk-news-generate': { cover_provider: 'google', cover_fallback: '' } },
            image_routes: {
                cover: { provider: 'openai', model: 'gpt-image-2', fallback: true },
                card: { provider: 'openai', model: 'gpt-image-2', fallback: ['google'] },
                figure: { provider: 'google', model: 'gemini-pro-image' },
            },
        };
        expect(resolveImageRoute('cover', config)).toEqual({ provider: 'google', model: 'image-01', fallback: '' });
        expect(resolveImageRoute('card', config)).toEqual({
            provider: 'openai',
            model: 'gpt-image-2',
            fallback: 'google',
        });
        expect(resolveImageRoute('figure', config)).toEqual({
            provider: 'google',
            model: 'gemini-pro-image',
            fallback: '',
        });
    });
});
