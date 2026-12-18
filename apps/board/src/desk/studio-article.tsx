import { Badge, Button } from '@gobing-ai/spur/board/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { DeskChatMessage, DeskProductionRow, DeskUndoEntry } from './client';
import {
    detectLocaleVariants,
    extractMarkdownOutline,
    type LocaleCode,
    type MarkdownBlock,
    parseDeskCover,
    parseMarkdownBlocks,
    parseQualityVerdicts,
    type QualityJudgeCard,
    type QualityVerdict,
} from './studio-editorial-view';
import { COVER_HEIGHT, COVER_WIDTH, coverLayout, type DeskViewItem, parseRefs } from './view';

/**
 * The Editorial Studio article workbench (0558 R1-R3).
 *
 * Three columns: the revision rail (Document Outline, attached refs, Style Card, AI passage revision
 * with its persisted chat history and undo stack), the fluid editor/split/preview canvas with the
 * locale variant tabs, and the inspector (three Quality & Safety judge cards, the editable 16:9 Cover
 * Compositor, and the H2-anchored figure strip). Every pure decision — outline, preview blocks,
 * judge cards, locale tabs, cover projection — lives in `./studio-editorial-view`; this file only
 * renders state and forwards the operator's intents to the panel's guarded mutation seam.
 */

/** One selectable Style Card as the rail's picker shows it. */
export interface StudioStyleOption {
    id: string;
    name: string;
    locale: string;
    tone?: string;
    builtin?: boolean;
}

/** What the article workbench needs from the panel. */
export interface StudioArticleProps {
    item: DeskViewItem;
    title: string;
    body: string;
    onChange: (body: string) => void;
    disabled: boolean;
    /** Gateway-prefixed URL for a generated file. */
    fileUrl: (filename: string) => string;
    productions: readonly DeskProductionRow[];
    chat: readonly DeskChatMessage[];
    undo: readonly DeskUndoEntry[];
    styles: readonly StudioStyleOption[];
    /** The selected Style Card id, or `''` for no style card. */
    styleId: string;
    onStyleId: (id: string) => void;
    /** The Cover Compositor headline draft; owned by the panel so `Save` persists it on coverJson. */
    coverText: string;
    onCoverText: (next: string) => void;
    /** The cover image prompt draft; owned by the panel so `Save` persists it on coverJson. */
    coverPrompt: string;
    onCoverPrompt: (next: string) => void;
    /** Revise the selected passage with the operator's custom instruction; true on success. */
    onRevise: (quote: string, instruction: string) => Promise<boolean>;
    /** Re-render the cover (`produce/regen target: 'cover'`), with an optional prompt override; true on success. */
    onRegenCover: (prompt?: string) => Promise<boolean>;
    /** Upload an image through `/api/desk/upload`; resolves with the stored file name, else null. */
    onUploadCover: (name: string, dataBase64: string) => Promise<string | null>;
    /** Re-render one H2-anchored figure (`produce/regen target: 'figure'`). */
    onRegenFigure: (anchor: string) => Promise<void>;
    /** Revert the newest edit, or one specific undo entry. */
    onUndo: (seq?: number) => Promise<void>;
    /** Run the three quality/safety judges (`POST /api/desk/quality`). */
    onRunQuality: () => Promise<void>;
}

const PANE_MODES = [
    { id: 'editor', label: 'Editor' },
    { id: 'split', label: 'Split' },
    { id: 'preview', label: 'Preview' },
] as const;

type PaneMode = (typeof PANE_MODES)[number]['id'];

