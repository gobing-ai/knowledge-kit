import { parseFrontmatter } from './page';
import { sha256Hex } from './recovery';

/** COMPUTATION_TYPE (ADR-065 wiki attested computation). */
export const COMPUTATION_TYPE = 'Attested Computation';
/** COMPUTATION_RUNTIME (ADR-065 wiki attested computation). */
export const COMPUTATION_RUNTIME = 'kk-builtin-v1';
/** COMPUTATION_EXECUTOR_RESOURCE (ADR-065 wiki attested computation). */
export const COMPUTATION_EXECUTOR_RESOURCE = 'kk:wiki/executor/builtin-v1';
/** COMPUTATION_ATTESTER_RESOURCE (ADR-065 wiki attested computation). */
export const COMPUTATION_ATTESTER_RESOURCE = 'kk:wiki/attester/replay-v1';

/** COMPUTATION_DEF_MAX_BYTES (ADR-065 wiki attested computation). */
export const COMPUTATION_DEF_MAX_BYTES = 64 * 1024;
/** COMPUTATION_PARAMS_MAX_BYTES (ADR-065 wiki attested computation). */
export const COMPUTATION_PARAMS_MAX_BYTES = 4 * 1024;
/** COMPUTATION_RECEIPT_MAX_BYTES (ADR-065 wiki attested computation). */
export const COMPUTATION_RECEIPT_MAX_BYTES = 64 * 1024;
/** COMPUTATION_SOURCE_MAX_BYTES (ADR-065 wiki attested computation). */
export const COMPUTATION_SOURCE_MAX_BYTES = 1024 * 1024;
/** COMPUTATION_ENVELOPE_MAX_BYTES (ADR-065 wiki attested computation). */
export const COMPUTATION_ENVELOPE_MAX_BYTES = 8 * 1024 * 1024;
/** COMPUTATION_MAX_ROWS (ADR-065 wiki attested computation). */
export const COMPUTATION_MAX_ROWS = 10_000;
/** COMPUTATION_MAX_FIELDS (ADR-065 wiki attested computation). */
export const COMPUTATION_MAX_FIELDS = 64;
/** COMPUTATION_MAX_VALUE_CHARS (ADR-065 wiki attested computation). */
export const COMPUTATION_MAX_VALUE_CHARS = 256;
/** COMPUTATION_MAX_DIGITS (ADR-065 wiki attested computation). */
export const COMPUTATION_MAX_DIGITS = 38;
/** COMPUTATION_BUDGET_MS (ADR-065 wiki attested computation). */
export const COMPUTATION_BUDGET_MS = 1000;

const FIELD_NAME_RE = /^[\p{L}\p{N}_-]{1,64}$/u;
const FORBIDDEN_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
const INTEGER_TEXT_RE = /^-?(0|[1-9][0-9]*)$/;
const DECIMAL_TEXT_RE = /^-?(0|[1-9][0-9]*)(\.[0-9]+)?$/;

/** CapturedSourceBinding (ADR-065 wiki attested computation). */
export interface CapturedSourceBinding {
    id: string;
    inputId: string;
    captureId: string;
    payloadSha256: string;
    envelopeSha256: string;
}

/** ComputationWhereClause (ADR-065 wiki attested computation). */
export interface ComputationWhereClause {
    field: string;
    parameter: string;
}

/** ComputationProgram (ADR-065 wiki attested computation). */
export type ComputationProgram =
    | {
          operation: 'count';
          source: string;
          where?: ComputationWhereClause;
      }
    | {
          operation: 'sum';
          source: string;
          field: string;
          scale: number;
          unit: string;
          where?: ComputationWhereClause;
      };

/** ComputationParameterDecl (ADR-065 wiki attested computation). */
export interface ComputationParameterDecl {
    name: string;
    type: 'string' | 'integer';
    required: true;
}

/** ComputationSourceDecl (ADR-065 wiki attested computation). */
export interface ComputationSourceDecl {
    id: string;
    uri: string;
}

/** ParsedComputationDefinition (ADR-065 wiki attested computation). */
export interface ParsedComputationDefinition {
    pagePath: string;
    definitionSha: string;
    title: string;
    status: string;
    staleAfter?: string;
    sources: ComputationSourceDecl[];
    parameterSchema: ComputationParameterDecl[];
    program: ComputationProgram;
    programSha: string;
    schemaSha: string;
}

/** ComputationPlanV1 (ADR-065 wiki attested computation). */
export interface ComputationPlanV1 {
    version: 1;
    profile: typeof COMPUTATION_RUNTIME;
    pagePath: string;
    vaultId: string | null;
    definitionSha: string;
    programSha: string;
    schemaSha: string;
    parametersSha: string;
    implementationSha: string;
    sources: CapturedSourceBinding[];
    program: ComputationProgram;
    parameterSchema: ComputationParameterDecl[];
    parameters: Record<string, string>;
    planSha: string;
}

