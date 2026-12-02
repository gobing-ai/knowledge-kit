import { resolve } from 'node:path';
import {
    admitComputation,
    attestComputationRun,
    COMPUTATION_PARAMS_MAX_BYTES,
    COMPUTATION_RUNTIME,
    ComputationError,
    getComputationRunStatus,
    planComputation,
    revokeComputation,
    runComputation,
    sha256Hex,
} from '@gobing-ai/kk-wiki';
import { createNodeFileSystem, type FileSystem } from '@gobing-ai/ts-runtime';
import { consoleOutput, toJson } from '../output';
import { resolveVaultConfig, WikiConfigError } from './config';

/** WikiComputationOutcome (ADR-065 wiki attested computation). */
export interface WikiComputationOutcome {
    ok: boolean;
    code: 0 | 1 | 2;
    payload: unknown;
}

/** ComputationCliBaseOptions (ADR-065 wiki attested computation). */
export interface ComputationCliBaseOptions {
    cwd?: string;
    env?: Record<string, string | undefined>;
    json?: boolean;
    cliEntryPath?: string;
    fileSystem?: FileSystem;
}

/** resolveImplementationSha (ADR-065 wiki attested computation). */
export async function resolveImplementationSha(options: {
    requireBuiltEntry: boolean;
    cliEntryPath?: string;
    fileSystem?: FileSystem;
}): Promise<string> {
    const fs = options.fileSystem ?? createNodeFileSystem();
    const rawEntry = options.cliEntryPath ?? process.argv[1] ?? '';
    const realEntry =
        rawEntry !== '' && (await fs.exists(rawEntry)) && fs.realPath ? await fs.realPath(rawEntry) : rawEntry;
    const isBuilt = realEntry.endsWith('/dist/index.js') || realEntry.endsWith('\\dist\\index.js');

    if (options.requireBuiltEntry && !isBuilt) {
        throw new ComputationError(
            'computation.entry.source_refused',
            `Computation execution requires the built CLI bundle (dist/index.js); got '${realEntry || 'unknown'}'`,
            1,
        );
    }

    if (isBuilt && (await fs.exists(realEntry))) {
        const bundleBytes = await fs.readFile(realEntry);
        const bundleSha = sha256Hex(bundleBytes);
        return sha256Hex(`${bundleSha}:${COMPUTATION_RUNTIME}`);
    }
    return sha256Hex(`source:${COMPUTATION_RUNTIME}`);
}

async function readParamsFile(paramsPath: string, cwd: string, fs: FileSystem): Promise<string> {
    const abs = resolve(cwd, paramsPath);
    if (!(await fs.exists(abs))) {
        throw new ComputationError('computation.params.not_found', `Parameters file '${paramsPath}' not found`, 2);
    }
    const raw = await fs.readFile(abs);
    if (Buffer.byteLength(raw, 'utf8') > COMPUTATION_PARAMS_MAX_BYTES) {
        throw new ComputationError('computation.params.too_large', 'Parameters file exceeds 4 KiB', 2);
    }
    return raw;
}

function errorOutcome(err: unknown): WikiComputationOutcome {
    if (err instanceof ComputationError) {
        return { ok: false, code: err.exitCode, payload: { ok: false, code: err.code, error: err.message } };
    }
    if (err instanceof WikiConfigError) {
        return { ok: false, code: 1, payload: { ok: false, code: 'wiki.config.error', error: err.message } };
    }
    return {
        ok: false,
        code: 1,
        payload: { ok: false, code: 'computation.error', error: err instanceof Error ? err.message : String(err) },
    };
}

/** runComputationPlan (ADR-065 wiki attested computation). */
export async function runComputationPlan(
    options: ComputationCliBaseOptions & { page: string; params: string },
): Promise<WikiComputationOutcome> {
    const fs = options.fileSystem ?? createNodeFileSystem();
    try {
        const config = await resolveVaultConfig({ cwd: options.cwd, env: options.env });
        const rawParamsJson = await readParamsFile(options.params, options.cwd ?? process.cwd(), fs);
        const implementationSha = await resolveImplementationSha({
            requireBuiltEntry: false,
            cliEntryPath: options.cliEntryPath,
            fileSystem: fs,
        });
        const plan = await planComputation({
            vaultRoot: config.root,
            contentDir: config.content,
            pagePath: options.page,
            rawParamsJson,
            implementationSha,
            fileSystem: fs,
        });
        return { ok: true, code: 0, payload: { ok: true, plan } };
    } catch (err) {
        return errorOutcome(err);
    }
}

