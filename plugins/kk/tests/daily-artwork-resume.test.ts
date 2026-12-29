import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { dailyCover, dailyCoverNormalize, dailyXhsRender } from '../scripts/daily-stages';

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

const stamp = '20261212';
const root = resolve(import.meta.dir, '../../../.works/tmp/test-0545');
mkdirSync(root, { recursive: true });
const read = (file: string) => JSON.parse(readFileSync(file, 'utf8'));
const write = (file: string, v: unknown) => writeFileSync(file, JSON.stringify(v));
const kk = `#!/usr/bin/env bun
import {appendFileSync} from 'node:fs';
const out=process.argv[process.argv.indexOf('--out')+1],env=process.argv[process.argv.indexOf('--in')+1];
const spec=(await Bun.file(env).json())[0].metadata.imageGen;
const fix=!!spec.extra?.includes('Visual correction');
const mode=process.env.KK_DAILY_CARD_REUSE?'compose':'model';
appendFileSync(process.env.LOG,JSON.stringify({mode,subject:spec.vars.subject,fix,extra:spec.extra})+'\\n');
if(fix&&process.env.CRASH==='before')process.exit(22);
if(fix&&process.env.CRASH==='pause')await Bun.sleep(350);
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=','base64');
const image={path:out+'.png',provider:'h3-local',model:'h3',prompt:spec.vars.subject};
await Bun.write(image.path,spec.job==='cover'?png:JSON.stringify(spec.vars));
if(spec.job!=='cover'){
 image.illustration={path:out+'.raw.png'};
 await Bun.write(image.illustration.path,mode==='compose'?Bun.file(JSON.parse(process.env.KK_DAILY_CARD_REUSE).path):spec.vars.subject+(fix?'fixed':''));
}
await Bun.write(out,JSON.stringify({metadata:{images:[image]}}));
if(fix&&process.env.CRASH==='after')process.exit(23);
`;
const judge = `#!/usr/bin/env bun
const input=await Bun.stdin.json();
const fail=input.key===process.env.REJECT;
console.log(JSON.stringify({reviewer:'probe',version:'1',inputDigest:input.inputDigest,outcome:fail?'rejected':'accepted',checks:input.checks.map((name,i)=>({name,result:fail&&i===0?'fail':'pass',region:[0,0,1,1],reason:fail?'unexpected lettering':'clean',observed:'fixture at '+input.key}))}));
`;
function setup(run: (dir: string) => void) {
    const dir = mkdtempSync(join(root, 'run-'));
    mkdirSync(join(dir, '23-cover'));
    mkdirSync(join(dir, '25-xhs/cards'), { recursive: true });
    const reviewer = join(dir, 'judge');
    writeFileSync(reviewer, judge, { mode: 0o755 });
    writeFileSync(join(dir, 'kk'), kk, { mode: 0o755 });
    const old = { ...process.env };
    try {
        Object.assign(process.env, {
            PATH: `${dir}:${process.env.PATH}`,
            LOG: join(dir, 'calls'),
            KK_DAILY_VISUAL_REVIEWER: reviewer,
            REJECT: '',
            CRASH: '',
        });
        run(dir);
    } finally {
        for (const key of [
            'PATH',
            'LOG',
            'KK_DAILY_VISUAL_REVIEWER',
            'REJECT',
            'CRASH',
            'KK_DAILY_VISUAL_REVIEW_VERSION',
        ]) {
            if (old[key] === undefined) delete process.env[key];
            else process.env[key] = old[key];
        }
    }
}
function plan(dir: string, ids: string[], title = '正文') {
    const cards = ids.map((id, i) => ({
        role: i === 0 ? 'cover' : i === ids.length - 1 ? 'closing' : 'content',
        itemId: id,
        layout: 'split',
        copy: id === 'b' ? title : id,
        subject: `scene ${id}`,
        sourcePoint: id,
        points: ['一条'],
    }));
    write(join(dir, '25-xhs', `${stamp}_18_xhs_plan.json`), { title: '标题', body: '正文', cards });
    return [dir, stamp, '', String(ids.length), '', 'h3-local', 'h3', '', 'episode'];
}
const calls = (dir: string) =>
    readFileSync(join(dir, 'calls'), 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line));
const runner = join(import.meta.dir, '../scripts/kk-workflow-stages.ts');
const stage = (args: string[]) =>
    spawnSync(process.execPath, [runner, 'daily-xhs-render', ...args], { encoding: 'utf8' });
