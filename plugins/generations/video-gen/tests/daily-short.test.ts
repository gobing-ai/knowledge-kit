import { describe, expect, it } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DocListSchema } from '@gobing-ai/kk-core';
import {
    buildShortVoiceDoc,
    countSpokenChars,
    main,
    parseShortPlan,
    planShort,
    resolveShortPlan,
    type ShortPlan,
    synthShort,
    targetCharsFor,
    validateShortVoice,
} from '../src/daily-short-cli';
import { nodeFileSystem } from '../src/fs';
import { cutsSidecarPath, parseCutsSidecar } from '../src/musetalk-segments';
import type { RunProcess } from '../src/process';

/**
 * AC2/AC3 (0549 R2/R3) — the daily short planner (headline extraction, source IDs, format budgets,
 * source review) and the executor boundary (fresh readable in-window WAV + passing QC → brief).
 */

const DATE = '20261215';

interface DayFixture {
    dayDir: string;
    outDir: string;
}

function writeJson(path: string, payload: unknown): void {
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, JSON.stringify(payload));
}

function makeDay(options: {
    docs: Record<string, unknown>[];
    items: Record<string, unknown>[];
    identity?: Record<string, unknown>;
    docsInMetadata?: boolean;
}): DayFixture {
    const root = mkdtempSync(join(tmpdir(), 'kk-daily-short-'));
    const dayDir = join(root, 'day');
    const outDir = join(root, 'out');
    mkdirSync(dayDir, { recursive: true });
    writeJson(
        join(dayDir, '21-plan', `${DATE}_03_plan_plan.json`),
        options.docsInMetadata === true ? { metadata: { docs: options.docs } } : options.docs,
    );
    writeJson(join(dayDir, '24-script', `${DATE}_08_script-write_plan.json`), {
        version: 1,
        items: options.items,
    });
    if (options.identity !== undefined) {
        writeJson(join(dayDir, '21-plan', `${DATE}_05_script_identity.json`), options.identity);
    }
    return { dayDir, outDir };
}

const DOC_A = { id: 'a', title: '甲标题', body: '甲正文内容', sourceUri: 'https://example.test/a' };
const DOC_B = { id: 'b', title: '乙标题', body: '乙正文内容', sourceUri: 'https://example.test/b' };
const DOC_C = { id: 'c', title: '丙标题', body: '丙正文内容', sourceUri: 'https://example.test/c' };
const ITEM_A = { id: 'a', lead: '甲的导语。', insight: '甲的洞察。' };
const ITEM_B = { id: 'b', lead: '乙的导语。' };
const ITEM_C = { id: 'c', lead: '丙的导语。' };

function defaultDay(options: Partial<Parameters<typeof makeDay>[0]> = {}): DayFixture {
    return makeDay({
        docs: [DOC_A, DOC_B, DOC_C],
        items: [ITEM_A, ITEM_B, ITEM_C],
        ...options,
    });
}

/** A YAML voice script carrying `texts`/`gaps` and a source_review copied from the plan. */
function scriptYaml(
    plan: Pick<ShortPlan, 'lead' | 'ids'>,
    texts: string[],
    gaps: number[],
    overrides: Record<string, unknown> = {},
): string {
    return Bun.YAML.stringify({
        title: '短视频脚本',
        language: 'zh',
        default_profile: 'robin-news',
        source_review: { lead: plan.lead, ids: plan.ids },
        segments: texts.map((text, index) => ({ text, gap_ms: gaps[index] ?? 300 })),
        ...overrides,
    });
}

function spoken(count: number): string {
    return '新'.repeat(count);
}

