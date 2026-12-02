import { join } from 'node:path';
import { createNodeFileSystem, type FileSystem } from '@gobing-ai/ts-runtime';
import {
    assertValidFieldName,
    type CapturedSourceBinding,
    COMPUTATION_BUDGET_MS,
    COMPUTATION_ENVELOPE_MAX_BYTES,
    COMPUTATION_MAX_FIELDS,
    COMPUTATION_MAX_ROWS,
    COMPUTATION_MAX_VALUE_CHARS,
    COMPUTATION_PARAMS_MAX_BYTES,
    COMPUTATION_RUNTIME,
    COMPUTATION_SOURCE_MAX_BYTES,
    ComputationError,
    type ComputationParameterDecl,
    type ComputationPlanV1,
    type ComputationProgram,
    type ComputationResultValue,
    type ComputationSourceDecl,
    canonicalComputationJson,
    formatScaledDecimal,
    type ParsedComputationDefinition,
    parseCanonicalInteger,
    parseScaledDecimal,
} from './computation-contract';
import { readWikiEvents } from './journal';
import { sha256Hex, vaultMetaDir } from './recovery';

/** ResolvedSourceDataset (ADR-065 wiki attested computation). */
export interface ResolvedSourceDataset {
    binding: CapturedSourceBinding;
    rows: Record<string, string>[];
    superseded: boolean;
}

const INPUT_URI_RE = /^(?:kk:\/\/wiki\/inputs\/|input:)(in_[0-9a-f]+)(?:\/captures\/(cap_[0-9a-zA-Z-]+))?$/;

/** parseSourceInputUri (ADR-065 wiki attested computation). */
export function parseSourceInputUri(uri: string): { inputId: string; captureId?: string } {
    const m = INPUT_URI_RE.exec(uri.trim());
    if (!m?.[1]) {
        throw new ComputationError(
            'computation.source.invalid_uri',
            `Unsupported source URI '${uri}'; expected kk://wiki/inputs/<inputId>`,
            2,
        );
    }
    return { inputId: m[1], ...(m[2] ? { captureId: m[2] } : {}) };
}

