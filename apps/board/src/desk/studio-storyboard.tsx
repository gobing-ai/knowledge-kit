import { Button } from '@gobing-ai/spur/board/ui';
import { useState } from 'react';
import { type DeskViewShot, lightboxShot, shotTiles } from './view';

/**
 * The storyboard body of Studio (G868 R6, split out of `studio-panel.tsx`).
 *
 * Every recorded shot is rendered — the old 6-tile bento silently hid shots 7+, which made a 12-shot
 * script look like a 6-shot one. The lightbox shows the actual frame beside the prompts, and the
 * two mutations (`revise` on the visual, `produce/regen` on one frame) stay in the panel's seam.
 */

/** What the storyboard body needs from the panel. */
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
}

/** The storyboard body. */
export function StudioStoryboard(props: StudioStoryboardProps) {
    const [open, setOpen] = useState<number | null>(null);
    const [prompt, setPrompt] = useState('');
    const [busy, setBusy] = useState(false);
    // No slice: every shot the script recorded is on screen (G868 R6).
    const tiles = shotTiles(props.shots);
    // A frame belongs to the tile (`src` → `frame`), while the lightbox edits the SHOT itself; both
    // are looked up by shot number so a missing frame is `null`, never a broken <img>.
    const lightbox = lightboxShot(props.shots, open);
    const openFrame = open === null ? null : (tiles.find((tile) => tile.no === open)?.frame ?? null);

    const run = async (action: () => Promise<void>): Promise<void> => {
        setBusy(true);
        try {
            await action();
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="kk-desk-studio-storyboard">
            <div className="kk-desk-content-head">
                <h3>Storyboard ({props.shots.length} shots)</h3>
                <label>
                    Shots
                    <input
                        className="input input-xs"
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
                    variant="ghost"
                    size="sm"
                    disabled={props.disabled || busy}
                    onClick={() => void run(props.onProduce)}
                >
                    Produce storyboard
                </Button>
            </div>
            {tiles.length === 0 ? (
                <p className="kk-desk-hint">No shots yet — produce the storyboard to render the grid.</p>
            ) : (
                <ul className="kk-desk-bento" aria-label="Shots">
                    {tiles.map((tile) => (
                        <li key={tile.no} className={`kk-desk-shot is-${tile.status}`}>
                            <button type="button" onClick={() => setOpen(tile.no)}>
                                <span className="kk-desk-shot-no">{tile.label}</span>
                                <strong>{tile.shot}</strong>
                                <p>{tile.visual}</p>
                                {tile.voice === '' ? null : <p className="kk-desk-shot-voice">{tile.voice}</p>}
                                {tile.frame === null ? null : (
                                    <img src={props.frameUrl(tile.frame)} alt={`Shot ${tile.no}`} />
                                )}
                                <small>{tile.status}</small>
                            </button>
                        </li>
                    ))}
                </ul>
            )}

            {lightbox === null ? null : (
                <div role="dialog" aria-modal="true" aria-label={`Shot ${lightbox.no}`} className="kk-desk-lightbox">
                    <h3>
                        Shot {lightbox.no} · {lightbox.seconds}s
                    </h3>
                    {openFrame === null ? (
                        <p className="kk-desk-hint">No frame rendered for this shot yet.</p>
                    ) : (
                        <img src={props.frameUrl(openFrame)} alt={`Shot ${lightbox.no} frame`} />
                    )}
                    <p>{lightbox.visual}</p>
                    <p>{lightbox.voice}</p>
                    <label>
                        Revise this shot
                        <textarea
                            className="textarea textarea-sm"
                            value={prompt}
                            rows={2}
                            onChange={(event) => setPrompt(event.target.value)}
                            aria-label="Shot revision"
                            disabled={props.disabled || busy}
                        />
                    </label>
                    <div className="kk-desk-actions">
                        <Button
                            variant="ghost"
                            size="sm"
                            disabled={props.disabled || busy || prompt.trim() === ''}
                            onClick={() =>
                                void run(async () => props.onRevise(lightbox, prompt)).then(() => setPrompt(''))
                            }
                        >
                            Revise shot
                        </Button>
                        <Button
                            variant="ghost"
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
        </div>
    );
}
