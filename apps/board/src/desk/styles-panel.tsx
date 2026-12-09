import { Badge, Button, Card, CardBody, EmptyState } from '@gobing-ai/spur/board/ui';
import { useCallback, useEffect, useState } from 'react';
import type { DeskClient, DeskPresetCatalog, DeskPresetEntry } from './client';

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
    /** The desk client — rule and card CRUD go through the shell's guarded seam. */
    client: DeskClient;
    /** Execute one guarded mutation through the shell (lock mapping + refresh); `false` when refused. */
    run: (
        action: () => Promise<{ ok: boolean; code?: string; message?: string }>,
        okMessage: string,
    ) => Promise<boolean>;
}

/** The preset families the browser offers, in tab order. */
const PRESET_TABS = ['image', 'voice', 'music', 'video'] as const;

/** One preset family tab id. */
type PresetTab = (typeof PRESET_TABS)[number];

/** The tab labels. */
const PRESET_TAB_LABELS: Record<PresetTab, string> = {
    image: 'Image',
    voice: 'Voice',
    music: 'Music',
    video: 'Video',
};

/** The Styles tab. */
export function StylesPanel(props: StylesPanelProps) {
    const [url, setUrl] = useState('');
    const [busy, setBusy] = useState(false);
    const [ruleText, setRuleText] = useState('');
    const [editing, setEditing] = useState<StyleCardRow | null>(null);
    const [draft, setDraft] = useState({ name: '', locale: 'en' as 'en' | 'zh-CN', tone: '', directives: '' });
    const [presetTab, setPresetTab] = useState<PresetTab>('image');
    const [presets, setPresets] = useState<DeskPresetCatalog | null>(null);
    const [presetError, setPresetError] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    // The preset catalog is read-only and independent of the action plane: it stays browsable while
    // mutations are locked (G868 R5).
    const loadPresets = useCallback(async () => {
        try {
            setPresets(await props.client.presets());
            setPresetError(null);
        } catch (cause) {
            setPresets(null);
            setPresetError(cause instanceof Error ? cause.message : String(cause));
        }
    }, [props.client]);

    useEffect(() => {
        void loadPresets();
    }, [loadPresets]);

    const addRule = async (): Promise<void> => {
        const text = ruleText.trim();
        if (text === '') return;
        if (await props.run(() => props.client.op({ op: 'rule.upsert', text, active: true }), 'rule added')) {
            setRuleText('');
        }
    };

    const toggleRule = async (rule: WritingRuleRow): Promise<void> => {
        await props.run(
            () => props.client.op({ op: 'rule.upsert', id: rule.id, text: rule.text, active: !rule.active }),
            rule.active ? 'rule deactivated' : 'rule activated',
        );
    };

    const deleteRule = async (rule: WritingRuleRow): Promise<void> => {
        await props.run(() => props.client.op({ op: 'rule.delete', id: rule.id }), 'rule deleted');
    };

    const saveCard = async (): Promise<void> => {
        const name = draft.name.trim();
        if (name === '') {
            setError('a style card needs a name');
            return;
        }
        const directives = draft.directives
            .split('\n')
            .map((line) => line.trim())
            .filter((line) => line !== '');
        const result = await props.run(
            () =>
                props.client.op({
                    op: 'style.upsert',
                    ...(editing === null ? {} : { id: editing.id }),
                    name,
                    locale: draft.locale,
                    tone: draft.tone.trim() === '' ? name : draft.tone.trim(),
                    directives,
                }),
            editing === null ? 'style card created' : 'style card updated',
        );
        if (result) {
            setEditing(null);
            setDraft({ name: '', locale: 'en', tone: '', directives: '' });
            setError(null);
        }
    };

    const editCard = (card: StyleCardRow): void => {
        setEditing(card);
        setDraft({
            name: card.name,
            locale: card.locale === 'zh-CN' ? 'zh-CN' : 'en',
            tone: card.tone,
            directives: card.directives.join('\n'),
        });
    };

    const deleteCard = async (card: StyleCardRow): Promise<void> => {
        await props.run(() => props.client.op({ op: 'style.delete', id: card.id }), 'style card deleted');
    };

    const rows: DeskPresetEntry[] = presets === null ? [] : presets[presetTab];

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
                                {card.builtin ? null : (
                                    <div className="kk-desk-actions">
                                        <Button
                                            variant="ghost"
                                            size="xs"
                                            disabled={props.disabled || busy}
                                            onClick={() => editCard(card)}
                                        >
                                            Edit
                                        </Button>
                                        <Button
                                            variant="ghost"
                                            size="xs"
                                            disabled={props.disabled || busy}
                                            onClick={() => void deleteCard(card)}
                                        >
                                            Delete
                                        </Button>
                                    </div>
                                )}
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
                                    disabled={props.disabled || busy}
                                    onChange={() => void toggleRule(rule)}
                                    aria-label={`${rule.active ? 'Deactivate' : 'Activate'} rule: ${rule.text}`}
                                />{' '}
                                {rule.text}
                                {rule.active ? null : (
                                    <Badge variant="ghost" size="xs">
                                        inactive
                                    </Badge>
                                )}
                            </label>
                            <Button
                                variant="ghost"
                                size="xs"
                                aria-label={`Delete rule: ${rule.text}`}
                                disabled={props.disabled || busy}
                                onClick={() => void deleteRule(rule)}
                            >
                                Delete
                            </Button>
                        </li>
                    ))}
                </ul>
            )}
            <form
                className="kk-desk-rule-form"
                onSubmit={(event) => {
                    event.preventDefault();
                    void addRule();
                }}
            >
                <input
                    className="input input-sm"
                    value={ruleText}
                    onChange={(event) => setRuleText(event.target.value)}
                    placeholder="Add a writing rule…"
                    aria-label="New writing rule"
                    disabled={props.disabled || busy}
                />
                <Button
                    type="submit"
                    variant="ghost"
                    size="sm"
                    disabled={props.disabled || busy || ruleText.trim() === ''}
                >
                    Add rule
                </Button>
            </form>

            <h3>{editing === null ? 'New style card' : `Edit “${editing.name}”`}</h3>
            {error === null ? null : (
                <p role="alert" className="kk-board-state kk-desk-error">
                    {error}
                </p>
            )}
            <form
                className="kk-desk-card-form"
                onSubmit={(event) => {
                    event.preventDefault();
                    void saveCard();
                }}
            >
                <label>
                    Name
                    <input
                        className="input input-sm"
                        value={draft.name}
                        onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                        disabled={props.disabled || busy}
                    />
                </label>
                <label>
                    Locale
                    <select
                        className="select select-xs"
                        value={draft.locale}
                        onChange={(event) => setDraft({ ...draft, locale: event.target.value as 'en' | 'zh-CN' })}
                        disabled={props.disabled || busy}
                    >
                        <option value="en">en</option>
                        <option value="zh-CN">zh-CN</option>
                    </select>
                </label>
                <label>
                    Tone
                    <input
                        className="input input-sm"
                        value={draft.tone}
                        onChange={(event) => setDraft({ ...draft, tone: event.target.value })}
                        disabled={props.disabled || busy}
                    />
                </label>
                <label>
                    Directives (one per line)
                    <textarea
                        className="textarea textarea-sm"
                        rows={4}
                        value={draft.directives}
                        onChange={(event) => setDraft({ ...draft, directives: event.target.value })}
                        disabled={props.disabled || busy}
                    />
                </label>
                <div className="kk-desk-actions">
                    <Button type="submit" variant="primary" size="sm" disabled={props.disabled || busy}>
                        {editing === null ? 'Create card' : 'Save card'}
                    </Button>
                    {editing === null ? null : (
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                                setEditing(null);
                                setDraft({ name: '', locale: 'en', tone: '', directives: '' });
                            }}
                        >
                            Cancel
                        </Button>
                    )}
                </div>
            </form>

            <h3>Presets</h3>
            <div className="kk-desk-toggle" role="tablist" aria-label="Preset families">
                {PRESET_TABS.map((family) => (
                    <Button
                        key={family}
                        variant={presetTab === family ? 'primary' : 'ghost'}
                        size="xs"
                        aria-pressed={presetTab === family}
                        onClick={() => setPresetTab(family)}
                    >
                        {PRESET_TAB_LABELS[family]}
                    </Button>
                ))}
            </div>
            {presetError === null ? null : <p className="kk-desk-hint">Presets are unavailable ({presetError}).</p>}
            {presets === null ? (
                presetError === null ? (
                    <p className="kk-desk-hint">Reading presets…</p>
                ) : null
            ) : rows.length === 0 ? (
                <EmptyState testId={`no-${presetTab}-presets`}>
                    No {PRESET_TAB_LABELS[presetTab].toLowerCase()} preset is installed.
                </EmptyState>
            ) : (
                <ul className="kk-desk-presets" aria-label={`${PRESET_TAB_LABELS[presetTab]} presets`}>
                    {rows.map((preset) => (
                        <li key={`${preset.source}:${preset.name}`}>
                            <strong>{preset.name}</strong>
                            <Badge variant={preset.source === 'user' ? 'accent' : 'ghost'} size="xs">
                                {preset.source}
                            </Badge>
                            <code>{preset.file.split('/').slice(-2).join('/')}</code>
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
