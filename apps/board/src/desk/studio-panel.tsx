import { Badge, Button } from '@gobing-ai/spur/board/ui';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DeskChatMessage, DeskClient, DeskGenerateParams, DeskProductionRow, DeskUndoEntry } from './client';
import { StudioArticle, type StudioStyleOption } from './studio-article';
import { type AvContinuePayload, type AvWorkflowRunRow, StudioAv } from './studio-av';
import { audioAssetPaths } from './studio-av-view';
import {
    computeLifecycleStep,
    type GalleryAsset,
    type ImageJobRequest,
    imageGalleryOf,
    LIFECYCLE_STEPS,
    mergeCoverEdits,
    parseDeskCover,
} from './studio-editorial-view';
import { StudioImage } from './studio-image';
import { StudioMedia } from './studio-media';
import { type StoryboardPromotePayload, StudioStoryboard } from './studio-storyboard';
import {
    clampShotCount,
    type DeskTab,
    type DeskViewItem,
    type DeskViewShot,
    formatDeskHash,
    MAX_SHOTS,
    OUTPUT_TYPE_LABELS,
    outputTypeOf,
    STAGE_LABELS,
    stageOf,
    studioFormatOf,
} from './view';

/**
 * Studio — the format-adaptive workbench (G864/0509 R1; G868 R6; 0558 v3).
 *
 * The panel owns the state for exactly one item and the shell mounts it with `key={item.id}`, so
 * switching items can never leak a half-edited draft into the next one. Every mutation goes back
 * through the shell's guarded `run`, which keeps the lock mapping and the refresh in one place.
 *
 * Row 1 of the header is the title + the six primary actions (Save, Plan & Produce, Undo, Quality
 * gates, Freeze, Export); row 2 is the 6-step lifecycle stepper whose position is
 * `computeLifecycleStep(item, productions)`. The body is chosen by `studioFormatOf(item)`. The
 * duplicate draft-publish button and channel drawer are gone (0560): publication lives in the
 * dedicated Publish Center tab, reachable by the header's `Publish Center →` link.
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
    /** The Style Card catalog (`GET /api/desk/state` → `styles`). */
    styles: readonly StudioStyleOption[];
    /** The active tab: `av` hosts the A/V Production Studio for storyboard items. */
    tab?: DeskTab;
}

/** The cover asset name the `image` cover branch and `produce/regen target: 'cover'` both write. */
const COVER_ASSET = 'cover-raw.png';

