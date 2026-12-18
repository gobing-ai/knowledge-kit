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
        // A publish receipt links to the Board's own run detail, under the same gateway prefix.
        expect(client.runUrl('run 1')).toBe('http://127.0.0.1:4310/gateway/p1/api/runs/run%201');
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

    it('reads the collect inbox, item detail, and accounts', async () => {
        const rec = recorder((url) => {
            if (url.endsWith('/collect-inbox')) {
                return Response.json({ available: true, items: [{ id: 'a', title: 't', source: 's' }] });
            }
            if (url.includes('/items/item-1')) {
                return Response.json({
                    item: {
                        id: 'item-1',
                        slug: 's',
                        title: 't',
                        body: '',
                        status: 'idea',
                        stage: null,
                        tagsJson: '[]',
                        coverJson: null,
                        updatedAt: 1,
                    },
                    productions: [],
                    chat: [
                        { id: 'c1', itemId: 'item-1', role: 'user', body: 'tighten', patchJson: null, createdAt: 2 },
                    ],
                    undo: [
                        {
                            seq: 1,
                            itemId: 'item-1',
                            field: 'title',
                            beforeJson: null,
                            afterJson: '"t"',
                            createdAt: 3,
                        },
                    ],
                    publishSummary: {
                        bundle: {
                            exists: true,
                            path: '4-publish/bundle.json',
                            sha256: 'a'.repeat(64),
                            safetyStatus: 'pass',
                            variants: ['article', 'en-article'],
                        },
                        receipts: [
                            {
                                key: 'surfdash-pub',
                                target: 'surfdash-pub',
                                plugin: 'surfdash-pub',
                                profile: 'article',
                                mode: 'live',
                                status: 'succeeded',
                                effect: 'confirmed',
                                attemptId: 'attempt-1',
                                publicUrlVerified: true,
                                url: 'https://example.com/post-1',
                            },
                        ],
                    },
                });
            }
            if (url.endsWith('/accounts')) {
                return Response.json({ accounts: [], posts: [] });
            }
            return new Response('missing', { status: 404 });
        });
        const client = createDeskClient({ boardOrigin: 'http://h:1', fetchImpl: rec.fetchImpl });
        expect((await client.collectInbox()).items).toHaveLength(1);
        const detail = await client.item('item-1');
        expect(detail.item.id).toBe('item-1');
        expect(detail.chat[0]?.body).toBe('tighten');
        expect(detail.undo[0]?.field).toBe('title');
        expect(detail.publishSummary?.bundle).toMatchObject({
            exists: true,
            safetyStatus: 'pass',
            variants: ['article', 'en-article'],
        });
        expect(detail.publishSummary?.receipts[0]).toMatchObject({
            target: 'surfdash-pub',
            status: 'succeeded',
            url: 'https://example.com/post-1',
        });
        expect((await client.accounts()).accounts).toEqual([]);
        await expect(client.item('missing')).rejects.toThrow(/desk item failed \(404\)/);
        const failClient = createDeskClient({
            boardOrigin: 'http://h:1',
            fetchImpl: async () => new Response('err', { status: 500 }),
        });
        await expect(failClient.accounts()).rejects.toThrow(/desk accounts failed \(500\)/);
    });
});

describe('regen() (0558 R3)', () => {
    it('posts a cover regen with its prompt and the action header, and surfaces a refusal as a code', async () => {
        const { calls, fetchImpl } = recorder(() =>
            Response.json({ regenerated: 'cover-raw.png', target: 'cover', prompt: 'warm lamp' }, { status: 202 }),
        );
        const client = createDeskClient({ boardOrigin: 'http://127.0.0.1:4310', fetchImpl });
        const result = await client.regen({ id: 'item-1', target: 'cover', prompt: 'warm lamp' });
        expect(result).toEqual({
            ok: true,
            body: { regenerated: 'cover-raw.png', target: 'cover', prompt: 'warm lamp' },
        });
        expect(calls[0]?.url).toBe('http://127.0.0.1:4310/api/modules/kk-desk/api/desk/produce/regen');
        expect(calls[0]?.init?.method).toBe('POST');
        expect((calls[0]?.init?.headers as Record<string, string> | undefined)?.['x-kk-action']).toBe('1');
        expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({
            id: 'item-1',
            target: 'cover',
            prompt: 'warm lamp',
        });

        const refused = createDeskClient({
            boardOrigin: 'http://h:1',
            fetchImpl: async () =>
                Response.json({ code: 'desk.regen.invalid', message: 'target figure needs `anchor`' }, { status: 400 }),
        });
        expect(await refused.regen({ id: 'item-1' })).toEqual({
            ok: false,
            code: 'desk.regen.invalid',
            message: 'target figure needs `anchor`',
        });
    });
});

