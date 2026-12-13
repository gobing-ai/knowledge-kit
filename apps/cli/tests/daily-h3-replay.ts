// Redacted 24-script plans, one item per archived edition. Never copy source URLs, accounts or whole drafts.
import {
    copyFileSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    symlinkSync,
    writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { chromium } from 'playwright';

const cases = [
    {
        date: '20261208',
        kind: 'abstract',
        ordinal: 11,
        headline: '融资结构引发担忧',
        copy: '紧张不是数据',
        points: ['称没见过这样的融资结构', '未给开支规模与数字'],
        scene: 'a balance suspends a tangled coil of copper wire',
        detail: 'a loose copper knot tilts a weighing pan',
    },
    {
        date: '20261209',
        kind: 'policy',
        ordinal: 6,
        headline: '模型使用条款收紧',
        copy: '使用条款先收紧',
        points: ['12 月 8 日起生效', '执行机制未说明'],
        scene: 'a gate blocks a sealed folder',
        detail: 'a paper folder stops before a closed turnstile',
    },
    {
        date: '20261210',
        kind: 'research',
        ordinal: 7,
        headline: '五类信号共用编码器',
        copy: '一个编码器接五类信号',
        points: ['掩码重建加刺激预测', '规模与排名均为公司自述'],
        scene: 'five braided sensor cables enter one ceramic encoder',
        detail: 'five signal traces converge on a single connector',
    },
    {
        date: '20261211',
        kind: 'market',
        ordinal: 4,
        headline: 'AI 板块再跌',
        copy: 'AI 板块再跌',
        points: ['纳指盘中跌 3%', '通胀数据又加压'],
        scene: 'a descending staircase of chip packages',
        detail: 'a processor slides down a tilted metal rail',
    },
    {
        date: '20261212',
        kind: 'product',
        ordinal: 1,
        headline: 'OpenAI 放出 GPT-6.3 Astra',
        copy: '换了新默认模型',
        points: ['写作与音视频加强', '额度称提到三倍', '无主发布稿与基准'],
        scene: 'a filmstrip curls into a speech bubble around an audio wave',
        detail: 'an audio wave joins a strip of film in a speech bubble',
    },
];
type Edition = (typeof cases)[number];
const repo = resolve(import.meta.dir, '../../..');
const scratch = join(repo, '.works/tmp/test-0546');
const load = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const sha = (path: string) => Bun.SHA256.hash(readFileSync(path), 'hex');
function save(path: string, value: unknown) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(value, null, 2));
}
const lines = (path: string) => (existsSync(path) ? readFileSync(path, 'utf8').trim().split('\n').filter(Boolean) : []);
function seed(work: string, row: Edition) {
    const { date, headline, copy, points, scene, detail } = row;
    const id = `story-${row.kind}`;
    const fact = points.join('。');
    save(join(work, '21-plan', `${date}_03_plan_plan.json`), [{ id, title: headline, body: fact }]);
    save(join(work, '24-script', `${date}_08_script-write_plan.json`), {
        items: [{ id, lead: headline, card: { copy, points, subject: detail } }],
        cover: { scene, headline, sourceIds: [id] },
        cards: { title: copy, body: fact },
    });
    save(join(work, '22-article', `${date}_06_article_content.json`), {
        title: headline,
        body: fact,
        format: 'markdown',
        metadata: {},
    });
    save(join(work, '31-publish', `${date}_13_publish-prep_content.json`), {
        title: headline,
        body: fact,
        format: 'text',
        metadata: { audioFile: '/offline/fixture.mp3' },
    });
}

