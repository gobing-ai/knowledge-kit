import { Badge, Button } from '@gobing-ai/spur/board/ui';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DeskClient, DeskProductionRow } from './client';
import { PublishDrawer } from './publish-drawer';
import {
    COVER_HEIGHT,
    COVER_WIDTH,
    clampShotCount,
    coverLayout,
    DESK_MODES,
    type DeskMode,
    type DeskViewItem,
    type DeskViewShot,
    lightboxShot,
    MAX_SHOTS,
    MODE_LABELS,
    shotTiles,
    storyboardVisible,
} from './view';

/**
 * Studio — the split workbench: conversational revision rail beside the article workspace
 * (G864/0509 R1, design §3 `studio-panel.tsx`).
 *
 * The panel owns the edit state for exactly one item and the shell mounts it with `key={item.id}`, so
 * switching items can never leak a half-edited draft into the next one. Every mutation goes back
 * through the shell's guarded `run`, which keeps the lock mapping and the refresh in one place.
 */

/** What the shell reports back for one mutation. */
export interface MutationResult {
    ok: boolean;
    code?: string;
    message?: string;
}

/** What the Studio panel needs from the shell. */
export interface StudioPanelProps {
    /** The item open in Studio. */
    item: DeskViewItem;
    client: DeskClient;
    /** True when the action plane is locked (every write control disables). */
    disabled: boolean;
    /** The tab the Back button names. */
    backLabel: string;
    onBack: () => void;
    /** Execute one guarded mutation through the shell (lock mapping + refresh); `false` when refused. */
    run: (action: () => Promise<MutationResult>, okMessage: string) => Promise<boolean>;
    /** Gateway-prefixed URL for a storyboard frame file. */
    frameUrl: (frame: string) => string;
}

/** The storyboard renders six 16:9 tiles as a 2×3 bento, per the design. */
const STORYBOARD_TILES = 6;