test(
    '0545: stable raw reuse survives order, removal and copy changes without inheriting an unkeyed position',
    () =>
        setup((dir) => {
            const args = plan(dir, ['a', 'b', 'c', 'd']);
            write(join(dir, '25-xhs/cards/card-01.json'), { metadata: { images: [{ path: join(dir, 'kk') }] } });
            dailyXhsRender(args);
            const manifest = join(dir, '25-xhs/cards.json');
            const prev = read(manifest).cards;
            dailyXhsRender(args);
            expect(calls(dir)).toHaveLength(4);
            dailyXhsRender(plan(dir, ['a', 'c', 'b', 'd']));
            expect(read(manifest).cards[1].imagePath).toBe(prev[2].imagePath);
            expect(calls(dir)).toHaveLength(4);
            dailyXhsRender(plan(dir, ['a', 'b', 'd'], '新标题'));
            const fresh = read(manifest).cards;
            expect(fresh).toHaveLength(3);
            expect(fresh[0].imagePath).toBe(prev[0].imagePath);
            expect(fresh[1].imagePath).not.toBe(prev[1].imagePath);
            expect(calls(dir).map((c) => c.mode)).toEqual(['model', 'model', 'model', 'model', 'compose']);
            const beforeReviewVersion = calls(dir).length;
            process.env.KK_DAILY_VISUAL_REVIEW_VERSION = 'changed';
            dailyXhsRender(plan(dir, ['a', 'b', 'd'], '新标题'));
            expect(calls(dir).filter((c) => c.mode === 'model')).toHaveLength(4);
            expect(calls(dir)).toHaveLength(beforeReviewVersion);
            dailyXhsRender(plan(dir, ['a', 'e', 'd']));
            expect(calls(dir).filter((c) => c.mode === 'model')).toHaveLength(5);
        }),
    20000,
);
test(
    '0545: two visual rejections stop without rebilling siblings or attaching the old deck',
    () =>
        setup((dir) => {
            const args = plan(dir, ['a', 'b', 'd']);
            process.env.REJECT = 'card-02-raw';
            dailyXhsRender(args);
            dailyXhsRender(args);
            expect(calls(dir)).toHaveLength(4);
            expect(calls(dir).at(-1)?.extra).toContain('pseudo-text');
            stage(args);
            stage(args);
            expect(calls(dir)).toHaveLength(4);
            expect(existsSync(join(dir, '25-xhs/cards.json'))).toBe(false);
            process.env.REJECT = '';
            // A later order or a different review command cannot resurrect a twice-rejected raw layer.
            stage(plan(dir, ['a', 'c', 'b', 'd']));
            expect(calls(dir).filter((c) => c.subject === 'scene b')).toHaveLength(2);
            expect(existsSync(join(dir, '25-xhs/cards.json'))).toBe(false);
        }),
    15000,
);
for (const crash of ['before', 'after'])
    test(
        `0545: interrupted correction ${crash} output cannot spend twice`,
        () =>
            setup((dir) => {
                const args = plan(dir, ['a']);
                process.env.REJECT = 'card-01-raw';
                dailyXhsRender(args);
                process.env.REJECT = '';
                process.env.CRASH = crash;
                stage(args);
                process.env.CRASH = '';
                stage(args);
                stage(args);
                expect(calls(dir).filter((c) => c.fix)).toHaveLength(1);
                expect(existsSync(join(dir, '25-xhs/cards.json'))).toBe(crash === 'after');
            }),
        10000,
    );
test('0545: concurrent resumes share one visual correction', async () => {
    const jobs: ReturnType<typeof Bun.spawn>[] = [];
    let folder = '';
    setup((dir) => {
        folder = dir;
        const args = plan(dir, ['a']);
        process.env.REJECT = 'card-01-raw';
        dailyXhsRender(args);
        process.env.REJECT = '';
        process.env.CRASH = 'pause';
        for (let i = 0; i < 2; i++)
            jobs.push(
                Bun.spawn([process.execPath, runner, 'daily-xhs-render', ...args], {
                    env: { ...process.env },
                    stderr: 'pipe',
                    stdout: 'pipe',
                }),
            );
    });
    await Promise.all(jobs.map((job) => job.exited));
    expect(calls(folder).filter((c) => c.fix)).toHaveLength(1);
    expect(existsSync(join(folder, '25-xhs/cards.json'))).toBe(true);
}, 10000);
test.skipIf(process.platform !== 'darwin')(
    '0545: cover normalizes from cached raw, retries rejection once and invalidates changed reference pixels',
    () =>
        setup((dir) => {
            const args = [dir, stamp, '', 'h3-local', 'h3', '', 'h3-local', 'h3'];
            const path = join(dir, '23-cover', `${stamp}_07_cover-brief.json`);
            const ref = join(dir, 'ref.png');
            const bytes = Buffer.from(
                'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
                'base64',
            );
            writeFileSync(ref, bytes);
            function run(headline: string) {
                write(path, { subject: 'film reel', headline, referenceImages: [ref] });
                dailyCover(args);
                dailyCoverNormalize([dir, stamp]);
            }
            run('测试标题');
            run('测试标题');
            run('更换标题');
            expect(calls(dir)).toHaveLength(1);
            writeFileSync(ref, Buffer.concat([bytes, Buffer.from('new')]));
            process.env.REJECT = 'raw';
            run('更换标题');
            expect(calls(dir)).toHaveLength(2);
            process.env.REJECT = '';
            run('更换标题');
            run('更换标题');
            expect(calls(dir).filter((c) => c.fix)).toHaveLength(1);
            expect(read(join(dir, '23-cover/review/report.json')).accepted).toBe(true);
            write(path, { subject: 'unrelated new subject', headline: '另一条新闻' });
            const stale = spawnSync(process.execPath, [runner, 'daily-cover-normalize', dir, stamp], {
                encoding: 'utf8',
            });
            expect(stale.status).not.toBe(0);
            expect(stale.stderr).toContain('daily-cover');
        }),
    15000,
);