describe('daily short planner (0549 AC2)', () => {
    it('joins trimmed unique IDs in curated order, preferring the admitted supporting IDs', async () => {
        const day = makeDay({
            // Reordered plan docs: the curated items order must win, not the plan-doc order.
            docs: [DOC_B, DOC_C, DOC_A],
            items: [{ ...ITEM_B, id: ' b ' }, { ...ITEM_A, id: 'a ' }, ITEM_C],
            identity: {
                version: 1,
                date: DATE,
                issue: '261215',
                headline: '今日要点',
                title: `第261215期 · 今日要点`,
                coverHeadline: '今日要点',
                supportingSourceIds: ['a', 'c'],
                status: 'frozen',
            },
        });
        const plan = await resolveShortPlan({ dayDir: day.dayDir, date: DATE, mode: 'editorial' });
        expect(plan.ids).toEqual(['a', 'c']);
        expect(plan.lead).toBe('今日要点');
        expect(plan.sourceUri).toBe('https://example.test/a');
        expect(plan.facts.map((fact) => fact.id)).toEqual(['a', 'c']);
        expect(plan.facts[0]).toEqual({
            id: 'a',
            title: '甲标题',
            body: '甲正文内容',
            lead: '甲的导语。',
            insight: '甲的洞察。',
            sourceUri: 'https://example.test/a',
        });
        expect(plan.bounds).toEqual({ minSec: 35, maxSec: 45, minChars: 190, maxChars: 240 });
        expect(plan.speechRateCharsPerSec).toBe(5.6);
        expect(plan.targetChars).toBe(224);

        // Without an identity the curated order still selects every item, and the first lead is the hook.
        const plain = defaultDay({ docsInMetadata: true, docs: [DOC_C, DOC_B, DOC_A] });
        const plainPlan = await resolveShortPlan({ dayDir: plain.dayDir, date: DATE, mode: 'editorial' });
        expect(plainPlan.ids).toEqual(['a', 'b', 'c']);
        expect(plainPlan.lead).toBe('甲的导语。');
        expect(plainPlan.sourceUri).toBe('https://example.test/a');
    });

    it('refuses a withheld identity, missing support, duplicate IDs and absent title/body/lead', async () => {
        const withheld = defaultDay({
            identity: {
                version: 1,
                date: DATE,
                issue: '261215',
                headline: null,
                title: null,
                coverHeadline: null,
                supportingSourceIds: ['a'],
                status: 'support-removed',
            },
        });
        await expect(resolveShortPlan({ dayDir: withheld.dayDir, date: DATE, mode: 'editorial' })).rejects.toThrow(
            /withheld/,
        );

        // Missing-ID variant: the curated item names an ID with no plan doc.
        const missingDoc = makeDay({
            docs: [DOC_A, DOC_B],
            items: [ITEM_A, { id: 'z', lead: '无来源的导语。' }],
        });
        await expect(resolveShortPlan({ dayDir: missingDoc.dayDir, date: DATE, mode: 'editorial' })).rejects.toThrow(
            /missing support/,
        );

        // Identity support naming an ID that is not admitted refuses instead of silently shrinking.
        const missingSupport = defaultDay({
            identity: {
                version: 1,
                date: DATE,
                issue: '261215',
                headline: '今日要点',
                title: '第261215期 · 今日要点',
                coverHeadline: '今日要点',
                supportingSourceIds: ['a', 'gone'],
                status: 'frozen',
            },
        });
        await expect(
            resolveShortPlan({ dayDir: missingSupport.dayDir, date: DATE, mode: 'editorial' }),
        ).rejects.toThrow(/missing support.*gone/);

        const duplicateDoc = makeDay({ docs: [DOC_A, DOC_A], items: [ITEM_A] });
        await expect(resolveShortPlan({ dayDir: duplicateDoc.dayDir, date: DATE, mode: 'editorial' })).rejects.toThrow(
            /duplicate plan doc ID/,
        );
        const duplicateItem = makeDay({ docs: [DOC_A], items: [ITEM_A, ITEM_A] });
        await expect(resolveShortPlan({ dayDir: duplicateItem.dayDir, date: DATE, mode: 'editorial' })).rejects.toThrow(
            /duplicate curated item ID/,
        );

        const absentBody = makeDay({ docs: [{ ...DOC_A, body: ' ' }], items: [ITEM_A] });
        await expect(resolveShortPlan({ dayDir: absentBody.dayDir, date: DATE, mode: 'editorial' })).rejects.toThrow(
            /missing its title, body or lead/,
        );
        const absentLead = makeDay({ docs: [DOC_A], items: [{ id: 'a', lead: '  ' }] });
        await expect(resolveShortPlan({ dayDir: absentLead.dayDir, date: DATE, mode: 'editorial' })).rejects.toThrow(
            /missing its title, body or lead/,
        );

        await expect(resolveShortPlan({ dayDir: defaultDay().dayDir, date: DATE, mode: 'nope' })).rejects.toThrow(
            /unknown mode/,
        );
        await expect(
            resolveShortPlan({ dayDir: defaultDay().dayDir, date: '2026-12-15', mode: 'editorial' }),
        ).rejects.toThrow(/YYYYMMDD/);
    });

    it('survives the YAML round-trip and rejects an unmatched source review', async () => {
        const day = defaultDay();
        const { plan, planPath } = await planShort({
            dayDir: day.dayDir,
            date: DATE,
            mode: 'avatar-single',
            outDir: day.outDir,
        });
        expect(existsSync(planPath)).toBe(true);
        const written = JSON.parse(readFileSync(planPath, 'utf-8')) as ShortPlan;
        expect(written.ids).toEqual(['a', 'b', 'c']);
        expect(written.lead).toBe('甲的导语。');
        // The plan itself round-trips through short-plan.json.
        expect(parseShortPlan(written).ids).toEqual(['a', 'b', 'c']);

        const text = spoken(85);
        const yaml = scriptYaml(plan, [text], [300]);
        // Round-trip through serialise → parse before validation, as the CLI reads it back from disk.
        const roundTripped = Bun.YAML.stringify(Bun.YAML.parse(yaml));
        const check = validateShortVoice(plan, roundTripped);
        expect(check.chars).toBe(85);
        expect(check.segments).toBe(1);

        const wrongLead = scriptYaml({ ...plan, lead: '别的导语' }, [text], [300]);
        expect(() => validateShortVoice(plan, wrongLead)).toThrow(/source review lead/);
        const wrongIds = scriptYaml({ ...plan, ids: ['b', 'a', 'c'] }, [text], [300]);
        expect(() => validateShortVoice(plan, wrongIds)).toThrow(/source review IDs/);
        const noReview = scriptYaml(plan, [text], [300], { source_review: undefined });
        expect(() => validateShortVoice(plan, noReview)).toThrow(/source_review/);
        expect(() => validateShortVoice(plan, 'not: [valid')).toThrow(/not readable YAML/);
        expect(() => validateShortVoice(plan, '- a\n- b')).toThrow(/YAML mapping/);
    });

    it('includes both character-count endpoints and refuses copy just outside the range', async () => {
        const day = defaultDay();
        const editorial = await resolveShortPlan({ dayDir: day.dayDir, date: DATE, mode: 'editorial' });
        const single = await resolveShortPlan({ dayDir: day.dayDir, date: DATE, mode: 'avatar-single' });

        expect(validateShortVoice(editorial, scriptYaml(editorial, [spoken(190)], [300])).chars).toBe(190);
        expect(validateShortVoice(editorial, scriptYaml(editorial, [spoken(240)], [300])).chars).toBe(240);
        expect(() => validateShortVoice(editorial, scriptYaml(editorial, [spoken(189)], [300]))).toThrow(
            /needs 190–240 characters/,
        );
        expect(() => validateShortVoice(editorial, scriptYaml(editorial, [spoken(241)], [300]))).toThrow(
            /needs 190–240 characters/,
        );

        expect(validateShortVoice(single, scriptYaml(single, [spoken(85)], [300])).chars).toBe(85);
        expect(validateShortVoice(single, scriptYaml(single, [spoken(100)], [300])).chars).toBe(100);
        expect(() => validateShortVoice(single, scriptYaml(single, [spoken(84)], [300]))).toThrow(
            /needs 85–100 characters/,
        );
        expect(() => validateShortVoice(single, scriptYaml(single, [spoken(101)], [300]))).toThrow(
            /needs 85–100 characters/,
        );

        // Whitespace and punctuation never count; code points are counted, not UTF-16 units.
        expect(countSpokenChars('你好，世界！ OpenAI ')).toBe(10);
        expect(countSpokenChars('𠀀。')).toBe(1);

        // Script-shape refusals: profile, language, explicit gap, empty text.
        expect(() => validateShortVoice(single, scriptYaml(single, [spoken(90)], [300], { language: 'en' }))).toThrow(
            /language must be "zh"/,
        );
        expect(() =>
            validateShortVoice(single, scriptYaml(single, [spoken(90)], [300], { default_profile: 'other' })),
        ).toThrow(/default_profile must be "robin-news"/);
        const noGap = Bun.YAML.stringify({
            language: 'zh',
            default_profile: 'robin-news',
            source_review: { lead: single.lead, ids: single.ids },
            segments: [{ text: spoken(90) }],
        });
        expect(() => validateShortVoice(single, noGap)).toThrow(/explicit non-negative gap_ms/);
        const negativeGap = scriptYaml(single, [spoken(90)], [-1]);
        expect(() => validateShortVoice(single, negativeGap)).toThrow(/explicit non-negative gap_ms/);
        const emptyText = scriptYaml(single, [spoken(90), ' '], [300, 300]);
        expect(() => validateShortVoice(single, emptyText)).toThrow(/non-empty text/);
        expect(() => validateShortVoice(single, scriptYaml(single, [], []))).toThrow(/at least one sentence segment/);
    });

    it('aims the budget at round((midpoint − gaps) × 5.6) clamped to the inclusive range', async () => {
        expect(targetCharsFor('editorial')).toBe(224);
        expect(targetCharsFor('hybrid-pip')).toBe(224);
        expect(targetCharsFor('avatar-stitched')).toBe(224);
        expect(targetCharsFor('avatar-single')).toBe(92);
        expect(targetCharsFor('editorial', 4.8)).toBe(197);
        // Below the floor the aim clamps up; an over-long gap never drops it below the window.
        expect(targetCharsFor('editorial', 10)).toBe(190);
        expect(targetCharsFor('avatar-single', 5)).toBe(85);

        const day = defaultDay();
        const plan = await resolveShortPlan({ dayDir: day.dayDir, date: DATE, mode: 'editorial' });
        const check = validateShortVoice(plan, scriptYaml(plan, [spoken(100), spoken(100)], [2400, 2400]));
        expect(check.totalGapSec).toBe(4.8);
        expect(check.targetChars).toBe(197);

        const doc = buildShortVoiceDoc(plan, scriptYaml(plan, [spoken(200)], [300]));
        expect(DocListSchema.parse([doc])[0]?.body).toContain('default_profile: robin-news');
    });
});