/** resolveCapturedSource (ADR-065 wiki attested computation). */
export async function resolveCapturedSource(
    vaultRoot: string,
    decl: ComputationSourceDecl,
    fs: FileSystem = createNodeFileSystem(),
): Promise<ResolvedSourceDataset> {
    const { inputId, captureId: pinnedCaptureId } = parseSourceInputUri(decl.uri);
    const { events } = await readWikiEvents(vaultRoot, fs);
    const receivedEvents = events.filter((e) => e.inputId === inputId && e.kind === 'received');
    if (receivedEvents.length === 0) {
        throw new ComputationError('computation.source.not_found', `No received capture for '${inputId}'`, 1);
    }

    const latestEvent = receivedEvents[receivedEvents.length - 1];
    const selectedEvent = pinnedCaptureId
        ? receivedEvents.find((e) => e.data.captureId === pinnedCaptureId)
        : latestEvent;
    if (!latestEvent || !selectedEvent) {
        throw new ComputationError(
            'computation.source.capture_not_found',
            `Capture '${pinnedCaptureId ?? ''}' not found for '${inputId}'`,
            1,
        );
    }
    if (selectedEvent.data.originType !== 'text') {
        throw new ComputationError(
            'computation.source.unsupported_origin',
            `Source '${inputId}' must be a registered text capture`,
            1,
        );
    }
    const captureId = selectedEvent.data.captureId;
    const expectedDigest = selectedEvent.data.payloadDigest;
    if (typeof captureId !== 'string' || typeof expectedDigest !== 'string') {
        throw new ComputationError('computation.source.corrupt_event', `Invalid received event for '${inputId}'`, 1);
    }

    const envelopePath = join(vaultMetaDir(vaultRoot), 'inputs', inputId, captureId);
    if (!(await fs.exists(envelopePath))) {
        throw new ComputationError('computation.source.missing_envelope', `Missing envelope at ${envelopePath}`, 1);
    }
    const envelopeRaw = await fs.readFile(envelopePath);
    if (Buffer.byteLength(envelopeRaw, 'utf8') > COMPUTATION_ENVELOPE_MAX_BYTES) {
        throw new ComputationError('computation.source.envelope_too_large', 'Source envelope exceeds 8 MiB', 1);
    }
    const envelopeSha256 = sha256Hex(envelopeRaw);
    let envelope: { version?: unknown; inputId?: unknown; captureId?: unknown; type?: unknown; source?: unknown };
    try {
        envelope = JSON.parse(envelopeRaw) as typeof envelope;
    } catch {
        throw new ComputationError('computation.source.corrupt_envelope', 'Malformed source envelope JSON', 1);
    }
    if (
        envelope.version !== 1 ||
        envelope.inputId !== inputId ||
        envelope.captureId !== captureId ||
        envelope.type !== 'text' ||
        typeof envelope.source !== 'string'
    ) {
        throw new ComputationError('computation.source.invalid_envelope', 'Invalid text capture envelope fields', 1);
    }
    if (Buffer.byteLength(envelope.source, 'utf8') > COMPUTATION_SOURCE_MAX_BYTES) {
        throw new ComputationError('computation.source.too_large', 'Source JSON exceeds 1 MiB', 1);
    }
    const payloadSha256 = sha256Hex(envelope.source);
    if (payloadSha256 !== expectedDigest) {
        throw new ComputationError(
            'computation.source.digest_mismatch',
            `Source payload digest mismatch for '${inputId}/${captureId}'`,
            1,
        );
    }

    let dataset: { rows?: unknown };
    try {
        dataset = JSON.parse(envelope.source) as { rows?: unknown };
    } catch {
        throw new ComputationError('computation.source.malformed_json', 'Source payload is not valid JSON', 1);
    }
    if (!Array.isArray(dataset?.rows)) {
        throw new ComputationError('computation.source.invalid_shape', 'Source JSON must have a rows array', 1);
    }
    if (dataset.rows.length > COMPUTATION_MAX_ROWS) {
        throw new ComputationError(
            'computation.source.too_many_rows',
            `Source exceeds ${COMPUTATION_MAX_ROWS} rows`,
            1,
        );
    }

    const rows: Record<string, string>[] = [];
    for (const rawRow of dataset.rows) {
        if (typeof rawRow !== 'object' || rawRow === null || Array.isArray(rawRow)) {
            throw new ComputationError('computation.data.invalid_row', 'Each row must be a flat object', 1);
        }
        const entries = Object.entries(rawRow as Record<string, unknown>);
        if (entries.length > COMPUTATION_MAX_FIELDS) {
            throw new ComputationError(
                'computation.data.too_many_fields',
                `Row exceeds ${COMPUTATION_MAX_FIELDS} fields`,
                1,
            );
        }
        const cleanRow: Record<string, string> = Object.create(null) as Record<string, string>;
        for (const [k, v] of entries) {
            assertValidFieldName(k, 'row.field');
            if (typeof v !== 'string' || [...v].length > COMPUTATION_MAX_VALUE_CHARS) {
                throw new ComputationError(
                    'computation.data.invalid_value',
                    `Row field '${k}' must be a string <= ${COMPUTATION_MAX_VALUE_CHARS} chars`,
                    1,
                );
            }
            Object.defineProperty(cleanRow, k, { value: v, enumerable: true, configurable: true, writable: true });
        }
        rows.push(cleanRow);
    }

    const superseded = latestEvent.data.captureId !== captureId;
    return {
        binding: { id: decl.id, inputId, captureId, payloadSha256, envelopeSha256 },
        rows,
        superseded,
    };
}

/** validateComputationParameters (ADR-065 wiki attested computation). */
export function validateComputationParameters(
    schema: ComputationParameterDecl[],
    rawJson: string,
): { parameters: Record<string, string>; parametersSha: string } {
    if (Buffer.byteLength(rawJson, 'utf8') > COMPUTATION_PARAMS_MAX_BYTES) {
        throw new ComputationError('computation.params.too_large', 'Parameters JSON exceeds 4 KiB', 2);
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(rawJson);
    } catch {
        throw new ComputationError('computation.params.malformed', 'Malformed parameters JSON', 2);
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        throw new ComputationError('computation.params.invalid', 'Parameters must be a JSON object', 2);
    }
    const obj = parsed as Record<string, unknown>;
    const expectedKeys = new Set(schema.map((p) => p.name));
    for (const k of Object.keys(obj)) {
        if (!expectedKeys.has(k)) {
            throw new ComputationError('computation.params.extra', `Unexpected parameter '${k}'`, 2);
        }
    }
    const parameters: Record<string, string> = {};
    for (const decl of schema) {
        const val = obj[decl.name];
        if (typeof val !== 'string') {
            throw new ComputationError(
                'computation.params.missing_or_type',
                `Parameter '${decl.name}' must be a string`,
                2,
            );
        }
        if (decl.type === 'integer') {
            parseCanonicalInteger(val);
        }
        parameters[decl.name] = val;
    }
    const parametersSha = sha256Hex(canonicalComputationJson(parameters));
    return { parameters, parametersSha };
}

