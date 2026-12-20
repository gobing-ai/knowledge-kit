import { Badge, Button, Card, CardBody } from '@gobing-ai/spur/board/ui';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import type { DeskChatMessage, DeskProductionRow, DeskUndoEntry } from './client';
import { isSafePublicUrl } from './publish-drawer-view';
import {
    detectLocaleVariants,
    extractMarkdownOutline,
    type LocaleCode,
    type MarkdownBlock,
    parseDeskCover,
    parseInlineMarkdown,
    parseMarkdownBlocks,
    parseQualityVerdicts,
    type QualityJudgeCard,
    type QualityVerdict,
} from './studio-editorial-view';
import { COVER_HEIGHT, COVER_WIDTH, coverLayout, type DeskViewItem, parseRefs } from './view';

/**
 * The Editorial Studio article workbench (0558 R1-R3; 2-column layout aligned with Spur `Features`).
 *
 * Two columns: the collapsible left studio sidebar (Document Outline, attached refs, Style Card,
 * AI passage revision with persisted history & undo stack, Quality & Safety judge cards,
 * theme-reactive 16:9 Cover Compositor, and H2-anchored figure strip) and the wide `Features`-style
 * `.w-md-editor` / `.wmde-markdown` Markdown workbench with monochrome SVG icon toolbar,
 * right-aligned Edit / Split / Preview / Fullscreen controls, and host-synced `data-color-mode`.
 *
 * Zero HTML strings: block and inline tokens render exclusively as safe React elements.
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
    { id: 'editor', label: 'Editor', title: 'Edit code' },
    { id: 'split', label: 'Split', title: 'Live code' },
    { id: 'preview', label: 'Preview', title: 'Preview code' },
] as const;

type PaneMode = (typeof PANE_MODES)[number]['id'];

interface FormatAction {
    id: string;
    title: string;
    prefix: string;
    suffix: string;
    placeholder: string;
    icon: ReactNode;
}

const TOOLBAR_ICON_GROUPS: readonly (readonly FormatAction[])[] = [
    [
        {
            id: 'bold',
            title: 'Bold',
            prefix: '**',
            suffix: '**',
            placeholder: 'bold text',
            icon: (
                <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true">
                    <path d="M4 2h4.5a3.5 3.5 0 0 1 2.4 6.05A3.75 3.75 0 0 1 9.25 14H4V2Zm2.25 2.1v2.8h2.1a1.4 1.4 0 1 0 0-2.8h-2.1Zm0 4.8v3h2.8a1.5 1.5 0 0 0 0-3h-2.8Z" />
                </svg>
            ),
        },
        {
            id: 'italic',
            title: 'Italic',
            prefix: '*',
            suffix: '*',
            placeholder: 'italic text',
            icon: (
                <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true">
                    <path d="M6.5 2h6v1.8h-2.1l-2.6 8.4h2.1V14h-6v-1.8h2.05l2.6-8.4H6.5V2Z" />
                </svg>
            ),
        },
        {
            id: 'strike',
            title: 'Strikethrough',
            prefix: '~~',
            suffix: '~~',
            placeholder: 'strikethrough',
            icon: (
                <svg
                    viewBox="0 0 16 16"
                    width="12"
                    height="12"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    aria-hidden="true"
                >
                    <path d="M2.5 8h11" />
                    <path d="M11.2 4.8c-.3-1.2-1.5-2-3.2-2-1.9 0-3.2.9-3.2 2.2 0 1 .7 1.6 2 2" />
                    <path d="M4.8 11.2c.3 1.3 1.6 2.1 3.4 2.1 2 0 3.3-.9 3.3-2.3 0-.8-.4-1.4-1.2-1.8" />
                </svg>
            ),
        },
        {
            id: 'hr',
            title: 'Horizontal rule',
            prefix: '\n---\n',
            suffix: '',
            placeholder: '',
            icon: (
                <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true">
                    <path d="M2 7.25h12v1.5H2z" />
                </svg>
            ),
        },
        {
            id: 'heading',
            title: 'Heading',
            prefix: '## ',
            suffix: '',
            placeholder: 'Section heading',
            icon: (
                <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true">
                    <path d="M3 2.5h2.1v4.4h5.8V2.5H13v11h-2.1V8.8H5.1v4.7H3v-11Z" />
                </svg>
            ),
        },
    ],
    [
        {
            id: 'link',
            title: 'Link',
            prefix: '[',
            suffix: '](https://)',
            placeholder: 'link text',
            icon: (
                <svg
                    viewBox="0 0 16 16"
                    width="12"
                    height="12"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.4"
                    strokeLinecap="round"
                    aria-hidden="true"
                >
                    <path d="M6.8 9.2a3 3 0 0 0 4.24 0l2-2a3 3 0 1 0-4.24-4.24L7.7 4.06" />
                    <path d="M9.2 6.8a3 3 0 0 0-4.24 0l-2 2a3 3 0 1 0 4.24 4.24l1.1-1.1" />
                </svg>
            ),
        },
        {
            id: 'quote',
            title: 'Quote',
            prefix: '> ',
            suffix: '',
            placeholder: 'Quote',
            icon: (
                <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true">
                    <path d="M3.2 12.5c-1.1 0-1.7-.9-1.7-2.2 0-2.5 1.4-4.8 3.8-6.1l.8 1.2c-1.4.8-2.2 1.8-2.4 2.9.2-.1.5-.1.8-.1 1.2 0 2.1.9 2.1 2.1s-.9 2.2-2.2 2.2H3.2Zm6.6 0c-1.1 0-1.7-.9-1.7-2.2 0-2.5 1.4-4.8 3.8-6.1l.8 1.2c-1.4.8-2.2 1.8-2.4 2.9.2-.1.5-.1.8-.1 1.2 0 2.1.9 2.1 2.1s-.9 2.2-2.2 2.2H9.8Z" />
                </svg>
            ),
        },
        {
            id: 'code',
            title: 'Inline code',
            prefix: '`',
            suffix: '`',
            placeholder: 'code',
            icon: (
                <svg
                    viewBox="0 0 16 16"
                    width="12"
                    height="12"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                >
                    <path d="M5.5 4.5 2 8l3.5 3.5" />
                    <path d="M10.5 4.5 14 8l-3.5 3.5" />
                </svg>
            ),
        },
        {
            id: 'codeblock',
            title: 'Code block',
            prefix: '```\n',
            suffix: '\n```',
            placeholder: 'code',
            icon: (
                <svg
                    viewBox="0 0 16 16"
                    width="12"
                    height="12"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.35"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                >
                    <rect x="1.75" y="2.5" width="12.5" height="11" rx="1.5" />
                    <path d="M6.2 5.7 4.2 8l2 2.3M9.8 5.7l2 2.3-2 2.3" />
                </svg>
            ),
        },
        {
            id: 'image',
            title: 'Image',
            prefix: '![',
            suffix: '](image.png)',
            placeholder: 'alt',
            icon: (
                <svg
                    viewBox="0 0 16 16"
                    width="12"
                    height="12"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.35"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                >
                    <rect x="2" y="2.75" width="12" height="10.5" rx="1.5" />
                    <circle cx="5.75" cy="6.25" r="1.1" fill="currentColor" stroke="none" />
                    <path d="M3.5 11.75 6.8 8.4l2.1 2.1 1.7-1.6 2 2.85" />
                </svg>
            ),
        },
        {
            id: 'table',
            title: 'Table',
            prefix: '| Col 1 | Col 2 |\n| --- | --- |\n| ',
            suffix: ' | Val 2 |',
            placeholder: 'Val 1',
            icon: (
                <svg
                    viewBox="0 0 16 16"
                    width="12"
                    height="12"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.3"
                    aria-hidden="true"
                >
                    <rect x="2" y="2.75" width="12" height="10.5" rx="1.2" />
                    <path d="M2 6.5h12M2 10h12M6.5 6.5v6.75" />
                </svg>
            ),
        },
    ],
    [
        {
            id: 'ul',
            title: 'Unordered list',
            prefix: '- ',
            suffix: '',
            placeholder: 'List item',
            icon: (
                <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true">
                    <circle cx="3" cy="4" r="1.2" />
                    <circle cx="3" cy="8" r="1.2" />
                    <circle cx="3" cy="12" r="1.2" />
                    <path d="M6 3.25h8v1.5H6zm0 4h8v1.5H6zm0 4h8v1.5H6z" />
                </svg>
            ),
        },
        {
            id: 'ol',
            title: 'Ordered list',
            prefix: '1. ',
            suffix: '',
            placeholder: 'List item',
            icon: (
                <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true">
                    <path d="M2.2 3.1H3.4v2.6H2.6V3.9H2.2v-.8Zm-.3 4.8c0-.7.55-1.15 1.3-1.15s1.25.4 1.25 1c0 .45-.25.75-.75 1.1l-.7.5h1.5v.7H1.9v-.55l1.2-.9c.3-.2.45-.4.45-.65 0-.25-.18-.4-.45-.4s-.45.15-.48.45H1.9Zm.1 4.1h1.1c.2 0 .35-.1.35-.28s-.15-.27-.4-.27h-.5v-.6h.5c.22 0 .35-.1.35-.25s-.13-.25-.35-.25-.38.1-.4.3h-.75c.03-.55.45-.9 1.18-.9.68 0 1.12.3 1.12.78 0 .3-.18.5-.46.6.32.1.52.32.52.68 0 .52-.48.88-1.22.88-.78 0-1.25-.36-1.26-.95h.22Z" />
                    <path d="M6 3.25h8v1.5H6zm0 4h8v1.5H6zm0 4h8v1.5H6z" />
                </svg>
            ),
        },
        {
            id: 'task',
            title: 'Task list',
            prefix: '- [ ] ',
            suffix: '',
            placeholder: 'Task item',
            icon: (
                <svg
                    viewBox="0 0 16 16"
                    width="12"
                    height="12"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.35"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                >
                    <rect x="2" y="3" width="4.2" height="4.2" rx="0.8" />
                    <path d="M3.1 5.1 4 6l1.3-1.4M8.5 5.1h5.5" />
                    <rect x="2" y="9" width="4.2" height="4.2" rx="0.8" />
                    <path d="M8.5 11.1h5.5" />
                </svg>
            ),
        },
    ],
];

function PaneIcon(props: { mode: PaneMode }) {
    if (props.mode === 'editor') {
        return (
            <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true">
                <path d="M2 2.5h12v11H2v-11Zm1.4 1.4v8.2H8V3.9H3.4Zm5.9 0v8.2h3.3V3.9H9.3Z" opacity="0.35" />
                <path d="M2 2.5h7.3v11H2v-11Zm1.4 1.4v8.2h4.5V3.9H3.4Z" />
            </svg>
        );
    }
    if (props.mode === 'split') {
        return (
            <svg
                viewBox="0 0 16 16"
                width="14"
                height="14"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
                aria-hidden="true"
            >
                <rect x="2" y="2.75" width="12" height="10.5" rx="1.2" />
                <path d="M8 2.75v10.5" />
            </svg>
        );
    }
    return (
        <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true">
            <path d="M2 2.5h12v11H2v-11Zm1.4 1.4v8.2h3.3V3.9H3.4Zm4.6 0v8.2h4.6V3.9H8Z" opacity="0.35" />
            <path d="M6.7 2.5H14v11H6.7v-11Zm1.4 1.4v8.2h4.5V3.9H8.1Z" />
        </svg>
    );
}

function SidebarIcon() {
    return (
        <svg
            viewBox="0 0 16 16"
            width="13"
            height="13"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.35"
            aria-hidden="true"
        >
            <rect x="1.75" y="2.5" width="12.5" height="11" rx="1.5" />
            <path d="M5.75 2.5v11" />
        </svg>
    );
}

function FullscreenIcon(props: { active: boolean }) {
    if (props.active) {
        return (
            <svg
                viewBox="0 0 16 16"
                width="13"
                height="13"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
            >
                <path d="M6 2.5v3.5H2.5M10 2.5v3.5h3.5M6 13.5V10H2.5M10 13.5V10h3.5" />
            </svg>
        );
    }
    return (
        <svg
            viewBox="0 0 16 16"
            width="13"
            height="13"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            <path d="M2.5 6V2.5H6M13.5 6V2.5H10M2.5 10v3.5H6M13.5 10v3.5H10" />
        </svg>
    );
}

function readHostColorMode(): 'light' | 'dark' {
    if (typeof document === 'undefined') return 'light';
    const theme = (document.documentElement.getAttribute('data-theme') ?? '').toLowerCase();
    return theme.includes('dark') ? 'dark' : 'light';
}

/** Read and observe the host document's `data-theme` so `.w-md-editor` and `<canvas>` match light/dark mode. */
function useHostColorMode(): 'light' | 'dark' {
    const [mode, setMode] = useState<'light' | 'dark'>(readHostColorMode);

    useEffect(() => {
        if (typeof MutationObserver === 'undefined' || typeof document === 'undefined') return;
        const observer = new MutationObserver(() => setMode(readHostColorMode()));
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
        return () => observer.disconnect();
    }, []);

    return mode;
}