describe('continueRun (G866 R5)', () => {
    it('posts the answer to the run route with the action header and returns the new status', async () => {
        const calls: { url: string; init?: RequestInit }[] = [];
        const client = createDeskClient({
            boardOrigin: 'http://127.0.0.1:4310',
            fetchImpl: async (url, init) => {
                calls.push({ url, init });
                return Response.json({ runId: 'run-1', status: 'running' });
            },
        });
        const result = await client.continueRun('run-1', { answer: 'yes' });
        expect(result).toEqual({ ok: true, body: { runId: 'run-1', status: 'running' } });
        expect(calls[0]?.url).toBe('http://127.0.0.1:4310/api/modules/kk-desk/api/desk/runs/run-1/continue');
        const init = calls[0]?.init ?? {};
        expect(init.method).toBe('POST');
        expect((init.headers as Record<string, string>)['x-kk-action']).toBe('1');
        expect(JSON.parse(String(init.body))).toEqual({ answer: 'yes' });
    });

    it('encodes the run id and surfaces an unknown-run refusal as a code', async () => {
        const calls: string[] = [];
        const client = createDeskClient({
            boardOrigin: 'http://h:1',
            fetchImpl: async (url) => {
                calls.push(url);
                return Response.json({ code: 'desk.run.unknown', message: 'no such run' }, { status: 404 });
            },
        });
        const result = await client.continueRun('run/2', { answerText: 'shorter take' });
        expect(calls[0]).toContain('/runs/run%2F2/continue');
        expect(result).toEqual({ ok: false, code: 'desk.run.unknown', message: 'no such run' });
    });
});

describe('channels() and refreshBot() (G867 R2)', () => {
    it('reads the catalog and encodes the refresh path with the action header', async () => {
        const calls: { url: string; init?: RequestInit }[] = [];
        const client = createDeskClient({
            boardOrigin: 'http://127.0.0.1:4310',
            fetchImpl: async (url, init) => {
                calls.push({ url, init });
                if (url.endsWith('/channels')) {
                    return Response.json({
                        schemaVersion: 1,
                        platforms: ['manual', 'xhs'],
                        channels: [
                            {
                                platform: 'xhs',
                                plugin: 'xhs-pub',
                                defaultProfile: 'note',
                                profiles: ['note'],
                                bot: { name: 'xhs', exists: true, loggedIn: true, checkedAt: '2026-12-07T00:00:00Z' },
                                readiness: { status: 'ready' },
                            },
                        ],
                        presets: [
                            {
                                name: 'desk-article',
                                digest: 'b'.repeat(64),
                                targets: [
                                    {
                                        id: 'surfdash-pub',
                                        plugin: 'surfdash-pub',
                                        profile: 'article',
                                        variant: 'article',
                                        tier: 0,
                                        mode: 'draft',
                                        required: false,
                                        transport: 'fanout',
                                    },
                                ],
                            },
                        ],
                    });
                }
                return Response.json({
                    platform: 'xhs',
                    plugin: 'xhs-pub',
                    defaultProfile: 'note',
                    profiles: ['note'],
                    bot: { name: 'xhs', exists: true, loggedIn: true, checkedAt: '2026-12-07T00:00:00Z' },
                    readiness: { status: 'ready' },
                });
            },
        });
        const catalog = await client.channels();
        expect(catalog.platforms).toEqual(['manual', 'xhs']);
        expect(catalog.channels[0]?.readiness.status).toBe('ready');
        expect(catalog.presets?.[0]).toMatchObject({
            name: 'desk-article',
            targets: [expect.objectContaining({ plugin: 'surfdash-pub', tier: 0, mode: 'draft' })],
        });
        expect(calls[0]?.url).toBe('http://127.0.0.1:4310/api/modules/kk-desk/api/desk/channels');

        const refreshed = await client.refreshBot('xhs');
        expect(refreshed).toMatchObject({ ok: true, body: { platform: 'xhs' } });
        expect(calls[1]?.url).toBe('http://127.0.0.1:4310/api/modules/kk-desk/api/desk/bots/xhs/refresh');
        expect((calls[1]?.init?.headers as Record<string, string> | undefined)?.['x-kk-action']).toBe('1');
    });

    it('surfaces an unknown-bot refusal as a code', async () => {
        const client = createDeskClient({
            boardOrigin: 'http://h:1',
            fetchImpl: async () => Response.json({ code: 'desk.bot.unknown', message: 'nope' }, { status: 404 }),
        });
        expect(await client.refreshBot('absent')).toEqual({ ok: false, code: 'desk.bot.unknown', message: 'nope' });
    });
});

