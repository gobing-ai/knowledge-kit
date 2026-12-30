import { describe, expect, it } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';
import {
    ARTWORK_STATUS_REL,
    artworkStatusMarkdown,
    buildArtworkStatusRecord,
    parseArtworkStatusText,
    readArtworkStatus,
    writeArtworkStatus,
} from '../src/artwork-status';
import { planPublishMatrix, runPublishMatrixBundle, sendPublishMatrix } from '../src/publish-matrix';
import { generateRunReport } from '../src/run-report';
import { captureOutput } from './capture';

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

function setupTier0WorkDir(modes: { podcast: 'live' | 'dummy'; surfdash: 'live' | 'dummy' }) {
    const root = mkdtempSync(join(tmpdir(), 'kk-tier0-cover-'));
    const workDir = join(root, 'work');
    mkdirSync(join(workDir, 'variants'), { recursive: true });
    mkdirSync(join(root, '.kk', 'publish-presets'), { recursive: true });

    const articleBody = JSON.stringify(
        {
            title: '每日AI乱炖 · 2026-11-21',
            body: '# 每日AI乱炖\n\n正文。\n',
            format: 'markdown',
            metadata: {
                runDate: '20261121',
                coverImage: '/tmp/local-cover.png',
                tags: ['ai-news', 'sub-category:ai-daily'],
                surfdash: {
                    locales: {
                        en: { title: 'Daily AI Stew · 2026-11-21', body: '# Daily AI Stew\n\nEnglish.\n' },
                        ja: { title: 'デイリーAIシチュー · 2026-11-21', body: '# デイリーAIシチュー\n\n日本語。\n' },
                    },
                },
            },
        },
        null,
        2,
    );
    const episodeBody = JSON.stringify(
        {
            title: '第261121期 · Meta',
            body: '播客正文。',
            format: 'markdown',
            metadata: { runDate: '20261121', coverImage: '/tmp/local-cover.png' },
        },
        null,
        2,
    );
    writeFileSync(join(workDir, 'variants', 'article.json'), articleBody);
    writeFileSync(join(workDir, 'variants', 'episode.json'), episodeBody);

    const bundle = {
        schemaVersion: 1,
        runId: 'gen-run-tier0',
        runDate: '2026-11-21',
        runs: [],
        episode: { title: '第261121期 · Meta' },
        variants: {
            article: { path: 'variants/article.json', sha256: sha256(articleBody) },
            episode: { path: 'variants/episode.json', sha256: sha256(episodeBody) },
        },
        safety: {
            status: 'pass',
            digest: sha256('article\nepisode'),
            variants: {
                article: sha256(articleBody),
                episode: sha256(episodeBody),
            },
        },
    };
    writeFileSync(
        join(root, '.kk', 'publish-presets', 'tier0-test.json'),
        JSON.stringify({
            schemaVersion: 1,
            name: 'tier0-test',
            targets: [
                {
                    plugin: 'podcast-pub',
                    operation: 'episode',
                    variant: 'episode',
                    tier: 0,
                    window: 'after-generate',
                    mode: modes.podcast,
                    required: true,
                },
                {
                    plugin: 'surfdash-pub',
                    operation: 'post',
                    variant: 'article',
                    tier: 0,
                    window: 'after-generate',
                    mode: modes.surfdash,
                    required: true,
                },
            ],
        }),
    );
    const bundlePath = join(workDir, 'bundle.json');
    writeFileSync(bundlePath, JSON.stringify(bundle, null, 2));
    return { root, workDir, bundlePath };
}

function flagArg(argv: readonly string[], name: string): string {
    const idx = argv.indexOf(name);
    return idx >= 0 && idx + 1 < argv.length ? (argv[idx + 1] ?? '') : '';
}

const ARTWORK_DATE = '2026-11-21';
const ARTWORK_RUN_DATE = '20261121';
const ARTWORK_PARENT = 'parent-0579';
const STAGE_RUNNER = join(import.meta.dir, '../../../plugins/kk/scripts/kk-workflow-stages.ts');

/** Run the real stage script as the workflow does (no source import into the CLI tsconfig). */
function runArtworkStage(workDir: string, cardsEnabled: string, coverEnabled: string): void {
    const result = spawnSync(
        'bun',
        [STAGE_RUNNER, 'daily-bundle-variants', workDir, ARTWORK_RUN_DATE, '', cardsEnabled, coverEnabled],
        { encoding: 'utf-8' },
    );
    if (result.status !== 0) throw new Error(`daily-bundle-variants failed: ${result.stderr || result.stdout}`);
}

