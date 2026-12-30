/**
 * Task 0579 — the stage-side artwork snapshot: plan intent before filtering, per-asset hashes,
 * withheld reasons and reviewer/episode identity reads. Real temp directories, node builtins only.
 */
import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readCardIntent, snapshotArtwork } from '../scripts/artwork-status';

const DATE = '20261121';

function fixture(): { dir: string; cleanup: () => void } {
    const dir = mkdtempSync(join(tmpdir(), 'kk-artwork-snapshot-'));
    for (const sub of ['21-plan', '23-cover', '24-script', '25-xhs/cards', '23-cover/review']) {
        mkdirSync(join(dir, sub), { recursive: true });
    }
    writeFileSync(join(dir, '23-cover', `${DATE}_07_cover-brief.json`), '{"subject":"desk"}');
    writeFileSync(join(dir, '23-cover', `${DATE}_07_cover_cover.png`), 'cover');
    writeFileSync(join(dir, '23-cover', `${DATE}_07_cover_social.jpg`), 'social');
    writeFileSync(
        join(dir, '25-xhs', `${DATE}_18_xhs_plan.json`),
        JSON.stringify({ cards: [{ role: 'cover' }, { role: 'content' }] }),
    );
    writeFileSync(
        join(dir, '25-xhs', 'cards.json'),
        JSON.stringify({
            cards: [
                { index: '01', copy: 'a', imagePath: join(dir, '25-xhs', 'cards', 'card-01.png') },
                { index: 2, copy: 'b' },
            ],
        }),
    );
    writeFileSync(join(dir, '25-xhs', 'cards', 'card-01.png'), 'card1');
    writeFileSync(join(dir, '.review-policy.json'), JSON.stringify({ revision: 'rev-policy' }));
    writeFileSync(
        join(dir, '21-plan', `${DATE}_05_script_identity.json`),
        JSON.stringify({ version: 1, date: DATE, title: '第261121期 · 标题', status: 'frozen' }),
    );
    return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

test('readCardIntent reads ordered plan cards, falls back to the manifest, and accepts zero', () => {
    const fx = fixture();
    try {
        expect(readCardIntent(fx.dir, DATE, false)).toEqual([]);
        expect(readCardIntent(fx.dir, DATE, true)).toEqual(['card-01', 'card-02']);
        rmSync(join(fx.dir, '25-xhs', `${DATE}_18_xhs_plan.json`), { force: true });
        writeFileSync(
            join(fx.dir, '25-xhs', 'cards.json'),
            JSON.stringify({ cards: [{ index: 7 }, null, { index: 'x' }] }),
        );
        expect(readCardIntent(fx.dir, DATE, true)).toEqual(['card-07', 'card-02', 'card-03']);
        // A malformed manifest is unreadable evidence, not a crash.
        writeFileSync(join(fx.dir, '25-xhs', 'cards.json'), '{broken');
        expect(readCardIntent(fx.dir, DATE, true)).toEqual([]);
        rmSync(join(fx.dir, '25-xhs', 'cards.json'), { force: true });
        expect(readCardIntent(fx.dir, DATE, true)).toEqual([]);
    } finally {
        fx.cleanup();
    }
});

test('snapshotArtwork freezes intent, hashes, withheld reasons, reviewer revision and identity', () => {
    const fx = fixture();
    try {
        const pending = { required: true, accepted: false, reason: 'pending' };
        const all = snapshotArtwork({
            workDir: fx.dir,
            runDate: DATE,
            cardsEnabled: true,
            coverEnabled: true,
            coverRequired: true,
            coverReport: pending,
            cardReport: pending,
            accepted: { cover: false, social: false, cards: false },
        });
        expect(all.intent).toEqual({ cover: true, social: true, cards: ['card-01', 'card-02'] });
        expect(all.reviewerRevision).toBe('rev-policy');
        expect(all.deliveryIdentity?.episodeIdentity).toMatchObject({ title: '第261121期 · 标题' });
        expect(all.assets).toHaveLength(4);
        expect(all.assets.map((asset) => `${asset.key}:${asset.accepted}:${asset.reason}`)).toEqual([
            'cover:false:pending',
            'social:false:pending',
            'card-01:false:pending',
            'card-02:false:not-rendered',
        ]);
        expect(all.assets.filter((asset) => asset.sha256 !== undefined)).toHaveLength(3);
        expect(
            all.assets
                .filter((asset) => asset.sha256 !== undefined)
                .every((asset) => /^[0-9a-f]{64}$/.test(asset.sha256 ?? '')),
        ).toBe(true);

        // Accepted assets hash and carry no reason; a missing card file is withheld not-rendered.
        const accepted = snapshotArtwork({
            workDir: fx.dir,
            runDate: DATE,
            cardsEnabled: true,
            coverEnabled: true,
            coverRequired: false,
            coverReport: { required: false, accepted: true, reason: 'not-local' },
            cardReport: { required: false, accepted: true, reason: 'accepted' },
            accepted: { cover: true, social: true, cards: true },
        });
        expect(accepted.assets.map((asset) => `${asset.key}:${asset.accepted}`)).toEqual([
            'cover:true',
            'social:true',
            'card-01:true',
            'card-02:false',
        ]);
        expect(accepted.assets[0]?.reason).toBeUndefined();
        expect(accepted.assets[3]?.reason).toBe('not-rendered');
        expect(accepted.assets[3]?.path).toBe('25-xhs/cards/card-02');

        // No cover artifacts and no cover intent: neither cover nor social is expected.
        rmSync(join(fx.dir, '23-cover'), { recursive: true, force: true });
        rmSync(join(fx.dir, '24-script'), { recursive: true, force: true });
        const noCover = snapshotArtwork({
            workDir: fx.dir,
            runDate: DATE,
            cardsEnabled: false,
            coverEnabled: true,
            coverRequired: false,
            coverReport: { required: false, accepted: true, reason: 'not-local' },
            cardReport: { required: false, accepted: true, reason: 'accepted' },
            accepted: { cover: true, social: true, cards: true },
        });
        expect(noCover.intent).toEqual({ cover: false, social: false, cards: [] });
        expect(noCover.assets).toEqual([]);
        expect(noCover.reviewerRevision).toBe('rev-policy');

        // A master plan cover alone still requests the cover; missing files are withheld not-rendered.
        mkdirSync(join(fx.dir, '24-script'), { recursive: true });
        writeFileSync(join(fx.dir, '24-script', `${DATE}_08_script-write_plan.json`), '{"cover":"desk"}');
        const planned = snapshotArtwork({
            workDir: fx.dir,
            runDate: DATE,
            cardsEnabled: false,
            coverEnabled: true,
            coverRequired: false,
            coverReport: { required: false, accepted: true, reason: 'not-local' },
            cardReport: { required: false, accepted: true, reason: 'accepted' },
            accepted: { cover: true, social: true, cards: true },
        });
        expect(planned.intent).toEqual({ cover: true, social: true, cards: [] });
        expect(planned.assets.map((asset) => `${asset.key}:${asset.reason}`)).toEqual([
            'cover:not-rendered',
            'social:not-rendered',
        ]);

        // Reviewer revision falls back to the inventory policy, then null; identity can be absent.
        rmSync(join(fx.dir, '.review-policy.json'), { force: true });
        mkdirSync(join(fx.dir, '23-cover', 'review'), { recursive: true });
        writeFileSync(
            join(fx.dir, '23-cover', 'review', 'inventory.json'),
            JSON.stringify({ reviewPolicy: { revision: 'rev-inventory' } }),
        );
        const inventory = snapshotArtwork({
            workDir: fx.dir,
            runDate: DATE,
            cardsEnabled: false,
            coverEnabled: false,
            coverRequired: false,
            coverReport: { required: false, accepted: true, reason: 'not-local' },
            cardReport: { required: false, accepted: true, reason: 'accepted' },
            accepted: { cover: true, social: true, cards: true },
        });
        expect(inventory.reviewerRevision).toBe('rev-inventory');
        rmSync(join(fx.dir, '23-cover'), { recursive: true, force: true });
        rmSync(join(fx.dir, '21-plan', `${DATE}_05_script_identity.json`), { force: true });
        const bare = snapshotArtwork({
            workDir: fx.dir,
            runDate: DATE,
            cardsEnabled: false,
            coverEnabled: false,
            coverRequired: false,
            coverReport: { required: false, accepted: true, reason: 'not-local' },
            cardReport: { required: false, accepted: true, reason: 'accepted' },
            accepted: { cover: true, social: true, cards: true },
        });
        expect(bare.reviewerRevision).toBeNull();
        expect(bare.deliveryIdentity).toBeNull();
        // Malformed policy/identity JSON is ignored rather than crashing the stage.
        writeFileSync(join(fx.dir, '.review-policy.json'), '{broken');
        writeFileSync(join(fx.dir, '21-plan', `${DATE}_05_script_identity.json`), '{broken');
        const broken = snapshotArtwork({
            workDir: fx.dir,
            runDate: DATE,
            cardsEnabled: false,
            coverEnabled: false,
            coverRequired: false,
            coverReport: { required: false, accepted: true, reason: 'not-local' },
            cardReport: { required: false, accepted: true, reason: 'accepted' },
            accepted: { cover: true, social: true, cards: true },
        });
        expect(broken.reviewerRevision).toBeNull();
        expect(broken.deliveryIdentity).toBeNull();
        expect(readFileSync(join(fx.dir, '.review-policy.json'), 'utf-8')).toBe('{broken');
    } finally {
        fx.cleanup();
    }
});
