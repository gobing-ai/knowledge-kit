import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { reviewWithGemini, runGeminiReview } from '../scripts/daily-gemini-review';
import {
    inspectReviewLedger,
    knownUsageCostUsd,
    ReviewLedger,
    reviewCostBound,
    reviewDecisionKey,
} from '../scripts/daily-review-ledger';
import { dailyBundleVariants } from '../scripts/daily-stages';
import { inspectArtwork, type ReviewLayer, refreshReviews, reviewArtwork } from '../scripts/daily-visual-review';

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

const date = '20260101';
const root = resolve(import.meta.dir, '../../../.works/tmp/test-0544');
mkdirSync(root, { recursive: true });
const fixture = () => {
    const dir = mkdtempSync(join(root, 'review-'));
    for (const sub of ['22-article', '23-cover', '25-xhs', '31-publish']) mkdirSync(join(dir, sub));
    const cover = join(dir, '23-cover', `${date}_07_cover_cover.png`);
    writeFileSync(
        join(dir, '22-article', `${date}_06_article_content.json`),
        JSON.stringify({ title: '标题', body: '正文', format: 'markdown', metadata: { coverImage: cover } }),
    );
    writeFileSync(
        join(dir, '31-publish', `${date}_13_publish-prep_content.json`),
        JSON.stringify({
            title: '标题',
            body: '介绍',
            format: 'text',
            metadata: { audioFile: '/tmp/audio.mp3', coverImage: cover },
            options: { coverPath: cover },
        }),
    );
    const png = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+nmz8AAAAASUVORK5CYII=',
        'base64',
    );
    writeFileSync(cover, png);
    const layers = ['raw', 'wide', 'square', 'wechat', 'social'].map((key) => {
        const path = key === 'wide' ? cover : join(dir, '23-cover', `${key}.png`);
        copyFileSync(cover, path);
        return { key, path, context: { subject: 'filmstrip', headline: '标题' } };
    });
    return { dir, cover, layers };
};
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const fake = join(root, `review-${process.pid}`);
writeFileSync(
    fake,
    `#!/usr/bin/env bun
const r=await Bun.stdin.json();
const bytes=await Bun.file(r.path).bytes();
if(!bytes.length)process.exit(2);
const defect=bytes.at(-1)===42;
console.log(JSON.stringify({inputDigest:r.inputDigest,reviewer:'fixture-pixel-probe',version:'1',outcome:defect?'rejected':'accepted',checks:r.checks.map(name=>({name,result:defect?'fail':'pass',observed:defect?'extra mark on test strip':'clean fixture strip',region:[0,0,1,1],reason:defect?'unexpected-lettering':'clear'}))}));
`,
    { mode: 0o755 },
);

test('0544: unavailable, malformed and ambiguous reviews withhold stale artwork, leaving text and audio', () => {
    const { dir, layers, cover } = fixture();
    expect(reviewArtwork(dir, date, 'cover', layers, '').accepted).toBe(false);
    const prefix = join(dir, '23-cover/review/raw');
    expect(read(`${prefix}.receipt.json`).outcome).toBe('pending');
    const request = read(`${prefix}.request.json`);
    writeFileSync(`${prefix}.decision.json`, '{broken');
    expect(refreshReviews(dir, date, '').some((group) => group.accepted)).toBe(false);
    writeFileSync(
        `${prefix}.decision.json`,
        JSON.stringify({
            inputDigest: request.inputDigest,
            reviewer: 'local',
            version: '1',
            outcome: 'accepted',
            checks: [],
        }),
    );
    refreshReviews(dir, date, '');
    expect(read(`${prefix}.receipt.json`).outcome).toBe('pending');
    dailyBundleVariants([dir, date]);
    const episode = read(join(dir, '30-variants/episode.content.json'));
    expect(episode.metadata.audioFile).toBe('/tmp/audio.mp3');
    expect(JSON.stringify(episode)).not.toContain(cover);
    expect(JSON.stringify(read(join(dir, '30-variants/article.content.json')))).not.toContain(cover);
});
test('0544: approved bytes enter variants, replacement invalidates review and defective raw is rejected', () => {
    const { dir, layers, cover } = fixture();
    expect(reviewArtwork(dir, date, 'cover', layers, fake).accepted).toBe(true);
    dailyBundleVariants([dir, date]);
    expect(read(join(dir, '30-variants/article.content.json')).metadata.coverImage).toBe(cover);
    expect(existsSync(join(dir, '30-variants/artwork.json'))).toBe(true);
    writeFileSync(cover, 'changed');
    expect(inspectArtwork(dir, date, 'cover').accepted).toBe(false);
    dailyBundleVariants([dir, date]);
    expect(read(join(dir, '30-variants/article.content.json')).metadata.coverImage).toBeUndefined();
    const raw = join(dir, '23-cover/raw.png');
    writeFileSync(raw, Buffer.concat([readFileSync(raw), Buffer.from([42])]));
    expect(reviewArtwork(dir, date, 'cover', layers, fake).accepted).toBe(false);
    expect(read(join(dir, '23-cover/review/raw.receipt.json')).outcome).toBe('rejected');
});
test('0544: older H3 card manifests cannot supply the podcast, Jike or XHS without review', () => {
    const { dir, cover } = fixture();
    writeFileSync(
        join(dir, '25-xhs/content.json'),
        JSON.stringify({ title: '卡片', body: '文字', metadata: { images: [{ path: cover, provider: 'h3-local' }] } }),
    );
    writeFileSync(
        join(dir, '25-xhs/cards.json'),
        JSON.stringify({ cards: [{ index: '01', copy: '标题', imagePath: cover }] }),
    );
    dailyBundleVariants([dir, date]);
    expect(existsSync(join(dir, '30-variants/cards.content.json'))).toBe(false);
    expect(read(join(dir, '30-variants/episode.content.json')).metadata.podcast?.cards).toBeUndefined();
});

test('0544: deck and inline figure decisions are independent and altered review requests invalidate acceptance', () => {
    const { dir, layers } = fixture();
    const cards = layers.slice(0, 2).map((layer, i) => ({ ...layer, key: i === 0 ? 'card-01-raw' : 'card-01-final' }));
    expect(reviewArtwork(dir, date, 'cards', cards, fake).accepted).toBe(true);
    expect(
        reviewArtwork(
            dir,
            date,
            'inline',
            layers.slice(2, 3).map((layer) => ({ ...layer, key: 'figure-1-raw' })),
            fake,
        ).accepted,
    ).toBe(true);
    const path = join(dir, '25-xhs/review/card-01-final.request.json');
    writeFileSync(path, JSON.stringify({ ...read(path), context: { headline: 'different' } }));
    expect(inspectArtwork(dir, date, 'cards').accepted).toBe(false);
    expect(inspectArtwork(dir, date, 'inline').accepted).toBe(true);
});

test('0544: all optional video variants require current accepted input art and matching render bytes', () => {
    const { dir, cover, layers } = fixture();
    const videos = join(dir, '32-video');
    mkdirSync(videos);
    const videoPath = join(videos, `${date}_video.mp4`);
    const receipt = `${videoPath}.artwork.json`;
    const variant = join(dir, '30-variants');
    writeFileSync(videoPath, 'video');
    writeFileSync(
        join(videos, `${date}_video_content.json`),
        JSON.stringify({ title: '标题', body: '文字', format: 'video', metadata: { coverPath: cover, videoPath } }),
    );
    const stamp = () =>
        writeFileSync(
            receipt,
            JSON.stringify({
                version: 1,
                videoSha256: Bun.SHA256.hash(readFileSync(videoPath), 'hex'),
                images: [{ path: cover, sha256: Bun.SHA256.hash(readFileSync(cover), 'hex') }],
            }),
        );
    const check = (allowed: boolean) => {
        dailyBundleVariants([dir, date]);
        for (const key of ['video', 'video@shipinhao-pub', 'video@youtube-pub', 'video@xhs-pub'])
            expect(existsSync(join(variant, `${key}.content.json`))).toBe(allowed);
        expect(read(join(variant, 'episode.content.json')).metadata.audioFile).toBe('/tmp/audio.mp3');
        expect(existsSync(join(variant, 'article.content.json'))).toBe(true);
    };
    reviewArtwork(dir, date, 'cover', layers, '');
    check(false);
    reviewArtwork(dir, date, 'cover', layers, fake);
    check(false);
    stamp();
    check(true);
    expect(read(join(variant, 'artwork.json')).files[videoPath]).toBe(Bun.SHA256.hash('video', 'hex'));
    writeFileSync(videoPath, 'different video');
    check(false);
    stamp();
    writeFileSync(cover, 'different cover');
    reviewArtwork(dir, date, 'cover', layers, fake);
    check(false);
});

const REVIEW_ENV_KEYS = [
    'KK_DAILY_VISUAL_REVIEWER',
    'GOOGLE_API_KEY',
    'GEMINI_API_KEY',
    'GOOGLE_BASE_URL',
    'KK_REVIEW_REQUEST_TIMEOUT_MS',
    'KK_REVIEW_DEADLINE_MS',
] as const;
const SECRET = 'gk-0574-plugin-secret';

async function withReviewEnv(
    values: Partial<Record<(typeof REVIEW_ENV_KEYS)[number], string | undefined>>,
    action: () => void | Promise<void>,
): Promise<void> {
    const saved = Object.fromEntries(REVIEW_ENV_KEYS.map((key) => [key, process.env[key]]));
    for (const key of REVIEW_ENV_KEYS) {
        const value = values[key];
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }
    try {
        await action();
    } finally {
        for (const [key, value] of Object.entries(saved)) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
    }
}

function loggingReviewer(dir: string, markerName: string): { script: string; marker: string } {
    const marker = join(dir, markerName);
    const script = join(dir, `${markerName}.ts`);
    writeFileSync(
        script,
        `#!/usr/bin/env bun
import { writeFileSync } from 'node:fs';
writeFileSync(${JSON.stringify(marker)}, 'called');
const r = await Bun.stdin.json();
const bytes = await Bun.file(r.path).bytes();
if (!bytes.length) process.exit(2);
console.log(JSON.stringify({ inputDigest: r.inputDigest, reviewer: 'logged-probe', version: '1', outcome: 'accepted', checks: r.checks.map((name) => ({ name, result: 'pass', observed: 'clean fixture strip', region: [0, 0, 1, 1], reason: 'clear' })) }));
`,
        { mode: 0o755 },
    );
    return { script, marker };
}

function policyRevisionFor(state: {
    mode: 'offline' | 'gemini';
    adapter: 'offline-decision' | 'offline-executable' | 'gemini';
    executable: string;
    model: string;
    limitUsd: number;
}): string {
    return createHash('sha256')
        .update(JSON.stringify([1, state.mode, state.adapter, state.executable, state.model, state.limitUsd]))
        .digest('hex')
        .slice(0, 16);
}

function writeState(
    dir: string,
    state: {
        mode: 'offline' | 'gemini';
        adapter: 'offline-decision' | 'offline-executable' | 'gemini';
        executable: string;
        model: string;
        limitUsd: number;
        source: 'config' | 'legacy-env' | 'default' | 'explicit';
    },
): string {
    const revision = policyRevisionFor(state);
    writeFileSync(
        join(dir, '.review-policy.json'),
        `${JSON.stringify({ version: 1, ...state, ready: true, missing: [], revision }, null, 2)}\n`,
    );
    return revision;
}

function coverReviewText(dir: string): string {
    return [
        '23-cover/review/inventory.json',
        '23-cover/review/report.json',
        '23-cover/review/raw.request.json',
        '23-cover/review/raw.receipt.json',
    ]
        .filter((rel) => existsSync(join(dir, rel)))
        .map((rel) => readFileSync(join(dir, rel), 'utf8'))
        .join('\n');
}

test('0574 AC1: recovery resolves the pinned explicit policy under stripped and manual env without leaking credentials', async () => {
    const { dir, layers } = fixture();
    const revision = writeState(dir, {
        mode: 'gemini',
        adapter: 'gemini',
        executable: fake,
        model: 'gemini-3.1-flash-lite',
        limitUsd: 0.05,
        source: 'config',
    });
    const legacy = join(dir, 'legacy-reviewer');
    writeFileSync(legacy, '#!/bin/sh\nexit 0\n', { mode: 0o755 });

    await withReviewEnv({ GEMINI_API_KEY: SECRET }, () => {
        expect(reviewArtwork(dir, date, 'cover', layers).accepted).toBe(true);
        const receipt = read(join(dir, '23-cover/review/raw.receipt.json'));
        expect(receipt.reviewPolicy).toEqual({
            version: 1,
            mode: 'gemini',
            adapter: 'gemini',
            model: 'gemini-3.1-flash-lite',
            limitUsd: 0.05,
            source: 'config',
            ready: true,
            missing: [],
            revision,
        });
        expect(read(join(dir, '23-cover/review/report.json')).reviewPolicy).toEqual(receipt.reviewPolicy);
        const text = coverReviewText(dir);
        expect(text).not.toContain(SECRET);
        expect(text).not.toContain(fake);
        expect(text).not.toContain(legacy);
    });

    await withReviewEnv({ GEMINI_API_KEY: SECRET, KK_DAILY_VISUAL_REVIEWER: legacy }, () => {
        const reports = refreshReviews(dir, date);
        expect(reports.every((report) => report.accepted)).toBe(true);
        const receipt = read(join(dir, '23-cover/review/raw.receipt.json'));
        expect(receipt.reviewPolicy.revision).toBe(revision);
        expect(receipt.reviewPolicy.adapter).toBe('gemini');
        expect(read(join(dir, '23-cover/review/inventory.json')).reviewPolicy.revision).toBe(revision);
        expect(coverReviewText(dir)).not.toContain(legacy);
        expect(coverReviewText(dir)).not.toContain(SECRET);
    });
});