/** The Studio workbench for one item. */
export function StudioPanel(props: StudioPanelProps) {
    const format = studioFormatOf(props.item);
    const [draftTitle, setDraftTitle] = useState(props.item.title);
    const [draftBody, setDraftBody] = useState(props.item.body);
    const cover = useMemo(() => parseDeskCover(props.item.coverJson), [props.item.coverJson]);
    const [coverText, setCoverText] = useState(cover.coverText);
    const [coverPrompt, setCoverPrompt] = useState(cover.prompt);
    /**
     * Per-filename revision tags. An in-place image regen keeps the filename, so its `<img>` / canvas
     * needs a URL that changes: every successful regen or upload bumps the file it rewrote.
     */
    const [assetRevisions, setAssetRevisions] = useState<Record<string, number>>({});
    const bumpAsset = useCallback((filename: string): void => {
        setAssetRevisions((prior) => ({ ...prior, [filename]: (prior[filename] ?? 0) + 1 }));
    }, []);
    /** Bumps after any produce, whose deterministic cover/figure/card filenames rewrite in place. */
    const [assetEpoch, setAssetEpoch] = useState(0);
    const studioFileUrl = useCallback(
        (filename: string): string => `${props.frameUrl(filename)}?v=${assetEpoch}-${assetRevisions[filename] ?? 0}`,
        [props.frameUrl, assetEpoch, assetRevisions],
    );
    const [styleId, setStyleId] = useState('');
    const [shotCount, setShotCount] = useState(0);
    const [shots, setShots] = useState<DeskViewShot[]>([]);
    const [productions, setProductions] = useState<DeskProductionRow[]>([]);
    const [workflowRuns, setWorkflowRuns] = useState<readonly AvWorkflowRunRow[]>([]);
    const [characters, setCharacters] = useState('');
    const [chat, setChat] = useState<readonly DeskChatMessage[]>([]);
    const [undo, setUndo] = useState<readonly DeskUndoEntry[]>([]);
    /** The item revision whose detail is already on screen, so a refresh cannot re-read it twice. */
    const [loadedRevision, setLoadedRevision] = useState<number | null>(null);

    // Keep the editor in sync when a server-side mutation (revise, undo, produce) updates the item.
    useEffect(() => {
        setDraftTitle(props.item.title);
        setDraftBody(props.item.body);
    }, [props.item.title, props.item.body]);

    // A re-read coverJson (regen, upload, save) refreshes the compositor's headline and prompt drafts.
    useEffect(() => {
        setCoverText(cover.coverText);
        setCoverPrompt(cover.prompt);
    }, [cover.coverText, cover.prompt]);

    const loadDetail = useCallback(async (): Promise<void> => {
        try {
            const detail = await props.client.item(props.item.id);
            setProductions(detail.productions ?? []);
            setWorkflowRuns(detail.workflowRuns ?? []);
            setChat(detail.chat ?? []);
            setUndo(detail.undo ?? []);
            const storyboard = (detail.productions ?? []).find(
                (row) => row.kind === 'storyboard' && row.shotsJson !== null,
            );
            setShots(storyboard?.shotsJson == null ? [] : (JSON.parse(storyboard.shotsJson) as DeskViewShot[]));
            setCharacters((detail.productions ?? []).find((row) => row.kind === 'storyboard')?.characters ?? '');
        } catch {
            setShots([]);
            setProductions([]);
            setWorkflowRuns([]);
            setCharacters('');
            setChat([]);
            setUndo([]);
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
                    patch: {
                        title: draftTitle,
                        body: draftBody,
                        cover: mergeCoverEdits(props.item.coverJson, { coverText, coverPrompt }),
                    },
                }),
            'saved',
        );
    };

    const act = async (path: string, okMessage: string): Promise<void> => {
        await props.run(() => props.client.post(path, { id: props.item.id }), okMessage);
        await loadDetail();
    };

    /** Plan & Produce: one `POST /api/desk/produce` with the rail's selected Style Card. */
    const planAndProduce = async (): Promise<void> => {
        const ok = await props.run(
            () =>
                props.client.post('produce', {
                    id: props.item.id,
                    ...(styleId === '' ? {} : { styleId }),
                }),
            'planned and produced',
        );
        // Produce rewrites the deterministic cover/figure filenames in place: bump every asset URL.
        if (ok) setAssetEpoch((prior) => prior + 1);
        await loadDetail();
    };

    /** Revert the newest edit, or one undo entry when the rail names its `seq`. */
    const undoEdit = async (seq?: number): Promise<void> => {
        await props.run(
            () => props.client.post('undo', { id: props.item.id, ...(seq === undefined ? {} : { seq }) }),
            seq === undefined ? 'reverted the last edit' : `reverted undo #${seq}`,
        );
        await loadDetail();
    };

    /** Revise the selected passage; the custom instruction rides as the turn's message. */
    const revisePassage = async (quote: string, instruction: string): Promise<boolean> => {
        const ok = await props.run(
            () =>
                props.client.post('revise', {
                    id: props.item.id,
                    message: instruction === '' ? `Revise this passage: ${quote}` : instruction,
                    quote,
                }),
            'revision applied',
        );
        await loadDetail();
        return ok;
    };

    const regenCover = async (prompt?: string): Promise<boolean> => {
        const ok = await props.run(
            () =>
                props.client.regen({
                    id: props.item.id,
                    target: 'cover',
                    ...(prompt === undefined ? {} : { prompt }),
                }),
            'cover regenerated',
        );
        // WHY: an identical coverJson leaves the item revision unchanged, so the compositor needs its own
        // counter to re-run its paint effect and re-fetch the rewritten cover-raw.png.
        if (ok) bumpAsset(COVER_ASSET);
        await loadDetail();
        return ok;
    };

    const uploadCover = async (name: string, dataBase64: string): Promise<string | null> => {
        // The server stores `safeFileName(name)` and answers `{ path: "files/<dir>/<fileName>" }`; the
        // preview must address that stored basename, not the raw browser filename.
        const stored: { name: string | null } = { name: null };
        const ok = await props.run(async () => {
            const result = await props.client.post<{ path?: string }>('upload', {
                id: props.item.id,
                name,
                kind: 'image',
                dataBase64,
            });
            if (result.ok) {
                const base = result.body.path?.split('/').pop() ?? '';
                stored.name = base === '' ? null : base;
            }
            return result;
        }, `${name} uploaded`);
        if (!ok) return null;
        bumpAsset(stored.name ?? name);
        await loadDetail();
        return stored.name ?? name;
    };

    const regenFigure = async (anchor: string): Promise<void> => {
        const ok = await props.run(
            () => props.client.regen({ id: props.item.id, target: 'figure', anchor }),
            `figure at '${anchor}' regenerated`,
        );
        // The figure file keeps its name across a regen, so bump its revision for the strip's <img>.
        const figure = parseDeskCover(props.item.coverJson).images.find((image) => image.anchor === anchor);
        if (ok && figure !== undefined) bumpAsset(figure.filename);
        await loadDetail();
    };

    const produceStoryboard = async (): Promise<void> => {
        await props.run(
            () => props.client.post('produce', { id: props.item.id, mode: 'script-storyboard', shots: shotCount }),
            'storyboard produced',
        );
        await loadDetail();
    };

    const produceImageJob = async (request: ImageJobRequest): Promise<void> => {
        const ok = await props.run(
            () => props.client.post('produce', { id: props.item.id, ...request }),
            request.imageJob.kind === 'cards' ? 'card series rendered' : 'image rendered',
        );
        // A repeated Generate rewrites card-N.png/figure-N.png: bump every asset URL so thumbnails reload.
        if (ok) setAssetEpoch((prior) => prior + 1);
        await loadDetail();
    };

    /**
     * Per-asset re-render: the cover file goes through `produce/regen target: 'cover'`; any other asset
     * goes through `produce/regen target: 'asset'` with its own filename, so exactly the clicked file
     * is rewritten in place from the job its producing production recorded.
     */
    const regenerateImageAsset = async (asset: GalleryAsset): Promise<void> => {
        const job = asset.job;
        if (asset.filename === COVER_ASSET) {
            const ok = await props.run(
                () =>
                    props.client.regen({
                        id: props.item.id,
                        target: 'cover',
                        ...(job?.prompt === undefined ? {} : { prompt: job.prompt }),
                        ...(job?.format === undefined ? {} : { format: job.format }),
                        ...(job?.style === undefined ? {} : { style: job.style }),
                    }),
                `${asset.filename} regenerated`,
            );
            if (ok) bumpAsset(COVER_ASSET);
            await loadDetail();
            return;
        }
        const ok = await props.run(
            () =>
                props.client.regen({
                    id: props.item.id,
                    target: 'asset',
                    filename: asset.filename,
                    ...(job?.prompt === undefined ? {} : { prompt: job.prompt }),
                    ...(job?.format === undefined ? {} : { format: job.format }),
                    ...(job?.style === undefined ? {} : { style: job.style }),
                }),
            `${asset.filename} re-rendered`,
        );
        if (ok) bumpAsset(asset.filename);
        await loadDetail();
    };

    const generateMedia = async (params: DeskGenerateParams | undefined): Promise<void> => {
        await props.run(() => props.client.generate(props.item.id, params), 'generation launched');
        await loadDetail();
    };

    const continueRun = async (runId: string, payload: AvContinuePayload): Promise<void> => {
        await props.run(
            () => props.client.continueRun(runId, payload),
            payload.answer === 'cancel'
                ? `run ${runId} cancelled`
                : payload.answerText === undefined
                  ? `run ${runId} continued`
                  : `run ${runId} answered`,
        );
        await loadDetail();
    };

    /** Promote the storyboard to a `kk-video-generate` brief.yaml and refresh the brief card. */
    const promoteVideo = async (payload: StoryboardPromotePayload): Promise<MutationResult> => {
        let outcome: MutationResult = { ok: true };
        await props.run(async () => {
            const result = await props.client.promoteStoryboardToVideo({ id: props.item.id, ...payload });
            outcome = result.ok ? { ok: true } : { ok: false, code: result.code, message: result.message };
            return result;
        }, 'video brief promoted');
        await loadDetail();
        return outcome;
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

    /** The image gallery: every image file the item's productions rendered, with its source job. */
    const gallery = useMemo(() => imageGalleryOf(productions), [productions]);

    const step = useMemo(() => computeLifecycleStep(props.item, productions), [props.item, productions]);

    const body = () => {
        if (format === 'image') {
            return (
                <StudioImage
                    itemId={props.item.id}
                    title={draftTitle}
                    client={props.client}
                    disabled={props.disabled}
                    fileUrl={studioFileUrl}
                    gallery={gallery}
                    onProduce={produceImageJob}
                    onRegenerateAsset={regenerateImageAsset}
                />
            );
        }
        if (format === 'storyboard') {
            if (props.tab === 'av') {
                return (
                    <StudioAv
                        item={props.item}
                        client={props.client}
                        disabled={props.disabled}
                        productions={productions}
                        workflowRuns={workflowRuns}
                        frameUrl={props.frameUrl}
                        draftBody={draftBody}
                        onDraftBody={setDraftBody}
                        onGenerate={generateMedia}
                        onContinueRun={continueRun}
                        storyboard={{
                            shots,
                            disabled: props.disabled,
                            onRevise: reviseShot,
                            onRegenerate: regenerateShot,
                            onProduce: produceStoryboard,
                            shotCount,
                            onShotCount: (count) => setShotCount(clampShotCount(count)),
                            maxShots: MAX_SHOTS,
                            characters,
                            onPromote: promoteVideo,
                        }}
                    />
                );
            }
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
                    body={draftBody}
                    onBody={setDraftBody}
                    client={props.client}
                    productions={productions}
                    audioAssets={audioAssetPaths(productions, props.item.id)}
                    characters={characters}
                    onPromote={promoteVideo}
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
                    workflowRuns={workflowRuns}
                    fileUrl={props.frameUrl}
                    draftBody={draftBody}
                    onDraftBody={setDraftBody}
                    onContinueRun={continueRun}
                    onGenerate={generateMedia}
                />
            );
        }
        return (
            <StudioArticle
                item={props.item}
                title={draftTitle}
                body={draftBody}
                onChange={setDraftBody}
                disabled={props.disabled}
                fileUrl={studioFileUrl}
                productions={productions}
                chat={chat}
                undo={undo}
                styles={props.styles}
                styleId={styleId}
                onStyleId={setStyleId}
                coverText={coverText}
                coverPrompt={coverPrompt}
                onCoverText={setCoverText}
                onCoverPrompt={setCoverPrompt}
                onRevise={revisePassage}
                onRegenCover={regenCover}
                onUploadCover={uploadCover}
                onRegenFigure={regenFigure}
                onUndo={undoEdit}
                onRunQuality={() => act('quality', 'quality gates ran')}
            />
        );
    };

    const itemType = outputTypeOf(props.item);
    const itemStage = stageOf(props.item);

    return (
        <section className="kk-desk-studio" aria-label="Studio">
            <header className="kk-desk-studio-head">
                <div className="kk-desk-studio-head-left">
                    <Button variant="ghost" size="xs" onClick={props.onBack}>
                        ← Back to {props.backLabel}
                    </Button>
                    <Badge variant="primary" size="xs" className="badge-soft">
                        {OUTPUT_TYPE_LABELS[itemType]}
                    </Badge>
                    <Badge variant="neutral" size="xs" className="badge-soft">
                        {STAGE_LABELS[itemStage]}
                    </Badge>
                </div>
                <Button variant="outline" size="xs" asChild>
                    <a
                        className="kk-desk-publish-link"
                        href={formatDeskHash({ tab: 'publish', itemId: props.item.id })}
                    >
                        Publish Center →
                    </a>
                </Button>
            </header>

            {/* The compact 2-row Editorial header: title + 6 primary actions, then the 6-step stepper. */}
            <header className="card card-border bg-base-100 shadow-sm kk-desk-hero-header kk-desk-studio-header">
                <div className="kk-desk-hero-fields">
                    <div className="kk-desk-studio-title-row">
                        <input
                            className="input input-sm kk-desk-title"
                            value={draftTitle}
                            onChange={(event) => setDraftTitle(event.target.value)}
                            aria-label="Title"
                        />
                    </div>
                    <div className="kk-desk-actions">
                        <Button variant="outline" size="xs" disabled={props.disabled} onClick={() => void save()}>
                            Save
                        </Button>
                        <Button
                            variant="primary"
                            size="xs"
                            disabled={props.disabled}
                            onClick={() => void planAndProduce()}
                        >
                            Plan &amp; Produce
                        </Button>
                        <Button variant="ghost" size="xs" disabled={props.disabled} onClick={() => void undoEdit()}>
                            Undo
                        </Button>
                        <Button
                            variant="outline"
                            size="xs"
                            disabled={props.disabled}
                            onClick={() => void act('quality', 'quality gates ran')}
                        >
                            Quality gates
                        </Button>
                        <Button
                            variant="outline"
                            size="xs"
                            disabled={props.disabled}
                            onClick={() => void act('freeze', 'article frozen')}
                        >
                            Freeze
                        </Button>
                        <Button
                            variant="ghost"
                            size="xs"
                            disabled={props.disabled}
                            onClick={() => void act('export', 'exported locally')}
                        >
                            Export
                        </Button>
                    </div>
                </div>

                <ol className="steps steps-horizontal kk-desk-studio-steps" aria-label="Lifecycle">
                    {LIFECYCLE_STEPS.map((label, index) => {
                        const state = index < step ? 'is-done' : index === step ? 'is-current' : 'is-todo';
                        return (
                            <li
                                key={label}
                                className={`step ${index <= step ? 'step-primary' : ''} ${state}`}
                                aria-current={index === step ? 'step' : undefined}
                                data-step={index}
                                data-state={state}
                            >
                                {index + 1}. {label}
                            </li>
                        );
                    })}
                </ol>
            </header>

            <div className="kk-desk-studio-main">
                <div className="kk-desk-studio-body">{body()}</div>
            </div>
        </section>
    );
}