/** runComputationAdmit (ADR-065 wiki attested computation). */
export async function runComputationAdmit(
    options: ComputationCliBaseOptions & { page: string; expectedDefinition: string },
): Promise<WikiComputationOutcome> {
    const fs = options.fileSystem ?? createNodeFileSystem();
    try {
        const config = await resolveVaultConfig({ cwd: options.cwd, env: options.env });
        const res = await admitComputation({
            vaultRoot: config.root,
            contentDir: config.content,
            pagePath: options.page,
            expectedDefinitionSha: options.expectedDefinition,
            fileSystem: fs,
        });
        return { ok: true, code: 0, payload: { ok: true, ...res } };
    } catch (err) {
        return errorOutcome(err);
    }
}

/** runComputationRevoke (ADR-065 wiki attested computation). */
export async function runComputationRevoke(
    options: ComputationCliBaseOptions & { page: string },
): Promise<WikiComputationOutcome> {
    const fs = options.fileSystem ?? createNodeFileSystem();
    try {
        const config = await resolveVaultConfig({ cwd: options.cwd, env: options.env });
        const res = await revokeComputation({
            vaultRoot: config.root,
            pagePath: options.page,
            fileSystem: fs,
        });
        return { ok: true, code: 0, payload: { ok: true, ...res } };
    } catch (err) {
        return errorOutcome(err);
    }
}

/** runComputationExec (ADR-065 wiki attested computation). */
export async function runComputationExec(
    options: ComputationCliBaseOptions & { page: string; params: string; expectedPlan: string },
): Promise<WikiComputationOutcome> {
    const fs = options.fileSystem ?? createNodeFileSystem();
    try {
        const implementationSha = await resolveImplementationSha({
            requireBuiltEntry: true,
            cliEntryPath: options.cliEntryPath,
            fileSystem: fs,
        });
        const config = await resolveVaultConfig({ cwd: options.cwd, env: options.env });
        const rawParamsJson = await readParamsFile(options.params, options.cwd ?? process.cwd(), fs);
        const res = await runComputation({
            vaultRoot: config.root,
            contentDir: config.content,
            pagePath: options.page,
            rawParamsJson,
            expectedPlanSha: options.expectedPlan,
            implementationSha,
            fileSystem: fs,
        });
        return { ok: true, code: 0, payload: { ok: true, ...res } };
    } catch (err) {
        return errorOutcome(err);
    }
}

/** runComputationAttest (ADR-065 wiki attested computation). */
export async function runComputationAttest(
    options: ComputationCliBaseOptions & { runId: string },
): Promise<WikiComputationOutcome> {
    const fs = options.fileSystem ?? createNodeFileSystem();
    try {
        const implementationSha = await resolveImplementationSha({
            requireBuiltEntry: true,
            cliEntryPath: options.cliEntryPath,
            fileSystem: fs,
        });
        const config = await resolveVaultConfig({ cwd: options.cwd, env: options.env });
        const res = await attestComputationRun({
            vaultRoot: config.root,
            runId: options.runId,
            implementationSha,
            fileSystem: fs,
        });
        const passed = res.verdict.pass;
        return { ok: passed, code: passed ? 0 : 1, payload: { ok: passed, ...res } };
    } catch (err) {
        return errorOutcome(err);
    }
}

/** runComputationStatus (ADR-065 wiki attested computation). */
export async function runComputationStatus(
    options: ComputationCliBaseOptions & { runId: string },
): Promise<WikiComputationOutcome> {
    const fs = options.fileSystem ?? createNodeFileSystem();
    try {
        const implementationSha = await resolveImplementationSha({
            requireBuiltEntry: false,
            cliEntryPath: options.cliEntryPath,
            fileSystem: fs,
        });
        const config = await resolveVaultConfig({ cwd: options.cwd, env: options.env });
        const status = await getComputationRunStatus({
            vaultRoot: config.root,
            contentDir: config.content,
            runId: options.runId,
            implementationSha,
            fileSystem: fs,
        });
        return { ok: true, code: 0, payload: { ok: true, status } };
    } catch (err) {
        return errorOutcome(err);
    }
}

/** printComputationOutcome (ADR-065 wiki attested computation). */
export function printComputationOutcome(outcome: WikiComputationOutcome, json: boolean): void {
    if (json) {
        consoleOutput.write(toJson(outcome.payload));
        return;
    }
    const p = outcome.payload as { error?: string; code?: string };
    if (p.error !== undefined) {
        consoleOutput.error(`kk.wiki.computation: ${p.error}`);
        return;
    }
    consoleOutput.write(toJson(outcome.payload));
}