/** The 1920×1080 cover compositor: an HTML5 Canvas with a typographic fallback. */
export function CoverCompositor(props: { title: string; coverText: string; imageSrc?: string }) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const layout = useMemo(() => coverLayout(props.title, props.coverText), [props.title, props.coverText]);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (canvas === null) return;
        canvas.width = COVER_WIDTH;
        canvas.height = COVER_HEIGHT;
        const context = canvas.getContext('2d');
        if (context === null) return;
        // Canvas paint is outside CSS, so the frame's colors are read from the host's tokens instead
        // of being hardcoded here (the stylesheet's token rule, on the one surface CSS cannot reach).
        const styles = getComputedStyle(canvas);
        const backdrop = styles.getPropertyValue('--color-spur-surface-2').trim() || '#101418';
        const ink = styles.getPropertyValue('--color-spur-text').trim() || '#f7f8fa';
        const muted = styles.getPropertyValue('--color-spur-text-muted').trim() || '#c3c9d4';
        context.fillStyle = backdrop;
        context.fillRect(0, 0, COVER_WIDTH, COVER_HEIGHT);
        if (props.imageSrc !== undefined && props.imageSrc !== '') {
            const image = new Image();
            image.crossOrigin = 'anonymous';
            image.onload = () => {
                context.drawImage(image, 0, 0, COVER_WIDTH, COVER_HEIGHT);
                // A translucent scrim over the photo so the type stays legible: the surface token at
                // half alpha, not a literal palette color.
                context.globalAlpha = 0.55;
                context.fillStyle = backdrop;
                context.fillRect(0, COVER_HEIGHT / 2 - 220, COVER_WIDTH, 440);
                context.globalAlpha = 1;
                paintText(context);
            };
            image.src = props.imageSrc;
            return;
        }
        paintText(context);

        function paintText(target: CanvasRenderingContext2D): void {
            target.textAlign = 'center';
            target.fillStyle = ink;
            for (const line of layout.title) {
                target.font = `700 ${line.size}px system-ui, -apple-system, "PingFang SC", sans-serif`;
                target.fillText(line.text, COVER_WIDTH / 2, line.y, COVER_WIDTH - 240);
            }
            if (layout.subtitle !== null) {
                target.fillStyle = muted;
                target.font = `400 ${layout.subtitle.size}px system-ui, -apple-system, "PingFang SC", sans-serif`;
                target.fillText(layout.subtitle.text, COVER_WIDTH / 2, layout.subtitle.y, COVER_WIDTH - 240);
            }
        }
    }, [layout, props.imageSrc]);

    return (
        <figure className="kk-desk-cover">
            <canvas ref={canvasRef} width={COVER_WIDTH} height={COVER_HEIGHT} aria-label="Cover preview" />
            <figcaption>
                {COVER_WIDTH}×{COVER_HEIGHT} — Typographic fallback when no cover image was generated.
            </figcaption>
        </figure>
    );
}

