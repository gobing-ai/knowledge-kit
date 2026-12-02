import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { createNodeFileSystem, type FileSystem } from '@gobing-ai/ts-runtime';
import { resolveCapturedSource } from './computation';
import {
    COMPUTATION_RUNTIME,
    ComputationError,
    type ComputationParameterDecl,
    type ComputationProgram,
    type ComputationReceiptV1,
    type ComputationResultValue,
    type ComputationStatusV1,
    type ComputationVerdictV1,
    canonicalComputationJson,
    formatScaledDecimal,
    parseScaledDecimal,
    readComputationDefinition,
} from './computation-contract';
import { type ComputationRunRegistration, readAdmission, readPageMarkdown, runDirPath } from './computation-evidence';
import { type ComputationIo, defaultComputationIo } from './computation-io';
import { appendWikiEvent, journalPath, readWikiEvents } from './journal';
import { sha256Hex } from './recovery';

const RUN_ID_RE = /^run_[0-9a-zA-Z-]+$/;

function assertValidRunId(runId: string): void {
    if (!RUN_ID_RE.test(runId)) {
        throw new ComputationError('computation.run.invalid_id', `Invalid runId '${runId}'`, 2);
    }
}

/**
 * Independent deterministic replay loop (ADR-065 §8.5).
 * Never delegates to the executor coordinator or trusts executor-supplied results/plans.
 */
function replayComputationIndependent(
    program: ComputationProgram,
    rows: Record<string, string>[],
    parameters: Record<string, string>,
): ComputationResultValue {
    const whereField = program.where?.field;
    const whereVal = program.where ? parameters[program.where.parameter] : undefined;

    if (program.operation === 'count') {
        let n = 0n;
        for (const row of rows) {
            if (whereField !== undefined) {
                if (!Object.hasOwn(row, whereField)) {
                    throw new ComputationError(
                        'computation.replay.missing_field',
                        `Missing filter field '${whereField}'`,
                        1,
                    );
                }
                if (row[whereField] !== whereVal) continue;
            }
            n += 1n;
        }
        return { value: n.toString(), scale: 0, unit: 'rows' };
    }

    let acc = 0n;
    for (const row of rows) {
        if (!Object.hasOwn(row, program.field)) {
            throw new ComputationError('computation.replay.missing_field', `Missing sum field '${program.field}'`, 1);
        }
        const scaled = parseScaledDecimal(row[program.field] ?? '', program.scale);
        if (whereField !== undefined) {
            if (!Object.hasOwn(row, whereField)) {
                throw new ComputationError(
                    'computation.replay.missing_field',
                    `Missing filter field '${whereField}'`,
                    1,
                );
            }
            if (row[whereField] !== whereVal) continue;
        }
        acc += scaled;
    }
    return { value: formatScaledDecimal(acc, program.scale), scale: program.scale, unit: program.unit };
}

