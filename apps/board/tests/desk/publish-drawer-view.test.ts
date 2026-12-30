/**
 * G867 R4 — the Publish drawer's view/state helpers and the dynamic platform selector.
 *
 * The drawer itself is kit-based JSX (the host UI kit is a types-only module, so it cannot be loaded
 * by `bun test`); every decision it makes lives here as a pure function and is asserted directly.
 *
 * Failure list first:
 * 1. `live` is launchable while the operator has selected no channel (or while a channel is not
 *    ready) — a live post cannot be undone, so the rule must be structural;
 * 2. the drawer launches with the wrong payload: `live: true` for a dummy/draft run, or a channels
 *    string built from unselected rows;
 * 3. the platform selector falls back to a hardcoded six-name list, or offers `wechat` instead of the
 *    canonical `wechatmp`;
 * 4. a locked action plane leaves a mutating control enabled;
 * 5. the receipt list shows every production instead of the publish receipts, or loses their paths.
 */
import { describe, expect, it } from 'bun:test';
import type { ArtworkStatusEvidence } from '../../src/contracts';
import type { DeskChannelRow } from '../../src/desk/client';
import {
    artworkNextActionLabel,
    artworkRetryLabel,
    artworkStateLabel,
    artworkStateTone,
    artworkStatusRow,
    buildPublishDagNodes,
    canLaunchPublish,
    channelBadgeLabel,
    DEFAULT_PLATFORM_CHOICES,
    defaultPresetForFormat,
    filterChannelsByPreset,
    formatArtworkAge,
    groupChannelsByTier,
    isSafePublicUrl,
    launchPayload,
    modeOptions,
    PUBLISH_DAG_NODE_IDS,
    type PublishSelection,
    platformChoices,
    publishReceipts,
    readyChannels,
    selectionValid,
} from '../../src/desk/publish-drawer-view';

function channel(overrides: Partial<DeskChannelRow> & { platform: string }): DeskChannelRow {
    return {
        plugin: `${overrides.platform}-pub`,
        defaultProfile: 'note',
        profiles: ['note'],
        bot: { name: overrides.platform, exists: true, loggedIn: true, checkedAt: '2026-12-07T00:00:00Z' },
        readiness: { status: 'ready' },
        ...overrides,
    };
}

const selection = (overrides: Partial<PublishSelection> = {}): PublishSelection => ({
    itemId: 'item-1',
    mode: 'dummy',
    channels: ['xhs'],
    ...overrides,
});

describe('publish modes (G867 R4)', () => {
    it('offers dummy first as the default and keeps the three modes', () => {
        expect(modeOptions()).toEqual(['dummy', 'draft', 'live']);
        expect(modeOptions()[0]).toBe('dummy');
    });

    it('refuses a launch with no channel, and refuses live unless every selected channel is ready', () => {
        expect(selectionValid(selection({ channels: [] }), [channel({ platform: 'xhs' })])).toBe(false);
        expect(selectionValid(selection(), [channel({ platform: 'xhs' })])).toBe(true);
        // A ready channel is required for live; a needs-login or unavailable one blocks it.
        expect(
            selectionValid(selection({ mode: 'live' }), [
                channel({ platform: 'xhs', readiness: { status: 'needs-login', reason: 'no profile' } }),
            ]),
        ).toBe(false);
        // One unready channel in the selection is enough to refuse the live run.
        expect(
            selectionValid(selection({ mode: 'live', channels: ['xhs', 'wechatmp'] }), [
                channel({ platform: 'xhs' }),
                channel({ platform: 'wechatmp', readiness: { status: 'unavailable', reason: 'token' } }),
            ]),
        ).toBe(false);
        // Draft and dummy stay available on a channel that needs a login: they cannot post publicly.
        expect(
            selectionValid(selection({ mode: 'draft' }), [
                channel({ platform: 'xhs', readiness: { status: 'needs-login' } }),
            ]),
        ).toBe(true);
    });

    it('builds the launch payload from the selection only', () => {
        expect(launchPayload(selection())).toEqual({ id: 'item-1', channels: 'xhs', mode: 'dummy', live: false });
        expect(launchPayload(selection({ mode: 'live', channels: ['xhs', 'wechatmp'] }))).toEqual({
            id: 'item-1',
            channels: 'xhs,wechatmp',
            mode: 'live',
            live: true,
        });
        expect(launchPayload(selection({ mode: 'draft' }))).toEqual({
            id: 'item-1',
            channels: 'xhs',
            mode: 'draft',
            live: false,
        });
    });
});

