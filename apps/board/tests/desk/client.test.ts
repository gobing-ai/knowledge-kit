/** The desk module's HTTP boundary (task 0497 R4): gateway prefix, the action header, and 403. */
import { describe, expect, it } from 'bun:test';
import { createDeskClient } from '../../src/desk/client';

function recorder(respond: (url: string, init?: RequestInit) => Response) {
    const calls: { url: string; init?: RequestInit }[] = [];
    return {
        calls,
        fetchImpl: async (url: string, init?: RequestInit) => {
            calls.push({ url, init });
            return respond(url, init);
        },
    };
}

describe('createDeskClient', () => {
    it('keeps the gateway prefix derived from the Board pathname', async () => {
        const rec = recorder(() => Response.json({ schemaVersion: 1, items: [], styles: [], rules: [], metrics: [] }));
        const client = createDeskClient({
            boardOrigin: 'http://127.0.0.1:4310',
            pathname: '/gateway/p1/board/modules/kk-desk',
            fetchImpl: rec.fetchImpl,
        });
        await client.state();
        // Through the host's module route, never the bare origin path: the Board forwards
        // `/api/modules/<id>/*` to the module API and strips its own prefix there.
        expect(rec.calls[0]?.url).toBe('http://127.0.0.1:4310/gateway/p1/api/modules/kk-desk/api/desk/state');
    });

    it('sends the action header on every mutation and reports ok', async () => {
        const rec = recorder(() => Response.json({ item: { id: 'x' } }));
        const client = createDeskClient({ boardOrigin: 'http://h:1', fetchImpl: rec.fetchImpl });
        const result = await client.op<{ item: { id: string } }>({ op: 'item.create', title: 't' });
        expect(result).toEqual({ ok: true, body: { item: { id: 'x' } } });
        const init: RequestInit = rec.calls[0]?.init ?? {};
        expect(init.method).toBe('POST');
        expect((init.headers as Record<string, string>)['x-kk-action']).toBe('1');
    });

    it('surfaces a 403 refusal as a disabled code, not a throw', async () => {
        const rec = recorder(() =>
            Response.json({ code: 'desk.action.disabled', message: 'disabled' }, { status: 403 }),
        );
        const client = createDeskClient({ boardOrigin: 'http://h:1', fetchImpl: rec.fetchImpl });
        expect(await client.post('produce', { id: 'x' })).toEqual({
            ok: false,
            code: 'desk.action.disabled',
            message: 'disabled',
        });
    });

    it('reports a non-JSON failure by status and throws only for the state read', async () => {
        const rec = recorder(() => new Response('boom', { status: 500 }));
        const client = createDeskClient({ boardOrigin: 'http://h:1', fetchImpl: rec.fetchImpl });
        expect(await client.op(''.length === 0 ? {} : {})).toEqual({
            ok: false,
            code: 'http.500',
            message: 'request failed (500)',
        });
        await expect(client.state()).rejects.toThrow(/desk state failed \(500\)/);
    });

    it('reads the collect inbox', async () => {
        const rec = recorder(() => Response.json({ available: true, items: [{ id: 'a', title: 't', source: 's' }] }));
        const client = createDeskClient({ boardOrigin: 'http://h:1', fetchImpl: rec.fetchImpl });
        expect((await client.collectInbox()).items).toHaveLength(1);
    });
});
