import { describe, expect, it } from 'bun:test';
import { createResearchClient, isSafeWebUrl, isTerminalResearchStatus } from '../../src/research/client';

describe('research client', () => {
    it('surfaces failed reads and distinguishes a key conflict from a non-JSON gateway error', async () => {
        const client = createResearchClient({
            boardOrigin: 'http://gateway.local',
            fetchImpl: async (url, init) => {
                if (init?.method === 'POST' && String(init.body).includes('duplicate')) {
                    return Response.json(
                        { code: 'research.conflict.mismatch', message: 'Key reused' },
                        { status: 409 },
                    );
                }
                return new Response('Bad gateway', { status: String(url).includes('cursor=next') ? 503 : 502 });
            },
        });
        await expect(client.listRequests({ cursor: 'next' })).rejects.toThrow('history (503)');
        await expect(client.getRequest('missing')).rejects.toThrow('request (502)');
        expect(await client.submitRequest({ requestId: 'duplicate', question: 'changed' })).toMatchObject({
            ok: false,
            status: 409,
            code: 'research.conflict.mismatch',
            message: 'Key reused',
        });
        expect(await client.submitRequest({ requestId: 'fresh', question: 'test' })).toMatchObject({
            ok: false,
            status: 502,
            code: 'research.submit.failed',
        });
        expect(isSafeWebUrl('not a URL')).toBe(false);
    });

    it('preserves a nonempty project gateway prefix on list, detail, and POST requests', async () => {
        const seen: Array<{ url: string; method: string; body?: string }> = [];
        const client = createResearchClient({
            boardOrigin: 'http://gateway.local:3070',
            pathname: '/knowledge-kit/board/modules/kk-research',
            fetchImpl: async (input, init) => {
                seen.push({
                    url: String(input),
                    method: init?.method ?? 'GET',
                    body: typeof init?.body === 'string' ? init.body : undefined,
                });
                return new Response(JSON.stringify({ items: [], nextCursor: null, actionsEnabled: true }), {
                    status: 200,
                    headers: { 'content-type': 'application/json' },
                });
            },
        });

        await client.listRequests({ q: 'storage', status: 'complete' });
        await client.getRequest('board-11111111-1111-4111-8111-111111111111');
        await client.submitRequest({
            requestId: '11111111-1111-4111-8111-111111111111',
            question: 'Which storage engines support resumable imports?',
        });

        expect(seen[0]?.url).toBe(
            'http://gateway.local:3070/knowledge-kit/api/modules/kk-research/api/research/requests?q=storage&status=complete',
        );
        expect(seen[1]?.url).toBe(
            'http://gateway.local:3070/knowledge-kit/api/modules/kk-research/api/research/requests/board-11111111-1111-4111-8111-111111111111',
        );
        expect(seen[2]?.url).toBe(
            'http://gateway.local:3070/knowledge-kit/api/modules/kk-research/api/research/requests',
        );
        expect(seen[2]?.method).toBe('POST');
    });

    it('validates safe web URLs and terminal statuses', () => {
        expect(isSafeWebUrl('https://example.com/path')).toBe(true);
        expect(isSafeWebUrl('http://example.com')).toBe(true);
        expect(isSafeWebUrl('https://user:pass@example.com')).toBe(false);
        expect(isSafeWebUrl('javascript:alert(1)')).toBe(false);
        expect(isSafeWebUrl('file:///etc/passwd')).toBe(false);
        expect(isSafeWebUrl(null)).toBe(false);

        expect(isTerminalResearchStatus('complete')).toBe(true);
        expect(isTerminalResearchStatus('failed')).toBe(true);
        expect(isTerminalResearchStatus('incomplete')).toBe(true);
        expect(isTerminalResearchStatus('queued')).toBe(false);
        expect(isTerminalResearchStatus('running')).toBe(false);
        expect(isTerminalResearchStatus('unknown')).toBe(false);
    });
});