describe('channel rows (G867 R4)', () => {
    it('labels a readiness badge with its reason and flags a missing bot', () => {
        expect(channelBadgeLabel(channel({ platform: 'xhs' }))).toBe('xhs · ready');
        expect(
            channelBadgeLabel(channel({ platform: 'xhs', readiness: { status: 'needs-login', reason: 'expired' } })),
        ).toBe('xhs · needs-login · expired');
        expect(
            channelBadgeLabel(
                channel({
                    platform: 'juejin',
                    bot: { name: 'juejin', exists: false, loggedIn: null, checkedAt: '2026-12-07T00:00:00Z' },
                }),
            ),
        ).toBe('juejin · ready · no bot profile');
    });

    it('keeps only the ready channels for a live run', () => {
        const rows = [
            channel({ platform: 'xhs' }),
            channel({ platform: 'wechatmp', readiness: { status: 'needs-login' } }),
            channel({ platform: 'juejin', readiness: { status: 'unavailable', reason: 'no token' } }),
        ];
        expect(readyChannels(rows).map((row) => row.platform)).toEqual(['xhs']);
    });
});

describe('dynamic platform selector (G867 R4)', () => {
    it('uses the catalog it is given, and the canonical fallback while loading', () => {
        expect(platformChoices(['manual', 'wechatmp', 'xhs'])).toEqual(['manual', 'wechatmp', 'xhs']);
        expect(DEFAULT_PLATFORM_CHOICES).toEqual(['xhs', 'wechatmp', 'juejin', 'medium', 'x', 'manual']);
        expect(DEFAULT_PLATFORM_CHOICES.includes('wechat')).toBe(false);
        // An empty catalog (still loading, or every probe failed) keeps the fallback instead of an
        // empty selector.
        expect(platformChoices([])).toEqual([...DEFAULT_PLATFORM_CHOICES]);
        // A selected platform that vanished from the catalog stays selectable, so the form never
        // silently re-targets a different channel.
        expect(platformChoices(['manual', 'xhs'], 'wechatmp')).toEqual(['manual', 'xhs', 'wechatmp']);
    });
});

describe('publish receipts (G867 R4)', () => {
    it('lists only publish productions, newest first, with their recorded paths', () => {
        const receipts = publishReceipts([
            {
                kind: 'publish',
                status: 'done',
                workflowRunId: 'run-2',
                outputJson: JSON.stringify({ runId: 'run-2', status: 'launched', workDir: '/w/demo' }),
            },
            { kind: 'quality', status: 'done', workflowRunId: null, outputJson: null },
            { kind: 'publish', status: 'done', workflowRunId: null, outputJson: 'not json' },
        ]);
        expect(receipts).toHaveLength(2);
        expect(receipts[0]).toMatchObject({ runId: 'run-2', workDir: '/w/demo' });
        expect(receipts[1]).toMatchObject({ runId: null, workDir: null });
    });
});