/** The 1920×1080 cover compositor: an HTML5 Canvas with a typographic fallback. */
function CoverCompositor(props: { title: string; coverText: string; imageSrc?: string }) {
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

/** The Studio workbench for one item. */
export function StudioPanel(props: StudioPanelProps) {
    const [draftTitle, setDraftTitle] = useState(props.item.title);
    const [draftBody, setDraftBody] = useState(props.item.body);
    const [quote, setQuote] = useState('');
    const [revising, setRevising] = useState(false);
    const [mode, setMode] = useState<DeskMode>('article');
    const [shotCount, setShotCount] = useState(0);
    const [shots, setShots] = useState<DeskViewShot[]>([]);
    const [lightbox, setLightbox] = useState<number | null>(null);
    const [shotPrompt, setShotPrompt] = useState('');
    const [productions, setProductions] = useState<DeskProductionRow[]>([]);
    /** The item revision whose detail is already on screen, so a refresh cannot re-read it twice. */
    const [loadedRevision, setLoadedRevision] = useState<number | null>(null);

    // Keep the editor in sync when a server-side mutation (revise, undo, produce) updates the item.
    useEffect(() => {
        setDraftTitle(props.item.title);
        setDraftBody(props.item.body);
    }, [props.item.title, props.item.body]);

    const loadShots = useCallback(async (): Promise<void> => {
        try {
            const detail = await props.client.item(props.item.id);
            // The drawer lists publish receipts from the same read, so one detail fetch serves both.
            setProductions(detail.productions ?? []);
            const storyboard = (detail.productions ?? []).find(
                (row) => row.kind === 'storyboard' && row.shotsJson !== null,
            );
            if (storyboard?.shotsJson == null) {
                setShots([]);
                return;
            }
            setShots(JSON.parse(storyboard.shotsJson) as DeskViewShot[]);
            setMode('script-storyboard');
        } catch {
            setShots([]);
            setProductions([]);
        }
    }, [props.client, props.item.id]);

    // `updatedAt` moves on every shell refresh, so a publish/freeze/revision re-reads the receipts;
    // the revision guard means one read per revision even when both dependencies change together.
    useEffect(() => {
        if (loadedRevision === props.item.updatedAt) return;
        setLoadedRevision(props.item.updatedAt);
        void loadShots();
    }, [loadShots, props.item.updatedAt, loadedRevision]);

    const save = async (): Promise<void> => {
        await props.run(
            () =>
                props.client.op({
                    op: 'item.update',
                    id: props.item.id,
                    patch: { title: draftTitle, body: draftBody },
                }),
            'saved',
        );
    };

    const act = async (path: string, okMessage: string): Promise<void> => {
        await props.run(() => props.client.post(path, { id: props.item.id }), okMessage);
    };

    const reviseSelection = async (): Promise<void> => {
        if (quote.trim() === '') return;
        setRevising(true);
        await props.run(
            () =>
                props.client.post('revise', {
                    id: props.item.id,
                    message: `Revise this passage: ${quote}`,
                    quote,
                }),
            'revision applied',
        );
        setRevising(false);
        setQuote('');
    };

    const produce = async (): Promise<void> => {
        await props.run(
            () =>
                props.client.post('produce', {
                    id: props.item.id,
                    mode,
                    ...(mode === 'script-storyboard' ? { shots: shotCount } : {}),
                }),
            mode === 'script-storyboard' ? 'storyboard produced' : 'article produced',
        );
        await loadShots();
    };

    const reviseShot = async (shot: DeskViewShot): Promise<void> => {
        if (shotPrompt.trim() === '') return;
        await props.run(
            () =>
                props.client.post('revise', {
                    id: props.item.id,
                    message: `Revise shot ${shot.no}: ${shotPrompt}`,
                    quote: shot.visual,
                }),
            `shot ${shot.no} revised`,
        );
        setShotPrompt('');
        await loadShots();
    };

    const regenerateShot = async (shot: DeskViewShot): Promise<void> => {
        await props.run(
            () => props.client.post('produce/regen', { id: props.item.id, target: 'shot', index: shot.no }),
            `shot ${shot.no} regenerated`,
        );
        await loadShots();
    };

    const open = lightboxShot(shots, lightbox);
    const tiles = shotTiles(shots).slice(0, STORYBOARD_TILES);

    return (
        <section className="kk-desk-studio" aria-label="Studio">
            <header className="kk-desk-studio-head">
                <Button variant="ghost" size="sm" onClick={props.onBack}>
                    ← Back to {props.backLabel}
                </Button>
                <h2>Studio</h2>
                <Badge variant="outline" size="xs">
                    {MODE_LABELS[mode]}
                </Badge>
            </header>

            {/* Left rail: the conversational revision surface. */}
            <aside className="kk-desk-studio-rail" aria-label="Revision rail">
                <h3>Revise a passage</h3>
                <label>
                    Selected passage
                    <textarea
                        className="textarea textarea-sm"
                        value={quote}
                        onChange={(event) => setQuote(event.target.value)}
                        rows={3}
                        placeholder="Paste or select the sentence to rewrite…"
                        aria-label="Selected passage"
                    />
                </label>
                <Button
                    variant="primary"
                    size="sm"
                    disabled={props.disabled || revising || quote.trim() === ''}
                    onClick={() => void reviseSelection()}
                >
                    {revising ? 'Revising…' : 'Revise selection'}
                </Button>
                <Button
                    variant="ghost"
                    size="sm"
                    disabled={props.disabled}
                    onClick={() => void act('undo', 'reverted')}
                >
                    Undo last edit
                </Button>
                <p className="kk-desk-hint">
                    A revision rewrites only the quoted passage and is recorded as one undo step.
                </p>
            </aside>

            {/* Right workspace: hero header over the editor/production split. */}
            <div className="kk-desk-studio-main">
                <header className="kk-desk-hero-header">
                    <div className="kk-desk-hero-fields">
                        <input
                            className="input input-sm kk-desk-title"
                            value={draftTitle}
                            onChange={(event) => setDraftTitle(event.target.value)}
                            aria-label="Title"
                        />
                        <div className="kk-desk-actions">
                            <Button variant="primary" size="sm" disabled={props.disabled} onClick={() => void save()}>
                                Save
                            </Button>
                            <Button
                                variant="ghost"
                                size="sm"
                                disabled={props.disabled}
                                onClick={() => void act('undo', 'reverted the last edit')}
                            >
                                Undo
                            </Button>
                            <Button
                                variant="ghost"
                                size="sm"
                                disabled={props.disabled}
                                onClick={() => void act('quality', 'quality gates ran')}
                            >
                                Quality gates
                            </Button>
                            <Button
                                variant="ghost"
                                size="sm"
                                disabled={props.disabled}
                                onClick={() => void act('freeze', 'article frozen')}
                            >
                                Freeze
                            </Button>
                            <Button
                                variant="ghost"
                                size="sm"
                                disabled={props.disabled}
                                onClick={() => void act('publish', 'draft publish launched')}
                            >
                                Publish (draft)
                            </Button>
                            <Button
                                variant="ghost"
                                size="sm"
                                disabled={props.disabled}
                                onClick={() => void act('export', 'exported locally')}
                            >
                                Export
                            </Button>
                        </div>
                    </div>
                    <CoverCompositor title={draftTitle} coverText={props.item.title} />
                </header>

                <div className="kk-desk-studio-body">
                    <textarea
                        className="textarea textarea-sm kk-desk-editor"
                        value={draftBody}
                        onChange={(event) => setDraftBody(event.target.value)}
                        rows={20}
                        aria-label={mode === 'article' ? 'Article body' : 'Script'}
                    />
                    <div className="kk-desk-production">
                        <fieldset className="kk-desk-mode">
                            <legend>Production</legend>
                            <label>
                                Mode
                                <select
                                    className="select select-xs"
                                    value={mode}
                                    onChange={(event) => setMode(event.target.value as DeskMode)}
                                >
                                    {DESK_MODES.map((candidate) => (
                                        <option key={candidate} value={candidate}>
                                            {MODE_LABELS[candidate]}
                                        </option>
                                    ))}
                                </select>
                            </label>
                            {mode === 'script-storyboard' ? (
                                <label>
                                    Shots
                                    <input
                                        className="input input-xs"
                                        type="number"
                                        min={0}
                                        max={MAX_SHOTS}
                                        value={shotCount}
                                        onChange={(event) => setShotCount(clampShotCount(Number(event.target.value)))}
                                        aria-label="Shot count"
                                    />
                                </label>
                            ) : null}
                            <Button variant="ghost" size="sm" disabled={props.disabled} onClick={() => void produce()}>
                                Produce
                            </Button>
                        </fieldset>

                        {storyboardVisible(mode, shots) ? (
                            <section className="kk-desk-storyboard" aria-label="Storyboard">
                                <h3>
                                    Storyboard ({tiles.length}
                                    {shots.length > STORYBOARD_TILES ? ` of ${shots.length}` : ''} shots)
                                </h3>
                                <ul className="kk-desk-bento">
                                    {tiles.map((tile) => (
                                        <li key={tile.no} className={`kk-desk-shot is-${tile.status}`}>
                                            <button type="button" onClick={() => setLightbox(tile.no)}>
                                                <span className="kk-desk-shot-no">{tile.label}</span>
                                                <strong>{tile.shot}</strong>
                                                <p>{tile.visual}</p>
                                                {tile.voice === '' ? null : (
                                                    <p className="kk-desk-shot-voice">{tile.voice}</p>
                                                )}
                                                {tile.frame === null ? null : (
                                                    <img src={props.frameUrl(tile.frame)} alt={`Shot ${tile.no}`} />
                                                )}
                                                <small>{tile.status}</small>
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            </section>
                        ) : null}
                    </div>
                </div>

                {open === null ? null : (
                    <div role="dialog" aria-label={`Shot ${open.no}`} className="kk-desk-lightbox">
                        <h3>
                            Shot {open.no} · {open.seconds}s
                        </h3>
                        <p>{open.visual}</p>
                        <p>{open.voice}</p>
                        <label>
                            Revise this shot
                            <textarea
                                className="textarea textarea-sm"
                                value={shotPrompt}
                                rows={2}
                                onChange={(event) => setShotPrompt(event.target.value)}
                                aria-label="Shot revision"
                            />
                        </label>
                        <div className="kk-desk-actions">
                            <Button
                                variant="ghost"
                                size="sm"
                                disabled={props.disabled || shotPrompt.trim() === ''}
                                onClick={() => void reviseShot(open)}
                            >
                                Revise shot
                            </Button>
                            <Button
                                variant="ghost"
                                size="sm"
                                disabled={props.disabled}
                                onClick={() => void regenerateShot(open)}
                            >
                                Regenerate
                            </Button>
                            <Button variant="ghost" size="sm" onClick={() => setLightbox(null)}>
                                Close
                            </Button>
                        </div>
                    </div>
                )}
                <PublishDrawer
                    client={props.client}
                    itemId={props.item.id}
                    disabled={props.disabled}
                    run={props.run}
                    productions={productions}
                />
            </div>
        </section>
    );
}
