#!/usr/bin/env bun
import { initializeLogger } from '@gobing-ai/ts-infra';
import { main } from './main';

export { discoverWikiCaptionWorker, runWikiFileNormalization, runWikiNormalizerProcess } from './wiki/normalization';

if (import.meta.main) {
    // Initialize the structured diagnostic seam once; tests disable its console sink.
    await initializeLogger({ console: process.env.NODE_ENV !== 'test', json: true, level: 'warn' });
    const exitCode = await main();
    // process.exit() discards writes still queued on a pipe: a 1 MB diagnostic reached the reader
    // as 786432 bytes. End both streams and wait for 'finish' (which flushes) before exiting.
    await Promise.all(
        [process.stdout, process.stderr].map((stream) => new Promise<void>((resolve) => stream.end(() => resolve()))),
    );
    process.exit(exitCode);
}