/** One daily edition with a cover, social image and six ordered cards, plus pending first reviews. */
function seedArtworkEdition(
    options: {
        cards?: number;
        cardsEnabled?: 'true' | 'false';
        coverEnabled?: 'true' | 'false';
        pendingReview?: boolean;
    } = {},
): {
    root: string;
    workDir: string;
    cardCount: number;
    cleanup: () => void;
} {
    const root = mkdtempSync(join(tmpdir(), 'kk-artwork-0579-'));
    const workDir = join(root, 'work');
    const cardCount = options.cards ?? 6;
    for (const dir of [
        '21-plan',
        '22-article',
        '23-cover/review',
        '24-script',
        '25-xhs/cards',
        '25-xhs/review',
        '26-social',
        '31-publish',
        '4-publish',
        '4-safety-variants',
    ])
        mkdirSync(join(workDir, dir), { recursive: true });
    writeFileSync(
        join(workDir, '22-article', `${ARTWORK_RUN_DATE}_06_article_content.json`),
        JSON.stringify({
            title: '第261121期 · 测试标题',
            body: '# 每日AI乱炖\n\n正文。\n',
            format: 'markdown',
            metadata: {},
        }),
    );
    writeFileSync(
        join(workDir, '31-publish', `${ARTWORK_RUN_DATE}_13_publish-prep_content.json`),
        JSON.stringify({
            title: '第261121期 · 测试标题',
            body: '口播正文。',
            format: 'text',
            metadata: { audioFile: '/tmp/audio-0579.mp3' },
        }),
    );
    writeFileSync(
        join(workDir, '23-cover', `${ARTWORK_RUN_DATE}_07_cover-brief.json`),
        JSON.stringify({ subject: 'paper desk' }),
    );
    writeFileSync(join(workDir, '23-cover', `${ARTWORK_RUN_DATE}_07_cover_cover.png`), 'cover-bytes');
    writeFileSync(join(workDir, '23-cover', `${ARTWORK_RUN_DATE}_07_cover_social.jpg`), 'social-bytes');
    writeFileSync(join(workDir, '26-social', 'x.md'), 'promo copy');
    writeFileSync(
        join(workDir, '24-script', `${ARTWORK_RUN_DATE}_08_script-write_plan.json`),
        JSON.stringify({
            cover: { scene: 'paper desk' },
            cards: { title: '卡片', body: '摘要' },
            social: { short: 'promo' },
        }),
    );
    writeFileSync(
        join(workDir, '21-plan', `${ARTWORK_RUN_DATE}_05_script_identity.json`),
        JSON.stringify({
            version: 1,
            date: ARTWORK_RUN_DATE,
            issue: '261121',
            headline: '测试标题',
            title: '第261121期 · 测试标题',
            coverHeadline: '测试标题',
            supportingSourceIds: ['story-a'],
            status: 'frozen',
        }),
    );
    writeFileSync(join(workDir, '.review-policy.json'), JSON.stringify({ revision: 'rev-0579' }));
    if (cardCount > 0) {
        writeFileSync(
            join(workDir, '25-xhs', `${ARTWORK_RUN_DATE}_18_xhs_plan.json`),
            JSON.stringify({
                title: '卡片',
                body: '摘要',
                cards: Array.from({ length: cardCount }, (_, i) => ({
                    role: i === 0 ? 'cover' : 'content',
                    copy: `card ${i + 1}`,
                    points: ['p'],
                })),
            }),
        );
        writeFileSync(
            join(workDir, '25-xhs', 'cards.json'),
            JSON.stringify({
                cards: Array.from({ length: cardCount }, (_, i) => {
                    const index = String(i + 1).padStart(2, '0');
                    const path = join(workDir, '25-xhs', 'cards', `card-${index}.png`);
                    writeFileSync(path, `card-bytes-${index}`);
                    return { index, copy: `卡片 ${i + 1}`, imagePath: path, status: 'rendered' };
                }),
            }),
        );
        writeFileSync(
            join(workDir, '25-xhs', 'content.json'),
            JSON.stringify({ title: '卡片', body: '摘要', format: 'text', metadata: { images: [] } }),
        );
    }
    if (options.pendingReview !== false) {
        writeFileSync(
            join(workDir, '23-cover', 'review', 'inventory.json'),
            JSON.stringify({ version: 1, date: ARTWORK_RUN_DATE, group: 'cover', layers: [], bindings: {} }),
        );
        writeFileSync(
            join(workDir, '25-xhs', 'review', 'inventory.json'),
            JSON.stringify({ version: 1, date: ARTWORK_RUN_DATE, group: 'cards', layers: [], bindings: {} }),
        );
    }
    // A preset target pair so a frozen bundle plans/sends under the existing channel policy.
    mkdirSync(join(root, '.kk', 'publish-presets'), { recursive: true });
    writeFileSync(
        join(root, '.kk', 'publish-presets', 'tier0-test.json'),
        JSON.stringify({
            schemaVersion: 1,
            name: 'tier0-test',
            targets: [
                {
                    plugin: 'podcast-pub',
                    operation: 'episode',
                    variant: 'episode',
                    tier: 0,
                    window: 'after-generate',
                    mode: 'live',
                    required: true,
                },
                {
                    plugin: 'surfdash-pub',
                    operation: 'post',
                    variant: 'article',
                    tier: 0,
                    window: 'after-generate',
                    mode: 'live',
                    required: true,
                },
            ],
        }),
    );
    return {
        root,
        workDir,
        cardCount,
        cleanup: () => rmSync(root, { recursive: true, force: true }),
    };
}

