import { Badge, Button, Card, CardBody, Diagnostic, Loading } from '@gobing-ai/spur/board/ui';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
    DeskChannelRow,
    DeskClient,
    DeskProductionRow,
    DeskPublishPresetRow,
    DeskPublishReceiptSummary,
    DeskRunDetail,
} from './client';
import {
    artworkStatusRow,
    buildPublishDagNodes,
    canLaunchPublish,
    channelBadgeLabel,
    defaultPresetForFormat,
    filterChannelsByPreset,
    groupChannelsByTier,
    isSafePublicUrl,
    launchPayload,
    modeOptions,
    type PresetChannelRow,
    type PublishDagNodeState,
    type PublishMode,
} from './publish-drawer-view';
import type { MutationResult } from './studio-panel';
import { type DeskViewItem, formatDeskHash, OUTPUT_TYPE_LABELS, outputTypeOf } from './view';

/**
 * Consolidated Publish Center (G87 R1/R2, task 0560) — the `publish` tab's console.
 *
 * Anchored to `docs/design/prototypes/kk-desk/publish-center.html`: the Freeze Gate card
 * (`4-publish/bundle.json`), the format-filtered Tier 0 / Tier 1-2 channel matrix with live bot
 * readiness, the Rehearsal | Draft | Live selector gated by `canLaunchPublish`, the nine-node
 * `kk-publish` DAG strip and the per-channel delivery receipts table. Every business rule lives in
 * `publish-drawer-view.ts` (kit-free, unit-tested); every request goes through the lone HTTP seam
 * `./client.ts`; every mutation goes through the shell's guarded `run` (lock mapping + refresh).
 *
 * Live is never launchable without a frozen bundle and every selected channel `ready`: the backend
 * still enforces its own live gate and ADR-022's `send-confirm` pause, this is the visible guard.
 */

/** What the Publish Center needs from the shell. */
export interface PublishCenterProps {
    /** The selected item (remounted by id, so no state leaks between items). */
    item: DeskViewItem;
    client: DeskClient;
    /** True when the action plane is locked (every mutating control disables). */
    disabled: boolean;
    /** Execute one guarded mutation through the shell (lock mapping + refresh). */
    run: (action: () => Promise<MutationResult>, okMessage: string) => Promise<boolean>;
}

type DeskItemDetail = Awaited<ReturnType<DeskClient['item']>>;

const MODE_BUTTON_LABELS: Record<PublishMode, string> = {
    dummy: 'Rehearsal (--dummy)',
    draft: 'Draft (Safe)',
    live: 'Live (Public)',
};

const MODE_LABELS: Record<PublishMode, string> = { dummy: 'Rehearsal', draft: 'Draft', live: 'Live' };

const MODE_ALERTS: Record<PublishMode, string> = {
    dummy: 'Rehearsal (--dummy): validates plan, variants, and channel probes without spawning any publish plugin.',
    draft: 'Draft mode: creates platform drafts without public posting. Switch to Live only when every selected bot is green.',
    live: 'Live public dispatch: posts publicly and cannot be undone. Every selected channel must report ready and send-confirm HITL will pause before sending.',
};

const DAG_STATE_GLYPH: Record<PublishDagNodeState, string> = {
    pending: '—',
    running: '…',
    paused: '⏸',
    succeeded: '✓',
    failed: '✗',
    skipped: '↷',
};

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

function readinessVariant(status: DeskChannelRow['readiness']['status']): 'success' | 'warning' | 'error' | 'neutral' {
    if (status === 'ready') return 'success';
    if (status === 'needs-login') return 'warning';
    if (status === 'unavailable') return 'error';
    return 'neutral';
}

function safetyVariant(status: 'pass' | 'escalate' | 'exclude' | undefined): 'success' | 'warning' | 'neutral' {
    if (status === 'pass') return 'success';
    if (status === 'escalate' || status === 'exclude') return 'warning';
    return 'neutral';
}

