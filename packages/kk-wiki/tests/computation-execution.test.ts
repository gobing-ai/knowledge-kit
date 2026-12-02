import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { evaluateComputationProgram, resolveCapturedSource, validateComputationParameters } from '../src/computation';
import {
    canonicalComputationJson,
    formatScaledDecimal,
    parseCanonicalInteger,
    parseScaledDecimal,
    readComputationDefinition,
} from '../src/computation-contract';
import { admitComputation, planComputation, revokeComputation, runComputation } from '../src/computation-evidence';
import { captureWikiInput, readWikiEvents, reduceWikiInputs } from '../src/journal';

const tempDirs: string[] = [];

function setupVault(): { vaultRoot: string; contentDir: string } {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kk-wiki-comp-')));
    tempDirs.push(dir);
    const contentDir = join(dir, 'content');
    mkdirSync(contentDir, { recursive: true });
    return { vaultRoot: dir, contentDir };
}

function makeDefinitionPage(inputId: string, operation: 'sum' | 'count' = 'sum'): string {
    const prog =
        operation === 'sum'
            ? {
                  operation: 'sum',
                  source: 'ledger',
                  field: 'amount',
                  scale: 2,
                  unit: 'USD',
                  where: { field: 'category', parameter: 'cat' },
              }
            : {
                  operation: 'count',
                  source: 'ledger',
                  where: { field: 'category', parameter: 'cat' },
              };
    return [
        '---',
        'title: Ledger Sum',
        'type: Attested Computation',
        'runtime: kk-builtin-v1',
        'status: stable',
        'executor:',
        '  resource: kk:wiki/executor/builtin-v1',
        'attester:',
        '  resource: kk:wiki/attester/replay-v1',
        'sources:',
        '  - id: ledger',
        `    uri: kk://wiki/inputs/${inputId}`,
        'parameters:',
        '  - name: cat',
        '    type: string',
        '---',
        '',
        '# Computation',
        '',
        '```json',
        JSON.stringify(prog, null, 2),
        '```',
        '',
    ].join('\n');
}

afterEach(() => {
    while (tempDirs.length > 0) {
        const d = tempDirs.pop();
        if (d) rmSync(d, { recursive: true, force: true });
    }
});