/** Write passing final-variant safety evidence over the variants `dailyBundleVariants` emitted. */
function writeSafety(workDir: string, status: 'pass' | 'block' = 'pass'): void {
    const variantsDir = join(workDir, '30-variants');
    const variants: Record<string, string> = {};
    for (const file of readdirSync(variantsDir)
        .filter((name) => name.endsWith('.content.json'))
        .sort()) {
        const key = file.replace(/\.content\.json$/, '').replaceAll('_', ':');
        variants[key] = sha256(readFileSync(join(variantsDir, file), 'utf-8'));
    }
    writeFileSync(
        join(workDir, '4-safety-variants', 'safety.json'),
        JSON.stringify({ status, digest: sha256(JSON.stringify(variants)), excludedPlatforms: [], variants }),
    );
}

/** Write the tiny `news-report-gen` fixture plugin for `generateRunReport`'s success branch. */
function seedReportPlugin(root: string): string {
    const plugins = join(root, 'plugins');
    const pluginDir = join(plugins, 'generations', 'news-report-gen');
    mkdirSync(pluginDir, { recursive: true });
    writeFileSync(
        join(pluginDir, 'plugin.json'),
        JSON.stringify({ name: 'news-report-gen', kind: 'generator', entry: './index.ts', version: '1.0.0' }),
    );
    writeFileSync(
        join(pluginDir, 'index.ts'),
        "const out = process.argv[process.argv.indexOf('--out') + 1] ?? '';\nawait Bun.write(out, JSON.stringify({ body: '# Daily run report\\n\\nbody' }));\n",
    );
    return plugins;
}

describe('publish-matrix Tier 0 podcast-pub cover & URL threading', () => {
    it('injects real podcast-pub imageUrl and url into surfdash-pub payload in Tier 0', async () => {
        const fx = setupTier0WorkDir({ podcast: 'live', surfdash: 'live' });
        const out = captureOutput();
        try {
            const planned = await planPublishMatrix(
                [fx.workDir, '--window', 'after-generate', '--preset', 'tier0-test', '--bundle', fx.bundlePath],
                { projectRoot: fx.root },
            );
            expect(planned).toBe(0);

            const seenPayloads: Array<{ plugin: string; payload: Record<string, unknown> }> = [];
            const sent = await sendPublishMatrix([fx.workDir, '--window', 'after-generate'], {
                dispatch: async (argv) => {
                    const plugin = flagArg(argv, '--target');
                    const payloadPath = flagArg(argv, '--content');
                    const aggPath = flagArg(argv, '--out');
                    const parsed = JSON.parse(readFileSync(payloadPath, 'utf-8')) as Record<string, unknown>;
                    seenPayloads.push({ plugin, payload: parsed });
                    if (plugin === 'podcast-pub') {
                        writeFileSync(
                            aggPath,
                            JSON.stringify({
                                ok: true,
                                summary: { total: 1, succeeded: 1, failed: 0, skipped: 0 },
                                targets: [
                                    {
                                        target: 'podcast-pub',
                                        ok: true,
                                        status: 'published',
                                        url: 'https://podcast.salty.vip/i/daily-ai-2026-11-21/',
                                        metadata: {
                                            imageUrl:
                                                'https://podcast-media.salty.vip/production/images/item-8811650ef5638a6d01cbe6881d8ead7c.png',
                                        },
                                    },
                                ],
                            }),
                        );
                        return 0;
                    }
                    writeFileSync(
                        aggPath,
                        JSON.stringify({
                            ok: true,
                            summary: { total: 1, succeeded: 1, failed: 0, skipped: 0 },
                            targets: [
                                {
                                    target: 'surfdash-pub',
                                    ok: true,
                                    status: 'published',
                                    url: 'https://surfing.example/p',
                                },
                            ],
                        }),
                    );
                    return 0;
                },
            });
            expect(sent).toBe(0);
            const sd = seenPayloads.find((p) => p.plugin === 'surfdash-pub');
            expect(sd).toBeDefined();
            const meta = (sd?.payload.metadata ?? {}) as Record<string, unknown>;
            expect(meta.coverImage).toBe(
                'https://podcast-media.salty.vip/production/images/item-8811650ef5638a6d01cbe6881d8ead7c.png',
            );
            expect(meta.podcastUrl).toBe('https://podcast.salty.vip/i/daily-ai-2026-11-21/');
            expect(
                existsSync(join(fx.workDir, '4-publish', 'payloads', 'content.surfdash-pub.post.resolved.json')),
            ).toBe(true);

            // Replaying the same window skips cleanly without re-dispatching or reconciliation drift.
            let replayCalls = 0;
            const replay = await sendPublishMatrix([fx.workDir, '--window', 'after-generate'], {
                dispatch: async () => {
                    replayCalls += 1;
                    return 0;
                },
            });
            expect(replay).toBe(0);
            expect(replayCalls).toBe(0);
        } finally {
            out.restore();
            rmSync(fx.root, { recursive: true, force: true });
        }
    });

    it('does not inject from dummy podcast-pub receipts and keeps original local coverImage fallback', async () => {
        const fx = setupTier0WorkDir({ podcast: 'dummy', surfdash: 'live' });
        const out = captureOutput();
        try {
            expect(
                await planPublishMatrix(
                    [fx.workDir, '--window', 'after-generate', '--preset', 'tier0-test', '--bundle', fx.bundlePath],
                    { projectRoot: fx.root },
                ),
            ).toBe(0);

            let sdMeta: Record<string, unknown> = {};
            expect(
                await sendPublishMatrix([fx.workDir, '--window', 'after-generate'], {
                    dispatch: async (argv) => {
                        const plugin = flagArg(argv, '--target');
                        const payloadPath = flagArg(argv, '--content');
                        const aggPath = flagArg(argv, '--out');
                        const parsed = JSON.parse(readFileSync(payloadPath, 'utf-8')) as Record<string, unknown>;
                        sdMeta = (parsed.metadata ?? {}) as Record<string, unknown>;
                        writeFileSync(
                            aggPath,
                            JSON.stringify({
                                ok: true,
                                summary: { total: 1, succeeded: 1, failed: 0, skipped: 0 },
                                targets: [
                                    { target: plugin, ok: true, status: 'published', url: 'https://surfing.example/p' },
                                ],
                            }),
                        );
                        return 0;
                    },
                }),
            ).toBe(0);
            expect(sdMeta.coverImage).toBe('/tmp/local-cover.png');
            expect(sdMeta.podcastUrl).toBeUndefined();
        } finally {
            out.restore();
            rmSync(fx.root, { recursive: true, force: true });
        }
    });
});

