import { join } from 'node:path';
import type { FileSystem } from '@gobing-ai/ts-runtime';
import { NodeProcessExecutor } from '@gobing-ai/ts-runtime';

/**
 * Cutover readiness for retiring the legacy `IT Content` module (ADR-069 / task 0499 R1).
 *
 * G861 may remove `kk-itc` only when two pieces of evidence exist: every G86 task is `done`, and the
 * G86 acceptance artifact (`<project>/.spur/run/e2e/G86-desk-e2e.json`) records `status: "PASS"`.
 * Both are read live — a task reopened or an artifact overwritten by a failing run must block the
 * cutover, which a snapshot in this module could not guarantee.
 *
 * The module fails CLOSED: an unreadable file, an unreachable task corpus or a malformed artifact is
 * a refusal with a named reason, never a pass.
 */

/** The G86 tasks the cutover depends on (0499's own statement of the gate). */
export const G86_TASKS = ['0494', '0495', '0496', '0497', '0498'] as const;

/** Where the G86 acceptance suite writes its evidence, relative to the project root. */
export const G86_EVIDENCE_PATH = '.spur/run/e2e/G86-desk-e2e.json';

/** One readiness check's outcome. */
export interface ReadinessCheck {
    id: 'tasks' | 'evidence';
    ok: boolean;
    /** Operator-facing sentence: what passed, or exactly what is missing. */
    detail: string;
}

/** The aggregated verdict. */
export interface ReadinessResult {
    ready: boolean;
    checks: ReadinessCheck[];
}

/** The task-status seam: `done` for a finished task, anything else blocks. */
export type TaskStatusReader = (wbs: string) => Promise<string>;

/** Options for {@link checkCutoverReadiness}. */
export interface ReadinessOptions {
    /** Canonical project root (owns `.spur/run/…`). */
    projectPath: string;
    fs: FileSystem;
    /** Task-status reader; defaults to `spur task show <wbs> --json`. */
    taskStatus?: TaskStatusReader;
    /** The tasks to require; defaults to {@link G86_TASKS}. */
    tasks?: readonly string[];
    /** Evidence path override (tests); relative paths resolve against `projectPath`. */
    evidencePath?: string;
}

/**
 * The default task-status reader: `spur task show <wbs> --json`, parsed for `.status`.
 *
 * Shelling the CLI (not reading the corpus directly) keeps the corpus's own folder resolution and
 * the duplicate-WBS guard in one place — the lesson of the 0492/0493 collision.
 */
export function spurTaskStatus(
    options: { bin?: string; cwd?: string; executor?: NodeProcessExecutor } = {},
): TaskStatusReader {
    const executor = options.executor ?? new NodeProcessExecutor();
    const bin = options.bin ?? 'spur';
    return async (wbs) => {
        const result = await executor.run({
            command: bin,
            args: ['task', 'show', wbs, '--json'],
            ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
            timeout: 30_000,
        });
        if (result.exitCode !== 0) throw new Error(`spur task show ${wbs} exited ${result.exitCode}`);
        const parsed = JSON.parse(result.stdout) as { status?: unknown };
        return typeof parsed.status === 'string' ? parsed.status : 'unknown';
    };
}

/**
 * Check whether the cutover may proceed.
 *
 * @param options - project root, filesystem seam, task reader and the task set.
 * @throws never for a refusal — an unmet gate is a `ready: false` result, so a caller can report
 *   every failure at once instead of the first one.
 */
export async function checkCutoverReadiness(options: ReadinessOptions): Promise<ReadinessResult> {
    const { fs } = options;
    const readStatus = options.taskStatus ?? spurTaskStatus({ cwd: options.projectPath });
    const tasks = options.tasks ?? G86_TASKS;
    const checks: ReadinessCheck[] = [];

    const statuses: string[] = [];
    for (const wbs of tasks) {
        try {
            statuses.push(`${wbs}:${await readStatus(wbs)}`);
        } catch (error) {
            statuses.push(`${wbs}:unreadable(${error instanceof Error ? error.message : String(error)})`);
        }
    }
    const notDone = statuses.filter((entry) => !entry.endsWith(':done'));
    checks.push({
        id: 'tasks',
        ok: notDone.length === 0,
        detail:
            notDone.length === 0
                ? `all ${tasks.length} G86 tasks are done`
                : `not done: ${notDone.join(', ')} — finish them (or re-run the task pipeline) before the cutover`,
    });

    const relative = options.evidencePath ?? G86_EVIDENCE_PATH;
    const evidencePath = relative.startsWith('/') ? relative : join(options.projectPath, relative);
    if (!(await fs.exists(evidencePath))) {
        checks.push({
            id: 'evidence',
            ok: false,
            detail: `missing acceptance evidence at ${relative} — run \`bun test apps/board/tests/desk-e2e.test.ts\` and re-run the cutover`,
        });
    } else {
        try {
            const parsed = JSON.parse(await fs.readFile(evidencePath)) as { status?: unknown };
            const status = typeof parsed.status === 'string' ? parsed.status : 'unknown';
            checks.push({
                id: 'evidence',
                ok: status === 'PASS',
                detail:
                    status === 'PASS'
                        ? `${relative} records PASS`
                        : `${relative} records ${status} — the G86 acceptance suite must pass before the cutover`,
            });
        } catch (error) {
            checks.push({
                id: 'evidence',
                ok: false,
                detail: `${relative} is not readable JSON (${error instanceof Error ? error.message : String(error)})`,
            });
        }
    }

    return { ready: checks.every((check) => check.ok), checks };
}
