/**
 * 0561 R3 — the Bot Feedback Collectors panel's pure side.
 *
 * Failure list first:
 * 1. a configured platform reads `ready` while its bot profile is missing or expired;
 * 2. an unconfigured platform (or a bot-profile-only key) produces no card, or drops its reason;
 * 3. the Trace link points at a run that failed on a DIFFERENT platform;
 * 4. a malformed `comments_json` throws instead of contributing nothing, or duplicates appear twice;
 * 5. a draft payload sends a loopback endpoint, a `..` plan path, or wipes the other platforms' maps.
 */
import { describe, expect, it } from 'bun:test';
import type { DeskAccountPostRow, DeskReadbackSources, DeskRunSummary } from '../../src/desk/client';
import {
    type AudienceFeedbackEntry,
    audienceFeedback,
    collectorCards,
    collectorDraft,
    FEEDBACK_RULE_MAX,
    FEEDBACK_TITLE_MAX,
    learnRulePayload,
    newIdeaPayload,
    probePayload,
    validateCollectorDraft,
} from '../../src/desk/collectors-view';

const NOW = new Date(2026, 11, 17, 12).getTime();

function run(overrides: Partial<DeskRunSummary> & { runId: string }): DeskRunSummary {
    return { category: 'fetch', workflow: 'desk-readback', status: 'failed', ...overrides };
}

