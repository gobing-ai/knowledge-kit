/**
 * Task 0579 — artwork delivery status schema, bounded retry projection, atomic record IO and
 * markdown rendering. Real temp directories through the ts-runtime FileSystem seam.
 */
import { describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNodeFileSystem } from '@gobing-ai/ts-runtime';
import type { ArtworkStatusSnapshot } from '../src/artwork-status';
import {
    ARTWORK_RETRY_DELAY_MS,
    ARTWORK_STATUS_REL,
    ArtworkStatusRecordSchema,
    artworkStatusMarkdown,
    artworkStatusView,
    buildArtworkStatusRecord,
    MAX_ARTWORK_ATTEMPTS,
    parseArtworkStatusText,
    readArtworkStatus,
    writeArtworkStatus,
} from '../src/artwork-status';

const RUN_DATE = '20261121';
const NOW = 1_000_000;

const PARTIAL_SNAPSHOT: ArtworkStatusSnapshot = {
    runDate: RUN_DATE,
    reviewerRevision: 'rev-1',
    deliveryIdentity: {
        runDate: RUN_DATE,
        episodeIdentity: { version: 1, date: RUN_DATE, title: 'Episode' },
    },
    intent: { cover: true, social: true, cards: ['card-01'] },
    assets: [
        { group: 'cover', key: 'cover', path: '23-cover/c.png', accepted: true, sha256: 'a'.repeat(64) },
        { group: 'social', key: 'social', path: '23-cover/s.jpg', accepted: false, reason: 'pending' },
        { group: 'cards', key: 'card-01', path: '25-xhs/cards/card-01.png', accepted: false },
    ],
};

function withTempDir<T>(fn: (dir: string) => T | Promise<T>): Promise<T> {
    const dir = mkdtempSync(join(tmpdir(), 'kk-artwork-status-'));
    return Promise.resolve(fn(dir)).finally(() => rmSync(dir, { recursive: true, force: true }));
}

describe('buildArtworkStatusRecord', () => {
    test('a withheld asset starts partial at attempt 0 with a durable due time', () => {
        const record = buildArtworkStatusRecord({
            snapshot: PARTIAL_SNAPSHOT,
            parentRunId: 'parent-1',
            bundleDigest: 'd'.repeat(64),
            now: NOW,
        });
        expect(record).toMatchObject({
            schemaVersion: 1,
            runDate: RUN_DATE,
            parentRunId: 'parent-1',
            bundleDigest: 'd'.repeat(64),
            reviewerRevision: 'rev-1',
            deliveryIdentity: PARTIAL_SNAPSHOT.deliveryIdentity,
            intent: PARTIAL_SNAPSHOT.intent,
            assets: PARTIAL_SNAPSHOT.assets,
            state: 'partial',
            attempt: 0,
            maxAttempts: MAX_ARTWORK_ATTEMPTS,
            nextAction: 'reconcile-artwork',
            dueAt: new Date(NOW + ARTWORK_RETRY_DELAY_MS).toISOString(),
            createdAt: new Date(NOW).toISOString(),
            updatedAt: new Date(NOW).toISOString(),
        });
    });

    test('all accepted assets complete with no retry due and no recovery action', () => {
        const record = buildArtworkStatusRecord({
            snapshot: {
                ...PARTIAL_SNAPSHOT,
                assets: PARTIAL_SNAPSHOT.assets.map((asset) => ({ ...asset, accepted: true })),
            },
            parentRunId: 'parent-2',
            bundleDigest: 'e'.repeat(64),
        });
        expect(record.state).toBe('complete');
        expect(record.nextAction).toBe('none');
        expect(record.dueAt).toBeNull();
        expect(Date.parse(record.createdAt)).toBeFinite();
        expect(record.createdAt).toBe(record.updatedAt);
    });

    test('reaching the attempt bound exhausts the record and honours a custom maxAttempts', () => {
        const exhausted = buildArtworkStatusRecord({
            snapshot: PARTIAL_SNAPSHOT,
            parentRunId: 'parent-1',
            bundleDigest: 'd'.repeat(64),
            now: NOW,
            attempt: 2,
            maxAttempts: 2,
        });
        expect(exhausted).toMatchObject({
            state: 'exhausted',
            attempt: 2,
            maxAttempts: 2,
            nextAction: 'operator-action',
            dueAt: null,
        });
        const retrying = buildArtworkStatusRecord({
            snapshot: PARTIAL_SNAPSHOT,
            parentRunId: 'parent-1',
            bundleDigest: 'd'.repeat(64),
            now: NOW,
            attempt: 1,
            maxAttempts: 2,
        });
        expect(retrying.state).toBe('partial');
        expect(retrying.dueAt).toBe(new Date(NOW + ARTWORK_RETRY_DELAY_MS).toISOString());
    });
});

