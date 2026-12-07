import { useState } from 'react';
import type { DeskClient } from './client';
import { type AccountCard, MAX_IMPORTED_POSTS_SHOWN } from './view';

/**
 * Voice & Insights — account sync (ADR-069 / task 0504).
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

/** The account-sync panel. */
export function VoiceInsights({ client, accounts, onChanged, disabled = false }: VoiceInsightsProps) {
    const [platform, setPlatform] = useState('xhs');
    const [handle, setHandle] = useState('');
    const [importer, setImporter] = useState<'bot-readback' | 'external-cli'>('bot-readback');
    const [notice, setNotice] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [actionsLocked, setActionsLocked] = useState(false);
    const effectiveDisabled = disabled || actionsLocked;
    const cards = accounts;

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
            {effectiveDisabled ? <p className="kk-desk-error">Mutations are disabled for this workspace.</p> : null}
            {error === null ? null : (
                <p role="alert" className="kk-desk-error">
                    {error}
                </p>
            )}
            {notice === null ? null : (
                <p role="status" className="kk-desk-notice">
                    {notice}
                </p>
            )}

            <ul>
                {cards.map((card) => (
                    <li key={card.id} className="kk-desk-account">
                        <strong>
                            {card.platform} · {card.handle}
                        </strong>
                        <small>
                            {card.importer} · {card.posts} post(s)
                        </small>
                        <p>
                            {card.topTitles.length === 0 ? (
                                'No imported posts yet.'
                            ) : (
                                <>Top posts: {card.topTitles.slice(0, MAX_IMPORTED_POSTS_SHOWN).join(' · ')}</>
                            )}
                        </p>
                        <div className="kk-desk-actions">
                            <button
                                type="button"
                                disabled={busy || effectiveDisabled}
                                onClick={() =>
                                    void run(
                                        () => client.post('accounts/refresh', { accountId: card.id }),
                                        `${card.handle} refreshed`,
                                    )
                                }
                            >
                                Refresh metrics
                            </button>
                            <button
                                type="button"
                                disabled={busy || effectiveDisabled || card.posts === 0}
                                onClick={() =>
                                    void run(
                                        () => client.post('accounts/extract-style', { accountId: card.id }),
                                        `style extracted from ${card.handle}`,
                                    )
                                }
                            >
                                Extract style from top posts
                            </button>
                        </div>
                    </li>
                ))}
            </ul>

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
                    <select value={platform} onChange={(event) => setPlatform(event.target.value)}>
                        {['xhs', 'wechat', 'juejin', 'medium', 'x', 'manual'].map((candidate) => (
                            <option key={candidate} value={candidate}>
                                {candidate}
                            </option>
                        ))}
                    </select>
                </label>
                <label>
                    Handle
                    <input value={handle} onChange={(event) => setHandle(event.target.value)} required />
                </label>
                <label>
                    Importer
                    <select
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
                <button type="submit" disabled={busy || disabled || handle.trim() === ''}>
                    Connect
                </button>
            </form>
        </section>
    );
}
