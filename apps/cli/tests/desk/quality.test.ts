import { afterAll, describe, expect, it } from 'bun:test';
import { bodyDigest, bundleSafetyFor, DEFAULT_JUDGES, runQualityGates } from '../../src/desk/quality';
import { cleanupEnv, openEnv } from './helpers';

afterAll(cleanupEnv);

function judgeOf(verdicts: Record<string, 'PASS' | 'FAIL' | 'NEEDS_REVISION'>) {
    return {
        judge: async ({ skill }: { skill: string }) => ({
            skill: skill as 'taste-unslop',
            verdict: verdicts[skill] ?? 'PASS',
            findings: verdicts[skill] === 'PASS' ? [] : [`${skill} found something`],
        }),
    };
}

describe('bodyDigest / bundleSafetyFor', () => {
    it('digests the body and maps an all-PASS outcome to a pass block', () => {
        expect(bodyDigest('abc')).toHaveLength(64);
        const safety = bundleSafetyFor({ status: 'pass', verdicts: [] }, { article: 'sha-article' });
        expect(safety.status).toBe('pass');
        expect(safety.excludedPlatforms).toEqual([]);
        expect(safety.variants).toEqual({ article: 'sha-article' });
        expect(safety.digest).toHaveLength(64);
    });

    it('maps a non-pass outcome to an exclude block naming every platform', () => {
        const safety = bundleSafetyFor({ status: 'exclude', verdicts: [] }, {});
        expect(safety.status).toBe('exclude');
        expect(safety.excludedPlatforms).toEqual(['*']);
    });
});

describe('runQualityGates', () => {
    it('runs all three judges by default and records a pass', async () => {
        const env = await openEnv();
        const item = await env.store.createItem({ title: 't', body: '# t\n\nbody\n' });
        const seen: string[] = [];
        const outcome = await runQualityGates(env.store, {
            itemId: item.id,
            runners: {
                judge: async ({ skill, body }) => {
                    seen.push(skill);
                    expect(body).toContain('body');
                    return { skill, verdict: 'PASS', findings: [] };
                },
            },
        });
        expect(seen).toEqual([...DEFAULT_JUDGES]);
        expect(outcome.status).toBe('pass');
        const production = (await env.store.listProductions(item.id)).find((row) => row.kind === 'quality');
        expect(JSON.parse(production?.outputJson ?? '{}')).toMatchObject({ status: 'pass' });
    });

    it('excludes when any judge fails, and honours a skill subset', async () => {
        const env = await openEnv();
        const item = await env.store.createItem({ title: 't', body: 'body' });
        const outcome = await runQualityGates(env.store, {
            itemId: item.id,
            runners: judgeOf({ 'content-safety': 'NEEDS_REVISION' }),
            skills: ['content-safety'],
        });
        expect(outcome.status).toBe('exclude');
        expect(outcome.verdicts).toHaveLength(1);
        expect(outcome.verdicts[0]?.findings[0]).toContain('content-safety');
    });

    it('refuses an unknown item and an item with no article', async () => {
        const env = await openEnv();
        await expect(runQualityGates(env.store, { itemId: 'absent', runners: judgeOf({}) })).rejects.toThrow(
            /unknown item/,
        );
        const empty = await env.store.createItem({ title: 'empty' });
        await expect(runQualityGates(env.store, { itemId: empty.id, runners: judgeOf({}) })).rejects.toThrow(
            /no article/,
        );
    });
});