/** attestComputationRun (ADR-065 wiki attested computation). */
export async function attestComputationRun(options: {
    vaultRoot: string;
    runId: string;
    implementationSha: string;
    fileSystem?: FileSystem;
    io?: ComputationIo;
}): Promise<{ verdict: ComputationVerdictV1; verdictSha: string }> {
    assertValidRunId(options.runId);
    const fs = options.fileSystem ?? createNodeFileSystem();
    const io = options.io ?? defaultComputationIo;
    const verdictId = `vrd_${randomUUID().slice(0, 12)}`;
    const lock = await io.acquireLock(options.vaultRoot, 'kk:computation:attest', verdictId);

    try {
        const dir = runDirPath(options.vaultRoot, options.runId);
        const regPath = join(dir, 'registration.json');
        const receiptPath = join(dir, 'receipt.json');
        const defPath = join(dir, 'definition.json');
        const paramsPath = join(dir, 'parameters.json');

        if (!(await fs.exists(regPath)) || !(await fs.exists(receiptPath))) {
            throw new ComputationError(
                'computation.attest.unregistered',
                `Run '${options.runId}' has no complete registered receipt`,
                1,
            );
        }

        const reg = JSON.parse(await fs.readFile(regPath)) as ComputationRunRegistration;
        const receiptRaw = await fs.readFile(receiptPath);
        const receiptSha = sha256Hex(receiptRaw);
        const receipt = JSON.parse(receiptRaw) as ComputationReceiptV1;

        const reasons: string[] = [];
        if (reg.runId !== options.runId || reg.receiptSha !== receiptSha) {
            reasons.push('registration.receipt_sha_mismatch');
        }

        const { events } = await readWikiEvents(options.vaultRoot, fs);
        const regEvent = events.find(
            (e) =>
                e.kind === 'computation.run.registered' &&
                e.eventId === reg.eventId &&
                e.data.runId === options.runId &&
                e.data.receiptSha === receiptSha,
        );
        if (!regEvent) {
            reasons.push('journal.registration_missing');
        }
        if (receipt.state !== 'executed-unattested' || !receipt.result) {
            reasons.push('receipt.not_successful');
        }
        if (receipt.profile !== COMPUTATION_RUNTIME) {
            reasons.push('receipt.profile_mismatch');
        }
        if (receipt.implementationSha !== options.implementationSha) {
            reasons.push('implementation.mismatch');
        }

        let expectedResult: ComputationResultValue | undefined;
        if (!(await fs.exists(defPath)) || !(await fs.exists(paramsPath))) {
            reasons.push('evidence.siblings_missing');
        } else {
            const defArtifact = JSON.parse(await fs.readFile(defPath)) as {
                pagePath: string;
                sources: { id: string; uri: string }[];
                parameterSchema: ComputationParameterDecl[];
                program: ComputationProgram;
            };
            const paramsArtifact = JSON.parse(await fs.readFile(paramsPath)) as Record<string, string>;

            const derivedProgramSha = sha256Hex(canonicalComputationJson(defArtifact.program));
            const derivedSchemaSha = sha256Hex(canonicalComputationJson(defArtifact.parameterSchema));
            const derivedParamsSha = sha256Hex(canonicalComputationJson(paramsArtifact));

            if (derivedProgramSha !== receipt.programSha) reasons.push('binding.program_sha_mismatch');
            if (derivedSchemaSha !== receipt.schemaSha) reasons.push('binding.schema_sha_mismatch');
            if (derivedParamsSha !== receipt.parametersSha) reasons.push('binding.parameters_sha_mismatch');

            const sourceBinding = receipt.sources[0];
            if (!sourceBinding) {
                reasons.push('binding.source_missing');
            } else {
                try {
                    const resolved = await resolveCapturedSource(
                        options.vaultRoot,
                        {
                            id: sourceBinding.id,
                            uri: `kk://wiki/inputs/${sourceBinding.inputId}/captures/${sourceBinding.captureId}`,
                        },
                        fs,
                    );
                    if (
                        resolved.binding.payloadSha256 !== sourceBinding.payloadSha256 ||
                        resolved.binding.envelopeSha256 !== sourceBinding.envelopeSha256
                    ) {
                        reasons.push('binding.source_digest_mismatch');
                    }

                    const planCore = {
                        version: 1 as const,
                        profile: COMPUTATION_RUNTIME,
                        pagePath: receipt.pagePath,
                        definitionSha: receipt.definitionSha,
                        programSha: derivedProgramSha,
                        schemaSha: derivedSchemaSha,
                        parametersSha: derivedParamsSha,
                        implementationSha: receipt.implementationSha,
                        sources: [resolved.binding],
                        program: defArtifact.program,
                        parameterSchema: defArtifact.parameterSchema,
                        parameters: paramsArtifact,
                    };
                    const derivedPlanSha = sha256Hex(canonicalComputationJson(planCore));
                    if (derivedPlanSha !== receipt.planSha) {
                        reasons.push('binding.plan_sha_mismatch');
                    }

                    expectedResult = replayComputationIndependent(defArtifact.program, resolved.rows, paramsArtifact);
                    if (
                        !receipt.result ||
                        expectedResult.value !== receipt.result.value ||
                        expectedResult.scale !== receipt.result.scale ||
                        expectedResult.unit !== receipt.result.unit
                    ) {
                        reasons.push('result.mismatch');
                    }
                } catch (err) {
                    reasons.push(`source.replay_failed:${err instanceof Error ? err.message : String(err)}`);
                }
            }
        }

        const verdict: ComputationVerdictV1 = {
            schemaVersion: 1,
            verdictId,
            runId: options.runId,
            receiptSha,
            implementationSha: options.implementationSha,
            checkedAt: new Date().toISOString(),
            pass: reasons.length === 0,
            reasons,
            ...(expectedResult !== undefined ? { expectedResult } : {}),
            bindingHashes: {
                definitionSha: receipt.definitionSha,
                programSha: receipt.programSha,
                schemaSha: receipt.schemaSha,
                parametersSha: receipt.parametersSha,
                planSha: receipt.planSha,
            },
        };

        const verdictBytes = `${JSON.stringify(verdict, null, 2)}\n`;
        const verdictSha = sha256Hex(verdictBytes);
        await io.writeExclusiveSync(join(dir, 'verdicts', `${verdictId}.json`), verdictBytes);

        const inputId = receipt.sources[0]?.inputId ?? 'in_0000000000000000';
        await appendWikiEvent({
            vaultRoot: options.vaultRoot,
            owner: 'kk:computation:attest',
            fileSystem: fs,
            event: {
                inputId,
                kind: 'computation.attestation.registered',
                data: {
                    runId: options.runId,
                    verdictId,
                    verdictSha,
                    receiptSha,
                    pass: verdict.pass,
                },
            },
        });
        await io.syncFileAndParent(journalPath(options.vaultRoot));
        return { verdict, verdictSha };
    } finally {
        await lock.release();
    }
}

