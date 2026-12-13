import { describe, expect, it } from 'bun:test';
import { resolveImageCutFrames } from '../src/layout';
import { parseExplicitVideoRequest } from '../src/request';

const words = [
    { word: 'Introduce', startSec: 0, endSec: 0.5 },
    { word: 'a', startSec: 0.5, endSec: 0.7 },
    { word: 'dialog.', startSec: 0.8, endSec: 1.4 },
    { word: '接下', startSec: 1.6, endSec: 1.8 },
    { word: '来，', startSec: 1.8, endSec: 2 },
];

describe('narration-anchored stills', () => {
    it('uses words from the current narration and matches across Chinese word boundaries', () => {
        expect(resolveImageCutFrames(['A dialog', '接下来'], words, 90, 30)).toEqual([0, 15, 48]);
        const retake = words.map((word) => ({ ...word, startSec: word.startSec + 0.4, endSec: word.endSec + 0.4 }));
        expect(resolveImageCutFrames(['A dialog', '接下来'], retake, 90, 30)).toEqual([0, 27, 60]);
    });

    it('rejects missing, repeated, non-advancing, and out-of-range cues', () => {
        expect(() => resolveImageCutFrames(['log'], words, 90, 30)).toThrow(/imageCues\[0\].*not found/);
        expect(() => resolveImageCutFrames(['…'], words, 90, 30)).toThrow(/imageCues\[0\].*no words/);
        const repeated = [...words, { word: 'dialog', startSec: 2.5, endSec: 2.8 }];
        expect(() => resolveImageCutFrames(['dialog'], repeated, 90, 30)).toThrow(/imageCues\[0\].*ambiguous/);
        expect(() => resolveImageCutFrames(['dialog', 'a'], words, 90, 30)).toThrow(/imageCues\[1\].*advance/);
        expect(() => resolveImageCutFrames(['introduce'], words, 90, 30)).toThrow(/imageCues\[0\].*advance/);
        expect(() => resolveImageCutFrames(['接下来'], words, 48, 30)).toThrow(/imageCues\[0\].*outside/);
    });

    it('requires a cue for every still after the first and accepts only local editorial rendering', () => {
        const request = {
            inputKind: 'explicit',
            title: 'Example',
            audioPath: 'narration.wav',
            imagePaths: ['one.png', 'two.png'],
            outputDir: 'output',
            visualMode: 'editorial',
            durationTargetSec: 60,
            presentation: { captionStyle: 'kinetic' },
        };
        expect(parseExplicitVideoRequest(request).imageCues).toBeUndefined();
        expect(parseExplicitVideoRequest({ ...request, imageCues: ['a dialog'] }).imageCues).toEqual(['a dialog']);
        expect(() => parseExplicitVideoRequest({ ...request, imageCues: [] })).toThrow(/one phrase per image/);
        expect(() => parseExplicitVideoRequest({ ...request, imageCues: ['a dialog'], provider: 'wan21-i2v' })).toThrow(
            /local editorial/,
        );
    });
});
