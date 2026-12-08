import { Badge, Button, Card, CardBody, Diagnostic } from '@gobing-ai/spur/board/ui';
import { useEffect, useState } from 'react';
import type { DeskClient } from './client';
import { platformChoices } from './publish-drawer-view';
import { type AccountCard, MAX_IMPORTED_POSTS_SHOWN } from './view';

/**
 * Connected accounts — account sync (ADR-069 / task 0504; restyled on the host kit by G864/0508 R4).
 *
 * Three actions over the guarded `/api/desk/accounts/*` routes: **Connect account** (with the
 * adapter's probe result shown before the operator commits), **Refresh metrics**, and **Extract style
 * from top posts**. Every call goes through the desk client — which keeps the gateway prefix, the
 * `X-KK-Action` header and the 403→disabled mapping in one place — and a refused action is reported
 * on the card instead of silently doing nothing.
 */

/** What the panel needs from the host. */
export interface VoiceInsightsProps {
    client: DeskClient;
    accounts: AccountCard[];
    /** Called after a mutation so the shell can re-read `/api/desk/accounts`. */
    onChanged?: () => void | Promise<void>;
    /** True when the action plane refused a mutation (`desk.action.disabled`). */
    disabled?: boolean;
}

/** One connected account, its imported posts, and its two sync actions. */
function AccountRow(props: {
    card: AccountCard;
    busy: boolean;
    disabled: boolean;
    onRefresh: () => void;
    onExtractStyle: () => void;
}) {
    return (
        <Card variant="bordered">
            <CardBody>
                <div className="kk-desk-account-head">
                    <strong>
                        {props.card.platform} · {props.card.handle}
                    </strong>
                    <Badge variant="ghost" size="xs">
                        {props.card.importer}
                    </Badge>
                    <Badge variant="neutral" size="xs">
                        {props.card.posts} post(s)
                    </Badge>
                </div>
                <p className="kk-desk-hint">
                    {props.card.topTitles.length === 0
                        ? 'No imported posts yet.'
                        : `Top posts: ${props.card.topTitles.slice(0, MAX_IMPORTED_POSTS_SHOWN).join(' · ')}`}
                </p>
                <div className="kk-desk-actions">
                    <Button variant="ghost" size="xs" disabled={props.busy || props.disabled} onClick={props.onRefresh}>
                        Refresh metrics
                    </Button>
                    <Button
                        variant="ghost"
                        size="xs"
                        disabled={props.busy || props.disabled || props.card.posts === 0}
                        onClick={props.onExtractStyle}
                    >
                        Extract style from top posts
                    </Button>
                </div>
            </CardBody>
        </Card>
    );
}

/** The account-sync panel. */
export function VoiceInsights({ client, accounts, onChanged, disabled = false }: VoiceInsightsProps) {
    const [platform, setPlatform] = useState('xhs');
    const [handle, setHandle] = useState('');
    const [importer, setImporter] = useState<'bot-readback' | 'external-cli'>('bot-readback');
    const [notice, setNotice] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [actionsLocked, setActionsLocked] = useState(false);
    const [platforms, setPlatforms] = useState<string[]>(() => platformChoices([]));
    const effectiveDisabled = disabled || actionsLocked;

    // The platform list is the manifest-driven catalog (G867 R4). Until it arrives — or if the
    // catalog read fails — the seeded canonical list renders, so the selector is never empty.
    useEffect(() => {
        let cancelled = false;
        void client
            .channels()
            .then((catalog) => {
                if (!cancelled) setPlatforms(platformChoices(catalog.platforms, platform));
            })
            .catch(() => {
                if (!cancelled) setPlatforms(platformChoices([]));
            });
        return () => {
            cancelled = true;
        };
    }, [client, platform]);

    const run = async (
        action: () => Promise<{ ok: boolean; code?: string; message?: string; body?: Record<string, unknown> }>,
        ok: string,
    ) => {
        setBusy(true);
        try {
            const result = await action();
            if (result.ok) {
                const body = result.body;
                if (body !== undefined && body.available === false) {
                    setNotice(
                        typeof body.reason === 'string' && body.reason !== ''
                            ? `${ok} (adapter unavailable: ${body.reason})`
                            : `${ok} (adapter unavailable)`,
                    );
                } else {
                    setNotice(ok);
                }
                setError(null);
                await onChanged?.();
                return;
            }
            if (result.code === 'desk.action.disabled') {
                setActionsLocked(true);
                setError('Mutations are disabled (board.actions.enabled is false).');
                return;
            }
            setError(result.message ?? 'refused');
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : String(cause));
        } finally {
            setBusy(false);
        }
    };

    return (
        <section className="kk-desk-accounts" aria-label="Connected accounts">
            <h3>Connected accounts</h3>
            {effectiveDisabled ? (
                <Diagnostic
                    tone="warning"
                    title="Mutations are disabled for this workspace"
                    detail="Connect, refresh and extract are locked until the action plane is enabled."
                />
            ) : null}
            {error === null ? null : <Diagnostic title="The account action was refused" detail={error} />}
            {notice === null ? null : (
                <p role="status" className="kk-board-state">
                    {notice}
                </p>
            )}

            {accounts.length === 0 ? (
                <p className="kk-desk-hint">No account is connected yet. Connect one below to import metrics.</p>
            ) : (
                <div className="kk-desk-account-grid">
                    {accounts.map((card) => (
                        <AccountRow
                            key={card.id}
                            card={card}
                            busy={busy}
                            disabled={effectiveDisabled}
                            onRefresh={() =>
                                void run(
                                    () => client.post('accounts/refresh', { accountId: card.id }),
                                    `${card.handle} refreshed`,
                                )
                            }
                            onExtractStyle={() =>
                                void run(
                                    () => client.post('accounts/extract-style', { accountId: card.id }),
                                    `style extracted from ${card.handle}`,
                                )
                            }
                        />
                    ))}
                </div>
            )}

            <form
                className="kk-desk-connect"
                onSubmit={(event) => {
                    event.preventDefault();
                    void run(
                        () => client.post('accounts/connect', { platform, handle, importer }),
                        `${platform}/${handle} connected — refresh to pull posts`,
                    );
                }}
            >
                <h4>Connect account</h4>
                <label>
                    Platform
                    <select
                        className="select select-xs"
                        value={platform}
                        onChange={(event) => setPlatform(event.target.value)}
                    >
                        {platforms.map((candidate) => (
                            <option key={candidate} value={candidate}>
                                {candidate}
                            </option>
                        ))}
                    </select>
                </label>
                <label>
                    Handle
                    <input
                        className="input input-sm"
                        value={handle}
                        onChange={(event) => setHandle(event.target.value)}
                        required
                    />
                </label>
                <label>
                    Importer
                    <select
                        className="select select-xs"
                        value={importer}
                        onChange={(event) => setImporter(event.target.value as 'bot-readback' | 'external-cli')}
                    >
                        <option value="bot-readback">bot-readback (first party)</option>
                        <option value="external-cli">external-cli (opt-in, needs credentials)</option>
                    </select>
                </label>
                <p className="kk-desk-hint">
                    {importer === 'bot-readback'
                        ? 'Reads what this workstation already captured — no credentials.'
                        : 'Runs a vendor CLI argv-only. If it is missing or unauthenticated the account is registered and reported unavailable; nothing else is affected.'}
                </p>
                <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    disabled={busy || effectiveDisabled || handle.trim() === ''}
                >
                    Connect
                </Button>
            </form>
        </section>
    );
}