/** ComputationResultValue (ADR-065 wiki attested computation). */
export interface ComputationResultValue {
    value: string;
    scale: number;
    unit: string;
}

/** ComputationReceiptV1 (ADR-065 wiki attested computation). */
export interface ComputationReceiptV1 {
    schemaVersion: 1;
    runId: string;
    admissionId: string;
    approvalEpoch: number;
    vaultId: string;
    pagePath: string;
    definitionSha: string;
    programSha: string;
    schemaSha: string;
    parametersSha: string;
    planSha: string;
    implementationSha: string;
    profile: typeof COMPUTATION_RUNTIME;
    sources: CapturedSourceBinding[];
    result?: ComputationResultValue;
    startedAt: string;
    finishedAt: string;
    state: 'executed-unattested' | 'failed';
    errorCode?: string;
    errorMessage?: string;
}

/** ComputationVerdictV1 (ADR-065 wiki attested computation). */
export interface ComputationVerdictV1 {
    schemaVersion: 1;
    verdictId: string;
    runId: string;
    receiptSha: string;
    implementationSha: string;
    checkedAt: string;
    pass: boolean;
    reasons: string[];
    expectedResult?: ComputationResultValue;
    bindingHashes: {
        definitionSha: string;
        programSha: string;
        schemaSha: string;
        parametersSha: string;
        planSha: string;
    };
}

/** ComputationStatusV1 (ADR-065 wiki attested computation). */
export interface ComputationStatusV1 {
    runId: string;
    historicalProof: 'unattested' | 'pass' | 'fail' | 'invalid';
    eligible: boolean;
    reasons: string[];
    freshness: 'fresh' | 'stale' | 'unknown';
    definitionReview: { status: string; verified: boolean };
    admission: { active: boolean; admissionId?: string; approvalEpoch?: number };
    computedValue?: ComputationResultValue;
}

/** ComputationError (ADR-065 wiki attested computation). */
export class ComputationError extends Error {
    readonly code: string;
    readonly exitCode: 1 | 2;

    constructor(code: string, message: string, exitCode: 1 | 2 = 1) {
        super(message);
        this.code = code;
        this.exitCode = exitCode;
    }
}

/** canonicalComputationJson (ADR-065 wiki attested computation). */
export function canonicalComputationJson(value: unknown): string {
    if (value === null || typeof value === 'boolean' || typeof value === 'string') {
        return JSON.stringify(value);
    }
    if (typeof value === 'number') {
        if (!Number.isFinite(value)) {
            throw new ComputationError('computation.canonical.nonfinite', 'Non-finite number in canonical JSON', 2);
        }
        return JSON.stringify(value);
    }
    if (Array.isArray(value)) {
        return `[${value.map((item) => canonicalComputationJson(item)).join(',')}]`;
    }
    if (typeof value === 'object') {
        const obj = value as Record<string, unknown>;
        const keys = Object.keys(obj).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
        const parts: string[] = [];
        for (const k of keys) {
            const v = obj[k];
            if (v === undefined) continue;
            parts.push(`${JSON.stringify(k)}:${canonicalComputationJson(v)}`);
        }
        return `{${parts.join(',')}}`;
    }
    throw new ComputationError('computation.canonical.unsupported', `Unsupported value type '${typeof value}'`, 2);
}

/** assertValidFieldName (ADR-065 wiki attested computation). */
export function assertValidFieldName(name: unknown, label = 'field'): string {
    if (typeof name !== 'string' || FORBIDDEN_KEYS.has(name) || !FIELD_NAME_RE.test(name)) {
        throw new ComputationError('computation.schema.invalid_field', `Invalid ${label} name`, 2);
    }
    return name;
}

/** parseCanonicalInteger (ADR-065 wiki attested computation). */
export function parseCanonicalInteger(raw: string): bigint {
    if (raw === '-0' || !INTEGER_TEXT_RE.test(raw)) {
        throw new ComputationError('computation.param.invalid_integer', `Invalid canonical integer '${raw}'`, 2);
    }
    const digits = raw.startsWith('-') ? raw.slice(1) : raw;
    if (digits.length > COMPUTATION_MAX_DIGITS) {
        throw new ComputationError('computation.param.overflow', `Integer exceeds ${COMPUTATION_MAX_DIGITS} digits`, 2);
    }
    return BigInt(raw);
}

