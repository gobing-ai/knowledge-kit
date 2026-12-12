import { AbsoluteFill, OffthreadVideo, Sequence, staticFile, useVideoConfig } from 'remotion';
import { pipBox } from '../layout';
import type { HybridPipReelProps } from '../props';
import { AiLabel } from './AiLabel';
import { EditorialReel } from './EditorialReel';

/**
 * Hybrid-PiP reel (0452 R3, 0529): the editorial canvas with a circular MuseTalk host bubble. The
 * circle sits at `pipBox()` — clear of the bottom/right overlay margins by construction — over the
 * same safe-zone shell, and carries the always-on `AI生成` label because the bubble is a synthesized
 * likeness. Each presenter window gets its own `Sequence`, so the bubble hard cuts in and out and
 * the editorial canvas shows alone in between.
 */
export const HybridPipReel = (props: HybridPipReelProps) => {
    const { fps } = useVideoConfig();
    return (
        <AbsoluteFill>
            {/* `aiLabel={false}`: this reel owns the one chip, so the inner canvas must not draw it. */}
            <EditorialReel {...props} aiLabel={false} />
            <AbsoluteFill style={{ pointerEvents: 'none' }}>
                {props.presenterClips.map((entry) => (
                    <Sequence
                        key={`${entry.clip}-${entry.startSec}`}
                        from={Math.round(entry.startSec * fps)}
                        durationInFrames={Math.max(1, Math.round(entry.durationSec * fps))}
                    >
                        <PresenterBubble clip={entry.clip} />
                    </Sequence>
                ))}
            </AbsoluteFill>
            <AiLabel />
        </AbsoluteFill>
    );
};

/** The circular bubble. `muted` is load-bearing: the presenter audio would double the hook track. */
const PresenterBubble = ({ clip }: { clip: string }) => {
    const box = pipBox();
    return (
        <div
            style={{
                position: 'absolute',
                left: box.x,
                top: box.y,
                width: box.width,
                height: box.height,
                borderRadius: '50%',
                overflow: 'hidden',
                border: '4px solid rgba(244, 248, 255, 0.85)',
                boxShadow: '0 12px 32px rgba(7, 11, 16, 0.55)',
            }}
        >
            <OffthreadVideo
                src={staticFile(clip)}
                muted
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
            />
        </div>
    );
};
