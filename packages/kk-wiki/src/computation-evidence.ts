import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { createNodeFileSystem, type FileSystem } from '@gobing-ai/ts-runtime';
import {
    buildComputationPlan,
    evaluateComputationProgram,
    resolveCapturedSource,
    validateComputationParameters,
} from './computation';
import {
    type CapturedSourceBinding,
    COMPUTATION_RECEIPT_MAX_BYTES,
    COMPUTATION_RUNTIME,
    ComputationError,
    type ComputationPlanV1,
    type ComputationReceiptV1,
    canonicalComputationJson,
    readComputationDefinition,
} from './computation-contract';
import { type ComputationIo, defaultComputationIo } from './computation-io';
import { appendWikiEvent, journalPath } from './journal';
import { resolveSafeVaultPath, sha256Hex, vaultMetaDir } from './recovery';

/** ComputationAdmissionRecord (ADR-065 wiki attested computation). */
export interface ComputationAdmissionRecord {
    schemaVersion: 1;
    admissionId: string;
    approvalEpoch: number;
    vaultId: string;
    pagePath: string;
    definitionSha: string;
    programSha: string;
    schemaSha: string;
    sources: CapturedSourceBinding[];
    status: 'active' | 'revoked';
    admittedAt: string;
    revokedAt?: string;
    canonicalDefinition: string;
}

/** ComputationRunRegistration (ADR-065 wiki attested computation). */
export interface ComputationRunRegistration {
    schemaVersion: 1;
    runId: string;
    eventId: string;
    receiptSha: string;
    registeredAt: string;
}

/** computationsDir (ADR-065 wiki attested computation). */
export function computationsDir(vaultRoot: string): string {
    return join(vaultMetaDir(vaultRoot), 'computations');
}

/** admissionKey (ADR-065 wiki attested computation). */
export function admissionKey(pagePath: string): string {
    return sha256Hex(pagePath).slice(0, 24);
}

/** admissionFilePath (ADR-065 wiki attested computation). */
export function admissionFilePath(vaultRoot: string, pagePath: string): string {
    return join(computationsDir(vaultRoot), 'admissions', `${admissionKey(pagePath)}.json`);
}

/** runDirPath (ADR-065 wiki attested computation). */
export function runDirPath(vaultRoot: string, runId: string): string {
    return join(computationsDir(vaultRoot), 'runs', runId);
}

/** readVaultId (ADR-065 wiki attested computation). */
export async function readVaultId(vaultRoot: string, fs: FileSystem): Promise<string | null> {
    const p = join(computationsDir(vaultRoot), 'vault.json');
    if (!(await fs.exists(p))) return null;
    const parsed = JSON.parse(await fs.readFile(p)) as { vaultId?: unknown };
    return typeof parsed.vaultId === 'string' ? parsed.vaultId : null;
}

async function ensureVaultId(vaultRoot: string, fs: FileSystem, io: ComputationIo): Promise<string> {
    const existing = await readVaultId(vaultRoot, fs);
    if (existing !== null) return existing;
    const vaultId = randomUUID();
    const p = join(computationsDir(vaultRoot), 'vault.json');
    await io.writeExclusiveSync(
        p,
        `${JSON.stringify({ schemaVersion: 1, vaultId, createdAt: new Date().toISOString() }, null, 2)}\n`,
    );
    return vaultId;
}

/** readPageMarkdown (ADR-065 wiki attested computation). */
export async function readPageMarkdown(contentDir: string, pagePath: string, fs: FileSystem): Promise<string> {
    const resolved = await resolveSafeVaultPath(contentDir, pagePath, fs);
    if (!(await fs.exists(resolved))) {
        throw new ComputationError('computation.page.not_found', `Page '${pagePath}' not found`, 1);
    }
    return fs.readFile(resolved);
}

/** readAdmission (ADR-065 wiki attested computation). */
export async function readAdmission(
    vaultRoot: string,
    pagePath: string,
    fs: FileSystem,
): Promise<ComputationAdmissionRecord | null> {
    const p = admissionFilePath(vaultRoot, pagePath);
    if (!(await fs.exists(p))) return null;
    return JSON.parse(await fs.readFile(p)) as ComputationAdmissionRecord;
}

