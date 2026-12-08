import { Badge, Button, Card, CardBody, Diagnostic } from '@gobing-ai/spur/board/ui';
import { useCallback, useEffect, useState } from 'react';
import type { DeskChannelRow, DeskClient } from './client';
import {
    channelBadgeLabel,
    launchPayload,
    modeOptions,
    type PublishMode,
    type PublishReceipt,
    publishReceipts,
    selectionValid,
} from './publish-drawer-view';

/**
 * The channel-aware Publish drawer (G867 R4).
 *
 * Built strictly on the host kit (`Card`/`CardBody`/`Button`/`Badge`/`Diagnostic`) plus the desk
 * client, so the gateway prefix, the `X-KK-Action` header and the 403→disabled mapping stay in one
 * place. Every decision — which modes exist, when `live` is allowed, what the payload is — is a pure
 * function in `./publish-drawer`, which is what the unit tests assert; this file only renders state.
 *
 * Readiness comes from `GET /api/desk/channels` (G867 R2). A channel row that is not `ready` still
 * renders, because the operator needs to see WHY — hiding it is how a channel quietly stops shipping.
 */

/** What the drawer needs from the Studio shell. */
export interface PublishDrawerProps {
    client: DeskClient;
    itemId: string;
    /** True when the action plane is locked (every mutating control disables). */
    disabled: boolean;
    /** Execute one guarded mutation through the shell (lock mapping + refresh). */
    run: (
        action: () => Promise<{ ok: boolean; code?: string; message?: string }>,
        okMessage: string,
    ) => Promise<boolean>;
    /** Publish productions recorded for this item, newest first. */
    productions: readonly {
        kind: string;
        status: string;
        workflowRunId?: string | null;
        outputJson: string | null;
    }[];
}

/** One readiness badge, colored by status. */
function readinessVariant(status: DeskChannelRow['readiness']['status']): 'success' | 'warning' | 'error' | 'neutral' {
    if (status === 'ready') return 'success';
    if (status === 'needs-login') return 'warning';
    if (status === 'unavailable') return 'error';
    return 'neutral';
}

/** The drawer. */
export function PublishDrawer(props: PublishDrawerProps) {
    const [channels, setChannels] = useState<DeskChannelRow[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [selected, setSelected] = useState<string[]>([]);
    const [mode, setMode] = useState<PublishMode>('dummy');
    const [busy, setBusy] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    const load = useCallback(async () => {
        try {
            const catalog = await props.client.channels();
            setChannels(catalog.channels);
            setError(null);
        } catch (cause) {
            setChannels(null);
            setError(cause instanceof Error ? cause.message : String(cause));
        }
    }, [props.client]);

    useEffect(() => {
        void load();
    }, [load]);

    const toggle = (platform: string): void => {
        setSelected((prior) =>
            prior.includes(platform) ? prior.filter((entry) => entry !== platform) : [...prior, platform],
        );
    };

    const refresh = async (channel: DeskChannelRow): Promise<void> => {
        const name = channel.bot?.name;
        if (name === undefined) return;
        setBusy(name);
        try {
            const result = await props.client.refreshBot(name);
            if (result.ok) {
                setNotice(`re-probed ${name}`);
                setError(null);
                await load();
            } else {
                setError(result.message);
            }
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : String(cause));
        } finally {
            setBusy(null);
        }
    };

    const publish = async (): Promise<void> => {
        if (channels === null) return;
        const payload = launchPayload({ itemId: props.itemId, mode, channels: selected });
        await props.run(
            () => props.client.post('publish', { ...payload }),
            mode === 'live'
                ? 'live publish launched'
                : mode === 'draft'
                  ? 'draft publish launched'
                  : 'rehearsal launched',
        );
    };

    const valid = channels !== null && selectionValid({ itemId: props.itemId, mode, channels: selected }, channels);
    const receipts: PublishReceipt[] = publishReceipts(props.productions);

    return (
        <Card data-testid="publish-drawer">
            <CardBody>
                <h4>Publish</h4>
                {props.disabled ? (
                    <Diagnostic
                        tone="warning"
                        title="Mutations are disabled"
                        code="board.actions.enabled is false"
                        detail="Channel readiness stays readable; launching and refreshing are locked."
                    />
                ) : null}
                {error === null ? null : (
                    <Diagnostic
                        title="Channel readiness could not be read"
                        detail={error}
                        code="board.reader.unavailable"
                    />
                )}
                {notice === null ? null : (
                    <p role="status" className="kk-board-state">
                        {notice}
                    </p>
                )}
                {channels === null ? (
                    <p className="kk-board-state">loading channels…</p>
                ) : channels.length === 0 ? (
                    <p className="kk-board-state">no publish channel is installed in this project</p>
                ) : (
                    <ul className="kk-desk-channels" aria-label="Channels">
                        {channels.map((channel) => (
                            <li key={channel.platform} className="kk-desk-channel">
                                <label>
                                    <input
                                        type="checkbox"
                                        checked={selected.includes(channel.platform)}
                                        disabled={props.disabled}
                                        onChange={() => toggle(channel.platform)}
                                        aria-label={`Publish to ${channel.platform}`}
                                    />
                                    <Badge variant={readinessVariant(channel.readiness.status)} size="sm">
                                        {channelBadgeLabel(channel)}
                                    </Badge>
                                </label>
                                {channel.bot === null ? null : (
                                    <Button
                                        variant="ghost"
                                        size="xs"
                                        disabled={props.disabled || busy !== null}
                                        onClick={() => void refresh(channel)}
                                    >
                                        {busy === channel.bot.name ? 'refreshing…' : 'Refresh bot'}
                                    </Button>
                                )}
                            </li>
                        ))}
                    </ul>
                )}
                <fieldset className="kk-desk-modes" aria-label="Publish mode">
                    {modeOptions().map((candidate) => (
                        <label key={candidate}>
                            <input
                                type="radio"
                                name="desk-publish-mode"
                                value={candidate}
                                checked={mode === candidate}
                                disabled={props.disabled}
                                onChange={() => setMode(candidate)}
                            />
                            {candidate}
                        </label>
                    ))}
                </fieldset>
                {mode === 'live' ? (
                    <p className="kk-desk-hint">
                        live posts publicly and cannot be undone; every selected channel must report ready.
                    </p>
                ) : null}
                <Button variant="primary" size="sm" disabled={props.disabled || !valid} onClick={() => void publish()}>
                    Publish {mode}
                </Button>
                <section aria-label="Publish receipts">
                    <h5>publish receipts</h5>
                    {receipts.length === 0 ? (
                        <p className="kk-board-state">no publish run yet</p>
                    ) : (
                        <ul className="kk-desk-receipts">
                            {receipts.map((receipt) => (
                                <li key={`${receipt.runId ?? 'unrecorded'}:${receipt.workDir ?? ''}`}>
                                    {receipt.runId === null ? (
                                        <code>unrecorded run</code>
                                    ) : (
                                        <a href={props.client.runUrl(receipt.runId)} target="_blank" rel="noreferrer">
                                            <code>{receipt.runId}</code>
                                        </a>
                                    )}{' '}
                                    · {receipt.status}
                                    {receipt.workDir === null ? null : (
                                        <>
                                            {' · '}
                                            <code>{receipt.workDir}</code>
                                        </>
                                    )}
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
            </CardBody>
        </Card>
    );
}