describe('parseArtworkStatusText', () => {
    test('absent text answers missing without enqueueing', () => {
        for (const text of [undefined, '', '   \n']) {
            const parsed = parseArtworkStatusText(text, NOW);
            expect(parsed.invalid).toBe(false);
            expect(parsed.view).toMatchObject({
                schemaVersion: 1,
                source: 'missing',
                state: 'unknown',
                retryState: 'unknown',
                nextAction: 'none',
                reasons: [],
                reason: null,
                requested: { cover: false, social: false, cards: 0 },
                accepted: 0,
                withheld: 0,
                attempt: 0,
                maxAttempts: MAX_ARTWORK_ATTEMPTS,
                ageMs: null,
                updatedAt: null,
                dueAt: null,
                parentRunId: null,
                bundleDigest: null,
                reviewerRevision: null,
                deliveryIdentity: null,
            });
        }
    });

    test('malformed JSON and schema-invalid records answer invalid without enqueueing', () => {
        for (const text of [
            '{not json',
            JSON.stringify({ schemaVersion: 2 }),
            JSON.stringify({ schemaVersion: 1, bogus: true }),
        ]) {
            const parsed = parseArtworkStatusText(text, NOW);
            expect(parsed.invalid).toBe(true);
            expect(parsed.view).toMatchObject({ source: 'invalid', state: 'unknown', nextAction: 'none' });
        }
    });

    test('a valid record projects through artworkStatusView', () => {
        const record = buildArtworkStatusRecord({
            snapshot: PARTIAL_SNAPSHOT,
            parentRunId: 'parent-1',
            bundleDigest: 'd'.repeat(64),
            now: NOW,
        });
        const parsed = parseArtworkStatusText(JSON.stringify(record), NOW + 5_000);
        expect(parsed.invalid).toBe(false);
        expect(parsed.view).toEqual(artworkStatusView(record, NOW + 5_000));
        expect(ArtworkStatusRecordSchema.safeParse(record).success).toBe(true);
    });
});

