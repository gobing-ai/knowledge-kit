import { Badge, Button, Card, CardBody, EmptyState } from '@gobing-ai/spur/board/ui';
import { useState } from 'react';

/**
 * Styles — voice cards, writing rules and style extraction (G864/0508 R4).
 *
 * Cards and rules are read from `/api/desk/state`; extraction is the one action, and it goes through
 * the shell's guarded `style/extract` POST (never a direct fetch) so the action plane and the gateway
 * prefix stay in one place.
 */

/** One style card as the state payload lists it. */
export interface StyleCardRow {
    id: string;
    name: string;
    locale: string;
    tone: string;
    directives: string[];
    builtin: boolean;
}

/** One writing rule as the state payload lists it. */
export interface WritingRuleRow {
    id: string;
    text: string;
    active: boolean;
}

/** What the Styles panel needs from the shell. */
export interface StylesPanelProps {
    styles: readonly StyleCardRow[];
    rules: readonly WritingRuleRow[];
    disabled: boolean;
    /** POST `style/extract` with the supplied URL; resolves once the shell refreshed its state. */
    onExtract: (url: string) => Promise<void>;
}

/** The Styles tab. */
export function StylesPanel(props: StylesPanelProps) {
    const [url, setUrl] = useState('');
    const [busy, setBusy] = useState(false);

    return (
        <section aria-label="Styles" className="kk-desk-styles-panel">
            <h3>Style cards</h3>
            {props.styles.length === 0 ? (
                <EmptyState testId="no-styles">
                    No style cards yet. Extract one from a URL below, or add a card to the desk config.
                </EmptyState>
            ) : (
                <div className="kk-desk-style-grid">
                    {props.styles.map((card) => (
                        <Card key={card.id} variant="bordered">
                            <CardBody>
                                <div className="kk-desk-style-head">
                                    <strong>{card.name}</strong>
                                    <Badge variant="outline" size="xs">
                                        {card.locale}
                                    </Badge>
                                    {card.builtin ? (
                                        <Badge variant="ghost" size="xs">
                                            builtin
                                        </Badge>
                                    ) : null}
                                </div>
                                <p className="kk-desk-hint">{card.tone}</p>
                                <ul className="kk-desk-directives">
                                    {card.directives.map((line) => (
                                        <li key={line}>{line}</li>
                                    ))}
                                </ul>
                            </CardBody>
                        </Card>
                    ))}
                </div>
            )}

            <h3>Writing rules</h3>
            {props.rules.length === 0 ? (
                <p className="kk-desk-hint">No writing rules configured.</p>
            ) : (
                <ul className="kk-desk-rules">
                    {props.rules.map((rule) => (
                        <li key={rule.id}>
                            <label>
                                <input
                                    type="checkbox"
                                    className="checkbox checkbox-xs"
                                    checked={rule.active}
                                    readOnly
                                    aria-label={rule.text}
                                />{' '}
                                {rule.text}
                                {rule.active ? null : (
                                    <Badge variant="ghost" size="xs">
                                        inactive
                                    </Badge>
                                )}
                            </label>
                        </li>
                    ))}
                </ul>
            )}

            <h3>Extract a style</h3>
            <form
                className="kk-desk-extract"
                onSubmit={(event) => {
                    event.preventDefault();
                    if (url.trim() === '') return;
                    setBusy(true);
                    void props.onExtract(url.trim()).finally(() => {
                        setBusy(false);
                        setUrl('');
                    });
                }}
            >
                <input
                    className="input input-sm"
                    type="url"
                    value={url}
                    onChange={(event) => setUrl(event.target.value)}
                    placeholder="https://example.com/post"
                    aria-label="Style source URL"
                />
                <Button type="submit" variant="primary" size="sm" disabled={props.disabled || busy}>
                    {busy ? 'Extracting…' : 'Extract style'}
                </Button>
            </form>
            <p className="kk-desk-hint">
                Extraction reads the page through the configured style runner and saves a new card beside the desk
                config. It never publishes anything.
            </p>
        </section>
    );
}