describe('Publish Center view model (0560 R1)', () => {
    it('defaults the publish preset by output type', () => {
        expect(defaultPresetForFormat('article')).toBe('desk-article');
        expect(defaultPresetForFormat('storyboard')).toBe('desk-article');
        expect(defaultPresetForFormat('image')).toBe('desk-image');
        expect(defaultPresetForFormat('song')).toBe('desk-music');
        expect(defaultPresetForFormat('podcast')).toBe('desk-podcast');
        expect(defaultPresetForFormat('video')).toBe('desk-video');
        expect(defaultPresetForFormat(undefined)).toBe('desk-article');
        expect(defaultPresetForFormat(null)).toBe('desk-article');
        expect(defaultPresetForFormat('unknown')).toBe('desk-article');
    });

    it('filters channels to the chosen preset and annotates them with its matrix fields', () => {
        const xhs = channel({ platform: 'xhs' });
        const surfdash = channel({ platform: 'surfdash' });
        const wechat = channel({ platform: 'wechatmp' });
        expect(filterChannelsByPreset([xhs], undefined)).toEqual([]);
        expect(filterChannelsByPreset([xhs], null)).toEqual([]);

        const articlePreset = {
            targets: [
                {
                    id: 'surfdash-pub',
                    plugin: 'surfdash-pub',
                    profile: 'article',
                    variant: 'article',
                    tier: 0,
                    mode: 'draft' as const,
                    required: true,
                    transport: 'fanout' as const,
                },
            ],
        };
        const filtered = filterChannelsByPreset([xhs, surfdash, wechat], articlePreset);
        expect(filtered).toHaveLength(1);
        expect(filtered[0]).toMatchObject({
            platform: 'surfdash',
            tier: 0,
            presetMode: 'draft',
            required: true,
            transport: 'fanout',
        });

        // A target can also match by platform id, an `off` target is hidden, and browser transport
        // stays visible.
        const mixed = {
            targets: [
                {
                    id: 'xhs',
                    plugin: 'other-pub',
                    profile: null,
                    variant: null,
                    tier: 1,
                    mode: 'live' as const,
                    required: false,
                    transport: 'browser' as const,
                },
                {
                    id: 'wechatmp-pub',
                    plugin: 'wechatmp-pub',
                    profile: null,
                    variant: null,
                    tier: 2,
                    mode: 'off' as const,
                    required: false,
                    transport: 'fanout' as const,
                },
            ],
        };
        const annotated = filterChannelsByPreset([xhs, wechat], mixed);
        expect(annotated).toHaveLength(1);
        expect(annotated[0]).toMatchObject({
            platform: 'xhs',
            tier: 1,
            presetMode: 'live',
            required: false,
            transport: 'browser',
        });
    });

    it('groups preset channels into Tier 0 canonical and Tier 1-2 syndication', () => {
        const rows = [
            { platform: 'a', tier: 0 },
            { platform: 'b', tier: 1 },
            { platform: 'c', tier: 2 },
            { platform: 'd', tier: 0 },
            { platform: 'e', tier: 3 },
        ];
        const groups = groupChannelsByTier(rows);
        expect(groups.tier0.map((row) => row.platform)).toEqual(['a', 'd']);
        expect(groups.tier12.map((row) => row.platform)).toEqual(['b', 'c', 'e']);
    });

    it('blocks publication without a frozen bundle and blocks live unless every channel is ready', () => {
        const ready = channel({ platform: 'xhs' });
        const unready = channel({ platform: 'wechatmp', readiness: { status: 'needs-login' } });
        expect(canLaunchPublish('live', [ready], false)).toEqual({
            ok: false,
            reason: 'Freeze the bundle before publishing.',
        });
        expect(canLaunchPublish('draft', [ready], true)).toEqual({ ok: true });
        expect(canLaunchPublish('dummy', [unready], true)).toEqual({ ok: true });
        expect(canLaunchPublish('live', [ready], true)).toEqual({ ok: true });
        expect(canLaunchPublish('live', [], true)).toEqual({ ok: false, reason: 'Select at least one channel.' });
        expect(canLaunchPublish('live', [ready, unready], true)).toEqual({
            ok: false,
            reason: 'Live mode needs every selected channel ready: wechatmp',
        });
    });

    it('accepts only public http(s) URLs as clickable receipt links', () => {
        expect(isSafePublicUrl('https://example.com/post-1')).toBe(true);
        expect(isSafePublicUrl('http://example.com/post-1')).toBe(true);
        expect(isSafePublicUrl('https://sub.example.com/a?b=1')).toBe(true);
        expect(isSafePublicUrl('http://localhost:4319/x')).toBe(false);
        expect(isSafePublicUrl('https://localhost/x')).toBe(false);
        expect(isSafePublicUrl('http://127.0.0.1:4319/x')).toBe(false);
        expect(isSafePublicUrl('http://[::1]:4319/x')).toBe(false);
        expect(isSafePublicUrl('file:///tmp/x')).toBe(false);
        expect(isSafePublicUrl('javascript:alert(1)')).toBe(false);
        expect(isSafePublicUrl('not a url')).toBe(false);
        expect(isSafePublicUrl('')).toBe(false);
    });

    it('projects the nine-node kk-publish DAG strip with pending nodes and per-step states', () => {
        expect(PUBLISH_DAG_NODE_IDS).toEqual([
            'plan',
            'check',
            'send-confirm',
            'send',
            'send-retry',
            'diagnose',
            'repair',
            'settle',
            'report',
        ]);
        const empty = buildPublishDagNodes();
        expect(empty).toHaveLength(9);
        expect(empty.map((node) => node.id)).toEqual([...PUBLISH_DAG_NODE_IDS]);
        expect(empty.map((node) => node.index)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
        expect(empty.every((node) => node.state === 'pending')).toBe(true);
        expect(buildPublishDagNodes(null).every((node) => node.state === 'pending')).toBe(true);

        const detail = {
            timeline: [
                { id: 'plan', status: 'succeeded' as const, artifacts: [] },
                { id: 'publish-check', status: 'succeeded' as const, artifacts: [] },
                { id: 'send-confirm', status: 'paused' as const, artifacts: [] },
                { id: 'publish-send', status: 'succeeded' as const, artifacts: [] },
                { id: 'send-retry', status: 'running' as const, artifacts: [] },
                { id: 'settle', status: 'failed' as const, artifacts: [] },
                { id: 'diagnose', status: 'skipped' as const, artifacts: [] },
                { id: 'publish-report', status: 'succeeded' as const, artifacts: [] },
            ],
        };
        const states = Object.fromEntries(buildPublishDagNodes(detail).map((node) => [node.id, node.state]));
        expect(states).toEqual({
            plan: 'succeeded',
            check: 'succeeded',
            'send-confirm': 'paused',
            send: 'succeeded',
            'send-retry': 'running',
            diagnose: 'skipped',
            repair: 'pending',
            settle: 'failed',
            report: 'succeeded',
        });
    });

    it('derives the send node from per-target publish receipts when no send step exists', () => {
        const sendState = (timeline: { id: string; status: 'succeeded' | 'failed' | 'running' | 'skipped' }[]) =>
            buildPublishDagNodes({
                timeline: timeline.map((step) => ({ ...step, artifacts: [] })),
            }).find((node) => node.id === 'send')?.state;
        expect(sendState([{ id: 'publish:surfdash-pub', status: 'succeeded' }])).toBe('succeeded');
        expect(
            sendState([
                { id: 'publish:surfdash-pub', status: 'succeeded' },
                { id: 'publish:xhs-pub', status: 'succeeded' },
            ]),
        ).toBe('succeeded');
        expect(
            sendState([
                { id: 'publish:surfdash-pub', status: 'succeeded' },
                { id: 'publish:xhs-pub', status: 'failed' },
            ]),
        ).toBe('failed');
        expect(sendState([{ id: 'publish:xhs-pub', status: 'running' }])).toBe('running');
        expect(sendState([{ id: 'publish:xhs-pub', status: 'skipped' }])).toBe('pending');
    });
});

describe('drawer wiring (G867 R4)', () => {
    it('keeps the Studio wiring free of a hardcoded platform enum', async () => {
        const { readFileSync } = await import('node:fs');
        const { join } = await import('node:path');
        const root = join(import.meta.dir, '../..');
        const insights = readFileSync(join(root, 'src/desk/voice-insights.tsx'), 'utf8');
        // The retired enum literal must not come back; the selector maps over `platforms`.
        expect(insights).not.toContain("'wechat', 'juejin'");
        expect(insights).toContain('platformChoices');
        expect(insights).toContain('platforms.map');
        const studio = readFileSync(join(root, 'src/desk/studio-panel.tsx'), 'utf8');
        // 0560: Studio no longer mounts the duplicate PublishDrawer; its header links to the
        // consolidated Publish Center instead.
        expect(studio).not.toContain('<PublishDrawer');
        expect(studio).toContain("tab: 'publish'");
        expect(studio).toContain('kk-desk-publish-link');
        const center = readFileSync(join(root, 'src/desk/publish-center.tsx'), 'utf8');
        expect(center).toContain('buildPublishDagNodes');
        expect(center).toContain('canLaunchPublish');
        expect(center).toContain('isSafePublicUrl');
        expect(center).toContain('client.retryRun');
        expect(center).toContain('client.refreshBot');
        // The catalog is read once per client, never again on every selector change.
        expect(insights).not.toContain('[client, platform]');
    });
});

describe('artwork delivery status view (0579)', () => {
    const view = (overrides: Partial<ArtworkStatusEvidence> = {}): ArtworkStatusEvidence => ({
        schemaVersion: 1,
        source: 'record',
        state: 'partial',
        retryState: 'retryable',
        nextAction: 'reconcile-artwork',
        reasons: [{ group: 'cover', asset: 'cover', reason: 'pending' }],
        reason: 'pending',
        requested: { cover: true, social: true, cards: 6 },
        accepted: 1,
        withheld: 7,
        attempt: 1,
        maxAttempts: 3,
        ageMs: 120_000,
        updatedAt: '2026-12-29T00:00:00.000Z',
        dueAt: '2026-12-29T00:15:00.000Z',
        parentRunId: 'parent-1',
        bundleDigest: 'd'.repeat(64),
        reviewerRevision: 'rev-1',
        deliveryIdentity: null,
        ...overrides,
    });

    it('formats age and state labels across every effective state', () => {
        expect(formatArtworkAge(null)).toBe('unknown');
        expect(formatArtworkAge(-1)).toBe('unknown');
        expect(formatArtworkAge(5_000)).toBe('5s ago');
        expect(formatArtworkAge(120_000)).toBe('2m ago');
        expect(formatArtworkAge(7_200_000)).toBe('2h ago');
        expect(formatArtworkAge(172_800_000)).toBe('2d ago');
        expect(artworkStateLabel(view({ source: 'missing', state: 'unknown' }))).toBe(
            'unknown (missing legacy record)',
        );
        expect(artworkStateLabel(view({ source: 'invalid', state: 'unknown' }))).toBe('unknown (invalid record)');
        expect(artworkStateLabel(view())).toBe('partial');
        expect(artworkStateTone(view({ state: 'complete' }))).toBe('success');
        expect(artworkStateTone(view({ state: 'partial' }))).toBe('warning');
        expect(artworkStateTone(view({ state: 'verifying' }))).toBe('warning');
        expect(artworkStateTone(view({ state: 'exhausted' }))).toBe('error');
        expect(artworkStateTone(view({ state: 'unknown' }))).toBe('neutral');
    });

    it('labels next action and retry state', () => {
        expect(artworkNextActionLabel('reconcile-artwork')).toBe('reconcile artwork');
        expect(artworkNextActionLabel('verify-artwork')).toBe('verify artwork');
        expect(artworkNextActionLabel('operator-action')).toBe('operator action');
        expect(artworkNextActionLabel('none')).toBe('none');
        expect(artworkRetryLabel({ retryState: 'retryable', attempt: 1, maxAttempts: 3 })).toBe(
            'retryable · attempt 1/3',
        );
        expect(artworkRetryLabel({ retryState: 'exhausted', attempt: 3, maxAttempts: 3 })).toBe(
            'exhausted · attempt 3/3',
        );
        expect(artworkRetryLabel({ retryState: 'none', attempt: 0, maxAttempts: 3 })).toBe('no retry needed');
        expect(artworkRetryLabel({ retryState: 'unknown', attempt: 0, maxAttempts: 3 })).toBe('retry unknown');
    });

    it('builds the partial row with reasons, next action, age, retry and accepted counts', () => {
        const row = artworkStatusRow(view());
        expect(row).toMatchObject({
            state: 'partial',
            stateLabel: 'partial',
            tone: 'warning',
            nextAction: 'reconcile-artwork',
            nextActionLabel: 'reconcile artwork',
            ageLabel: '2m ago',
            retryLabel: 'retryable · attempt 1/3',
            dueLabel: '2026-12-29T00:15:00.000Z',
            reasons: ['cover/cover: pending'],
            acceptedLabel: '1 accepted · 7 withheld · 6 card(s) requested',
        });
        const complete = artworkStatusRow(
            view({
                state: 'complete',
                retryState: 'none',
                nextAction: 'none',
                reasons: [],
                reason: null,
                dueAt: null,
                accepted: 8,
                withheld: 0,
            }),
        );
        expect(complete).toMatchObject({
            stateLabel: 'complete',
            tone: 'success',
            nextActionLabel: 'none',
            retryLabel: 'no retry needed',
            dueLabel: 'none',
            reasons: [],
        });
    });
});
