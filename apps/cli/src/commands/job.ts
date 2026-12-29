import { type Command, CommanderError } from 'commander';
import { consoleOutput } from '../output';

/**
 * WHY the job modules are imported lazily: `kk` is invoked constantly, and this noun pulls in the
 * store, the process seam and the supervisor. Loading them at CLI startup slowed every unrelated
 * command enough to break a sibling test's 5 s child-process budget.
 */

/** Options accepted by `kk job submit`. */
interface SubmitOptions {
    in?: string;
    out?: string;
    worksDir?: string;
    key?: string;
    engine?: string;
    route?: string;
    kind?: string;
    text?: string;
    voice?: string;
    format?: string;
    audioJob?: string;
    imageJob?: string;
    jobId?: string;
    agent?: boolean;
    json?: boolean;
}

/** Options accepted by `kk job status|cancel`. */
interface JobRefOptions {
    worksDir?: string;
    kind?: string;
    jobId?: string;
    agent?: boolean;
    json?: boolean;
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

/**
 * Agent-mode outcome (R8): a JobUsageError prints `{"status":"refused","error":"<reason>"}` on
 * stdout and exits 0 so the agent can read why; an unexpected failure still exits 1.
 */
async function agentOutcome(run: () => Promise<unknown>): Promise<void> {
    try {
        const { emitJobJson, JobUsageError } = await import('../job');
        try {
            emitJobJson(await run());
        } catch (error) {
            if (error instanceof JobUsageError) {
                emitJobJson({ status: 'refused', error: error.message });
                return;
            }
            throw error;
        }
    } catch (error) {
        await fail('kk.job.agent.failed', error);
    }
}

/** `kk job submit <kind> --in <request.json> --out <content.json> --works-dir <abs>`. */
async function submitAction(kind: string | undefined, options: SubmitOptions): Promise<void> {
    if (options.agent === true) {
        await agentOutcome(async () => {
            if (kind !== undefined) {
                const { JobUsageError } = await import('../job');
                throw new JobUsageError('--agent takes --kind, not a positional argument');
            }
            if (options.in !== undefined || options.out !== undefined || options.worksDir !== undefined) {
                const { JobUsageError } = await import('../job');
                throw new JobUsageError(
                    '--agent refuses --in, --out and --works-dir; the request and paths are built by kk',
                );
            }
            const { agentSubmit } = await import('../job-agent');
            return agentSubmit({
                kind: options.kind,
                key: options.key,
                text: options.text,
                ...(options.engine === undefined ? {} : { engine: options.engine }),
                ...(options.voice === undefined ? {} : { voice: options.voice }),
                ...(options.route === undefined ? {} : { route: options.route }),
                ...(options.format === undefined ? {} : { format: options.format }),
                ...(options.audioJob === undefined ? {} : { audioJob: options.audioJob }),
                ...(options.imageJob === undefined ? {} : { imageJob: options.imageJob }),
            });
        });
        return;
    }
    try {
        const { assertJobKind, emitJobJson, JobUsageError, resolveJobWorkspace, submitJob } = await import('../job');
        if (kind === undefined) throw new JobUsageError('missing job kind');
        if (options.in === undefined || options.out === undefined || options.worksDir === undefined) {
            throw new JobUsageError('operator mode needs --in, --out and --works-dir');
        }
        assertJobKind(kind);
        resolveJobWorkspace(options.worksDir, kind);
        const result = await submitJob({
            requestPath: options.in,
            outputPath: options.out,
            worksDir: options.worksDir,
            key: options.key,
            envKey: process.env.SPUR_JOB_KEY ?? '',
            kind: assertJobKind(kind),
            ...(options.engine === undefined ? {} : { engine: options.engine }),
            ...(options.route === undefined ? {} : { route: options.route }),
        });
        emitJobJson(result);
    } catch (error) {
        await fail('kk.job.submit.failed', error);
    }
}

/** `kk job status <kind> <jobId> --works-dir <abs>` — the `spur.job/v1` status payload. */
async function statusAction(
    kind: string | undefined,
    jobId: string | undefined,
    options: JobRefOptions,
): Promise<void> {
    if (options.agent === true) {
        await agentOutcome(async () => {
            if (kind !== undefined || jobId !== undefined) {
                const { JobUsageError } = await import('../job');
                throw new JobUsageError('--agent takes --kind and --job-id, not positional arguments');
            }
            if (options.worksDir !== undefined) {
                const { JobUsageError } = await import('../job');
                throw new JobUsageError('--agent refuses --works-dir; it reads the absolute works_dir from kk config');
            }
            const { agentStatus } = await import('../job-agent');
            return agentStatus({ kind: options.kind, jobId: options.jobId });
        });
        return;
    }
    try {
        const { assertJobKind, emitJobJson, JobUsageError, statusJob } = await import('../job');
        if (kind === undefined || jobId === undefined || options.worksDir === undefined) {
            throw new JobUsageError('operator mode needs <kind> <jobId> and --works-dir');
        }
        const status = await statusJob({ kind: assertJobKind(kind), jobId, worksDir: options.worksDir });
        emitJobJson(status);
    } catch (error) {
        await fail('kk.job.status.failed', error);
    }
}

/** `kk job cancel <kind> <jobId> --works-dir <abs>` — idempotent, JSON-answering. */
async function cancelAction(
    kind: string | undefined,
    jobId: string | undefined,
    options: JobRefOptions,
): Promise<void> {
    if (options.agent === true) {
        await agentOutcome(async () => {
            if (kind !== undefined || jobId !== undefined) {
                const { JobUsageError } = await import('../job');
                throw new JobUsageError('--agent takes --kind and --job-id, not positional arguments');
            }
            if (options.worksDir !== undefined) {
                const { JobUsageError } = await import('../job');
                throw new JobUsageError('--agent refuses --works-dir; it reads the absolute works_dir from kk config');
            }
            const { agentCancel } = await import('../job-agent');
            return agentCancel({ kind: options.kind, jobId: options.jobId });
        });
        return;
    }
    try {
        const { assertJobKind, cancelJob, emitJobJson, JobUsageError } = await import('../job');
        if (kind === undefined || jobId === undefined || options.worksDir === undefined) {
            throw new JobUsageError('operator mode needs <kind> <jobId> and --works-dir');
        }
        const result = await cancelJob({ kind: assertJobKind(kind), jobId, worksDir: options.worksDir });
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
        const { superviseJob } = await import('../job-supervisor');
        const code = await superviseJob({
            kind: assertJobKind(kind),
            jobId,
            worksDir: options.worksDir,
            token: options.token,
        });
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
        .argument('[kind]', 'job kind (video-gen|voice|image)')
        .option('--in <path>', 'request JSON path (operator mode)')
        .option('--out <path>', 'content.json path the job must produce (operator mode)')
        .option('--works-dir <path>', 'absolute works root holding kk.db (operator mode)')
        .option('--key <key>', 'job key (also read from SPUR_JOB_KEY)')
        .option('--engine <name>', 'voice job: engine name or alias from the voice registry')
        .option('--route <route>', 'image job: image route (cover|card|figure|desk)')
        .option('--voice <voice>', 'agent mode: voice profile name')
        .option('--text <text>', 'agent mode: text to synthesize or render')
        .option('--format <format>', 'agent mode: image format (free|xhs-card) or editorial video')
        .option('--audio-job <jobId>', 'agent video: finished voice job id')
        .option('--image-job <jobId>', 'agent video: finished image job id')
        .option('--kind <kind>', 'agent mode: job kind (video-gen|voice|image)')
        .option('--agent', 'build the request under external-jobs for an MCP agent')
        .option('--json', 'emit JSON (accepted for the MCP manifest; job verbs always print JSON)')
        .action(submitAction);

    job.command('status')
        .description('report one job in the spur.job/v1 status shape')
        .argument('[kind]', 'job kind (video-gen|voice|image)')
        .argument('[jobId]', 'durable job id')
        .option('--kind <kind>', 'agent mode: job kind')
        .option('--job-id <jobId>', 'agent mode: durable job id')
        .option('--works-dir <path>', 'absolute works root holding kk.db (operator mode)')
        .option('--agent', 'read an agent-mode job')
        .option('--json', 'emit JSON (accepted for the MCP manifest; job verbs always print JSON)')
        .action(statusAction);

    job.command('cancel')
        .description('cancel one job: persist intent, reap its tree, stop its sessions')
        .argument('[kind]', 'job kind (video-gen|voice|image)')
        .argument('[jobId]', 'durable job id')
        .option('--kind <kind>', 'agent mode: job kind')
        .option('--job-id <jobId>', 'agent mode: durable job id')
        .option('--works-dir <path>', 'absolute works root holding kk.db (operator mode)')
        .option('--agent', 'cancel an agent-mode job')
        .option('--json', 'emit JSON (accepted for the MCP manifest; job verbs always print JSON)')
        .action(cancelAction);

    job.command('__supervise', { hidden: true })
        .description('internal: detached supervisor started by `kk job submit`')
        .argument('<kind>', 'job kind (video-gen|voice|image)')
        .argument('<jobId>', 'durable job id')
        .requiredOption('--works-dir <path>', 'absolute works root holding kk.db')
        .requiredOption('--token <token>', 'supervisor ownership nonce recorded at submit')
        .action(superviseAction);
}