interface SynthHarness {
    calls: string[][];
    runProcess: RunProcess;
}

/** Fake `kk` executor + ffprobe: writes a WAV and `voice.json` with the chosen QC/audio metadata. */
function synthHarness(
    options: {
        durationSec?: number;
        qcPassed?: boolean;
        audioPath?: 'real' | 'missing' | 'omit';
        segments?: { duration: number }[];
        executorCode?: number;
        writeVoice?: boolean;
    } = {},
): SynthHarness {
    const calls: string[][] = [];
    const runProcess: RunProcess = async (argv) => {
        calls.push(argv);
        if (argv[0] === 'ffprobe') {
            return { code: 0, stdout: `${options.durationSec ?? 38.5}\n`, stderr: '' };
        }
        if (argv[0] === 'kk') {
            if (options.executorCode !== undefined && options.executorCode !== 0) {
                return { code: options.executorCode, stdout: '', stderr: 'voxcpm-tts failed: worker crashed' };
            }
            const outIndex = argv.indexOf('--out');
            const outPath = argv[outIndex + 1] as string;
            const wavPath = join(outPath, '..', 'voice.wav');
            if (options.audioPath !== 'missing') writeFileSync(wavPath, 'RIFF....WAVE');
            const metadata: Record<string, unknown> = {
                generator: 'kk:voxcpm-tts',
                duration: options.durationSec ?? 38.5,
                segments: options.segments ?? [
                    { duration: 18, profile: 'robin-news' },
                    { duration: 20, profile: 'robin-news' },
                ],
                qc: { passed: options.qcPassed ?? true, overallScore: 95 },
            };
            if (options.audioPath !== 'omit') {
                metadata.audioPath = options.audioPath === 'missing' ? join(outPath, '..', 'gone.wav') : wavPath;
            }
            if (options.writeVoice !== false) {
                writeFileSync(
                    outPath,
                    JSON.stringify({ format: 'audio', title: 'short', body: '', references: [], metadata }),
                );
            }
            return { code: 0, stdout: '', stderr: '' };
        }
        throw new Error(`unexpected spawn: ${argv.join(' ')}`);
    };
    return { calls, runProcess };
}

