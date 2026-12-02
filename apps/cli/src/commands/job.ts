import { type Command, CommanderError } from 'commander';
import { consoleOutput } from '../output';

/**
 * WHY the job modules are imported lazily: `kk` is invoked constantly, and this noun pulls in the
 * store, the process seam and the supervisor. Loading them at CLI startup slowed every unrelated
 * command enough to break a sibling test's 5 s child-process budget.
 */

/** Options accepted by `kk job submit`. */
interface SubmitOptions {
    in: string;
    out: string;
    worksDir: string;
}

/** Options accepted by `kk job status|cancel`. */
interface JobRefOptions {
    worksDir: string;
}

/** Options accepted by the hidden `kk job __supervise`. */
interface SuperviseOptions {
    worksDir: string;
    token: string;
}

/** Exit code for a caller error (bad argv, payload, unknown kind or job). */
const USAGE_EXIT = 2;

/**
 * Emit one JSON object on stdout, put the human diagnostic on stderr, and exit nonzero.
 *
 * A usage error is `exit 2`; anything else is a command failure (`exit 1`) — cleanup that could
 * not complete must never read as success (R6).
 */
async function fail(code: string, error: unknown): Promise<never> {
    const { emitJobJson, JobUsageError } = await import('../job');
    const message = error instanceof Error ? error.message : String(error);
    emitJobJson({ error: `${code}: ${message}` });
    consoleOutput.error(`${code}: ${message}`);
    throw new CommanderError(error instanceof JobUsageError ? USAGE_EXIT : 1, code, message);
}

/** `kk job submit <kind> --in <request.json> --out <content.json> --works-dir <abs>`. */
async function submitAction(kind: string, options: SubmitOptions): Promise<void> {
    try {
        const { assertJobKind, emitJobJson, resolveJobWorkspace, submitVideoJob } = await import('../job');
        assertJobKind(kind);
        resolveJobWorkspace(options.worksDir, kind);
        const result = await submitVideoJob({
            requestPath: options.in,
            outputPath: options.out,
            worksDir: options.worksDir,
            key: process.env.SPUR_JOB_KEY ?? '',
        });
        emitJobJson(result);
    } catch (error) {
        await fail('kk.job.submit.failed', error);
    }
}

/** `kk job status <kind> <jobId> --works-dir <abs>` — the `spur.job/v1` status payload. */
async function statusAction(kind: string, jobId: string, options: JobRefOptions): Promise<void> {
    try {
        const { assertJobKind, emitJobJson, statusVideoJob } = await import('../job');
        assertJobKind(kind);
        const status = await statusVideoJob({ jobId, worksDir: options.worksDir });
        emitJobJson(status);
    } catch (error) {
        await fail('kk.job.status.failed', error);
    }
}

/** `kk job cancel <kind> <jobId> --works-dir <abs>` — idempotent, JSON-answering. */
async function cancelAction(kind: string, jobId: string, options: JobRefOptions): Promise<void> {
    try {
        const { assertJobKind, cancelVideoJob, emitJobJson } = await import('../job');
        assertJobKind(kind);
        const result = await cancelVideoJob({ jobId, worksDir: options.worksDir });
        emitJobJson(result);
    } catch (error) {
        await fail('kk.job.cancel.failed', error);
    }
}

/**
 * `kk job __supervise <kind> <jobId> --works-dir <abs> --token <token>` — hidden.
 *
 * Started only by `kk job submit`, which records the row and owns the election. It prints no
 * JSON (its stdout is the run-local log) and its exit code is the supervision outcome.
 */
async function superviseAction(kind: string, jobId: string, options: SuperviseOptions): Promise<void> {
    try {
        const { assertJobKind } = await import('../job');
        const { superviseVideoJob } = await import('../job-supervisor');
        assertJobKind(kind);
        const code = await superviseVideoJob({ jobId, worksDir: options.worksDir, token: options.token });
        // The supervisor's exit code is its contract with the run that started it: nonzero means the
        // job is NOT settled, so the caller reconciles instead of reading a clean exit.
        if (code !== 0) throw new CommanderError(code, 'kk.job.supervise.not-owner', `supervisor exited ${code}`);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        consoleOutput.error(`kk.job.supervise.failed: ${message}`);
        throw new CommanderError(1, 'kk.job.supervise.failed', message);
    }
}

/**
 * Register the `job` noun — the `spur.job/v1` external-job contract (ADR-066, task 0464 R1).
 *
 * `submit` fails closed without a nonempty `SPUR_JOB_KEY`; every verb takes `--works-dir` as a
 * mandatory ABSOLUTE path and never falls back to cwd, because the daemon runs `status`/`cancel`
 * from its own environment.
 */
export function registerJobCommand(program: Command): void {
    const job = program.command('job').description('durable external jobs consumed by Spur (spur.job/v1)');

    job.command('submit')
        .description('submit a long render as a durable external job (reads SPUR_JOB_KEY)')
        .argument('<kind>', 'job kind (video-gen)')
        .requiredOption('--in <path>', 'request JSON path')
        .requiredOption('--out <path>', 'content.json path the job must produce')
        .requiredOption('--works-dir <path>', 'absolute works root holding kk.db')
        .action(submitAction);

    job.command('status')
        .description('report one job in the spur.job/v1 status shape')
        .argument('<kind>', 'job kind (video-gen)')
        .argument('<jobId>', 'durable job id')
        .requiredOption('--works-dir <path>', 'absolute works root holding kk.db')
        .action(statusAction);

    job.command('cancel')
        .description('cancel one job: persist intent, reap its tree, stop its sessions')
        .argument('<kind>', 'job kind (video-gen)')
        .argument('<jobId>', 'durable job id')
        .requiredOption('--works-dir <path>', 'absolute works root holding kk.db')
        .action(cancelAction);

    job.command('__supervise', { hidden: true })
        .description('internal: detached supervisor started by `kk job submit`')
        .argument('<kind>', 'job kind (video-gen)')
        .argument('<jobId>', 'durable job id')
        .requiredOption('--works-dir <path>', 'absolute works root holding kk.db')
        .requiredOption('--token <token>', 'supervisor ownership nonce recorded at submit')
        .action(superviseAction);
}