describe('0579 artwork delivery status — partial until verified', () => {
    it('ships only accepted assets when cover, social and six cards are pending, freezes the separate partial record, publishes audio, and reports partial through CLI output', async () => {
        const fx = seedArtworkEdition({ cards: 6 });
        const out = captureOutput();
        try {
            runArtworkStage(fx.workDir, 'true', 'true');
            const variantsDir = join(fx.workDir, '30-variants');
            expect(existsSync(join(variantsDir, 'cards.content.json'))).toBe(false);
            const episodeJson = readFileSync(join(variantsDir, 'episode.content.json'), 'utf-8');
            const articleJson = readFileSync(join(variantsDir, 'article.content.json'), 'utf-8');
            const evidence = JSON.parse(readFileSync(join(variantsDir, 'artwork.json'), 'utf-8')) as {
                intent: { cover: boolean; social: boolean; cards: string[] };
                assets: { group: string; key: string; accepted: boolean; reason?: string; sha256?: string }[];
            };
            expect(evidence.intent).toEqual({
                cover: true,
                social: true,
                cards: ['card-01', 'card-02', 'card-03', 'card-04', 'card-05', 'card-06'],
            });
            expect(evidence.assets.map((asset) => asset.key)).toEqual([
                'cover',
                'social',
                'card-01',
                'card-02',
                'card-03',
                'card-04',
                'card-05',
                'card-06',
            ]);
            for (const asset of evidence.assets) {
                expect(asset.accepted).toBe(false);
                expect(asset.reason).toBe('pending');
                expect(asset.sha256).toMatch(/^[0-9a-f]{64}$/);
            }
            // Withheld artwork never leaks into the frozen variant payloads.
            expect(episodeJson).not.toContain('cover-bytes');
            expect(episodeJson).not.toContain('card-bytes');
            expect(episodeJson).not.toContain('socialImage');
            expect(JSON.parse(episodeJson).metadata?.podcast?.cards).toBeUndefined();
            expect(JSON.parse(articleJson).metadata?.coverImage).toBeUndefined();

            writeSafety(fx.workDir, 'pass');
            expect(
                await runPublishMatrixBundle([fx.workDir, '--run-date', ARTWORK_DATE, '--run-id', ARTWORK_PARENT]),
            ).toBe(0);
            const bundleText = readFileSync(join(fx.workDir, 'bundle.json'), 'utf-8');
            expect(bundleText).not.toContain('23-cover');
            expect(bundleText).not.toContain('25-xhs');
            const record = JSON.parse(readFileSync(join(fx.workDir, ARTWORK_STATUS_REL), 'utf-8')) as {
                schemaVersion: number;
                parentRunId: string;
                bundleDigest: string;
                reviewerRevision: string;
                deliveryIdentity: { episodeIdentity: { title: string; supportingSourceIds: string[] } };
                intent: { cover: boolean; social: boolean; cards: string[] };
                assets: { accepted: boolean; reason?: string }[];
                state: string;
                nextAction: string;
                attempt: number;
                maxAttempts: number;
                dueAt: string | null;
                updatedAt: string;
            };
            expect(record.schemaVersion).toBe(1);
            expect(record.parentRunId).toBe(ARTWORK_PARENT);
            expect(record.bundleDigest).toBe(sha256(bundleText));
            expect(record.reviewerRevision).toBe('rev-0579');
            expect(record.deliveryIdentity.episodeIdentity).toMatchObject({
                title: '第261121期 · 测试标题',
                supportingSourceIds: ['story-a'],
            });
            expect(record.intent.cards).toHaveLength(6);
            expect(record.assets).toHaveLength(8);
            expect(record.assets.every((asset) => !asset.accepted && asset.reason === 'pending')).toBe(true);
            expect(record.state).toBe('partial');
            expect(record.nextAction).toBe('reconcile-artwork');
            expect(record.attempt).toBe(0);
            expect(record.maxAttempts).toBe(3);
            expect(record.dueAt).not.toBeNull();
            expect(Date.parse(record.dueAt ?? '')).toBeGreaterThan(Date.parse(record.updatedAt));

            // Audio still publishes under the existing live channel policy; only accepted assets ship.
            expect(
                await planPublishMatrix(
                    [
                        fx.workDir,
                        '--window',
                        'after-generate',
                        '--preset',
                        'tier0-test',
                        '--bundle',
                        join(fx.workDir, 'bundle.json'),
                    ],
                    { projectRoot: fx.root },
                ),
            ).toBe(0);
            const sentPayloads: Array<{ plugin: string; text: string }> = [];
            expect(
                await sendPublishMatrix([fx.workDir, '--window', 'after-generate'], {
                    dispatch: async (argv) => {
                        const plugin = flagArg(argv, '--target');
                        const payloadPath = flagArg(argv, '--content');
                        const aggPath = flagArg(argv, '--out');
                        sentPayloads.push({ plugin, text: readFileSync(payloadPath, 'utf-8') });
                        writeFileSync(
                            aggPath,
                            JSON.stringify({
                                ok: true,
                                summary: { total: 1, succeeded: 1, failed: 0, skipped: 0 },
                                targets: [
                                    {
                                        target: plugin,
                                        ok: true,
                                        status: 'published',
                                        url: `https://example.test/${plugin}`,
                                        metadata:
                                            plugin === 'podcast-pub'
                                                ? { imageUrl: 'https://cdn.example.test/cover.png' }
                                                : {},
                                    },
                                ],
                            }),
                        );
                        return 0;
                    },
                }),
            ).toBe(0);
            const podcastPayload = sentPayloads.find((entry) => entry.plugin === 'podcast-pub');
            expect(podcastPayload).toBeDefined();
            expect(podcastPayload?.text).not.toContain('cover-bytes');
            expect(podcastPayload?.text).not.toContain('card-bytes');
            expect(JSON.parse(podcastPayload?.text ?? '{}').metadata).not.toHaveProperty('cards');

            // `kk news report` exposes the same partial state with reasons, next action, age and retry.
            const plugins = seedReportPlugin(fx.root);
            const pool = join(fx.workDir, '10-collect', 'pool.json');
            const candidates = join(
                fx.workDir,
                '21-plan',
                `${ARTWORK_RUN_DATE}_04_quality-control-content_candidates.json`,
            );
            mkdirSync(join(fx.workDir, '10-collect'), { recursive: true });
            const doc = { id: 'a', title: 'a', body: 'body', metadata: { source: 'fixture' } };
            writeFileSync(pool, JSON.stringify([doc]));
            writeFileSync(candidates, JSON.stringify({ metadata: { docs: [doc] } }));
            const report = await generateRunReport({
                workDir: fx.workDir,
                runDate: ARTWORK_RUN_DATE,
                pool,
                candidates,
                pluginsPath: plugins,
            });
            expect(report.artwork.state).toBe('partial');
            expect(report.artwork.retryState).toBe('retryable');
            expect(report.artwork.nextAction).toBe('reconcile-artwork');
            expect(report.artwork.reasons).toHaveLength(8);
            expect(report.artwork.reasons[0]).toEqual({ group: 'cover', asset: 'cover', reason: 'pending' });
            expect(report.artwork.attempt).toBe(0);
            expect(report.artwork.maxAttempts).toBe(3);
            expect(report.artwork.ageMs).not.toBeNull();
            expect(report.artwork.dueAt).toBe(record.dueAt);
            expect(report.artwork.deliveryIdentity?.episodeIdentity?.title).toBe('第261121期 · 测试标题');
            const markdown = readFileSync(report.report, 'utf-8');
            expect(markdown).toContain('## Artwork');
            expect(markdown).toContain('state: partial');
            expect(markdown).toContain('next action: reconcile-artwork');
            expect(markdown).toContain('retry: retryable (attempt 0/3)');
            expect(markdown).toContain('withheld cover/cover: pending');
            expect(markdown).toContain('withheld cards/card-06: pending');

            // Once verified, the cached report body is updated in place: partial is never sticky.
            writeFileSync(
                join(fx.workDir, ARTWORK_STATUS_REL),
                JSON.stringify({
                    ...record,
                    assets: record.assets.map((asset) => ({ ...asset, accepted: true, reason: undefined })),
                    state: 'complete',
                    nextAction: 'none',
                    dueAt: null,
                    updatedAt: new Date().toISOString(),
                }),
            );
            const verified = await generateRunReport({
                workDir: fx.workDir,
                runDate: ARTWORK_RUN_DATE,
                pool,
                candidates,
                pluginsPath: plugins,
            });
            expect(verified.cached).toBe(true);
            expect(verified.artwork.state).toBe('complete');
            expect(verified.artwork.retryState).toBe('none');
            expect(verified.artwork.reasons).toEqual([]);
            const verifiedMarkdown = readFileSync(verified.report, 'utf-8');
            expect(verifiedMarkdown).toContain('state: complete');
            expect(verifiedMarkdown).toContain('withheld: none');
            expect(verifiedMarkdown.split('## Artwork')).toHaveLength(2);
        } finally {
            out.restore();
            fx.cleanup();
        }
    });

    it('treats zero requested cards as a complete edition, not partial', async () => {
        const fx = seedArtworkEdition({ cards: 0, cardsEnabled: 'false', pendingReview: false });
        const out = captureOutput();
        try {
            runArtworkStage(fx.workDir, 'false', 'true');
            const evidence = JSON.parse(readFileSync(join(fx.workDir, '30-variants', 'artwork.json'), 'utf-8')) as {
                intent: { cover: boolean; social: boolean; cards: string[] };
                assets: { group: string; key: string; accepted: boolean }[];
            };
            expect(evidence.intent.cards).toEqual([]);
            expect(evidence.assets.map((asset) => `${asset.group}/${asset.key}`)).toEqual([
                'cover/cover',
                'social/social',
            ]);
            expect(evidence.assets.every((asset) => asset.accepted)).toBe(true);
            writeSafety(fx.workDir, 'pass');
            expect(
                await runPublishMatrixBundle([fx.workDir, '--run-date', ARTWORK_DATE, '--run-id', ARTWORK_PARENT]),
            ).toBe(0);
            const record = JSON.parse(readFileSync(join(fx.workDir, ARTWORK_STATUS_REL), 'utf-8')) as {
                intent: { cover: boolean; social: boolean; cards: string[] };
                state: string;
                nextAction: string;
                dueAt: string | null;
                assets: { accepted: boolean }[];
            };
            expect(record.intent.cards).toEqual([]);
            expect(record.assets).toHaveLength(2);
            expect(record.assets.every((asset) => asset.accepted)).toBe(true);
            expect(record.state).toBe('complete');
            expect(record.nextAction).toBe('none');
            expect(record.dueAt).toBeNull();
            const plugins = seedReportPlugin(fx.root);
            const pool = join(fx.workDir, '10-collect', 'pool.json');
            const candidates = join(
                fx.workDir,
                '21-plan',
                `${ARTWORK_RUN_DATE}_04_quality-control-content_candidates.json`,
            );
            mkdirSync(join(fx.workDir, '10-collect'), { recursive: true });
            const doc = { id: 'a', title: 'a', body: 'body', metadata: { source: 'fixture' } };
            writeFileSync(pool, JSON.stringify([doc]));
            writeFileSync(candidates, JSON.stringify({ metadata: { docs: [doc] } }));
            const report = await generateRunReport({
                workDir: fx.workDir,
                runDate: ARTWORK_RUN_DATE,
                pool,
                candidates,
                pluginsPath: plugins,
            });
            expect(report.artwork.state).toBe('complete');
            expect(report.artwork.retryState).toBe('none');
            expect(report.artwork.reasons).toEqual([]);
            expect(report.artwork.requested.cards).toBe(0);
            expect(readFileSync(report.report, 'utf-8')).toContain('state: complete');
        } finally {
            out.restore();
            fx.cleanup();
        }
    });

    it('refuses a malformed artwork snapshot at freeze instead of inventing a status', async () => {
        const fx = seedArtworkEdition({ cards: 0, cardsEnabled: 'false', pendingReview: false });
        const out = captureOutput();
        try {
            mkdirSync(join(fx.workDir, '30-variants'), { recursive: true });
            const articleJson = JSON.stringify({ title: 't', body: 'body', format: 'markdown' });
            writeFileSync(join(fx.workDir, '30-variants', 'article.content.json'), articleJson);
            writeFileSync(
                join(fx.workDir, '30-variants', 'artwork.json'),
                JSON.stringify({
                    version: 1,
                    files: {},
                    variants: { article: sha256(articleJson) },
                    runDate: ARTWORK_DATE,
                    reviewerRevision: null,
                    deliveryIdentity: null,
                    intent: {},
                    assets: [],
                }),
            );
            expect(
                await runPublishMatrixBundle([fx.workDir, '--run-date', ARTWORK_DATE, '--run-id', ARTWORK_PARENT]),
            ).toBe(1);
            expect(out.readErr()).toContain('daily artwork snapshot malformed');
            expect(existsSync(join(fx.workDir, 'bundle.json'))).toBe(false);
        } finally {
            out.restore();
            fx.cleanup();
        }
    });

    it('keeps unsafe audio blocked even while artwork status is partial', async () => {
        const fx = seedArtworkEdition({ cards: 6 });
        const out = captureOutput();
        try {
            runArtworkStage(fx.workDir, 'true', 'true');
            writeSafety(fx.workDir, 'block');
            expect(
                await runPublishMatrixBundle([fx.workDir, '--run-date', ARTWORK_DATE, '--run-id', ARTWORK_PARENT]),
            ).toBe(1);
            expect(existsSync(join(fx.workDir, 'bundle.json'))).toBe(false);
            expect(existsSync(join(fx.workDir, ARTWORK_STATUS_REL))).toBe(false);
            expect(
                await planPublishMatrix(
                    [
                        fx.workDir,
                        '--window',
                        'after-generate',
                        '--preset',
                        'tier0-test',
                        '--bundle',
                        join(fx.workDir, 'bundle.json'),
                    ],
                    { projectRoot: fx.root },
                ),
            ).not.toBe(0);
        } finally {
            out.restore();
            fx.cleanup();
        }
    });
});

