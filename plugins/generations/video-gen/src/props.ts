import { buildWaveform, type CaptionChunk, type PresenterWindow } from './layout';
import type { VideoPresentation } from './request';
import type { VisualLayer } from './visual-provider';

/**
 * The props the Remotion shell renders from — built here (pure, fast-tier tested) so the `.tsx`
 * files stay declarative and the composition contract is asserted without a render (R4/AC3).
 */

/** Podcast CTA in the outro card; the daily path's copy, overridable by a standalone brief. */
export const PODCAST_CTA = '完整节目见播客 · 搜索「AI 日报」';

/**
 * Presentation as the shell consumes it: a standalone brief may turn kinetic captions off (the
 * caption track still ships in the props and in the Content metadata) and may name its own brand
 * label and CTA. Daily runs resolve to kinetic + {@link PODCAST_CTA} in the adapter.
 */
export type PresentationContract = VideoPresentation;

/** One waveform bar: stable id plus a normalised height. */
export interface WaveformBar {
    id: string;
    height: number;
}

/** Everything the Remotion composition reads; asset names are `staticFile`-relative. */
export interface EditorialReelProps {
    /** Remotion's `Composition` requires its prop type to be an indexable record. */
    [key: string]: unknown;
    /** Public-dir-relative still names, in play order (cover first); empty for a clip reel. */
    images: string[];
    imageCutFrames?: number[];
    /** Public-dir-relative motion-loop clip names; empty for a stills reel (0451). */
    clips: string[];
    /** Caption bursts covering the teaser. */
    captions: CaptionChunk[];
    /** Episode headline for the opening card. */
    headline: string;
    /** Outro CTA copy. */
    cta: string;
    /** Kinetic word highlighting, or `off` for a caption-free frame. */
    captionStyle: 'kinetic' | 'off';
    /** Draw the `AI生成` disclosure chip: `always` on a presenter mode or a brief that asked for it. */
    aiLabel: boolean;
    /** Optional brand chip printed under the headline. */
    brandLabel?: string;
    /** Public-dir-relative teaser audio name. */
    audioSrc: string;
    /** Teaser length; the composition length is this value. */
    durationSec: number;
    /** Waveform strip bars; `id` is positional identity, `height` is normalised 0..1. */
    waveform: WaveformBar[];
    width: number;
    height: number;
    fps: number;
}

/**
 * Build the composition props from the prepared layer, the caption track and the staged asset names.
 * A `clips` layer (0451's Wan2.1 motion loops) renders through the same shell: `EditorialReel` plays
 * the clips with `OffthreadVideo` instead of animating stills.
 */
export function buildEditorialProps(args: {
    layer: VisualLayer;
    captions: CaptionChunk[];
    waveform?: number[] | undefined;
    headline: string;
    audioName: string;
    imageCutFrames?: number[] | undefined;
    durationSec: number;
    width: number;
    height: number;
    fps: number;
    presentation?: PresentationContract | undefined;
}): EditorialReelProps {
    const images = args.layer.kind === 'stills' ? args.layer.images : [];
    const clips = args.layer.kind === 'clips' ? args.layer.clips : [];
    if (images.length === 0 && clips.length === 0) {
        throw new Error('video-gen: editorial reel needs at least one staged still or clip');
    }
    if (args.captions.length === 0) {
        throw new Error('video-gen: editorial reel needs at least one caption burst');
    }
    if (!(args.durationSec > 0)) {
        throw new Error(`video-gen: reel duration must be positive (got ${args.durationSec})`);
    }
    return {
        images,
        ...(args.imageCutFrames === undefined ? {} : { imageCutFrames: args.imageCutFrames }),
        clips,
        // The track always ships: `captionStyle: off` hides it in the shell without losing the
        // transcript the Content metadata points at.
        captions: args.captions,
        headline: args.headline,
        cta: args.presentation?.cta ?? PODCAST_CTA,
        captionStyle: args.presentation?.captionStyle ?? 'kinetic',
        aiLabel: args.presentation?.aiLabel === 'always',
        ...(args.presentation?.brandLabel === undefined ? {} : { brandLabel: args.presentation.brandLabel }),
        audioSrc: args.audioName,
        durationSec: args.durationSec,
        waveform: (args.waveform ?? buildWaveform(args.captions)).map((height, position) => ({
            id: `bar-${position}`,
            height,
        })),
        width: args.width,
        height: args.height,
        fps: args.fps,
    };
}

/** Avatar reel props: a full-frame synthesized presenter plus the shared caption/CTA furniture. */
export interface AvatarReelProps {
    /** Remotion's `Composition` requires its prop type to be an indexable record. */
    [key: string]: unknown;
    /** Public-dir-relative presenter clip name. */
    presenterClip: string;
    captions: CaptionChunk[];
    headline: string;
    cta: string;
    captionStyle: 'kinetic' | 'off';
    brandLabel?: string;
    audioSrc: string;
    durationSec: number;
    waveform: WaveformBar[];
    width: number;
    height: number;
    fps: number;
}

