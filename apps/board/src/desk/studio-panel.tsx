import { Badge, Button } from '@gobing-ai/spur/board/ui';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DeskClient, DeskProductionRow } from './client';
import { PublishDrawer } from './publish-drawer';
import { StudioArticle } from './studio-article';
import { StudioImage } from './studio-image';
import { StudioMedia } from './studio-media';
import { StudioStoryboard } from './studio-storyboard';
import { clampShotCount, type DeskViewItem, type DeskViewShot, MAX_SHOTS, mediaFileOf, studioFormatOf } from './view';

/**
 * Studio — the split workbench: conversational revision rail beside the format's own body
 * (G864/0509 R1; format-adaptive in G868 R6).
 *
 * The panel owns the state for exactly one item and the shell mounts it with `key={item.id}`, so
 * switching items can never leak a half-edited draft into the next one. Every mutation goes back
 * through the shell's guarded `run`, which keeps the lock mapping and the refresh in one place.
 *
 * The body is chosen by `studioFormatOf(item)` and delegated to `studio-article`, `studio-image`,
 * `studio-storyboard` or `studio-media`; this file keeps only what all four share — the title/save
 * header, the action row, the revision rail and the publish drawer.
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

/** The Studio workbench for one item. */
export function StudioPanel(props: StudioPanelProps) {
    const format = studioFormatOf(props.item);
    const [draftTitle, setDraftTitle] = useState(props.item.title);
    const [draftBody, setDraftBody] = useState(props.item.body);
    const [quote, setQuote] = useState('');
    const [revising, setRevising] = useState(false);
    const [preview, setPreview] = useState(false);
    const [shotCount, setShotCount] = useState(0);
    const [shots, setShots] = useState<DeskViewShot[]>([]);
    const [productions, setProductions] = useState<DeskProductionRow[]>([]);
    /** The item revision whose detail is already on screen, so a refresh cannot re-read it twice. */
    const [loadedRevision, setLoadedRevision] = useState<number | null>(null);

    // Keep the editor in sync when a server-side mutation (revise, undo, produce) updates the item.
    useEffect(() => {
        setDraftTitle(props.item.title);
        setDraftBody(props.item.body);
    }, [props.item.title, props.item.body]);

    const loadDetail = useCallback(async (): Promise<void> => {
        try {
            const detail = await props.client.item(props.item.id);
            setProductions(detail.productions ?? []);
            const storyboard = (detail.productions ?? []).find(
                (row) => row.kind === 'storyboard' && row.shotsJson !== null,
            );
            setShots(storyboard?.shotsJson == null ? [] : (JSON.parse(storyboard.shotsJson) as DeskViewShot[]));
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
        void loadDetail();
    }, [loadDetail, props.item.updatedAt, loadedRevision]);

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

    const produceStoryboard = async (): Promise<void> => {
        await props.run(
            () => props.client.post('produce', { id: props.item.id, mode: 'script-storyboard', shots: shotCount }),
            'storyboard produced',
        );
        await loadDetail();
    };

    const produceImage = async (job: {
        kind: 'cover' | 'illustration' | 'free';
        prompt?: string;
        format?: string;
        style?: string;
    }): Promise<void> => {
        await props.run(
            () => props.client.post('produce', { id: props.item.id, mode: 'image', imageJob: job }),
            'image rendered',
        );
        await loadDetail();
    };

    const generateMedia = async (): Promise<void> => {
        await props.run(() => props.client.post('generate', { id: props.item.id }), 'generation launched');
        await loadDetail();
    };

    const continueRun = async (runId: string, answer: 'yes' | 'no'): Promise<void> => {
        await props.run(
            () => props.client.continueRun(runId, { answer }),
            answer === 'yes' ? `run ${runId} continued` : `run ${runId} cancelled`,
        );
        await loadDetail();
    };

    const reviseShot = async (shot: DeskViewShot, prompt: string): Promise<void> => {
        await props.run(
            () =>
                props.client.post('revise', {
                    id: props.item.id,
                    message: `Revise shot ${shot.no}: ${prompt}`,
                    quote: shot.visual,
                }),
            `shot ${shot.no} revised`,
        );
        await loadDetail();
    };

    const regenerateShot = async (shot: DeskViewShot): Promise<void> => {
        await props.run(
            () => props.client.post('produce/regen', { id: props.item.id, target: 'shot', index: shot.no }),
            `shot ${shot.no} regenerated`,
        );
        await loadDetail();
    };

    /** The image gallery: every image file the item's productions rendered. */
    const gallery = useMemo(
        () =>
            productions
                .map((row) => mediaFileOf(row.outputJson))
                .filter((file): file is string => file !== null && /\.(png|jpe?g|webp)$/i.test(file)),
        [productions],
    );
    /** The article's figures: the plan's rendered files, unless the item produced an image gallery. */
    const figures = useMemo(
        () =>
            productions
                .flatMap((row) => {
                    if (row.outputJson === null) return [];
                    try {
                        const parsed = JSON.parse(row.outputJson) as { images?: unknown };
                        return Array.isArray(parsed.images)
                            ? parsed.images.filter((entry): entry is string => typeof entry === 'string')
                            : [];
                    } catch {
                        return [];
                    }
                })
                .map((filename) => ({ filename })),
        [productions],
    );

    const hasMedia = productions.some((row) => mediaFileOf(row.outputJson) !== null);

    const body = () => {
        if (format === 'image') {
            return (
                <StudioImage
                    itemId={props.item.id}
                    title={draftTitle}
                    client={props.client}
                    disabled={props.disabled}
                    fileUrl={props.frameUrl}
                    gallery={gallery}
                    onProduce={produceImage}
                />
            );
        }
        if (format === 'storyboard') {
            return (
                <StudioStoryboard
                    shots={shots}
                    disabled={props.disabled}
                    frameUrl={props.frameUrl}
                    onRevise={reviseShot}
                    onRegenerate={regenerateShot}
                    onProduce={produceStoryboard}
                    shotCount={shotCount}
                    onShotCount={(count) => setShotCount(clampShotCount(count))}
                    maxShots={MAX_SHOTS}
                />
            );
        }
        if (format === 'media') {
            return (
                <StudioMedia
                    item={props.item}
                    client={props.client}
                    disabled={props.disabled}
                    productions={productions}
                    fileUrl={props.frameUrl}
                    onContinue={continueRun}
                    onGenerate={generateMedia}
                    hasMedia={hasMedia}
                />
            );
        }
        return (
            <StudioArticle
                title={draftTitle}
                body={draftBody}
                onChange={setDraftBody}
                onSelectQuote={setQuote}
                figures={figures}
                fileUrl={props.frameUrl}
                preview={preview}
                onTogglePreview={() => setPreview((prior) => !prior)}
                disabled={props.disabled}
            />
        );
    };

    return (
        <section className="kk-desk-studio" aria-label="Studio">
            <header className="kk-desk-studio-head">
                <Button variant="ghost" size="sm" onClick={props.onBack}>
                    ← Back to {props.backLabel}
                </Button>
                <h2>Studio</h2>
                <Badge variant="outline" size="xs">
                    {props.item.outputType ?? 'article'}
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
                        placeholder="Select a sentence in the editor, or paste one here…"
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

            {/* Right workspace: the shared header, then the format's own body. */}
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
                </header>

                <div className="kk-desk-studio-body">{body()}</div>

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