const provider = `#!/usr/bin/env bun
import {appendFileSync} from 'node:fs';
const a=process.argv.slice(2);
if(a.slice(0,3).join(' ')!=='executor run image-gen'){appendFileSync(process.env.FORBIDDEN,'blocked kk command\\n');process.exit(91);}
const input=a[a.indexOf('--in')+1];
const output=a[a.indexOf('--out')+1];
const spec=(await Bun.file(input).json())[0].metadata.imageGen;
if(spec.provider!=='h3-local'||spec.model!=='h3'||spec.fallback||spec.referenceImages)throw Error('unexpected route');
const {processGeneratorIO}=await import(process.env.IMAGE_GEN);
const stub={name:'h3-local',isAvailable:()=>true,defaultModel:()=>'h3',supportsReferenceImages:()=>false,
 generate:async req=>{
 const path=process.env.ART+'/'+(spec.job==='cover'?'wide':'card')+'.png';
 const bytes=await Bun.file(path).bytes();
 appendFileSync(process.env.CALLS,JSON.stringify({route:spec.provider,model:req.model,actual:'offline-double',subject:spec.vars.subject,repair:!!spec.extra,sha256:Bun.SHA256.hash(bytes,'hex')})+'\\n');
 return {bytes,provider:'h3-local',model:'offline-double',extension:'png'};
 }};
await processGeneratorIO(input,output,{providerResolver:()=>stub});
`;

const reviewer = `#!/usr/bin/env bun
const r=await Bun.stdin.json();
const bytes=await Bun.file(r.path).bytes();
if(!r.path.startsWith(process.env.EDITION+'/')||Bun.SHA256.hash(bytes,'hex')!==r.sha256)process.exit(1);
if(r.key.endsWith('raw')){
 const control=await Bun.file(process.env.ART+'/'+(r.key==='raw'?'wide':'card')+'.png').bytes();
 if(Bun.SHA256.hash(control,'hex')!==r.sha256)process.exit(1);
}
if((r.date==='20261208'&&r.key==='card-02-raw')||(r.date==='20261210'&&r.key==='square'))process.exit(2);
console.log(JSON.stringify({reviewer:'offline-fixture-policy',version:'1',inputDigest:r.inputDigest,outcome:'accepted',checks:r.checks.map(name=>({name,result:'pass',observed:'fixture digest '+r.sha256,region:[0,0,1,1],reason:'synthetic acceptance control, no visual assessment'}))}));
`;