test('0574 AC1: missing setup leaves artwork pending without rendering or leaking a credential', async () => {
    const missingCredential = fixture();
    const logged = loggingReviewer(missingCredential.dir, 'reviewer');
    const revision = writeState(missingCredential.dir, {
        mode: 'gemini',
        adapter: 'gemini',
        executable: logged.script,
        model: 'gemini-3.1-flash-lite',
        limitUsd: 0.05,
        source: 'config',
    });
    await withReviewEnv({ GOOGLE_API_KEY: '', GEMINI_API_KEY: '' }, () => {
        expect(reviewArtwork(missingCredential.dir, date, 'cover', missingCredential.layers).accepted).toBe(false);
        expect(existsSync(logged.marker)).toBe(false);
        const receipt = read(join(missingCredential.dir, '23-cover/review/raw.receipt.json'));
        expect(receipt.outcome).toBe('pending');
        expect(receipt.reason).toBe('review-policy-not-ready');
        expect(receipt.reviewPolicy).toMatchObject({ ready: false, revision, mode: 'gemini' });
        expect(receipt.reviewPolicy.missing.join(' ')).toContain('GOOGLE_API_KEY or GEMINI_API_KEY');
        expect(coverReviewText(missingCredential.dir)).not.toContain(logged.script);
    });

    const missingExecutable = fixture();
    writeState(missingExecutable.dir, {
        mode: 'gemini',
        adapter: 'gemini',
        executable: join(missingExecutable.dir, 'absent-reviewer'),
        model: 'gemini-3.1-flash-lite',
        limitUsd: 0.05,
        source: 'config',
    });
    await withReviewEnv({ GEMINI_API_KEY: SECRET }, () => {
        expect(reviewArtwork(missingExecutable.dir, date, 'cover', missingExecutable.layers).accepted).toBe(false);
        const receipt = read(join(missingExecutable.dir, '23-cover/review/raw.receipt.json'));
        expect(receipt.reviewPolicy.ready).toBe(false);
        expect(receipt.reviewPolicy.missing.join(' ')).toContain('visual_review_executable');
        expect(coverReviewText(missingExecutable.dir)).not.toContain(SECRET);
        expect(coverReviewText(missingExecutable.dir)).not.toContain('absent-reviewer');
    });

    const legacyMissing = fixture();
    await withReviewEnv({ KK_DAILY_VISUAL_REVIEWER: join(legacyMissing.dir, 'no-such-judge') }, () => {
        expect(reviewArtwork(legacyMissing.dir, date, 'cover', legacyMissing.layers).accepted).toBe(false);
        const receipt = read(join(legacyMissing.dir, '23-cover/review/raw.receipt.json'));
        expect(receipt.reviewPolicy).toMatchObject({ mode: 'offline', source: 'legacy-env', ready: false });
        expect(receipt.reviewPolicy.missing.join(' ')).toContain('visual_review_executable');
    });
});

test('0574: offline defaults preserve human decisions and legacy env stays offline', async () => {
    const { dir, layers } = fixture();
    await withReviewEnv({}, () => {
        expect(reviewArtwork(dir, date, 'cover', layers).accepted).toBe(false);
        const receipt = read(join(dir, '23-cover/review/raw.receipt.json'));
        expect(receipt.outcome).toBe('pending');
        expect(receipt.reviewPolicy).toMatchObject({
            mode: 'offline',
            adapter: 'offline-decision',
            source: 'default',
            ready: true,
        });
        const inventory = read(join(dir, '23-cover/review/inventory.json'));
        for (const layer of inventory.layers as Array<{ key: string }>) {
            const request = read(join(dir, `23-cover/review/${layer.key}.request.json`));
            writeFileSync(
                join(dir, `23-cover/review/${layer.key}.decision.json`),
                JSON.stringify({
                    inputDigest: request.inputDigest,
                    reviewer: 'operator',
                    version: '1',
                    outcome: 'accepted',
                    checks: request.checks.map((name: string) => ({
                        name,
                        result: 'pass',
                        observed: 'verified by operator',
                        region: [0, 0, 1, 1],
                        reason: 'ok',
                    })),
                }),
            );
        }
        expect(refreshReviews(dir, date).every((report) => report.accepted)).toBe(true);
        expect(read(join(dir, '23-cover/review/raw.receipt.json')).reviewPolicy.source).toBe('default');
    });

    const legacy = fixture();
    await withReviewEnv({ KK_DAILY_VISUAL_REVIEWER: fake }, () => {
        expect(reviewArtwork(legacy.dir, date, 'cover', legacy.layers).accepted).toBe(true);
        const receipt = read(join(legacy.dir, '23-cover/review/raw.receipt.json'));
        expect(receipt.reviewPolicy).toMatchObject({
            mode: 'offline',
            adapter: 'offline-executable',
            source: 'legacy-env',
            ready: true,
        });
    });
});

test('0574: changed pinned policy is refused pending explicit reapproval', async () => {
    const { dir, layers } = fixture();
    const first = loggingReviewer(dir, 'policy-a');
    const second = loggingReviewer(dir, 'policy-b');
    await withReviewEnv({ KK_DAILY_VISUAL_REVIEWER: first.script }, () => {
        expect(reviewArtwork(dir, date, 'cover', layers).accepted).toBe(true);
        expect(existsSync(first.marker)).toBe(true);
    });
    await withReviewEnv({ KK_DAILY_VISUAL_REVIEWER: second.script }, () => {
        const refused = refreshReviews(dir, date);
        expect(refused.some((report) => report.accepted)).toBe(false);
        const report = read(join(dir, '23-cover/review/report.json'));
        expect(report.reason).toBe('policy-changed');
        expect(report.reviewPolicy.revision).not.toBe(
            read(join(dir, '23-cover/review/inventory.json')).reviewPolicy.revision,
        );
        expect(existsSync(second.marker)).toBe(false);
        expect(read(join(dir, '23-cover/review/inventory.json')).reviewPolicy.source).toBe('legacy-env');
        writeFileSync(
            join(dir, 'review-policy-approval.json'),
            JSON.stringify({ revision: report.reviewPolicy.revision }),
        );
        expect(refreshReviews(dir, date).every((entry) => entry.accepted)).toBe(true);
        expect(existsSync(second.marker)).toBe(true);
        expect(read(join(dir, '23-cover/review/inventory.json')).reviewPolicy.revision).toBe(
            report.reviewPolicy.revision,
        );
    });

    const pinnedByLaunch = fixture();
    const third = loggingReviewer(pinnedByLaunch.dir, 'policy-c');
    writeFileSync(
        join(pinnedByLaunch.dir, 'schedule-receipt.json'),
        JSON.stringify({ reviewPolicy: { revision: 'pinned-revision-0574' } }),
    );
    await withReviewEnv({ KK_DAILY_VISUAL_REVIEWER: third.script }, () => {
        expect(reviewArtwork(pinnedByLaunch.dir, date, 'cover', pinnedByLaunch.layers).accepted).toBe(false);
        expect(read(join(pinnedByLaunch.dir, '23-cover/review/report.json')).reason).toBe('policy-changed');
        expect(existsSync(third.marker)).toBe(false);
    });
});

const GEMINI_MODEL = 'gemini-3.1-flash-lite';
const ADAPTER_PATH = resolve(import.meta.dir, '../scripts/daily-gemini-review.ts');
const SECRET_0575 = 'gk-0575-api-secret-sentinel';
const URL_0575 = 'https://source.example.invalid/private-story-0575';
const PRIVATE_0575 = 'PRIVATE_SOURCE_TEXT_0575';
const PRIVATE_ID_0575 = 'SRC_PRIVATE_0575';
const IMAGE_META_0575 = 'IMAGE_METADATA_SENTINEL_0575';
const RAW_CHECKS_0575 = ['pseudo-text', 'quantity', 'unintended-marks', 'source-fidelity'];
const FINAL_CHECKS_0575 = ['clipping', 'overlap', 'readable-authorized-type', 'role', 'deck-coherence'];
const BASE_PNG_0575 = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+nmz8AAAAASUVORK5CYII=',
    'base64',
);

type Json0575 = Record<string, unknown>;
interface CapturedRequest {
    url: string;
    headers: Record<string, string>;
    body: string;
}

function hash0575(data: string | Buffer): string {
    return createHash('sha256').update(data).digest('hex');
}

function crc32(data: Buffer): number {
    let crc = 0xffffffff;
    for (const byte of data) {
        crc ^= byte;
        for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
    return (crc ^ 0xffffffff) >>> 0;
}

function pngWithMetadata0575(comment: string): Buffer {
    const type = Buffer.from('tEXt');
    const data = Buffer.from(`Comment\0${comment}`);
    const chunk = Buffer.alloc(12 + data.length);
    chunk.writeUInt32BE(data.length, 0);
    type.copy(chunk, 4);
    data.copy(chunk, 8);
    chunk.writeUInt32BE(crc32(Buffer.concat([type, data])), 8 + data.length);
    const iend = BASE_PNG_0575.length - 12;
    return Buffer.concat([BASE_PNG_0575.subarray(0, iend), chunk, BASE_PNG_0575.subarray(iend)]);
}

async function pixelPng0575(brightness: number): Promise<Buffer> {
    return Buffer.from(await new Bun.Image(BASE_PNG_0575).modulate({ brightness }).png().bytes());
}

function geminiAdapterScript(dir: string): string {
    const script = join(dir, `gemini-adapter-${process.pid}`);
    writeFileSync(
        script,
        `#!/usr/bin/env bun\nimport { runGeminiReview } from ${JSON.stringify(pathToFileURL(ADAPTER_PATH).href)};\nawait runGeminiReview();\n`,
        { mode: 0o755 },
    );
    return script;
}

function writeGeminiPolicy(dir: string, overrides: Partial<{ model: string; limitUsd: number }> = {}) {
    const executable = geminiAdapterScript(dir);
    const state = {
        mode: 'gemini' as const,
        adapter: 'gemini' as const,
        executable,
        model: overrides.model ?? GEMINI_MODEL,
        limitUsd: overrides.limitUsd ?? 0.05,
        source: 'config' as const,
    };
    const revision = writeState(dir, state);
    const receipt = {
        version: 1,
        mode: state.mode,
        adapter: state.adapter,
        model: state.model,
        limitUsd: state.limitUsd,
        source: state.source,
        ready: true,
        missing: [],
        revision,
    };
    return { executable, revision, receipt };
}

function geminiEnv0575(dir: string, baseUrl: string, extra: Record<string, string | undefined> = {}) {
    return {
        KK_REVIEW_POLICY_STATE: join(dir, '.review-policy.json'),
        GOOGLE_API_KEY: SECRET_0575,
        GOOGLE_BASE_URL: baseUrl,
        ...extra,
    };
}

function sealRequest0575(input: {
    group: string;
    key: string;
    path: string;
    context: Json0575;
    checks: readonly string[];
    receipt: Json0575;
    bindings?: Record<string, string>;
}): Json0575 {
    const path = resolve(input.path);
    const base = {
        version: 1,
        date,
        group: input.group,
        key: input.key,
        path,
        sha256: existsSync(path) ? hash0575(readFileSync(path)) : '',
        context: input.context,
        checks: [...input.checks],
        bindings: input.bindings ?? {},
        reviewPolicy: input.receipt,
    };
    return { ...base, inputDigest: hash0575(JSON.stringify(base)) };
}

function loopback0575(initialReply: unknown) {
    const requests: CapturedRequest[] = [];
    let responder: (captured: CapturedRequest) => Response | Promise<Response> = () => Response.json(initialReply);
    let onRequest: ((captured: CapturedRequest) => void) | undefined;
    const server = Bun.serve({
        port: 0,
        hostname: '127.0.0.1',
        async fetch(request) {
            const body = await request.text();
            const captured: CapturedRequest = {
                url: request.url,
                headers: Object.fromEntries(request.headers.entries()),
                body,
            };
            requests.push(captured);
            onRequest?.(captured);
            return await responder(captured);
        },
    });
    return {
        requests,
        baseUrl: `http://127.0.0.1:${server.port}`,
        setReply(reply: unknown) {
            responder = () => Response.json(reply);
        },
        setResponder(fn: (captured: CapturedRequest) => Response | Promise<Response>) {
            responder = fn;
        },
        onRequest(fn: ((captured: CapturedRequest) => void) | undefined) {
            onRequest = fn;
        },
        close() {
            server.stop(true);
        },
    };
}

interface ReplyOptions0575 {
    outcome?: 'accepted' | 'rejected';
    fail?: string;
    mutateRows?: (rows: Json0575[]) => unknown;
    text?: string;
    usage?: unknown;
}

function providerReply0575(checks: readonly string[], options: ReplyOptions0575 = {}): Json0575 {
    const outcome = options.outcome ?? (options.fail === undefined ? 'accepted' : 'rejected');
    let rows: unknown = checks.map((name) => ({
        name,
        result: name === options.fail ? 'fail' : 'pass',
        observed: `observed ${name}`,
        reason: name === options.fail ? 'defect' : 'clear',
        region: [0, 0, 1, 1],
    }));
    if (options.mutateRows !== undefined) rows = options.mutateRows(rows as Json0575[]);
    const text = options.text ?? JSON.stringify({ outcome, checks: rows });
    return {
        candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }],
        ...(options.usage === null
            ? {}
            : {
                  usageMetadata:
                      options.usage === undefined
                          ? { promptTokenCount: 123, candidatesTokenCount: 45, totalTokenCount: 168 }
                          : options.usage,
              }),
    };
}