describe('collectorCards', () => {
    it('projects a ready plan collector with its bot, source, handles and failed-run Trace link', () => {
        const overview = collectorCards({
            sources: { botProfiles: { xhs: 'xhs-main' }, plans: { xhs: 'plans/xhs.json' } },
            bots: [
                { name: 'xhs-main', expiresAt: null },
                { name: 'future-bot', expiresAt: new Date(NOW + 60_000).toISOString() },
                { name: 'bad-date', expiresAt: 'not-a-date' },
            ],
            accounts: [
                { platform: 'xhs', handle: 'robin' },
                { platform: 'xhs', handle: 'alice' },
            ],
            recentRuns: [
                // Two runs failing on another platform must not be attributed to xhs.
                run({ runId: 'readback-3', failedStep: 'fetch:juejin:robin' }),
                run({ runId: 'readback-2', failedStep: 'fetch:xhs:robin' }),
                run({ runId: 'readback-1', status: 'succeeded' }),
            ],
            now: NOW,
        });
        expect(overview.readyCount).toBe(1);
        expect(overview.cards).toHaveLength(1);
        expect(overview.cards[0]).toEqual({
            platform: 'xhs',
            bot: 'xhs-main',
            botState: 'ready',
            mode: 'plan',
            source: 'plans/xhs.json',
            status: 'ready',
            handles: ['alice', 'robin'],
            lastRun: { runId: 'readback-2', status: 'failed', failedStep: 'fetch:xhs:robin' },
            traceRunId: 'readback-2',
            cadence: null,
        });
        expect(overview.latestRun).toEqual({
            runId: 'readback-3',
            status: 'failed',
            failedStep: 'fetch:juejin:robin',
        });
    });

    it('reads an endpoint source, plan-over-endpoint precedence, and every unready reason', () => {
        const overview = collectorCards({
            sources: {
                botProfiles: { x: 'x-main', wechatmp: 'wechat-main', juejin: 'juejin-main', xhs: 'xhs-main' },
                plans: { xhs: 'plans/xhs.json', wechatmp: 'plans/wechatmp.yaml' },
                endpoints: { x: 'https://x.test/{handle}', xhs: 'https://xhs.test/feed' },
            },
            bots: [
                { name: 'x-main', expiresAt: new Date(NOW - 1_000).toISOString() },
                { name: 'wechat-main', expiresAt: 'not-a-date' },
                { name: 'juejin-main' },
                { name: 'xhs-main', expiresAt: null },
            ],
            accounts: [{ platform: 'youtube', handle: 'media' }],
            recentRuns: [run({ runId: 'readback-9', status: 'succeeded' })],
            platforms: ['youtube', 'tiktok'],
            now: NOW,
        });
        const byPlatform = new Map(overview.cards.map((card) => [card.platform, card]));
        expect(overview.cards.map((card) => card.platform)).toEqual([
            'juejin',
            'tiktok',
            'wechatmp',
            'x',
            'xhs',
            'youtube',
        ]);
        // Plan wins over endpoint when a platform carries both.
        expect(byPlatform.get('xhs')).toMatchObject({ mode: 'plan', source: 'plans/xhs.json', status: 'ready' });
        // Endpoint source, expired profile.
        expect(byPlatform.get('x')).toMatchObject({
            bot: 'x-main',
            botState: 'expired',
            status: 'expired',
            mode: 'endpoint',
            source: 'https://x.test/{handle}',
        });
        expect(byPlatform.get('x')?.reason).toContain('has expired');
        expect(byPlatform.get('x')?.reason).toContain('kk bot login <url> --save x-main');
        // No expiry recorded and an unparseable expiry both mean "not expired".
        expect(byPlatform.get('wechatmp')).toMatchObject({ botState: 'ready', status: 'ready' });
        // Bot profile is ready but no source is configured, so the card stays unconfigured.
        expect(byPlatform.get('juejin')).toMatchObject({ botState: 'ready', status: 'unconfigured' });
        // A configured plan whose bot profile is missing from the inventory.
        expect(byPlatform.get('tiktok')).toMatchObject({ status: 'unconfigured', mode: 'none', source: null });
        expect(byPlatform.get('tiktok')?.reason).toContain('readback.json');
        expect(byPlatform.get('youtube')).toMatchObject({
            status: 'unconfigured',
            botState: 'missing',
            handles: ['media'],
        });
        expect(byPlatform.get('youtube')?.reason).toContain("for 'youtube'");
        // No failedStep on the latest run → latestRun omits it; no platform run matched → no trace.
        expect(overview.latestRun).toEqual({ runId: 'readback-9', status: 'succeeded' });
        expect(overview.readyCount).toBe(2);
        expect(byPlatform.get('juejin')?.lastRun).toBeNull();
        expect(byPlatform.get('juejin')?.traceRunId).toBeNull();
    });

    it('marks a configured collector expired when its bot profile is missing, and handles an empty state', () => {
        const overview = collectorCards({
            sources: { plans: { xhs: 'plans/xhs.json' } },
            bots: [],
            accounts: [],
            recentRuns: [],
            now: NOW,
        });
        expect(overview.cards[0]).toMatchObject({
            platform: 'xhs',
            bot: 'xhs',
            botState: 'missing',
            status: 'expired',
        });
        expect(overview.cards[0]?.reason).toContain("no cached bot profile 'xhs'");
        expect(overview.latestRun).toBeNull();

        const empty = collectorCards({ sources: {}, bots: [], accounts: [], recentRuns: [] });
        expect(empty).toEqual({ cards: [], readyCount: 0, latestRun: null });
    });
});

