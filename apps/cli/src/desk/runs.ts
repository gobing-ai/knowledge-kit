import { NodeProcessExecutor } from '@gobing-ai/ts-runtime';
import { extractJson, type ProcessRunner } from './agent';

/**
 * The HITL resume seam for Media Desk (G866 R5).
 *
 * One method: whatever actually advances a paused Spur workflow run. The route owns the guards
 * (actions on, same origin, `X-KK-Action`), the tracked-run check and the answer schema; this adapter
 * owns the transport, so the Board handler never shells out itself and a test never spawns `spur`.
 */
export interface WorkflowRunner {
    continue(input: {
        runId: string;
        answer?: string;
        answerText?: string;
    }): Promise<{ runId: string; status: string }>;
}

/** Options for {@link createSpurWorkflowRunner}. */
export interface SpurWorkflowRunnerOptions {
    /** `spur` binary; tests inject a fake. */
    bin?: string;
    /** Process seam; defaults to the no-shell `NodeProcessExecutor`. */
    executor?: ProcessRunner;
    timeoutMs?: number;
}

/**
 * The production {@link WorkflowRunner}: `spur workflow continue <runId> --yes --json`.
 *
 * `--yes` skips the CLI's own interactive confirmation — the operator's decision already arrived as
 * the route's validated payload, and `--answer`/`--answer-text` carry it into the paused gate.
 */
export function createSpurWorkflowRunner(options: SpurWorkflowRunnerOptions = {}): WorkflowRunner {
    const executor = options.executor ?? new NodeProcessExecutor();
    const bin = options.bin ?? 'spur';
    return {
        async continue(input) {
            const args = ['workflow', 'continue', input.runId, '--yes', '--no-logo', '--json'];
            if (input.answer !== undefined) args.push('--answer', input.answer);
            if (input.answerText !== undefined) args.push('--answer-text', input.answerText);
            const child = await executor.run({ command: bin, args, timeout: options.timeoutMs ?? 60_000 });
            if (child.exitCode !== 0) {
                throw new Error(
                    `kk.desk.runs.continue_failed: spur workflow continue exited ${child.exitCode}: ${child.stderr
                        .trim()
                        .slice(0, 400)}`,
                );
            }
            const resumed = extractJson(child.stdout) as { runId?: string; status?: string };
            return { runId: resumed.runId ?? input.runId, status: resumed.status ?? 'unknown' };
        },
    };
}