/** evaluateComputationProgram (ADR-065 wiki attested computation). */
export function evaluateComputationProgram(
    program: ComputationProgram,
    rows: Record<string, string>[],
    parameters: Record<string, string>,
    budgetMs = COMPUTATION_BUDGET_MS,
): ComputationResultValue {
    const startMs = performance.now();

    for (let i = 0; i < rows.length; i += 1) {
        if (i % 256 === 0 && performance.now() - startMs > budgetMs) {
            throw new ComputationError('computation.budget.timeout', `Evaluation exceeded ${budgetMs}ms budget`, 1);
        }
        const row = rows[i] ?? {};
        if (program.where !== undefined && !Object.hasOwn(row, program.where.field)) {
            throw new ComputationError(
                'computation.data.missing_field',
                `Row ${i} missing filter field '${program.where.field}'`,
                1,
            );
        }
        if (program.operation === 'sum') {
            if (!Object.hasOwn(row, program.field)) {
                throw new ComputationError(
                    'computation.data.missing_field',
                    `Row ${i} missing sum field '${program.field}'`,
                    1,
                );
            }
            parseScaledDecimal(row[program.field] ?? '', program.scale);
        }
    }

    const filterField = program.where?.field;
    const filterValue = program.where ? parameters[program.where.parameter] : undefined;

    if (program.operation === 'count') {
        let count = 0n;
        for (let i = 0; i < rows.length; i += 1) {
            if (i % 256 === 0 && performance.now() - startMs > budgetMs) {
                throw new ComputationError('computation.budget.timeout', `Evaluation exceeded ${budgetMs}ms budget`, 1);
            }
            const row = rows[i] ?? {};
            if (filterField !== undefined && row[filterField] !== filterValue) continue;
            count += 1n;
        }
        return { value: count.toString(), scale: 0, unit: 'rows' };
    }

    let total = 0n;
    for (let i = 0; i < rows.length; i += 1) {
        if (i % 256 === 0 && performance.now() - startMs > budgetMs) {
            throw new ComputationError('computation.budget.timeout', `Evaluation exceeded ${budgetMs}ms budget`, 1);
        }
        const row = rows[i] ?? {};
        if (filterField !== undefined && row[filterField] !== filterValue) continue;
        total += parseScaledDecimal(row[program.field] ?? '', program.scale);
    }
    if (performance.now() - startMs > budgetMs) {
        throw new ComputationError('computation.budget.timeout', `Evaluation exceeded ${budgetMs}ms budget`, 1);
    }
    return {
        value: formatScaledDecimal(total, program.scale),
        scale: program.scale,
        unit: program.unit,
    };
}

/** buildComputationPlan (ADR-065 wiki attested computation). */
export function buildComputationPlan(options: {
    definition: ParsedComputationDefinition;
    vaultId: string | null;
    implementationSha: string;
    sources: CapturedSourceBinding[];
    parameters: Record<string, string>;
    parametersSha: string;
}): ComputationPlanV1 {
    const core = {
        version: 1 as const,
        profile: COMPUTATION_RUNTIME as typeof COMPUTATION_RUNTIME,
        pagePath: options.definition.pagePath,
        definitionSha: options.definition.definitionSha,
        programSha: options.definition.programSha,
        schemaSha: options.definition.schemaSha,
        parametersSha: options.parametersSha,
        implementationSha: options.implementationSha,
        sources: options.sources,
        program: options.definition.program,
        parameterSchema: options.definition.parameterSchema,
        parameters: options.parameters,
    };
    const planSha = sha256Hex(canonicalComputationJson(core));
    return {
        ...core,
        vaultId: options.vaultId,
        planSha,
    };
}
