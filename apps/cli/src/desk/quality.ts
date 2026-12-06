import { createHash } from 'node:crypto';
import type { DeskStore } from '@gobing-ai/kk-store';

/**
 * Quality and safety gates over a desk article (ADR-069 R10 / task 0496 R1).
 *
 * Three shipped skills judge the article — `kk:taste-unslop` (voice), `kk:content-judge` (quality),
 * `kk:content-safety` (platform admission) — and their verdicts are recorded on a production row so
 * the freeze can refuse an article nobody approved. The skills are reused as-is; this module owns
 * only the aggregation contract: all PASS is `pass`, anything else is `exclude` (a blocked review
 * must never freeze into a publishable bundle).
 */

/** The skill slots a desk article is judged through. */
export type DeskJudgeSkill = 'taste-unslop' | 'content-judge' | 'content-safety';

/** The verdict vocabulary the judges share. */
export type JudgeVerdict = 'PASS' | 'FAIL' | 'NEEDS_REVISION';

/** One judge's answer. */
export interface JudgeResult {
    skill: DeskJudgeSkill;
    verdict: JudgeVerdict;
    findings: string[];
}

/** The judge seam (injected in tests). */
export interface QualityRunners {
    judge(input: { skill: DeskJudgeSkill; title: string; body: string }): Promise<JudgeResult>;
}

/** Options for {@link runQualityGates}. */
export interface QualityOptions {
    itemId: string;
    runners: QualityRunners;
    /** Which judges to run; defaults to all three, in this order. */
    skills?: readonly DeskJudgeSkill[];
}

/** The aggregated outcome. */
export interface QualityOutcome {
    verdicts: JudgeResult[];
    /** `pass` only when every judge passed. */
    status: 'pass' | 'exclude';
    /** The production row the verdicts are stored on. */
    productionId: string;
}

/** The default judge order: voice, then quality, then admission. */
export const DEFAULT_JUDGES: readonly DeskJudgeSkill[] = ['taste-unslop', 'content-judge', 'content-safety'];

/** Hex SHA-256 of the reviewed text — the digest a bundle records for its safety evidence. */
export function bodyDigest(body: string): string {
    return createHash('sha256').update(body).digest('hex');
}

/**
 * Run the judges over one item and persist their verdicts.
 *
 * @param store - the desk store.
 * @param options - item, judge seam and the optional skill subset.
 * @throws when the item is unknown or has no article.
 */
export async function runQualityGates(store: DeskStore, options: QualityOptions): Promise<QualityOutcome> {
    const item = await store.getItem(options.itemId);
    if (item === null) throw new Error(`kk.desk.quality: unknown item '${options.itemId}'`);
    if (item.body.trim() === '') throw new Error('kk.desk.quality: the item has no article to judge');

    const production = await store.createProduction(options.itemId, 'quality');
    const skills = options.skills ?? DEFAULT_JUDGES;
    const verdicts: JudgeResult[] = [];
    for (const skill of skills) {
        const result = await options.runners.judge({ skill, title: item.title, body: item.body });
        verdicts.push({ skill: result.skill, verdict: result.verdict, findings: result.findings });
    }
    const status = verdicts.every((verdict) => verdict.verdict === 'PASS') ? 'pass' : 'exclude';
    await store.completeProduction(production.id, JSON.stringify({ status, digest: bodyDigest(item.body), verdicts }));
    return { verdicts, status, productionId: production.id };
}

/**
 * The safety evidence a frozen bundle carries, derived from the recorded verdicts.
 *
 * @param outcome - the gate outcome.
 * @param variantDigests - `variant key → sha256` for the files the bundle ships.
 */
export function bundleSafetyFor(
    outcome: Pick<QualityOutcome, 'status' | 'verdicts'>,
    variantDigests: Record<string, string>,
): {
    status: 'pass' | 'escalate' | 'exclude';
    digest: string;
    excludedPlatforms: string[];
    variants: Record<string, string>;
} {
    const digest = [...(outcome.verdicts.map((verdict) => `${verdict.skill}:${verdict.verdict}`) as string[])]
        .sort()
        .join(',');
    return {
        status: outcome.status === 'pass' ? 'pass' : 'exclude',
        digest: createHash('sha256').update(digest).digest('hex'),
        excludedPlatforms: outcome.status === 'pass' ? [] : ['*'],
        variants: variantDigests,
    };
}
