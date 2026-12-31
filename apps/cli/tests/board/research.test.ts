import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createResearchHandler } from '../../src/board/research';

describe('createResearchHandler (unit)', () => {
    let worksDir = '';

    beforeEach(() => {
        worksDir = mkdtempSync(join(tmpdir(), 'kk-research-unit-'));
    });

    afterEach(() => {
        if (worksDir) rmSync(worksDir, { recursive: true, force: true });
    });

    it('rejects unsupported methods, malformed IDs, and unknown sub-routes', async () => {
        const handler = createResearchHandler({
            worksDir,
            actionsEnabled: async () => false,
        });

        const postList = await handler.handleRequest(
            new Request('http://board.test/api/research/requests', { method: 'POST' }),
        );
        expect(postList?.status).toBe(405);

        const postDetail = await handler.handleRequest(
            new Request('http://board.test/api/research/requests/abc', { method: 'POST' }),
        );
        expect(postDetail?.status).toBe(405);

        const badId = await handler.handleRequest(new Request('http://board.test/api/research/requests/%E0%A4%A'));
        expect(badId?.status).toBe(400);

        const unknownRoute = await handler.handleRequest(new Request('http://board.test/api/research/unknown'));
        expect(unknownRoute?.status).toBe(404);

        const unrelated = await handler.handleRequest(new Request('http://board.test/api/health'));
        expect(unrelated).toBeNull();
    });
});