describe('presets() (G868 R5)', () => {
    it('reads the read-only catalog', async () => {
        const calls: string[] = [];
        const client = createDeskClient({
            boardOrigin: 'http://127.0.0.1:4310',
            fetchImpl: async (url) => {
                calls.push(url);
                return Response.json({
                    schemaVersion: 1,
                    image: [{ name: 'cover', source: 'shipped', file: '/p/cover.yaml' }],
                    voice: [],
                    music: [],
                    video: [],
                });
            },
        });
        const catalog = await client.presets();
        expect(catalog.image).toEqual([{ name: 'cover', source: 'shipped', file: '/p/cover.yaml' }]);
        expect(calls[0]).toBe('http://127.0.0.1:4310/api/modules/kk-desk/api/desk/presets');
    });
});

describe('templates() (0556 R3)', () => {
    it('reads the template catalog through the module route and throws when it is unreadable', async () => {
        const { calls, fetchImpl } = recorder((url) =>
            url.endsWith('/templates')
                ? Response.json({ templates: [{ id: 't1', outputType: 'article', name: 'H2 outline', builtin: true }] })
                : new Response('nope', { status: 500 }),
        );
        const client = createDeskClient({ boardOrigin: 'http://127.0.0.1:4310', fetchImpl });

        expect(await client.templates()).toEqual({
            templates: [{ id: 't1', outputType: 'article', name: 'H2 outline', builtin: true }],
        });
        expect(calls[0]?.url).toBe('http://127.0.0.1:4310/api/modules/kk-desk/api/desk/templates');

        const broken = createDeskClient({
            boardOrigin: 'http://127.0.0.1:4310',
            fetchImpl: async () => new Response('nope', { status: 500 }),
        });
        await expect(broken.templates()).rejects.toThrow('desk templates failed (500)');
    });
});

