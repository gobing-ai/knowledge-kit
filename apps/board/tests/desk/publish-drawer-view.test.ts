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
import type { DeskChannelRow } from '../../src/desk/client';
import {
    channelBadgeLabel,
    DEFAULT_PLATFORM_CHOICES,
    launchPayload,
    modeOptions,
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
        expect(launchPayload(selection())).toEqual({ id: 'item-1', channels: 'xhs', live: false });
        expect(launchPayload(selection({ mode: 'live', channels: ['xhs', 'wechatmp'] }))).toEqual({
            id: 'item-1',
            channels: 'xhs,wechatmp',
            live: true,
        });
        expect(launchPayload(selection({ mode: 'draft' }))).toEqual({ id: 'item-1', channels: 'xhs', live: false });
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
        expect(studio).toContain('<PublishDrawer');
        expect(studio).toContain('productions={productions}');
        // A recorded receipt is a link to its Spur run, not a bare id.
        const drawer = readFileSync(join(root, 'src/desk/publish-drawer.tsx'), 'utf8');
        expect(drawer).toContain('href={props.client.runUrl(receipt.runId)}');
        // The catalog is read once per client, never again on every selector change.
        expect(insights).not.toContain('[client, platform]');
    });
});
