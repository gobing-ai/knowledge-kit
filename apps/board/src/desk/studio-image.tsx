import { Badge, Button } from '@gobing-ai/spur/board/ui';
import { useEffect, useState } from 'react';
import type { DeskClient, DeskPresetEntry } from './client';

/**
 * The image body of Studio (G868 R6, split out of `studio-panel.tsx`).
 *
 * Image items are produced by the `image` job, so this body carries the two controls that job reads —
 * the prompt and the preset pair (`format` + `style`) — and the gallery of files the run rendered.
 * Preset names come from the read-only catalog (`GET /api/desk/presets`), so the picker never offers
 * a preset the workstation does not have.
 */

/** What the image body needs from the panel. */
export interface StudioImageProps {
    itemId: string;
    title: string;
    client: DeskClient;
    disabled: boolean;
    /** Gateway-prefixed URL for a generated file. */
    fileUrl: (filename: string) => string;
    /** The files this item already rendered. */
    gallery: readonly string[];
    /** Run the `image` production with the chosen job spec. */
    onProduce: (job: {
        kind: 'cover' | 'illustration' | 'free';
        prompt?: string;
        format?: string;
        style?: string;
    }) => Promise<void>;
}

/** The image body. */
export function StudioImage(props: StudioImageProps) {
    const [prompt, setPrompt] = useState('');
    const [formats, setFormats] = useState<DeskPresetEntry[]>([]);
    const [styles, setStyles] = useState<DeskPresetEntry[]>([]);
    const [format, setFormat] = useState('');
    const [style, setStyle] = useState('');
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        let cancelled = false;
        void props.client
            .presets()
            .then((catalog) => {
                if (cancelled) return;
                // The catalog is one flat list per family; the image family holds both axes.
                const images = catalog.image;
                setFormats(images.filter((entry) => entry.file.includes('/formats/')));
                setStyles(images.filter((entry) => entry.file.includes('/styles/')));
            })
            .catch(() => {
                // A missing catalog is not fatal: the pickers stay empty and the job uses its defaults.
                if (!cancelled) {
                    setFormats([]);
                    setStyles([]);
                }
            });
        return () => {
            cancelled = true;
        };
    }, [props.client]);

    const generate = async (): Promise<void> => {
        setBusy(true);
        try {
            await props.onProduce({
                kind: 'cover',
                ...(prompt.trim() === '' ? {} : { prompt: prompt.trim() }),
                ...(format === '' ? {} : { format }),
                ...(style === '' ? {} : { style }),
            });
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="kk-desk-studio-image">
            <h3>Generate an image</h3>
            <label>
                Prompt
                <textarea
                    className="textarea textarea-sm"
                    rows={3}
                    value={prompt}
                    onChange={(event) => setPrompt(event.target.value)}
                    placeholder={props.title}
                    aria-label="Image prompt"
                    disabled={props.disabled || busy}
                />
            </label>
            <div className="kk-desk-preset-pickers">
                <label>
                    Format
                    <select
                        className="select select-xs"
                        value={format}
                        onChange={(event) => setFormat(event.target.value)}
                        aria-label="Image format preset"
                        disabled={props.disabled || busy}
                    >
                        <option value="">default</option>
                        {formats.map((entry) => (
                            <option key={entry.name} value={entry.name}>
                                {entry.name}
                            </option>
                        ))}
                    </select>
                </label>
                <label>
                    Style
                    <select
                        className="select select-xs"
                        value={style}
                        onChange={(event) => setStyle(event.target.value)}
                        aria-label="Image style preset"
                        disabled={props.disabled || busy}
                    >
                        <option value="">default</option>
                        {styles.map((entry) => (
                            <option key={entry.name} value={entry.name}>
                                {entry.name}
                            </option>
                        ))}
                    </select>
                </label>
                <Button variant="primary" size="sm" disabled={props.disabled || busy} onClick={() => void generate()}>
                    {busy ? 'Rendering…' : 'Generate'}
                </Button>
            </div>

            <h3>Gallery</h3>
            {props.gallery.length === 0 ? (
                <p className="kk-desk-hint">Nothing rendered yet for this item.</p>
            ) : (
                <ul className="kk-desk-gallery" aria-label="Generated images">
                    {props.gallery.map((filename) => (
                        <li key={filename}>
                            <img src={props.fileUrl(filename)} alt={filename} />
                            <Badge variant="ghost" size="xs">
                                {filename}
                            </Badge>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