interface Outbound0575 {
    raw: {
        contents: Array<{
            role: string;
            parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }>;
        }>;
        generationConfig: Json0575;
        tools?: unknown;
    };
    data: Json0575;
    parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }>;
    images: string[];
}

function outbound0575(body: string): Outbound0575 {
    const raw = JSON.parse(body) as Outbound0575['raw'];
    const parts = raw.contents[0]?.parts ?? [];
    const data = JSON.parse(parts[1]?.text ?? '{}') as Json0575;
    const images = parts
        .map((part) => part.inlineData?.data)
        .filter((value): value is string => typeof value === 'string');
    return { raw, data, parts, images };
}

function workDir0575(): string {
    const dir = mkdtempSync(join(root, 'review-0575-'));
    for (const sub of ['21-plan', '22-article', '23-cover', '25-xhs']) mkdirSync(join(dir, sub), { recursive: true });
    writeFileSync(join(dir, '21-plan', `${date}_03_plan_plan.json`), JSON.stringify({ private: PRIVATE_0575 }));
    return dir;
}

function coverContext0575(rawPath: string, extra: Json0575 = {}): Json0575 {
    return {
        brief: {
            subject: PRIVATE_0575,
            headline: 'Cleared cover headline',
            leadStoryTitle: PRIVATE_0575,
            leadSourceUri: URL_0575,
            sourceIds: [PRIVATE_ID_0575],
            episodeIdentity: { title: PRIVATE_0575 },
            theme: 'news',
        },
        artwork: {
            key: 'c'.repeat(64),
            derived: 'd'.repeat(64),
            attempt: 'original',
            prompt: `prompt ${PRIVATE_0575}`,
            provider: 'h3-local',
        },
        rawSha256: existsSync(rawPath) ? hash0575(readFileSync(rawPath)) : null,
        scene: {
            version: 1,
            date,
            headline: 'Cleared cover headline',
            history: ['20251231'],
            scenes: [
                {
                    key: 'cover',
                    role: 'lead',
                    framing: 'upper-centre scene',
                    sourceIds: [PRIVATE_ID_0575],
                    sourceUri: URL_0575,
                    subject: PRIVATE_0575,
                    evidenceDigest: 'e'.repeat(64),
                    change: 'Cleared cover factual change',
                    object: PRIVATE_0575,
                    action: 'enters',
                    relation: PRIVATE_0575,
                    signature: PRIVATE_0575,
                    uncertainty: 'attributed',
                    reason: 'distinct',
                    blocked: false,
                },
            ],
        },
        prompt: `raw prompt ${PRIVATE_0575}`,
        ...extra,
    };
}

async function coverFixture0575() {
    const dir = workDir0575();
    const coverDir = join(dir, '23-cover');
    const reviewDir = join(coverDir, 'review');
    mkdirSync(reviewDir, { recursive: true });
    const rawPath = join(reviewDir, 'raw.png');
    writeFileSync(rawPath, pngWithMetadata0575(IMAGE_META_0575));
    const paths: Record<string, string> = { raw: rawPath };
    for (const key of ['wide', 'square', 'wechat', 'social']) {
        const path = join(coverDir, `${key}.png`);
        writeFileSync(path, BASE_PNG_0575);
        paths[key] = path;
    }
    const layers: ReviewLayer[] = [
        { key: 'raw', path: rawPath, context: coverContext0575(rawPath) },
        ...(['wide', 'square', 'wechat', 'social'] as const).map((key) => ({
            key,
            path: paths[key],
            context: coverContext0575(
                rawPath,
                key === 'square' || key === 'wechat' ? { rect: { x: 0, y: 0, width: 1, height: 1 } } : {},
            ),
        })),
    ];
    return { dir, layers, rawPath };
}

function cardScene0575(index: string, role: string, change: string): Json0575 {
    return {
        key: `card-${index}`,
        role,
        framing: 'hero silhouette',
        sourceIds: [PRIVATE_ID_0575],
        sourceUri: URL_0575,
        subject: PRIVATE_0575,
        evidenceDigest: 'e'.repeat(64),
        change,
        object: PRIVATE_0575,
        action: 'enters',
        relation: PRIVATE_0575,
        signature: PRIVATE_0575,
        uncertainty: 'attributed',
        reason: 'distinct',
        blocked: false,
    };
}

async function cardsFixture0575() {
    const dir = workDir0575();
    const cardsDir = join(dir, '25-xhs', 'cards');
    mkdirSync(cardsDir, { recursive: true });
    const definitions = [
        { index: '01', role: 'cover', copy: 'Card one headline', points: ['Card one fact', 'Card one detail'] },
        { index: '02', role: 'closing', copy: 'Card two headline', points: ['Card two fact'] },
    ];
    const entries: Array<{ index: string; rawPath: string; finalPath: string; rawSha: string }> = [];
    for (const [position, definition] of definitions.entries()) {
        const rawPath = join(cardsDir, `card-${definition.index}.raw.png`);
        const finalPath = join(cardsDir, `card-${definition.index}.png`);
        const rawBytes = await pixelPng0575(0.2 + position * 0.3);
        const finalBytes = await pixelPng0575(0.35 + position * 0.3);
        writeFileSync(rawPath, rawBytes);
        writeFileSync(finalPath, finalBytes);
        entries.push({ index: definition.index, rawPath, finalPath, rawSha: hash0575(rawBytes) });
    }
    const deck = entries.map((entry) => ({
        path: entry.finalPath,
        sha256: hash0575(readFileSync(entry.finalPath)),
    }));
    const layers: ReviewLayer[] = [];
    for (const [position, entry] of entries.entries()) {
        const definition = definitions[position];
        if (definition === undefined) continue;
        const context: Json0575 = {
            scene: cardScene0575(entry.index, position === 0 ? 'opener' : 'close', `Cleared card ${entry.index} fact`),
            artwork: {
                key: (position === 0 ? 'c' : 'd').repeat(64),
                derived: 'f'.repeat(64),
                attempt: 'original',
                prompt: `card ${PRIVATE_0575}`,
                provider: 'h3-local',
            },
            card: {
                index: entry.index,
                role: definition.role,
                copy: definition.copy,
                points: definition.points,
                layout: 'hero',
                subject: PRIVATE_0575,
                sourcePoint: PRIVATE_0575,
                focalBounds: { x: 0, y: 0, width: 1, height: 1 },
                itemId: PRIVATE_ID_0575,
            },
            deck,
            rawSha256: entry.rawSha,
        };
        layers.push(
            { key: `card-${entry.index}-raw`, path: entry.rawPath, context },
            { key: `card-${entry.index}-final`, path: entry.finalPath, context },
        );
    }
    return { dir, layers, entries, deck };
}

async function inlineFixture0575() {
    const dir = workDir0575();
    const illustrationsDir = join(dir, '22-article', 'illustrations');
    mkdirSync(illustrationsDir, { recursive: true });
    const path = join(illustrationsDir, 'figure-1.png');
    writeFileSync(path, await pixelPng0575(0.45));
    const context: Json0575 = {
        figure: {
            anchor: 'anchor-1',
            sourceId: PRIVATE_ID_0575,
            concept: 'Cleared figure concept',
            caption: 'Cleared figure caption',
            altText: 'Cleared figure alt text',
        },
        settings: { provider: PRIVATE_0575, secret: 'fixture-context-secret-0575', sourceUri: URL_0575 },
    };
    return { dir, layers: [{ key: 'figure-1-raw', path, context }] as ReviewLayer[], path };
}

const LOOPBACK_SOURCE_0575 = String.raw`
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
const [portFile, logFile, specFile] = process.argv.slice(2);
function readSpec() {
  try { return JSON.parse(readFileSync(specFile, 'utf8')); } catch { return { default: { type: 'accept' } }; }
}
function replyFor(checks, rule) {
  const outcome = rule.fail ? 'rejected' : 'accepted';
  let rows = checks.map((name) => ({
    name,
    result: rule.fail === name ? 'fail' : 'pass',
    observed: 'observed ' + name,
    reason: rule.fail === name ? 'defect' : 'clear',
    region: [0, 0, 1, 1],
  }));
  if (rule.type === 'bad-region') rows = rows.map((row, i) => (i === 0 ? { ...row, region: [0, 0, 1.5, 1] } : row));
  if (rule.type === 'missing-check') rows = rows.slice(0, -1);
  if (rule.type === 'duplicate-check')
    rows = rows.map((row, i) => (i === rows.length - 1 ? { ...row, name: rows[0]?.name } : row));
  const text = JSON.stringify({ outcome, checks: rows });
  return {
    candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }],
    usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
  };
}
const server = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  async fetch(request) {
    const body = await request.text();
    appendFileSync(
      logFile,
      JSON.stringify({ url: request.url, headers: Object.fromEntries(request.headers.entries()), body }) + '\n',
    );
    const outbound = JSON.parse(body);
    const data = JSON.parse(outbound.contents?.[0]?.parts?.[1]?.text ?? '{}');
    const spec = readSpec();
    const rule = spec.rules?.[data.role] ?? spec.default ?? { type: 'accept' };
    if (rule.path && rule.bytesBase64) writeFileSync(rule.path, Buffer.from(rule.bytesBase64, 'base64'));
    if (rule.type === 'status') {
      return new Response(JSON.stringify(rule.body ?? {}), {
        status: rule.status ?? 500,
        headers: { 'content-type': 'application/json', ...(rule.headers ?? {}) },
      });
    }
    const checks = Array.isArray(data.checks) ? data.checks : [];
    return Response.json(replyFor(checks, rule));
  },
});
writeFileSync(portFile, String(server.port));
`;

function loopbackScript0575(): string {
    const script = join(root, 'loopback-server-0575.ts');
    writeFileSync(script, LOOPBACK_SOURCE_0575);
    return script;
}

async function externalLoopback0575(spec: Json0575) {
    const dir = mkdtempSync(join(root, 'loopback-0575-'));
    const portFile = join(dir, 'port');
    const logFile = join(dir, 'requests.ndjson');
    const specFile = join(dir, 'spec.json');
    writeFileSync(logFile, '');
    writeFileSync(specFile, JSON.stringify(spec));
    const proc = Bun.spawn([process.execPath, loopbackScript0575(), portFile, logFile, specFile], {
        stdout: 'ignore',
        stderr: 'ignore',
    });
    for (let attempt = 0; attempt < 100; attempt++) {
        if (existsSync(portFile) && readFileSync(portFile, 'utf8').trim() !== '') break;
        await Bun.sleep(20);
    }
    const port = Number.parseInt(readFileSync(portFile, 'utf8').trim(), 10);
    return {
        baseUrl: `http://127.0.0.1:${port}`,
        setSpec(next: Json0575) {
            writeFileSync(specFile, JSON.stringify(next));
        },
        clear() {
            writeFileSync(logFile, '');
        },
        requests(): CapturedRequest[] {
            const raw = existsSync(logFile) ? readFileSync(logFile, 'utf8') : '';
            return raw
                .split('\n')
                .filter((line) => line.trim() !== '')
                .map((line) => JSON.parse(line) as CapturedRequest);
        },
        close() {
            proc.kill();
        },
    };
}

