/**
 * Regression tests for the 2026-12-25 Xiaoyuzhou rejection (`第261225期`: `简介违规，
 * 00:02:38-00:03:35内容违规`). Body items covering PRC rare-earth/export-ban retaliation,
 * US-CN trade war, or US presidential export-control bills must be flagged (`cn-body:XY-02`)
 * and dropped in curation rather than surviving in audio or show notes.
 */
import { describe, expect, it } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { checkCnHardBlockPlan, filterCnHardBlocked, scanCnHardBlock } from '../scripts/cn-lead-gate.ts';

const RUNNER = resolve(import.meta.dir, '../scripts/kk-workflow-stages.ts');

function doc(id: string, title: string, brief: string, body = ''): Record<string, unknown> {
    return { id, title, body: body || brief, metadata: { brief } };
}

describe('cn-body hard-block gate (2026-12-25 Xiaoyuzhou rejection)', () => {
    it('trips the 2026-12-25 item 2 (PRC rare-earth retaliation + trade war)', () => {
        const scan = scanCnHardBlock(
            '2027 年芯片荒预计加剧，分析称稀土反制可能拖慢全球芯片生产',
            '美国用大范围出口管制打击中国芯片走私后，中国可能以全面出口禁令反制，北京已提出收紧稀土出口限制的可能，特朗普警告可能出现大规模贸易战。',
        );
        expect(scan.terms).toContain('贸易战');
        expect(scan.terms.some((term) => term.startsWith('中国+') || term.startsWith('北京+'))).toBe(true);
        expect(scan.ruleIds).toEqual(['XY-02', 'WX-01']);
    });

    it('trips the 2026-12-25 item 6 (Trump AI chip export-control bill)', () => {
        const scan = scanCnHardBlock(
            '被问是否签署 AI 芯片出口管制法案，特朗普称「我们再看看」',
            '据路透社报道，特朗普在被问及是否会签署一项 AI 芯片出口管制法案时，仅表示「我们再看看」。',
        );
        expect(scan.terms).toContain('特朗普+出口管制');
        expect(scan.ruleIds).toEqual(['XY-02', 'WX-01']);
    });

    it('passes clean AI product, model, and court-admin items untouched', () => {
        const cleanCases = [
            [
                'Moonshot AI 发布 Kimi K3.2 Flash：主打速度与成本',
                '据 AIHOT 日报，Moonshot AI 发布 Kimi K3.2 Flash，国内 API 预告价每百万 tokens 输入 2 元、输出 8 元。',
            ],
            [
                'Anthropic 发布 Opus 5.6 与 Sonnet 5.6 系统卡',
                '模型在安全护栏测试中对两道数学题以 cryptanalysis 为由拒绝作答。',
            ],
            [
                '英国就业法庭被 AI 生成申诉淹没，法官建议改进提示词',
                '英格兰与威尔士就业法庭收到的 AI 生成申诉大幅增加，法庭主席建议写好提示词。',
            ],
        ] as const;
        for (const [title, body] of cleanCases) {
            expect(scanCnHardBlock(title, body).terms).toEqual([]);
        }
    });

    it('flags body items at index >= 1 even when the lead is clean', () => {
        const plan = [
            doc('item-1', 'Moonshot AI 发布 Kimi K3.2 Flash', '支持 1M 上下文与图像视频输入。'),
            doc(
                'item-2',
                '2027 年芯片荒预计加剧，分析称稀土反制可能拖慢全球芯片生产',
                '中国可能以全面出口禁令反制，特朗普警告可能出现大规模贸易战。',
            ),
            doc('item-3', 'Anthropic 发布 Opus 5.6', '同步发布系统卡。'),
        ];
        const hits = checkCnHardBlockPlan(plan);
        expect(hits.map((hit) => hit.id)).toEqual(['item-2']);
        expect(hits[0]?.message).toContain('cn-body');
        expect(hits[0]?.message).toContain('XY-02');
    });

    it('daily-curate-check rejects with cn-body:XY-02 on first check and drops hard-blocked items on --final', () => {
        const root = mkdtempSync(join(tmpdir(), 'kk-cn-body-'));
        const workDir = join(root, 'kk-news-generate-20261225-1');
        const runDate = '20261225';
        mkdirSync(join(workDir, '21-plan'), { recursive: true });
        const planDocs = [
            doc('item-1', 'Moonshot AI 发布 Kimi K3.2 Flash', '支持 1M 上下文与图像视频输入。'),
            doc(
                'item-2',
                '2027 年芯片荒预计加剧，分析称稀土反制可能拖慢全球芯片生产',
                '中国可能以全面出口禁令反制，北京提出收紧稀土出口限制。',
            ),
            doc('item-6', '被问是否签署 AI 芯片出口管制法案，特朗普称「我们再看看」', '特朗普未给出明确承诺。'),
            doc('item-3', 'Anthropic 发布 Opus 5.6', '同步发布系统卡。'),
        ];
        const candidatesPath = join(workDir, '21-plan', `${runDate}_04_quality-control-content_candidates.json`);
        const planPath = join(workDir, '21-plan', `${runDate}_03_plan_plan.json`);
        const excludedPath = join(workDir, '21-plan', `${runDate}_03_curate_excluded.json`);
        const errorsPath = join(workDir, '21-plan', `${runDate}_03_curate_errors.json`);
        writeFileSync(candidatesPath, JSON.stringify({ metadata: { docs: planDocs } }));
        writeFileSync(planPath, JSON.stringify(planDocs));
        writeFileSync(excludedPath, JSON.stringify([]));

        try {
            const first = spawnSync('bun', [RUNNER, 'daily-curate-check', workDir, runDate], { encoding: 'utf-8' });
            expect(first.status).toBe(0);
            const errors = JSON.parse(readFileSync(errorsPath, 'utf-8')) as { itemId: string; rule: string }[];
            expect(errors.filter((e) => e.rule === 'cn-body:XY-02').map((e) => e.itemId)).toEqual(['item-2', 'item-6']);

            const finalRes = spawnSync('bun', [RUNNER, 'daily-curate-check', workDir, runDate, '--final'], {
                encoding: 'utf-8',
            });
            expect(finalRes.status).toBe(0);
            const finalPlan = JSON.parse(readFileSync(planPath, 'utf-8')) as { id: string }[];
            const finalExcluded = JSON.parse(readFileSync(excludedPath, 'utf-8')) as { id: string; reason: string }[];
            expect(finalPlan.map((d) => d.id)).toEqual(['item-1', 'item-3']);
            expect(finalExcluded.map((d) => d.id)).toEqual(['item-2', 'item-6']);
            expect(finalExcluded[0]?.reason).toContain('cn-body:XY-02');
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });

    it('filterCnHardBlocked returns empty kept when every candidate is hard-blocked', () => {
        const { kept, dropped } = filterCnHardBlocked([doc('a', '大规模贸易战风险上升', '特朗普警告大规模贸易战。')]);
        expect(kept).toEqual([]);
        expect(dropped.map((d) => d.id)).toEqual(['a']);
    });
});