/** The 1920×1080 cover compositor: HTML5 Canvas reactive to light/dark theme changes. */
export function CoverCompositor(props: { title: string; coverText: string; imageSrc?: string }) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const colorMode = useHostColorMode();
    const layout = useMemo(() => coverLayout(props.title, props.coverText), [props.title, props.coverText]);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (canvas === null) return;
        canvas.width = COVER_WIDTH;
        canvas.height = COVER_HEIGHT;
        const context = canvas.getContext('2d');
        if (context === null) return;
        void colorMode;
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
    }, [layout, props.imageSrc, colorMode]);

    return (
        <figure className="kk-desk-cover">
            <canvas ref={canvasRef} width={COVER_WIDTH} height={COVER_HEIGHT} aria-label="Cover preview" />
            <figcaption className="font-mono">
                {COVER_WIDTH}×{COVER_HEIGHT} · Typographic fallback when no cover image exists.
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

/** Render inline Markdown tokens as safe React nodes (zero HTML strings). */
function renderInline(text: string): ReactNode {
    const tokens = parseInlineMarkdown(text);
    if (tokens.length === 0) return text;
    return tokens.map((token, idx) => {
        const key = `${idx}-${token.kind}`;
        if (token.kind === 'code') return <code key={key}>{token.text}</code>;
        if (token.kind === 'strong') return <strong key={key}>{token.text}</strong>;
        if (token.kind === 'em') return <em key={key}>{token.text}</em>;
        if (token.kind === 'del') return <del key={key}>{token.text}</del>;
        if (token.kind === 'link') {
            return (
                <a key={key} href={token.href} target="_blank" rel="noopener noreferrer">
                    {token.label}
                </a>
            );
        }
        return <span key={key}>{token.text}</span>;
    });
}

/** One parsed block rendered to align with Spur's `Features` `.wmde-markdown` presentation. */
function previewChildren(block: MarkdownBlock, fileUrl: (filename: string) => string): ReactNode {
    if (block.kind === 'heading') {
        const level = Math.min(6, Math.max(1, block.level));
        const Tag = `h${level}` as 'h1';
        return <Tag>{renderInline(block.text)}</Tag>;
    }
    if (block.kind === 'paragraph') return <p>{renderInline(block.text)}</p>;
    if (block.kind === 'blockquote') return <blockquote>{renderInline(block.text)}</blockquote>;
    if (block.kind === 'hr') return <hr />;
    if (block.kind === 'code') {
        return (
            <div className="kk-desk-code-block">
                {block.lang === '' ? null : <span className="kk-desk-code-lang font-mono">{block.lang}</span>}
                <pre>
                    <code className={block.lang === '' ? undefined : `language-${block.lang}`}>{block.text}</code>
                </pre>
            </div>
        );
    }
    if (block.kind === 'list') {
        const items = block.items.map((item) => <li key={item}>{renderInline(item)}</li>);
        return block.ordered ? <ol>{items}</ol> : <ul>{items}</ul>;
    }
    if (block.anchor !== null) {
        return (
            <figure className="kk-desk-figure-anchor" data-anchor={block.anchor}>
                <Badge variant="primary" size="xs" className="badge-soft font-mono">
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

/** Judge badges: PASS green, NEEDS_REVISION warning, FAIL error, UNKNOWN neutral soft. */
function verdictVariant(verdict: QualityVerdict): 'success' | 'warning' | 'error' | 'neutral' {
    if (verdict === 'PASS') return 'success';
    if (verdict === 'NEEDS_REVISION') return 'warning';
    if (verdict === 'FAIL') return 'error';
    return 'neutral';
}

function verdictDotClass(verdict: QualityVerdict): string {
    if (verdict === 'PASS') return 'kk-desk-status-success';
    if (verdict === 'NEEDS_REVISION') return 'kk-desk-status-warning';
    if (verdict === 'FAIL') return 'kk-desk-status-error';
    return 'kk-desk-status-muted';
}

/** One Quality & Safety judge card with its findings. */
function JudgeCard(props: { card: QualityJudgeCard }) {
    const { card } = props;
    return (
        <li className={`kk-desk-judge is-${card.verdict.toLowerCase()}`} data-judge={card.judge}>
            <div className="kk-desk-judge-head">
                <span className="kk-desk-judge-skill-wrap">
                    <span className={`status ${verdictDotClass(card.verdict)}`} aria-hidden="true" />
                    <span className="kk-desk-judge-skill">{card.skill}</span>
                </span>
                <Badge variant={verdictVariant(card.verdict)} size="xs" className="badge-soft font-mono">
                    {card.verdict}
                </Badge>
            </div>
            {card.findings.length > 0 ? (
                <details className="kk-desk-judge-findings">
                    <summary className="kk-desk-judge-findings-summary">{card.findings.length} finding(s)</summary>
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

/** The article workbench: collapsible studio sidebar | `Features`-style `.w-md-editor` canvas. */
export function StudioArticle(props: StudioArticleProps) {
    const colorMode = useHostColorMode();
    const [pane, setPane] = useState<PaneMode>('preview');
    const [showRail, setShowRail] = useState(true);
    const [fullscreen, setFullscreen] = useState(false);
    const [quote, setQuote] = useState('');
    const [instruction, setInstruction] = useState('');
    const [revising, setRevising] = useState(false);
    const [locale, setLocale] = useState<'source' | LocaleCode>('source');
    const editorRef = useRef<HTMLTextAreaElement | null>(null);
    const previewRef = useRef<HTMLDivElement | null>(null);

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
    const coverSrc =
        uploaded !== null
            ? props.fileUrl(uploaded)
            : cover.filename === null
              ? undefined
              : props.fileUrl(cover.filename);

    useEffect(() => {
        if (!fullscreen) return;
        const onKeyDown = (event: KeyboardEvent): void => {
            if (event.key === 'Escape') setFullscreen(false);
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [fullscreen]);

    const jumpToHeading = (line: number): void => {
        if (pane === 'preview') {
            previewRef.current?.querySelector(`[data-line="${line}"]`)?.scrollIntoView({
                behavior: 'smooth',
                block: 'start',
            });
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
        const lineHeight = Number.parseFloat(getComputedStyle(textarea).lineHeight) || 20;
        textarea.scrollTop = Math.max(0, (line - 1) * lineHeight - 48);
    };

    const applyFormat = (prefix: string, suffix: string, placeholder: string): void => {
        if (props.disabled) return;
        if (pane === 'preview') setPane('split');
        const textarea = editorRef.current;
        if (textarea === null) {
            const snippet = `${prefix}${placeholder}${suffix}`;
            props.onChange(props.body === '' ? snippet : `${props.body}\n${snippet}`);
            return;
        }
        const start = textarea.selectionStart;
        const end = textarea.selectionEnd;
        const selected = props.body.slice(start, end) || placeholder;
        const inserted = `${prefix}${selected}${suffix}`;
        const next = `${props.body.slice(0, start)}${inserted}${props.body.slice(end)}`;
        props.onChange(next);
        requestAnimationFrame(() => {
            textarea.focus();
            textarea.setSelectionRange(start + prefix.length, start + prefix.length + selected.length);
        });
    };

    const submitRevision = async (): Promise<void> => {
        if (quote.trim() === '') return;
        setRevising(true);
        try {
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

    const workbenchClass = ['kk-desk-studio-article', 'kk-desk-article-workbench', showRail ? '' : 'no-rail']
        .filter((name) => name !== '')
        .join(' ');

    const modeClass =
        pane === 'editor'
            ? 'w-md-editor-show-edit'
            : pane === 'preview'
              ? 'w-md-editor-show-preview'
              : 'w-md-editor-show-live';

    const mdShellClass = [
        'w-md-editor',
        'wmde-markdown-var',
        modeClass,
        'kk-desk-article-canvas',
        'kk-desk-md-shell',
        fullscreen ? 'w-md-editor-fullscreen is-fullscreen' : '',
    ]
        .filter((name) => name !== '')
        .join(' ');

    const formatDisabled = props.disabled || pane === 'preview';

    return (
        <div className={workbenchClass}>
            {showRail ? (
                <aside className="kk-desk-studio-rail kk-desk-article-rail" aria-label="Studio sidebar">
                    <Card variant="bordered" className="card-border bg-base-100 shadow-sm kk-desk-rail-card">
                        <CardBody>
                            <section className="kk-desk-rail-block">
                                <div className="kk-desk-section-head">
                                    <h3>Document Outline</h3>
                                    <Badge variant="neutral" size="xs" className="badge-soft font-mono">
                                        {outline.length}
                                    </Badge>
                                </div>
                                {outline.length === 0 ? (
                                    <p className="kk-desk-hint">Add ## headings to navigate sections.</p>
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
                                                    <Badge variant="primary" size="xs" className="badge-soft">
                                                        fig
                                                    </Badge>
                                                ) : null}
                                            </li>
                                        ))}
                                    </ol>
                                )}
                            </section>

                            <section className="kk-desk-rail-block">
                                <div className="kk-desk-section-head">
                                    <h3>Attached refs</h3>
                                    <Badge variant="neutral" size="xs" className="badge-soft font-mono">
                                        {refs.length}
                                    </Badge>
                                </div>
                                {refs.length === 0 ? (
                                    <p className="kk-desk-hint">No Collect reference attached.</p>
                                ) : (
                                    <ul className="kk-desk-rail-refs" aria-label="Attached references">
                                        {refs.map((ref, position) => {
                                            const label = ref.title ?? ref.url ?? ref.itemId ?? 'reference';
                                            const safeHref =
                                                ref.url !== undefined && isSafePublicUrl(ref.url) ? ref.url : null;
                                            return (
                                                <li key={`${ref.kind}-${ref.itemId ?? ref.url ?? position}`}>
                                                    <Badge variant="ghost" size="xs" className="font-mono">
                                                        {ref.kind}
                                                    </Badge>
                                                    {safeHref === null ? (
                                                        <span>{label}</span>
                                                    ) : (
                                                        <a
                                                            href={safeHref}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="kk-desk-rail-ref-link"
                                                            title={safeHref}
                                                        >
                                                            {label}
                                                        </a>
                                                    )}
                                                </li>
                                            );
                                        })}
                                    </ul>
                                )}
                            </section>

                            <section className="kk-desk-rail-block">
                                <h3>Style Card</h3>
                                <select
                                    className="select select-sm w-full"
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
                                    <div className="alert alert-soft kk-desk-alert-primary kk-desk-quote-chip">
                                        <span className="kk-desk-quote-label">Selected passage</span>
                                        <span className="kk-desk-quote-text">{quote}</span>
                                        <Button
                                            variant="ghost"
                                            size="xs"
                                            className="kk-desk-btn-circle"
                                            onClick={() => setQuote('')}
                                            aria-label="Clear quote"
                                        >
                                            ×
                                        </Button>
                                    </div>
                                )}
                                <textarea
                                    className="textarea textarea-sm w-full kk-desk-instruction"
                                    rows={3}
                                    value={instruction}
                                    onChange={(event) => setInstruction(event.target.value)}
                                    placeholder="Tell AI how to rewrite (tighter hook, drop hedging…)"
                                    aria-label="Revision instruction"
                                    disabled={props.disabled}
                                />
                                <Button
                                    variant="primary"
                                    size="xs"
                                    className="w-full"
                                    disabled={props.disabled || revising || quote.trim() === ''}
                                    loading={revising}
                                    onClick={() => void submitRevision()}
                                >
                                    {revising ? 'Revising…' : 'Revise Selection'}
                                </Button>

                                <details className="kk-desk-rail-disclosure">
                                    <summary>Revision history ({props.chat.length})</summary>
                                    {props.chat.length === 0 ? (
                                        <p className="kk-desk-hint">No revision yet.</p>
                                    ) : (
                                        <ul className="kk-desk-chat" aria-label="Revision history">
                                            {props.chat.map((message) => (
                                                <li key={message.id} className={`is-${message.role}`}>
                                                    <Badge variant="ghost" size="xs" className="font-mono">
                                                        {message.role}
                                                    </Badge>
                                                    <span>{message.body}</span>
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                </details>

                                <details className="kk-desk-rail-disclosure">
                                    <summary>Undo stack ({props.undo.length})</summary>
                                    <div className="kk-desk-undo-wrap">
                                        <Button
                                            variant="outline"
                                            size="xs"
                                            className="w-full"
                                            disabled={props.disabled || props.undo.length === 0}
                                            onClick={() => void props.onUndo()}
                                        >
                                            ↶ Undo last edit ({props.undo.length})
                                        </Button>
                                        {props.undo.length === 0 ? null : (
                                            <ul className="kk-desk-undo" aria-label="Undo stack">
                                                {props.undo.slice(0, 5).map((entry) => (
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
                                </details>
                            </section>
                        </CardBody>
                    </Card>

                    <Card variant="bordered" className="card-border bg-base-100 shadow-sm kk-desk-rail-card">
                        <CardBody>
                            <div className="kk-desk-section-head">
                                <h3>Quality &amp; Safety Gates</h3>
                                <Badge variant="neutral" size="xs" className="badge-soft font-mono">
                                    {judges.length} judges
                                </Badge>
                            </div>
                            <ul className="kk-desk-judges" aria-label="Quality and safety verdicts">
                                {judges.map((card) => (
                                    <JudgeCard key={card.judge} card={card} />
                                ))}
                            </ul>
                            <Button
                                variant="outline"
                                size="xs"
                                className="w-full"
                                disabled={props.disabled}
                                onClick={() => void props.onRunQuality()}
                            >
                                Re-run All 3 Judges
                            </Button>
                        </CardBody>
                    </Card>

                    <Card variant="bordered" className="card-border bg-base-100 shadow-sm kk-desk-rail-card">
                        <CardBody>
                            <div className="kk-desk-section-head">
                                <h3>16:9 Cover Compositor</h3>
                                <Badge variant="ghost" size="xs" className="font-mono">
                                    {COVER_WIDTH}×{COVER_HEIGHT}
                                </Badge>
                            </div>
                            <CoverCompositor
                                title={props.title}
                                coverText={props.coverText}
                                {...(coverSrc === undefined ? {} : { imageSrc: coverSrc })}
                            />
                            <label className="kk-desk-field">
                                <span>Overlay headline</span>
                                <input
                                    className="input input-xs w-full"
                                    value={props.coverText}
                                    onChange={(event) => props.onCoverText(event.target.value)}
                                    placeholder="Optional cover title override"
                                    aria-label="Cover overlay headline"
                                    disabled={props.disabled}
                                />
                            </label>
                            <label className="kk-desk-field">
                                <span>Cover image prompt</span>
                                <input
                                    className="input input-xs w-full"
                                    value={props.coverPrompt}
                                    onChange={(event) => props.onCoverPrompt(event.target.value)}
                                    placeholder={cover.prompt === '' ? 'Describe the cover scene…' : cover.prompt}
                                    aria-label="Cover image prompt"
                                    disabled={props.disabled}
                                />
                            </label>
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
                                            if (ok) setUploaded(null);
                                        })();
                                    }}
                                >
                                    Regenerate Cover
                                </Button>
                                <label
                                    className={`btn btn-outline btn-xs kk-desk-upload-btn${props.disabled ? ' btn-disabled' : ''}`}
                                >
                                    <span>Upload Image</span>
                                    <input
                                        type="file"
                                        accept="image/*"
                                        className="sr-only"
                                        aria-label="Upload cover image"
                                        disabled={props.disabled}
                                        onChange={(event) => void uploadCover(event.currentTarget.files?.[0])}
                                    />
                                </label>
                            </div>
                        </CardBody>
                    </Card>

                    <Card variant="bordered" className="card-border bg-base-100 shadow-sm kk-desk-rail-card">
                        <CardBody>
                            <div className="kk-desk-section-head">
                                <h3>H2-Anchored Figures</h3>
                                <Badge variant="neutral" size="xs" className="badge-soft font-mono">
                                    {cover.images.length}
                                </Badge>
                            </div>
                            {cover.images.length === 0 ? (
                                <p className="kk-desk-hint">
                                    No figure yet — run Plan &amp; Produce to render the plan&apos;s figures.
                                </p>
                            ) : (
                                <ul className="kk-desk-figures" aria-label="Anchored figures">
                                    {cover.images.map((figure) => (
                                        <li key={figure.filename} className="kk-desk-figure-card">
                                            <img
                                                src={props.fileUrl(figure.filename)}
                                                alt={figure.caption || figure.filename}
                                            />
                                            <span className="kk-desk-figure-anchor-label font-mono">
                                                {figure.anchor}
                                            </span>
                                            <Button
                                                variant="outline"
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
                        </CardBody>
                    </Card>
                </aside>
            ) : null}

            <section className={mdShellClass} data-color-mode={colorMode} aria-label="Article canvas">
                <div className="w-md-editor-toolbar kk-desk-canvas-toolbar">
                    <ul className="kk-desk-toolbar-left" aria-label="Markdown formatting">
                        <li className={showRail ? 'active' : undefined}>
                            <button
                                type="button"
                                className="kk-desk-tb-btn"
                                aria-label="Toggle sidebar"
                                title="Toggle studio sidebar"
                                aria-pressed={showRail}
                                onClick={() => setShowRail((open) => !open)}
                            >
                                <SidebarIcon />
                            </button>
                        </li>
                        <li className="w-md-editor-toolbar-divider" aria-hidden="true" />
                        {TOOLBAR_ICON_GROUPS.map((group, groupIndex) => (
                            <li key={group[0]?.id ?? groupIndex} className="kk-desk-toolbar-group">
                                <ul className="kk-desk-toolbar-sublist">
                                    {group.map((action) => (
                                        <li key={action.id}>
                                            <button
                                                type="button"
                                                className="kk-desk-tb-btn"
                                                title={action.title}
                                                aria-label={action.title}
                                                disabled={formatDisabled}
                                                onClick={() =>
                                                    applyFormat(action.prefix, action.suffix, action.placeholder)
                                                }
                                            >
                                                {action.icon}
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                                {groupIndex < TOOLBAR_ICON_GROUPS.length - 1 ? (
                                    <span className="w-md-editor-toolbar-divider" aria-hidden="true" />
                                ) : null}
                            </li>
                        ))}
                    </ul>

                    <div className="kk-desk-toolbar-right">
                        <ul className="kk-desk-toggle" aria-label="Editor view">
                            {PANE_MODES.map((mode) => (
                                <li key={mode.id} className={pane === mode.id ? 'active' : undefined}>
                                    <button
                                        type="button"
                                        className="kk-desk-tb-btn"
                                        aria-label={mode.label}
                                        title={mode.title}
                                        aria-pressed={pane === mode.id}
                                        onClick={() => setPane(mode.id)}
                                    >
                                        <PaneIcon mode={mode.id} />
                                    </button>
                                </li>
                            ))}
                        </ul>
                        <span className="w-md-editor-toolbar-divider" aria-hidden="true" />
                        <ul>
                            <li className={fullscreen ? 'active' : undefined}>
                                <button
                                    type="button"
                                    className="kk-desk-tb-btn"
                                    aria-label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                                    title={fullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen'}
                                    aria-pressed={fullscreen}
                                    onClick={() => setFullscreen((full) => !full)}
                                >
                                    <FullscreenIcon active={fullscreen} />
                                </button>
                            </li>
                        </ul>
                    </div>
                </div>

                {activeTab !== undefined && activeTab.source === false ? (
                    <div className="alert alert-soft kk-desk-alert-info kk-desk-locale-banner">
                        <span>
                            Frozen {activeTab.label} variant
                            {activeTab.sha256 === undefined ? '' : ` · sha256 ${activeTab.sha256.slice(0, 12)}…`} — the
                            canvas shows the source text.
                        </span>
                    </div>
                ) : null}

                <div className={`kk-desk-canvas-panes is-${pane}`}>
                    {pane !== 'preview' ? (
                        <textarea
                            ref={editorRef}
                            className="kk-desk-editor font-mono"
                            value={props.body}
                            onChange={(event) => props.onChange(event.target.value)}
                            onSelect={(event) => {
                                const target = event.currentTarget;
                                const selected = target.value.slice(target.selectionStart, target.selectionEnd);
                                if (selected.trim() !== '') setQuote(selected);
                            }}
                            placeholder="Write Markdown here… Use ## headings to populate the outline."
                            rows={24}
                            aria-label="Article body"
                            disabled={props.disabled}
                        />
                    ) : null}
                    {pane !== 'editor' ? (
                        <div ref={previewRef} className="kk-desk-preview wmde-markdown" data-testid="desk-preview">
                            {blocks.length === 0 ? (
                                <p className="kk-desk-hint">Nothing to preview yet.</p>
                            ) : (
                                blocks.map((block) => (
                                    <div
                                        key={`${block.line}-${block.kind}`}
                                        className="kk-desk-preview-block"
                                        data-line={block.line}
                                    >
                                        {previewChildren(block, props.fileUrl)}
                                    </div>
                                ))
                            )}
                        </div>
                    ) : null}
                </div>

                <div className="kk-desk-md-footer">
                    <div className="kk-desk-md-footer-left">
                        <div className="kk-desk-locale-tabs" role="tablist" aria-label="Locale variants">
                            {localeTabs.map((tab) => (
                                <Button
                                    key={tab.id}
                                    variant="ghost"
                                    size="xs"
                                    className={`kk-desk-locale-btn${activeLocale === tab.id ? ' is-active' : ''}`}
                                    role="tab"
                                    aria-selected={activeLocale === tab.id}
                                    disabled={tab.source ? false : !tab.frozen}
                                    onClick={() => setLocale(tab.id)}
                                >
                                    {tab.label}
                                </Button>
                            ))}
                        </div>
                        <span className="kk-desk-counts font-mono">
                            {wordCount} words · {props.body.length} chars
                        </span>
                    </div>
                    <span className="kk-desk-md-hint font-mono">
                        {fullscreen
                            ? 'Press Esc to exit fullscreen'
                            : pane === 'preview'
                              ? 'Switch to Edit or Split to edit Markdown'
                              : 'Select text to seed AI revision'}
                    </span>
                </div>
            </section>
        </div>
    );
}