function command(argv: string[], cwd: string, env: Record<string, string>, expected = 0) {
    const run = Bun.spawnSync(argv, { cwd, env, timeout: 30000, stdout: 'pipe', stderr: 'pipe' });
    const output = run.stdout.toString() + run.stderr.toString();
    if (run.exitCode !== expected)
        throw Error(`${argv.slice(0, 4).join(' ')} exit ${run.exitCode} ${output.slice(-1200)}`);
    return output;
}
function prepare(dir: string) {
    const pkg = join(dir, 'package');
    const clean = join(pkg, 'empty');
    const bin = join(dir, 'bin');
    mkdirSync(bin);
    const env: Record<string, string> = {
        PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin`,
        HOME: dir,
        KK_CONFIG: join(dir, 'config.yaml'),
        KK_SPUR_BIN: join(bin, 'spur'),
        FORBIDDEN: join(dir, 'blocked.log'),
        KK_DAILY_VISUAL_REVIEWER: join(bin, 'judge'),
        PLAYWRIGHT_BROWSERS_PATH:
            process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(process.env.HOME ?? '', 'Library/Caches/ms-playwright'),
        IMAGE_GEN: join(pkg, 'plugins/generations/image-gen/dist/index.js'),
    };
    const cli = join(repo, 'apps/cli');
    // A concurrent prepack can replace apps/cli/plugins while pack is reading its assets.
    const staging = join(dir, 'candidate');
    mkdirSync(staging);
    copyFileSync(join(cli, 'package.json'), join(staging, 'package.json'));
    copyFileSync(join(repo, 'bun.lock'), join(staging, 'bun.lock'));
    command([process.execPath, 'run', 'build', '--outdir', join(staging, 'dist')], cli, env);
    command(
        [
            process.execPath,
            join(repo, 'scripts/bundle-plugins.ts'),
            join(staging, 'plugins'),
            join(staging, '.claude-plugin'),
        ],
        repo,
        env,
    );
    command([process.execPath, 'pm', 'pack', '--ignore-scripts', '--destination', dir], staging, env);
    const archive = join(dir, readdirSync(dir).find((f) => f.endsWith('.tgz')) ?? 'missing.tgz');
    command(['/usr/bin/tar', '-xzf', archive], dir, env);
    symlinkSync(join(cli, 'node_modules'), join(pkg, 'node_modules'));
    mkdirSync(clean);
    const executable = (name: string, text: string) => writeFileSync(join(bin, name), text, { mode: 0o755 });
    executable('kk', provider);
    executable('judge', reviewer);
    executable(
        'spur',
        `#!/bin/sh
case "$*" in *"agent run"*) echo OK;; *) echo 'blocked spur' >> "$FORBIDDEN"; exit 91;; esac
`,
    );
    executable('curl', '#!/bin/sh\necho blocked-curl >> "$FORBIDDEN"\nexit 91\n');
    writeFileSync(join(dir, 'config.yaml'), `works_dir: ${dir}/works\nstore:\n  db_path: ${dir}/fixture.db\n`);
    const launch = [
        process.execPath,
        join(pkg, 'dist/index.js'),
        'news',
        'generate',
        '--run-date',
        '20261212',
        '--dry-run',
    ];
    const planned = command(launch, clean, env);
    const kk = join(pkg, 'plugins/kk');
    if (!planned.includes(join(kk, 'skills'))) throw Error(`wrong installed skill root ${planned.slice(-550)}`);
    const skills = ['daily-news-cover', 'daily-news-illustrations'].map((name) => ({
        name,
        sha256: sha(join(kk, 'skills', name, 'SKILL.md')),
    }));
    const drift = join(dir, 'drift');
    const driftRoot = join(drift, 'plugins/kk');
    mkdirSync(join(driftRoot, 'scripts'), { recursive: true });
    for (const item of readdirSync(kk)) if (item !== 'scripts') symlinkSync(join(kk, item), join(driftRoot, item));
    writeFileSync(join(driftRoot, 'scripts/stale.ts'), '// intentionally stale sandbox');
    const refused = command(launch, drift, env, 5);
    if (!refused.includes('diverges from installed')) throw Error(refused.slice(-600));
    return {
        env,
        clean,
        runner: join(kk, 'scripts/kk-workflow-stages.ts'),
        install: { skills, tarball: sha(archive), driftRefused: true, probe: 'offline double' },
    };
}

function imageInfo(path: string, label: string, base: string) {
    const info = command(['/usr/bin/sips', '-g', 'pixelWidth', '-g', 'pixelHeight', path], base, {
        PATH: '/usr/bin:/bin',
    });
    return {
        label,
        path: relative(base, path),
        sha256: sha(path),
        width: Number(info.match(/pixelWidth: (\d+)/)?.[1]),
        height: Number(info.match(/pixelHeight: (\d+)/)?.[1]),
    };
}
type Image = ReturnType<typeof imageInfo>;
function controlArt(work: string, index: number, env: Record<string, string>) {
    // Explicit geometric placeholders exercise framing, never model fidelity.
    for (const [key, w, h] of [
        ['wide', 1344, 576],
        ['card', 768, 1024],
    ] as const) {
        const svg = join(work, `${key}.svg`);
        const y = h * (key === 'wide' ? 0.38 : 0.5);
        writeFileSync(
            svg,
            `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
 <rect width="${w}" height="${h}" fill="#142641"/>
 <circle cx="${w / 2}" cy="${y}" r="102" fill="none" stroke="#68CDD9" stroke-width="18"/>
 <rect x="${w / 2 - 53}" y="${y - 53}" width="106" height="106" rx="12" transform="rotate(${index * 13} ${w / 2} ${y})" fill="#FFB800"/>
 </svg>`,
        );
        command(['/usr/bin/sips', '-s', 'format', 'png', svg, '--out', join(work, `${key}.png`)], work, env);
    }
}
function replayCase(row: Edition, index: number, dir: string, setup: ReturnType<typeof prepare>) {
    const { date } = row;
    const work = join(dir, 'works', date);
    const calls = join(work, 'calls.jsonl');
    const env = { ...setup.env, EDITION: work, CALLS: calls, ART: work };
    const stage = (name: string, ...args: string[]) =>
        command([process.execPath, setup.runner, name, work, date, ...args], setup.clean, env);
    seed(work, row);
    controlArt(work, index, env);
    const scene = join(work, '23-cover', `${date}_07_scenes.json`);
    const pass = () => {
        const start = Date.now();
        const before = lines(calls).length;
        stage('daily-editorial-render', 'true', '3');
        stage('daily-cover', '', 'h3-local', 'h3');
        stage('daily-cover-normalize');
        stage('daily-xhs-render', '', '3', '', 'h3-local', 'h3', '', 'episode');
        stage('daily-bundle-variants');
        const layers = ['23-cover', '25-xhs'].flatMap((folder) => {
            const prefix = join(work, folder, 'review');
            const review = load(join(prefix, 'report.json'));
            const records = load(join(prefix, 'inventory.json')).layers as { key: string; path: string }[];
            return records.map(({ key, path }) => ({
                key,
                path,
                outcome: String(load(join(prefix, `${key}.receipt.json`)).outcome),
                admitted: review.accepted === true,
            }));
        });
        const variants = join(work, '30-variants');
        const files = readdirSync(variants).filter((name) => name.endsWith('.content.json'));
        const payload = files.map((name) => readFileSync(join(variants, name), 'utf8')).join('\n');
        if (!files.includes('article.content.json') || !files.includes('episode.content.json'))
            throw Error('lost text/audio');
        const invoked = lines(calls)
            .slice(before)
            .map((line) => JSON.parse(line));
        const coverAttached = payload.includes(join(work, '23-cover', `${date}_07_cover_cover.png`));
        const packaged = files.includes('cards.content.json');
        if (packaged !== existsSync(join(work, '25-xhs/cards.json'))) throw Error('manifest disagrees with variants');
        return {
            elapsedMs: Date.now() - start,
            calls: invoked.length,
            retries: invoked.filter((item) => item.repair).length,
            invoked,
            packaged,
            coverAttached,
            withheldLeak: layers.some((layer) => !layer.admitted && payload.includes(layer.path)),
            hashes: Object.fromEntries(layers.map((layer) => [layer.key, sha(layer.path)])),
            layers: layers.map((layer) => ({ ...layer, path: relative(dir, layer.path) })),
            variants: files,
        };
    };
    const initial = pass();
    const resume = pass();
    const images = resume.layers.map((layer) => imageInfo(join(dir, layer.path), layer.key, dir));
    const previous = join(repo, '.works/kk-news-generate', date);
    const oldFiles = [
        join(previous, '23-cover', `${date}_07_cover_cover.png`),
        join(previous, '25-xhs/cards', `card-${String(row.ordinal + 1).padStart(2, '0')}-xhs-card-01.png`),
    ];
    const baseline = oldFiles.flatMap((path, i) =>
        existsSync(path) ? [imageInfo(path, i ? 'prior-card' : 'prior-edition', dir)] : [],
    );
    return { ...row, planSha256: sha(scene), history: load(scene).history, initial, resume, images, baseline };
}
type Replay = ReturnType<typeof replayCase>;

function savedEvidence(dir: string) {
    const samples = [
        ['H3 original', 'test-0539-h3/cover-full.png'],
        ['H3 original card', 'test-0539-h3/card-xhs-card-01.png'],
        ['H3 centered', 'test-0539-h3/centered/cover-full.png'],
        ['Reframed cover', 'test-0542/cover-full.png'],
        ['Reframed square', 'test-0542/crop-podcast-site.png'],
        ['Reframed social', 'test-0542/social.jpg'],
        ['Recomposed card', 'test-0542/daily-news-card.png'],
        ['H3 fresh card', 'test-L5-real/card-daily-news-card-01.png'],
    ] as const;
    return samples.map(([label, file]) => {
        const path = join(repo, '.works/tmp', file);
        return existsSync(path) ? imageInfo(path, label, dir) : null;
    });
}
async function sheets(dir: string, rows: Replay[], saved: (Image | null)[]) {
    const browser = await chromium.launch({ headless: true });
    try {
        const page = await browser.newPage({ viewport: { width: 1680, height: 700 } });
        await page.route('**/*', (route) => route.abort());
        const image = (img?: Image | null) =>
            img
                ? `<figure><img src="data:image/${img.path.endsWith('.jpg') ? 'jpeg' : 'png'};base64,${readFileSync(resolve(dir, img.path)).toString('base64')}"><figcaption>${img.label} · ${img.width}×${img.height}</figcaption></figure>`
                : '<figure>Unavailable</figure>';
        const output: string[] = [];
        const shoot = async (file: string, title: string, body: string) => {
            await page.setContent(
                `<meta charset="utf-8"><style>body{background:#0b1424;color:white;font:19px system-ui;margin:32px}h1{font-size:32px;color:#63dce6}section{display:flex;gap:12px;align-items:center;border-top:1px solid #334865;padding:16px 0}figure{flex:1;margin:0;text-align:center}img{width:100%;height:240px;object-fit:contain}figcaption{font-size:15px;color:#bed0df}aside{width:220px}b{color:#ffd075}</style><h1>${title}</h1>${body}`,
            );
            await page.screenshot({ path: join(dir, file), fullPage: true });
            output.push(file);
        };
        const grid = (labels: string[]) =>
            rows
                .map(
                    (row) =>
                        `<section><aside><b>${row.date} · ${row.kind}</b><p>${row.headline}</p>Offline control</aside>${labels.map((label) => image([...row.images, ...row.baseline].find((item) => item.label === label))).join('')}</section>`,
                )
                .join('');
        await shoot(
            'covers.png',
            'Historical episode cover · offline layout controls (no model generation)',
            grid(['prior-edition', 'wide', 'square', 'wechat', 'social']),
        );
        await shoot(
            'cards.png',
            'Historical card · offline portrait controls (no visual approval)',
            grid(['prior-card', 'card-01-final', 'card-02-final', 'card-03-final']),
        );
        await shoot(
            'saved-h3.png',
            'Saved H3 samples and recompositions · December 12 only · hold',
            [0, 4]
                .map(
                    (start) =>
                        `<section>${saved
                            .slice(start, start + 4)
                            .map(image)
                            .join('')}</section>`,
                )
                .join(''),
        );
        return output;
    } finally {
        await browser.close();
    }
}