test('0575 AC1: Gemini outbound body carries only bound pixels and allowlisted editorial facts', async () => {
    const cover = await coverFixture0575();
    writeGeminiPolicy(cover.dir);
    const server = await externalLoopback0575({ default: { type: 'accept' } });
    try {
        await withReviewEnv({ GOOGLE_API_KEY: SECRET_0575, GOOGLE_BASE_URL: server.baseUrl }, () => {
            expect(reviewArtwork(cover.dir, date, 'cover', cover.layers).accepted).toBe(true);
        });
        const requests = server.requests();
        expect(requests.length).toBe(5);
        const forbidden = [SECRET_0575, URL_0575, PRIVATE_0575, PRIVATE_ID_0575, IMAGE_META_0575, cover.dir];
        for (const captured of requests) {
            expect(captured.url).not.toContain(SECRET_0575);
            expect(captured.headers['x-goog-api-key']).toBe(SECRET_0575);
            for (const quote of forbidden) expect(captured.body).not.toContain(quote);
            const out = outbound0575(captured.body);
            expect(out.raw.tools).toBeUndefined();
            expect(captured.body).not.toContain('"tools"');
            expect(out.raw.generationConfig.responseMimeType).toBe('application/json');
            expect(out.raw.generationConfig.responseSchema).toBeDefined();
            expect(
                Object.keys(out.data).every((key) =>
                    ['role', 'order', 'checks', 'count', 'headline', 'facts'].includes(key),
                ),
            ).toBe(true);
            expect(out.data.role).toMatch(/^cover-/);
            expect(out.data.headline).toBe('Cleared cover headline');
            expect(out.data.facts).toEqual(['Cleared cover factual change']);
            expect(out.data.order).toBeUndefined();
            expect(out.images.length).toBe(1);
            const boundBytes = Buffer.from(out.images[0] ?? '', 'base64');
            expect(boundBytes.includes(Buffer.from(IMAGE_META_0575))).toBe(false);
            expect(await new Bun.Image(boundBytes).metadata()).toMatchObject({ width: 1, height: 1, format: 'png' });
        }
        const rawRequest = requests.find(
            (captured) => outbound0575(captured.body).data.role === 'cover-raw',
        ) as CapturedRequest;
        const rawOut = outbound0575(rawRequest.body);
        expect(rawOut.data.checks).toEqual(RAW_CHECKS_0575);
        expect(rawOut.images[0]).not.toBe(readFileSync(cover.rawPath).toString('base64'));
        const wideRequest = requests.find(
            (captured) => outbound0575(captured.body).data.role === 'cover-wide',
        ) as CapturedRequest;
        expect(outbound0575(wideRequest.body).data.checks).toEqual(FINAL_CHECKS_0575);
        const receipt = read(join(cover.dir, '23-cover/review/raw.receipt.json'));
        expect(receipt.outcome).toBe('accepted');
        expect(receipt.reviewer).toBe(GEMINI_MODEL);
        expect(receipt.version).toBe('1');
        expect(receipt.inputDigest).toBe(read(join(cover.dir, '23-cover/review/raw.request.json')).inputDigest);
        expect(receipt.usage).toEqual({ inputTokens: 10, outputTokens: 5, totalTokens: 15, costUsd: 'unknown' });
        const reviewText = coverReviewText(cover.dir);
        expect(reviewText).not.toContain(SECRET_0575);
    } finally {
        server.close();
    }
});

test('0575 AC1: disabled cloud review makes zero remote calls and fails closed to pending', async () => {
    const server = await externalLoopback0575({ default: { type: 'accept' } });
    try {
        const offline = await coverFixture0575();
        await withReviewEnv(
            { GOOGLE_API_KEY: SECRET_0575, GEMINI_API_KEY: SECRET_0575, GOOGLE_BASE_URL: server.baseUrl },
            () => {
                expect(reviewArtwork(offline.dir, date, 'cover', offline.layers).accepted).toBe(false);
            },
        );
        expect(server.requests().length).toBe(0);
        const offlineReceipt = read(join(offline.dir, '23-cover/review/raw.receipt.json'));
        expect(offlineReceipt.outcome).toBe('pending');
        expect(offlineReceipt.reviewPolicy.mode).toBe('offline');

        const offlineExecutable = await coverFixture0575();
        const runner = geminiAdapterScript(offlineExecutable.dir);
        writeState(offlineExecutable.dir, {
            mode: 'offline',
            adapter: 'offline-executable',
            executable: runner,
            model: '',
            limitUsd: 0,
            source: 'config',
        });
        await withReviewEnv({ GOOGLE_API_KEY: SECRET_0575, GOOGLE_BASE_URL: server.baseUrl }, () => {
            expect(reviewArtwork(offlineExecutable.dir, date, 'cover', offlineExecutable.layers).accepted).toBe(false);
        });
        const consentReceipt = read(join(offlineExecutable.dir, '23-cover/review/raw.receipt.json'));
        expect(consentReceipt.outcome).toBe('pending');
        expect(consentReceipt.reason).toBe('missing-consent');
        expect(server.requests().length).toBe(0);

        const missingCredential = await coverFixture0575();
        writeGeminiPolicy(missingCredential.dir);
        await withReviewEnv({ GOOGLE_API_KEY: '', GEMINI_API_KEY: '', GOOGLE_BASE_URL: server.baseUrl }, () => {
            expect(reviewArtwork(missingCredential.dir, date, 'cover', missingCredential.layers).accepted).toBe(false);
        });
        const credentialReceipt = read(join(missingCredential.dir, '23-cover/review/raw.receipt.json'));
        expect(credentialReceipt.outcome).toBe('pending');
        expect(credentialReceipt.reason).toBe('review-policy-not-ready');
        expect(server.requests().length).toBe(0);

        const inline = await inlineFixture0575();
        const config = writeGeminiPolicy(inline.dir);
        const request = sealRequest0575({
            group: 'inline',
            key: 'figure-1-raw',
            path: inline.path,
            context: inline.layers[0]?.context ?? {},
            checks: RAW_CHECKS_0575,
            receipt: config.receipt,
        });
        const decision = await reviewWithGemini(
            request,
            geminiEnv0575(inline.dir, server.baseUrl, { GOOGLE_API_KEY: '', GEMINI_API_KEY: '' }),
        );
        expect(decision.outcome).toBe('pending');
        expect(decision.reason).toBe('missing-credential');
        expect(server.requests().length).toBe(0);
    } finally {
        server.close();
    }
});

test('0575 AC2: cover raw and final crops keep accepted and pending decisions bound to local evidence', async () => {
    const cover = await coverFixture0575();
    writeGeminiPolicy(cover.dir);
    const server = await externalLoopback0575({
        rules: {
            'cover-square': { type: 'bad-region' },
            'cover-wechat': { type: 'missing-check' },
            'cover-social': { type: 'duplicate-check' },
        },
        default: { type: 'accept' },
    });
    try {
        await withReviewEnv({ GOOGLE_API_KEY: SECRET_0575, GOOGLE_BASE_URL: server.baseUrl }, () => {
            expect(reviewArtwork(cover.dir, date, 'cover', cover.layers).accepted).toBe(false);
        });
        expect(server.requests().length).toBe(5);
        for (const key of ['raw', 'wide', 'square', 'wechat', 'social']) {
            const receipt = read(join(cover.dir, `23-cover/review/${key}.receipt.json`));
            const request = read(join(cover.dir, `23-cover/review/${key}.request.json`));
            expect(receipt.inputDigest).toBe(request.inputDigest);
        }
        expect(read(join(cover.dir, '23-cover/review/raw.receipt.json')).outcome).toBe('accepted');
        expect(read(join(cover.dir, '23-cover/review/wide.receipt.json')).outcome).toBe('accepted');
        expect(read(join(cover.dir, '23-cover/review/square.receipt.json'))).toMatchObject({
            outcome: 'pending',
            reason: 'invalid-region',
        });
        expect(read(join(cover.dir, '23-cover/review/wechat.receipt.json'))).toMatchObject({
            outcome: 'pending',
            reason: 'missing-check',
        });
        expect(read(join(cover.dir, '23-cover/review/social.receipt.json'))).toMatchObject({
            outcome: 'pending',
            reason: 'duplicate-check',
        });
        expect(
            read(join(cover.dir, '23-cover/review/raw.receipt.json')).checks.map((row: { name: string }) => row.name),
        ).toEqual(RAW_CHECKS_0575);
        expect(
            read(join(cover.dir, '23-cover/review/wide.receipt.json')).checks.map((row: { name: string }) => row.name),
        ).toEqual(FINAL_CHECKS_0575);
        expect(read(join(cover.dir, '23-cover/review/report.json')).accepted).toBe(false);
    } finally {
        server.close();
    }
});

test('0575 AC2: explicit rejection stays rejected and preserves the single visual correction marker', async () => {
    const cover = await coverFixture0575();
    writeGeminiPolicy(cover.dir);
    const server = await externalLoopback0575({
        rules: { 'cover-raw': { type: 'accept', fail: 'quantity' } },
        default: { type: 'accept' },
    });
    try {
        await withReviewEnv({ GOOGLE_API_KEY: SECRET_0575, GOOGLE_BASE_URL: server.baseUrl }, () => {
            expect(reviewArtwork(cover.dir, date, 'cover', cover.layers).accepted).toBe(false);
        });
        expect(server.requests().length).toBe(5);
        const rawReceipt = read(join(cover.dir, '23-cover/review/raw.receipt.json'));
        expect(rawReceipt.outcome).toBe('rejected');
        const failed = (rawReceipt.checks as Array<{ name: string; result: string }>).find(
            (row) => row.name === 'quantity',
        );
        expect(failed?.result).toBe('fail');
        expect(read(join(cover.dir, '23-cover/review/report.json')).reason).toBe('raw: rejected (original)');
        const firstLayer = cover.layers[0];
        if (firstLayer === undefined) throw new Error('missing cover raw layer');
        const identity = (firstLayer.context.artwork as Json0575).key as string;
        const marker = join(cover.dir, '23-cover', 'art-cache', identity, 'original', 'rejected.json');
        expect(read(marker).reason).toBe('quantity');
        expect(existsSync(join(cover.dir, '23-cover', 'art-cache', identity, 'correction'))).toBe(false);
        await withReviewEnv({ GOOGLE_API_KEY: SECRET_0575, GOOGLE_BASE_URL: server.baseUrl }, () => {
            expect(reviewArtwork(cover.dir, date, 'cover', cover.layers).accepted).toBe(false);
        });
        expect(server.requests().length).toBe(5);
        expect(read(marker).reason).toBe('quantity');
    } finally {
        server.close();
    }
});

test('0575 AC2: cards bind raw/final checks to hash-verified ordered deck thumbnails and reject stale evidence', async () => {
    const cards = await cardsFixture0575();
    writeGeminiPolicy(cards.dir);
    const server = await externalLoopback0575({ default: { type: 'accept' } });
    try {
        await withReviewEnv({ GOOGLE_API_KEY: SECRET_0575, GOOGLE_BASE_URL: server.baseUrl }, () => {
            expect(reviewArtwork(cards.dir, date, 'cards', cards.layers).accepted).toBe(true);
        });
        expect(server.requests().length).toBe(4);
        const expectedThumbs: string[] = [];
        for (const entry of cards.entries) {
            const bytes = await new Bun.Image(readFileSync(entry.finalPath))
                .resize(256, 256, { fit: 'inside', withoutEnlargement: true })
                .png()
                .bytes();
            expectedThumbs.push(Buffer.from(bytes).toString('base64'));
        }
        for (const captured of server.requests()) {
            for (const quote of [SECRET_0575, URL_0575, PRIVATE_0575, PRIVATE_ID_0575, cards.dir]) {
                expect(captured.body).not.toContain(quote);
            }
            const out = outbound0575(captured.body);
            expect(out.data.count).toBe(2);
            expect(out.data.order).toMatchObject({ total: 2 });
            expect(out.data.order).toHaveProperty('index');
            if (out.data.role === 'card-raw') {
                expect(out.data.checks).toEqual(RAW_CHECKS_0575);
                expect(out.images.length).toBe(1);
            } else {
                expect(out.data.role).toBe('card-final');
                expect(out.data.checks).toEqual(FINAL_CHECKS_0575);
                expect(out.images.length).toBe(3);
                expect(out.images.slice(1)).toEqual(expectedThumbs);
            }
        }
        expect(
            read(join(cards.dir, '25-xhs/review/card-01-raw.receipt.json')).checks.map(
                (row: { name: string }) => row.name,
            ),
        ).toEqual(RAW_CHECKS_0575);
        expect(
            read(join(cards.dir, '25-xhs/review/card-01-final.receipt.json')).checks.map(
                (row: { name: string }) => row.name,
            ),
        ).toEqual(FINAL_CHECKS_0575);
        expect(read(join(cards.dir, '25-xhs/review/report.json')).accepted).toBe(true);

        const stale = await cardsFixture0575();
        const staleConfig = writeGeminiPolicy(stale.dir);
        const layer = stale.layers.find((item) => item.key === 'card-02-final');
        if (layer === undefined) throw new Error('missing card-02-final layer');
        const context = layer.context as Json0575;
        const deck = context.deck as Json0575[];
        const badDeck = deck.map((entry, index) => (index === 1 ? { ...entry, sha256: '0'.repeat(64) } : entry));
        const staleRequest = sealRequest0575({
            group: 'cards',
            key: 'card-02-final',
            path: layer.path,
            context: { ...context, deck: badDeck },
            checks: FINAL_CHECKS_0575,
            receipt: staleConfig.receipt,
        });
        const decision = await reviewWithGemini(staleRequest, geminiEnv0575(stale.dir, server.baseUrl));
        expect(decision.outcome).toBe('pending');
        expect(decision.reason).toBe('stale-deck');
        expect(server.requests().length).toBe(4);
    } finally {
        server.close();
    }
});