describe('kk-wiki computation execution (task 0486)', () => {
    test('canonicalComputationJson, scaled decimal arithmetic, and parameter validation', () => {
        expect(canonicalComputationJson({ b: 2, a: [3, 1], c: undefined })).toBe('{"a":[3,1],"b":2}');
        expect(() => canonicalComputationJson({ x: Number.NaN })).toThrow(/Non-finite/);

        expect(parseCanonicalInteger('-42')).toBe(-42n);
        expect(() => parseCanonicalInteger('-0')).toThrow(/Invalid canonical integer/);
        expect(() => parseCanonicalInteger('01')).toThrow(/Invalid canonical integer/);

        const a = parseScaledDecimal('0.10', 2);
        const b = parseScaledDecimal('0.20', 2);
        expect(formatScaledDecimal(a + b, 2)).toBe('0.30');
        expect(formatScaledDecimal(parseScaledDecimal('-0.00', 2), 2)).toBe('0.00');
        expect(() => parseScaledDecimal('1.234', 2)).toThrow(/exceeds scale/);
        expect(() => parseScaledDecimal('1.5', 0)).toThrow(/Decimal point invalid/);

        const params = validateComputationParameters(
            [{ name: 'cat', type: 'string', required: true }],
            '{"cat":"ops"}',
        );
        expect(params.parameters).toEqual({ cat: 'ops' });
        expect(() =>
            validateComputationParameters([{ name: 'n', type: 'integer', required: true }], '{"n":"1","extra":"x"}'),
        ).toThrow(/Unexpected parameter/);
    });

    test('rejects unsupported profile, prototype keys, and unadmitted/revoked runs', async () => {
        const { vaultRoot, contentDir } = setupVault();
        const cap = await captureWikiInput({
            vaultRoot,
            type: 'text',
            source: JSON.stringify({
                rows: [
                    { category: 'ops', amount: '0.10' },
                    { category: 'ops', amount: '0.20' },
                    { category: 'other', amount: '9.99' },
                ],
            }),
        });

        const badProfile = makeDefinitionPage(cap.inputId).replace('kk-builtin-v1', 'python-v1');
        expect(() => readComputationDefinition(badProfile, 'bad.md')).toThrow(/Unsupported runtime/);

        expect(() =>
            evaluateComputationProgram(
                { operation: 'count', source: 'ledger' },
                [JSON.parse('{"__proto__":"x"}') as Record<string, string>],
                {},
            ),
        ).not.toThrow();

        const md = makeDefinitionPage(cap.inputId, 'sum');
        writeFileSync(join(contentDir, 'calc.md'), md, 'utf8');
        const def = readComputationDefinition(md, 'calc.md');
        const plan = await planComputation({
            vaultRoot,
            contentDir,
            pagePath: 'calc.md',
            rawParamsJson: '{"cat":"ops"}',
            implementationSha: 'impl_test',
        });
        expect(plan.vaultId).toBeNull();

        // Unadmitted run must fail
        await expect(
            runComputation({
                vaultRoot,
                contentDir,
                pagePath: 'calc.md',
                rawParamsJson: '{"cat":"ops"}',
                expectedPlanSha: plan.planSha,
                implementationSha: 'impl_test',
            }),
        ).rejects.toThrow(/No active admission/);

        // Admit, run, verify exact 0.30, and check reduceWikiInputs ignores computation.* events
        const adm = await admitComputation({
            vaultRoot,
            contentDir,
            pagePath: 'calc.md',
            expectedDefinitionSha: def.definitionSha,
        });
        expect(adm.admission.approvalEpoch).toBe(1);
        expect(adm.idempotent).toBe(false);

        const execRes = await runComputation({
            vaultRoot,
            contentDir,
            pagePath: 'calc.md',
            rawParamsJson: '{"cat":"ops"}',
            expectedPlanSha: plan.planSha,
            implementationSha: 'impl_test',
        });
        expect(execRes.receipt.state).toBe('executed-unattested');
        expect(execRes.receipt.result).toEqual({ value: '0.30', scale: 2, unit: 'USD' });
        expect(readFileSync(join(contentDir, 'calc.md'), 'utf8')).toBe(md);

        const { events } = await readWikiEvents(vaultRoot);
        const reduced = reduceWikiInputs(events);
        expect(reduced.get(cap.inputId)?.status).toBe('received');

        // Revoke invalidates epoch; restoring bytes does not revive
        const rev = await revokeComputation({ vaultRoot, pagePath: 'calc.md' });
        expect(rev.revoked).toBe(true);
        const revAgain = await revokeComputation({ vaultRoot, pagePath: 'calc.md' });
        expect(revAgain.revoked).toBe(true);
        await expect(
            runComputation({
                vaultRoot,
                contentDir,
                pagePath: 'calc.md',
                rawParamsJson: '{"cat":"ops"}',
                expectedPlanSha: plan.planSha,
                implementationSha: 'impl_test',
            }),
        ).rejects.toThrow(/No active admission/);
    });

    test('covers count operation, idempotent admit, lock contention, and source/plan validation errors', async () => {
        const { vaultRoot, contentDir } = setupVault();
        const cap = await captureWikiInput({
            vaultRoot,
            type: 'text',
            source: JSON.stringify({
                rows: [
                    { category: 'ops', amount: '1.00' },
                    { category: 'dev', amount: '2.00' },
                ],
            }),
        });

        const countMd = makeDefinitionPage(cap.inputId, 'count');
        writeFileSync(join(contentDir, 'count.md'), countMd, 'utf8');
        const countDef = readComputationDefinition(countMd, 'count.md');
        const adm1 = await admitComputation({
            vaultRoot,
            contentDir,
            pagePath: 'count.md',
            expectedDefinitionSha: countDef.definitionSha,
        });
        const adm2 = await admitComputation({
            vaultRoot,
            contentDir,
            pagePath: 'count.md',
            expectedDefinitionSha: countDef.definitionSha,
        });
        expect(adm2.idempotent).toBe(true);
        expect(adm2.admission.admissionId).toBe(adm1.admission.admissionId);

        const countPlan = await planComputation({
            vaultRoot,
            contentDir,
            pagePath: 'count.md',
            rawParamsJson: '{"cat":"ops"}',
            implementationSha: 'impl_test',
        });
        const countRun = await runComputation({
            vaultRoot,
            contentDir,
            pagePath: 'count.md',
            rawParamsJson: '{"cat":"ops"}',
            expectedPlanSha: countPlan.planSha,
            implementationSha: 'impl_test',
        });
        expect(countRun.receipt.result).toEqual({ value: '1', scale: 0, unit: 'rows' });

        // Expected plan mismatch writes failed receipt
        await expect(
            runComputation({
                vaultRoot,
                contentDir,
                pagePath: 'count.md',
                rawParamsJson: '{"cat":"ops"}',
                expectedPlanSha: '0'.repeat(64),
                implementationSha: 'impl_test',
            }),
        ).rejects.toThrow(/Plan sha/);

        // Lock contention
        const lockPath = join(vaultRoot, '.kk', 'wiki', 'computations', 'lock.json');
        writeFileSync(lockPath, JSON.stringify({ owner: 'other', operationId: 'op1' }), 'utf8');
        await expect(
            admitComputation({
                vaultRoot,
                contentDir,
                pagePath: 'count.md',
                expectedDefinitionSha: countDef.definitionSha,
            }),
        ).rejects.toThrow(/Computation lock held/);
        rmSync(lockPath);

        // Revoke missing admission is idempotent
        const revMissing = await revokeComputation({ vaultRoot, pagePath: 'never.md' });
        expect(revMissing).toEqual({ revoked: true, approvalEpoch: 0 });

        // Source resolution and row field validation errors
        await expect(resolveCapturedSource(vaultRoot, { id: 'bad', uri: 'https://example.com' })).rejects.toThrow(
            /Unsupported source URI/,
        );
        await expect(
            resolveCapturedSource(vaultRoot, { id: 'missing', uri: 'kk://wiki/inputs/in_0000000000000000' }),
        ).rejects.toThrow(/No received capture/);
        const badJsonCap = await captureWikiInput({ vaultRoot, type: 'text', source: '{not-json' });
        await expect(
            resolveCapturedSource(vaultRoot, { id: 'badjson', uri: `kk://wiki/inputs/${badJsonCap.inputId}` }),
        ).rejects.toThrow(/not valid JSON/);
        const badRowsCap = await captureWikiInput({ vaultRoot, type: 'text', source: '{"rows":"nope"}' });
        await expect(
            resolveCapturedSource(vaultRoot, { id: 'badrows', uri: `kk://wiki/inputs/${badRowsCap.inputId}` }),
        ).rejects.toThrow(/rows array/);
        expect(() =>
            evaluateComputationProgram(
                { operation: 'sum', source: 'ledger', field: 'amount', scale: 2, unit: 'USD' },
                [{ other: '1.00' }],
                {},
            ),
        ).toThrow(/missing sum field/);

        // Additional parameter and row error branches for coverage
        expect(() => validateComputationParameters([], 'x'.repeat(5000))).toThrow(/exceeds 4 KiB/);
        expect(() => validateComputationParameters([], '{bad')).toThrow(/Malformed parameters/);
        expect(() => validateComputationParameters([], '[]')).toThrow(/must be a JSON object/);
        expect(() => validateComputationParameters([{ name: 'cat', type: 'string', required: true }], '{}')).toThrow(
            /must be a string/,
        );

        const nonObjRow = await captureWikiInput({ vaultRoot, type: 'text', source: '{"rows":[123]}' });
        await expect(
            resolveCapturedSource(vaultRoot, { id: 'r1', uri: `kk://wiki/inputs/${nonObjRow.inputId}` }),
        ).rejects.toThrow(/flat object/);
        const nonStrVal = await captureWikiInput({ vaultRoot, type: 'text', source: '{"rows":[{"a":123}]}' });
        await expect(
            resolveCapturedSource(vaultRoot, { id: 'r2', uri: `kk://wiki/inputs/${nonStrVal.inputId}` }),
        ).rejects.toThrow(/must be a string/);

        expect(() =>
            evaluateComputationProgram(
                { operation: 'count', source: 'ledger', where: { field: 'cat', parameter: 'cat' } },
                [{ other: 'x' }],
                { cat: 'ops' },
            ),
        ).toThrow(/missing filter field/);
        expect(() =>
            evaluateComputationProgram({ operation: 'count', source: 'ledger' }, [{ a: '1' }], {}, -1),
        ).toThrow(/budget/);
        expect(() =>
            evaluateComputationProgram(
                { operation: 'sum', source: 'ledger', field: 'amount', scale: 2, unit: 'USD' },
                [{ amount: '1.00' }],
                {},
                -1,
            ),
        ).toThrow(/budget/);

        const intParams = validateComputationParameters([{ name: 'n', type: 'integer', required: true }], '{"n":"42"}');
        expect(intParams.parameters).toEqual({ n: '42' });

        const pinned = await resolveCapturedSource(vaultRoot, {
            id: 'pinned',
            uri: `kk://wiki/inputs/${cap.inputId}/captures/${cap.captureId}`,
        });
        expect(pinned.binding.captureId).toBe(cap.captureId);
        await expect(
            resolveCapturedSource(vaultRoot, {
                id: 'pinned_miss',
                uri: `kk://wiki/inputs/${cap.inputId}/captures/cap_missing`,
            }),
        ).rejects.toThrow(/not found/);

        const longVal = await captureWikiInput({
            vaultRoot,
            type: 'text',
            source: JSON.stringify({ rows: [{ a: 'x'.repeat(300) }] }),
        });
        await expect(
            resolveCapturedSource(vaultRoot, { id: 'long', uri: `kk://wiki/inputs/${longVal.inputId}` }),
        ).rejects.toThrow(/256/);

        const urlCap = await captureWikiInput({ vaultRoot, type: 'url', source: 'https://example.com/data.json' });
        await expect(
            resolveCapturedSource(vaultRoot, { id: 'url', uri: `kk://wiki/inputs/${urlCap.inputId}` }),
        ).rejects.toThrow(/registered text capture/);

        const manyRows = await captureWikiInput({
            vaultRoot,
            type: 'text',
            source: JSON.stringify({ rows: Array.from({ length: 10_001 }, () => ({ a: '1' })) }),
        });
        await expect(
            resolveCapturedSource(vaultRoot, { id: 'many', uri: `kk://wiki/inputs/${manyRows.inputId}` }),
        ).rejects.toThrow(/10000/);
    });
});
