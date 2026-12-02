import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import type { ProcessRunResult } from './wiki-normalize-document';
import type { AnyNormalizationResult, WikiNormalizeManifest } from './wiki-normalize-stages';

interface WikiStageRuntime {
    runWikiFileNormalization(options: {
        vaultRoot: string;
        inputId: string;
        normalize: (ctx: {
            vaultRoot: string;
            manifest: WikiNormalizeManifest;
            originalPath: string;
        }) => Promise<AnyNormalizationResult | undefined> | AnyNormalizationResult | undefined;
    }): Promise<void>;
    runWikiNormalizerProcess(
        cmd: string,
        args: string[],
        timeoutMs: number,
        env?: Record<string, string | undefined>,
    ): Promise<ProcessRunResult>;
    discoverWikiCaptionWorker(env: Record<string, string | undefined>): string | undefined;
}

const entry = [
    new URL('../../../dist/index.js', import.meta.url),
    new URL('../../../apps/cli/src/wiki/normalization.ts', import.meta.url),
].find((path) => existsSync(path));
if (!entry) throw new Error('wiki stage runtime missing: build or reinstall knowledge-kit');
const runtime: unknown = await import(entry.href);
assert(
    runtime &&
        typeof runtime === 'object' &&
        ['runWikiFileNormalization', 'runWikiNormalizerProcess', 'discoverWikiCaptionWorker'].every(
            (name) => name in runtime && typeof Reflect.get(runtime, name) === 'function',
        ),
    'wiki stage runtime incompatible: rebuild or reinstall knowledge-kit',
);
export const wikiStageRuntime = runtime as WikiStageRuntime;