describe('0579 artwork status — retry states, legacy unknown and snapshot helpers', () => {
    it('classifies partial, verifying, complete, exhausted and malformed or legacy records', () => {
        const snapshot = {
            runDate: ARTWORK_DATE,
            reviewerRevision: null,
            deliveryIdentity: { runDate: ARTWORK_DATE, episodeIdentity: null },
            intent: { cover: true, social: false, cards: [] },
            assets: [
                { group: 'cover' as const, key: 'cover', path: '23-cover/c.png', accepted: false, reason: 'pending' },
            ],
        };
        const base = buildArtworkStatusRecord({
            snapshot,
            parentRunId: ARTWORK_PARENT,
            bundleDigest: 'd'.repeat(64),
            now: 1_000_000,
        });
        expect(base.dueAt).toBe(new Date(1_000_000 + 15 * 60_000).toISOString());
        const exhausted = buildArtworkStatusRecord({
            snapshot,
            parentRunId: ARTWORK_PARENT,
            bundleDigest: 'd'.repeat(64),
            now: 1_000_000,
            attempt: 3,
        });
        expect(exhausted.state).toBe('exhausted');
        expect(exhausted.nextAction).toBe('operator-action');

        const verifying = parseArtworkStatusText(
            JSON.stringify({ ...base, state: 'verifying' }),
            1_000_000 + 42_000,
        ).view;
        expect(verifying).toMatchObject({
            state: 'verifying',
            nextAction: 'verify-artwork',
            retryState: 'retryable',
            ageMs: 42_000,
            source: 'record',
        });
        const exhaustedView = parseArtworkStatusText(JSON.stringify(exhausted), 1_000_000).view;
        expect(exhaustedView).toMatchObject({
            state: 'exhausted',
            nextAction: 'operator-action',
            retryState: 'exhausted',
            dueAt: null,
        });
        const complete = parseArtworkStatusText(
            JSON.stringify({
                ...base,
                assets: [{ ...base.assets[0], accepted: true, reason: undefined }],
                state: 'complete',
                dueAt: null,
                updatedAt: 'not-a-date',
            }),
            2_000_000,
        ).view;
        expect(complete).toMatchObject({
            state: 'complete',
            nextAction: 'none',
            retryState: 'none',
            ageMs: null,
            reasons: [],
            reason: null,
        });
        const noReason = parseArtworkStatusText(
            JSON.stringify({
                ...base,
                assets: [{ group: 'cards', key: 'card-01', path: '25-xhs/c.png', accepted: false }],
                state: 'partial',
                attempt: 0,
            }),
            1_000_000,
        ).view;
        expect(noReason.reasons[0]).toEqual({ group: 'cards', asset: 'card-01', reason: 'pending' });
        const identity = parseArtworkStatusText(
            JSON.stringify({
                ...base,
                deliveryIdentity: {
                    runDate: ARTWORK_DATE,
                    episodeIdentity: {
                        version: 1,
                        date: ARTWORK_RUN_DATE,
                        issue: '261121',
                        headline: 'h',
                        title: 't',
                        coverHeadline: 'c',
                        supportingSourceIds: ['a', 2],
                        status: 'frozen',
                    },
                },
            }),
            1_000_000,
        ).view;
        expect(identity.deliveryIdentity?.episodeIdentity).toMatchObject({
            title: 't',
            supportingSourceIds: ['a'],
            status: 'frozen',
        });
        const nullIdentity = parseArtworkStatusText(
            JSON.stringify({ ...base, deliveryIdentity: { runDate: ARTWORK_DATE, episodeIdentity: null } }),
            1_000_000,
        ).view;
        expect(nullIdentity.deliveryIdentity).toEqual({ runDate: ARTWORK_DATE, episodeIdentity: null });
        const looseIdentity = parseArtworkStatusText(
            JSON.stringify({
                ...base,
                deliveryIdentity: { runDate: ARTWORK_DATE, episodeIdentity: { version: 1, supportingSourceIds: 'x' } },
            }),
            1_000_000,
        ).view;
        expect(looseIdentity.deliveryIdentity?.episodeIdentity).toMatchObject({
            date: '',
            issue: '',
            status: 'unknown',
        });

        const missing = parseArtworkStatusText(undefined, 1_000_000).view;
        expect(missing).toMatchObject({
            state: 'unknown',
            source: 'missing',
            nextAction: 'none',
            retryState: 'unknown',
        });
        expect(artworkStatusMarkdown(missing).join('\n')).toContain('missing legacy record');
        const invalidJson = parseArtworkStatusText('{not json', 1_000_000);
        expect(invalidJson.invalid).toBe(true);
        expect(invalidJson.view).toMatchObject({ state: 'unknown', source: 'invalid' });
        const invalidShape = parseArtworkStatusText(JSON.stringify({ schemaVersion: 1 }), 1_000_000);
        expect(invalidShape.invalid).toBe(true);
        expect(artworkStatusMarkdown(invalidShape.view).join('\n')).toContain('invalid record');
        const partialMarkdown = artworkStatusMarkdown(
            parseArtworkStatusText(JSON.stringify(base), 1_000_000).view,
        ).join('\n');
        expect(partialMarkdown).toContain('state: partial');
        expect(partialMarkdown).toContain('withheld cover/cover: pending');
    });

    it('reads, writes atomically and reports an unreadable record as unknown', async () => {
        const fx = seedArtworkEdition({ cards: 0, cardsEnabled: 'false', pendingReview: false });
        const fs = createNodeFileSystem();
        try {
            const missing = await readArtworkStatus(fs, fx.workDir, 1_000_000);
            expect(missing.source).toBe('missing');
            const snapshot = {
                runDate: ARTWORK_DATE,
                reviewerRevision: null,
                deliveryIdentity: null,
                intent: { cover: false, social: false, cards: [] },
                assets: [],
            };
            const record = buildArtworkStatusRecord({
                snapshot,
                parentRunId: ARTWORK_PARENT,
                bundleDigest: 'e'.repeat(64),
                now: 1_000_000,
            });
            expect(record.state).toBe('complete');
            expect(
                artworkStatusMarkdown(parseArtworkStatusText(JSON.stringify(record), 1_000_000).view).join('\n'),
            ).toContain('withheld: none');
            await writeArtworkStatus(fs, fx.workDir, record);
            const loaded = await readArtworkStatus(fs, fx.workDir, 1_000_000);
            expect(loaded).toMatchObject({ state: 'complete', source: 'record', bundleDigest: 'e'.repeat(64) });
            const malformed = join(fx.workDir, ARTWORK_STATUS_REL);
            rmSync(malformed, { force: true });
            mkdirSync(malformed, { recursive: true });
            const unreadable = await readArtworkStatus(fs, fx.workDir, 1_000_000);
            expect(unreadable).toMatchObject({ state: 'unknown', source: 'invalid' });
        } finally {
            fx.cleanup();
        }
    });
});