export async function replayDailyH3() {
    const start = Date.now();
    mkdirSync(scratch, { recursive: true });
    const dir = mkdtempSync(join(scratch, 'replay-'));
    const setup = prepare(dir);
    const rows = cases.map((row, index) => replayCase(row, index, dir, setup));
    const last = cases.at(-1);
    if (!last) throw Error('missing replay cases');
    const repeat = { ...last, date: '20261213' };
    const next = join(dir, 'works', repeat.date);
    seed(next, repeat);
    command(
        [process.execPath, setup.runner, 'daily-editorial-render', next, repeat.date, 'true', '3'],
        setup.clean,
        setup.env,
    );
    const duplicate = load(join(next, '23-cover', `${repeat.date}_07_scenes.json`)).scenes[0];
    const saved = savedEvidence(dir);
    const calls = rows.flatMap((row) => [...row.initial.invoked, ...row.resume.invoked]);
    const manifests = [
        'test-0539-h3/cover.json',
        'test-0539-h3/centered/cover.json',
        'test-0539-h3/card.json',
        'test-L5-real/card.json',
    ].map((file) => {
        const path = join(repo, '.works/tmp', file);
        const artifact = existsSync(path) ? load(path).metadata.images[0] : null;
        return {
            file,
            provider: artifact?.provider ?? 'missing',
            model: artifact?.model ?? 'missing',
            manifestSha256: artifact ? sha(path) : null,
        };
    });
    const summary = {
        install: setup.install,
        cases: rows,
        saved,
        manifests,
        rerun: 'bun run build && bun test apps/cli/tests/daily-h3-replay-0546.test.ts',
        repeatBlocked: duplicate.blocked && duplicate.reason === 'repeat-recent',
        sheets: await sheets(dir, rows, saved),
        elapsedMs: Date.now() - start,
        rollout: 'hold',
        liveCalls: calls.filter((call) => call.actual !== 'offline-double').length,
        forbiddenCalls: lines(join(dir, 'blocked.log')),
        reason: 'Offline fixtures only. Full per-edition H3 generation and visual review outstanding.',
    };
    save(join(dir, 'report.json'), summary);
    return { dir, summary };
}
