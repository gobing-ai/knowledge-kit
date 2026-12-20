import { Badge, Button, Card, CardBody, EmptyState } from '@gobing-ai/spur/board/ui';
import { useCallback, useEffect, useState } from 'react';
import type { DeskClient, DeskPresetCatalog, DeskPresetEntry } from './client';

/**
 * Styles — voice cards, writing rules, media presets and style extraction (G864/0508 R4).
 *
 * Cards and rules are read from `/api/desk/state`; extraction is the one action, and it goes through
 * the shell's guarded `style/extract` POST (never a direct fetch) so the action plane and the gateway
 * prefix stay in one place. Organized into a responsive two-column DaisyUI v5 bento layout
 * (`card-border`, `join`, `toggle`, `list`, `badge-soft`, `alert`).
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
    const [presetQuery, setPresetQuery] = useState('');
    const [localeFilter, setLocaleFilter] = useState<'all' | 'zh-CN' | 'en'>('all');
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
    const needle = presetQuery.trim().toLowerCase();
    const visiblePresets =
        needle === ''
            ? rows
            : rows.filter(
                  (preset) => preset.name.toLowerCase().includes(needle) || preset.file.toLowerCase().includes(needle),
              );
    const visibleStyles =
        localeFilter === 'all' ? props.styles : props.styles.filter((card) => card.locale === localeFilter);

    return (
        <section aria-label="Styles" className="kk-desk-styles-panel">
            <div className="kk-desk-brand-grid">
                <div className="kk-desk-brand-col">
                    <Card variant="bordered" className="card-border bg-base-100 shadow-sm">
                        <CardBody>
                            <div className="kk-desk-content-head">
                                <div className="kk-desk-ops-heading">
                                    <h3 className="kk-desk-card-title">Style cards</h3>
                                    <Badge variant="neutral" size="xs" className="badge-soft font-mono">
                                        {visibleStyles.length}
                                    </Badge>
                                </div>
                                <fieldset className="kk-desk-fieldset join kk-desk-join-group">
                                    <legend className="sr-only">Style card locale filter</legend>
                                    {(['all', 'zh-CN', 'en'] as const).map((locale) => (
                                        <Button
                                            key={locale}
                                            variant={localeFilter === locale ? 'primary' : 'ghost'}
                                            size="xs"
                                            className="join-item"
                                            aria-pressed={localeFilter === locale}
                                            onClick={() => setLocaleFilter(locale)}
                                        >
                                            {locale === 'all' ? 'All' : locale}
                                        </Button>
                                    ))}
                                </fieldset>
                            </div>
                            {props.styles.length === 0 ? (
                                <EmptyState testId="no-styles">
                                    No style cards yet. Extract one from a URL below, or add a card on the right.
                                </EmptyState>
                            ) : visibleStyles.length === 0 ? (
                                <p className="kk-desk-hint">No {localeFilter} style cards.</p>
                            ) : (
                                <div className="kk-desk-style-grid">
                                    {visibleStyles.map((card) => (
                                        <div key={card.id} className="card card-border bg-base-200 kk-desk-style-tile">
                                            <div className="card-body kk-desk-style-tile-body">
                                                <div className="kk-desk-style-head">
                                                    <strong>{card.name}</strong>
                                                    <div className="kk-desk-style-badges">
                                                        <Badge variant="outline" size="xs" className="font-mono">
                                                            {card.locale}
                                                        </Badge>
                                                        {card.builtin ? (
                                                            <Badge variant="ghost" size="xs" className="badge-soft">
                                                                builtin
                                                            </Badge>
                                                        ) : null}
                                                    </div>
                                                </div>
                                                <p className="kk-desk-hint">{card.tone}</p>
                                                {card.directives.length === 0 ? null : (
                                                    <ul className="kk-desk-directives">
                                                        {card.directives.map((line) => (
                                                            <li key={line}>{line}</li>
                                                        ))}
                                                    </ul>
                                                )}
                                                {card.builtin ? null : (
                                                    <div className="kk-desk-actions">
                                                        <Button
                                                            variant="outline"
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
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}

                            <div className="kk-desk-side-divider" />

                            <div className="kk-desk-extract-block">
                                <h4 className="kk-desk-sub-heading">Extract a style</h4>
                                <form
                                    className="join w-full kk-desk-extract"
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
                                        className="input input-sm join-item kk-desk-join-input"
                                        type="url"
                                        value={url}
                                        onChange={(event) => setUrl(event.target.value)}
                                        placeholder="https://example.com/post"
                                        aria-label="Style source URL"
                                    />
                                    <Button
                                        type="submit"
                                        variant="primary"
                                        size="sm"
                                        className="join-item"
                                        disabled={props.disabled || busy}
                                        loading={busy}
                                    >
                                        {busy ? 'Extracting…' : 'Extract style'}
                                    </Button>
                                </form>
                                <p className="kk-desk-hint">
                                    Extraction reads the page through the configured style runner and saves a new card
                                    beside the desk config. It never publishes anything.
                                </p>
                            </div>
                        </CardBody>
                    </Card>

                    <Card variant="bordered" className="card-border bg-base-100 shadow-sm">
                        <CardBody>
                            <div className="kk-desk-section-head">
                                <h3 className="kk-desk-card-title">Writing rules</h3>
                                <Badge variant="neutral" size="xs" className="badge-soft font-mono">
                                    {props.rules.filter((rule) => rule.active).length} active
                                </Badge>
                            </div>
                            {props.rules.length === 0 ? (
                                <p className="kk-desk-hint">No writing rules configured.</p>
                            ) : (
                                <ul className="list kk-desk-rules">
                                    {props.rules.map((rule) => (
                                        <li key={rule.id} className="list-row kk-desk-rule-row">
                                            <label className="list-col-grow kk-desk-rule-label">
                                                <input
                                                    type="checkbox"
                                                    className="toggle toggle-xs toggle-primary"
                                                    checked={rule.active}
                                                    disabled={props.disabled || busy}
                                                    onChange={() => void toggleRule(rule)}
                                                    aria-label={`${rule.active ? 'Deactivate' : 'Activate'} rule: ${rule.text}`}
                                                />
                                                <span className={rule.active ? undefined : 'kk-desk-rule-inactive'}>
                                                    {rule.text}
                                                </span>
                                                {rule.active ? null : (
                                                    <Badge variant="ghost" size="xs" className="badge-soft">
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
                                className="join w-full kk-desk-rule-form"
                                onSubmit={(event) => {
                                    event.preventDefault();
                                    void addRule();
                                }}
                            >
                                <input
                                    className="input input-sm join-item kk-desk-join-input"
                                    value={ruleText}
                                    onChange={(event) => setRuleText(event.target.value)}
                                    placeholder="Add a writing rule…"
                                    aria-label="New writing rule"
                                    disabled={props.disabled || busy}
                                />
                                <Button
                                    type="submit"
                                    variant="outline"
                                    size="sm"
                                    className="join-item"
                                    disabled={props.disabled || busy || ruleText.trim() === ''}
                                >
                                    Add rule
                                </Button>
                            </form>
                        </CardBody>
                    </Card>
                </div>

                <div className="kk-desk-brand-col">
                    <Card variant="bordered" className="card-border bg-base-100 shadow-sm">
                        <CardBody>
                            <div className="kk-desk-preset-toolbar">
                                <div className="kk-desk-ops-heading">
                                    <h3 className="kk-desk-card-title">Presets</h3>
                                    <input
                                        className="input input-xs kk-desk-preset-search"
                                        type="search"
                                        value={presetQuery}
                                        onChange={(event) => setPresetQuery(event.target.value)}
                                        placeholder="Filter presets…"
                                        aria-label="Filter presets"
                                    />
                                </div>
                                <div className="join kk-desk-join-group" role="tablist" aria-label="Preset families">
                                    {PRESET_TABS.map((family) => (
                                        <Button
                                            key={family}
                                            variant={presetTab === family ? 'primary' : 'ghost'}
                                            size="xs"
                                            className="join-item"
                                            aria-pressed={presetTab === family}
                                            onClick={() => setPresetTab(family)}
                                        >
                                            {presets === null
                                                ? PRESET_TAB_LABELS[family]
                                                : `${PRESET_TAB_LABELS[family]} (${presets[family].length})`}
                                        </Button>
                                    ))}
                                </div>
                            </div>
                            {presetError === null ? null : (
                                <div role="alert" className="alert alert-soft kk-desk-alert-warning">
                                    <span>Presets are unavailable ({presetError}).</span>
                                </div>
                            )}
                            {presets === null ? (
                                presetError === null ? (
                                    <p className="kk-desk-hint">Reading presets…</p>
                                ) : null
                            ) : rows.length === 0 ? (
                                <EmptyState testId={`no-${presetTab}-presets`}>
                                    No {PRESET_TAB_LABELS[presetTab].toLowerCase()} preset is installed.
                                </EmptyState>
                            ) : visiblePresets.length === 0 ? (
                                <p className="kk-desk-hint">No presets match “{presetQuery.trim()}”.</p>
                            ) : (
                                <ul
                                    className="kk-desk-presets-grid"
                                    aria-label={`${PRESET_TAB_LABELS[presetTab]} presets`}
                                >
                                    {visiblePresets.map((preset) => (
                                        <li
                                            key={`${preset.source}:${preset.name}`}
                                            className="card card-border bg-base-200 kk-desk-preset-tile"
                                        >
                                            <div className="card-body kk-desk-preset-tile-body">
                                                <div className="kk-desk-preset-head">
                                                    <strong
                                                        className="font-mono kk-desk-preset-name"
                                                        title={preset.name}
                                                    >
                                                        {preset.name}
                                                    </strong>
                                                    <Badge
                                                        variant={preset.source === 'user' ? 'accent' : 'ghost'}
                                                        size="xs"
                                                        className="badge-soft font-mono"
                                                    >
                                                        {preset.source}
                                                    </Badge>
                                                </div>
                                                <code className="kk-desk-preset-file font-mono">
                                                    {preset.file.split('/').slice(-2).join('/')}
                                                </code>
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </CardBody>
                    </Card>

                    <Card variant="bordered" className="card-border bg-base-100 shadow-sm">
                        <CardBody>
                            <h3 className="kk-desk-card-title">
                                {editing === null ? 'New style card' : `Edit “${editing.name}”`}
                            </h3>
                            {error === null ? null : (
                                <div role="alert" className="alert alert-soft kk-desk-alert-error">
                                    <span>{error}</span>
                                </div>
                            )}
                            <form
                                className="kk-desk-card-form"
                                onSubmit={(event) => {
                                    event.preventDefault();
                                    void saveCard();
                                }}
                            >
                                <div className="kk-desk-form-grid">
                                    <label className="kk-desk-field">
                                        <span>Name</span>
                                        <input
                                            className="input input-sm w-full"
                                            value={draft.name}
                                            onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                                            placeholder="e.g., Systems Deep Dive"
                                            disabled={props.disabled || busy}
                                        />
                                    </label>
                                    <label className="kk-desk-field">
                                        <span>Locale</span>
                                        <select
                                            className="select select-sm w-full"
                                            value={draft.locale}
                                            onChange={(event) =>
                                                setDraft({ ...draft, locale: event.target.value as 'en' | 'zh-CN' })
                                            }
                                            disabled={props.disabled || busy}
                                        >
                                            <option value="en">en</option>
                                            <option value="zh-CN">zh-CN</option>
                                        </select>
                                    </label>
                                </div>
                                <label className="kk-desk-field">
                                    <span>Tone</span>
                                    <input
                                        className="input input-sm w-full"
                                        value={draft.tone}
                                        onChange={(event) => setDraft({ ...draft, tone: event.target.value })}
                                        placeholder="Direct, code-first, evidence-backed"
                                        disabled={props.disabled || busy}
                                    />
                                </label>
                                <label className="kk-desk-field">
                                    <span>Directives (one per line)</span>
                                    <textarea
                                        className="textarea textarea-sm w-full"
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
                        </CardBody>
                    </Card>
                </div>
            </div>
        </section>
    );
}
