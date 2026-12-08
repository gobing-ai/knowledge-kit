import { Badge, Button } from '@gobing-ai/spur/board/ui';
import { useState } from 'react';
import { type BoardClient, createBoardClient } from '../shared/api';
import { ExternalJobsPanel } from '../shared/external-jobs-panel';
import type { DeskClient, DeskProductionRow } from './client';
import { type DeskViewItem, mediaFileOf, mediaKindOf } from './view';

/**
 * The media body of Studio for `song`, `podcast` and `video` (G868 R6, split out of
 * `studio-panel.tsx`).
 *
 * A media item is not edited as Markdown: it renders the file the run produced in an HTML5 player,
 * shows the Spur run that produced it, resumes a paused run's HITL gate, and embeds the shared
 * colab-gpu jobs panel so a render in flight is visible from here.
 */

/** The workflows the desk's media bodies render as external jobs. */
const MEDIA_JOB_WORKFLOWS = ['kk-music', 'kk-solo-podcast', 'kk-video-generate'] as const;

/** What the media body needs from the panel. */
export interface StudioMediaProps {
    item: DeskViewItem;
    client: DeskClient;
    disabled: boolean;
    productions: readonly DeskProductionRow[];
    /** Gateway-prefixed URL for a generated file. */
    fileUrl: (filename: string) => string;
    /** Resume the paused run (the preflight route answers `{runId, status}`). */
    onContinue: (runId: string, answer: 'yes' | 'no') => Promise<void>;
    /** Launch the format's generation workflow from the Board. */
    onGenerate: () => Promise<void>;
    /** True when the item has been frozen (nothing to render yet otherwise). */
    hasMedia: boolean;
}

/** The media body. */
export function StudioMedia(props: StudioMediaProps) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const kind = mediaKindOf(props.item);

    // The jobs panel reads the Board-level route, so it needs the Board client, not the desk client.
    const boardClient: BoardClient = createBoardClient({
        boardOrigin: typeof window === 'undefined' ? 'http://127.0.0.1:4310' : window.location.origin,
        pathname: typeof window === 'undefined' ? '' : window.location.pathname,
        moduleId: 'kk-desk',
        fetchImpl: typeof window === 'undefined' ? undefined : window.fetch.bind(window),
    });

    const media = props.productions
        .map((production) => ({ production, file: mediaFileOf(production.outputJson) }))
        .filter((entry): entry is { production: DeskProductionRow; file: string } => entry.file !== null);
    const latest = media[0];
    // Podcast/music runs may ship a `.vtt` transcript beside the audio; when they do it becomes the
    // player's caption track.
    const transcript =
        props.productions.map((row) => mediaFileOf(row.outputJson)).find((file) => file?.endsWith('.vtt')) ?? null;
    // An empty cue-less track stands in when the run shipped no transcript, so the element always has a
    // caption track (the console previews the operator's own render, never a published page).
    const captionSrc = transcript === null ? 'data:text/vtt;charset=utf-8,WEBVTT%0A' : props.fileUrl(transcript);

    const run = async (action: () => Promise<void>): Promise<void> => {
        setBusy(true);
        try {
            await action();
            setError(null);
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : String(cause));
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="kk-desk-studio-media">
            <h3>{kind === 'video' ? 'Video' : 'Audio'}</h3>
            {error === null ? null : (
                <p role="alert" className="kk-board-state kk-desk-error">
                    {error}
                </p>
            )}
            {latest === undefined ? (
                <p className="kk-desk-hint">
                    Nothing rendered yet. Launch the {props.item.outputType ?? 'media'} workflow to produce it.
                </p>
            ) : kind === 'video' ? (
                // The player always declares a caption track: an empty literal one when the run shipped
                // no transcript, plus the run's own `.vtt` (identifying itself as the default) when it did.
                <video controls src={props.fileUrl(latest.file)} aria-label="Rendered video">
                    <track kind="captions" src="data:text/vtt;charset=utf-8,WEBVTT%0A" srcLang="en" label="none" />
                    <track kind="captions" src={captionSrc} srcLang="en" label="Transcript" default />
                </video>
            ) : (
                <audio controls src={props.fileUrl(latest.file)} aria-label="Rendered audio">
                    <track kind="captions" src="data:text/vtt;charset=utf-8,WEBVTT%0A" srcLang="en" label="none" />
                    <track kind="captions" src={captionSrc} srcLang="en" label="Transcript" />
                </audio>
            )}
            {latest === undefined ? null : (
                <p className="kk-desk-hint">
                    <Badge variant="ghost" size="xs">
                        {latest.production.status}
                    </Badge>{' '}
                    {latest.file}
                </p>
            )}

            <div className="kk-desk-actions">
                <Button
                    variant="primary"
                    size="sm"
                    disabled={props.disabled || busy}
                    onClick={() => void run(props.onGenerate)}
                >
                    {busy ? 'Launching…' : 'Launch generation'}
                </Button>
            </div>

            <h3>Spur run</h3>
            {props.productions.filter((row) => row.workflowRunId != null).length === 0 ? (
                <p className="kk-desk-hint">This item has no launched run yet.</p>
            ) : (
                <ul className="kk-desk-runs">
                    {props.productions
                        .filter((row) => row.workflowRunId != null)
                        .map((row) => (
                            <li key={`${row.kind}:${row.workflowRunId ?? ''}`}>
                                <code>{row.workflowRunId}</code>{' '}
                                <Badge variant="ghost" size="xs">
                                    {row.kind} · {row.status}
                                </Badge>{' '}
                                <Button
                                    variant="ghost"
                                    size="xs"
                                    disabled={props.disabled || busy || row.status === 'done'}
                                    onClick={() => void run(() => props.onContinue(row.workflowRunId as string, 'yes'))}
                                >
                                    Continue
                                </Button>
                                <Button
                                    variant="ghost"
                                    size="xs"
                                    disabled={props.disabled || busy || row.status === 'done'}
                                    onClick={() => void run(() => props.onContinue(row.workflowRunId as string, 'no'))}
                                >
                                    Cancel
                                </Button>
                            </li>
                        ))}
                </ul>
            )}

            <ExternalJobsPanel client={boardClient} workflows={MEDIA_JOB_WORKFLOWS} />
        </div>
    );
}