function receiptStatusVariant(status: DeskPublishReceiptSummary['status']): 'success' | 'error' | 'warning' {
    if (status === 'succeeded') return 'success';
    if (status === 'failed') return 'error';
    return 'warning';
}

function receiptEffectVariant(effect: DeskPublishReceiptSummary['effect']): 'success' | 'warning' | 'neutral' {
    if (effect === 'confirmed') return 'success';
    if (effect === 'unknown') return 'warning';
    return 'neutral';
}

function readinessDotClass(status: DeskChannelRow['readiness']['status']): string {
    if (status === 'ready') return 'kk-desk-status-success';
    if (status === 'needs-login') return 'kk-desk-status-warning';
    if (status === 'unavailable') return 'kk-desk-status-error';
    return 'kk-desk-status-muted';
}

/** `9f4e8b2a…12ab` — the prototype's short digest form. */
function shortDigest(sha256: string | undefined): string {
    if (sha256 === undefined || sha256.length <= 12) return sha256 === undefined || sha256 === '' ? 'unknown' : sha256;
    return `${sha256.slice(0, 8)}…${sha256.slice(-4)}`;
}

/** One tier group of the channel matrix (renders nothing for an empty tier). */
function ChannelTier(props: {
    label: string;
    channels: readonly PresetChannelRow[];
    selected: readonly string[];
    disabled: boolean;
    busy: string | null;
    onToggle: (platform: string) => void;
    onRefresh: (channel: DeskChannelRow) => void;
}) {
    if (props.channels.length === 0) return null;
    return (
        <section className="kk-desk-publish-tier" aria-label={props.label}>
            <div className="kk-desk-publish-row">
                <h5>{props.label}</h5>
                <Badge variant="neutral" size="xs" className="badge-soft font-mono">
                    {props.channels.length} target(s)
                </Badge>
            </div>
            <ul className="kk-desk-publish-channels">
                {props.channels.map((channel) => (
                    <li
                        key={channel.platform}
                        className="kk-desk-publish-channel"
                        data-testid="publish-channel"
                        data-platform={channel.platform}
                    >
                        <label>
                            <input
                                type="checkbox"
                                className="checkbox checkbox-xs checkbox-primary"
                                checked={props.selected.includes(channel.platform)}
                                onChange={() => props.onToggle(channel.platform)}
                                aria-label={`Publish to ${channel.platform}`}
                            />
                            <span className="kk-desk-pubchan-body">
                                <span className="kk-desk-pubchan-head">
                                    <code className="kk-desk-pubchan-plugin">{channel.plugin}</code>
                                    <Badge variant="neutral" size="xs" className="badge-soft font-mono">
                                        {channel.transport}
                                    </Badge>
                                    <Badge variant="neutral" size="xs" className="badge-soft font-mono">
                                        {`preset: ${channel.presetMode}`}
                                    </Badge>
                                    {channel.required ? (
                                        <Badge variant="primary" size="xs" className="badge-soft">
                                            required
                                        </Badge>
                                    ) : null}
                                </span>
                                <span className="kk-desk-hint">
                                    {channel.profiles.length > 0
                                        ? channel.profiles.join(', ')
                                        : channel.defaultProfile === ''
                                          ? '—'
                                          : channel.defaultProfile}
                                </span>
                            </span>
                        </label>
                        <div className="kk-desk-pubchan-actions">
                            <span className="kk-desk-pubchan-status">
                                <span
                                    className={`status ${readinessDotClass(channel.readiness.status)}`}
                                    aria-hidden="true"
                                />
                                <Badge
                                    variant={readinessVariant(channel.readiness.status)}
                                    size="xs"
                                    className="badge-soft font-mono"
                                >
                                    {channelBadgeLabel(channel)}
                                </Badge>
                            </span>
                            {channel.bot === null ? null : (
                                <Button
                                    variant="outline"
                                    size="xs"
                                    data-testid="publish-refresh-bot"
                                    data-bot={channel.bot.name}
                                    disabled={props.disabled || props.busy !== null}
                                    loading={props.busy === channel.bot.name}
                                    onClick={() => props.onRefresh(channel)}
                                >
                                    Refresh bot
                                </Button>
                            )}
                        </div>
                    </li>
                ))}
            </ul>
        </section>
    );
}