/** One bubble clip placed on the video clock (0529): a `hybrid-pip` window plus its presenter clip. */
export interface PresenterClip {
    /** Public-dir-relative clip name. */
    clip: string;
    /** Offset on the video clock where the bubble appears. */
    startSec: number;
    /** How long the bubble stays on screen. */
    durationSec: number;
}

/** Hybrid-PiP props: the editorial reel plus the bubble's presenter clips. */
export interface HybridPipReelProps extends EditorialReelProps {
    /** One entry per presenter window, in video-clock order; a legacy brief gets one full-length entry. */
    presenterClips: PresenterClip[];
}

/**
 * Avatar props (0452 R3): the synthesized presenter clip fills the frame. The layer must carry
 * exactly one clip — an avatar without a presenter is a broken video, so this fails closed.
 */
export function buildAvatarProps(args: {
    layer: VisualLayer;
    captions: CaptionChunk[];
    waveform?: number[] | undefined;
    headline: string;
    audioName: string;
    durationSec: number;
    width: number;
    height: number;
    fps: number;
    presentation?: PresentationContract | undefined;
}): AvatarReelProps {
    const clip = requireSingleClip(args.layer, 'avatar');
    assertCaptionTrack(args.captions, args.durationSec);
    return {
        presenterClip: clip,
        captions: args.captions,
        headline: args.headline,
        cta: args.presentation?.cta ?? PODCAST_CTA,
        captionStyle: args.presentation?.captionStyle ?? 'kinetic',
        ...(args.presentation?.brandLabel === undefined ? {} : { brandLabel: args.presentation.brandLabel }),
        audioSrc: args.audioName,
        durationSec: args.durationSec,
        waveform: (args.waveform ?? buildWaveform(args.captions)).map((height, position) => ({
            id: `bar-${position}`,
            height,
        })),
        width: args.width,
        height: args.height,
        fps: args.fps,
    };
}

/** Hybrid-PiP props (0452 R3): the editorial reel plus one bubble clip per presenter window. */
export function buildHybridPipProps(args: {
    layer: VisualLayer;
    presenterLayer: VisualLayer;
    /** Absent means 0529's legacy shape: one clip spanning the whole reel. */
    presenterWindows?: readonly PresenterWindow[] | undefined;
    captions: CaptionChunk[];
    waveform?: number[] | undefined;
    headline: string;
    audioName: string;
    durationSec: number;
    width: number;
    height: number;
    fps: number;
    presentation?: PresentationContract | undefined;
}): HybridPipReelProps {
    const editorial = buildEditorialProps({
        layer: args.layer,
        captions: args.captions,
        waveform: args.waveform,
        headline: args.headline,
        audioName: args.audioName,
        durationSec: args.durationSec,
        width: args.width,
        height: args.height,
        fps: args.fps,
        presentation: args.presentation,
    });
    return {
        ...editorial,
        presenterClips: buildPresenterClips(args.presenterLayer, args.presenterWindows, args.durationSec),
    };
}

/**
 * Pair each presenter window with its clip (0529). Clips and windows are matched positionally, so a
 * count mismatch is a producer bug (0530 submits one job per window) and fails closed here.
 */
function buildPresenterClips(
    layer: VisualLayer,
    windows: readonly PresenterWindow[] | undefined,
    videoDurationSec: number,
): PresenterClip[] {
    if (windows === undefined || windows.length === 0) {
        return [{ clip: requireSingleClip(layer, 'hybrid-pip'), startSec: 0, durationSec: videoDurationSec }];
    }
    if (layer.kind !== 'clips') {
        throw new Error('video-gen: hybrid-pip needs a presenter clip layer, got a stills layer');
    }
    if (layer.clips.length !== windows.length) {
        throw new Error(
            `video-gen: hybrid-pip needs one presenter clip per presenter window (windows: ${windows.length}, clips: ${layer.clips.length})`,
        );
    }
    return windows.map((window, index) => ({
        clip: layer.clips[index] as string,
        startSec: window.startSec,
        durationSec: window.endSec - window.startSec,
    }));
}

function requireSingleClip(layer: VisualLayer, mode: string): string {
    if (layer.kind !== 'clips') {
        throw new Error(`video-gen: ${mode} needs a presenter clip layer, got a stills layer`);
    }
    const clip = layer.clips[0];
    if (clip === undefined || layer.clips.length !== 1) {
        throw new Error(`video-gen: ${mode} needs exactly one presenter clip (got ${layer.clips.length})`);
    }
    return clip;
}

function assertCaptionTrack(captions: readonly CaptionChunk[], durationSec: number): void {
    if (captions.length === 0) throw new Error('video-gen: reel needs at least one caption burst');
    if (!(durationSec > 0)) throw new Error(`video-gen: reel duration must be positive (got ${durationSec})`);
}