describe('artworkStatusView', () => {
    test('withheld assets keep a record partial with recoverable reasons', () => {
        const record = buildArtworkStatusRecord({
            snapshot: PARTIAL_SNAPSHOT,
            parentRunId: 'parent-1',
            bundleDigest: 'd'.repeat(64),
            now: NOW,
        });
        const view = artworkStatusView(record, NOW + 42_000);
        expect(view).toMatchObject({
            schemaVersion: 1,
            source: 'record',
            state: 'partial',
            retryState: 'retryable',
            nextAction: 'reconcile-artwork',
            requested: { cover: true, social: true, cards: 1 },
            accepted: 1,
            withheld: 2,
            attempt: 0,
            maxAttempts: MAX_ARTWORK_ATTEMPTS,
            ageMs: 42_000,
            updatedAt: record.updatedAt,
            dueAt: record.dueAt,
            parentRunId: 'parent-1',
            bundleDigest: 'd'.repeat(64),
            reviewerRevision: 'rev-1',
        });
        expect(view.reasons).toEqual([
            { group: 'social', asset: 'social', reason: 'pending' },
            { group: 'cards', asset: 'card-01', reason: 'pending' },
        ]);
        expect(view.reason).toBe('pending');
    });

    test('withheld assets at the attempt bound read exhausted with no due time', () => {
        const record = { ...buildRecord(), attempt: MAX_ARTWORK_ATTEMPTS };
        const view = artworkStatusView(record, NOW);
        expect(view).toMatchObject({
            state: 'exhausted',
            retryState: 'exhausted',
            nextAction: 'operator-action',
            dueAt: null,
        });
    });

    test('verifying, complete and explicit exhausted states map their retry and next action', () => {
        const verifying = artworkStatusView({ ...buildRecord(), state: 'verifying' }, NOW);
        expect(verifying).toMatchObject({
            state: 'verifying',
            retryState: 'retryable',
            nextAction: 'verify-artwork',
        });
        expect(verifying.dueAt).not.toBeNull();

        const complete = artworkStatusView(
            {
                ...buildRecord(),
                state: 'partial',
                assets: buildRecord().assets.map((asset) => ({ ...asset, accepted: true })),
            },
            NOW,
        );
        expect(complete).toMatchObject({
            state: 'complete',
            retryState: 'none',
            nextAction: 'none',
            reasons: [],
            reason: null,
            withheld: 0,
            accepted: 3,
            dueAt: null,
        });

        const exhausted = artworkStatusView(
            {
                ...buildRecord(),
                state: 'exhausted',
                assets: buildRecord().assets.map((asset) => ({ ...asset, accepted: true })),
            },
            NOW,
        );
        expect(exhausted).toMatchObject({ state: 'exhausted', retryState: 'exhausted', dueAt: null });
    });

    test('an invalid updatedAt answers a null age and a withheld asset without reason defaults to pending', () => {
        const record = {
            ...buildRecord(),
            updatedAt: 'not-a-date',
            assets: [{ group: 'cards' as const, key: 'card-01', path: '25-xhs/cards/card-01.png', accepted: false }],
        };
        const view = artworkStatusView(record, NOW);
        expect(view.ageMs).toBeNull();
        expect(view.reasons).toEqual([{ group: 'cards', asset: 'card-01', reason: 'pending' }]);
    });

    test('delivery identity normalizes loose fields and decodes malformed identities as null', () => {
        const base = buildRecord();
        const full = parseArtworkStatusText(
            JSON.stringify({
                ...base,
                deliveryIdentity: {
                    runDate: 'other-date',
                    episodeIdentity: {
                        version: 2,
                        date: RUN_DATE,
                        issue: '261121',
                        headline: 'headline',
                        title: 'title',
                        coverHeadline: '',
                        supportingSourceIds: ['a', 2, 'b'],
                        status: 'frozen',
                    },
                },
            }),
            NOW,
        ).view;
        expect(full.deliveryIdentity).toEqual({
            runDate: RUN_DATE,
            episodeIdentity: {
                version: 2,
                date: RUN_DATE,
                issue: '261121',
                headline: 'headline',
                title: 'title',
                coverHeadline: null,
                supportingSourceIds: ['a', 'b'],
                status: 'frozen',
            },
        });

        const sparse = parseArtworkStatusText(
            JSON.stringify({
                ...base,
                deliveryIdentity: { runDate: RUN_DATE, episodeIdentity: [] },
            }),
            NOW,
        ).view;
        expect(sparse.deliveryIdentity).toEqual({ runDate: RUN_DATE, episodeIdentity: null });

        const missingField = parseArtworkStatusText(
            JSON.stringify({
                ...base,
                deliveryIdentity: { runDate: RUN_DATE },
            }),
            NOW,
        );
        expect(missingField.view.deliveryIdentity).toBeNull();
        expect(missingField.view.source).toBe('invalid');

        const nullIdentity = parseArtworkStatusText(JSON.stringify({ ...base, deliveryIdentity: null }), NOW).view;
        expect(nullIdentity.deliveryIdentity).toBeNull();

        const loose = parseArtworkStatusText(
            JSON.stringify({
                ...base,
                deliveryIdentity: {
                    runDate: RUN_DATE,
                    episodeIdentity: {
                        version: '1',
                        date: 5,
                        issue: null,
                        headline: 7,
                        title: 't',
                        coverHeadline: null,
                        supportingSourceIds: 'x',
                        status: 9,
                    },
                },
            }),
            NOW,
        ).view;
        expect(loose.deliveryIdentity).toEqual({
            runDate: RUN_DATE,
            episodeIdentity: {
                version: 0,
                date: '',
                issue: '',
                headline: null,
                title: 't',
                coverHeadline: null,
                supportingSourceIds: [],
                status: 'unknown',
            },
        });
    });
});

