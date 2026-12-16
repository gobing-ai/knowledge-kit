import { afterEach, describe, expect, test } from 'bun:test';
import {
    chmodSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    realpathSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { discoverAllPlugins } from '@gobing-ai/kk-core';
import { buildItcPublishPlan, resolveItcTargets } from '../src/itc-plan';
import { itcMaterializePlan, itcReconcileReceipts, itcReportSummary, itcSendTargets } from '../src/itc-publish';
import { captureOutput } from './capture';

/**
 * 0462 R1/R2: three profiles of ONE plugin travel the real dispatch path — native plan → isolated
 * payloads → real `kk executor fan-out` (in-process `runFanout`) → the real `surfdash-pub` plugin →
 * keyed receipts → reconcile → report, with one bounded retry of a single failed profile.
 *
 * The transport is never faked: the plugin runs with a temporary `SURFDASH_ROOT` and a postsurfing
 * stub, because a generic fake skips the locale minting this task exists to prove.
 */

const REPO = resolve(import.meta.dir, '../../..');
const TARGETS = 'surfdash-pub:article-zh,surfdash-pub:article-ja,surfdash-pub:article-en';
const KEYS = ['surfdash-pub.article-zh', 'surfdash-pub.article-ja', 'surfdash-pub.article-en'] as const;

const savedEnv = {
    root: process.env.SURFDASH_ROOT,
    bin: process.env.POSTSURFING_BIN,
    push: process.env.SURFDASH_AUTO_PUSH,
    locale: process.env.SURFDASH_LOCALE,
    transport: process.env.KNOWLEDGE_KIT_PUBLISH_TRANSPORT,
};

const POSTSURFING_STUB = [
    '#!/usr/bin/env bun',
    "import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';",
    "import { join, sep } from 'node:path';",
    "const log = join(import.meta.dir, 'postsurfing-args.log');",
    'const argv = process.argv.slice(2);',
    'appendFileSync(log, JSON.stringify(argv) + "\\n");',
    'const file = argv[1];',
    "if (!file) { console.error('missing post path'); process.exit(2); }",
    'const raw = readFileSync(file, "utf-8");',
    "const closing = raw.indexOf('\\n---\\n');",
    '// The site refines before CMS sync (ADR-008); the stub stamps that marker for the locale it was handed.',
    "writeFileSync(file, closing < 0 ? raw : raw.slice(0, closing) + '\\nrefined: true' + raw.slice(closing));",
    "console.log('Published');",
    'process.exit(0);',
].join('\n');

afterEach(() => {
    for (const [key, name] of [
        [savedEnv.root, 'SURFDASH_ROOT'],
        [savedEnv.bin, 'POSTSURFING_BIN'],
        [savedEnv.push, 'SURFDASH_AUTO_PUSH'],
        [savedEnv.locale, 'SURFDASH_LOCALE'],
        [savedEnv.transport, 'KNOWLEDGE_KIT_PUBLISH_TRANSPORT'],
    ] as const) {
        if (key === undefined) delete process.env[name];
        else process.env[name] = key;
    }
});

interface Fixture {
    workDir: string;
    surfdashRoot: string;
    spawnLog: string;
}

/** A temp ITC workspace with the frozen options snapshot, a zh draft and a stub Surfdash checkout. */
function makeFixture(): Fixture {
    const base = realpathSync(mkdtempSync(join(tmpdir(), 'kk-itc-multi-profile-')));
    const workDir = join(base, 'work');
    mkdirSync(join(workDir, '2-outline'), { recursive: true });
    mkdirSync(join(workDir, '4-illustrations'), { recursive: true });
    writeFileSync(join(workDir, '3-draft-draft-article.md'), '# Multi Profile Article\n\n中文正文段落。\n');
    writeFileSync(join(workDir, '2-outline', 'outline-approved.md'), '# Outline\n\n- one\n');
    writeFileSync(
        join(workDir, 'brief.md'),
        '---\ntags: ai, testing\ndescription: A multi-profile publish fixture.\n---\n',
    );
    // The snapshot is the only source of the run id a receipt binds to, and of the target list.
    writeFileSync(
        join(workDir, 'itc-options.json'),
        JSON.stringify({
            parentRunId: 'run-0462-multi-profile',
            publishTargets: TARGETS,
            sourceLocale: 'zh',
            publishLive: false,
        }),
    );

    const surfdashRoot = join(base, 'surfdash');
    mkdirSync(join(surfdashRoot, 'content', 'posts', 'articles'), { recursive: true });
    const bin = join(surfdashRoot, 'postsurfing');
    writeFileSync(bin, POSTSURFING_STUB);
    chmodSync(bin, 0o755);

    return { workDir, surfdashRoot, spawnLog: join(surfdashRoot, 'postsurfing-args.log') };
}

function useFixture(fixture: Fixture): void {
    process.env.SURFDASH_ROOT = fixture.surfdashRoot;
    process.env.POSTSURFING_BIN = join(fixture.surfdashRoot, 'postsurfing');
    process.env.SURFDASH_AUTO_PUSH = '0';
    delete process.env.SURFDASH_LOCALE;
    // The generic fake bypasses minting; this suite proves the real plugin.
    delete process.env.KNOWLEDGE_KIT_PUBLISH_TRANSPORT;
}

function receipt(fixture: Fixture, key: string): { raw: string; data: Record<string, unknown> } {
    const raw = readFileSync(join(fixture.workDir, '4-publish', 'receipts', `${key}.json`), 'utf-8');
    return { raw, data: JSON.parse(raw) as Record<string, unknown> };
}

function spawns(fixture: Fixture): string[][] {
    if (!existsSync(fixture.spawnLog)) return [];
    return readFileSync(fixture.spawnLog, 'utf-8')
        .trim()
        .split('\n')
        .filter((line) => line !== '')
        .map((line) => JSON.parse(line) as string[]);
}

describe('multi-profile surfdash publish end to end (0462)', () => {
    test('three profiles dispatch independently, one failed locale retries alone, reconcile and report close', async () => {
        const fixture = makeFixture();
        useFixture(fixture);
        const silence = captureOutput();
        try {
            // 1. Native plan: one keyed row and one isolated payload per profile.
            expect(await itcMaterializePlan([fixture.workDir])).toBe(0);
            const plan = JSON.parse(readFileSync(join(fixture.workDir, '4-publish', 'publish-plan.json'), 'utf-8')) as {
                targets: Array<{ target: string; plugin: string; profile: string; variant: string }>;
            };
            expect(plan.targets.map((t) => t.target)).toEqual([...KEYS]);
            expect(plan.targets.map((t) => t.variant)).toEqual(['zh-article', 'ja-article', 'en-article']);
            for (const key of KEYS) {
                expect(existsSync(join(fixture.workDir, '4-publish', `content.${key}.json`))).toBe(true);
            }

            // 2. The adaptation step lands the translations before send (the DAG order).
            const publishDir = join(fixture.workDir, '4-publish');
            writeFileSync(
                join(publishDir, 'content.en-article.json'),
                JSON.stringify({
                    title: 'Multi Profile Article',
                    format: 'markdown',
                    body: 'English body paragraph.\n',
                    metadata: { locale: 'en', published: false },
                }),
            );
            writeFileSync(
                join(publishDir, 'content.ja-article.json'),
                JSON.stringify({
                    title: 'マルチプロファイル記事',
                    format: 'markdown',
                    body: '日本語の本文。\n',
                    metadata: { locale: 'ja', published: false },
                }),
            );

            // 3. A file where the ja locale tree must go makes that one profile fail before spawn.
            // The slug carries the run date, so the obstruction sits at the locale segment: it is the
            // same directory every ja post needs, and it needs no knowledge of today's date.
            const obstruction = join(fixture.surfdashRoot, 'content', 'posts', 'articles', 'ja');
            writeFileSync(obstruction, 'not a directory');

            await itcSendTargets([fixture.workDir]);
            const zhFirst = receipt(fixture, 'surfdash-pub.article-zh');
            const enFirst = receipt(fixture, 'surfdash-pub.article-en');
            const jaFirst = receipt(fixture, 'surfdash-pub.article-ja');
            expect(zhFirst.data).toMatchObject({
                target: 'surfdash-pub.article-zh',
                plugin: 'surfdash-pub',
                profile: 'article-zh',
                status: 'succeeded',
            });
            expect(enFirst.data).toMatchObject({ status: 'succeeded', profile: 'article-en' });
            // A pre-spawn refusal is effect:none, so the row is retryable rather than uncertain.
            expect(jaFirst.data).toMatchObject({ status: 'failed', effect: 'none', profile: 'article-ja' });
            // Only the two healthy locales reached the transport; ja was refused before any spawn.
            const firstPass = spawns(fixture).map((argv) => argv[1] ?? '');
            expect(firstPass).toHaveLength(2);
            expect(firstPass[0]).toContain(join('articles', 'zh'));
            expect(firstPass[1]).toContain(join('articles', 'en'));

            // 4. Remove the obstruction and retry: only the failed profile is dispatched again.
            rmSync(obstruction, { force: true });
            await itcSendTargets([fixture.workDir, '--retry']);

            const allSpawns = spawns(fixture).map((argv) => argv[1] ?? '');
            expect(allSpawns).toHaveLength(3);
            expect(allSpawns[2]).toContain(join('articles', 'ja'));
            // Succeeded siblings keep their bytes: the retry never re-dispatched them.
            expect(receipt(fixture, 'surfdash-pub.article-zh').raw).toBe(zhFirst.raw);
            expect(receipt(fixture, 'surfdash-pub.article-en').raw).toBe(enFirst.raw);
            expect(receipt(fixture, 'surfdash-pub.article-ja').data).toMatchObject({ status: 'succeeded' });

            // 5. Each locale's own text landed in its own post, refined by the stub.
            const zhPost = readFileSync(allSpawns[0] as string, 'utf-8');
            const enPost = readFileSync(allSpawns[1] as string, 'utf-8');
            const jaPost = readFileSync(allSpawns[2] as string, 'utf-8');
            expect(zhPost).toContain('中文正文段落。');
            expect(enPost).toContain('English body paragraph.');
            expect(jaPost).toContain('日本語の本文。');
            for (const post of [zhPost, enPost, jaPost]) expect(post).toContain('refined: true');

            // 6. Reconcile and report close on exactly the three keyed receipts.
            expect(await itcReconcileReceipts([fixture.workDir])).toBe(0);
            expect(await itcReportSummary([fixture.workDir])).toBe(0);
            const report = JSON.parse(readFileSync(join(fixture.workDir, '5-report', 'report.json'), 'utf-8')) as {
                outcome: string;
                receipts: Array<{ target?: string }>;
                targetContractFailure?: unknown;
            };
            expect(report.outcome).toBe('done');
            expect(report.targetContractFailure).toBeUndefined();
            // report.json lists the receipt files in directory order; the set is what the contract binds.
            expect(report.receipts.map((r) => r.target).sort()).toEqual([...KEYS].sort());
            expect(existsSync(join(publishDir, 'fanout-result.surfdash-pub.article-ja.retry.json'))).toBe(true);

            // 7. Repeatable evidence: the observed run, anchored at the repo root, never the workspace cwd.
            const evidenceDir = join(REPO, '.works', 'test-artifacts', '0462');
            mkdirSync(evidenceDir, { recursive: true });
            writeFileSync(
                join(evidenceDir, 'summary.json'),
                `${JSON.stringify(
                    {
                        schemaVersion: 1,
                        wbs: '0462',
                        plan: plan.targets.map((t) => ({ target: t.target, variant: t.variant })),
                        firstPass: {
                            zh: zhFirst.data.status,
                            en: enFirst.data.status,
                            ja: `${String(jaFirst.data.status)}/${String(jaFirst.data.effect)}`,
                        },
                        retry: { ja: receipt(fixture, 'surfdash-pub.article-ja').data.status },
                        spawns: spawns(fixture).map((argv) => argv[1]),
                        report: { outcome: report.outcome, receipts: report.receipts.length },
                    },
                    null,
                    2,
                )}\n`,
            );
        } finally {
            silence.restore();
            rmSync(fixture.workDir, { recursive: true, force: true });
            rmSync(fixture.surfdashRoot, { recursive: true, force: true });
        }
    }, 120_000);
});

describe('itc-surfdash-locales opt-in example (0462 R3)', () => {
    test('the shipped preset plans the three adaptation variants with the example ids as keys', async () => {
        const resolved = await resolveItcTargets({ explicitPreset: 'itc-surfdash-locales' });
        expect(resolved.presetName).toBe('itc-surfdash-locales');
        expect(resolved.targets).toEqual([
            { plugin: 'surfdash-pub', profile: 'article-zh' },
            { plugin: 'surfdash-pub', profile: 'article-ja' },
            { plugin: 'surfdash-pub', profile: 'article-en' },
        ]);

        const base = realpathSync(mkdtempSync(join(tmpdir(), 'kk-itc-preset-locales-')));
        try {
            const plan = await buildItcPublishPlan(
                {
                    schemaVersion: 1,
                    workDir: base,
                    sourceLocale: 'zh',
                    live: false,
                    targets: resolved.targets,
                    origin: resolved.origin,
                    presetName: resolved.presetName,
                    presetDigest: resolved.presetDigest,
                },
                discoverAllPlugins().plugins,
            );
            // The preset's declared variant names and the plan's own keys agree, so one example
            // feeds both the adaptation step (`content.<variant>.json`) and the matrix rows (`id`).
            // The source-locale variant shares `content.json` (no adaptation); the two cross-locale
            // variants are the files the adaptation step writes, named exactly as the preset declares.
            expect(plan.variants).toMatchObject({
                'zh-article': { file: 'content.json', adapt: false },
                'ja-article': { file: 'content.ja-article.json', adapt: true },
                'en-article': { file: 'content.en-article.json', adapt: true },
            });
            expect(plan.targets?.map((t) => t.target)).toEqual([
                'surfdash-pub.article-zh',
                'surfdash-pub.article-ja',
                'surfdash-pub.article-en',
            ]);
            expect(plan.targets?.map((t) => t.metadata.locale)).toEqual(['zh', 'ja', 'en']);
            // The default article preset carries the base row plus the three adaptation variants
            // (e027f436, 5d9765d4); the three-locale example stays opt-in as `itc-surfdash-locales`.
            const itcMain = await resolveItcTargets({ explicitPreset: 'itc-main' });
            expect(itcMain.targets.filter((t) => t.plugin === 'surfdash-pub')).toEqual([
                { plugin: 'surfdash-pub', profile: 'article' },
                { plugin: 'surfdash-pub', profile: 'article-zh' },
                { plugin: 'surfdash-pub', profile: 'article-ja' },
                { plugin: 'surfdash-pub', profile: 'article-en' },
            ]);
        } finally {
            rmSync(base, { recursive: true, force: true });
        }
    });
});