describe('audienceFeedback', () => {
    const post = (
        overrides: Partial<Omit<DeskAccountPostRow, 'commentsJson'>> & { commentsJson?: string | null } = {},
    ): DeskAccountPostRow =>
        ({
            id: 'ap1',
            accountId: 'a1',
            platform: 'xhs',
            externalId: 'e1',
            title: 'Vector Search at Small Scale',
            body: '',
            url: 'https://xhs.test/e1',
            publishedAt: null,
            views: 10,
            likes: 2,
            comments: 2,
            shares: 0,
            commentsJson: '[]',
            createdAt: 1,
            ...overrides,
        }) as DeskAccountPostRow;

    it('flattens valid comments_json, tolerates malformed entries, and ranks by likes then recency', () => {
        const entries = audienceFeedback([
            post({
                commentsJson: JSON.stringify([
                    { id: 'c1', author: 'lin_dev', text: 'How does WAL behave?', likes: 42, createdAt: '2026-12-16' },
                    { author: '', text: '  Anon asks  ', createdAt: '2026-12-15' },
                ]),
            }),
            post({
                id: 'ap2',
                externalId: 'e2',
                platform: 'juejin',
                title: '',
                url: null,
                commentsJson: JSON.stringify([
                    { id: 'c2', text: 'Second post comment', likes: 42, createdAt: '2026-12-17' },
                    { id: 'c3', text: 'Bad likes', likes: -4 },
                    { id: 'c4', text: 'Float likes', likes: 2.9 },
                ]),
            }),
        ]);
        expect(entries.map((entry) => entry.key)).toEqual(['c2', 'c1', 'c4', 'xhs:e1::Anon asks', 'c3']);
        const c1 = entries.find((entry) => entry.key === 'c1');
        expect(c1).toEqual({
            key: 'c1',
            platform: 'xhs',
            postExternalId: 'e1',
            postTitle: 'Vector Search at Small Scale',
            postUrl: 'https://xhs.test/e1',
            author: 'lin_dev',
            text: 'How does WAL behave?',
            likes: 42,
            createdAt: '2026-12-16',
        });
        // Ties on likes break by createdAt desc; the untitled post reads `(untitled)` with no URL.
        const c4 = entries.find((entry) => entry.key === 'c4');
        expect(c4).toMatchObject({ postTitle: '(untitled)', postUrl: null, likes: 2, author: null, createdAt: null });
        const c3 = entries.find((entry) => entry.key === 'c3');
        expect(c3?.likes).toBe(0);
        const anon = entries.find((entry) => entry.text === 'Anon asks');
        expect(anon).toMatchObject({ author: null, likes: 0 });
        expect(anon?.key).toBe('xhs:e1::Anon asks');
    });

    it('skips unreadable or out-of-shape comments_json and never throws', () => {
        expect(audienceFeedback([])).toEqual([]);
        for (const commentsJson of [null, undefined, '', '   ', '{not json', '{"text":"object"}', '42', 'null']) {
            expect(audienceFeedback([post({ commentsJson })])).toEqual([]);
        }
        // Entries without a usable text field (or non-object rows) are dropped one by one.
        const entries = audienceFeedback([
            post({
                commentsJson: JSON.stringify([
                    null,
                    42,
                    ['array'],
                    { id: 'no-text', likes: 5 },
                    { text: '   ' },
                    { text: 7 },
                    { text: 'Kept' },
                ]),
            }),
        ]);
        expect(entries.map((entry) => entry.text)).toEqual(['Kept']);
    });

    it('dedupes by comment id and by post+author+text when no id was reported', () => {
        const comment = { id: 'dup', text: 'Same comment', author: 'reader', likes: 3 };
        const noId = { text: 'Same without id', author: 'Reader', likes: 5 };
        const entries = audienceFeedback([
            post({ commentsJson: JSON.stringify([comment, noId]) }),
            // A second sync row for the same external post: both the id and the id-less entry dedupe,
            // with the author comparison case-insensitive.
            post({ id: 'ap1b', commentsJson: JSON.stringify([comment, { ...noId, author: 'reader' }]) }),
            // The same text on a different post is a distinct comment, not a duplicate.
            post({ id: 'ap2', externalId: 'e2', commentsJson: JSON.stringify([noId]) }),
        ]);
        expect(entries.filter((entry) => entry.key === 'dup')).toHaveLength(1);
        expect(entries.filter((entry) => entry.text === 'Same without id')).toHaveLength(2);
    });
});

