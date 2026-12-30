import { VIDEO_RENDER_PROVIDERS } from '@gobing-ai/kk-core/video-providers';
import { Badge, type BadgeVariant, Button, Card, CardBody } from '@gobing-ai/spur/board/ui';
import { useEffect, useRef, useState } from 'react';
import type { DeskClient, DeskProductionRow, DeskPromoteVideoPayload } from './client';
import {
    hasStoryboardSection,
    parseVideoBriefProduction,
    STORYBOARD_CHARACTERS_HEADING,
    STORYBOARD_LOGLINE_HEADING,
    setStoryboardSection,
    storyboardSection,
    type VideoVerification,
    verificationSummaryLine,
} from './studio-av-view';
import { type DeskViewShot, lightboxShot, shotTiles } from './view';

/**
 * The storyboard body of Studio (G868 R6, upgraded 0559 R3).
 *
 * Every recorded shot is rendered — the old 6-tile bento silently hid shots 7+, which made a 12-shot
 * script look like a 6-shot one. Logline and the locked character sheet stay editable beside the
 * uncapped grid, the lightbox is a real daisyUI modal `<dialog>`, and the Promote Storyboard → Video
 * bridge materializes a schema-valid `brief.yaml` through `POST /api/desk/storyboard/promote-video`.
 */

/** The promotion request the storyboard form posts (the panel adds nothing but the item id). */
export type StoryboardPromotePayload = Omit<DeskPromoteVideoPayload, 'id'>;

/** What the storyboard body needs from the panel / A/V shell. */
export interface StudioStoryboardProps {
    shots: readonly DeskViewShot[];
    disabled: boolean;
    /** Gateway-prefixed URL for a rendered frame (shots store a filename in `src`). */
    frameUrl: (frame: string) => string;
    /** Revise one shot's visual with an operator prompt. */
    onRevise: (shot: DeskViewShot, prompt: string) => Promise<void>;
    /** Re-render one frame against the same characters sheet. */
    onRegenerate: (shot: DeskViewShot) => Promise<void>;
    /** Ask the panel to produce/extend the storyboard. */
    onProduce: () => Promise<void>;
    /** Shot count the produce call should ask for. */
    shotCount: number;
    onShotCount: (count: number) => void;
    maxShots: number;
    /** The item's editable Markdown draft (logline / characters sections live here). */
    body: string;
    onBody: (body: string) => void;
    /** Client seam for the promote route (the panel's guarded `run` wraps the result). */
    client: DeskClient;
    productions: readonly DeskProductionRow[];
    /** The locked character sheet the latest storyboard production rendered with. */
    characters: string;
    /** Promote the storyboard into a `kk-video-generate` brief.yaml. */
    onPromote: (payload: StoryboardPromotePayload) => Promise<{ ok: boolean; code?: string; message?: string }>;
    /** Desk-relative paths of the item's rendered audio assets (the promote selector's choices). */
    audioAssets?: readonly string[];
    /** Parsed `verification.json` from the latest launched run, when one exists. */
    verification?: VideoVerification;
}

const VIDEO_FORMATS = ['editorial', 'avatar', 'hybrid-pip'] as const;
const VIDEO_STYLES = ['neutral', 'daily-ai', 'salty-pilot'] as const;
// B9 / 0586: one shared name list for every video surface.
const VIDEO_PROVIDERS = VIDEO_RENDER_PROVIDERS;

function shotStatusVariant(status: string): BadgeVariant {
    if (status === 'done' || status === 'rendered' || status === 'succeeded') return 'success';
    if (status === 'failed' || status === 'error') return 'error';
    if (status === 'running' || status === 'active') return 'primary';
    return 'neutral';
}

function shotStatusDot(status: string): string {
    if (status === 'done' || status === 'rendered' || status === 'succeeded') return 'kk-desk-status-success';
    if (status === 'failed' || status === 'error') return 'kk-desk-status-error';
    if (status === 'running' || status === 'active') return 'kk-desk-status-primary';
    return 'kk-desk-status-muted';
}