/** Prepare the outDir: plan, a valid voice.yaml, operator media and a separate runtime.yaml. */
async function preparedOutDir(
    mode: Parameters<typeof planShort>[0]['mode'],
    options: {
        texts?: string[];
        gaps?: number[];
        media?: Record<string, unknown>;
        runtime?: Record<string, unknown>;
    } = {},
): Promise<{ dayDir: string; outDir: string; plan: ShortPlan }> {
    const day = defaultDay();
    const { plan } = await planShort({
        dayDir: day.dayDir,
        date: DATE,
        mode,
        outDir: day.outDir,
    });
    const texts = options.texts ?? [spoken(100), spoken(100)];
    const gaps = options.gaps ?? [400, 600];
    writeFileSync(join(day.outDir, 'voice.yaml'), scriptYaml(plan, texts, gaps));

    const cover = join(day.outDir, 'cover.png');
    const portrait = join(day.outDir, 'portrait.png');
    writeFileSync(cover, 'PNG');
    writeFileSync(portrait, 'PNG');
    const defaultMedia: Record<string, unknown> =
        mode === 'avatar-single' || mode === 'avatar-stitched'
            ? { portrait }
            : mode === 'hybrid-pip'
              ? { images: [cover], portrait, presenterWindows: [{ startSec: 0, endSec: 12 }] }
              : { images: [cover] };
    writeFileSync(join(day.outDir, 'media.json'), JSON.stringify(options.media ?? defaultMedia));
    const defaultRuntime: Record<string, unknown> =
        mode === 'editorial' ? { provider: 'local-ken-burns' } : { provider: 'musetalk', colab: { gpu: 'T4' } };
    writeFileSync(join(day.outDir, 'runtime.yaml'), Bun.YAML.stringify(options.runtime ?? defaultRuntime));
    return { dayDir: day.dayDir, outDir: day.outDir, plan };
}