test('0575 AC2: altered bytes during the call stay pending and inline review projects only cleared facts', async () => {
    const inline = await inlineFixture0575();
    writeGeminiPolicy(inline.dir);
    const server = await externalLoopback0575({
        rules: {
            'figure-raw': {
                type: 'accept',
                path: inline.path,
                bytesBase64: Buffer.concat([BASE_PNG_0575, Buffer.from([1])]).toString('base64'),
            },
        },
        default: { type: 'accept' },
    });
    try {
        await withReviewEnv({ GOOGLE_API_KEY: SECRET_0575, GOOGLE_BASE_URL: server.baseUrl }, () => {
            expect(reviewArtwork(inline.dir, date, 'inline', inline.layers).accepted).toBe(false);
        });
        const requests = server.requests();
        expect(requests.length).toBe(1);
        const capturedBody = requests[0]?.body ?? '';
        const receipt = read(join(inline.dir, '22-article/illustrations/review/figure-1-raw.receipt.json'));
        expect(receipt.outcome).toBe('pending');
        expect(receipt.reason).toBe('image-changed-during-review');
        const out = outbound0575(capturedBody);
        expect(out.data.role).toBe('figure-raw');
        expect(out.data.order).toEqual({ index: 1 });
        expect(out.data.checks).toEqual(RAW_CHECKS_0575);
        expect(out.data.headline).toBe('Cleared figure caption');
        expect(out.data.facts).toEqual(['Cleared figure concept', 'Cleared figure alt text']);
        expect(out.images.length).toBe(1);
        for (const quote of [SECRET_0575, URL_0575, PRIVATE_0575, PRIVATE_ID_0575, inline.dir]) {
            expect(capturedBody).not.toContain(quote);
        }
    } finally {
        server.close();
    }
});

test('0575 AC2: provider decisions reject malformed regions, missing checks, extra/duplicate checks and contradictions as pending', async () => {
    const cards = await cardsFixture0575();
    const config = writeGeminiPolicy(cards.dir);
    const layer = cards.layers.find((item) => item.key === 'card-01-final');
    if (layer === undefined) throw new Error('missing card-01-final layer');
    let probeCase = 0;
    const nextRequest = () =>
        sealRequest0575({
            group: 'cards',
            key: 'card-01-final',
            path: layer.path,
            context: { ...(layer.context as Json0575), probeCase: ++probeCase },
            checks: FINAL_CHECKS_0575,
            receipt: config.receipt,
        });
    const server = loopback0575({});
    const env = geminiEnv0575(cards.dir, server.baseUrl);
    const expectPending = async (reply: unknown, reason: string) => {
        const request = nextRequest();
        server.setReply(reply);
        const decision = await reviewWithGemini(request, env);
        expect(decision.outcome).toBe('pending');
        expect(decision.reason).toBe(reason);
        expect(decision.inputDigest).toBe(request.inputDigest);
    };
    try {
        const firstRequest = nextRequest();
        server.setReply(providerReply0575(FINAL_CHECKS_0575));
        const accepted = await reviewWithGemini(firstRequest, env);
        expect(accepted.outcome).toBe('accepted');
        expect(accepted.inputDigest).toBe(firstRequest.inputDigest);
        expect(accepted.reviewer).toBe(GEMINI_MODEL);
        expect(accepted.version).toBe('1');
        expect(
            (accepted.checks as Array<{ name: string; result: string }>).map((row) => [row.name, row.result]),
        ).toEqual(FINAL_CHECKS_0575.map((name) => [name, 'pass']));
        expect(accepted.usage).toEqual({ inputTokens: 123, outputTokens: 45, totalTokens: 168, costUsd: 'unknown' });

        server.setReply(providerReply0575(FINAL_CHECKS_0575, { usage: null }));
        const unknownUsage = await reviewWithGemini(nextRequest(), env);
        expect(unknownUsage.outcome).toBe('accepted');
        expect(unknownUsage.usage).toEqual({
            inputTokens: null,
            outputTokens: null,
            totalTokens: null,
            costUsd: 'unknown',
        });

        server.setReply(providerReply0575(FINAL_CHECKS_0575, { fail: 'overlap' }));
        const rejected = await reviewWithGemini(nextRequest(), env);
        expect(rejected.outcome).toBe('rejected');
        expect(
            (rejected.checks as Array<{ name: string; result: string }>).find((row) => row.name === 'overlap')?.result,
        ).toBe('fail');

        for (const region of [
            [0, 0, 1.5, 1],
            [-0.1, 0, 1, 1],
            [0, 0, 0, 1],
            [0.8, 0.8, 0.5, 0.5],
            [0, 0, '1', 1],
        ]) {
            await expectPending(
                providerReply0575(FINAL_CHECKS_0575, {
                    mutateRows: (rows) => rows.map((row, index) => (index === 0 ? { ...row, region } : row)),
                }),
                'invalid-region',
            );
        }
        await expectPending(
            providerReply0575(FINAL_CHECKS_0575, { mutateRows: (rows) => rows.slice(0, -1) }),
            'missing-check',
        );
        await expectPending(
            providerReply0575(FINAL_CHECKS_0575, {
                mutateRows: (rows) =>
                    rows.map((row, index) => (index === rows.length - 1 ? { ...row, name: rows[0]?.name } : row)),
            }),
            'duplicate-check',
        );
        await expectPending(
            providerReply0575(FINAL_CHECKS_0575, {
                mutateRows: (rows) => rows.concat({ ...rows[0], name: 'extra-check' }),
            }),
            'extra-check',
        );
        await expectPending(
            providerReply0575(FINAL_CHECKS_0575, {
                mutateRows: (rows) => rows.map((row, index) => (index === 0 ? 'not-a-row' : row)),
            }),
            'malformed-response',
        );
        await expectPending(
            providerReply0575(FINAL_CHECKS_0575, {
                mutateRows: (rows) => rows.map((row, index) => (index === 0 ? { ...row, name: '' } : row)),
            }),
            'missing-check',
        );
        await expectPending(
            providerReply0575(FINAL_CHECKS_0575, {
                mutateRows: (rows) => rows.map((row, index) => (index === 0 ? { ...row, result: 'maybe' } : row)),
            }),
            'invalid-check-result',
        );
        await expectPending(
            providerReply0575(FINAL_CHECKS_0575, {
                mutateRows: (rows) => rows.map((row, index) => (index === 0 ? { ...row, observed: '  ' } : row)),
            }),
            'missing-observation',
        );
        await expectPending(
            providerReply0575(FINAL_CHECKS_0575, { fail: 'role', outcome: 'accepted' }),
            'contradictory-outcome',
        );
        await expectPending(providerReply0575(FINAL_CHECKS_0575, { outcome: 'rejected' }), 'contradictory-outcome');
        await expectPending(
            providerReply0575(FINAL_CHECKS_0575, {
                text: JSON.stringify({ outcome: 'pending', checks: [] }),
            }),
            'invalid-outcome',
        );
        await expectPending(providerReply0575(FINAL_CHECKS_0575, { text: 'not json' }), 'malformed-response');
        await expectPending({ candidates: [] }, 'missing-evidence');
        await expectPending({ candidates: [{ content: { parts: [] } }] }, 'missing-evidence');
        await expectPending({ candidates: [], promptFeedback: { blockReason: 'SAFETY' } }, 'provider-blocked');
        await expectPending(
            { candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{}' }] } }] },
            'provider-incomplete',
        );
        await expectPending({ candidates: [{ finishReason: 'STOP' }] }, 'missing-evidence');

        const logs: string[] = [];
        const originalError = console.error;
        console.error = ((...args: unknown[]) => {
            logs.push(args.map((arg) => String(arg)).join(' '));
        }) as typeof console.error;
        try {
            server.setResponder(() => Response.json({ secret: SECRET_0575 }, { status: 500 }));
            const httpFailure = await reviewWithGemini(nextRequest(), env);
            expect(httpFailure.outcome).toBe('pending');
            expect(httpFailure.reason).toBe('provider-http-500');
        } finally {
            console.error = originalError;
        }
        expect(logs.length).toBe(3);
        expect(logs.join(' ')).toContain('HTTP 500');
        expect(logs.join(' ')).not.toContain(SECRET_0575);
        expect(logs.join(' ')).not.toContain(PRIVATE_0575);

        const dead = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response('x') });
        const deadPort = dead.port;
        dead.stop(true);
        const unavailable = await reviewWithGemini(
            nextRequest(),
            geminiEnv0575(cards.dir, `http://127.0.0.1:${deadPort}`),
        );
        expect(unavailable.outcome).toBe('pending');
        expect(unavailable.reason).toBe('provider-unavailable');

        const outputs: string[] = [];
        server.setReply(providerReply0575(FINAL_CHECKS_0575));
        await runGeminiReview(
            async () => JSON.stringify(nextRequest()),
            (line) => outputs.push(line),
            env,
        );
        expect(outputs.length).toBe(1);
        expect(JSON.parse(outputs[0] ?? '{}').outcome).toBe('accepted');
        outputs.length = 0;
        await runGeminiReview(
            async () => '{broken',
            (line) => outputs.push(line),
            env,
        );
        expect(JSON.parse(outputs[0] ?? '{}')).toMatchObject({
            outcome: 'pending',
            reason: 'malformed-request',
        });
        outputs.length = 0;
        await runGeminiReview(
            async () => {
                throw new Error('read failed');
            },
            (line) => outputs.push(line),
            env,
        );
        expect(JSON.parse(outputs[0] ?? '{}')).toMatchObject({
            outcome: 'pending',
            reason: 'malformed-request',
        });
    } finally {
        server.close();
    }
});

