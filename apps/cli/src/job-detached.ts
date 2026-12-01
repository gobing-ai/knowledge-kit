import { spawn } from 'node:child_process';
import { closeSync, openSync } from 'node:fs';

/**
 * Detached launch of the `kk job __supervise` child (task 0464 R3, ADR-066).
 *
 * This module exists so the *one* unavoidable direct spawn lives behind a named seam:
 * `submit` must start a supervisor that outlives the submitting process (stdin closed, logs
 * redirected, unreferenced), which a one-shot `ProcessExecutor.run` cannot express. Same class
 * as `plugins/generations/voice-gen/src/voicebox-server.ts` (a detached app server that survives
 * its plugin's exit) — allowlisted for the same reason in
 * `.spur/rules/strict/runtime-boundaries.yaml`.
 *
 * No shell string is ever built (R3): argv only, so a path or token can never be evaluated.
 */

/** What the supervisor needs to identify itself and find its run directory. */
export interface DetachedSupervisorArgs {
    jobId: string;
    worksDir: string;
    token: string;
    /** Run-local log the child's stdout/stderr are redirected to. */
    logPath: string;
}

/**
 * The supervisor's argv — pure, so the contract (argv only, no shell string) is testable without
 * spawning anything.
 */
export function supervisorArgv(args: DetachedSupervisorArgs, entry: string): string[] {
    return [entry, 'job', '__supervise', 'video-gen', args.jobId, '--works-dir', args.worksDir, '--token', args.token];
}

/**
 * Start the supervisor and return its pid.
 *
 * @throws when the entry path or pid cannot be resolved — the caller records the job failed
 *   instead of leaving a pending row nothing will ever move.
 */
export function launchDetachedSupervisor(args: DetachedSupervisorArgs): number {
    const entry = process.argv[1];
    if (entry === undefined || entry === '') {
        throw new Error('cannot resolve the kk entry path for the supervisor');
    }
    const log = openSync(args.logPath, 'a');
    try {
        const child = spawn(
            process.execPath,
            [entry, 'job', '__supervise', 'video-gen', args.jobId, '--works-dir', args.worksDir, '--token', args.token],
            { detached: true, stdio: ['ignore', log, log], env: process.env },
        );
        child.unref();
        if (child.pid === undefined) throw new Error('supervisor spawn returned no pid');
        return child.pid;
    } finally {
        closeSync(log);
    }
}