/** Where a preview image's `src` points: http(s) as-is, a local file through the item's file route, any other scheme never. */
function previewSrc(target: string, fileUrl: (filename: string) => string): string | null {
    if (/^https?:\/\//i.test(target)) return target;
    if (/^[a-z][a-z0-9+.-]*:/i.test(target)) return null;
    return fileUrl(target);
}

/** One parsed block as element children — the preview's only rendering path (zero HTML strings). */
function previewChildren(block: MarkdownBlock, fileUrl: (filename: string) => string) {
    if (block.kind === 'heading') {
        const level = Math.min(6, Math.max(1, block.level));
        const Tag = `h${level}` as 'h1';
        return <Tag>{block.text}</Tag>;
    }
    if (block.kind === 'paragraph') return <p>{block.text}</p>;
    if (block.kind === 'blockquote') return <blockquote>{block.text}</blockquote>;
    if (block.kind === 'code') {
        return (
            <pre>
                <code className={block.lang === '' ? undefined : `language-${block.lang}`}>{block.text}</code>
            </pre>
        );
    }
    if (block.kind === 'list') {
        const items = block.items.map((item) => <li key={item}>{item}</li>);
        return block.ordered ? <ol>{items}</ol> : <ul>{items}</ul>;
    }
    if (block.anchor !== null) {
        return (
            <figure className="kk-desk-figure-anchor" data-anchor={block.anchor}>
                <Badge variant="ghost" size="xs">
                    figure · {block.anchor}
                </Badge>
            </figure>
        );
    }
    const src = block.src === null ? null : previewSrc(block.src, fileUrl);
    if (src === null) return <p className="kk-desk-hint">{block.alt ?? block.src ?? 'figure'}</p>;
    return (
        <figure>
            <img src={src} alt={block.alt ?? ''} />
            {block.alt !== null && block.alt !== '' ? <figcaption>{block.alt}</figcaption> : null}
        </figure>
    );
}

/** Judge badges: PASS green, NEEDS_REVISION warning, FAIL error, no verdict neutral. */
function verdictVariant(verdict: QualityVerdict): 'success' | 'warning' | 'error' | 'ghost' {
    if (verdict === 'PASS') return 'success';
    if (verdict === 'NEEDS_REVISION') return 'warning';
    if (verdict === 'FAIL') return 'error';
    return 'ghost';
}

/** One Quality & Safety judge card with its findings. */
function JudgeCard(props: { card: QualityJudgeCard }) {
    const { card } = props;
    return (
        <li className={`kk-desk-judge is-${card.verdict.toLowerCase()}`} data-judge={card.judge}>
            <div className="kk-desk-judge-head">
                <span className="kk-desk-judge-skill">{card.skill}</span>
                <Badge variant={verdictVariant(card.verdict)} size="xs">
                    {card.verdict}
                </Badge>
            </div>
            {card.findings.length > 0 ? (
                <details className="kk-desk-judge-findings">
                    <summary>{card.findings.length} finding(s)</summary>
                    <ul>
                        {card.findings.map((finding) => (
                            <li key={finding}>{finding}</li>
                        ))}
                    </ul>
                </details>
            ) : null}
        </li>
    );
}

/** Read one uploaded file as bare base64 (the `/api/desk/upload` body field). */
function readBase64(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const result = String(reader.result);
            resolve(result.slice(result.indexOf(',') + 1));
        };
        reader.onerror = () => reject(new Error('the file could not be read'));
        reader.readAsDataURL(file);
    });
}