/** planComputation (ADR-065 wiki attested computation). */
export async function planComputation(options: {
    vaultRoot: string;
    contentDir: string;
    pagePath: string;
    rawParamsJson: string;
    implementationSha: string;
    fileSystem?: FileSystem;
}): Promise<ComputationPlanV1> {
    const fs = options.fileSystem ?? createNodeFileSystem();
    const markdown = await readPageMarkdown(options.contentDir, options.pagePath, fs);
    const definition = readComputationDefinition(markdown, options.pagePath);
    const sourceDecl = definition.sources.find((s) => s.id === definition.program.source);
    if (!sourceDecl) {
        throw new ComputationError('computation.program.undeclared_source', 'Declared source missing', 2);
    }
    const resolvedSource = await resolveCapturedSource(options.vaultRoot, sourceDecl, fs);
    const { parameters, parametersSha } = validateComputationParameters(
        definition.parameterSchema,
        options.rawParamsJson,
    );
    const vaultId = await readVaultId(options.vaultRoot, fs);
    return buildComputationPlan({
        definition,
        vaultId,
        implementationSha: options.implementationSha,
        sources: [resolvedSource.binding],
        parameters,
        parametersSha,
    });
}

/** admitComputation (ADR-065 wiki attested computation). */
export async function admitComputation(options: {
    vaultRoot: string;
    contentDir: string;
    pagePath: string;
    expectedDefinitionSha: string;
    fileSystem?: FileSystem;
    io?: ComputationIo;
}): Promise<{ admission: ComputationAdmissionRecord; idempotent: boolean }> {
    const fs = options.fileSystem ?? createNodeFileSystem();
    const io = options.io ?? defaultComputationIo;
    const opId = `admit_${randomUUID().slice(0, 12)}`;
    const lock = await io.acquireLock(options.vaultRoot, 'kk:computation:admit', opId);
    try {
        const markdown = await readPageMarkdown(options.contentDir, options.pagePath, fs);
        const def = readComputationDefinition(markdown, options.pagePath);
        if (def.status === 'draft' || def.status === 'deprecated') {
            throw new ComputationError(
                'computation.definition.ineligible_status',
                `Cannot admit definition with status '${def.status}'`,
                1,
            );
        }
        if (def.definitionSha !== options.expectedDefinitionSha) {
            throw new ComputationError(
                'computation.admit.digest_mismatch',
                `Definition sha '${def.definitionSha}' does not match expected '${options.expectedDefinitionSha}'`,
                1,
            );
        }
        const sourceDecl = def.sources.find((s) => s.id === def.program.source);
        if (!sourceDecl) {
            throw new ComputationError('computation.program.undeclared_source', 'Declared source missing', 2);
        }
        const resolvedSource = await resolveCapturedSource(options.vaultRoot, sourceDecl, fs);
        const vaultId = await ensureVaultId(options.vaultRoot, fs, io);
        const existing = await readAdmission(options.vaultRoot, options.pagePath, fs);

        if (
            existing !== null &&
            existing.status === 'active' &&
            existing.definitionSha === def.definitionSha &&
            existing.programSha === def.programSha &&
            existing.schemaSha === def.schemaSha &&
            canonicalComputationJson(existing.sources) === canonicalComputationJson([resolvedSource.binding])
        ) {
            return { admission: existing, idempotent: true };
        }

        const approvalEpoch = (existing?.approvalEpoch ?? 0) + 1;
        const admission: ComputationAdmissionRecord = {
            schemaVersion: 1,
            admissionId: `adm_${randomUUID().slice(0, 12)}`,
            approvalEpoch,
            vaultId,
            pagePath: options.pagePath,
            definitionSha: def.definitionSha,
            programSha: def.programSha,
            schemaSha: def.schemaSha,
            sources: [resolvedSource.binding],
            status: 'active',
            admittedAt: new Date().toISOString(),
            canonicalDefinition: canonicalComputationJson({
                pagePath: def.pagePath,
                status: def.status,
                ...(def.staleAfter !== undefined ? { staleAfter: def.staleAfter } : {}),
                sources: def.sources,
                parameterSchema: def.parameterSchema,
                program: def.program,
            }),
        };

        await io.writeAtomicSync(
            admissionFilePath(options.vaultRoot, options.pagePath),
            `${JSON.stringify(admission, null, 2)}\n`,
        );
        await appendWikiEvent({
            vaultRoot: options.vaultRoot,
            owner: 'kk:computation:admit',
            fileSystem: fs,
            event: {
                inputId: resolvedSource.binding.inputId,
                kind: 'computation.admitted',
                data: {
                    admissionId: admission.admissionId,
                    approvalEpoch: admission.approvalEpoch,
                    pagePath: options.pagePath,
                    definitionSha: def.definitionSha,
                },
            },
        });
        await io.syncFileAndParent(journalPath(options.vaultRoot));
        return { admission, idempotent: false };
    } finally {
        await lock.release();
    }
}