describe('feedback promotion payloads', () => {
    const entry: AudienceFeedbackEntry = {
        key: 'c1',
        platform: 'wechatmp',
        postExternalId: 'e1',
        postTitle: 'Vector Search at Small Scale',
        postUrl: 'https://mp.weixin.qq.com/s/abc',
        author: 'lin_dev',
        text: 'How does SQLite-vec behave when concurrent writers hit WAL mode?',
        likes: 42,
        createdAt: '2026-12-16',
    };

    it('drafts a New Idea ops payload with the comment quoted and its source attributed', () => {
        const payload = newIdeaPayload(entry);
        expect(payload.op).toBe('item.create');
        expect(payload.title).toBe('How does SQLite-vec behave when concurrent writers hit WAL mode?');
        expect(payload.body).toContain('> How does SQLite-vec behave when concurrent writers hit WAL mode?');
        expect(payload.body).toContain('— lin_dev on Vector Search at Small Scale (wechatmp)');
        expect(payload.body).toContain('https://mp.weixin.qq.com/s/abc');
    });

    it('caps the title, quotes multi-line text line by line and omits an absent author or URL', () => {
        const longText = `Line one\n${'very long comment text '.repeat(12)}end`;
        const payload = newIdeaPayload({
            ...entry,
            author: null,
            postUrl: null,
            text: longText,
        });
        expect(payload.title.length).toBeLessThanOrEqual(FEEDBACK_TITLE_MAX);
        expect(payload.title.endsWith('…')).toBe(true);
        expect(payload.body.startsWith('> Line one\n> very long')).toBe(true);
        expect(payload.body).toContain('on Vector Search at Small Scale (wechatmp)');
        expect(payload.body).not.toContain('—');
        expect(payload.body).not.toContain('https://');
    });

    it('drafts an inactive writing rule from the comment excerpt', () => {
        expect(learnRulePayload(entry)).toEqual({
            op: 'rule.upsert',
            text: 'Address this reader question in future posts: "How does SQLite-vec behave when concurrent writers hit WAL mode?"',
            active: false,
        });
        const long = learnRulePayload({ ...entry, text: 'x'.repeat(FEEDBACK_RULE_MAX + 100) });
        expect(long.active).toBe(false);
        expect(long.text).toContain(`${'x'.repeat(FEEDBACK_RULE_MAX - 1)}…`);
    });
});

describe('Configure modal drafts', () => {
    const current: DeskReadbackSources = {
        botProfiles: { xhs: 'xhs-main', juejin: 'juejin-main' },
        plans: { xhs: 'plans/xhs.json' },
        endpoints: { x: 'https://x.test/{handle}' },
    };

    it('seeds a draft from the saved sources: plan first, then endpoint, then none', () => {
        expect(collectorDraft('xhs', current)).toEqual({
            platform: 'xhs',
            botProfile: 'xhs-main',
            mode: 'plan',
            source: 'plans/xhs.json',
            cadence: '',
        });
        expect(collectorDraft('x', current)).toEqual({
            platform: 'x',
            botProfile: '',
            mode: 'endpoint',
            source: 'https://x.test/{handle}',
            cadence: '',
        });
        expect(collectorDraft('juejin', current)).toEqual({
            platform: 'juejin',
            botProfile: 'juejin-main',
            mode: 'none',
            source: '',
            cadence: '',
        });
    });

    it('merges one draft into a full replacement payload without wiping other platforms', () => {
        const toPlan = validateCollectorDraft(
            { platform: 'XHS ', botProfile: 'xhs-main', mode: 'plan', source: ' plans/xhs.json ' },
            current,
        );
        expect(toPlan).toEqual({
            ok: true,
            payload: {
                botProfiles: { xhs: 'xhs-main', juejin: 'juejin-main' },
                plans: { xhs: 'plans/xhs.json' },
                endpoints: { x: 'https://x.test/{handle}' },
            },
        });

        // Switching to an endpoint clears the plan for the same platform and keeps the siblings.
        const toEndpoint = validateCollectorDraft(
            { platform: 'xhs', botProfile: '', mode: 'endpoint', source: 'https://xhs.test/feed' },
            current,
        );
        expect(toEndpoint).toEqual({
            ok: true,
            payload: {
                botProfiles: { juejin: 'juejin-main' },
                endpoints: { x: 'https://x.test/{handle}', xhs: 'https://xhs.test/feed' },
            },
        });

        // Removing the only source and bot profile drops the emptied map entirely.
        const cleared = validateCollectorDraft(
            { platform: 'x', botProfile: '', mode: 'none', source: 'ignored' },
            { endpoints: { x: 'https://x.test/{handle}' } },
        );
        expect(cleared).toEqual({ ok: true, payload: {} });
    });

    it('refuses an unsafe or incomplete draft with every field error listed', () => {
        const errorsOf = (draft: Parameters<typeof validateCollectorDraft>[0]): string[] => {
            const result = validateCollectorDraft(draft, current);
            return result.ok ? [] : result.errors;
        };
        expect(errorsOf({ platform: 'Not An Id', botProfile: 'xhs', mode: 'plan', source: 'plans/x.json' })).toEqual([
            "platform 'Not An Id' is not a canonical publish-plugin id",
        ]);
        expect(errorsOf({ platform: 'xhs', botProfile: '../bot', mode: 'plan', source: '' })).toEqual([
            "bot profile '../bot' must be one plain path segment",
            'a plan path is required',
        ]);
        expect(errorsOf({ platform: 'xhs', botProfile: '', mode: 'plan', source: '../escape.json' })).toEqual([
            "plan path '../escape.json' must not traverse parent directories",
        ]);
        expect(errorsOf({ platform: 'xhs', botProfile: '', mode: 'endpoint', source: '' })).toEqual([
            'an endpoint URL is required',
        ]);
        expect(errorsOf({ platform: 'xhs', botProfile: '', mode: 'endpoint', source: 'not a url' })).toEqual([
            "endpoint 'not a url' is not a valid URL",
        ]);
        expect(errorsOf({ platform: 'xhs', botProfile: '', mode: 'endpoint', source: 'ftp://x.test/feed' })).toEqual([
            "endpoint 'ftp://x.test/feed' must be an http(s) URL",
        ]);
        for (const host of ['http://localhost:8080/feed', 'http://127.0.0.1/feed', 'http://[::1]/feed']) {
            expect(errorsOf({ platform: 'xhs', botProfile: '', mode: 'endpoint', source: host })).toEqual([
                `endpoint '${host}' must not target a loopback host`,
            ]);
        }
    });

    it('builds the probeOnly body from a validated payload', () => {
        const payload = { plans: { xhs: 'plans/xhs.json' } };
        expect(probePayload(payload, 'xhs')).toEqual({
            plans: { xhs: 'plans/xhs.json' },
            probeOnly: true,
            platform: 'xhs',
        });
    });
});