test('0575 AC2: invalid requests, stale bytes, unapproved roots and missing consent fail closed before any remote call', async () => {
    const cards = await cardsFixture0575();
    const config = writeGeminiPolicy(cards.dir);
    const finalLayer = cards.layers.find((item) => item.key === 'card-01-final');
    if (finalLayer === undefined) throw new Error('missing card-01-final layer');
    const request = sealRequest0575({
        group: 'cards',
        key: 'card-01-final',
        path: finalLayer.path,
        context: finalLayer.context as Json0575,
        checks: FINAL_CHECKS_0575,
        receipt: config.receipt,
    });
    const server = loopback0575(providerReply0575(FINAL_CHECKS_0575));
    const env = geminiEnv0575(cards.dir, server.baseUrl);
    const expectPending = async (payload: unknown, customEnv: Record<string, string | undefined>, reason: string) => {
        const decision = await reviewWithGemini(payload, customEnv);
        expect(decision.outcome).toBe('pending');
        expect(decision.reason).toBe(reason);
    };
    try {
        await expectPending(null, env, 'malformed-request');
        await expectPending('string', env, 'malformed-request');
        await expectPending(request, {}, 'review-policy-not-ready');
        await expectPending(
            request,
            { ...env, KK_REVIEW_POLICY_STATE: join(cards.dir, 'absent.json') },
            'review-policy-not-ready',
        );

        writeFileSync(join(cards.dir, '.review-policy.json'), '{broken');
        await expectPending(request, env, 'review-policy-not-ready');
        writeState(cards.dir, {
            mode: 'offline',
            adapter: 'offline-decision',
            executable: '',
            model: '',
            limitUsd: 0,
            source: 'config',
        });
        await expectPending(request, env, 'missing-consent');
        writeFileSync(
            join(cards.dir, '.review-policy.json'),
            JSON.stringify({
                version: 1,
                mode: 'gemini',
                adapter: 'offline-executable',
                executable: '',
                model: GEMINI_MODEL,
                limitUsd: 0.05,
                source: 'config',
                ready: true,
                missing: [],
                revision: config.revision,
            }),
        );
        await expectPending(request, env, 'missing-consent');
        writeFileSync(
            join(cards.dir, '.review-policy.json'),
            JSON.stringify({
                version: 1,
                mode: 'gemini',
                adapter: 'gemini',
                executable: config.executable,
                model: GEMINI_MODEL,
                limitUsd: 0.05,
                source: 'config',
                ready: false,
                missing: ['credential'],
                revision: config.revision,
            }),
        );
        await expectPending(request, env, 'review-policy-not-ready');
        writeFileSync(
            join(cards.dir, '.review-policy.json'),
            JSON.stringify({
                version: 1,
                mode: 'gemini',
                adapter: 'gemini',
                executable: config.executable,
                model: '',
                limitUsd: 0.05,
                source: 'config',
                ready: true,
                missing: [],
                revision: config.revision,
            }),
        );
        await expectPending(request, env, 'review-policy-not-ready');
        writeState(cards.dir, {
            mode: 'gemini',
            adapter: 'gemini',
            executable: config.executable,
            model: GEMINI_MODEL,
            limitUsd: 0.05,
            source: 'config',
        });

        const mismatch = sealRequest0575({
            group: 'cards',
            key: 'card-01-final',
            path: finalLayer.path,
            context: finalLayer.context as Json0575,
            checks: FINAL_CHECKS_0575,
            receipt: { ...config.receipt, revision: '0'.repeat(16) },
        });
        await expectPending(mismatch, env, 'review-policy-mismatch');
        await expectPending(
            request,
            geminiEnv0575(cards.dir, server.baseUrl, { GOOGLE_API_KEY: '', GEMINI_API_KEY: '' }),
            'missing-credential',
        );
        await expectPending({ ...request, extra: true }, env, 'invalid-request');
        await expectPending({ ...request, version: 2 }, env, 'invalid-request');
        await expectPending({ ...request, group: 'cover', key: 'bogus' }, env, 'invalid-request');
        await expectPending({ ...request, inputDigest: '0'.repeat(64) }, env, 'stale-request');

        const invalidChecks = sealRequest0575({
            group: 'cards',
            key: 'card-01-final',
            path: finalLayer.path,
            context: finalLayer.context as Json0575,
            checks: RAW_CHECKS_0575,
            receipt: config.receipt,
        });
        await expectPending(invalidChecks, env, 'invalid-checks');
        const duplicateChecks = sealRequest0575({
            group: 'cards',
            key: 'card-01-final',
            path: finalLayer.path,
            context: finalLayer.context as Json0575,
            checks: [
                FINAL_CHECKS_0575[0] as string,
                FINAL_CHECKS_0575[0] as string,
                FINAL_CHECKS_0575[2] as string,
                FINAL_CHECKS_0575[3] as string,
                FINAL_CHECKS_0575[4] as string,
            ],
            receipt: config.receipt,
        });
        await expectPending(duplicateChecks, env, 'invalid-checks');

        const missingDeckContext = { ...(finalLayer.context as Json0575) };
        delete missingDeckContext.deck;
        const missingDeck = sealRequest0575({
            group: 'cards',
            key: 'card-01-final',
            path: finalLayer.path,
            context: missingDeckContext,
            checks: FINAL_CHECKS_0575,
            receipt: config.receipt,
        });
        await expectPending(missingDeck, env, 'missing-deck');

        const invalidDeckContext = {
            ...(finalLayer.context as Json0575),
            deck: [{ path: finalLayer.path }],
        };
        const invalidDeck = sealRequest0575({
            group: 'cards',
            key: 'card-01-final',
            path: finalLayer.path,
            context: invalidDeckContext,
            checks: FINAL_CHECKS_0575,
            receipt: config.receipt,
        });
        await expectPending(invalidDeck, env, 'invalid-deck');

        const outsideDir = mkdtempSync(join(root, 'outside-0575-'));
        const outsideImage = join(outsideDir, 'outside.png');
        writeFileSync(outsideImage, await pixelPng0575(0.5));
        const unapprovedImage = sealRequest0575({
            group: 'cards',
            key: 'card-01-final',
            path: outsideImage,
            context: finalLayer.context as Json0575,
            checks: FINAL_CHECKS_0575,
            receipt: config.receipt,
        });
        await expectPending(unapprovedImage, env, 'unapproved-root');
        const outsideDeckContext = {
            ...(finalLayer.context as Json0575),
            deck: [{ path: outsideImage, sha256: hash0575(readFileSync(outsideImage)) }],
        };
        const unapprovedDeck = sealRequest0575({
            group: 'cards',
            key: 'card-01-final',
            path: finalLayer.path,
            context: outsideDeckContext,
            checks: FINAL_CHECKS_0575,
            receipt: config.receipt,
        });
        await expectPending(unapprovedDeck, env, 'unapproved-root');

        const garbage = await inlineFixture0575();
        const garbageConfig = writeGeminiPolicy(garbage.dir);
        writeFileSync(garbage.path, Buffer.from('not an image'));
        const garbageRequest = sealRequest0575({
            group: 'inline',
            key: 'figure-1-raw',
            path: garbage.path,
            context: garbage.layers[0]?.context ?? {},
            checks: RAW_CHECKS_0575,
            receipt: garbageConfig.receipt,
        });
        await expectPending(garbageRequest, geminiEnv0575(garbage.dir, server.baseUrl), 'invalid-image');

        const invalidDeckImage = await cardsFixture0575();
        const invalidDeckLayer = invalidDeckImage.layers.find((item) => item.key === 'card-01-final');
        if (invalidDeckLayer === undefined) throw new Error('missing card-01-final layer');
        const badDeckPath = join(invalidDeckImage.dir, '25-xhs', 'cards', 'bad-deck.png');
        writeFileSync(badDeckPath, Buffer.from('not an image'));
        const badDeckContext = {
            ...(invalidDeckLayer.context as Json0575),
            deck: [{ path: badDeckPath, sha256: hash0575(Buffer.from('not an image')) }],
        };
        const badDeckRequest = sealRequest0575({
            group: 'cards',
            key: 'card-01-final',
            path: invalidDeckLayer.path,
            context: badDeckContext,
            checks: FINAL_CHECKS_0575,
            receipt: writeGeminiPolicy(invalidDeckImage.dir).receipt,
        });
        await expectPending(badDeckRequest, geminiEnv0575(invalidDeckImage.dir, server.baseUrl), 'invalid-image');

        const staleImage = await cardsFixture0575();
        const staleLayer = staleImage.layers.find((item) => item.key === 'card-01-raw');
        if (staleLayer === undefined) throw new Error('missing card-01-raw layer');
        const staleConfig = writeGeminiPolicy(staleImage.dir);
        const staleImageRequest = sealRequest0575({
            group: 'cards',
            key: 'card-01-raw',
            path: staleLayer.path,
            context: staleLayer.context as Json0575,
            checks: RAW_CHECKS_0575,
            receipt: staleConfig.receipt,
        });
        writeFileSync(staleLayer.path, Buffer.concat([BASE_PNG_0575, Buffer.from([2])]));
        await expectPending(staleImageRequest, geminiEnv0575(staleImage.dir, server.baseUrl), 'stale-image');

        const crop = await coverFixture0575();
        const cropConfig = writeGeminiPolicy(crop.dir);
        const mismatchedRect = sealRequest0575({
            group: 'cover',
            key: 'square',
            path: join(crop.dir, '23-cover', 'square.png'),
            context: coverContext0575(crop.rawPath, { rect: { x: 0, y: 0, width: 2, height: 2 } }),
            checks: FINAL_CHECKS_0575,
            receipt: cropConfig.receipt,
        });
        await expectPending(mismatchedRect, geminiEnv0575(crop.dir, server.baseUrl), 'invalid-dimensions');

        const changed = await inlineFixture0575();
        const changedConfig = writeGeminiPolicy(changed.dir);
        const changedLayer = changed.layers[0];
        if (changedLayer === undefined) throw new Error('missing inline layer');
        const changedRequest = sealRequest0575({
            group: 'inline',
            key: 'figure-1-raw',
            path: changedLayer.path,
            context: changedLayer.context as Json0575,
            checks: RAW_CHECKS_0575,
            receipt: changedConfig.receipt,
        });
        server.onRequest(() => {
            writeFileSync(changedLayer.path, Buffer.concat([BASE_PNG_0575, Buffer.from([3])]));
        });
        server.setReply(providerReply0575(RAW_CHECKS_0575));
        const moved = await reviewWithGemini(changedRequest, geminiEnv0575(changed.dir, server.baseUrl));
        expect(moved.outcome).toBe('pending');
        expect(moved.reason).toBe('image-changed-during-review');
        server.onRequest(undefined);

        expect(server.requests.length).toBe(1);
    } finally {
        server.close();
    }
});

function cardsFinalRequest0575(
    cards: Awaited<ReturnType<typeof cardsFixture0575>>,
    config: { receipt: Json0575 },
    probeCase = 0,
): Json0575 {
    const layer = cards.layers.find((item) => item.key === 'card-01-final');
    if (layer === undefined) throw new Error('missing card-01-final layer');
    return sealRequest0575({
        group: 'cards',
        key: 'card-01-final',
        path: layer.path,
        context: { ...(layer.context as Json0575), probeCase },
        checks: FINAL_CHECKS_0575,
        receipt: config.receipt,
    });
}

test('0576: ReviewLedger reserves, settles, coalesces active claims, expires stale leases and exposes redacted entries', () => {
    const dir = mkdtempSync(join(root, 'ledger-0576-'));
    expect(inspectReviewLedger(dir)).toEqual([]);
    const ledger = new ReviewLedger(dir);
    const base = {
        role: 'cards/card-01-final',
        model: GEMINI_MODEL,
        policyRevision: 'rev-a',
        adapterRevision: '1',
        reservedUsd: 0.004,
        limitUsd: 0.05,
    };
    try {
        const first = ledger.claim({ ...base, decisionKey: 'a'.repeat(64), now: 1000, leaseMs: 1000 });
        expect(first).toMatchObject({ status: 'claimed', attempt: 1 });
        expect(ledger.claim({ ...base, decisionKey: 'a'.repeat(64), now: 1500, leaseMs: 1000 })).toEqual({
            status: 'busy',
            waitMs: 500,
        });
        const resumed = ledger.claim({ ...base, decisionKey: 'a'.repeat(64), now: 2500, leaseMs: 1000 });
        if (resumed.status !== 'claimed') throw new Error('expected resumed claim');
        expect(resumed.attempt).toBe(2);
        ledger.settle({
            attemptId: resumed.attemptId,
            decisionKey: 'a'.repeat(64),
            state: 'settled',
            outcome: 'accepted',
            reason: '',
            usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
            chargedUsd: knownUsageCostUsd({ inputTokens: 10, outputTokens: 5 }),
            decision: { inputDigest: 'd'.repeat(64), outcome: 'accepted', checks: [] },
            now: 2600,
        });
        const cached = ledger.claim({ ...base, decisionKey: 'a'.repeat(64), now: 2700, leaseMs: 1000 });
        expect(cached.status).toBe('cached');
        if (cached.status === 'cached') expect(cached.decision.outcome).toBe('accepted');

        const stoppedKey = 'b'.repeat(64);
        const stoppedClaim = ledger.claim({ ...base, decisionKey: stoppedKey, now: 1000 });
        if (stoppedClaim.status !== 'claimed') throw new Error('expected stopped claim');
        ledger.settle({
            attemptId: stoppedClaim.attemptId,
            decisionKey: stoppedKey,
            state: 'stopped',
            outcome: 'pending',
            reason: 'provider-http-401',
            failureClass: 'auth',
            now: 1100,
        });
        expect(ledger.claim({ ...base, decisionKey: stoppedKey, now: 1200 })).toEqual({
            status: 'blocked',
            reason: 'provider-http-401',
        });

        const exhaustedKey = 'c'.repeat(64);
        for (let index = 0; index < 3; index++) {
            const attempt = ledger.claim({ ...base, decisionKey: exhaustedKey, now: 1000 + index * 10 });
            if (attempt.status !== 'claimed') throw new Error('expected transient claim');
            ledger.settle({
                attemptId: attempt.attemptId,
                decisionKey: exhaustedKey,
                state: 'ambiguous',
                outcome: 'pending',
                reason: 'provider-http-500',
                now: 1005 + index * 10,
            });
        }
        expect(ledger.claim({ ...base, decisionKey: exhaustedKey, now: 2000 })).toEqual({
            status: 'blocked',
            reason: 'provider-http-500',
        });

        const budgetKey = 'e'.repeat(64);
        expect(ledger.claim({ ...base, decisionKey: budgetKey, reservedUsd: 0.5, limitUsd: 0.05, now: 3000 })).toEqual({
            status: 'blocked',
            reason: 'cost-ceiling-reached',
        });
        const entries = ledger.entries();
        expect(entries.length).toBe(7);
        expect(entries[0]).toMatchObject({ state: 'ambiguous', reason: 'process-interrupted' });
        expect(entries[1]).toMatchObject({
            state: 'settled',
            outcome: 'accepted',
            usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
        });
        expect(typeof entries[1]?.chargedUsd).toBe('number');
        expect(entries.at(-1)).toMatchObject({
            decisionKey: budgetKey,
            state: 'blocked',
            reason: 'cost-ceiling-reached',
            failureClass: 'budget',
            chargedUsd: 0,
            usage: 'unknown',
        });
    } finally {
        ledger.close();
    }
    const inspected = inspectReviewLedger(dir);
    expect(inspected.length).toBe(7);
    expect(inspected.map((entry) => entry.decisionKey)).toContain('a'.repeat(64));
    expect(inspected.every((entry) => entry.adapterRevision === '1')).toBe(true);

    const request = {
        version: 1,
        date,
        group: 'cards',
        key: 'card-01-final',
        path: '/edition/card.png',
        sha256: '1'.repeat(64),
        context: {
            deck: [
                { path: '/a.png', sha256: '2'.repeat(64) },
                { path: '/b.png', sha256: '3'.repeat(64) },
            ],
            card: { copy: 'headline' },
        },
        checks: FINAL_CHECKS_0575,
        bindings: { '/edition/plan.json': '4'.repeat(64) },
        reviewPolicy: { model: GEMINI_MODEL, revision: 'rev-a' },
    };
    const ordered = reviewDecisionKey(request);
    const swapped = reviewDecisionKey({
        ...request,
        context: { ...request.context, deck: [...request.context.deck].reverse() },
    });
    expect(swapped).not.toBe(ordered);
    const rawRequest = { ...request, key: 'card-01-raw', checks: RAW_CHECKS_0575 };
    expect(
        reviewDecisionKey({
            ...rawRequest,
            context: { ...rawRequest.context, deck: [...rawRequest.context.deck].reverse() },
        }),
    ).toBe(reviewDecisionKey(rawRequest));
    expect(reviewDecisionKey({ ...request, sha256: '9'.repeat(64) })).not.toBe(ordered);
    expect(reviewDecisionKey({ ...request, bindings: { '/edition/plan.json': '5'.repeat(64) } })).not.toBe(ordered);
    expect(reviewDecisionKey({ ...request, checks: [...FINAL_CHECKS_0575].reverse() })).not.toBe(ordered);
    expect(reviewDecisionKey({ ...request, reviewPolicy: { model: GEMINI_MODEL, revision: 'rev-b' } })).not.toBe(
        ordered,
    );
    expect(reviewDecisionKey({ ...request, reviewPolicy: { model: 'other-model', revision: 'rev-a' } })).not.toBe(
        ordered,
    );
    const bound = reviewCostBound(100, [{ width: 1600, height: 900 }], 512);
    expect(bound.inputTokens).toBe(100 + 6 * 258);
    expect(bound.outputTokens).toBe(512);
    expect(bound.worstCaseUsd).toBeCloseTo((bound.inputTokens * 0.25 + 512 * 1.5) / 1_000_000, 12);
    expect(knownUsageCostUsd({ inputTokens: 1000, outputTokens: 500 })).toBeCloseTo(0.001, 12);
    expect(knownUsageCostUsd({ inputTokens: null, outputTokens: 5 })).toBeNull();
});

