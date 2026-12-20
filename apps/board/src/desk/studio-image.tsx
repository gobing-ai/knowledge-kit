import { Badge, Button } from '@gobing-ai/spur/board/ui';
import { useEffect, useRef, useState } from 'react';
import type { DeskClient, DeskPresetEntry } from './client';
import {
    buildImageJobRequest,
    type GalleryAsset,
    IMAGE_JOB_KINDS,
    type ImageJobKind,
    type ImageJobRequest,
    MAX_IMAGE_COUNT,
} from './studio-editorial-view';

/**
 * The Image & XHS Cards Studio (0558 R4).
 *
 * Exposes all four `DeskImageJobSchema` branches (`cover`, `illustration`, `cards`, `free`), the
 * Format/Style preset pickers from the read-only `/api/desk/presets` catalog, a 1..4 count selector
 * for card series, the visual brief, and the rendered gallery / XHS card strip with a keyboard-
 * closable lightbox and per-asset regeneration. The produce body is built by
 * `buildImageJobRequest`, so no branch is hardcoded here.
 */

/** How each branch presents itself in the switcher. */
const BRANCH_LABELS: Record<ImageJobKind, string> = {
    cover: 'Cover (16:9)',
    illustration: 'Illustration',
    cards: 'XHS Cards (3:4)',
    free: 'Free-form',
};

const COUNTS = Array.from({ length: MAX_IMAGE_COUNT }, (_, index) => index + 1);

/** What the image body needs from the panel. */
export interface StudioImageProps {
    itemId: string;
    title: string;
    client: DeskClient;
    disabled: boolean;
    /** Gateway-prefixed URL for a generated file. */
    fileUrl: (filename: string) => string;
    /** The files this item already rendered, each with the job its production recorded. */
    gallery: readonly GalleryAsset[];
    /** Run the `image` production with the chosen job body. */
    onProduce: (request: ImageJobRequest) => Promise<void>;
    /** Re-render one gallery asset from its own recorded job; the cover routes to `produce/regen`. */
    onRegenerateAsset: (asset: GalleryAsset) => Promise<void>;
}

