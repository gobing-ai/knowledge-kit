/**
 * 2026-12-24: a 2-item curated plan passed `daily-curate-check`, then `script-write` produced 7 min
 * and the fix pass could not lengthen it within the field caps — render, cover, safety, localize and
 * cards ran before `daily-generate` refused. The check now rejects a plan whose maximum renderable
 * spoken length is below the episode floor, so `curate --fix` can keep more in-scope items.
 */
import { describe, expect, it } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const RUNNER = resolve(import.meta.dir, '../scripts/kk-workflow-stages.ts');
const DATE = '20261224';

function docs(count: number): Record<string, unknown>[] {
    return Array.from({ length: count }, (_, i) => ({
        id: `doc-${i}`,
        title: `第${i}条 AI 新闻标题`,
        body: '事实正文'.repeat(100),
        metadata: { brief: '摘要' },
    }));
}

function run(planDocs: Record<string, unknown>[], minMinutes: string) {
    const root = mkdtempSync(join(tmpdir(), 'kk-curate-floor-'));
    const workDir = join(root, 'work');
    mkdirSync(join(workDir, '21-plan'), { recursive: true });
    writeFileSync(
        join(workDir, '21-plan', `${DATE}_04_quality-control-content_candidates.json`),
        JSON.stringify({ metadata: { docs: planDocs } }),
    );
    writeFileSync(join(workDir, '21-plan', `${DATE}_03_plan_plan.json`), JSON.stringify(planDocs));
    writeFileSync(join(workDir, '21-plan', `${DATE}_03_curate_excluded.json`), JSON.stringify([]));
    const res = spawnSync('bun', [RUNNER, 'daily-curate-check', workDir, DATE, '', minMinutes], {
        encoding: 'utf-8',
    });
    const errorsPath = join(workDir, '21-plan', `${DATE}_03_curate_errors.json`);
    let errors: { itemId: string; rule: string; detail?: string }[] | null = null;
    try {
        errors = JSON.parse(readFileSync(errorsPath, 'utf-8'));
    } catch {
        errors = null;
    }
    rmSync(root, { recursive: true, force: true });
    return { status: res.status ?? 1, stdout: res.stdout ?? '', errors };
}

describe('daily-curate-check floor feasibility (2026-12-24)', () => {
    it('rejects a 2-item plan that cannot reach the 13 min floor', () => {
        const res = run(docs(2), '13');
        expect(res.status).toBe(0);
        expect(res.errors?.map((entry) => entry.rule)).toContain('floor:duration');
        expect(res.stdout).toContain('curate-check: rejected');
    });

    it('accepts an 8-item plan with enough body detail', () => {
        const res = run(docs(8), '13');
        expect(res.errors).toBeNull();
        expect(res.stdout).toContain('curate-check: accepted');
    });
});