test('0576 AC1: 429 retries honor Retry-After inside the caller deadline and stay bounded across ledger reopen', async () => {
    const cards = await cardsFixture0575();
    const config = writeGeminiPolicy(cards.dir);
    const request = cardsFinalRequest0575(cards, config, 1);
    const server = loopback0575({});
    try {
        const rateLimited = () =>
            new Response(JSON.stringify({ error: 'quota' }), {
                status: 429,
                headers: { 'retry-after': '1', 'content-type': 'application/json' },
            });
        server.setResponder(rateLimited);
        const deferred = await reviewWithGemini(
            request,
            geminiEnv0575(cards.dir, server.baseUrl, { KK_REVIEW_DEADLINE_MS: '300' }),
        );
        expect(deferred).toMatchObject({
            outcome: 'pending',
            reason: 'provider-http-429',
            usage: { inputTokens: null, outputTokens: null, totalTokens: null, costUsd: 'unknown' },
        });
        expect(server.requests.length).toBe(1);

        server.setResponder(
            () =>
                new Response(JSON.stringify({ error: 'quota' }), {
                    status: 429,
                    headers: { 'retry-after': '0', 'content-type': 'application/json' },
                }),
        );
        const resumed = await reviewWithGemini(
            request,
            geminiEnv0575(cards.dir, server.baseUrl, { KK_REVIEW_DEADLINE_MS: '5000' }),
        );
        expect(resumed).toMatchObject({ outcome: 'pending', reason: 'provider-http-429' });
        expect(server.requests.length).toBe(3);

        const exhausted = await reviewWithGemini(
            request,
            geminiEnv0575(cards.dir, server.baseUrl, { KK_REVIEW_DEADLINE_MS: '5000' }),
        );
        expect(exhausted).toMatchObject({ outcome: 'pending', reason: 'provider-http-429' });
        expect(server.requests.length).toBe(3);

        const entries = inspectReviewLedger(cards.dir);
        expect(entries.length).toBe(3);
        expect(entries.map((entry) => entry.attempt)).toEqual([1, 2, 3]);
        for (const entry of entries) {
            expect(entry).toMatchObject({
                role: 'cards/card-01-final',
                model: GEMINI_MODEL,
                policyRevision: config.revision,
                adapterRevision: '1',
                state: 'ambiguous',
                outcome: 'pending',
                reason: 'provider-http-429',
                httpStatus: 429,
                failureClass: 'rate-limit',
                chargedUsd: 'unknown',
                usage: 'unknown',
            });
            expect(entry.reservedUsd).toBeGreaterThan(0);
        }
        const rawLedger = readFileSync(join(cards.dir, 'review-ledger.sqlite')).toString('latin1');
        for (const secret of [SECRET_0575, PRIVATE_0575, URL_0575, PRIVATE_ID_0575, IMAGE_META_0575]) {
            expect(rawLedger).not.toContain(secret);
        }
    } finally {
        server.close();
    }
});

test('0576 AC1: 5xx retries survive a process restart while auth and invalid output stop without retry', async () => {
    const cards = await cardsFixture0575();
    const config = writeGeminiPolicy(cards.dir);
    const layer = cards.layers.find((item) => item.key === 'card-01-final');
    if (layer === undefined) throw new Error('missing card-01-final layer');
    const request = sealRequest0575({
        group: 'cards',
        key: 'card-01-final',
        path: layer.path,
        context: { ...(layer.context as Json0575), probeCase: 1 },
        checks: FINAL_CHECKS_0575,
        receipt: config.receipt,
    });
    const external = await externalLoopback0575({
        default: { type: 'status', status: 500, headers: { 'retry-after': '1' } },
    });
    const server = loopback0575({});
    try {
        const child = spawnSync(process.execPath, [config.executable], {
            input: JSON.stringify(request),
            encoding: 'utf8',
            timeout: 10_000,
            env: {
                ...process.env,
                ...geminiEnv0575(cards.dir, external.baseUrl, { KK_REVIEW_DEADLINE_MS: '300' }),
            },
        });
        expect(child.status).toBe(0);
        expect(JSON.parse(child.stdout) as Json0575).toMatchObject({
            outcome: 'pending',
            reason: 'provider-http-500',
        });
        expect(external.requests().length).toBe(1);

        server.setResponder(
            () =>
                new Response(JSON.stringify({ error: 'boom' }), {
                    status: 500,
                    headers: { 'retry-after': '0', 'content-type': 'application/json' },
                }),
        );
        const resumed = await reviewWithGemini(
            request,
            geminiEnv0575(cards.dir, server.baseUrl, { KK_REVIEW_DEADLINE_MS: '5000' }),
        );
        expect(resumed).toMatchObject({ outcome: 'pending', reason: 'provider-http-500' });
        expect(server.requests.length).toBe(2);
        const exhausted = await reviewWithGemini(
            request,
            geminiEnv0575(cards.dir, server.baseUrl, { KK_REVIEW_DEADLINE_MS: '5000' }),
        );
        expect(exhausted).toMatchObject({ outcome: 'pending', reason: 'provider-http-500' });
        expect(server.requests.length).toBe(2);

        server.setResponder(
            () =>
                new Response(JSON.stringify({ error: 'denied' }), {
                    status: 401,
                    headers: { 'content-type': 'application/json' },
                }),
        );
        const authRequest = sealRequest0575({
            group: 'cards',
            key: 'card-01-final',
            path: layer.path,
            context: { ...(layer.context as Json0575), probeCase: 2 },
            checks: FINAL_CHECKS_0575,
            receipt: config.receipt,
        });
        const auth = await reviewWithGemini(authRequest, geminiEnv0575(cards.dir, server.baseUrl));
        expect(auth).toMatchObject({
            outcome: 'pending',
            reason: 'provider-http-401',
            usage: { inputTokens: null, outputTokens: null, totalTokens: null, costUsd: 'unknown' },
        });
        expect(server.requests.length).toBe(3);
        const authReplay = await reviewWithGemini(authRequest, geminiEnv0575(cards.dir, server.baseUrl));
        expect(authReplay).toMatchObject({ outcome: 'pending', reason: 'provider-http-401' });
        expect(server.requests.length).toBe(3);

        server.setResponder(() =>
            Response.json({
                candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'not json' }] } }],
                usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
            }),
        );
        const invalidRequest = sealRequest0575({
            group: 'cards',
            key: 'card-01-final',
            path: layer.path,
            context: { ...(layer.context as Json0575), probeCase: 3 },
            checks: FINAL_CHECKS_0575,
            receipt: config.receipt,
        });
        const invalid = await reviewWithGemini(invalidRequest, geminiEnv0575(cards.dir, server.baseUrl));
        expect(invalid).toMatchObject({
            outcome: 'pending',
            reason: 'malformed-response',
            usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15, costUsd: 'unknown' },
        });
        expect(server.requests.length).toBe(4);
        const invalidReplay = await reviewWithGemini(invalidRequest, geminiEnv0575(cards.dir, server.baseUrl));
        expect(invalidReplay).toMatchObject({ outcome: 'pending', reason: 'malformed-response' });
        expect(server.requests.length).toBe(4);

        const entries = inspectReviewLedger(cards.dir);
        expect(entries.filter((entry) => entry.httpStatus === 500).map((entry) => entry.attempt)).toEqual([1, 2, 3]);
        expect(entries.find((entry) => entry.httpStatus === 401)).toMatchObject({
            state: 'stopped',
            failureClass: 'auth',
            chargedUsd: 'unknown',
            usage: 'unknown',
        });
        expect(entries.find((entry) => entry.reason === 'malformed-response')).toMatchObject({
            state: 'stopped',
            failureClass: 'invalid-output',
            usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
        });
    } finally {
        external.close();
        server.close();
    }
});

test('0576 AC1: timeouts retry at most twice with unknown usage kept reserved', async () => {
    const cards = await cardsFixture0575();
    const config = writeGeminiPolicy(cards.dir);
    const request = cardsFinalRequest0575(cards, config, 4);
    const server = loopback0575({});
    try {
        server.setResponder(async () => {
            await Bun.sleep(260);
            return Response.json(providerReply0575(FINAL_CHECKS_0575));
        });
        const env = geminiEnv0575(cards.dir, server.baseUrl, {
            KK_REVIEW_REQUEST_TIMEOUT_MS: '60',
            KK_REVIEW_DEADLINE_MS: '3000',
        });
        const decision = await reviewWithGemini(request, env);
        expect(decision).toMatchObject({
            outcome: 'pending',
            reason: 'provider-timeout',
            usage: { inputTokens: null, outputTokens: null, totalTokens: null, costUsd: 'unknown' },
        });
        expect(server.requests.length).toBe(3);
        const replay = await reviewWithGemini(request, env);
        expect(replay).toMatchObject({ outcome: 'pending', reason: 'provider-timeout' });
        expect(server.requests.length).toBe(3);
        const entries = inspectReviewLedger(cards.dir);
        expect(entries.length).toBe(3);
        for (const entry of entries) {
            expect(entry).toMatchObject({
                failureClass: 'timeout',
                state: 'ambiguous',
                chargedUsd: 'unknown',
                usage: 'unknown',
            });
            expect(entry.reservedUsd).toBeGreaterThan(0);
        }
    } finally {
        server.close();
    }
});

