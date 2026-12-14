import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { dailyBundleVariants } from '../scripts/daily-stages';
import { inspectArtwork, refreshReviews, reviewArtwork } from '../scripts/daily-visual-review';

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