/** The image body. */
export function StudioImage(props: StudioImageProps) {
    const [kind, setKind] = useState<ImageJobKind>('cover');
    const [prompt, setPrompt] = useState('');
    const [count, setCount] = useState(1);
    const [formats, setFormats] = useState<DeskPresetEntry[]>([]);
    const [styles, setStyles] = useState<DeskPresetEntry[]>([]);
    const [format, setFormat] = useState('');
    const [style, setStyle] = useState('');
    const [busy, setBusy] = useState(false);
    const [open, setOpen] = useState<string | null>(null);
    const dialogRef = useRef<HTMLDialogElement | null>(null);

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

    // True modal open/close: `showModal()` moves focus into the lightbox and traps it in the top layer;
    // Escape fires the dialog's native `cancel`, handled below.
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

    const request = (): ImageJobRequest =>
        buildImageJobRequest({
            kind,
            prompt,
            format,
            style,
            // Only a cards series renders more than one asset (produceImageItem ignores count otherwise).
            ...(kind === 'cards' ? { count } : {}),
        });

    const generate = async (): Promise<void> => {
        setBusy(true);
        try {
            await props.onProduce(request());
        } finally {
            setBusy(false);
        }
    };

    const regenerate = async (asset: GalleryAsset): Promise<void> => {
        setBusy(true);
        try {
            await props.onRegenerateAsset(asset);
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="kk-desk-studio-image">
            <aside className="card card-border bg-base-100 shadow-sm kk-desk-image-brief" aria-label="Image job">
                <div className="kk-desk-section-head">
                    <h3>Image / XHS Cards Job</h3>
                    <Badge variant="ghost" size="xs" className="font-mono">
                        image-gen
                    </Badge>
                </div>

                <fieldset className="kk-desk-branch-switch kk-desk-fieldset" aria-label="Job branch">
                    {IMAGE_JOB_KINDS.map((branch) => (
                        <Button
                            key={branch}
                            variant={kind === branch ? 'primary' : 'ghost'}
                            size="xs"
                            className={kind === branch ? '' : 'kk-desk-chip-idle'}
                            aria-pressed={kind === branch}
                            disabled={props.disabled || busy}
                            onClick={() => setKind(branch)}
                        >
                            {BRANCH_LABELS[branch]}
                        </Button>
                    ))}
                </fieldset>

                <div className="kk-desk-preset-pickers">
                    <label className="kk-desk-field">
                        <span>Format</span>
                        <select
                            className="select select-xs w-full"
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
                    <label className="kk-desk-field">
                        <span>Style</span>
                        <select
                            className="select select-xs w-full"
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
                    {kind === 'cards' ? (
                        <label className="kk-desk-field">
                            <span>Count</span>
                            <select
                                className="select select-xs w-full"
                                value={String(count)}
                                onChange={(event) => setCount(Number(event.target.value))}
                                aria-label="Image count"
                                disabled={props.disabled || busy}
                            >
                                {COUNTS.map((value) => (
                                    <option key={value} value={value}>
                                        {value}
                                    </option>
                                ))}
                            </select>
                        </label>
                    ) : null}
                </div>

                <label className="kk-desk-field">
                    <span>Visual brief &amp; prompt</span>
                    <textarea
                        className="textarea textarea-xs w-full kk-desk-editor"
                        rows={6}
                        value={prompt}
                        onChange={(event) => setPrompt(event.target.value)}
                        placeholder={props.title}
                        aria-label="Image prompt"
                        disabled={props.disabled || busy}
                    />
                </label>

                <Button variant="primary" size="sm" disabled={props.disabled || busy} onClick={() => void generate()}>
                    {busy ? 'Rendering…' : kind === 'cards' ? `Render Series (${count} Cards)` : 'Generate'}
                </Button>
            </aside>

            <section
                className="card card-border bg-base-100 shadow-sm kk-desk-image-gallery"
                aria-label="Rendered assets"
            >
                <div className="kk-desk-section-head">
                    <div className="kk-desk-ops-heading">
                        <h3>Rendered {kind === 'cards' ? 'Series' : 'Assets'}</h3>
                        <Badge variant="neutral" size="xs" className="badge-soft font-mono">
                            {props.gallery.length}
                        </Badge>
                    </div>
                    <Badge variant="ghost" size="xs" className="font-mono">
                        desk-image
                    </Badge>
                </div>
                {props.gallery.length === 0 ? (
                    <p className="kk-desk-hint">Nothing rendered yet for this item.</p>
                ) : (
                    <ul className={`kk-desk-gallery is-${kind}`} aria-label="Generated images">
                        {props.gallery.map((asset, position) => (
                            <li key={asset.filename}>
                                <button
                                    type="button"
                                    className="kk-desk-asset"
                                    aria-label={`Preview ${asset.filename}`}
                                    onClick={() => setOpen(asset.filename)}
                                >
                                    <img src={props.fileUrl(asset.filename)} alt={asset.filename} />
                                </button>
                                <div className="kk-desk-asset-meta">
                                    <Badge variant="ghost" size="xs">
                                        {kind === 'cards'
                                            ? `Card ${String(position + 1).padStart(2, '0')}`
                                            : asset.filename}
                                    </Badge>
                                    <Button
                                        variant="ghost"
                                        size="xs"
                                        aria-label={`Re-render ${asset.filename} from its recorded job`}
                                        disabled={props.disabled || busy}
                                        onClick={() => void regenerate(asset)}
                                    >
                                        ↻ Re-render
                                    </Button>
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </section>

            <dialog
                ref={dialogRef}
                className="modal kk-desk-lightbox-modal"
                aria-label="Asset preview"
                onCancel={(event) => {
                    event.preventDefault();
                    setOpen(null);
                }}
            >
                {open === null ? null : (
                    <div className="modal-box kk-desk-lightbox">
                        <div className="kk-desk-section-head">
                            <h3>{open}</h3>
                            <Button variant="ghost" size="xs" onClick={() => setOpen(null)}>
                                Close
                            </Button>
                        </div>
                        <img src={props.fileUrl(open)} alt={open} />
                    </div>
                )}
            </dialog>
        </div>
    );
}