/** revokeComputation (ADR-065 wiki attested computation). */
export async function revokeComputation(options: {
    vaultRoot: string;
    pagePath: string;
    fileSystem?: FileSystem;
    io?: ComputationIo;
}): Promise<{ revoked: boolean; approvalEpoch: number; admissionId?: string }> {
    const fs = options.fileSystem ?? createNodeFileSystem();
    const io = options.io ?? defaultComputationIo;
    const opId = `revoke_${randomUUID().slice(0, 12)}`;
    const lock = await io.acquireLock(options.vaultRoot, 'kk:computation:revoke', opId);
    try {
        const existing = await readAdmission(options.vaultRoot, options.pagePath, fs);
        if (existing === null) {
            return { revoked: true, approvalEpoch: 0 };
        }
        if (existing.status === 'revoked') {
            return { revoked: true, approvalEpoch: existing.approvalEpoch, admissionId: existing.admissionId };
        }
        const updated: ComputationAdmissionRecord = {
            ...existing,
            status: 'revoked',
            revokedAt: new Date().toISOString(),
        };
        await io.writeAtomicSync(
            admissionFilePath(options.vaultRoot, options.pagePath),
            `${JSON.stringify(updated, null, 2)}\n`,
        );
        const inputId = existing.sources[0]?.inputId ?? 'in_0000000000000000';
        await appendWikiEvent({
            vaultRoot: options.vaultRoot,
            owner: 'kk:computation:revoke',
            fileSystem: fs,
            event: {
                inputId,
                kind: 'computation.revoked',
                data: {
                    admissionId: existing.admissionId,
                    approvalEpoch: existing.approvalEpoch,
                    pagePath: options.pagePath,
                },
            },
        });
        await io.syncFileAndParent(journalPath(options.vaultRoot));
        return { revoked: true, approvalEpoch: updated.approvalEpoch, admissionId: updated.admissionId };
    } finally {
        await lock.release();
    }
}