describe('run inspector methods (0557 R1-R3)', () => {
    it('reads runs with query filters through the module route', async () => {
        const { calls, fetchImpl } = recorder(() =>
            Response.json({
                runs: [{ runId: 'r1', category: 'publish', workflow: 'kk-publish', status: 'failed' }],
            }),
        );
        const client = createDeskClient({ boardOrigin: 'http://127.0.0.1:4310', fetchImpl });
        const listed = await client.runs({ category: 'publish', status: 'failed', itemId: 'item 1', limit: 20 });
        expect(listed.runs).toHaveLength(1);
        const url = calls[0]?.url ?? '';
        expect(url).toContain('/api/modules/kk-desk/api/desk/runs?');
        expect(url).toContain('category=publish');
        expect(url).toContain('status=failed');
        expect(url).toContain('itemId=item+1');
        expect(url).toContain('limit=20');
        await client.runs();
        expect(calls[1]?.url).toBe('http://127.0.0.1:4310/api/modules/kk-desk/api/desk/runs');
        const broken = createDeskClient({
            boardOrigin: 'http://h:1',
            fetchImpl: async () => new Response('x', { status: 500 }),
        });
        await expect(broken.runs()).rejects.toThrow('desk runs failed (500)');
    });

    it('reads run detail and one artifact file, throwing on refusal', async () => {
        const { calls, fetchImpl } = recorder((url) =>
            url.includes('?file=')
                ? Response.json({
                      path: '4-publish/bundle.json',
                      availability: 'available',
                      sizeBytes: 2,
                      truncated: false,
                      content: '{}',
                  })
                : Response.json({
                      run: { runId: 'run 1', category: 'publish', workflow: 'kk-publish', status: 'failed' },
                      timeline: [],
                      artifacts: [],
                      diagnostics: [],
                      retry: { safe: false, code: 'desk.retry.unsafe', reason: 'x' },
                  }),
        );
        const client = createDeskClient({ boardOrigin: 'http://127.0.0.1:4310', fetchImpl });
        const detail = await client.runArtifacts('run 1');
        expect(detail.run.runId).toBe('run 1');
        expect(calls[0]?.url).toBe('http://127.0.0.1:4310/api/modules/kk-desk/api/desk/runs/run%201/artifacts');
        const artifact = await client.runArtifactFile('run 1', '4-publish/bundle.json');
        expect(artifact.content).toBe('{}');
        expect(calls[1]?.url).toContain('/runs/run%201/artifacts?file=4-publish%2Fbundle.json');
        const failing = createDeskClient({
            boardOrigin: 'http://h:1',
            fetchImpl: async () => new Response('x', { status: 403 }),
        });
        await expect(failing.runArtifacts('r')).rejects.toThrow('desk run artifacts failed (403)');
        await expect(failing.runArtifactFile('r', 'a.json')).rejects.toThrow('desk run artifact failed (403)');
    });

    it('posts a retry with the action header and surfaces a 409 refusal as a code', async () => {
        const body = {
            runId: 'r1',
            category: 'publish' as const,
            attempts: [{ target: 'xhs', runId: 'r2', status: 'launched' }],
        };
        const { calls, fetchImpl } = recorder(() => Response.json(body));
        const client = createDeskClient({ boardOrigin: 'http://127.0.0.1:4310', fetchImpl });
        expect(await client.retryRun('r1', 'xhs')).toEqual({ ok: true, body });
        expect(calls[0]?.url).toBe('http://127.0.0.1:4310/api/modules/kk-desk/api/desk/runs/r1/retry');
        expect(calls[0]?.init?.method).toBe('POST');
        expect((calls[0]?.init?.headers as Record<string, string> | undefined)?.['x-kk-action']).toBe('1');
        expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({ target: 'xhs' });
        await client.retryRun('r1');
        expect(JSON.parse(String(calls[1]?.init?.body))).toEqual({});
        const refused = createDeskClient({
            boardOrigin: 'http://h:1',
            fetchImpl: async () =>
                Response.json({ code: 'desk.retry.unsafe', message: 'effect unknown' }, { status: 409 }),
        });
        expect(await refused.retryRun('r1')).toEqual({
            ok: false,
            code: 'desk.retry.unsafe',
            message: 'effect unknown',
        });
    });
});

