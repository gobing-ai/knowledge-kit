import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { requireScene } from '../scripts/daily-scenes';
import { dailyEditorialRender } from '../scripts/daily-stages';

let stageLog: { mockRestore(): void };
let stageError: { mockRestore(): void };
beforeEach(() => {
    stageLog = spyOn(console, 'log').mockImplementation(() => {});
    stageError = spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
    stageLog.mockRestore();
    stageError.mockRestore();
});

const scratch = resolve(import.meta.dir, '../../../.works/tmp/test-0543');
mkdirSync(scratch, { recursive: true });
const root = mkdtempSync(join(scratch, 'story-'));
const runner = join(import.meta.dir, '../scripts/kk-workflow-stages.ts');
const load = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const save = (path: string, value: unknown) => writeFileSync(path, JSON.stringify(value));
function stage(date: string, command: string, args: string[], env: Record<string, string> = {}) {
    return spawnSync(process.execPath, [runner, command, join(root, date), date, ...args], {
        encoding: 'utf8',
        env: { ...process.env, PATH: `${root}:${process.env.PATH}`, ...env },
    });
}
writeFileSync(join(root, 'curl'), '#!/bin/sh\nexit 91\n', { mode: 0o755 });
writeFileSync(
    join(root, 'kk'),
    `#!/usr/bin/env bun
const args=process.argv;
await Bun.write(args[args.indexOf('--out')+1],JSON.stringify({metadata:{images:[]}}));
`,
    { mode: 0o755 },
);
function edition(date: string, scene: string, change: string, followUpOf?: string) {
    const dir = join(root, date);
    for (const sub of ['21-plan', '24-script']) mkdirSync(join(dir, sub), { recursive: true });
    const docs = [
        { id: 'alpha', title: change, body: change, sourceUri: 'https://example.test/story' },
        { id: 'beta', title: '厂商称接口更快', body: '仍待验证' },
    ];
    save(join(dir, '21-plan', `${date}_03_plan_plan.json`), docs);
    const items = docs.map((doc, i) => ({
        id: doc.id,
        lead: doc.title,
        card: {
            copy: doc.title,
            points: ['来源', '证据'],
            subject: i ? 'A lens aligns light through a slot' : 'A filmstrip enters a speaker',
        },
    }));
    save(join(dir, '24-script', `${date}_08_script-write_plan.json`), {
        items,
        cover: {
            scene,
            headline: '引擎更新',
            sourceIds: ['alpha'],
            visual: { object: 'server', action: 'split', relation: 'one to two', change, followUpOf },
        },
        cards: { title: '今日更新', body: '两条新闻' },
    });
    const result = stage(date, 'daily-editorial-render', ['true', '4']);
    expect(result.status).toBe(0);
    const plan = load(join(dir, '23-cover', `${date}_07_scenes.json`));
    dailyEditorialRender([dir, date, 'true', '4']);
    expect(load(join(dir, '23-cover', `${date}_07_scenes.json`))).toEqual(plan);
    if (!plan.scenes[0].blocked) expect(requireScene(dir, date, 'cover', scene, true)?.scene).toEqual(plan.scenes[0]);
    return plan;
}
test('0543: adjacent days, role reprise, rejected repeats, explicit sourced follow-up and lost support', () => {
    const first = edition('20260101', 'A server splits a cable', '发布推理引擎');
    expect(first.history).toEqual([]);
    expect(first.scenes.map((s: { role: string }) => s.role)).toEqual(['lead', 'opener', 'detail', 'detail', 'close']);
    expect(first.scenes[0]).toMatchObject({
        sourceIds: ['alpha'],
        change: '发布推理引擎',
        reason: 'cold-start',
        blocked: false,
    });
    expect(first.scenes[3]).toMatchObject({ sourceIds: ['beta'], uncertainty: 'unconfirmed' });
    expect(first.scenes[4].reason).toBe('role-reprise');
    const second = edition('20260102', 'A computer server divides the same wire', '发布推理引擎');
    expect(second.scenes[0]).toMatchObject({ reason: 'repeat-recent', blocked: true });
    expect(stage('20260102', 'daily-cover', ['', 'h3-local', 'h3']).status).not.toBe(0);
    const next = edition('20260103', 'A server splits a second cable', '增加离线模式', '20260102');
    expect(next.scenes[0]).toMatchObject({ reason: 'follow-up', blocked: false });
    const dir = join(root, '20260103');
    save(join(dir, '21-plan/20260103_03_plan_plan.json'), []);
    expect(stage('20260103', 'daily-cover', ['', 'h3-local', 'h3']).stderr).toContain('source-removed');
    const master = join(dir, '24-script/20260103_08_script-write_plan.json');
    const record = load(master);
    record.cover.sourceIds = ['ghost'];
    save(master, record);
    expect(stage('20260103', 'daily-editorial-render', ['true', '4']).status).toBe(0);
    expect(load(join(dir, '23-cover/20260103_07_scenes.json')).scenes[0].blocked).toBe(true);
});
test('0543: denied, valid and stale appearance references retain sourced text and provenance', () => {
    const date = '20260201';
    edition(date, 'A server splits a cable', '升级推理引擎');
    const dir = join(root, date, '23-cover');
    const brief = join(dir, `${date}_07_cover-brief.json`);
    const plan = () => load(join(dir, `${date}_07_scenes.json`));
    const image = join(dir, 'approved.png');
    const bytes = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+nmz8AAAAASUVORK5CYII=',
        'base64',
    );
    writeFileSync(image, bytes);
    save(brief, { ...load(brief), referenceImages: [image] });
    const render = (disable: string) =>
        stage(date, 'daily-cover', ['', 'h3-local', 'h3', '', 'h3-local', 'h3'], { KK_COVER_DISABLE_OG_REF: disable });
    expect(render('1').status).toBe(0);
    expect(plan().scenes[0].reference.reason).toBe('disabled');
    expect(render('0').status).toBe(0);
    expect(plan().scenes[0].reference).toMatchObject({
        reason: 'override',
        sha256: createHash('sha256').update(bytes).digest('hex'),
        sourceId: 'alpha',
    });
    const saved = plan().scenes[0];
    expect(requireScene(join(root, date), date, 'cover', saved.subject, true)?.scene.reference).toEqual(
        saved.reference,
    );
    dailyEditorialRender([join(root, date), date, 'true', '4']);
    expect(plan().scenes[0].reference).toEqual(saved.reference);
    save(join(dir, 'approved-reference.json'), saved.reference);
    save(brief, { ...load(brief), leadSourceUri: 'https://example.test/other' });
    expect(render('0').status).toBe(0);
    expect(plan().scenes[0].reference.reason).toBe('source-mismatch');
    const spec = load(join(dir, `${date}_07_cover_image-gen-in.json`))[0].metadata.imageGen;
    expect(spec.vars.subject).toBe('A server splits a cable');
    expect(spec.referenceImages).toBeUndefined();
});
test('0543: same-day paraphrases and a visual change absent from the source are withheld', () => {
    const date = '20260301';
    edition(date, 'A server splits a cable', '支持缓存');
    const path = join(root, date, '24-script', `${date}_08_script-write_plan.json`);
    const plan = load(path);
    plan.cover.visual.change = '已验证十倍提速';
    plan.items[1].card.subject = 'A film strip goes into a loudspeaker';
    save(path, plan);
    dailyEditorialRender([join(root, date), date, 'true', '4']);
    const result = load(join(root, date, '23-cover', `${date}_07_scenes.json`));
    expect(result.scenes[0]).toMatchObject({ blocked: true, reason: 'unsupported-change' });
    expect(result.scenes[3]).toMatchObject({ blocked: true, reason: 'repeat-series' });
    expect(
        stage(date, 'daily-xhs-render', ['', '4', 'xhs-knowledge', 'h3-local', 'h3', '', 'episode']).status,
    ).not.toBe(0);
});