/** runComputation (ADR-065 wiki attested computation). */
export async function runComputation(options: {
    vaultRoot: string;
    contentDir: string;
    pagePath: string;
    rawParamsJson: string;
    expectedPlanSha: string;
    implementationSha: string;
    fileSystem?: FileSystem;
    io?: ComputationIo;
}): Promise<{ receipt: ComputationReceiptV1; receiptSha: string; registration: ComputationRunRegistration }> {
    const fs = options.fileSystem ?? createNodeFileSystem();
    const io = options.io ?? defaultComputationIo;
    const runId = `run_${randomUUID().slice(0, 12)}`;
    const lock = await io.acquireLock(options.vaultRoot, 'kk:computation:run', runId);
    const runDir = runDirPath(options.vaultRoot, runId);
    const startedAt = new Date().toISOString();

    let admission: ComputationAdmissionRecord | null = null;
    let plan: ComputationPlanV1 | null = null;

    try {
        const markdown = await readPageMarkdown(options.contentDir, options.pagePath, fs);
        const def = readComputationDefinition(markdown, options.pagePath);
        if (def.status === 'draft' || def.status === 'deprecated') {
            throw new ComputationError(
                'computation.definition.ineligible_status',
                `Status '${def.status}' cannot run`,
                1,
            );
        }
        admission = await readAdmission(options.vaultRoot, options.pagePath, fs);
        if (admission === null || admission.status !== 'active') {
            throw new ComputationError(
                'computation.admission.missing',
                `No active admission for '${options.pagePath}'`,
                1,
            );
        }
        if (admission.definitionSha !== def.definitionSha) {
            throw new ComputationError('computation.admission.drift', 'Page definition changed since admission', 1);
        }

        const sourceDecl = def.sources.find((s) => s.id === def.program.source);
        if (!sourceDecl) {
            throw new ComputationError('computation.program.undeclared_source', 'Declared source missing', 2);
        }
        const resolvedSource = await resolveCapturedSource(options.vaultRoot, sourceDecl, fs);
        if (canonicalComputationJson(admission.sources) !== canonicalComputationJson([resolvedSource.binding])) {
            throw new ComputationError('computation.source.drift', 'Source binding changed since admission', 1);
        }

        const { parameters, parametersSha } = validateComputationParameters(def.parameterSchema, options.rawParamsJson);
        plan = buildComputationPlan({
            definition: def,
            vaultId: admission.vaultId,
            implementationSha: options.implementationSha,
            sources: [resolvedSource.binding],
            parameters,
            parametersSha,
        });
        if (plan.planSha !== options.expectedPlanSha) {
            throw new ComputationError(
                'computation.plan.mismatch',
                `Plan sha '${plan.planSha}' does not match expected '${options.expectedPlanSha}'`,
                1,
            );
        }

        await io.writeExclusiveSync(
            join(runDir, 'pending.json'),
            `${JSON.stringify({ schemaVersion: 1, runId, planSha: plan.planSha, startedAt }, null, 2)}\n`,
        );
        await io.writeExclusiveSync(join(runDir, 'definition.json'), `${admission.canonicalDefinition}\n`);
        await io.writeExclusiveSync(join(runDir, 'parameters.json'), `${canonicalComputationJson(parameters)}\n`);

        const result = evaluateComputationProgram(def.program, resolvedSource.rows, parameters);

        // Re-verify definition, admission, and source after evaluation before publishing receipt.
        const postMarkdown = await readPageMarkdown(options.contentDir, options.pagePath, fs);
        const postDef = readComputationDefinition(postMarkdown, options.pagePath);
        const postAdmission = await readAdmission(options.vaultRoot, options.pagePath, fs);
        const postSource = await resolveCapturedSource(options.vaultRoot, sourceDecl, fs);
        if (
            postDef.definitionSha !== def.definitionSha ||
            postAdmission?.admissionId !== admission.admissionId ||
            postAdmission.status !== 'active' ||
            postSource.binding.payloadSha256 !== resolvedSource.binding.payloadSha256
        ) {
            throw new ComputationError(
                'computation.run.concurrent_drift',
                'Definition, admission, or source mutated during evaluation',
                1,
            );
        }

        const finishedAt = new Date().toISOString();
        const receipt: ComputationReceiptV1 = {
            schemaVersion: 1,
            runId,
            admissionId: admission.admissionId,
            approvalEpoch: admission.approvalEpoch,
            vaultId: admission.vaultId,
            pagePath: options.pagePath,
            definitionSha: plan.definitionSha,
            programSha: plan.programSha,
            schemaSha: plan.schemaSha,
            parametersSha: plan.parametersSha,
            planSha: plan.planSha,
            implementationSha: options.implementationSha,
            profile: COMPUTATION_RUNTIME,
            sources: plan.sources,
            result,
            startedAt,
            finishedAt,
            state: 'executed-unattested',
        };
        const receiptBytes = `${JSON.stringify(receipt, null, 2)}\n`;
        if (Buffer.byteLength(receiptBytes, 'utf8') > COMPUTATION_RECEIPT_MAX_BYTES) {
            throw new ComputationError('computation.receipt.too_large', 'Receipt exceeds 64 KiB', 1);
        }
        const receiptSha = sha256Hex(receiptBytes);
        await io.writeExclusiveSync(join(runDir, 'receipt.json'), receiptBytes);

        const journalEvent = await appendWikiEvent({
            vaultRoot: options.vaultRoot,
            owner: 'kk:computation:run',
            fileSystem: fs,
            event: {
                inputId: resolvedSource.binding.inputId,
                kind: 'computation.run.registered',
                data: {
                    runId,
                    receiptSha,
                    admissionId: admission.admissionId,
                    approvalEpoch: admission.approvalEpoch,
                    pagePath: options.pagePath,
                    parametersSha: plan.parametersSha,
                },
            },
        });
        await io.syncFileAndParent(journalPath(options.vaultRoot));

        const registration: ComputationRunRegistration = {
            schemaVersion: 1,
            runId,
            eventId: journalEvent.eventId,
            receiptSha,
            registeredAt: new Date().toISOString(),
        };
        await io.writeExclusiveSync(join(runDir, 'registration.json'), `${JSON.stringify(registration, null, 2)}\n`);

        return { receipt, receiptSha, registration };
    } catch (err) {
        if (admission !== null && plan !== null) {
            const code = err instanceof ComputationError ? err.code : 'computation.run.failed';
            const message = err instanceof Error ? err.message : String(err);
            const failedReceipt: ComputationReceiptV1 = {
                schemaVersion: 1,
                runId,
                admissionId: admission.admissionId,
                approvalEpoch: admission.approvalEpoch,
                vaultId: admission.vaultId,
                pagePath: options.pagePath,
                definitionSha: plan.definitionSha,
                programSha: plan.programSha,
                schemaSha: plan.schemaSha,
                parametersSha: plan.parametersSha,
                planSha: plan.planSha,
                implementationSha: options.implementationSha,
                profile: COMPUTATION_RUNTIME,
                sources: plan.sources,
                startedAt,
                finishedAt: new Date().toISOString(),
                state: 'failed',
                errorCode: code,
                errorMessage: message.slice(0, 512),
            };
            try {
                await io.writeExclusiveSync(
                    join(runDir, 'receipt.json'),
                    `${JSON.stringify(failedReceipt, null, 2)}\n`,
                );
            } catch {
                // Preserve original error even if failure receipt persistence fails.
            }
        }
        throw err;
    } finally {
        await lock.release();
    }
}