describe('daily short synth executor boundary (0549 AC3)', () => {
    it('withdraws the prior brief when a retry replaces the WAV but fails QC', async () => {
        const { outDir } = await preparedOutDir('editorial');
        const first = await synthShort(outDir, synthHarness());
        expect(existsSync(first.briefPath)).toBe(true);
        await expect(synthShort(outDir, synthHarness({ qcPassed: false }))).rejects.toThrow(/QC did not pass/);
        expect(existsSync(first.briefPath)).toBe(false);
        expect(existsSync(first.sidecarPath)).toBe(false);
    });

    it('writes brief.yaml and the cuts sidecar for a fresh in-window WAV whose QC passed', async () => {
        const { outDir, plan } = await preparedOutDir('editorial');
        const h = synthHarness({ durationSec: 38.5 });
        const result = await synthShort(outDir, { runProcess: h.runProcess, fs: nodeFileSystem });

        // The executor argv is the documented voxcpm-tts invocation over a schema-valid single Doc.
        const kkCall = h.calls.find((argv) => argv[0] === 'kk');
        expect(kkCall?.slice(0, 5)).toEqual(['kk', 'executor', 'run', 'voxcpm-tts', '--in']);
        expect(kkCall?.[5]).toBe(join(outDir, 'docs.json'));
        expect(kkCall?.[6]).toBe('--out');
        expect(kkCall?.[7]).toBe(join(outDir, 'voice.json'));
        const docs = DocListSchema.parse(JSON.parse(readFileSync(join(outDir, 'docs.json'), 'utf-8')));
        expect(docs).toHaveLength(1);
        expect(docs[0]?.body).toBe(readFileSync(join(outDir, 'voice.yaml'), 'utf-8'));
        expect(docs[0]?.metadata).toMatchObject({ mode: 'editorial', lead: plan.lead, sourceIds: plan.ids });

        expect(result.durationSec).toBe(38.5);
        expect(result.chars).toBe(200);
        const brief = Bun.YAML.parse(readFileSync(join(outDir, 'brief.yaml'), 'utf-8')) as Record<string, unknown>;
        expect(brief.title).toBe(plan.lead);
        expect(brief.audio).toBe(join(outDir, 'voice.wav'));
        expect(brief.format).toBe('editorial');
        expect(brief.images).toEqual([join(outDir, 'cover.png')]);
        expect(brief.portrait).toBeUndefined();

        // Segment end times: cumulative metadata.segments[].duration + authored gaps.
        const sidecarPath = cutsSidecarPath(join(outDir, 'voice.wav'));
        expect(result.sidecarPath).toBe(sidecarPath);
        const sidecar = JSON.parse(readFileSync(sidecarPath, 'utf-8')) as {
            version: number;
            wavSha256: string;
            durationSec: number;
            cuts: number[];
        };
        expect(sidecar.version).toBe(1);
        expect(sidecar.wavSha256).toBe(Bun.SHA256.hash(readFileSync(join(outDir, 'voice.wav')), 'hex'));
        expect(sidecar.durationSec).toBe(38.5);
        expect(sidecar.cuts).toEqual([18.4]);
        expect(parseCutsSidecar(readFileSync(sidecarPath, 'utf-8'), sidecar.wavSha256)).toEqual([18.4]);
    });

    it('accepts both inclusive duration endpoints and refuses just outside them', async () => {
        for (const [mode, okSec, lowFail, highFail] of [
            ['editorial', 35, 34.99, 45.01],
            ['editorial', 45, 34.99, 45.01],
            ['avatar-single', 15, 14.99, 18.01],
            ['avatar-single', 18, 14.99, 18.01],
        ] as const) {
            const texts = mode === 'editorial' ? [spoken(100), spoken(100)] : [spoken(45), spoken(45)];
            const ok = await preparedOutDir(mode, { texts, gaps: [0, 0] });
            const okHarness = synthHarness({
                durationSec: okSec,
                segments: [{ duration: okSec / 2 }, { duration: okSec / 2 }],
            });
            const okResult = await synthShort(ok.outDir, { runProcess: okHarness.runProcess, fs: nodeFileSystem });
            expect(okResult.durationSec).toBe(okSec);

            const high = await preparedOutDir(mode, { texts, gaps: [0, 0] });
            const highHarness = synthHarness({
                durationSec: highFail,
                segments: [{ duration: highFail / 2 }, { duration: highFail / 2 }],
            });
            await expect(
                synthShort(high.outDir, { runProcess: highHarness.runProcess, fs: nodeFileSystem }),
            ).rejects.toThrow(/needs \d+–\d+s — rewrite the script/);
            expect(existsSync(join(high.outDir, 'brief.yaml'))).toBe(false);

            const low = await preparedOutDir(mode, { texts, gaps: [0, 0] });
            const lowHarness = synthHarness({
                durationSec: lowFail,
                segments: [{ duration: lowFail / 2 }, { duration: lowFail / 2 }],
            });
            await expect(
                synthShort(low.outDir, { runProcess: lowHarness.runProcess, fs: nodeFileSystem }),
            ).rejects.toThrow(/rewrite the script/);
            expect(existsSync(join(low.outDir, 'brief.yaml'))).toBe(false);
        }
    });

    it('refuses failing QC, missing audioPath and an unreadable WAV without writing a brief', async () => {
        const cases: { name: string; harness: SynthHarness; pattern: RegExp }[] = [
            {
                name: 'qc-false',
                harness: synthHarness({ qcPassed: false }),
                pattern: /QC did not pass/,
            },
            {
                name: 'no-audioPath',
                harness: synthHarness({ audioPath: 'omit' }),
                pattern: /no metadata\.audioPath/,
            },
            {
                name: 'missing-wav',
                harness: synthHarness({ audioPath: 'missing' }),
                pattern: /synthesized WAV .* is missing or unreadable/,
            },
            {
                name: 'executor-fails',
                harness: synthHarness({ executorCode: 1 }),
                pattern: /voxcpm-tts executor failed.*rewrite the script/,
            },
            {
                name: 'no-voice-json',
                harness: synthHarness({ writeVoice: false }),
                pattern: /no voice\.json/,
            },
        ];
        for (const entry of cases) {
            const { outDir } = await preparedOutDir('editorial');
            await expect(
                synthShort(outDir, { runProcess: entry.harness.runProcess, fs: nodeFileSystem }),
                entry.name,
            ).rejects.toThrow(entry.pattern);
            expect(existsSync(join(outDir, 'brief.yaml')), entry.name).toBe(false);
        }
    });

    it('never accepts a stale voice.json from an earlier attempt', async () => {
        const { outDir } = await preparedOutDir('editorial');
        const staleWav = join(outDir, 'voice.wav');
        writeFileSync(staleWav, 'RIFFstale');
        writeFileSync(
            join(outDir, 'voice.json'),
            JSON.stringify({
                format: 'audio',
                metadata: { audioPath: staleWav, segments: [{ duration: 38 }], qc: { passed: true } },
            }),
        );
        const failing = synthHarness({ executorCode: 1 });
        const code = await (async () => {
            try {
                await synthShort(outDir, { runProcess: failing.runProcess, fs: nodeFileSystem });
                return 0;
            } catch {
                return 1;
            }
        })();
        expect(code).toBe(1);
        expect(existsSync(join(outDir, 'voice.json'))).toBe(false);
        expect(existsSync(join(outDir, 'brief.yaml'))).toBe(false);
    });

    it('refuses an unmatched or over-budget script before launching the executor', async () => {
        for (const mutate of [
            (plan: ShortPlan) => scriptYaml({ ...plan, lead: '别的导语' }, [spoken(100), spoken(100)], [400, 600]),
            () => scriptYaml({ lead: 'x', ids: ['a'] }, [spoken(50)], [300]),
        ]) {
            const { outDir, plan } = await preparedOutDir('editorial');
            writeFileSync(join(outDir, 'voice.yaml'), mutate(plan));
            const h = synthHarness();
            await expect(synthShort(outDir, { runProcess: h.runProcess, fs: nodeFileSystem })).rejects.toThrow(
                /source review|needs 190–240 characters/,
            );
            expect(h.calls).toHaveLength(0);
            expect(existsSync(join(outDir, 'brief.yaml'))).toBe(false);
        }
    });

    it('requires operator media per format and a separate runtime before writing a brief', async () => {
        const editorial = await preparedOutDir('editorial', { media: {} });
        await expect(
            synthShort(editorial.outDir, { runProcess: synthHarness().runProcess, fs: nodeFileSystem }),
        ).rejects.toThrow(/needs operator-supplied images/);
        expect(existsSync(cutsSidecarPath(join(editorial.outDir, 'voice.wav')))).toBe(false);

        const pip = await preparedOutDir('hybrid-pip', {
            media: { images: [join(editorial.outDir, 'cover.png')], portrait: join(editorial.outDir, 'portrait.png') },
        });
        await expect(
            synthShort(pip.outDir, { runProcess: synthHarness().runProcess, fs: nodeFileSystem }),
        ).rejects.toThrow(/hybrid-pip needs bounded presenterWindows/);

        const pipOutOfRange = await preparedOutDir('hybrid-pip', {
            media: {
                images: [join(editorial.outDir, 'cover.png')],
                portrait: join(editorial.outDir, 'portrait.png'),
                presenterWindows: [{ startSec: 0, endSec: 60 }],
            },
        });
        await expect(
            synthShort(pipOutOfRange.outDir, { runProcess: synthHarness().runProcess, fs: nodeFileSystem }),
        ).rejects.toThrow(/ends after the video ends/);

        const avatar = await preparedOutDir('avatar-single', {
            texts: [spoken(45), spoken(45)],
            gaps: [400, 600],
            media: {},
        });
        await expect(
            synthShort(avatar.outDir, {
                runProcess: synthHarness({ durationSec: 17, segments: [{ duration: 8 }, { duration: 8 }] }).runProcess,
                fs: nodeFileSystem,
            }),
        ).rejects.toThrow(/needs an operator-supplied portrait/);

        const noRuntime = await preparedOutDir('avatar-single', {
            texts: [spoken(45), spoken(45)],
            gaps: [400, 600],
        });
        writeFileSync(join(noRuntime.outDir, 'runtime.yaml'), Bun.YAML.stringify({ provider: 'musetalk' }));
        await expect(
            synthShort(noRuntime.outDir, {
                runProcess: synthHarness({ durationSec: 17, segments: [{ duration: 8 }, { duration: 8 }] }).runProcess,
                fs: nodeFileSystem,
            }),
        ).rejects.toThrow(/colab\.gpu/);

        // Both avatar modes map to the `avatar` format; the stitched mode still writes `avatar`.
        const stitched = await preparedOutDir('avatar-stitched');
        const brief = await synthShort(stitched.outDir, {
            runProcess: synthHarness({
                durationSec: 40,
                segments: [{ duration: 18 }, { duration: 20 }],
            }).runProcess,
            fs: nodeFileSystem,
        });
        const parsed = Bun.YAML.parse(readFileSync(brief.briefPath, 'utf-8')) as Record<string, unknown>;
        expect(parsed.format).toBe('avatar');
        expect(parsed.portrait).toBe(join(stitched.outDir, 'portrait.png'));
        expect(parsed.images).toBeUndefined();
    });

    it('routes the CLI verbs and exits nonzero on a bad command', async () => {
        const day = defaultDay();
        const code = await main(['plan', day.dayDir, DATE, 'hybrid-pip', day.outDir]);
        expect(code).toBe(0);
        expect(existsSync(join(day.outDir, 'short-plan.json'))).toBe(true);
        expect(await main(['bogus'])).toBe(1);
        expect(await main(['plan', day.dayDir])).toBe(1);
        expect(await main(['synth'])).toBe(1);
    });
});
