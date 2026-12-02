import { describe, expect, test } from 'bun:test';
import {
    canonicalComputationJson,
    formatScaledDecimal,
    parseCanonicalInteger,
    parseScaledDecimal,
    readComputationDefinition,
} from '../src/computation-contract';

describe('computation-contract (task 0486)', () => {
    test('canonicalComputationJson and exact decimal helpers', () => {
        expect(canonicalComputationJson({ b: 2, a: [3, 1], c: undefined })).toBe('{"a":[3,1],"b":2}');
        expect(parseCanonicalInteger('-42')).toBe(-42n);
        expect(formatScaledDecimal(parseScaledDecimal('0.10', 2) + parseScaledDecimal('0.20', 2), 2)).toBe('0.30');
        expect(() => readComputationDefinition('# Missing\n', 'x.md')).toThrow();
    });
});