/** parseScaledDecimal (ADR-065 wiki attested computation). */
export function parseScaledDecimal(raw: string, scale: number): bigint {
    if (!Number.isInteger(scale) || scale < 0 || scale > 6) {
        throw new ComputationError('computation.program.invalid_scale', `Invalid scale ${scale}`, 2);
    }
    if (!DECIMAL_TEXT_RE.test(raw)) {
        throw new ComputationError('computation.data.invalid_decimal', `Invalid decimal '${raw}'`, 1);
    }
    const neg = raw.startsWith('-');
    const unsigned = neg ? raw.slice(1) : raw;
    const dotIdx = unsigned.indexOf('.');
    if (scale === 0 && dotIdx !== -1) {
        throw new ComputationError('computation.data.invalid_decimal', `Decimal point invalid at scale 0: '${raw}'`, 1);
    }
    const intPart = dotIdx === -1 ? unsigned : unsigned.slice(0, dotIdx);
    const fracPart = dotIdx === -1 ? '' : unsigned.slice(dotIdx + 1);
    if (fracPart.length > scale) {
        throw new ComputationError('computation.data.precision_exceeded', `Decimal '${raw}' exceeds scale ${scale}`, 1);
    }
    const paddedFrac = fracPart.padEnd(scale, '0');
    const combined = `${intPart}${paddedFrac}`.replace(/^0+/, '') || '0';
    if (combined.length > COMPUTATION_MAX_DIGITS) {
        throw new ComputationError(
            'computation.data.overflow',
            `Scaled value exceeds ${COMPUTATION_MAX_DIGITS} digits`,
            1,
        );
    }
    const mag = BigInt(combined);
    return neg && mag !== 0n ? -mag : mag;
}

/** formatScaledDecimal (ADR-065 wiki attested computation). */
export function formatScaledDecimal(scaled: bigint, scale: number): string {
    const neg = scaled < 0n;
    const abs = neg ? -scaled : scaled;
    const digits = abs.toString();
    if (digits.length > COMPUTATION_MAX_DIGITS) {
        throw new ComputationError('computation.data.overflow', `Result exceeds ${COMPUTATION_MAX_DIGITS} digits`, 1);
    }
    if (scale === 0) return `${neg && abs !== 0n ? '-' : ''}${digits}`;
    const padded = digits.padStart(scale + 1, '0');
    const split = padded.length - scale;
    const body = `${padded.slice(0, split)}.${padded.slice(split)}`;
    return `${neg && abs !== 0n ? '-' : ''}${body}`;
}

function extractComputationFence(body: string): string {
    const headingMatch = /^#\s+Computation\s*$/m.exec(body);
    if (!headingMatch) {
        throw new ComputationError('computation.definition.missing_section', 'Missing `# Computation` section', 2);
    }
    const afterHeading = body.slice(headingMatch.index + headingMatch[0].length);
    const nextHeading = /^#\s+/m.exec(afterHeading);
    const section = nextHeading ? afterHeading.slice(0, nextHeading.index) : afterHeading;
    const fences = [...section.matchAll(/```json\s*\n([\s\S]*?)```/g)];
    if (fences.length !== 1) {
        throw new ComputationError(
            'computation.definition.fence_count',
            'Expected exactly one ```json fence under `# Computation`',
            2,
        );
    }
    return fences[0]?.[1] ?? '';
}

