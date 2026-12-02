import { discoverAllPlugins, getByName } from '@gobing-ai/kk-core';
import { NodeProcessExecutor } from '@gobing-ai/ts-runtime';

export { runWikiFileNormalization } from '@gobing-ai/kk-wiki';

/** Run a local converter with owned process-group deadlines and bounded output. */
export async function runWikiNormalizerProcess(
    command: string,
    args: string[],
    timeoutMs: number,
    env?: Record<string, string | undefined>,
): Promise<{ exitCode: number; stdout: string; stderr: string; timedOut: boolean }> {
    const result = await new NodeProcessExecutor().run({
        command,
        args,
        timeout: timeoutMs,
        killGraceMs: 0,
        maxOutput: 16 * 1024 * 1024,
        env: Object.fromEntries(
            Object.entries(env ?? process.env).filter((entry): entry is [string, string] => entry[1] !== undefined),
        ),
    });
    if (Buffer.byteLength(result.stdout) >= 16 * 1024 * 1024 || Buffer.byteLength(result.stderr) >= 16 * 1024 * 1024) {
        throw new Error('budget.exceeded: converter output exceeds 16 MiB');
    }
    return {
        exitCode: result.exitCode ?? 1,
        stdout: result.stdout,
        stderr: result.stderr || (result.outcome === 'error' ? `failed to execute ${command}` : ''),
        timedOut: result.outcome === 'timeout',
    };
}

/** Resolve the caption worker through the same multi-root registry used by the CLI. */
export function discoverWikiCaptionWorker(env: Record<string, string | undefined>): string | undefined {
    return getByName(discoverAllPlugins({ env }), 'video-gen')?.dir;
}