test('0576 AC1: lost responses keep ambiguous charges reserved and explicit unknown usage without retry', async () => {
    const cards = await cardsFixture0575();
    const config = writeGeminiPolicy(cards.dir);
    const request = cardsFinalRequest0575(cards, config, 5);
    const server = loopback0575({});
    try {
        server.setResponder(() => new Response('', { status: 200 }));
        const lost = await reviewWithGemini(request, geminiEnv0575(cards.dir, server.baseUrl));
        expect(lost).toMatchObject({
            outcome: 'pending',
            reason: 'malformed-response',
            usage: { inputTokens: null, outputTokens: null, totalTokens: null, costUsd: 'unknown' },
        });
        expect(server.requests.length).toBe(1);
        const replay = await reviewWithGemini(request, geminiEnv0575(cards.dir, server.baseUrl));
        expect(replay).toMatchObject({ outcome: 'pending', reason: 'malformed-response' });
        expect(server.requests.length).toBe(1);
        const entries = inspectReviewLedger(cards.dir);
        expect(entries).toHaveLength(1);
        expect(entries[0]).toMatchObject({
            state: 'stopped',
            reason: 'malformed-response',
            failureClass: 'invalid-output',
            chargedUsd: 'unknown',
            usage: 'unknown',
        });
        expect(entries[0]?.reservedUsd).toBeGreaterThan(0);

        const dead = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response('x') });
        const deadPort = dead.port;
        dead.stop(true);
        const transportRequest = cardsFinalRequest0575(cards, config, 6);
        const unavailable = await reviewWithGemini(
            transportRequest,
            geminiEnv0575(cards.dir, `http://127.0.0.1:${deadPort}`),
        );
        expect(unavailable).toMatchObject({ outcome: 'pending', reason: 'provider-unavailable' });
        const afterTransport = inspectReviewLedger(cards.dir);
        expect(afterTransport.at(-1)).toMatchObject({
            state: 'stopped',
            reason: 'provider-unavailable',
            failureClass: 'transport',
            chargedUsd: 'unknown',
            usage: 'unknown',
        });
    } finally {
        server.close();
    }
});

test('0576 AC1: configured cost ceiling aborts before dispatch and unavailable bounds make zero calls', async () => {
    const cards = await cardsFixture0575();
    const config = writeGeminiPolicy(cards.dir, { limitUsd: 0.006 });
    const request = cardsFinalRequest0575(cards, config, 7);
    const server = loopback0575({});
    try {
        server.setResponder(
            () =>
                new Response(JSON.stringify({ error: 'boom' }), {
                    status: 500,
                    headers: { 'retry-after': '0', 'content-type': 'application/json' },
                }),
        );
        const blocked = await reviewWithGemini(request, geminiEnv0575(cards.dir, server.baseUrl));
        expect(blocked).toMatchObject({
            outcome: 'pending',
            reason: 'cost-ceiling-reached',
            usage: { inputTokens: null, outputTokens: null, totalTokens: null, costUsd: 'unknown' },
        });
        expect(server.requests.length).toBe(1);
        const entries = inspectReviewLedger(cards.dir);
        expect(entries).toHaveLength(2);
        expect(entries[0]).toMatchObject({ state: 'ambiguous', chargedUsd: 'unknown', usage: 'unknown' });
        expect(entries[0]?.reservedUsd).toBeGreaterThan(0);
        expect(entries[1]).toMatchObject({
            state: 'blocked',
            reason: 'cost-ceiling-reached',
            failureClass: 'budget',
            chargedUsd: 0,
            usage: 'unknown',
        });

        const unbounded = await cardsFixture0575();
        const noBoundConfig = writeGeminiPolicy(unbounded.dir, { limitUsd: 0 });
        const noBoundRequest = cardsFinalRequest0575(unbounded, noBoundConfig, 8);
        const noBound = await reviewWithGemini(noBoundRequest, geminiEnv0575(unbounded.dir, server.baseUrl));
        expect(noBound).toMatchObject({ outcome: 'pending', reason: 'review-policy-not-ready' });
        expect(inspectReviewLedger(unbounded.dir)).toEqual([]);
        expect(server.requests.length).toBe(1);
    } finally {
        server.close();
    }
});

test('0576 AC1: reserve unknown usage and account for billed thinking tokens even when only the total reveals them', async () => {
    const cards = await cardsFixture0575();
    const config = writeGeminiPolicy(cards.dir);
    const server = loopback0575({});
    try {
        const env = geminiEnv0575(cards.dir, server.baseUrl);
        for (const [index, usage] of [
            { thoughtsTokenCount: 30, totalTokenCount: 45 },
            { totalTokenCount: 45 },
            { thoughtsTokenCount: 'invalid' },
        ].entries()) {
            server.setReply(
                providerReply0575(FINAL_CHECKS_0575, {
                    usage: { promptTokenCount: 10, candidatesTokenCount: 5, ...usage },
                }),
            );
            await reviewWithGemini(cardsFinalRequest0575(cards, config, index + 1), env);
        }
        const entries = inspectReviewLedger(cards.dir);
        expect(entries).toHaveLength(3);
        for (const entry of entries.slice(0, 2)) {
            expect(entry.usage).toEqual({ inputTokens: 10, outputTokens: 35, totalTokens: 45 });
            expect(entry.chargedUsd).toBe(knownUsageCostUsd({ inputTokens: 10, outputTokens: 35 }));
        }
        expect(entries[2]?.chargedUsd).toBe('unknown');
    } finally {
        server.close();
    }
});

test('0576 AC1: concurrent identical review calls coalesce into one reserved request', async () => {
    const cards = await cardsFixture0575();
    const config = writeGeminiPolicy(cards.dir);
    const request = cardsFinalRequest0575(cards, config, 9);
    const server = loopback0575({});
    try {
        server.setResponder(async () => {
            await Bun.sleep(120);
            return Response.json(providerReply0575(FINAL_CHECKS_0575));
        });
        const env = geminiEnv0575(cards.dir, server.baseUrl);
        const [first, second] = await Promise.all([reviewWithGemini(request, env), reviewWithGemini(request, env)]);
        expect(first.outcome).toBe('accepted');
        expect(second.outcome).toBe('accepted');
        expect(server.requests.length).toBe(1);
        const entries = inspectReviewLedger(cards.dir);
        expect(entries).toHaveLength(1);
        expect(entries[0]).toMatchObject({
            role: 'cards/card-01-final',
            state: 'settled',
            outcome: 'accepted',
            usage: { inputTokens: 123, outputTokens: 45, totalTokens: 168 },
        });
        expect(typeof entries[0]?.chargedUsd).toBe('number');
    } finally {
        server.close();
    }
});

test('0576 AC2: identical accepted replay makes zero calls and missing receipts reuse the verified ledger decision', async () => {
    const cover = await coverFixture0575();
    const config = writeGeminiPolicy(cover.dir);
    const server = await externalLoopback0575({ default: { type: 'accept' } });
    try {
        await withReviewEnv({ GOOGLE_API_KEY: SECRET_0575, GOOGLE_BASE_URL: server.baseUrl }, () => {
            expect(reviewArtwork(cover.dir, date, 'cover', cover.layers).accepted).toBe(true);
        });
        expect(server.requests().length).toBe(5);
        const rawRequest = read(join(cover.dir, '23-cover/review/raw.request.json'));
        const rawReceipt = read(join(cover.dir, '23-cover/review/raw.receipt.json'));
        expect(rawReceipt.decisionKey).toBe(rawRequest.decisionKey);
        expect(rawReceipt.decisionKey).toBe(reviewDecisionKey(rawRequest));
        const ledgerBefore = inspectReviewLedger(cover.dir);
        expect(ledgerBefore).toHaveLength(5);
        expect(ledgerBefore.every((entry) => entry.state === 'settled' && entry.outcome === 'accepted')).toBe(true);
        expect(ledgerBefore.every((entry) => entry.policyRevision === config.revision)).toBe(true);

        await withReviewEnv({ GOOGLE_API_KEY: SECRET_0575, GOOGLE_BASE_URL: server.baseUrl }, () => {
            expect(reviewArtwork(cover.dir, date, 'cover', cover.layers).accepted).toBe(true);
            expect(refreshReviews(cover.dir, date).every((report) => report.accepted)).toBe(true);
        });
        expect(server.requests().length).toBe(5);

        const rawReceiptPath = join(cover.dir, '23-cover/review/raw.receipt.json');
        writeFileSync(rawReceiptPath, '{}');
        await withReviewEnv({ GOOGLE_API_KEY: SECRET_0575, GOOGLE_BASE_URL: server.baseUrl }, () => {
            expect(reviewArtwork(cover.dir, date, 'cover', cover.layers).accepted).toBe(true);
        });
        expect(server.requests().length).toBe(5);
        const restored = read(rawReceiptPath);
        expect(restored.outcome).toBe('accepted');
        expect(restored.decisionKey).toBe(rawReceipt.decisionKey);
        expect(restored.inputDigest).toBe(rawRequest.inputDigest);
    } finally {
        server.close();
    }
});

test('0576 AC2: changed image, deck order, source bindings and reviewer policy each invalidate affected evidence', async () => {
    const cover = await coverFixture0575();
    const config = writeGeminiPolicy(cover.dir);
    const server = await externalLoopback0575({ default: { type: 'accept' } });
    try {
        await withReviewEnv({ GOOGLE_API_KEY: SECRET_0575, GOOGLE_BASE_URL: server.baseUrl }, () => {
            expect(reviewArtwork(cover.dir, date, 'cover', cover.layers).accepted).toBe(true);
        });
        expect(server.requests().length).toBe(5);
        const rawKeyBefore = read(join(cover.dir, '23-cover/review/raw.request.json')).decisionKey;
        const widePath = join(cover.dir, '23-cover', 'wide.png');
        writeFileSync(widePath, Buffer.concat([BASE_PNG_0575, Buffer.from([9])]));
        expect(inspectArtwork(cover.dir, date, 'cover').accepted).toBe(false);
        await withReviewEnv({ GOOGLE_API_KEY: SECRET_0575, GOOGLE_BASE_URL: server.baseUrl }, () => {
            expect(reviewArtwork(cover.dir, date, 'cover', cover.layers).accepted).toBe(true);
        });
        expect(server.requests().length).toBe(6);
        expect(read(join(cover.dir, '23-cover/review/raw.request.json')).decisionKey).toBe(rawKeyBefore);

        const planPath = join(cover.dir, '21-plan', `${date}_03_plan_plan.json`);
        writeFileSync(planPath, JSON.stringify({ updated: PRIVATE_0575 }));
        expect(inspectArtwork(cover.dir, date, 'cover')).toMatchObject({ accepted: false, reason: 'stale-evidence' });
        await withReviewEnv({ GOOGLE_API_KEY: SECRET_0575, GOOGLE_BASE_URL: server.baseUrl }, () => {
            expect(reviewArtwork(cover.dir, date, 'cover', cover.layers).accepted).toBe(true);
        });
        expect(server.requests().length).toBe(11);
        const bindingKey = read(join(cover.dir, '23-cover/review/raw.request.json')).decisionKey;
        expect(bindingKey).not.toBe(rawKeyBefore);

        const changedPolicy = writeGeminiPolicy(cover.dir, { model: 'gemini-3.1-flash-lite-next' });
        writeFileSync(
            join(cover.dir, 'review-policy-approval.json'),
            JSON.stringify({ revision: changedPolicy.revision }),
        );
        await withReviewEnv({ GOOGLE_API_KEY: SECRET_0575, GOOGLE_BASE_URL: server.baseUrl }, () => {
            expect(reviewArtwork(cover.dir, date, 'cover', cover.layers).accepted).toBe(true);
        });
        expect(server.requests().length).toBe(16);
        const policyKey = read(join(cover.dir, '23-cover/review/raw.request.json')).decisionKey;
        expect(policyKey).not.toBe(bindingKey);
        expect(read(join(cover.dir, '23-cover/review/raw.receipt.json')).reviewPolicy.revision).toBe(
            changedPolicy.revision,
        );
        expect(read(join(cover.dir, '23-cover/review/raw.receipt.json')).decisionKey).toBe(policyKey);

        const cards = await cardsFixture0575();
        writeGeminiPolicy(cards.dir);
        await withReviewEnv({ GOOGLE_API_KEY: SECRET_0575, GOOGLE_BASE_URL: server.baseUrl }, () => {
            expect(reviewArtwork(cards.dir, date, 'cards', cards.layers).accepted).toBe(true);
        });
        expect(server.requests().length).toBe(20);
        const rawCardKey = read(join(cards.dir, '25-xhs/review/card-01-raw.request.json')).decisionKey;
        const finalCardKey = read(join(cards.dir, '25-xhs/review/card-01-final.request.json')).decisionKey;
        const reordered: ReviewLayer[] = cards.layers.map((layer) => {
            const context = layer.context as Json0575;
            const deck = Array.isArray(context.deck) ? [...(context.deck as Json0575[])].reverse() : [];
            return { ...layer, context: { ...context, deck } };
        });
        await withReviewEnv({ GOOGLE_API_KEY: SECRET_0575, GOOGLE_BASE_URL: server.baseUrl }, () => {
            expect(reviewArtwork(cards.dir, date, 'cards', reordered).accepted).toBe(true);
        });
        expect(server.requests().length).toBe(22);
        expect(read(join(cards.dir, '25-xhs/review/card-01-raw.request.json')).decisionKey).toBe(rawCardKey);
        expect(read(join(cards.dir, '25-xhs/review/card-01-final.request.json')).decisionKey).not.toBe(finalCardKey);
        expect(config.revision).not.toBe(changedPolicy.revision);
    } finally {
        server.close();
    }
});