/** readComputationDefinition (ADR-065 wiki attested computation). */
export function readComputationDefinition(markdown: string, pagePath: string): ParsedComputationDefinition {
    if (Buffer.byteLength(markdown, 'utf8') > COMPUTATION_DEF_MAX_BYTES) {
        throw new ComputationError('computation.definition.too_large', 'Definition exceeds 64 KiB', 2);
    }
    const { data: fm, body, errors } = parseFrontmatter(markdown);
    if (errors.length > 0) {
        throw new ComputationError('computation.definition.malformed_frontmatter', errors.join('; '), 2);
    }
    if (fm.type !== COMPUTATION_TYPE) {
        throw new ComputationError(
            'computation.profile.unsupported',
            `Unsupported type '${String(fm.type)}'; expected '${COMPUTATION_TYPE}'`,
            2,
        );
    }
    if (fm.runtime !== COMPUTATION_RUNTIME) {
        throw new ComputationError(
            'computation.profile.unsupported',
            `Unsupported runtime '${String(fm.runtime)}'; expected '${COMPUTATION_RUNTIME}'`,
            2,
        );
    }
    const execObj = fm.executor as Record<string, unknown> | undefined;
    const attObj = fm.attester as Record<string, unknown> | undefined;
    if (execObj?.resource !== COMPUTATION_EXECUTOR_RESOURCE || attObj?.resource !== COMPUTATION_ATTESTER_RESOURCE) {
        throw new ComputationError('computation.profile.unsupported', 'Unsupported executor or attester resource', 2);
    }

    const rawSources = Array.isArray(fm.sources) ? fm.sources : [];
    const sources: ComputationSourceDecl[] = [];
    for (const s of rawSources) {
        if (typeof s !== 'object' || s === null) continue;
        const rec = s as Record<string, unknown>;
        if (typeof rec.id === 'string' && typeof rec.uri === 'string') {
            sources.push({ id: rec.id, uri: rec.uri });
        }
    }

    const rawParams = Array.isArray(fm.parameters) ? fm.parameters : [];
    const parameterSchema: ComputationParameterDecl[] = [];
    for (const p of rawParams) {
        if (typeof p !== 'object' || p === null) {
            throw new ComputationError('computation.schema.invalid', 'Invalid parameter declaration', 2);
        }
        const rec = p as Record<string, unknown>;
        const name = assertValidFieldName(rec.name, 'parameter');
        if (rec.type !== 'string' && rec.type !== 'integer') {
            throw new ComputationError(
                'computation.schema.invalid',
                `Unsupported parameter type '${String(rec.type)}'`,
                2,
            );
        }
        parameterSchema.push({ name, type: rec.type, required: true });
    }
    if (parameterSchema.length > 1) {
        throw new ComputationError(
            'computation.schema.invalid',
            'At most 1 parameter is supported in kk-builtin-v1',
            2,
        );
    }

    const jsonText = extractComputationFence(body);
    let rawProg: Record<string, unknown>;
    try {
        const parsed = JSON.parse(jsonText) as unknown;
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
            throw new Error('not an object');
        }
        rawProg = parsed as Record<string, unknown>;
    } catch {
        throw new ComputationError(
            'computation.definition.malformed_json',
            'Malformed JSON in `# Computation` fence',
            2,
        );
    }

    const allowedKeys = new Set(['operation', 'source', 'field', 'scale', 'unit', 'where']);
    for (const k of Object.keys(rawProg)) {
        if (!allowedKeys.has(k)) {
            throw new ComputationError('computation.program.unknown_field', `Unknown program field '${k}'`, 2);
        }
    }
    if (typeof rawProg.source !== 'string' || rawProg.source === '') {
        throw new ComputationError(
            'computation.program.invalid_source',
            'Program source must be a non-empty string',
            2,
        );
    }
    if (!sources.some((s) => s.id === rawProg.source)) {
        throw new ComputationError(
            'computation.program.undeclared_source',
            `Source '${rawProg.source}' not declared in frontmatter sources`,
            2,
        );
    }

    let where: ComputationWhereClause | undefined;
    if (rawProg.where !== undefined) {
        if (typeof rawProg.where !== 'object' || rawProg.where === null || Array.isArray(rawProg.where)) {
            throw new ComputationError('computation.program.invalid_where', 'Invalid where clause', 2);
        }
        const w = rawProg.where as Record<string, unknown>;
        const wField = assertValidFieldName(w.field, 'where.field');
        const wParam = assertValidFieldName(w.parameter, 'where.parameter');
        if (!parameterSchema.some((p) => p.name === wParam)) {
            throw new ComputationError('computation.program.undeclared_param', `Undeclared parameter '${wParam}'`, 2);
        }
        where = { field: wField, parameter: wParam };
    }

    let program: ComputationProgram;
    if (rawProg.operation === 'count') {
        program = where
            ? { operation: 'count', source: rawProg.source, where }
            : { operation: 'count', source: rawProg.source };
    } else if (rawProg.operation === 'sum') {
        const field = assertValidFieldName(rawProg.field, 'sum.field');
        const scale = rawProg.scale;
        if (typeof scale !== 'number' || !Number.isInteger(scale) || scale < 0 || scale > 6) {
            throw new ComputationError('computation.program.invalid_scale', 'Sum scale must be integer 0..6', 2);
        }
        const unit = rawProg.unit;
        const hasCtrl =
            typeof unit === 'string' && [...unit].some((ch) => ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) === 0x7f);
        if (typeof unit !== 'string' || unit.trim() === '' || [...unit].length > 32 || hasCtrl) {
            throw new ComputationError('computation.program.invalid_unit', 'Invalid sum unit', 2);
        }
        program = where
            ? { operation: 'sum', source: rawProg.source, field, scale, unit, where }
            : { operation: 'sum', source: rawProg.source, field, scale, unit };
    } else {
        throw new ComputationError(
            'computation.program.unsupported_op',
            `Unsupported operation '${String(rawProg.operation)}'`,
            2,
        );
    }

    const definitionSha = sha256Hex(markdown);
    const programSha = sha256Hex(canonicalComputationJson(program));
    const schemaSha = sha256Hex(canonicalComputationJson(parameterSchema));

    return {
        pagePath,
        definitionSha,
        title: typeof fm.title === 'string' ? fm.title : pagePath,
        status: typeof fm.status === 'string' && fm.status.trim() !== '' ? fm.status.trim() : 'stable',
        ...(typeof fm.stale_after === 'string' ? { staleAfter: fm.stale_after } : {}),
        sources,
        parameterSchema,
        program,
        programSha,
        schemaSha,
    };
}