/** The article workbench: revision rail | editor/preview canvas | inspector. */
export function StudioArticle(props: StudioArticleProps) {
    const [pane, setPane] = useState<PaneMode>('split');
    const [quote, setQuote] = useState('');
    const [instruction, setInstruction] = useState('');
    const [revising, setRevising] = useState(false);
    const [locale, setLocale] = useState<'source' | LocaleCode>('source');
    const editorRef = useRef<HTMLTextAreaElement | null>(null);

    const cover = useMemo(() => parseDeskCover(props.item.coverJson), [props.item.coverJson]);
    const [uploaded, setUploaded] = useState<string | null>(null);

    const outline = useMemo(() => extractMarkdownOutline(props.body), [props.body]);
    const blocks = useMemo(() => parseMarkdownBlocks(props.body), [props.body]);
    const judges = useMemo(() => parseQualityVerdicts(props.productions), [props.productions]);
    const localeTabs = useMemo(() => detectLocaleVariants(props.productions), [props.productions]);
    const refs = useMemo(() => parseRefs(props.item.refsJson), [props.item.refsJson]);
    const activeLocale = localeTabs.some((tab) => tab.id === locale) ? locale : 'source';
    const activeTab = localeTabs.find((tab) => tab.id === activeLocale) ?? localeTabs[0];
    const wordCount = useMemo(() => props.body.split(/\s+/).filter((word) => word !== '').length, [props.body]);
    // The panel's `fileUrl` carries a per-file revision tag (`?v=<n>`): an in-place cover regen or
    // upload bumps that revision, which changes `imageSrc` and re-runs the compositor paint effect.
    const coverSrc =
        uploaded !== null
            ? props.fileUrl(uploaded)
            : cover.filename === null
              ? undefined
              : props.fileUrl(cover.filename);

    const jumpToHeading = (line: number): void => {
        if (pane === 'preview') {
            setPane('split');
            return;
        }
        const textarea = editorRef.current;
        if (textarea === null) return;
        const offset = props.body
            .split('\n')
            .slice(0, Math.max(0, line - 1))
            .join('\n').length;
        textarea.focus();
        textarea.setSelectionRange(offset, offset);
        const lineHeight = Number.parseFloat(getComputedStyle(textarea).lineHeight) || 18;
        textarea.scrollTop = Math.max(0, (line - 1) * lineHeight - 48);
    };

    const submitRevision = async (): Promise<void> => {
        if (quote.trim() === '') return;
        setRevising(true);
        try {
            // Keep the operator's quote + instruction when the revise mutation was refused.
            const ok = await props.onRevise(quote, instruction.trim());
            if (ok) {
                setQuote('');
                setInstruction('');
            }
        } finally {
            setRevising(false);
        }
    };

    const uploadCover = async (file: File | undefined): Promise<void> => {
        if (file === undefined) return;
        try {
            const dataBase64 = await readBase64(file);
            const stored = await props.onUploadCover(file.name, dataBase64);
            if (stored !== null) setUploaded(stored);
        } catch {
            /* a local read failure leaves the cover unchanged; upload refusals surface via the shell */
        }
    };

    return (
        <div className="kk-desk-studio-article kk-desk-article-workbench">
            <aside className="kk-desk-studio-rail kk-desk-article-rail" aria-label="Revision rail">
                <section className="kk-desk-rail-block">
                    <h3>Document Outline</h3>
                    {outline.length === 0 ? (
                        <p className="kk-desk-hint">No H2/H3 headings yet.</p>
                    ) : (
                        <ol className="kk-desk-outline" aria-label="Document outline">
                            {outline.map((heading) => (
                                <li
                                    key={`${heading.line}-${heading.text}`}
                                    className={heading.level === 3 ? 'is-sub' : undefined}
                                >
                                    <button
                                        type="button"
                                        className="kk-desk-outline-link"
                                        onClick={() => jumpToHeading(heading.line)}
                                    >
                                        {heading.text}
                                    </button>
                                    {heading.figureAnchor !== null ? (
                                        <Badge variant="ghost" size="xs">
                                            figure
                                        </Badge>
                                    ) : null}
                                </li>
                            ))}
                        </ol>
                    )}
                </section>

                <section className="kk-desk-rail-block">
                    <h3>Attached refs</h3>
                    {refs.length === 0 ? (
                        <p className="kk-desk-hint">No Collect reference attached.</p>
                    ) : (
                        <ul className="kk-desk-rail-refs" aria-label="Attached references">
                            {refs.map((ref, position) => (
                                <li key={`${ref.kind}-${ref.itemId ?? ref.url ?? position}`}>
                                    <Badge variant="ghost" size="xs">
                                        {ref.kind}
                                    </Badge>
                                    <span>{ref.title ?? ref.url ?? ref.itemId ?? 'reference'}</span>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>

                <section className="kk-desk-rail-block">
                    <h3>Style Card</h3>
                    <select
                        className="select select-xs"
                        value={props.styleId}
                        onChange={(event) => props.onStyleId(event.target.value)}
                        aria-label="Style card"
                        disabled={props.disabled}
                    >
                        <option value="">No style card (rules only)</option>
                        {props.styles.map((card) => (
                            <option key={card.id} value={card.id}>
                                {card.name} · {card.locale}
                            </option>
                        ))}
                    </select>
                </section>

                <section className="kk-desk-rail-block">
                    <h3>AI Passage Revision</h3>
                    {quote.trim() === '' ? (
                        <p className="kk-desk-hint">Select text in the editor to seed the passage.</p>
                    ) : (
                        <div className="kk-desk-quote-chip">
                            <span className="kk-desk-quote-label">Selected passage</span>
                            <span className="kk-desk-quote-text">{quote}</span>
                            <Button variant="ghost" size="xs" onClick={() => setQuote('')} aria-label="Clear quote">
                                ×
                            </Button>
                        </div>
                    )}
                    <textarea
                        className="textarea textarea-xs kk-desk-instruction"
                        rows={3}
                        value={instruction}
                        onChange={(event) => setInstruction(event.target.value)}
                        placeholder="Tell AI how to rewrite (tighter hook, drop hedging…)"
                        aria-label="Revision instruction"
                        disabled={props.disabled}
                    />
                    <Button
                        variant="primary"
                        size="sm"
                        disabled={props.disabled || revising || quote.trim() === ''}
                        onClick={() => void submitRevision()}
                    >
                        {revising ? 'Revising…' : 'Revise Selection'}
                    </Button>

                    <div className="kk-desk-revision-log">
                        <h4>Revision history ({props.chat.length})</h4>
                        {props.chat.length === 0 ? (
                            <p className="kk-desk-hint">No revision yet.</p>
                        ) : (
                            <ul className="kk-desk-chat" aria-label="Revision history">
                                {props.chat.map((message) => (
                                    <li key={message.id} className={`is-${message.role}`}>
                                        <Badge variant="ghost" size="xs">
                                            {message.role}
                                        </Badge>
                                        <span>{message.body}</span>
                                    </li>
                                ))}
                            </ul>
                        )}
                        <Button
                            variant="ghost"
                            size="xs"
                            disabled={props.disabled || props.undo.length === 0}
                            onClick={() => void props.onUndo()}
                        >
                            ↶ Undo last edit ({props.undo.length})
                        </Button>
                        {props.undo.length === 0 ? null : (
                            <ul className="kk-desk-undo" aria-label="Undo stack">
                                {props.undo.slice(0, 3).map((entry) => (
                                    <li key={entry.seq}>
                                        <span className="kk-desk-undo-field">
                                            #{entry.seq} {entry.field}
                                        </span>
                                        <Button
                                            variant="ghost"
                                            size="xs"
                                            disabled={props.disabled}
                                            onClick={() => void props.onUndo(entry.seq)}
                                        >
                                            Revert
                                        </Button>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                </section>
            </aside>

            <section className="kk-desk-article-canvas" aria-label="Article canvas">
                <div className="kk-desk-content-head kk-desk-canvas-toolbar">
                    <fieldset className="kk-desk-toggle kk-desk-fieldset" aria-label="Editor view">
                        {PANE_MODES.map((mode) => (
                            <Button
                                key={mode.id}
                                variant={pane === mode.id ? 'primary' : 'ghost'}
                                size="xs"
                                aria-pressed={pane === mode.id}
                                onClick={() => setPane(mode.id)}
                            >
                                {mode.label}
                            </Button>
                        ))}
                    </fieldset>
                    <div className="join kk-desk-locale-tabs" role="tablist" aria-label="Locale variants">
                        {localeTabs.map((tab) => (
                            <Button
                                key={tab.id}
                                variant={activeLocale === tab.id ? 'primary' : 'ghost'}
                                size="xs"
                                role="tab"
                                aria-selected={activeLocale === tab.id}
                                disabled={tab.source ? false : !tab.frozen}
                                onClick={() => setLocale(tab.id)}
                            >
                                {tab.label}
                            </Button>
                        ))}
                    </div>
                    <span className="kk-desk-counts">
                        {wordCount} words · {props.body.length} chars
                    </span>
                </div>

                {activeTab !== undefined && activeTab.source === false ? (
                    <p className="kk-desk-hint kk-desk-locale-banner">
                        Frozen {activeTab.label} variant
                        {activeTab.sha256 === undefined ? '' : ` · sha256 ${activeTab.sha256.slice(0, 12)}…`} — the
                        canvas shows the source text.
                    </p>
                ) : null}

                <div className={`kk-desk-canvas-panes is-${pane}`}>
                    {pane !== 'preview' ? (
                        <textarea
                            ref={editorRef}
                            className="textarea textarea-sm kk-desk-editor"
                            value={props.body}
                            onChange={(event) => props.onChange(event.target.value)}
                            // Selecting text is the revision trigger: the rail's quote chip follows it.
                            onSelect={(event) => {
                                const target = event.currentTarget;
                                const selected = target.value.slice(target.selectionStart, target.selectionEnd);
                                if (selected.trim() !== '') setQuote(selected);
                            }}
                            rows={22}
                            aria-label="Article body"
                            disabled={props.disabled}
                        />
                    ) : null}
                    {pane !== 'editor' ? (
                        // The preview builds React elements from parsed blocks, so a body containing HTML
                        // or a `javascript:` link can only ever render as text (no dangerous HTML API).
                        <div className="kk-desk-preview" data-testid="desk-preview">
                            {blocks.length === 0 ? <p className="kk-desk-hint">Nothing to preview yet.</p> : null}
                            {blocks.map((block) => (
                                <div key={`${block.line}-${block.kind}`} className="kk-desk-preview-block">
                                    {previewChildren(block, props.fileUrl)}
                                </div>
                            ))}
                        </div>
                    ) : null}
                </div>
            </section>

            <aside className="kk-desk-article-inspector" aria-label="Inspector">
                <section className="kk-desk-inspector-block">
                    <div className="kk-desk-section-head">
                        <h3>Quality &amp; Safety Gates</h3>
                        <span className="kk-desk-hint">{judges.length} judges</span>
                    </div>
                    <ul className="kk-desk-judges" aria-label="Quality and safety verdicts">
                        {judges.map((card) => (
                            <JudgeCard key={card.judge} card={card} />
                        ))}
                    </ul>
                    <Button
                        variant="ghost"
                        size="xs"
                        disabled={props.disabled}
                        onClick={() => void props.onRunQuality()}
                    >
                        Re-run All 3 Judges
                    </Button>
                </section>

                <section className="kk-desk-inspector-block">
                    <div className="kk-desk-section-head">
                        <h3>16:9 Cover Compositor</h3>
                        <span className="kk-desk-hint">
                            {COVER_WIDTH}×{COVER_HEIGHT}
                        </span>
                    </div>
                    <CoverCompositor
                        title={props.title}
                        coverText={props.coverText}
                        {...(coverSrc === undefined ? {} : { imageSrc: coverSrc })}
                    />
                    <input
                        className="input input-xs"
                        value={props.coverText}
                        onChange={(event) => props.onCoverText(event.target.value)}
                        aria-label="Cover overlay headline"
                        disabled={props.disabled}
                    />
                    <input
                        className="input input-xs"
                        value={props.coverPrompt}
                        onChange={(event) => props.onCoverPrompt(event.target.value)}
                        placeholder={cover.prompt === '' ? 'Cover image prompt' : cover.prompt}
                        aria-label="Cover image prompt"
                        disabled={props.disabled}
                    />
                    <div className="kk-desk-cover-actions">
                        <Button
                            variant="primary"
                            size="xs"
                            disabled={props.disabled}
                            onClick={() => {
                                void (async () => {
                                    const ok = await props.onRegenCover(
                                        props.coverPrompt.trim() === '' ? undefined : props.coverPrompt.trim(),
                                    );
                                    // A regenerated cover-raw.png replaces the transient uploaded preview.
                                    if (ok) setUploaded(null);
                                })();
                            }}
                        >
                            Regenerate Cover
                        </Button>
                        <label className="kk-desk-upload">
                            <span>Upload Image</span>
                            <input
                                type="file"
                                accept="image/*"
                                className="file-input file-input-xs"
                                aria-label="Upload cover image"
                                disabled={props.disabled}
                                onChange={(event) => void uploadCover(event.currentTarget.files?.[0])}
                            />
                        </label>
                    </div>
                </section>

                <section className="kk-desk-inspector-block">
                    <div className="kk-desk-section-head">
                        <h3>H2-Anchored Figures ({cover.images.length})</h3>
                    </div>
                    {cover.images.length === 0 ? (
                        <p className="kk-desk-hint">
                            No figure yet — run Plan &amp; Produce to render the plan's figures.
                        </p>
                    ) : (
                        <ul className="kk-desk-figures" aria-label="Anchored figures">
                            {cover.images.map((figure) => (
                                <li key={figure.filename}>
                                    <img src={props.fileUrl(figure.filename)} alt={figure.caption || figure.filename} />
                                    <span className="kk-desk-figure-anchor-label">{figure.anchor}</span>
                                    <Button
                                        variant="ghost"
                                        size="xs"
                                        disabled={props.disabled}
                                        onClick={() => void props.onRegenFigure(figure.anchor)}
                                    >
                                        ↻ Regen
                                    </Button>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
            </aside>
        </div>
    );
}