/** getComputationRunStatus (ADR-065 wiki attested computation). */
export async function getComputationRunStatus(options: {
    vaultRoot: string;
    contentDir: string;
    runId: string;
    implementationSha: string;
    now?: Date;
    fileSystem?: FileSystem;
}): Promise<ComputationStatusV1> {
    assertValidRunId(options.runId);
    const fs = options.fileSystem ?? createNodeFileSystem();
    const nowMs = (options.now ?? new Date()).getTime();
    const dir = runDirPath(options.vaultRoot, options.runId);
    const regPath = join(dir, 'registration.json');
    const receiptPath = join(dir, 'receipt.json');

    if (!(await fs.exists(regPath)) || !(await fs.exists(receiptPath))) {
        return {
            runId: options.runId,
            historicalProof: 'invalid',
            eligible: false,
            reasons: ['run.unregistered'],
            freshness: 'unknown',
            definitionReview: { status: 'unknown', verified: false },
            admission: { active: false },
        };
    }

    const reg = JSON.parse(await fs.readFile(regPath)) as ComputationRunRegistration;
    const receiptRaw = await fs.readFile(receiptPath);
    const receiptSha = sha256Hex(receiptRaw);
    const receipt = JSON.parse(receiptRaw) as ComputationReceiptV1;

    const reasons: string[] = [];
    if (reg.receiptSha !== receiptSha) reasons.push('registration.receipt_sha_mismatch');

    const { events } = await readWikiEvents(options.vaultRoot, fs);
    const verdictEvents = events.filter(
        (e) =>
            e.kind === 'computation.attestation.registered' &&
            e.data.runId === options.runId &&
            e.data.receiptSha === receiptSha,
    );

    let historicalProof: ComputationStatusV1['historicalProof'] = 'unattested';
    if (verdictEvents.length > 0) {
        const latestEvent = verdictEvents[verdictEvents.length - 1];
        const vId = typeof latestEvent?.data.verdictId === 'string' ? latestEvent.data.verdictId : '';
        const vSha = typeof latestEvent?.data.verdictSha === 'string' ? latestEvent.data.verdictSha : '';
        const vPath = join(dir, 'verdicts', `${vId}.json`);
        if (!vId || !(await fs.exists(vPath))) {
            historicalProof = 'invalid';
            reasons.push('verdict.missing');
        } else {
            const vRaw = await fs.readFile(vPath);
            if (sha256Hex(vRaw) !== vSha) {
                historicalProof = 'invalid';
                reasons.push('verdict.sha_mismatch');
            } else {
                const verdict = JSON.parse(vRaw) as ComputationVerdictV1;
                historicalProof = verdict.pass ? 'pass' : 'fail';
                if (!verdict.pass) reasons.push('verdict.failed');
                if (verdict.implementationSha !== options.implementationSha) {
                    reasons.push('verdict.implementation_mismatch');
                }
            }
        }
    } else {
        reasons.push('proof.unattested');
    }

    if (receipt.implementationSha !== options.implementationSha) {
        reasons.push('implementation.mismatch');
    }

    const admission = await readAdmission(options.vaultRoot, receipt.pagePath, fs);
    const admissionActive =
        admission !== null &&
        admission.status === 'active' &&
        admission.approvalEpoch === receipt.approvalEpoch &&
        admission.definitionSha === receipt.definitionSha;
    if (!admissionActive) {
        reasons.push('admission.inactive_or_drifted');
    }

    let freshness: ComputationStatusV1['freshness'] = 'unknown';
    let defStatus = 'unknown';
    try {
        const md = await readPageMarkdown(options.contentDir, receipt.pagePath, fs);
        const def = readComputationDefinition(md, receipt.pagePath);
        defStatus = def.status;
        if (def.definitionSha !== receipt.definitionSha) {
            reasons.push('definition.changed');
        }
        if (def.status !== 'stable') {
            reasons.push(`definition.status_${def.status}`);
        }
        if (def.staleAfter !== undefined) {
            const staleMs = Date.parse(def.staleAfter);
            if (!Number.isFinite(staleMs)) {
                reasons.push('freshness.invalid_timestamp');
            } else if (nowMs >= staleMs) {
                freshness = 'stale';
                reasons.push('freshness.stale');
            } else {
                freshness = 'fresh';
            }
        }
    } catch {
        reasons.push('definition.unreadable');
    }

    for (const src of receipt.sources) {
        try {
            const resolved = await resolveCapturedSource(
                options.vaultRoot,
                { id: src.id, uri: `kk://wiki/inputs/${src.inputId}/captures/${src.captureId}` },
                fs,
            );
            if (resolved.binding.payloadSha256 !== src.payloadSha256) {
                reasons.push('source.digest_changed');
            }
            if (resolved.superseded) {
                reasons.push('source.superseded');
            }
        } catch {
            reasons.push('source.unavailable');
        }
    }

    const eligible = historicalProof === 'pass' && reasons.length === 0 && receipt.result !== undefined;

    return {
        runId: options.runId,
        historicalProof,
        eligible,
        reasons,
        freshness,
        definitionReview: { status: defStatus, verified: false },
        admission: {
            active: admissionActive,
            ...(admission ? { admissionId: admission.admissionId, approvalEpoch: admission.approvalEpoch } : {}),
        },
        ...(eligible && receipt.result ? { computedValue: receipt.result } : {}),
    };
}

