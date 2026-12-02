import { describe, expect, test } from 'bun:test';
import { evaluateComputationProgram, parseSourceInputUri, validateComputationParameters } from '../src/computation';

describe('computation evaluator (task 0486)', () => {
    test('parses input URI, validates parameters, and sums exact decimals', () => {
        expect(parseSourceInputUri('kk://wiki/inputs/in_0123456789abcdef')).toEqual({
            inputId: 'in_0123456789abcdef',
        });
        const params = validateComputationParameters(
            [{ name: 'cat', type: 'string', required: true }],
            '{"cat":"ops"}',
        );
        const res = evaluateComputationProgram(
            {
                operation: 'sum',
                source: 'ledger',
                field: 'amount',
                scale: 2,
                unit: 'USD',
                where: { field: 'cat', parameter: 'cat' },
            },
            [
                { cat: 'ops', amount: '0.10' },
                { cat: 'ops', amount: '0.20' },
            ],
            params.parameters,
        );
        expect(res).toEqual({ value: '0.30', scale: 2, unit: 'USD' });
    });
});