describe('collector cadence and platform attribution (0561 review #1)', () => {
    it('attributes a succeeded Bot Fetch run through its platforms list', () => {
        const overview = collectorCards({
            sources: { plans: { xhs: 'plans/xhs.json' } },
            bots: [{ name: 'xhs', expiresAt: null }],
            accounts: [{ platform: 'xhs', handle: 'robin' }],
            recentRuns: [
                run({ runId: 'readback-9', status: 'succeeded', platforms: ['xhs', 'juejin'] }),
                run({ runId: 'readback-8', platforms: ['juejin'], failedStep: 'fetch:juejin:robin' }),
            ],
            now: NOW,
        });
        const card = overview.cards.find((candidate) => candidate.platform === 'xhs');
        expect(card?.lastRun).toEqual({ runId: 'readback-9', status: 'succeeded' });
        expect(card?.traceRunId).toBe('readback-9');
    });

    it('carries the configured cadence onto the card and through the draft round-trip', () => {
        const overview = collectorCards({
            sources: { plans: { xhs: 'plans/xhs.json' }, cadence: { xhs: 'daily 09:00' } },
            bots: [],
            accounts: [],
            recentRuns: [],
            platforms: ['xhs', 'juejin'],
            now: NOW,
        });
        expect(overview.cards.find((card) => card.platform === 'xhs')?.cadence).toBe('daily 09:00');
        expect(overview.cards.find((card) => card.platform === 'juejin')?.cadence).toBeNull();

        const draft = collectorDraft('xhs', { plans: { xhs: 'plans/xhs.json' }, cadence: { xhs: 'daily 09:00' } });
        expect(draft.cadence).toBe('daily 09:00');
        expect(validateCollectorDraft({ ...draft, cadence: ' weekly ' }, {})).toEqual({
            ok: true,
            payload: { plans: { xhs: 'plans/xhs.json' }, cadence: { xhs: 'weekly' } },
        });
        expect(
            validateCollectorDraft(
                { ...draft, cadence: '' },
                { plans: { xhs: 'plans/xhs.json' }, cadence: { xhs: 'daily' } },
            ),
        ).toEqual({ ok: true, payload: { plans: { xhs: 'plans/xhs.json' } } });
        expect(validateCollectorDraft({ ...draft, cadence: 'x'.repeat(61) }, {}).ok).toBe(false);
    });
});
