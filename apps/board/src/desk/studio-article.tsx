import { Badge, Button } from '@gobing-ai/spur/board/ui';
import { useEffect, useMemo, useRef } from 'react';
import { COVER_HEIGHT, COVER_WIDTH, coverLayout, type MarkdownBlock, type MarkdownSpan, markdownBlocks } from './view';

/**
 * The article body of Studio (G868 R6, split out of `studio-panel.tsx`).
 *
 * The panel keeps the state and the mutation seam; this file renders one format: the editor with a
 * live Markdown preview, the 1920×1080 cover compositor, and the figure list. Selecting text in the
 * editor seeds the revision rail's quote — the one interaction the design calls
 * "selection-triggered revision".
 */

/** What the article body needs from the panel. */
export interface StudioArticleProps {
    title: string;
    body: string;
    onChange: (body: string) => void;
    /** Called with the selected passage, so the rail's quote box tracks the editor. */
    onSelectQuote: (quote: string) => void;
    /** The figure files this item produced (basenames inside its file dir). */
    figures: readonly { filename: string; caption?: string }[];
    /** Gateway-prefixed URL for a generated file. */
    fileUrl: (filename: string) => string;
    preview: boolean;
    onTogglePreview: () => void;
    disabled: boolean;
}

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

function renderSpan(span: MarkdownSpan, key: number) {
    if (span.kind === 'strong') return <strong key={key}>{span.text}</strong>;
    if (span.kind === 'em') return <em key={key}>{span.text}</em>;
    if (span.kind === 'code') return <code key={key}>{span.text}</code>;
    if (span.kind === 'link') {
        return (
            <a key={key} href={span.href} rel="noreferrer noopener">
                {span.text}
            </a>
        );
    }
    return <span key={key}>{span.text}</span>;
}

/** One parsed block as an element — the preview's only rendering path. */
function renderBlock(block: MarkdownBlock, index: number) {
    const spans = block.spans.map((span, position) => renderSpan(span, position));
    if (block.kind === 'heading') {
        const level = Math.min(6, Math.max(1, block.level ?? 1));
        const Tag = `h${level}` as const as 'h1';
        return <Tag key={index}>{spans}</Tag>;
    }
    if (block.kind === 'list-item') return <li key={index}>{spans}</li>;
    if (block.kind === 'quote') return <blockquote key={index}>{spans}</blockquote>;
    if (block.kind === 'code') {
        return (
            <pre key={index}>
                <code>{block.text ?? ''}</code>
            </pre>
        );
    }
    return <p key={index}>{spans}</p>;
}

/** The article body. */
export function StudioArticle(props: StudioArticleProps) {
    const blocks = useMemo(() => markdownBlocks(props.body), [props.body]);
    return (
        <div className="kk-desk-studio-article">
            <div className="kk-desk-content-head">
                <h3>{props.preview ? 'Preview' : 'Editor'}</h3>
                <div className="kk-desk-toggle">
                    <Button
                        variant={props.preview ? 'ghost' : 'primary'}
                        size="xs"
                        aria-pressed={!props.preview}
                        onClick={() => (props.preview ? props.onTogglePreview() : undefined)}
                    >
                        Editor
                    </Button>
                    <Button
                        variant={props.preview ? 'primary' : 'ghost'}
                        size="xs"
                        aria-pressed={props.preview}
                        onClick={() => (props.preview ? undefined : props.onTogglePreview())}
                    >
                        Preview
                    </Button>
                </div>
            </div>
            {props.preview ? (
                // The preview builds React elements from parsed blocks, so a body containing HTML or a
                // `javascript:` link can only ever render as text (no `dangerouslySetInnerHTML`).
                <div className="kk-desk-preview" data-testid="desk-preview">
                    {blocks.length === 0 ? <p className="kk-desk-hint">Nothing to preview yet.</p> : null}
                    {blocks.map((block, index) => renderBlock(block, index))}
                </div>
            ) : (
                <textarea
                    className="textarea textarea-sm kk-desk-editor"
                    value={props.body}
                    onChange={(event) => props.onChange(event.target.value)}
                    // Selecting text is the revision trigger: the rail's quote box follows it.
                    onSelect={(event) => {
                        const target = event.currentTarget;
                        const selected = target.value.slice(target.selectionStart, target.selectionEnd);
                        if (selected.trim() !== '') props.onSelectQuote(selected);
                    }}
                    rows={20}
                    aria-label="Article body"
                    disabled={props.disabled}
                />
            )}
            <CoverCompositor
                title={props.title}
                coverText={props.title}
                {...(props.figures[0] === undefined ? {} : { imageSrc: props.fileUrl(props.figures[0].filename) })}
            />
            <h3>Figures</h3>
            {props.figures.length === 0 ? (
                <p className="kk-desk-hint">No figure yet — run Produce to render the plan's figures.</p>
            ) : (
                <ul className="kk-desk-figures">
                    {props.figures.map((figure) => (
                        <li key={figure.filename}>
                            <img src={props.fileUrl(figure.filename)} alt={figure.caption ?? figure.filename} />
                            <Badge variant="ghost" size="xs">
                                {figure.filename}
                            </Badge>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