/** ComputationRunSummary (ADR-065 wiki attested computation). */
export interface ComputationRunSummary {
    runId: string;
    pagePath: string;
    parametersSha: string;
    status: ComputationStatusV1;
}

/** listPageComputationRuns (ADR-065 wiki attested computation). */
export async function listPageComputationRuns(options: {
    vaultRoot: string;
    contentDir: string;
    pagePath: string;
    implementationSha: string;
    cursor?: number;
    limit?: number;
    fileSystem?: FileSystem;
}): Promise<{ runs: ComputationRunSummary[]; nextCursor: number | null }> {
    const fs = options.fileSystem ?? createNodeFileSystem();
    const { events } = await readWikiEvents(options.vaultRoot, fs);
    const matching = events
        .filter((e) => e.kind === 'computation.run.registered' && e.data.pagePath === options.pagePath)
        .reverse();

    const offset = Math.max(0, options.cursor ?? 0);
    const limit = Math.min(25, Math.max(1, options.limit ?? 25));
    const slice = matching.slice(offset, offset + limit);

    const runs: ComputationRunSummary[] = [];
    for (const ev of slice) {
        const runId = typeof ev.data.runId === 'string' ? ev.data.runId : '';
        const parametersSha = typeof ev.data.parametersSha === 'string' ? ev.data.parametersSha : '';
        if (!runId) continue;
        const status = await getComputationRunStatus({
            vaultRoot: options.vaultRoot,
            contentDir: options.contentDir,
            runId,
            implementationSha: options.implementationSha,
            fileSystem: fs,
        });
        runs.push({ runId, pagePath: options.pagePath, parametersSha, status });
    }

    return {
        runs,
        nextCursor: offset + limit < matching.length ? offset + limit : null,
    };
}
