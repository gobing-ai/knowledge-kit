import { describe, expect, it } from 'bun:test';
import { decodeBotPlan } from '../src/bot-plan';

describe('decodeBotPlan', () => {
    it('returns the object for a JSON object plan', () => {
        expect(decodeBotPlan('{"steps":[]}')).toEqual({ ok: true, plan: { steps: [] } });
    });

    it('names invalid JSON', () => {
        expect(decodeBotPlan('not-json')).toEqual({ ok: false, reason: 'invalid-json' });
    });

    it('rejects arrays, null and scalars as not-object', () => {
        for (const raw of ['[]', 'null', '42', '"s"']) {
            expect(decodeBotPlan(raw)).toEqual({ ok: false, reason: 'not-object' });
        }
    });

    it('passes a snapshot/ref plan through unchanged: shape validation belongs to the runner (0468 R4.1)', () => {
        // The decoder only answers "is this JSON object"; widening the step vocabulary must not
        // add a second, drifting validator here.
        const plan = {
            steps: [
                { id: 'snap', type: 'extract', format: 'snapshot' },
                { id: 'click', type: 'click', ref: '@2' },
                { id: 'wait', type: 'wait', ref: 3 },
            ],
        };
        expect(decodeBotPlan(JSON.stringify(plan))).toEqual({ ok: true, plan });
    });
});
