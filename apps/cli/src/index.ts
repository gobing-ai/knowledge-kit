#!/usr/bin/env bun
import { initializeLogger } from '@gobing-ai/ts-infra';
import { main } from './main';

export { discoverWikiCaptionWorker, runWikiFileNormalization, runWikiNormalizerProcess } from './wiki/normalization';

if (import.meta.main) {
    // Initialize the structured diagnostic seam once; tests disable its console sink.
    await initializeLogger({ console: process.env.NODE_ENV !== 'test', json: true, level: 'warn' });
    process.exit(await main());
}
