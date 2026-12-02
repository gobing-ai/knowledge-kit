/**
 * Subprocess fixture runner: proves engine.ts's missing-cache branch on a real Remotion render with
 * NO Chromium cache. Run with cwd = an empty mkdtemp dir (no package.json up the tree), so Remotion
 * resolves its browser cache to `<cwd>/.remotion`, which does not exist — the branch a CI runner
 * without a cached headless shell takes.
 *
 * Runs only as a child process (`bun <this-file>` from render-e2e.test.ts). It must never run
 * in-process: the refused `onBrowserDownload` poisons @remotion/renderer's module-level
 * ensureBrowser promise chain for the whole `bun test` process (the intermittent
 * "Chromium cache is missing" failure in render-wan/render-avatar CI).
 *
 * Covered by bunfig's fixtures-runner coverage-ignore pattern (other subprocess fixture runners
 * share it).
 *
 * Usage: bun tests/fixtures/missing-cache-runner.ts
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chunkCaptions, VIDEO, type WordTimestamp } from '../../src/layout';
import { buildEditorialProps } from '../../src/props';
import { remotionRender } from '../../src/remotion/engine';

const WORDS: WordTimestamp[] = [
    { word: 'AI 日报', startSec: 0, endSec: 0.8 },
    { word: '今日要闻。', startSec: 0.8, endSec: 1.6 },
    { word: '推理模型', startSec: 1.6, endSec: 2.4 },
    { word: '上新。', startSec: 2.4, endSec: 3 },
];

if (import.meta.main) {
    const publicDir = join(process.cwd(), 'public');
    mkdirSync(publicDir);
    try {
        await remotionRender({
            compositionId: 'EditorialReel',
            props: buildEditorialProps({
                layer: { kind: 'stills', images: ['still-0.png'] },
                captions: chunkCaptions(WORDS),
                headline: '每日 AI 日报',
                audioName: 'teaser.wav',
                durationSec: 3,
                width: VIDEO.width,
                height: VIDEO.height,
                fps: VIDEO.fps,
            }),
            publicDir,
            outputPath: join(process.cwd(), 'reel.mp4'),
            entryPoint: join(import.meta.dir, '..', '..', 'src', 'remotion', 'index.tsx'),
        });
        console.error('missing-cache-runner: render unexpectedly succeeded with no Chromium cache');
        process.exit(1);
    } catch (error: unknown) {
        console.error(error instanceof Error ? error.message : String(error));
        process.exit(1);
    }
}