/** The storyboard body. */
export function StudioStoryboard(props: StudioStoryboardProps) {
    const [open, setOpen] = useState<number | null>(null);
    const [prompt, setPrompt] = useState('');
    const [busy, setBusy] = useState(false);
    const [promoteOpen, setPromoteOpen] = useState(false);
    const [audioPath, setAudioPath] = useState('');
    const [videoFormat, setVideoFormat] = useState<(typeof VIDEO_FORMATS)[number]>('editorial');
    const [videoStyle, setVideoStyle] = useState<(typeof VIDEO_STYLES)[number]>('neutral');
    const [provider, setProvider] = useState('');
    const [allowEditorialFallback, setAllowEditorialFallback] = useState(false);
    const [createVideoItem, setCreateVideoItem] = useState(true);
    const [promoteError, setPromoteError] = useState<string | null>(null);
    const dialogRef = useRef<HTMLDialogElement | null>(null);
    const promoteRef = useRef<HTMLDialogElement | null>(null);
    // No slice: every shot the script recorded is on screen (G868 R6).
    const tiles = shotTiles(props.shots);
    // A frame belongs to the tile (`src` → `frame`), while the lightbox edits the SHOT itself; both
    // are looked up by shot number so a missing frame is `null`, never a broken <img>.
    const lightbox = lightboxShot(props.shots, open);
    const openFrame = open === null ? null : (tiles.find((tile) => tile.no === open)?.frame ?? null);
    const logline = storyboardSection(props.body, STORYBOARD_LOGLINE_HEADING);
    // The body's section is the editable draft; the latest production's locked sheet is only the seed
    // until the operator edits it (otherwise the pinned value would revert every body edit).
    const charactersSheet = hasStoryboardSection(props.body, STORYBOARD_CHARACTERS_HEADING)
        ? storyboardSection(props.body, STORYBOARD_CHARACTERS_HEADING)
        : props.characters;
    const briefProduction = props.productions.find((row) => row.kind === 'video-brief');
    const brief = briefProduction === undefined ? null : parseVideoBriefProduction(briefProduction.outputJson);

    useEffect(() => {
        const dialog = dialogRef.current;
        if (dialog === null) return;
        if (open === null) {
            if (dialog.open) dialog.close();
            return;
        }
        if (!dialog.open) dialog.showModal();
        dialog.querySelector<HTMLButtonElement>('button')?.focus();
    }, [open]);

    useEffect(() => {
        const dialog = promoteRef.current;
        if (dialog === null) return;
        if (!promoteOpen) {
            if (dialog.open) dialog.close();
            return;
        }
        if (!dialog.open) dialog.showModal();
        dialog.querySelector<HTMLInputElement>('input')?.focus();
    }, [promoteOpen]);

    const run = async (action: () => Promise<void>): Promise<void> => {
        setBusy(true);
        try {
            await action();
        } finally {
            setBusy(false);
        }
    };

    const promote = async (): Promise<void> => {
        setBusy(true);
        setPromoteError(null);
        try {
            const result = await props.onPromote({
                audioPath: audioPath.trim(),
                format: videoFormat,
                style: videoStyle,
                ...(provider === '' ? {} : { provider: provider as (typeof VIDEO_PROVIDERS)[number] }),
                ...(allowEditorialFallback ? { allowEditorialFallback: true } : {}),
                createVideoItem,
            });
            if (result.ok) {
                setPromoteOpen(false);
            } else {
                setPromoteError(result.message ?? result.code ?? 'promotion refused');
            }
        } finally {
            setBusy(false);
        }
    };

    const renderedCount = tiles.filter((tile) => tile.frame !== null).length;
    const failedCount = tiles.filter((tile) => tile.status === 'failed').length;

    return (
        <div className="kk-desk-studio-storyboard">
            <div className="kk-desk-storyboard-layout">
                <aside className="kk-desk-storyboard-notes" aria-label="Storyboard notes">
                    <Card variant="bordered" className="card-border bg-base-100 shadow-sm kk-desk-av-card">
                        <CardBody>
                            <div className="kk-desk-section-head">
                                <h3>Logline &amp; Characters</h3>
                                <Badge variant="primary" size="xs" className="badge-soft kk-desk-badge-nowrap">
                                    Consistency lock
                                </Badge>
                            </div>
                            <label className="kk-desk-brief-field">
                                <span>Logline</span>
                                <textarea
                                    className="textarea textarea-sm w-full"
                                    rows={2}
                                    aria-label="Logline"
                                    data-testid="storyboard-logline"
                                    value={logline}
                                    disabled={props.disabled || busy}
                                    onChange={(event) =>
                                        props.onBody(
                                            setStoryboardSection(
                                                props.body,
                                                STORYBOARD_LOGLINE_HEADING,
                                                event.target.value,
                                            ),
                                        )
                                    }
                                />
                            </label>
                            <label className="kk-desk-brief-field">
                                <span>Locked Character &amp; Palette Sheet</span>
                                <textarea
                                    className="textarea textarea-sm w-full kk-desk-editor font-mono"
                                    rows={5}
                                    aria-label="Locked Character Sheet"
                                    data-testid="storyboard-characters"
                                    value={charactersSheet}
                                    disabled={props.disabled || busy}
                                    onChange={(event) =>
                                        props.onBody(
                                            setStoryboardSection(
                                                props.body,
                                                STORYBOARD_CHARACTERS_HEADING,
                                                event.target.value,
                                            ),
                                        )
                                    }
                                />
                            </label>
                            <div className="kk-desk-sb-produce-row">
                                <label className="kk-desk-storyboard-count">
                                    <span>Shots</span>
                                    <input
                                        className="input input-sm"
                                        type="number"
                                        min={0}
                                        max={props.maxShots}
                                        value={props.shotCount}
                                        onChange={(event) => props.onShotCount(Number(event.target.value))}
                                        aria-label="Shot count"
                                        disabled={props.disabled || busy}
                                    />
                                </label>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={props.disabled || busy}
                                    onClick={() => void run(props.onProduce)}
                                >
                                    Produce storyboard
                                </Button>
                            </div>
                            <Button
                                variant="primary"
                                size="sm"
                                className="w-full"
                                data-testid="storyboard-promote"
                                disabled={props.disabled || busy}
                                onClick={() => setPromoteOpen(true)}
                            >
                                Promote Storyboard → Video brief.yaml
                            </Button>
                        </CardBody>
                    </Card>

                    {brief === null ? null : (
                        <Card
                            variant="bordered"
                            className="card-border bg-base-100 shadow-sm kk-desk-av-card"
                            data-testid="storyboard-video-brief"
                        >
                            <CardBody>
                                <div className="kk-desk-section-head">
                                    <h3>Promoted video brief</h3>
                                    <Badge variant="primary" size="xs" className="badge-soft font-mono">
                                        {brief.format} · {brief.style}
                                    </Badge>
                                </div>
                                <p className="kk-desk-hint font-mono">
                                    {brief.briefFile} · {brief.shotCount} shot(s)
                                    {brief.runtimeFile === null ? ' · local editorial' : ` · ${brief.runtimeFile}`}
                                </p>
                            </CardBody>
                        </Card>
                    )}

                    {props.verification === undefined || !props.verification.available ? null : (
                        <Card
                            variant="bordered"
                            className="card-border bg-base-100 shadow-sm kk-desk-av-card"
                            data-testid="storyboard-verification"
                        >
                            <CardBody>
                                <div className="kk-desk-section-head">
                                    <div className="kk-desk-av-title-group">
                                        <span
                                            className={`status ${props.verification.passed ? 'kk-desk-status-success' : 'kk-desk-status-error'}`}
                                            aria-hidden="true"
                                        />
                                        <h3>MP4 verification</h3>
                                    </div>
                                    <Badge variant="neutral" size="xs" className="badge-soft font-mono">
                                        verification.json
                                    </Badge>
                                </div>
                                <p className="kk-desk-hint">{verificationSummaryLine(props.verification)}</p>
                            </CardBody>
                        </Card>
                    )}
                </aside>

                <section className="kk-desk-storyboard-deck" aria-label="Shot deck">
                    <Card variant="bordered" className="card-border bg-base-100 shadow-sm kk-desk-av-card">
                        <CardBody>
                            <div className="kk-desk-content-head">
                                <div className="kk-desk-av-title-group">
                                    <h3>Storyboard</h3>
                                    <Badge variant="neutral" size="xs" className="badge-soft font-mono">
                                        {props.shots.length} shots
                                    </Badge>
                                </div>
                                {tiles.length === 0 ? null : (
                                    <div className="kk-desk-av-badges">
                                        <Badge variant="success" size="xs" className="badge-soft font-mono">
                                            {renderedCount} rendered
                                        </Badge>
                                        {failedCount > 0 ? (
                                            <Badge variant="error" size="xs" className="badge-soft font-mono">
                                                {failedCount} failed
                                            </Badge>
                                        ) : null}
                                    </div>
                                )}
                            </div>
                            {tiles.length === 0 ? (
                                <p className="kk-desk-hint">
                                    No shots yet — produce the storyboard to render the grid.
                                </p>
                            ) : (
                                <ul className="kk-desk-bento" aria-label="Shots">
                                    {tiles.map((tile) => (
                                        <li key={tile.no} className={`kk-desk-shot is-${tile.status}`}>
                                            <button
                                                type="button"
                                                className="kk-desk-shot-btn"
                                                onClick={() => setOpen(tile.no)}
                                            >
                                                {tile.frame === null ? (
                                                    <span className="kk-desk-shot-placeholder font-mono">No frame</span>
                                                ) : (
                                                    <img src={props.frameUrl(tile.frame)} alt={`Shot ${tile.no}`} />
                                                )}
                                                <span className="kk-desk-shot-body">
                                                    <span className="kk-desk-shot-meta">
                                                        <Badge variant="ghost" size="xs" className="font-mono">
                                                            {tile.label}
                                                        </Badge>
                                                        <span className="kk-desk-shot-status">
                                                            <span
                                                                className={`status ${shotStatusDot(tile.status)}`}
                                                                aria-hidden="true"
                                                            />
                                                            <Badge
                                                                variant={shotStatusVariant(tile.status)}
                                                                size="xs"
                                                                className="badge-soft font-mono"
                                                            >
                                                                {tile.status}
                                                            </Badge>
                                                        </span>
                                                    </span>
                                                    <strong className="kk-desk-shot-title">{tile.shot}</strong>
                                                    <span className="kk-desk-shot-visual">{tile.visual}</span>
                                                    {tile.voice === '' ? null : (
                                                        <span className="kk-desk-shot-voice">{tile.voice}</span>
                                                    )}
                                                </span>
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </CardBody>
                    </Card>
                </section>
            </div>

            <dialog
                ref={dialogRef}
                className="modal kk-desk-lightbox-modal"
                aria-label={lightbox === null ? 'Shot preview' : `Shot ${lightbox.no}`}
                onCancel={(event) => {
                    event.preventDefault();
                    setOpen(null);
                }}
            >
                {lightbox === null ? null : (
                    <div className="modal-box kk-desk-lightbox">
                        <div className="kk-desk-section-head">
                            <h3>
                                Shot {lightbox.no} · {lightbox.seconds}s
                            </h3>
                            <Button variant="ghost" size="xs" onClick={() => setOpen(null)} aria-label="Close">
                                ×
                            </Button>
                        </div>
                        {openFrame === null ? (
                            <div className="kk-desk-shot-placeholder font-mono">
                                No frame rendered for this shot yet.
                            </div>
                        ) : (
                            <img
                                className="kk-desk-lightbox-img"
                                src={props.frameUrl(openFrame)}
                                alt={`Shot ${lightbox.no} frame`}
                            />
                        )}
                        <p className="kk-desk-lightbox-copy">{lightbox.visual}</p>
                        {lightbox.voice === '' ? null : <p className="kk-desk-hint">{lightbox.voice}</p>}
                        <label className="kk-desk-brief-field">
                            <span>Revise this shot</span>
                            <textarea
                                className="textarea textarea-sm w-full"
                                value={prompt}
                                rows={2}
                                onChange={(event) => setPrompt(event.target.value)}
                                aria-label="Shot revision"
                                disabled={props.disabled || busy}
                            />
                        </label>
                        <div className="kk-desk-lightbox-actions">
                            <Button
                                variant="primary"
                                size="sm"
                                loading={busy}
                                disabled={props.disabled || busy || prompt.trim() === ''}
                                onClick={() =>
                                    void run(async () => props.onRevise(lightbox, prompt)).then(() => setPrompt(''))
                                }
                            >
                                Revise shot
                            </Button>
                            <Button
                                variant="outline"
                                size="sm"
                                disabled={props.disabled || busy}
                                onClick={() => void run(() => props.onRegenerate(lightbox))}
                            >
                                Regenerate
                            </Button>
                            <Button variant="ghost" size="sm" onClick={() => setOpen(null)}>
                                Close
                            </Button>
                        </div>
                    </div>
                )}
            </dialog>

            <dialog
                ref={promoteRef}
                className="modal kk-desk-lightbox-modal"
                aria-label="Promote storyboard to video brief"
                onCancel={(event) => {
                    event.preventDefault();
                    setPromoteOpen(false);
                }}
            >
                {promoteOpen ? (
                    <div className="modal-box kk-desk-lightbox kk-desk-promote-modal">
                        <div className="kk-desk-section-head">
                            <h3>Promote Storyboard → Video brief.yaml</h3>
                            <Button variant="ghost" size="xs" onClick={() => setPromoteOpen(false)} aria-label="Close">
                                ×
                            </Button>
                        </div>
                        <p className="kk-desk-hint">
                            Writes a schema-valid brief.yaml from the storyboard shots and an existing audio file inside
                            the works root. Local editorial is the default; a GPU provider is written to a sibling
                            runtime.yaml only when chosen here.
                        </p>
                        {promoteError === null ? null : (
                            <div role="alert" className="alert alert-soft kk-desk-alert-error">
                                <span>{promoteError}</span>
                            </div>
                        )}
                        {props.audioAssets !== undefined && props.audioAssets.length > 0 ? (
                            <label className="kk-desk-field">
                                <span>Audio asset</span>
                                <select
                                    className="select select-sm w-full"
                                    aria-label="Audio asset"
                                    data-testid="promote-audio-select"
                                    value={props.audioAssets.includes(audioPath) ? audioPath : ''}
                                    disabled={props.disabled || busy}
                                    onChange={(event) => setAudioPath(event.target.value)}
                                >
                                    <option value="">— pick an audio asset —</option>
                                    {(props.audioAssets ?? []).map((asset) => (
                                        <option key={asset} value={asset}>
                                            {asset}
                                        </option>
                                    ))}
                                </select>
                            </label>
                        ) : null}
                        <label className="kk-desk-brief-field">
                            <span>Audio asset path</span>
                            <input
                                className="input input-sm w-full"
                                type="text"
                                aria-label="Audio path"
                                data-testid="promote-audio-path"
                                placeholder="files/<item>/take.wav"
                                value={audioPath}
                                disabled={props.disabled || busy}
                                onChange={(event) => setAudioPath(event.target.value)}
                            />
                        </label>
                        <div className="kk-desk-av-fields">
                            <label className="kk-desk-field">
                                <span>Format</span>
                                <select
                                    className="select select-sm w-full"
                                    aria-label="Video format"
                                    data-testid="promote-format"
                                    value={videoFormat}
                                    disabled={props.disabled || busy}
                                    onChange={(event) =>
                                        setVideoFormat(event.target.value as (typeof VIDEO_FORMATS)[number])
                                    }
                                >
                                    {VIDEO_FORMATS.map((option) => (
                                        <option key={option} value={option}>
                                            {option}
                                        </option>
                                    ))}
                                </select>
                            </label>
                            <label className="kk-desk-field">
                                <span>Style</span>
                                <select
                                    className="select select-sm w-full"
                                    aria-label="Video style"
                                    data-testid="promote-style"
                                    value={videoStyle}
                                    disabled={props.disabled || busy}
                                    onChange={(event) =>
                                        setVideoStyle(event.target.value as (typeof VIDEO_STYLES)[number])
                                    }
                                >
                                    {VIDEO_STYLES.map((option) => (
                                        <option key={option} value={option}>
                                            {option}
                                        </option>
                                    ))}
                                </select>
                            </label>
                            <label className="kk-desk-field">
                                <span>Runtime provider</span>
                                <select
                                    className="select select-sm w-full"
                                    aria-label="Runtime provider"
                                    data-testid="promote-provider"
                                    value={provider}
                                    disabled={props.disabled || busy}
                                    onChange={(event) => setProvider(event.target.value)}
                                >
                                    <option value="">local editorial (default)</option>
                                    {VIDEO_PROVIDERS.map((option) => (
                                        <option key={option} value={option}>
                                            {option}
                                        </option>
                                    ))}
                                </select>
                            </label>
                        </div>
                        <label className="kk-desk-av-check">
                            <input
                                type="checkbox"
                                className="checkbox checkbox-xs checkbox-primary"
                                aria-label="Allow editorial fallback"
                                data-testid="promote-fallback"
                                checked={allowEditorialFallback}
                                disabled={props.disabled || busy}
                                onChange={(event) => setAllowEditorialFallback(event.target.checked)}
                            />
                            <span>Allow editorial fallback</span>
                        </label>
                        <label className="kk-desk-av-check">
                            <input
                                type="checkbox"
                                className="checkbox checkbox-xs checkbox-primary"
                                aria-label="Create video item"
                                data-testid="promote-create-item"
                                checked={createVideoItem}
                                disabled={props.disabled || busy}
                                onChange={(event) => setCreateVideoItem(event.target.checked)}
                            />
                            <span>Create a video item to launch kk-video-generate on</span>
                        </label>
                        <div className="kk-desk-lightbox-actions">
                            <Button variant="ghost" size="sm" onClick={() => setPromoteOpen(false)}>
                                Cancel
                            </Button>
                            <Button
                                variant="primary"
                                size="sm"
                                loading={busy}
                                data-testid="promote-submit"
                                disabled={props.disabled || busy || audioPath.trim() === ''}
                                onClick={() => void promote()}
                            >
                                {busy ? 'Promoting…' : 'Promote to brief.yaml'}
                            </Button>
                        </div>
                    </div>
                ) : null}
            </dialog>
        </div>
    );
}

/** Re-exported type so the panel can type its promote handler without a second import. */
export type { DeskPromoteVideoPayload };
