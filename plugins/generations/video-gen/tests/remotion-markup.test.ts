import { describe, expect, it, mock } from 'bun:test';
import { createElement, type ReactNode } from 'react';
import { chunkCaptions, type WordTimestamp } from '../src/layout';
import type { AvatarReelProps, EditorialReelProps, HybridPipReelProps, PresentationContract } from '../src/props';

/**
 * 0532 AC1/R3/R4 — the `AI生成` disclosure is drawn exactly once per frame, in every mode.
 *
 * WHY markup instead of pixels: two identical chips stacked at the same coordinates differ by only a
 * few grey levels after H.264 (`remotion-props.test.ts` cannot see a component tree and the heavy
 * render cannot count overlapping alpha layers reliably). Rendering the components to static markup
 * under a stubbed `remotion` module counts the disclosure directly — the shell stays declarative, and
 * the "inner reel must not draw its own chip" rule becomes a testable fact.
 */

/** Collect the `AI生成` text nodes the components render. */
const CHIP_TEXT = 'AI生成';

mock.module('remotion', () => {
    const Pass = ({ children }: { children?: ReactNode }) => children ?? null;
    return {
        AbsoluteFill: Pass,
        Audio: () => null,
        Img: () => null,
        OffthreadVideo: () => null,
        Sequence: Pass,
        interpolate: (value: number) => value,
        staticFile: (name: string) => name,
        useCurrentFrame: () => 0,
        useVideoConfig: () => ({ durationInFrames: 90, fps: 30, width: 1080, height: 1920 }),
    };
});

const { renderToStaticMarkup } = await import('react-dom/server');
const { AvatarReel } = await import('../src/remotion/AvatarReel');
const { EditorialReel } = await import('../src/remotion/EditorialReel');
const { HybridPipReel } = await import('../src/remotion/HybridPipReel');

const WORDS: WordTimestamp[] = [{ word: 'AI 日报', startSec: 0, endSec: 3 }];
const CAPTIONS = chunkCaptions(WORDS);
const shared = {
    captions: CAPTIONS,
    headline: '每日 AI 日报',
    cta: '完整节目见播客',
    captionStyle: 'kinetic' as const,
    audioSrc: 'teaser.wav',
    durationSec: 3,
    waveform: [{ id: 'bar-0', height: 0.4 }],
    width: 1080,
    height: 1920,
    fps: 30,
};

const editoral = (presentation: PresentationContract): EditorialReelProps => ({
    ...shared,
    images: ['still-0.png'],
    clips: [],
    aiLabel: presentation.aiLabel === 'always',
});

const pip = (presentation: PresentationContract): HybridPipReelProps => ({
    ...editoral(presentation),
    presenterClips: [{ clip: 'presenter.mp4', startSec: 0, durationSec: 3 }],
});

/** The avatar shell has no label flag: it always draws its own chip. */
const avatar = (brandLabel?: string): AvatarReelProps => ({
    ...shared,
    presenterClip: 'presenter.mp4',
    ...(brandLabel === undefined ? {} : { brandLabel }),
});

/** Render one component to markup (no JSX in a `.test.ts`) and count the chips it drew. */
function chipsOf(component: Parameters<typeof createElement>[0], props: object): number {
    const html = renderToStaticMarkup(createElement(component, props));
    return html.split(CHIP_TEXT).length - 1;
}

describe('AI生成 disclosure (0532)', () => {
    it('draws exactly one chip on an editorial frame that asked for it (R2)', () => {
        expect(chipsOf(EditorialReel, editoral({ captionStyle: 'kinetic', aiLabel: 'always' }))).toBe(1);
        expect(chipsOf(EditorialReel, editoral({ captionStyle: 'kinetic', aiLabel: 'off' }))).toBe(0);
    });

    it('keeps one chip on a clip reel with a brand chip too (R2)', () => {
        expect(
            chipsOf(EditorialReel, {
                ...editoral({ captionStyle: 'kinetic', aiLabel: 'always' }),
                clips: ['clip-0.mp4'],
                images: [],
                brandLabel: 'AI 日报',
            }),
        ).toBe(1);
    });

    it('keeps exactly one chip on PiP and avatar frames (R3)', () => {
        // The PiP canvas would otherwise add a second chip under the reel's own one.
        expect(chipsOf(HybridPipReel, pip({ captionStyle: 'kinetic', aiLabel: 'always' }))).toBe(1);
        expect(chipsOf(AvatarReel, avatar())).toBe(1);
        // A brand chip beside the disclosure is two distinct chips, not a second disclosure.
        expect(chipsOf(AvatarReel, avatar('AI 日报'))).toBe(1);
    });
});