describe('generate() and promoteStoryboardToVideo() (0559 R1)', () => {
    it('posts generate with strict params when given, omits params otherwise, and surfaces a refusal', async () => {
        const result = { productionId: 'p1', workflow: 'kk-music', runId: 'run-1', status: 'launched' };
        const { calls, fetchImpl } = recorder(() => Response.json(result, { status: 202 }));
        const client = createDeskClient({ boardOrigin: 'http://127.0.0.1:4310', fetchImpl });
        expect(await client.generate('item-1')).toEqual({ ok: true, body: result });
        expect(calls[0]?.url).toBe('http://127.0.0.1:4310/api/modules/kk-desk/api/desk/generate');
        expect(calls[0]?.init?.method).toBe('POST');
        expect((calls[0]?.init?.headers as Record<string, string> | undefined)?.['x-kk-action']).toBe('1');
        expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({ id: 'item-1' });

        await client.generate('item-1', { theme: 'rainy', directions: 2, dryRun: true });
        expect(JSON.parse(String(calls[1]?.init?.body))).toEqual({
            id: 'item-1',
            params: { theme: 'rainy', directions: 2, dryRun: true },
        });

        const refused = createDeskClient({
            boardOrigin: 'http://h:1',
            fetchImpl: async () =>
                Response.json(
                    { code: 'desk.generate.refused', message: 'kk.desk.generate.brief_required: no brief' },
                    { status: 400 },
                ),
        });
        expect(await refused.generate('item-2')).toEqual({
            ok: false,
            code: 'desk.generate.refused',
            message: 'kk.desk.generate.brief_required: no brief',
        });
    });

    it('posts promote-video with the action header and returns brief/runtime/target', async () => {
        const result = { briefFile: '/w/brief.yaml', runtimeFile: null, targetItemId: 'item-2' };
        const { calls, fetchImpl } = recorder(() => Response.json(result, { status: 201 }));
        const client = createDeskClient({ boardOrigin: 'http://127.0.0.1:4310', fetchImpl });
        const payload = { id: 'item-1', audioPath: 'files/item-1/take.wav', provider: 'musetalk' as const };
        expect(await client.promoteStoryboardToVideo(payload)).toEqual({ ok: true, body: result });
        expect(calls[0]?.url).toBe('http://127.0.0.1:4310/api/modules/kk-desk/api/desk/storyboard/promote-video');
        expect(calls[0]?.init?.method).toBe('POST');
        expect((calls[0]?.init?.headers as Record<string, string> | undefined)?.['x-kk-action']).toBe('1');
        expect(JSON.parse(String(calls[0]?.init?.body))).toEqual(payload);

        const refused = createDeskClient({
            boardOrigin: 'http://h:1',
            fetchImpl: async () =>
                Response.json({ code: 'desk.video.audio_required', message: 'audio missing' }, { status: 400 }),
        });
        expect(await refused.promoteStoryboardToVideo({ id: 'item-1', audioPath: 'x.wav' })).toEqual({
            ok: false,
            code: 'desk.video.audio_required',
            message: 'audio missing',
        });
    });
});

describe('publish() (0560 R1)', () => {
    it('posts the mode-carrying publish payload with the action header and returns the launch result', async () => {
        const result = {
            workDir: '/w/article',
            bundlePath: '/w/article/4-publish/bundle.json',
            runId: 'run-1',
            status: 'launched',
            mode: 'draft' as const,
            dummy: false,
        };
        const { calls, fetchImpl } = recorder(() => Response.json(result, { status: 202 }));
        const client = createDeskClient({ boardOrigin: 'http://127.0.0.1:4310', fetchImpl });
        const payload = { id: 'item-1', preset: 'desk-article', channels: 'surfdash-pub', mode: 'draft' as const };
        expect(await client.publish(payload)).toEqual({ ok: true, body: result });
        expect(calls[0]?.url).toBe('http://127.0.0.1:4310/api/modules/kk-desk/api/desk/publish');
        expect(calls[0]?.init?.method).toBe('POST');
        expect((calls[0]?.init?.headers as Record<string, string> | undefined)?.['x-kk-action']).toBe('1');
        expect(JSON.parse(String(calls[0]?.init?.body))).toEqual(payload);

        const refused = createDeskClient({
            boardOrigin: 'http://h:1',
            fetchImpl: async () =>
                Response.json({ code: 'desk.action.disabled', message: 'disabled' }, { status: 403 }),
        });
        expect(await refused.publish({ id: 'item-1', mode: 'live' })).toEqual({
            ok: false,
            code: 'desk.action.disabled',
            message: 'disabled',
        });
    });
});

