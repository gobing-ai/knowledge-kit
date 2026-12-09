import type { BotInventoryEntry } from '@gobing-ai/publish-harness/browser';
import { NodeProcessExecutor } from '@gobing-ai/ts-runtime';

/**
 * The named-browser-bot inventory, read through the CLI (G867 R2/R3).
 *
 * WHY through `kk bot list --json` rather than an import: `@gobing-ai/publish-harness/browser`
 * re-exports the Playwright-driven collection modules, and the Board API bundle ships the desk
 * handler. Importing the harness there made the bundle demand Playwright's optional dependencies
 * (`electron`, `chromium-bidi`) on hosts that never launch a browser — the board build failed on a
 * clean install. The CLI already owns the one `listBots()` implementation, so the desk asks it and
 * keeps a single source of truth.
 *
 * The `BotInventoryEntry` type is imported type-only, so nothing of the harness reaches the bundle.
 * An unreadable answer is an empty inventory — "no cached profile" is a readiness state, not a
 * failed catalog read.
 */

/** Injectable process seam, so a test never spawns the CLI. */
export interface BotInventoryOptions {
    executor?: {
        run(input: { command: string; args: string[]; timeout: number }): Promise<{
            exitCode: number;
            stdout: string;
            stderr: string;
        }>;
    };
    /** `kk` binary; defaults to `kk` on PATH. */
    bin?: string;
    timeoutMs?: number;
}

/** Read every cached bot profile the CLI reports. */
export async function readBotInventory(options: BotInventoryOptions = {}): Promise<readonly BotInventoryEntry[]> {
    const executor = options.executor ?? new NodeProcessExecutor();
    try {
        const result = await executor.run({
            command: options.bin ?? 'kk',
            args: ['bot', 'list', '--json'],
            timeout: options.timeoutMs ?? 15_000,
        });
        if (result.exitCode !== 0) return [];
        const parsed = JSON.parse(result.stdout) as { bots?: unknown };
        return Array.isArray(parsed.bots) ? (parsed.bots as BotInventoryEntry[]) : [];
    } catch {
        return [];
    }
}