describe('readArtworkStatus and writeArtworkStatus', () => {
    test('writes atomically through the FileSystem seam and reads the projected record back', async () => {
        await withTempDir(async (workDir) => {
            const fs = createNodeFileSystem();
            expect((await readArtworkStatus(fs, workDir, NOW)).source).toBe('missing');

            const record = buildArtworkStatusRecord({
                snapshot: PARTIAL_SNAPSHOT,
                parentRunId: 'parent-1',
                bundleDigest: 'd'.repeat(64),
                now: NOW,
            });
            await writeArtworkStatus(fs, workDir, record);
            const path = join(workDir, ARTWORK_STATUS_REL);
            expect(existsSync(path)).toBe(true);
            expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(record);
            expect(readdirSync(join(workDir, '4-publish'))).toEqual(['artwork-status.json']);

            const loaded = await readArtworkStatus(fs, workDir, NOW + 1_000);
            expect(loaded).toEqual(artworkStatusView(record, NOW + 1_000));
            expect(loaded.source).toBe('record');

            const replaced = buildArtworkStatusRecord({
                snapshot: {
                    ...PARTIAL_SNAPSHOT,
                    assets: PARTIAL_SNAPSHOT.assets.map((asset) => ({ ...asset, accepted: true })),
                },
                parentRunId: 'parent-2',
                bundleDigest: 'e'.repeat(64),
                now: NOW + 2_000,
            });
            await writeArtworkStatus(fs, workDir, replaced);
            expect(readdirSync(join(workDir, '4-publish'))).toEqual(['artwork-status.json']);
            expect(await readArtworkStatus(fs, workDir, NOW + 3_000)).toMatchObject({
                state: 'complete',
                parentRunId: 'parent-2',
                bundleDigest: 'e'.repeat(64),
            });
        });
    });

    test('a malformed or unreadable file answers unknown invalid', async () => {
        await withTempDir(async (workDir) => {
            const fs = createNodeFileSystem();
            const path = join(workDir, ARTWORK_STATUS_REL);
            mkdirSync(join(workDir, '4-publish'), { recursive: true });
            writeFileSync(path, '{broken');
            expect(await readArtworkStatus(fs, workDir, NOW)).toMatchObject({
                source: 'invalid',
                state: 'unknown',
            });
            rmSync(path, { force: true });
            mkdirSync(path, { recursive: true });
            expect(await readArtworkStatus(fs, workDir, NOW)).toMatchObject({
                source: 'invalid',
                state: 'unknown',
                retryState: 'unknown',
            });
        });
    });
});

describe('artworkStatusMarkdown', () => {
    test('renders a complete record with its identity and age', () => {
        const record = buildArtworkStatusRecord({
            snapshot: {
                ...PARTIAL_SNAPSHOT,
                assets: PARTIAL_SNAPSHOT.assets.map((asset) => ({ ...asset, accepted: true })),
            },
            parentRunId: 'parent-1',
            bundleDigest: 'd'.repeat(64),
            now: NOW,
        });
        const lines = artworkStatusMarkdown(artworkStatusView(record, NOW + 12_000));
        expect(lines).toEqual([
            '## Artwork',
            '',
            '- state: complete',
            '- next action: none',
            '- retry: none (attempt 0/3)',
            `- age: 12s · updated ${record.updatedAt}`,
            '- due: none',
            '- parent: parent-1',
            '- reviewer revision: rev-1',
            '- withheld: none',
        ]);
    });

    test('renders missing and invalid legacy records with withheld reasons', () => {
        const missing = artworkStatusMarkdown(parseArtworkStatusText(undefined, NOW).view).join('\n');
        expect(missing).toContain('state: unknown (missing legacy record)');
        expect(missing).toContain('- age: unknown · updated unknown');
        expect(missing).not.toContain('- parent:');

        const invalid = artworkStatusMarkdown(parseArtworkStatusText('{bad', NOW).view).join('\n');
        expect(invalid).toContain('state: unknown (invalid record)');

        const partial = buildRecord();
        const partialLines = artworkStatusMarkdown(artworkStatusView(partial, NOW)).join('\n');
        expect(partialLines).toContain('- state: partial');
        expect(partialLines).toContain('- next action: reconcile-artwork');
        expect(partialLines).toContain(`- due: ${partial.dueAt}`);
        expect(partialLines).toContain('- withheld social/social: pending');
        expect(partialLines).toContain('- withheld cards/card-01: pending');
    });

    test('a synthetic view with withheld count but no reason entries keeps the count visible', () => {
        const view = {
            ...parseArtworkStatusText(undefined, NOW).view,
            source: 'record' as const,
            withheld: 2,
        };
        const lines = artworkStatusMarkdown(view).join('\n');
        expect(lines).toContain('- withheld: none (2)');
    });
});

function buildRecord() {
    return buildArtworkStatusRecord({
        snapshot: PARTIAL_SNAPSHOT,
        parentRunId: 'parent-1',
        bundleDigest: 'd'.repeat(64),
        now: NOW,
    });
}