/** The consolidated Publish Center console for one item. */
export function PublishCenter(props: PublishCenterProps) {
    const [detail, setDetail] = useState<DeskItemDetail | null>(null);
    const [detailError, setDetailError] = useState<string | null>(null);
    const [channels, setChannels] = useState<DeskChannelRow[] | null>(null);
    const [presets, setPresets] = useState<DeskPublishPresetRow[]>([]);
    const [catalogError, setCatalogError] = useState<string | null>(null);
    const [presetName, setPresetName] = useState('');
    const [mode, setMode] = useState<PublishMode>('draft');
    // `null` means "the preset's ready channels": an explicit toggle materializes the list.
    const [selected, setSelected] = useState<string[] | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const [runDetail, setRunDetail] = useState<DeskRunDetail | null>(null);

    const loadDetail = useCallback(async (): Promise<void> => {
        try {
            setDetail(await props.client.item(props.item.id));
            setDetailError(null);
        } catch (cause) {
            setDetailError(messageOf(cause));
        }
    }, [props.client, props.item.id]);

    const loadCatalog = useCallback(async (): Promise<void> => {
        try {
            const catalog = await props.client.channels();
            setChannels(catalog.channels);
            setPresets(catalog.presets ?? []);
            setCatalogError(null);
        } catch (cause) {
            setChannels(null);
            setCatalogError(messageOf(cause));
        }
    }, [props.client]);

    useEffect(() => {
        void loadDetail();
        void loadCatalog();
    }, [loadDetail, loadCatalog]);

    const bundle = detail?.publishSummary?.bundle;
    const artwork = detail?.publishSummary?.artwork;
    const artworkRow = artwork === undefined ? null : artworkStatusRow(artwork);
    const receipts = useMemo<DeskPublishReceiptSummary[]>(
        () => detail?.publishSummary?.receipts ?? [],
        [detail?.publishSummary?.receipts],
    );
    const retryableReceipts = useMemo(
        () => receipts.filter((receipt) => receipt.status === 'failed' && receipt.effect === 'none'),
        [receipts],
    );
    const publishRunId = useMemo(() => {
        const fromRuns = (detail?.workflowRuns ?? []).find((run) => run.kind === 'publish')?.runId;
        if (fromRuns !== undefined) return fromRuns;
        const fromProduction = (detail?.productions ?? []).find(
            (production: DeskProductionRow) =>
                production.kind === 'publish' &&
                production.workflowRunId !== null &&
                production.workflowRunId !== undefined,
        );
        return fromProduction?.workflowRunId ?? undefined;
    }, [detail]);

    useEffect(() => {
        if (publishRunId === undefined) {
            setRunDetail(null);
            return;
        }
        let cancelled = false;
        props.client.runArtifacts(publishRunId).then(
            (result) => {
                if (!cancelled) setRunDetail(result);
            },
            () => {
                if (!cancelled) setRunDetail(null);
            },
        );
        return () => {
            cancelled = true;
        };
    }, [props.client, publishRunId]);

    const resolvedPresetName = useMemo(() => {
        if (presets.length === 0) return presetName;
        if (presetName !== '' && presets.some((preset) => preset.name === presetName)) return presetName;
        const preferred = defaultPresetForFormat(props.item.outputType);
        if (presets.some((preset) => preset.name === preferred)) return preferred;
        return presets[0]?.name ?? '';
    }, [presets, presetName, props.item.outputType]);
    const activePreset = useMemo(
        () => presets.find((preset) => preset.name === resolvedPresetName),
        [presets, resolvedPresetName],
    );

    const presetChannels = useMemo(
        () => filterChannelsByPreset(channels ?? [], activePreset),
        [channels, activePreset],
    );
    const groups = useMemo(() => groupChannelsByTier(presetChannels), [presetChannels]);
    const defaultSelection = useMemo(
        () =>
            presetChannels.filter((channel) => channel.readiness.status === 'ready').map((channel) => channel.platform),
        [presetChannels],
    );
    const selectedPlatforms = selected ?? defaultSelection;
    const selectedRows = presetChannels.filter((channel) => selectedPlatforms.includes(channel.platform));
    const unreadySelected = selectedRows.filter((channel) => channel.readiness.status !== 'ready').length;
    const bundleExists = bundle?.exists === true;
    const gate = canLaunchPublish(mode, selectedRows, bundleExists);
    const dagNodes = useMemo(() => buildPublishDagNodes(runDetail), [runDetail]);

    const reload = useCallback(async (): Promise<void> => {
        await Promise.all([loadDetail(), loadCatalog()]);
    }, [loadDetail, loadCatalog]);

    const toggleChannel = (platform: string): void => {
        setSelected((prior) => {
            const base = prior ?? defaultSelection;
            return base.includes(platform) ? base.filter((entry) => entry !== platform) : [...base, platform];
        });
    };

    const freeze = async (): Promise<void> => {
        const ok = await props.run(() => props.client.post('freeze', { id: props.item.id }), 'article frozen');
        if (ok) await reload();
    };

    const exportBundle = async (): Promise<void> => {
        const ok = await props.run(() => props.client.post('export', { id: props.item.id }), 'exported locally');
        if (ok) await loadDetail();
    };

    const refreshBot = async (channel: DeskChannelRow): Promise<void> => {
        const name = channel.bot?.name;
        if (name === undefined) return;
        setBusy(name);
        try {
            const ok = await props.run(() => props.client.refreshBot(name), `re-probed ${name}`);
            if (ok) await reload();
        } finally {
            setBusy(null);
        }
    };

    const launch = async (): Promise<void> => {
        const tokens = [...new Set(selectedRows.map((row) => row.plugin))];
        const payload = launchPayload({ itemId: props.item.id, mode, channels: tokens });
        const ok = await props.run(
            () =>
                props.client.publish({
                    ...payload,
                    ...(resolvedPresetName === '' ? {} : { preset: resolvedPresetName }),
                }),
            `${MODE_LABELS[mode].toLowerCase()} publish launched`,
        );
        if (ok) await loadDetail();
    };

    const retry = async (target: string): Promise<void> => {
        if (publishRunId === undefined) return;
        setBusy(`retry:${target}`);
        try {
            const ok = await props.run(
                () => props.client.retryRun(publishRunId, target),
                `retried ${target} (effect: none)`,
            );
            if (ok) await loadDetail();
        } finally {
            setBusy(null);
        }
    };

    const retryFailed = async (): Promise<void> => {
        if (publishRunId === undefined || retryableReceipts.length === 0) return;
        setBusy('retry:all');
        try {
            const ok = await props.run(async () => {
                for (const receipt of retryableReceipts) {
                    const result = await props.client.retryRun(publishRunId, receipt.target);
                    if (!result.ok) return result;
                }
                return { ok: true };
            }, 'retried failed targets (effect: none)');
            if (ok) await loadDetail();
        } finally {
            setBusy(null);
        }
    };

    const inspectHref =
        publishRunId === undefined ? undefined : formatDeskHash({ tab: 'inspector', runId: publishRunId });

    return (
        <section className="kk-desk-publish" aria-label="Publish Center console" data-testid="publish-center">
            <Card
                variant="bordered"
                className={`card-border bg-base-100 shadow-sm kk-desk-publish-card kk-desk-publish-freeze-card ${bundleExists ? 'is-frozen' : 'is-unfrozen'}`}
                data-testid="publish-freeze-gate"
            >
                <CardBody>
                    <div className="kk-desk-publish-freeze-top">
                        <div className="kk-desk-publish-freeze-head">
                            <h4>{props.item.title === '' ? '(untitled)' : props.item.title}</h4>
                            <Badge variant="primary" size="xs" className="badge-soft">
                                {OUTPUT_TYPE_LABELS[outputTypeOf(props.item)]}
                            </Badge>
                        </div>
                        <div className="kk-desk-publish-actions">
                            <Button
                                variant={bundleExists ? 'outline' : 'primary'}
                                size="xs"
                                data-testid="publish-freeze"
                                disabled={props.disabled}
                                onClick={() => void freeze()}
                            >
                                {bundleExists ? 'Re-freeze Bundle' : 'Freeze Bundle'}
                            </Button>
                            <Button
                                variant="outline"
                                size="xs"
                                data-testid="publish-export"
                                disabled={props.disabled}
                                onClick={() => void exportBundle()}
                            >
                                Export Local Bundle
                            </Button>
                        </div>
                    </div>
                    {detail === null && detailError === null ? <Loading size="xs" /> : null}
                    {detailError === null ? null : (
                        <Diagnostic tone="error" title="The item detail could not be read" detail={detailError} />
                    )}
                    <div className="kk-desk-publish-badges">
                        <span className="kk-desk-pubchan-status">
                            <span
                                className={`status ${bundleExists ? 'kk-desk-status-success' : 'kk-desk-status-warning'}`}
                                aria-hidden="true"
                            />
                            <Badge
                                variant={bundleExists ? 'success' : 'warning'}
                                size="xs"
                                className="badge-soft font-mono"
                                data-testid="publish-bundle-state"
                            >
                                {bundleExists
                                    ? `FROZEN · sha256: ${shortDigest(bundle?.sha256)}`
                                    : 'UNFROZEN · no 4-publish/bundle.json'}
                            </Badge>
                        </span>
                        {bundleExists ? (
                            <Badge
                                variant={safetyVariant(bundle?.safetyStatus)}
                                size="xs"
                                className="badge-soft font-mono"
                                data-testid="publish-safety"
                            >
                                {`Safety: ${(bundle?.safetyStatus ?? 'not recorded').toUpperCase()}`}
                            </Badge>
                        ) : null}
                        <code className="kk-desk-publish-path font-mono">
                            {bundle?.path ?? '4-publish/bundle.json'}
                        </code>
                        <span className="kk-desk-publish-variants">
                            <span className="kk-desk-hint">Variants:</span>
                            {(bundle?.variants ?? []).length === 0 ? (
                                <Badge variant="neutral" size="xs" className="badge-soft font-mono">
                                    none
                                </Badge>
                            ) : (
                                (bundle?.variants ?? []).map((variant, index) => (
                                    <Badge
                                        key={variant}
                                        variant={index === 0 ? 'neutral' : 'success'}
                                        size="xs"
                                        className="badge-soft font-mono"
                                    >
                                        {variant}
                                    </Badge>
                                ))
                            )}
                        </span>
                    </div>
                </CardBody>
            </Card>

            {artwork === undefined || artworkRow === null ? null : (
                <Card
                    variant="bordered"
                    className="card-border bg-base-100 shadow-sm kk-desk-publish-card"
                    data-testid="publish-artwork"
                >
                    <CardBody>
                        <div className="kk-desk-publish-row">
                            <h4>Artwork Delivery</h4>
                            <Badge
                                variant={artworkRow.tone}
                                size="xs"
                                className="badge-soft font-mono"
                                data-testid="publish-artwork-state"
                                data-state={artworkRow.state}
                            >
                                {artworkRow.stateLabel}
                            </Badge>
                        </div>
                        <div className="flex flex-wrap gap-3 text-sm">
                            <span data-testid="publish-artwork-next">next action: {artworkRow.nextActionLabel}</span>
                            <span data-testid="publish-artwork-age">age: {artworkRow.ageLabel}</span>
                            <span data-testid="publish-artwork-retry">{artworkRow.retryLabel}</span>
                            <span data-testid="publish-artwork-accepted">{artworkRow.acceptedLabel}</span>
                        </div>
                        {artworkRow.reasons.length === 0 ? (
                            <p className="kk-desk-hint">No withheld artwork.</p>
                        ) : (
                            <ul className="kk-desk-hint" data-testid="publish-artwork-reasons">
                                {artworkRow.reasons.map((reason) => (
                                    <li key={reason}>{reason}</li>
                                ))}
                            </ul>
                        )}
                        <p className="kk-desk-hint" data-testid="publish-artwork-due">
                            due {artworkRow.dueLabel} ·{' '}
                            {artwork?.deliveryIdentity?.episodeIdentity?.title ?? 'identity unknown'}
                        </p>
                    </CardBody>
                </Card>
            )}

            <div className="kk-desk-publish-body">
                <Card
                    variant="bordered"
                    className="card-border bg-base-100 shadow-sm kk-desk-publish-card"
                    data-testid="publish-channel-matrix"
                >
                    <CardBody>
                        <div className="kk-desk-publish-row kk-desk-publish-matrix-head">
                            <div>
                                <h4>Format-Filtered Channel Matrix &amp; Bot Readiness</h4>
                                <p className="kk-desk-hint">
                                    Only channels compatible with the selected publish preset &amp; format are shown.
                                </p>
                            </div>
                            <div className="kk-desk-publish-presetbar">
                                <label>
                                    <span>Preset</span>
                                    <select
                                        className="select select-sm"
                                        aria-label="Publish preset"
                                        value={resolvedPresetName}
                                        disabled={presets.length === 0}
                                        onChange={(event) => {
                                            setPresetName(event.target.value);
                                            setSelected(null);
                                        }}
                                    >
                                        {presets.map((preset) => (
                                            <option key={preset.name} value={preset.name}>
                                                {preset.name}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                                {channels === null ? null : (
                                    <Badge
                                        variant="neutral"
                                        size="xs"
                                        className="badge-soft font-mono kk-desk-badge-nowrap"
                                        data-testid="publish-channel-count"
                                    >
                                        {`${presetChannels.length} shown · ${Math.max(0, channels.length - presetChannels.length)} hidden`}
                                    </Badge>
                                )}
                            </div>
                        </div>
                        {catalogError === null ? null : (
                            <Diagnostic
                                title="Channel readiness could not be read"
                                detail={catalogError}
                                code="board.reader.unavailable"
                            />
                        )}
                        {channels === null && catalogError === null ? (
                            <p className="kk-board-state">loading channels…</p>
                        ) : null}
                        {channels !== null && presetChannels.length === 0 ? (
                            <p className="kk-desk-hint">No installed channel matches this preset.</p>
                        ) : null}
                        {presetChannels.length === 0 ? null : (
                            <div className="kk-desk-publish-selbar">
                                <span className="kk-desk-hint font-mono">
                                    {`${selectedRows.length} of ${presetChannels.length} selected`}
                                </span>
                                <div className="kk-desk-actions">
                                    <Button variant="ghost" size="xs" onClick={() => setSelected(defaultSelection)}>
                                        Select ready
                                    </Button>
                                    <Button
                                        variant="ghost"
                                        size="xs"
                                        disabled={selectedRows.length === 0}
                                        onClick={() => setSelected([])}
                                    >
                                        Clear
                                    </Button>
                                </div>
                            </div>
                        )}
                        <div className="kk-desk-publish-tiers">
                            <ChannelTier
                                label="Tier 0 — Canonical & Blocking"
                                channels={groups.tier0}
                                selected={selectedPlatforms}
                                disabled={props.disabled}
                                busy={busy}
                                onToggle={toggleChannel}
                                onRefresh={(channel) => void refreshBot(channel)}
                            />
                            <ChannelTier
                                label="Tier 1–2 — Syndication"
                                channels={groups.tier12}
                                selected={selectedPlatforms}
                                disabled={props.disabled}
                                busy={busy}
                                onToggle={toggleChannel}
                                onRefresh={(channel) => void refreshBot(channel)}
                            />
                        </div>
                    </CardBody>
                </Card>

                <div className="kk-desk-publish-side">
                    <Card
                        variant="bordered"
                        className={`card-border bg-base-100 shadow-sm kk-desk-publish-card kk-desk-publish-dispatch${mode === 'live' ? ' is-live' : ''}`}
                        data-testid="publish-dispatch"
                    >
                        <CardBody>
                            <div className="kk-desk-publish-row">
                                <h4>Dispatch Mode &amp; Launch</h4>
                                <Badge variant="neutral" size="xs" className="badge-soft font-mono">
                                    kk-publish.yaml
                                </Badge>
                            </div>
                            <fieldset
                                className="kk-desk-fieldset join kk-desk-join-group kk-desk-publish-modes"
                                aria-label="Publish mode"
                            >
                                <legend className="sr-only">Publish mode</legend>
                                {modeOptions().map((candidate) => (
                                    <Button
                                        key={candidate}
                                        size="xs"
                                        className="join-item"
                                        variant={
                                            mode !== candidate ? 'ghost' : candidate === 'live' ? 'warning' : 'primary'
                                        }
                                        aria-pressed={mode === candidate}
                                        data-testid={`publish-mode-${candidate}`}
                                        onClick={() => setMode(candidate)}
                                    >
                                        {MODE_BUTTON_LABELS[candidate]}
                                    </Button>
                                ))}
                            </fieldset>
                            <div
                                className={`alert alert-soft kk-desk-publish-alert ${
                                    mode === 'live'
                                        ? 'kk-desk-alert-warning'
                                        : mode === 'draft'
                                          ? 'kk-desk-alert-primary'
                                          : 'kk-desk-alert-info'
                                }`}
                            >
                                <span>{MODE_ALERTS[mode]}</span>
                            </div>
                            <div className="kk-desk-publish-row kk-desk-publish-gate">
                                <span className="kk-desk-hint font-mono">
                                    {`${selectedRows.length} selected · ${unreadySelected} unready`}
                                </span>
                                <span className="kk-desk-pubchan-status">
                                    <span
                                        className={`status ${gate.ok ? 'kk-desk-status-success' : 'kk-desk-status-warning'}`}
                                        aria-hidden="true"
                                    />
                                    <Badge
                                        variant={gate.ok ? 'success' : 'warning'}
                                        size="xs"
                                        className="badge-soft font-mono"
                                        data-testid="publish-gate"
                                    >
                                        {gate.ok
                                            ? mode === 'live'
                                                ? 'Gate: Clear (HITL confirm)'
                                                : 'Gate: Clear'
                                            : `Gate: ${gate.reason ?? 'Blocked'}`}
                                    </Badge>
                                </span>
                            </div>
                            <Button
                                variant={mode === 'live' ? 'warning' : 'primary'}
                                size="sm"
                                className="w-full"
                                data-testid="publish-launch"
                                disabled={props.disabled || !gate.ok}
                                onClick={() => void launch()}
                            >
                                {`Launch kk-publish (${MODE_LABELS[mode]} · ${selectedRows.length} channels)`}
                            </Button>
                        </CardBody>
                    </Card>

                    <Card
                        variant="bordered"
                        className="card-border bg-base-100 shadow-sm kk-desk-publish-card"
                        data-testid="publish-dag"
                    >
                        <CardBody>
                            <div className="kk-desk-publish-row">
                                <h4>kk-publish DAG Progress</h4>
                                {inspectHref === undefined ? (
                                    <Badge variant="neutral" size="xs" className="badge-soft font-mono">
                                        no publish run yet
                                    </Badge>
                                ) : (
                                    <a href={inspectHref} className="btn btn-outline btn-xs kk-desk-publish-runlink">
                                        Inspect Run <code>{publishRunId}</code> ↗
                                    </a>
                                )}
                            </div>
                            <ol className="kk-desk-publish-dag" aria-label="kk-publish DAG nodes">
                                {dagNodes.map((node, index) => (
                                    <li key={node.id} className="kk-desk-publish-dag-item">
                                        {index > 0 ? (
                                            <span aria-hidden="true" className="kk-desk-publish-dag-arrow">
                                                →
                                            </span>
                                        ) : null}
                                        <span
                                            className={`kk-desk-publish-dag-node is-${node.state}`}
                                            data-testid="publish-dag-node"
                                            data-node-id={node.id}
                                            data-state={node.state}
                                            title={`${node.index}. ${node.id} — ${node.state}`}
                                        >
                                            {`${node.id} ${DAG_STATE_GLYPH[node.state]}`}
                                        </span>
                                    </li>
                                ))}
                            </ol>
                        </CardBody>
                    </Card>

                    <Card
                        variant="bordered"
                        className="card-border bg-base-100 shadow-sm kk-desk-publish-card"
                        data-testid="publish-receipts"
                    >
                        <CardBody>
                            <div className="kk-desk-publish-row">
                                <h4>Per-Channel Delivery Receipts</h4>
                                <Badge variant="neutral" size="xs" className="badge-soft font-mono">
                                    4-publish/receipts/
                                </Badge>
                            </div>
                            {receipts.length === 0 ? (
                                <p className="kk-desk-hint">No delivery receipts yet.</p>
                            ) : (
                                <div className="kk-desk-publish-tablewrap">
                                    <table className="table table-xs kk-desk-publish-receipts">
                                        <thead>
                                            <tr>
                                                <th>Channel</th>
                                                <th>Mode</th>
                                                <th>Status</th>
                                                <th>Effect</th>
                                                <th>URL</th>
                                                <th>Action</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {receipts.map((receipt) => (
                                                <tr
                                                    key={receipt.key}
                                                    data-testid="publish-receipt"
                                                    data-target={receipt.target}
                                                >
                                                    <td>
                                                        <code>{receipt.target}</code>
                                                    </td>
                                                    <td>{receipt.mode}</td>
                                                    <td>
                                                        <Badge
                                                            variant={receiptStatusVariant(receipt.status)}
                                                            size="xs"
                                                            className="badge-soft font-mono"
                                                            title={receipt.error}
                                                        >
                                                            {receipt.status}
                                                        </Badge>
                                                    </td>
                                                    <td>
                                                        <Badge
                                                            variant={receiptEffectVariant(receipt.effect)}
                                                            size="xs"
                                                            className="badge-soft font-mono"
                                                        >
                                                            {receipt.effect}
                                                        </Badge>
                                                    </td>
                                                    <td>
                                                        {receipt.url !== undefined && isSafePublicUrl(receipt.url) ? (
                                                            <a
                                                                href={receipt.url}
                                                                target="_blank"
                                                                rel="noreferrer"
                                                                className="kk-desk-pub-receipt-url"
                                                                data-testid="publish-receipt-url"
                                                            >
                                                                ↗
                                                            </a>
                                                        ) : (
                                                            <span className="kk-desk-hint">—</span>
                                                        )}
                                                    </td>
                                                    <td>
                                                        {publishRunId !== undefined &&
                                                        receipt.status === 'failed' &&
                                                        receipt.effect === 'none' ? (
                                                            <Button
                                                                variant="outline"
                                                                size="xs"
                                                                data-testid="publish-receipt-retry"
                                                                disabled={props.disabled || busy !== null}
                                                                loading={busy === `retry:${receipt.target}`}
                                                                onClick={() => void retry(receipt.target)}
                                                            >
                                                                Retry
                                                            </Button>
                                                        ) : (
                                                            <span className="kk-desk-hint">—</span>
                                                        )}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                            <div className="kk-desk-publish-receiptfoot">
                                <Button
                                    variant="outline"
                                    size="xs"
                                    data-testid="publish-retry-failed"
                                    disabled={
                                        props.disabled ||
                                        busy !== null ||
                                        publishRunId === undefined ||
                                        retryableReceipts.length === 0
                                    }
                                    onClick={() => void retryFailed()}
                                >
                                    Retry Failed (effect: none)
                                </Button>
                                {inspectHref === undefined ? null : (
                                    <a href={inspectHref} className="btn btn-ghost btn-xs kk-desk-publish-runlink">
                                        Inspect Run ↗
                                    </a>
                                )}
                            </div>
                        </CardBody>
                    </Card>
                </div>
            </div>
        </section>
    );
}