describe('readback() / updateReadback() / syncInsights() (0561 R2)', () => {
    it('reads the readback state from the GET route and throws on a non-ok answer', async () => {
        const state = {
            sources: { plans: { xhs: 'plans/xhs.json' } },
            bots: [{ name: 'xhs-main', state: 'cached', expiresAt: null }],
            accounts: [{ id: 'a1', platform: 'xhs', handle: 'robin', importer: 'bot-readback', updatedAt: 1 }],
            recentRuns: [],
            configError: 'kk.desk.config.invalid: readback.json is not valid JSON',
        };
        const { calls, fetchImpl } = recorder(() => Response.json(state));
        const client = createDeskClient({ boardOrigin: 'http://127.0.0.1:4310', fetchImpl });
        expect(await client.readback()).toEqual(state);
        expect(calls[0]?.url).toBe('http://127.0.0.1:4310/api/modules/kk-desk/api/desk/readback');
        expect(calls[0]?.init?.method).toBeUndefined();
        const failClient = createDeskClient({
            boardOrigin: 'http://h:1',
            fetchImpl: async () => new Response('err', { status: 500 }),
        });
        await expect(failClient.readback()).rejects.toThrow(/desk readback failed \(500\)/);
    });

    it('posts readback updates (Test Probe included) with the action header and surfaces refusals', async () => {
        const saved = { saved: true, sources: { plans: { xhs: 'plans/xhs.json' } }, probe: { available: true } };
        const { calls, fetchImpl } = recorder(() => Response.json(saved));
        const client = createDeskClient({ boardOrigin: 'http://127.0.0.1:4310', fetchImpl });
        const payload = { probeOnly: true, platform: 'xhs', plans: { xhs: 'plans/xhs.json' } };
        expect(await client.updateReadback(payload)).toEqual({ ok: true, body: saved });
        expect(calls[0]?.url).toBe('http://127.0.0.1:4310/api/modules/kk-desk/api/desk/readback');
        expect(calls[0]?.init?.method).toBe('POST');
        expect((calls[0]?.init?.headers as Record<string, string> | undefined)?.['x-kk-action']).toBe('1');
        expect(JSON.parse(String(calls[0]?.init?.body))).toEqual(payload);

        const refused = createDeskClient({
            boardOrigin: 'http://h:1',
            fetchImpl: async () =>
                Response.json({ code: 'desk.readback.invalid', message: 'loopback refused' }, { status: 400 }),
        });
        expect(await refused.updateReadback({ endpoints: { x: 'http://127.0.0.1/x' } })).toEqual({
            ok: false,
            code: 'desk.readback.invalid',
            message: 'loopback refused',
        });
    });

    it('posts a Bot Fetch sync through insights/sync and returns the run summary', async () => {
        const run = {
            runId: 'readback-20261217T120000Z-abcd1234',
            status: 'succeeded' as const,
            results: [
                {
                    platform: 'xhs',
                    handle: 'robin',
                    importer: 'bot-readback',
                    available: true,
                    inserted: 1,
                    updated: 0,
                    posts: 1,
                    step: 'fetch:xhs:robin',
                    artifact: 'xhs-robin.raw.json',
                    startedAt: '2026-12-17T12:00:00.000Z',
                    endedAt: '2026-12-17T12:00:01.000Z',
                    durationMs: 1000,
                },
            ],
            artifactDir: '/w/kk-desk/readback-runs/readback-20261217T120000Z-abcd1234',
        };
        const { calls, fetchImpl } = recorder(() => Response.json(run));
        const client = createDeskClient({ boardOrigin: 'http://127.0.0.1:4310', fetchImpl });
        expect(await client.syncInsights({ all: true })).toEqual({ ok: true, body: run });
        expect(calls[0]?.url).toBe('http://127.0.0.1:4310/api/modules/kk-desk/api/desk/insights/sync');
        expect(calls[0]?.init?.method).toBe('POST');
        expect((calls[0]?.init?.headers as Record<string, string> | undefined)?.['x-kk-action']).toBe('1');
        expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({ all: true });

        const refused = createDeskClient({
            boardOrigin: 'http://h:1',
            fetchImpl: async () =>
                Response.json(
                    { code: 'kk.desk.readback.target', message: 'kk.desk.readback.target: pass --all' },
                    { status: 400 },
                ),
        });
        expect(await refused.syncInsights({})).toEqual({
            ok: false,
            code: 'kk.desk.readback.target',
            message: 'kk.desk.readback.target: pass --all',
        });
    });

    it('keeps the account posts with their captured comments_json intact', async () => {
        const post = {
            id: 'ap1',
            accountId: 'a1',
            platform: 'xhs',
            externalId: 'e1',
            title: 'First post',
            body: 'body',
            url: null,
            publishedAt: null,
            views: 5,
            likes: 1,
            comments: 2,
            shares: 0,
            commentsJson: '[{"text":"great post","author":"reader","likes":3}]',
            createdAt: 7,
        };
        const { fetchImpl } = recorder(() => Response.json({ accounts: [], posts: [post] }));
        const client = createDeskClient({ boardOrigin: 'http://h:1', fetchImpl });
        const answer = await client.accounts();
        expect(answer.posts[0]?.commentsJson).toBe(post.commentsJson);
        expect(answer.posts[0]?.comments).toBe(2);
    });
});
